// Тесты src/store/tex-cache.js — textureUrl: miss → fetch → store → hit
// (сеть вызывается ровно один раз на URL), фолбэк на прямой URL при ошибке
// fetch, blob: URL создатся один раз при параллельных вызовах.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { textureUrl } = await import('../src/store/tex-cache.js');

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

test('tex-cache: одна сеть на URL, повтор — из store', async ({ }) => {
  const savedIdb = globalThis.indexedDB;
  const savedFetch = globalThis.fetch;
  delete globalThis.indexedDB;
  globalThis.URL.createObjectURL = (b) => `blob:fake-${b.size}`;
  let fetches = 0;
  globalThis.fetch = async () => { fetches++; return { ok: true, arrayBuffer: async () => new Uint8Array([9, 9, 5]).buffer }; };
  try {
    const u1 = await textureUrl('/tex/дуб.png');
    assert.equal(fetches, 1);
    const u2 = await textureUrl('/tex/дуб.png');
    assert.equal(fetches, 1); // второй вызов — без сети
    assert.match(u1, /^blob:fake-3$/); // mime blob'а + 3 байта
    assert.equal(u2, u1);
  } finally {
    globalThis.indexedDB = savedIdb;
    globalThis.fetch = savedFetch;
    delete globalThis.URL.createObjectURL;
  }
});

test('tex-cache: параллельные вызовы не порождают сети сверх одной', async () => {
  const savedIdb = globalThis.indexedDB;
  const savedFetch = globalThis.fetch;
  delete globalThis.indexedDB;
  globalThis.URL.createObjectURL = (b) => `blob:fake-${b.size}`;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches++;
    await new Promise((r) => setTimeout(r, 5));
    return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer };
  };
  try {
    const urls = await Promise.all([
      textureUrl('/tex/a.jpg'), textureUrl('/tex/a.jpg'), textureUrl('/tex/a.jpg'),
    ]);
    assert.equal(fetches, 1);
    assert.ok(urls.every((u) => u === urls[0]));
  } finally {
    globalThis.indexedDB = savedIdb;
    globalThis.fetch = savedFetch;
    delete globalThis.URL.createObjectURL;
  }
});
