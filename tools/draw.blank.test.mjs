// tools/draw.blank.test.mjs - blank size from edge bands (clip/allow rule).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDims } from '../src/draw/spec.js';
import { panelSize } from '../src/draw/collect.js';

const rect = (w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },      // 0 bottom (horizontal)
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },      // 1 right (vertical)
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },      // 2 top (horizontal)
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },      // 3 left (vertical)
  ],
});
const size = { w: 600, h: 400 };
const butt = (elem, extra = {}) => ({ elem, cutIndex: -1, mat: 'Edge', thick: 2, width: 19, ...extra });

test('blank: no edge bands = finished size', () => {
  assert.deepEqual(blankDims({ contour: rect(600, 400), butts: [] }, size), { blankW: 600, blankH: 400 });
});

test('blank: clip subtracts edge thickness on glued sides', () => {
  const panel = {
    contour: rect(600, 400),
    butts: [butt(0, { clip: 1 }), butt(1, { clip: true }), butt(3, { clip: '1' })],
  };
  // bottom (H), right+left (W): blankH -2, blankW -4
  assert.deepEqual(blankDims(panel, size), { blankW: 596, blankH: 398 });
});

test('blank: allow=1 adds back the edge thickness as allowance', () => {
  const panel = {
    contour: rect(600, 400),
    butts: [butt(0, { clip: 1, allow: 1 }), butt(1, { clip: 1, allow: 1 })],
  };
  assert.deepEqual(blankDims(panel, size), { blankW: 600, blankH: 400 });
});

test('blank: numeric allow > 1 is millimetres', () => {
  const panel = { contour: rect(600, 400), butts: [butt(2, { allow: 3 })] };
  assert.deepEqual(blankDims(panel, size), { blankW: 600, blankH: 403 });
});

test('blank: inner-contour bands (cutIndex >= 0) do not change outer blank', () => {
  const panel = { contour: rect(600, 400), butts: [butt(0, { clip: 1, cutIndex: 0 })] };
  assert.deepEqual(blankDims(panel, size), { blankW: 600, blankH: 400 });
});

test('blank: no clip and no allow = finished size even with bands', () => {
  const panel = { contour: rect(600, 400), butts: [butt(0), butt(1)] };
  assert.deepEqual(blankDims(panel, size), { blankW: 600, blankH: 400 });
});

test('panelSize: первый размер — вдоль текстуры (tex=2 вертикаль: вдоль Y)', () => {
  const panel = (tex) => ({ contour: rect(600, 400), tex });
  assert.deepEqual(panelSize(panel(2)), { w: 400, h: 600, box: panelSize(panel(0)).box }, 'vertical: w = Y extent');
  assert.equal(panelSize(panel(1)).w, 600, 'horizontal: w = X extent');
  assert.equal(panelSize(panel(0)).w, 600, 'no tex: w = X extent');
});
