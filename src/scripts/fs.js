// fs.js — виртуальная файловая система скриптов (синхронный API Базиса).
//
// Скрипты читают/пишут конфиги, `.bxf2` и DXF через глобальный `fs` — синхронно,
// с путями Windows. В браузере настоящей ФС нет, поэтому содержимое живёт в памяти
// под нормализованным регистронезависимым ключом (см. ./paths.js), а оригинальное
// написание пути сохраняется — его логируют скрипты и показывает панель.
//
// Набор методов — ровно тот, который встречается в скриптах (замер по
// `Bazis8\Скрипты`): existsSync, readFileSync, writeFileSync, appendFileSync,
// mkdirSync, readdirSync (в т.ч. `{withFileTypes: true}`), renameSync,
// unlinkSync, statSync/lstatSync. `copyFileSync`/`openSync` боевым скриптам
// не нужны (замер) — не заводим.
//
// Файлы, добавленные пользователем, должны быть видны скрипту под тем путём, под
// которым он их ищет (абсолютный `E:\...\Sudden\bz_lib.js`), поэтому у хранилища
// есть `put()` — положить байты по любому пути.

import { normalizePath, pathKey, parentDir, baseName, isAbsolute, joinPath } from './paths.js';
import { decodeScriptBytes } from './encoding.js';

function fsError(code, message) {
  const e = new Error(code + ': ' + message);
  e.code = code;
  e.name = code;   // скрипты пишут `catch (e) { … e.name }` и ждут «ENOENT»
  return e;
}

// Байты хранилища → строка/Uint8Array по запрашиваемой кодировке.
function decode(bytes, enc) {
  if (!enc) return bufferLike(bytes);
  const name = /^(utf-?8|)$/i.test(enc) ? 'utf-8' : enc;
  // UTF-8 — с запасным вариантом: файл НЕ в UTF-8 читаем как системную ANSI
  // (cp1251), как это делает Базис (см. ./encoding.js).
  if (name === 'utf-8') return decodeScriptBytes(bytes);
  return new TextDecoder(name).decode(bytes);
}

/**
 * `readFileSync(p)` без кодировки отдаёт БАЙТЫ (как node: `Buffer`), но с
 * `toString()` → текст: скрипты пишут `fs.readFileSync(p).toString()`, а
 * `Uint8Array.toString()` даёт «104,116,…». Байты остаются `Uint8Array` —
 * `crypto.createHash().update(bytes)` работает как в node.
 */
function bufferLike(bytes) {
  const copy = bytes.slice();
  Object.defineProperty(copy, 'toString', {
    value: () => decodeScriptBytes(copy),
    enumerable: false,
    configurable: true,
  });
  return copy;
}

function toBytes(data) {
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(data);
}

export function createVfs() {
  const entries = new Map();   // key → { path: 'E:/Работа/…', bytes: Uint8Array }
  const dirs = new Map();      // key → original написанный путь
  let hooks = { onWrite: null, onRename: null, onDelete: null, resolveMissing: null };

  function mkdirp(p) {
    const n = normalizePath(p);
    if (n === '.') return n;
    dirs.set(pathKey(n), n);
    if (isAbsolute(n)) {
      let cur = parentDir(n);
      while (cur !== n && cur !== '.' && cur !== '/' && !dirs.has(pathKey(cur))) {
        dirs.set(pathKey(cur), cur);
        cur = parentDir(cur);
      }
      dirs.set('/', '/');
    }
    return n;
  }

  function exists(p) {
    const k = pathKey(p);
    if (entries.has(k) || dirs.has(k)) return true;
    return !!(hooks.resolveMissing && hooks.resolveMissing(p));
  }

  const fs = {
    existsSync(p) { return exists(p); },

    readFileSync(p, enc) {
      const e = entries.get(pathKey(p));
      const encoding = typeof enc === 'string' ? enc : (enc && enc.encoding);
      if (!e) {
        const alt = hooks.resolveMissing && hooks.resolveMissing(p);
        if (!alt) throw fsError('ENOENT', `no such file: ${normalizePath(p)}`);
        return decode(alt, encoding);
      }
      return decode(e.bytes, encoding);
    },

    writeFileSync(p, data) {
      const n = normalizePath(p);
      mkdirp(parentDir(n));
      const bytes = toBytes(data);
      entries.set(pathKey(n), { path: n, bytes });
      if (hooks.onWrite) hooks.onWrite(n, bytes);
      return true;
    },

    mkdirSync(p) { mkdirp(p); return true; },

    readdirSync(p, opts) {
      const k = pathKey(p);
      if (!dirs.has(k)) throw fsError('ENOENT', `no such directory: ${normalizePath(p)}`);
      const found = [];
      // у `entries` значения — объекты {path, bytes}, у `dirs` — написанный путь строкой
      const collect = (map, isDir) => {
        for (const v of map.values()) {
          const path = isDir ? v : v.path;
          if (pathKey(parentDir(path)) !== k) continue;
          found.push({ name: baseName(path), dir: isDir });
        }
      };
      collect(entries, false);
      collect(dirs, true);
      return found.map((it) => (opts && opts.withFileTypes
        ? { name: it.name, isDirectory: () => it.dir, isFile: () => !it.dir }
        : it.name));
    },

    renameSync(src, dst) {
      const e = entries.get(pathKey(src));
      if (!e) throw fsError('ENOENT', `no such file: ${normalizePath(src)}`);
      const n = normalizePath(dst);
      mkdirp(parentDir(n));
      entries.set(pathKey(n), { path: n, bytes: e.bytes });
      entries.delete(pathKey(src));
      if (hooks.onRename) hooks.onRename(normalizePath(src), n);
      return true;
    },

    /** Удалить файл (замер: Lite_Check:14082, 17838). Каталоги не удаляет. */
    unlinkSync(p) {
      const k = pathKey(p);
      if (!entries.has(k)) throw fsError('ENOENT', `no such file: ${normalizePath(p)}`);
      const n = entries.get(k).path;
      entries.delete(k);
      if (hooks.onDelete) hooks.onDelete(n);
      return true;
    },

    /** Дописать в конец файла (замер: Lite_Check:10857); нет файла — создаёт. */
    appendFileSync(p, data) {
      const k = pathKey(p);
      const old = entries.get(k);
      const add = toBytes(data);      // строка — как и в writeFileSync, всегда UTF-8
      const bytes = new Uint8Array((old ? old.bytes.length : 0) + add.length);
      if (old) bytes.set(old.bytes, 0);
      bytes.set(add, old ? old.bytes.length : 0);
      return fs.writeFileSync(p, bytes);
    },

    /**
     * `statSync`/`lstatSync` — размер и признаки файла/каталога (замер:
     * Lite_Check:17768+, bootstrap.template.js:33). Ссылок в виртуальной ФС нет
     * ⇒ `isSymbolicLink()` всегда false; времени изменения нет ⇒ `mtimeMs` = 0.
     */
    statSync(p) { return statOf(p); },
    lstatSync(p) { return statOf(p); },
  };

  function statOf(p) {
    const k = pathKey(p);
    const e = entries.get(k);
    if (e) {
      return {
        size: e.bytes.length,
        mtimeMs: 0,
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      };
    }
    if (dirs.has(k)) {
      return {
        size: 0,
        mtimeMs: 0,
        isFile: () => false,
        isDirectory: () => true,
        isSymbolicLink: () => false,
      };
    }
    const alt = hooks.resolveMissing && hooks.resolveMissing(p);
    if (alt) {
      return {
        size: alt.length,
        mtimeMs: 0,
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      };
    }
    throw fsError('ENOENT', `no such file or directory: ${normalizePath(p)}`);
  }

  return {
    fs,
    setHooks(h) { hooks = { ...hooks, ...(h || {}) }; },
    put(p, data) { return fs.writeFileSync(p, data); },
    /** Убрать файл (папка пересчитана, а файл исчез с диска). Не хук записи. */
    remove(p) { return entries.delete(pathKey(p)); },
    has: (p) => entries.has(pathKey(p)),
    bytes: (p) => { const e = entries.get(pathKey(p)); return e ? e.bytes : null; },
    text: (p) => { const e = entries.get(pathKey(p)); return e ? decodeScriptBytes(e.bytes) : null; },
    listFiles: () => [...entries.values()].map((e) => e.path),
    listDirs: () => [...dirs.values()],
    resolve: (base, p) => joinPath(base, p),
  };
}
