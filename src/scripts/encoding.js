// encoding.js — определение кодировки скрипта (как в Базисе).
//
// Базис читает .js как СИСТЕМНУЮ ANSI (windows-1251) — кириллица лежит
// однобайтовая. Замер по боевым скриптам (`Bazis8\Скрипты`): «Шкаф Даната\
// КрепежЛ.js», «Шкаф Даната\Секция1.js», «ОБУЧЕНИЕ\…\Aventos HF.js» и другие
// записаны в cp1251 ⇒ при чтении как UTF-8 они дают «SyntaxError: Invalid or
// unexpected token» и НЕ ЗАПУСКАЮТСЯ.
//
// Правило разбора (по BOM, иначе — строгий UTF-8, иначе — cp1251):
//   * BOM EF BB BF        → UTF-8
//   * BOM FF FE / FE FF   → UTF-16LE / UTF-16BE
//   * строгий UTF-8        → UTF-8
//   * иначе                → cp1251 (см. ./cp1251.js)
//
// Модуль чистый (без node:API) — работает в браузере и в тестах.

import { decodeCp1251 } from './cp1251.js';

/**
 * Байты файла → текст скрипта.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {string}
 */
export function decodeScriptBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(u8);          // BOM снимает сам TextDecoder
  }
  if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(u8);
  }
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(u8);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch (e) {
    return decodeCp1251(u8);        // не UTF-8 ⇒ системная ANSI (cp1251)
  }
}
