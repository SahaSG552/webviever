// tools/draw.dxf.test.mjs - DXF export of one panel (contour + holes).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { panelToDxf } from '../src/draw/dxf.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const panel = {
  thickness: 16,
  contour: {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
      { t: 'arc', c: { x: 600, y: 100 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 200 }, r: 100, dir: true },
      { t: 'line', p1: { x: 600, y: 200 }, p2: { x: 0, y: 200 } },
      { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } },
    ],
  },
  holes: [
    { x: 100, y: 100, r: 2.5, depth: 12 },
    { x: 300, y: 100, d: 5, depth: 16 },
  ],
};

test('dxf: sections, entities and layers are present', () => {
  const dxf = panelToDxf(panel);
  assert.match(dxf, /SECTION\n2\nHEADER/);
  assert.match(dxf, /AC1009/);
  assert.match(dxf, /SECTION\n2\nENTITIES/);
  assert.match(dxf, /0\nEOF\n$/);
  assert.match(dxf, /8\nCUT\n/);
  assert.match(dxf, /8\nHOLES\n/);
});

test('dxf: contour lines, arc radius and hole circles', () => {
  const dxf = panelToDxf(panel);
  assert.equal((dxf.match(/\nLINE\n/g) || []).length, 3, 'three straight edges');
  assert.equal((dxf.match(/\nARC\n/g) || []).length, 1, 'one arc');
  assert.match(dxf, /40\n100\n/, 'arc radius');
  const circles = dxf.match(/\nCIRCLE\n/g) || [];
  assert.equal(circles.length, 2, 'two holes as circles');
  assert.match(dxf, /40\n2\.5\n/, 'hole radius from r and from d/2');
});

test('dxf CLI: Test.model.xml exports at least one part file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxf-export-'));
  const sample = path.join(HERE, '..', 'public', 'samples', 'Test.model.xml');
  const out = execFileSync('node', [path.join(HERE, 'dxf-export.mjs'), sample, '--out', dir], { encoding: 'utf8' });
  const report = JSON.parse(out.trim().split('\n').pop());
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.ok(report.count >= 1, 'at least one part');
  const first = report.files[0].file;
  assert.ok(fs.existsSync(first), 'dxf file written');
  assert.match(fs.readFileSync(first, 'utf8'), /ENTITIES/);
});
