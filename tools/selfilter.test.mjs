// tools/selfilter.test.mjs — фильтр выделения (панель «Выделение»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePosSpec, applySelectionFilter, collectFilterValues } from '../src/selfilter.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const rectElems = (w, h) => [line(0, 0, w, 0), line(w, 0, w, h), line(w, h, 0, h), line(0, h, 0, 0)];
const panel = (uid, panel, extra = {}) => ({
  type: 'panel', uid, name: 'Д' + uid, pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1],
  panel: { thickness: 16, tex: 0, contour: { ccw: '1', elems: rectElems(600, 400) }, holes: [], cuts: [], butts: [], ...panel },
  children: [], ...extra,
});
const fastener = (uid, mat) => ({
  type: 'fastener', uid, name: mat, pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1],
  fast: { mat, drill: [] }, children: [],
});

function model() {
  const f1 = fastener(90, 'Конфирмат');
  const p1 = panel(1, { mat: 'Дуб 16', holes: [{ x: 10, y: 10, fast: 90 }], butts: [{ elem: 0, cutIndex: -1, mat: 'Кромка ПВХ', thick: 2, clip: 1 }] });
  const p2 = panel(2, {
    mat: 'Бук 18', thickness: 18, tex: 2,
    contour: { ccw: '1', elems: [...rectElems(500, 500), line(0, 0, 200, 0)] },
    cuts: [{ name: 'Паз', type: 0 }],
    butts: [{ elem: 0, cutIndex: 0, mat: 'Кромка ABS', thick: 1 }],
  });
  const p3 = panel(3, { mat: 'Дуб 16', contour: { ccw: '1', elems: [...rectElems(300, 300), { t: 'list', elems: rectElems(50, 50) }] } });
  return { type: 'model', uid: 100, children: [p1, p2, p3, f1] };
}
const posByUid = new Map([['1', 10], ['2', 12], ['3', 15], ['90', 3]]);

test('parsePosSpec: диапазоны и списки', () => {
  assert.deepEqual([...parsePosSpec('10-15')].sort((a, b) => a - b), [10, 11, 12, 13, 14, 15]);
  assert.deepEqual([...parsePosSpec('10 12 15')].sort((a, b) => a - b), [10, 12, 15]);
  assert.deepEqual([...parsePosSpec('10-12, 20; 5')].sort((a, b) => a - b), [5, 10, 11, 12, 20]);
  assert.equal(parsePosSpec('').size, 0);
  assert.equal(parsePosSpec('мусор').size, 0);
});

test('filter: материал + позиции (AND между группами)', () => {
  const root = model();
  const uids = applySelectionFilter(root, { target: 'panel', materials: new Set(['Дуб 16']), pos: parsePosSpec('10-15') }, { posByUid });
  assert.deepEqual(uids, ['1', '3']);
  const one = applySelectionFilter(root, { target: 'panel', pos: parsePosSpec('12') }, { posByUid });
  assert.deepEqual(one, ['2']);
});

test('filter: признаки — непрямоугольная, вырез, пазы, кромки, фурнитура', () => {
  const root = model();
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', nonRect: true }), ['2'], '5 элементов = не прямоугольная');
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', cutouts: true }), ['2', '3'], 'cutIndex>=0 и list-контур');
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', grooves: new Set(['groove']) }), ['2']);
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', edges: new Set(['Кромка ПВХ']) }), ['1']);
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', edgeClip: true }), ['1']);
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', withFast: true }), ['1']);
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', fastKinds: new Set(['Конфирмат']) }), ['1']);
  assert.deepEqual(applySelectionFilter(root, { target: 'panel', holes: true }), ['1']);
  // комбинация: материал И вырез
  assert.deepEqual(
    applySelectionFilter(root, { target: 'panel', materials: new Set(['Дуб 16']), cutouts: true }),
    ['3']);
});

test('filter: фурнитура по виду', () => {
  const root = model();
  assert.deepEqual(applySelectionFilter(root, { target: 'fastener' }), ['90']);
  assert.deepEqual(applySelectionFilter(root, { target: 'fastener', fastKinds: new Set(['Конфирмат']) }), ['90']);
  assert.deepEqual(applySelectionFilter(root, { target: 'fastener', fastKinds: new Set(['Петля']) }), []);
});

test('collectFilterValues: списки из модели', () => {
  const v = collectFilterValues(model());
  assert.deepEqual(v.materials, ['Бук 18', 'Дуб 16']);
  assert.deepEqual(v.thicknesses, [16, 18]);
  assert.ok(v.edgeMats.includes('Кромка ПВХ') && v.edgeMats.includes('Кромка ABS'));
  assert.ok(v.fastLabels.includes('Конфирмат'));
  assert.ok(v.grooveKinds.includes('groove'));
});
