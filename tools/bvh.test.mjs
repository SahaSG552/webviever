import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initMeshBvh, ensureGeometryBvh, ensureObjectBvh } from '../src/bvh.js';

test('bvh: patches Mesh.raycast and builds boundsTree for dense geometry', () => {
  initMeshBvh();
  assert.equal(typeof THREE.BufferGeometry.prototype.computeBoundsTree, 'function');
  assert.equal(typeof THREE.BufferGeometry.prototype.disposeBoundsTree, 'function');

  const simple = new THREE.BoxGeometry(10, 10, 10);
  assert.equal(ensureGeometryBvh(simple, 48), false, 'small box skips BVH build');

  const dense = new THREE.SphereGeometry(20, 16, 12);
  assert.equal(ensureGeometryBvh(dense, 48), true, 'dense sphere builds BVH');
  assert.ok(dense.boundsTree, 'boundsTree attached');
  assert.equal(ensureGeometryBvh(dense, 48), false, 'idempotent when already built');

  const group = new THREE.Group();
  const mesh = new THREE.Mesh(dense, new THREE.MeshBasicMaterial());
  group.add(mesh);
  assert.equal(ensureObjectBvh(group, 48), 0, 'already built');

  const raycaster = new THREE.Raycaster(new THREE.Vector3(0, 0, 100), new THREE.Vector3(0, 0, -1));
  const hits = raycaster.intersectObject(group, true);
  assert.equal(hits.length > 0, true);
  assert.ok(Math.abs(hits[0].point.z - 20) < 0.5);

  dense.disposeBoundsTree();
  simple.dispose();
  dense.dispose();
});
