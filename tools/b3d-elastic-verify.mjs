// tools/b3d-elastic-verify.mjs — проверка гипотезы «записи списка = объекты, задающие размер».
//
// Гипотеза: у блока (класс 1005) свойство со СПИСКОМ записей {имя, число} —
// это «зависимости эластичности»: имена объектов, по которым блок считает
// свой размер («Сам решу» = «определю сам»), число — положение по оси.
//
// Проверка: совпадают ли имена записей с именами объектов ВНУТРИ блока?
// Если да — носитель найден; если нет — это другой список.
//
// Запуск: node tools/b3d-elastic-verify.mjs [--maxmb N] [--show N] [--files N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf, childListKid, nameKid, objectType } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '6'));
const FILES = Number(arg('--files', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort()
  .slice(0, FILES || undefined);

const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);
const nameOf = (rec) => {
  const nk = nameKid(rec);
  return nk && typeof nk.v === 'string' ? nk.v : '';
};

/** Под-объект со списком записей {строка, число}. */
function elasticList(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 0) continue;
    for (const l of k.kids || []) {
      if (l.type !== 0) continue;
      const entries = (l.kids || []).filter((e) => e.type === 0
        && (e.kids || []).some((x) => x.type === 6)
        && (e.kids || []).some((x) => isNum(x)));
      if (entries.length) return { holder: k, list: l, entries };
    }
  }
  return null;
}

let shown = 0, blocks = 0, withList = 0, match = 0, noMatch = 0, selfDecide = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }
  const walk = (rec) => {
    if (classCodeOf(rec) === 1005) {
      blocks++;
      const el = elasticList(rec);
      if (el) {
        withList++;
        const names = el.entries.map((e) => {
          const s = (e.kids || []).find((x) => x.type === 6);
          return s ? String(s.v) : '';
        });
        const childNames = new Set();
        const lk = childListKid(rec);
        if (lk) for (const c2 of lk.kids) { const n = nameOf(c2); if (n) childNames.add(n); }
        const hit = names.filter((n) => childNames.has(n));
        if (names.some((n) => n === 'Сам решу')) selfDecide++;
        if (hit.length) match++; else noMatch++;
        if (shown < SHOW && names.length > 1) {
          shown++;
          console.log(`\n=== ${base}: блок «${nameOf(rec)}» — объектов внутри ${childNames.size}`);
          console.log(`   записи: ${JSON.stringify(names)}`);
          console.log(`   совпали с объектами внутри: ${JSON.stringify(hit)}`);
          console.log(`   имена внутри: ${JSON.stringify([...childNames].slice(0, 12))}`);
        }
      }
    }
    for (const k of rec.kids || []) if (k.type === 0) walk(k);
  };
  walk(roots[0]);
}

console.log(`\nблоков ${blocks}; со списком записей ${withList}`);
console.log(`  записи совпали с объектами внутри блока: ${match}; не совпали: ${noMatch}`);
console.log(`  блоков с записью «Сам решу»: ${selfDecide}`);
