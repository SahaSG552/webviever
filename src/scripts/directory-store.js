// directory-store.js — сохранённые пользовательские FileSystemDirectoryHandle.
// Дескриптор хранится в IndexedDB (structured clone), но разрешение браузера
// при восстановлении всё равно подтверждается отдельно явным действием пользователя.

const DB_NAME = 'bazis-viewer-scripts';
const STORE_NAME = 'directories';

export function createDirectoryStore(indexedDB = globalThis.indexedDB) {
  if (!indexedDB || typeof indexedDB.open !== 'function') return null;
  let dbPromise;
  const db = () => {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'prefix' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB недоступен'));
    });
    return dbPromise;
  };
  async function request(mode, action) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, mode);
      const req = action(tx.objectStore(STORE_NAME));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('ошибка IndexedDB'));
      tx.onabort = () => reject(tx.error || new Error('транзакция IndexedDB прервана'));
    });
  }
  return {
    put(entry) { return request('readwrite', (store) => store.put(entry)); },
    get(prefix) { return request('readonly', (store) => store.get(prefix)); },
    list() { return request('readonly', (store) => store.getAll()); },
    remove(prefix) { return request('readwrite', (store) => store.delete(prefix)); },
  };
}
