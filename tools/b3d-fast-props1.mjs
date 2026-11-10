// tools/b3d-fast-props1.mjs — свойства крепежей ОДНОГО файла ↔ факт сверления.
//
// Имена полей внутри файла стабильны, поэтому статистика считается по файлу.
//
// Запуск: node tools/b3d-fast-props1.mjs <file.b3d> [--limit N]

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
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const SKIP = new Set(['Color', 'Mat', 'Weight', 'FastID', 'Elastic']);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const fastRecs = new Map();
{
  const branch = (roots[0].kids || [])[4];
  const visit = (rec) => {
    if (R.objectType(rec) === 'fastener') {
      const uid = R.uidOf(rec);
      if (uid !== undefined) fastRecs.set(String(uid), rec);
    }
    const lk = R.childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids) visit(ch);
}
const drilled = new Set();
const tree = parseTree(readCp1251(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
for (const n of allNodes(tree)) {
  if (n.tag === 'h' && n.attrs.src === 'engine' && n.attrs.fast !== undefined) drilled.add(String(n.attrs.fast));
}
const cat = R.fastenerCatalog(roots);

const props = new Map();
const rows = [];
for (const [uid, rec] of fastRecs) {
  const parts = R.formPartsOf(cat, rec);
  if (!parts || !parts.length) continue;
  const isD = drilled.has(uid);
  const nm = R.nameKid(rec);
  const vals = [];
  for (const k of rec.kids || []) {
    if (SKIP.has(k.name)) continue;
    if (k.name && /^F\d+$/.test(k.name)) continue;
    if (k.type === 0 || typeof k.v !== 'number') continue;
    vals.push(`${k.name}=${k.v}`);
    const key = `${k.name}=${k.v}`;
    if (!props.has(key)) props.set(key, { d: 0, n: 0 });
    props.get(key)[isD ? 'd' : 'n']++;
  }
  rows.push({ uid, isD, name: nm ? String(nm.v).split(/[\r\n]/)[0] : '', vals });
}

console.log(`крепежей с формой ${rows.length}, из них с engine-отверстиями ${rows.filter((r) => r.isD).length}\n`);
console.log('=== свойство → сверлилось / не ===');
for (const [k, s] of [...props.entries()].sort((a, b) => (b[1].d + b[1].n) - (a[1].d + a[1].n))) {
  const tot = s.d + s.n;
  if (tot < 2) continue;
  console.log(`  ${k.padEnd(26)} сверлилось ${String(s.d).padStart(5)} / не ${String(s.n).padStart(4)}  (${Math.round((s.d / tot) * 1000) / 10} %)`);
}
console.log('\n=== НЕ сверлившиеся (первые 20) ===');
for (const r of rows.filter((x) => !x.isD).slice(0, 20)) {
  console.log(`  uid=${r.uid} "${r.name}" ${r.vals.join(' ')}`);
}
console.log('\n=== сверлившиеся (первые 10) ===');
for (const r of rows.filter((x) => x.isD).slice(0, 10)) {
  console.log(`  uid=${r.uid} "${r.name}" ${r.vals.join(' ')}`);
}
