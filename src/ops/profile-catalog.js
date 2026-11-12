// src/ops/profile-catalog.js — ЧИСТОЕ ЯДРО каталога профилей паза (слой L2).
//
// Здесь всё, что не зависит от хранилища: привязка сечения, нормализация
// записи, геометрия по записи, сопоставление «нарисованное сечение →
// библиотечный профиль» и обзор каталога.
//
// localStorage (пользовательские записи) остаётся в фасаде L3
// (src/sketch/profilelib.js) — ядро от него не зависит, поэтому работает и в
// node-тестах, и в движке скриптов.
//
// ПРИВЯЗКА: сечение хранится ПРИВЯЗАННЫМ к началу (min габарита → (0;0)), а
// исходное положение записано в `anchor`. Без этого сопоставление с
// встроенными профилями не сошлось бы: у rect/chamfer грань лежит при y=0, а у
// fillet/corner сечение выражено при y=thk, и sameGeometry сравнивает точки
// АБСОЛЮТНО.
//
// Габарит считается ПО РЕАЛЬНОМУ ОБХОДУ дуги, а не по полным окружностям:
// иначе скругление встало бы над гранью на радиус, а по договору редактора
// профиля (docs/agents/cuts.md, «Паз с профилем») грань — это точка (0;0)
// в системе координат профиля.

import {
  PROFILE_LIBRARY,
  profileGeomOf,
  profileNormalize,
  sameGeometry,
} from './profiles.js';

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

const elemsOf = (prof) => {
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
  const put = (p) => {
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
  const moved = elems.map((e) => {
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

/**
 * Привести произвольную запись к формату библиотеки.
 * @param {object} raw запись
 * @param {string} [id] id для новой записи (генерируется фасадом)
 * @returns {object|null} null — если сечения нет или оно пустое
 */
export function normalizeEntry(raw, id) {
  if (!raw) return null;
  const prof = anchorProfile(raw.prof || raw);
  if (!prof) return null;
  return {
    id: raw.id ? String(raw.id) : (id ? String(id) : null),
    name: raw.name ? String(raw.name) : (raw.title ? String(raw.title) : 'Профиль'),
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

/** Встроенная библиотека в едином виде записи {id, name, source, kind, params}. */
export function builtinProfiles() {
  return PROFILE_LIBRARY.map((lib) => ({
    id: lib.id,
    name: lib.title,
    source: 'bazis',
    kind: lib.kind,
    params: lib.params,
    prof: null,
  }));
}

/**
 * Все профили в едином виде {id, name, source, prof?, kind?, params?}.
 * Пользовательские записи передаются снаружи (их хранит фасад L3).
 */
export function allProfiles(user = []) {
  return [...user, ...builtinProfiles()];
}

/**
 * Запись каталога по id.
 * @param {Array} catalog список записей (свои + встроенные)
 * @param {string} id идентификатор записи
 */
export function catalogById(catalog, id) {
  const key = String(id || '');
  if (!key) return null;
  return (catalog || []).find((r) => r.id === key) || null;
}

/**
 * Опции для поля «Профиль» (select).
 * @returns {Array<{value:string,label:string,source:string}>}
 */
export function catalogOptions(catalog = null) {
  const list = catalog || allProfiles();
  return list.map((r) => ({ value: r.id, label: r.name, source: r.source }));
}

/**
 * Опознать сечение по библиотеке.
 *
 * CANDIDATE и КАЖДЫЙ эталон привязываются к началу перед сравнением — иначе
 * fillet, выраженный при y=thk, никогда не совпал бы с тем же fillet,
 * нарисованным у y=0 (sameGeometry сравнивает точки абсолютно).
 *
 * @param {object|Array} prof сечение операции
 * @param {object} [opts] {thk, tol, catalog}
 * @returns {object|null} запись библиотеки
 */
export function matchProfile(prof, opts = {}) {
  const thk = num(opts.thk, 16);
  const tol = num(opts.tol, 0.05);
  const cand = anchorProfile(prof);
  if (!cand) return null;
  for (const rec of (opts.catalog || allProfiles())) {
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
