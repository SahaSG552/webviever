// tools/contour-handles-facez.test.mjs - handle face z is LOCAL to the node object.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { faceZOf } from '../src/contour-handles.js';

test('faceZOf: axis-aligned group returns the panel front (local z = thickness)', () => {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(100, 40, 16));
  mesh.position.set(0, 0, 8);
  g.add(mesh);
  assert.ok(Math.abs(faceZOf(g) - 16) < 1e-9);
});

test('faceZOf: rotated group still returns LOCAL z, not world z', () => {
  const g = new THREE.Group();
  g.rotation.x = Math.PI / 2;   // local Z now points along world -Y
  g.position.set(0, 500, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(100, 40, 16));
  mesh.position.set(0, 0, 8);
  g.add(mesh);
  const local = faceZOf(g);
  assert.ok(Math.abs(local - 16) < 1e-6, `expected local 16, got ${local} (world z would be ~20)`);
});

test('faceZOf: the registered object itself being a mesh also works', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 16));
  mesh.position.z = 8;
  // obj is the mesh itself: its local frame is the geometry frame, so the
  // front face is geometry.boundingBox.max.z (the mesh offset is applied by
  // localToWorld later) - exactly what the old mesh branch returned.
  assert.ok(Math.abs(faceZOf(mesh) - 8) < 1e-9);
});

test('faceZOf: empty object is 0, no crash', () => {
  assert.equal(faceZOf(new THREE.Group()), 0);
  assert.equal(faceZOf(null), 0);
});
