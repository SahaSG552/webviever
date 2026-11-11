import test from 'node:test';
import assert from 'node:assert/strict';
import * as canonical from '../src/geom/vec3.js';
import * as draft from '../src/draft3d/geom.js';

const names = ['v3', 'vcopy', 'vadd', 'vsub', 'vmul', 'vdot', 'vlen', 'vdist', 'vlerp', 'vcross', 'vnorm'];

test('draft3d re-exported vectors preserve the canonical API', () => {
  for (const name of names) assert.equal(draft[name], canonical[name], `${name} must be re-exported`);
});

test('векторные операции: арифметика и длина', () => {
  const a = canonical.v3(1, 2, 3);
  const b = canonical.v3(-2, 0, 4);
  assert.deepEqual(canonical.vcopy(a), a);
  assert.deepEqual(canonical.vadd(a, b), { x: -1, y: 2, z: 7 });
  assert.deepEqual(canonical.vsub(a, b), { x: 3, y: 2, z: -1 });
  assert.deepEqual(canonical.vmul(a, 2), { x: 2, y: 4, z: 6 });
  assert.equal(canonical.vdot(a, b), 10);
  assert.ok(Math.abs(canonical.vlen(a) - Math.sqrt(14)) < 1e-12);
  assert.ok(Math.abs(canonical.vdist(a, b) - Math.sqrt(14)) < 1e-12);
  assert.deepEqual(canonical.vlerp(a, b, 0.5), { x: -0.5, y: 1, z: 3.5 });
});

test('векторное произведение и нормализация', () => {
  const x = canonical.v3(1, 0, 0);
  const y = canonical.v3(0, 1, 0);
  assert.deepEqual(canonical.vcross(x, y), { x: 0, y: 0, z: 1 });
  const normalized = canonical.vnorm(canonical.v3(0, 3, 4));
  assert.ok(Math.abs(normalized.x) < 1e-12);
  assert.ok(Math.abs(normalized.y - 0.6) < 1e-12);
  assert.ok(Math.abs(normalized.z - 0.8) < 1e-12);
  assert.equal(canonical.vnorm(canonical.v3(0, 0, 0)), null);
});
