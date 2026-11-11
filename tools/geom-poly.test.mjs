import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon } from '../src/geom/poly.js';

test('pointInPolygon: контур короче трёх вершин — снаружи', () => {
  assert.equal(pointInPolygon(null, 0, 0), false);
  assert.equal(pointInPolygon([], 0, 0), false);
  assert.equal(pointInPolygon([{ x: 0, y: 0 }], 0, 0), false);
  assert.equal(pointInPolygon([{ x: 0, y: 0 }, { x: 1, y: 0 }], 0, 0), false);
});

test('pointInPolygon: точка внутри и снаружи треугольника', () => {
  const triangle = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 2 }];
  assert.equal(pointInPolygon(triangle, 1, 0.5), true);
  assert.equal(pointInPolygon(triangle, 1, 1.5), true);
  assert.equal(pointInPolygon(triangle, 1, 3), false);
});

test('pointInPolygon: сохраняет семантику на границе и вырожденных вершинах', () => {
  const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
  assert.equal(pointInPolygon(square, 1, 0), true);
  assert.equal(pointInPolygon(square, 0, 1), true);
  assert.equal(pointInPolygon(square, 0, 0), true);

  const repeated = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
  assert.equal(pointInPolygon(repeated, 1, 1), true);
  assert.equal(pointInPolygon(repeated, 3, 1), false);
});
