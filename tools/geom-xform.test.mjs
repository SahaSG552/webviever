import test from 'node:test';
import assert from 'node:assert/strict';
import * as canonical from '../src/geom/xform.js';
import * as legacy from '../src/b3d/xform.js';

const names = ['quatMul', 'quatRot', 'quatConj', 'quatArr'];

test('B3D сохраняет прежний путь экспорта кватернионов', () => {
  for (const name of names) assert.equal(legacy[name], canonical[name], `${name} должен реэкспортироваться`);
});

test('кватернионы: композиция и поворот вектора', () => {
  const qz90 = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  const got = canonical.quatRot(qz90, [1, 0, 0]);
  assert.ok(Math.abs(got[0]) < 1e-12);
  assert.ok(Math.abs(got[1] - 1) < 1e-12);
  assert.ok(Math.abs(got[2]) < 1e-12);
  assert.deepEqual(canonical.quatMul([0, 0, 0, 1], qz90), qz90);
  const conjugate = canonical.quatConj(qz90);
  assert.ok(Math.abs(conjugate[0]) < 1e-12);
  assert.ok(Math.abs(conjugate[1]) < 1e-12);
  assert.ok(Math.abs(conjugate[2] + Math.SQRT1_2) < 1e-12);
  assert.ok(Math.abs(conjugate[3] - Math.SQRT1_2) < 1e-12);
});

test('quatArr поддерживает null и объект кватерниона', () => {
  assert.deepEqual(canonical.quatArr(null), [0, 0, 0, 1]);
  assert.deepEqual(canonical.quatArr({ x: 1, y: 2, z: 3, w: 4 }), [1, 2, 3, 4]);
});
