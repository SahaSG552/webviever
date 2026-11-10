// require.js — общий `require` для скриптов Базиса.
//
// Зачем: `Фасады_мастер.js:47` и `Excel_to_Bazis.js:46` открываются строкой
// `const fs = require('fs')`, и без этого движок падает ещё до первой строки дела
// (`ReferenceError: require is not defined`). При этом Node-модулей в браузере
// нет и быть не может, поэтому require отдаёт:
//   `fs`   — тот же виртуальный fs, что и глобал `fs` (объект **тот же**, иначе
//            `require('fs') === fs` перестало бы быть правдой для скрипта);
//   `path` — реализацию поверх ../paths.js (пути в скриптах — windows-стиль);
//   всё остальное — живую заглушку: обращение к свойству НЕ бросает (скрипты
//            пишут `const {exec} = require('child_process')` на уровне модуля и
//            падают на ЗАГРУЗКЕ, а не на вызове), а вызов — бросает с объяснением.
//
// Замер по `Скрипты/Sudden`: требуются ровно `fs` и `path`; ни одного вызова
// метода `path` там нет (_hits_ вида `path.length` — локальная переменная), поэтому
// `path` делаем по спеке Node, а не по потребностям одного скрипта. `child_process`,
// `os`, `crypto`, `buffer`, `process` встречаются только вне Sudden.

import { normalizePath, isAbsolute, parentDir, baseName } from '../paths.js';

const NODE_PREFIX = /^node:/;

/** Корень пути в нашей нормализации: `E:/`, `/` или `''` (относительный). */
function rootOf(n) {
  const m = /^([A-Za-z]:)\//.exec(n);
  if (m) return m[1] + '/';
  return n.startsWith('/') ? '/' : '';
}

function extOf(base) {
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i) : '';
}

// win32-семантика: sep `\`, delimiter `;` (скрипт может склеивать пути сам).
export function createPathShim() {
  return {
    sep: '\\',
    delimiter: ';',
    posix: null,

    normalize: (p) => normalizePath(p),
    isAbsolute: (p) => isAbsolute(p),
    dirname: (p) => parentDir(p),

    basename(p, ext) {
      const b = baseName(p);
      if (ext === undefined || ext === null || b === ext) return b;
      return b.endsWith(String(ext)) ? b.slice(0, b.length - String(ext).length) : b;
    },

    extname: (p) => extOf(baseName(p)),

    join(...parts) {
      const body = parts
        .filter((p) => p !== undefined && p !== null && p !== '')
        .map((p) => String(p))
        .join('/');
      if (!body) return '.';
      return normalizePath(body);
    },

    /** `{root, dir, base, ext, name}` — как Node; путь нормализуется (`\` → `/`). */
    parse(p) {
      const n = normalizePath(p);
      const root = rootOf(n);
      const i = n.lastIndexOf('/');
      let dir;
      let base;
      if (i < 0) {
        dir = '';
        base = n;
      } else {
        base = n.slice(i + 1);
        dir = n.slice(0, i);
        if (/^[A-Za-z]:$/.test(dir)) dir += '/';     // файл в корне диска: `E:/a.txt`
        if (!dir) dir = '/';                          // `/a.txt`
      }
      const ext = extOf(base);
      return { root, dir, base, ext, name: ext ? base.slice(0, base.length - ext.length) : base };
    },

    format(obj) {
      const o = obj || {};
      const base = o.base || [o.name, o.ext].filter(Boolean).join('');
      const dir = o.dir || '';
      if (!dir) return o.root ? o.root + base : base;
      return /[\\/]$/.test(dir) ? dir + base : dir + '/' + base;
    },
  };
}

/** Живая заглушка недоступного модуля: свойства — есть, вызов — ошибка. */
function moduleStub(id, root, ctx) {
  const fail = () => {
    const msg = `Модуль «${root}» недоступен во вьювере (скрипт идёт в браузере)`;
    if (!ctx.warned.has(root)) {
      ctx.warned.add(root);
      if (ctx.host && ctx.host.warn) ctx.host.warn(msg);
    }
    throw new Error(msg);
  };
  const fn = function unavailable() { fail(); };
  return new Proxy(fn, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'then') return undefined;                 // не принимать за Promise
      if (prop === 'toString') return () => `[недоступен: ${id}]`;
      return moduleStub(`${id}.${String(prop)}`, root, ctx);
    },
    set() { return true; },
    apply() { fail(); },
    construct() { fail(); },
  });
}

/**
 * `require` для realm'а. `fs` отдаётся **тем же объектом**, что и глобал `fs`
 * (runtime.js: `realm.set('fs', vfs.fs)`), поэтому `require('fs') === fs`.
 */
export function createRequireShim({ fs, host } = {}) {
  const ctx = { host, warned: new Set() };
  const builtins = { fs, path: createPathShim() };
  return function require(id) {
    const name = String(id == null ? '' : id).replace(NODE_PREFIX, '');
    if (Object.prototype.hasOwnProperty.call(builtins, name) && builtins[name]) {
      return builtins[name];
    }
    return moduleStub(name || '?', name || '?', ctx);
  };
}
