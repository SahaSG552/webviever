// tools/b3d-elastic-entries.mjs — СПИСОК ЗАПИСЕЙ ЭЛАСТИЧНОСТИ в .b3d.
//
// У блока параметры эластичности лежат под-объектом вида:
//   Elastic → { VersionMinor, FurnList(хэш), <список> → { Elem → { имя, число } } }
// «Elem» — запись об одном направлении/плоскости: имя объекта-«владельца» размера
// (например «Сам решу» = «определю сам») и число (положение).
//
// Считаем, у скольких объектов такой список и сколько в нём записей; печатаем
// примеры с >1 записью — там видно, как кодируется ось.
//
// Запуск: node tools/b3d-elastic-entries.mjs [--maxmb N] [--show N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '4'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);
const f3 = (v) => (Math.round(v * 1000) / 1000);

function dumpSub(sub, ind, depth) {
  for (const k of sub.kids || []) {
    let extra = '';
    if (k.type === 6) extra = ` = ${JSON.stringify(String(k.v).slice(0, 48))}`;
    else if (k.type === 0) extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    else if (isNum(k)) extra = ` = ${f3(k.v)}`;
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 3 && k.type === 0) dumpSub(k, ind + '  ', depth + 1);
  }
}

/** Ищем под-объект: внутри — список, в списке — записи {строка, число}. */
function findElasticList(rec) {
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

let shown = 0;
let objs = 0, withList = 0;
const entryCount = new Map();
const entryNames = new Map();
const perFile = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }
  let fObjs = 0, fWith = 0;
  const walk = (rec) => {
    const code = classCodeOf(rec);
    if (code) {
      objs++; fObjs++;
      const el = findElasticList(rec);
      if (el) {
        withList++; fWith++;
        entryCount.set(el.entries.length, (entryCount.get(el.entries.length) || 0) + 1);
        for (const e of el.entries) {
          const nm = (e.kids || []).find((x) => x.type === 6);
          const key = String(nm ? nm.v : '?');
          entryNames.set(key, (entryNames.get(key) || 0) + 1);
        }
        if (el.entries.length > 1 && shown < SHOW) {
          shown++;
          const nm = (rec.kids || []).find((k) => k.type === 6);
          console.log(`\n===== ${base}: класс ${code} «${nm ? nm.v : ''}» — записей ${el.entries.length} =====`);
          dumpSub(el.holder, '  ', 0);
        }
      }
    }
    for (const k of rec.kids || []) if (k.type === 0) walk(k);
  };
  walk(roots[0]);
  perFile.push({ base, fObjs, fWith });
  if (fWith) console.log(`${base}: объектов ${fObjs}, со списком записей ${fWith}`);
}

console.log('\n=== сводка ===');
console.log(`  объектов с кодом класса: ${objs}; со списком эластичных записей: ${withList}`);
console.log('  число записей в списке → объектов: ' + [...entryCount].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(' '));
console.log('  имена записей (топ-15):');
for (const [k, v] of [...entryNames].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`      ${JSON.stringify(k)}: ${v}`);
