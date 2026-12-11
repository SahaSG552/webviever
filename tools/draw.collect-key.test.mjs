// tools/draw.collect-key.test.mjs - identical panels group by processing too:
// mirrored sides with different edge bands must stay separate rows.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectDrawing } from '../src/draw/collect.js';

const q = { x: 0, y: 0, z: 0, w: 1 };
const rect = (w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ],
});

const panel = (uid, name, extra = {}) => ({
  uid, type: 'panel', name, desig: 'D1', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
  panel: { thickness: 16, mat: 'Laminate 16', contour: rect(600, 400), butts: [], holes: [], ...extra },
});

function model(panels) {
  return { article: {}, root: { uid: 1, type: 'root', children: panels } };
}

test('collect: truly identical panels still group with qty', () => {
  const doc = collectDrawing(model([panel(2, 'Side'), panel(3, 'Side')]));
  assert.equal(doc.parts.length, 1);
  assert.equal(doc.parts[0].qty, 2);
});

test('collect: same size but different edge band element stays separate', () => {
  const a = panel(2, 'Side', { butts: [{ elem: 0, cutIndex: -1, mat: 'Edge A', thick: 2, width: 19, len: 600 }] });
  const b = panel(3, 'Side', { butts: [{ elem: 2, cutIndex: -1, mat: 'Edge A', thick: 2, width: 19, len: 600 }] });
  const doc = collectDrawing(model([a, b]));
  assert.equal(doc.parts.length, 2, 'mirrored sides are different parts for the spec');
});

test('collect: different hole pattern stays separate', () => {
  const a = panel(2, 'Side', { holes: [{ x: 50, y: 20, r: 2.5, depth: 10, axis: 2, sign: 1 }] });
  const b = panel(3, 'Side', { holes: [{ x: 550, y: 20, r: 2.5, depth: 10, axis: 2, sign: 1 }] });
  const doc = collectDrawing(model([a, b]));
  assert.equal(doc.parts.length, 2);
});

test('collect: same holes in different order still group', () => {
  const h1 = { x: 50, y: 20, r: 2.5, depth: 10, axis: 2, sign: 1 };
  const h2 = { x: 550, y: 20, r: 2.5, depth: 10, axis: 2, sign: 1 };
  const doc = collectDrawing(model([
    panel(2, 'Side', { holes: [h1, h2] }),
    panel(3, 'Side', { holes: [h2, h1] }),
  ]));
  assert.equal(doc.parts.length, 1);
  assert.equal(doc.parts[0].qty, 2);
});
