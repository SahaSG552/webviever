import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';

test('create/add/ends', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, a, b);
  assert.deepEqual(M.entityEnds(sk, M.entityOf(sk, l)).a, { x: 0, y: 0 });
  assert.deepEqual(M.entityPoints(M.entityOf(sk, l)), [a, b]);
});

test('arc angles wrap for CCW full circle', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0), p = M.addPoint(sk, 10, 0);
  const a = M.addArc(sk, c, p, p, 10, true);
  const { a1, a2 } = M.arcAngles(sk, M.entityOf(sk, a));
  assert.ok(Math.abs(a2 - a1 - 2 * Math.PI) < 1e-9);
});

test('degenerate line dropped on add', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 0.01, 0);
  assert.equal(M.addLine(sk, a, b), null);
  assert.equal(sk.entities.length, 0);
});

test('remove keeps shared point, drops orphans; clone is deep', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0), c = M.addPoint(sk, 20, 0);
  const l1 = M.addLine(sk, a, b), l2 = M.addLine(sk, b, c);
  M.removeEntity(sk, l1);
  assert.deepEqual(sk.points.map(p => p.id).sort((x, y) => x - y), [b, c].sort((x, y) => x - y));
  const cp = M.cloneSketch(sk);
  M.setPoint(cp, b, 99, 99);
  assert.equal(M.pointOf(sk, b).x, 10);
  assert.ok(l2 > 0);
});
