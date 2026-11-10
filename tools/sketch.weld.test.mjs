/* ============ склейка совпадающих точек (итерация 17, FluidCAD §4.14) ============
 *
 * Правило перенесено из FluidCAD (`lib/sketch-solver/solve.ts`):
 *   * GLUE_TOL_MM = 1e-6 — «Points closer than this (both axes, in mm) coincide
 *     by value»: совпадение проверяется ПО КОРОБКЕ (|dx| ≤ tol И |dy| ≤ tol);
 *   * точки, совпавшие по значению, кластеризуются (union-find) и получают по
 *     строке «p[a] − p[b]» — «неконстрейнтная цепочка едет как один кластер»;
 *   * ФИКСИРОВАННЫЕ точки в склейку не входят: совпадение с опорной геометрией
 *     склеивать нельзя.
 *
 * Вторая половина правила — в модели: совпавшие точки сливаются в ОДНУ точку
 * (ссылки переносятся, выродившиеся элементы убираются) — это делает контур
 * без «шва» после того, как пользователь опустил узел на другой узел.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { solve } from '../src/sketch/solver.js';

/* ---------------- A. кластеры совпадающих точек ---------------- */

test('склейка: точки, совпавшие по обеим осям, образуют кластер', () => {
  const pts = [{ id: 1, x: 10, y: 20 }, { id: 2, x: 10 + 5e-7, y: 20 - 5e-7 }];
  const a = M.pointClusters(pts);
  assert.equal(a.size, 1, 'одна точка-не- представитель');
  assert.equal(a.get(2), 1);
});

test('склейка: совпадение проверяется по коробке (FluidCAD «both axes»)', () => {
  // по x совпадают (0.5 мкм), по y — расходятся на 1 мм: кластера НЕТ
  const pts = [{ id: 1, x: 10, y: 20 }, { id: 2, x: 10 + 5e-7, y: 21 }];
  assert.equal(M.pointClusters(pts).size, 0, 'точки по коробке не совпадают');
});

test('склейка: цепочка из трёх совпавших точек — один кластер', () => {
  const pts = [
    { id: 1, x: 0, y: 0 },
    { id: 2, x: 4e-7, y: 0 },
    { id: 3, x: 9e-7, y: 0 }
  ];
  const a = M.pointClusters(pts);
  assert.equal(a.size, 2, 'две точки-не-представителя');
  assert.equal(a.get(2), 1);
  assert.equal(a.get(3), 1);
});

/* ---------------- B. слияние точек в модели ---------------- */

/** Две точки A,B на одном месте + отрезки от них в стороны. */
function coincidentSk() {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 0, 0);            // совпадает с A
  const C = M.addPoint(sk, 100, 0);
  const D = M.addPoint(sk, 0, 100);
  const l1 = M.addLine(sk, A, C);
  const l2 = M.addLine(sk, B, D);
  return { sk, A, B, C, D, l1, l2 };
}

test('склейка: совпавшие точки сливаются в одну, ссылки элементов переносятся', () => {
  const { sk, A, B, C, D } = coincidentSk();
  const r = M.weldPoints(sk);
  assert.equal(r.merged, 1, 'слита одна точка');
  assert.equal(sk.points.length, 3, 'вместо четырёх точек — три');
  assert.ok(!sk.points.some(p => p.id === B), 'точка-дубль удалена');
  const l2 = sk.entities.find(e => e.id !== undefined && e.p1 === A) || sk.entities[1];
  const e2 = sk.entities.find(e => e.p2 === D || e.p1 === D);
  assert.ok(e2, 'второй отрезок жив');
  assert.ok(e2.p1 === A || e2.p2 === A, 'конец отрезка перенаправлен на представителя');
  assert.ok(M.pointOf(sk, C) && M.pointOf(sk, D), 'остальные точки целы');
});

test('склейка: ссылки ограничений перенаправляются на представителя', () => {
  const { sk, A, B } = coincidentSk();
  M.addConstraint(sk, { type: 'distancePP', refs: [M.P(B), M.P(A)], value: 0, driving: true });
  const r = M.weldPoints(sk);
  assert.equal(r.merged, 1);
  const c = sk.constraints[0];
  assert.deepEqual(c.refs, [M.P(A), M.P(A)], 'обе ссылки на представителя');
});

test('склейка: ссылки размеров (dim.p1/dim.p2) перенаправляются', () => {
  const { sk, A, B } = coincidentSk();
  sk.dims.push({ id: 1, type: 'linear', axis: 'x', p1: B, p2: A, value: 10, text: '10' });
  M.weldPoints(sk);
  assert.equal(sk.dims[0].p1, A, 'p1 размера перенаправлен');
  assert.equal(sk.dims[0].p2, A, 'p2 размера перенаправлен');
});

test('склейка: ребро нулевой длины (шов) убирается', () => {
  const { sk, A, B } = coincidentSk();
  // в живой модели такое ребро создать нельзя (addLine отбрасывает короткие
  // отрезки), но после склейки оно возможно — проверяем уборку
  sk.entities.push({ id: 999, type: 'line', p1: A, p2: B });
  M.weldPoints(sk);
  assert.equal(sk.entities.find(e => e.id === 999), undefined, 'вырожденное ребро убрано');
});

test('склейка: фильтр по перенесённому узлу — чужие совпадения не трогаем', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 0, 0);            // совпадает с A
  const X = M.addPoint(sk, 200, 0);
  const Y = M.addPoint(sk, 200, 0);          // совпадает с X — другой кластер
  M.addLine(sk, A, M.addPoint(sk, 100, 0));
  M.addLine(sk, B, M.addPoint(sk, 0, 100));
  M.addLine(sk, X, M.addPoint(sk, 300, 0));
  M.addLine(sk, Y, M.addPoint(sk, 200, 100));
  const r = M.weldPoints(sk, undefined, new Set([A]));
  assert.equal(r.merged, 1, 'слит только кластер перенесённого узла');
  assert.ok(M.pointOf(sk, Y), 'чужой кластер не тронут');
  assert.ok(M.pointOf(sk, X), 'чужой кластер не тронут');
});

test('склейка: представитель наследует закреплённость участника кластера', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 0, 0, { fixed: true });
  M.addLine(sk, A, M.addPoint(sk, 100, 0));
  M.addLine(sk, B, M.addPoint(sk, 0, 100));
  M.weldPoints(sk);
  assert.ok(M.pointOf(sk, A).fixed, 'представитель стал закреплённым');
});

/* ---------------- C. решатель: кластер едет как одно ---------------- */

/** Две совпавшие точки A,B, каждая — конец своего отрезка. */
function chainSk() {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 0, 0);            // совпадает с A
  const C = M.addPoint(sk, 100, 0);
  const D = M.addPoint(sk, 0, 100);
  M.addLine(sk, A, C);
  M.addLine(sk, B, D);
  return { sk, A, B, C, D };
}

/** «Остаться на месте» для всех точек, кроме перетаскиваемой (как в ui.js). */
function stayOf(sk, skipId) {
  const stay = {};
  for (const p of sk.points) if (p.id !== skipId) stay[p.id] = { x: p.x, y: p.y };
  return stay;
}

test('решатель: без склейки совпавшие точки расходятся при переносе', () => {
  const { sk, A, B } = chainSk();
  const r = solve(sk, { drag: [{ id: A, x: 50, y: 0 }], stay: stayOf(sk, A) });
  const a = r.sketch.points.find(p => p.id === A);
  const b = r.sketch.points.find(p => p.id === B);
  assert.ok(Math.abs(a.x - 50) < 5, 'перетаскиваемая точка поехала: x=' + a.x);
  assert.ok(Math.abs(b.x) < 5, 'вторая точка осталась на месте: x=' + b.x);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 10, 'точки разошлись');
});

test('решатель: со склейкой совпавшие точки едут как один кластер', () => {
  const { sk, A, B } = chainSk();
  const r = solve(sk, { drag: [{ id: A, x: 50, y: 0 }], stay: stayOf(sk, A), glue: true });
  const a = r.sketch.points.find(p => p.id === A);
  const b = r.sketch.points.find(p => p.id === B);
  assert.ok(Math.abs(a.x - 50) < 5, 'перетаскиваемая точка поехала: x=' + a.x);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01,
    'кластер едет как одно, расхождение ' + Math.hypot(a.x - b.x, a.y - b.y));
});

test('решатель: закреплённая точка в склейку не входит (FluidCAD)', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0, { fixed: true });
  const B = M.addPoint(sk, 0, 0);            // совпадает с закреплённой
  M.addLine(sk, A, M.addPoint(sk, 100, 0));
  M.addLine(sk, B, M.addPoint(sk, 0, 100));
  const r = solve(sk, { drag: [{ id: B, x: 50, y: 0 }], stay: stayOf(sk, B), glue: true });
  const a = r.sketch.points.find(p => p.id === A);
  const b = r.sketch.points.find(p => p.id === B);
  assert.equal(a.x, 0, 'закреплённая точка на месте');
  assert.ok(Math.abs(b.x - 50) < 5, 'свободная точка уехала: x=' + b.x);
});

test('решатель: склейка не ломает расчёт, когда совпадений нет', () => {
  const { sk, A } = chainSk();
  const plain = solve(sk, { drag: [{ id: A, x: 50, y: 0 }], stay: stayOf(sk, A) });
  const glued = solve(sk, { drag: [{ id: A, x: 50, y: 0 }], stay: stayOf(sk, A), glue: true });
  assert.ok(glued.ok, 'расчёт без конфликтов');
  const pa = plain.sketch.points.find(p => p.id === A);
  const ga = glued.sketch.points.find(p => p.id === A);
  assert.ok(Math.hypot(pa.x - ga.x, pa.y - ga.y) < 1e-6, 'результат не изменился');
});
