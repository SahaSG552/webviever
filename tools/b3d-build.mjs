#!/usr/bin/env node
// tools/b3d-build.mjs - headless build: model.xml/.b3d -> .b3d + round-trip verify.
// Lets an agent (or CI) assemble and check a .b3d without an open browser tab:
// reader/writer are pure ESM and already run in node.
//
//   node tools/b3d-build.mjs --in model.model.xml --out out.b3d [--mode native|patch] [--template base.b3d] [--force]
//
// Exit codes: 0 - written and verified; 1 - verification failed (file NOT
// written unless --force) or usage/io error. One JSON object on stdout.

import fs from 'node:fs';
import path from 'node:path';
import { DOMParser } from 'linkedom';
import { parseBazisXml } from '../src/parse.js';
import { readB3dSync } from '../src/b3d/readb3d.js';
import { saveB3dBytes, verifyB3dRoundTrip } from '../src/b3d/save.js';

globalThis.DOMParser = DOMParser;

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
};
const has = (name) => argv.includes('--' + name);

function decodeXml(bytes) {
  // model.xml from Bazis is windows-1251; utf8 with BOM/fatal check first.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1251').decode(bytes); }
}

function fail(obj, code = 1) {
  console.log(JSON.stringify(obj));
  process.exit(code);
}

const input = opt('in', '');
const out = opt('out', '');
if (!input || !out) {
  fail({ ok: false, errors: ['нужны --in <файл> и --out <файл>'] });
}
const mode = opt('mode', 'native') === 'patch' ? 'patch' : 'native';
const force = has('force');

let model;
let template = null;
try {
  const bytes = new Uint8Array(fs.readFileSync(input));
  if (/\.b3d$/i.test(input)) {
    model = readB3dSync(bytes).model;
    template = bytes;   // own file is the patch base
  } else {
    model = parseBazisXml(decodeXml(bytes));
    if (!model || !model.root) throw new Error('в файле нет модели');
  }
  const tplPath = opt('template', '');
  if (tplPath) template = new Uint8Array(fs.readFileSync(tplPath));
} catch (e) {
  fail({ ok: false, errors: [String((e && e.message) || e)] });
}

let res;
try {
  res = saveB3dBytes(model, {
    template,
    dirty: true,
    mode,
    name: path.basename(out),
  });
} catch (e) {
  fail({ ok: false, errors: [String((e && e.message) || e)], losses: [] });
}

const check = (() => {
  try { return verifyB3dRoundTrip(model, res.bytes, res.mode === 'patch' ? { native: false, posEps: 1e-3 } : {}); }
  catch (e) { return { ok: false, errors: [String((e && e.message) || e)], warnings: [] }; }
})();

const report = {
  ok: !!check.ok,
  mode: res.mode || mode,
  reused: !!res.reused,
  losses: res.losses || [],
  warnings: [...(res.warnings || []), ...(check.warnings || [])],
  errors: check.errors || [],
  panels: check.panels ?? null,
  fasteners: check.fasteners ?? null,
  bytes: res.bytes.length,
  out: force || check.ok ? out : null,
};

if (!check.ok && !force) {
  fail(report);
}
try {
  fs.writeFileSync(out, res.bytes);
} catch (e) {
  fail({ ...report, ok: false, errors: [...report.errors, String((e && e.message) || e)] });
}
console.log(JSON.stringify(report));
