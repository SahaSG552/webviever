// src/scripts/fs-scan.js — статический поиск папок ФС в исходнике скрипта.
//
// Зачем: до первого запуска понять, какие папки скрипт будет искать, и
// предложить подключить их ДО прогона, не дожидаясь «скрипту не хватило
// доступа».
//
// Как (лёгкий констант-анализ, без AST):
//   1. свойства конфиг-объектов (`yandexdisk: "E:\\…"`) запоминаются;
//   2. присваивания-конкатенации (`paramsDir = CONFIG.a + CONFIG.b`)
//      раскрываются — значения известны, это литералы;
//   3. в точках обращения к ФС (readFileSync, readdirSync, writeFileSync…)
//      аргумент-конкатенация литералов и известных имён разворачивается в
//      конкретный путь;
//   4. абсолютные пути-литералы дают корни-кандидаты.
// Слепая комбинация «каждый относительный литерал × каждый корень» не
// подходит: относительный хвост (`done\`) приклеивается не к корню диска,
// а к вычисленной переменной `paramsDir`.

/** Строковые литералы одинарных/двойных кавычек (без переносов внутри). */
const LITERAL_RE = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;

function decodeEscapes(raw) {
  try { return raw.replace(/\\(.)/g, '$1'); } catch (e) { return raw; }
}

/** Нормализовать путь-кандидат: backslash → slash, схлопнуть слэши. */
function normSlashes(s) {
  return String(s).split('\\').join('/').replace(/\/{2,}/g, '/');
}

/**
 * Папка из пути: убрать завершающий слэш; если последний сегмент — файл
 * (есть расширение), взять родительскую папку.
 */
function dirOf(p) {
  let n = normSlashes(p).replace(/\/+$/, '');
  if (/(^|\/)[^/]*\.[A-Za-z0-9]{1,8}$/.test(n)) n = n.replace(/\/[^/]*$/, '');
  return n;
}

/**
 * Разбор выражения-конкатенации: токены между `+` вне кавычек.
 * Неразрешимый токен (незнакомая переменная, вызов функции) → null,
 * частичные догадки не годятся: путь должен быть точным.
 */
function resolveExpr(rhs, vars) {
  if (!rhs) return null;
  const toks = [];
  let cur = '';
  let q = null;
  const s = String(rhs);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      cur += ch;
      if (ch === '\\') { cur += s[i + 1] || ''; i++; }
      else if (ch === q) q = null;
      continue;
    }
    if (ch === '\'' || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === '+') { toks.push(cur); cur = ''; continue; }
    if (ch === '(') { cur = null; break; } // вызов/выражение — не разрешаем
    cur += ch;
  }
  if (cur === null) return null;
  toks.push(cur);
  let out = '';
  for (const tok of toks) {
    const t = tok.trim();
    if (!t) continue;
    const qm = t.match(/^'([^'\n]*)'$|^"([^"\n]*)"$/);
    if (qm) { out += decodeEscapes(qm[1] !== undefined ? qm[1] : qm[2]); continue; }
    const key = t.toLowerCase().replace(/\s+/g, '');
    if (Object.prototype.hasOwnProperty.call(vars, key)) { out += vars[key]; continue; }
    // CONFIG.paramsRel ищем и под голым именем ключа (object-литералы
    // запоминаются без имени объекта).
    if (key.includes('.')) {
      const bare = key.slice(key.lastIndexOf('.') + 1);
      if (Object.prototype.hasOwnProperty.call(vars, bare)) { out += vars[bare]; continue; }
    }
    return null;
  }
  return out;
}

/**
 * Кандидаты-папки из исходника скрипта (лёгкий констант-анализ).
 * @param {string} source исходник (js)
 * @returns {string[]} нормализованные абсолютные пути-кандидаты
 *          (от конкретного к общему)
 */
export function fsNeeds(source) {
  return fsNeedsDetailed(source).map((x) => x.path);
}

/**
 * То же, но с требованием режима: `{path, writable, reasons}`.
 * `writable` — в пути есть запись (`writeFileSync`, `mkdirSync`,
 * `SaveModelToFile`, `system.writeTextFile`, …), а не только чтение.
 * @param {string} source исходник (js)
 * @returns {{path:string, writable:boolean, reasons:string[]}[]}
 */
export function fsNeedsDetailed(source) {
  const src = String(source || '');
  const abs = new Set();   // корни из абсолютных литералов
  const vars = {};         // разрешённые имена: config.x, x → строковое значение
  const cand = new Map();  // lower → canonical
  const used = new Set();  // пути, реально участвующие в fs.* / разрешённых переменных
  const direct = new Set(); // пути — непосредственные аргументы fs.*
  const varRaw = {};        // имя → исходное выражение (для разворота цепочек записи)
  const writeCand = new Map(); // lower → {path, reasons[]}
  const put = (p) => {
    if (!p) return;
    const n = dirOf(p);
    if (/^[A-Za-z]:\/.+/.test(n) && !cand.has(n.toLowerCase())) cand.set(n.toLowerCase(), n);
  };
  const markWrite = (p, reason) => {
    if (!p) return;
    const n = dirOf(p);
    if (!/^[A-Za-z]:\/.+/.test(n)) return;
    const k = n.toLowerCase();
    const cur = writeCand.get(k) || { path: n, reasons: [] };
    if (reason && !cur.reasons.includes(reason)) cur.reasons.push(reason);
    writeCand.set(k, cur);
  };

  // ── строковые литералы: абсолютные корни-кандидаты ──────────────────────
  // ФОЛБЭКИ (`outDir || 'C:\\DXF'`) — не потребность скрипта, а значение
  // «по умолчанию, если в конфиге пусто»: предлагать их — шум (реальные папки
  // известны из конфиг-дефолтов, а точный путь после прогона подскажут
  // alert-ы). Путь, встречающийся ТОЛЬКО справа от `||`, в кандидаты не идёт.
  LITERAL_RE.lastIndex = 0;
  let m;
  while ((m = LITERAL_RE.exec(src)) !== null) {
    const s = decodeEscapes(m[2]);
    if (s == null || s.length < 4 || s.includes('\n')) continue;
    const n = normSlashes(s);
    if (n.includes('://')) continue;
    if (/^[A-Za-z]:\//.test(n)) {
      const dirs = dirOf(n);
      // нужен хотя бы один сегмент на диске, кроме корня диска
      if (/^[A-Za-z]:\/.+/.test(dirs)) {
        // фолбэк (`||` непосредственно перед кавычкой) — НЕ потребность скрипта
        if (/\|\|\s*$/.test(src.slice(Math.max(0, m.index - 3), m.index))) continue;
        abs.add(dirs);
      }
    }
  }

  // ── выражения-строки: object-ключи и присваивания ────────────────────────
  // `x: 'литерал'` (object-ключ, имя доступа по последнему сегменту);
  // `var X = литерал/конкатенация`; `CONF.key = …`. Несколько проходов:
  // переменные строятся друг из друга (paramsDir из CONFIG, чтение — из
  // paramsDir + 'done\').
  const PROP_RE = /[{,;(\n]\s*([A-Za-z_][\w$]*)\s*:\s*(['"])((?:\\.|(?!\2)[^\\\n])*)\2/g;
  let pm;
  while ((pm = PROP_RE.exec(src)) !== null) {
    const val = decodeEscapes(pm[3]);
    if (val != null) vars[pm[1].toLowerCase()] = val;
  }
  const ASSIGN_RE = /(?:^|[\n;}{])\s*(?:var|let|const)\s+([\w$]+)\s*=(?!=)\s*([^\n;]+)/g;
  const MEMBER_RE = /(?:^|[\n;}{])\s*([\w$]+(?:\.[\w$]+)+)\s*=(?!=)\s*([^\n;]+)/g;
  for (let pass = 0; pass < 3; pass++) {
    let grew = false;
    let am;
    ASSIGN_RE.lastIndex = 0;
    while ((am = ASSIGN_RE.exec(src)) !== null) {
      varRaw[am[1].toLowerCase()] = am[2];
      const val = resolveExpr(am[2], vars);
      if (val != null && vars[am[1].toLowerCase()] !== val) {
        vars[am[1].toLowerCase()] = val;
        grew = true;
      }
    }
    let mm;
    MEMBER_RE.lastIndex = 0;
    while ((mm = MEMBER_RE.exec(src)) !== null) {
      const val = resolveExpr(mm[2], vars);
      if (val != null) vars[mm[1].toLowerCase()] = val;
    }
    if (!grew) break;
  }

  // ── точки обращения к ФС: разворачиваем аргумент-конкатенацию ───────────
  const CALL_RE = /\b(?:readFileSync|readdirSync|existsSync|statSync|writeFileSync|appendFileSync|unlinkSync|renameSync|mkdirSync|readFile|writeFile|readdir|stat|createReadStream|createWriteStream)\s*\(([^)\n;{]*)/g;
  let cm;
  let hadCall = false;
  while ((cm = CALL_RE.exec(src)) !== null) {
    hadCall = true;
    // первый аргумент (до запятой верхнего уровня — скобки не считаем:
    // вызов/выражение внутри всё равно не разрешается)
    const arg = resolveExpr(cm[1].split(',')[0], vars);
    if (arg) {
      const d = dirOf(arg).toLowerCase();
      put(arg); used.add(d); direct.add(d);
    }
  }

  // ── точки записи: даже если аргумент неразрешим (`projectDir`), ищем
  // известные абсолютные переменные в цепочке его вычисления. Иначе
  // `Фасады_сохранить.js` просил бы папку только на чтение, хотя пишет .b3d.
  const WRITE_RE = /\b(?:writeFileSync|appendFileSync|mkdirSync|unlinkSync|renameSync|rmSync|rmdirSync|createWriteStream|writeFile|SaveModelToFile|saveModelToFile|writeTextFile)\s*\(([^)\n;{]*)/g;
  const resolveWriteExpr = (expr, depth = 0) => {
    if (depth > 8) return;
    const directVal = resolveExpr(expr, vars);
    if (directVal) { markWrite(directVal, 'write'); return; }
    const ids = String(expr).match(/[A-Za-z_$][\w$]*/g) || [];
    for (const id of ids) {
      const key = id.toLowerCase();
      const raw = varRaw[key];
      if (!raw) continue;
      const val = resolveExpr(raw, vars);
      if (val) markWrite(val, 'write');
      else resolveWriteExpr(raw, depth + 1);
    }
  };
  let wm;
  while ((wm = WRITE_RE.exec(src)) !== null) {
    const before = writeCand.size;
    resolveWriteExpr(wm[1].split(',')[0]);
    // Аргумент — вызов обёртки (`paramsPath('done')`, `b3dPath(...)`): точный
    // путь статически не собрать. Тогда помечаем на запись все уже
    // разрешённые абсолютные переменные — лучше запросить запись у точной
    // папки, чем молча оставить её read-only.
    if (writeCand.size === before) {
      for (const v of Object.values(vars)) {
        // Корень конфига — не повод просить запись на всё дерево: если
        // точная папка неизвестна, лучше показать её из alert-а прогона.
        const d = dirOf(v);
        if ([...abs].some((a) => a.toLowerCase() === d.toLowerCase())) continue;
        markWrite(v, 'write');
      }
    }
  }

  // Обёртки вида `paramsPath(sub) { var base = CONFIG.yandexdisk + CONFIG.paramsRel; ... }`
  // не раскрываются в call-site (аргумент — вызов функции). Зато локальная
  // `base` уже разрешена в vars — это и есть полный путь к папке. Добавляем
  // абсолютные значения переменных, если скрипт вообще ходит в ФС; иначе
  // получили бы только корень конфига.
  if (hadCall) {
    for (const v of Object.values(vars)) {
      put(v);
      used.add(dirOf(v).toLowerCase());
    }
  }

  // Литерал-корень (`CONFIG.yandexdisk`) — только заготовка конфига, если
  // реальные обращения идут глубже (`.../Спецификации и фасады_базис`).
  // Такой корень не подсказываем: его обход подвешивает браузер.
  for (const a of abs) {
    const low = a.toLowerCase();
    if (hadCall && !direct.has(low) && [...used].some((u) => u.startsWith(low + '/'))) continue;
    put(a);
  }
  // Фолбэк-пути (встречались только справа от `||`) в кандидаты не попадают:
  // это дефолт «если в конфиге пусто», а не потребность скрипта. Если фолбэк
  // всё же исполнится — точный путь подскажет парсер alert-ов прогона.

  let out = [...cand.values()].sort((x, y) => y.length - x.length);
  // Общий корень из литерала (`E:/Работа/YandexDisk`) не нужен, если скрипт
  // ходит в ДВЕ разные ветки под ним: подключаем сами ветки, а не гигантский
  // корень (браузер пытается обойти всё дерево и виснет). Один вложенный
  // кандидат оставляем — он может быть единственным точным путём.
  if (hadCall) {
    out = out.filter((p) => {
      const pl = p.toLowerCase();
      // Корень/родитель, который НЕ читается напрямую, а только служит
      // префиксом более точного пути, не предлагаем.
      if (!direct.has(pl) && [...used].some((u) => u !== pl && u.startsWith(pl + '/'))) return false;
      const low = pl + '/';
      const branches = new Set();
      for (const q of out) {
        const ql = q.toLowerCase();
        if (ql === pl || !ql.startsWith(low)) continue;
        branches.add(ql.slice(low.length).split('/')[0]);
      }
      return branches.size <= 1;
    });
  }
  // От конкретного к общему: самые узкие кандидаты первыми —
  // пользователь подключает минимум нужного, filterUncovered отсекает
  // покрытое (подключённый предок покрывает и потомков).
  return out.map((p) => {
    const low = p.toLowerCase();
    let writable = false;
    const reasons = [];
    for (const [wk, w] of writeCand) {
      // Путь-предок записи тоже требует записи: если пользователь подключит
      // `ORD` только на чтение, запись в `ORD/params` всё равно не пройдёт.
      if (low === wk || low.startsWith(wk + '/') || wk.startsWith(low + '/')) {
        writable = true;
        for (const r of w.reasons) if (!reasons.includes(r)) reasons.push(r);
      }
    }
    return { path: p, writable, reasons };
  });
}

/**
 * Отфильтровать кандидатов, покрытых уже подключёнными папками или
 * заявленными доступами скрипта.
 * @param {string[]} needs кандидаты fsNeeds
 * @param {string[]} covered префиксы (`E:/...`) — монтирования + параметры скрипта
 */
export function filterUncovered(needs, covered) {
  const cov = (covered || []).map((p) => String(p || '').toLowerCase().replace(/\/+$/, '')).filter(Boolean);
  return (needs || []).filter((p) => {
    const low = p.toLowerCase();
    // Покрытие только сверху вниз: смонтированный предок покрывает потомка,
    // но вложенная папка НЕ покрывает родителя (скрипту могут быть нужны его
    // другие подпапки).
    return !cov.some((c) => low === c || low.startsWith(c + '/'));
  });
}

/**
 * Как `filterUncovered`, но учитывает режим: read-only монтирование
 * покрывает только чтение. Элемент `needs` — `{path, writable}`,
 * `covered` — строки (read-only) или `{prefix, writable}`.
 * @param {{path:string, writable?:boolean}[]} needs
 * @param {(string|{prefix:string, writable?:boolean})[]} covered
 */
export function filterUncoveredDetailed(needs, covered) {
  const norm = (p) => String(p || '').toLowerCase().replace(/\/+$/, '');
  const cov = (covered || []).map((c) => (typeof c === 'string'
    ? { low: norm(c), writable: false }
    : { low: norm(c && (c.prefix || c.path)), writable: !!(c && c.writable) }))
    .filter((c) => c.low);
  return (needs || []).filter((n) => {
    const low = norm(n && n.path);
    if (!low) return false;
    const hits = cov.filter((c) => low === c.low || low.startsWith(c.low + '/'));
    if (!hits.length) return true;
    if (!(n && n.writable)) return false;
    return !hits.some((c) => c.writable);
  });
}

// ── пути из alert-ов и ошибок прогона (точные — от движка ФС) ──────────────

/** Путь от движка ФС (`ENOENT: no such directory: E:/…`) — точный, до конца строки. */
const LOG_PATH_FS = /no such (?:file|directory)[:\s]+([A-Za-z]:.*)$/i;
/** Путь из текста скрипта (`Не удалось прочитать E:\…`, `нет доступа к папке E:\…`). */
const LOG_PATH_ALT = /(?:не удалось прочитать|нет доступа к папке|ENOENT)[:\s]+([A-Za-z]:.*)$/i;

/** Хвосты строки лога, не относящиеся к пути (источник ошибки `— s.js:5:1`, кавычки). */
export function trimPathTail(s) {
  let out = String(s || '');
  out = out.replace(/\s+[-–—]\s*[^:\s]*\.(?:js|mjs|ts):\d+(?::\d+)?\s*$/i, '');
  out = out.replace(/\s+[-–—][^:/]*:\d+(?::\d+)?\s*$/i, '');
  out = out.replace(/["'`]+$/, '');
  return out;
}

/** Нормализовать путь из сообщения: слеши вправо, схлопнуть повторы
 *  (боевые скрипты пишут `E:\\…` в разных количествах), срезать хвостовые
 *  разделители; путь-файл → родительская папка. */
export function normalizeLogPath(p) {
  let n = String(p || '').split('\\').join('/').replace(/\/{2,}/g, '/');
  n = trimPathTail(n);
  n = n.replace(/\/+$/, '').replace(/[.,;:]+$/, '').replace(/\/+$/, '').trim();
  if (/(^|\/)[^/]*\.[A-Za-z0-9]{1,8}$/.test(n)) n = n.replace(/\/[^/]*$/, '');
  return n;
}

/**
 * Пути недостающих папок из строк лога прогона (alert-ы и ошибки).
 * Путь может содержать ПРОБЕЛЫ (`Спецификации и фасады_базис`), поэтому до
 * конца строки; приоритет у встроенной ошибки движка ФС — она точнее текста
 * скрипта, который её процитировал.
 * @param {string[]} lines строки лога
 * @returns {string[]} уникальные нормализованные пути
 */
export function missingFromLogLines(lines) {
  const hits = new Map(); // lower → canonical
  for (const line of lines || []) {
    const s = String(line);
    const m = LOG_PATH_FS.exec(s) || LOG_PATH_ALT.exec(s);
    if (!m) continue;
    const n = normalizeLogPath(m[1]);
    if (n && !hits.has(n.toLowerCase())) hits.set(n.toLowerCase(), n);
  }
  return [...hits.values()];
}
