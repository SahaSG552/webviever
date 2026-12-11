// tools/sketch.persist-rebind.test.mjs - a driving dimension must survive
// save/load: its constraint is re-bound, not duplicated or lost.
// ASCII-only on purpose: no encoding surprises in any editor.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { sketchToJson, sketchFromJson } from '../src/sketch/persist.js';

function sketchWithDrivingDim() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, a, b, { loop: 0 });
  const c = M.addConstraint(sk, { type: 'length', refs: [M.E(l)], value: 100, driving: true });
  sk.dims.push({ p1: a, p2: b, constraint: c, value: 100 });
  return sk;
}

test('persist: object constraint round-trips as a resolvable reference', () => {
  const sk = sketchWithDrivingDim();
  const back = sketchFromJson(sketchToJson(sk));
  const dim = back.dims[0];
  assert.ok(dim, 'dimension survived');
  const resolved = M.dimConstraint(back, dim);
  assert.ok(resolved, 'dimConstraint resolves after load');
  assert.equal(resolved.type, 'length');
  assert.equal(resolved.driving, true);
});

test('persist: legacy JSON with a copied constraint object re-binds by id', () => {
  const sk = sketchWithDrivingDim();
  // legacy shape: JSON.stringify put a full COPY of the constraint into the dim
  const legacy = JSON.stringify({ v: 1, points: sk.points, entities: sk.entities, constraints: sk.constraints, dims: sk.dims, consts: [] });
  const back = sketchFromJson(legacy);
  const resolved = M.dimConstraint(back, back.dims[0]);
  assert.ok(resolved, 'copied constraint re-bound to the real one');
  assert.equal(String(resolved.id), String(sk.constraints[0].id));
});

test('persist: removing an unrelated entity does not erase the driving dimension', () => {
  const sk = sketchWithDrivingDim();
  const stray = M.addPoint(sk, 500, 500);
  const back = sketchFromJson(sketchToJson(sk));
  // remove the stray point's entity-less cleanup path: removeEntity of the line
  // of a second sketch entity must leave the dim alone
  const other = M.addPoint(back, 300, 300);
  const other2 = M.addPoint(back, 400, 300);
  const otherLine = M.addLine(back, other, other2, { loop: 1 });
  M.removeEntity(back, otherLine);
  assert.equal(back.dims.length, 1, 'driving dimension kept');
  assert.ok(M.dimConstraint(back, back.dims[0]), 'still resolves');
  assert.ok(stray != null);
});

test('persist: orphan copied constraint becomes null, dimension itself stays', () => {
  const payload = JSON.stringify({
    v: 1, points: [], entities: [], consts: [],
    constraints: [{ id: 'c9', type: 'length', refs: ['e1'], value: 5, driving: true }],
    dims: [{ p1: 1, p2: 2, constraint: { id: 'missing', type: 'length', refs: ['e9'], value: 1 }, value: 1 }],
  });
  const back = sketchFromJson(payload);
  assert.equal(back.dims.length, 1);
  assert.equal(back.dims[0].constraint, null);
});
