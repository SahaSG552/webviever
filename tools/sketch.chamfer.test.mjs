/**
 * Юнит-тесты Ф5б — правка кривых: фаска (chamfer) и соединение (connect)
 * по контрактам Rhino (research/rhino_2d_param_map.md, §3.1 плана).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { chamferBetweenLines } from '../src/sketch/geom2d.js';
import { applyChamferBetween, applyConnect, primsOf } from '../src/sketch/shapeops.js';

/* ---------- чистая геометрия ---------- */

test('фаска: L-угол, цепь голова-к-хвосту — отступы в тело отрезков', () => {
  const r = chamferBetweenLines(
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 80 } }, 20);
  assert.deepEqual({ x: r.t1.x, y: r.t1.y }, { x: 80, y: 0 });
  assert.deepEqual({ x: r.t2.x, y: r.t2.y }, { x: 100, y: 20 });
  assert.equal(r.trimA, true);
  assert.equal(r.trimB, true);
  assert.equal(r.extA, false);
  assert.equal(r.extB, false);
});

test('фаска: ориентация отрезков «от угла» — тот же результат', () => {
  const r = chamferBetweenLines(
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 0, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 80 } }, 20);
  assert.deepEqual({ x: r.t1.x, y: r.t1.y }, { x: 80, y: 0 });
  assert.deepEqual({ x: r.t2.x, y: r.t2.y }, { x: 100, y: 20 });
});

test('фаска: dist больше длины — продление (Rhino Extend-семантика)', () => {
  const r = chamferBetweenLines(
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 80 } }, 150);
  // дальний конец (0,0): продолжение за него на 150 от угла
  assert.deepEqual({ x: r.t1.x, y: r.t1.y }, { x: -50, y: 0 });
  assert.equal(r.extA, true);
  assert.equal(r.trimA, false);
});

test('фаска: разные dist1/dist2', () => {
  const r = chamferBetweenLines(
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 80 } }, 10, 30);
  assert.deepEqual({ x: r.t1.x, y: r.t1.y }, { x: 90, y: 0 });
  assert.deepEqual({ x: r.t2.x, y: r.t2.y }, { x: 100, y: 30 });
});

test('фаска: параллельные отрезки — null', () => {
  assert.equal(chamferBetweenLines(
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
    { type: 'line', a: { x: 0, y: 5 }, b: { x: 10, y: 5 } }, 3), null);
});

/* ---------- операции над скетчем ---------- */

/** L из двух отрезков с общей вершиной (как соседние рёбра контура). */
function lSketch() {
  const sk = M.createSketch();
  const p0 = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 100, 0);
  const p2 = M.addPoint(sk, 100, 80);
  const a = M.addLine(sk, p0, p1);
  const b = M.addLine(sk, p1, p2);
  return { sk, a, b, p1 };
}

test('applyChamferBetween: два отрезка → два укороченных + сегмент фаски', () => {
  const { sk, a, b } = lSketch();
  const r = applyChamferBetween(sk, a, b, 20);
  assert.equal(r.ok, true, r.error);
  // после замены: 3 отрезка
  const lines = sk.entities.filter(e => e.type === 'line');
  assert.equal(lines.length, 3);
  const prims = primsOf(sk, lines);
  // точки фаски на местах
  const pts = prims.flatMap(p => [p.a, p.b]);
  const near = (q, x, y) => pts.some(p => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);
  assert.ok(near({}, 80, 0) || pts.some(p => Math.abs(p.x - 80) < 1e-6 && Math.abs(p.y - 0) < 1e-6), 't1=(80,0)');
  assert.ok(pts.some(p => Math.abs(p.x - 100) < 1e-6 && Math.abs(p.y - 20) < 1e-6), 't2=(100,20)');
  // старая общая вершина (100,0) исчезла
  assert.ok(!pts.some(p => Math.abs(p.x - 100) < 1e-6 && Math.abs(p.y - 0) < 1e-6), 'угол срезан');
});

test('applyChamferBetween: дуга отклоняется с понятной ошибкой', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const arc = M.addArc(sk, c, p1, p2, 50, true);
  const l = M.addLine(sk, M.addPoint(sk, 50, 0), M.addPoint(sk, 100, 0));
  const r = applyChamferBetween(sk, arc, l, 10);
  assert.equal(r.ok, false);
  assert.match(r.error, /отрезк/);
});

test('applyConnect: два отрезка с зазором продлеваются до угла', () => {
  const sk = M.createSketch();
  // отрезки НЕ сомкнуты: конец первого (90,0), начало второго (100,10) — зазор
  const a = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 90, 0));
  const b = M.addLine(sk, M.addPoint(sk, 100, 10), M.addPoint(sk, 100, 80));
  const r = applyConnect(sk, a, b);
  assert.equal(r.ok, true, r.error);
  const lines = sk.entities.filter(e => e.type === 'line');
  assert.equal(lines.length, 2);
  const prims = primsOf(sk, lines);
  const pts = prims.flatMap(p => [p.a, p.b]);
  // оба сомкнуты в точке угла (100,0)
  assert.ok(pts.some(p => Math.abs(p.x - 100) < 1e-6 && Math.abs(p.y - 0) < 1e-6), 'угол (100;0)');
});

test('applyConnect: пересекающиеся отрезки подрезаются до угла', () => {
  const sk = M.createSketch();
  // крест: перекрытие за точкой пересечения (50,50)
  const a = M.addLine(sk, M.addPoint(sk, 0, 50), M.addPoint(sk, 100, 50));
  const b = M.addLine(sk, M.addPoint(sk, 50, 100), M.addPoint(sk, 50, 0));
  const r = applyConnect(sk, a, b);
  assert.equal(r.ok, true, r.error);
  const prims = primsOf(sk, sk.entities.filter(e => e.type === 'line'));
  // у каждого отрезка одна из точек — угол (50,50), вторая — далеко
  for (const p of prims) {
    const atCorner = [p.a, p.b].some(q => Math.abs(q.x - 50) < 1e-6 && Math.abs(q.y - 50) < 1e-6);
    assert.ok(atCorner, 'отрезок доходит до угла');
  }
});

test('applyConnect: параллельные — отказ', () => {
  const sk = M.createSketch();
  const a = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 10, 0));
  const b = M.addLine(sk, M.addPoint(sk, 0, 5), M.addPoint(sk, 10, 5));
  const r = applyConnect(sk, a, b);
  assert.equal(r.ok, false);
  assert.match(r.error, /параллельн/);
});
