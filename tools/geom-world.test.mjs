// tools/geom-world.test.mjs — фасады после переноса геометрии в слой L1.
//
// Мировое ядро построений переехало из `src/draft3d/geom.js` в `src/geom/world.js`
// (слой L1: чистая геометрия, без DOM и three.js). Старый путь остался фасадом —
// тест фиксирует, что публичный API не потерян и что обе точки входа дают
// одинаковый результат.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as canonical from '../src/geom/world.js';
import * as facade from '../src/draft3d/geom.js';

test('фасад src/draft3d/geom.js сохраняет весь публичный API src/geom/world.js', () => {
  const names = Object.keys(canonical).filter((n) => n !== 'default');
  assert.ok(names.length > 30, `ожидался полный API мира, получено ${names.length}`);
  for (const name of names) {
    assert.equal(facade[name], canonical[name], `${name} должен реэкспортироваться`);
  }
});

test('фасад и ядро дают одинаковый результат (точка в мире)', () => {
  const p = { x: 1, y: 2, z: 3 };
  const n = { x: 0, y: 0, z: 1 };
  assert.deepEqual(facade.projectOnPlane(p, n), canonical.projectOnPlane(p, n));
  assert.deepEqual(facade.offsetFromFace(p, n, 2), canonical.offsetFromFace(p, n, 2));
  assert.deepEqual(
    facade.quatFromBasis({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, n),
    canonical.quatFromBasis({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, n),
  );
});

test('векторная алгебра ядра доступна и через фасад', () => {
  const a = { x: 1, y: 0, z: 0 }, b = { x: 0, y: 1, z: 0 };
  assert.deepEqual(facade.vcross(a, b), canonical.vcross(a, b));
  assert.equal(facade.vlen(facade.vadd(a, b)), Math.SQRT2);
});
