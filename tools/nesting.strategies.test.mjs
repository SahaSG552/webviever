// tools/nesting.strategies.test.mjs — browser nesting strategies
// (src/nesting/strategies.js): BLF/extreme/guillotine/linear/sparrow-lite,
// race scoring, sheet-grain rotation. ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { groupParts } from '../src/nesting/group.js';
import { resolveMaterialParams } from '../src/nesting/material-params.js';
import { transformedOuter } from '../src/nesting/export.js';
import {
  BROWSER_STRATEGY_IDS, solveGroupWithStrategy, raceGroupStrategies,
  scoreResult, polygonsOverlap, offsetPolygon, allowedRotations, solveBazisGroup,
} from '../src/nesting/strategies.js';

const mkPart = (id, w, h, o = {}) => ({
  part_id: id, pos: id, name: id, qty: o.qty ?? 1,
  material: o.material || 'Mat A', matArt: o.matArt ?? 'A1', thickness: o.thickness ?? 16,
  tex: o.tex ?? 0, rotation_allow: o.rotation_allow ?? 90,
  size: { w, h }, blank: { blankW: o.blankW ?? w, blankH: o.blankH ?? h },
  contours: [{ outer: o.outer || [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
  contour: { elems: [] }, holes: [], area: o.area ?? w * h,
});

const paramsFor = (part, o = {}) => resolveMaterialParams(part, null, {
  sheets: o.sheets || [{ w: 1000, h: 1000 }],
  trimMm: o.trimMm ?? 0,
  kerf: o.kerf ?? 0,
  ...(o.rotation ? { rotation: o.rotation } : {}),
  ...(o.tex != null ? { tex: o.tex } : {}),
});

function soloGroup(parts, o = {}) {
  const params = new Map(parts.map((p) => {
    const q = paramsFor(p, o);
    if (o.packAxis) q.packAxis = o.packAxis;
    return [q.key, q];
  }));
  const groups = groupParts(parts, params);
  assert.equal(groups.length, 1, 'fixture is a single material group');
  return groups[0];
}

/** World originals per placement + inflated (kerf/2) copies, via export transform. */
function checkNoPolygonOverlaps(group, res, kerf) {
  const partOf = new Map(group.instances.map((i) => [i.instanceId, i.part]));
  for (const sheet of res.sheets) {
    const worlds = sheet.placements.map((pl) => transformedOuter(partOf.get(pl.instanceId), pl, sheet.offset));
    worlds.forEach((pts, i) => {
      const trim = sheet.offset.x;
      for (const [x, y] of pts) {
        assert.ok(x >= trim - 1e-6 && y >= trim - 1e-6
          && x <= sheet.format.w - trim + 1e-6 && y <= sheet.format.h - trim + 1e-6,
        `placement ${i} outside sheet trim`);
      }
      if (kerf > 0) {
        const inflated = offsetPolygon(pts, kerf / 2);
        worlds.forEach((other, j) => {
          if (j <= i) return;
          assert.ok(!polygonsOverlap(inflated, offsetPolygon(other, kerf / 2)),
            `inflated placements ${i}/${j} overlap`);
        });
      } else {
        worlds.forEach((other, j) => {
          if (j <= i) return;
          assert.ok(!polygonsOverlap(pts, other), `placements ${i}/${j} overlap`);
        });
      }
    });
  }
}

const placedCount = (res) => res.sheets.reduce((n, s) => n + s.placements.length, 0);

test('collision helpers: touching is not overlap, identical/contained is', () => {
  const a = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(polygonsOverlap(a, [[10, 0], [20, 0], [20, 10], [10, 10]]), false);
  assert.equal(polygonsOverlap(a, a.map((p) => [...p])), true);
  assert.equal(polygonsOverlap(a, [[2, 2], [5, 2], [5, 5], [2, 5]]), true);
  assert.deepEqual(offsetPolygon(a, 2), [[-2, -2], [12, -2], [12, 12], [-2, 12]]);
  // regression (live MEBCOM1169): near-coincident cut-corner shapes at the
  // same spot must overlap — vertex-average centroid missed this
  const cut = [[0, 0], [400, 0], [570, 800], [570, 2379], [0, 2379]];
  assert.equal(polygonsOverlap(cut, cut.map(([x, y]) => [x + 0.5, y])), true);
  assert.equal(polygonsOverlap(cut, cut.map(([x, y]) => [x + 570, y])), false, 'touching at a corner edge is not overlap');
});

test('every strategy places rectangles with no polygon overlaps', () => {
  const parts = [
    mkPart('P1', 600, 400), mkPart('P2', 300, 300, { qty: 2 }),
    mkPart('P3', 200, 200), mkPart('P4', 450, 250),
  ];
  const group = soloGroup(parts, { kerf: 4, trimMm: 10, rotation: 'free', packAxis: 'x' });
  for (const id of BROWSER_STRATEGY_IDS) {
    const res = solveGroupWithStrategy(group, id);
    assert.equal(res.unplaced.length, 0, `${id} places everything`);
    assert.equal(placedCount(res), 5, `${id} expands qty`);
    checkNoPolygonOverlaps(group, res, 4);
  }
});

test('BLF/extreme nest an L-shaped polygon without overlaps', () => {
  const lShape = [[0, 0], [600, 0], [600, 200], [200, 200], [200, 400], [0, 400]];
  const parts = [
    mkPart('L1', 600, 400, { outer: lShape, qty: 2 }),
    mkPart('R1', 200, 200),
  ];
  const group = soloGroup(parts, { kerf: 4, trimMm: 0, rotation: 'free', packAxis: 'x' });
  for (const id of ['blf', 'extreme']) {
    const res = solveGroupWithStrategy(group, id);
    assert.equal(res.unplaced.length, 0, `${id} places the L parts`);
    checkNoPolygonOverlaps(group, res, 4);
  }
});

test('guillotine: full-width strips (row intervals never partially overlap)', () => {
  const parts = [
    mkPart('A', 500, 300), mkPart('B', 400, 200), mkPart('C', 300, 100), mkPart('D', 700, 150),
  ];
  const group = soloGroup(parts, { kerf: 0, trimMm: 0, rotation: 'fixed', packAxis: 'x' });
  const res = solveGroupWithStrategy(group, 'guillotine');
  assert.equal(res.unplaced.length, 0);
  assert.equal(res.sheets.length, 1);
  const pls = res.sheets[0].placements;
  for (let i = 0; i < pls.length; i++) {
    for (let j = i + 1; j < pls.length; j++) {
      const a = pls[i]; const b = pls[j];
      const yOverlap = a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
      if (yOverlap) assert.equal(a.y, b.y, 'parts sharing a strip share its base y');
    }
  }
  const stripYs = [...new Set(pls.map((p) => p.y))];
  assert.ok(stripYs.length >= 2, 'more than one strip');
});

test('linear: shelf rows on one sheet', () => {
  const parts = [
    mkPart('A', 600, 200, { qty: 2 }), mkPart('B', 300, 200, { qty: 2 }),
  ];
  const group = soloGroup(parts, {
    sheets: [{ w: 1000, h: 500 }], kerf: 0, trimMm: 0, rotation: 'fixed', packAxis: 'x',
  });
  const res = solveGroupWithStrategy(group, 'linear');
  assert.equal(res.unplaced.length, 0);
  assert.equal(res.sheets.length, 1);
  assert.equal(new Set(res.sheets[0].placements.map((p) => p.y)).size, 2, 'two shelf rows');
  checkNoPolygonOverlaps(group, res, 0);
});

test('sparrow-lite: deterministic and not worse than BLF on the fixture', () => {
  const parts = [
    mkPart('P1', 600, 400), mkPart('P2', 300, 300, { qty: 2 }),
    mkPart('P3', 200, 200), mkPart('P4', 450, 250),
  ];
  const group = soloGroup(parts, { kerf: 4, trimMm: 10, rotation: 'free', packAxis: 'x' });
  const a = solveGroupWithStrategy(group, 'sparrow');
  const b = solveGroupWithStrategy(group, 'sparrow');
  assert.deepEqual(a, b, 'same seed, same layout');
  const blf = solveGroupWithStrategy(group, 'blf');
  assert.ok(scoreResult(a).sheets <= scoreResult(blf).sheets, 'sparrow-lite sheets <= BLF sheets');
  assert.equal(a.unplaced.length, 0);
});

test('race: winner is the best score among the selected strategies', () => {
  const parts = [mkPart('P1', 600, 400), mkPart('P2', 300, 300, { qty: 2 }), mkPart('P3', 200, 200)];
  const group = soloGroup(parts, { kerf: 4, trimMm: 10, rotation: 'free', packAxis: 'x' });
  const race = raceGroupStrategies(group, ['linear', 'blf', 'guillotine']);
  assert.ok(['linear', 'blf', 'guillotine'].includes(race.strategy));
  const winnerScore = scoreResult(race);
  for (const id of ['linear', 'blf', 'guillotine']) {
    const solo = scoreResult(solveGroupWithStrategy(group, id));
    const better = winnerScore.unplaced < solo.unplaced
      || (winnerScore.unplaced === solo.unplaced && (winnerScore.sheets < solo.sheets
        || (winnerScore.sheets === solo.sheets && winnerScore.waste <= solo.waste)));
    assert.ok(better, `race score <= ${id} solo score`);
  }
  // tie keeps the earlier listed strategy
  const tie = raceGroupStrategies(group, ['extreme', 'blf']);
  assert.equal(tie.strategy, 'extreme');
  // empty/unknown choice falls back to internal maxrects
  for (const ids of [[], ['bogus']]) {
    const fb = raceGroupStrategies(group, ids);
    assert.equal(fb.strategy, 'maxrects');
    assert.equal(fb.unplaced.length, 0);
    assert.equal(placedCount(fb), 4);
  }
});

test('allowedRotations: part allow x material mode x grain alignment', () => {
  const grained = mkPart('G', 450, 250, { tex: 2, rotation_allow: 180 });
  assert.deepEqual(allowedRotations(grained, { rotation: 'free', tex: 2 }), [0, 180]);
  assert.deepEqual(allowedRotations(grained, { rotation: 'free', tex: 1 }), [90, 270]);
  assert.deepEqual(allowedRotations(grained, { rotation: 'fixed', tex: 1 }), []);
  assert.deepEqual(allowedRotations(grained, { rotation: 'grain' }), [0, 180]);
  const plain = mkPart('F', 450, 250, { tex: 0, rotation_allow: 90 });
  assert.deepEqual(allowedRotations(plain, { rotation: 'fixed' }), [0]);
  assert.deepEqual(allowedRotations(plain, { rotation: 'grain' }), [0, 180]);
  assert.deepEqual(allowedRotations(plain, { rotation: 'free' }), [0, 90, 180, 270]);
  const never = mkPart('N', 100, 100, { tex: 0, rotation_allow: 0 });
  assert.deepEqual(allowedRotations(never, { rotation: 'free' }), [0]);
});

test('sheet grain tex=1 turns a vertical-grain part by 90 in every strategy', () => {
  const grained = mkPart('G1', 450, 250, { tex: 2, rotation_allow: 180 });
  const group = soloGroup([grained], {
    sheets: [{ w: 300, h: 500 }], kerf: 0, trimMm: 0, rotation: 'free', tex: 1, packAxis: 'x',
  });
  for (const id of BROWSER_STRATEGY_IDS) {
    const res = solveGroupWithStrategy(group, id);
    assert.equal(res.unplaced.length, 0, `${id} places the grained part rotated`);
    const pl = res.sheets[0].placements[0];
    assert.ok(pl.rot === 90 || pl.rot === 270, `${id} rot=${pl.rot}`);
    assert.deepEqual([pl.w, pl.h], [250, 450]);
  }
});

test('packAxis optimal tries both axes and still places everything', () => {
  const parts = [mkPart('P1', 600, 400), mkPart('P2', 300, 300, { qty: 2 }), mkPart('P3', 200, 200)];
  const group = soloGroup(parts, { kerf: 4, trimMm: 10, rotation: 'free', packAxis: 'optimal' });
  for (const id of ['blf', 'extreme', 'guillotine', 'linear']) {
    const res = solveGroupWithStrategy(group, id);
    assert.equal(res.unplaced.length, 0, `${id} optimal places everything`);
    checkNoPolygonOverlaps(group, res, 4);
  }
});

test('oversize part is unplaced, smaller parts still pack (all strategies)', () => {
  const parts = [mkPart('BIG', 2000, 100), mkPart('S1', 100, 100)];
  const group = soloGroup(parts, { kerf: 0, trimMm: 0, rotation: 'free', packAxis: 'x' });
  for (const id of BROWSER_STRATEGY_IDS) {
    const res = solveGroupWithStrategy(group, id);
    assert.equal(res.unplaced.length, 1, `${id} unplaces oversize`);
    assert.equal(res.unplaced[0].part_id, 'BIG');
    assert.equal(placedCount(res), 1, `${id} packs the small part`);
  }
});

// --- bazis (Filato/Selco): критерии и лимиты пилы оригинала ----------------------

function bazisGroup(parts, saw, o = {}) {
  const g = soloGroup(parts, o);
  g.params.saw = saw;
  return g;
}

test('bazis: criteria order decides the sheet winner (canonical vs turns-first)', () => {
  const parts = [mkPart('A', 500, 1000), mkPart('B', 1000, 500), mkPart('C', 500, 500)];
  const canonical = solveBazisGroup(bazisGroup(parts, null));
  assert.equal(canonical.unplaced.length, 0);
  // canonical (kim first): full sheet A+B with B rotated is impossible here —
  // the winner packs A with B turned (kim -1 beats -0.75).
  assert.equal(canonical.sheets[0].placements.length, 2);
  assert.ok(canonical.sheets[0].placements.some((p) => p.rot % 180 !== 0), 'canonical winner turns a part');
  const turnsFirst = solveBazisGroup(bazisGroup(parts, { criteria: ['turns', 'kim', 'size_setups', 'cuts', 'cut_len', 'sheets', 'offcuts'] }));
  assert.equal(turnsFirst.unplaced.length, 0);
  assert.equal(turnsFirst.sheets[0].placements.length, 2);
  assert.ok(turnsFirst.sheets[0].placements.every((p) => p.rot % 180 === 0), 'turns-first winner has no turns');
});

test('bazis: saw limits honoured (maxTurns=0 forbids rotation, maxStripLen unplaces)', () => {
  const parts = [mkPart('W', 800, 400), mkPart('T', 400, 800)];
  const noTurns = solveBazisGroup(bazisGroup(parts, { maxTurns: 0 }));
  assert.equal(noTurns.unplaced.length, 0);
  assert.ok(noTurns.sheets.flatMap((s) => s.placements).every((p) => p.rot % 180 === 0), 'no rotated placements');
  const limited = solveBazisGroup(bazisGroup([mkPart('BIG', 900, 900)], { maxStripLen: 500 }));
  assert.equal(limited.sheets.length, 0);
  assert.equal(limited.unplaced.length, 1);
  assert.match(limited.unplaced[0].reason, /bazis/);
});

test('bazis: packs without overlaps on a portrait sheet; glue pairs narrow strips', () => {
  const portraitGroup = bazisGroup(
    [mkPart('P1', 2000, 2700), mkPart('P2', 600, 900), mkPart('P3', 600, 900)],
    null, { sheets: [{ w: 2070, h: 2780 }], kerf: 4 },
  );
  const portrait = solveBazisGroup(portraitGroup);
  assert.equal(portrait.unplaced.length, 0);
  assert.equal(portrait.sheets[0].format.w, 2070, 'sheet width along X');
  assert.equal(portrait.sheets[0].format.h, 2780, 'sheet height along Y');
  checkNoPolygonOverlaps(portraitGroup, portrait, 4);

  const glued = solveBazisGroup(bazisGroup(
    [mkPart('A', 500, 60), mkPart('B', 500, 60), mkPart('C', 900, 300)],
    { glueWidth: 100, glueAllowance: 10 },
  ));
  assert.equal(glued.unplaced.length, 0);
  assert.equal(placedCount(glued), 3);
  const [a, b] = glued.sheets[0].placements.filter((p) => p.part_id === 'A' || p.part_id === 'B');
  assert.equal(a.x, b.x, 'glued pair shares the along position');
  assert.ok(Math.abs(Math.abs(a.y - b.y) - (60 + 10)) < 1e-6, 'glued pair separated by allowance');
});

// --- engine settings (params.py оригинала): variants/seed/allowRotation ---------

test('engine: blf variants are seeded shuffles, best-of never worse than canonical', () => {
  const parts = [mkPart('A', 700, 300), mkPart('B', 300, 700), mkPart('C', 500, 500), mkPart('D', 900, 200)];
  const one = soloGroup(parts); one.params.engine = { seed: 7, variantsCount: 1, timeLimitS: 30, allowRotation: true };
  const many = soloGroup(parts); many.params.engine = { seed: 7, variantsCount: 6, timeLimitS: 30, allowRotation: true };
  const r1 = solveGroupWithStrategy(one, 'blf');
  const rN = solveGroupWithStrategy(many, 'blf');
  const sN = scoreResult(rN, 0); const s1 = scoreResult(r1, 0);
  assert.ok(sN.unplaced <= s1.unplaced && (sN.unplaced < s1.unplaced || sN.sheets < s1.sheets || (sN.sheets === s1.sheets && sN.waste <= s1.waste)),
    `best-of-variants not worse than canonical (${JSON.stringify(sN)} vs ${JSON.stringify(s1)})`);
  const again = solveGroupWithStrategy(many, 'blf');
  assert.deepEqual(again.sheets.map((s) => s.placements.map((p) => p.instanceId)), rN.sheets.map((s) => s.placements.map((p) => p.instanceId)), 'same seed, same layouts');
});

test('engine: guillotine allowRotation=false forbids 90-degree placements', () => {
  const parts = [mkPart('W', 800, 400), mkPart('T', 400, 800)];
  const g = soloGroup(parts); g.params.engine = { seed: 0, variantsCount: 0, timeLimitS: 30, allowRotation: false };
  const res = solveGroupWithStrategy(g, 'guillotine');
  assert.ok(res.sheets.flatMap((s) => s.placements).every((p) => p.rot % 180 === 0), 'no turned placements');
  assert.equal(res.unplaced.length, 0, 'both still pack unrotated');
});
