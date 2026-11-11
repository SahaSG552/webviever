// IndexedDB storage for user-approved script directory handles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDirectoryStore } from '../src/scripts/directory-store.js';

function fakeIndexedDB() {
  const values = new Map();
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    transaction() {
      const tx = { error: null, objectStore() {
        return {
          put(value) { const req = {}; queueMicrotask(() => { values.set(value.prefix, value); req.result = value; req.onsuccess?.(); }); return req; },
          get(key) { const req = {}; queueMicrotask(() => { req.result = values.get(key); req.onsuccess?.(); }); return req; },
          getAll() { const req = {}; queueMicrotask(() => { req.result = [...values.values()]; req.onsuccess?.(); }); return req; },
          delete(key) { const req = {}; queueMicrotask(() => { values.delete(key); req.onsuccess?.(); }); return req; },
        };
      } };
      return tx;
    },
  };
  return { open() { const req = {}; queueMicrotask(() => { req.result = db; req.onsuccess?.(); }); return req; } };
}

test('directory store: persist/list/get/remove mounted directory handles', async () => {
  const store = createDirectoryStore(fakeIndexedDB());
  const entry = { prefix: 'E:/scripts/Sudden', handle: { name: 'Sudden' }, kind: 'scripts' };
  await store.put(entry);
  assert.deepEqual(await store.get(entry.prefix), entry);
  assert.deepEqual(await store.list(), [entry]);
  await store.remove(entry.prefix);
  assert.deepEqual(await store.list(), []);
});

test('directory store: unavailable IndexedDB is handled without throwing', () => {
  assert.equal(createDirectoryStore(null), null);
});
