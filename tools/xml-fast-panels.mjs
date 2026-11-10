// tools/xml-fast-panels.mjs — по крепежу: в какие панели он сверлился,
// с координатами и направлениями отверстий.
//
// Запуск: node tools/xml-fast-panels.mjs <file.model.xml> <uid> [<uid> ...]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = (p) => pathToFileURL(path.join(here, p)).href;
const { readCp1251, parseTree, allNodes, ancestors } = await import(mod('xmltree.mjs'));

const argv = process.argv.slice(2);
const file = argv[0];
const uids = new Set(argv.slice(1).map(String));
const tree = parseTree(readCp1251(file));

for (const n of allNodes(tree)) {
  if (n.tag !== 'node' || n.attrs.type !== 'panel') continue;
  const holes = [];
  (function collect(x) {
    for (const k of x.kids) { if (k.tag === 'h') holes.push(k.attrs); collect(k); }
  })(n);
  let th = 16;
  for (const k of n.kids) if (k.tag === 'panel' && k.attrs.thickness !== undefined) th = Number(k.attrs.thickness);
  const mine = holes.filter((h) => h.fast !== undefined && uids.has(String(h.fast)));
  if (!mine.length) continue;
  console.log(`\nпанель uid=${n.attrs.uid} name="${n.attrs.name ?? ''}" th=${th}`);
  for (const h of mine) {
    console.log(`   fast=${h.fast} x=${h.x} y=${h.y} z=${h.z} d=${h.d} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
  }
}
