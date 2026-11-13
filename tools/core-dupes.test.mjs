// tools/core-dupes.test.mjs — characterisation-тесты дублей ядра (задача 15 П0).
//
// В ядре намеренно остались НЕСКОЛЬКО обёрток одного и того же расчёта:
// габарита контура. Политики у них РАЗНЫЕ, и это зафиксировано здесь, чтобы
// «уборка дублей» не сломала поведение молча: свёртка обёрток — отдельная задача.
//
//   ops/edit.js  contourBBox(contour)  → {cx,cy,x0,y0,x1,y1}; пусто → 400×200
//   geom/bbox.js panelContourBBox(c)  → то же (канон панели)
//   geom/world.js contourBBox(elems)  → {x0,y0,x1,y1}; пусто → null
//   b3d/elastic-model.js contourBBox  → {x0,y0,x1,y1}; пусто → 0×0
//
// Плюс: геометрия контура (contourPolygon/distToPolygon/linePolygon) переехала
// в L1 (src/geom/xform.js) — старый путь src/b3d/xform.js остался редиректом.

import test from 'node:test';
import assert from 'node:assert/strict';

import { contourBBox as editBBox } from '../src/ops/edit.js';
import { panelContourBBox } from '../src/geom/bbox.js';
import { contourBBox as worldBBox } from '../src/geom/world.js';
import { contourBBox as elasticBBox } from '../src/b3d/elastic-model.js';
import { contourPolygon, distToPolygon, linePolygon } from '../src/geom/xform.js';
import * as legacyXform from '../src/b3d/xform.js';
const square = {
  elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 10, y: 5 } },
    { t: 'line', p1: { x: 10, y: 5 }, p2: { x: 0, y: 5 } },
    { t: 'line', p1: { x: 0, y: 5 }, p2: { x: 0, y: 0 } },
  ],
};

test('габарит контура: редактор и ядро панели совпадают (с центром и дефолтом 400×200)', () => {
  assert.deepEqual(editBBox(square), { cx: 5, cy: 2.5, x0: 0, y0: 0, x1: 10, y1: 5 });
  assert.deepEqual(editBBox(square), panelContourBBox(square));
  assert.deepEqual(editBBox({ elems: [] }), { cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200 });
  assert.deepEqual(panelContourBBox({ elems: [] }), { cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200 });
});

test('габарит контура: мировое ядро без центра, пустой контур → null', () => {
  assert.deepEqual(worldBBox(square.elems), { x0: 0, y0: 0, x1: 10, y1: 5 });
  assert.equal(worldBBox([]), null);
});

test('габарит контура: упругая модель без центра, пустой контур → 0×0', () => {
  assert.deepEqual(elasticBBox(square), { x0: 0, y0: 0, x1: 10, y1: 5 });
  assert.deepEqual(elasticBBox({ elems: [] }), { x0: 0, y0: 0, x1: 0, y1: 0 });
});

test('фасад src/b3d/xform.js отдаёт ту же геометрию, что ядро L1', () => {
  assert.equal(legacyXform.contourPolygon, contourPolygon);
  assert.equal(legacyXform.distToPolygon, distToPolygon);
  assert.equal(legacyXform.linePolygon, linePolygon);
});

test('геометрия контура: расстояние до границы и пересечения прямой', () => {
  const poly = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }];
  assert.equal(distToPolygon(poly, 5, 2), 2, 'внутри — расстояние до ближайшей кромки');
  assert.equal(distToPolygon(poly, -3, 2), 3, 'снаружи — до кромки');
  assert.equal(distToPolygon([], 0, 0), Infinity, 'пустой полигон — бесконечность');
  const hits = linePolygon(poly, 5, -5, 0, 1);
  assert.equal(hits.length, 2, 'ось пересекает контур дважды — вход и выход');
  assert.equal(hits[0].y, 0, 'первая точка — нижняя кромка (вход в материал)');
  assert.equal(hits[1].y, 5, 'вторая — верхняя кромка (выход)');
  assert.ok(hits[0].t < hits[1].t, 'точки отсортированы по параметру оси');
});
