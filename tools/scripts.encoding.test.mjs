// tools/scripts.encoding.test.mjs — кодировка боевых скриптов.
//
// Замер-основание: боевые скрипты папки `Bazis8\Скрипты` записаны в ANSI
// (windows-1251) — «Шкаф Даната\КрепежЛ.js»: байты кириллицы однобайтовые
// (0x80..0xFF). При чтении как UTF-8 такой файл даёт «SyntaxError: Invalid or
// unexpected token» — то есть САМ скрипт не запускается (замер: пакетный прогон
// 261 скрипта — 181 с ошибкой, значительная часть именно из-за кодировки).
//
// Базис читает .js как ANSI ⇒ движок должен: BOM UTF-8 / UTF-16 — по BOM,
// иначе строгий UTF-8, а при невалидном UTF-8 — cp1251 (см. ./cp1251.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decodeScriptBytes } from '../src/scripts/encoding.js';
import { encodeCp1251 } from '../src/scripts/cp1251.js';

const utf8 = (s) => new TextEncoder().encode(s);
const utf16le = (s) => {
  const out = new Uint8Array(2 + s.length * 2);
  out[0] = 0xff; out[1] = 0xfe;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[2 + i * 2] = c & 0xff;
    out[3 + i * 2] = c >> 8;
  }
  return out;
};

test('cp1251: кириллица читается как кириллица, а не как «мусор»', () => {
  const src = '// Рутина по крепежу\nvar x = "Евровинт";';
  const text = decodeScriptBytes(encodeCp1251(src));
  assert.equal(text, src, 'однобайтовая кириллица разобрана по cp1251');
  assert.ok(!text.includes('\uFFFD'), 'нет символа замены');
});

test('UTF-8 без BOM — читается как есть', () => {
  const src = '// Скрипт\nvar x = "Привет";';
  assert.equal(decodeScriptBytes(utf8(src)), src);
});

test('UTF-8 с BOM — BOM не попадает в начало текста', () => {
  const src = '// Скрипт\nvar x = 1;';
  const bytes = new Uint8Array(3 + utf8(src).length);
  bytes[0] = 0xef; bytes[1] = 0xbb; bytes[2] = 0xbf;
  bytes.set(utf8(src), 3);
  const text = decodeScriptBytes(bytes);
  assert.equal(text.charCodeAt(0), '/'.charCodeAt(0), 'первый символ — не BOM');
  assert.ok(text.includes('var x = 1;'));
});

test('UTF-16LE с BOM — читается', () => {
  const src = '// Скрипт 16';
  const text = decodeScriptBytes(utf16le(src));
  assert.equal(text, src);
});

test('смешанные байты (кириллица cp1251 + код) — cp1251, без «замены»', () => {
  // «Тест» в windows-1251: Т=D2, е=E5, с=F1, т=F2 (однобайтовая кириллица).
  const bytes = new Uint8Array([0x2f, 0x2f, 0x20, 0xd2, 0xe5, 0xf1, 0xf2, 0x0a]);
  const text = decodeScriptBytes(bytes);
  assert.equal(text, '// Тест\n');
});
