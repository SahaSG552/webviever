// Тесты src/store/idb.js — общий хелпер IndexedDB на фейковом indexedDB.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let mod;

/** Минимальный фейковый indexedDB: одна база, stores — набор имён. */
function fakeIndexedDB() {
  const dbs = new Map(); // name → { stores: Map<storeName, Map<key, value>> }
  return {
    open(name, version) {
      const req = {};
      queueMicrotask(() => {
        let db = dbs.get(name);
        if (!db) {
          db = { stores: new Map() };
          dbs.set(name, db);
        }
        db.version = version;
        req.result = {
          version,
          objectStoreNames: {
            contains: (s) => db.stores.has(s),
            *[Symbol.iterator]() { yield* db.stores.keys(); },
          },
          createObjectStore(name2) { db.stores.set(name2, new Map()); },
          transaction(storeName) {
            if (!db.stores.has(storeName)) throw new Error('нет хранилища ' + storeName);
            const m = db.stores.get(storeName);
            const listeners = {};
            const tx = {
              error: null,
              set oncomplete(fn) { listeners.complete = fn; },
              set onerror(fn) { listeners.error = fn; },
              set onabort(fn) { listeners.abort = fn; },
              objectStore() {
                const rq = (run) => {
                  const r = {};
                  queueMicrotask(() => {
                    try {
                      req.vx = run();
                      r.result = req.vx;
                      r.onsuccess?.();
                      queueMicrotask(() => listeners.complete?.());
                    } catch (e) {
                      tx.error = e;
                      r.onerror?.(e);
                      listeners.error?.(e);
                    }
                  });
                  return r;
                };
                return {
                  get: (k) => rq(() => m.get(k)),
                  put: (v, k) => rq(() => { m.set(k, v); return k; }),
                  delete: (k) => rq(() => { m.delete(k); }),
                  getAll: () => rq(() => [...m.values()]),
                  getAllKeys: () => rq(() => [...m.keys()]),
                };
              },
            };
            return tx;
          },
        };
        // upgrade до onsuccess, как в реальном IDB
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

beforeEach(() => {
  // свежий модуль на каждый тест: сброс кэша подключений
  mod = undefined;
});

async function fresh() {
  mod = await import('../src/store/idb.js');
}

test('idb: open + put/get/getAll/delete через withStore', async () => {
  await fresh();
  globalThis.indexedDB = fakeIndexedDB();
  const opts = {
    version: 1,
    upgrade: (db) => {
      db.createObjectStore('a');
      db.createObjectStore('b');
    },
  };
  await mod.idbPut('db1', 'a', { v: 1 }, 'k1', opts);
  await mod.idbPut('db1', 'a', { v: 2 }, 'k2', opts);
  assert.deepEqual(await mod.idbGet('db1', 'a', 'k1', opts), { v: 1 });
  assert.deepEqual(await mod.idbGetAll('db1', 'a', opts), [{ v: 1 }, { v: 2 }]);
  await mod.idbDelete('db1', 'a', 'k1', opts);
  assert.equal(await mod.idbGet('db1', 'a', 'k1', opts), undefined);
  assert.equal((await mod.idbGetAll('db1', 'a', opts)).length, 1);
  assert.deepEqual(await mod.idbGetAllKeys('db1', 'a', opts), ['k2']);
});

test('idb: подключение кэшируется (openDb дважды — один db)', async () => {
  await fresh();
  globalThis.indexedDB = fakeIndexedDB();
  const opts = { version: 3, upgrade: (db) => db.createObjectStore('s') };
  const p1 = mod.openDb('db2', opts);
  const p2 = mod.openDb('db2', opts);
  assert.equal(p1, p2);
  assert.equal(mod.isOpened('db2'), true);
  assert.equal(mod.isOpened('нет-такой'), false);
});

test('idb: отсутствующее хранилище — ошибка, не silent', async () => {
  await fresh();
  globalThis.indexedDB = fakeIndexedDB();
  const opts = { version: 1, upgrade: (db) => db.createObjectStore('only') };
  await assert.rejects(() => mod.idbGet('db3', 'чужой', 'k', opts), /нет хранилища/);
});

test('idb: нет indexedDB —reject при открытии', async () => {
  await fresh();
  delete globalThis.indexedDB;
  await assert.rejects(() => mod.openDb('db4', { version: 1 }), /недоступен/);
  assert.equal(mod.isOpened('db4'), false);
});
