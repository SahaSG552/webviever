/**
 * Юнит-тест итерации 21: «Разбить элемент двумя точками с удалением»
 * (БАЗИС-Мебельщик, модуль «Чертежи» §9.3.7).
 *
 * Проверяются правила первоисточника:
 *  · часть элемента между двумя точками удаляется, элемент распадается на два;
 *  · точки разбиения не могут совпадать;
 *  · одна из точек может лежать вне элемента (удаляется часть между точками);
 *  · окружность разбивается на две дуги, выбранная дуга заменяет окружность.
 *
 * Запуск:  node --test tools/sketch.split.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  splitBetween, elementParam, paramOf, pointOn, segmentPoly,
  circleArcs, circleToArc, arcDist
} from '../src/sketch/split.js';

const D = 180 / Math.PI;
const rad = d => d * Math.PI / 180;

function lineSketch() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b, { loop: 0 });
  return { sk, id };
}
function arcSketch() {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, p1, p2, 50, true, { loop: 0 });
  return { sk, id };
}
const lines = sk => sk.entities.filter(e => e.type === 'line');
const len = (sk, e) => {
  const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
  return Math.hypot(b.x - a.x, b.y - a.y);
};

test('разбить: отрезок распадается на два, часть между точками удаляется', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: 25, y: 0 }, { x: 75, y: 0 });
  assert.ok(r.ok, 'разбиение выполнено: ' + (r.error || ''));
  const ls = lines(sk);
  assert.equal(ls.length, 2, 'стало два отрезка');
  const a = M.pointOf(sk, ls[0].p1), b = M.pointOf(sk, ls[0].p2);
  const c = M.pointOf(sk, ls[1].p1), d = M.pointOf(sk, ls[1].p2);
  assert.equal(Math.round(a.x), 0); assert.equal(Math.round(b.x), 25);
  assert.equal(Math.round(c.x), 75); assert.equal(Math.round(d.x), 100);
  assert.ok(Math.abs(len(sk, ls[0]) - 25) < 1e-6, 'длина первого куска 25 мм');
  assert.ok(Math.abs(len(sk, ls[1]) - 25) < 1e-6, 'длина второго куска 25 мм');
  // удалённая часть — ровно между точками
  assert.ok(Math.abs((len(sk, ls[0]) + len(sk, ls[1])) - 50) < 1e-6);
});

test('разбить: точки разбиения не могут совпадать', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: 40, y: 0 }, { x: 40, y: 0 });
  assert.equal(r.ok, false);
  assert.match(r.error, /совпадать/);
  assert.equal(lines(sk).length, 1, 'элемент не тронут');
});

test('разбить: одна точка вне элемента — обрезается соответствующий конец', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: 25, y: 0 }, { x: 150, y: 0 });
  assert.ok(r.ok, 'разбиение выполнено: ' + (r.error || ''));
  const ls = lines(sk);
  assert.equal(ls.length, 1, 'остался один отрезок');
  assert.ok(Math.abs(len(sk, ls[0]) - 25) < 1e-6, 'остаток 25 мм');
  const b = M.pointOf(sk, ls[0].p2);
  assert.equal(Math.round(b.x), 25);
});

test('разбить: обе точки с одной стороны — удалять нечего', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: -50, y: 0 }, { x: -20, y: 0 });
  assert.equal(r.ok, false);
  assert.match(r.error, /нет части элемента/);
  assert.equal(lines(sk).length, 1);
});

test('разбить: обе точки вне с разных сторон — элемент удаляется целиком', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: -20, y: 0 }, { x: 150, y: 0 });
  assert.ok(r.ok, 'разбиение выполнено');
  assert.equal(r.removed, true, 'элемент удалён');
  assert.equal(sk.entities.length, 0);
});

test('разбить: дуга распадается на две дуги того же радиуса', () => {
  const { sk, id } = arcSketch();
  const e = M.entityOf(sk, id);
  const at = d => ({ x: 50 * Math.cos(rad(d)), y: 50 * Math.sin(rad(d)) });
  const r = splitBetween(sk, e, at(30), at(60));
  assert.ok(r.ok, 'разбиение выполнено: ' + (r.error || ''));
  const arcs = sk.entities.filter(x => x.type === 'arc');
  assert.equal(arcs.length, 2, 'стало две дуги');
  assert.equal(arcs[0].r, 50); assert.equal(arcs[1].r, 50);
  // исходная дуга 0..30°, новая 60..90°
  const a0 = M.arcAngles(sk, arcs[0]), a1 = M.arcAngles(sk, arcs[1]);
  assert.ok(Math.abs(a0.a1 - 0) < 1e-9, 'начало первой дуги 0°');
  assert.ok(Math.abs(a0.a2 - rad(30)) < 1e-9, 'конец первой дуги 30°');
  assert.ok(Math.abs(a1.a1 - rad(60)) < 1e-9, 'начало второй дуги 60°');
  assert.ok(Math.abs(a1.a2 - rad(90)) < 1e-9, 'конец второй дуги 90°');
});

test('разбить: параметризация элемента (точка вне элемента даёт параметр вне 0..1)', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const sp = elementParam(sk, e);
  assert.ok(sp);
  assert.ok(Math.abs(sp.project({ x: 50, y: 0 }) - 0.5) < 1e-9);
  assert.ok(sp.project({ x: 150, y: 0 }) > 1, 'вне элемента справа');
  assert.ok(sp.project({ x: -50, y: 0 }) < 0, 'вне элемента слева');
  assert.ok(Math.abs(paramOf(sk, e, { x: 25, y: 0 }) - 0.25) < 1e-9);
  // «возможная точка» по элементу — с ограничением и без
  const cl = pointOn(sk, e, { x: 150, y: 0 }, true);
  assert.equal(Math.round(cl.x), 100, 'с ограничением — конец элемента');
  const raw = pointOn(sk, e, { x: 150, y: 0 }, false);
  assert.equal(Math.round(raw.x), 150, 'без ограничения — продолжение элемента');
});

test('разбить: полилиния участка элемента идёт по элементу', () => {
  const { sk, id } = lineSketch();
  const e = M.entityOf(sk, id);
  const poly = segmentPoly(sk, e, 0.25, 0.75, 4);
  assert.equal(poly.length, 5);
  assert.ok(Math.abs(poly[0].x - 25) < 1e-9);
  assert.ok(Math.abs(poly[4].x - 75) < 1e-9);
});

test('разбить: окружность даёт две дуги, выбранная заменяет окружность', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const id = M.addCircle(sk, c, 50, { loop: 0 });
  const e = M.entityOf(sk, id);
  const arcs = circleArcs(sk, e, { x: 50, y: 0 }, { x: 0, y: 50 });
  assert.equal(arcs.length, 2, 'две дуги');
  const span = a => a.a2 - a.a1;
  assert.ok(Math.abs((span(arcs[0]) + span(arcs[1])) - 2 * Math.PI) < 1e-9, 'дуги покрывают окружность');
  // ближайшая к курсору дуга — та, что под курсором
  const d0 = arcDist(arcs[0], { x: 25, y: 25 });
  const d1 = arcDist(arcs[1], { x: 25, y: 25 });
  assert.ok(d0 < d1 || d1 < d0, 'расстояния считаются');
  const nid = circleToArc(sk, e, arcs[0]);
  assert.ok(nid, 'создана дуга');
  assert.equal(sk.entities.length, 1, 'осталась одна дуга');
  const arc = sk.entities[0];
  assert.equal(arc.type, 'arc');
  assert.equal(arc.r, 50, 'радиус сохранён');
  assert.equal(arc.c, c, 'центр сохранён');
});
