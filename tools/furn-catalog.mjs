// tools/furn-catalog.mjs — разбор каталога параметрической фурнитуры Fasteners.config.
//
// Файл — контейнер Базиса БЕЗ магии BZ85: тот же каркас, что у .b3d/.f3d,
// но заголовок на 4 байта короче (см. tools/furn-lib.mjs).
//   0x00 u32 01 00 00 FF | 0x04 u16BE 67 (объявлено полей) | 0x0D таблица полей
//   0x0D [u32LE len][ASCII] × N  — имена свойств объекта-фурнитуры
//   далее поток записей XBS: [u32 idx][u32 childCount][u8 type][payload]
//
// Запуск:
//   node tools/furn-catalog.mjs <file.config> [--summary]
//   node tools/furn-catalog.mjs <file.config> --tree [depth]   — дамп дерева записей
//   node tools/furn-catalog.mjs <file.config> --entry N          — N-я запись каталога
//   node tools/furn-catalog.mjs <file.config> --names            — словарь + статистика имён
//   node tools/furn-catalog.mjs <file.config> --json <out.json>  — выгрузка каталога в JSON

import fs from 'node:fs';
import path from 'node:path';
import { parseHeader, parseRecords, TYPE_NAME } from './furn-lib.mjs';

const argv = process.argv.slice(2);
const file = argv[0];
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

if (!file || !fs.existsSync(file)) {
  console.error('usage: node tools/furn-catalog.mjs <file.config> [--summary|--tree|--entry N|--names|--json out]');
  process.exit(1);
}

// Сдвиг индекса записи → имя в таблице полей файла.
// Замер: в Fasteners.config индекс записи адресует словарь, у которого на один
// элемент БОЛЬШЕ таблицы полей файла (в словаре есть ведущее имя), поэтому
// имя = fileFields[idx - 1]. Проверено по ~10 разным полям (Color/Path/Name/
// File/Elements/Class/Fastener + размеры A/D/H/Y) — см. отчёт.
const OFFSET = Number(opt('--offset', '-1'));
const nameOf = (idx) => {
  if (idx === 0xffffffff) return '#FFFFFFFF';
  const i = idx + OFFSET;
  return i >= 0 && i < h.fileFields.length ? h.fileFields[i] : '#' + idx;
};

const buf = fs.readFileSync(file);
const h = parseHeader(buf, false);
console.log(`# ${path.basename(file)}  ${buf.length} байт`);
console.log(`# таблица полей: объявлено ${h.declaredFieldCount}, прочитано ${h.fileFields.length}, конец ${h.fileFieldsEnd} (0x${h.fileFieldsEnd.toString(16)})`);

const r = parseRecords(buf, h.fileFieldsEnd, h.fileFields, buf.length);
for (const { rec } of r.flat) rec.name = nameOf(rec.idx);
console.log(`# записей: ${r.count}, конец потока ${r.end} (0x${r.end.toString(16)}), корней ${r.roots.length}`);

// максимальный индекс — проверка, что словарь покрывает все обращения
let maxIdx = -1;
for (const { rec } of r.flat) if (rec.idx > maxIdx) maxIdx = rec.idx;
console.log(`# максимальный индекс записи: ${maxIdx} (в словаре ${h.fileFields.length} имён)`);

// --- блибы (в т.ч. встроенные файлы) ---
const blobs = r.flat.filter(({ rec }) => rec.type === 7);
console.log(`# блобов: ${blobs.length}`);
for (const { rec, depth } of blobs.slice(0, 12)) {
  const head = Buffer.from(rec.raw.subarray(0, 8)).toString('latin1');
  console.log(`#   @${rec.at} depth=${depth} len=${rec.raw.length} head=${JSON.stringify(head)}`);
}

const root = r.roots[0];
console.log(`# корень: idx=${root.idx} (${root.name}) дети=${root.kids.length}`);

function dump(node, depth, maxDepth) {
  if (depth > maxDepth) return;
  const v = node.type === 6 ? JSON.stringify(String(node.v).slice(0, 90))
    : node.type === 7 ? `<blob ${node.raw.length}>`
    : node.v;
  console.log(`${'  '.repeat(depth)}${node.name ?? '#' + node.idx} [${TYPE_NAME[node.type] ?? node.type}] ${v}`);
  for (const k of node.kids) dump(k, depth + 1, maxDepth);
}

if (has('--list')) {
  // Компактный список записей каталога: для каждой — имя, класс, путь к файлу,
  // габариты и число вариантов параметрической таблицы.
  const nodeMap = (n) => { const o = {}; for (const k of n.kids) o[k.name] = k; return o; };
  // значение свойства: у узла — первый потомок, у листа — он сам
  const val = (rec) => {
    if (!rec) return undefined;
    if (!rec.kids.length) return rec.type === 7 ? `<blob ${rec.raw.length}>` : rec.v;
    const k = rec.kids[0];
    return k.type === 7 ? `<blob ${k.raw.length}>` : k.v;
  };
  const entries = root.kids;
  console.log(`\n=== список записей: ${entries.length} групп ===`);
  entries.forEach((e, gi) => {
    const grp = nodeMap(e);
    const gname = val(grp.Name);
    const fasts = e.kids.filter((k) => k.name === 'Fastener');
    const list = fasts.length ? fasts : [e];
    console.log(`\nГРУППА #${gi} class=${val(grp.Class)} name=${JSON.stringify(String(gname))} — позиций: ${list.length}`);
    list.forEach((f, fi) => {
      const inner = nodeMap(f);
      const furn = inner.Furniture ? nodeMap(inner.Furniture) : {};
      const table = inner.Table ? inner.Table.kids : [];
      const dims = ['A', 'D', 'H', 'Y', 'A1', 'A2', 'D1', 'D2', 'D3', 'H1', 'H2', 'H3', 'X1', 'X2', 'X3', 'Y1', 'd', 'd1', 'd2', 'h', 'h1', 'h2', 'x', 'x2', 'y', 'z']
        .map((k) => (inner[k] ? `${k}=${val(inner[k])}` : null)).filter(Boolean).join(' ');
      const vv = table.map((t) => { const m = nodeMap(t); return `${val(m.Length) ?? '?'}/${val(m.FurnCount) ?? '?'}`; }).join(', ');
      console.log(`  #${String(fi).padStart(2)} class=${String(val(inner.Class) ?? '').padEnd(3)} name=${JSON.stringify(String(val(inner.Name) ?? '')).slice(0, 54)}`);
      console.log(`      file=${JSON.stringify(String(val(furn.File) ?? '')).slice(0, 86)}`);
      console.log(`      cache=${val(furn.ObjectCache) ?? '-'} variants=${table.length}${vv ? ' [' + vv.slice(0, 80) + ']' : ''}${dims ? '  dims: ' + dims : ''}`);
    });
  });
}

if (has('--tree')) {
  const d = Number(opt('--tree', '3'));
  for (const rt of r.roots) dump(rt, 0, d);
}

if (has('--entry')) {
  const n = Number(opt('--entry', '0'));
  const kids = root.kids;
  const e = kids[n];
  console.log(`\n=== запись каталога #${n} (всего ${kids.length}) ===`);
  if (e) dump(e, 0, 8);
}

if (has('--names')) {
  const hist = new Map();
  for (const { rec } of r.flat) {
    const k = rec.name ?? '#' + rec.idx;
    if (!hist.has(k)) hist.set(k, { n: 0, types: new Set(), values: [] });
    const h2 = hist.get(k);
    h2.n++;
    h2.types.add(TYPE_NAME[rec.type] ?? rec.type);
    if (h2.values.length < 4 && rec.type !== 7) h2.values.push(String(rec.v).slice(0, 60));
  }
  console.log('\n=== статистика по именам ===');
  for (const [k, v] of hist) {
    console.log(`  ${k.padEnd(26)} n=${String(v.n).padStart(6)}  типы=${[...v.types].join(',')}  примеры=${JSON.stringify(v.values)}`);
  }
}

if (has('--json')) {
  const out = opt('--json', 'furn-catalog.json');
  const data = {
    file: path.basename(file),
    fileFields: h.fileFields,
    declaredFieldCount: h.declaredFieldCount,
    recordCount: r.count,
    entries: root.kids.map((e) => {
      const o = {};
      for (const k of e.kids) {
        const rec = k.kids[0];
        o[k.name] = rec ? (rec.type === 7 ? { blob: rec.raw.length } : rec.v) : null;
      }
      return o;
    }),
  };
  fs.writeFileSync(out, JSON.stringify(data, null, 2), 'utf8');
  console.log(`\n# записано ${out}: ${data.entries.length} записей каталога`);
}
