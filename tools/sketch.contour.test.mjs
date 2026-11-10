/**
 * Юнит-тесты итерации 39 — контур как объект, JOIN и EXPLODE:
 *
 *   1. JOIN сшивает выбранные отрезки в ОДИН замкнутый контур (общий loop);
 *   2. JOIN сваривает разошедшиеся концы (зазор в пределах допуска);
 *   3. JOIN ругается, если цепочка не замкнута;
 *   4. JOIN восстанавливает номер существующего контура;
 *   5. EXPLODE разрывает контур на отдельные элементы;
 *   6. EXPLODE отказывается разрывать контур детали (loop 0);
 *   7. обрезка работает по ВСЕМУ контуру (граница — массив элементов).
 *
 * Запуск: node --test tools/sketch.contour.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSketch, addPoint, addLine, entityOf, pointOf } from '../src/sketch/model.js';
import { joinEntities, explodeLoop, loopsOf } from '../src/sketch/shapeops.js';
import { keptSpanByBoundary, trimByBoundary } from '../src/sketch/interactions.js';

/** Четыре отрезка прямоугольника (не замкнуты по точкам — концы разные). */
function openRect(sk) {
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 100, 60), p4 = addPoint(sk, 0, 60);
  const l1 = addLine(sk, p1, p2), l2 = addLine(sk, p2, p3);
  const l3 = addLine(sk, p3, p4), l4 = addLine(sk, p4, p1);
  return { p1, p2, p3, p4, l1, l2, l3, l4 };
}

test('JOIN: четыре отрезка сшиваются в один замкнутый контур', () => {
  const sk = createSketch();
  const R = openRect(sk);
  const r = joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]);
  assert.ok(r.ok, r.error);
  assert.equal(r.edges, 4);
  const loops = loopsOf(sk);
  assert.equal(loops.length, 1, 'контур один');
  assert.equal(loops[0].entities.length, 4, 'в контуре 4 ребра');
  // все рёбра получили один номер контура
  const nos = new Set(R.l1 ? sk.entities.filter(e => e.type === 'line').map(e => e.meta.loop) : []);
  assert.equal(nos.size, 1, 'номер контура общий');
});

test('JOIN: сваривает разошедшиеся концы (зазор в пределах допуска)', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 100, 60), p4 = addPoint(sk, 0, 60);
  const l1 = addLine(sk, p1, p2), l2 = addLine(sk, p2, p3);
  const l3 = addLine(sk, p3, p4);
  // последнее ребро не доходит до p1 на 0.02 мм
  const p5 = addPoint(sk, 0.02, 60), p6 = addPoint(sk, 0.02, 0);
  const l4 = addLine(sk, p4, p5);
  const l5 = addLine(sk, p5, p6);
  const r = joinEntities(sk, [l1, l2, l3, l4, l5]);
  assert.ok(r.ok, r.error);
  assert.ok(r.welded > 0, 'точки сварены');
  assert.equal(loopsOf(sk).length, 1, 'контур один');
});

test('JOIN: незамкнутая цепочка — отказ', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0), p3 = addPoint(sk, 100, 60);
  const l1 = addLine(sk, p1, p2), l2 = addLine(sk, p2, p3);
  const r = joinEntities(sk, [l1, l2]);
  assert.equal(r.ok, false);
  assert.match(r.error, /не замкнута/);
});

test('JOIN: рёбра одного контура — восстанавливается его номер', () => {
  const sk = createSketch();
  const R = openRect(sk);
  const first = joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]);
  assert.ok(first.ok, first.error);
  const no = first.loop;
  // рвём контур: снимаем общий loop и свариваем обратно
  for (const e of sk.entities) if (e.meta) delete e.meta.loop;
  const again = joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]);
  assert.ok(again.ok, again.error);
  const nos = new Set(sk.entities.filter(e => e.type === 'line').map(e => e.meta.loop));
  assert.equal(nos.size, 1, 'номер контура общий');
  assert.ok(again.loop != null);
});

test('EXPLODE: контур разрывается на отдельные элементы', () => {
  const sk = createSketch();
  const R = openRect(sk);
  assert.ok(joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]).ok);
  const loopNo = loopsOf(sk)[0].loop;
  const r = explodeLoop(sk, loopNo);
  assert.ok(r.ok, r.error);
  assert.equal(r.edges, 4);
  assert.equal(loopsOf(sk).length, 0, 'контуров не осталось');
  for (const e of sk.entities) assert.equal(e.meta && e.meta.loop, undefined, 'номер контура снят');
});

test('EXPLODE: контур детали разорвать нельзя', () => {
  const sk = createSketch();
  const R = openRect(sk);
  assert.ok(joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]).ok);
  // делаем контур №0 (контур детали)
  for (const e of sk.entities) e.meta.loop = 0;
  const r = explodeLoop(sk, 0);
  assert.equal(r.ok, false);
  assert.match(r.error, /профиль детали/);
});

test('обрезка по ВСЕМУ контуру (граница — массив элементов)', () => {
  const sk = createSketch();
  const R = openRect(sk);
  assert.ok(joinEntities(sk, [R.l1, R.l2, R.l3, R.l4]).ok);
  // отрезок, пересекающий контур насквозь
  const q1 = addPoint(sk, -50, 30), q2 = addPoint(sk, 150, 30);
  const cross = addLine(sk, q1, q2);
  const loopEnts = loopsOf(sk)[0].entities.map(e => e.id);
  // точка клика — внутри контура (остаётся часть внутри)
  const pick = { x: 50, y: 30 };
  const kept = keptSpanByBoundary(sk, cross, loopEnts, pick, { keep: 'under' });
  assert.ok(kept, 'обрезка по контуру возможна');
  const out = trimByBoundary(sk, cross, loopEnts, pick);
  assert.ok(out, 'скетч после обрезки');
  // рёбра контура на месте (у них есть номер контура), остался один отрезок
  // вне контура — та часть, что внутри
  const all = out.entities.filter(e => e.type === 'line');
  const loopLines = all.filter(e => e.meta && e.meta.loop != null);
  const seg = all.filter(e => !(e.meta && e.meta.loop != null));
  assert.equal(loopLines.length, 4, 'рёбра контура на месте');
  assert.equal(seg.length, 1, 'остался один отрезок вне контура');
  const a = pointOf(out, seg[0].p1), b = pointOf(out, seg[0].p2);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  assert.ok(Math.abs(len - 100) < 1e-6, 'длина остатка 100 мм, получено ' + len);
});
