// tools/nesting.export.test.mjs — DXF/JSON export of solver placements
// (src/nesting/export.js, phase N3). ASCII-only on purpose.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { groupParts } from '../src/nesting/group.js';
import { solveNesting } from '../src/nesting/solver.js';
import { resolveMaterialParams } from '../src/nesting/material-params.js';
import { sheetToDxf, sheetDxfFiles, nestingResultJson, placementPanel } from '../src/nesting/export.js';

function rectPart() {
  const w = 600;
  const h = 400;
  return {
    part_id: 'P1', pos: 1, name: 'Rect', qty: 1, thickness: 16,
    material: 'Mat', matArt: 'M1', tex: 0, rotation_allow: 90,
    size: { w, h }, blank: { blankW: w, blankH: h },
    contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
    contour: {
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
        { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
        { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
        { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
      ],
    },
    holes: [
      { x: 100, y: 50, r: 5, axis: 'face' },
      { x: 10, y: 10, r: 3, axis: 'end' },
    ],
  };
}

test('rotated 90 + placement + trim: line coordinates land shifted on the sheet', () => {
  const part = rectPart();
  // rot90 (CCW): (x,y)->(-y,x); outer bbox min becomes (-400,0), so the shift
  // to placement (0,0)+trim (10,10) is (+410,+10).
  const placement = { instanceId: 'i0', part_id: 'P1', x: 0, y: 0, w: 400, h: 600, rot: 90 };
  const panel = placementPanel(part, placement, { x: 10, y: 10 });
  assert.deepEqual(panel.contour.elems[0], { t: 'line', p1: { x: 410, y: 10 }, p2: { x: 410, y: 610 } });
  // face hole (100,50) -> (-50,100) + (410,10) = (360,110); end hole dropped
  assert.deepEqual(panel.holes, [{ x: 360, y: 110, r: 5 }]);

  const dxf = sheetToDxf(
    { placements: [placement], offset: { x: 10, y: 10 } },
    new Map([['i0', part]]),
  );
  assert.ok(dxf.includes('11\n410\n21\n610'), 'transformed line endpoint in DXF');
  assert.ok(dxf.includes('10\n360\n20\n110\n30\n0\n40\n5'), 'transformed hole circle in DXF');
  assert.ok(!dxf.includes('40\n3\n'), 'end hole must not become a sheet circle');
});

test('sheetDxfFiles + JSON: names, sheets and groups ride along', () => {
  const part = rectPart();
  const params = resolveMaterialParams(part, null, { sheets: [{ w: 1000, h: 1000 }], trimMm: 10, kerf: 4 });
  const groups = groupParts([part], new Map([[params.key, params]]));
  const result = solveNesting(groups);
  assert.equal(result.sheets.length, 1);

  const files = sheetDxfFiles(result, groups);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'nesting-sheet-1.dxf');
  assert.ok(files[0].dxf.includes('SECTION') && files[0].dxf.includes('CUT'));

  const json = nestingResultJson(result, groups);
  assert.equal(json.version, 1);
  assert.equal(json.groups.length, 1);
  assert.equal(json.groups[0].key, params.key);
  assert.equal(json.groups[0].qty, 1);
  assert.equal(json.sheets.length, 1);
  assert.deepEqual(json.sheets[0].offset, { x: 10, y: 10 });
  assert.deepEqual(json.unplaced, []);
  assert.doesNotThrow(() => JSON.stringify(json));
});
