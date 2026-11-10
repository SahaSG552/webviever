// tools/b3d-form-by-name.mjs — сырой дамп записей деталей формы по ИМЕНИ формы.
//
// Запуск: node tools/b3d-form-by-name.mjs <file.b3d> "<имя формы>" [--all-forms]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const want = argv[1];
const ALL = argv.includes('--all-forms');
const REC = argv.includes('--rec');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const branch = R.drillBranch(roots[0].kids);
if (!branch) { console.log('ветка каталога не найдена'); process.exit(0); }

const dumpDetail = (e) => {
  const kids = e.kids || [];
  const parts = kids.map((k, i) => {
    const v = k.v === undefined ? '' : (typeof k.v === 'number' ? k.v : JSON.stringify(k.v));
    return `[${i}]${k.name || '?'}:${k.type}=${v}`;
  });
  return `    ${parts.join(' ')}`;
};

for (const rec of branch.kids || []) {
  const nm = R.formNameOf(rec);
  if (!ALL && (!nm || !String(nm).includes(want))) continue;
  const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter((f) => typeof f.v === 'number').length >= 7));
  if (!scale) continue;
  const details = (scale.kids || []).filter((e) => (e.kids || []).filter((f) => typeof f.v === 'number').length >= 7);
  if (!details.length) continue;
  console.log(`\n=== форма «${nm}»  деталей ${details.length}  (поле Scale: ${scale.name})`);
  if (REC) {
    console.log('  поля записи формы:');
    for (const k of rec.kids || []) {
      if (k === scale) continue;
      const kids = k.kids || [];
      let extra = '';
      if (k.type === 0 && kids.length) extra = ' → {' + kids.map((x) => `${x.name}:${x.type}`).join(',') + '}';
      else if (k.type !== 0) extra = ' = ' + (typeof k.v === 'number' ? k.v : JSON.stringify(String(k.v).slice(0, 40)));
      console.log(`    ${k.name}:t${k.type}${extra}`);
    }
  }
  for (const e of details) console.log(dumpDetail(e));
}
