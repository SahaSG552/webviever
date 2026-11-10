// tools/xml-panel-holes.mjs — все отверстия панели эталона.
//
// Запуск: node tools/xml-panel-holes.mjs <file.model.xml> <panelUid>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = (p) => pathToFileURL(path.join(here, p)).href;
const { readCp1251, parseTree, allNodes } = await import(mod('xmltree.mjs'));

const argv = process.argv.slice(2);
const file = argv[0];
const want = argv[1];
const tree = parseTree(readCp1251(file));

for (const n of allNodes(tree)) {
  if (n.tag !== 'node' || n.attrs.type !== 'panel') continue;
  if (String(n.attrs.uid) !== String(want)) continue;
  let th = 16;
  for (const k of n.kids) if (k.tag === 'panel' && k.attrs.thickness !== undefined) th = Number(k.attrs.thickness);
  console.log(`панель uid=${n.attrs.uid} "${n.attrs.name ?? ''}" thickness=${th}`);
  const holes = [];
  (function collect(x) {
    for (const k of x.kids) { if (k.tag === 'h') holes.push(k.attrs); collect(k); }
  })(n);
  const byDz = new Map();
  for (const h of holes) {
    const k = `dz=${h.dz ?? '?'} z=${h.z} mode=${h.mode ?? '?'} d=${h.d}`;
    byDz.set(k, (byDz.get(k) || 0) + 1);
  }
  for (const [k, c] of [...byDz.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ×${c} ${k}`);
  console.log(`  всего отверстий: ${holes.length}`);
}
