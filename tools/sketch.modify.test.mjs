/**
 * Юнит-тесты modify-операций (порт solidcraft Mod).
 * Запуск: node --test tools/sketch.modify.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import * as MOD from '../src/sketch/modify.js';
import * as DIMS from '../src/sketch/dims.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

function line(sk, x1, y1, x2, y2, meta) {
  const p1 = M.addPoint(sk, x1, y1);
  const p2 = M.addPoint(sk, x2, y2);
  return M.addLine(sk, p1, p2, meta);
}

test('alignMultiplier — выравнивание solidcraft (pattern.rs:20-28)', () => {
  assert.deepEqual([0, 1, 2, 3].map(i => MOD.alignMultiplier(i, 'right')), [0, 1, 2, 3]);
  assert.deepEqual([0, 1, 2, 3].map(i => MOD.alignMultiplier(i, 'left')), [0, -1, -2, -3]);
  // «центр» чередует стороны: нечётные — вправо, чётные — влево
  assert.deepEqual([0, 1, 2, 3].map(i => MOD.alignMultiplier(i, 'center')), [0, 1, -1, 2]);
  // reversed меняет знак
  assert.deepEqual([0, 1, 2].map(i => MOD.alignMultiplier(i, 'right', true)), [0, -1, -2]);
});

test('reflection — отражение относительно прямой', () => {
  const xf = MOD.reflection({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
  const p = xf({ x: 3, y: 5 });
  assert.ok(near(p.x, 3) && near(p.y, -5), 'отражение по оси X');
  // точка на оси не двигается
  const q = xf({ x: -7, y: 0 });
  assert.ok(near(q.x, -7) && near(q.y, 0));
  // вертикальная ось
  const xf2 = MOD.reflection({ a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  const r = xf2({ x: 4, y: 2 });
  assert.ok(near(r.x, -4) && near(r.y, 2));
});

test('rotation — поворот вокруг точки на 90°', () => {
  const xf = MOD.rotation({ x: 0, y: 0 }, 90);
  const p = xf({ x: 10, y: 0 });
  assert.ok(near(p.x, 0) && near(p.y, 10), 'поворот против часовой');
});

test('patternRectSlots — раскладка прямоугольного массива (pattern.rs:471-494)', () => {
  const slots = MOD.patternRectSlots({ count: 3, spacing: 20, dir: { x: 1, y: 0 } });
  assert.equal(slots.length, 2, 'количество включает исходник');
  assert.deepEqual(slots.map(s => s.offset), [{ x: 20, y: 0 }, { x: 40, y: 0 }]);
  // направление 2 по умолчанию — перпендикуляр первому
  const two = MOD.patternRectSlots({ count: 2, count2: 2, spacing: 20, spacing2: 10 });
  const offs = two.map(s => [s.offset.x, s.offset.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.deepEqual(offs, [[0, 10], [20, 0], [20, 10]]);
  // выравнивание «центр» — копии чередуются: +1, −1, +2
  const ctr = MOD.patternRectSlots({ count: 3, spacing: 20, align: 'center' });
  assert.deepEqual(ctr.map(s => s.offset.x), [20, -20]);
});

test('patternCircularSlots — раскладка кругового массива (pattern.rs:156-163)', () => {
  // полный оборот: шаг = угол / количество
  const full = MOD.patternCircularSlots({ center: { x: 0, y: 0 }, count: 6, angle: 360 });
  assert.equal(full.length, 5);
  assert.deepEqual(full.map(s => Math.round(s.deg)), [60, 120, 180, 240, 300]);
  // частичная дуга: шаг = угол / (количество − 1)
  const part = MOD.patternCircularSlots({ center: { x: 0, y: 0 }, count: 3, angle: 180 });
  assert.deepEqual(part.map(s => Math.round(s.deg)), [90, 180]);
});

test('cloneEntities + mirrorEntities — зеркало не трогает оригинал', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.mirrorEntities(sk, [id], { a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  assert.equal(res.ids.length, 1);
  const copy = M.entityOf(sk, res.ids[0]);
  const a = M.pointOf(sk, copy.p1), b = M.pointOf(sk, copy.p2);
  const xs = [a.x, b.x].sort((p, q) => p - q);
  assert.ok(near(xs[0], -10) && near(xs[1], 0), 'копия отражена по вертикали');
  // оригинал на месте
  const orig = M.entityOf(sk, id);
  assert.ok(near(M.pointOf(sk, orig.p1).x, 0));
});

test('mirrorEntities — направление дуги меняется (solidcraft: зеркало реверсирует обход)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 10, 0);
  const p2 = M.addPoint(sk, 0, 10);
  const id = M.addArc(sk, c, p1, p2, 10, true);
  const res = MOD.mirrorEntities(sk, [id], { a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  const copy = M.entityOf(sk, res.ids[0]);
  assert.equal(copy.dir, false, 'обход дуги отражён');
  assert.ok(near(copy.r, 10));
});

test('copyEntities — копия со смещением, оригинал остаётся', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3);
  const copy = M.entityOf(sk, res.ids[0]);
  assert.ok(near(M.pointOf(sk, copy.p1).x, 5) && near(M.pointOf(sk, copy.p1).y, 3));
  const orig = M.entityOf(sk, id);
  assert.ok(near(M.pointOf(sk, orig.p1).x, 0));
});

test('scaleEntities — масштаб на месте: точки и радиус', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 0);
  const p1 = M.addPoint(sk, 20, 0);
  const p2 = M.addPoint(sk, 10, 10);
  const id = M.addArc(sk, c, p1, p2, 10, true);
  const r = MOD.scaleEntities(sk, [id], { x: 0, y: 0 }, 2);
  assert.ok(r.ok);
  const e = M.entityOf(sk, id);
  assert.ok(near(e.r, 20), 'радиус удвоен');
  assert.ok(near(M.pointOf(sk, e.c).x, 20), 'центр удвоен');
  assert.ok(near(M.pointOf(sk, e.p1).x, 40));
  // отрицательный коэффициент — отказ
  assert.equal(MOD.scaleEntities(sk, [id], { x: 0, y: 0 }, -1).ok, false);
});

test('patternRect — создаёт count−1 копий со сдвигом', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const r = MOD.patternRect(sk, [id], { count: 3, spacing: 25, dir: { x: 1, y: 0 } });
  assert.ok(r.ok);
  assert.equal(r.ids.length, 2);
  const xs = r.ids.map(i => Math.round(M.pointOf(sk, M.entityOf(sk, i).p1).x)).sort((a, b) => a - b);
  assert.deepEqual(xs, [25, 50]);
});

test('patternCircular — копии повёрнуты вокруг центра', () => {
  const sk = M.createSketch();
  const id = line(sk, 10, 0, 20, 0);
  const r = MOD.patternCircular(sk, [id], { center: { x: 0, y: 0 }, count: 4, angle: 360 });
  assert.ok(r.ok);
  assert.equal(r.ids.length, 3);
  const ys = r.ids.map(i => Math.round(M.pointOf(sk, M.entityOf(sk, i).p1).y)).sort((a, b) => a - b);
  assert.deepEqual(ys, [-10, 0, 10]);
});

test('patternRect — предел копий 500 (solidcraft MAX_COPIES)', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const r = MOD.patternRect(sk, [id], { count: 600, spacing: 5 });
  assert.equal(r.ok, false);
  assert.match(r.error, /максимум/);
});

test('mirrorInPlace — контур отражается на месте, дуга меняет обход', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 0);
  const p1 = M.addPoint(sk, 20, 0);
  const p2 = M.addPoint(sk, 10, 10);
  const id = M.addArc(sk, c, p1, p2, 10, true, { loop: 0 });
  MOD.mirrorInPlace(sk, [id], { a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  const e = M.entityOf(sk, id);
  assert.ok(near(M.pointOf(sk, e.c).x, -10), 'центр отражён');
  assert.equal(e.dir, false);
  assert.equal(M.entityOf(sk, id).meta.loop, 0, 'петля сохранена');
});

test('ghostEntities — фантом копий для предпросмотра', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const g = MOD.ghostEntities(sk, [id], MOD.translation(0, 5));
  assert.equal(g.length, 1);
  assert.equal(g[0].type, 'line');
  assert.ok(near(g[0].a.y, 5) && near(g[0].b.y, 5));
});

/* --- итерация 29: размеры едут вместе с копией/отражением --- */

test('copyEntities — копия несёт свои размеры', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const p1 = M.entityOf(sk, id).p1, p2 = M.entityOf(sk, id).p2;
  const r = DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });
  assert.ok(r.ok);
  const res = MOD.copyEntities(sk, [id], 0, 40);
  assert.equal(res.ids.length, 1, 'копия создана');
  assert.equal(sk.dims.length, 2, 'размер скопирован');
  const copy = sk.dims[1];
  assert.ok(copy.p1 !== p1 && copy.p2 !== p2, 'размер ссылается на НОВЫЕ точки');
  assert.ok(near(M.pointOf(sk, copy.p1).y, 40), 'точки копии сдвинуты');
  assert.ok(near(copy.at.y, 25), 'подпись копии сдвинута вместе с деталью');
  const c = M.dimConstraint(sk, copy);
  assert.ok(c && c.refs && c.refs.length === 2, 'у копии своё ограничение');
});

test('mirrorEntities — отражённая копия несёт размер', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const p1 = M.entityOf(sk, id).p1, p2 = M.entityOf(sk, id).p2;
  DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });
  const res = MOD.mirrorEntities(sk, [id], { a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  assert.equal(res.ids.length, 1);
  assert.equal(sk.dims.length, 2, 'размер отражённой копии создан');
  const copy = sk.dims[1];
  assert.ok(near(M.pointOf(sk, copy.p2).x, -100), 'точки отражены');
});

test('mirrorInPlace — размер отражается вместе с контуром', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const p1 = M.entityOf(sk, id).p1, p2 = M.entityOf(sk, id).p2;
  const r = DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });
  assert.ok(r.ok);
  MOD.mirrorInPlace(sk, [id], { a: { x: 0, y: 0 }, b: { x: 0, y: 10 } });
  const d = sk.dims[0];
  assert.ok(near(d.at.x, -50), 'подпись отражена по X');
  assert.ok(near(d.at.y, -15), 'подпись отражена по Y');
});

test('размер, измеряющий НЕ скопированную геометрию, не копируется', () => {
  const sk = M.createSketch();
  const idA = line(sk, 0, 0, 100, 0);
  const idB = line(sk, 0, 50, 100, 50);
  const p1 = M.entityOf(sk, idA).p1, p2 = M.entityOf(sk, idA).p2;
  DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned' });
  MOD.copyEntities(sk, [idB], 0, 20);
  assert.equal(sk.dims.length, 1, 'чужой размер не копировался');
});
