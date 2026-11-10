// tools/b3d-type-census.mjs — карта сущностей корпуса: какие коды классов есть
// в файлах, какие распознаёт адаптер, какие рисует вьюер.
//
// Замер по всем файлам корпуса:
//   • перебор ВСЕХ записей (не только дерева модели);
//   • код класса записи — первое int32-поле со значением 100..99999
//     (для известных кодов — проверка по CLASS_TYPES);
//   • для каждого кода: сколько записей, в скольких файлах, попадает ли
//     запись в импорт (дерево модели), рисуется ли вьюером.
//
// Запуск: node tools/b3d-type-census.mjs [--dir <папка>] [--maxmb N] [--files N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { CLASS_TYPES, objectType, childListKid, modelRootIndex, posKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const MAXFILES = Number(arg('--files', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort()
  .slice(0, MAXFILES || undefined);

/** Код класса записи: первое int32-поле со значением 100..99999. */
function classCodeGuess(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 4) continue;
    if (typeof k.v !== 'number' || !Number.isInteger(k.v)) continue;
    if (k.v >= 100 && k.v <= 99999) return k.v;
  }
  return null;
}

const stats = new Map();   // код → { n, files:Set, inModel, hasPos }
const typeOf = new Map();  // код → чаще всего распознанный тип

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }

  // множество записей дерева модели (импортируются)
  const inModel = new Set();
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  if (branch) {
    const visit = (rec) => {
      inModel.add(rec);
      const lk = childListKid(rec);
      if (lk) for (const c of lk.kids) visit(c);
    };
    for (const c of branch.kids || []) visit(c);
  }

  const seen = new Set();
  const walk = (rec) => {
    const code = classCodeGuess(rec);
    if (code !== null) {
      let st = stats.get(code);
      if (!st) { st = { n: 0, files: new Set(), inModel: 0, hasPos: 0 }; stats.set(code, st); }
      st.n++;
      st.files.add(base);
      if (inModel.has(rec)) st.inModel++;
      if (posKid(rec)) st.hasPos++;
      const t = objectType(rec);
      if (t) typeOf.set(code, t);
    }
    for (const k of rec.kids || []) {
      if (k.type === 0 && !seen.has(k)) { seen.add(k); walk(k); }
    }
  };
  for (const r of roots) walk(r);
}

const known = new Set(Object.keys(CLASS_TYPES).map(Number));
const rows = [...stats].sort((a, b) => b[1].n - a[1].n);
console.log(`файлов: ${files.length}; кодов классов: ${rows.length}\n`);
console.log('код      записей  файлов  в модели  поз-под  тип            известен');
for (const [code, st] of rows) {
  console.log(
    `${String(code).padEnd(8)} ${String(st.n).padStart(7)} ${String(st.files.size).padStart(6)} ` +
    `${String(st.inModel).padStart(8)} ${String(st.hasPos).padStart(8)}  ` +
    `${String(typeOf.get(code) || '—').padEnd(14)} ${known.has(code) ? 'да' : 'НЕТ'}`);
}
const unknown = rows.filter(([c]) => !known.has(c) && stats.get(c).inModel > 0);
console.log(`\nНЕИЗВЕСТНЫЕ адаптеру коды, но присутствующие в импорте (${unknown.length}):`);
for (const [c, st] of unknown) console.log(`  ${c}: ${st.n} записей, ${st.files.size} файлов, в модели ${st.inModel}`);
