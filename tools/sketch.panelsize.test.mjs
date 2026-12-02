/**
 * Тесты Ф7: анизотропное масштабирование (scaleEntitiesXY) —
 * основа правки Ширина/Высота детали из панели «Константы».
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const M = await import('../src/sketch/model.js');
const { scaleEntitiesXY, selectionBBox } = await import('../src/sketch/modify.js');

function rectSketch(w, h) {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, w, 0);
  const c = M.addPoint(sk, w, h), d = M.addPoint(sk, 0, h);
  M.addLine(sk, a, b); M.addLine(sk, b, c); M.addLine(sk, c, d); M.addLine(sk, d, a);
  return sk;
}

test('scaleEntitiesXY: Ширина 600→650 — точки по X, Y на месте', () => {
  const sk = rectSketch(600, 400);
  const ids = sk.entities.map(e => e.id);
  const r = scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, 650 / 600, 1);
  assert.ok(r.ok);
  const bb = selectionBBox(sk, ids);
  assert.ok(Math.abs(bb.x1 - 650) < 1e-6, 'ширина стала 650: ' + bb.x1);
  assert.ok(Math.abs(bb.y1 - 400) < 1e-6, 'высота не изменилась: ' + bb.y1);
  assert.ok(Math.abs(bb.x0) < 1e-6 && Math.abs(bb.y0) < 1e-6, 'база на месте');
});

test('scaleEntitiesXY: Высота 400→450 — точки по Y, X на месте', () => {
  const sk = rectSketch(600, 400);
  const ids = sk.entities.map(e => e.id);
  const r = scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, 1, 450 / 400);
  assert.ok(r.ok);
  const bb = selectionBBox(sk, ids);
  assert.ok(Math.abs(bb.x1 - 600) < 1e-6);
  assert.ok(Math.abs(bb.y1 - 450) < 1e-6);
});

test('scaleEntitiesXY: база не в нуле — масштаб от угла bbox', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 1000, 2000), b = M.addPoint(sk, 1600, 2000);
  const c = M.addPoint(sk, 1600, 2400), d = M.addPoint(sk, 1000, 2400);
  M.addLine(sk, a, b); M.addLine(sk, b, c); M.addLine(sk, c, d); M.addLine(sk, d, a);
  const ids = sk.entities.map(e => e.id);
  scaleEntitiesXY(sk, ids, { x: 1000, y: 2000 }, 650 / 600, 1);
  const bb = selectionBBox(sk, ids);
  assert.ok(Math.abs(bb.x0 - 1000) < 1e-6, 'левый край на месте');
  assert.ok(Math.abs(bb.x1 - 1650) < 1e-6, 'правый край 1000+650: ' + bb.x1);
  assert.ok(Math.abs(bb.y1 - 2400) < 1e-6);
});

test('scaleEntitiesXY: некорректные коэффициенты отвергаются', () => {
  const sk = rectSketch(100, 100);
  const ids = sk.entities.map(e => e.id);
  assert.equal(scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, 0, 1).ok, false);
  assert.equal(scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, -2, 1).ok, false);
  assert.equal(scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, NaN, 1).ok, false);
  // единичные коэффициенты — no-op
  assert.equal(scaleEntitiesXY(sk, ids, { x: 0, y: 0 }, 1, 1).ok, true);
});

test('scaleEntitiesXY: общий вызов scaleEntities делегирует (равные оси)', async () => {
  const { scaleEntities } = await import('../src/sketch/modify.js');
  const sk = rectSketch(100, 100);
  const ids = sk.entities.map(e => e.id);
  const r = scaleEntities(sk, ids, { x: 0, y: 0 }, 2);
  assert.ok(r.ok);
  const bb = selectionBBox(sk, ids);
  assert.ok(Math.abs(bb.x1 - 200) < 1e-6 && Math.abs(bb.y1 - 200) < 1e-6);
});
