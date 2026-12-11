// tools/b3d.save-losses.test.mjs - save path choice + honest loss list.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';
import { saveB3dBytes, verifyB3dRoundTrip, collectSaveLosses } from '../src/b3d/save.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

function sample(name) {
  const p = path.join(SAMPLES, name);
  return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
}

const q = { x: 0, y: 0, z: 0, w: 1 };
const rect = (w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ],
});

function modelWithLosses() {
  const panel = {
    uid: 2, type: 'panel', name: 'Side', artPos: '1', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
    notes: 'cut along grain',
    panel: {
      thickness: 16, mat: 'Laminate 16', contour: rect(600, 400),
      plastics: [{ mat: 'Gloss', front: 1 }],
      butts: [{ mat: 'Edge', elem: 0, cutIndex: 2, thick: 2, width: 19, len: 600 }],
      cuts: [{
        name: 'Groove', sign: 'Groove', type: '0', thick: 8, front: 0,
        pname: 'Fresa8', ptype: 3, off: 12,
        prof: rect(32, 8), traj: { ccw: true, elems: [{ t: 'line', p1: { x: 10, y: 10 }, p2: { x: 500, y: 10 } }] },
      }],
      holes: [],
    },
  };
  return { root: { uid: 1, type: 'root', children: [panel] }, article: {} };
}

test('losses: native path reports plastics, cut params, cutIndex, notes', () => {
  const losses = collectSaveLosses(modelWithLosses(), 'native');
  const text = losses.join('\n');
  assert.match(text, /пластик/);
  assert.match(text, /параметры не записаны/);
  assert.match(text, /pname/);
  assert.match(text, /ptype/);
  assert.match(text, /off/);
  assert.match(text, /привязкой к грани/);
  assert.match(text, /примечания/);
});

test('losses: patch path reports none (template records stay verbatim)', () => {
  assert.deepEqual(collectSaveLosses(modelWithLosses(), 'patch'), []);
});

test('save: native is the default and reports mode+losses', () => {
  const res = saveB3dBytes(modelWithLosses(), { name: 'x.b3d' });
  assert.equal(res.mode, 'native');
  assert.ok(res.losses.length >= 3, res.losses.join('; '));
});

test('save: patch without a template falls back to native WITH a note', () => {
  const res = saveB3dBytes(modelWithLosses(), { name: 'x.b3d', mode: 'patch' });
  assert.equal(res.mode, 'native');
  assert.ok(res.losses.some((l) => l.includes('патч недоступен')), res.losses.join('; '));
});

test('save: patch mode round-trips a real template file', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d', mode: 'patch' });
  assert.equal(res.mode, 'patch');
  const check = verifyB3dRoundTrip(model, res.bytes, { native: false });
  assert.equal(check.ok, true, check.errors.join('; '));
});
