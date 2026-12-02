// Тесты контурных ручек панели (§render3d-plan R6): внешняя цепочка,
// отсев прямоугольников/дуг, сдвиг вершины (общая точка двух рёбер).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outerChain, isRectChain, editableChain, applyVertexMove } from '../src/contour-handles.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

test('outerChain: неупорядоченные элементы собираются в замкнутую цепочку', () => {
  // L-образный контур (6 вершин), элементы перемешаны и один развёрнут
  const elems = [
    line(60, 20, 30, 20),
    line(30, 40, 0, 40),
    line(0, 0, 60, 0),
    line(0, 40, 0, 0),
    line(30, 20, 30, 40),
    line(60, 0, 60, 20),
  ];
  const ch = outerChain({ elems });
  assert.ok(ch, 'цепочка найдена');
  assert.equal(ch.elems.length, 6);
  assert.equal(ch.lists.length, 0);
  // замкнутость
  const a = ch.elems[ch.elems.length - 1].p2, b = ch.elems[0].p1;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.5, 'цепочка замкнута');
});

test('isRectChain: прямоугольник из 4 осевых линий', () => {
  const rect = [line(0, 0, 40, 0), line(40, 0, 40, 30), line(40, 30, 0, 30), line(0, 30, 0, 0)];
  assert.equal(isRectChain(rect), true);
  // повёрнутый на 45° отрезок — не прямоугольник
  const skew = [line(0, 0, 40, 0), line(40, 0, 50, 20), line(50, 20, 10, 20), line(10, 20, 0, 0)];
  assert.equal(isRectChain(skew), false);
});

test('editableChain: прямоугольник и контур с дугой не редактируются вершинами', () => {
  const rect = { elems: [line(0, 0, 40, 0), line(40, 0, 40, 30), line(40, 30, 0, 30), line(0, 30, 0, 0)] };
  assert.equal(editableChain(rect), null, 'прямоугольник — ведут угловые ручки');
  const arc = {
    elems: [
      line(0, 0, 40, 0),
      { t: 'arc', c: { x: 40, y: 15 }, p1: { x: 40, y: 0 }, p2: { x: 40, y: 30 }, dir: 1, r: 15 },
      line(40, 30, 0, 30),
      line(0, 30, 0, 0),
    ],
  };
  assert.equal(editableChain(arc), null, 'дуга в цепочке — без вершинных ручек');
});

test('editableChain: L-образный контур редактируется', () => {
  const elems = [line(0, 0, 60, 0), line(60, 0, 60, 20), line(60, 20, 30, 20), line(30, 20, 30, 40), line(30, 40, 0, 40), line(0, 40, 0, 0)];
  const ch = editableChain({ elems });
  assert.ok(ch, 'L-контур редактируется');
  assert.equal(ch.elems.length, 6);
});

test('applyVertexMove: двигается общая точка двух соседних рёбер', () => {
  const elems = [line(0, 0, 40, 0), line(40, 0, 40, 20), line(40, 20, 0, 20), line(0, 20, 0, 0)];
  applyVertexMove(elems, 0, 50, -5); // вершина (40,0)
  assert.deepEqual(elems[0].p2, { x: 50, y: -5 }, 'конец elems[0]');
  assert.deepEqual(elems[1].p1, { x: 50, y: -5 }, 'начало elems[1]');
  assert.deepEqual(elems[1].p2, { x: 40, y: 20 }, 'остальные точки не тронуты');
});

test('applyVertexMove: замыкание по кругу (последняя вершина → начало первого)', () => {
  const elems = [line(0, 0, 40, 0), line(40, 0, 40, 20), line(40, 20, 0, 20), line(0, 20, 0, 0)];
  const j = elems.length - 1; // вершина конца последнего = (0,0)
  applyVertexMove(elems, j, 5, 5);
  assert.deepEqual(elems[j].p2, { x: 5, y: 5 });
  assert.deepEqual(elems[0].p1, { x: 5, y: 5 }, 'замкнулось на первое ребро');
});
