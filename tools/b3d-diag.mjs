// tools/b3d-diag.mjs — диагностика чтения .b3d: где именно ломается разбор.
//
// Печатает: контейнер (границы payload), распакованный payload, словарь имён,
// обход записей до места обрыва (позиция, индекс, тип, контекст).
//
// Запуск: node tools/b3d-diag.mjs <file.b3d> [--dump N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload, isB3d } = await import(mod('container.js'));
const { parsePool } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const FILE = argv.find((a) => !a.startsWith('--'));
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DUMP = Number(arg('--dump', '0'));
if (!FILE) { console.error('usage: node tools/b3d-diag.mjs <file.b3d>'); process.exit(1); }

const buf = fs.readFileSync(FILE);
console.log(`=== ${path.basename(FILE)} ===`);
console.log(`размер: ${buf.length} байт; BZ85: ${isB3d(buf)}`);

let c;
try {
  c = parseContainer(buf);
} catch (e) {
  console.log('ОШИБКА контейнера: ' + e.message);
  process.exit(1);
}
console.log(`поля файла (${c.fileFields.length}): ${c.fileFields.join(', ')}`);
console.log(`превью: ${c.thumb ? c.thumb.length + ' байт' : 'нет'}`);
console.log(`payload: ${c.payloadStart}..${c.payloadEnd} (${c.payloadEnd - c.payloadStart} байт)`);

let payload;
try {
  payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
} catch (e) {
  console.log('ОШИБКА распаковки: ' + e.message);
  process.exit(1);
}
console.log(`распаковано: ${payload.length} байт`);

// хвост файла: доходит ли zlib до конца payload?
{
  const tail = buf.subarray(c.payloadEnd - 16, c.payloadEnd);
  console.log('последние 16 байт payload: ' + [...tail].map((b) => b.toString(16).padStart(2, '0')).join(' '));
}

const pool = parsePool(payload);
console.log(`словарь: ${pool.names.length} имён, поток записей с ${pool.end}`);
console.log(`  первые: ${pool.names.slice(0, 12).join(', ')}`);

// обход записей с детальной диагностикой обрыва
const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
let p = pool.end;
const trace = [];
let n = 0;
try {
  for (;;) {
    if (p + 9 > payload.length) { console.log(`\nОБРЫВ: не хватает заголовка записи (p=${p} из ${payload.length})`); break; }
    const at = p;
    const idx = view.getUint32(p, true);
    const childCount = view.getUint32(p + 4, true);
    const type = payload[p + 8];
    p += 9;
    let desc = '';
    if (type === 3) { desc = `u8=${payload[p]}`; p += 1; }
    else if (type === 4) { desc = `i32=${view.getInt32(p, true)}`; p += 4; }
    else if (type === 5 || type === 10) { desc = `f64=${view.getFloat64(p, true)}`; p += 8; }
    else if (type === 9) { desc = `u64=${view.getBigUint64(p, true)}`; p += 8; }
    else if (type === 6) {
      const len = view.getUint32(p, true); p += 4;
      desc = `строка(${len})`;
      p += 2 * len;
    } else if (type === 7) {
      const len = view.getUint32(p, true); p += 4;
      desc = `блоб(${len})`;
      p += len;
    }
    n++;
    trace.push({ at, idx, name: pool.names[idx] ?? '?', type, childCount, desc });
    if (trace.length > 12) trace.shift();
    if (n > 4000000) { console.log('достигнут лимит'); break; }
    if (childCount === 0 && p >= payload.length) { console.log(`\nконец потока на записи ${n} (p=${p})`); break; }
  }
} catch (e) {
  console.log(`\nИСКЛЮЧЕНИЕ на записи ${n + 1}, p=${p}: ${e.message}`);
}
console.log(`прочитано записей: ${n}; осталось байт: ${payload.length - p}`);
console.log('последние записи:');
for (const t of trace) console.log(`  @${t.at} ${t.name}(#${t.idx}) t=${t.type} детей=${t.childCount} ${t.desc}`);

if (DUMP) {
  const from = Math.max(0, p - DUMP), to = Math.min(payload.length, p + 32);
  console.log(`\nбайты вокруг обрыва [${from}..${to}):`);
  console.log([...payload.subarray(from, to)].map((b) => b.toString(16).padStart(2, '0')).join(' '));
}
