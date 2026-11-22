// local.js — локальный редактируемый слой каталогов материалов и фурнитуры.
//
// Базы Базиса (.FDB / Fasteners.config) остаются источником истины и доступны
// только на чтение в браузере. Редактор пишет НЕ в них, а в локальный слой
// (localStorage): добавленные/изменённые записи и список удалённых. Слой
// накладывается поверх публикации при загрузке, поэтому редактор сразу виден
// всему приложению. Экспорт/импорт JSON — мост для переноса правок и будущего
// помощника записи в FDB.

const MAT_KEY = 'bv.catalog.materials.v1';
const FURN_KEY = 'bv.catalog.furniture.v1';
const VERSION = 1;

function storage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function read(key) {
  const s = storage();
  if (!s) return null;
  try {
    const v = JSON.parse(s.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

function write(key, value) {
  const s = storage();
  if (!s) return;
  try { s.setItem(key, JSON.stringify(value)); } catch { /* переполнение — не ломаем UI */ }
}

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function emptyMaterials() {
  return { version: VERSION, baseStamp: '', items: {}, deleted: [] };
}
function emptyFurniture() {
  return { version: VERSION, baseStamp: '', items: {}, deleted: [], groups: [] };
}

/* ─────────────────────────── материалы ─────────────────────────── */

export function readMaterialCatalog() {
  const v = read(MAT_KEY) || emptyMaterials();
  return {
    version: VERSION,
    baseStamp: v.baseStamp || '',
    items: v.items && typeof v.items === 'object' ? v.items : {},
    deleted: Array.isArray(v.deleted) ? v.deleted.map(String) : [],
  };
}

export function writeMaterialCatalog(cat) {
  const out = {
    version: VERSION,
    baseStamp: cat && cat.baseStamp || '',
    items: cat && cat.items || {},
    deleted: cat && Array.isArray(cat.deleted) ? cat.deleted : [],
  };
  write(MAT_KEY, out);
  return out;
}

export function materialChangesCount() {
  const c = readMaterialCatalog();
  return Object.keys(c.items).length + c.deleted.length;
}

export function resetMaterialCatalog() {
  const s = storage();
  if (s) try { s.removeItem(MAT_KEY); } catch { /* ignore */ }
}

function fieldsOf(db) {
  if (!db || !db.F) return [];
  return Object.keys(db.F).sort((a, b) => db.F[a] - db.F[b]);
}

/** Строка публикации → нормализованный материал (только поля из публикации). */
export function materialFromRow(db, row) {
  if (!db || !row) return null;
  const out = {};
  for (const name of fieldsOf(db)) out[name] = row[db.F[name]] == null ? '' : String(row[db.F[name]]);
  return out;
}

/** Нормализованный материал → строка в формате публикации. */
export function materialToRow(db, m) {
  const out = new Array(fieldsOf(db).length).fill('');
  if (!db || !m) return out;
  for (const name of fieldsOf(db)) out[db.F[name]] = m[name] == null ? '' : String(m[name]);
  return out;
}

/** Наложить локальный слой на публикацию. Возвращает НОВЫЙ объект db. */
export function applyMaterialCatalog(db) {
  if (!db || !Array.isArray(db.rows)) return db;
  const cat = readMaterialCatalog();
  if (!Object.keys(cat.items).length && !cat.deleted.length) return db;
  const deleted = new Set(cat.deleted.map(String));
  const F = db.F;
  const byId = new Map();
  const rows = [];
  for (const row of db.rows) {
    const id = String(row[F.ID_M] == null ? '' : row[F.ID_M]);
    if (deleted.has(id)) continue;
    const idx = rows.length;
    rows.push(row);
    byId.set(id, idx);
  }
  for (const [id, item] of Object.entries(cat.items)) {
    if (deleted.has(String(id))) continue;
    const row = materialToRow(db, item);
    const at = byId.get(String(id));
    if (at == null) byId.set(String(id), rows.push(row) - 1);
    else rows[at] = row;
  }
  return { ...db, rows, total: rows.length, localStamp: cat.baseStamp || '' };
}

/** Сохранить материал в локальный слой (добавить или изменить). */
export function saveMaterial(m, baseStamp) {
  const cat = readMaterialCatalog();
  if (!m || !m.ID_M) m = { ...m, ID_M: uid('m') };
  if (!cat.baseStamp && baseStamp) cat.baseStamp = String(baseStamp);
  cat.items[String(m.ID_M)] = { ...m };
  cat.deleted = cat.deleted.filter(id => id !== String(m.ID_M));
  return writeMaterialCatalog(cat);
}

/** Удалить материал из локального слоя (для добавленного — окончательно). */
export function deleteMaterial(id, userAdded = false) {
  const key = String(id);
  const cat = readMaterialCatalog();
  delete cat.items[key];
  if (!userAdded && !cat.deleted.includes(key)) cat.deleted.push(key);
  return writeMaterialCatalog(cat);
}

/** Новый пустой материал в формате публикации. */
export function newMaterial(defaults = {}) {
  return {
    ID_M: uid('m'),
    ARTICLE: '', NAME: '', PRICE: '0.00', ALT_PRICE: '', COEF_EXC: '1.0000',
    COEF_CUT: '1.0000', WEIGHT: '0.000', NOAVAIL: '0', ROUND_MODE: '0.0000',
    MEASURE: 'кв. м', ID_GRM: '', GROUP_NAME: '', GROUP_TYPE: '2',
    TYPE_NAME: 'Листовой и погонный материалы',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00', EDGE_LABEL: '',
    OVERHANG: '0.00', ISTAPE: '0', TEXTURE: '', COLOR: String(0x9aa3b0),
    COMMENT: '', SYNC: '', ...defaults,
  };
}

/* ─────────────────────────── фурнитура ─────────────────────────── */

export function readFurnitureCatalog() {
  const v = read(FURN_KEY) || emptyFurniture();
  return {
    version: VERSION,
    baseStamp: v.baseStamp || '',
    items: v.items && typeof v.items === 'object' ? v.items : {},
    deleted: Array.isArray(v.deleted) ? v.deleted.map(String) : [],
    groups: Array.isArray(v.groups) ? v.groups : [],
  };
}

export function writeFurnitureCatalog(cat) {
  const out = {
    version: VERSION,
    baseStamp: cat && cat.baseStamp || '',
    items: cat && cat.items || {},
    deleted: cat && Array.isArray(cat.deleted) ? cat.deleted : [],
    groups: cat && Array.isArray(cat.groups) ? cat.groups : [],
  };
  write(FURN_KEY, out);
  return out;
}

export function furnitureChangesCount() {
  const c = readFurnitureCatalog();
  return Object.keys(c.items).length + c.deleted.length + c.groups.length;
}

export function resetFurnitureCatalog() {
  const s = storage();
  if (s) try { s.removeItem(FURN_KEY); } catch { /* ignore */ }
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

/** Наложить локальный слой на каталог фурнитуры. */
export function applyFurnitureCatalog(cat) {
  if (!cat || !Array.isArray(cat.groups)) return cat;
  const local = readFurnitureCatalog();
  if (!Object.keys(local.items).length && !local.deleted.length && !local.groups.length) return cat;
  const deleted = new Set(local.deleted.map(String));
  const groups = [];
  for (const g of cat.groups) {
    const copy = { ...g, fasteners: (g.fasteners || []).filter(f => !deleted.has(String(f.key || f.id))) };
    groups.push(copy);
  }
  const groupById = new Map(groups.map(g => [String(g.id), g]));
  for (const g of local.groups) {
    if (!groupById.has(String(g.id))) {
      const add = { id: String(g.id), name: g.name || '(без имени)', class: g.class ?? null, fasteners: [] };
      groups.push(add);
      groupById.set(add.id, add);
    }
  }
  for (const [key, item] of Object.entries(local.items)) {
    if (deleted.has(String(key))) continue;
    const copy = clone(item);
    copy.key = String(key);
    copy.role = copy.role || null;
    let owner = null;
    for (const g of groups) {
      const i = (g.fasteners || []).findIndex(f => String(f.key || f.id) === String(key));
      if (i >= 0) { owner = { g, i }; break; }
    }
    if (owner) owner.g.fasteners[owner.i] = copy;
    else {
      const g = groupById.get(String(copy.groupId || copy.source?.groupId || '')) || groups[0];
      if (g) { g.fasteners = g.fasteners || []; g.fasteners.push(copy); }
    }
  }
  return { ...cat, groups, stats: { ...(cat.stats || {}), local: true } };
}

/** Сохранить позицию/схему фурнитуры. groupId нужен для новой позиции. */
export function saveFurniture(item, groupId) {
  if (!item) return null;
  const cat = readFurnitureCatalog();
  let key = item.key ? String(item.key) : null;
  if (!key) key = uid('f');
  const copy = clone(item);
  copy.key = key;
  copy.id = copy.id || key;
  if (groupId) copy.groupId = String(groupId);
  cat.items[key] = copy;
  cat.deleted = cat.deleted.filter(x => x !== key);
  return writeFurnitureCatalog(cat);
}

export function deleteFurniture(key, userAdded = false) {
  const k = String(key);
  const cat = readFurnitureCatalog();
  delete cat.items[k];
  if (!userAdded && !cat.deleted.includes(k)) cat.deleted.push(k);
  return writeFurnitureCatalog(cat);
}

export function addFurnitureGroup(group) {
  if (!group || !group.name) return null;
  const cat = readFurnitureCatalog();
  const id = group.id ? String(group.id) : uid('g');
  cat.groups = cat.groups.filter(g => String(g.id) !== id);
  cat.groups.push({ id, name: group.name, class: group.class ?? null });
  return writeFurnitureCatalog(cat);
}

/** Пустая позиция для редактора. */
export function newFurniture(defaults = {}) {
  const key = uid('f');
  return {
    id: key, key, name: 'Новая фурнитура', aliases: [], class: 1, type: null,
    params: {}, dims: {}, table: [], furniture: [], planes: [], elements: null,
    checkIntersection: null, checkIntersectionInside: null, info: null,
    source: { file: 'local', path: 'Локальный каталог', group: 'Локальный каталог' },
    role: null, ...defaults,
  };
}

/* ─────────────────────────── импорт/экспорт ─────────────────────────── */

export function exportCatalog(key) {
  return JSON.stringify(key === 'furniture' ? readFurnitureCatalog() : readMaterialCatalog(), null, 2);
}

export function importCatalog(key, text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('не JSON: ' + e.message); }
  if (!data || typeof data !== 'object') throw new Error('ожидается объект каталога');
  if (key === 'furniture') {
    writeFurnitureCatalog({ ...emptyFurniture(), ...data, version: VERSION });
  } else {
    writeMaterialCatalog({ ...emptyMaterials(), ...data, version: VERSION });
  }
  return true;
}
