// tools/furn.line-batch.test.mjs - furniture edge LineSegments merge into one
// LineSegments per material; sources keep visibility semantics on layer 5.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  markFurnitureLinesChanged,
  markFurnitureLinesMoved,
  updateFurnitureLineBatches,
} from '../src/furn/line-batch.js';

function seg(a, b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b], 3));
  return g;
}
function edge(a, b, mat) {
  const o = new THREE.LineSegments(seg(a, b), mat);
  o.userData.furnitureEdge = true;
  return o;
}
function batchOf(root) {
  return root.children.find((c) => c.userData && c.userData.furnitureBatch) || null;
}
function verts(batch) {
  return batch ? batch.children.reduce((n, c) => n + c.geometry.attributes.position.count, 0) : 0;
}

test('line-batch: merges visible sources per material, hides sources, follows transforms', () => {
  const root = new THREE.Group();
  const matA = new THREE.LineBasicMaterial();
  const matB = new THREE.LineBasicMaterial();
  const holder = new THREE.Group();
  root.add(holder);
  const a = edge([0, 0, 0], [1, 0, 0], matA);
  holder.add(a);
  const hiddenAnc = new THREE.Group();
  hiddenAnc.visible = false;
  const b = edge([0, 0, 0], [0, 2, 0], matB);
  hiddenAnc.add(b);
  root.add(hiddenAnc);
  const c = edge([0, 0, 0], [0, 0, 3], matA);
  root.add(c);

  updateFurnitureLineBatches(root);
  let batch = batchOf(root);
  assert.ok(batch);
  assert.equal(batch.children.length, 1);            // matA only: hiddenAnc hides b
  assert.equal(verts(batch), 4);                     // a + c
  assert.equal(a.layers.mask, 1 << 5);
  assert.equal(b.layers.mask, 1 << 5);
  assert.equal(batch.children[0].raycast(), undefined);

  // Move the source holder: only its vertices shift in the shared buffer.
  holder.position.x = 10;
  markFurnitureLinesMoved();
  updateFurnitureLineBatches(root);
  const arr = batch.children[0].geometry.attributes.position.array;
  assert.deepEqual(Array.from(arr.slice(0, 6)), [10, 0, 0, 11, 0, 0]);

  // Reveal the hidden ancestor: batch rebuilds with both materials.
  hiddenAnc.visible = true;
  markFurnitureLinesChanged();
  updateFurnitureLineBatches(root);
  const fresh = batchOf(root);
  assert.notEqual(fresh, batch);
  assert.equal(batch.parent, null);                  // old batch removed
  assert.equal(fresh.children.length, 2);
  assert.equal(verts(fresh), 6);                     // a + b + c
  batch = fresh;

  // Hide the source again via its own visible flag (no generation bump).
  b.visible = false;
  updateFurnitureLineBatches(root);
  const after = batchOf(root);
  assert.equal(after.children.length, 1);
  assert.equal(verts(after), 4);
});
