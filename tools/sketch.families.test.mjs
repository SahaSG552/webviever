/**
 * Юнит-тесты семейств-инструментов solidcraft.
 * Запуск: node --test tools/sketch.families.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as FAM from '../src/sketch/families.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Расстояние от точки до прямой (по отрезку). */
function distToLine(p, l) {
  const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y;
  const L = Math.hypot(dx, dy) || 1;
  return Math.abs((p.x - l.a.x) * dy - (p.y - l.a.y) * dx) / L;
}

test('rectThreePoint — прямоугольник по трём точкам (solidcraft rectangle.three_point)', () => {
  const g = FAM.rectThreePoint({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 });
  assert.ok(g, 'прямоугольник построен');
  assert.ok(near(g.w, 100) && near(g.h, 50), 'стороны: ' + g.w + '×' + g.h);
  assert.ok(near(g.pts[2].x, 100) && near(g.pts[2].y, 50), 'третий угол');
  assert.ok(near(g.pts[3].x, 0) && near(g.pts[3].y, 50), 'четвёртый угол');
  // вырожденные случаи
  assert.equal(FAM.rectThreePoint({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 10 }), null);
});

test('rectRounded — скруглённый прямоугольник: 4 прямые и 4 дуги', () => {
  const g = FAM.rectRounded({ x: 0, y: 0 }, { x: 100, y: 60 }, 10);
  assert.ok(g);
  assert.equal(g.sides.length, 4);
  assert.equal(g.arcs.length, 4);
  assert.ok(near(g.r, 10));
  // центр нижней левой дуги — угол, втянутый внутрь на r
  const a0 = g.arcs[0];
  assert.ok(near(a0.c.x, 10) && near(a0.c.y, 10), 'центр дуги');
  assert.ok(near(a0.r, 10));
  // радиус больше половины меньшей стороны — обрезается
  const g2 = FAM.rectRounded({ x: 0, y: 0 }, { x: 100, y: 60 }, 40);
  assert.ok(near(g2.r, 30, 1e-5), 'радиус ограничен половиной меньшей стороны');
});

test('polygonPoints — вписанный, описанный, по стороне', () => {
  const ins = FAM.polygonPoints('inscribed', { center: { x: 0, y: 0 }, radius: 50, sides: 6 });
  assert.equal(ins.length, 6);
  for (const p of ins) assert.ok(near(Math.hypot(p.x, p.y), 50, 1e-6), 'вершина на окружности');
  // описанный: стороны касаются окружности радиуса r
  const cir = FAM.polygonPoints('circumscribed', { center: { x: 0, y: 0 }, radius: 50, sides: 6 });
  const R = 50 / Math.cos(Math.PI / 6);
  for (const p of cir) assert.ok(near(Math.hypot(p.x, p.y), R, 1e-6), 'вершина на описанной окружности');
  // по стороне: заданная сторона сохраняется
  const edge = FAM.polygonPoints('edge', { p0: { x: 0, y: 0 }, p1: { x: 100, y: 0 }, sides: 4 });
  assert.equal(edge.length, 4);
  assert.ok(near(Math.hypot(edge[0].x - edge[1].x, edge[0].y - edge[1].y), 100, 1e-6), 'сторона 100');
});

test('slotStadium — слот: две прямые и две полуокружности', () => {
  const g = FAM.slotStadium({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
  assert.ok(g);
  assert.equal(g.lines.length, 2);
  assert.equal(g.arcs.length, 2);
  assert.ok(near(g.r, 10));
  assert.ok(near(g.lines[0].a.y, 10) && near(g.lines[0].b.y, 10), 'прямая на расстоянии w/2');
  assert.ok(near(g.arcs[0].c.x, 0) && near(g.arcs[1].c.x, 100), 'центры дуг');
});

test('slotOverall — общий размер включает полуокружности', () => {
  const g = FAM.slotOverall({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
  assert.ok(g);
  assert.ok(near(g.arcs[0].c.x, 10) && near(g.arcs[1].c.x, 90), 'центры отступлены на w/2');
  assert.ok(near(g.lines[0].b.x - g.lines[0].a.x, 80), 'длина прямой 80');
});

test('slotCenterPoint — слот от центра к центру одной дуги', () => {
  const g = FAM.slotCenterPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, 20);
  assert.ok(g);
  assert.ok(near(g.arcs[0].c.x, -25) && near(g.arcs[1].c.x, 25), 'центры дуг: ' + g.arcs[0].c.x + ', ' + g.arcs[1].c.x);
});

test('circleTangentTwo — окружность, касательная к двум прямым', () => {
  const l1 = { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };
  const l2 = { a: { x: 0, y: 0 }, b: { x: 0, y: 100 } };
  const c = FAM.circleTangentTwo([l1, l2], 20, { x: 30, y: 30 });
  assert.ok(c, 'центр найден');
  assert.ok(near(c.x, 20, 1e-6) && near(c.y, 20, 1e-6), 'центр в угле: ' + c.x + ', ' + c.y);
  assert.ok(near(c.r, 20));
  // второе решение — в другом углу
  const c2 = FAM.circleTangentTwo([l1, l2], 20, { x: -30, y: -30 });
  assert.ok(c2 && (c2.x < 0 || c2.y < 0), 'выбрано решение по курсору');
});

test('arcTangentToLine — дуга, касательная к прямой в её конце', () => {
  const line = { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };
  const g = FAM.arcTangentToLine(line, { x: 100, y: 50 });
  assert.ok(g, 'дуга построена');
  assert.ok(near(g.a.x, 100) && near(g.a.y, 0), 'начало — конец прямой');
  assert.ok(near(g.r, 25), 'радиус: ' + g.r);
  // центр — на перпендикуляре к прямой в точке касания
  assert.ok(near(g.c.x, 100), 'центр над точкой касания');
});

test('arcThrough3 + slotArc — слот по дуге', () => {
  const arc = FAM.arcThrough3({ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 });
  assert.ok(arc, 'центральная дуга');
  assert.ok(near(arc.r, 50, 1e-6), 'радиус 50: ' + arc.r);
  const g = FAM.slotArc(arc.centre, arc.r, arc.a1, arc.a2, 20, arc.dir);
  assert.ok(g, 'слот построен');
  assert.equal(g.arcs.length, 2);
  assert.ok(near(g.arcs[0].r, 60) && near(g.arcs[1].r, 40), 'дуги r±w/2');
  assert.equal(g.lines.length, 2);
});

test('circleTangentThree — окружность, касательная к трём сторонам (solidcraft)', () => {
  // треугольник 3×4×5: вписанная окружность r = 1, центр (1,1)
  const lines = [
    { a: { x: 0, y: 0 }, b: { x: 0, y: 4 } },
    { a: { x: 0, y: 0 }, b: { x: 3, y: 0 } },
    { a: { x: 0, y: 4 }, b: { x: 3, y: 0 } }
  ];
  const c = FAM.circleTangentThree(lines, { x: 1, y: 1 });
  assert.ok(c, 'окружность построена');
  assert.ok(near(c.x, 1, 1e-6) && near(c.y, 1, 1e-6), 'центр вписанной: ' + c.x + ',' + c.y);
  assert.ok(near(c.r, 1, 1e-6), 'радиус вписанной r=1: ' + c.r);
  for (const l of lines) {
    assert.ok(near(distToLine(c, l), c.r, 1e-6), 'касание ко всем трём сторонам');
  }
  // курсор у другой стороны — другое решение (вневписанная), радиус больше
  const c2 = FAM.circleTangentThree(lines, { x: 100, y: 100 });
  assert.ok(c2 && c2.r > c.r, 'выбрано другое решение: r=' + (c2 && c2.r));
  for (const l of lines) {
    assert.ok(near(distToLine(c2, l), c2.r, 1e-6), 'и оно касается всех трёх сторон');
  }
  // меньше трёх прямых — строить нечего
  assert.equal(FAM.circleTangentThree(lines.slice(0, 2), { x: 0, y: 0 }), null);
});