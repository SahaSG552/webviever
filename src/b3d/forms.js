// src/b3d/forms.js — каталог форм сверления в payload'е .b3d.
//
// Базис связывает свойства по ИМЕНАМ: форма — запись с полями Model/DateTime/
// Fixed/Holes/Undo/Color/Depth/Trans(Objs). Крепёж ссылается на форму числом
// DateTime. Ключ не является хешем геометрии (в боевых файлах одна и та же
// форма 3x1 встречается с разными ключами), поэтому новую форму можно
// синтезировать: клонировать существующую и поменять геометрию/ключ.
//
// Модуль чистый ESM: браузер + node-тесты.

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v) => (v === undefined || v === null ? '' : String(v));

function kid(rec, name) {
  return ((rec && rec.kids) || []).find((k) => k && k.name === name) || null;
}

/** Запись каталога сверления? (Model — строка, DateTime — int32). */
export function isFormRecord(rec) {
  if (!rec || rec.type !== 0) return false;
  const m = kid(rec, 'Model');
  const d = kid(rec, 'DateTime');
  return !!(m && m.type === 6 && d && d.type === 4);
}

/** Ветка каталога форм: обычно ребёнок корня № 3, иначе — первая подходящая. */
export function findFormCatalog(roots) {
  const root = roots && roots[0];
  if (!root) return null;
  const candidates = [];
  for (const [i, k] of (root.kids || []).entries()) {
    if (!k || k.type !== 0 || !Array.isArray(k.kids)) continue;
    if (!k.kids.some(isFormRecord)) continue;
    candidates.push({ rec: k, index: i });
  }
  if (!candidates.length) return null;
  const preferred = candidates.find((c) => c.index === 3);
  return (preferred || candidates[0]).rec;
}

/** Геометрия формы: радиус/диаметр и глубина. */
export function formInfo(rec) {
  if (!rec) return null;
  const keyKid = kid(rec, 'DateTime');
  const modelKid = kid(rec, 'Model');
  const fixed = kid(rec, 'Fixed') || kid(rec, 'Holes') || kid(rec, 'Undo');
  const depth = kid(rec, 'Depth');
  let r = fixed ? Math.abs(num(fixed.v)) : 0;
  let d = depth ? Math.abs(num(depth.v)) : 0;
  if ((!r || !d)) {
    const objs = kid(rec, 'Trans');
    const inner = objs && kid(objs, 'Objs');
    const grid = inner && kid(inner, 'GridSize');
    const scale = inner && kid(inner, 'Scale');
    if (!r && grid) r = Math.abs(num(grid.v));
    if (!d && scale) d = Math.abs(num(scale.v));
  }
  return {
    key: keyKid ? num(keyKid.v) : null,
    name: str(modelKid && modelKid.v),
    r,
    depth: d,
  };
}

const close = (a, b) => Math.abs(num(a) - num(b)) <= 1e-6;

function sameForm(info, want) {
  return !!info && close(info.r, want.r) && close(info.depth, want.depth);
}

function setNum(rec, name, value) {
  const k = kid(rec, name);
  if (k && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10)) k.v = value;
}

function setStr(rec, name, value) {
  const k = kid(rec, name);
  if (k && k.type === 6) { k.v = value; k.raw = null; }
}

function cloneRec(rec) {
  return {
    name: rec.name,
    idx: rec.idx,
    nameIndex: rec.nameIndex,
    type: rec.type,
    v: rec.v,
    raw: rec.raw,
    kids: (rec.kids || []).map(cloneRec),
  };
}

function usedKeys(catalog) {
  const s = new Set();
  for (const rec of (catalog && catalog.kids) || []) {
    const info = formInfo(rec);
    if (info && Number.isFinite(info.key)) s.add(info.key);
  }
  return s;
}

/**
 * Найти или синтезировать форму под отверстие.
 * @param {object} catalog ветка каталога (findFormCatalog)
 * @param {{name:string, r:number, depth:number}} want
 * @returns {number|null} ключ DateTime для ссылки из крепежа
 */
export function ensureForm(catalog, want) {
  if (!catalog || !Array.isArray(catalog.kids)) return null;
  const r = Math.abs(num(want && want.r));
  const depth = Math.abs(num(want && want.depth));
  if (!r || !depth) return null;
  const name = str(want && want.name).split('\r')[0];
  const spec = { r, depth };
  // 1) Та же геометрия и то же имя — переиспользуем форму.
  for (const rec of catalog.kids) {
    const info = formInfo(rec);
    if (sameForm(info, spec) && info.name === name) return info.key;
  }
  // 2) Другое имя при той же геометрии — тоже годится геометрически, но
  //    Базис показывает имя формы; поэтому создаём свою (как делает сам Базис).
  const tpl = catalog.kids.find(isFormRecord);
  if (!tpl) return null;
  const used = usedKeys(catalog);
  let key = 1000000000 + catalog.kids.length;
  while (used.has(key) || key > 0x7fffffff) key++;
  const rec = cloneRec(tpl);
  rec.name = 'F' + key;
  rec.nameIndex = undefined;
  setStr(rec, 'Model', name);
  setNum(rec, 'DateTime', key);
  setNum(rec, 'Fixed', -r);
  setNum(rec, 'Holes', -r);
  setNum(rec, 'Undo', r);
  setNum(rec, 'Color', r);
  setNum(rec, 'Depth', depth);
  const trans = kid(rec, 'Trans');
  for (const o of (trans && trans.kids) || []) {
    setNum(o, 'GridSize', r);
    setNum(o, 'Scale', depth);
  }
  catalog.kids.push(rec);
  return key;
}

/**
 * Привязать крепёж к форме по его отверстию. Если у крепежа уже есть
 * подходящая форма — не трогаем (сохраняем исходный ключ и имя формы).
 * @returns {number|null} ключ формы
 */
export function applyFastenerForm(rec, node, catalog) {
  const drills = (node && node.fast && node.fast.drill) || [];
  if (!drills.length || !catalog) return null;
  const d = drills[0] || {};
  const r = Math.abs(num(d.r, num(d.d) / 2));
  const depth = Math.abs(num(d.depth));
  if (!r || !depth) return null;
  const keyKid = kid(rec, 'DateTime');
  const current = keyKid ? num(keyKid.v) : null;
  for (const form of catalog.kids) {
    const info = formInfo(form);
    if (info && info.key === current && sameForm(info, { r, depth })) return current;
  }
  const name = str(node && node.name).split('\r')[0];
  const key = ensureForm(catalog, { name, r, depth });
  if (key === null) return null;
  if (keyKid) keyKid.v = key;
  return key;
}
