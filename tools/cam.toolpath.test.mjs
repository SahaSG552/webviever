// tools/cam.toolpath.test.mjs -- toolpaths: offset, contour, drill, pocket (N4).
// ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { elemsToPrims, offsetPrims, toolpathForOperation } from '../src/cam/toolpath.js';

const rectElems = (x0, y0, w, h) => [
  { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0 + w, y: y0 } },
  { t: 'line', p1: { x: x0 + w, y: y0 }, p2: { x: x0 + w, y: y0 + h } },
  { t: 'line', p1: { x: x0 + w, y: y0 + h }, p2: { x: x0, y: y0 + h } },
  { t: 'line', p1: { x: x0, y: y0 + h }, p2: { x: x0, y: y0 } },
];

const arcContour = () => [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
  { t: 'arc', c: { x: 100, y: 40 }, p1: { x: 100, y: 0 }, p2: { x: 100, y: 80 }, r: 40, dir: true },
  { t: 'line', p1: { x: 100, y: 80 }, p2: { x: 0, y: 80 } },
  { t: 'line', p1: { x: 0, y: 80 }, p2: { x: 0, y: 0 } },
];

function boundsOfPrims(prims) {
  const xs = [], ys = [];
  for (const p of prims) {
    if (p.type === 'line') { xs.push(p.a.x, p.b.x); ys.push(p.a.y, p.b.y); }
    else if (p.type === 'arc') {
      xs.push(p.c.x - p.r, p.c.x + p.r); ys.push(p.c.y - p.r, p.c.y + p.r);
    }
  }
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

test('offset rectangle: outward expands by r, inward shrinks by r', () => {
  const prims = elemsToPrims(rectElems(0, 0, 100, 80));
  const out = offsetPrims(prims, -4);
  assert.equal(out.mode, 'arc');
  assert.deepEqual(boundsOfPrims(out.prims), { x0: -4, x1: 104, y0: -4, y1: 84 });
  const inn = offsetPrims(prims, 4);
  assert.deepEqual(boundsOfPrims(inn.prims), { x0: 4, x1: 96, y0: 4, y1: 76 });
});

test('offset arc: radius grows outward and shrinks inward, stays an arc', () => {
  const prims = elemsToPrims(arcContour());
  const out = offsetPrims(prims, -3);
  assert.equal(out.mode, 'arc');
  assert.deepEqual(out.prims.filter((p) => p.type === 'arc').map((p) => p.r), [43]);
  const inn = offsetPrims(prims, 3);
  assert.deepEqual(inn.prims.filter((p) => p.type === 'arc').map((p) => p.r), [37]);
});

test('contour-cut: stepdown passes, lead-in from mid of longest edge, arcs kept', () => {
  const op = { id: 'contour', type: 'contour-cut', side: 'top', depth: 16, elems: rectElems(0, 0, 100, 80) };
  const tp = toolpathForOperation(op, { toolD: 6, stepdown: 5, safeZ: 5 });
  assert.equal(tp.report.offsetMode, 'arc');
  assert.deepEqual(tp.report.passes, [5, 10, 15, 16]);
  // plunge lead-in point is toolD outside the bottom edge midpoint (50, -3)
  assert.deepEqual(tp.report.leadIn, { x: 50, y: -9 });
  assert.equal(tp.moves[0].z, 5);
  assert.equal(tp.moves[1].z, -5);
  assert.deepEqual([tp.moves[2].x, tp.moves[2].y], [50, -3]);
  const zs = new Set(tp.moves.filter((m) => m.mode === 'FEED').map((m) => m.z));
  assert.deepEqual([...zs].sort((a, b) => a - b), [-16, -15, -10, -5]);

  const arcTp = toolpathForOperation(
    { id: 'contour', type: 'contour-cut', side: 'top', depth: 4, elems: arcContour() },
    { toolD: 6, stepdown: 4 },
  );
  const arcMoves = arcTp.moves.filter((m) => m.arc && m.z === -4);
  assert.ok(arcMoves.length >= 1, 'arc move present');
  assert.ok(arcMoves.every((m) => Math.abs(Math.hypot(103 - m.cx, 40 - m.cy) - 43) < 1e-6 || Math.abs(Math.hypot(m.x - m.cx, m.y - m.cy) - 43) < 1e-6));
});

test('drill: blind depth as-is, through gets +0.5 on the sacrificial board', () => {
  const blind = toolpathForOperation(
    { id: 'hole:1', type: 'drill', side: 'top', mode: 2, through: false, x: 30, y: 30, d: 6, depth: 8 },
    { toolD: 6, safeZ: 5 },
  );
  assert.equal(Math.min(...blind.moves.map((m) => m.z)), -8);
  const through = toolpathForOperation(
    { id: 'hole:0', type: 'drill', side: 'bottom', mode: 1, through: true, x: 20, y: 20, d: 6, depth: 16 },
    { toolD: 6, safeZ: 5 },
  );
  assert.equal(Math.min(...through.moves.map((m) => m.z)), -16.5);
  assert.ok(through.moves.every((m) => m.z <= 5));
});

test('pocket: layers shrink step by step, final cleanup is contour minus D/2', () => {
  const op = { id: 'cut:0', type: 'pocket', side: 'top', depth: 6, elems: rectElems(10, 10, 200, 100) };
  const tp = toolpathForOperation(op, { toolD: 6, stepdown: 3, safeZ: 5 });
  assert.equal(tp.report.offsetMode, 'arc');
  assert.deepEqual(tp.report.passes, [3, 6]);
  const layers = tp.report.layers;
  assert.ok(layers.length > 2, `layers: ${layers}`);
  assert.equal(layers[layers.length - 1], 3); // D/2 final profile, cut last
  for (let i = 1; i < layers.length; i++) assert.ok(layers[i] < layers[i - 1], 'layers shrink in cutting order');
  // stepover between neighbour layers is D*0.8
  assert.ok(Math.abs((layers[0] - layers[1]) - 4.8) < 1e-9);
  assert.ok(tp.moves.length > 0);
  assert.ok(tp.moves.filter((m) => m.mode === 'FEED').every((m) => m.z === -3 || m.z === -6));
});

test('pocket too small for the tool collapses honestly instead of looping', () => {
  const op = { id: 'cut:0', type: 'pocket', side: 'top', depth: 3, elems: rectElems(0, 0, 4, 4) };
  const tp = toolpathForOperation(op, { toolD: 6, stepdown: 3 });
  assert.equal(tp.moves.length, 0);
  assert.ok(tp.report.notes.length >= 1);
});
