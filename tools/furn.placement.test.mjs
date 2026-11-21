// tools/furn.placement.test.mjs — G5: геометрический CheckIntersection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { panelWorldBox, pointBoxDistance, bodyRadius, checkPlacement, conflictNotes } from '../src/furn/placement.js';
import { planScheme } from '../src/furn/plan.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const rect = (w, h) => ({ ccw: true, elems: [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
  { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
  { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
  { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
] });
const panel = (id, p, q, w, h, th = 16) => ({ id, name: id, frame: { p, q }, contour: rect(w, h), thickness: th });

test('AABB панели: контур+толщина в мировых координатах', () => {
  const b = panelWorldBox(panel('A', { x: 10, y: 20, z: 0 }, IDENT, 100, 50, 16));
  assert.deepEqual(b.min, { x: 10, y: 20, z: 0 });
  assert.deepEqual(b.max, { x: 110, y: 70, z: 16 });
  assert.equal(pointBoxDistance({ x: 60, y: 40, z: 8 }, b), 0);
  assert.equal(pointBoxDistance({ x: 120, y: 40, z: 8 }, b), 10);
});

test('CheckIntersection: точка в соседней детали — конфликт, в своей — нет', () => {
  const A = panel('A', { x: 0, y: 0, z: 0 }, IDENT, 200, 200);
  const B = panel('B', { x: 200, y: 0, z: 0 }, { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, 200, 200);
  const shelf = panel('S', { x: 50, y: 50, z: 100 }, IDENT, 50, 50);
  const joint = { panels: ['A', 'B'] };
  const bad = checkPlacement([{ t: 0, point: { x: 70, y: 70, z: 105 } }], joint, [A, B, shelf], { radius: 3 });
  assert.equal(bad.ok, false);
  assert.equal(bad.conflicts[0].kind, 'panel');
  assert.equal(bad.conflicts[0].uid, 'S');
  assert.match(conflictNotes(bad.conflicts)[0], /пересекает деталь/);
  const good = checkPlacement([{ t: 0, point: { x: 300, y: 300, z: 105 } }], joint, [A, B, shelf], { radius: 3 });
  assert.equal(good.ok, true);
  assert.equal(good.accepted.length, 1);
});

test('CheckIntersection: дубли точек и уже стоящий крепёж', () => {
  const A = panel('A', { x: 0, y: 0, z: 0 }, IDENT, 200, 200);
  const B = panel('B', { x: 200, y: 0, z: 0 }, { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, 200, 200);
  const p = { x: 300, y: 300, z: 10 };
  const dup = checkPlacement([{ point: p }, { point: { ...p } }], { panels: ['A', 'B'] }, [A, B], { minGap: 1 });
  assert.equal(dup.ok, false);
  assert.equal(dup.conflicts[0].kind, 'duplicate');
  const ex = checkPlacement([{ point: p }], { panels: ['A', 'B'] }, [A, B], { minGap: 1, existing: [{ uid: 77, point: { ...p } }] });
  assert.equal(ex.conflicts[0].kind, 'existing');
  assert.equal(ex.conflicts[0].uid, 77);
});

test('радиус тела и признак CheckIntersection в плане схемы', () => {
  assert.equal(bodyRadius({ drilling: { panel1: [{ d: 6 }], panel2: [{ d: 10 }] } }), 5);
  assert.equal(bodyRadius({}), 6);
  const plan = planScheme({ name: 'X', checkIntersection: true, params: {}, table: [], furniture: [] }, { length: 200, width: 50, thick1: 16, thick2: 16 });
  assert.equal(plan.intersectionRequired, true);
});
