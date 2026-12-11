// tools/b3d.elastic-butts.test.mjs - elastic resize must keep edge bands and
// fastener-owned holes consistent with the new contour.
// ASCII-only on purpose: no encoding surprises in any editor.

import test from 'node:test';
import assert from 'node:assert/strict';
import { planElasticResizeModel, applyElasticPlanModel, contourBBox } from '../src/b3d/elastic-model.js';

const q0 = { x: 0, y: 0, z: 0, w: 1 };
const node = (o) => ({ type: 'object', name: '', pos: { x: 0, y: 0, z: 0 }, quat: q0, children: [], ...o });
const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
    { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
    { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
    { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } },
  ],
});

function model() {
  const panel = node({
    type: 'panel', uid: 12, name: 'Crossing', pos: { x: 50, y: 0, z: 0 },
    panel: {
      thickness: 16,
      contour: rect(0, 0, 100, 40),
      butts: [{ mat: 'Edge 2mm', sign: 'Edge 2mm', thick: 2, width: 19, elem: 0, len: 100, cutIndex: -1 }],
      holes: [
        { x: 25, y: 20, r: 2.5, depth: 10, fast: null },   // free hole before the plane: stays
        { x: 75, y: 20, r: 2.5, depth: 10, fast: null },   // free hole behind the plane: rides the contour
        { x: 75, y: 20, r: 2.5, depth: 10, fast: 77 },     // owned by a fastener: stays with its owner
      ],
    },
  });
  return node({
    type: 'model', uid: 1,
    children: [node({ type: 'block', uid: 10, name: 'Block', elastic: { planes: [{ axis: 0, pos: 100 }] }, children: [panel] })],
  });
}

test('elastic resize: edge band length follows the stretched contour', () => {
  const root = model();
  const plan = planElasticResizeModel(root, { blockUid: 10, axis: 0, delta: 100, autoPlanes: 'target' });
  assert.ok(plan, 'no plan');
  applyElasticPlanModel(root, plan);
  const panel = root.children[0].children[0].panel;
  const bb = contourBBox(panel.contour);
  const width = bb.x1 - bb.x0;
  assert.ok(width > 100, 'contour was stretched');
  assert.equal(panel.butts.length, 1, 'edge band survived');
  assert.equal(panel.butts[0].elem, 0, 'edge band still on the same element');
  assert.ok(Math.abs(panel.butts[0].len - width) < 0.5,
    `edge length ${panel.butts[0].len} must match the new edge ${width}`);
});

test('elastic resize: holes owned by a fastener do not drift away from it', () => {
  const root = model();
  const plan = planElasticResizeModel(root, { blockUid: 10, axis: 0, delta: 100, autoPlanes: 'target' });
  applyElasticPlanModel(root, plan);
  const holes = root.children[0].children[0].panel.holes;
  assert.equal(holes[0].x, 25, 'free hole before the plane stays');
  assert.equal(holes[1].x, 175, 'free hole behind the plane rode the contour (+100)');
  assert.equal(holes[2].x, 75, 'fastener-owned hole stayed with its owner');
});
