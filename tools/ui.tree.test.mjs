// Тесты единой библиотеки древовидных компонентов (src/ui/tree.js)
import test from 'node:test';
import assert from 'node:assert/strict';

// Мок localStorage для node-теста
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const {
  TREE_TYPE_ICONS,
  nodeTypeIcon,
  readTreeState,
  writeTreeState,
  collectNodeIds,
  findNodeById,
  TREE_STORE_PREFIX,
} = await import('../src/ui/tree.js');

test('TREE_TYPE_ICONS содержит все необходимые типы', () => {
  const required = ['folder', 'panel', 'block', 'fastener', 'hole', 'cut', 'edge', 'sheet', 'material', 'script'];
  for (const key of required) {
    assert.ok(TREE_TYPE_ICONS[key], `Отсутствует иконка типа: ${key}`);
  }
  // Проверяем, что новые иконки exist в ICON_DRAWINGS
  assert.equal(TREE_TYPE_ICONS.fastener, 'screw');
  assert.equal(TREE_TYPE_ICONS.hole, 'holeCross');
  assert.equal(TREE_TYPE_ICONS.block, 'blockSolid');
});

test('nodeTypeIcon определяет тип по классу Базиса', () => {
  assert.equal(nodeTypeIcon({ class: 'PANEL' }), TREE_TYPE_ICONS.panel);
  assert.equal(nodeTypeIcon({ class: 'BLOCK' }), TREE_TYPE_ICONS.block);
  assert.equal(nodeTypeIcon({ class: 'FASTENER' }), TREE_TYPE_ICONS.fastener);
  assert.equal(nodeTypeIcon({ class: 'DRILL' }), TREE_TYPE_ICONS.hole);
  assert.equal(nodeTypeIcon({ class: 'CUT' }), TREE_TYPE_ICONS.cut);
});

test('nodeTypeIcon определяет тип по type свойства узла', () => {
  assert.equal(nodeTypeIcon({ type: 'panel' }), TREE_TYPE_ICONS.panel);
  assert.equal(nodeTypeIcon({ type: 'block' }), TREE_TYPE_ICONS.block);
  assert.equal(nodeTypeIcon({ type: 'fastener' }), TREE_TYPE_ICONS.fastener);
  assert.equal(nodeTypeIcon({ type: 'layer' }), TREE_TYPE_ICONS.layer);
  assert.equal(nodeTypeIcon({ type: 'limits' }), TREE_TYPE_ICONS.limits);
  assert.equal(nodeTypeIcon({ type: 'csg' }), TREE_TYPE_ICONS.csg);
  assert.equal(nodeTypeIcon({ type: 'extrusion' }), TREE_TYPE_ICONS.extrusion);
  assert.equal(nodeTypeIcon({ type: 'trajbody' }), TREE_TYPE_ICONS.trajbody);
  assert.equal(nodeTypeIcon({ type: 'rotbody' }), TREE_TYPE_ICONS.rotbody);
  assert.equal(nodeTypeIcon({ type: 'size3d' }), TREE_TYPE_ICONS.size3d);
  assert.equal(nodeTypeIcon({ type: 'importmesh' }), TREE_TYPE_ICONS.importmesh);
  assert.equal(nodeTypeIcon({ type: 'line3d' }), TREE_TYPE_ICONS.line3d);
  assert.equal(nodeTypeIcon({ type: 'auxline' }), TREE_TYPE_ICONS.auxline);
  assert.equal(nodeTypeIcon({ type: 'contour3d' }), TREE_TYPE_ICONS.contour3d);
  assert.equal(nodeTypeIcon({ type: 'draft' }), TREE_TYPE_ICONS.draft);
  assert.equal(nodeTypeIcon({ type: 'paramasm' }), TREE_TYPE_ICONS.paramasm);
});

test('nodeTypeIcon определяет операции по kind', () => {
  assert.equal(nodeTypeIcon({ kind: 'groove' }), TREE_TYPE_ICONS.groove);
  assert.equal(nodeTypeIcon({ kind: 'slot' }), TREE_TYPE_ICONS.slot);
  assert.equal(nodeTypeIcon({ kind: 'corner' }), TREE_TYPE_ICONS.corner);
  assert.equal(nodeTypeIcon({ kind: 'chamfer' }), TREE_TYPE_ICONS.chamfer);
  assert.equal(nodeTypeIcon({ kind: 'fillet' }), TREE_TYPE_ICONS.fillet);
  assert.equal(nodeTypeIcon({ kind: 'pocket' }), TREE_TYPE_ICONS.pocket);
  assert.equal(nodeTypeIcon({ kind: 'mill' }), TREE_TYPE_ICONS.mill);
  assert.equal(nodeTypeIcon({ kind: 'drill' }), TREE_TYPE_ICONS.hole);
});

test('nodeTypeIcon определяет виды сверления', () => {
  assert.equal(nodeTypeIcon({ role: 'through' }), TREE_TYPE_ICONS.drillThrough);
  assert.equal(nodeTypeIcon({ role: 'front' }), TREE_TYPE_ICONS.drillFront);
  assert.equal(nodeTypeIcon({ role: 'back' }), TREE_TYPE_ICONS.drillBack);
  assert.equal(nodeTypeIcon({ role: 'end' }), TREE_TYPE_ICONS.drillEnd);
});

test('nodeTypeIcon определяет тип по роли', () => {
  assert.equal(nodeTypeIcon({ role: 'hole' }), TREE_TYPE_ICONS.hole);
  assert.equal(nodeTypeIcon({ role: 'cut' }), TREE_TYPE_ICONS.cut);
  assert.equal(nodeTypeIcon({ role: 'script' }), TREE_TYPE_ICONS.script);
  assert.equal(nodeTypeIcon({ role: 'edge' }), TREE_TYPE_ICONS.edge);
  assert.equal(nodeTypeIcon({ role: 'sheet' }), TREE_TYPE_ICONS.sheet);
});

test('nodeTypeIcon определяет тип по children (папка)', () => {
  assert.equal(nodeTypeIcon({ children: [{ id: 1 }] }), TREE_TYPE_ICONS.folder);
});

test('nodeTypeIcon определяет тип по node.type', () => {
  assert.equal(nodeTypeIcon({ type: '3' }), TREE_TYPE_ICONS.edge);
  assert.equal(nodeTypeIcon({ type: '2' }), TREE_TYPE_ICONS.sheet);
});

test('nodeTypeIcon возвращает unknown для пустого узла', () => {
  assert.equal(nodeTypeIcon(null), TREE_TYPE_ICONS.unknown);
  assert.equal(nodeTypeIcon({}), TREE_TYPE_ICONS.unknown);
});

test('readTreeState / writeTreeState — сохранение стейта', () => {
  store.clear();
  const scope = 'test-scope';

  // Пустое состояние
  const empty = readTreeState(scope);
  assert.equal(empty.size, 0);

  // Запись и чтение
  const expanded = new Set(['1', '2', '3']);
  writeTreeState(scope, expanded);
  const loaded = readTreeState(scope);
  assert.deepEqual([...loaded].sort(), ['1', '2', '3']);
});

test('collectNodeIds собирает ID всех потомков', () => {
  const tree = {
    id: 'root',
    children: [
      { id: 'a', children: [{ id: 'a1' }, { id: 'a2' }] },
      { id: 'b', children: [] },
    ],
  };
  const ids = new Set();
  collectNodeIds(tree, ids);
  assert.deepEqual([...ids].sort(), ['a', 'a1', 'a2', 'b', 'root']);
});

test('findNodeById находит узел по ID', () => {
  const tree = [
    { id: 'root', children: [
      { id: 'a', children: [{ id: 'a1' }] },
      { id: 'b' },
    ]},
  ];
  assert.equal(findNodeById(tree, 'a1').id, 'a1');
  assert.equal(findNodeById(tree, 'b').id, 'b');
  assert.equal(findNodeById(tree, 'nonexistent'), null);
});

test('findNodeById работает с числовыми ID', () => {
  const tree = [{ id: 123, name: 'test' }];
  assert.equal(findNodeById(tree, 123).id, 123);
  assert.equal(findNodeById(tree, '123').id, 123);
});
