#!/usr/bin/env node
// tools/dxf-export.mjs - выгрузка деталей в DXF для ЧПУ/раскроя (по одной детали на файл).
//
//   node tools/dxf-export.mjs <model.b3d|model.model.xml> --out <dir>
//
// Имена файлов: <поз>-<обозначение/имя>.dxf (уникальные детали из collectDrawing,
// количество — в JSON-отчёте). Один JSON на stdout, код выхода 0/1.

import fs from 'node:fs';
import path from 'node:path';
import { DOMParser } from 'linkedom';
import { parseBazisXml } from '../src/parse.js';
import { readB3dSync } from '../src/b3d/readb3d.js';
import { collectDrawing } from '../src/draw/collect.js';
import { panelToDxf } from '../src/draw/dxf.js';

globalThis.DOMParser = DOMParser;

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
};

function fail(obj) {
  console.log(JSON.stringify(obj));
  process.exit(1);
}

function decodeXml(bytes) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1251').decode(bytes); }
}

const input = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--out');
const outDir = opt('out', '');
if (!input || !outDir) fail({ ok: false, errors: ['нужны <файл модели> и --out <папка>'] });

let model;
try {
  const bytes = new Uint8Array(fs.readFileSync(input));
  model = /\.b3d$/i.test(input) ? readB3dSync(bytes).model : parseBazisXml(decodeXml(bytes));
  if (!model || !model.root) throw new Error('в файле нет модели');
} catch (e) {
  fail({ ok: false, errors: [String((e && e.message) || e)] });
}

const sanitize = (s) => String(s || 'part').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'part';

let doc;
try {
  doc = collectDrawing(model);
} catch (e) {
  fail({ ok: false, errors: [String((e && e.message) || e)] });
}

try {
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const part of doc.parts || []) {
    const name = `${part.pos}-${sanitize(part.desig || part.name || 'part')}.dxf`;
    const full = path.join(outDir, name);
    fs.writeFileSync(full, panelToDxf(part.panel), 'utf8');
    files.push({ file: full, pos: part.pos, qty: part.qty, desig: part.desig || '', name: part.name || '' });
  }
  console.log(JSON.stringify({ ok: true, files, count: files.length }));
} catch (e) {
  fail({ ok: false, errors: [String((e && e.message) || e)] });
}
