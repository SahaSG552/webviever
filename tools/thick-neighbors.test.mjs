// tools/thick-neighbors.test.mjs — смежные детали при смене толщины (M2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { thicknessNeighbors, applyContourShift } from '../src/ops/thick-neighbors.js';

// Прямоугольный контур 500×300 (для всех панелей теста).
const RECT = [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 500, y: 0 } },
  { t: 'line', p1: { x: 500, y: 0 }, p2: { x: 500, y: 300 } },
  { t: 'line', p1: { x: 500, y: 300 }, p2: { x: 0, y: 300 } },
  { t: 'line', p1: { x: 0, y: 300 }, p2: { x: 0, y: 0 } },
];

// worldFrame-подобная функция: плоское дерево, узел несёт мировые pos/quat.
const fakeWf = () => (root, node) => ({
  p: { x: node.pos?.x || 0, y: node.pos?.y || 0, z: node.pos?.z || 0 },
  q: node.quat || [0, 0, 0, 1],
});

function panel(uid, name, pos, t, quat) {
  return {
    uid, type: 'panel', name, pos, quat: quat || [0, 0, 0, 1],
    panel: { thickness: t, contour: { elems: RECT.map(e => ({ ...e, p1: { ...e.p1 }, p2: { ...e.p2 } })) } },
  };
}

// Сцена: боковина A повёрнута rotY(90°) — её локальная Z (толщина) смотрит в
// мировую +X. Мир A: x∈[0..T], y∈[0..800], z∈[-600..0]. Подвижная пласти —
// мир x=T. Полка B (без поворота) примыкает торцом (локальное ребро x=0) к
// пласте A: мир x∈[T..T+500], толщина B по Y.
function scene(T) {
  const sideQ = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // rotY(90°): (x,y,z)→(z,y,-x)
  const A = panel(1, 'Боковина', { x: 0, y: 0, z: 0 }, T, sideQ);
  const B = panel(2, 'Полка', { x: T, y: 100, z: -500 }, 16);
  return { root: { uid: 0, type: 'root', children: [A, B] }, A, B };
}

test('M2: полка, примыкающая к боковине — укорачивание при утолщении', () => {
  const { root, A, B } = scene(16);
  const affected = thicknessNeighbors(root, fakeWf(), [{ node: A, dT: 2 }]);
  assert.equal(affected.length, 1, 'найден сосед-полка');
  const a = affected[0];
  assert.equal(a.node.uid, 2);
  assert.deepEqual(a.edges, [3], 'ребро локального x=0 (примыкающее)');
  assert.equal(a.shift.x, 2, 'сдвиг внутрь полки на 2');
  assert.match(a.label, /укоротить/);
  const moved = applyContourShift(B.panel, a.edges, a.shift);
  assert.ok(moved >= 2, 'сдвинуты точки ребра и смежные: ' + moved);
  const xs = B.panel.contour.elems.flatMap(e => [e.p1.x, e.p2.x]);
  assert.deepEqual([...new Set(xs)].sort((p, q) => p - q), [2, 500], 'контур стал [2..500]');
});

test('M2: уменьшение толщины — удлинение (ребро наружу)', () => {
  const { root, A, B } = scene(18);
  const affected = thicknessNeighbors(root, fakeWf(), [{ node: A, dT: -2 }]);
  assert.equal(affected.length, 1);
  assert.equal(affected[0].shift.x, -2, 'ребро уходит наружу на 2');
});

test('M2: далёкая панель не затрагивается', () => {
  const sideQ = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  const A = panel(1, 'Боковина', { x: 0, y: 0, z: 0 }, 16, sideQ);
  const C = panel(3, 'Далеко', { x: 1000, y: 100, z: -500 }, 16);
  const root = { uid: 0, type: 'root', children: [A, C] };
  const affected = thicknessNeighbors(root, fakeWf(), [{ node: A, dT: 2 }]);
  assert.equal(affected.length, 0);
});

test('M2: нулевое/отсутствующее Δ — пусто, без падений', () => {
  const { root, A } = scene(16);
  assert.equal(thicknessNeighbors(root, fakeWf(), [{ node: A, dT: 0 }]).length, 0);
  assert.equal(thicknessNeighbors(root, fakeWf(), []).length, 0);
  assert.equal(thicknessNeighbors(null, fakeWf(), [{ node: A, dT: 2 }]).length, 0);
});
