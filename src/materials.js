// materials.js — БД материалов БАЗИС (выгрузка DBConvert/bz_materials.json → public/db/materials.json).
// Листовые: GROUP_TYPE=2 (эффективный тип ветки). COLOR — в FDB пуст: PARAM_1 это ColorUse, а не цвет. TEXTURE — локальный путь (в веб недоступен).
// Локальный редактируемый слой (src/catalog/local.js) накладывается поверх
// публикации: добавленные/изменённые материалы сразу видны всем экранам.
import { applyMaterialCatalog, readMaterialCatalog } from './catalog/local.js';

let cache = null;

export async function loadMaterials() {
  if (cache) return cache;
  const r = await fetch('/db/materials.json');
  if (!r.ok) throw new Error('БД материалов не найдена: /db/materials.json');
  const j = await r.json();
  const F = {};
  j.fields.forEach((f, i) => { F[f] = i; });
  let db = { F, fields: j.fields, rows: j.rows || [], groups: j.groups || [], stamp: j.stamp || '', total: j.total || 0, source: j.source || null };
  try { db = applyMaterialCatalog(db); } catch { /* локальный слой не должен ломать базу */ }
  cache = db;
  return cache;
}

/** Сбросить кэш после правки локального слоя. */
export function invalidateMaterials() { cache = null; }

/**
 * Загруженная БД материалов (или null — ещё не грузили).
 * Нужен СИНХРОННО: движок скриптов синхронен, а база грузится асинхронно
 * при старте приложения.
 */
export function materialsCache() { return cache; }

/** Есть ли локальные правки материалов (для бейджа/меню). */
export function hasLocalMaterials() {
  const c = readMaterialCatalog();
  return Object.keys(c.items).length > 0 || c.deleted.length > 0;
}

export function sheetRows(db) {
  return db.rows.filter(r => r[db.F.GROUP_TYPE] === '2');
}

export function rowGet(db, r, name) { return r[db.F[name]]; }

// int TColor (Delphi 0x00BBGGRR, в БД decimal) → css hex.
// Пустое/некорректное значение — нейтральный серый, а не чёрный: в FDB
// PARAM_1 у всех материалов одинаковый ColorUse, поэтому это не цвет материала.
export function tcolorCss(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return '#9aa3b0';
  const r = n & 255, g = (n >> 8) & 255, b = (n >> 16) & 255;
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}
// int TColor → hex-строка формата matColor (без #)
export function tcolorHexStr(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return '';
  return (n & 0xffffff).toString(16).padStart(6, '0').toUpperCase();
}

export function thickList(db) {
  const set = new Set();
  for (const r of sheetRows(db)) if (r[db.F.THICKNESS]) set.add(r[db.F.THICKNESS]);
  return [...set].sort((a, b) => parseFloat(a) - parseFloat(b));
}

export const TYPENAMES = {
  1: 'Прочие материалы',
  2: 'Листовой и погонный материалы',
  3: 'Кромочный материал',
  4: 'Фурнитура',
};

/**
 * Дерево групп как в БАЗИС: иерархия из db.groups (поле entry — родитель).
 * Возвращает массив корневых узлов с вложенными children.
 * Каждый узел: { id, name, entry, type, path, count, children }.
 * count — количество материалов в группе (прямых, без потомков).
 */
export function groupTree(db) {
  if (!db.groups || !db.groups.length) return [];
  // Счётчики материалов по ID_GRM
  const counts = new Map();
  for (const r of db.rows) {
    if (r.length <= Math.max(...Object.values(db.F))) continue;
    const gid = String(r[db.F.ID_GRM] || '');
    if (gid) counts.set(gid, (counts.get(gid) || 0) + 1);
  }
  // Строим Map id → узел
  const nodes = new Map();
  for (const g of db.groups) {
    nodes.set(g.id, {
      id: g.id,
      name: g.name,
      entry: g.entry || '',
      type: g.type,
      path: g.path || g.name,
      count: counts.get(g.id) || 0,
      children: [],
    });
  }
  // Связываем дети с родителями
  const roots = [];
  for (const node of nodes.values()) {
    if (node.entry && nodes.has(node.entry)) {
      nodes.get(node.entry).children.push(node);
    } else {
      roots.push(node);
    }
  }
  // Сортируем по имени
  const sortRecursive = (list) => {
    list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    for (const n of list) if (n.children.length) sortRecursive(n.children);
  };
  sortRecursive(roots);
  return roots;
}

/** Плоский список групп с полными путями (для совместимости). */
export function groupList(db) {
  if (!db.groups) return [];
  return db.groups.map(g => ({ ...g, count: 0 }));
}

/** Найти группу по ID. */
export function groupById(db, id) {
  if (!db.groups) return null;
  return db.groups.find(g => g.id === String(id)) || null;
}

/** Найти группу по полному пути. */
export function groupByPath(db, path) {
  if (!db.groups) return null;
  return db.groups.find(g => g.path === path) || null;
}

export function searchSheets(db, q, thick, type, group) {
  const s = (q || '').trim().toLowerCase();
  return db.rows.filter(r => {
    if (r.length <= Math.max(...Object.values(db.F))) return false;
    if (type && r[db.F.GROUP_TYPE] !== type) return false;
    if (group && r[db.F.ID_GRM] !== group) return false;
    if (thick && type === '2' && r[db.F.THICKNESS] !== thick) return false;
    if (!s) return true;
    return (r[db.F.NAME] || '').toLowerCase().includes(s) || (r[db.F.ARTICLE] || '').toLowerCase().includes(s);
  }).slice(0, 200);
}

/* ─────────────────────────── кромки (E0) ───────────────────────────
 *
 * Кромочный материал в LITE_MAIN.FDB — строка MATERIAL с GROUP_TYPE='3' и
 * полями MATERIAL_ADVANCE (THICKNESS/WIDTH/OVERHANG/LABEL_EDGE/ISTAPE).
 * Цвет/текстура — уже в публикации (COLOR/TEXTURE). Не хардкодим «1×19»:
 * ширина и толщина приходят из базы, строка — только fallback.
 */

const edgeIndexCache = new WeakMap();

/** Строки кромочных материалов (GROUP_TYPE='3'). */
export function edgeRows(db) {
  if (!db || !Array.isArray(db.rows)) return [];
  const F = db.F;
  return db.rows.filter(r => r.length > F.GROUP_TYPE && r[F.GROUP_TYPE] === '3' && r[F.NAME]);
}

/** Ключ кромки: имя + артикул (одно имя с разным артикулом — разные материалы). */
export function edgeMaterialKey(m) {
  return `${m && m.name || ''}\r${m && m.article || ''}`;
}

/** Строка публикации → объект кромочного материала. */
export function edgeMaterialOf(db, row) {
  if (!row || !db) return null;
  const F = db.F;
  const g = (name) => (F[name] != null ? row[F[name]] : '');
  const article = String(g('ARTICLE') || '');
  const label = String(g('EDGE_LABEL') || '');
  const colorInt = parseInt(g('COLOR'), 10);
  const name = String(g('NAME') || '');
  return {
    id: String(g('ID_M') || ''),
    key: edgeMaterialKey({ name, article }),
    name,
    article,
    sign: label || article || name,
    label,
    thickness: parseFloat(g('THICKNESS')) || 0,
    width: parseFloat(g('WIDTH')) || 0,
    overhang: parseFloat(g('OVERHANG')) || 0,
    isTape: g('ISTAPE') === '1',
    color: Number.isFinite(colorInt) ? tcolorCss(colorInt) : '#9aa3b0',
    colorInt: Number.isFinite(colorInt) ? colorInt : null,
    texture: String(g('TEXTURE') || ''),
    group: String(g('GROUP_NAME') || ''),
  };
}

/** Все кромочные материалы объектами. */
export function edgeMaterials(db) {
  return edgeRows(db).map(row => edgeMaterialOf(db, row)).filter(Boolean);
}

/** Индекс кромки по имени/артикулу (создаётся один раз на публикацию). */
export function edgeMaterialIndex(db) {
  if (!db) return new Map();
  let idx = edgeIndexCache.get(db);
  if (idx) return idx;
  idx = new Map();
  for (const m of edgeMaterials(db)) {
    const keys = [m.key, m.name.toLowerCase(), `${m.name.toLowerCase()}\r${m.article.toLowerCase()}`];
    for (const k of keys) if (k && !idx.has(k)) idx.set(k, m);
  }
  edgeIndexCache.set(db, idx);
  return idx;
}

/**
 * Найти кромку по имени/полному имени «Имя\rАртикул»/ключу.
 * @returns {object|null}
 */
export function edgeMaterialByName(db, name, article) {
  const full = String(name == null ? '' : name);
  const [n0, a0] = full.split(/[\r\n]/);
  const n = String(n0 || '').trim().toLowerCase();
  const a = String(article != null ? article : (a0 || '')).trim().toLowerCase();
  const idx = edgeMaterialIndex(db);
  if (a) {
    const hit = idx.get(`${n}\r${a}`);
    if (hit) return hit;
  }
  const byName = idx.get(n) || idx.get(full.toLowerCase());
  if (byName) return byName;
  const list = edgeMaterials(db);
  return list.find(m => m.name.toLowerCase() === n && (!a || m.article.toLowerCase() === a)) || null;
}

/** Поиск кромки по имени/артикулу/метке; фильтры — толщина/ширина. */
export function searchEdgeMaterials(db, query, opts = {}) {
  const q = String(query || '').trim().toLowerCase();
  const th = opts.thickness != null ? Number(opts.thickness) : null;
  const width = opts.width != null ? Number(opts.width) : null;
  const limit = opts.limit != null ? Math.max(1, Number(opts.limit)) : 200;
  const list = edgeMaterials(db).filter(m => {
    if (Number.isFinite(th) && Math.abs(m.thickness - th) > 0.001) return false;
    if (Number.isFinite(width) && Math.abs(m.width - width) > 0.001) return false;
    if (!q) return true;
    return [m.name, m.article, m.label, m.sign].some(s => String(s || '').toLowerCase().includes(q));
  });
  return list.slice(0, limit);
}
