// tools/cam.operations.test.mjs -- CAM operations model + side gate (N4).
// ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { camOperationsForPanel, camDocumentForNode } from '../src/cam/operations.js';
import { collectDrawing } from '../src/draw/collect.js';

globalThis.DOMParser = DOMParser;
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const rect = (x0, y0, w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0 + w, y: y0 } },
    { t: 'line', p1: { x: x0 + w, y: y0 }, p2: { x: x0 + w, y: y0 + h } },
    { t: 'line', p1: { x: x0 + w, y: y0 + h }, p2: { x: x0, y: y0 + h } },
    { t: 'line', p1: { x: x0, y: y0 + h }, p2: { x: x0, y: y0 } },
  ],
});

function syntheticPanel() {
  return {
    thickness: 16,
    mat: 'D18',
    contour: rect(0, 0, 100, 80),
    holes: [
      { x: 20, y: 20, d: 5, depth: 16, mode: '1', dz: 1, z: 16 }, // through -> both
      { x: 30, y: 30, d: 5, depth: 8, dz: -1, z: 16 }, // blind top
      { x: 40, y: 40, d: 6, depth: 6, dz: 1, z: 0 }, // blind bottom
      { x: 50, y: 30, d: 8, depth: 20, dx: 1, fast: 777 }, // end hole
    ],
    cuts: [
      { type: '2', front: 1, thick: 3, prof: rect(10, 10, 40, 30) }, // pocket top
      { type: '2', front: 0, thick: 4, prof: rect(20, 20, 30, 20) }, // pocket bottom
      { type: '0', ptype: '1', front: 1, thick: 0, w: 4, d: 6, traj: rect(0, 0, 10, 10), prof: rect(0, 0, 4, 6) }, // groove with traj -> slot
    ],
  };
}

const ids = (r) => r.operations.map((o) => o.id);

test('face=top: contour, through+blind-top drill, top pocket and top slot only', () => {
  const r = camOperationsForPanel(syntheticPanel(), { face: 'top' });
  assert.equal(r.frame, 'panel-local');
  assert.deepEqual(ids(r), ['contour', 'hole:0', 'hole:1', 'cut:0', 'cut:2']);
  const slot = r.operations.find((o) => o.id === 'cut:2');
  assert.equal(slot.type, 'slot');
  assert.equal(slot.depth, 6);
  assert.equal(slot.width, 4);
  assert.equal(slot.strategy, 'slot');
  const contour = r.operations[0];
  assert.equal(contour.type, 'contour-cut');
  assert.equal(contour.side, 'top');
  assert.equal(contour.depth, 16);
  assert.equal(contour.elems.length, 4);
  const through = r.operations.find((o) => o.id === 'hole:0');
  assert.equal(through.mode, 1);
  assert.equal(through.side, 'top'); // both -> chosen face
  const blind = r.operations.find((o) => o.id === 'hole:1');
  assert.equal(blind.mode, 2);
  assert.equal(blind.depth, 8);
  const pocket = r.operations.find((o) => o.id === 'cut:0');
  assert.equal(pocket.type, 'pocket');
  assert.equal(pocket.depth, 3);
});

test('face=top: foreign side and end holes never enter operations, they are skipped honestly', () => {
  const r = camOperationsForPanel(syntheticPanel(), { face: 'top' });
  assert.ok(!ids(r).includes('hole:2'), 'bottom blind hole excluded');
  assert.ok(!ids(r).includes('hole:3'), 'end hole excluded');
  assert.ok(!ids(r).includes('cut:1'), 'bottom pocket excluded');
  const byId = new Map(r.skipped.map((s) => [`${s.kind}:${s.index}`, s]));
  assert.match(byId.get('hole:2').reason, /foreign-side/);
  assert.match(byId.get('hole:3').reason, /end-axis/);
  assert.equal(byId.get('hole:3').fast, 777);
  assert.match(byId.get('cut:1').reason, /foreign-side/);
  assert.equal(byId.get('cut:2'), undefined, 'top slot is an operation, not skipped');
});

test('face=bottom: gate mirrors, through hole belongs to both sides', () => {
  const r = camOperationsForPanel(syntheticPanel(), { face: 'bottom' });
  assert.deepEqual(ids(r), ['contour', 'hole:0', 'hole:2', 'cut:1']);
  assert.equal(r.operations[0].side, 'bottom');
  assert.equal(r.operations.find((o) => o.id === 'hole:0').side, 'bottom');
  assert.match(r.skipped.map((s) => s.reason).join('\n'), /foreign-side/);
  assert.ok(r.skipped.some((s) => s.kind === 'cut' && s.index === 2 && /foreign-side/.test(s.reason)), 'top slot foreign-skipped on bottom');
});

test('no face (auto): every operation carries its own side, end holes still skipped', () => {
  const r = camOperationsForPanel(syntheticPanel());
  assert.deepEqual(ids(r), ['contour', 'hole:0', 'hole:1', 'hole:2', 'cut:0', 'cut:1', 'cut:2']);
  assert.equal(r.operations.find((o) => o.id === 'hole:1').side, 'top');
  assert.equal(r.operations.find((o) => o.id === 'hole:2').side, 'bottom');
  assert.equal(r.operations.find((o) => o.id === 'hole:0').side, 'top');
  assert.ok(r.skipped.some((s) => s.kind === 'hole' && s.index === 3 && /end-axis/.test(s.reason)));
});

test('node wrapper: source comes from the node, non-panel node is honest', () => {
  const panel = syntheticPanel();
  const r = camDocumentForNode({ uid: 42, name: 'Side', desig: 'BOK.01', panel }, { face: 'top', pos: 3 });
  assert.equal(r.source.uid, 42);
  assert.equal(r.source.pos, 3);
  assert.equal(r.source.desig, 'BOK.01');
  const empty = camDocumentForNode({ uid: 1, name: 'Block' });
  assert.equal(empty.operations.length, 0);
  assert.match(empty.skipped[0].reason, /no-panel/);
});

test('Test.model.xml: a real panel yields contour + type-2 pocket, traj grooves become slots', async () => {
  const file = join(ROOT, 'public', 'samples', 'Test.model.xml');
  assert.ok(existsSync(file), 'sample present');
  const { parseBazisXml } = await import('../src/parse.js');
  const model = parseBazisXml(new TextDecoder('windows-1251').decode(readFileSync(file)));
  const doc = collectDrawing(model);
  const part = doc.parts.find((p) => (p.panel.cuts || []).some((c) => String(c.type) === '2'));
  assert.ok(part, 'a part with a type-2 pocket exists in the sample');
  const r = camDocumentForNode(part.node, { pos: part.pos });
  assert.equal(r.source.pos, part.pos);
  assert.ok(r.operations.some((o) => o.type === 'contour-cut'));
  const pockets = r.operations.filter((o) => o.type === 'pocket');
  assert.ok(pockets.length >= 1, 'pocket operation built');
  assert.ok(pockets.every((o) => o.depth > 0 && o.elems.length >= 3));
  const slots = r.operations.filter((o) => o.type === 'slot');
  assert.ok(slots.every((o) => o.depth > 0 && o.width > 0 && o.elems.length >= 1));
  // traj grooves of other parts become slot operations (sample pos1-3);
  // this pocket part's traj cuts are custom profiles -> skipped with reason
  const anySlot = doc.parts.some((p) => camDocumentForNode(p.node, { pos: p.pos }).operations.some((o) => o.type === 'slot'));
  assert.ok(anySlot, 'traj groove becomes slot operation somewhere in the sample');
  // every other cut of that panel is accounted for, nothing silently dropped
  const cutIdx = new Set([...pockets, ...slots].map((o) => o.source.index));
  for (const s of r.skipped.filter((s) => s.kind === 'cut')) cutIdx.add(s.index);
  assert.equal(cutIdx.size, (part.panel.cuts || []).length);
});
