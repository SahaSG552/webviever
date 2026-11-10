// tools/furn-container.mjs — разбор контейнеров .f3d / .fr3d / .b3d (файлы фурнитуры).
//
// Формат — тот же контейнер BZ85, что у .b3d:
//   0x00 "BZ85" | 0x04 01 00 00 FF | 0x08 u16BE число полей уровня файла
//   0x0D нули | 0x11 [u32LE len][ASCII] × N — таблица полей файла
//   далее: PNG-превью, затем zlib-payload = поток записей XBS
//           (словарь: 8 служебных имён + реальные; индекс записи адресует
//            словарь, СРЕЗАННЫЙ с маркера 'ID' — см. src/b3d/records.js)
//
// Запуск:
//   node tools/furn-container.mjs --file <f.f3d> [--tree D] [--names]
//   node tools/furn-container.mjs --dir <папка> [--ext .f3d,.fr3d] [--limit N] [--census]

import fs from 'node:fs';
import path from 'node:path';
import {
  parseContainer, parsePayloadPool, parseRecords, findPng, findZlib,
  inflateRange, TYPE_NAME,
} from './furn-lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

function loadFile(p) {
  const buf = fs.readFileSync(p);
  const c = parseContainer(buf);
  const pool = parsePayloadPool(c.payload);
  const rec = parseRecords(c.payload, pool.end, pool.names, c.payload.length);
  // «заголовочная» запись файла — между таблицей полей и PNG/zlib:
  // её индекс адресует таблицу полей файла со сдвигом −1
  // (замер: .f3d — idx 10 → "Thumbnail" = PNG-блоб, idx 3 → "Header").
  // Начало ищем перебором: таблица может оборваться раньше/позже из-за
  // непечатного байта в имени.
  let head = null;
  const headEnd = c.thumb ? c.thumb.start : c.payloadStart;
  for (let off = c.fileFieldsEnd; off < Math.min(c.fileFieldsEnd + 64, headEnd); off++) {
    try {
      const cand = parseRecords(buf, off, c.fileFields, headEnd);
      const r0 = cand.roots[0];
      if (!r0 || r0.idx > c.declaredFieldCount || r0.type > 10) continue;
      for (const { rec: r } of cand.flat) r.name = r.idx > 0 && r.idx - 1 < c.fileFields.length ? c.fileFields[r.idx - 1] : '#' + r.idx;
      head = cand;
      break;
    } catch { /* пробуем следующее смещение */ }
  }
  return { buf, c, pool, rec, head };
}

if (has('--file')) {
  const p = opt('--file');
  const { buf, c, pool, rec, head } = loadFile(p);
  console.log(`# ${path.basename(p)}  ${buf.length} байт`);
  console.log(`# таблица полей файла (${c.fileFields.length}, объявлено ${c.declaredFieldCount}): ${c.fileFields.join(' | ')}`);
  console.log(`# превью PNG: ${c.thumb ? c.thumb.start + '..' + c.thumb.end + ' (' + (c.thumb.end - c.thumb.start) + ' Б)' : 'нет'}`);
  console.log(`# zlib-payload: ${c.payloadStart}..${c.payloadEnd} → ${c.payload.length} Б распакованных`);
  console.log(`# словарь payload'а: ${pool.all.length} имён (служебных до 'ID': ${pool.all.indexOf('ID')}), в срез: ${pool.names.length}`);
  console.log(`# записей payload'а: ${rec.count}`);
  if (head) {
    console.log(`# заголовочная запись файла: ${head.count} записей, корень idx=${head.roots[0]?.idx} (${head.roots[0]?.name})`);
    const dump = (n, d) => {
      if (d > 4) return;
      const v = n.type === 6 ? JSON.stringify(String(n.v).slice(0, 80)) : n.type === 7 ? `<blob ${n.raw.length}>` : n.v;
      console.log(`${'  '.repeat(d)}${n.name ?? '#' + n.idx} [${TYPE_NAME[n.type] ?? n.type}] ${v}`);
      for (const k of n.kids) dump(k, d + 1);
    };
    for (const rt of head.roots) dump(rt, 1);
  }
  const hist = new Map();
  for (const { rec: r } of rec.flat) {
    if (!hist.has(r.name)) hist.set(r.name, { n: 0, t: new Set() });
    const hh = hist.get(r.name);
    hh.n++; hh.t.add(TYPE_NAME[r.type] ?? r.type);
  }
  console.log(`# имён записей: ${hist.size}`);
  const top = [...hist].sort((a, b) => b[1].n - a[1].n).slice(0, 40);
  for (const [k, v] of top) console.log(`#   ${String(k).padEnd(24)} n=${String(v.n).padStart(5)}  ${[...v.t].join(',')}`);
  if (has('--tree')) {
    const maxD = Number(opt('--tree', '3'));
    const dump = (n, d) => {
      if (d > maxD) return;
      const v = n.type === 6 ? JSON.stringify(String(n.v).slice(0, 80)) : n.type === 7 ? `<blob ${n.raw.length}>` : n.v;
      console.log(`${'  '.repeat(d)}${n.name ?? '#' + n.idx} [${TYPE_NAME[n.type] ?? n.type}] ${v}`);
      for (const k of n.kids) dump(k, d + 1);
    };
    for (const rt of rec.roots) dump(rt, 0);
  }
  process.exit(0);
}

if (has('--dir')) {
  const dir = opt('--dir');
  const exts = (opt('--ext', '.f3d,.fr3d,.b3d') || '').split(',').filter(Boolean);
  const limit = Number(opt('--limit', '0'));
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) files.push(p);
    }
  };
  walk(dir);
  if (limit) files.length = Math.min(files.length, limit);
  console.log(`# каталог ${dir}: файлов ${files.length}`);

  const fieldUnion = new Map();
  const magicBad = [];
  const xmlFiles = [];
  const bz80Files = [];
  const summary = [];
  const nameUnion = new Map();
  let recTotal = 0, fail = 0, blobTotal = 0, pngTotal = 0, typeUnion = new Map();

  for (const p of files) {
    const buf = fs.readFileSync(p);
    if (buf.length < 4 || buf[0] !== 0x42 || buf[1] !== 0x5a || buf[2] !== 0x38 || buf[3] !== 0x35) {
      // не BZ85: BZ80 (старая версия: магия + zlib(XML)) либо чистый XML
      if (buf.subarray(0, 4).toString('latin1') === 'BZ80') bz80Files.push(p);
      else if (buf.toString('latin1', 0, 400).includes('<?xml')) xmlFiles.push(p);
      else magicBad.push(p);
      continue;
    }
    try {
      const c = parseContainer(buf);
      const pool = parsePayloadPool(c.payload);
      const rec = parseRecords(c.payload, pool.end, pool.names, c.payload.length);
      recTotal += rec.count;
      for (const n of c.fileFields) fieldUnion.set(n, (fieldUnion.get(n) || 0) + 1);
      for (const { rec: r } of rec.flat) {
        nameUnion.set(r.name, (nameUnion.get(r.name) || 0) + 1);
        const tn = TYPE_NAME[r.type] ?? r.type;
        typeUnion.set(tn, (typeUnion.get(tn) || 0) + 1);
        if (r.type === 7) blobTotal++;
      }
      if (c.thumb) pngTotal++;
      summary.push({ p, size: buf.length, fields: c.fileFields.length, recs: rec.count, pool: pool.names.length });
    } catch (e) {
      fail++;
      if (fail <= 3) console.log(`# ОШИБКА ${path.basename(p)}: ${e.message}\n${(e.stack || '').split('\n').slice(1, 4).join('\n')}`);
    }
  }
  console.log(`# разобрано ${summary.length}, ошибок ${fail}, не BZ85: BZ80=${bz80Files.length}, XML=${xmlFiles.length}, прочее=${magicBad.length}`);
  if (magicBad.length) console.log('#  ' + magicBad.slice(0, 5).join('\n#  '));
  console.log(`# записей всего: ${recTotal}; блобов ${blobTotal}; с превью ${pngTotal}`);
  console.log('\n# поля уровня файла (сколько файлов их содержат):');
  for (const [k, v] of [...fieldUnion].sort((a, b) => b[1] - a[1])) console.log(`#   ${k.padEnd(26)} ${v}`);
  console.log('\n# типы значений записей:');
  for (const [k, v] of [...typeUnion].sort((a, b) => b[1] - a[1])) console.log(`#   ${k.padEnd(10)} ${v}`);
  console.log('\n# имена записей (топ-40):');
  for (const [k, v] of [...nameUnion].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`#   ${String(k).padEnd(24)} ${v}`);
  if (has('--census')) {
    console.log('\n# пофайловая сводка (первые 30):');
    for (const s of summary.slice(0, 30)) console.log(`#   ${path.basename(s.p).slice(0, 60).padEnd(60)} size=${String(s.size).padStart(8)} fields=${s.fields} pool=${s.pool} recs=${s.recs}`);
  }
  process.exit(0);
}

console.error('usage: node tools/furn-container.mjs --file <f.f3d> [--tree D] | --dir <папка> [--ext .f3d,.fr3d] [--census]');
process.exit(1);
