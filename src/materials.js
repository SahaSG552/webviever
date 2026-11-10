// materials.js — БД материалов БАЗИС (выгрузка DBConvert/bz_materials.json → public/db/materials.json).
// Листовые: GROUP_TYPE=2. COLOR — int TColor (decimal), TEXTURE — локальный путь (в веб недоступен).
let cache = null;

export async function loadMaterials() {
  if (cache) return cache;
  const r = await fetch('/db/materials.json');
  if (!r.ok) throw new Error('БД материалов не найдена: /db/materials.json');
  const j = await r.json();
  const F = {};
  j.fields.forEach((f, i) => { F[f] = i; });
  cache = { F, rows: j.rows || [], stamp: j.stamp || '', total: j.total || 0 };
  return cache;
}

export function sheetRows(db) {
  return db.rows.filter(r => r[db.F.GROUP_TYPE] === '2');
}

export function rowGet(db, r, name) { return r[db.F[name]]; }

// int TColor (Delphi 0x00BBGGRR, в БД decimal) → css hex
export function tcolorCss(v) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return '#000000';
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

export const TYPENAMES = { 2: 'Листовые', 3: 'Кромка', 4: 'Фурнитура', 1: 'Комплекты' };

// дерево групп как в БАЗИС: тип → группы (ID_GRM + имя)
export function groupTree(db) {
  const types = {};
  for (const r of db.rows) {
    if (r.length <= Math.max(...Object.values(db.F))) continue;
    const t = r[db.F.GROUP_TYPE] || '?', g = r[db.F.ID_GRM] || '?', gn = r[db.F.GROUP_NAME] || '?';
    if (!types[t]) types[t] = { name: TYPENAMES[t] || ('Тип ' + t), groups: {} };
    if (!types[t].groups[g]) types[t].groups[g] = { name: gn, count: 0 };
    types[t].groups[g].count++;
  }
  return types;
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
