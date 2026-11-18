// Тесты src/store/source-cache.js — кэш «Недавних»: cacheSource/loadSource/
// dropSource на mem-бэкенде и на fake indexedDB, изоляция ключей по имени,
// miss без записи.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../src/store/source-cache.js');
const { cacheSource, loadSource, dropSource } = mod;

function fakeIndexedDB() {
  const dbs = new Map();
  return {
    open(name, version) {
      const req = {};
      queueMicrotask(() => {
        let db = dbs.get(name);
        if (!db) { db = { stores: new Map() }; dbs.set(name, db); }
        req.result = {
          objectStoreNames: {
            contains: (s) => db.stores.has(s),
            *[Symbol.iterator]() { yield* db.stores.keys(); },
          },
          createObjectStore(n2) { db.stores.set(n2, new Map()); },
          transaction(storeName) {
            const m = db.stores.get(storeName);
            if (!m) throw new Error('нет хранилища ' + storeName);
            const listeners = {};
            const rq = (run) => {
              const r = {};
              queueMicrotask(() => {
                try { r.result = run(); r.onsuccess?.(); listeners.complete?.(); }
                catch (e) { listeners.error?.(e); }
              });
              return r;
            };
            return {
              set oncomplete(fn) { listeners.complete = fn; },
              set onerror(fn) { listeners.error = fn; },
              objectStore: () => ({
                get: (k) => rq(() => m.get(k)),
                put: (v, k) => rq(() => { m.set(k, v); return k; }),
                delete: (k) => rq(() => { m.delete(k); }),
                getAll: () => rq(() => [...m.values()]),
              }),
            };
          },
        };
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

// заметить коллизию: два разных имени — два разных ключа (разные байты)
test('source-cache: записать/прочитать/удалить (mem-бэкенд без idb)', async () => {
  const saved = globalThis.indexedDB;
  delete globalThis.indexedDB;
  try {
    const bytes = new Uint8Array([7, 3, 1]);
    assert.equal(await cacheSource('Проект.b3d', bytes), true);
    assert.deepEqual(await loadSource('Проект.b3d'), bytes);
    assert.equal(await loadSource('нет-такого.b3d'), null);
    assert.equal(await cacheSource('', bytes), false);
    assert.equal(await cacheSource('x', null), false);
    assert.equal(await dropSource('Проект.b3d'), true);
    assert.equal(await loadSource('Проект.b3d'), null);
  } finally { globalThis.indexedDB = saved; }
});

test('source-cache: разные имена не смешиваются (ключ — хеш имени)', async () => {
  const saved = globalThis.indexedDB;
  delete globalThis.indexedDB;
  try {
    await cacheSource('a.xml', new Uint8Array([1]));
    await cacheSource('b.xml', new Uint8Array([2]));
    assert.deepEqual(await loadSource('a.xml'), new Uint8Array([1]));
    assert.deepEqual(await loadSource('b.xml'), new Uint8Array([2]));
    // имя в другом регистре — та же запись (ключ по lowercase)
    await cacheSource('A.xml', new Uint8Array([9]));
    assert.deepEqual(await loadSource('a.xml'), new Uint8Array([9]));
  } finally { globalThis.indexedDB = saved; }
});

test('source-cache: на idb-бэкенде тот же контракт', async () => {
  globalThis.indexedDB = fakeIndexedDB();
  try {
    const bytes = new Uint8Array([3, 2, 1, 0]);
    assert.equal(await cacheSource('MEBCOM1217.b3d', bytes), true);
    assert.deepEqual(await loadSource('MEBCOM1217.b3d'), bytes);
    assert.equal(await dropSource('MEBCOM1217.b3d'), true);
    assert.equal(await loadSource('MEBCOM1217.b3d'), null);
  } finally { delete globalThis.indexedDB; }
});
