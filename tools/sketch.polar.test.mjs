/**
 * Юнит-тест итерации 20: полярное отслеживание (AutoCAD POLAR).
 *
 * Проверяются правила AutoCAD:
 *  · угол притягивается к лучу, длина остаётся свободной;
 *  · углы абсолютные (шаг POLARANG), дополнительные углы (POLARADDANG)
 *    задаются абсолютно — по умолчанию список пуст;
 *  · возвращается отслеженный угол (рад).
 *
 * Плюс «продолжение хода» (наше расширение): направление предыдущего
 * отрезка цепочки — ещё один отслеживаемый луч.
 *
 * Запуск:  node --test tools/sketch.polar.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polarPoint, POLAR_STEP, POLAR_EXTRA, SNAP_MODES, DEFAULT_SNAPS } from '../src/sketch/snap.js';

const D = 180 / Math.PI;
const rad = deg => deg * Math.PI / 180;
const deg = r => r * D;
const at = (base, p) => deg(Math.atan2(p.y - base.y, p.x - base.x));
const onRay = (base, ang, len) => ({ x: base.x + Math.cos(ang) * len, y: base.y + Math.sin(ang) * len });

test('полярное: шаг 15°, список дополнительных углов пуст (AutoCAD POLARADDANG = "")', () => {
  assert.equal(POLAR_STEP, 15, 'шаг по умолчанию');
  assert.deepEqual(POLAR_EXTRA, [], 'дополнительные углы по умолчанию пусты');
  assert.ok(POLAR_STEP > 0);
});

test('полярное: угол кратен шагу, длина сохраняется', () => {
  const base = { x: 0, y: 0 };
  const r = polarPoint(base, { x: 100, y: 12 }, 15);
  assert.ok(r, 'точка найдена');
  const a = at(base, r);
  assert.ok(Math.abs(a / 15 - Math.round(a / 15)) < 1e-6, 'угол кратен 15°: ' + a);
  assert.ok(Math.abs(Math.hypot(r.x, r.y) - Math.hypot(100, 12)) < 1e-6, 'длина сохраняется');
});

test('полярное: возвращается отслеженный угол (рад)', () => {
  const base = { x: 0, y: 0 };
  const r0 = polarPoint(base, { x: 100, y: 0 }, 15);
  assert.ok(Math.abs(r0.ang) < 1e-9, '0°');
  const r1 = polarPoint(base, { x: 0, y: 100 }, 15);
  assert.ok(Math.abs(r1.ang - Math.PI / 2) < 1e-9, '90°');
  const r2 = polarPoint(base, { x: -100, y: 0 }, 15);
  assert.ok(Math.abs(r2.ang - Math.PI) < 1e-9, '180°');
});

test('полярное: ближайший отслеживаемый угол побеждает (37° → 30°)', () => {
  const base = { x: 0, y: 0 };
  const cur = onRay(base, rad(37), 120);
  const r = polarPoint(base, cur, 15);
  assert.ok(Math.abs(deg(r.ang) - 30) < 1e-9, 'угол = 30°, получено ' + deg(r.ang).toFixed(3));
  assert.ok(Math.abs(Math.hypot(r.x, r.y) - 120) < 1e-6, 'длина сохраняется');
});

test('полярное: «продолжение хода» (наше расширение) — ближе к курсору, чем шаг', () => {
  const base = { x: 0, y: 0 };
  const rel = rad(37);
  const cur = onRay(base, rel, 120);
  const r = polarPoint(base, cur, 15, { rel });
  assert.ok(Math.abs(deg(r.ang) - 37) < 1e-9, 'угол = направление хода: ' + deg(r.ang).toFixed(3));
  // без «продолжения хода» — ближайший кратный шагу
  const r2 = polarPoint(base, cur, 15);
  assert.ok(Math.abs(deg(r2.ang) - 30) < 1e-9, 'без rel — 30°');
});

test('полярное: «продолжение хода» не выигрывает, если курсор дальше', () => {
  const base = { x: 0, y: 0 };
  const rel = rad(37);
  const cur = onRay(base, rad(20), 120);      // курсор ближе к 15°, чем к 37°
  const r = polarPoint(base, cur, 15, { rel });
  assert.ok(Math.abs(deg(r.ang) - 15) < 1e-9, 'угол = 15°, получено ' + deg(r.ang).toFixed(3));
});

test('полярное: дополнительные углы абсолютны (не кратны шагу) и побеждают шаг', () => {
  const base = { x: 0, y: 0 };
  const cur = onRay(base, rad(22.5), 80);
  const r = polarPoint(base, cur, 15, { extra: [22.5] });
  assert.ok(Math.abs(deg(r.ang) - 22.5) < 1e-9, 'угол = 22,5°');
  // курсор дальше от 22,5° — побеждает шаг
  const cur2 = onRay(base, rad(10), 80);
  const r2 = polarPoint(base, cur2, 15, { extra: [22.5] });
  assert.ok(Math.abs(deg(r2.ang) - 15) < 1e-9, 'угол = 15°');
});

test('полярное: без базовой точки и при нулевой длине — пусто', () => {
  assert.equal(polarPoint(null, { x: 10, y: 10 }, 15), null);
  assert.equal(polarPoint({ x: 0, y: 0 }, { x: 0, y: 0 }, 15), null);
});

test('полярное: режим есть в списке привязок и выключен по умолчанию', () => {
  const m = SNAP_MODES.find(s => s.id === 'polar');
  assert.ok(m, 'режим «Полярная» в списке привязок');
  assert.equal(DEFAULT_SNAPS.polar, false, 'по умолчанию выключена');
});
