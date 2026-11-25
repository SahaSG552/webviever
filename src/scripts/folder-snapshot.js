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

// Батч дописки: 32 МБ или 512 файлов — каждый append открывает/закрывает
// writable-стрим, на 12 тыс. файлов мелкие батчи превращаются в минуты.
const APPEND_BYTES = 32 * 1024 * 1024;
const APPEND_FILES = 512;
const chunkBytes = (arr) => {
  const out = [];
  let g = [];
  let sz = 0;
  for (const p of arr) {
    g.push(p);
    sz += p.bytes.byteLength;
    if (sz >= APPEND_BYTES || g.length >= APPEND_FILES) { out.push(g); g = []; sz = 0; }
  }
  if (g.length) out.push(g);
  return out;
};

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
    const metas = await pool(concurrency, raw, async (x) => {
      try {
        const f = await x.handle.getFile();
        return { rel: x.rel, size: f.size, mtime: f.lastModified, handle: x.handle };
      } catch (e) {
        host.warn(`пропущен недоступный файл ${x.rel}: ${e && e.message}`);
        return null;
      }
    });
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
   * Перечитать папку: неизменённые файлы — из кэша, новые/изменённые — с
   * диска; всё выкладывается в виртуальную ФС через putFile (тот же контракт,
   * что у старого простого пути). Контейнер и индекс обновляются только при
   * реальных изменениях.
   *
   * @returns {{prefix, count, hits, misses, removed, mode, cached}}
   *   mode: 'cache' — всё из кэша; 'cache+append' — кэш + добавлено с диска;
   *   'full' — новый контейнер с нуля; 'plain' — без локального хранилища;
   *   'no-quota' — кэш не обновлён, не хватило квоты.
   */
  async function refresh({ prefix, entries, readBytes, putFile, force = false }) {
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

    // 1. Чтение: reuse — из контейнера, fresh — с диска, параллельно; выкладка
    // в виртуальную ФС — СТРОГО в порядке обхода (как в старом пути: порядок
    // заполнения m.files виден в дереве скриптов). Ошибки — по файлу.
    // Соседние куски контейнера сливаются в крупные прочтения (до 8 МБ) —
    // вместо тысячи readSlice выходит несколько десятков.
    const MAX_READ = 8 * 1024 * 1024;
    const cacheBytes = new Map(); // rel → bytes (те же байты пригодятся контейнеру)
    let readFail = 0;
    const tRead = now();
    {
      const pending = reuse.slice().sort((a, b) => (a.off || 0) - (b.off || 0));
      const ranges = [];
      for (const c of pending) {
        const last = ranges[ranges.length - 1];
        const len = c.len || 0;
        if (last && last.off + last.len === (c.off || 0) && last.len + len <= MAX_READ) {
          last.parts.push(c);
          last.len += len;
        } else {
          ranges.push({ off: c.off || 0, len, parts: [c] });
        }
      }
      for (const g of chunk(ranges, Math.max(4, concurrency))) {
        const res = await pool(concurrency, g, async (r) => {
          const bytes = await store.readSlice(container, r.off, r.len);
          return bytes && bytes.byteLength === r.len ? { r, bytes } : { r, bytes: null };
        });
        for (const rr of res) {
          if (!rr) continue;
          if (!rr.bytes) { readFail += rr.r.parts.length; continue; }
          let o = 0;
          for (const p of rr.r.parts) {
            cacheBytes.set(p.rel, rr.bytes.subarray(o, o + (p.len || 0)));
            o += p.len || 0;
          }
        }
      }
    }
    const freshAll = fresh.slice();
    for (const c of reuse) {
      if (!cacheBytes.has(c.rel)) {
        const d = disk.get(c.rel);
        if (d) freshAll.push(d); // кусок контейнера не прочитался — берём с диска
      }
    }

    const readMs = Math.round(now() - tRead);
    const tFill = now();
    const diskBytes = new Map(); // rel → {rel, size, mtime, bytes}
    for (const g of chunk(freshAll, Math.max(4, concurrency))) {
      const res = await pool(concurrency, g, async (e) => {
        try {
          const bytes = await readBytes(e);
          return { rel: e.rel, size: e.size, mtime: e.mtime, bytes };
        } catch (err) {
          host.warn(`пропущен недоступный файл ${e.rel}: ${err && err.message}`);
          return null;
        }
      });
      for (const r of res) {
        if (!r || !r.bytes) continue;
        diskBytes.set(r.rel, r);
      }
    }

    // Выкладка в виртуальную ФС — в порядке обхода, кэш и диск вперемешку.
    for (const e of entries) {
      const d = diskBytes.get(e.rel);
      if (d) { putFile(e.rel, d.bytes); continue; }
      const c = cacheBytes.get(e.rel);
      if (c) putFile(e.rel, c);
    }

    const fillMs = Math.round(now() - tFill);
    const needsWrite = !!store && (!idx || freshAll.length > 0 || removed > 0 || readFail > 0);
    if (needsWrite && store) await store.ensurePersisted?.(); // снижает шанс выкидывания кэша
    let quotaSkip = false;
    if (needsWrite && store) {
      const newBytes = [...diskBytes.values()].reduce((s, r) => s + r.bytes.byteLength, 0);
      const st = await store.stats?.();
      if (st && st.quota > 0 && st.quota - st.usage < (newBytes + 1024) * QUOTA_HEADROOM) {
        quotaSkip = true;
        host.warn(`локальный кэш: мало места (свободно ${st.quota - st.usage} байт, нужно ~${newBytes}) — кэш папки не обновлялся`);
      }
    }

    if (needsWrite && !quotaSkip) {
      const compact = !!idx && orphanLen > ORPHAN_RATIO * (usedLen + orphanLen);
      try {
        if (!idx || compact || readFail) {
          // Полная перекомпакция: читаются только reuse-куски (свежие уже в
          // diskBytes), пишутся последовательно во временный контейнер, затем
          // атомарная замена.
          const tmp = container.replace(/\.bin$/, '.tmp');
          const plan = [];
          for (const [rel, e] of disk) {
            const d = diskBytes.get(rel);
            if (d) plan.push({ rel, size: e.size, mtime: e.mtime, bytes: d.bytes });
            else if (cacheBytes.has(rel)) plan.push({ rel, size: e.size, mtime: e.mtime, bytes: cacheBytes.get(rel) });
          }
          // порядок плана — порядок обхода, offsets детерминированы
          const files = [];
          let off = 0;
          await store.remove(tmp); // остаток прежней попытки: стрим не обрезает
          const writer = await store.appendStream?.(tmp);
          if (writer) {
            try {
              for (const p of plan) {
                await writer.write(p.bytes);
                files.push({ rel: p.rel, size: p.size, mtime: p.mtime, off, len: p.bytes.byteLength });
                off += p.bytes.byteLength;
              }
            } finally { await writer.end(); }
          } else {
            for (const g of chunkBytes(plan)) {
              await store.append(tmp, joinBytes(g.map((p) => p.bytes)));
              for (const p of g) {
                files.push({ rel: p.rel, size: p.size, mtime: p.mtime, off, len: p.bytes.byteLength });
                off += p.bytes.byteLength;
              }
            }
          }
          await store.remove(container); // tmp ≠ контейнер по имени
          await store.move(tmp, container);
          if (canKv) {
            await store.kv.put(kvKey, {
              v: IDX_V, prefix, container, rev: ((idx && idx.rev) || 0) + 1, savedAt: Date.now(), files,
            });
          }
        } else {
          // Инкремент: свежие байты — в конец существующего контейнера.
          let nextOff = (await store.size(container)) || 0;
          const files = reuse.map((c) => ({ ...c }));
          // порядок батчей — порядок обхода: Map disk построен из entries
          const ordered = [];
          for (const rel of disk.keys()) {
            const r = diskBytes.get(rel);
            if (r) ordered.push(r);
          }
          const writer = await store.appendStream?.(container);
          if (writer) {
            try {
              for (const r of ordered) {
                await writer.write(r.bytes);
                files.push({ rel: r.rel, size: r.size, mtime: r.mtime, off: nextOff, len: r.bytes.byteLength });
                nextOff += r.bytes.byteLength;
              }
            } finally { await writer.end(); }
          } else {
            for (const g of chunkBytes(ordered)) {
              await store.append(container, joinBytes(g.map((r) => r.bytes)));
              for (const r of g) {
                files.push({ rel: r.rel, size: r.size, mtime: r.mtime, off: nextOff, len: r.bytes.byteLength });
                nextOff += r.bytes.byteLength;
              }
            }
          }
          if (canKv) {
            await store.kv.put(kvKey, {
              v: IDX_V, prefix, container, rev: ((idx && idx.rev) || 0) + 1, savedAt: Date.now(), files,
            });
          }
        }
        await store.enforceLimit?.();
      } catch (e) {
        host.warn(`кэш папки не обновлён (${e && e.message}) — данные не затронуты`);
      }
    }

    const mode = !store ? 'plain'
      : quotaSkip ? 'no-quota'
        : !idx ? 'full'
          : (freshAll.length || removed) ? 'cache+append' : 'cache';

    return {
      prefix,
      count: cacheBytes.size + diskBytes.size,
      hits: cacheBytes.size,
      misses: diskBytes.size,
      removed,
      mode,
      cached: !!idx, // индекс снапшота использовался для разбиения на hits/misses
      readFail,      // куски контейнера не прочитались → байты брались с диска
      readMs,        // чтение байтов (контейнер/диск)
      fillMs,        // выкладка файлов в виртуальную ФС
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
    refresh: refreshSerialized,
    /** Для панели (Э5): бэкенд локального слоя и доступность kv-индекса. */
    status: () => ({ backend: store ? store.kind : 'none', indexed: canKv }),
  };
}
