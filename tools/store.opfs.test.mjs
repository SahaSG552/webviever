// Тесты src/store/opfs.js — mem-бэкенд, idb-бэкенд на фейковом indexedDB,
// opfs-бэкенд на fake-opfs-tools (через importFn, без настоящего OPFS),
// фолбэки, LRU-лимиты, kv.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createObjectStore } = await import('../src/store/opfs.js');

/** Фейковый opfs-tools: Map путь → Uint8Array, API как у opfs-tools 0.8.x. */
function fakeOpfsTools() {
  const files = new Map(); // '/bv-cache/имя' → Uint8Array
  const N = (p) => String(p).replace(/\/+$/, '');
  return {
    _files: files,
    dir(p) {
      const base = N(p);
      return {
        async create() { if (!files.has(base + '/')) files.set(base + '/', new Uint8Array(0)); },
        async children() {
          const prefix = base + '/';
          const out = new Set();
          for (const k of files.keys()) {
            if (k.startsWith(prefix) && k !== prefix) {
              out.add(k.slice(prefix.length).replace(/\/.*$/, ''));
            }
          }
          return [...out];
        },
      };
    },
    file(p) {
      const path = N(p);
      const f = {
        path,
        async exists() { return files.has(path); },
        async remove() { files.delete(path); },
        async getSize() { const b = files.get(path); return b ? b.length : 0; },
        async arrayBuffer() {
          const b = files.get(path);
          if (!b) throw new Error('NotFound: ' + path);
          return b.slice().buffer;
        },
        createReader: async () => ({
          async read(length, opts = {}) {
            const b = files.get(path);
            if (!b) return null;
            const at = opts.at || 0;
            if (at >= b.length) return null;
            return b.slice(at, Math.min(b.length, at + length)).buffer;
          },
          async close() {},
        }),
        async moveTo(other) {
          const b = files.get(path);
          if (!b) throw new Error('NotFound: ' + path);
          files.set(other.path, b);
          files.delete(path);
        },
      };
      return f;
    },
    async write(p, bytes) { files.set(N(p), new Uint8Array(bytes)); },
  };
}

/** Фейковый indexedDB — как в store.idb.test.mjs, плюс блокировка failure. */
function fakeIndexedDB({ failOpen = false } = {}) {
  const dbs = new Map();
  return {
    open(name, version) {
      const req = {};
      queueMicrotask(() => {
        if (failOpen) { req.error = new Error('blocked'); req.onerror?.(); return; }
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
                try {
                  r.result = run();
                  r.onsuccess?.();
                  queueMicrotask(() => { listeners.complete?.(); listeners.complete = null; });
                } catch (e) {
                  tx.error = e;
                  listeners.error?.(e);
                }
              });
              return r;
            };
            const tx = {
              error: null,
              set oncomplete(fn) { listeners.complete = fn; },
              set onerror(fn) { listeners.error = fn; },
              set onabort(fn) { listeners.abort = fn; },
              objectStore: () => ({
                get: (k) => rq(() => m.get(k)),
                put: (v, k) => rq(() => { m.set(k, v); return k; }),
                delete: (k) => rq(() => { m.delete(k); }),
                getAll: () => rq(() => [...m.values()]),
              }),
            };
            return tx;
          },
        };
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

const saveIdb = () => globalThis.indexedDB;

test('opfs: mem-бэкенд — write/read/readSlice/has/remove/list', async () => {
  const store = await createObjectStore({ backend: 'mem' });
  assert.equal(store.kind, 'mem');
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  await store.write('dir/один.bin', bytes);
  // saneName: не-ASCII и '/' → '_', коллизии не разруливает (ключи — хеши)
  const sane = 'dir/один.bin'.replace(/[^A-Za-z0-9._-]/g, '_');
  assert.ok(await store.has(sane));
  assert.deepEqual(await store.read(sane), bytes);
  assert.deepEqual(await store.readSlice(sane, 1, 3), new Uint8Array([2, 3, 4]));
  assert.equal(await store.read('нет'), null);
  assert.equal(await store.readSlice('нет', 0, 1), null);
  const list = await store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, sane);
  assert.equal(list[0].size, 5);
  await store.remove(sane);
  assert.equal(await store.has(sane), false);
  assert.equal((await store.list()).length, 0);
});

test('opfs: mem — повторная запись обновляет размер и время', async () => {
  const store = await createObjectStore({ backend: 'mem' });
  await store.write('n', new Uint8Array(10));
  const rec1 = (await store.list()).find((r) => r.name === 'n');
  await new Promise((r) => setTimeout(r, 5));
  await store.write('n', new Uint8Array(20));
  const rec2 = (await store.list()).find((r) => r.name === 'n');
  assert.equal(rec2.size, 20);
  assert.ok(rec2.at >= rec1.at);
});

test('opfs: idb-бэкенд — блобы в IndexedDB, фолбэк при нет opfs', async () => {
  globalThis.indexedDB = fakeIndexedDB();
  try {
    const warns = [];
    const store = await createObjectStore({
      backend: 'idb',
      logger: { warn: (t) => warns.push(t) },
    });
    assert.equal(store.kind, 'idb');
    const bytes = new Uint8Array([9, 8, 7]);
    await store.write('blob.bin', bytes);
    assert.deepEqual(await store.read('blob.bin'), bytes);
    assert.deepEqual(await store.readSlice('blob.bin', 1, 2), new Uint8Array([8, 7]));
    await store.remove('blob.bin');
    assert.equal(await store.read('blob.bin'), null);
  } finally {
    delete globalThis.indexedDB;
  }
});

test('opfs: opfs-бэкенд (fake) — tmp+moveTo, readSlice, remove', async () => {
  const ot = fakeOpfsTools();
  let imports = 0;
  const store = await createObjectStore({
    backend: 'opfs',
    importFn: async () => { imports++; return ot; },
  });
  assert.equal(store.kind, 'opfs');
  assert.equal(imports, 1); // модуль импортируется один раз
  // write уходит через tmp, итог — по целевому пути
  await store.write('a.bin', new Uint8Array([1, 2, 3]));
  assert.ok(ot._files.has('/bv-cache/a.bin'), 'целевой файл на месте');
  assert.equal(ot._files.has('/bv-cache/.tmp-a.bin'), false, 'tmp убран после moveTo');
  assert.deepEqual(await store.read('a.bin'), new Uint8Array([1, 2, 3]));
  assert.deepEqual(await store.readSlice('a.bin', 1, 2), new Uint8Array([2, 3]));
  assert.equal(await store.has('a.bin'), true);
  await store.remove('a.bin');
  assert.equal(await store.has('a.bin'), false);
});

test('opfs: opfs-бэкенд — ошибка moveTo роняет запись в неатомарный путь', async () => {
  const ot = fakeOpfsTools();
  ot.file('/bv-cache/.tmp-x.bin').moveTo = async () => { throw new Error('нет moveTo'); };
  const store = await createObjectStore({ backend: 'opfs', importFn: async () => ot });
  await store.write('x.bin', new Uint8Array([5]));
  assert.deepEqual(await store.read('x.bin'), new Uint8Array([5]));
  // tmp от неатомарной записи мог остаться — clearAll его убирает
  const removed = await store.clearAll();
  assert.ok(removed >= 1);
  assert.equal([...ot._files.keys()].filter((k) => k.includes('.tmp-')).length, 0);
});

test('opfs: opfs недоступен → фолбэк idb; нет и idb → mem', async () => {
  globalThis.indexedDB = fakeIndexedDB();
  try {
    const warn1 = [];
    const s1 = await createObjectStore({
      backend: 'opfs',
      importFn: async () => { throw new Error('нет OPFS'); },
      logger: { warn: (t) => warn1.push(t) },
    });
    assert.equal(s1.kind, 'idb');
    assert.ok(warn1.some((t) => t.includes('фолбэк')));
    delete globalThis.indexedDB;
    const warn2 = [];
    const s2 = await createObjectStore({
      backend: 'opfs',
      importFn: async () => { throw new Error('нет OPFS'); },
      logger: { warn: (t) => warn2.push(t) },
    });
    assert.equal(s2.kind, 'mem');
  } finally {
    globalThis.indexedDB = saveIdb();
  }
});

test('opfs: evict — LRU по времени, protected не вытесняется', async () => {
  const store = await createObjectStore({ backend: 'mem' });
  const t0 = Date.now() - 3000;
  await store.write('old', new Uint8Array(100), { at: t0 });
  await store.write('mid', new Uint8Array(100), { at: t0 + 1000 });
  await store.write('new', new Uint8Array(100), { at: t0 + 2000 });
  await store.write('hard', new Uint8Array(100), { at: t0, protected: true });
  const evicted = await store.evict(150);
  assert.deepEqual(evicted, ['old', 'mid']);
  assert.equal(await store.has('hard'), true);
  assert.equal(await store.has('new'), true);
  assert.equal(await store.has('old'), false);
});

test('opfs: enforceLimit — вытесняет лишнее сверх maxBytes', async () => {
  const store = await createObjectStore({ backend: 'mem', maxBytes: 150 });
  await store.write('a', new Uint8Array(100));
  await store.write('b', new Uint8Array(100));
  const evicted = await store.enforceLimit();
  assert.deepEqual(evicted, ['a']);
  const used = (await store.list()).reduce((s, r) => s + r.size, 0);
  assert.ok(used <= 150);
});

test('opfs: kv — put/get/delete той же базы', async () => {
  globalThis.indexedDB = fakeIndexedDB();
  try {
    const store = await createObjectStore({ backend: 'idb' });
    assert.equal(await store.kv.get('нет'), null);
    await store.kv.put('snap', { v: 42, files: 13 });
    assert.deepEqual(await store.kv.get('snap'), { v: 42, files: 13 });
    await store.kv.delete('snap');
    assert.equal(await store.kv.get('snap'), null);
  } finally {
    delete globalThis.indexedDB;
  }
});

test('opfs: clearAll очищает свои записи, kv — отдельно', async () => {
  globalThis.indexedDB = fakeIndexedDB();
  try {
    const store = await createObjectStore({ backend: 'idb' });
    await store.write('r1', new Uint8Array(4));
    await store.write('r2', new Uint8Array(4));
    await store.kv.put('keep', 1);
    assert.equal(await store.clearAll(), 2);
    assert.equal((await store.list()).length, 0);
    assert.equal(await store.kv.get('keep'), 1);
  } finally {
    delete globalThis.indexedDB;
  }
});
