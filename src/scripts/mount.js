// mount.js — монтирование настоящих папок в виртуальную ФС скриптов (фаза Ф4).
//
// Зачем: скрипты Базиса ходят по ФС **синхронно** и по **настоящим** путям:
//   `SCRIPT_DIR + CONFIG_NAME` → `E:\Работа\...\Sudden\DXF_to_CNC_config.json`,
//   `cfgPP('outDir')`          → `E:/Работа/YandexDisk/ДАНАТА/DXF\...`.
// Браузер не даёт настоящей ФС синхронно, поэтому схема такая:
//
//   1. ПОДКЛЮЧЕНИЕ (действие пользователя, асинхронно):
//      Chrome/Edge — `showDirectoryPicker()` даёт `FileSystemDirectoryHandle`;
//      Firefox — `<input webkitdirectory>` даёт список `File` с относительными
//      путями. Пользователь указывает, под каким **настоящим** путём лежит папка
//      (`prefix`) — без него скрипт не найдёт свой конфиг по зашитому `SCRIPT_DIR`.
//   2. ЧТЕНИЕ (до запуска скрипта, асинхронно): папка обходится и её файлы
//      кладутся в виртуальную ФС под настоящими путями `prefix + относительный`.
//      Дальше скрипт читает их **синхронно**, как в Базисе.
//   3. ЗАПИСЬ (после запуска, асинхронно): файлы, которые скрипт изменил или
//      создал, помечены «грязными»; `flush()` пишет их обратно в подключённые
//      папки (FSA) — по длиннейшему совпавшему префиксу.
//   4. ЧТО НЕ ПОПАЛО В ПАПКУ (например, выгрузка в `ДАНАТА/DXF`, если её не
//      подключили) — остаётся в виртуальной ФС и уходит пользователю **zip-ом**
//      (см. ./zip.js): это основной способ забрать результат.
//
// Монтирований может быть несколько: один — папка скриптов (конфиг), второй —
// папка выгрузки (`ДАНАТА/DXF`). При совпадении выигрывает самый длинный префикс.

import { normalizePath, pathKey, baseName } from './paths.js';
import { createFolderSnapshot, diffScan } from './folder-snapshot.js';
import { createFsWatch, createRescanGate } from './fs-watch.js';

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

/** Нормализовать префикс папки: без завершающего слэша. */
function normPrefix(p) {
  const n = normalizePath(p || '');
  return n.length > 3 && n.endsWith('/') ? n.slice(0, -1) : n;
}

/** Относительный путь файла относительно префикса (с `/`). */
function relativeTo(prefix, path) {
  const p = normPrefix(prefix).toLowerCase();
  const n = normalizePath(path).toLowerCase();
  if (!n.startsWith(p + '/')) return null;
  return normalizePath(path).slice(normPrefix(prefix).length + 1);
}

/**
 * @param {object} opts
 *   vfs  — виртуальная ФС (скриптов)
 *   host — { log(text), warn(text) }
 */
export function createMounts({ vfs, host, put, snapshot, snapshotEnabled } = {}) {
  const mounts = new Map();     // key(префикс) → mount
  const dirty = new Map();      // key(путь) → { path, bytes }
  const deletes = new Map();    // key(путь) → { path } — файлы, переименованные скриптом

  /**
   * Цели перечитывания для префикса: точное совпадение ИЛИ самый длинный
   * монтированный префикс-предок. Скрипт может лежать во вложенной папке
   * (`…/Sudden/lib/x.js`) — папка `lib` сама не смонтирована, но покрывается
   * монтированием `…/Sudden`. Без этого перечитывание молча находит 0 целей
   * и запуск идёт по устаревшему снимку (аудит uiux2, P1-2).
   */
  function partialTargets(prefix) {
    const p = normPrefix(prefix).toLowerCase();
    const exact = mounts.get(pathKey(normPrefix(prefix)));
    if (exact) return [exact];
    let best = null;
    for (const m of mounts.values()) {
      const mp = normPrefix(m.prefix).toLowerCase();
      if ((p + '/').startsWith(mp + '/') && (!best || mp.length > normPrefix(best.prefix).length)) best = m;
    }
    return best ? [best] : [];
  }

  // FileSystemObserver (Chromium): папка изменилась на диске → фоновый
  // рескан ТОЛЬКО этой папки (см. fs-watch.js). Полный перескан всех папок
  // ради одного файла — больше не нужен.
  let fsWatch = null; // создаётся позже (manager объявлен ниже)

  // Антишторм облачного синхронизатора (Яндекс.Диск волнами трогает десятки
  // файлов → без шлюза ресканы шли подряд без паузы): одна волна = один скан,
  // кулдаун 30 с на папку; события во время скана — один хвостовой скан.
  const FS_RESCAN_COOLDOWN_MS = 30000;
  const fsGates = new Map(); // key → createRescanGate

  function onFsChange(key) {
    const m = mounts.get(key);
    if (!m || m.kind !== 'fsa' || !m.handle) return;
    let gate = fsGates.get(key);
    if (!gate) {
      gate = createRescanGate({ cooldownMs: FS_RESCAN_COOLDOWN_MS, fire: () => fsRefresh(m.prefix) });
      fsGates.set(key, gate);
    }
    gate.event();
  }

  function fsRefresh(prefix) {
    // без force: diff по size+mtime найдёт единственные изменившиеся файлы
    // (mode cache+append); force перезаписывал бы весь OPFS-контейнер заново
    return manager.refresh(prefix).then((rep) => {
      if (host) host.log(`папка обновилась на диске: ${prefix}` +
        (rep && rep.count != null ? ` (${rep.count} файлов)` : ''));
      if (host && typeof host.onMountsChanged === 'function') { try { host.onMountsChanged(prefix); } catch (e) { /* панель */ } }
    });
  }


  // Быстрый путь перечитывания (folder-snapshot.js): метаданные
  // без чтения содержимого + байты неизменённых файлов из локального кэша
  // (OPFS-контейнер + IDB-индекс). snapshot === null — явно выключить;
  // undefined — создать свой общий store (src/store/opfs.js).
  // snapshotEnabled() — рантайм-флажок (панель, settings.cacheFolder):
  // проверяется на КАЖДОМ refresh — переключение без перезагрузки страницы.
  let snapP = null;
  const getSnap = () => {
    if (!snapP) {
      snapP = (snapshot === null)
        ? Promise.resolve(null)
        : createFolderSnapshot({ host, store: snapshot || undefined })
            .catch((e) => {
              if (host) host.warn(`быстрый кэш папок не поднялся: ${e && e.message}`);
              return null;
            });
    }
    return snapP;
  };
  // Глушилка «грязности»: файлы, которые кладёт сам монтаж (чтение папки на диск),
  // не считаются изменёнными скриптом — иначе flush записал бы их обратно.
  let quiet = 0;
  const putFile = (p, data) => {
    quiet++;
    try { return (put || ((pp, dd) => vfs.put(pp, dd)))(p, data); } finally { quiet--; }
  };

  /** Монтирование, покрывающее путь (самый длинный префикс). */
  function mountFor(path) {
    const n = normalizePath(path).toLowerCase();
    let best = null;
    for (const m of mounts.values()) {
      const p = m.prefix.toLowerCase();
      if (!n.startsWith(p + '/')) continue;
      if (!best || p.length > best.prefix.length) best = m;
    }
    return best;
  }

  /** Записать байты в handle-дерево (создавая папки по пути). */
  async function writeToHandle(rootHandle, rel, bytes) {
    const segs = rel.split('/').filter(Boolean);
    if (!segs.length) return false;
    let dir = rootHandle;
    for (let i = 0; i < segs.length - 1; i++) {
      dir = await dir.getDirectoryHandle(segs[i], { create: true });
    }
    const fh = await dir.getFileHandle(segs[segs.length - 1], { create: true });
    const w = await fh.createWritable();
    await w.write(bytes);
    await w.close();
    return true;
  }

  /** Удалить файл из handle-дерева. */
  async function removeFromHandle(rootHandle, rel) {
    const segs = rel.split('/').filter(Boolean);
    if (!segs.length) return false;
    let dir = rootHandle;
    for (let i = 0; i < segs.length - 1; i++) {
      dir = await dir.getDirectoryHandle(segs[i]);
    }
    await dir.removeEntry(segs[segs.length - 1]);
    return true;
  }

  /**
   * Рекурсивно собрать метаданные всех файлов handle-папки: [{rel, size,
   * mtime, file}]. Байты НЕ читаются — их читает вызывающий и только для
   * новых/изменившихся файлов (diff по size+mtime).
   *
   * Обход УСТОЙЧИВ: файл может исчезнуть или оказаться недоступным между
   * выбором папки и чтением (Chromium бросает `NotFoundError`: «A requested file
   * or directory could not be found…»). Такой элемент пропускаем с предупреждением —
   * иначе не подключалась бы папка целиком из-за одного файла. Предупреждения
   * копятся в `skipped` и выводятся ОДНОЙ строкой (тысячи warn-строк — сами по
   * себе нагрузка и спам).
   */
  async function walkHandle(dirHandle, prefixRel, out, skipped = null, top = true) {
    const skip = skipped || [];
    let entries;
    try {
      entries = [];
      for await (const entry of dirHandle.values()) entries.push(entry);
    } catch (e) {
      if (host) host.warn(`папка не читается полностью (${prefixRel || 'корень'}): ${e && e.message}`);
      return out;
    }
    for (const entry of entries) {
      const rel = prefixRel ? `${prefixRel}/${entry.name}` : entry.name;
      try {
        if (entry.kind === 'directory') {
          await walkHandle(entry, rel, out, skip, false);
        } else {
          const file = await entry.getFile();
          out.push({ rel, size: file.size, mtime: file.lastModified, file });
        }
      } catch (e) {
        skip.push({ rel, msg: (e && e.message) || String(e) });
      }
    }
    if (top) warnSkipped(host, skip);
    return out;
  }

  /** Убрать файл из виртуальной ФС (исчез с диска) — без хуков записи. */
  const removeFile = (p) => { if (vfs && typeof vfs.remove === 'function') vfs.remove(p); };

  /**
   * Применить результат обхода: удалить из ФС пропавшие с диска файлы и
   * запомнить новое состояние (`m.index`) — по нему следующий пересчёт
   * поймёт, что изменилось, без чтения байтов.
   */
  function applyScan(m, entries, diff, putRels) {
    for (const rel of diff.removed) {
      m.files.delete(pathKey(rel));
      removeFile(normalizePath(`${m.prefix}/${rel}`));
    }
    const fresh = new Set();
    for (const e of diff.added) fresh.add(e.rel);
    for (const e of diff.changed) fresh.add(e.rel);
    const next = new Map();
    for (const e of entries) {
      if (!m.files.has(pathKey(e.rel))) continue;              // не прочитался — перечитаем потом
      if (fresh.has(e.rel) && !putRels.has(e.rel)) continue;   // чтение упало
      next.set(e.rel, { size: e.size, mtime: e.mtime });
    }
    m.index = next;
  }

  /** Часы замера (в браузере — performance, в node-тестах — Date). */
  function now() {
    try { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); } catch (e) { return Date.now(); }
  }

  /** Быстрый путь: метаданные + кэш (folder-snapshot.js). */
  async function refreshSnap(m, snap, force = false) {
    const tScan = now();
    const entries = m.kind === 'fsa'
      ? await snap.scanFsa(m.handle)
      : snap.scanFiles(m.sources);
    const scanMs = Math.round(now() - tScan);
    const readBytes = m.kind === 'fsa'
      ? async (e) => new Uint8Array(await (await e.handle.getFile()).arrayBuffer())
      : async (e) => new Uint8Array(await e.file.arrayBuffer());
    // Инкрементальный пересчёт: что уже лежит в виртуальной ФС с теми же
    // size+mtime — не трогаем (ни чтения байтов, ни повторной выкладки).
    const diff = diffScan(m.index, entries);
    const putRels = new Set();
    const res = await snap.refresh({
      prefix: m.prefix,
      entries,
      readBytes,
      force,
      known: force ? null : m.index,
      putFile: (rel, bytes) => {
        const full = normalizePath(`${m.prefix}/${rel}`);
        m.files.set(pathKey(rel), { rel, bytes, path: full });
        putFile(full, bytes);
        putRels.add(rel);
      },
    });
    applyScan(m, entries, diff, putRels);
    m.snapshot = { hits: res.hits, misses: res.misses, mode: res.mode, cached: res.cached, at: Date.now() };
    if (host) {
      // Обход метаданных идёт ПЕРЕД каждым запуском скрипта — его время видно
      // отдельно от чтения байтов (кэш/диск), иначе непонятно, где тормозит.
      host.log(`${m.prefix}: файлов ${res.count}, без изменений ${diff.unchanged.length}, из кэша ${res.hits}, с диска ${res.misses}`
        + (diff.removed.length ? `, исчезло ${diff.removed.length}` : '')
        + ` [${res.mode}] обход ${scanMs} мс, чтение ${res.readMs} мс, укладка ${res.fillMs} мс`
        + (res.readFail ? `, кэш не прочитан: ${res.readFail} файлов с диска` : ''));
    }
    return {
      prefix: m.prefix, count: res.count, cached: res.cached, mode: res.mode,
      hits: res.hits, misses: res.misses,
      added: diff.added.length, changed: diff.changed.length,
      removed: diff.removed.length, unchanged: diff.unchanged.length,
    };
  }

  /** Фолбэк (снапшот не поднялся): обход метаданных + чтение ТОЛЬКО изменений. */
  async function refreshPlain(m) {
    let entries = [];
    if (m.kind === 'fsa') {
      entries = await walkHandle(m.handle, '', []);
    } else {
      for (const s of m.sources) {
        entries.push({ rel: s.rel, size: s.file.size, mtime: s.file.lastModified, file: s.file });
      }
    }
    const diff = diffScan(m.index, entries);
    const putRels = new Set();
    const failed = [];
    for (const e of [...diff.added, ...diff.changed]) {
      try {
        const bytes = new Uint8Array(await e.file.arrayBuffer());
        const full = normalizePath(`${m.prefix}/${e.rel}`);
        m.files.set(pathKey(e.rel), { rel: e.rel, bytes, path: full });
        putFile(full, bytes);
        putRels.add(e.rel);
      } catch (err) {
        failed.push({ rel: e.rel, msg: (err && err.message) || String(err) });
      }
    }
    warnSkipped(host, failed);
    applyScan(m, entries, diff, putRels);
    return {
      prefix: m.prefix, count: m.files.size, cached: false, mode: 'plain',
      added: diff.added.length, changed: diff.changed.length,
      removed: diff.removed.length, unchanged: diff.unchanged.length,
    };
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Один обход: снапшот-кэш, иначе полное чтение. Запоминает отчёт в mount. */
  async function refreshOne(m, snap, force) {
    let rep;
    if (snap && (m.kind === 'fsa' || m.kind === 'files')) {
      try {
        rep = await refreshSnap(m, snap, force);
      } catch (e) {
        if (host) host.warn(`снапшот не удался (${e && e.message}) — полное перечитывание`);
        rep = await refreshPlain(m);
      }
    } else {
      rep = await refreshPlain(m);
    }
    m.lastReport = rep;
    m.refreshedAt = Date.now();
    m.lazy = false;
    return rep;
  }

  const manager = {
    /** Подключить папку по File System Access API. */
    async addFsa(prefix, handle, options = {}) {
      const p = normPrefix(prefix);
      if (!handle) throw new Error('не передан handle папки');
      const mount = { prefix: p, kind: 'fsa', handle, writable: options.writable !== false, files: new Map(), index: new Map() };
      mounts.set(pathKey(p), mount);
      // Восстановление после перезагрузки: дерево/список файлов сразу из
      // кэша (IDB-индекс снапшота, без обхода диска). Байты в VFS и проверка
      // изменений — перед запуском скрипта (recalcFolders) или по ⟳.
      const cacheOff = snapshot === null || (snapshotEnabled ? !snapshotEnabled() : false);
      if (options.lazy && !cacheOff) {
        try {
          const snap = await getSnap();
          const list = snap && snap.cachedList ? await snap.cachedList(p) : null;
          if (list && list.length) {
            for (const e of list) {
              mount.files.set(pathKey(e.rel), { rel: e.rel, path: normalizePath(`${p}/${e.rel}`), bytes: null });
            }
            mount.lazy = true;
            mount.lastReport = { prefix: p, count: list.length, cached: true, mode: 'lazy', hits: 0, misses: 0, added: 0, changed: 0, removed: 0, unchanged: 0 };
            mount.refreshedAt = 0;
            if (host) host.log(`${p}: список из кэша, файлов ${list.length} (обход диска — перед запуском или ⟳)`);
            if (fsWatch) fsWatch.watch(pathKey(p), handle);
            return mount;
          }
        } catch (e) { /* кэша нет/не прочитался — обычный полный обход ниже */ }
      }
      await manager.refresh(p);
      // диск изменился → папка перечитается сама (см. fs-watch)
      if (fsWatch) fsWatch.watch(pathKey(p), handle);
      return mount;
    },

    /**
     * Подключить папку по списку файлов (Firefox, `webkitdirectory`).
     * `files` — File[] с `webkitRelativePath`; первая сегмента пути — имя папки,
     * её отбрасываем (относительный путь — внутри папки).
     */
    async addFiles(prefix, files) {
      const p = normPrefix(prefix);
      const mount = { prefix: p, kind: 'files', handle: null, files: new Map(), index: new Map(), sources: [] };
      for (const f of files || []) {
        const rel = String(f.webkitRelativePath || f.name || '').replace(/\\/g, '/');
        const parts = rel.split('/');
        const inside = parts.length > 1 ? parts.slice(1).join('/') : rel;
        mount.sources.push({ rel: inside, file: f });
      }
      mounts.set(pathKey(p), mount);
      await manager.refresh(p);
      return mount;
    },

    /** Отключить монтирование. */
    unmount(prefix) {
      const k = pathKey(normPrefix(prefix));
      const m = mounts.get(k);
      // Снять байты папки с виртуальной ФС: иначе 700+ МБ файлов папки
      // остаются в heap после «Забыть папку»/смены папки скриптов.
      if (m) {
        const low = normPrefix(m.prefix).toLowerCase();
        for (const f of m.files.values()) removeFile(f.path);
        for (const [dk, d] of [...dirty]) {
          const p = pathKey(d.path || '');
          if (p.startsWith(k) || String(d.path || '').toLowerCase().startsWith(low + '/')) dirty.delete(dk);
        }
        m.files.clear();
      }
      mounts.delete(k);
      if (fsWatch) fsWatch.unwatch(k);
      const gate = fsGates.get(k);
      if (gate) { gate.dispose(); fsGates.delete(k); }
      return !!m;
    },

    /** Файлы подключённой папки с путями относительно её префикса. */
    files(prefix) {
      const m = mounts.get(pathKey(normPrefix(prefix)));
      if (!m) return [];
      return [...m.files.values()].map((f) => ({ rel: f.rel, path: f.path, bytes: f.bytes }));
    },

    /** Список подключённых папок (для панели). */
    list() {
      return [...mounts.values()].map((m) => ({
        prefix: m.prefix,
        kind: m.kind,
        count: m.files.size,
        writable: m.kind === 'fsa' && m.writable !== false,
      }));
    },

    /**
     * Перечитать папку с диска и положить файлы в виртуальную ФС под настоящими
     * путями (`prefix + относительный`). Вызывается ДО запуска скрипта — тогда
     * скрипт читает конфиги синхронно, как в Базисе.
     *
     * Быстрый путь (`folder-snapshot.js`): метаданные без чтения содержимого,
     * неизменённые файлы — из локального кэша (OPFS). Повторные перечитывания
     * большой папки ускоряются в разы; новые/изменённые файлы читаются с диска
     * как раньше. `options.force` — игнорировать снапшот и перечитать всё
     * (кнопка «⟳» в панели).
     */
    async refresh(prefix, options = {}) {
      const force = options.force === true;
      // Бюджет ожидания: обход большой папки (12 000 файлов) идёт секунды,
      // и запуск скрипта столько ждать не должен. Не успели — отдаём прошлый
      // снимок, а обход доигрывается в фоне к следующему запуску.
      const budget = Number.isFinite(options.budget) ? Math.max(0, options.budget) : Infinity;
      // Совсем недавно уже обходили — второй обход подряд ничего не даёт,
      // а скрипты часто запускают цепочкой. Свежесть: maxAge мс.
      const maxAge = Number.isFinite(options.maxAge) ? Math.max(0, options.maxAge) : Infinity;
      const cacheOff = snapshot === null || (snapshotEnabled ? !snapshotEnabled() : false);
      const targets = prefix
        ? partialTargets(prefix)
        : [...mounts.values()];
      const snap = await (cacheOff ? Promise.resolve(null) : getSnap());
      const report = [];
      for (const m of targets) {
        if (!force && maxAge !== Infinity && m.refreshedAt && Date.now() - m.refreshedAt < maxAge) {
          report.push({ ...(m.lastReport || { prefix: m.prefix }), skipped: true });
          continue;
        }
        // Принудительное перечитывание не должно «прокатиться» на чужом
        // некэшевом обходе: дожидаемся его и запускаем свой, полный.
        if (force && m.pending) { try { await m.pending; } catch (e) { /* ниже свой обход */ } }
        // Уже идёт обход этой папки — второй не запускаем, ждём тот же.
        // Причём не ждём вовсе: прошлый запуск уже пошёл по старому снимку,
        // и ещё 400 мс ожидания ничего не изменят — только задержат цепочку
        // запусков (мастер → выгрузка → CNC).
        const inFlight = !!m.pending;
        let job = m.pending;
        if (!job) {
          job = refreshOne(m, snap, force);
          m.pending = job;
          job.then(() => {}, () => {}).finally(() => { if (m.pending === job) m.pending = null; });
        }
        let done = false;
        const wait = inFlight && budget !== Infinity ? 0 : budget;
        if (wait === Infinity) done = await job.then(() => true, () => true);
        else done = await Promise.race([job.then(() => true, () => true), sleep(wait).then(() => false)]);
        if (done) report.push(m.lastReport || { prefix: m.prefix, background: false });
        else report.push({ prefix: m.prefix, background: true, count: (m.lastReport && m.lastReport.count) || 0 });
      }
      return report;
    },

    /** Покрывает ли подключённая папка путь (сам префикс или его предок). */
    covers(prefix) {
      return partialTargets(prefix).length > 0;
    },

    /** Покрывает ли подключённая (writable) папка путь — flush попадёт на диск. */
    flushable(path) {
      const m = mountFor(path);
      return !!(m && m.kind === 'fsa' && m.writable !== false && relativeTo(m.prefix, normalizePath(path)));
    },

    /** Пометить файл изменённым скриптом (вызывается из виртуальной ФС). */
    markDirty(path, bytes) {
      const n = normalizePath(path);
      dirty.set(pathKey(n), { path: n, bytes: bytes || vfs.bytes(n) });
    },

    /** Переименование скриптом: новый файл — «грязный», старый — на удаление. */
    markRename(src, dst) {
      manager.markDirty(dst, vfs.bytes(dst));
      deletes.set(pathKey(src), { path: normalizePath(src) });
    },

    /** Файлы, записанные скриптом (для zip-выгрузки). */
    outputs() {
      return [...dirty.values()].map((d) => ({ path: d.path, bytes: d.bytes || new Uint8Array(0) }));
    },

    clearOutputs() { dirty.clear(); deletes.clear(); },

    /**
     * Записать изменённые файлы обратно в подключённые папки.
     * Файлы вне подключённых папок остаются в виртуальной ФС (их забирает zip).
     */
    async flush() {
      const written = [];
      const skipped = [];
      for (const d of dirty.values()) {
        const m = mountFor(d.path);
        if (!m || m.kind !== 'fsa' || m.writable === false) { skipped.push(d.path); continue; }
        const rel = relativeTo(m.prefix, d.path);
        if (!rel) { skipped.push(d.path); continue; }
        try {
          await writeToHandle(m.handle, rel, d.bytes || new Uint8Array(0));
          written.push(d.path);
        } catch (e) {
          skipped.push(d.path);
          if (host) host.warn(`не удалось записать ${d.path}: ${e && e.message}`);
        }
      }
      for (const d of deletes.values()) {
        const m = mountFor(d.path);
        if (!m || m.kind !== 'fsa' || m.writable === false) continue;
        const rel = relativeTo(m.prefix, d.path);
        if (!rel) continue;
        try {
          await removeFromHandle(m.handle, rel);
        } catch (e) {
          if (host) host.warn(`не удалось удалить ${d.path}: ${e && e.message}`);
        }
      }
      return { written, skipped };
    },

    /**
     * Поиск файла по имени — запасной путь, когда точный путь неизвестен
     * (папку подключили, а скрипт ищет файл в другом месте).
     */
    resolveMissing(path) {
      const want = baseName(path).toLowerCase();
      if (!want) return null;
      for (const m of mounts.values()) {
        for (const f of m.files.values()) {
          if (f.bytes && baseName(f.rel).toLowerCase() === want) return f.bytes;
        }
      }
      return null;
    },
  };

  // Менеджер сам следит за записью в виртуальную ФС: без этого монтирование,
  // созданное вне движка (в тестах или в отдельном скрипте), не знало бы, какие
  // файлы изменил скрипт. Движок переопределяет хуки своими (см. runtime.js) —
  // там они ведут себя так же, но с общей «тихой» фазой.
  if (vfs && typeof vfs.setHooks === 'function') {
    vfs.setHooks({
      onWrite: (p, bytes) => { if (!quiet) manager.markDirty(p, bytes); },
      onRename: (src, dst) => { if (!quiet) manager.markRename(src, dst); },
      resolveMissing: (p) => manager.resolveMissing(p),
    });
  }

  // Наблюдение за диском (FileSystemObserver) — по папкам, подключённым через
  // showDirectoryPicker(); watcher создаётся здесь, где уже виден manager.
  fsWatch = createFsWatch({ onChange: onFsChange });

  return manager;
}
