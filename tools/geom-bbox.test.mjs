import test from 'node:test';
import assert from 'node:assert/strict';
import { bboxOfPoints, panelContourBBox } from '../src/geom/bbox.js';

test('bboxOfPoints пропускает точки с нечисловыми координатами', () => {
  assert.deepEqual(bboxOfPoints([
    { x: 0, y: 0 },
    { x: Infinity, y: 1 },
    { x: 1, y: Infinity },
    null,
    { x: -2, y: 3 },
  ]), { x0: -2, y0: 0, x1: 0, y1: 3 });
});

test('panelContourBBox для пустого контура возвращает дефолтный вид 400×200', () => {
  assert.deepEqual(panelContourBBox({ elems: [] }), { cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200 });
});

test('panelContourBBox учитывает дуговые точки и полный радиус окружности', () => {
  const box = panelContourBBox({ elems: [
    { t: 'arc', p1: { x: 2, y: 3 }, p2: { x: 4, y: 5 }, c: { x: 3, y: 8 } },
    { t: 'circle', c: { x: 10, y: 10 }, r: 2 },
  ] });
  assert.deepEqual(box, { cx: 7, cy: 7.5, x0: 2, y0: 3, x1: 12, y1: 12 });
});
