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

/* --- P2: ассоциативные копии --- */

test('copyEntities — ассоциативная копия создаёт паттерн', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  assert.ok(res.patternId, 'patternId создан');
  assert.equal(sk.patterns.length, 1, 'паттерн добавлен');
  assert.equal(sk.patterns[0].type, 'copy');
  assert.deepEqual(sk.patterns[0].sourceIds, [id]);
  assert.equal(sk.patterns[0].copyIds.length, 1);
  // Копия помечена _assoc метой
  const copy = M.entityOf(sk, res.ids[0]);
  assert.ok(copy.meta && copy.meta._assoc, 'у копии есть _assoc мета');
  assert.equal(copy.meta._assoc.patternId, res.patternId);
  assert.equal(copy.meta._assoc.sourceEntityId, id);
  assert.equal(copy.meta._assoc.slotIndex, 1);
});

test('recalcPatterns — копия следует за правкой исходника (сдвиг)', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  const copyId = res.ids[0];
  const copy = M.entityOf(sk, copyId);
  const copyP1 = M.pointOf(sk, copy.p1);
  assert.ok(near(copyP1.x, 5) && near(copyP1.y, 3), 'копия на месте (5,3)');

  // Правим исходник: двигаем первую точку на (2, 1)
  const orig = M.entityOf(sk, id);
  const origP1 = M.pointOf(sk, orig.p1);
  origP1.x = 2;
  origP1.y = 1;

  // Пересчитываем паттерны
  MOD.recalcPatterns(sk);

  // Копия должна следовать: (2+5, 1+3) = (7, 4)
  const copyP1After = M.pointOf(sk, copy.p1);
  assert.ok(near(copyP1After.x, 7) && near(copyP1After.y, 4),
    `копия должна быть в (7,4), получилось (${copyP1After.x},${copyP1After.y})`);
});

test('recalcPatterns — копия следует за изменением длины линии', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 0, 20, { associative: true });
  const copyId = res.ids[0];
  const copy = M.entityOf(sk, copyId);

  // Удлиняем исходную линию: вторая точка → (20, 0)
  const orig = M.entityOf(sk, id);
  const origP2 = M.pointOf(sk, orig.p2);
  origP2.x = 20;

  MOD.recalcPatterns(sk);

  // Копия должна удлиниться так же: вторая точка → (20, 20)
  const copyP2 = M.pointOf(sk, copy.p2);
  assert.ok(near(copyP2.x, 20) && near(copyP2.y, 20),
    `копия должна быть (20,20), получилось (${copyP2.x},${copyP2.y})`);
});

test('patternRect — ассоциативный массив создаёт паттерн', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.patternRect(sk, [id], { count: 3, spacing: 20, dir: { x: 1, y: 0 }, associative: true });
  assert.ok(res.ok);
  assert.ok(res.patternId, 'patternId создан');
  assert.equal(sk.patterns.length, 1);
  assert.equal(sk.patterns[0].type, 'patternRect');
  assert.equal(sk.patterns[0].copyIds.length, 2, 'две копии');
  // Все копии помечены
  for (const cid of res.ids) {
    const e = M.entityOf(sk, cid);
    assert.ok(e.meta && e.meta._assoc, `копия ${cid} имеет _assoc`);
  }
});

test('recalcPatterns — прямоугольный массив следует за исходником', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.patternRect(sk, [id], { count: 3, spacing: 20, dir: { x: 1, y: 0 }, associative: true });
  assert.ok(res.ok);
  const [copy1, copy2] = res.ids;

  // Правим исходник: двигаем на (5, 5)
  const orig = M.entityOf(sk, id);
  const p1 = M.pointOf(sk, orig.p1);
  p1.x = 5; p1.y = 5;
  const p2 = M.pointOf(sk, orig.p2);
  p2.x = 15; p2.y = 5;

  MOD.recalcPatterns(sk);

  // Копия 1 (смещение +20): должна быть в (25, 5)-(35, 5)
  const c1 = M.entityOf(sk, copy1);
  const c1p1 = M.pointOf(sk, c1.p1);
  assert.ok(near(c1p1.x, 25) && near(c1p1.y, 5),
    `копия 1: ожидали (25,5), got (${c1p1.x},${c1p1.y})`);

  // Копия 2 (смещение +40): должна быть в (45, 5)-(55, 5)
  const c2 = M.entityOf(sk, copy2);
  const c2p1 = M.pointOf(sk, c2.p1);
  assert.ok(near(c2p1.x, 45) && near(c2p1.y, 5),
    `копия 2: ожидали (45,5), got (${c2p1.x},${c2p1.y})`);
});

test('patternCircular — ассоциативный круговой массив', () => {
  const sk = M.createSketch();
  const id = line(sk, 10, 0, 20, 0);
  const res = MOD.patternCircular(sk, [id], { center: { x: 0, y: 0 }, count: 4, angle: 360, associative: true });
  assert.ok(res.ok);
  assert.ok(res.patternId);
  assert.equal(sk.patterns.length, 1);
  assert.equal(sk.patterns[0].type, 'patternCirc');
  assert.equal(sk.patterns[0].copyIds.length, 3, 'три копии');
});

test('recalcPatterns — круговой массив следует за правкой исходника', () => {
  const sk = M.createSketch();
  const id = line(sk, 10, 0, 20, 0);
  const res = MOD.patternCircular(sk, [id], { center: { x: 0, y: 0 }, count: 4, angle: 360, associative: true });
  assert.ok(res.ok);
  const [copy1] = res.ids; // первая копия повёрнута на 90°

  // Правим исходник: двигаем всю линию на (0, 5)
  const orig = M.entityOf(sk, id);
  const p1 = M.pointOf(sk, orig.p1);
  p1.x = 10; p1.y = 5;
  const p2 = M.pointOf(sk, orig.p2);
  p2.x = 20; p2.y = 5;

  MOD.recalcPatterns(sk);

  // Копия 1 (поворот на 90° вокруг (0,0)):
  // Исходная точка (10,5) → поворот 90° → (-5, 10)
  const c1 = M.entityOf(sk, copy1);
  const c1p1 = M.pointOf(sk, c1.p1);
  assert.ok(near(c1p1.x, -5) && near(c1p1.y, 10),
    `копия 1: ожидали (-5,10), got (${c1p1.x},${c1p1.y})`);
});

test('patternById и patternsForEntities — поиск паттернов', () => {
  const sk = M.createSketch();
  const id1 = line(sk, 0, 0, 10, 0);
  const id2 = line(sk, 0, 50, 10, 50);
  const res1 = MOD.copyEntities(sk, [id1], 5, 0, { associative: true });
  const res2 = MOD.copyEntities(sk, [id2], 0, 5, { associative: true });

  const pat1 = M.patternById(sk, res1.patternId);
  assert.ok(pat1);
  assert.equal(pat1.type, 'copy');

  const patsForId1 = M.patternsForEntities(sk, [id1]);
  assert.equal(patsForId1.length, 1, 'один паттерн для id1');

  const patsForCopy = M.patternsForEntities(sk, [res1.ids[0]]);
  assert.equal(patsForCopy.length, 1, 'один паттерн для копии');
});

test('removePattern — удаление паттерна', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 0, { associative: true });
  assert.equal(sk.patterns.length, 1);
  const removed = M.removePattern(sk, res.patternId);
  assert.ok(removed);
  assert.equal(sk.patterns.length, 0);
});
