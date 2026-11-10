import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  booleanPrims, filletCorner, offsetLoop, primsToPoints, pointsToPrims, ringOrientation
} from '../src/sketch/geom2d.js';
import {
  loopsOf, applyBoolean, applyFillet, applyOffset, addLoop, rectPrims, renumberLoops,
  applyCutout, deleteLoop, setOuterLoop
} from '../src/sketch/shapeops.js';

const SQ = (x, y, s) => [
  { type: 'line', a: { x, y }, b: { x: x + s, y } },
  { type: 'line', a: { x: x + s, y }, b: { x: x + s, y: y + s } },
  { type: 'line', a: { x: x + s, y: y + s }, b: { x, y: y + s } },
  { type: 'line', a: { x, y: y + s }, b: { x, y } }
];

function areaOf(prims) {
  const pts = primsToPoints(prims, 0.01);
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
}

/* ===================== булевы ===================== */

test('булевы: объединение двух квадратов', () => {
  const r = booleanPrims(SQ(0, 0, 10), SQ(5, 5, 10), 'union');
  assert.ok(r);
  assert.equal(r.loops.length, 1, 'один контур без дыр');
  assert.ok(Math.abs(areaOf(r.loops[0].prims) - 175) < 0.5, 'площадь 100+100−25');
});

test('булевы: вычитание — остаётся Г-образная фигура', () => {
  const r = booleanPrims(SQ(0, 0, 10), SQ(5, 5, 10), 'difference');
  assert.equal(r.loops.length, 1);
  assert.ok(Math.abs(areaOf(r.loops[0].prims) - 75) < 0.5);
});

test('булевы: вычитание вовнутрь даёт контур с вырезом', () => {
  const r = booleanPrims(SQ(0, 0, 10), SQ(3, 3, 4), 'difference');
  assert.equal(r.loops.length, 2, 'наружный контур + вырез');
  assert.equal(r.loops[1].hole, true);
  // внешнее кольцо сохраняет площадь 100, вырез — 16
  assert.ok(Math.abs(areaOf(r.loops[0].prims) - 100) < 0.5);
  assert.ok(Math.abs(areaOf(r.loops[1].prims) - 16) < 0.5);
});

test('булевы: пересечение', () => {
  const r = booleanPrims(SQ(0, 0, 10), SQ(5, 5, 10), 'intersection');
  assert.equal(r.loops.length, 1);
  assert.ok(Math.abs(areaOf(r.loops[0].prims) - 25) < 0.5);
});

test('булевы: дуги восстанавливаются после операции', () => {
  const arc = { type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: Math.PI / 2, dir: true };
  const ring = [arc,
    { type: 'line', a: { x: 0, y: 10 }, b: { x: -10, y: 10 } },
    { type: 'line', a: { x: -10, y: 10 }, b: { x: -10, y: 0 } },
    { type: 'line', a: { x: -10, y: 0 }, b: { x: 0, y: 0 } }];
  const r = booleanPrims(ring, SQ(-20, -20, 5), 'union');
  assert.ok(r);
  const arcs = r.loops.flatMap(l => l.prims).filter(p => p.type === 'arc');
  assert.ok(arcs.length >= 1, 'дуга сохранилась, а не стала хордой');
  assert.ok(Math.abs(arcs[0].r - 10) < 0.2, 'радиус дуги восстановлен');
});

/* ===================== скругление ===================== */

test('скругление: прямой угол — касательные и радиус', () => {
  const a = { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
  const b = { type: 'line', a: { x: 10, y: 0 }, b: { x: 10, y: 10 } };
  const f = filletCorner(a, b, 2);
  assert.ok(f, 'скругление построено');
  assert.ok(Math.abs(f.r - 2) < 1e-6);
  // касательные: на расстоянии r от угла по каждой стороне
  assert.ok(Math.abs(f.t1.x - 8) < 1e-6 && Math.abs(f.t1.y - 0) < 1e-6);
  assert.ok(Math.abs(f.t2.x - 10) < 1e-6 && Math.abs(f.t2.y - 2) < 1e-6);
  // центр: на расстоянии r от обеих сторон
  assert.ok(Math.abs(f.c.x - 8) < 1e-6 && Math.abs(f.c.y - 2) < 1e-6);
});

test('скругление: тупой угол — касательные дальше от вершины', () => {
  const a = { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
  const b = { type: 'line', a: { x: 10, y: 0 }, b: { x: 20, y: 10 } };
  const f = filletCorner(a, b, 3);
  assert.ok(f);
  // при внутреннем угле 135° касательная ближе: d = r / tan(θ/2) = 3 / tan(67.5°)
  const d = Math.hypot(f.t1.x - 10, f.t1.y - 0);
  assert.ok(Math.abs(d - 3 / Math.tan(67.5 * Math.PI / 180)) < 1e-3, 'касательная по формуле r/tan(θ/2)');
  assert.ok(Math.abs(Math.hypot(f.c.x - f.t1.x, f.c.y - f.t1.y) - 3) < 1e-6);
});

test('скругление: прямой угол не скругляется', () => {
  const a = { type: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
  const b = { type: 'line', a: { x: 10, y: 0 }, b: { x: 20, y: 0 } };
  assert.equal(filletCorner(a, b, 2), null);
});

/* ===================== смещение ===================== */

test('смещение: положительное — внутрь (влево от обхода), уменьшает площадь', () => {
  const res = offsetLoop(SQ(0, 0, 10), 2);
  assert.ok(res);
  assert.ok(areaOf(res) < 100, 'площадь уменьшилась');
  /* Эквидистанта внутрь: прямые подрезаются по точкам пересечения → квадрат 6×6 = 36.
   * Раньше линии не подрезались и стыки дорисовывались дугами — контур получался
   * самопересекающимся (площадь по ломаной сходилась случайно). */
  assert.ok(Math.abs(areaOf(res) - 36) < 0.5, 'площадь 36');
});

test('смещение: наружу — круглые стыки срезают углы (дуги)', () => {
  const res = offsetLoop(SQ(0, 0, 10), -2);
  assert.ok(res);
  const cut = 4 * (4 - Math.PI);
  assert.ok(Math.abs(areaOf(res) - (196 - cut)) < 0.5, 'площадь 196 − 4(4−π)');
  const arcs = res.filter(p => p.type === 'arc');
  assert.equal(arcs.length, 4, 'на каждом углу — дуга стыка (SMLib)');
});

test('смещение: результат замкнут', () => {
  const res = offsetLoop(SQ(0, 0, 10), 2);
  const pts = primsToPoints(res, 0.01);
  const a = pts[0], b = pts[pts.length - 1];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-3, 'контур замкнут');
});

/* ===================== контуры скетча ===================== */

function sketchWithRects() {
  const sk = M.createSketch();
  for (const p of rectPrims(0, 0, 100, 50)) {
    const a = M.addPoint(sk, p.a.x, p.a.y), b = M.addPoint(sk, p.b.x, p.b.y);
    M.addLine(sk, a, b, { loop: 0, section: 1 });
  }
  return sk;
}

test('контуры: наружный контур и вырез различаются', () => {
  const sk = sketchWithRects();
  addLoop(sk, rectPrims(20, 10, 40, 30));
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2);
  assert.equal(loops[0].loop, 0, 'наибольший по площади — наружный');
  assert.equal(loops[1].hole, true, 'второй — вырез');
  assert.ok(Math.abs(Math.abs(loops[0].area) - 5000) < 1);
  assert.ok(Math.abs(Math.abs(loops[1].area) - 400) < 1);
});

test('контуры: перенумерация после операций', () => {
  const sk = sketchWithRects();
  addLoop(sk, rectPrims(20, 10, 40, 30));
  renumberLoops(sk);
  const loops = loopsOf(sk);
  assert.equal(loops[0].loop, 0);
  assert.equal(loops[1].loop, 1);
});

/* ===================== операции над скетчем ===================== */

test('операции: булево вычитание выреза из детали', () => {
  const sk = sketchWithRects();
  addLoop(sk, rectPrims(20, 10, 40, 30));
  const r = applyBoolean(sk, 0, 1, 'difference');
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2, 'наружный контур + вырез');
  assert.equal(loops[0].loop, 0);
  assert.equal(loops[1].loop, 1);
  // чистая область детали уменьшилась на площадь выреза
  const net = Math.abs(loops[0].area) - Math.abs(loops[1].area);
  assert.ok(Math.abs(net - 4600) < 5);
});

test('операции: булево объединение двух контуров', () => {
  const sk = sketchWithRects();
  addLoop(sk, rectPrims(80, 20, 120, 40));
  const r = applyBoolean(sk, 0, 1, 'union');
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1);
  // 5000 + 800 − 400 (перекрытие 20×20)
  assert.ok(Math.abs(Math.abs(loops[0].area) - 5400) < 5);
});

test('операции: скругление угла прямоугольника', () => {
  const sk = sketchWithRects();
  const before = sk.entities.length;
  // угол (0,0): отрезок (100,50)->(0,50) и (0,50)->(0,0)
  const ent = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const a = ent.find(e => {
    const p = M.pointOf(sk, e.p2);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  const b = ent.find(e => {
    const p = M.pointOf(sk, e.p1);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  assert.ok(a && b, 'нашли два смежных отрезка');
  const r = applyFillet(sk, a.id, b.id, 5);
  assert.equal(r.ok, true, r.error || '');
  const arcs = sk.entities.filter(e => e.type === 'arc');
  assert.equal(arcs.length, 1, 'появилась дуга скругления');
  assert.ok(Math.abs(arcs[0].r - 5) < 1e-6);
  // старые отрезки удалены, новых на 2 больше
  assert.ok(sk.entities.length >= before + 1);
});

test('операции: смещение контура с сохранением исходного', () => {
  const sk = sketchWithRects();
  const r = applyOffset(sk, 0, -5, true);
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2, 'исходный контур сохранён, добавлен новый');
});

test('операции: смещение с заменой контура', () => {
  const sk = sketchWithRects();
  const r = applyOffset(sk, 0, 5, false);
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1);
  assert.ok(Math.abs(Math.abs(loops[0].area) - (90 * 40)) < 2,
    'контур уменьшился на 5 мм с каждой стороны (эквидистанта внутрь — прямые подрезаны)');
});

test('булевы: объединение выреза с деталью — наружным остаётся контур детали', () => {
  const sk = sketchWithRects();
  applyCutout(sk, rectPrims(20, 10, 40, 30));   // вырез в теле
  const r = applyBoolean(sk, 1, 0, 'union');    // сначала вырез, потом деталь
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1, 'вырез слился с деталью');
  assert.equal(loops[0].loop, 0, 'наружным остался контур детали');
  assert.ok(Math.abs(Math.abs(loops[0].area) - 5000) < 5, 'вырез заполнился');
});

test('булевы: скругление после операции остаётся одной дугой', () => {
  const sk = sketchWithRects();
  const ent = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const a = ent.find(e => {
    const p = M.pointOf(sk, e.p2);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  const b = ent.find(e => {
    const p = M.pointOf(sk, e.p1);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  assert.equal(applyFillet(sk, a.id, b.id, 12).ok, true);
  addLoop(sk, rectPrims(120, 0, 160, 20));        // отдельный кусок рядом
  const r = applyBoolean(sk, 0, 1, 'union');
  assert.equal(r.ok, true, r.error || '');
  const arcs = sk.entities.filter(e => e.type === 'arc');
  assert.equal(arcs.length, 1, 'скругление не раздробилось на мелкие дуги');
  assert.ok(Math.abs(arcs[0].r - 12) < 1e-6);
});

/* ===================== вырезы, торцы, роли контуров ===================== */
test('вырез: внутри детали — внутренний контур (вырез в теле)', () => {
  const sk = sketchWithRects();
  const r = applyCutout(sk, rectPrims(20, 10, 40, 30));
  assert.equal(r.ok, true, r.error || '');
  assert.equal(r.mode, 'hole');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2, 'наружный контур + вырез');
  assert.equal(loops[0].loop, 0);
  assert.equal(loops[1].hole, true);
  assert.ok(Math.abs(Math.abs(loops[0].area) - 5000) < 1, 'наружный контур не изменился');
  assert.ok(Math.abs(Math.abs(loops[1].area) - 400) < 1, 'площадь выреза 20×20');
});

test('вырез: пересекает край — частичный вырез в торце (выемка в контуре)', () => {
  const sk = sketchWithRects();
  // прямоугольник 20×20 наезжает на левый край детали (x = 0)
  const r = applyCutout(sk, rectPrims(-10, 10, 10, 30));
  assert.equal(r.ok, true, r.error || '');
  assert.equal(r.mode, 'notch');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1, 'выемка не создаёт отдельного контура');
  assert.ok(Math.abs(Math.abs(loops[0].area) - (5000 - 200)) < 1, 'из детали вычтен кусок 10×20');
});

test('вырез: внутренний контур обратный наружному (как в БАЗИС)', () => {
  const sk = sketchWithRects();
  applyCutout(sk, rectPrims(20, 10, 40, 30));
  const loops = loopsOf(sk);
  assert.ok(loops[0].area > 0, 'наружный — против часовой');
  assert.ok(loops[1].area < 0, 'вырез — по часовой');
});

test('скругление: порядок сегментов не важен', () => {
  const sk = sketchWithRects();
  const ent = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const a = ent.find(e => {
    const p = M.pointOf(sk, e.p2);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  const b = ent.find(e => {
    const p = M.pointOf(sk, e.p1);
    return p && Math.abs(p.x) < 1e-6 && Math.abs(p.y - 50) < 1e-6;
  });
  const r = applyFillet(sk, b.id, a.id, 5);   // порядок обратный
  assert.equal(r.ok, true, r.error || '');
  const arcs = sk.entities.filter(e => e.type === 'arc');
  assert.equal(arcs.length, 1, 'появилась дуга скругления');
  assert.ok(Math.abs(arcs[0].r - 5) < 1e-6);
});

test('скругление: сегменты без общей вершины — отказ', () => {
  const sk = sketchWithRects();
  const ent = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const a = ent[0], b = ent[2];
  const r = applyFillet(sk, a.id, b.id, 5);
  assert.equal(r.ok, false);
  assert.ok(/общей вершины/.test(r.error), r.error);
});

test('контуры: вырез можно сделать наружным (роли меняются местами)', () => {
  const sk = sketchWithRects();
  applyCutout(sk, rectPrims(20, 10, 40, 30));
  const r = setOuterLoop(sk, 1);
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2);
  assert.equal(loops[0].loop, 0, 'выбранный контур стал наружным');
  assert.ok(Math.abs(Math.abs(loops[0].area) - 400) < 1);
  assert.ok(Math.abs(Math.abs(loops[1].area) - 5000) < 1, 'прежний наружный стал вырезом');
});

test('контуры: вырез удаляется, наружный — нет', () => {
  const sk = sketchWithRects();
  applyCutout(sk, rectPrims(20, 10, 40, 30));
  const bad = deleteLoop(sk, 0);
  assert.equal(bad.ok, false, 'наружный контур удалить нельзя');
  const r = deleteLoop(sk, 1);
  assert.equal(r.ok, true, r.error || '');
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].loop, 0);
});

/* ===================== вспомогательное ===================== */

test('геометрия: ориентация кольца', () => {
  const ccw = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const cw = ccw.slice().reverse();
  assert.equal(ringOrientation(ccw), 1);
  assert.equal(ringOrientation(cw), -1);
});

test('геометрия: точки → примитивы дают прямые', () => {
  const prims = pointsToPrims([{ x: 0, y: 0 }, { x: 10, y: 0 }], false);
  assert.equal(prims.length, 1);
  assert.equal(prims[0].type, 'line');
});
