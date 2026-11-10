// tools/b3d-limits-layout.mjs — РАСКЛАДКА полей записей limits (класс 1001) и поиск
// позиции тройки (Width, Height, Depth) без опоры на эталон.
//
// Гипотеза: в Базисе порядок свойств класса TModelLimits фиксирован, а ИМЕНА полей
// выбираются из пула имён файла (пляшут). Значит тройка w/h/d сидит в одних и тех же
// СЛОТАХ, ноoptional-свойства, равные null, пропускаются — позиция «плавает».
//
// Проверяем: (1) сколько разных раскладок в файле, (2) для каждой раскладки —
// позиция тройки по эталону, (3) можно ли позицию вывести из самой раскладки.
//
// Запуск: node tools/b3d-limits-layout.mjs [--maxmb N] [--only A,B] [--show N]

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
const SHOW = Number(arg('--show', '10'));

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

const isNum = (k) => (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10) && typeof k.v === 'number';
const f = (v) => (Math.round(v * 1000) / 1000);

/** Раскладка: имена прямых детей (без значений). */
const layoutOf = (rec) => (rec.kids || []).map((k) => `${k.name}:t${k.type}`).join('|');

let shown = 0;
const layoutsGlobal = new Map();     // раскладка → {n, tripleStarts:Map(idx→n)}
const perFileLayouts = new Map();    // файл → Map(раскладка→n)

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
  const fl = new Map();

  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    const rec = ours[i].rec;
    const y = refs[i];
    const kids = rec.kids || [];
    const lay = layoutOf(rec);
    fl.set(lay, (fl.get(lay) || 0) + 1);

    // ищем позицию тройки: три СОСЕДНИХ числовых поля с значениями (w,h,d)
    let start = -1;
    const numPos = [];
    kids.forEach((k, idx) => { if (isNum(k)) numPos.push(idx); });
    for (const p of numPos) {
      const a = kids[p], b = kids[p + 1], c2 = kids[p + 2];
      if (!a || !b || !c2 || !isNum(b) || !isNum(c2)) continue;
      if (p + 1 !== numPos[numPos.indexOf(p) + 1]) continue;   // соседние в списке чисел
      if (Math.abs(a.v - y.w) < 0.01 && Math.abs(b.v - y.h) < 0.01 && Math.abs(c2.v - y.d) < 0.01) { start = p; break; }
    }
    if (!layoutsGlobal.has(lay)) layoutsGlobal.set(lay, { n: 0, starts: new Map() });
    const g = layoutsGlobal.get(lay);
    g.n++;
    g.starts.set(start, (g.starts.get(start) || 0) + 1);
  }
  perFileLayouts.set(base, fl);
  const total = [...fl.values()].reduce((a, b) => a + b, 0);
  console.log(`${base}: limits ${total}, раскладок ${fl.size}`);
  if (shown < SHOW && fl.size > 1) {
    shown++;
    for (const [lay, n] of [...fl].sort((a, b) => b[1] - a[1])) {
      const g = layoutsGlobal.get(lay);
      const st = [...g.starts].sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([s, c]) => (s < 0 ? '—' : `#${s}`) + `×${c}`).join(' ');
      console.log(`   ×${n}  тройка: ${st}`);
      console.log(`      ${lay}`);
    }
  }
}

console.log('\n=== раскладок всего:', layoutsGlobal.size, '===');
let amb = 0;
for (const [lay, g] of [...layoutsGlobal].sort((a, b) => b[1].n - a[1].n)) {
  const st = [...g.starts].sort((a, b) => b[1] - a[1]);
  const top = st[0];
  const one = st.length === 1;
  if (!one) amb++;
  console.log(`  записей ${g.n}  позиция тройки ${one ? `#${top[0]} (все ${top[1]})` : st.map(([s, c]) => `#${s}×${c}`).join(',')}  ${lay}`);
}
console.log(`\nраскладок с неоднозначной позицией тройки: ${amb}`);
