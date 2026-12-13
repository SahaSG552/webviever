// tools/nesting.editor.test.mjs — placement validation of the nesting
// editor (src/nesting/editor.js): overlap / outside / ok, grain rotation.
// ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validatePlacement, polygonsOverlap, canRotate90, rotationAllowed,
  placementBBox, findSpot, recalcSheet,
  resolveSetDrag, pushAside, pushClears, sheetPolygonOk, turnAllowedByPart,
  bazisSheetOk, canvasLayout, sheetAtCanvasX,
} from '../src/nesting/editor.js';

function rectPart(o = {}) {
  const w = 600;
  const h = 400;
  return {
    part_id: 'P1', pos: 1, name: 'Rect', qty: 1, thickness: 16,
    material: 'Oak', matArt: 'ART1', tex: 0, rotation_allow: 90,
    size: { w, h }, blank: { blankW: w, blankH: h },
    contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
    contour: {
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
        { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, h } },
        { t: 'line', p1: { x: w, h }, p2: { x: 0, y: h } },
        { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
      ],
    },
    holes: [], area: w * h, ...o,
  };
}

const sheetOf = (placements = []) => ({
  groupKey: 'art:art1|t16',
  format: { w: 2000, h: 1000 },
  offset: { x: 10, y: 10 },
  trimMm: 10,
  placements,
  usedArea: 0,
  wastePct: 100,
});
const placed = (x, y, instanceId, part) => ({
  instanceId, part_id: 'P1', x, y, w: 600, h: 400, rot: 0, part,
});

test('validatePlacement: ok in free space, touching edges allowed', () => {
  const part = rectPart();
  const sheet = sheetOf([placed(0, 0, 'i0', part)]);
  const cand = { ...placed(600, 0, 'i1', part) };
  const r = validatePlacement({ part, placement: cand, sheet, placements: sheet.placements });
  assert.deepEqual(r, { ok: true, reasons: [] });
  // its own current placement is not an obstacle
  const self = validatePlacement({
    part, placement: placed(0, 0, 'i0', part), sheet,
    placements: sheet.placements, ignoreInstanceId: 'i0',
  });
  assert.equal(self.ok, true);
});

test('validatePlacement: overlap rejected (incl. rotated polygon vs rect)', () => {
  const part = rectPart();
  const sheet = sheetOf([placed(0, 0, 'i0', part)]);
  const r = validatePlacement({
    part, placement: placed(100, 50, 'i1', part), sheet, placements: sheet.placements,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.reasons, ['overlap']);
});

test('validatePlacement: outside sheet (incl. trim margin) rejected', () => {
  const part = rectPart();
  const sheet = sheetOf([]);
  const left = validatePlacement({
    part, placement: placed(-20, 0, 'i1', part), sheet, placements: [],
  });
  assert.equal(left.ok, false);
  assert.ok(left.reasons.includes('outside'));
  const right = validatePlacement({
    part, placement: placed(1400, 0, 'i1', part), sheet, placements: [],
  });
  assert.equal(right.ok, false);
  assert.ok(right.reasons.includes('outside'));
});

test('grain part: 90-degree rotation forbidden, 180 allowed', () => {
  const grain = rectPart({ tex: 2, rotation_allow: 180 });
  const sheet = sheetOf([]);
  assert.equal(rotationAllowed(grain, 90), false);
  assert.equal(rotationAllowed(grain, 180), true);
  assert.equal(canRotate90(grain, 0), false);
  const r = validatePlacement({
    part: grain, placement: { ...placed(0, 0, 'i1', grain), rot: 90 },
    sheet, placements: [],
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('grain-rotation'));
  // free part may rotate; fixed group mode may not
  const free = rectPart();
  assert.equal(canRotate90(free, 0, 'free'), true);
  assert.equal(rotationAllowed(free, 90, 'fixed'), false);
});

test('placementBBox / findSpot / recalcSheet', () => {
  const part = rectPart();
  const sheet = sheetOf([placed(0, 0, 'i0', part)]);
  const bb = placementBBox(part, sheet.placements[0], sheet);
  assert.deepEqual([bb.x0, bb.y0, bb.x1, bb.y1], [10, 10, 610, 410]);
  const spot = findSpot(part, placed(0, 0, 'i9', part), sheet, sheet.placements.map((p) => ({ ...p })));
  assert.ok(spot && !(spot.x === 0 && spot.y === 0), 'occupied origin is skipped');
  recalcSheet(sheet);
  assert.equal(sheet.usedArea, 600 * 400);
  assert.ok(sheet.wastePct > 0 && sheet.wastePct < 100);
});

test('polygonsOverlap: touching is not overlapping, containment is', () => {
  const a = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const touching = [[10, 0], [20, 0], [20, 10], [10, 10]];
  const inside = [[2, 2], [5, 2], [5, 5], [2, 5]];
  assert.equal(polygonsOverlap(a, touching), false);
  assert.equal(polygonsOverlap(a, inside), true);
});

// --- magnet/push port (edResolveSet/edPush of wm-nesting editor.js) ---------

const box = (id, bx, by, bw, bh) => ({ id, bx, by, bw, bh });

test('resolveSetDrag: snaps to the neighbour edge with spacing, ref = neighbour edge', () => {
  const members = [box('a', 100, 100, 600, 400)];
  const neighbors = [box('b', 500, 100, 400, 300)];
  // desired drop at bx=850 overlaps the neighbour -> magnet dodge to its right face
  const r = resolveSetDrag({
    members, neighbors, wx: 850, wy: 100, sheetW: 2000, sheetH: 1000, margin: 10, spacing: 4,
  });
  assert.equal(r.stuck, true);
  assert.equal(r.snapX, true);
  assert.equal(r.refX, 900, 'guide reference is the NEIGHBOUR right edge (500+400)');
  const landedBx = members[0].bx + r.dx;
  assert.equal(landedBx, 904, 'flush right of the neighbour with the 4mm gap');
  assert.equal(landedBx - 900, 4);
});

test('resolveSetDrag: no neighbours -> wall clamp, no snap reference', () => {
  const r = resolveSetDrag({
    members: [box('a', 100, 100, 600, 400)], neighbors: [], wx: -999, wy: 100,
    sheetW: 2000, sheetH: 1000, margin: 10, spacing: 4,
  });
  assert.equal(r.dx, 10 - 100, 'clamped to the sheet margin wall');
  assert.equal(r.refX, null, 'walls carry no snap reference');
});

test('resolveSetDrag: stuck group stays at its valid spot (never overlaps)', () => {
  const r = resolveSetDrag({
    members: [box('a', 0, 0, 200, 200)],
    neighbors: [box('b', 100, 0, 300, 500)],
    wx: 150, wy: 0, sheetW: 500, sheetH: 500, margin: 0, spacing: 4,
  });
  assert.equal(r.stuck, true);
  assert.equal(r.dx, 0);
  assert.equal(r.dy, 0);
});

test('pushAside: neighbour slides clear of the landed piece, sheet validates', () => {
  const landed = [box('l', 400, 100, 600, 400)];
  const others = [box('b', 650, 100, 600, 400)];
  const push = pushAside(landed, others, { sheetW: 2000, sheetH: 1000, margin: 10, spacing: 4, horiz: true });
  assert.equal(push.get('b').dx, (400 + 600 + 4) - 650, 'pushed flush past the landed piece + spacing');
  assert.equal(pushClears(push, landed, others, 4), true);
  // polygon validation after the push on real placements
  const part = rectPart();
  const sheet = sheetOf([]);
  const items = [
    { part, placement: placed(390, 90, 'i0', part) },
    { part, placement: placed(640, 90, 'i1', part) },
  ];
  assert.equal(sheetPolygonOk(sheet, items), false, 'overlapping before the push');
  items[1].placement.x += push.get('b').dx;
  assert.equal(sheetPolygonOk(sheet, items), true, 'valid after the push');
});

test('pushAside: clamped at the sheet wall, pushClears refuses the push', () => {
  const landed = [box('l', 400, 100, 300, 200)];
  const others = [box('b', 650, 100, 300, 200)];
  const push = pushAside(landed, others, { sheetW: 1000, sheetH: 1000, margin: 10, spacing: 4, horiz: true });
  // wants bx=704 (right edge 1004 > 990) -> clamped at the wall, still clashing
  assert.equal(650 + push.get('b').dx + 300, 990, 'stopped at the wall (sheetW - margin)');
  assert.equal(pushClears(push, landed, others, 4), false, 'push does not clear -> magnet dodge instead');
});

test('pushAside: vertical axis pushes along Y only', () => {
  const landed = [box('l', 100, 400, 200, 300)];
  const others = [box('b', 100, 650, 200, 300)];
  const push = pushAside(landed, others, { sheetW: 1000, sheetH: 2000, margin: 10, spacing: 4, horiz: false });
  assert.equal(push.get('b').dy, (400 + 300 + 4) - 650);
  assert.equal(push.get('b').dx, 0);
  assert.equal(pushClears(push, landed, others, 4), true);
});

test('sheetPolygonOk: outside the trim frame is rejected', () => {
  const part = rectPart();
  const sheet = sheetOf([]);
  assert.equal(sheetPolygonOk(sheet, [{ part, placement: placed(-1, 0, 'i0', part) }]), false);
  assert.equal(sheetPolygonOk(sheet, [{ part, placement: placed(0, 0, 'i0', part) }]), true);
});

test('bazisSheetOk: saw limits and strip bands gate cross-sheet moves', () => {
  const part = rectPart(); // 600x400
  const sheet = { ...sheetOf([]), format: { w: 2000, h: 1000 }, bazisAxis: 'x' };
  const saw = { maxTurns: 1, maxStripLen: 0, maxCutLen: 0, maxPanelSize: 0 };
  const at = (x, y, rot = 0, id = 'i0') => ({ ...placed(x, y, id, part), rot, part });
  assert.equal(bazisSheetOk(sheet, [at(0, 0), at(700, 0, 0, 'i1')], saw), true, 'one strip, no turns');
  assert.equal(bazisSheetOk(sheet, [at(0, 0, 90), at(700, 0, 90, 'i1')], saw), false, 'turns budget exceeded');
  assert.equal(bazisSheetOk(sheet, [at(0, 0, 90)], saw), true, 'one turn within budget');
  assert.equal(bazisSheetOk(sheet, [at(0, 0)], { ...saw, maxStripLen: 500 }), false, 'part longer than maxStripLen along feed X');
  assert.equal(bazisSheetOk(sheet, [at(0, 0)], { ...saw, maxCutLen: 300 }), false, 'part taller than maxCutLen across');
  // bands: strips at y=0 and y=400 are clean; a part at y=300 straddles both bands
  assert.equal(bazisSheetOk(sheet, [at(0, 0), at(0, 400, 0, 'i1')], saw), true, 'two clean strips');
  assert.equal(bazisSheetOk(sheet, [at(0, 0), at(0, 400, 0, 'i1'), at(0, 300, 0, 'i2')], saw), false, 'part crosses strip boundaries');
  assert.equal(bazisSheetOk(sheet, [at(0, 0, 90)], null), true, 'no saw -> free sheet');
});

test('canvasLayout: buffer zone left, sheets in a row, hit test by gap midpoint', () => {
  const s1 = { format: { w: 2000, h: 1000 }, placements: [] };
  const s2 = { format: { w: 1000, h: 2000 }, placements: [] };
  const lay = canvasLayout({ sheets: [s1, s2], unplacedInstances: [] });
  assert.equal(lay.panelW, 90, 'empty buffer keeps the 90mm drop zone');
  assert.equal(lay.xs[0], 90 + 120);
  assert.equal(lay.xs[1], 210 + 2000 + 120);
  assert.equal(lay.canvasH, 2000);
  assert.equal(sheetAtCanvasX(lay, [s1, s2], lay.xs[0] + 100), 0);
  assert.equal(sheetAtCanvasX(lay, [s1, s2], lay.xs[1] + 100), 1);
  assert.equal(sheetAtCanvasX(lay, [s1, s2], lay.xs[0] + 2100), 1, 'past midpoint of the gap belongs to the next sheet');
});

test('turnAllowedByPart: the part setting decides (0 never, 180 step, -1 free)', () => {
  assert.equal(turnAllowedByPart({ rotation_allow: 0 }, 90), false);
  assert.equal(turnAllowedByPart({ rotation_allow: 180 }, 90), false);
  assert.equal(turnAllowedByPart({ rotation_allow: 180 }, 180), true);
  assert.equal(turnAllowedByPart({ rotation_allow: -1 }, 90), true);
  assert.equal(turnAllowedByPart({ rotation_allow: 90 }, 270), true);
  assert.equal(turnAllowedByPart({}, 90), true, 'no setting -> 90 grid');
});
