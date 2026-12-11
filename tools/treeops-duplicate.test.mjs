// Тесты дублирования узла (§render3d-plan R6, Ctrl-драг): uid клона
// переозначаются, ссылки внутри копии перепривязываются на клоны, ссылки на
// крепёж вне копии снимаются, apply/revert идемпотентны.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateNode, collectUids, findByUid } from '../src/treeops.js';

const mkPanel = (uid, name, extra = {}) => ({
  uid, type: 'panel', name, pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
  panel: { thickness: 16, holes: [{ d: 8, fast: 5 }], ...extra },
});

test('duplicateNode: копия после оригинала, uid новые и уникальные', () => {
  const root = {
    uid: 1, type: 'block', name: 'корпус', children: [
      mkPanel(10, 'полка'), mkPanel(20, 'бок'),
      { uid: 5, type: 'fastener', name: 'минификс', children: [] },
    ],
  };
  const src = root.children[0];
  const op = duplicateNode(root, src);
  assert.ok(op, 'операция создана');
  op.apply();
  assert.equal(root.children.length, 4);
  assert.equal(root.children[1], op.node, 'копия сразу после оригинала');
  assert.equal(op.node.uid, 21, 'uid = max+1 (5,10,20 → 21)');
  assert.notEqual(op.node.uid, src.uid);
  // все uid в модели уникальны
  const seen = new Set();
  const walk = n => { if (n.uid != null) { assert.ok(!seen.has(String(n.uid)), 'дубль uid ' + n.uid); seen.add(String(n.uid)); } (n.children || []).forEach(walk); };
  walk(root);
  assert.equal(op.node.name, 'полка (копия)');
  // ссылка на крепёж ВНЕ копии снимается: копия не должна «владеть» чужим крепежом
  assert.equal(op.node.panel.holes[0].fast, null, 'fast → свободное отверстие');
  // findByUid находит именно копию
  assert.equal(findByUid(root, 21), op.node);
  assert.equal(findByUid(root, 10), src);
});

test('duplicateNode: поддерево (блок с панелями) — все uid переозначены', () => {
  const root = {
    uid: 1, type: 'root', children: [
      { uid: 2, type: 'block', name: 'тумба', children: [mkPanel(7, 'дно'), mkPanel(9, 'крышка')] },
    ],
  };
  const op = duplicateNode(root, root.children[0]);
  op.apply();
  const used = collectUids(root);
  assert.equal(used.size, 7); // 1,2,7,9 + копия блока + 2 панели
  assert.notEqual(op.node.uid, 2);
  const copyUids = new Set();
  const walk = n => { if (n.uid != null) copyUids.add(String(n.uid)); (n.children || []).forEach(walk); };
  walk(op.node);
  assert.equal(copyUids.size, 3, 'в клоне 3 узла с uid');
  for (const u of ['2', '7', '9']) assert.ok(!copyUids.has(u), 'старый uid ' + u + ' переозначен');
});

test('duplicateNode: apply/revert идемпотентны, revert снимает копию', () => {
  const root = { uid: 1, type: 'root', children: [mkPanel(4, 'полка')] };
  const op = duplicateNode(root, root.children[0]);
  op.apply(); op.apply(); // повторный apply не плодит копии
  assert.equal(root.children.length, 2);
  op.revert();
  assert.equal(root.children.length, 1);
  op.revert(); // повторный revert безопасен
  assert.equal(root.children.length, 1);
  op.apply(); // redo возвращает копию (pos сохранена)
  assert.equal(root.children.length, 2);
  assert.equal(root.children[1].name, 'полка (копия)');
});

test('duplicateNode: корень и узел вне дерева → null', () => {
  const root = { uid: 1, type: 'root', children: [mkPanel(4, 'а')] };
  assert.equal(duplicateNode(root, root), null);
  const orphan = mkPanel(99, 'сирота');
  assert.equal(duplicateNode(root, orphan), null);
});
