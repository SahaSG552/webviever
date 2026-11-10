// tools/furn-link.mjs — связка «каталог → файл фурнитуры → параметрическая таблица».
//
// Читает каталог (.config: Fasteners.config или «Схемы крепежа *.config»),
// находит у каждой позиции свойство Furniture/File (относительный путь к
// файлу фурнитуры) и Furniture/ObjectCache (встроенная копия того же файла
// контейнера BZ85), затем ищет файл в библиотеке фурнитуры и сверяет:
//
//   1) существует ли файл по пути File;
//   2) совпадает ли он байт-в-байт с ObjectCache;
//   3) что внутри: заголовочная запись файла, словарь payload'а, записи.
//
// Запуск:
//   node tools/furn-link.mjs --config <file.config> --lib <папка фурнитуры> [--limit N]
//   node tools/furn-link.mjs --config <file.config> --lib <папка> --dump <N>   — подробно

import fs from 'node:fs';
import path from 'node:path';
import { parseHeader, parseRecords, parseContainer, parsePayloadPool, TYPE_NAME } from './furn-lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

const configFile = opt('--config');
const lib = opt('--lib');
const OFFSET = -1;

if (!configFile || !lib) {
  console.error('usage: node tools/furn-link.mjs --config <file.config> --lib <папка фурнитуры> [--limit N] [--dump N]');
  process.exit(1);
}

// --- 1. разбор каталога ---
const cbuf = fs.readFileSync(configFile);
const ch = parseHeader(cbuf, false);
const cr = parseRecords(cbuf, ch.fileFieldsEnd, ch.fileFields, cbuf.length);
const nm = (i) => (i === 0xffffffff ? '#FFFFFFFF' : (i + OFFSET >= 0 && i + OFFSET < ch.fileFields.length ? ch.fileFields[i + OFFSET] : '#' + i));
for (const { rec } of cr.flat) rec.name = nm(rec.idx);
const val = (rec) => (!rec ? undefined : !rec.kids.length ? rec.v : rec.kids[0].v);
const nodeMap = (n) => { const o = {}; for (const k of n.kids) if (!(k.name in o)) o[k.name] = k; return o; };

const items = [];
for (const g of cr.roots[0].kids) {
  const gm = nodeMap(g);
  for (const f of g.kids.filter((k) => k.name === 'Fastener')) {
    const fm = nodeMap(f);
    const furnNode = f.kids.find((k) => k.name === 'Furniture');
    if (!furnNode) continue;
    const furn = nodeMap(furnNode);
    const fileRel = val(furn.File);
    if (!fileRel) continue;
    const cache = furn.ObjectCache && !furn.ObjectCache.kids.length && furn.ObjectCache.type === 7 ? furn.ObjectCache.raw : null;
    const table = fm.Table ? fm.Table.kids.map((t) => {
      const tm = nodeMap(t);
      return Object.entries(tm).map(([k, v]) => `${k}=${val(v)}`).join(',');
    }) : [];
    items.push({
      group: String(val(gm.Name) ?? ''),
      name: String(val(fm.Name) ?? ''),
      class: val(fm.Class),
      fileRel: String(fileRel),
      cache,
      table,
      params: Object.entries(fm).filter(([k]) => !['Name', 'Elements', 'Color', 'Path', 'Class', 'Furniture', 'Table', 'Additional furniture'].includes(k))
        .map(([k, v]) => `${k}=${val(v)}`),
    });
  }
}
console.log(`# ${path.basename(configFile)}: позиций со ссылкой на файл — ${items.length}`);

// --- 2. поиск файла в библиотеке ---
const libFiles = new Map();
const walk = (d) => {
  let es = [];
  try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else libFiles.set(e.name.toLowerCase(), p);
  }
};
walk(lib);

const limit = Number(opt('--limit', '40'));
let found = 0, identical = 0, missing = 0, diff = 0;
items.slice(0, limit).forEach((it, i) => {
  const base = it.fileRel.split('\\').pop();
  const p = libFiles.get(base.toLowerCase());
  let state = 'ФАЙЛ НЕ НАЙДЕН';
  let cmp = '';
  if (p) {
    found++;
    const disk = fs.readFileSync(p);
    if (it.cache) {
      const same = disk.length === it.cache.length && disk.equals(Buffer.from(it.cache));
      identical += same ? 1 : 0; diff += same ? 0 : 1;
      cmp = same ? '✓ ObjectCache совпадает байт-в-байт' : `✗ ObjectCache отличается (диск ${disk.length} Б, кэш ${it.cache.length} Б)`;
    } else cmp = '(ObjectCache нет)';
    state = 'НАЙДЕН';
  } else missing++;
  console.log(`\n[${i}] ${state}  ${it.name}`);
  console.log(`    группа: ${it.group}   class=${it.class}`);
  console.log(`    File: ${it.fileRel}`);
  console.log(`    на диске: ${p ? p : '—'}   ${cmp}`);
  console.log(`    параметры: ${it.params.join(' ')}`);
  if (it.table.length) console.log(`    таблица (${it.table.length}): ${it.table.slice(0, 8).join(' | ')}`);
});

// --- 3. подробный разбор одного файла ---
if (has('--dump')) {
  const n = Number(opt('--dump', '0'));
  const it = items[n];
  if (!it) { console.error('# нет такой позиции'); process.exit(1); }
  const base = it.fileRel.split('\\').pop();
  const p = libFiles.get(base.toLowerCase());
  console.log(`\n=== подробно: ${it.fileRel} ===`);
  if (!p) { console.error('# файл не найден в библиотеке'); process.exit(1); }
  const buf = fs.readFileSync(p);
  const c = parseContainer(buf);
  console.log(`файл ${p}  ${buf.length} Б`);
  console.log(`поля уровня файла (${c.fileFields.length}, объявлено ${c.declaredFieldCount}): ${c.fileFields.join(' | ')}`);
  console.log(`превью: ${c.thumb ? c.thumb.start + '..' + c.thumb.end : 'нет'}`);
  console.log(`payload: ${c.payloadStart}..${c.payloadEnd} → ${c.payload.length} Б`);
  const pool = parsePayloadPool(c.payload);
  console.log(`словарь payload'а: ${pool.all.length} имён, срез с 'ID': ${pool.names.length}`);
  console.log(`имена payload'а: ${pool.names.join(' | ')}`);
  const rec = parseRecords(c.payload, pool.end, pool.names, c.payload.length);
  console.log(`записей: ${rec.count}`);
  const hist = new Map();
  for (const { rec: r } of rec.flat) hist.set(r.name, (hist.get(r.name) || 0) + 1);
  console.log('частота имён: ' + [...hist].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${k}:${v}`).join(' '));
  const dump = (n2, d, md) => {
    if (d > md) return;
    const v = n2.type === 6 ? JSON.stringify(String(n2.v).slice(0, 70)) : n2.type === 7 ? `<blob ${n2.raw.length}>` : n2.v;
    console.log(`${'  '.repeat(d)}${n2.name ?? '#' + n2.idx} [${TYPE_NAME[n2.type] ?? n2.type}] ${v}`);
    for (const k of n2.kids) dump(k, d + 1, md);
  };
  console.log('\nдерево записей payload\'а (глубина 3):');
  for (const rt of rec.roots) dump(rt, 0, 3);
}

console.log(`\n# итог по ${Math.min(items.length, limit)} позициям: найдено ${found}, ObjectCache совпал ${identical}, отличается ${diff}, не найдено ${missing}`);
