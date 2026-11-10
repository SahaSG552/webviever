// tools/b3d-datum-stat.mjs — datum крепежа (эталон) ↔ факт сверления.
//
// Запуск: node tools/b3d-datum-stat.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));
const { readCp1251, parseTree, allNodes } = await import(pathToFileURL(path.join(PROJECT, 'tools', 'xmltree.mjs')).href);

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const stat = new Map();

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) { continue; }
  const fastRecs = new Map();
  {
    const branch = (roots[0].kids || [])[4];
    const visit = (rec) => {
      if (R.objectType(rec) === 'fastener') { const u = R.uidOf(rec); if (u !== undefined) fastRecs.set(String(u), rec); }
      const lk = R.childListKid(rec); if (lk) for (const ch of lk.kids) visit(ch);
    };
    if (branch) for (const ch of branch.kids) visit(ch);
  }
  const tree = parseTree(readCp1251(xmlPath));
  const datum = new Map(); const drilled = new Set();
  for (const n of allNodes(tree)) {
    if (n.tag === 'node' && n.attrs.type === 'fastener' && n.attrs.uid !== undefined) {
      for (const k of n.kids) if (k.tag === 'fast' && k.attrs.datum !== undefined) datum.set(String(n.attrs.uid), Number(k.attrs.datum));
    }
    if (n.tag === 'h' && n.attrs.src === 'engine' && n.attrs.fast !== undefined) drilled.add(String(n.attrs.fast));
  }
  const cat = R.fastenerCatalog(roots);
  for (const [uid, rec] of fastRecs) {
    const parts = R.formPartsOf(cat, rec);
    if (!parts || !parts.length) continue;
    if (!datum.has(uid)) continue;
    const key = String(datum.get(uid));
    if (!stat.has(key)) stat.set(key, { d: 0, n: 0, exN: [], exD: [] });
    const s = stat.get(key);
    if (drilled.has(uid)) { s.d++; if (s.exD.length < 4) s.exD.push(`${f}:${uid}`); }
    else { s.n++; if (s.exN.length < 4) s.exN.push(`${f}:${uid}`); }
  }
}

for (const [k, s] of [...stat.entries()].sort()) {
  const tot = s.d + s.n;
  console.log(`datum=${k}  сверлилось ${s.d} / не ${s.n}  (${Math.round((s.d / tot) * 1000) / 10} %)`);
  console.log(`     сверлились: ${s.exD.join(', ')}`);
  console.log(`     НЕ сверлились: ${s.exN.join(', ')}`);
}
