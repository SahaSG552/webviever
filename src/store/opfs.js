// src/store/opfs.js — постоянное локальное хранилище кэша: OPFS (opfs-tools)
// с фолбэком на IndexedDB-блобы и in-memory для тестов.
//
// СВОЙ интерфейс наверху — движок (opfs-tools/IDB/mem) подменяем за флагом,
// потребители (folder-snapshot, source-cache, tex-cache) знают только его:
//
//   const store = await createObjectStore(opts);
//     kind: 'opfs' | 'idb' | 'mem'
//     write(name, bytes)        — записать объект; метаданные — в IDB 'meta'
//     read(name) → Uint8Array|null — readSlice по умолчанию; ошибка = null (miss)
//     readSlice(name, off, len)
//     remove(name)
//     list() → [{name, size, at}]
//     stats() → {usage, quota}|null   (navigator.storage.estimate)
//     ensurePersisted() → boolean     (navigator.storage.persist, один раз)
//     evict(targetBytes) → string[]   (LRU из ./lru.js)
//
// Web Locks: OPFS одна на origin — вторая вкладка того же сайта ходит в тот же
// кэш. Записи — исключительная блокировка 'bv-store-w'; чтения без блокировки
// (запись атомарна: tmp + переименование; гонное чтение даёт miss, не порчу).
// Нет navigator.locks — работаем без него (одна вкладка).
//
// Ключи имён безопасности: /[^A-Za-z0-9._-]/ → '_'. Уникальность имени —
// забота вызывающего (ключи — хеши путей), хранилище коллизии не разруливает.
//
// Инвариант движка скриптов здесь не затрагивается: все методы асинхронные,
// синхронные пути скриптов в OPFS не ходят.

import { pickEvictions } from './lru.js';
import { idbGet, idbPut, idbDelete, idbGetAll } from './idb.js';

const CACHE_DB = 'bazis-viewer-cache';
const META_STORE = 'meta';
const BLOB_STORE = 'blobs';
const KV_STORE = 'kv';
const DB_OPTS = {
  version: 1,
  upgrade: (db) => {
    if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
    if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
    if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
  },
};

const saneName = (n) => String(n).replace(/[^A-Za-z0-9._-]/g, '_');

// Cache OPFS dir + file handles (reused between reads/writes). Earlier every
// readSlice did getDirectoryHandle+getFileHandle+getFile — thousands of FS hits.
let nativeDirP = null;
const nativeHandles = new Map();
function sanitizeNative(name) {
  return saneName(String(name).slice(String(name).lastIndexOf('/') + 1));
}
function nativeDir() {
  if (nativeDirP) return nativeDirP;
  nativeDirP = navigator.storage.getDirectory()
    .then((root) => root.getDirectoryHandle('bv-cache', { create: true }));
  nativeDirP.catch(() => { nativeDirP = null; });
  return nativeDirP;
}
function invalidateNative(name) { nativeHandles.delete(sanitizeNative(name)); }
function nativeHandle(name, create = false) {
  const base = sanitizeNative(name);
  let p = nativeHandles.get(base);
  if (!p) {
    p = nativeDir().then((dir) => dir.getFileHandle(base, { create }));
    nativeHandles.set(base, p);
    p.catch(() => { if (nativeHandles.get(base) === p) nativeHandles.delete(base); });
  } else if (create) {
    p = p.catch(() => nativeDir().then((dir) => dir.getFileHandle(base, { create: true })));
    nativeHandles.set(base, p);
  }
  return p;
}

/**
 * Родная запись через FileSystemWritableFileStream (createWritable).
 * Воркер opfs-tools пишет через FileSystemSyncAccessHandle — на больших
 * файлах (~700 МБ+) write падает с QuotaExceededError "No space available",
 * родной writer тот же объём пишет за ~2 c. Имена плоские (saneName).
 */
async function nativeWrite(path, bytes, { append = false } = {}) {
  const fh = await nativeHandle(path, true);
  const pos = append ? (await fh.getFile()).size : 0;
  const w = await fh.createWritable({ keepExistingData: append });
  try {
    const CH = 8 * 1024 * 1024;
    for (let off = 0; off < bytes.byteLength; off += CH) {
      const part = bytes.subarray(off, Math.min(off + CH, bytes.byteLength));
      await w.write({ type: 'write', position: pos + off, data: part });
    }
  } finally { await w.close(); }
}

/**
 * Нативный дескриптор файла кэша через закэшированный handle. В отличие от
 * reader'а opfs-tools (SyncAccessHandle в воркере) читает и ПОКА ОТКРЫТ
 * createWritable/appendStream — возвращает прежнее содержимое (дописка
 * живёт в swap до close).
 */
async function nativeFile(name) {
  return (await nativeHandle(name)).getFile();
}

export function opfsSupported() {
  return typeof navigator !== 'undefined'
    && navigator.storage
    && typeof navigator.storage.getDirectory === 'function';
}

/** Web Locks: исключительная запись / разделяемое чтение одного ключа. */
async function withLock(key, mode, fn) {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
  if (!locks || typeof locks.request !== 'function') return fn();
  return new Promise((resolve, reject) => {
    let settled = false;
    locks.request(`bv-${key}`, { mode }, (lock) => {
      // ровно один await-возвращающий вызов: резолв после fn()
      return Promise.resolve()
        .then(fn)
        .then((v) => { settled = true; resolve(v); })
        .catch((e) => { settled = true; reject(e); });
    }).catch((e) => { if (!settled) reject(e); });
  });
}

const idbOk = () => !!globalThis.indexedDB;

// ── бэкенды ──────────────────────────────────────────────────────────────

/**
 * OPFS-бэкенд поверх opfs-tools (import('opfs-tools'), только в браузере).
 * Запись — через tmp + переименование (атомарность для гонных чтений).
 */
async function opfsBackend({ importFn }) {
  const ot = await (importFn ? importFn() : import('opfs-tools'));
  const P = (n) => `/bv-cache/${saneName(n)}`;
  const tmpP = (n) => `/bv-cache/.tmp-${saneName(n)}`;
  // В браузере (есть OPFS) — родной writer; в тестах/не-браузере путь через ot.
  const writeBlob = async (path, bytes, append) => {
    if (opfsSupported()) return nativeWrite(path, bytes, { append });
    if (!append) { await ot.write(path, bytes); return true; }
    const f = ot.file(path);
    if (!(await f.exists())) { await ot.write(path, bytes); return true; }
    const w = await f.createWriter(); // at по умолчанию — конец файла
    try { await w.write(bytes); } finally { await w.close(); }
    return true;
  };
  return {
    kind: 'opfs',
    ot,
    async init() {
      try { await ot.dir('/bv-cache').create(); } catch { /* уже есть */ }
    },
    async write(name, bytes) {
      const target = P(name);
      const tmp = tmpP(name);
      try {
        await writeBlob(tmp, bytes, false);
        await ot.file(tmp).moveTo(ot.file(target));
      } catch (e) {
        // moveTo недоступен или упал — пишем напрямую (без атомарности)
        try { await ot.file(tmp).remove(); } catch { /* нет tmp */ }
        await writeBlob(target, bytes, false);
      }
      if (opfsSupported()) { invalidateNative(name); invalidateNative(tmp); }
      return true;
    },
    async read(name) {
      if (opfsSupported()) return new Uint8Array(await (await nativeFile(name)).arrayBuffer());
      const f = ot.file(P(name));
      if (await f.exists()) return new Uint8Array(await f.arrayBuffer());
      return null;
    },
    async readSlice(name, offset, length) {
      if (opfsSupported()) {
        const f = await nativeFile(name);
        if (offset >= f.size) return null;
        const buf = await f.slice(offset, Math.min(offset + length, f.size)).arrayBuffer();
        return new Uint8Array(buf);
      }
      const f = ot.file(P(name));
      if (!(await f.exists())) return null;
      const r = await f.createReader();
      try {
        const buf = await r.read(length, { at: offset });
        return buf ? new Uint8Array(buf) : null;
      } finally { try { await r.close(); } catch { /* уже закрыт */ } }
    },
    /** Батч-чтение кусков из ОДНОГО File (одно открытие handle на весь батч). */
    async readSlices(name, slices) {
      const list = slices || [];
      if (opfsSupported()) {
        const f = await nativeFile(name);
        const out = new Array(list.length);
        for (let i = 0; i < list.length; i++) {
          const s = list[i] || {};
          const off = s.offset !== undefined ? s.offset : (s.off || 0);
          const len = s.length !== undefined ? s.length : (s.len || 0);
          if (off >= f.size) { out[i] = null; continue; }
          out[i] = new Uint8Array(await f.slice(off, Math.min(off + len, f.size)).arrayBuffer());
        }
        return out;
      }
      const out = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        const s = list[i] || {};
        out[i] = await this.readSlice(name, s.offset !== undefined ? s.offset : (s.off || 0), s.length !== undefined ? s.length : (s.len || 0));
      }
      return out;
    },
    async remove(name) {
      if (opfsSupported()) {
        try { const dir = await nativeDir(); await dir.removeEntry(sanitizeNative(name)); } catch { /* уже нет */ }
        invalidateNative(name);
        return true;
      }
      const f = ot.file(P(name));
      if (await f.exists()) await f.remove();
      return true;
    },
    async size(name) {
      if (opfsSupported()) {
        try { return (await nativeFile(name)).size; } catch { return null; }
      }
      const f = ot.file(P(name));
      return (await f.exists()) ? await f.getSize() : null;
    },
    async append(name, bytes) {
      await writeBlob(P(name), bytes, true);
      return true;
    },
    /**
     * Один writable-стрим на всю сессию дописки: каждый append открывает/
     * закрывает поток и копирует контейнер (keepExistingData) — на тысячи
     * файлов это минуты. Возвращает {write(bytes), end()} или null
     * (фолбэк на побатчевый append). Вызывающий ОБЯЗАН вызвать end()
     * (в т.ч. по ошибке); блокировка 'store-w' держится до end().
     */
    async appendStream(name) {
      if (!opfsSupported()) return null;
      const fh = await nativeHandle(name, true);
      let pos = (await fh.getFile()).size;
      const w = await fh.createWritable({ keepExistingData: true });
      const CH = 8 * 1024 * 1024;
      return {
        async write(bytes) {
          for (let off = 0; off < bytes.byteLength; off += CH) {
            await w.write({ type: 'write', position: pos + off, data: bytes.subarray(off, Math.min(off + CH, bytes.byteLength)) });
          }
          pos += bytes.byteLength;
        },
        async end() { await w.close(); },
      };
    },
    async move(from, to) {
      const f = ot.file(P(from));
      if (await f.exists()) await f.moveTo(ot.file(P(to)));
      if (opfsSupported()) { invalidateNative(from); invalidateNative(to); }
      return true;
    },
  };
}

/** IDB-блобы: если OPFS нет (старый браузер, приватный режим). */
function idbBackend() {
  const putBlob = (name, bytes) => idbPut(CACHE_DB, BLOB_STORE, { bytes }, saneName(name), DB_OPTS);
  const getBlob = async (name) => {
    const r = await idbGet(CACHE_DB, BLOB_STORE, saneName(name), DB_OPTS);
    return r ? r.bytes : null;
  };
  return {
    kind: 'idb',
    async init() { return undefined; },
    async write(name, bytes) { await putBlob(name, bytes); return true; },
    async read(name) {
      const b = await getBlob(name);
      return b ? new Uint8Array(b) : null;
    },
    async readSlice(name, offset, length) {
      const b = await getBlob(name);
      if (!b) return null;
      return new Uint8Array(b).slice(offset, offset + length);
    },
    async remove(name) { await idbDelete(CACHE_DB, BLOB_STORE, saneName(name), DB_OPTS); return true; },
    async size(name) {
      const b = await getBlob(name);
      return b ? b.byteLength : null;
    },
    async append(name, bytes) {
      const existing = await getBlob(name);
      const cur = existing ? new Uint8Array(existing) : new Uint8Array(0);
      const next = new Uint8Array(cur.byteLength + bytes.byteLength);
      next.set(cur, 0); next.set(bytes, cur.byteLength);
      await putBlob(name, next);
      return true;
    },
    async move(from, to) {
      const b = await getBlob(from);
      if (!b) return true;
      await putBlob(to, new Uint8Array(b));
      await idbDelete(CACHE_DB, BLOB_STORE, saneName(from), DB_OPTS);
      return true;
    },
  };
}

/** Память (тесты и сценарий «всё недоступно» — сессия без персистентности). */
function memBackend() {
  const m = new Map();
  return {
    kind: 'mem',
    async init() { return undefined; },
    async write(name, bytes) { m.set(saneName(name), new Uint8Array(bytes)); return true; },
    async read(name) {
      const b = m.get(saneName(name));
      return b ? new Uint8Array(b) : null;
    },
    async readSlice(name, offset, length) {
      const b = m.get(saneName(name));
      if (!b) return null;
      return b.slice(offset, offset + length);
    },
    async remove(name) { m.delete(saneName(name)); return true; },
    async size(name) { const b = m.get(saneName(name)); return b ? b.byteLength : null; },
    async append(name, bytes) {
      const k = saneName(name);
      const cur = m.get(k);
      const base = cur ? cur : new Uint8Array(0);
      const next = new Uint8Array(base.byteLength + bytes.byteLength);
      next.set(base, 0); next.set(new Uint8Array(bytes), base.byteLength);
      m.set(k, next);
      return true;
    },
    async move(from, to) {
      const a = m.get(saneName(from));
      if (!a) return true;
      m.set(saneName(to), a);
      m.delete(saneName(from));
      return true;
    },
  };
}

/**
 * Создать хранилище кэша.
 * @param {object} [opts]
 *   backend   — явный выбор бэкенда: 'opfs'|'idb'|'mem' (иначе — по среде);
 *   importFn  — () => Promise<opfs-tools-модуль> (инъекция в тестах);
 *   maxBytes  — лимит суммарного размера для evict (по умолчанию 900 МБ);
 *   logger    — {warn(text)} (необязательно).
 */
export async function createObjectStore(opts = {}) {
  const logger = opts.logger || { warn() {} };
  let backend;
  const want = opts.backend;
  try {
    if (want === 'mem') backend = memBackend();
    else if (want === 'idb' && idbOk()) backend = idbBackend();
    else if (want === 'opfs' || (!want && opfsSupported())) backend = await opfsBackend(opts);
    else if (want && idbOk()) backend = idbBackend();
    else if (!want && idbOk()) backend = idbBackend();
    else backend = memBackend();
    await backend.init();
  } catch (e) {
    logger.warn(`OPFS недоступен (${e && e.message}) — фолбэк: ${idbOk() ? 'idb' : 'mem'}`);
    backend = idbOk() ? idbBackend() : memBackend();
    await backend.init();
  }

  // Метаданные (реестр объектов) — в IDB; нет IDB — в памяти сессии.
  // Сюда же пишутся {name, size, at} для LRU; 'protected' объекты не вытесняются.
  const memRecords = new Map();
  async function putRecord(name, record) {
    const r = { name: saneName(name), size: record.size || 0, at: record.at || Date.now(), protected: !!record.protected };
    if (idbOk()) {
      try { await idbPut(CACHE_DB, META_STORE, r, r.name, DB_OPTS); return; }
      catch (e) { logger.warn(`meta: ${e && e.message}`); }
    }
    memRecords.set(r.name, r);
  }
  async function records() {
    if (idbOk()) {
      try { return (await idbGetAll(CACHE_DB, META_STORE, DB_OPTS)) || []; }
      catch (e) { logger.warn(`meta: ${e && e.message}`); }
    }
    return [...memRecords.values()];
  }
  async function dropRecord(name) {
    const n = saneName(name);
    if (idbOk()) {
      try { await idbDelete(CACHE_DB, META_STORE, n, DB_OPTS); } catch (e) { logger.warn(`meta: ${e && e.message}`); }
    }
    memRecords.delete(n);
  }

  let persisted = null;
  return {
    kind: backend.kind,

    /** Записать объект + метаданные (исключительная блокировка). */
    async write(name, bytes, meta = {}) {
      const n = saneName(name);
      await withLock('store-w', 'exclusive', () => backend.write(n, bytes));
      await putRecord(n, { size: bytes ? bytes.byteLength : 0, at: Date.now(), ...meta });
      return true;
    },

    /** Прочитать объект целиком; miss/ошибка = null. */
    async read(name) {
      try { return await backend.read(saneName(name)); }
      catch (e) { return null; }
    },

    /** Прочитать кусок объекта (offset-read контейнера). */
    async readSlice(name, offset, length) {
      try { return await backend.readSlice(saneName(name), offset, length); }
      catch (e) { return null; }
    },

    /** Батч кусков одного объекта: OPFS открывает File один раз на все range. */
    async readSlices(name, slices) {
      const n = saneName(name);
      const list = Array.isArray(slices) ? slices : [];
      try {
        if (backend.readSlices) return await backend.readSlices(n, list);
        const out = new Array(list.length);
        for (let i = 0; i < list.length; i++) {
          const s = list[i] || {};
          const r = await backend.readSlice(n, s.offset !== undefined ? s.offset : (s.off || 0), s.length !== undefined ? s.length : (s.len || 0));
          out[i] = r && r.byteLength ? r : null;
        }
        return out;
      } catch (e) {
        return list.map(() => null);
      }
    },

    async remove(name) {
      await backend.remove(saneName(name));
      await dropRecord(name);
      return true;
    },

    async list() { return records(); },

    async has(name) {
      return !!(await backend.size(saneName(name)));
    },

    /** Текущий размер объекта (null — нет объекта). */
    async size(name) {
      try { return await backend.size(saneName(name)); }
      catch { return null; }
    },

    /** Дописать в конец объекта; размер в метаданных обновляется. */
    async append(name, bytes, meta = {}) {
      const n = saneName(name);
      await withLock('store-w', 'exclusive', () => backend.append(n, bytes));
      const sz = await backend.size(n);
      await putRecord(n, { size: sz || 0, at: Date.now(), ...meta });
      return true;
    },

    /** Переименовать объект; метаданные переносятся. */
    async move(from, to) {
      const a = saneName(from);
      const b = saneName(to);
      await withLock('store-w', 'exclusive', () => backend.move(a, b));
      // точечное чтение метаданных: records() перечитывал ВСЕ записи IDB
      // на каждый move (у снапшота папки — одна запись, но лишний full-scan)
      let rec = null;
      if (idbOk()) {
        try { rec = await idbGet(CACHE_DB, META_STORE, a, DB_OPTS); } catch { rec = null; }
      }
      if (!rec) rec = memRecords.get(a) || null;
      if (rec) {
        await dropRecord(a);
        await putRecord(b, { ...rec, name: b });
      }
      return true;
    },

    /**
     * Дописка потоком: один writable на серию write, блокировка 'store-w'
     * держится от создания до stream.end(). null — бэкенд не умеет, фолбэк
     * на побатчевый append. Вызывающий обязан вызвать end() (в т.ч. в catch).
     */
    async appendStream(name) {
      if (!backend.appendStream) return null;
      const n = saneName(name);
      const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
      if (!locks || typeof locks.request !== 'function') return backend.appendStream(n);
      let resolveClose;
      const closePromise = new Promise((res) => { resolveClose = res; });
      closePromise.catch(() => { /* release на ошибке */ });
      return new Promise((resolve, reject) => {
        locks.request('bv-store-w', { mode: 'exclusive' }, () => Promise.resolve()
          .then(() => backend.appendStream(n))
          .then((stream) => {
            if (!stream) { resolveClose(); return null; }
            const end0 = stream.end.bind(stream);
            stream.end = () => end0().finally(resolveClose);
            resolve(stream);
            return closePromise; // блокировка отпускается после end()
          })
          .catch((e) => { resolveClose(); reject(e); }));
      });
    },

    /** Доступен ли kv (IndexedDB) — без него snapshot-индексы не живут. */
    hasKv: () => idbOk(),

    /** Занято/квота origin (navigator.storage.estimate). */
    async stats() {
      try {
        const s = await navigator.storage?.estimate?.();
        return s ? { usage: s.usage || 0, quota: s.quota || 0 } : null;
      } catch { return null; }
    },

    /** navigator.storage.persist() — один раз на сессию; без него браузер
     *  может выкинуть кэш при давлении на диск. */
    async ensurePersisted() {
      if (persisted !== null) return persisted;
      try { persisted = !!(await navigator.storage?.persist?.()); }
      catch { persisted = false; }
      return persisted;
    },

    /** LRU-вытеснение до targetBytes свободно от maxBytes. */
    async evict(targetBytes) {
      const recs = await records();
      const names = pickEvictions(recs, targetBytes);
      for (const n of names) {
        try { await backend.remove(n); } catch { /* уже убран */ }
        await dropRecord(n);
      }
      return names;
    },

    /** Не превысить maxBytes: лишний объём вытесняется (protected — нет). */
    async enforceLimit() {
      const max = opts.maxBytes || 900 * 1024 * 1024;
      const recs = await records();
      const used = recs.reduce((s, r) => s + (r.size || 0), 0);
      return used > max ? this.evict(used - max) : [];
    },

    /** Очистить весь кэш хранилища (не трогает чужие IDB-базы). */
    async clearAll() {
      const names = (await records()).map((r) => r.name);
      for (const n of names) {
        try { await backend.remove(n); } catch { /* уже убран */ }
        await dropRecord(n);
      }
      // OPFS-свип всей папки кэша, мимо реестра: убирает и потерянные
      // записи (реестр не пишется/устарел), и tmp от прерванных записей.
      if (backend.kind === 'opfs' && opfsSupported()) {
        try {
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle('bv-cache');
          for await (const [k, h] of dir.entries()) {
            if (h.kind !== 'file') continue;
            try { await dir.removeEntry(k); } catch { /* занят/нет */ }
          }
        } catch { /* папки нет — и ладно */ }
      }
      return names.length;
    },

    /** Общий kv-стор той же базы (метаданные снапшотов и пр.). */
    kv: {
      async get(key) {
        if (!idbOk()) return null;
        try { return (await idbGet(CACHE_DB, KV_STORE, key, DB_OPTS)) ?? null; }
        catch { return null; }
      },
      async put(key, value) {
        if (!idbOk()) return false;
        try { await idbPut(CACHE_DB, KV_STORE, value, key, DB_OPTS); return true; }
        catch { return false; }
      },
      async delete(key) {
        if (!idbOk()) return false;
        try { await idbDelete(CACHE_DB, KV_STORE, key, DB_OPTS); return true; }
        catch { return false; }
      },
    },
  };
}

export { CACHE_DB, DB_OPTS };

let sharedStore = null;

/** Один store на приложение (по умолчанию): OPFS, иначе IDB/mem. */
export async function getSharedStore(opts = {}) {
  if (!sharedStore) sharedStore = await createObjectStore(opts);
  return sharedStore;
}
