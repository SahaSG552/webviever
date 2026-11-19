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
import { createFolderSnapshot } from './folder-snapshot.js';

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
   * Рекурсивно собрать все файлы handle-папки: [{rel, bytes}].
   *
   * Обход УСТОЙЧИВ: файл может исчезнуть или оказаться недоступным между
   * выбором папки и чтением (Chromium бросает `NotFoundError`: «A requested file
   * or directory could not be found…»). Такой элемент пропускаем с предупреждением —
   * иначе не подключалась бы папка целиком из-за одного файла.
   */
  async function walkHandle(dirHandle, prefixRel, out) {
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
          await walkHandle(entry, rel, out);
        } else {
          const file = await entry.getFile();
          const bytes = new Uint8Array(await file.arrayBuffer());
          out.push({ rel, bytes });
        }
      } catch (e) {
        if (host) host.warn(`пропущен недоступный файл ${rel}: ${e && e.message}`);
      }
    }
    return out;
  }

  /** Быстрый путь: метаданные + кэш (folder-snapshot.js). */
  async function refreshSnap(m, snap, force = false) {
    const entries = m.kind === 'fsa'
      ? await snap.scanFsa(m.handle)
      : snap.scanFiles(m.sources);
    const readBytes = m.kind === 'fsa'
      ? async (e) => new Uint8Array(await (await e.handle.getFile()).arrayBuffer())
      : async (e) => new Uint8Array(await e.file.arrayBuffer());
    m.files.clear();
    const res = await snap.refresh({
      prefix: m.prefix,
      entries,
      readBytes,
      force,
      putFile: (rel, bytes) => {
        const full = normalizePath(`${m.prefix}/${rel}`);
        m.files.set(pathKey(rel), { rel, bytes, path: full });
        putFile(full, bytes);
      },
    });
    m.snapshot = { hits: res.hits, misses: res.misses, mode: res.mode, cached: res.cached, at: Date.now() };
    if (host && res.mode !== 'cache') {
      host.log(`${m.prefix}: файлов ${res.count}, из кэша ${res.hits}, с диска ${res.misses}`
        + (res.removed ? `, исчезло ${res.removed}` : '') + ` [${res.mode}]`);
    }
    return { prefix: m.prefix, count: res.count, cached: res.cached, mode: res.mode, hits: res.hits, misses: res.misses, removed: res.removed };
  }

  /** Фолбэк (снапшот не поднялся): полный обход и чтение, как было. */
  async function refreshPlain(m) {
    let files = [];
    if (m.kind === 'fsa') {
      files = await walkHandle(m.handle, '', []);
    } else {
      for (const s of m.sources) {
        try {
          files.push({ rel: s.rel, bytes: new Uint8Array(await s.file.arrayBuffer()) });
        } catch (e) {
          if (host) host.warn(`не удалось прочитать ${s.rel}: ${e && e.message}`);
        }
      }
    }
    m.files.clear();
    for (const f of files) {
      const full = normalizePath(`${m.prefix}/${f.rel}`);
      m.files.set(pathKey(f.rel), { rel: f.rel, bytes: f.bytes, path: full });
      putFile(full, f.bytes);
    }
    return { prefix: m.prefix, count: files.length, cached: false, mode: 'plain' };
  }

  const manager = {
    /** Подключить папку по File System Access API. */
    async addFsa(prefix, handle, options = {}) {
      const p = normPrefix(prefix);
      if (!handle) throw new Error('не передан handle папки');
      const mount = { prefix: p, kind: 'fsa', handle, writable: options.writable !== false, files: new Map() };
      mounts.set(pathKey(p), mount);
      await manager.refresh(p);
      return mount;
    },

    /**
     * Подключить папку по списку файлов (Firefox, `webkitdirectory`).
     * `files` — File[] с `webkitRelativePath`; первая сегмента пути — имя папки,
     * её отбрасываем (относительный путь — внутри папки).
     */
    async addFiles(prefix, files) {
      const p = normPrefix(prefix);
      const mount = { prefix: p, kind: 'files', handle: null, files: new Map(), sources: [] };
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
      mounts.delete(k);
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
      const cacheOff = snapshot === null || (snapshotEnabled ? !snapshotEnabled() : false);
      const targets = prefix
        ? [mounts.get(pathKey(normPrefix(prefix)))].filter(Boolean)
        : [...mounts.values()];
      const snap = await (cacheOff ? Promise.resolve(null) : getSnap());
      const report = [];
      for (const m of targets) {
        if (snap && (m.kind === 'fsa' || m.kind === 'files')) {
          try {
            report.push(await refreshSnap(m, snap, force));
            continue;
          } catch (e) {
            if (host) host.warn(`снапшот не удался (${e && e.message}) — полное перечитывание`);
          }
        }
        report.push(await refreshPlain(m));
      }
      return report;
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
          if (baseName(f.rel).toLowerCase() === want) return f.bytes;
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

  return manager;
}
