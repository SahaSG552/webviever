// cp1251.js — кодировка системной ANSI (windows-1251), как в Базисе.
//
// `system.writeTextFile` в Базисе пишет через Windows API текущей ANSI-страницы
// ⇒ русские буквы ложатся одним байтом (0x80..0xFF), а символы вне кодировки
// заменяются на '?'. Отсюда — побайтовое расхождение с UTF-8: DXF из Базиса
// и из вьюера содержат ОДНИ И ТЕ ЖЕ символы, но различаются байтами.
//
// Модуль чистый (без node:API) — работает в браузере и в тестах.

/** Верхняя половина таблицы cp1251: индекс = байт − 0x80. */
const HIGH =
  'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏ' +
  'ђ‘’“”•–—™љ›њќћџ' +
  ' ЎўЈ¤Ґ¦§Ё©Є«¬­®Ї' +
  '°±Ііґµ¶·ё№є»јЅѕї' +
  'АБВГДЕЖЗИЙКЛМНОП' +
  'РСТУФХЦЧШЩЪЫЬЭЮЯ' +
  'абвгдежзийклмноп' +
  'рстуфхцчшщъыьэюя';

/** Байт → код символа (256 карт). */
const TO_BYTE = new Map();
for (let i = 0; i < HIGH.length; i++) TO_BYTE.set(HIGH[i], 0x80 + i);

/**
 * Строка → байты cp1251.
 * Символы вне кодировки (как в Windows) заменяются на '?'.
 * @param {string} text
 * @returns {Uint8Array}
 */
export function encodeCp1251(text) {
  const s = text == null ? '' : String(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x80) { out[i] = code; continue; }
    const b = TO_BYTE.get(s[i]);
    out[i] = b === undefined ? 0x3f : b;   // '?' — как в Windows
  }
  return out;
}

/**
 * Байты cp1251 → строка.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {string}
 */
export function decodeCp1251(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < u8.length; i++) {
    const b = u8[i];
    out += b < 0x80 ? String.fromCharCode(b) : HIGH[b - 0x80];
  }
  return out;
}
