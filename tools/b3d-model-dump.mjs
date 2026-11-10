// tools/b3d-model-dump.mjs — дамп записей ТИПА из дерева модели (не из всего файла).
//
// Запуск:
//   node tools/b3d-model-dump.mjs <file.b3d> --code 9000 [--limit 3] [--deep]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex, classCodeOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const file = argv[0];
const CODE = arg('--code', '9000');
const LIMIT = Number(arg('--limit', '3'));
const DEEP = argv.includes('--deep');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const f = (v) => (Math.round(v * 1000) / 1000);

function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      extra = pr && pr.length ? ` blob ${pr.length} прим.` : ` blob[${k.raw.length}]`;
    } else if (k.type === 6) {
      extra = ` = ${JSON.stringify(String(k.v).slice(0, 60))}`;
    } else if (k.type === 0) {
      extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    } else if (k.v !== null && k.v !== undefined) {
      extra = ` = ${typeof k.v === 'number' ? f(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (DEEP && k.type === 0 && depth < 3) dumpRec(k, ind + '  ', depth + 1);
  }
}

// обход дерева модели
const kids0 = (roots && roots[0] && roots[0].kids) || [];
const mi = modelRootIndex(roots, {});
const branch = mi >= 0 ? kids0[mi] : null;
const found = [];
const visit = (rec, depth, pathStr) => {
  const code = classCodeOf(rec);
  if (code !== null && String(code) === CODE) found.push({ rec, depth, pathStr });
  const lk = childListKid(rec);
  if (lk) for (const c2 of lk.kids) visit(c2, depth + 1, pathStr + '/' + (rec.name || '?'));
};
if (branch) for (const c2 of branch.kids || []) visit(c2, 1, branch.name || '?');

console.log(`${path.basename(file)}: в модели записей с кодом ${CODE} — ${found.length}`);
for (const { rec, depth, pathStr } of found.slice(0, LIMIT)) {
  console.log(`\n===== код ${CODE} (${objectType(rec)}) глубина ${depth} путь ${pathStr} =====`);
  dumpRec(rec, '  ', 0);
}
