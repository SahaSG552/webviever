import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon as canonical } from '../src/geom/poly.js';
import { pointInPolygon as b3dPointInPolygon } from '../src/b3d/xform.js';
import { pointInPolygon as drawingPointInPolygon } from '../src/draw/groove.js';

const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
const samples = [
  { point: { x: 1, y: 1 }, inside: true },
  { point: { x: 3, y: 1 }, inside: false },
  { point: { x: 1, y: 0 }, inside: true },
  { point: { x: 0, y: 0 }, inside: true },
];

test('pointInPolygon реализации B3D, чертежа и ядра совпадают на обычных/граничных точках', () => {
  for (const { point, inside } of samples) {
    assert.equal(canonical(square, point.x, point.y), inside);
    assert.equal(b3dPointInPolygon(square, point.x, point.y), inside);
    assert.equal(drawingPointInPolygon(point, square), inside);
  }
});

test('B3D и ядро явно возвращают false для контуров короче трёх точек', () => {
  for (const pts of [[], [{ x: 0, y: 0 }], [{ x: 0, y: 0 }, { x: 1, y: 0 }]]) {
    assert.equal(canonical(pts, 0, 0), false);
    assert.equal(b3dPointInPolygon(pts, 0, 0), false);
  }
});
