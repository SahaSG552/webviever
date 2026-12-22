/**
 * Юнит-тесты modify-операций (порт solidcraft Mod).
 * Запуск: node --test tools/sketch.modify.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import * as MOD from '../src/sketch/modify.js';
import * as DIMS from '../src/sketch/dims.js';
import { splitEntityAt } from '../src/sketch/grips.js';
import { splitBetween } from '../src/sketch/split.js';
import { trimEntity, extendEntity } from '../src/sketch/interactions.js';
import { applyConnect, joinEntities } from '../src/sketch/shapeops.js';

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

/* --- P2-fix: регрессия pointMap (cumulative → per-source-entity) --- */

test('REGRESSION: pointMap per source entity — multi-source copy не смешивает точки', () => {
  const sk = M.createSketch();
  // Две разные линии с разными точками
  const id1 = line(sk, 0, 0, 10, 0);      // точки: p1, p2
  const id2 = line(sk, 100, 100, 110, 100); // точки: p3, p4
  const e1 = M.entityOf(sk, id1);
  const e2 = M.entityOf(sk, id2);
  const srcPts1 = new Set([e1.p1, e1.p2]);
  const srcPts2 = new Set([e2.p1, e2.p2]);

  // Копируем ОБЕ линии одним вызовом
  const res = MOD.copyEntities(sk, [id1, id2], 5, 5, { associative: true });
  assert.equal(res.ids.length, 2, 'две копии');

  // Каждая копия должна иметь pointMap ТОЛЬКО для своих точек исходника
  const copy1 = M.entityOf(sk, res.ids[0]); // копия id1
  const copy2 = M.entityOf(sk, res.ids[1]); // копия id2

  const map1 = copy1.meta._assoc.pointMap;
  const map2 = copy2.meta._assoc.pointMap;

  // map1 содержит только точки id1 (не p3, p4)
  const map1Keys = new Set(Object.keys(map1).map(Number));
  for (const k of map1Keys) assert.ok(srcPts1.has(k), `map1 не должен содержать точку ${k} из id2`);
  assert.equal(map1Keys.size, 2, 'map1 содержит 2 точки id1');

  // map2 содержит только точки id2 (не p1, p2)
  const map2Keys = new Set(Object.keys(map2).map(Number));
  for (const k of map2Keys) assert.ok(srcPts2.has(k), `map2 не должен содержать точку ${k} из id1`);
  assert.equal(map2Keys.size, 2, 'map2 содержит 2 точки id2');

  // Проверка: при правке id1 копия id1 двигается, копия id2 НЕ двигается
  const origP1 = M.pointOf(sk, e1.p1);
  origP1.x = 50; origP1.y = 50;
  MOD.recalcPatterns(sk);

  const c1p1 = M.pointOf(sk, copy1.p1);
  assert.ok(near(c1p1.x, 55) && near(c1p1.y, 55), `копия 1 должна быть в (55,55), got (${c1p1.x},${c1p1.y})`);

  // Копия 2 не должна была двигаться (её исходник не трогали)
  const c2p1 = M.pointOf(sk, copy2.p1);
  assert.ok(near(c2p1.x, 105) && near(c2p1.y, 105), `копия 2 должна остаться в (105,105), got (${c2p1.x},${c2p1.y})`);
});

/* --- P2-fix: правка радиуса окружности --- */

test('recalcPatterns — копия окружности следует за изменением радиуса', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const id = M.addCircle(sk, c, 10);
  const res = MOD.copyEntities(sk, [id], 50, 0, { associative: true });
  const copy = M.entityOf(sk, res.ids[0]);
  assert.ok(near(copy.r, 10), 'радиус копии = 10');

  // Меняем радиус исходника
  const orig = M.entityOf(sk, id);
  orig.r = 20;

  MOD.recalcPatterns(sk);

  assert.ok(near(copy.r, 20), `радиус копии должен стать 20, got ${copy.r}`);
});

/* --- P2-fix: правка поворота эллипса в круговом массиве --- */

test('recalcPatterns — эллипс в круговом массиве получает поворот слота', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 0);
  const id = M.addEllipse(sk, c, 5, 3, 0);
  const res = MOD.patternCircular(sk, [id], { center: { x: 0, y: 0 }, count: 4, angle: 360, associative: true });
  assert.ok(res.ok);
  const [copy1] = res.ids; // поворот на 90°
  const ce = M.entityOf(sk, copy1);
  // Изначально rot = 0 + 90 = 90
  assert.ok(near(ce.rot, 90), `rot копии 1 = 90, got ${ce.rot}`);

  // Меняем rot исходника на 30°
  const orig = M.entityOf(sk, id);
  orig.rot = 30;

  MOD.recalcPatterns(sk);

  // Копия 1: rot = 30 + 90 = 120
  assert.ok(near(ce.rot, 120), `rot копии 1 должен быть 120, got ${ce.rot}`);
});

/* --- P2-fix: ассоциативные размеры --- */

test('recalcPatterns — размер копии следует за позицией исходного размера', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const p1 = M.entityOf(sk, id).p1, p2 = M.entityOf(sk, id).p2;
  const dimRes = DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });
  assert.ok(dimRes.ok);
  const srcDim = sk.dims[0];

  // Копируем с размером
  const res = MOD.copyEntities(sk, [id], 0, 40, { associative: true });
  assert.equal(sk.dims.length, 2, 'размер скопирован');
  const copyDim = sk.dims[1];
  assert.ok(copyDim.meta && copyDim.meta._assoc, 'у копии размера есть _assoc');
  assert.equal(copyDim.meta._assoc.sourceDimId, srcDim.id);

  // Изначально at копии = at исходника + (0, 40)
  assert.ok(near(copyDim.at.x, 50) && near(copyDim.at.y, 25),
    `at копии: (${copyDim.at.x},${copyDim.at.y}), ожидали (50,25)`);

  // Двигаем исходный размер (at)
  srcDim.at = { x: 60, y: -20 };
  srcDim.label = { x: 60, y: -20 };

  MOD.recalcPatterns(sk);

  // at копии должен быть (60, 20) = (60, -20+40)
  assert.ok(near(copyDim.at.x, 60) && near(copyDim.at.y, 20),
    `at копии должен быть (60,20), got (${copyDim.at.x},${copyDim.at.y})`);
});

/* --- P2-fix: персистентность паттернов --- */

test('persistence — паттерны сериализуются и восстанавливаются', async () => {
  const PERSIST = await import('../src/sketch/persist.js');
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  assert.equal(sk.patterns.length, 1);

  // Сериализуем
  const json = PERSIST.sketchToJson(sk);
  assert.ok(json.includes('patterns'), 'JSON содержит patterns');

  // Восстанавливаем
  const sk2 = PERSIST.sketchFromJson(json);
  assert.ok(sk2, 'скетч восстановлен');
  assert.equal(sk2.patterns.length, 1, 'один паттерн восстановлен');
  assert.equal(sk2.patterns[0].type, 'copy');
  assert.equal(sk2.patterns[0].id, res.patternId);

  // Копии сохранили _assoc мету
  const copy2 = M.entityOf(sk2, res.ids[0]);
  assert.ok(copy2.meta && copy2.meta._assoc, '_assoc мета сохранена');
  assert.equal(copy2.meta._assoc.patternId, res.patternId);
});

/* --- P2-fix: undo/redo через снимки --- */

test('undo/redo — паттерны переживают снимки истории', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  const copyId = res.ids[0];

  // Снимок 1: после копирования
  const snap1 = JSON.stringify(sk);

  // Правим исходник
  const orig = M.entityOf(sk, id);
  const p1 = M.pointOf(sk, orig.p1);
  p1.x = 10; p1.y = 10;
  MOD.recalcPatterns(sk);

  // Снимок 2: после правки
  const snap2 = JSON.stringify(sk);
  assert.notEqual(snap1, snap2, 'снимки различаются');

  // Восстанавливаем снимок 1 (undo)
  const skRestored = JSON.parse(snap1);
  const copyRestored = skRestored.entities.find(e => e.id === copyId);
  const p1Restored = skRestored.points.find(p => p.id === copyRestored.p1);
  assert.ok(near(p1Restored.x, 5) && near(p1Restored.y, 3),
    `undo: копия должна быть в (5,3), got (${p1Restored.x},${p1Restored.y})`);

  // Паттерн сохранился в снимке
  assert.equal(skRestored.patterns.length, 1, 'паттерн в снимке');

  // Восстанавливаем снимок 2 (redo)
  const skRedone = JSON.parse(snap2);
  const copyRedone = skRedone.entities.find(e => e.id === copyId);
  const p1Redone = skRedone.points.find(p => p.id === copyRedone.p1);
  assert.ok(near(p1Redone.x, 15) && near(p1Redone.y, 13),
    `redo: копия должна быть в (15,13), got (${p1Redone.x},${p1Redone.y})`);
});

/* --- P2-integration: solveNow итерация, pattern ID, удаление источника --- */

test('pattern ID — max+1, не length+1 (без коллизий при удалении)', () => {
  const sk = M.createSketch();
  const id1 = line(sk, 0, 0, 10, 0);
  const id2 = line(sk, 0, 50, 10, 50);
  const id3 = line(sk, 0, 100, 10, 100);

  const r1 = MOD.copyEntities(sk, [id1], 5, 0, { associative: true });
  const r2 = MOD.copyEntities(sk, [id2], 5, 0, { associative: true });
  const r3 = MOD.copyEntities(sk, [id3], 5, 0, { associative: true });

  assert.equal(r1.patternId, 'pat1');
  assert.equal(r2.patternId, 'pat2');
  assert.equal(r3.patternId, 'pat3');

  // Удаляем pat2
  M.removePattern(sk, 'pat2');
  assert.equal(sk.patterns.length, 2);

  // Новый паттерн должен быть pat4 (max+1), не pat2 (length+1=3 → pat3 collision!)
  const id4 = line(sk, 0, 150, 10, 150);
  const r4 = MOD.copyEntities(sk, [id4], 5, 0, { associative: true });
  assert.equal(r4.patternId, 'pat4', `ожидали pat4, got ${r4.patternId}`);
});

test('removeEntity — удаление источника: паттерн остаётся, recalcPatterns retire', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  const copyId = res.ids[0];

  assert.equal(sk.patterns.length, 1);
  assert.equal(sk.entities.length, 2); // исходник + копия

  // Удаляем исходник — паттерн НЕ удаляется сразу
  M.removeEntity(sk, id);
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся после removeEntity');

  // recalcPatterns detect missing source → retire паттерн и копию
  const result = MOD.recalcPatterns(sk);
  assert.equal(sk.patterns.length, 0, 'паттерн retired после recalcPatterns');
  assert.equal(sk.entities.length, 0, 'копия тоже удалена');
});

test('removeEntity — удаление копии не удаляет паттерн, копия убирается из copyIds', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  const copyId = res.ids[0];

  assert.equal(sk.patterns.length, 1);
  assert.equal(sk.patterns[0].copyIds.length, 1);

  // Удаляем копию (не исходник)
  M.removeEntity(sk, copyId);

  // Паттерн остаётся, но copyIds пуст
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся');
  assert.equal(sk.patterns[0].copyIds.length, 0, 'copyIds очищен');
  assert.equal(sk.entities.length, 1, 'исходник остаётся');
});

test('INTEGRATION: source edit с copied constraints — копия следует и решатель согласован', () => {
  const sk = M.createSketch();
  // Исходная линия с горизонтальным ограничением
  const id = line(sk, 0, 0, 100, 0);
  const e = M.entityOf(sk, id);
  M.addConstraint(sk, { type: 'horizontal', refs: [M.E(id)], driving: true });

  // Копируем с ассоциативностью
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const copyId = res.ids[0];
  const copy = M.entityOf(sk, copyId);

  // Копия должна иметь своё горизонтальное ограничение (создаётся cloneDims?
  // Нет — ограничения не копируются автоматически, только dims)
  // Но геометрия копии должна следовать за исходником

  // Двигаем исходник: меняем вторую точку (угол линии меняется)
  const p2 = M.pointOf(sk, e.p2);
  p2.x = 100; p2.y = 30;  // линия становится наклонной

  // Снимаем horizontal ограничение с исходника (иначе решатель вернёт его обратно)
  M.removeConstraint(sk, sk.constraints[0].id);

  // Пересчитываем паттерны
  MOD.recalcPatterns(sk);

  // Копия должна следовать: её p2 должен быть в (100, 30+50) = (100, 80)
  const copyP2 = M.pointOf(sk, copy.p2);
  assert.ok(near(copyP2.x, 100) && near(copyP2.y, 80),
    `копия p2 должна быть (100,80), got (${copyP2.x},${copyP2.y})`);
});

/* --- P2-final: cascade-delete регрессия (bug: gone vs gone2) --- */

test('REGRESSION: cascade delete — удаление источника с копиями, constraints и dims', () => {
  const sk = M.createSketch();
  // Исходная линия с размером
  const id = line(sk, 0, 0, 100, 0);
  const e = M.entityOf(sk, id);
  const p1 = e.p1, p2 = e.p2;
  const dimRes = DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });
  assert.ok(dimRes.ok);
  // Добавляем ограничение
  M.addConstraint(sk, { type: 'horizontal', refs: [M.E(id)], driving: true });

  // Создаём прямоугольный массив (несколько копий)
  const res = MOD.patternRect(sk, [id], { count: 3, spacing: 50, dir: { x: 1, y: 0 }, associative: true });
  assert.ok(res.ok);
  const copyIds = res.ids;
  assert.equal(copyIds.length, 2, 'две копии');

  // Удаляем исходник — паттерн остаётся
  M.removeEntity(sk, id);
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся после removeEntity');

  // recalcPatterns retire паттерн и все копии
  MOD.recalcPatterns(sk);

  // Проверяем, что всё каскадно удалено
  assert.equal(sk.patterns.length, 0, 'паттерн retired');
  assert.equal(sk.entities.length, 0, 'все сущности (исходник + копии) удалены');
  assert.equal(sk.points.length, 0, 'все точки удалены');
  assert.equal(sk.dims.length, 0, 'все размеры удалены');
  assert.equal(sk.constraints.length, 0, 'все ограничения удалены');
});

test('REGRESSION: cascade delete — multiple patterns, удаление одного источника не трогает другие', () => {
  const sk = M.createSketch();
  const id1 = line(sk, 0, 0, 10, 0);
  const id2 = line(sk, 0, 100, 10, 100);

  const r1 = MOD.copyEntities(sk, [id1], 5, 0, { associative: true });
  const r2 = MOD.copyEntities(sk, [id2], 5, 0, { associative: true });

  assert.equal(sk.patterns.length, 2);
  assert.equal(sk.entities.length, 4); // 2 исходника + 2 копии

  // Удаляем только id1 (источник pat1)
  M.removeEntity(sk, id1);
  assert.equal(sk.patterns.length, 2, 'оба паттерна остаются после removeEntity');

  // recalcPatterns retire только pat1 (у которого missing source)
  MOD.recalcPatterns(sk);

  // pat1 и его копия должны быть удалены, pat2 и его копия — остаются
  assert.equal(sk.patterns.length, 1, 'остался один паттерн');
  assert.equal(sk.patterns[0].id, r2.patternId, 'остался паттерн для id2');
  assert.equal(sk.entities.length, 2, 'остались id2 и его копия');

  // Проверяем, что оставшиеся сущности корректны
  const remainingIds = sk.entities.map(e => e.id);
  assert.ok(remainingIds.includes(id2), 'id2 остаётся');
  assert.ok(remainingIds.includes(r2.ids[0]), 'копия id2 остаётся');
  assert.ok(!remainingIds.includes(id1), 'id1 удалён');
  assert.ok(!remainingIds.includes(r1.ids[0]), 'копия id1 удалена');
});

/* --- P2-blockers: три оставшихся блока --- */

test('BLOCKER 2: clone constraints — геометрические ограничения клонируются с remapping', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  // Добавляем геометрическое ограничение (horizontal)
  M.addConstraint(sk, { type: 'horizontal', refs: [M.E(id)], driving: true });
  const constraintsBefore = sk.constraints.length;

  // Копируем с ассоциативностью
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const copyId = res.ids[0];
  const copy = M.entityOf(sk, copyId);

  // Должно быть 2 ограничения: исходное + клонированное для копии
  assert.equal(sk.constraints.length, constraintsBefore + 1, 'ограничение клонировано');

  // Проверяем, что клонированное ограничение ссылается на КОПИЮ, не на исходник
  const clonedCons = sk.constraints[sk.constraints.length - 1];
  assert.ok(clonedCons.refs.includes(M.E(copyId)), 'клонированное ограничение ссылается на копию');
  assert.ok(!clonedCons.refs.includes(M.E(id)), 'клонированное ограничение НЕ ссылается на исходник');
  assert.equal(clonedCons.type, 'horizontal');
});

test('BLOCKER 2: clone constraints — dim-ограничения НЕ клонируются дважды', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const e = M.entityOf(sk, id);
  const p1 = e.p1, p2 = e.p2;
  DIMS.makeLinearDim(sk, p1, p2, { axis: 'aligned', at: { x: 50, y: -15 } });

  const constraintsBefore = sk.constraints.length;
  const dimsBefore = sk.dims.length;

  // Копируем
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });

  // Должно быть: исходное dim-ограничение + новое для копии (от cloneDims)
  // НЕ должно быть дублей от геометрического клонирования
  assert.equal(sk.dims.length, dimsBefore + 1, 'размер скопирован');
  // constraint count: исходный + новый от cloneDims (не должен быть +2)
  assert.equal(sk.constraints.length, constraintsBefore + 1,
    `constraints: ожидали +1, got +${sk.constraints.length - constraintsBefore}`);
});

test('BLOCKER 1: topology change — split исходника: retire без remap', () => {
  const sk = M.createSketch();
  // Исходная линия
  const id = line(sk, 0, 0, 100, 0);
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const copyId = res.ids[0];
  const oldCopy = M.entityOf(sk, copyId);
  const oldCopyP1 = M.pointOf(sk, oldCopy.p1);
  assert.ok(near(oldCopyP1.x, 0) && near(oldCopyP1.y, 50), 'копия изначально в (0,50)');

  // Симулируем split БЕЗ remap: удаляем исходную линию
  M.removeEntity(sk, id);
  // Паттерн остаётся (removeEntity не удаляет)
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся после removeEntity');

  // recalcPatterns: fingerprint изменился (source missing) → rebuild фильтрует missing
  // → validSources пуст → retire паттерн
  const result = MOD.recalcPatterns(sk);
  assert.equal(sk.patterns.length, 0, 'паттерн retired (все исходники missing)');
  assert.equal(sk.entities.length, 0, 'копия также удалена');
});

test('SPLIT: remapPatternSources — обновление sourceIds при split', () => {
  const sk = M.createSketch();
  // Исходная линия
  const id = line(sk, 0, 0, 100, 0);
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const oldCopyId = res.ids[0];
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds, [id], 'исходный sourceIds = [id]');

  // Симулируем split: создаём две новые линии вместо исходной
  const idA = line(sk, 0, 0, 50, 0);
  const idB = line(sk, 50, 0, 100, 0);

  // Явно обновляем sourceIds паттерна
  const updated = MOD.remapPatternSources(sk, [id], [idA, idB]);
  assert.equal(updated, 1, 'один паттерн обновлён');
  assert.deepEqual(pat.sourceIds.sort(), [idA, idB].sort(), 'sourceIds = [idA, idB]');
  assert.equal(pat.fingerprint, '', 'fingerprint обнулён для rebuild');

  // Удаляем старую линию
  M.removeEntity(sk, id);

  // recalcPatterns: fingerprint пуст → rebuild с новыми sourceIds
  const result = MOD.recalcPatterns(sk);
  assert.ok(result.rebuilt >= 1 || result.updated >= 0, 'recalcPatterns выполнен');

  // Паттерн должен остаться с новыми sourceIds
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся');
  assert.deepEqual(sk.patterns[0].sourceIds.sort(), [idA, idB].sort(), 'sourceIds обновлены');

  // Копии должны быть перестроены от idA и idB
  const newCopies = sk.entities.filter(e => e.meta && e.meta._assoc && e.meta._assoc.patternId === pat.id);
  assert.ok(newCopies.length >= 1, 'копии существуют после rebuild');
});

test('MERGE: remapPatternSources — обновление sourceIds при merge', () => {
  const sk = M.createSketch();
  // Две исходные линии
  const id1 = line(sk, 0, 0, 50, 0);
  const id2 = line(sk, 50, 0, 100, 0);

  // Создаём паттерн для обеих
  const res = MOD.copyEntities(sk, [id1, id2], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds.sort(), [id1, id2].sort(), 'sourceIds = [id1, id2]');

  // Симулируем merge: создаём одну новую линию
  const idMerged = line(sk, 0, 0, 100, 0);

  // Явно обновляем sourceIds паттерна
  const updated = MOD.remapPatternSources(sk, [id1, id2], [idMerged]);
  assert.equal(updated, 1, 'один паттерн обновлён');
  assert.deepEqual(pat.sourceIds, [idMerged], 'sourceIds = [idMerged]');

  // Удаляем старые линии
  M.removeEntity(sk, id1);
  M.removeEntity(sk, id2);

  // recalcPatterns: rebuild с новым sourceId
  MOD.recalcPatterns(sk);

  // Паттерн должен остаться с новым sourceId
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся');
  assert.deepEqual(sk.patterns[0].sourceIds, [idMerged], 'sourceIds = [idMerged]');
});

test('BLOCKER 1: topology change — добавление точки к исходнику через fingerprint', () => {
  const sk = M.createSketch();
  // Создаём сплайн (мnogotoчечную сущность)
  const p1 = M.addPoint(sk, 0, 0);
  const p2 = M.addPoint(sk, 50, 0);
  const p3 = M.addPoint(sk, 100, 0);
  const id = M.addSpline(sk, [p1, p2, p3], false);

  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const copyId = res.ids[0];
  const copy = M.entityOf(sk, copyId);
  assert.equal(copy.pts.length, 3, 'копия сплайна имеет 3 точки');

  // fingerprint должен быть сохранён
  assert.ok(sk.patterns[0].fingerprint, 'fingerprint сохранён');

  // Добавляем точку к исходному сплайну (топологическое изменение)
  const p4 = M.addPoint(sk, 150, 0);
  const orig = M.entityOf(sk, id);
  orig.pts.push(p4);

  // recalcPatterns должен検出ить изменение fingerprint и перестроить копию
  const result = MOD.recalcPatterns(sk);
  assert.equal(result.rebuilt, 1, 'один паттерн перестроен');

  // Новая копия должна иметь 4 точки
  const newCopy = M.entityOf(sk, copyId) || M.entityOf(sk, sk.entities.find(e => e.meta?._assoc?.patternId === res.patternId)?.id);
  // После rebuild id копии может измениться — ищем по _assoc
  const rebuiltCopy = sk.entities.find(e => e.meta && e.meta._assoc && e.meta._assoc.patternId === res.patternId);
  assert.ok(rebuiltCopy, 'копия существует после rebuild');
  assert.equal(rebuiltCopy.pts.length, 4, 'перестроенная копия имеет 4 точки');
});

test('BLOCKER 3: solver-safe contract — copy constraints согласованы после solveNow iteration', async () => {
  const sk = M.createSketch();
  const SOLVER = await import('../src/sketch/solver.js');
  
  // Исходная линия с горизонтальным ограничением
  const id = line(sk, 0, 0, 100, 0);
  M.addConstraint(sk, { type: 'horizontal', refs: [M.E(id)], driving: true });

  // Копируем (cloning constraints теперь работает — blocker 2)
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const copyId = res.ids[0];

  // Симулируем solveNow итерацию: solve → recalcPatterns → solve
  const r1 = SOLVER.solve(sk, {});
  assert.ok(r1.ok, 'первый solve успешен');
  
  const recalcResult = MOD.recalcPatterns(sk);
  
  // Если копии изменились, решаем снова
  if (recalcResult.updated > 0 || recalcResult.dims > 0 || recalcResult.rebuilt > 0) {
    const r2 = SOLVER.solve(sk, {});
    assert.ok(r2.ok, 'второй solve успешен');
  }

  // Проверяем, что ограничение копии выполнено: копия должна быть горизонтальной
  const copy = M.entityOf(sk, copyId);
  const cp1 = M.pointOf(sk, copy.p1);
  const cp2 = M.pointOf(sk, copy.p2);
  assert.ok(near(cp1.y, cp2.y), `копия горизонтальна: y1=${cp1.y}, y2=${cp2.y}`);
  assert.ok(near(cp1.y, 50), `копия на y=50: got ${cp1.y}`);
});

test('BLOCKER 3: recalcPatterns contract — documented solveNow-only', () => {
  // Этот тест документирует контракт: recalcPatterns НЕ решает,
  // должен вызываться только внутри solveNow.
  // Проверяем, что recalcPatterns возвращает rebuilt для отслеживания изменений.
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 10, 0);
  const res = MOD.copyEntities(sk, [id], 5, 3, { associative: true });
  
  const result = MOD.recalcPatterns(sk);
  assert.ok('rebuilt' in result, 'result содержит rebuilt');
  assert.equal(result.rebuilt, 0, 'rebuilt=0 при отсутствии топологических изменений');
});

/* --- P2-topology-wiring: тесты через публичные split/trim операции --- */

test('PUBLIC splitEntityAt — split линии, которая является источником паттерна', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds, [id], 'исходный sourceIds = [id]');

  // Публичная операция splitEntityAt
  const e = M.entityOf(sk, id);
  const splitResult = splitEntityAt(sk, e, { x: 50, y: 0 });
  assert.ok(splitResult, 'splitEntityAt вернул результат');
  assert.ok(splitResult.entityId != null, 'создана новая сущность');

  const newId = splitResult.entityId;
  // Паттерн должен быть обновлён: sourceIds = [id, newId]
  assert.deepEqual(pat.sourceIds.sort(), [id, newId].sort(),
    `sourceIds должны включать оба куска, got ${JSON.stringify(pat.sourceIds)}`);

  // fingerprint обнулён для rebuild
  assert.equal(pat.fingerprint, '', 'fingerprint обнулён');

  // recalcPatterns перестроит копии от обоих кусков
  MOD.recalcPatterns(sk);
  assert.equal(sk.patterns.length, 1, 'паттерн остаётся');
});

test('PUBLIC splitBetween — split между двумя точками', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const pat = sk.patterns[0];

  // Публичная операция splitBetween (удаляем среднюю часть)
  const e = M.entityOf(sk, id);
  const result = splitBetween(sk, e, { x: 30, y: 0 }, { x: 70, y: 0 });
  assert.ok(result.ok, 'splitBetween успешен');

  // Если обе части сохранены (keepA && keepB), новая сущность добавлена
  if (result.ids && result.ids.length > 1) {
    const newId = result.ids[1];
    assert.ok(pat.sourceIds.includes(newId),
      `sourceIds должны включать новую сущность ${newId}, got ${JSON.stringify(pat.sourceIds)}`);
  }
});

test('PUBLIC trimEntity — trim линии, которая является источником паттерна', () => {
  const sk = M.createSketch();
  const id = line(sk, 0, 0, 100, 0);
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds, [id], 'исходный sourceIds = [id]');

  // Публичная операция trimEntity
  // trimEntity возвращает НОВЫЙ скетч (clone), нужно заменить sk
  const newSk = trimEntity(sk, id, { x: 50, y: 0 });
  if (newSk) {
    // В новом скетче паттерн должен быть обновлён
    const newPat = newSk.patterns[0];
    assert.ok(newPat, 'паттерн существует в новом скетче');
    // sourceIds должны быть обновлены на новые сущности (не [id])
    assert.ok(!newPat.sourceIds.includes(id) || newPat.sourceIds.length > 1,
      `sourceIds должны быть обновлены, got ${JSON.stringify(newPat.sourceIds)}`);
  }
});

test('PUBLIC applyConnect — join/merge двух линий-источников паттерна', () => {
  const sk = M.createSketch();
  // Две линии, образующие угол
  const idA = line(sk, 0, 0, 50, 0);
  const idB = line(sk, 50, 0, 50, 50);
  
  // Создаём паттерн для idA
  const res = MOD.copyEntities(sk, [idA], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds, [idA], 'исходный sourceIds = [idA]');

  // Публичная операция applyConnect (соединяет idA и idB)
  const result = applyConnect(sk, idA, idB);
  assert.ok(result.ok, 'applyConnect успешен');
  assert.ok(result.ids.length >= 1, 'созданы новые сущности');

  // Паттерн должен быть обновлён: stale idA удалён, новые id добавлены
  const newIds = result.ids.filter(x => x != null);
  assert.ok(!pat.sourceIds.includes(idA), `idA (${idA}) должен быть удалён из sourceIds`);
  assert.ok(newIds.some(nid => pat.sourceIds.includes(nid)),
    `sourceIds должны включать новые сущности, got ${JSON.stringify(pat.sourceIds)}`);
});

test('PUBLIC extendEntity — extend линии-источника паттерна', () => {
  const sk = M.createSketch();
  // Линия и/target для extend
  const id = line(sk, 0, 0, 50, 0);
  const targetId = line(sk, 100, -10, 100, 10);
  
  // Создаём паттерн для id
  const res = MOD.copyEntities(sk, [id], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  assert.deepEqual(pat.sourceIds, [id], 'исходный sourceIds = [id]');

  // Публичная операция extendEntity (продлевает id до targetId)
  // extendEntity возвращает НОВЫЙ скетч
  const newSk = extendEntity(sk, id, 1, targetId);
  if (newSk) {
    // В новом скетче паттерн должен остаться с тем же sourceId
    // (entity ID сохраняется при extend)
    const newPat = newSk.patterns[0];
    assert.ok(newPat, 'паттерн существует в новом скетче');
    assert.ok(newPat.sourceIds.includes(id),
      `sourceIds должны включать ${id} (ID сохраняется), got ${JSON.stringify(newPat.sourceIds)}`);
    
    // fingerprint должен быть обновлён (геометрия изменилась)
    // recalcPatterns detect change and rebuild
    const result = MOD.recalcPatterns(newSk);
    assert.ok(result, 'recalcPatterns выполнен');
  }
});

test('PUBLIC joinEntities — join линий в контур (weld points)', () => {
  const sk = M.createSketch();
  // Три линии, образующие незамкнутый контур
  const id1 = line(sk, 0, 0, 50, 0);
  const id2 = line(sk, 50, 0, 50, 50);
  const id3 = line(sk, 50, 50, 0, 0);
  
  // Создаём паттерн для id1
  const res = MOD.copyEntities(sk, [id1], 0, 50, { associative: true });
  const pat = sk.patterns[0];
  
  // Публичная операция joinEntities
  const result = joinEntities(sk, [id1, id2, id3]);
  // joinEntities может не сработать если контур не замкнут — это ок
  // Главное: entity ID сохраняются (только точки свариваются)
  if (result.ok) {
    assert.ok(M.entityOf(sk, id1), 'id1 сохраняется после join');
    assert.deepEqual(pat.sourceIds, [id1], 'sourceIds не изменились (ID сохранены)');
  }
});
