// Тесты дерева скриптов (src/scripts/script-tree.js)
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildTree,
  flattenTree,
  findNode,
  parentPaths,
  isScriptFile,
  sortTree,
} = await import('../src/scripts/script-tree.js');

test('isScriptFile распознаёт скрипты', () => {
  assert.equal(isScriptFile('test.js'), true);
  assert.equal(isScriptFile('test.mjs'), true);
  assert.equal(isScriptFile('test.ts'), false);
  assert.equal(isScriptFile('readme.md'), false);
});

test('buildTree строит дерево из списка файлов', () => {
  const files = [
    { rel: 'lib/helper.js' },
    { rel: 'lib/utils.js' },
    { rel: 'main.js' },
    { rel: 'config.json' }, // не скрипт — не попадёт
  ];
  const tree = buildTree(files);
  assert.equal(tree.length, 2); // lib (dir) + main.js (file)
  assert.equal(tree[0].kind, 'dir');
  assert.equal(tree[0].name, 'lib');
  assert.equal(tree[0].children.length, 2);
  assert.equal(tree[1].kind, 'file');
  assert.equal(tree[1].name, 'main.js');
});

test('buildTree игнорирует не-скрипты', () => {
  const files = [
    { rel: 'test.js' },
    { rel: 'readme.md' },
    { rel: 'data.json' },
  ];
  const tree = buildTree(files);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, 'test.js');
});

test('flattenTree разворачивает дерево с учётом collapsed', () => {
  const tree = [
    { name: 'lib', path: 'lib', kind: 'dir', children: [
      { name: 'helper.js', path: 'lib/helper.js', kind: 'file', children: [] },
    ]},
    { name: 'main.js', path: 'main.js', kind: 'file', children: [] },
  ];

  // Без collapsed — всё развёрнуто
  const all = flattenTree(tree, new Set());
  assert.equal(all.length, 3); // lib, lib/helper.js, main.js

  // С collapsed — lib свёрнута
  const collapsed = flattenTree(tree, new Set(['lib']));
  assert.equal(collapsed.length, 2); // lib, main.js (helper.js скрыт)
});

test('findNode находит узел по пути', () => {
  const tree = [
    { name: 'lib', path: 'lib', kind: 'dir', children: [
      { name: 'helper.js', path: 'lib/helper.js', kind: 'file', children: [] },
    ]},
  ];
  assert.equal(findNode(tree, 'lib/helper.js').name, 'helper.js');
  assert.equal(findNode(tree, 'nonexistent'), null);
});

test('parentPaths возвращает все родительские пути', () => {
  const paths = parentPaths('a/b/c/d.js');
  assert.deepEqual(paths, ['a', 'a/b', 'a/b/c']);
});

test('sortTree сортирует: папки перед файлами, по алфавиту', () => {
  const node = {
    kind: 'dir',
    children: [
      { name: 'zeta.js', kind: 'file', children: [] },
      { name: 'beta', kind: 'dir', children: [{ name: 'x.js', kind: 'file', children: [] }] },
      { name: 'alpha.js', kind: 'file', children: [] },
      { name: 'alpha', kind: 'dir', children: [{ name: 'y.js', kind: 'file', children: [] }] },
    ],
  };
  sortTree(node);
  assert.equal(node.children[0].name, 'alpha'); // dir перед file
  assert.equal(node.children[1].name, 'beta');
  assert.equal(node.children[2].name, 'alpha.js');
  assert.equal(node.children[3].name, 'zeta.js');
});
