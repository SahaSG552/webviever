// diag.js — центральный журнал диагностики вьюера.
//
// Единая точка, куда стекают ошибки и предупреждения всех подсистем:
// BREP-вырезания, импорт (.b3d/.model.xml, журнал неизвестных), сохранение,
// движок скриптов, прочее. Журнал показывается в панели «Диагностика» и
// отдаётся MCP-мосту (get_diagnostics) — агент видит ошибки модели сразу
// после открытия, а не из консоли браузера.
//
// Правила:
//  - запись = { ts, cat, sev, scope, msg, extra, count }: подряд идущие
//    одинаковые склеиваются счётчиком (штампы повторяются в циклах);
//  - cat — категория: 'brep' | 'import' | 'save' | 'script' | 'other';
//  - sev — серьёзность: 'error' | 'warning';
//  - новая модель — diagClear() (вызывает loadModel-путь), журнал живёт
//    в рамках открытого документа;
//  - ёмкость MAX_ENTRIES, старые вытесняются.

export const DIAG_CATS = ['brep', 'import', 'save', 'script', 'other'];
export const DIAG_SEVS = ['error', 'warning'];

const MAX_ENTRIES = 500;

const entries = [];      // { ts, cat, sev, scope, msg, extra, count }
const listeners = new Set();

function norm(s, n) { return String(s == null ? '' : s).slice(0, n); }

/**
 * Добавить запись. Возвращает запись.
 * @param {string} cat категория (DIAG_CATS)
 * @param {string} sev 'error' | 'warning'
 * @param {string} scope подсистема/операция, напр. 'BREP отверстие'
 * @param {string} msg сообщение
 * @param {string} [extra] контекст (панель, координаты, uid)
 */
export function diagAdd(cat, sev, scope, msg, extra) {
  const rec = {
    ts: Date.now(),
    cat: DIAG_CATS.includes(cat) ? cat : 'other',
    sev: DIAG_SEVS.includes(sev) ? sev : 'error',
    scope: norm(scope, 80),
    msg: norm(msg, 300),
    extra: norm(extra, 160),
    count: 1,
  };
  const last = entries[entries.length - 1];
  // подряд идущие одинаковые — счётчик (ошибки в цикле по панелям)
  if (last && last.cat === rec.cat && last.sev === rec.sev
    && last.scope === rec.scope && last.msg === rec.msg && last.extra === rec.extra) {
    last.count++;
    last.ts = rec.ts;
    notify();
    return last;
  }
  entries.push(rec);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  notify();
  return rec;
}

/** Категория по тексту scope (для logError-обёрток). */
export function diagCategorize(scope) {
  const s = String(scope || '');
  if (/BREP|brep|экструз|вырез/i.test(s)) return 'brep';
  if (/b3d|xml|импорт|импорт|чтени|открыт|unknown/i.test(s)) return 'import';
  if (/сохран|save|verify|экспорт/i.test(s)) return 'save';
  if (/скрипт|script|realm|VCL/i.test(s)) return 'script';
  return 'other';
}

/** Список записей; opts: { cat, sev, limit } (свежие в конце). */
export function diagList(opts) {
  let list = entries;
  const o = opts || {};
  if (o.cat) list = list.filter(e => e.cat === o.cat);
  if (o.sev) list = list.filter(e => e.sev === o.sev);
  const limit = Number(o.limit) > 0 ? Number(o.limit) : entries.length;
  return list.slice(-limit).map(e => ({ ...e }));
}

/** Счётчики: { errors, warnings, byCat: { cat: { errors, warnings } } }. */
export function diagCounts() {
  const byCat = {};
  let errors = 0, warnings = 0;
  for (const e of entries) {
    byCat[e.cat] = byCat[e.cat] || { errors: 0, warnings: 0 };
    byCat[e.cat][e.sev === 'warning' ? 'warnings' : 'errors']++;
    if (e.sev === 'warning') warnings++; else errors++;
  }
  return { errors, warnings, total: entries.length, byCat };
}

/** Человекочитаемый текст журнала (для буфера обмена/агента). */
export function diagText(opts) {
  const list = diagList(opts);
  if (!list.length) return 'журнал пуст — ошибок нет';
  return list.map(e =>
    (e.sev === 'warning' ? '[ПРЕД]' : '[ОШИБ]') + ' ' + e.scope
    + (e.extra ? ' — ' + e.extra : '') + ': ' + e.msg
    + (e.count > 1 ? ' (×' + e.count + ')' : '')
  ).join('\n');
}

export function diagClear() {
  entries.length = 0;
  notify();
}

export function diagSubscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notify() { for (const cb of listeners) { try { cb(); } catch (e) { /* слушатель не должен ронять журнал */ } } }
