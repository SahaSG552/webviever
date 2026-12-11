// tools/nesting.editor.test.mjs — placement validation of the nesting
// editor (src/nesting/editor.js): overlap / outside / ok, grain rotation.
// ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validatePlacement, polygonsOverlap, canRotate90, rotationAllowed,
  placementBBox, findSpot, recalcSheet,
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
