// tools/fasteners-config.mjs — РАЗБОР ФОРМАТА Fasteners.config (параметрическая фурнитура).
//
// Файл — двоичный конфиг Базиса с описанием параметрической фурнитуры.
// Первая часть: пул имён полей, где после каждого имени идёт u32 — КОД ТИПА поля.
//
// Запуск:
//   node tools/fasteners-config.mjs <file.config> [--head N] [--strings N]
//   node tools/fasteners-config.mjs <file.config> --pool     — только пул имён
//   node tools/fasteners-config.mjs <file.config> --strings  — все читаемые строки

import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const file = argv[0];
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

if (!file || !fs.existsSync(file)) {
  console.error('usage: node tools/fasteners-config.mjs <file.config> [--pool|--strings]');
  process.exit(1);
}
const buf = fs.readFileSync(file);
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
console.log(`${path.basename(file)}: ${buf.length} байт`);

// --- заголовок ---
console.log('\n=== заголовок (первые 32 байта) ===');
console.log('  ' + Array.from(buf.slice(0, 32)).map((b) => b.toString(16).padStart(2, '0')).join(' '));
console.log('  как u32 LE: ' + Array.from({ length: 8 }, (_, i) => dv.getUint32(i * 4, true)).join(', '));

// --- пул имён ---
// после каждого ASCII-имени идёт u32 — КОД ТИПА поля. Имя — печатные ASCII-байты.
const NAMES = [];
let start = -1;
let p = 0;
for (let cand = 4; cand < 40; cand++) {
  const got = parsePool(cand);
  if (got.list.length > 40 && got.end < buf.length * 0.4) {
    if (got.list.length > NAMES.length) { NAMES.length = 0; NAMES.push(...got.list); start = cand; p = got.end; }
  }
}

function parsePool(off) {
  const list = [];
  let q = off;
  while (q < buf.length) {
    const s0 = q;
    while (q < buf.length && buf[q] >= 0x20 && buf[q] < 0x7f) q++;
    const len = q - s0;
    if (len === 0 || len > 64) break;
    if (q + 4 > buf.length) break;
    const type = dv.getUint32(q, true);
    if (type > 64) break;
    list.push({ name: buf.slice(s0, q).toString('latin1'), type, off: s0 });
    q += 4;
  }
  return { list, end: q };
}

console.log(`\n=== пул имён: ${NAMES.length} имён, начало ${start}, конец ${p} (${(p / buf.length * 100).toFixed(1)} % файла) ===`);
const byType = new Map();
for (const n of NAMES) {
  if (!byType.has(n.type)) byType.set(n.type, []);
  byType.get(n.type).push(n.name);
}
for (const [t, list] of [...byType].sort((a, b) => a[0] - b[0])) {
  console.log(`  тип ${t} (${list.length}): ${list.slice(0, 40).join(', ')}${list.length > 40 ? ' …' : ''}`);
}

if (has('--pool')) process.exit(0);

// --- читаемые строки (UTF-16LE и ASCII) ---
console.log('\n=== читаемые строки (первые 60) ===');
const found = [];
// ASCII-строки длиной ≥ 4
let i = 0;
while (i < buf.length) {
  if (buf[i] >= 0x20 && buf[i] < 0x7f) {
    const s = i;
    while (i < buf.length && buf[i] >= 0x20 && buf[i] < 0x7f) i++;
    if (i - s >= 5) found.push({ off: s, enc: 'ascii', text: buf.slice(s, i).toString('latin1') });
  } else i++;
}
// UTF-16LE
i = 0;
while (i + 1 < buf.length) {
  const c = buf[i] | (buf[i + 1] << 8);
  if (c >= 0x20 && c < 0x7f) {
    const s = i;
    let out = '';
    while (i + 1 < buf.length) {
      const cc = buf[i] | (buf[i + 1] << 8);
      if (cc < 0x20 || cc >= 0x7f) break;
      out += String.fromCharCode(cc);
      i += 2;
    }
    if (out.length >= 4) found.push({ off: s, enc: 'utf16', text: out });
  } else i++;
}
found.sort((a, b) => a.off - b.off);
const limit = Number(opt('--strings', '60'));
for (const f of found.slice(0, limit)) console.log(`  @${f.off} ${f.enc}: ${JSON.stringify(f.text.slice(0, 110))}`);
console.log(`  всего читаемых строк: ${found.length}`);
