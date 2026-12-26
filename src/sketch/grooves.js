// Пазы (grooves) — профиль и траектория по БАЗИС (Drawings.pdf §2.3.6, §2.3.7).
//
// В БАЗИС паз состоит из двух независимых построений:
//   • профиль (prof) — сечение паза, перпендикулярное стрелке взгляда;
//     своя система координат: X — поперёк паза, Y — по толщине пласти (0..толщина);
//   • траектория (traj) — путь паза на пласти (лицо/пластина), в координатах панели.
//
// Правим их по отдельности: траекторию — на чертеже (канвас 2D-режима),
// профиль — в отдельном мини-виде «Сечение» панели операций.

import { cutMetrics } from '../ops/edit.js';
import { profileIsCutter } from '../opgeom.js';

/** Разворачивает <list> в плоский список элементов. */
export function flatElems(contour) {
  const out = [];
  const walk = c => {
    for (const e of (c && c.elems) || []) {
      if (e.t === 'list') walk(e.contour);
      else out.push(e);
    }
  };
  walk(contour);
  return out;
}

export function profElems(cut) {
  return flatElems(cut && cut.prof);
}

export function trajElems(cut) {
  return flatElems(cut && cut.traj);
}

/** Длина контура: прямые + дуги (радианы → длина). */
export function contourLength(elems) {
  let s = 0;
  for (const e of elems || []) {
    if (e.t === 'line') s += Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
    else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
      if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
      else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
      s += Math.abs(a2 - a1) * r;
    }
  }
  return s;
}

/** Габарит набора элементов (без учёта дуг по дуге — по крайним точкам). */
export function elemsBBox(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = p => {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  };
  for (const e of elems || []) {
    if (e.t === 'circle') { take({ x: e.c.x - e.r, y: e.c.y - e.r }); take({ x: e.c.x + e.r, y: e.c.y + e.r }); continue; }
    take(e.p1); take(e.p2); take(e.c);
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * Сводка по пазу — для панели операций.
 * @param {object} cut запись <cut> панели
 * @param {number} thk толщина панели
 */
export function grooveInfo(cut, thk) {
  const prof = profElems(cut);
  const traj = trajElems(cut);
  const m = cutMetrics(cut, thk);
  return {
    name: (cut && (cut.name || cut.sign || cut.pname)) || '',
    sign: (cut && (cut.sign || cut.psign)) || '',
    front: cut && cut.front,
    w: cut && cut.w != null ? cut.w : (m ? +m.w.toFixed(2) : 0),
    d: cut && cut.d != null ? cut.d : (m ? +m.d.toFixed(2) : 0),
    prof,
    traj,
    profBox: elemsBBox(prof),
    trajBox: elemsBBox(traj),
    profLen: contourLength(prof),
    trajLen: contourLength(traj),
    hasProf: prof.length > 0,
    hasTraj: traj.length > 0,
    face: m ? m.face : null
  };
}

/** Глубина паза по профилю: во сколько отступлён контур пластины. */
export function profDepth(profBox, thk) {
  const t = Math.abs(thk || 16);
  if (profBox) {
    if (profileIsCutter(profBox, t)) {
      if (profBox.y0 < -0.5) return Math.max(0, t - profBox.y0);
      if (profBox.y1 > t + 0.5) return Math.max(0, profBox.y1);
    }
    return Math.max(0, Math.min(profBox.y1, t) - Math.max(profBox.y0, 0));
  }
  return 0;
}
