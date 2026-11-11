import test from 'node:test';
import assert from 'node:assert/strict';
import * as canonical from '../src/geom/contour.js';
import * as legacy from '../src/contour.js';

const names = ['CHAIN_TOL', 'isCcw', 'D2R', 'R2D', 'arcSweepRad', 'arcXmlAngles', 'contourArea', 'near', 'revElem', 'chainElems', 'chainArea'];

test('старый модуль contour.js сохраняет весь публичный API', () => {
  for (const name of names) assert.equal(legacy[name], canonical[name], `${name} должен реэкспортироваться`);
});

test('контур: площади и цепочка замкнутого квадрата', () => {
  const p0 = { x: 0, y: 0 }, p1 = { x: 2, y: 0 }, p2 = { x: 2, y: 1 }, p3 = { x: 0, y: 1 };
  const elems = [
    { t: 'line', p1: p0, p2: p1 },
    { t: 'line', p1: p2, p2: p1 },
    { t: 'line', p1: p2, p2: p3 },
    { t: 'line', p1: p0, p2: p3 },
  ];
  const chains = canonical.chainElems(elems);
  assert.equal(chains.length, 1);
  assert.equal(chains[0].circle, false);
  assert.equal(canonical.chainArea(chains[0].elems), 2);
});
