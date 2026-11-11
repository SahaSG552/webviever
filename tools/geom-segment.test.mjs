import test from 'node:test';
import assert from 'node:assert/strict';
import { distToSeg, distToSegArr, projectOnSeg, projectOnSegArr } from '../src/geom/segment.js';

test('distToSeg: расстояние до проекции на внутреннюю часть отрезка', () => {
  assert.equal(distToSeg({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 }), 1);
});

test('distToSeg: за концом отрезка расстояние считается до ближайшего конца', () => {
  assert.equal(distToSeg({ x: 3, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 }), Math.hypot(1, 1));
});

test('projectOnSeg: вырожденный отрезок проецирует в его единственную точку', () => {
  assert.deepEqual(projectOnSeg({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }), { x: 0, y: 0 });
  assert.equal(distToSeg({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }), 1);
});

test('массивная сигнатура сохраняет формат Solidcraft', () => {
  const p = [1, 1], a = [0, 0], b = [2, 0];
  assert.deepEqual(projectOnSegArr(p, a, b), [1, 0]);
  assert.equal(distToSegArr(p, a, b), 1);
  assert.deepEqual(projectOnSegArr([3, 1], a, b), [2, 0]);
});
