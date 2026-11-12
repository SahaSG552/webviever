// src/sketch/profilelib.js — ФАСАД библиотеки профилей паза (слой L3).
//
// Хранилище ИМЕНОВАННЫХ сечений, которыми пользователь делает «паз с профилем»
// (вид операции profileGroove). Формат записи — docs/agents/cuts.md
// («Библиотека профилей»):
//   [{ id, name, source: 'bazis'|'user', prof: {ccw, elems}, anchor: {x, y} }]
// Для чтения из 3Д обязателен только `prof` в формате контура Базиса.
//
// РАЗДЕЛЕНИЕ ОТВЕТСТВЕННОСТИ (почему модуль 2D, а не в src/profiles.js):
//   src/profiles.js — общий СЛОВАРЬ видов профиля и встроенная библиотека
//   (владелец — 3D-сторона, он же её не расширяет пользовательскими записями);
//   здесь — пользовательские записи, localStorage и сопоставление «нарисованное
//   сечение → библиотечный профиль».
//
// ЧИСТОЕ ЯДРО вынесено в src/ops/profile-catalog.js (слой L2): привязка
// сечения, нормализация, геометрия, сопоставление, обзор каталога. Здесь
// остаётся только хранилище (localStorage) — поэтому ядро тестируется в node
// и переиспользуется движком скриптов.
//
// Модуль — чистый ESM без DOM и без node:-API (браузер и node-тесты).

import {
  PROFILE_LIBRARY,
  profileGeomOf,
  profileNormalize,
  sameGeometry,
} from '../ops/profiles.js';
import {
  sectionBounds, anchorProfile, normalizeEntry as normalizeEntryCore, geomOf,
  allProfiles as allCatalogProfiles,
  catalogById, catalogOptions as catalogOptionsOf, matchProfile as matchProfileOf, nameFor as nameForOf,
} from '../ops/profile-catalog.js';

// Ядро переиспользуется без изменений — здесь только экспорт для потребителей.
export { sectionBounds, anchorProfile, geomOf };
export { PROFILE_LIBRARY, profileGeomOf, profileNormalize, sameGeometry };

/** Ключ localStorage с пользовательскими профилями. */
export const PROFILE_STORE_KEY = 'bazis-sketch-profiles/v1';

/** Версия формата хранилища. */
const FORMAT_V = 1;

/** localStorage может отсутствовать (node, приватный режим) — тогда память. */
function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

let memStore = null;

// ── ЗАПИСЬ ───────────────────────────────────────────────────────────────────
let seq = 0;
function newId() {
  seq += 1;
  const rnd = (Math.random().toString(36).slice(2, 8));
  return `p${Date.now().toString(36)}${seq}${rnd}`;
}

/**
 * Привести запись к формату библиотеки (id новой записи генерируется тут).
 * Ядро (src/ops/profile-catalog.js) id не генерирует — это его забота.
 */
export function normalizeEntry(raw) {
  return normalizeEntryCore(raw, raw && raw.id ? raw.id : newId());
}

// ── ХРАНИЛИЩЕ ────────────────────────────────────────────────────────────────
/**
 * Пользовательские профили из localStorage.
 * Битое или чужое содержимое молча даёт пустой список — редактор не должен
 * падать из-за мусора в хранилище.
 */
export function loadUser() {
  const s = storage();
  let raw = s ? s.getItem(PROFILE_STORE_KEY) : memStore;
  if (!raw) return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.profiles) ? data.profiles : null);
  if (!list) return [];
  return list.map(normalizeEntry).filter(Boolean);
}

/** Записать пользовательские профили (снимок — как в persist.js: {v, profiles}). */
export function saveUser(list) {
  const clean = (Array.isArray(list) ? list : []).map(normalizeEntry).filter(Boolean);
  const json = JSON.stringify({ v: FORMAT_V, profiles: clean });
  const s = storage();
  if (s) {
    try {
      s.setItem(PROFILE_STORE_KEY, json);
    } catch {
      memStore = json;
    }
  } else {
    memStore = json;
  }
  return clean;
}

/**
 * Добавить нарисованное сечение в библиотеку.
 * @param {{name?:string, prof:object|Array}} entry
 * @returns {object|null} запись или null, если сечения нет
 */
export function addProfile(entry) {
  const rec = normalizeEntry({ ...entry, id: (entry && entry.id) || newId() });
  if (!rec) return null;
  const list = loadUser();
  list.push(rec);
  saveUser(list);
  return rec;
}

/** Удалить пользовательскую запись по id (built-in не удаляется). */
export function removeProfile(id) {
  const list = loadUser();
  const next = list.filter((r) => r.id !== String(id));
  saveUser(next);
  return next.length !== list.length;
}

/** Переименовать пользовательскую запись. */
export function renameProfile(id, name) {
  const list = loadUser();
  let done = false;
  for (const r of list) {
    if (r.id === String(id)) { r.name = String(name || r.name); done = true; }
  }
  if (done) saveUser(list);
  return done;
}

// ── ОБЗОР: встроенные + пользовательские ─────────────────────────────────────
/**
 * Все профили в едином виде {id, name, source, prof?, kind?, params?}.
 * Встроенные — из PROFILE_LIBRARY (source 'bazis'), пользовательские — сверху.
 */
export function allProfiles() {
  return allCatalogProfiles(loadUser());
}

/**
 * Запись библиотеки по id (своими или встроенная).
 * Встроенная отдаётся как есть ({id,title,kind,params}) — её сечение строит
 * geomOf через profileGeomOf, искать prof у неё не нужно.
 * @param {string} id идентификатор записи
 * @param {Array} [catalog] каталог (по умолчанию — свои + встроенные)
 */
export function profileByIdAny(id, catalog) {
  return catalogById(catalog || allProfiles(), id);
}

/**
 * Опции для поля «Профиль» (select).
 * @param {Array} [catalog] каталог (по умолчанию — свои + встроенные)
 * @returns {Array<{value:string,label:string,source:string}>}
 */
export function profileOptions(catalog) {
  return catalogOptionsOf(catalog || allProfiles());
}

// ── СОПОСТАВЛЕНИЕ ────────────────────────────────────────────────────────────
/**
 * Опознать сечение по библиотеке.
 * @param {object|Array} prof сечение операции
 * @param {object} [opts] {thk, tol, catalog}
 * @returns {object|null} запись библиотеки
 */
export function matchProfile(prof, opts = {}) {
  return matchProfileOf(prof, { ...opts, catalog: opts.catalog || allProfiles() });
}

/** Имя опознанного профиля (null — сечение нестандартное/не в библиотеке). */
export function nameFor(prof, opts = {}) {
  return nameForOf(prof, { ...opts, catalog: opts.catalog || allProfiles() });
}

// ── ЭКСПОРТ / ИМПОРТ .json ───────────────────────────────────────────────────
/** Снимок библиотеки в JSON (только пользовательские записи). */
export function toJson(list) {
  const data = list || loadUser();
  return JSON.stringify({ v: FORMAT_V, profiles: data.map(normalizeEntry).filter(Boolean) }, null, 2);
}

/**
 * Чтение JSON-снимка. Терпимо: строка «не библиотека» → пустой список.
 * @returns {Array} записи (без записи в хранилище)
 */
export function fromJson(text) {
  let data;
  try {
    data = JSON.parse(String(text || ''));
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.profiles) ? data.profiles : null);
  if (!list) return [];
  return list.map(normalizeEntry).filter(Boolean);
}

/** Импортировать снимок в хранилище: дополнение без повторов id и без дублей имён. */
export function importJson(text) {
  const incoming = fromJson(text);
  const list = loadUser();
  const byName = new Map(list.map((r) => [r.name, true]));
  for (const rec of incoming) {
    if (list.some((r) => r.id === rec.id) || byName.get(rec.name)) continue;
    list.push(rec);
    byName.set(rec.name, true);
  }
  saveUser(list);
  return list;
}
