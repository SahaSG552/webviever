// modeldb.js — снапшоты документов в IndexedDB («сохранить изменения»):
// правки живут в снапшоте, recent открывает снапшот со всеми правками.
const DB = 'bazis-viewer';
const STORE = 'snapshots';

function idb() {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}
function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode).objectStore(STORE);
    const q = fn(t);
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}
export async function snapSave(key, xmlBytes, meta) {
  const db = await idb();
  await tx(db, 'readwrite', t => t.put({ xml: xmlBytes, meta: meta || {}, at: Date.now() }, key));
  db.close();
}
export async function snapLoad(key) {
  const db = await idb();
  const r = await tx(db, 'readonly', t => t.get(key));
  db.close();
  return r || null;
}
export async function snapDrop(key) {
  const db = await idb();
  await tx(db, 'readwrite', t => t.delete(key));
  db.close();
}
