// tools/geom-uv.test.mjs - planar UV for BREP panels (mm).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planarUv } from '../src/geom/uv.js';

/** Accessor like THREE.BufferAttribute: count + getX/getY/getZ. */
function accessor(xyz) {
  return {
    count: xyz.length / 3,
    getX: (i) => xyz[i * 3], getY: (i) => xyz[i * 3 + 1], getZ: (i) => xyz[i * 3 + 2],
  };
}

test('planarUv: plastic face (normal along Z) maps to (x, y)', () => {
  const uv = planarUv(accessor([0, 0, 16, 600, 0, 16, 600, 400, 16]));
  assert.deepEqual([...uv], [0, 0, 600, 0, 600, 400]);
});

test('planarUv: bottom face (normal -Z) maps to (x, y) as well', () => {
  const uv = planarUv(accessor([0, 0, 0, 0, 400, 0, 600, 0, 0]));
  assert.deepEqual([...uv], [0, 0, 0, 400, 600, 0]);
});

test('planarUv: edge face maps to (x + y, z)', () => {
  const uv = planarUv(accessor([0, 0, 0, 600, 0, 0, 600, 0, 16]));
  assert.deepEqual([...uv], [0, 0, 600, 0, 600, 16]);
});

test('planarUv: tilted face is treated as an edge', () => {
  // normal has a Z share of about 0.5
  const uv = planarUv(accessor([0, 0, 0, 10, 0, 0, 0, 10, 10]));
  assert.deepEqual([...uv], [0, 0, 10, 0, 10, 10]);
});

test('planarUv: degenerate triangle does not produce NaN', () => {
  const uv = planarUv(accessor([1, 2, 3, 1, 2, 3, 1, 2, 3]));
  assert.ok([...uv].every(Number.isFinite));
});
