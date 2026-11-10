// tools/xml-hole-modes.mjs — распределение engine-отверстий эталона по mode и dz.
//
// Запуск: node tools/xml-hole-modes.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = (p) => pathToFileURL(path.join(here, p)).href;
const { readCp1251, parseTree, allNodes } = await import(mod('xmltree.mjs'));

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.model.xml')).sort();
const stat = new Map();
let total = 0;
for (const f of files) {
  const tree = parseTree(readCp1251(path.join(DIR, f)));
  for (const n of allNodes(tree)) {
    if (n.tag !== 'h') continue;
    const src = n.attrs.src || '?';
    const key = `${src} mode=${n.attrs.mode ?? '-'} dz=${n.attrs.dz ?? '-'}`;
    stat.set(key, (stat.get(key) || 0) + 1);
    if (src === 'engine') total++;
  }
}
console.log(`engine-отверстий всего ${total}\n`);
for (const [k, n] of [...stat.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(34)} ×${n}`);
