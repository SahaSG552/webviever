import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPanelDfm, checkModelDfm, computeBlankSize } from '../src/production/dfm-check.js';

test('dfm-check: detects hole collision, thin wall, thin bottom, narrow edge, and small part', () => {
  const node = {
    uid: 101,
    name: 'Планка 60x200',
    panel: {
      w: 60,
      h: 200,
      thick: 18,
      holes: [
        { x: 20, y: 20, z: 18, dz: -1, d: 10, depth: 17 },      // rem = 1.0 < 2.0 (THIN_HOLE_BOTTOM)
        { x: 28, y: 20, z: 18, dz: -1, d: 8, depth: 12 },       // dist = 8, r1+r2 = 9 -> collision!
        { x: 50, y: 20, z: 18, dz: -1, d: 5, depth: 12 },
        { x: 56, y: 20, z: 18, dz: -1, d: 5, depth: 12 },       // dist = 6, r1+r2 = 5 -> wall = 1.0 < 2.5
      ],
      butts: [
        { mat: 'ПВХ', width: 16, thick: 2, clip: true, allow: 1.5 },
      ],
    },
  };

  const issues = checkPanelDfm(node);
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('MIN_PART_SIZE'));
  assert.ok(codes.has('THIN_HOLE_BOTTOM'));
  assert.ok(codes.has('HOLE_COLLISION'));
  assert.ok(codes.has('THIN_HOLE_WALL'));
  assert.ok(codes.has('EDGE_NARROW'));

  const blank = computeBlankSize(node);
  assert.equal(blank.clipTotal, 2);
  assert.equal(blank.allowMax, 1.5);

  const report = checkModelDfm({ uid: 1, children: [node] });
  assert.equal(report.summary.panelsChecked, 1);
  assert.equal(report.summary.errors, 1);
  assert.ok(report.summary.warnings >= 3);
  assert.equal(report.summary.info, 1);
});
