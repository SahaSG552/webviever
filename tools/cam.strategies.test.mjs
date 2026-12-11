// tools/cam.strategies.test.mjs -- CAM strategies + auto-selection (N4+).
// ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { camOperationsForPanel } from '../src/cam/operations.js';
import { toolpathForOperation } from '../src/cam/toolpath.js';
import { featuresOfElems } from '../src/cam/strategies.js';

const rect = (x0, y0, w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0 + w, y: y0 } },
    { t: 'line', p1: { x: x0 + w, y: y0 }, p2: { x: x0 + w, y: y0 + h } },
    { t: 'line', p1: { x: x0 + w, y: y0 + h }, p2: { x: x0, y: y0 + h } },
    { t: 'line', p1: { x: x0, y: y0 + h }, p2: { x: x0, y: y0 } },
  ],
});

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

test('deep pocket auto-selects ramp entry, shallow plunge', () => {
  const panel = {
    thickness: 16,
    contour: rect(0, 0, 300, 200),
    holes: [],
    cuts: [
      { type: '2', front: 1, thick: 12, prof: rect(10, 10, 200, 100) }, // deep: 12 > toolD 6
      { type: '2', front: 1, thick: 3, prof: rect(10, 120, 100, 60) }, // shallow
    ],
  };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  const deep = r.operations.find((o) => o.source.index === 0);
  const shallow = r.operations.find((o) => o.source.index === 1);
  assert.equal(deep.strategy, 'ramp');
  assert.match(deep.strategyReason, /ramp/);
  assert.equal(shallow.strategy, 'plunge');

  const tp = toolpathForOperation(deep, { toolD: 6, stepdown: 6, safeZ: 5 });
  assert.equal(tp.report.entry, 'ramp');
  const intermediate = tp.moves.filter((m) => m.mode === 'FEED' && m.z < 0 && m.z > -6);
  assert.ok(intermediate.length > 0, 'ramp produces intermediate-Z feed moves');
});

test('traj groove becomes slot operation with offset passes, not skipped', () => {
  const panel = {
    thickness: 16,
    contour: rect(0, 0, 300, 200),
    holes: [],
    cuts: [
      { type: '0', ptype: '1', front: 1, thick: 0, w: 12, d: 6, traj: { ccw: true, elems: [line(0, 50, 200, 50)] }, prof: rect(0, 0, 12, 6) },
    ],
  };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  assert.equal(r.skipped.filter((s) => s.kind === 'cut').length, 0);
  const slot = r.operations.find((o) => o.type === 'slot');
  assert.ok(slot, 'slot op built');
  assert.equal(slot.strategy, 'slot');
  assert.equal(slot.width, 12);
  assert.equal(slot.depth, 6);
  assert.equal(slot.x0, 0);
  assert.equal(slot.x1, 12);

  const tp = toolpathForOperation(slot, { toolD: 6, stepdown: 6, safeZ: 5 });
  // centres from x0+D/2 step D*0.8, last clamped to x1-D/2: [3, 7.8, 9]
  assert.deepEqual(tp.report.offsets, [3, 7.8, 9]);
  const ys = new Set(tp.moves.filter((m) => m.mode === 'FEED').map((m) => Math.round(m.y * 1000) / 1000));
  assert.ok(ys.has(53) && ys.has(59), `offset passes at y 53 and 59, got ${[...ys]}`);
});

test('chamfer profile groove is chamfer strategy with v-bit, custom profile is skipped honestly', () => {
  const tri = {
    ccw: true,
    elems: [line(0, 0, 0, 14), line(0, 14, 14, 0), line(14, 0, 0, 0)],
  };
  const panel = {
    thickness: 19,
    contour: rect(0, 0, 300, 200),
    holes: [],
    cuts: [
      { type: '0', ptype: '5', front: 1, thick: 0, w: 0, d: 0, ang: 45, traj: { ccw: true, elems: [line(0, 50, 200, 50)] }, prof: tri },
      { type: '0', ptype: '1', front: 1, thick: 0, w: 5, d: 5, traj: { ccw: true, elems: [line(0, 100, 100, 100)] }, prof: { ccw: true, elems: [line(0, 0, 5, 0), line(5, 0, 4, 5), line(4, 5, 2, 6), line(2, 6, 0, 5), line(0, 5, 0, 0)] } },
    ],
  };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  const cham = r.operations.find((o) => o.source.index === 0);
  assert.equal(cham.type, 'slot');
  assert.equal(cham.strategy, 'chamfer');
  assert.equal(cham.toolKind, 'v-bit');
  assert.equal(cham.depth, 14);
  assert.ok(r.skipped.some((s) => s.index === 1 && /custom-profile/.test(s.reason)), 'custom profile skipped with reason, not silently straightened');
});

test('long contour auto-places tabs lifted on the last pass only', () => {
  const panel = { thickness: 16, contour: rect(0, 0, 800, 400), holes: [], cuts: [] };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  const contour = r.operations[0];
  assert.equal(contour.strategyParams.tabs, true);
  assert.equal(contour.features.closed, true);
  assert.ok(contour.features.perimeter > 2000);

  const tp = toolpathForOperation(contour, { toolD: 6, stepdown: 8, safeZ: 5 });
  assert.ok(tp.report.tabs.length >= 4, `tabs placed: ${tp.report.tabs.length}`);
  // tabHeight = 75% of 16 = 12 remaining -> tool at z=-4 inside tab windows
  const tabMoves = tp.moves.filter((m) => m.mode === 'FEED' && m.z === -4);
  assert.ok(tabMoves.length > 0, 'tab lift moves present');
  const fullFirst = tp.moves.filter((m) => m.z === -8);
  assert.ok(fullFirst.length > 0, 'non-last pass at full stepdown depth without tabs');
});

test('shallow hole is direct, deep hole is peck', () => {
  const panel = {
    thickness: 40,
    contour: rect(0, 0, 200, 200),
    holes: [
      { x: 20, y: 20, d: 6, depth: 8, dz: -1, z: 40 },
      { x: 60, y: 60, d: 6, depth: 25, dz: -1, z: 40 },
    ],
    cuts: [],
  };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  const shallow = r.operations.find((o) => o.id === 'hole:0');
  const deep = r.operations.find((o) => o.id === 'hole:1');
  assert.equal(shallow.strategy, 'direct');
  assert.equal(deep.strategy, 'peck');
  assert.match(deep.strategyReason, /peck/);

  const tpDirect = toolpathForOperation(shallow, { toolD: 6, safeZ: 5 });
  assert.equal(tpDirect.moves.filter((m) => m.feed === 800).length, 1);

  const tpPeck = toolpathForOperation(deep, { toolD: 6, safeZ: 5 });
  assert.equal(tpPeck.report.peck, true);
  const plunges = tpPeck.moves.filter((m) => m.mode === 'FEED').map((m) => m.z);
  assert.deepEqual(plunges, [-12, -24, -25]);
  // full retracts between pecks
  assert.ok(tpPeck.moves.filter((m) => m.mode === 'RAPID' && m.z === 5).length >= 3);
});

test('inner radius smaller than tool radius warns, does not auto-fix', () => {
  // L-shape contour (CCW) with concave R2 fillet at the inner corner
  const elems = [
    line(0, 0, 100, 0),
    line(100, 0, 100, 40),
    line(100, 40, 42, 40),
    { t: 'arc', c: { x: 42, y: 42 }, p1: { x: 42, y: 40 }, p2: { x: 40, y: 42 }, r: 2, dir: false },
    line(40, 42, 40, 80),
    line(40, 80, 0, 80),
    line(0, 80, 0, 0),
  ];
  const f = featuresOfElems(elems, { ccw: true });
  assert.equal(f.closed, true);
  assert.equal(f.minInnerR, 2);
  assert.equal(f.hasArcs, true);

  const panel = { thickness: 16, contour: { ccw: true, elems }, holes: [], cuts: [] };
  const r = camOperationsForPanel(panel, { toolD: 6 });
  const contour = r.operations[0];
  assert.equal(contour.features.minInnerR, 2);
  assert.ok((contour.warnings || []).some((w) => /inner-radius<tool-r/.test(w)), 'warning recorded on operation');

  const small = camOperationsForPanel(panel, { toolD: 3 });
  assert.ok(!(small.operations[0].warnings || []).some((w) => /inner-radius/.test(w)), 'no warning when tool fits R2');
});

test('lead-in auto by longest edge: line / arc / none', () => {
  const mk = (w, h) => camOperationsForPanel({ thickness: 16, contour: rect(0, 0, w, h), holes: [], cuts: [] }, { toolD: 6 }).operations[0];
  assert.equal(mk(200, 100).strategyParams.leadIn, 'line');
  assert.equal(mk(30, 20).strategyParams.leadIn, 'arc');
  assert.equal(mk(10, 10).strategyParams.leadIn, 'none');
});

test('explicit strategy override wins over auto (peck off, entry forced)', () => {
  const panel = {
    thickness: 40,
    contour: rect(0, 0, 200, 200),
    holes: [{ x: 60, y: 60, d: 6, depth: 25, dz: -1, z: 40 }],
    cuts: [{ type: '2', front: 1, thick: 12, prof: rect(10, 10, 100, 60) }],
  };
  const ops = camOperationsForPanel(panel, { toolD: 6 }).operations;
  const hole = ops.find((o) => o.type === 'drill');
  const tpDirect = toolpathForOperation(hole, { toolD: 6, safeZ: 5, strategyOverrides: { [hole.id]: { strategy: 'direct' } } });
  assert.equal(tpDirect.strategy, 'direct');
  assert.equal(tpDirect.moves.filter((m) => m.mode === 'FEED').length, 1);

  const pocket = ops.find((o) => o.type === 'pocket');
  const tpPlunge = toolpathForOperation(pocket, { toolD: 6, stepdown: 12, strategyOverrides: { [pocket.id]: { entry: 'plunge' } } });
  assert.equal(tpPlunge.report.entry, 'plunge');
});

test('overshoot needs sacrificial sheet in tool model, finish pass repeats final depth', () => {
  const panel = { thickness: 16, contour: rect(0, 0, 200, 100), holes: [], cuts: [] };
  const contour = camOperationsForPanel(panel, { toolD: 6 }).operations[0];
  const ov = { [contour.id]: { overshootPct: 5, finishPass: true } };

  const noSac = toolpathForOperation(contour, { toolD: 6, stepdown: 16, safeZ: 5, strategyOverrides: ov });
  assert.equal(noSac.report.overshootApplied, false);
  assert.ok(noSac.report.notes.some((n) => /overshoot/.test(n)));

  const sac = toolpathForOperation(contour, { toolD: 6, stepdown: 16, safeZ: 5, sacrificialSheet: true, strategyOverrides: ov });
  assert.equal(sac.report.overshootApplied, true);
  assert.equal(sac.report.finishPass, true);
  const atFull = sac.moves.filter((m) => m.mode === 'FEED' && m.z === -16);
  assert.ok(atFull.length > 10, 'finish pass repeats contour at full depth');
});
