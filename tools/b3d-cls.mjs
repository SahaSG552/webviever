// tools/b3d-cls.mjs — дамп раскладки полей записей-объектов по коду класса.
//
// Показывает, что реально лежит в записи и в каком порядке сериализовано:
//   <путь>  код=<найденный класс>  поля: имя:тип=значение | ...
//
// Запуск:
//   node tools/b3d-cls.mjs <file.b3d> <код1,код2,…> [сколько] [--all] [--parent]
//     --all     — искать во всём файле, а не только в ветке модели
//     --parent  — дополнительно вывести запись-родителя (с её полями-списками)
//   node tools/b3d-cls.mjs <file.b3d> --num <N> [--parent]
//     --num N   — искать записи, где N встречается в ЛЮБОМ числовом поле

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const NUM = argv.includes('--num') ? Number(argv[argv.indexOf('--num') + 1]) : null;
const codes = new Set(
  String((NUM === null ? argv[1] : '') || '').split(',').map((s) => Number(s.trim())).filter(Number.isFinite),
);
const LIMIT = Number(argv[2] || 3);
const ALL = argv.includes('--all');
const PARENT = argv.includes('--parent');

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

/** Код класса по текущему правилу: первое числовое поле, если целое ≥ 100. */
function firstCode(rec) {
  for (const k of rec.kids || []) {
    if (!isNum(k) || typeof k.v !== 'number' || !Number.isInteger(k.v)) continue;
    return k.v >= 100 ? k.v : null;
  }
  return null;
}

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

function dump(rec, ind, depth) {
  if (depth > (Number(process.env.B3D_DUMP_DEPTH) || 3)) return;
  for (const k of rec.kids || []) {
    const kids = k.kids || [];
    let extra = '';
    if (k.type === 7 && k.raw) extra = ` blob[${k.raw.length}]`;
    else if (k.type === 0 && kids.length) extra = ' → {' + kids.map((x) => `${x.name}:t${x.type}`).join(',') + '}';
    else if (k.type !== 0) {
      extra = ' = ' + (typeof k.v === 'number' ? k.v : JSON.stringify(String(k.v).slice(0, 48)));
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
  }
}

const roots = ALL ? tree.roots : [rootKids[4]];
const stack = [];
for (const r of roots) stack.push({ r, p: 'root', parent: null });
let shown = 0;
while (stack.length) {
  const { r, p, parent } = stack.pop();
  let hit = null;
  if (NUM !== null) {
    for (const k of r.kids || []) if (isNum(k) && k.v === NUM) { hit = NUM; break; }
  } else {
    for (const k of r.kids || []) if (isNum(k) && codes.has(k.v)) { hit = k.v; break; }
  }
  if (hit !== null) {
    console.log(`\n=== ${path.basename(file)}  путь=${p}  найдено=${hit}  код(первое число)=${firstCode(r)}`);
    dump(r, '    ', 0);
    if (PARENT && parent) {
      console.log('    --- РОДИТЕЛЬ ---');
      dump(parent, '    ', 0);
    }
    if (++shown >= LIMIT) break;
  }
  for (const k of r.kids || []) {
    if (k.type === 0) stack.push({ r: k, p: p + '/' + (k.name || '?'), parent: r });
  }
}
if (!shown) console.log(`ничего не найдено (${NUM !== null ? 'num=' + NUM : 'codes=' + [...codes].join(',')})`);
