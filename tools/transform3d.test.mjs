// tools/transform3d.test.mjs — выравнивание/распределение/массив/зеркало 3D.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectionBBox, alignDeltas, distributeDeltas, arrayOffsets,
  mirrorCoord, mirrorPlaneCoord,
} from '../src/transform3d.js';

const box = (x0, y0, z0, x1, y1, z1) => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const items = () => ([
  { uid: 'a', box: box(0, 0, 0, 100, 50, 16) },
  { uid: 'b', box: box(300, 20, 0, 450, 70, 16) },
  { uid: 'c', box: box(600, -10, 5, 700, 40, 21) },
]);

test('selectionBBox: общий габарит', () => {
  const bb = selectionBBox(items());
  assert.deepEqual(bb.min, [0, -10, 0]);
  assert.deepEqual(bb.max, [700, 70, 21]);
  assert.equal(selectionBBox([]), null);
});

test('alignDeltas: min/center/max по Y', () => {
  const min = alignDeltas(items(), 'y', 'min');
  assert.equal(min.get('a')[1], -10);
  assert.equal(min.get('b')[1], -30);
  assert.equal(min.get('c')[1], 0);
  const ctr = alignDeltas(items(), 1, 'center');
  // общий центр Y = (−10+70)/2 = 30; у a центр 25 → +5
  assert.equal(ctr.get('a')[1], 5);
  const max = alignDeltas(items(), 'Y', 'max');
  assert.equal(max.get('b')[1], 0);
  assert.equal(max.get('a')[1], 20);
  // перпендикулярные компоненты не трогаем
  assert.equal(ctr.get('a')[0], 0);
  assert.equal(ctr.get('a')[2], 0);
});

test('distributeDeltas: равные промежутки X, крайние неподвижны', () => {
  const r = distributeDeltas(items(), 'x');
  assert.ok(r.ok);
  // зазоры: 0..100 | 300..450 | 600..700 → общий 700, Σширин 350, gap=175
  assert.equal(r.deltas.get('a')[0], 0);
  assert.equal(r.deltas.get('b')[0], -25);        // 275 − 300
  assert.equal(r.deltas.get('c')[0], 0);
  assert.equal(distributeDeltas(items().slice(0, 2), 'x').ok, false, 'нужно ≥3');
});

test('distributeDeltas: перекрытие по оси — ошибка', () => {
  const bad = [
    { uid: 'a', box: box(0, 0, 0, 500, 10, 10) },
    { uid: 'b', box: box(100, 0, 0, 600, 10, 10) },
    { uid: 'c', box: box(200, 0, 0, 700, 10, 10) },
  ];
  const r = distributeDeltas(bad, 'x');
  assert.equal(r.ok, false);
  assert.match(r.error, /перекрываются/);
});

test('arrayOffsets: копии со 2-й по count, шаг кратен', () => {
  assert.deepEqual(arrayOffsets(3, 'x', 200), [[200, 0, 0], [400, 0, 0]]);
  assert.deepEqual(arrayOffsets(1, 'x', 200), []);
  assert.deepEqual(arrayOffsets(2, 2, -50), [[0, 0, -50]]);
});

test('mirrorCoord/mirrorPlaneCoord: отражение по оси', () => {
  assert.deepEqual(mirrorCoord([10, 5, 7], 'x', 100), [190, 5, 7]);
  assert.equal(mirrorPlaneCoord(items(), 'z'), (0 + 21) / 2);
});
