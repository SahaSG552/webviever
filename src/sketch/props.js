// Свойства элемента скетча — то, что показывает панель «Скетч»
// (SOLIDCRAFT: панель свойств выделенного элемента; AutoCAD: палитра свойств).
//
// ПРАВИЛА ПРАВКИ (выведены из поведения реальных CAD-систем):
//
//  • Радиус дуги — центр остаётся на месте, УГЛЫ концов сохраняются, концы
//    «скользят» по своим лучам от центра (solidcraft: Path::ArcRadius —
//    crates/engine/src/cmd/sketch_drag.rs; AutoCAD: радиальная ручка дуги).
//    Радиус у нас ВЫВОДИТСЯ из точек (r = |c − a|), поэтому правится переносом
//    концов, а полем e.r — только для совместимости с XML.
//  • Радиус окружности — центр на месте, меняется r.
//  • Длина отрезка — начало на месте, конец едет по направлению отрезка.
//  • Угол отрезка — начало на месте, конец поворачивается (градусы, от +X,
//    против часовой стрелки).
//
// Производные величины дуги: длина дуги = r·θ, хорда = 2r·sin(θ/2),
// высота (прогиб) = r·(1 − cos(θ/2)) — для дуги до 180°; для дуги больше 180°
// высота = r + |r·cos(θ/2)| (середина дуги по другую сторону хорды).

import * as M from './model.js';

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const EPS = 1e-9;

/** Имя типа элемента для панели. */
export const PROP_TITLE = {
  line: 'Отрезок', arc: 'Дуга', circle: 'Окружность',
  ellipse: 'Эллипс', spline: 'Сплайн', polyline: 'Ломаная'
};

/**
 * Свойства элемента для панели.
 * @returns {object|null} null — элемент не поддерживается или битый
 */
export function elementProps(sk, id) {
  const e = M.entityOf(sk, id);
  if (!e) return null;
  const P = pid => (pid == null ? null : M.pointOf(sk, pid));
  if (e.type === 'line') {
    const a = P(e.p1), b = P(e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    return {
      type: 'line', id: e.id,
      title: PROP_TITLE.line,
      length,
      angle: Math.atan2(dy, dx) * DEG,
      dx, dy,
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      editable: ['length', 'angle']
    };
  }
  if (e.type === 'arc') {
    const c = P(e.c), a = P(e.p1), b = P(e.p2);
    if (!c || !a || !b) return null;
    const ang = M.arcAngles(sk, e);
    const r = ang.r;
    if (!(r > EPS)) return null;
    const sweep = Math.abs(ang.a2 - ang.a1);          // радианы
    const chord = 2 * r * Math.sin(sweep / 2);
    const sagitta = sweep <= Math.PI
      ? r * (1 - Math.cos(sweep / 2))
      : r * (1 + Math.abs(Math.cos(sweep / 2)));
    return {
      type: 'arc', id: e.id,
      title: PROP_TITLE.arc,
      r, d: 2 * r,
      sweep: sweep * DEG,
      length: r * sweep,                                // длина дуги
      chord, sagitta,
      cx: c.x, cy: c.y,
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      editable: ['r']
    };
  }
  if (e.type === 'circle') {
    const c = P(e.c);
    if (!c) return null;
    const r = e.r > 0 ? e.r : 0;
    return {
      type: 'circle', id: e.id,
      title: PROP_TITLE.circle,
      r, d: 2 * r,
      length: TAU * r,
      cx: c.x, cy: c.y,
      editable: r > EPS ? ['r'] : []
    };
  }
  return null;
}

/**
 * Применить правку свойства элемента.
 * @param {object} sk скетч (правится на месте)
 * @param {number} id элемент
 * @param {string} key 'r' | 'length' | 'angle'
 * @param {number} value новое значение
 * @returns {{ok:boolean, error?:string}}
 */
export function applyProp(sk, id, key, value) {
  const e = M.entityOf(sk, id);
  if (!e) return { ok: false, error: 'Элемент не найден' };
  if (typeof value !== 'number' || !isFinite(value)) {
    return { ok: false, error: 'Значение должно быть числом' };
  }
  if (key === 'r') {
    const r = Math.abs(value);
    if (!(r > EPS)) return { ok: false, error: 'Радиус должен быть больше нуля' };
    if (e.type === 'circle') {
      e.r = r;
      return { ok: true };
    }
    if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c), a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      if (!c || !a || !b) return { ok: false, error: 'У дуги нет точек' };
      const r0 = Math.hypot(a.x - c.x, a.y - c.y);
      if (!(r0 > EPS)) return { ok: false, error: 'Радиус дуги вырожден' };
      /* центр на месте, углы сохраняются — концы едут по своим лучам */
      const u1x = (a.x - c.x) / r0, u1y = (a.y - c.y) / r0;
      const u2x = (b.x - c.x) / r0, u2y = (b.y - c.y) / r0;
      a.x = c.x + u1x * r; a.y = c.y + u1y * r;
      b.x = c.x + u2x * r; b.y = c.y + u2y * r;
      e.r = r;
      return { ok: true };
    }
    return { ok: false, error: 'У этого элемента нет радиуса' };
  }
  if (key === 'length' && e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return { ok: false, error: 'У отрезка нет точек' };
    const L = Math.abs(value);
    if (!(L > EPS)) return { ok: false, error: 'Длина должна быть больше нуля' };
    const l0 = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(l0 > EPS)) return { ok: false, error: 'Отрезок вырожден' };
    b.x = a.x + (b.x - a.x) / l0 * L;
    b.y = a.y + (b.y - a.y) / l0 * L;
    return { ok: true };
  }
  if (key === 'angle' && e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return { ok: false, error: 'У отрезка нет точек' };
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(L > EPS)) return { ok: false, error: 'Отрезок вырожден' };
    const th = value * Math.PI / 180;
    b.x = a.x + Math.cos(th) * L;
    b.y = a.y + Math.sin(th) * L;
    return { ok: true };
  }
  return { ok: false, error: 'Свойство не поддерживается' };
}

/** Подпись значения свойства для панели. */
export function propValue(p, key) {
  if (!p) return '—';
  const v = p[key];
  if (v == null || !isFinite(v)) return '—';
  return String(+v.toFixed(2));
}
