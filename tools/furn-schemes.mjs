// tools/furn-schemes.mjs — разбор «схем крепежа» (*.config со словом «Схемы»).
//
// Формат ТОТ ЖЕ, что у Fasteners.config (контейнер Базиса без магии BZ85):
//   шапка → таблица полей файла → поток записей XBS.
// Отличие по содержанию: схема — это ГОТОВЫЙ НАБОР крепежа под изделие,
// т.е. одна параметрическая позиция с таблицей «длина изделия → количество».
//
// Иерархия записей:
//   Fasteners (корень)
//     Group × N            — класс/имя группы (Class, Name)
//       Fastener × M        — позиция: параметры + Table + Furniture
//         Furniture        — Name, File (путь), Size, UseFragPath, ObjectCache (blob BZ85)
//
// Запуск:
//   node tools/furn-schemes.mjs <file.config> [--tree] [--tables] [--lib <папка>]
//   node tools/furn-schemes.mjs <file.config> --scheme <N>   — подробно одну схему

import fs from 'node:fs';
import path from 'node:path';
import { parseHeader, parseRecords, TYPE_NAME } from './furn-lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const file = argv[0];

if (!file || !fs.existsSync(file)) {
  console.error('usage: node tools/furn-schemes.mjs <file.config> [--tree] [--tables] [--lib <папка>] [--scheme N]');
  process.exit(1);
}
const OFFSET = -1;   // индекс записи → имя таблицы полей со сдвигом −1 (см. furn-lib)

const buf = fs.readFileSync(file);
const h = parseHeader(buf, false);
const r = parseRecords(buf, h.fileFieldsEnd, h.fileFields, buf.length);
const nm = (i) => (i === 0xffffffff ? '#FFFFFFFF' : (i + OFFSET >= 0 && i + OFFSET < h.fileFields.length ? h.fileFields[i + OFFSET] : '#' + i));
for (const { rec } of r.flat) rec.name = nm(rec.idx);

console.log(`# ${path.basename(file)}  ${buf.length} байт`);
console.log(`# таблица полей: объявлено ${h.declaredFieldCount}, прочитано ${h.fileFields.length}`);
console.log(`# записей: ${r.count}; корень ${r.roots[0]?.name} (${r.roots[0]?.kids.length} групп)`);

const val = (rec) => (!rec ? undefined : !rec.kids.length ? rec.v : rec.kids[0].v);
const nodeMap = (n) => { const o = {}; for (const k of n.kids) if (!(k.name in o)) o[k.name] = k; return o; };

// собрать позиции: группа → Fastener
const schemes = [];
r.roots[0].kids.forEach((g, gi) => {
  const gm = nodeMap(g);
  for (const f of g.kids.filter((k) => k.name === 'Fastener')) {
    const fm = nodeMap(f);
    const furnNode = f.kids.find((k) => k.name === 'Furniture');
    const furn = furnNode ? nodeMap(furnNode) : {};
    const table = fm.Table ? fm.Table.kids.map((t) => {
      const tm = nodeMap(t);
      return { length: val(tm.Length), count: val(tm.FurnCount), row: t };
    }).filter((x) => x.length !== undefined) : [];
    schemes.push({
      gi, group: String(val(gm.Name) ?? ''), gclass: val(gm.Class),
      name: String(val(fm.Name) ?? ''), class: val(fm.Class), type: val(fm.Type),
      params: Object.entries(fm).filter(([k]) => !['Name', 'Elements', 'Color', 'Path', 'Class', 'Furniture', 'Table', 'Additional furniture', 'Param'].includes(k)).map(([k, v]) => [k, val(v)]),
      file: val(furn.File) ? String(val(furn.File)) : null,
      cache: furn.ObjectCache && !furn.ObjectCache.kids.length && furn.ObjectCache.type === 7 ? furn.ObjectCache.raw.length : null,
      table,
    });
  }
});
console.log(`# схем (позиций Fastener): ${schemes.length}`);

// --- сводка ---
console.log('\n=== сводка схем ===');
const lib = opt('--lib');
let libMap = null;
if (lib) {
  libMap = new Map();
  const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else libMap.set(e.name.toLowerCase(), p); } };
  walk(lib);
}
schemes.forEach((s, i) => {
  const t = s.table.map((x) => `${x.length}→${x.count}`).join(' ');
  const onDisk = s.file && libMap ? (libMap.get(s.file.split('\\').pop().toLowerCase()) ? '✓' : '✗') : '';
  console.log(`#${String(i).padStart(3)} grp=${String(s.gclass ?? '').padEnd(3)} cls=${String(s.class ?? '').padEnd(3)} ${onDisk.padEnd(2)} ${JSON.stringify(s.name).slice(0, 44).padEnd(46)} table[${t}]`);
  if (has('--tables')) {
    for (const [k, v] of s.params) console.log(`        ${k}=${v}`);
    if (s.file) console.log(`        File=${s.file}${s.cache ? '  ObjectCache=' + s.cache + ' Б' : ''}`);
  }
});

if (has('--tree')) {
  const dump = (n, d, md) => {
    if (d > md) return;
    const v = n.type === 6 ? JSON.stringify(String(n.v).slice(0, 70)) : n.type === 7 ? `<blob ${n.raw.length}>` : n.v;
    console.log(`${'  '.repeat(d)}${n.name ?? '#' + n.idx} [${TYPE_NAME[n.type] ?? n.type}] ${v}`);
    for (const k of n.kids) dump(k, d + 1, md);
  };
  console.log('\n=== дерево записей (глубина 6) ===');
  for (const rt of r.roots) dump(rt, 0, 6);
}

if (has('--scheme')) {
  const n = Number(opt('--scheme', '0'));
  const s = schemes[n];
  console.log(`\n=== схема #${n}: ${s.name} ===`);
  console.log(`группа: ${s.group} (class ${s.gclass}); класс позиции: ${s.class}; тип: ${s.type}`);
  console.log('параметры: ' + s.params.map(([k, v]) => `${k}=${v}`).join('  '));
  console.log(`File: ${s.file}`);
  console.log(`ObjectCache: ${s.cache ?? 'нет'} Б`);
  console.log(`таблица (${s.table.length} строк): ` + s.table.map((x) => `${x.length}→${x.count}`).join('  '));
}
