import test from 'node:test';
import assert from 'node:assert/strict';
import { fitArcs } from '../src/sketch/curves.js';
/* Смещение теперь одно — на плоской геометрии SMLib (`geom2d.js → offsetLoop`),
 * тесты на него — в `sketch.smlib2d.test.mjs`. Прежний `offsetPrims`
 * (вторая реализация, с противоположным знаком смещения) удалён. */

test('circle samples fit into arcs of the same radius', () => {
  const pts = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    pts.push({ x: 10 * Math.cos(a), y: 10 * Math.sin(a) });
  }
  const prims = fitArcs(pts, true, 0.05);
  assert.ok(prims.length > 0);
  let span = 0;
  for (const p of prims) {
    assert.equal(p.type, 'arc');
    assert.ok(Math.abs(p.r - 10) < 0.05, 'r=' + p.r);
    span += Math.abs(p.a2 - p.a1);
  }
  assert.ok(Math.abs(span - Math.PI * 2) < 0.01, 'span=' + span);
});

test('collinear samples become lines', () => {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push({ x: i * 10, y: 0 });
  const prims = fitArcs(pts, false, 0.05);
  assert.ok(prims.length >= 1);
  assert.ok(prims.every(p => p.type === 'line'));
});
