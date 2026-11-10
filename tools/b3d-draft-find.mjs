// tools/b3d-draft-find.mjs — где в корпусе лежат size3d/auxline/line3d/contour3d
// и как устроена запись каждого типа (дамп одного примера на тип).
//
// Запуск: node tools/b3d-draft-find.mjs [--maxmb N] [--codes 9000,6000,8001,8100]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob } = await import(mod('geom.js'));
const { classCodeOf, childListKid, modelRootIndex, objectType } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const CODES = (arg('--codes', '9000,6000,8001,8100,1001,1004,4006')).split(',').map((s) => s.trim());

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const f3 = (v) => (Math.round(v * 1000) / 1000);
const samples = new Map();   // код → {rec, base}

function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      extra = pr && pr.length ? ` blob ${pr.length} прим.` : ` blob[${k.raw.length}]`;
    } else if (k.type === 6) {
      extra = ` = ${JSON.stringify(String(k.v).slice(0, 50))}`;
    } else if (k.type === 0) {
      extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    } else if (k.v !== null && k.v !== undefined) {
      extra = ` = ${typeof k.v === 'number' ? f3(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 2 && k.type === 0) dumpRec(k, ind + '  ', depth + 1);
  }
}

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  const cnt = new Map();
  const visit = (rec) => {
    const code = classCodeOf(rec);
    if (code !== null) {
      cnt.set(code, (cnt.get(code) || 0) + 1);
      if (CODES.includes(String(code)) && !samples.has(String(code))) samples.set(String(code), { rec, base });
    }
    const lk = childListKid(rec);
    if (lk) for (const c2 of lk.kids) visit(c2);
  };
  if (branch) for (const c2 of branch.kids || []) visit(c2);
  const interesting = CODES.filter((c) => cnt.get(Number(c)));
  if (interesting.length) {
    console.log(`${base}: ` + interesting.map((c) => `${c}×${cnt.get(Number(c))}`).join(' '));
  }
}

console.log('\n================ ПРИМЕРЫ ЗАПИСЕЙ ================');
for (const code of CODES) {
  const s = samples.get(code);
  if (!s) { console.log(`\n--- код ${code}: в дереве модели нет ---`); continue; }
  console.log(`\n--- код ${code} (${objectType(s.rec)}) из ${s.base} ---`);
  dumpRec(s.rec, '  ', 0);
}
