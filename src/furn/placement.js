// src/furn/placement.js — геометрическая проверка CheckIntersection (G5).
//
// Схема требует CheckIntersection: точка установки не должна попадать в
// соседнюю деталь (полку/ящик/стенку) и не должна дублировать соседний
// крепёж. Это НЕ полный solid-булеан: считаем по мировым AABB панелей и
// радиусу тела фурнитуры — достаточно, чтобы отбросить явные конфликты,
// не выдумывая геометрию, которой нет в схеме.

import { outerPolyline } from './joints.js';

const EPS = 0.05;

function bboxOfPoints(pts) {
  let min = { x: Infinity, y: Infinity, z: Infinity };
  let max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of pts) {
    min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z);
    max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z);
  }
  return { min, max };
}

function rotate(q, p) {
  const x = q.x || 0, y = q.y || 0, z = q.z || 0, w = q.w === undefined ? 1 : q.w;
  const ix = w * p[0] + y * p[2] - z * p[1];
  const iy = w * p[1] + z * p[0] - x * p[2];
  const iz = w * p[2] + x * p[1] - y * p[0];
  const iw = -x * p[0] - y * p[1] - z * p[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

/** Мировой AABB панели по контуру и толщине. */
export function panelWorldBox(panel) {
  if (!panel || !panel.frame || !panel.contour) return null;
  const pts = outerPolyline(panel.contour.elems);
  if (!pts.length) return null;
  const th = Math.abs(Number(panel.thickness) || 0);
  const zs = th > 0 ? [0, th] : [0];
  const world = [];
  for (const p of pts) {
    for (const z of zs) {
      const r = rotate(panel.frame.q || {}, [p.x, p.y, z]);
      world.push({ x: r[0] + panel.frame.p.x, y: r[1] + panel.frame.p.y, z: r[2] + panel.frame.p.z });
    }
  }
  return bboxOfPoints(world);
}

/** Расстояние от точки до AABB (0 — внутри). */
export function pointBoxDistance(p, box) {
  if (!p || !box) return Infinity;
  let d2 = 0;
  for (const k of ['x', 'y', 'z']) {
    const v = p[k], lo = box.min[k], hi = box.max[k];
    const d = v < lo ? lo - v : v > hi ? v - hi : 0;
    d2 += d * d;
  }
  return Math.sqrt(d2);
}

/** Радиус тела фурнитуры по паспорту (форма сверления), мм. */
export function bodyRadius(info) {
  const d = info && info.drilling;
  const forms = d ? ((d.panel1 || []).concat(d.panel2 || [])) : [];
  let r = 0;
  for (const f of forms) r = Math.max(r, Number(f.d || f.d1) / 2 || 0, Number(f.r) || 0);
  return r > 0 ? r : 6;
}

/**
 * Проверить раскладку схемы.
 * @param {Array} positions [{t, point}]
 * @param {object} joint {panels:[idA,idB]}
 * @param {Array} panels панели модели (panelsOfModel)
 * @param {object} [opts] {radius, existing:[{uid,point}], minGap}
 * @returns {{ok:boolean, conflicts:Array, accepted:Array, excluded:number}}
 */
export function checkPlacement(positions, joint, panels = [], opts = {}) {
  const radius = Number.isFinite(opts.radius) ? Math.max(0, opts.radius) : 6;
  const minGap = Number.isFinite(opts.minGap) ? Math.max(0, opts.minGap) : 1;
  const skip = new Set((joint && joint.panels ? joint.panels : []).map(String));
  const boxes = [];
  for (const p of panels || []) {
    const id = String(p.id);
    if (skip.has(id)) continue;
    const box = panelWorldBox(p);
    if (box) boxes.push({ id, box, name: p.name || p.id });
  }
  const conflicts = [];
  const accepted = [];
  positions.forEach((pos, i) => {
    const pt = pos && pos.point ? pos.point : null;
    if (!pt) { conflicts.push({ kind: 'no-point', index: i }); return; }
    let bad = null;
    for (const b of boxes) {
      if (pointBoxDistance(pt, b.box) <= radius + EPS) {
        bad = { kind: 'panel', index: i, uid: b.id, name: b.name, point: { ...pt }, radius };
        break;
      }
    }
    if (!bad) {
      for (const a of accepted) {
        const d = Math.hypot(pt.x - a.point.x, pt.y - a.point.y, pt.z - a.point.z);
        if (d < minGap) { bad = { kind: 'duplicate', index: i, with: a.index, distance: d, point: { ...pt } }; break; }
      }
    }
    if (!bad) {
      for (const e of opts.existing || []) {
        if (!e || !e.point) continue;
        const d = Math.hypot(pt.x - e.point.x, pt.y - e.point.y, pt.z - e.point.z);
        if (d < minGap) { bad = { kind: 'existing', index: i, uid: e.uid, distance: d, point: { ...pt } }; break; }
      }
    }
    if (bad) conflicts.push(bad);
    else accepted.push({ index: i, point: { ...pt }, t: pos.t });
  });
  return { ok: conflicts.length === 0, conflicts, accepted, excluded: conflicts.length };
}

/** Тексты конфликтов — для stats/notes. */
export function conflictNotes(conflicts) {
  return (conflicts || []).map(c => {
    if (c.kind === 'panel') return `точка ${c.index + 1} пересекает деталь «${c.name || c.uid}»`;
    if (c.kind === 'duplicate') return `точка ${c.index + 1} дублирует точку ${c.with + 1}`;
    if (c.kind === 'existing') return `точка ${c.index + 1} совпадает с крепежом ${c.uid}`;
    return `точка ${c.index + 1}: нет координат`;
  });
}
