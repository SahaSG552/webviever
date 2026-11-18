// Тесты src/store/lru.js — чистая политика вытеснения.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { pickEvictions, totalBytes } = await import('../src/store/lru.js');

test('lru: вытеснение старых по at, пока не освободим target', () => {
  const recs = [
    { name: 'a', size: 50, at: 100 },
    { name: 'b', size: 50, at: 200 },
    { name: 'c', size: 50, at: 300 },
  ];
  // освобождаем, ПОКА не наберём target: 50 < 60 ⇒ берём и второй
  assert.deepEqual(pickEvictions(recs, 60), ['a', 'b']);
  assert.deepEqual(pickEvictions(recs, 100), ['a', 'b']);
  assert.deepEqual(pickEvictions(recs, 150), ['a', 'b', 'c']);
  assert.deepEqual(pickEvictions(recs, 1000), ['a', 'b', 'c'], 'даже если не хватает всех');
});

test('lru: protected не трогается никогда', () => {
  const recs = [
    { name: 'a', size: 50, at: 100 },
    { name: 'snap', size: 500, at: 150, protected: true },
    { name: 'b', size: 50, at: 200 },
  ];
  assert.deepEqual(pickEvictions(recs, 100), ['a', 'b']);
  // только protected — ничего не вытесняем
  assert.deepEqual(pickEvictions([{ name: 's', size: 999, at: 1, protected: true }], 100), []);
});

test('lru: вырожденные случаи', () => {
  assert.deepEqual(pickEvictions([], 100), []);
  assert.deepEqual(pickEvictions(null, 100), []);
  assert.deepEqual(pickEvictions([{ name: 'a', size: 0, at: 1 }], 0), []);
  assert.deepEqual(pickEvictions([{ name: 'a', size: 0, at: 1 }], 1), ['a'], 'нулевые избираются, если нужен хоть байт');
});

test('lru: totalBytes', () => {
  assert.equal(totalBytes([{ size: 1 }, { size: 2 }, {}]), 3);
  assert.equal(totalBytes(null), 0);
});
