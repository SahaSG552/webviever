// tools/b3d-mode-scan.mjs — корреляция «режим сверления детали формы»
// с тем, сверлил ли Базис соответствующее отверстие.
//
// Гипотеза: у записи детали формы есть 9-е поле (u8) = DrillMode.
//   mode=2 → деталь сверлится в панель;
//   mode=0 → деталь описывает собственное отверстие фурнитуры (не сверлится).
// Сверяем по эталону: у каких крепежей в model.xml есть src="engine"-отверстия.
//
// Запуск: node tools/b3d-mode-scan.mjs [--dir <каталог>] [--limit N]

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
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 12);

const isNum = (k) => typeof k.v === 'number';

/** Детали формы С СЫРЫМИ полями (нужен 9-й слот — режим сверления). */
function rawDetails(rec) {
  const kids = (rec && rec.kids) || [];
  const scale = kids.find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter(isNum).length >= 7));
  if (!scale) return [];
  const out = [];
  for (const e of scale.kids || []) {
    const f = (e.kids || []).filter(isNum);
    if (f.length < 8) continue;
    out.push({ nums: f, mode: f.length >= 9 && f[8].type === 3 ? f[8].v : 0 });
  }
  return out;
}

/** Каталог форм: ключ → сырые детали. */
function rawCatalog(roots) {
  const map = new Map();
  const branch = R.drillBranch((roots[0] && roots[0].kids) || []);
  if (!branch) return map;
  for (const rec of branch.kids || []) {
    const det = rawDetails(rec);
    if (!det.length) continue;
    for (const f of rec.kids || []) {
      if (typeof f.v === 'number' && Math.abs(f.v) > 1000 && !map.has(f.v)) map.set(f.v, det);
    }
    const nm = R.formNameOf(rec);
    if (nm !== undefined) {
      if (!map.has(nm)) map.set(nm, det);
      const short = String(nm).replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
      if (short && !map.has(short)) map.set(short, det);
    }
  }
  return map;
}

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const stats = new Map();       // «набор режимов деталей» → {drilled, notDrilled, ex}
let totalFast = 0; let totalDrilled = 0;

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots; let cat;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
    cat = rawCatalog(roots);
  } catch (e) { console.log(`${f}: ОШИБКА ${e.message}`); continue; }

  // крепежи модели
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

  // эталон: крепежи с engine-отверстиями и режимы этих отверстий
  const tree = parseTree(readCp1251(xmlPath));
  const engModes = new Map();
  for (const n of allNodes(tree)) {
    if (n.tag !== 'h' || n.attrs.src !== 'engine') continue;
    const u = n.attrs.fast;
    if (u === undefined) continue;
    if (!engModes.has(u)) engModes.set(u, new Set());
    engModes.get(u).add(Number(n.attrs.mode ?? 0));
  }

  const shown = [];
  for (const [uid, rec] of fastRecs) {
    const det = R.formPartsOf(cat, rec) || [];
    if (!det.length) continue;
    const modes = det.map((d) => d.mode).sort((a, b) => a - b);
    const key = modes.join(',');
    const drilled = engModes.has(uid);
    totalFast++; if (drilled) totalDrilled++;
    if (!stats.has(key)) stats.set(key, { drilled: 0, not: 0, ex: [] });
    const s = stats.get(key);
    if (drilled) s.drilled++; else { s.not++; if (s.ex.length < 3) s.ex.push(uid); }
    if (shown.length < LIMIT && !drilled && s.ex.length === 1) shown.push({ uid, key });
  }
  if (shown.length) {
    console.log(`\n--- ${f}: крепежей с формой ${totalFast}, из них с engine-отверстиями ${totalDrilled}`);
    for (const s of shown) console.log(`    не сверлится: uid=${s.uid} режимы деталей=[${s.key}]`);
  }
}

console.log('\n=== СВОДКА: набор режимов деталей формы → сверлится ли ===');
for (const [k, s] of [...stats.entries()].sort((a, b) => b[1].drilled + b[1].not - (a[1].drilled + a[1].not))) {
  const tot = s.drilled + s.not;
  const pct = tot ? Math.round((s.drilled / tot) * 1000) / 10 : 0;
  console.log(`  режимы=[${k}]  сверлилось ${s.drilled} / не ${s.not}  (сверлилось ${pct} %)`);
}
