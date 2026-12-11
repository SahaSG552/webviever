// tools/cam.grbl.test.mjs -- GRBL postprocessor (N4). ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { camOperationsForPanel } from '../src/cam/operations.js';
import { toolpathsForOperations } from '../src/cam/toolpath.js';
import { emitGrbl } from '../src/cam/grbl.js';

const rect = (x0, y0, w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0 + w, y: y0 } },
    { t: 'line', p1: { x: x0 + w, y: y0 }, p2: { x: x0 + w, y: y0 + h } },
    { t: 'line', p1: { x: x0 + w, y: y0 + h }, p2: { x: x0, y: y0 + h } },
    { t: 'line', p1: { x: x0, y: y0 + h }, p2: { x: x0, y: y0 } },
  ],
});

function program(over = {}) {
  const panel = {
    thickness: 16,
    contour: rect(0, 0, 100, 80),
    holes: [
      { x: 20, y: 20, d: 6, depth: 16, mode: '1', dz: 1, z: 16 },
      { x: 30, y: 30, d: 6, depth: 8, dz: -1, z: 16 },
    ],
    cuts: [{ type: '2', front: 1, thick: 3, prof: rect(10, 10, 40, 30) }],
  };
  const ops = camOperationsForPanel(panel).operations;
  const tps = toolpathsForOperations(ops, { toolD: 6, rpm: 18000, feedXY: 3000, feedZ: 800, stepdown: 5, safeZ: 5, ...over });
  return emitGrbl(tps, { title: 'Part pos1' });
}

test('header/footer: G21 G90 G17, spindle M3, M5 + safe Z + M30 at the end', () => {
  const g = program();
  const lines = g.trimEnd().split('\n');
  assert.ok(lines.includes('G21'));
  assert.ok(lines.includes('G90'));
  assert.ok(lines.includes('G17'));
  assert.ok(lines.some((l) => /^M3 S18000$/.test(l)));
  assert.equal(lines[lines.length - 1], 'M30');
  assert.equal(lines[lines.length - 2], 'G0 Z5.000');
  assert.ok(lines.includes('M5'));
  assert.ok(g.startsWith('('), 'a comment header names the part');
});

test('moves: 3-decimal deterministic coords, feeds ride on G1 lines', () => {
  const g = program();
  assert.match(g, /G0 X50\.000 Y-9\.000 Z5\.000/); // contour lead-in, toolD=6
  assert.match(g, /G1 X50\.000 Y-9\.000 Z-5\.000 F800/); // plunge at feedZ
  assert.match(g, /G1 X50\.000 Y-3\.000 Z-5\.000 F3000/); // contour start, feedXY
  assert.match(g, /G1 X20\.000 Y20\.000 Z-16\.500/); // through hole + 0.5
  assert.match(g, /G1 X30\.000 Y30\.000 Z-8\.000/); // blind hole depth
  for (const line of g.split('\n')) {
    if (/^[GX]/.test(line) && /[XYZIJ]/.test(line)) {
      for (const m of line.matchAll(/[XYZIJ]-?\d+\.\d+/g)) {
        assert.equal(m[0].split('.')[1].length, 3, `coord has 3 decimals: ${line}`);
      }
    }
  }
});

test('deterministic: emitting twice gives byte-identical text', () => {
  assert.equal(program(), program());
});

test('arcs emit G2/G3 with I/J centre offsets', () => {
  const panel = {
    thickness: 16,
    contour: {
      ccw: true,
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
        { t: 'arc', c: { x: 100, y: 40 }, p1: { x: 100, y: 0 }, p2: { x: 100, y: 80 }, r: 40, dir: true },
        { t: 'line', p1: { x: 100, y: 80 }, p2: { x: 0, y: 80 } },
        { t: 'line', p1: { x: 0, y: 80 }, p2: { x: 0, y: 0 } },
      ],
    },
    holes: [],
    cuts: [],
  };
  const tps = toolpathsForOperations(camOperationsForPanel(panel).operations, { toolD: 6, stepdown: 16 });
  const g = emitGrbl(tps);
  assert.match(g, /G3 X[^ ]+ Y[^ ]+ Z-16\.000 I-?\d+\.\d{3} J-?\d+\.\d{3}/);
});

test('empty selection still produces a valid skeleton program', () => {
  const g = emitGrbl([], {});
  assert.ok(g.includes('G21'));
  assert.ok(g.trimEnd().endsWith('M30'));
});
