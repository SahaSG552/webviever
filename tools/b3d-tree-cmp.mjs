// tools/b3d-tree-cmp.mjs — ПОЭЛЕМЕНТНАЯ сверка дерева импорта .b3d с эталонным model.xml.
//
// Сравниваются: тип, имя (в cp1251-lossy-виде), uid, локальные pos/quat,
// артикул, обозначение, число детей.
//
// Запуск: node tools/b3d-tree-cmp.mjs <file.b3d> <file.model.xml> [--all]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { refTree, compareTrees } from './refcmp.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const b3dFile = process.argv[2];
const xmlFile = process.argv[3];

const buf = new Uint8Array(fs.readFileSync(b3dFile));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const { root } = toViewerModel(tree.roots);

const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlFile));
const ref = refTree(xml);

const problems = [];
const nodes = compareTrees(root, ref, (kind, p, detail) => {
  problems.push(`${p}: ${kind}${detail ? ' ' + detail : ''}`);
});

console.log(`=== ${path.basename(b3dFile)} vs ${path.basename(xmlFile)}`);
console.log(`  узлов ${nodes}, расхождений: ${problems.length}`);
const byKind = new Map();
for (const p of problems) {
  const k = p.replace(/^[^:]*: /, '').replace(/: .*$/, '');
  byKind.set(k, (byKind.get(k) || 0) + 1);
}
for (const [k, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`    ${n}× ${k}`);
for (const p of problems.slice(0, 25)) console.log('    ' + p);
