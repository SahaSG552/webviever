import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { elementProps, applyProp } from '../src/sketch/props.js';

/* ===================== свойства элемента (панель «Скетч») ===================== */

/** Дуга: центр (0,0), радиус 30, четверть окружности от (30,0) до (0,30). */
function arcSk() {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 30, 0);
  const p2 = M.addPoint(sk, 0, 30);
  const id = M.addArc(sk, c, p1, p2, 30, true, { loop: 0 });
  return { sk, id, c, p1, p2 };
}

test('props: у дуги показываются радиус, длина, угол и высота', () => {
  const { sk, id } = arcSk();
  const p = elementProps(sk, id);
  assert.equal(p.type, 'arc');
  assert.equal(p.title, 'Дуга');
  assert.ok(Math.abs(p.r - 30) < 1e-9, 'радиус 30');
  assert.ok(Math.abs(p.d - 60) < 1e-9, 'диаметр 60');
  assert.ok(Math.abs(p.sweep - 90) < 1e-6, 'угол дуги 90°');
  assert.ok(Math.abs(p.length - 30 * Math.PI / 2) < 1e-6, 'длина дуги = r·θ');
  assert.ok(Math.abs(p.sagitta - 30 * (1 - Math.cos(Math.PI / 4))) < 1e-6, 'высота (прогиб)');
  assert.ok(Math.abs(p.chord - 30 * Math.SQRT2) < 1e-6, 'хорда');
  assert.ok(Math.abs(p.cx) < 1e-9 && Math.abs(p.cy) < 1e-9, 'центр');
  assert.deepEqual(p.editable, ['r'], 'правится радиус');
});

test('props: правка радиуса дуги — центр на месте, углы сохраняются (solidcraft ArcRadius)', () => {
  const { sk, id, c, p1, p2 } = arcSk();
  const res = applyProp(sk, id, 'r', 50);
  assert.ok(res.ok, res.error || '');
  const cc = M.pointOf(sk, c), a = M.pointOf(sk, p1), b = M.pointOf(sk, p2);
  assert.equal(cc.x, 0); assert.equal(cc.y, 0, 'центр остался на месте');
  assert.ok(Math.abs(Math.hypot(a.x - cc.x, a.y - cc.y) - 50) < 1e-9, 'новый радиус 50');
  assert.ok(Math.abs(Math.hypot(b.x - cc.x, b.y - cc.y) - 50) < 1e-9, 'второй конец тоже на новом радиусе');
  assert.ok(Math.abs(a.x - 50) < 1e-9 && Math.abs(a.y) < 1e-9, 'угол первого конца сохранён');
  assert.ok(Math.abs(b.x) < 1e-9 && Math.abs(b.y - 50) < 1e-9, 'угол второго конца сохранён');
  const p = elementProps(sk, id);
  assert.ok(Math.abs(p.r - 50) < 1e-9, 'в свойствах — новый радиус');
});

test('props: правка радиуса дуги не ломает общую точку', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 30, 0);
  const p2 = M.addPoint(sk, 0, 30);
  const arc = M.addArc(sk, c, p1, p2, 30, true, { loop: 0 });
  const line = M.addLine(sk, p1, M.addPoint(sk, 30, 60), { loop: 0 });
  applyProp(sk, arc, 'r', 40);
  const a = M.pointOf(sk, p1);
  const l = M.entityOf(sk, line);
  assert.equal(l.p1, p1, 'отрезок остался связан с тем же узлом');
  assert.ok(Math.abs(a.x - 40) < 1e-9, 'узел сдвинулся вместе с дугой');
});

test('props: радиус окружности меняется, центр на месте', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 10, 20);
  const id = M.addCircle(sk, c, 25);
  const res = applyProp(sk, id, 'r', 12);
  assert.ok(res.ok, res.error || '');
  const e = M.entityOf(sk, id);
  assert.equal(e.r, 12);
  const cc = M.pointOf(sk, c);
  assert.equal(cc.x, 10); assert.equal(cc.y, 20);
});

test('props: нулевой радиус отклоняется', () => {
  const { sk, id } = arcSk();
  const res = applyProp(sk, id, 'r', 0);
  assert.equal(res.ok, false);
  assert.ok(/больше нуля/.test(res.error), res.error);
});

test('props: отрезок — длина и угол правятся, начало на месте', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 5, 5);
  const b = M.addPoint(sk, 105, 5);
  const id = M.addLine(sk, a, b, { loop: 0 });
  let p = elementProps(sk, id);
  assert.equal(p.type, 'line');
  assert.ok(Math.abs(p.length - 100) < 1e-9, 'длина 100');
  assert.ok(Math.abs(p.angle) < 1e-9, 'угол 0°');
  assert.ok(Math.abs(p.dx - 100) < 1e-9 && Math.abs(p.dy) < 1e-9, 'ΔX/ΔY');

  assert.ok(applyProp(sk, id, 'length', 250).ok, 'длина 250');
  const bb = M.pointOf(sk, b);
  assert.ok(Math.abs(bb.x - 255) < 1e-9 && Math.abs(bb.y - 5) < 1e-9, 'конец уехал по направлению');
  assert.ok(Math.abs(M.pointOf(sk, a).x - 5) < 1e-9, 'начало на месте');

  assert.ok(applyProp(sk, id, 'angle', 90).ok, 'угол 90°');
  const bb2 = M.pointOf(sk, b);
  assert.ok(Math.abs(bb2.x - 5) < 1e-9 && Math.abs(bb2.y - 255) < 1e-9, 'конец повернулся');
});

test('props: свойства unsupported-элемента — null', () => {
  const sk = M.createSketch();
  const p = M.addPoint(sk, 0, 0);
  const s = M.addSpline(sk, [p, M.addPoint(sk, 10, 10)]);
  assert.equal(elementProps(sk, s), null);
  assert.equal(elementProps(sk, 9999), null);
});
