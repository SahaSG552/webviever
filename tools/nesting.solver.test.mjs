// tools/nesting.solver.test.mjs — grouping + MaxRects solver (src/nesting/
// group.js, solver.js; phases N2/N3). ASCII-only on purpose.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { groupParts } from '../src/nesting/group.js';
import { solveNesting, rotation90Allowed } from '../src/nesting/solver.js';
import { resolveMaterialParams } from '../src/nesting/material-params.js';

const mkPart = (id, w, h, o = {}) => ({
  part_id: id, pos: id, name: id, qty: o.qty ?? 1,
  material: o.material || 'Mat A', matArt: o.matArt ?? 'A1', thickness: o.thickness ?? 16,
  tex: o.tex ?? 0, rotation_allow: o.rotation_allow ?? 90,
  size: { w, h }, blank: { blankW: o.blankW ?? w, blankH: o.blankH ?? h },
  contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
  contour: { elems: [] }, holes: [],
});

const paramsFor = (part, o = {}) => resolveMaterialParams(part, null, {
  sheets: o.sheets || [{ w: 1000, h: 1000 }],
  trimMm: o.trimMm ?? 0,
  kerf: o.kerf ?? 0,
  ...(o.rotation ? { rotation: o.rotation } : {}),
  ...(o.tex != null ? { tex: o.tex } : {}),
});

function solo(parts, o = {}) {
  const params = new Map(parts.map((p) => {
    const q = paramsFor(p, o);
    if (o.packAxis) q.packAxis = o.packAxis;
    return [q.key, q];
  }));
  return solveNesting(groupParts(parts, params));
}

const inflated = (pl, kerf) => ({
  x0: pl.x - kerf / 2, y0: pl.y - kerf / 2, x1: pl.x + pl.w + kerf / 2, y1: pl.y + pl.h + kerf / 2,
});

test('fits the format, no overlaps in usable area (kerf-inflated)', () => {
  const res = solo([mkPart('P1', 600, 400), mkPart('P2', 300, 300), mkPart('P3', 200, 200)], { kerf: 4 });
  assert.equal(res.unplaced.length, 0);
  assert.ok(res.sheets.length >= 1);
  for (const s of res.sheets) {
    const uw = s.format.w - 2 * s.offset.x;
    const uh = s.format.h - 2 * s.offset.y;
    const rects = s.placements.map((pl) => inflated(pl, 4));
    for (const r of rects) {
      assert.ok(r.x0 >= -1e-6 && r.y0 >= -1e-6 && r.x1 <= uw + 1e-6 && r.y1 <= uh + 1e-6, 'inside usable');
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const overlap = a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;
        assert.ok(!overlap, `placements ${i}/${j} overlap`);
      }
    }
    assert.ok(s.wastePct >= 0 && s.wastePct <= 100);
  }
  assert.equal(res.sheets.reduce((a, s) => a + s.placements.length, 0), 3);
});

test('90-degree rotation is forbidden for grained parts, even with free material', () => {
  const tall = { sheets: [{ w: 300, h: 500 }] };
  // 450x250 fits the tall sheet only rotated 90 degrees.
  const grain = mkPart('G1', 450, 250, { tex: 2, rotation_allow: 180 });
  const r1 = solo([grain], { ...tall, rotation: 'free' });
  assert.equal(r1.sheets.length, 0);
  assert.equal(r1.unplaced.length, 1);
  assert.match(r1.unplaced[0].reason, /oversize/);

  const plain = mkPart('F1', 450, 250, { tex: 0, rotation_allow: 90 });
  const r2 = solo([plain], { ...tall, rotation: 'free' });
  assert.equal(r2.unplaced.length, 0);
  assert.equal(r2.sheets[0].placements[0].rot, 90);
  assert.deepEqual([r2.sheets[0].placements[0].w, r2.sheets[0].placements[0].h], [250, 450]);

  // material 'fixed' forbids 90 for the same plain part; 'grain' material too
  assert.equal(solo([mkPart('F2', 450, 250)], { ...tall, rotation: 'fixed' }).unplaced.length, 1);
  assert.equal(solo([mkPart('F3', 450, 250)], { ...tall, rotation: 'grain' }).unplaced.length, 1);
  assert.equal(rotation90Allowed(mkPart('x', 1, 1, { rotation_allow: 180 }), { rotation: 'free' }), false);
  assert.equal(rotation90Allowed(mkPart('x', 1, 1), { rotation: 'fixed' }), false);
});

test('kerf leaves a kerf-wide gap between neighbours', () => {
  const res = solo([mkPart('K1', 200, 200), mkPart('K2', 200, 200)], {
    sheets: [{ w: 420, h: 210 }], kerf: 10,
  });
  assert.equal(res.sheets.length, 1, '200+kerf inflated twice still fits 420');
  const [a, b] = res.sheets[0].placements;
  const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  assert.ok(Math.abs(gap - 10) < 1e-6, `gap=${gap}`);
});

test('oversize part -> unplaced with reason, smaller parts still pack', () => {
  const res = solo([mkPart('BIG', 2000, 100), mkPart('S1', 100, 100)], { sheets: [{ w: 1000, h: 1000 }] });
  assert.equal(res.sheets.length, 1);
  assert.equal(res.unplaced.length, 1);
  assert.equal(res.unplaced[0].part_id, 'BIG');
  assert.match(res.unplaced[0].reason, /oversize/);
});

test('deterministic: two runs are identical', () => {
  const parts = [mkPart('P1', 500, 300, { qty: 3 }), mkPart('P2', 250, 250, { qty: 2 }), mkPart('P3', 700, 200)];
  const a = solo(parts, { kerf: 4, trimMm: 10 });
  const b = solo(parts, { kerf: 4, trimMm: 10 });
  assert.deepEqual(a, b);
  const placed = a.sheets.flatMap((s) => s.placements);
  assert.equal(placed.length + a.unplaced.length, 6, 'qty expanded to instances');
});

test('groups: different materials never share a sheet; instances sorted by blank area', () => {
  const a1 = mkPart('A1p', 300, 200, { matArt: 'A1', qty: 2 });
  const a2 = mkPart('A2p', 900, 900, { matArt: 'A1' });
  const b1 = mkPart('B1p', 300, 200, { matArt: 'B2' });
  const parts = [a1, b1, a2];
  const params = new Map(parts.map((p) => { const q = paramsFor(p); return [q.key, q]; }));
  const groups = groupParts(parts, params);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].instances.map((i) => i.part_id), ['A2p', 'A1p', 'A1p'], 'solver order: biggest blank first');
  assert.deepEqual(groups[0].parts.map((p) => p.part_id), ['A1p', 'A2p'], 'report order preserved');
  const res = solveNesting(groups);
  const keys = new Set(res.sheets.map((s) => s.groupKey));
  assert.equal(keys.size, 2);
  for (const s of res.sheets) {
    assert.ok(s.placements.every((pl) => pl.instanceId.startsWith('i')));
  }
});

test('sheet grain: part grain must align with sheet grain (rotates 90 when perpendicular)', () => {
  const grained = mkPart('G1', 450, 250, { tex: 2, rotation_allow: 180 }); // grain along Y
  // sheet grain horizontal (tex=1, along X): part must rotate 90 to align
  const r1 = solo([grained], { sheets: [{ w: 1000, h: 1000 }], rotation: 'free', tex: 1 });
  assert.equal(r1.unplaced.length, 0);
  assert.equal(r1.sheets[0].placements[0].rot, 90);
  // sheet grain vertical (tex=2): rot 0 aligns
  const r2 = solo([grained], { sheets: [{ w: 1000, h: 1000 }], rotation: 'free', tex: 2 });
  assert.equal(r2.sheets[0].placements[0].rot, 0);
  // no sheet grain: previous behaviour (grain part never rotates 90)
  const tallSheet = { sheets: [{ w: 300, h: 500 }], rotation: 'free' };
  const r3 = solo([grained], tallSheet);
  assert.equal(r3.unplaced.length, 1, 'still does not fit rotated without sheet grain');
});

test('packAxis: x/y/optimal all place every part', () => {
  const parts = [mkPart('P1', 600, 400), mkPart('P2', 300, 300), mkPart('P3', 200, 200)];
  for (const packAxis of ['x', 'y', 'optimal']) {
    const res = solo(parts, { kerf: 4, packAxis });
    assert.equal(res.unplaced.length, 0, `packAxis=${packAxis}`);
    assert.equal(res.sheets.reduce((a, s) => a + s.placements.length, 0), 3);
  }
});
