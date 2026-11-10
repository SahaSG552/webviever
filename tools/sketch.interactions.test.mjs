import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { trimEntity, extendEntity, intersectEntities } from '../src/sketch/interactions.js';

const P = (sk, id) => M.pointOf(sk, id);
const lines = sk => sk.entities.filter(e => e.type === 'line');

test('trim line between two crossings leaves two pieces', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const line = M.addLine(sk, a, b);
  const c = M.addPoint(sk, 40, -10), d = M.addPoint(sk, 40, 10);
  M.addLine(sk, c, d);
  const e = M.addPoint(sk, 60, -10), f = M.addPoint(sk, 60, 10);
  M.addLine(sk, e, f);

  const out = trimEntity(sk, line, { x: 50, y: 0 });
  assert.ok(out);
  assert.equal(lines(out).length, 4);
  const horiz = lines(out).filter(l => Math.abs(P(out, l.p1).y) < 1e-9 && Math.abs(P(out, l.p2).y) < 1e-9);
  assert.equal(horiz.length, 2);
  const total = horiz.reduce((s, l) => s + Math.hypot(P(out, l.p2).x - P(out, l.p1).x, P(out, l.p2).y - P(out, l.p1).y), 0);
  assert.ok(Math.abs(total - 80) < 1e-6);
});

test('trim line at one crossing cuts the near end', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const line = M.addLine(sk, a, b);
  const c = M.addPoint(sk, 70, -10), d = M.addPoint(sk, 70, 10);
  M.addLine(sk, c, d);
  const out = trimEntity(sk, line, { x: 90, y: 0 });
  assert.ok(out);
  const horiz = lines(out).filter(l => Math.abs(P(out, l.p1).y) < 1e-9 && Math.abs(P(out, l.p2).y) < 1e-9);
  assert.equal(horiz.length, 1);
  const l = horiz[0];
  assert.ok(Math.abs(Math.hypot(P(out, l.p2).x - P(out, l.p1).x, 0) - 70) < 1e-6);
});

test('trim circle becomes an arc', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const cir = M.addCircle(sk, c, 10);
  const a = M.addPoint(sk, -20, 0), b = M.addPoint(sk, 20, 0);
  M.addLine(sk, a, b);
  const out = trimEntity(sk, cir, { x: 0, y: 10 });
  assert.ok(out);
  const arcs = out.entities.filter(e => e.type === 'arc');
  assert.equal(arcs.length, 1);
  const ang = M.arcAngles(out, arcs[0]);
  assert.ok(Math.abs(Math.abs(ang.a2 - ang.a1) - Math.PI) < 1e-6);
});

test('extend line reaches the target', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 50, 0);
  const line = M.addLine(sk, a, b);
  const c = M.addPoint(sk, 100, -10), d = M.addPoint(sk, 100, 10);
  const wall = M.addLine(sk, c, d);
  const out = extendEntity(sk, line, 1, wall);
  assert.ok(out);
  const l = out.entities.find(e => e.id === line);
  assert.ok(Math.abs(P(out, l.p2).x - 100) < 1e-6);
  assert.ok(Math.abs(P(sk, b).x - 50) < 1e-9);
});

test('intersections of crossing lines', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 10);
  const l1 = M.addLine(sk, a, b);
  const c = M.addPoint(sk, 0, 10), d = M.addPoint(sk, 10, 0);
  const l2 = M.addLine(sk, c, d);
  const pts = intersectEntities(sk, l1, l2);
  assert.equal(pts.length, 1);
  assert.ok(Math.abs(pts[0].x - 5) < 1e-9 && Math.abs(pts[0].y - 5) < 1e-9);
});
