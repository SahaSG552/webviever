/**
 * Юнит-тесты итерации 36: ограничения как настоящие ограничения (solidcraft:
 * constraints hold the sketch), а не обозначение.
 *
 *   * ограничение переживает clearNonDriving (иначе после смещения/скругления/
 *     булевых/переноса линия переставала быть горизонтальной);
 *   * по умолчанию ограничение ВЕДУЩЕЕ; вспомогательным (выравнивание точек
 *     размера) нужно явно сказать driving: false;
 *   * решатель держит горизонтальность: точка едет по линии к курсору, а не
 *     прыгает вместе с курсором.
 *
 * Запуск: node --test tools/sketch.constraints.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSketch, addPoint, addLine, addConstraint, clearNonDriving,
  E, entityOf, pointOf
} from '../src/sketch/model.js';
import { makeLinearDim } from '../src/sketch/dims.js';
import { solve } from '../src/sketch/solver.js';

/** Горизонтальный отрезок (0;0)→(100;0). */
function hLine() {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const l1 = addLine(sk, p1, p2);
  return { sk, p1, p2, l1 };
}

test('ограничение по умолчанию ведущее', () => {
  const sk = createSketch();
  const c = addConstraint(sk, { type: 'horizontal', refs: [] });
  assert.equal(c.driving, true, 'ограничение ведущее по умолчанию');
});

test('геометрическое ограничение переживает clearNonDriving', () => {
  const { sk, l1 } = hLine();
  addConstraint(sk, { type: 'horizontal', refs: [E(l1)] });
  clearNonDriving(sk);
  assert.equal(sk.constraints.length, 1, 'ограничение осталось в модели');
  assert.equal(sk.constraints[0].type, 'horizontal');
});

test('вспомогательное ограничение размера переживает сброс, а чужое — нет', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const d = makeLinearDim(sk, p1, p2, { axis: 'x' });
  assert.ok(d.ok, 'размер создан');
  clearNonDriving(sk);
  assert.ok(sk.constraints.some(c => c.auxOf != null),
    'вспомогательное выравнивание точек размера осталось');

  const sk2 = createSketch();
  const q1 = addPoint(sk2, 0, 0), q2 = addPoint(sk2, 100, 0);
  const l = addLine(sk2, q1, q2);
  addConstraint(sk2, { type: 'horizontal', refs: [E(l)], driving: false });
  clearNonDriving(sk2);
  assert.equal(sk2.constraints.length, 0, 'вспомогательное без владельца снято');
});

test('решатель держит горизонтальность: точка едет по линии к курсору', () => {
  const { sk, p1, p2, l1 } = hLine();
  addConstraint(sk, { type: 'horizontal', refs: [E(l1)] });
  /* Тянем правый конец вверх-вправо. Цель мягкой тяги — проекция курсора на
     линию (по X), как в ui.js → dragFallbackTarget. */
  const r = solve(sk, {
    drag: [{ id: p2, x: 140, y: 0 }],
    stay: { [p1]: { x: 0, y: 0 } }
  });
  assert.ok(r.ok, 'расчёт выполнен: ' + r.residual);
  const e = entityOf(r.sketch, l1);
  const a = pointOf(r.sketch, e.p1), b = pointOf(r.sketch, e.p2);
  assert.ok(Math.abs(a.y - b.y) < 1e-6, 'линия осталась горизонтальной: ' + a.y + ' / ' + b.y);
  assert.ok(Math.abs(b.y) < 1e-3, 'линия не прыгнула по вертикали: y = ' + b.y);
  assert.ok(b.x > 100, 'конец поехал к курсору: x = ' + b.x);
});

test('без ограничения линия тянется за курсором (как раньше)', () => {
  const { sk, p1, p2, l1 } = hLine();
  const r = solve(sk, {
    drag: [{ id: p2, x: 140, y: 50 }],
    stay: { [p1]: { x: 0, y: 0 } }
  });
  const e = entityOf(r.sketch, l1);
  const b = pointOf(r.sketch, e.p2);
  assert.ok(b.y > 10, 'конец ушёл вверх вместе с курсором: y = ' + b.y);
});
