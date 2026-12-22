import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { gripsOf, gripsForSelection, pickGrip, gripTarget, GRIP_PX } from '../src/sketch/grips.js';
import { applyFillet, applyFilletBetween } from '../src/sketch/shapeops.js';

/* ===================== узловые точки (grips) ===================== */

/** Отрезок (0,0)–(100,0). */
function lineSk() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  const b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b);
  return { sk, id, a, b };
}

/** Прямоугольник из четырёх отрезков — вершины общие (склеиваются в узлы). */
function rectSk() {
  const sk = M.createSketch();
  const p = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0),
    M.addPoint(sk, 100, 60), M.addPoint(sk, 0, 60)
  ];
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, p[i], p[(i + 1) % 4], { loop: 0, section: 1 }));
  return { sk, ids, p };
}

test('grips: отрезок — два конца и середина', () => {
  const { sk, id } = lineSk();
  const g = gripsOf(sk, M.entityOf(sk, id));
  assert.equal(g.length, 3, '2 конца + середина');
  assert.deepEqual(g.map(x => x.kind).sort(), ['end', 'end', 'mid']);
  const mid = g.find(x => x.kind === 'mid');
  assert.equal(mid.x, 50); assert.equal(mid.y, 0);
});

test('grips: дуга — концы, центр и середина дуги', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const a = M.addPoint(sk, 50, 0);
  const b = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, a, b, 50, true);
  const g = gripsOf(sk, M.entityOf(sk, id));
  assert.equal(g.length, 4, '2 конца + центр + середина');
  const kinds = g.map(x => x.kind).sort();
  assert.deepEqual(kinds, ['center', 'end', 'end', 'mid']);
  const mid = g.find(x => x.kind === 'mid');
  // полукруг от (50,0) до (0,50) — середина на 45°
  assert.ok(Math.abs(mid.x - 50 * Math.SQRT1_2) < 1e-6, 'середина дуги на 45°');
  assert.ok(Math.abs(mid.y - 50 * Math.SQRT1_2) < 1e-6);
});

test('grips: окружность — центр и четыре радиальные ручки', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 10);
  const id = M.addCircle(sk, c, 25);
  const g = gripsOf(sk, M.entityOf(sk, id));
  assert.equal(g.length, 5, 'центр + 4 ручки радиуса');
  assert.equal(g.filter(x => x.kind === 'quad').length, 4);
  const quad = g.find(x => x.kind === 'quad');
  assert.ok(Math.abs(Math.hypot(quad.x - 10, quad.y - 10) - 25) < 1e-9, 'ручка лежит на окружности');
});

test('grips: эллипс — центр и четыре осевые ручки (rx/ry)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const id = M.addEllipse(sk, c, 30, 20, 0);
  const g = gripsOf(sk, M.entityOf(sk, id));
  assert.equal(g.length, 5, 'центр + 4 осевые ручки');
  assert.equal(g[0].kind, 'center');
  assert.equal(g.filter(x => x.kind === 'quad').length, 4);
  // rx+ на (30, 0), rx- на (-30, 0), ry+ на (0, 20), ry- на (0, -20)
  const rxPlus = g.find(x => x.key === 'rx+');
  assert.ok(rxPlus, 'ручка rx+ есть');
  assert.ok(Math.abs(rxPlus.x - 30) < 1e-9 && Math.abs(rxPlus.y) < 1e-9, 'rx+ на (30,0)');
  const ryPlus = g.find(x => x.key === 'ry+');
  assert.ok(ryPlus, 'ручка ry+ есть');
  assert.ok(Math.abs(ryPlus.x) < 1e-9 && Math.abs(ryPlus.y - 20) < 1e-9, 'ry+ на (0,20)');
});

test('grips: осевая ручка эллипса даёт цель ellipseAxis с axis/sign', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 10);
  const id = M.addEllipse(sk, c, 30, 20, 0);
  const g = gripsForSelection(sk, [id]);
  const rxPlus = g.find(x => x.key === 'rx+');
  const t = gripTarget(sk, rxPlus);
  assert.equal(t.mode, 'ellipseAxis');
  assert.equal(t.axis, 'rx');
  assert.equal(t.sign, 1);
  assert.equal(t.centerId, c);
  assert.deepEqual(t.points, [], 'осевая ручка не двигает точки');
  const ryMinus = g.find(x => x.key === 'ry-');
  const t2 = gripTarget(sk, ryMinus);
  assert.equal(t2.mode, 'ellipseAxis');
  assert.equal(t2.axis, 'ry');
  assert.equal(t2.sign, -1);
});

test('grips: осевые ручки эллипса с поворотом rot', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  // rot = π/2 (90°): ось rx поворачивается на ось Y
  const id = M.addEllipse(sk, c, 30, 20, Math.PI / 2);
  const g = gripsOf(sk, M.entityOf(sk, id));
  const rxPlus = g.find(x => x.key === 'rx+');
  // при rot=π/2: rx+ = c + (rx*cos, rx*sin) = (0, 30)
  assert.ok(Math.abs(rxPlus.x) < 1e-9 && Math.abs(rxPlus.y - 30) < 1e-9, 'rx+ при повороте 90° на (0,30)');
});

test('grips: общая точка — одна ручка (склейка совпадающих вершин)', () => {
  const { sk, ids } = rectSk();
  const g = gripsForSelection(sk, ids);
  // 4 вершины + 4 середины (середины не склеиваются — у сторон разные)
  assert.equal(g.filter(x => x.kind === 'end').length, 4, 'углы показаны один раз');
});

test('grips: захват узла — по экранным пикселям, с приоритетом вершины', () => {
  const { sk, id } = lineSk();
  const project = p => ({ x: p.x, y: -p.y });   // 1 мм = 1 px
  const g = pickGrip(sk, [id], { x: 0, y: 0 }, project, GRIP_PX);
  assert.ok(g, 'узел в начале отрезка найден');
  assert.equal(g.kind, 'end');
  assert.equal(pickGrip(sk, [id], { x: 50, y: 0 }, project, GRIP_PX).kind, 'mid', 'середина');
  assert.equal(pickGrip(sk, [id], { x: 100, y: 0 }, project, GRIP_PX).key, 'p2', 'второй конец');
  assert.equal(pickGrip(sk, [id], { x: 25, y: 20 }, project, GRIP_PX), null, 'мимо узлов — ничего');
});

test('grips: цель — вершина тянет одну точку, середина — весь элемент', () => {
  const { sk, id } = lineSk();
  const e = M.entityOf(sk, id);
  const g = gripsForSelection(sk, [id]);
  const tEnd = gripTarget(sk, g.find(x => x.kind === 'end'));
  assert.equal(tEnd.mode, 'point');
  assert.deepEqual(tEnd.points, [e.p1]);
  const tMid = gripTarget(sk, g.find(x => x.kind === 'mid'));
  assert.equal(tMid.mode, 'body');
  assert.deepEqual(tMid.points.slice().sort(), [e.p1, e.p2].sort());
});

test('grips: радиальная ручка окружности меняет радиус (центр на месте)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 10);
  const id = M.addCircle(sk, c, 25);
  const g = gripsForSelection(sk, [id]).find(x => x.kind === 'quad');
  const t = gripTarget(sk, g);
  assert.equal(t.mode, 'radius');
  assert.equal(t.centerId, c);
  assert.equal(t.points.length, 0);
});

/* ===================== скругление по любым элементам ===================== */

test('скругление: два свободных отрезка без общей вершины (тангенциальное)', () => {
  const sk = M.createSketch();
  const a1 = M.addPoint(sk, 0, 0), a2 = M.addPoint(sk, 10, 0);
  const b1 = M.addPoint(sk, 10, 0), b2 = M.addPoint(sk, 10, 10);
  const idA = M.addLine(sk, a1, a2);
  const idB = M.addLine(sk, b1, b2);
  const res = applyFilletBetween(sk, idA, idB, 2);
  assert.ok(res.ok, res.error || '');
  assert.equal(res.ids.length, 3, 'два обрезанных отрезка + дуга');
  const arc = M.entityOf(sk, res.ids[1]);
  assert.equal(arc.type, 'arc');
  assert.ok(Math.abs(arc.r - 2) < 1e-6, 'радиус дуги = 2');
  const c = M.pointOf(sk, arc.c);
  // центр на расстоянии r от обеих прямых: (8, 2)
  assert.ok(Math.abs(c.x - 8) < 1e-4 && Math.abs(c.y - 2) < 1e-4, `центр ${c.x},${c.y}`);
});

test('скругление: угол контура детали (общая вершина) — как раньше', () => {
  const sk = M.createSketch();
  const a1 = M.addPoint(sk, 0, 0), a2 = M.addPoint(sk, 10, 0);
  const b1 = M.addPoint(sk, 10, 0), b2 = M.addPoint(sk, 10, 10);
  const idA = M.addLine(sk, a1, a2, { loop: 0, section: 1 });
  const idB = M.addLine(sk, b1, b2, { loop: 0, section: 1 });
  const res = applyFillet(sk, idA, idB, 2);
  assert.ok(res.ok, res.error || '');
  assert.equal(res.ids.length, 3);
  const arc = M.entityOf(sk, res.ids[1]);
  assert.equal(arc.type, 'arc');
  assert.ok(Math.abs(arc.r - 2) < 1e-6);
});

test('скругление: элементы из разных контуров — отказ с причиной', () => {
  const sk = M.createSketch();
  const a1 = M.addPoint(sk, 0, 0), a2 = M.addPoint(sk, 10, 0);
  const b1 = M.addPoint(sk, 10, 0), b2 = M.addPoint(sk, 10, 10);
  const idA = M.addLine(sk, a1, a2, { loop: 0, section: 1 });
  const idB = M.addLine(sk, b1, b2, { loop: 1, section: 1 });
  const res = applyFillet(sk, idA, idB, 2);
  assert.equal(res.ok, false);
  assert.match(res.error, /разных контуров/);
});

test('скругление: элемент контура и свободный элемент — отказ (разные миры)', () => {
  const sk = M.createSketch();
  const a1 = M.addPoint(sk, 0, 0), a2 = M.addPoint(sk, 10, 0);
  const b1 = M.addPoint(sk, 10, 0), b2 = M.addPoint(sk, 10, 10);
  const idA = M.addLine(sk, a1, a2, { loop: 0, section: 1 });
  const idB = M.addLine(sk, b1, b2);
  const res = applyFillet(sk, idA, idB, 2);
  assert.equal(res.ok, false);
  assert.match(res.error, /разных контуров/);
});

test('скругление: отрезок и окружность (любая пара элементов)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const idC = M.addCircle(sk, c, 10);
  const l1 = M.addPoint(sk, 0, 20), l2 = M.addPoint(sk, 30, 20);
  const idL = M.addLine(sk, l1, l2);
  const res = applyFilletBetween(sk, idC, idL, 5);
  assert.ok(res.ok, res.error || '');
  const arcId = res.ids.find(id => M.entityOf(sk, id).type === 'arc');
  assert.ok(arcId, 'построена дуга сопряжения');
  const arc = M.entityOf(sk, arcId);
  assert.ok(Math.abs(arc.r - 5) < 1e-6, 'радиус сопряжения 5');
  const cc = M.pointOf(sk, arc.c);
  assert.ok(Math.abs(Math.hypot(cc.x, cc.y) - 15) < 1e-3, 'центр на расстоянии R+r от центра окружности');
  assert.ok(Math.abs(Math.abs(cc.y - 20) - 5) < 1e-3, 'центр на расстоянии r от прямой');
  // окружность не исчезает — она не подрезается касательной дугой
  assert.ok(sk.entities.some(e => e.type === 'circle'), 'окружность сохранена');
});

/* ============ ручка радиуса дуги (solidcraft Path::ArcRadius) ============ */

test('grips: ручка середины дуги меняет радиус, а не двигает дугу (solidcraft)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 30, 0), p2 = M.addPoint(sk, 0, 30);
  const id = M.addArc(sk, c, p1, p2, 30, true, { loop: 0 });
  const g = gripsForSelection(sk, [id]);
  const mid = g.find(x => x.kind === 'mid');
  assert.ok(mid, 'у дуги есть ручка середины');
  const t = gripTarget(sk, mid);
  assert.equal(t.mode, 'arcRadius', 'solidcraft: дуга, схваченная за тело, меняет радиус');
  assert.equal(t.centerId, c, 'центр дуги — опора радиуса');
  assert.deepEqual(t.points, [p1, p2], 'двигаются концы, а не центр');
});
