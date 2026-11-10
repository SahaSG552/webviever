// tools/b3d-thickness-hyp.mjs — проверка гипотез о поле толщины панели.
//
// Для каждой панели модели собирает числовые прямые дети записи и ищет,
// какое поле совпадает с эталонной толщиной (model.xml). Печатает статистику
// по именам полей-кандидатов.
//
// Запуск: node tools/b3d-thickness-hyp.mjs [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelPanelRecs(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    if (objectType(rec) === 'panel') out.push(rec);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

function refPanels(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const panelRe = /<panel\b([^>]*)>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) out.push(attrsOf(pm[1]));
  return out;
}

// статистика: имя поля → (совпало с толщиной, всего встреч)
const byName = new Map();
const byFile = new Map();   // файл → {имя: {eq, total, bad}}
let panels = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let recs;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    recs = modelPanelRecs(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);
  const ff = {};
  for (let i = 0; i < Math.min(recs.length, refs.length); i++) {
    const th = Number(refs[i].thickness ?? 0);
    if (!(th > 0)) continue;
    panels++;
    const nums = (recs[i].kids || []).filter((k) => typeof k.v === 'number' && k.v > 0 && k.v <= 200);
    for (const k of nums) {
      const key = k.name || '?';
      let st = byName.get(key);
      if (!st) { st = { total: 0, eq: 0 }; byName.set(key, st); }
      st.total++;
      const ok = Math.abs(k.v - th) < 0.01;
      if (ok) st.eq++;
      let fs2 = ff[key];
      if (!fs2) { fs2 = { total: 0, eq: 0 }; ff[key] = fs2; }
      fs2.total++;
      if (ok) fs2.eq++;
    }
  }
  byFile.set(base, ff);
}

console.log(`панелей с эталонной толщиной: ${panels}`);
console.log('\nимя поля → совпадений с толщиной / всего встреч');
for (const [k, v] of [...byName].sort((a, b) => b[1].eq - a[1].eq)) {
  if (v.total < 3) continue;
  console.log(`  ${k.padEnd(18)} ${String(v.eq).padStart(5)} / ${String(v.total).padStart(5)}`);
}

console.log('\n=== пофайлово: где поле встречается и всегда ли совпадает с толщиной ===');
for (const [base, ff] of [...byFile].sort()) {
  const rows = Object.entries(ff).filter(([, v]) => v.total >= 3);
  if (!rows.length) continue;
  const good = rows.filter(([, v]) => v.eq === v.total);
  const bad = rows.filter(([, v]) => v.eq !== v.total);
  console.log(`  ${base}: всегда-совпадает [${good.map(([k, v]) => `${k}:${v.eq}/${v.total}`).join(', ')}]` +
    (bad.length ? `  РАСХОЖДЕНИЕ [${bad.map(([k, v]) => `${k}:${v.eq}/${v.total}`).join(', ')}]` : ''));
}
