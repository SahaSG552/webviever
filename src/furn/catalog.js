// catalog.js — каталог параметрической фурнитуры Базиса на стороне браузера.
//
// Источник: public/furniture.json, который собирает tools/furn-export.mjs из
// Fasteners.config и файлов «схем крепежа». Модуль чистый ESM, без node:* API:
// работает и в браузере, и в node-тестах.

/** Пустой каталог — на случай отсутствующего файла. */
export function emptyCatalog() {
  return { generated: null, source: {}, groups: [], schemes: [], stats: {}, error: null };
}

let cache = null;      // последний загруженный каталог
let cacheUrl = null;   // его адрес

/** Привести произвольный JSON к ожидаемой форме (нетронутые поля не выдумываются). */
function normalize(j) {
  const cat = j && typeof j === 'object' ? j : {};
  const groups = Array.isArray(cat.groups) ? cat.groups : [];
  const schemes = Array.isArray(cat.schemes) ? cat.schemes : [];
  return {
    generated: cat.generated || null,
    source: cat.source && typeof cat.source === 'object' ? cat.source : {},
    groups: groups.map((g, gi) => ({
      id: g && g.id != null ? String(g.id) : 'g' + gi,
      name: g && typeof g.name === 'string' ? g.name : '',
      class: g && g.class != null ? g.class : null,
      fasteners: Array.isArray(g && g.fasteners) ? g.fasteners.map((f, fi) => ({
        id: f && f.id != null ? String(f.id) : (g.id != null ? String(g.id) : 'g' + gi) + '-f' + fi,
        name: f && typeof f.name === 'string' ? f.name : null,
        class: f && f.class != null ? f.class : null,
        type: f && f.type != null ? f.type : null,
        params: f && f.params && typeof f.params === 'object' ? f.params : {},
        dims: f && f.dims && typeof f.dims === 'object' ? f.dims : {},
        table: Array.isArray(f && f.table) ? f.table : [],
        furniture: Array.isArray(f && f.furniture) ? f.furniture : [],
      })) : [],
    })),
    schemes: schemes.map((s, si) => ({
      id: s && s.id != null ? String(s.id) : 's' + si,
      name: s && typeof s.name === 'string' ? s.name : null,
      file: s && typeof s.file === 'string' ? s.file : null,
      class: s && s.class != null ? s.class : null,
      type: s && s.type != null ? s.type : null,
      params: s && s.params && typeof s.params === 'object' ? s.params : {},
      table: Array.isArray(s && s.table) ? s.table : [],
      groupName: s && typeof s.groupName === 'string' ? s.groupName : null,
      sourceFile: s && typeof s.sourceFile === 'string' ? s.sourceFile : null,
    })),
    stats: cat.stats && typeof cat.stats === 'object' ? cat.stats : {},
    error: null,
  };
}

/**
 * Загрузить каталог фурнитуры.
 * Отсутствующий/битый файл НЕ считается ошибкой: возвращается пустой каталог,
 * а причина кладётся в catalog.error (и в колбэк onError, если он передан).
 * @param {string} url адрес furniture.json
 * @param {object} [opts] {onError: (err)=>}
 */
export async function loadFurniture(url = '/furniture.json', opts = {}) {
  if (cache && cacheUrl === url) return cache;
  let cat;
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    cat = normalize(await r.json());
  } catch (e) {
    cat = emptyCatalog();
    cat.error = e && e.message ? String(e.message) : String(e);
    if (typeof opts.onError === 'function') {
      try { opts.onError(cat.error); } catch { /* колбэк не должен ломать загрузку */ }
    }
  }
  cache = cat;
  cacheUrl = url;
  return cat;
}

/** Сбросить кэш загрузки (нужно в тестах). */
export function resetFurnitureCache() {
  cache = null;
  cacheUrl = null;
}

/** Дерево групп каталога: [{id, name, class, count}]. */
export function groupTree(cat) {
  if (!cat || !Array.isArray(cat.groups)) return [];
  return cat.groups
    .map(g => ({ id: g.id, name: g.name, class: g.class, count: (g.fasteners || []).length }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
}

/** Группа по идентификатору. */
export function groupById(cat, id) {
  if (!cat || !Array.isArray(cat.groups)) return null;
  return cat.groups.find(g => String(g.id) === String(id)) || null;
}

/** Имя группы по идентификатору позиции. */
export function groupNameOf(cat, fastenerId) {
  const f = fastenerById(cat, fastenerId);
  if (!f) return null;
  for (const g of cat.groups || []) {
    if ((g.fasteners || []).some(x => String(x.id) === String(f.id))) return g.name;
  }
  return null;
}

/** Первая строка имени позиции (в Базисе «описание\rартикул»). */
export function fastenerTitle(fastener) {
  if (!fastener || typeof fastener.name !== 'string') return '';
  const s = fastener.name.split('\r')[0];
  return s.replace(/\v/g, ' ').trim();
}

/** Артикул позиции — всё, что в имени после первой строки. */
export function fastenerArticle(fastener) {
  if (!fastener || typeof fastener.name !== 'string') return '';
  const parts = fastener.name.split('\r').slice(1).map(x => x.replace(/\v/g, ' ').trim()).filter(Boolean);
  return parts.join(' · ');
}

/**
 * Поиск позиций по имени/артикулу.
 * @param {object} cat каталог
 * @param {string} q строка запроса (пусто — все позиции)
 * @param {string} [groupId] ограничить одной группой
 * @returns {Array} массив позиций
 */
export function searchFasteners(cat, q, groupId) {
  if (!cat || !Array.isArray(cat.groups)) return [];
  const s = String(q || '').trim().toLowerCase();
  const out = [];
  for (const g of cat.groups) {
    if (groupId != null && groupId !== '' && String(g.id) !== String(groupId)) continue;
    for (const f of g.fasteners || []) {
      if (!s) { out.push(f); continue; }
      const hay = [f.name, f.id, ...(f.furniture || []).map(x => x && x.name)]
        .filter(x => typeof x === 'string').join(' ').toLowerCase();
      if (hay.includes(s)) out.push(f);
    }
  }
  return out;
}

/** Позиция по идентификатору. */
export function fastenerById(cat, id) {
  if (!cat || !Array.isArray(cat.groups) || id == null) return null;
  for (const g of cat.groups) {
    for (const f of g.fasteners || []) {
      if (String(f.id) === String(id)) return f;
    }
  }
  return null;
}

/**
 * Строка параметрической таблицы для заданной длины: ближайшая с Length ≥ length.
 * Строки без FurnCount (пустые) не учитываются.
 * @param {object} fastener позиция (или схема) с таблицей
 * @param {number} length длина изделия, мм
 * @param {object} [opts] {saturate: true} — если большей строки нет, взять последнюю
 * @returns {{length:number, furnCount:number}|null}
 */
export function tableFor(fastener, length, opts = {}) {
  const table = fastener && Array.isArray(fastener.table) ? fastener.table : [];
  const rows = table
    .filter(r => r && typeof r.length === 'number' && typeof r.furnCount === 'number')
    .sort((a, b) => a.length - b.length);
  if (!rows.length) return null;
  const L = typeof length === 'number' && Number.isFinite(length) ? length : 0;
  const ge = rows.find(r => r.length >= L);
  if (ge) return { length: ge.length, furnCount: ge.furnCount };
  if (opts.saturate) {
    const last = rows[rows.length - 1];
    return { length: last.length, furnCount: last.furnCount };
  }
  return null;
}

/**
 * Количество фурнитуры по таблице для заданной длины.
 * @returns {number|null} null, если строки нет или в ней нет числа фурнитуры
 */
export function planCount(fastener, length, opts = {}) {
  const row = tableFor(fastener, length, opts);
  return row ? row.furnCount : null;
}

/**
 * Схемы крепежа по классу или типу.
 * @param {object} cat каталог
 * @param {number|string} classOrType значение класса (13 у «схем») либо типа
 */
export function schemesFor(cat, classOrType) {
  if (!cat || !Array.isArray(cat.schemes)) return [];
  if (classOrType == null || classOrType === '') return cat.schemes.slice();
  const want = String(classOrType);
  return cat.schemes.filter(s => String(s.class) === want || String(s.type) === want);
}

/** Схема по имени (первое совпадение). */
export function schemeByName(cat, name) {
  if (!cat || !Array.isArray(cat.schemes) || !name) return null;
  return cat.schemes.find(s => s.name === name) || null;
}

/** Краткая сводка по каталогу (для строки состояния в модальном окне). */
export function catalogStats(cat) {
  const groups = (cat && cat.groups) || [];
  const fasteners = groups.reduce((n, g) => n + (g.fasteners || []).length, 0);
  const withTable = groups.reduce((n, g) => n + (g.fasteners || []).filter(f => (f.table || []).length).length, 0);
  const rows = groups.reduce((n, g) => n + (g.fasteners || []).reduce((m, f) => m + (f.table || []).length, 0), 0);
  return {
    groups: groups.length,
    fasteners,
    withTable,
    tableRows: rows,
    schemes: ((cat && cat.schemes) || []).length,
  };
}
