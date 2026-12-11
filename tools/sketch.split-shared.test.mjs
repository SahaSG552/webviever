// tools/sketch.split-shared.test.mjs - split must not delete a point that is
// still used by a neighbouring element (shared contour node).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { splitBetween } from '../src/sketch/split.js';

test('split: trimming the tail keeps a point shared with a neighbour', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0), c = M.addPoint(sk, 100, 50);
  const id = M.addLine(sk, a, b, { loop: 0 });
  const nbId = M.addLine(sk, b, c, { loop: 0 });   // neighbour shares point b
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: 60, y: 0 }, { x: 500, y: 0 });
  assert.ok(r.ok, r.error || '');
  assert.ok(M.pointOf(sk, b), 'shared tail point survives');
  const nb = M.entityOf(sk, nbId);
  const s = M.pointOf(sk, nb.p1), t = M.pointOf(sk, nb.p2);
  assert.ok(s && t, 'neighbour still resolves both of its points');
  assert.deepEqual([s.x, s.y, t.x, t.y], [100, 0, 100, 50]);
});

test('split: trimming the head keeps a point shared with a neighbour', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0), c = M.addPoint(sk, 0, 50);
  const id = M.addLine(sk, a, b, { loop: 0 });
  const nbId = M.addLine(sk, c, a, { loop: 0 });   // neighbour shares point a
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: -500, y: 0 }, { x: 40, y: 0 });
  assert.ok(r.ok, r.error || '');
  assert.ok(M.pointOf(sk, a), 'shared head point survives');
  const nb = M.entityOf(sk, nbId);
  assert.ok(M.pointOf(sk, nb.p1) && M.pointOf(sk, nb.p2), 'neighbour still resolves both points');
});

test('split: a loose end (not shared) is still removed', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b, { loop: 0 });
  const e = M.entityOf(sk, id);
  const r = splitBetween(sk, e, { x: 60, y: 0 }, { x: 500, y: 0 });
  assert.ok(r.ok, r.error || '');
  assert.equal(M.pointOf(sk, b), undefined, 'unused tail point is dropped');
});
