// tools/b3d-fast-props.mjs — корреляция свойств записи крепежа с тем,
// сверлил ли Базис его отверстия.
//
// Для каждого крепежа с формой собираем «экспортные» поля записи (без
// Color/Mat/Weight/FastID/Elastic/F*) и сопоставляем с фактом сверления
// в эталоне (наличие src="engine"-отверстий с этим fast=).
//
// Запуск: node tools/b3d-fast-props.mjs [--dir <каталог>] [--maxmb N]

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

const SKIP = new Set(['Color', 'Mat', 'Weight', 'FastID', 'Elastic']);

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const props = new Map();     // «имя=значение» → {drilled, not, exD, exN}
const formStats = new Map(); // имя формы → {drilled, not}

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

  // крепежи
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
  // сверлённые
  const drilled = new Set();
  const tree = parseTree(readCp1251(xmlPath));
  for (const n of allNodes(tree)) {
    if (n.tag === 'h' && n.attrs.src === 'engine' && n.attrs.fast !== undefined) drilled.add(String(n.attrs.fast));
  }
  const cat = R.fastenerCatalog(roots);

  for (const [uid, rec] of fastRecs) {
    const parts = R.formPartsOf(cat, rec);
    if (!parts || !parts.length) continue;
    const isD = drilled.has(uid);
    // свойства записи
    for (const k of rec.kids || []) {
      if (SKIP.has(k.name)) continue;
      if (k.name && /^F\d+$/.test(k.name)) continue;
      if (k.type === 0) continue;                 // под-объекты
      if (typeof k.v !== 'number') continue;
      if (Math.abs(k.v) > 1e7) continue;         // веса/хэши
      const key = `${k.name}=${k.v}`;
      if (!props.has(key)) props.set(key, { d: 0, n: 0, exD: [], exN: [] });
      const s = props.get(key);
      if (isD) { s.d++; if (s.exD.length < 2) s.exD.push(`${f}:${uid}`); }
      else { s.n++; if (s.exN.length < 2) s.exN.push(`${f}:${uid}`); }
    }
    // имя формы
    const nm = R.formNameOf(rec.kids && rec.kids.find((x) => x.type === 0 && (x.kids || []).length) || {}) ;
    const fname = parts.__name || '';
    void nm; void fname;
  }
}

console.log('=== свойство → сверлилось / не сверлилось ===');
const rows = [...props.entries()].filter(([, s]) => s.d + s.n >= 5);
for (const [k, s] of rows.sort((a, b) => (b[1].d + b[1].n) - (a[1].d + a[1].n))) {
  const tot = s.d + s.n;
  const pct = Math.round((s.d / tot) * 1000) / 10;
  console.log(`  ${k.padEnd(28)} сверлилось ${String(s.d).padStart(6)} / не ${String(s.n).padStart(5)}  (${pct} %)`);
}
