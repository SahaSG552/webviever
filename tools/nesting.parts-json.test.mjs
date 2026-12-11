// tools/nesting.parts-json.test.mjs — collectDrawing -> JSON входа раскроя
// (src/nesting/parts-json.js, фаза N0 docs/agents/nesting-cam-plan.md).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { nestingPart, nestingDocument, flattenElems, rotationAllowOfTex } from '../src/nesting/parts-json.js';
import { collectDrawing } from '../src/draw/collect.js';

globalThis.DOMParser = DOMParser;
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

// Прямоугольник 600x400 со сдвигом происхождения (100,50): нормализация обязана
// увести его в (0,0), ничего не растеряв по дороге.
const rectAt = (x0, y0, w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0 + w, y: y0 } },
    { t: 'line', p1: { x: x0 + w, y: y0 }, p2: { x: x0 + w, y: y0 + h } },
    { t: 'line', p1: { x: x0 + w, y: y0 + h }, p2: { x: x0, y: y0 + h } },
    { t: 'line', p1: { x: x0, y: y0 + h }, p2: { x: x0, y: y0 } },
  ],
});

function syntheticPart() {
  const panel = {
    thickness: 16,
    mat: 'D18 Kronospan',
    matArt: 'K001',
    tex: 2,
    contour: rectAt(100, 50, 600, 400),
    holes: [
      { x: 150, y: 150, r: 2.5, depth: 12, dz: 1, z: 16 },
      { x: 300, y: 250, d: 5, depth: 16, mode: '1', dz: 1 },
      { x: 100, y: 200, d: 8, depth: 20, dx: 1, fast: 777 },
    ],
    butts: [
      { elem: 0, cutIndex: -1, mat: 'PVC 2mm', thick: 2, width: 19, clip: 1 },
      { elem: 1, cutIndex: -1, mat: 'ABS 1mm', thick: 1, width: 19, allow: 3 },
    ],
  };
  return {
    pos: 3, desig: 'BOK.01', name: 'Боковина', qty: 2,
    panel, thickness: 16, material: panel.mat, matArt: panel.matArt,
    size: { w: 600, h: 400, box: { x0: 100, y0: 50, x1: 700, y1: 450 } },
    uids: [11, 12],
  };
}

test('part: outer normalised to origin, primitives shifted with it', () => {
  const p = nestingPart(syntheticPart());
  assert.deepEqual(p.origin, { x: 100, y: 50 });
  const outer = p.contours[0].outer;
  assert.deepEqual(outer[0], [0, 0]);
  assert.deepEqual(outer[1], [600, 0]);
  assert.equal(outer.length, 4);
  assert.deepEqual(p.contour.elems[0], { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } });
  assert.equal(p.contour.elems.length, 4);
  assert.equal(p.area, 240000);
});

test('part: blank from blankDims (clip/allow), material, grain, qty', () => {
  const p = nestingPart(syntheticPart());
  // bottom clipped by 2 (H), right allowed +3 (W)
  assert.deepEqual(p.blank, { blankW: 603, blankH: 398 });
  assert.equal(p.material, 'D18 Kronospan');
  assert.equal(p.thickness, 16);
  assert.equal(p.qty, 2);
  assert.equal(p.grain, 'vertical');
  assert.equal(p.rotation_allow, 180);
  assert.equal(p.edges.length, 2);
  assert.equal(p.edges[0].clip, true);
});

test('part: holes carry depth/side/through/fast, shifted with the part', () => {
  const p = nestingPart(syntheticPart());
  assert.equal(p.holes.length, 3);
  assert.deepEqual([p.holes[0].x, p.holes[0].y], [50, 100]);
  assert.equal(p.holes[0].side, 'top');
  assert.equal(p.holes[0].through, false);
  assert.equal(p.holes[1].d, 5);
  assert.equal(p.holes[1].through, true);
  assert.equal(p.holes[2].axis, 'end');
  assert.equal(p.holes[2].fast, 777);
});

test('grain map: tex -> rotation_allow', () => {
  assert.equal(rotationAllowOfTex(2), 180);
  assert.equal(rotationAllowOfTex(1), 180);
  assert.equal(rotationAllowOfTex(3), -1);
  assert.equal(rotationAllowOfTex(0), 90);
  assert.equal(rotationAllowOfTex(undefined), 90);
});

test('flatten: arc tessellates, endpoints preserved', () => {
  const pts = flattenElems([
    { t: 'arc', c: { x: 600, y: 100 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 200 }, r: 100, dir: true },
  ]);
  assert.ok(pts.length > 4, `arc points: ${pts.length}`);
  assert.deepEqual(pts[0], [600, 0]);
  assert.deepEqual(pts[pts.length - 1], [600, 200]);
  assert.ok(pts.some(([x]) => x > 699), 'arc bulges to x=700');
});

test('part: arc contour normalises and keeps primitives', () => {
  const panel = {
    thickness: 16, tex: 0,
    contour: {
      ccw: true,
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
        { t: 'arc', c: { x: 600, y: 100 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 200 }, r: 100, dir: true },
        { t: 'line', p1: { x: 600, y: 200 }, p2: { x: 0, y: 200 } },
        { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } },
      ],
    },
    holes: [],
  };
  const p = nestingPart({ pos: 1, panel, thickness: 16, qty: 1, uids: [1] });
  const outer = p.contours[0].outer;
  assert.ok(Math.min(...outer.map(([x]) => x)) >= 0);
  assert.ok(outer.length > 6, `outer points: ${outer.length}`);
  assert.equal(p.contour.elems[1].t, 'arc');
  assert.equal(p.contour.elems[1].r, 100);
  assert.ok(p.area > 120000 && p.area < 140000, `area: ${p.area}`);
});

test('document: kerf is a param, profiles/hardware are skipped counters', () => {
  const doc = {
    article: { name: 'Test' },
    parts: [syntheticPart()],
    profiles: [{}, {}],
    hardware: [{}],
  };
  const out = nestingDocument(doc, { kerf: 4.5, spacing: 5, sheet_margin: 10 });
  assert.equal(out.version, 1);
  assert.deepEqual(out.params, { kerf: 4.5, spacing: 5, sheet_margin: 10 });
  assert.equal(out.parts.length, 1);
  assert.deepEqual(out.skipped, { profiles: 2, hardware: 1 });
  // kerf MUST NOT deform the part geometry (solver inflates by kerf/2)
  assert.deepEqual(out.parts[0].contours[0].outer[1], [600, 0]);
});

test('Test.model.xml: every collected part becomes a finite nesting part', async () => {
  const file = join(ROOT, 'public', 'samples', 'Test.model.xml');
  assert.ok(existsSync(file), 'sample present');
  const { parseBazisXml } = await import('../src/parse.js');
  const model = parseBazisXml(new TextDecoder('windows-1251').decode(readFileSync(file)));
  const collected = collectDrawing(model);
  assert.ok(collected.parts.length >= 1, 'at least one panel position');
  const out = nestingDocument(collected, { kerf: 4 });
  assert.equal(out.parts.length, collected.parts.length);
  const sumQty = (list) => list.reduce((a, p) => a + p.qty, 0);
  assert.equal(sumQty(out.parts), sumQty(collected.parts));
  for (const p of out.parts) {
    const outer = p.contours[0].outer;
    assert.ok(outer.length >= 3, `pos ${p.pos}: outer points`);
    assert.ok(outer.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)), `pos ${p.pos}: finite`);
    assert.ok(p.size.w > 0 && p.size.h > 0 && p.thickness > 0, `pos ${p.pos}: dims`);
    assert.ok(p.blank.blankW > 0 && p.blank.blankH > 0, `pos ${p.pos}: blank`);
    assert.ok([90, 180, -1].includes(p.rotation_allow), `pos ${p.pos}: rotation_allow`);
  }
});
