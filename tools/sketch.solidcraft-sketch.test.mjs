/**
 * Юнит-тест итерации 23 — порт флоу скетчинга solidcraft в 2D-редактор:
 *  · адаптер модели эскиза → кандидаты снаппинга (src/solidcraft/sketch-adapter.js);
 *  · шаг «выравнивание» с направляющими (solidcraft drag_snap.rs);
 *  · память последнего варианта семейства (solidcraft sketch_families.rs: Choices).
 *
 * Запуск:  node --test tools/sketch.solidcraft-sketch.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAlign, SNAP_PX } from '../src/solidcraft/snap.js';
import { snapModel, movingPoints, entityPoints } from '../src/solidcraft/sketch-adapter.js';
import { rememberVariant, lastVariant } from '../src/sketch/commands.js';

/** Мини-скетч: прямоугольник 100×50 с точкой (0;0) и отрезком. */
function sketch() {
  return {
    points: [
      { id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 },
      { id: 3, x: 100, y: 50 }, { id: 4, x: 0, y: 50 },
      { id: 5, x: 50, y: 25 }
    ],
    entities: [
      { id: 10, type: 'line', p1: 1, p2: 2 },
      { id: 11, type: 'line', p1: 2, p2: 3 },
      { id: 12, type: 'line', p1: 3, p2: 4 },
      { id: 13, type: 'line', p1: 4, p2: 1 },
      { id: 14, type: 'circle', c: 5, r: 10 }
    ]
  };
}

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

/* ------------------------------ адаптер модели ------------------------------ */

test('адаптер: кандидаты собираются из точек, отрезков и кривых', () => {
  const sk = sketch();
  const m = snapModel(sk, sk.entities, new Set());
  assert.equal(m.points.length, 5, 'все точки');
  assert.equal(m.lines.length, 4, 'все отрезки');
  assert.equal(m.curves.length, 1, 'окружность — кривая');
  assert.ok(Math.abs(m.curves[0].dist([50, 25]) - 10) < 1e-9, 'расстояние от центра до окружности = радиус');
});

test('адаптер: переносимые точки исключаются из кандидатов', () => {
  const sk = sketch();
  const { own, exclude } = movingPoints(sk, [1]);
  assert.deepEqual(own, [1]);
  assert.ok(exclude.has(1), 'сама точка исключена');
  const m = snapModel(sk, sk.entities, exclude);
  assert.ok(!m.points.some(p => p.id === 1), 'точки переноса нет среди целей');
  assert.ok(!m.lines.some(l => l.a === 1 || l.b === 1), 'отрезок, тянущий точку, не цели');
});

test('адаптер: точки сущности выбираются по типу', () => {
  assert.deepEqual(entityPoints({ type: 'line', p1: 1, p2: 2 }), [1, 2]);
  assert.deepEqual(entityPoints({ type: 'circle', c: 5 }), [5]);
  assert.deepEqual(entityPoints({ type: 'arc', c: 5, p1: 1, p2: 2 }), [5, 1, 2]);
});

/* ------------------------------ выравнивание ------------------------------ */

test('выравнивание: курсор притягивается к уровню другой точки', () => {
  const m = snapModel(sketch(), sketch().entities, new Set());
  // курсор на 2 мм ниже точки (50;25) и далеко по X → выравнивание по Y
  const al = findAlign(m, [{ id: 'cursor', pos: [10, 23] }], new Set(), 1);
  assert.ok(al, 'выравнивание найдено');
  assert.ok(near(al.at[1], 25), 'Y притянут к уровню точки: ' + al.at[1]);
  assert.ok(near(al.at[0], 10), 'X не меняется');
  assert.equal(al.kind, 'align');
  assert.equal(al.guides.length, 1, 'одна направляющая');
});

test('выравнивание: курсор притягивается к отступу другой точки', () => {
  const m = snapModel(sketch(), sketch().entities, new Set());
  // курсор на 3 мм левее точки (100;0) → выравнивание по X
  const al = findAlign(m, [{ id: 'cursor', pos: [97, 40] }], new Set(), 1);
  assert.ok(al, 'выравнивание найдено');
  assert.ok(near(al.at[0], 100), 'X притянут к отступу точки: ' + al.at[0]);
});

test('выравнивание: за порогом (6 px) не срабатывает', () => {
  const m = snapModel(sketch(), sketch().entities, new Set());
  const al = findAlign(m, [{ id: 'cursor', pos: [10, 23 - (SNAP_PX.align + 1)] }], new Set(), 1);
  assert.equal(al, null, 'вне допуска выравнивания нет');
});

test('выравнивание: переносимая точка не является целью', () => {
  const sk = sketch();
  const { exclude } = movingPoints(sk, [5]);
  const m = snapModel(sk, sk.entities, exclude);
  const al = findAlign(m, [{ id: 'cursor', pos: [10, 23] }], exclude, 1);
  assert.equal(al, null, 'к своей же точке не выравниваемся');
});

test('выравнивание: порог задан в пикселях экрана (6 px)', () => {
  const m = snapModel(sketch(), sketch().entities, new Set());
  // 1 мм/px → допуск 6 мм: расхождение 4 мм — выравнивание сработает
  const near6 = findAlign(m, [{ id: 'cursor', pos: [10, 21] }], new Set(), 1);
  assert.ok(near6, 'при 1 мм/px допуск 6 мм — сработало');
  // 0.1 мм/px → допуск 0.6 мм: то же расхождение уже не попадает
  const far = findAlign(m, [{ id: 'cursor', pos: [10, 21] }], new Set(), 0.1);
  assert.equal(far, null, 'при 0.1 мм/px допуск 0.6 мм — не сработало');
});

/* ------------------------- память варианта семейства ------------------------- */

test('память варианта: последний использованный сохраняется', () => {
  // localStorage может отсутствовать (node) — тогда память молча не работает
  const before = lastVariant('rect');
  rememberVariant('rect', 'rectC');
  const after = lastVariant('rect');
  if (typeof localStorage === 'undefined') {
    assert.equal(after, null, 'без localStorage память не работает и не падает');
  } else {
    assert.equal(after, 'rectC');
  }
  assert.equal(typeof before, 'object');
});
