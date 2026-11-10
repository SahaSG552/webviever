/* ===================== смещение и скругление на SMLib (итерация 16) =====================
 *
 * Плоская геометрия SMLib (@classcad/smlibwasm, модуль `_planar` — чистый JS)
 * заменила собственные приблизительные построения смещения и скругления.
 *
 * Что проверяем:
 *  * эквидистанта внутрь — прямые ПОДРЕЗАНЫ по точкам пересечения (прежняя
 *    реализация не подрезала: контур получался самопересекающимся);
 *  * стыки: круглый (дуги), угловой (митры), фаска;
 *  * знак смещения дуги зависит от направления обхода (прежний код всегда
 *    увеличивал радиус — для контура против часовой стрелки это неверно);
 *  * скругление: дуга касается обоих элементов (радиус перпендикулярен);
 *  * откат на прежний код, когда SMLib построить не может (окружность в цепи).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { offsetLoop, filletCorner, primEnds } from '../src/sketch/geom2d.js';
import { offsetChainPrims, filletCornerSeg, toSeg, fromSeg } from '../src/sketch/smlib2d.js';

const SQ = (x, y, s) => [
  { type: 'line', a: { x, y }, b: { x: x + s, y } },
  { type: 'line', a: { x: x + s, y }, b: { x: x + s, y: y + s } },
  { type: 'line', a: { x: x + s, y: y + s }, b: { x, y: y + s } },
  { type: 'line', a: { x, y: y + s }, b: { x, y } }
];

/** Площадь контура по ломаной (дуги — по 24 шагам). */
function areaOf(prims) {
  const pts = [];
  for (const p of prims) {
    if (p.type === 'line') { pts.push(p.a, p.b); continue; }
    if (p.type === 'arc') {
      const sw = p.a2 - p.a1;
      for (let i = 0; i <= 24; i++) {
        const a = p.a1 + sw * (i / 24);
        pts.push({ x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) });
      }
      continue;
    }
  }
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s / 2);
}

/** Все ли смежные куски контура стыкуются без разрывов. */
function chainIsContinuous(prims, tol = 1e-6) {
  for (let i = 0; i < prims.length; i++) {
    const a = primEnds(prims[i]), b = primEnds(prims[(i + 1) % prims.length]);
    if (!a || !b) return false;
    if (Math.hypot(a.b.x - b.a.x, a.b.y - b.a.y) > tol) return false;
  }
  return true;
}

test('SMLib: смещение внутрь — прямые подрезаны, контур не самопересекается', () => {
  const res = offsetLoop(SQ(0, 0, 10), 2);
  assert.ok(res);
  assert.ok(chainIsContinuous(res), 'смежные куски стыкуются без разрывов');
  assert.equal(res.filter(p => p.type === 'line').length, 4, 'четыре прямые');
  assert.equal(res.filter(p => p.type === 'arc').length, 0, 'стыки закрыты — дуг нет');
  assert.ok(Math.abs(areaOf(res) - 36) < 1e-6, 'площадь 36 (квадрат 6×6)');
  // прямые подрезаны: нижняя от (2,2) до (8,2)
  const ys = res.filter(p => p.type === 'line').map(p => p.a.y);
  assert.ok(ys.every(y => Math.abs(y - 2) < 1e-6 || Math.abs(y - 8) < 1e-6), 'смещённые прямые на y=2 и y=8');
  const xs = res.filter(p => p.type === 'line').map(p => p.a.x);
  assert.ok(xs.every(x => Math.abs(x - 2) < 1e-6 || Math.abs(x - 8) < 1e-6), 'смещённые прямые на x=2 и x=8');
});

test('SMLib: смещение наружу с круглыми стыками — дуги в углах', () => {
  const res = offsetLoop(SQ(0, 0, 10), -2, 'round');
  assert.ok(res);
  assert.ok(chainIsContinuous(res), 'стыкуется');
  assert.equal(res.filter(p => p.type === 'arc').length, 4, 'четыре дуги стыка');
  assert.ok(res.filter(p => p.type === 'arc').every(p => Math.abs(p.r - 2) < 1e-9), 'радиус стыка = смещение');
});

test('SMLib: смещение наружу с угловыми стыками — митры (без дуг)', () => {
  const res = offsetLoop(SQ(0, 0, 10), -2, 'sharp');
  assert.ok(res);
  assert.equal(res.filter(p => p.type === 'arc').length, 0, 'дуг нет');
  assert.equal(res.filter(p => p.type === 'line').length, 4, 'четыре прямые');
  assert.ok(chainIsContinuous(res), 'стыкуется');
  assert.ok(Math.abs(areaOf(res) - 196) < 1e-6, 'площадь 14×14 = 196');
});

test('SMLib: смещение с фаской — угол срезан прямой', () => {
  const res = offsetLoop(SQ(0, 0, 10), -2, 'chamfer');
  assert.ok(res);
  assert.equal(res.filter(p => p.type === 'arc').length, 0, 'дуг нет');
  assert.ok(chainIsContinuous(res), 'стыкуется');
  assert.ok(res.length > 4, 'углы добавлены фасками');
});

test('SMLib: знак смещения дуги зависит от направления обхода', () => {
  // дуга против часовой: смещение внутрь (влево) уменьшает радиус
  const ccw = { type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: Math.PI / 2, dir: true };
  const cw = { type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: -Math.PI / 2, dir: false };
  const inCCW = offsetChainPrims([ccw], 2, 'round', false);
  const outCCW = offsetChainPrims([ccw], -2, 'round', false);
  assert.ok(inCCW && outCCW);
  assert.ok(Math.abs(inCCW[0].r - 8) < 1e-9, 'влево от дуги против часовой — радиус меньше');
  assert.ok(Math.abs(outCCW[0].r - 12) < 1e-9, 'вправо — радиус больше');
  // дуга по часовой — наоборот
  const inCW = offsetChainPrims([cw], 2, 'round', false);
  const outCW = offsetChainPrims([cw], -2, 'round', false);
  assert.ok(Math.abs(inCW[0].r - 12) < 1e-9, 'влево от дуги по часовой — радиус больше');
  assert.ok(Math.abs(outCW[0].r - 8) < 1e-9, 'вправо — радиус меньше');
});

test('SMLib: скругление — дуга касается обоих отрезков', () => {
  const a = { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
  const b = { type: 'line', a: { x: 10, y: 0 }, b: { x: 10, y: 10 } };
  const f = filletCorner(a, b, 2);
  assert.ok(f, 'скругление построено');
  assert.ok(Math.abs(f.r - 2) < 1e-9, 'радиус');
  assert.ok(Math.abs(f.t1.x - 8) < 1e-9 && Math.abs(f.t1.y) < 1e-9, 'касательная на первом отрезке');
  assert.ok(Math.abs(f.t2.x - 10) < 1e-9 && Math.abs(f.t2.y - 2) < 1e-9, 'касательная на втором отрезке');
  // радиус в точку касания перпендикулярен отрезку
  const r1 = { x: f.t1.x - f.c.x, y: f.t1.y - f.c.y };
  const d1 = { x: 10, y: 0 };
  assert.ok(Math.abs(r1.x * d1.x + r1.y * d1.y) < 1e-9, 'радиус ⟂ первому отрезку');
  const r2 = { x: f.t2.x - f.c.x, y: f.t2.y - f.c.y };
  const d2 = { x: 0, y: 10 };
  assert.ok(Math.abs(r2.x * d2.x + r2.y * d2.y) < 1e-9, 'радиус ⟂ второму отрезку');
});

test('SMLib: скругление отрезок + дуга (стык под углом)', () => {
  const line = { type: 'line', a: { x: 0, y: 0 }, b: { x: 20, y: 0 } };
  // дуга начинается в (20,0), центр (10,10) — стык под 45°, не касание
  const arc = { type: 'arc', c: { x: 10, y: 10 }, r: Math.SQRT2 * 10, a1: -Math.PI / 4, a2: Math.PI / 4, dir: true };
  const f = filletCorner(line, arc, 3);
  assert.ok(f, 'скругление построено');
  assert.ok(Math.abs(f.r - 3) < 1e-9, 'радиус');
  assert.ok(Math.abs(f.t1.y - 0) < 1e-6, 'касательная на отрезке');
  // касательная на дуге лежит на самой дуге (расстояние до центра = радиус дуги)
  const dArc = Math.hypot(f.t2.x - arc.c.x, f.t2.y - arc.c.y);
  assert.ok(Math.abs(dArc - arc.r) < 1e-6, 'точка касания лежит на дуге');
  // и радиус скругления в этой точке перпендикулярен касательной дуги
  const tang = { x: -(f.t2.y - arc.c.y), y: f.t2.x - arc.c.x };
  const rad = { x: f.t2.x - f.c.x, y: f.t2.y - f.c.y };
  assert.ok(Math.abs(tang.x * rad.x + tang.y * rad.y) < 1e-6, 'радиус ⟂ касательной дуги');
});

test('SMLib: открытая цепь — стык на раскрытом углу (дуга) и на угловом (митры)', () => {
  const chain = [
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 50 } }
  ];
  // смещение наружу (вправо) — угол раскрывается: нужен стык
  const round = offsetChainPrims(chain, -2, 'round', false);
  assert.ok(round, 'смещение построено');
  assert.equal(round.filter(p => p.type === 'arc').length, 1, 'на раскрытом углу — дуга');
  assert.ok(Math.abs(round.find(p => p.type === 'arc').r - 2) < 1e-9, 'радиус стыка = смещение');

  const sharp = offsetChainPrims(chain, -2, 'sharp', false);
  assert.ok(sharp, 'смещение построено');
  assert.equal(sharp.filter(p => p.type === 'arc').length, 0, 'дуг нет');
  assert.equal(sharp.length, 2, 'две прямые');
  // митра: прямые продолжены до пересечения (102, −2)
  const l1 = sharp.find(p => p.type === 'line');
  assert.ok(Math.abs(l1.b.x - 102) < 1e-9 && Math.abs(l1.b.y + 2) < 1e-9, 'митровый стык в (102, −2)');
});

test('SMLib: откат — окружность в цепи (SMLib не берёт) и пустой результат', () => {
  assert.equal(offsetChainPrims([{ type: 'circle', c: { x: 0, y: 0 }, r: 5 }], 2, 'round', false), null);
  assert.equal(filletCornerSeg({ type: 'circle', c: { x: 0, y: 0 }, r: 5 }, { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, 2), null);
});

test('SMLib: мост примитивов — туда и обратно без потерь', () => {
  const line = { type: 'line', a: { x: 1, y: 2 }, b: { x: 3, y: 4 } };
  const back = fromSeg(toSeg(line));
  assert.ok(Math.abs(back.a.x - 1) < 1e-12 && Math.abs(back.b.y - 4) < 1e-12, 'прямая');
  const arc = { type: 'arc', c: { x: 0, y: 0 }, r: 7, a1: 0.5, a2: 2.0, dir: true };
  const backArc = fromSeg(toSeg(arc));
  assert.ok(Math.abs(backArc.r - 7) < 1e-12);
  assert.ok(Math.abs(backArc.a1 - 0.5) < 1e-12 && Math.abs(backArc.a2 - 2.0) < 1e-12, 'углы дуги');
  assert.equal(backArc.dir, true);
});
