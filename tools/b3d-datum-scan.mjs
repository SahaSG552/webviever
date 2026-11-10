// tools/b3d-datum-scan.mjs — сверка «упакованное свойство крепежа» ↔ datum эталона.
//
// 4-е поле записи крепежа (индекс 3) — упакованное в байты свойство.
// Проверяем, какой байт несёт DatumMode (в эталоне <fast datum="…">) и
// совпадает ли «не сверлится» с datum=1.
//
// Запуск: node tools/b3d-datum-scan.mjs [--dir <каталог>]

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
const byDatum = new Map();    // «значение свойства» → {datum, drilled, not}
const byByte = new Map();     // «байт N: значение» → сверлилось/не

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }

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
  const tree = parseTree(readCp1251(xmlPath));
  const datum = new Map();
  const drilled = new Set();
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
    const kids = rec.kids || [];
    // 4-е поле записи — упакованное свойство (тип int32)
    const packed = kids[3];
    const v = packed && typeof packed.v === 'number' ? packed.v : null;
    const d = datum.has(uid) ? datum.get(uid) : null;
    const isD = drilled.has(uid);
    if (v === null || d === null) continue;
    const key = String(v);
    if (!byDatum.has(key)) byDatum.set(key, { d: 0, n: 0, datums: new Map() });
    const s = byDatum.get(key);
    s[isD ? 'd' : 'n']++;
    s.datums.set(d, (s.datums.get(d) || 0) + 1);
    // разбор по байтам
    const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    for (let i = 0; i < 4; i++) {
      const kk = `байт${i}(${i === 0 ? 'старш' : i === 3 ? 'младш' : i})=${b[i]}`;
      if (!byByte.has(kk)) byByte.set(kk, { d: 0, n: 0, datums: new Map() });
      const sb = byByte.get(kk);
      sb[isD ? 'd' : 'n']++;
      sb.datums.set(d, (sb.datums.get(d) || 0) + 1);
    }
  }
}

console.log('=== значение свойства → datum / сверление ===');
for (const [k, s] of [...byDatum.entries()].sort((a, b) => (b[1].d + b[1].n) - (a[1].d + a[1].n))) {
  const dm = [...s.datums.entries()].map(([d, n]) => `d${d}:${n}`).join(' ');
  const tot = s.d + s.n;
  console.log(`  ${k.padEnd(12)} сверлилось ${String(s.d).padStart(6)} / не ${String(s.n).padStart(5)} (${Math.round((s.d / tot) * 1000) / 10} %)  datum: ${dm}`);
}
console.log('\n=== по байтам ===');
for (const [k, s] of [...byByte.entries()].sort((a, b) => (b[1].d + b[1].n) - (a[1].d + a[1].n))) {
  const dm = [...s.datums.entries()].map(([d, n]) => `d${d}:${n}`).join(' ');
  const tot = s.d + s.n;
  if (tot < 20) continue;
  console.log(`  ${k.padEnd(18)} сверлилось ${String(s.d).padStart(6)} / не ${String(s.n).padStart(5)} (${Math.round((s.d / tot) * 1000) / 10} %)  datum: ${dm}`);
}
