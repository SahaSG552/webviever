// src/store/idb.js — общий хелпер IndexedDB: одно подключение на базу,
// Promise-обёртки над транзакциями. idb.js НЕ читает indexedDB при загрузке
// модуля (только в вызовах) — в node-тестах globalThis.indexedDB
// подменяется запросто.
//
// Базы проекта, каждая со своей схемой:
//   'bazis-viewer'        — снапшоты моделей  (src/modeldb.js, не здесь)
//   'bazis-viewer-scripts'— DirectoryHandle   (src/scripts/directory-store.js)
//   'bazis-viewer-cache'  — кэш локального слоя хранения (stores: meta, blobs, kv)

const opened = new Map(); // 'name@version' → Promise<IDBDatabase>

/**
 * Открыть (или переиспользовать открытие) базы.
 * @param {string} name
 * @param {{version?: number, upgrade?: (db: IDBDatabase, tx: IDBTransaction, oldVersion: number) => void}} [opts]
 */
export function openDb(name, opts = {}) {
  const version = opts.version || 1;
  const key = `${name}@${version}`;
  if (!opened.has(key)) {
    const p = new Promise((resolve, reject) => {
      const factory = globalThis.indexedDB;
      if (!factory || typeof factory.open !== 'function') {
        reject(new Error('IndexedDB недоступен'));
        return;
      }
      const req = factory.open(name, version);
      req.onupgradeneeded = () => {
        if (opts.upgrade) opts.upgrade(req.result, req.transaction, req.oldVersion);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB: ошибка открытия'));
      req.onblocked = () => reject(new Error('IndexedDB: база заблокирована другой вкладкой'));
    });
    // неудавшееся открытие не кэшируем: следующая попытка повторит open
    p.catch(() => { if (opened.get(key) === p) opened.delete(key); });
    opened.set(key, p);
  }
  return opened.get(key);
}

/** Максимальная версия, которая уже открывалась этой страницей (для отображения). */
export function isOpened(name) {
  for (const k of opened.keys()) if (k.startsWith(name + '@')) return true;
  return false;
}

/**
 * Выполнить fn(objectStore) внутри транзакции; результат — request.result.
 * @param {string} dbName
 * @param {string} storeName
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} fn
 * @param {{version?: number, upgrade?: Function}} [opts]
 */
export async function withStore(dbName, storeName, mode, fn, opts = {}) {
  const db = await openDb(dbName, opts);
  if (![...db.objectStoreNames].includes(storeName)) {
    throw new Error(`IndexedDB: нет хранилища ${storeName} в ${dbName}`);
  }
  return new Promise((resolve, reject) => {
    let req;
    let done = false;
    const tx = db.transaction(storeName, mode);
    tx.oncomplete = () => { done = true; resolve(req ? req.result : undefined); };
    tx.onabort = () => { done = true; reject(tx.error || new Error('транзакция прервана')); };
    tx.onerror = () => { if (!done) reject(tx.error || new Error('ошибка транзакции')); };
    try {
      req = fn(tx.objectStore(storeName));
    } catch (e) { reject(e); }
  });
}

const opt = (o) => o;

export async function idbGet(dbName, store, key, o) {
  return withStore(dbName, store, 'readonly', (s) => s.get(key), opt(o));
}
export async function idbPut(dbName, store, value, key, o) {
  return withStore(dbName, store, 'readwrite', (s) => (key !== undefined ? s.put(value, key) : s.put(value)), opt(o));
}
export async function idbDelete(dbName, store, key, o) {
  return withStore(dbName, store, 'readwrite', (s) => s.delete(key), opt(o));
}
export async function idbGetAll(dbName, store, o) {
  return withStore(dbName, store, 'readonly', (s) => s.getAll(), opt(o));
}
export async function idbGetAllKeys(dbName, store, o) {
  return withStore(dbName, store, 'readonly', (s) => s.getAllKeys(), opt(o));
}
