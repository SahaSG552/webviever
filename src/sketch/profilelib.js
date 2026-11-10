// src/sketch/profilelib.js — БИБЛИОТЕКА ПРОФИЛЕЙ ПАЗА (2D-редактор).
//
// Хранилище ИМЕНОВАННЫХ сечений, которыми пользователь делает «паз с профилем»
// (вид операции profileGroove). Формат записи — docs/agents/cuts.md
// («Библиотека профилей»):
//   [{ id, name, source: 'bazis'|'user', prof: {ccw, elems}, anchor: {x, y} }]
// Для чтения из 3Д обязателен только `prof` в формате контура Базиса.
//
// РАЗДЕЛЕНИЕ ОТВЕТСТВЕННОСТИ (почему модуль 2Д, а не в src/profiles.js):
//   src/profiles.js — общий СЛОВАРЬ видов профиля и встроенная библиотека
//   (владелец — 3D-сторона, он же её не расширяет пользовательскими записями);
//   здесь — пользовательские записи, localStorage и сопоставление «нарисованное
//   сечение → библиотечный профиль».
//
// ПРИВЯЗКА: сечение хранится ПРИВЯЗАННЫМ к началу (min габарита → (0;0)), а
// исходное положение записано в `anchor`. Без этого сопоставление с
// встроенными профилями не сошлось бы: у rect/chamfer грань лежит при y=0, а у
// fillet/corner сечение выражено при y=thk (см. builders в profiles.js), и
// sameGeometry сравнивает точки АБСОЛЮТНО.
//
// Габарит считается ПО РЕАЛЬНОМУ ОБХОДУ дуги, а не по полным окружностям
// (`profileBounds` в profiles.js расширяет дугу до всей окружности): иначе
// скругление встало бы над гранью на радиус, а по договору редактора профиля
// (docs/agents/cuts.md, «Паз с профилем») грань — это точка (0;0) в системе координат профиля.
//
// Модуль — чистый ESM без DOM и без node:-API (браузер и node-тесты).

import {
  PROFILE_LIBRARY,
  profileGeomOf,
  profileNormalize,
  sameGeometry,
} from '../profiles.js';

/** Ключ localStorage с пользовательскими профилями. */
export const PROFILE_STORE_KEY = 'bazis-sketch-profiles/v1';

/** Версия формата хранилища. */
const FORMAT_V = 1;

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

/** localStorage может отсутствовать (node, приватный режим) — тогда память. */
function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

let memStore = null;

// ── ГЕОМЕТРИЯ: привязка ──────────────────────────────────────────────────────
const elemsOf = prof => {
  if (!prof) return [];
  if (Array.isArray(prof)) return prof;
  return Array.isArray(prof.elems) ? prof.elems : [];
};

const EPS = 1e-9;

/**
 * Точки реального обхода дуги — ровно та же дискретизация (24 шага, направление
 * по `dir`, концы из `p1`/`p2`), что у `pointsOf` в profiles.js, потому что
 * именно эти точки сравнивает `sameGeometry`.
 */
function arcPoints(e, steps = 24) {
  const cx = num(e.c && e.c.x), cy = num(e.c && e.c.y);
  const r = num(e.r) || Math.hypot(num(e.p1 && e.p1.x) - cx, num(e.p1 && e.p1.y) - cy);
  const a1 = Math.atan2(num(e.p1 && e.p1.y) - cy, num(e.p1 && e.p1.x) - cx);
  let a2 = Math.atan2(num(e.p2 && e.p2.y) - cy, num(e.p2 && e.p2.x) - cx);
  const ccw = e.dir === true || e.dir === 1 || e.dir === '1';
  if (ccw) { while (a2 <= a1 + EPS) a2 += Math.PI * 2; }
  else { while (a2 >= a1 - EPS) a2 -= Math.PI * 2; }
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = a1 + (a2 - a1) * i / steps;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/**
 * Габарит сечения по ФАКТИЧЕСКОЙ геометрии: дуга даёт свою четверть, а не всю
 * окружность. @returns {{x0,y0,x1,y1,w,h}|null}
 */
export function sectionBounds(prof) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = p => {
    if (!p) return;
    const x = num(p.x), y = num(p.y);
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (const e of elems) {
    if (!e) continue;
    if (e.t === 'circle') {
      const r = num(e.r), cx = num(e.c && e.c.x), cy = num(e.c && e.c.y);
      put({ x: cx - r, y: cy - r });
      put({ x: cx + r, y: cy + r });
      continue;
    }
    put(e.p1);
    put(e.p2);
    if (e.t === 'arc' && e.c) for (const p of arcPoints(e)) put(p);
  }
  if (!Number.isFinite(x0)) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Копия сечения, сдвинутая на (dx;dy) — дуги остаются XML-готовыми. */
function shiftProfile(prof, dx, dy) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  const moved = elems.map(e => {
    const c = { ...e };
    for (const key of ['p1', 'p2', 'c']) {
      if (c[key]) c[key] = { x: num(c[key].x) - dx, y: num(c[key].y) - dy };
    }
    return c;
  });
  return profileNormalize({ ccw: prof && prof.ccw !== undefined ? prof.ccw : true, elems: moved });
}

/**
 * Привязать сечение к началу: min габарита → (0;0).
 * @param {object|Array} prof сечение
 * @returns {{prof:object, anchor:{x:number,y:number}}|null}
 */
export function anchorProfile(prof) {
  const bb = sectionBounds(prof);
  if (!bb) return null;
  return { prof: shiftProfile(prof, bb.x0, bb.y0), anchor: { x: bb.x0, y: bb.y0 } };
}

// ── ЗАПИСЬ ───────────────────────────────────────────────────────────────────
let seq = 0;
function newId() {
  seq += 1;
  const rnd = (Math.random().toString(36).slice(2, 8));
  return `p${Date.now().toString(36)}${seq}${rnd}`;
}

/**
 * Привести произвольную запись к формату библиотеки.
 * @returns {object|null} null — если сечения нет или оно пустое
 */
export function normalizeEntry(raw) {
  if (!raw) return null;
  const prof = anchorProfile(raw.prof || raw);
  if (!prof) return null;
  const id = raw.id ? String(raw.id) : newId();
  const name = raw.name ? String(raw.name) : (raw.title ? String(raw.title) : 'Профиль');
  return {
    id,
    name,
    source: raw.source === 'bazis' ? 'bazis' : 'user',
    prof: prof.prof,
    anchor: prof.anchor,
  };
}

/** Сечение записи библиотеки (для built-in — по параметрам и толщине). */
export function geomOf(rec, thk) {
  if (!rec) return null;
  if (rec.prof) return profileNormalize(rec.prof);
  return profileGeomOf(rec, thk);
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
  const next = list.filter(r => r.id !== String(id));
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
  const bazis = PROFILE_LIBRARY.map(lib => ({
    id: lib.id,
    name: lib.title,
    source: 'bazis',
    kind: lib.kind,
    params: lib.params,
    prof: null,
  }));
  return [...loadUser(), ...bazis];
}

/**
 * Запись библиотеки по id (своими или встроенная).
 * Встроенная отдаётся как есть ({id,title,kind,params}) — её сечение строит
 * geomOf через profileGeomOf, искать prof у неё не нужно.
 */
export function profileByIdAny(id) {
  const key = String(id || '');
  if (!key) return null;
  return loadUser().find(r => r.id === key)
    || PROFILE_LIBRARY.find(lib => lib.id === key)
    || null;
}

/**
 * Опции для поля «Профиль» (select).
 * @returns {Array<{value:string,label:string,source:string}>}
 */
export function profileOptions() {
  return allProfiles().map(r => ({ value: r.id, label: r.name, source: r.source }));
}

// ── СОПОСТАВЛЕНИЕ ────────────────────────────────────────────────────────────
/**
 * Опознать сечение по библиотеке.
 *
 * CANDIDATE и КАЖДЫЙ эталон привязываются к началу перед сравнением — иначе
 * fillet, выраженный при y=thk, никогда не совпал бы с тем же fillet,
 * нарисованным у y=0 (sameGeometry сравнивает точки абсолютно).
 *
 * @param {object|Array} prof сечение операции
 * @param {object} [opts] {thk, tol}
 * @returns {object|null} запись библиотеки
 */
export function matchProfile(prof, opts = {}) {
  const thk = num(opts.thk, 16);
  const tol = num(opts.tol, 0.05);
  const cand = anchorProfile(prof);
  if (!cand) return null;
  for (const rec of allProfiles()) {
    const ref = anchorProfile(geomOf(rec, thk));
    if (!ref) continue;
    if (sameGeometry(cand.prof, ref.prof, tol)) return rec;
  }
  return null;
}

/** Имя опознанного профиля (null — сечение нестандартное/не в библиотеке). */
export function nameFor(prof, opts = {}) {
  const m = matchProfile(prof, opts);
  return m ? m.name : null;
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
  const byName = new Map(list.map(r => [r.name, true]));
  for (const rec of incoming) {
    if (list.some(r => r.id === rec.id) || byName.get(rec.name)) continue;
    list.push(rec);
    byName.set(rec.name, true);
  }
  saveUser(list);
  return list;
}
