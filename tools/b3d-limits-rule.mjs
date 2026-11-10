// tools/b3d-limits-rule.mjs — ПРОВЕРКА правила «после последнего t0 — первые три f64».
//
// Правило (выведено по раскладкам, tools/b3d-limits-layout.mjs):
//   у записи limits (класс 1001) поля идут: [мелочь…] ПОД-ОБЪЕКТЫ (t0) [Width Height Depth] [мелочь…]
//   ⇒ Width/Height/Depth = первые три f64-поля ПОСЛЕ последнего прямого ребёнка типа 0.
//
// Запуск: node tools/b3d-limits-rule.mjs [--maxmb N] [--only A,B]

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

function modelRecords(roots) {
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const c of lk.kids) visit(c);
  };
  if (branch) for (const c of branch.kids || []) visit(c);
  return out;
}

function refLimits(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node type="limits"([^>]*)>([\s\S]*?)<\/node>/g)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const body = /<body\b([^>]*)>/.exec(m[2]);
    const b = {};
    if (body) for (const a of body[1].matchAll(/([\w-]+)="([^"]*)"/g)) b[a[1]] = a[2];
    out.push({ name: attrs.name || '', w: Number(b.w), h: Number(b.h), d: Number(b.d) });
  }
  return out;
}

/** Правило: первые три f64 после последнего t0-ребёнка. */
export function tripleOf(rec) {
  const kids = (rec && rec.kids) || [];
  let lastT0 = -1;
  kids.forEach((k, i) => { if (k.type === 0) lastT0 = i; });
  const out = [];
  for (let i = Math.max(lastT0 + 1, 0); i < kids.length && out.length < 3; i++) {
    const k = kids[i];
    if ((k.type === 5 || k.type === 10) && typeof k.v === 'number') out.push(k.v);
    else if (k.type !== 0) break;    // после первой f64-серии — стоп (слот не тот)
  }
  return out.length === 3 ? out : null;
}

const f = (v) => (Math.round(v * 1000) / 1000);
let total = 0, bad = 0, noTriple = 0;
const badNames = new Map();
const nameStat = new Map();

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let nodes;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    nodes = modelRecords(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refLimits(xml);
  const ours = nodes.filter((n) => n.type === 'limits');
  let fileBad = 0;
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    total++;
    const t = tripleOf(ours[i].rec);
    const y = refs[i];
    if (!t) { noTriple++; fileBad++; continue; }
    const ok = Math.abs(t[0] - y.w) < 0.01 && Math.abs(t[1] - y.h) < 0.01 && Math.abs(t[2] - y.d) < 0.01;
    if (!ok) {
      bad++; fileBad++;
      const k = `${y.name}: ${f(t[0])}×${f(t[1])}×${f(t[2])} ≠ ${y.w}×${y.h}×${y.d}`;
      badNames.set(k, (badNames.get(k) || 0) + 1);
    }
    // статистика по именам
    if (!nameStat.has(y.name)) nameStat.set(y.name, { n: 0, ex: '' });
    const s = nameStat.get(y.name);
    s.n++;
    if (!s.ex) s.ex = `w=${y.w} h=${y.h} d=${y.d}`;
  }
  console.log(`${base}: limits ${ours.length} / эталон ${refs.length} — расхождений ${fileBad}`);
}

console.log(`\nВСЕГО пар ${total}; расхождений ${bad}; без тройки ${noTriple}`);
if (badNames.size) {
  console.log('\n--- примеры расхождений ---');
  for (const [k, v] of [...badNames].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ×${v}  ${k}`);
}
console.log('\n--- имена limits ---');
for (const [k, v] of [...nameStat].sort((a, b) => b[1].n - a[1].n)) console.log(`  «${k}» ×${v.n}  ${v.ex}`);
