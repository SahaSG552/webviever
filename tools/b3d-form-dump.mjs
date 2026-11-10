// tools/b3d-form-dump.mjs — сырой дамп записей деталей формы крепежа.
//
// Печатает все поля записи детали (с типами) и признаки:
//   • есть ли дочерняя группа «Measure» (такая деталь — не отверстие);
//   • какие поля несут радиус/глубину.
//
// Запуск: node tools/b3d-form-dump.mjs <file.b3d> [--fast <uid>] [--all]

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
const FAST = argv.includes('--fast') ? String(argv[argv.indexOf('--fast') + 1]) : null;
const ALL = argv.includes('--all');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

// дерево модели: крепёж → uid
const fastRecs = new Map();
{
  const branch = rootKids[4];
  const visit = (rec) => {
    const type = R.objectType(rec);
    if (type === 'fastener') {
      const uid = R.uidOf(rec);
      if (uid !== undefined) fastRecs.set(String(uid), rec);
    }
    const lk = R.childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids) visit(ch);
}

const branch = R.drillBranch(rootKids);
if (!branch) { console.log('ветка каталога не найдена'); process.exit(0); }

// формы: ключи → детали (сырые)
const forms = new Map();
for (const rec of branch.kids || []) {
  const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter((f) => typeof f.v === 'number').length >= 7));
  if (!scale) continue;
  const details = [];
  for (const e of scale.kids || []) {
    const nums = (e.kids || []).filter((x) => typeof x.v === 'number');
    if (nums.length < 7) continue;
    details.push(e);
  }
  if (!details.length) continue;
  const keys = [];
  for (const f of rec.kids || []) if (typeof f.v === 'number' && Math.abs(f.v) > 1000) keys.push(f.v);
  const nm = R.formNameOf(rec);
  if (nm !== undefined) { keys.push(nm); keys.push(String(nm).replace(/[\r\n].*$/s, '').trim()); }
  for (const k of keys) if (!forms.has(k)) forms.set(k, { rec, details, name: nm });
}

const dumpDetail = (e) => {
  const kids = e.kids || [];
  const parts = kids.map((k, i) => {
    const v = k.v === undefined ? '' : (typeof k.v === 'number' ? k.v : JSON.stringify(k.v));
    return `[${i}]${k.name || '?'}:${k.type}=${v}`;
  });
  const hasMeasureChild = kids.some((k) => k.type === 0 && k.name === 'Measure');
  const hasMeasureField = kids.some((k) => k.name === 'Measure' && typeof k.v === 'number');
  return `      ${parts.join(' ')}\n        → Measure-группа: ${hasMeasureChild ? 'да' : 'нет'}, Measure-поле: ${hasMeasureField ? 'да' : 'нет'}`;
};

let printed = 0;
for (const fastRec of fastRecs.values()) {
  const parts = R.formPartsOf(new Map([...forms].map(([k, v]) => [k, v.details])), fastRec);
  if (!parts) continue;
  const uid = R.uidOf(fastRec);
  if (FAST !== null && String(uid) !== FAST) continue;
  // найти сырые записи деталей этой формы
  let raw = null;
  for (const [, v] of forms) if (v.details === parts) { raw = v; break; }
  if (!raw) continue;
  console.log(`крепёж uid=${uid}  форма «${raw.name}»  деталей ${raw.details.length}`);
  for (const e of raw.details) console.log(dumpDetail(e));
  printed++;
  if (!ALL && printed >= 2) break;
}
if (!printed) console.log('ничего не найдено');
