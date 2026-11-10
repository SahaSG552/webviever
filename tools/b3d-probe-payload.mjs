// tools/b3d-probe-payload.mjs — где в файле лежит payload и что с ним не так.
// Запуск: node tools/b3d-probe-payload.mjs <file.b3d>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = process.argv[2];
const buf = fs.readFileSync(file);
console.log(`${path.basename(file)}: ${buf.length} байт`);

function zlibAt(i) {
  if (i + 2 > buf.length) return false;
  const cmf = buf[i];
  if ((cmf & 0x0f) !== 8) return false;
  if ((cmf >> 4) > 7) return false;
  if (((cmf << 8) | buf[i + 1]) % 31 !== 0) return false;
  if ((buf[i + 2] & 0x06) === 0x06) return false;
  return true;
}

async function tryInflate(start, end) {
  try {
    const stream = new Response(buf.subarray(start, end)).body.pipeThrough(new DecompressionStream('deflate'));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return { ok: true, n: out.length };
  } catch (e) {
    return { ok: false, err: String(e && e.message ? e.message : e) };
  }
}

// таблица полей файла (как в container.js)
const count = (buf[0x08] << 8) | buf[0x09];
let o = 0x11;
const names = [];
while (names.length < count && o + 4 <= buf.length) {
  const len = buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24);
  if (len === 0 || len > 256 || o + 4 + len > buf.length) break;
  names.push(String.fromCharCode(...buf.subarray(o + 4, o + 4 + len)));
  o += 4 + len;
}
console.log(`поля файла (${names.length}/${count}): ${names.join(', ')}`);
console.log(`конец таблицы: 0x${o.toString(16)} (${o})`);
console.log(`превью PNG: ${buf.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]))}`);

const end = buf.length - 64;
for (let i = o; i < Math.min(o + 400, end); i++) {
  if (!zlibAt(i)) continue;
  const r = await tryInflate(i, end);
  console.log(`  zlib @${i} → ${r.ok ? `OK, ${r.n} байт` : `ошибка: ${r.err}`}`);
  if (r.ok) { console.log('    первые 32 байта:', Buffer.from(buf.subarray(i, i + 32)).toString('hex')); break; }
}
