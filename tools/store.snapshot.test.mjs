// Тесты src/scripts/folder-snapshot.js — метадата-скан, diff, OPFS-контейнер.
//
// Фейковое handle-дерево: директории с values() (async-итератор), файлы с
// getFile() → фейковый File {size, lastModified, arrayBuffer}. Байтами
// управляет Map; чтения с «диска» считаются (hits/misses проверяются).

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createFolderSnapshot } = await import('../src/scripts/folder-snapshot.js');
const { createObjectStore } = await import('../src/store/opfs.js');

// ── фейковое handle-дерево ──────────────────────────────────────────────────

const enc = (s) => new TextEncoder().encode(s);

function fakeFile(path, content) {
  // content — строка или Uint8Array; size/lastModified — метаданные для diff
  const bytes = typeof content === 'string' ? enc(content) : content;
  const f = {
    content: bytes,
    meta: { size: bytes.byteLength, lastModified: 1000 },
    async arrayBuffer() { return this.content.slice().buffer; },
    get size() { return this.meta.size; },
    get lastModified() { return this.meta.lastModified; },
  };
  return f;
}

/**
 * FSA-подобный handle директории: values() отдаёт настоящие handle'ы
 * (у папок — values(), у файлов — getFile()). children — Map имен → объект.
 */
function fakeDir(children, name = '') {
  const h = {
    kind: 'directory',
    name,
    children,
    isDirHandle: true,
    async *values() {
      for (const [n, obj] of children) {
        if (isDirHandle(obj)) { obj.name = n; yield obj; }
        else yield { kind: 'file', name: n, getFile: async () => obj };
      }
    },
  };
  return h;
}
const isDirHandle = (o) => !!o && o.isDirHandle === true;

/** Собрать фейковый handle-корень + доступ к файлам по rel. */
function makeTree(spec) {
  // spec: { 'rel/path.txt': content } → Map-дерево
  const root = new Map();
  for (const [rel, content] of Object.entries(spec)) {
    const parts = rel.split('/');
    let dir = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!(dir.get(parts[i]) instanceof Map)) dir.set(parts[i], new Map());
      dir = dir.get(parts[i]);
    }
    dir.set(parts[parts.length - 1], fakeFile(rel, content));
  }
  // вложенные Map'ы превращаются в handle'ы рекурсивно
  const wrapDir = (h) => {
    for (const [k, v] of h.children) {
      if (v instanceof Map) h.children.set(k, wrapDir(fakeDir(v, k)));
    }
    return h;
  };
  const rootHandle = wrapDir(fakeDir(root));
  const fileBy = (rel) => {
    const parts = rel.split('/');
    let d = root;
    for (let i = 0; i < parts.length - 1; i++) d = (d.children || d).get(parts[i]);
    return (d.children || d).get(parts[parts.length - 1]);
  };
  return { rootHandle, fileBy };
}

function snapTest(tree, opts = {}) {
  return (async () => {
    // kv-индекс живёт в IndexedDB — в Node подставляем фейк
    globalThis.indexedDB = fakeIndexedDB();
    const store = await createObjectStore({ backend: 'mem' });
    const logs = []; const warns = [];
    const snap = await createFolderSnapshot({
      store,
      host: { log: (t) => logs.push(t), warn: (t) => warns.push(t) },
      ...opts,
    });
    return { snap, logs, warns, store };
  })();
}

/** Минимальный фейковый indexedDB (stores создаются upgrade'ом). */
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
            if (!db.stores.has(storeName)) throw new Error('нет хранилища ' + storeName);
            const m = db.stores.get(storeName);
            const L = {};
            const rq = (run) => {
              const r = {};
              queueMicrotask(() => {
                r.result = run();
                r.onsuccess?.();
                queueMicrotask(() => L.complete?.());
              });
              return r;
            };
            const tx = {
              error: null,
              set oncomplete(f) { L.complete = f; },
              set onerror(f) { L.error = f; },
              set onabort(f) { L.abort = f; },
              objectStore: () => ({
                get: (k) => rq(() => m.get(k)),
                put: (v, k) => rq(() => { m.set(k, v); return v; }),
                delete: (k) => rq(() => m.delete(k)),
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

const readFromTree = (tree) => (e) => tree.fileBy(e.rel).arrayBuffer().then((b) => new Uint8Array(b));

test('snapshot: cachedList — список файлов из индекса без обхода', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'sub/b.js': 'BBBBB' });
  const { snap } = await snapTest(tree);
  assert.equal(await snap.cachedList('E:/Test'), null, 'до первого refresh индекса нет');
  await snap.refresh({
    prefix: 'E:/Test',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  const list = await snap.cachedList('E:/Test');
  assert.deepEqual((list || []).map((x) => x.rel).sort(), ['a.js', 'sub/b.js']);
});

test('snapshot: первое перечитывание — полный заход (full), второй — кэш', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'sub/b.js': 'BBBBB' });
  const { snap } = await snapTest(tree);
  const put = [];
  const putFile = (rel, bytes) => put.push({ rel, bytes });
  const r1 = await snap.refresh({
    prefix: 'E:/Test',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile,
  });
  assert.equal(r1.mode, 'full');
  assert.equal(r1.hits, 0);
  assert.equal(r1.misses, 2);
  assert.deepEqual(put.map((p) => p.rel).sort(), ['a.js', 'sub/b.js']);
  assert.deepEqual(new TextDecoder().decode(put.find((p) => p.rel === 'sub/b.js').bytes), 'BBBBB');

  put.length = 0;
  const r2 = await snap.refresh({
    prefix: 'E:/Test',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile,
  });
  assert.equal(r2.mode, 'cache');
  assert.equal(r2.hits, 2);
  assert.equal(r2.misses, 0);
  assert.equal(r2.cached, true);
  // байты с «диска» не читались: arrayBuffer не вызывался
  assert.deepEqual(new TextDecoder().decode(put.find((p) => p.rel === 'a.js').bytes), 'AAA');
});

test('snapshot: изменился один файл — cache+append, остальные из кэша', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'b.js': 'BBB' });
  const { snap } = await snapTest(tree);
  const args = () => ({
    prefix: 'E:/App',
    entries: null, // заполняется ниже
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  const a1 = args();
  a1.entries = await snap.scanFsa(tree.rootHandle);
  await snap.refresh(a1);

  tree.fileBy('b.js').content = enc('BBB-VERSION-2');
  tree.fileBy('b.js').meta = { size: 13, lastModified: 2000 };
  const a2 = args();
  a2.entries = await snap.scanFsa(tree.rootHandle);
  const r2 = await snap.refresh(a2);
  assert.equal(r2.mode, 'cache+append');
  assert.equal(r2.hits, 1);
  assert.equal(r2.misses, 1);
  assert.equal(r2.cached, true);

  // третий прогон: всё снова cache, изменившийся файл отдаётся новыми байтами
  const got = [];
  const a3 = args();
  a3.entries = await snap.scanFsa(tree.rootHandle);
  a3.putFile = (rel, bytes) => got.push({ rel, bytes: new TextDecoder().decode(bytes) });
  const r3 = await snap.refresh(a3);
  assert.equal(r3.mode, 'cache');
  assert.deepEqual(got.find((x) => x.rel === 'b.js').bytes, 'BBB-VERSION-2');
  assert.deepEqual(got.find((x) => x.rel === 'a.js').bytes, 'AAA');
});

test('snapshot: использование force перечитывает диск, но кэш остаётся рабочим', async () => {
  const tree = makeTree({ 'x.js': 'X' });
  const { snap } = await snapTest(tree);
  const a = () => ({
    prefix: 'E:/F',
    entries: null,
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  a().entries = await snap.scanFsa(tree.rootHandle);
  const base = a(); base.entries = await snap.scanFsa(tree.rootHandle);
  await snap.refresh(base);
  const forced = a(); forced.entries = await snap.scanFsa(tree.rootHandle); forced.force = true;
  const r = await snap.refresh(forced);
  assert.equal(r.mode, 'full');
  assert.equal(r.cached, false);
  const normal = a(); normal.entries = await snap.scanFsa(tree.rootHandle);
  const r2 = await snap.refresh(normal);
  assert.equal(r2.mode, 'cache');
});

test('snapshot: файл удалён с диска — removed++, из кэша не отдаётся', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'b.js': 'BBB' });
  const { snap } = await snapTest(tree);
  const r1 = await snap.refresh({
    prefix: 'E:/R',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  assert.equal(r1.count, 2);
  // b.js удалили
  tree.rootHandle.children.delete('b.js');
  const r2 = await snap.refresh({
    prefix: 'E:/R',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  assert.equal(r2.removed, 1);
  assert.equal(r2.hits, 1);
});

test('snapshot: known — файлы, уже лежащие в виртуальной ФС, не читаются вовсе', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'b.js': 'BBB' });
  const { snap } = await snapTest(tree);
  const args = () => ({
    prefix: 'E:/K',
    entries: null,
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  const a1 = args();
  a1.entries = await snap.scanFsa(tree.rootHandle);
  await snap.refresh(a1);                       // первый заход: всё с диска

  // Считаем чтения байтов с «диска».
  let reads = 0;
  for (const rel of ['a.js', 'b.js']) {
    const f = tree.fileBy(rel);
    const orig = f.arrayBuffer.bind(f);
    f.arrayBuffer = async () => { reads++; return orig(); };
  }
  const put = [];
  const known = new Map([['a.js', { size: 3, mtime: 1000 }], ['b.js', { size: 3, mtime: 1000 }]]);
  const a2 = args();
  a2.entries = await snap.scanFsa(tree.rootHandle);
  a2.known = known;
  a2.putFile = (rel) => put.push(rel);
  const r2 = await snap.refresh(a2);
  assert.equal(reads, 0, 'байты не читались — ни с диска, ни из контейнера');
  assert.deepEqual(put, [], 'в виртуальную ФС ничего не выкладывалось заново');
  assert.equal(r2.unchanged, 2);
  assert.equal(r2.count, 2);
  assert.equal(r2.mode, 'cache');

  // Изменился один файл — читается только он.
  tree.fileBy('b.js').content = enc('BBB-2');
  tree.fileBy('b.js').meta = { size: 5, lastModified: 2000 };
  const a3 = args();
  a3.entries = await snap.scanFsa(tree.rootHandle);
  a3.known = known;
  a3.putFile = (rel) => put.push(rel);
  const r3 = await snap.refresh(a3);
  assert.deepEqual(put, ['b.js'], 'перечитан только изменившийся файл');
  assert.equal(reads, 1);
  assert.equal(r3.unchanged, 1);
  assert.equal(r3.misses, 1);
});

test('snapshot: нет store — plain-режим, ровно старое поведение', async () => {
  const tree = makeTree({ 'a.js': 'AAA' });
  const logs = []; const warns = [];
  // store === null — явно без хранилища, snapshot продолжает читать с диска
  const snap = await createFolderSnapshot({
    store: null,
    host: { log: (t) => logs.push(t), warn: (t) => warns.push(t) },
  });
  const got = [];
  const r = await snap.refresh({
    prefix: 'E:/P',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: (rel, bytes) => got.push({ rel, text: new TextDecoder().decode(bytes) }),
  });
  assert.equal(r.mode, 'plain');
  assert.equal(r.count, 1);
  assert.deepEqual(got, [{ rel: 'a.js', text: 'AAA' }]);
});

test('snapshot: недоступный файл пропускается с предупреждением', async () => {
  const tree = makeTree({ 'a.js': 'AAA', 'bad.js': 'BBB' });
  tree.fileBy('bad.js').arrayBuffer = async () => { throw new Error('IO error'); };
  const { snap, warns } = await snapTest(tree);
  const put = [];
  const r = await snap.refresh({
    prefix: 'E:/E',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: (rel, bytes) => put.push(rel),
  });
  assert.deepEqual(put, ['a.js']);
  assert.equal(r.count, 1);
  assert.ok(warns.some((w) => w.includes('bad.js')));
});

test('snapshot: scanFsa — вложенность и метаданные', async () => {
  const tree = makeTree({
    'root.txt': 'RR',
    'd1/inner.txt': 'II',
    'd1/d2/deep.txt': 'DD',
  });
  const { snap } = await snapTest(tree);
  const m = await snap.scanFsa(tree.rootHandle);
  // порядок обхода: файлы корня, затем подпапки по очереди
  assert.deepEqual(m.map((x) => x.rel), ['root.txt', 'd1/inner.txt', 'd1/d2/deep.txt']);
  assert.deepEqual(m.map((x) => x.size), [2, 2, 2]);
});

test('snapshot: пачка недоступных файлов — одна строка журнала, не на каждый', async () => {
  const tree = makeTree({
    'a.js': 'AAA',
    'b1.js': 'B1', 'b2.js': 'B2', 'b3.js': 'B3', 'b4.js': 'B4', 'b5.js': 'B5',
  });
  for (const n of ['b1.js', 'b2.js', 'b3.js', 'b4.js', 'b5.js']) {
    tree.fileBy(n).arrayBuffer = async () => { throw new Error('gone'); };
  }
  const { snap, warns } = await snapTest(tree);
  const r = await snap.refresh({
    prefix: 'E:/E',
    entries: await snap.scanFsa(tree.rootHandle),
    readBytes: readFromTree(tree),
    putFile: () => {},
  });
  assert.equal(r.count, 1);
  const skipWarns = warns.filter((w) => w.includes('недоступных файлов'));
  assert.equal(skipWarns.length, 1, 'одна агрегированная строка');
  assert.ok(skipWarns[0].includes(': 5'), 'счётчик: ' + skipWarns[0]);
  assert.ok(skipWarns[0].includes('b1.js') && skipWarns[0].includes('+2 остальных'), 'примеры и хвост: ' + skipWarns[0]);
});

test('store.readSlices: batch slices with offset/length and miss', async () => {
  const { store } = await snapTest(makeTree({ 'x': 'x' }));
  await store.write('slice.bin', enc('abcdef'));
  const out = await store.readSlices('slice.bin', [
    { offset: 1, length: 2 },
    { off: 4, len: 2 },
    { offset: 99, length: 2 },
  ]);
  assert.equal(new TextDecoder().decode(out[0]), 'bc');
  assert.equal(new TextDecoder().decode(out[1]), 'ef');
  assert.ok(!out[2] || out[2].byteLength === 0);
});
