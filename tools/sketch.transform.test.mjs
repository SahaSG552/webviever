/**
 * Юнит-тесты Ф5в — трансформы выделения: Rhino Align / Distribute / SetPt
 * (панель Transform; docs/agents/2d-refactor-plan.md §Ф5, §3.1).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  alignEntities, distributeEntities, setPointAxis,
  selectionBBox, transformInPlace
} from '../src/sketch/modify.js';

/** Два отдельных прямоугольника: A (0..100, 0..50), B (200..320, 120..200). */
function twoRects() {
  const sk = M.createSketch();
  const a0 = M.addPoint(sk, 0, 0), a1 = M.addPoint(sk, 100, 0);
  const a2 = M.addPoint(sk, 100, 50), a3 = M.addPoint(sk, 0, 50);
  const A = [
    M.addLine(sk, a0, a1), M.addLine(sk, a1, a2),
    M.addLine(sk, a2, a3), M.addLine(sk, a3, a0)
  ];
  const b0 = M.addPoint(sk, 200, 120), b1 = M.addPoint(sk, 320, 120);
  const b2 = M.addPoint(sk, 320, 200), b3 = M.addPoint(sk, 200, 200);
  const B = [
    M.addLine(sk, b0, b1), M.addLine(sk, b1, b2),
    M.addLine(sk, b2, b3), M.addLine(sk, b3, b0)
  ];
  return { sk, A, B };
}

/* ---------- габарит и перенос ---------- */

test('selectionBBox: по точкам сущностей', () => {
  const { sk, A, B } = twoRects();
  assert.deepEqual(selectionBBox(sk, A), { x0: 0, y0: 0, x1: 100, y1: 50 });
  const bb = selectionBBox(sk, [...A, ...B]);
  assert.deepEqual(bb, { x0: 0, y0: 0, x1: 320, y1: 200 });
  assert.equal(selectionBBox(sk, []), null);
});

test('transformInPlace: общие точки двигаются один раз', () => {
  const { sk, A } = twoRects();
  const r = transformInPlace(sk, A, p => ({ x: p.x + 10, y: p.y + 5 }));
  assert.equal(r.ok, true);
  assert.equal(r.points.length, 4);   // 4 уникальные вершины, не 8
  const bb = selectionBBox(sk, A);
  assert.deepEqual(bb, { x0: 10, y0: 5, x1: 110, y1: 55 });
});

/* ---------- выравнивание ---------- */

test('align: по левому краю (min по X) — обе фигуры прижаты к x0', () => {
  const { sk, A, B } = twoRects();
  const r = alignEntities(sk, [...A, ...B], 'x', 'min');
  assert.equal(r.ok, true);
  assert.deepEqual(selectionBBox(sk, A), { x0: 0, y0: 0, x1: 100, y1: 50 });
  assert.deepEqual(selectionBBox(sk, B), { x0: 0, y0: 120, x1: 120, y1: 200 });
});

test('align: по центру Y — середины совпадают, размеры сохраняются', () => {
  const { sk, A, B } = twoRects();
  const r = alignEntities(sk, [...A, ...B], 'y', 'center');
  assert.equal(r.ok, true);
  const ba = selectionBBox(sk, A), bb = selectionBBox(sk, B);
  assert.equal((ba.y0 + ba.y1) / 2, (bb.y0 + bb.y1) / 2);
  assert.equal(bb.y1 - bb.y0, 80);    // высота B не изменилась
});

test('align: пустое выделение — отказ с ошибкой', () => {
  const { sk } = twoRects();
  const r = alignEntities(sk, [], 'x', 'min');
  assert.equal(r.ok, false);
  assert.match(r.error, /выбранных/);
});

/* ---------- распределение ---------- */

test('distribute: три отдельных отрезка — равные промежутки по X', () => {
  const sk = M.createSketch();
  // отрезки-вертикали x=0, x=100, x=300 (промежутки 100 и 200 → станут по 150)
  const l1 = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 0, 40));
  const l2 = M.addLine(sk, M.addPoint(sk, 100, 0), M.addPoint(sk, 100, 40));
  const l3 = M.addLine(sk, M.addPoint(sk, 300, 0), M.addPoint(sk, 300, 40));
  const r = distributeEntities(sk, [l1, l2, l3], 'x');
  assert.equal(r.ok, true);
  assert.equal(M.pointOf(sk, M.entityOf(sk, l1).p1).x, 0);
  assert.equal(M.pointOf(sk, M.entityOf(sk, l2).p1).x, 150);
  assert.equal(M.pointOf(sk, M.entityOf(sk, l3).p1).x, 300);
  assert.equal(M.pointOf(sk, M.entityOf(sk, l2).p1).y, 0);  // по Y не сдвинуто
});

test('distribute: связанные точками сущности — один кластер, отказ (<3)', () => {
  const { sk, A } = twoRects();       // контур: все 4 отрезка связаны
  const r = distributeEntities(sk, A, 'x');
  assert.equal(r.ok, false);
  assert.match(r.error, /3 отдельных/);
});

test('distribute: пустое выделение — отказ', () => {
  const { sk } = twoRects();
  assert.equal(distributeEntities(sk, [], 'x').ok, false);
});

/* ---------- задать координату ---------- */

test('setpt: уплощение по X — все точки на координате, Y без изменений', () => {
  const { sk, A, B } = twoRects();
  const r = setPointAxis(sk, [...A, ...B], 'x', 77);
  assert.equal(r.ok, true);
  assert.equal(r.points.length, 8);   // 4 + 4 уникальные вершины
  const bb = selectionBBox(sk, [...A, ...B]);
  assert.equal(bb.x0, 77);
  assert.equal(bb.x1, 77);
  assert.deepEqual({ y0: bb.y0, y1: bb.y1 }, { y0: 0, y1: 200 });
});

test('setpt: нечисловая координата — отказ', () => {
  const { sk, A } = twoRects();
  const r = setPointAxis(sk, A, 'x', NaN);
  assert.equal(r.ok, false);
  assert.match(r.error, /координата/);
});
