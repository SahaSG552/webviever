// tools/b3d-limits-geom.mjs — сверка ГЕОМЕТРИИ limits с эталонными габаритами.
//
// Для каждой пары (наша запись limits ↔ эталонный <node type="limits">):
//   • наша локальная геометрия: коробка 0..w × 0..h × 0..d (по правилу limitsDims);
//   • эталон: gmin/gmax (локальный габарит объекта в Базисе) и gabmin/gabmax (глобальный).
//
// Проверяем: совпадает ли локальный габарит (0..w,0..h,0..d) с эталонным gmin/gmax,
// и какие имена объектов дают расхождение.
//
// Запуск: node tools/b3d-limits-geom.mjs [--maxmb N] [--only A,B]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex, limitsDims } = await import(mod('roles.js'));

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

/** Эталонные limits: пары (node-атрибуты, body-атрибуты). */
function refLimits(xml) {
  const out = [];
  const re = /<node type="limits"([^>]*)>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const tail = xml.slice(m.index + m[0].length, m.index + m[0].length + 500);
    const bm = /<body\b([^>]*)>/.exec(tail);
    const body = {};
    if (bm) for (const a of bm[1].matchAll(/([\w-]+)="([^"]*)"/g)) body[a[1]] = a[2];
    out.push({ attrs, body });
  }
  return out;
}

const v3 = (s) => (s || '0;0;0').split(';').map(Number);
const f = (v) => (Math.round(v * 1000) / 1000);
let tot = 0, ok = 0;
const diff = new Map();
const shapeStat = new Map();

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
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    tot++;
    const d = limitsDims(ours[i].rec);
    const r = refs[i];
    if (!d) { diff.set('нет размеров', (diff.get('нет размеров') || 0) + 1); continue; }
    const gmin = v3(r.attrs.gmin), gmax = v3(r.attrs.gmax);
    const ourMax = [d.w, d.h, d.d];
    const same = Math.abs(gmax[0] - ourMax[0]) < 0.02 && Math.abs(gmax[1] - ourMax[1]) < 0.02 && Math.abs(gmax[2] - ourMax[2]) < 0.02;
    const shape = `${d.w > 0 ? 1 : 0}${d.h > 0 ? 1 : 0}${d.d > 0 ? 1 : 0}`;
    if (!shapeStat.has(shape)) shapeStat.set(shape, { n: 0, ok: 0, names: new Map() });
    const s = shapeStat.get(shape);
    s.n++;
    if (same) { s.ok++; ok++; } else {
      const nm = r.attrs.name || '?';
      if (!s.names.has(nm)) s.names.set(nm, { n: 0, ex: '' });
      const ns = s.names.get(nm);
      ns.n++;
      if (!ns.ex) ns.ex = `наша коробка ${f(d.w)}×${f(d.h)}×${f(d.d)}, эталон gmax ${gmax.join(';')}`;
      const key = `${nm}`;
      diff.set(key, (diff.get(key) || 0) + 1);
    }
  }
}

console.log(`пар ${tot}; локальный габарит совпал с gmin/gmax: ${ok} (${((ok / tot) * 100).toFixed(1)} %)`);
console.log('\n=== по форме (w>0 h>0 d>0) ===');
for (const [shape, s] of [...shapeStat].sort()) {
  console.log(`  ${shape}: ${s.ok}/${s.n} совпали`);
  for (const [nm, ns] of s.names) console.log(`      «${nm}» ×${ns.n} — ${ns.ex}`);
}
