/**
 * Юнит-тесты новых сущностей: point, text, hatch (Rhino примитивы).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSketch, addPoint, addLine, addPointEntity, addText, addHatch, entityOf
} from '../src/sketch/model.js';

test('addPointEntity: создаёт точку-объект', () => {
  const sk = createSketch();
  const id = addPointEntity(sk, { x: 100, y: 200 });
  assert.ok(id != null);
  const e = entityOf(sk, id);
  assert.equal(e.type, 'point');
  assert.equal(e.x, 100);
  assert.equal(e.y, 200);
});

test('addPointEntity: от id существующей точки', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0);
  const p2 = addPoint(sk, 100, 0);
  const lid = addLine(sk, p1, p2);
  assert.ok(lid != null);
  const pid = addPointEntity(sk, p1);
  assert.ok(pid != null);
  const e = entityOf(sk, pid);
  assert.equal(e.type, 'point');
  assert.equal(e.x, 0);
  assert.equal(e.y, 0);
});

test('addPointEntity: невалидная точка → null', () => {
  const sk = createSketch();
  assert.equal(addPointEntity(sk, { x: NaN, y: 0 }), null);
  assert.equal(addPointEntity(sk, null), null);
});

test('addText: создаёт текстовую аннотацию', () => {
  const sk = createSketch();
  const id = addText(sk, { x: 50, y: 50 }, 'Hello', { height: 10 });
  assert.ok(id != null);
  const e = entityOf(sk, id);
  assert.equal(e.type, 'text');
  assert.equal(e.text, 'Hello');
  assert.equal(e.height, 10);
  assert.equal(e.x, 50);
  assert.equal(e.y, 50);
});

test('addText: пустой текст → null', () => {
  const sk = createSketch();
  assert.equal(addText(sk, { x: 0, y: 0 }, ''), null);
  assert.equal(addText(sk, { x: 0, y: 0 }, '   '), null);
});

test('addHatch: создаёт штриховку контура', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0);
  const p2 = addPoint(sk, 100, 0);
  const lid = addLine(sk, p1, p2);
  assert.ok(lid != null);
  const id = addHatch(sk, [lid], { pattern: 'solid', scale: 2 });
  assert.ok(id != null);
  const e = entityOf(sk, id);
  assert.equal(e.type, 'hatch');
  assert.deepEqual(e.entityIds, [lid]);
  assert.equal(e.pattern, 'solid');
  assert.equal(e.scale, 2);
});

test('addHatch: без entityIds → null', () => {
  const sk = createSketch();
  assert.equal(addHatch(sk, []), null);
  assert.equal(addHatch(sk, null), null);
});
