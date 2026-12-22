/**
 * Тесты узловых точек (grips) параметричных размеров — редактирование
 * на холсте: измеряемые точки, размерная линия, сохранение ассоциативности.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  makeLinearDim, makeRadiusDim, makeAngleDim,
  dimGripsOf, dimGripsAll, dimGripTarget, pickDimGrip, pickDim, moveDimLineTo,
  measureDim, rebuildDims,
} from '../src/sketch/dims.js';

/* ===================== узлы линейного размера ===================== */

test('dimgrips: линейный размер — узлы p1, p2 и размерной линии', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  assert.ok(r.ok, 'размер построен');
  const grips = dimGripsOf(sk, r.dim);
  assert.equal(grips.length, 3, 'два измеряемых узла + узел линии');
  const kinds = grips.map(g => g.kind).sort();
  assert.deepEqual(kinds, ['dimline', 'dimpoint', 'dimpoint']);
  const line = grips.find(g => g.kind === 'dimline');
  assert.equal(line.x, 50);
  assert.equal(line.y, -20);
});

test('dimgrips: dimGripTarget — dimpoint даёт mode point, dimline даёт mode dimline', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  const grips = dimGripsOf(sk, r.dim);
  const pt = grips.find(g => g.kind === 'dimpoint');
  const t1 = dimGripTarget(sk, pt);
  assert.equal(t1.mode, 'point');
  assert.deepEqual(t1.points, [a]);
  const line = grips.find(g => g.kind === 'dimline');
  const t2 = dimGripTarget(sk, line);
  assert.equal(t2.mode, 'dimline');
  assert.equal(t2.dimId, r.dim.id);
});

test('dimgrips: moveDimLineTo меняет положение линии, значение не трогает', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  const valueBefore = r.dim.value;
  const res = moveDimLineTo(sk, r.dim.id, { x: 50, y: -35 });
  assert.ok(res.ok, 'линия перемещена');
  assert.equal(r.dim.at.y, -35, 'новая позиция линии');
  assert.equal(r.dim.off, -35, 'отступ пересчитан');
  assert.equal(r.dim.value, valueBefore, 'значение не изменилось');
});

test('dimgrips: moveDimLineTo для размера по оси Y', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 0, 100);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'y', at: { x: -20, y: 50 } });
  assert.ok(r.ok);
  const res = moveDimLineTo(sk, r.dim.id, { x: -35, y: 50 });
  assert.ok(res.ok);
  assert.equal(r.dim.at.x, -35);
  assert.equal(r.dim.off, -35);
});

test('dimgrips: moveDimLineTo для параллельного (aligned) размера', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 100);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'aligned' });
  assert.ok(r.ok);
  const before = { ...r.dim.at };
  // сдвигаем линию перпендикулярно отрезку
  const res = moveDimLineTo(sk, r.dim.id, { x: before.x + 10, y: before.y - 10 });
  assert.ok(res.ok);
  assert.notDeepEqual(r.dim.at, before, 'позиция линии изменилась');
});

/* ===================== узлы радиального размера ===================== */

test('dimgrips: радиальный размер — узел центра и узел линии', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const e = M.addCircle(sk, c, 25);
  const r = makeRadiusDim(sk, e, { kind: 'radius' });
  assert.ok(r.ok);
  const grips = dimGripsOf(sk, r.dim);
  assert.equal(grips.length, 2, 'центр + линия');
  const center = grips.find(g => g.kind === 'dimpoint');
  assert.ok(center, 'узел центра есть');
  assert.equal(center.ptId, c);
  const line = grips.find(g => g.kind === 'dimline');
  assert.ok(line, 'узел линии есть');
});

test('dimgrips: moveDimLineTo для радиального размера меняет угол выносной', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const e = M.addCircle(sk, c, 25);
  const r = makeRadiusDim(sk, e, { kind: 'radius', at: { x: 25, y: 0 } });
  assert.ok(r.ok);
  const res = moveDimLineTo(sk, r.dim.id, { x: 0, y: 50 });
  assert.ok(res.ok);
  // линия должна быть на оси Y (угол 90°)
  assert.ok(Math.abs(r.dim.at.x) < 1e-6, 'at.x ≈ 0');
  assert.ok(r.dim.at.y > 25, 'at.y > радиуса');
});

/* ===================== узлы углового размера ===================== */

test('dimgrips: угловой размер — только узел линии', () => {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, 0, 0), p2 = M.addPoint(sk, 100, 0);
  const p3 = M.addPoint(sk, 0, 0), p4 = M.addPoint(sk, 0, 100);
  const e1 = M.addLine(sk, p1, p2), e2 = M.addLine(sk, p3, p4);
  const r = makeAngleDim(sk, e1, e2, {});
  assert.ok(r.ok);
  const grips = dimGripsOf(sk, r.dim);
  assert.equal(grips.length, 1, 'только узел линии');
  assert.equal(grips[0].kind, 'dimline');
});

/* ===================== ассоциативность ===================== */

test('dimgrips: после moveDimLineTo rebuildDims сохраняет значение', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  moveDimLineTo(sk, r.dim.id, { x: 50, y: -40 });
  const res = rebuildDims(sk, { follow: true });
  assert.equal(res.changed, 1, 'размер перестроен');
  assert.equal(r.dim.value, 100, 'значение осталось 100');
});

test('dimgrips: pickDimGrip находит узел по экранным координатам', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  // проекция: 1 мм = 1 px, Y инвертирован
  const project = p => ({ x: p.x, y: -p.y });
  const g = pickDimGrip(sk, { x: 50, y: 20 }, project, 7);
  assert.ok(g, 'узел линии найден');
  assert.equal(g.kind, 'dimline');
  assert.equal(g.dimId, r.dim.id);
});

test('dimgrips: pickDim возвращает dimId nearest размера', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  const project = p => ({ x: p.x, y: -p.y });
  const hit = pickDim(sk, { x: 50, y: 20 }, project, 7);
  assert.ok(hit, 'размер найден');
  assert.equal(hit.dimId, r.dim.id);
});

test('dimgrips: dimGripsAll возвращает узлы всех размеров', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const c = M.addPoint(sk, 0, 200);
  const e = M.addCircle(sk, c, 25);
  makeLinearDim(sk, a, b, { axis: 'x' });
  makeRadiusDim(sk, e, { kind: 'radius' });
  const all = dimGripsAll(sk);
  assert.ok(all.length >= 5, 'узлы обоих размеров: ' + all.length);
  const dimIds = new Set(all.map(g => g.dimId));
  assert.equal(dimIds.size, 2, 'два разных размера');
});
