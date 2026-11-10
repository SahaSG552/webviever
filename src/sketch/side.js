// src/sketch/side.js — ПРАВИЛО СТОРОНЫ ОПЕРАЦИИ (единственный источник истины).
//
// Каждая операция детали живёт на своей грани: паз или отверстие на лицевой
// пласти — 'top', на обратной — 'bottom', сквозное — на обеих ('both'),
// торцевое — на торцу ('side') и видно на больших гранях проекцией.
// Операция другой стороны показывается бледным пунктиром и не редактируется.
//
// Модуль стоит в основании графа импортов: на нём — ops.js, worlds.js,
// holetable.js. Импортирует только лист (panelops.js) — циклов нет.

import { cutMetrics } from '../panelops.js';

export const SIDE_TOP = 'top';
export const SIDE_BOTTOM = 'bottom';
export const SIDE_BOTH = 'both';   // сквозная — принадлежит обеим граням
export const SIDE_EDGE = 'side';   // торцевая — принадлежит торцу

/**
 * Состояние операции на грани face.
 *
 * @param {string|null} side сторона операции ('top'|'bottom'|'both'|'side'|null)
 * @param {string|null} face текущая грань ('top'|'bottom'); null — грань не задана
 * @returns {{own: boolean, through: boolean}} own — операция «своя» для этой грани;
 *   through — операция сквозная (видна с обеих сторон)
 */
export function sideState(side, face) {
  if (!face) return { own: true, through: side === SIDE_BOTH };
  if (side == null) return { own: true, through: false };      // свободная геометрия, контур
  if (side === SIDE_BOTH) return { own: true, through: true };
  if (side === SIDE_EDGE) return { own: true, through: false }; // проекция торца
  return { own: side === face, through: false };
}

/**
 * Сторона отверстия: по ВХОДУ (h.z — точка входа на грани), а не по знаку dz.
 * lowZ=0, highZ=thk: вход на нижней грани → 'bottom', на верхней → 'top'.
 * Сквозное (depth ≥ толщины) видно с обеих сторон; без привязки к грани — тоже 'both'.
 */
export function holeSide(h, thk) {
  const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0);
  if (!(len > 0) || Math.abs(h.dz || 0) / len <= 0.9) return SIDE_EDGE;
  const t = Math.abs(thk || 0);
  const depth = Math.abs(h.depth || 0);
  if (t > 0 && depth >= t - 0.5) return SIDE_BOTH;
  const z = h.z || 0;
  if (z <= 0.5) return SIDE_BOTTOM;
  if (t > 0 && z >= t - 0.5) return SIDE_TOP;
  return SIDE_BOTH;
}

/**
 * Сторона паза: XML отдаёт её явно (front: 1 — лицевая/Z+, 0 — обратная/Z−).
 * Профиль — не признак стороны: у выборки (type=2) он в абсолютных XY панели,
 * у фрезы — во всю толщину или вне её. Без front — по геометрии профиля (старый путь).
 */
export function cutSide(cut, thk) {
  const f = cut && cut.front;
  if (f === 1 || f === '1') return SIDE_TOP;
  if (f === 0 || f === '0') return SIDE_BOTTOM;
  const m = cutMetrics(cut, thk);
  if (!m) return SIDE_EDGE;
  if (m.face === 'high') return SIDE_TOP;
  if (m.face === 'low') return SIDE_BOTTOM;
  return SIDE_BOTH;
}

/** Сторона операции по виду записи. */
export function opSide(op, thk, kind) {
  return kind === 'hole' ? holeSide(op, thk) : cutSide(op, thk);
}
