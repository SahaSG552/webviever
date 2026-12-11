// sandbox.js — запуск кода в realm и разбор ошибок.
//
// Ошибки приходят **из другой области**, поэтому `instanceof Error` не работает:
// читаем свойства (message/stack/name) напрямую. Строку стека приводим к виду
// «файл:строка:колонка» — панель «Скрипты» показывает её как «ошибка в bz_lib.js:12».

import { normalizePath } from './paths.js';

/** UTF-8 BOM в начале скрипта ломает первую строку (`\ufeffvar …`). bz_lib.js — с BOM. */
export function stripBom(text) {
  const s = String(text == null ? '' : text);
  return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
}

/** Имя/сообщение/позиция из ошибки любого realm + лучший фрейм стека. */
export function normalizeError(err, filename) {
  const e = err || {};
  const stack = typeof e.stack === 'string' ? e.stack : '';
  const pos = parsePosition(stack, filename);
  const file = normalizePath(filename || '');
  return {
    name: String(e.name || 'Error'),
    message: String(e.message == null ? e : e.message),
    stack,
    file,
    line: pos ? pos.line : 0,
    column: pos ? pos.column : 0,
    at: pos ? `${shortName(file)}:${pos.line}:${pos.column}` : shortName(file),
  };
}

function shortName(p) {
  const i = p.lastIndexOf('/');
  return i < 0 ? p : p.slice(i + 1);
}

/** Хвост кадра стека: `…:строка:колонка`, после чего может стоять `)`. */
const TAIL = /:(\d+):(\d+)\)?\s*$/;

/**
 * Первая позиция в стеке, принадлежащая исполняемому файлу.
 * Realm может показать путь с `\` или `/`, с sourceURL или `<anonymous>` —
 * сравниваем по окончанию пути; `<anonymous>` считаем этим же файлом (мы
 * исполняем текст файла целиком, поэтому номер строки совпадает со строкой файла).
 *
 * Кадр разбираем ПОСТРОЧНО, а не одним regexp'ом: в путях боевых скриптов есть
 * пробелы («Двери купе.js», «Вниз + 10.js»), и `\S+` их не берёт — позиция
 * терялась, а с ней и место ошибки в журнале.
 */
function parsePosition(stack, filename) {
  if (!stack) return null;
  const want = normalizePath(filename || '').toLowerCase();
  const tail = want.replace(/^.*?\//, '');   // базовое имя — на случай «E:\...\x.js» в стеке
  for (const raw of String(stack).split('\n')) {
    const frame = raw.trim();
    const m = TAIL.exec(frame);
    if (!m) continue;
    const line = Number(m[1]);
    if (!line) continue;
    // `at Имя (файл:1:2)` → `файл`; `at файл:1:2` → `файл`
    const frameFile = frame.slice(0, m.index).replace(/^at\s+/, '').replace(/^.*\((?=[^()]*$)/, '');
    const hit = frameFile === '<anonymous>'
      || normalizePath(frameFile).toLowerCase() === want
      || normalizePath(frameFile).toLowerCase().endsWith('/' + tail);
    if (hit) return { line, column: Number(m[2]) };
  }
  return null;   // чужие фреймы (движок вьювера) подменять позицией скрипта не стоит
}

/**
 * Исполнить код в realm. Не бросает — возвращает {ok, value, error}.
 * @param {{eval:(code:string, filename?:string)=>any}} realm
 */
export function runInRealm(realm, code, filename) {
  try {
    return { ok: true, value: realm.eval(stripBom(code), filename) };
  } catch (err) {
    return { ok: false, value: undefined, error: normalizeError(err, filename) };
  }
}
