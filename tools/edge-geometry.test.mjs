// tools/edge-geometry.test.mjs — E2: полосы кромок по торцам панели.

import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeRibbon, edgeRibbons, edgeBandZ } from '../src/ops/edge-geometry.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const contour = {
  ccw: true,
  elems: [
    line(0, 0, 100, 0),
    line(100, 0, 100, 50),
    line(100, 50, 0, 50),
    line(0, 50, 0, 0),
    { t: 'arc', c: { x: 50, y: 25 }, p1: { x: 60, y: 25 }, p2: { x: 50, y: 35 }, r: 10, dir: true },
  ],
};

test('E2: прямая кромка — полоса по толщине, 4 вершины / 2 треугольника', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 0, cutIndex: -1, mat: 'E', thick: 1, width: 19 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.ok(r);
  assert.equal(r.key, '0/-1');
  assert.equal(r.length, 100);
  assert.equal(r.positions.length, 2 * 2 * 3, 'две точки × низ/верх');
  assert.deepEqual(r.indices, [0, 1, 2, 1, 3, 2]);
  const zs = [];
  for (let i = 2; i < r.positions.length; i += 3) zs.push(r.positions[i]);
  assert.deepEqual([...new Set(zs)].sort((a, b) => a - b), [0, 16]);
});

test('E2: дуга дробится на хорды ≤ 2 мм', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 4, cutIndex: 0 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.ok(r);
  assert.equal(r.key, '4/0');
  assert.ok(r.positions.length / 6 > 4, 'дуга не из одной хорды');
  assert.ok(r.indices.length % 6 === 0);
});

test('E2: за пределами контура и без толщины — не падает', () => {
  const p = { contour, thickness: 0, butts: [{ elem: 99, cutIndex: -1 }, { elem: 1, cutIndex: -1 }] };
  const rs = edgeRibbons(p);
  assert.equal(rs.length, 1, 'битый elem отброшен');
  assert.deepEqual([rs[0].z0, rs[0].z1], [0, 1], 'толщина 0 → 1 мм');
});

test('E2: отрицательная толщина и свес — полоса в −Z', () => {
  const p = { contour, thickness: -16, butts: [{ elem: 0, cutIndex: -1, over: 2 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.deepEqual([r.z0, r.z1], [-18, 2]);
  assert.deepEqual(edgeBandZ(-10, 0), { z0: -10, z1: 0 });
});
