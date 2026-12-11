// tools/b3d-build.test.mjs - headless CLI: model.xml -> .b3d -> verify.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, 'b3d-build.mjs');
const SAMPLE = path.join(HERE, '..', 'public', 'samples', 'Test.model.xml');

function run(args) {
  try {
    const out = execFileSync('node', [CLI, ...args], { encoding: 'utf8' });
    return { code: 0, json: JSON.parse(out.trim().split('\n').pop()) };
  } catch (e) {
    const text = String(e.stdout || '');
    return { code: e.status ?? 1, json: text.trim() ? JSON.parse(text.trim().split('\n').pop()) : null };
  }
}

test('b3d-build: Test.model.xml builds a verified .b3d', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b3d-build-'));
  const out = path.join(dir, 'out.b3d');
  const r = run(['--in', SAMPLE, '--out', out]);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  assert.equal(r.json.ok, true);
  assert.equal(r.json.mode, 'native');
  assert.ok(fs.existsSync(out), 'file written');
  const back = readB3dSync(new Uint8Array(fs.readFileSync(out)));
  assert.ok(back.model.root, 'output parses back');
});

test('b3d-build: patch mode against its own .b3d verifies (pos quantization tolerated)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b3d-build-'));
  const out = path.join(dir, 'patched.b3d');
  const src = path.join(HERE, '..', 'public', 'samples', 'Test.b3d');
  const r = run(['--in', src, '--out', out, '--mode', 'patch']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  assert.equal(r.json.mode, 'patch');
  assert.ok(fs.existsSync(out));
});

test('b3d-build: missing input is an honest failure', () => {
  const r = run(['--in', path.join(os.tmpdir(), 'no-such-file-xyz.xml'), '--out', path.join(os.tmpdir(), 'x.b3d')]);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.ok(r.json.errors.length > 0);
});

test('b3d-build: usage without args fails', () => {
  const r = run([]);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
});
