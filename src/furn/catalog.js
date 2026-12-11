// catalog.js — каталог параметрической фурнитуры Базиса на стороне браузера.
//
// Источник: public/furniture.json, который собирает tools/furn-export.mjs из
// Fasteners.config и файлов «схем крепежа». Локальный редактор накладывает
// слой из src/catalog/local.js. Модуль чистый ESM, без node:* API: работает и
// в браузере, и в node-тестах.
import { applyFurnitureCatalog } from '../catalog/local.js';

/** Пустой каталог — на случай отсутствующего файла. */
export function emptyCatalog() {
  return { generated: null, source: {}, groups: [], schemes: [], stats: {}, error: null };
}

let cache = null;      // последний загруженный каталог
let cacheUrl = null;   // его адрес

const ROLE_TITLES = {
  hinge: 'петля',
  shelfSupport: 'полкодержатель',
  bracket: 'кронштейн',
  drawerSlide: 'направляющая',
  minifix: 'эксцентриковая стяжка',
  dowel: 'шкант',
  screw: 'винт',
  tipOn: 'Tip-On',
  wallHanger: 'навес',
  handle: 'ручка',
  leg: 'опора',
  hole: 'отверстие',
  scheme: 'схема',
  unknown: 'не определена',
};

/**
 * Функциональная роль позиции по классу и названию.
 * Это техническое уточнение класса, а не рыночное правило применения:
 * сколько крепежа нужно и что он блокирует — отдельные клиентские правила.
 */
export function roleOf(fastener, groupName = '') {
  if (!fastener) return 'unknown';
  const cls = Number(fastener.class);
  if (cls === 13) return 'scheme';
  const text = (fastenerTitle(fastener) + ' ' + String(groupName || '')).toLowerCase();
  if (/tip[\s-]?on/.test(text)) return 'tipOn';
  if (/петл/.test(text)) return 'hinge';
  if (/направляющ/.test(text)) return 'drawerSlide';
  if (/полкодержател|держател[^\n]*полк|полк[^\n]*держател/.test(text)) return 'shelfSupport';
  if (/навес|подвес/.test(text)) return 'wallHanger';
  if (/шкант/.test(text)) return 'dowel';
  if (/эксцентрик|минификс|стяжк/.test(text)) return 'minifix';
  if (/евровинт|конфирмат|саморез|винт/.test(text)) return 'screw';
  if (/ручк/.test(text)) return 'handle';
  if (/опор|ножк/.test(text)) return 'leg';
  if (/кронштейн|держател/.test(text)) return 'bracket';
  if (/отверст/.test(text)) return 'hole';
  if (cls === 1) return 'screw';
  if (cls === 2) return 'minifix';
  if (cls === 3) return 'dowel';
  if (cls === 4 || cls === 12) return 'hinge';
  if (cls === 7 || cls === 8) return 'shelfSupport';
  if (cls === 5 || cls === 6) return 'hole';
  if (cls === 10 || cls === 11) return 'handle';
  return 'unknown';
}

/** Человекочитаемое название роли. */
export function roleTitle(role) {
  return ROLE_TITLES[role] || ROLE_TITLES.unknown;
}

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
        key: f && f.key != null ? String(f.key) : null,
        name: f && typeof f.name === 'string' ? f.name : null,
        aliases: Array.isArray(f && f.aliases) ? f.aliases.filter(x => typeof x === 'string') : [],
        source: f && f.source && typeof f.source === 'object' ? f.source : null,
        class: f && f.class != null ? f.class : null,
        type: f && f.type != null ? f.type : null,
        params: f && f.params && typeof f.params === 'object' ? f.params : {},
        // Собственная форма сверления позиции (d1/d2/h/h1/h2/x/y) — без неё
        // buildInfo в браузере не видит отверстия простых позиций (конфирмат и т.п.).
        drill: f && f.drill && typeof f.drill === 'object' ? f.drill : null,
        dims: f && f.dims && typeof f.dims === 'object' ? f.dims : {},
        table: Array.isArray(f && f.table) ? f.table : [],
        furniture: Array.isArray(f && f.furniture) ? f.furniture : [],
        planes: Array.isArray(f && f.planes) ? f.planes : [],
        elements: f && typeof f.elements === 'string' ? f.elements : null,
        checkIntersection: f && f.checkIntersection != null ? !!f.checkIntersection : null,
        checkIntersectionInside: f && f.checkIntersectionInside != null ? !!f.checkIntersectionInside : null,
        info: f && f.info && typeof f.info === 'object' ? f.info : null,
        role: roleOf(f, g && g.name),
      })) : [],
    })),
    schemes: schemes.map((s, si) => ({
      id: s && s.id != null ? String(s.id) : 's' + si,
      key: s && s.key != null ? String(s.key) : null,
      name: s && typeof s.name === 'string' ? s.name : null,
      aliases: Array.isArray(s && s.aliases) ? s.aliases.filter(x => typeof x === 'string') : [],
      source: s && s.source && typeof s.source === 'object' ? s.source : null,
      file: s && typeof s.file === 'string' ? s.file : null,
      class: s && s.class != null ? s.class : null,
      type: s && s.type != null ? s.type : null,
      params: s && s.params && typeof s.params === 'object' ? s.params : {},
      dims: s && s.dims && typeof s.dims === 'object' ? s.dims : {},
      table: Array.isArray(s && s.table) ? s.table : [],
      // Состав схемы (пробел G1, docs/agents/furniture-rules.md §5): «железо»
      // схемы и — если позиция есть в каталоге — её габариты/Param.
      furniture: Array.isArray(s && s.furniture) ? s.furniture : [],
      planes: Array.isArray(s && s.planes) ? s.planes : [],
      elements: s && typeof s.elements === 'string' ? s.elements : null,
      checkIntersection: s && s.checkIntersection != null ? !!s.checkIntersection : null,
      checkIntersectionInside: s && s.checkIntersectionInside != null ? !!s.checkIntersectionInside : null,
      info: s && s.info && typeof s.info === 'object' ? s.info : null,
      positions: Array.isArray(s && s.positions) ? s.positions : [],
      // тот же схема в основном каталоге (G8: два источника схем)
      duplicateOf: s && s.duplicateOf ? String(s.duplicateOf) : null,
      groupName: s && typeof s.groupName === 'string' ? s.groupName : null,
      sourceFile: s && typeof s.sourceFile === 'string' ? s.sourceFile : null,
      role: 'scheme',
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
    cat = applyFurnitureCatalog(normalize(await r.json()));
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

/**
 * Дерево групп каталога: [{id, name, class, count}] в порядке Fasteners.config.
 * Алфавитная сортировка ломала соответствие каталогу Базиса: группы идут
 * тематическими блоками (сначала полкодержатели/евровинты, затем схемы и т.д.).
 */
export function groupTree(cat) {
  if (!cat || !Array.isArray(cat.groups)) return [];
  return cat.groups
    .map(g => ({ id: g.id, name: g.name, class: g.class, count: (g.fasteners || []).length }));
}

/**
 * Верхний уровень дерева каталога: «Все группы» + два осмысленных раздела.
 * В Fasteners.config группы плоские, но class=13 — это схемы крепежа, а не
 * позиции фурнитуры. Разделяем их, чтобы левое меню не было одной простынёй.
 * @returns {Array<{id,name,kind,count,groups:Array}>}
 */
export function groupSections(cat) {
  const groups = groupTree(cat);
  const all = groups.reduce((n, g) => n + g.count, 0);
  const hardware = groups.filter(g => Number(g.class) !== 13);
  const schemes = groups.filter(g => Number(g.class) === 13);
  const out = [{ id: '', name: 'Все группы', kind: 'all', count: all, groups }];
  if (hardware.length) {
    out.push({
      id: '__hardware', name: 'Фурнитура', kind: 'section',
      count: hardware.reduce((n, g) => n + g.count, 0), groups: hardware,
    });
  }
  if (schemes.length) {
    out.push({
      id: '__schemes', name: 'Схемы крепежа', kind: 'section',
      count: schemes.reduce((n, g) => n + g.count, 0), groups: schemes,
    });
  }
  return out;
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
      const hay = [f.name, f.id, f.key, ...(f.aliases || []), ...(f.furniture || []).map(x => x && x.name)]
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

/** Позиция по стабильному ключу (для агента и сохранённых ссылок). */
export function fastenerByKey(cat, key) {
  if (!cat || !Array.isArray(cat.groups) || key == null) return null;
  for (const g of cat.groups) {
    for (const f of g.fasteners || []) {
      if (f.key != null && String(f.key) === String(key)) return f;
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

/**
 * Состав схемы: список «железа» с габаритами позиции (если она есть в каталоге).
 * @param {object} scheme схема или позиция каталога
 * @returns {Array} [{name, file, position, class, type, dims}]
 */
export function schemePositions(scheme) {
  if (!scheme) return [];
  if (Array.isArray(scheme.positions) && scheme.positions.length) return scheme.positions;
  // у схем из основного каталога состав лежит в furniture
  return (scheme.furniture || []).map(fu => ({
    name: fu && fu.name != null ? fu.name : null,
    file: fu && fu.file != null ? fu.file : null,
    position: null,
    class: null,
    type: null,
    dims: null,
  }));
}

/**
 * Применима ли схема к стыку.
 *
 * Основание — поля самой схемы (docs/agents/furniture-rules.md §4):
 *   MinLength / MinWidth — минимальные габариты стыка;
 *   Thick1 / Thick2       — толщины соединяемых деталей.
 * Правила фабрики (что схема блокирует, сколько петель на дверь) в данных
 * Базиса нет — их задаёт пользователь, поэтому проверка их не делает.
 *
 * @param {object} scheme схема
 * @param {object} ctx {length, width, thick1, thick2}
 * @returns {{ok: boolean, reasons: string[]}}
 */
export function schemeApplies(scheme, ctx = {}) {
  const reasons = [];
  const p = (scheme && scheme.params) || {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  const minLength = num(p.MinLength);
  const length = num(ctx.length);
  if (minLength != null && minLength > 0 && length != null && length < minLength) {
    reasons.push('длина стыка ' + length + ' мм меньше минимальной ' + minLength + ' мм');
  }
  const minWidth = num(p.MinWidth);
  const width = num(ctx.width);
  if (minWidth != null && minWidth > 0 && width != null && width < minWidth) {
    reasons.push('ширина ' + width + ' мм меньше минимальной ' + minWidth + ' мм');
  }
  const t1 = num(p.Thick1);
  const thick1 = num(ctx.thick1);
  if (t1 != null && t1 > 0 && thick1 != null && Math.abs(thick1 - t1) > 0.5) {
    reasons.push('толщина детали ' + thick1 + ' мм не совпадает с Thick1=' + t1 + ' мм');
  }
  const t2 = num(p.Thick2);
  const thick2 = num(ctx.thick2);
  if (t2 != null && t2 > 0 && thick2 != null && Math.abs(thick2 - t2) > 0.5) {
    reasons.push('толщина второй детали ' + thick2 + ' мм не совпадает с Thick2=' + t2 + ' мм');
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * Сколько единиц фурнитуры нужно на стык такой длины.
 * @param {object} scheme схема или позиция с таблицей
 * @param {number} length длина стыка, мм
 * @param {object} [opts] {saturate} — если большей строки нет, взять последнюю
 * @returns {number|null}
 */
export function schemeQuantity(scheme, length, opts = {}) {
  return planCount(scheme, length, opts);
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
