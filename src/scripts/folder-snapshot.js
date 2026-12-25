// src/scripts/folder-snapshot.js — быстрый путь перечитывания подключённых папок.
//
// Боль: `runAsync` вызывает `mounts.refresh()` ПЕРЕД КАЖДЫМ запуском скрипта,
// и тот заново читает с диска ВСЁ содержимое папки (на боевом примере —
// 12 033 файла / 740 МБ ≈ 17 с). Синхронный движок скриптов требует, чтобы
// файлы уже лежали в виртуальной ФС до run(), поэтому ленивой подгрузки не
// бывает; ускорение даёт только кэш ПОВТОРНЫХ перечитываний:
//
//   1. метаданные (size/lastModified) обходятся БЕЗ чтения содержимого —
//      параллельно с ограниченной конкурентностью;
//   2. индекс снапшота (rel → size/mtime/offset/len) — в IndexedDB (kv),
//      байты — ОДНИМ контейнером в OPFS (`/bv-cache/fscont-<hash>.bin`);
//   3. файл с теми же size+mtime, что в индексе, кладется в виртуальную ФС
//      readSlice'ом из контейнера, а не с диска;
//   4. новые/изменённые файлы читаются с диска (как раньше) и дописываются в
//      конец контейнера; исчезнувшие с диска выпадают из индекса, их место в
//      контейнере становится «дырой»; при дырах > 50 % контейнер целиком
//      перекомпактируется во временный файл с заменой;
//   5. перед крупной записью — проверка свободной квоты
//      (navigator.storage.estimate, запас 25 %); места нет — папка работает
//      без обновления кэша (причина в журнал), виртуальная ФС наполняется
//      с диска как раньше.
//
// Локальное хранилище одно на origin (вторая вкладка того же сайта ходит в
// тот же кэш): записи контейнера идут через Web Locks в store-адаптере
// (src/store/opfs.js). Первое монтирование — всегда с диска (индекса ещё
// нет); принудительное перечитывание (`⟳` в панели, force) игнорирует индекс.
//
// Имена ключей — хеш префикса (fnv1a), rel'ы живут только в IDB-индексе, так
// что пути с кириллицей безопасны. OPFS-имена даёт saneName store-адаптера.

import { getSharedStore } from '../store/opfs.js';
import { fnv1a } from '../store/hash.js';

const IDX_V = 1;
const ORPHAN_RATIO = 0.5;    // порог перекомпакции контейнера
const QUOTA_HEADROOM = 1.25; // запас 25 % перед крупной записью

/** Часы замера фаз (браузер — performance, node-тесты — Date). */
function now() {
  try { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); } catch (e) { return Date.now(); }
}

const byRel = (a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);

/** Метаданные совпали (размер + lastModified). Неизвестные поля → «изменился». */
const sameMeta = (a, b) => Number.isFinite(a.size) && Number.isFinite(a.mtime)
  && a.size === b.size && a.mtime === b.mtime;

/**
 * Чистый diff обхода папки: что появилось, изменилось, исчезло.
 * Сравниваются ТОЛЬКО метаданные (имя, размер, `lastModified`) — байты не
 * читаются, поэтому пересчёт большой папки стоит одного обхода каталога.
 *
 * @param {Map<string,{size:number,mtime:number}>|Array<{rel:string,size:number,mtime:number}>} oldIndex
 *   прежнее состояние: что уже лежит в виртуальной ФС
 * @param {Array<{rel:string,size:number,mtime:number}>} entries новый скан диска
 * @returns {{added:Array, changed:Array, removed:string[], unchanged:Array}}
 *   `removed` — относительные пути пропавших файлов
 */
export function diffScan(oldIndex, entries) {
  const old = oldIndex instanceof Map
    ? oldIndex
    : new Map((oldIndex || []).map((f) => [f.rel, f]));
  const added = [];
  const changed = [];
  const unchanged = [];
  const seen = new Set();
  for (const e of entries || []) {
    if (!e || !e.rel) continue;
    seen.add(e.rel);
    const o = old.get(e.rel);
    if (!o) added.push(e);
    else if (sameMeta(o, e)) unchanged.push(e);
    else changed.push(e);
  }
  const removed = [];
  for (const rel of old.keys()) if (!seen.has(rel)) removed.push(rel);
  return { added, changed, removed, unchanged };
}

/** Ограниченный параллелизм; упавший fn делает слот undefined. */
async function pool(limit, items, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      for (;;) {
        const k = i++;
        if (k >= items.length) break;
        try { out[k] = await fn(items[k], k); }
        catch { out[k] = null; }
      }
    },
  );
  await Promise.all(workers);
  return out;
}

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

/**
 * Одна строка журнала на пачку недоступных файлов (rel + причина), вместо
 * строки на каждый: при массовом пропуске (синхронизация облака, гонка
 * удаления) тысячи warn-строк вешают панель скриптов.
 */
function warnSkipped(host, skipped) {
  if (!host || !skipped.length) return;
  const SHOW = 3;
  const head = skipped.slice(0, SHOW).map((s) => `${s.rel} (${s.msg})`).join('; ');
  const tail = skipped.length > SHOW ? `; +${skipped.length - SHOW} остальных` : '';
  host.warn(`пропущено недоступных файлов: ${skipped.length} — ${head}${tail}`);
}

function joinBytes(parts) {
  if (parts.length === 1) return parts[0];
  let len = 0;
  for (const p of parts) len += p.byteLength;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.byteLength; }
  return out;
}

/**
 * @param {object} [opts]
 *   store       — готовый object store (src/store/opfs.js); иначе — общий;
 *   host        — { log, warn };
 *   concurrency — файлов параллельно (скан и чтение).
 */
export async function createFolderSnapshot(opts = {}) {
  const host = opts.host || { log() {}, warn() {} };
  // Обход метаданных — это N отдельных getFile(); на 12 параллельных 280 файлов
  // обходятся 1.7 с, на 32 — 0.7 с (замер в Chrome). Больше 64 смысла нет:
  // начинают мешать друг другу и сам диск.
  const concurrency = opts.concurrency || 32;
  let store = null;
  if (opts.store !== null) { // null — явно без хранилища (без кэша)
    try {
      store = opts.store || await getSharedStore();
    } catch (e) {
      host.warn(`локальный кэш недоступен (${e && e.message}) — папки читаются с диска`);
    }
  }
  const canKv = !!store && (typeof store.hasKv === 'function' ? store.hasKv() : true);

  // ── обход диска: только метаданные, параллельно ─────────────────────────

  async function collectHandles(dirHandle, prefixRel, out) {
    let entries;
    try {
      entries = [];
      for await (const e of dirHandle.values()) entries.push(e);
    } catch (e) {
      host.warn(`папка не читается полностью (${prefixRel || 'корень'}): ${e && e.message}`);
      return;
    }
    const dirs = [];
    for (const e of entries) {
      const rel = prefixRel ? `${prefixRel}/${e.name}` : e.name;
      if (e.kind === 'directory') dirs.push([e, rel]);
      else out.push({ rel, handle: e });
    }
    await Promise.all(dirs.map(([d, rel]) => collectHandles(d, rel, out)));
  }

  /** Метаданные FSA-папки: [{rel, size, mtime, handle}] — содержимое не читается. */
  async function scanFsa(dirHandle) {
    const raw = [];
    await collectHandles(dirHandle, '', raw);
    // Пачка недоступных файлов (например, Яндекс.Диск удаляет/перемещает файлы
    // посреди обхода) — одна строка журнала вместо строки на каждый файл:
    // тысячи warn-строк сами по себе вешают панель.
    const skipped = [];
    const metas = await pool(concurrency, raw, async (x) => {
      try {
        const f = await x.handle.getFile();
        return { rel: x.rel, size: f.size, mtime: f.lastModified, handle: x.handle };
      } catch (e) {
        skipped.push({ rel: x.rel, msg: (e && e.message) || String(e) });
        return null;
      }
    });
    warnSkipped(host, skipped);
    return metas.filter(Boolean);
  }

  /** Метаданные файлов-источников (webkitdirectory): File.size/.lastModified. */
  function scanFiles(sources) {
    return (sources || [])
      .map((s) => ({ rel: s.rel, size: s.file.size, mtime: s.file.lastModified, file: s.file }));
  }

  // ── индекс снапшота (kv) + контейнер байтов (OPFS) ──────────────────────

  const containerName = (prefix) => `fscont-${fnv1a(prefix.toLowerCase())}.bin`;

  async function loadIndex(prefix, container) {
    if (!canKv) return null;
    try {
      const saved = await store.kv.get(`fsnap-${fnv1a(prefix.toLowerCase())}`);
      if (!saved || saved.v !== IDX_V) return null;
      if (String(saved.prefix).toLowerCase() !== prefix.toLowerCase()) return null;
      if (saved.container !== container) return null;
      if (!(await store.has(container))) return null; // вытеснен/потерян
      return saved;
    } catch {
      return null;
    }
  }

  /**
   * Список файлов из сохранённого индекса (IDB kv) без обхода диска и чтения
   * байт: нужен для мгновенного восстановления дерева после перезагрузки
   * страницы. null — индекса/контейнера нет (первый запуск).
   */
  async function cachedList(prefix) {
    const container = containerName(prefix);
    const idx = await loadIndex(prefix, container);
    if (!idx || !Array.isArray(idx.files)) return null;
    return idx.files.map((f) => ({ rel: f.rel, size: f.size, mtime: f.mtime }));
  }

  /**
   * Перечитать папку: неизменённые файлы — из кэша, новые/изменённые — с
   * диска; всё выкладывается в виртуальную ФС через putFile (тот же контракт,
   * что у старого простого пути). Контейнер и индекс обновляются только при
   * реальных изменениях.
   *
   * @returns {{prefix, count, hits, misses, removed, mode, cached}}
   *   mode: 'cache' — всё из кэша; 'cache+append' — кэш + добавлено с диска;
   *   'full' — новый контейнер с нуля; 'plain' — без локального хранилища;
   *   'no-quota' — кэш не обновлён, не хватило квоты.
   *   `known` — что уже лежит в виртуальной ФС (rel → {size, mtime}): такие
   *   файлы не читаются вообще (ни с диска, ни из контейнера) и не выкладываются
   *   заново — пересчёт трогает только изменения.
   */
  async function refresh({ prefix, entries, readBytes, putFile, force = false, known = null }) {
    const container = containerName(prefix);
    const kvKey = `fsnap-${fnv1a(prefix.toLowerCase())}`;
    const idx = force ? null : await loadIndex(prefix, container);
    const disk = new Map(entries.map((e) => [e.rel, e]));
    const oldFiles = (idx && idx.files) || [];
    const oldMap = new Map(oldFiles.map((f) => [f.rel, f]));
    const same = (a, b) => a.size === b.size && a.mtime === b.mtime;

    // Разбор: reuse — совпало с индексом (можно из кэша), fresh — с диска.
    const reuse = [];
    const fresh = [];
    for (const e of entries) {
      const c = oldMap.get(e.rel);
      if (idx && c && same(c, e)) reuse.push(c);
      else fresh.push(e);
    }
    let removed = 0;
    let orphanLen = 0;
    let usedLen = 0;
    if (idx) {
      for (const [rel, c] of oldMap) {
        const d = disk.get(rel);
        if (!d) { removed++; orphanLen += c.len || 0; }
        else if (!same(c, d)) orphanLen += c.len || 0; // заменённый — дыра
      }
      usedLen = reuse.reduce((s, c) => s + (c.len || 0), 0);
    }

    // Потоковое заполнение: файлы идут окнами в порядке обхода (окно =
    // чтение → выкладка в виртуальную ФС → дописывание контейнера). Окно
    // держит память в узде: раньше ВСЕ свежие байты копились в буфер
    // diskBytes до записи (боевой пример — ~740 МБ в памяти), теперь в
    // памяти ровно одно окно (24 МБ / 256 файлов).
    const MAX_READ = 8 * 1024 * 1024;         // крупное прочтение кэш-кусков
    const WINDOW_BYTES = 24 * 1024 * 1024;
    const WINDOW_FILES = 256;

    // Порядок обхода с источником: c!=null — из кэша (offset/len в индексе).
    let freshCount = 0;
    let freshEstimate = 0;
    const items = entries.map((e) => {
      const c = oldMap.get(e.rel);
      if (idx && c && same(c, e)) return { e, c };
      freshCount++; freshEstimate += e.size || 0;
      return { e, c: null };
    });

    // Режим записи определяется ДО чтения — перекомпакция по доле «дыр».
    // Прежде сломанный кусок контейнера форсил компакцию; в потоковом пути
    // байты берутся с диска и дописываются в конец — место вернёт ближайшая
    // компакция по ORPHAN_RATIO (кирпич след. refresh'а посчитает эти дыры).
    const fullWrite = !store ? false : (!idx || orphanLen > ORPHAN_RATIO * (usedLen + orphanLen));

    // Квота — до чтения: оценка по метаданным (size), как раньше по факту.
    let quotaSkip = false;
    if (store && (fullWrite || freshCount > 0 || removed > 0)) {
      try { await store.ensurePersisted?.(); } catch { /* кэш не обязан жить */ }
      try {
        const st = await store.stats?.();
        if (st && st.quota > 0 && st.quota - st.usage < (freshEstimate + 1024) * QUOTA_HEADROOM) {
          quotaSkip = true;
          host.warn(`локальный кэш: мало места (свободно ${st.quota - st.usage} байт, нужно ~${freshEstimate}) — кэш папки не обновлялся`);
        }
      } catch { /* stats недоступна — пишем как раньше */ }
    }

    const windows = [];
    {
      // Файлы, уже лежащие в виртуальной ФС с теми же size+mtime: байты не
      // читаются ни с диска, ни из контейнера, в ФС не выкладываются заново.
      // Запись индекса при этом остаётся прежней (переносится как есть).
      let cur = [];
      let curBytes = 0;
      for (const it of items) {
        const k = known && known.get(it.e.rel);
        it.skip = !!k && sameMeta(k, it.e) && (!store || (!fullWrite && !!it.c && same(it.c, it.e)));
        cur.push(it);
        curBytes += it.e.size || 0;
        if (cur.length >= WINDOW_FILES || curBytes >= WINDOW_BYTES) { windows.push(cur); cur = []; curBytes = 0; }
      }
      if (cur.length) windows.push(cur);
    }

    let readFail = 0;
    let fillMs = 0;
    let hits = 0;
    let misses = 0;
    let unchanged = 0;          // уже лежали в виртуальной ФС — не трогали
    const files = [];            // новый индекс (ключ rel; порядок — обход)
    let nextOff = 0;
    let tmpName = null;
    let containerWriter = null;  // appendStream, если бэкенд умеет
    // Нечего дописывать — контейнер не открываем вовсе (пересчёт без изменений
    // не должен трогать OPFS).
    if (store && !quotaSkip && (fullWrite || freshCount > 0)) {
      if (fullWrite) {
        tmpName = container.replace(/\.bin$/, '.tmp');
        await store.remove(tmpName); // остаток прежней попытки: стрим не обрезает
        containerWriter = await store.appendStream?.(tmpName) || null;
      } else {
        nextOff = (await store.size(container)) || 0;
        containerWriter = await store.appendStream?.(container) || null;
      }
    }

    /** Дописать часть окна в контейнер (стрим или batch-append). */
    async function flushWrites(parts) {
      if (!parts.length) return;
      if (containerWriter) {
        for (const p of parts) {
          await containerWriter.write(p.bytes);
          files.push({ rel: p.rel, size: p.size, mtime: p.mtime, off: nextOff, len: p.bytes.byteLength });
          nextOff += p.bytes.byteLength;
        }
        return;
      }
      await store.append(tmpName || container, joinBytes(parts.map((p) => p.bytes)));
      for (const p of parts) {
        files.push({ rel: p.rel, size: p.size, mtime: p.mtime, off: nextOff, len: p.bytes.byteLength });
        nextOff += p.bytes.byteLength;
      }
    }

    const tRead = now();
    let writeBroken = false;
    try {
      for (const win of windows) {
        // 1. Кэш-куски окна: соседние сливаются в прочтения до MAX_READ.
        const relBytes = new Map();
        const fallbackRels = new Set();
        {
          const pending = win.filter((it) => it.c && !it.skip).map((it) => it.c).sort((a, b) => (a.off || 0) - (b.off || 0));
          const ranges = [];
          for (const c of pending) {
            const last = ranges[ranges.length - 1];
            const len = c.len || 0;
            if (last && last.off + last.len === (c.off || 0) && last.len + len <= MAX_READ) {
              last.parts.push(c); last.len += len;
            } else ranges.push({ off: c.off || 0, len, parts: [c] });
          }
          for (const g of chunk(ranges, Math.max(4, concurrency))) {
            let res;
            if (typeof store.readSlices === 'function') {
              // один File на весь батч кусков — без повторных getFileHandle/getFile
              const arr = await store.readSlices(container, g.map((r) => ({ offset: r.off, length: r.len })));
              res = g.map((r, i) => ({ r, bytes: arr && arr[i] && arr[i].byteLength === r.len ? arr[i] : null }));
            } else {
              res = await pool(concurrency, g, async (r) => {
                const bytes = await store.readSlice(container, r.off, r.len);
                return bytes && bytes.byteLength === r.len ? { r, bytes } : { r, bytes: null };
              });
            }
            for (const rr of res) {
              if (!rr) continue;
              if (!rr.bytes) { readFail += rr.r.parts.length; continue; }
              let o = 0;
              for (const p of rr.r.parts) { relBytes.set(p.rel, rr.bytes.subarray(o, o + (p.len || 0))); o += p.len || 0; }
            }
          }
        }
        // 2. Свежие (и нечитаемые из кэша) файлы окна — с диска.
        const diskItems = win.filter((it) => !it.skip && (!it.c || !relBytes.has(it.e.rel)));
        if (diskItems.length) {
          const skippedDisk = [];
          const res = await pool(concurrency, diskItems, async (it) => {
            try {
              return { it, bytes: await readBytes(it.e) };
            } catch (err) {
              skippedDisk.push({ rel: it.e.rel, msg: (err && err.message) || String(err) });
              return null;
            }
          });
          warnSkipped(host, skippedDisk);
          for (const r of res) {
            if (!r || !r.bytes) continue;
            if (r.it.c) fallbackRels.add(r.it.e.rel); // кэш-куск не прочитался
            relBytes.set(r.it.e.rel, r.bytes);
          }
        }
        // 3. Выкладка в виртуальную ФС и допуск к контейнеру — в порядке окна.
        const parts = [];
        const tFill = now();
        for (const it of win) {
          if (it.skip) {
            unchanged++;
            if (store && !quotaSkip) files.push({ ...it.c });
            continue;
          }
          const bytes = relBytes.get(it.e.rel);
          if (!bytes) continue;
          putFile(it.e.rel, bytes);
          if (it.c && !fallbackRels.has(it.e.rel)) hits++;
          else misses++;
          if (!store || quotaSkip) continue;
          if (it.c && !fullWrite) files.push({ ...it.c }); // без записи: старое место в контейнере
          else parts.push({ rel: it.e.rel, size: it.e.size, mtime: it.e.mtime, bytes });
        }
        await flushWrites(parts);
        fillMs += now() - tFill;
        // Уступаем кадр: окно — до 24 МБ выкладки в ФС, UI не должен вставать.
        await new Promise((r) => setTimeout(r, 0));
      }
      if (containerWriter) { await containerWriter.end(); containerWriter = null; }
    } catch (e) {
      writeBroken = true;
      host.warn(`кэш папки не обновлён (${e && e.message}) — данные не затронуты`);
      try { if (containerWriter) { await containerWriter.end?.(); containerWriter = null; } } catch { /* уже всё */ }
    }
    const readMs = Math.round(now() - tRead) - 0;

    if (fullWrite && !writeBroken && !quotaSkip && store) {
      try {
        await store.remove(container); // tmp ≠ контейнер по имени
        await store.move(tmpName, container);
      } catch (e) {
        writeBroken = true;
        try { await store.remove(tmpName); } catch { /* сухо */ }
        host.warn(`кэш папки не обновлён (${e && e.message}) — данные не затронуты`);
      }
    }
    // Индекс не переписываем, когда ничего не изменилось: запись 12k записей
    // в IndexedDB на каждом пересчёте — лишняя работа.
    const indexSame = !!idx && !fullWrite && misses === 0 && removed === 0;
    if (store && !writeBroken && !quotaSkip && canKv && files.length && !indexSame) {
      try {
        await store.kv.put(kvKey, {
          v: IDX_V, prefix, container, rev: ((idx && idx.rev) || 0) + 1, savedAt: Date.now(), files,
        });
        await store.enforceLimit?.();
      } catch (e) {
        host.warn(`индекс кэша папки не записан (${e && e.message}) — сам контейнер цел`);
      }
    }

    const mode = !store ? 'plain'
      : quotaSkip ? 'no-quota'
        : !idx ? 'full'
          : (misses || removed) ? 'cache+append' : 'cache';

    return {
      prefix,
      count: hits + misses + unchanged, // файлы, доступные скрипту
      hits,
      misses,
      unchanged,    // уже лежали в виртуальной ФС — байты не читались вовсе
      removed,
      mode,
      cached: !!idx, // индекс снапшота использовался для разбиения на hits/misses
      readFail,      // куски контейнера не прочитались → байты брались с диска
      readMs,        // чтение байтов (контейнер/диск)
      fillMs: Math.round(fillMs), // выкладка файлов в виртуальную ФС
      scanMs: 0,     // заполняет вызывающий (обход метаданных)
    };
  }

  // Refresh сериализуется: монтирование и первый запуск скрипта могу вызвать
  // его одновременно, а два параллельных построения контейнера пользуются
  // одним .tmp — без мьютекса оба падают.
  let refreshChain = Promise.resolve();
  function refreshSerialized(arg) {
    const run = refreshChain.then(() => refresh(arg));
    refreshChain = run.then(() => {}, () => {});
    return run;
  }

  return {
    backend: store ? store.kind : 'none',
    scanFsa,
    scanFiles,
    cachedList,
    refresh: refreshSerialized,
    /** Для панели (Э5): бэкенд локального слоя и доступность kv-индекса. */
    status: () => ({ backend: store ? store.kind : 'none', indexed: canKv }),
  };
}
