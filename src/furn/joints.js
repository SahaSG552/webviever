// joints.js — поиск стыков деталей (пробел G4, docs/agents/furniture-rules.md §5).
//
// Стык — пара деталей, соприкасающихся по общему отрезку; именно на стык
// ставится схема крепежа, и длина стыка — вход для расчёта (src/furn/plan.js).
//
// Ищем по мировым рёбрам: прямые участки контура двух деталей должны лежать
// на одной прямой, перекрываться и принадлежать перпендикулярным плоскостям.
// Критерий строгий — лишний стык хуже, чем пропущенный: для агента важнее
// список кандидатов, который можно отфильтровать, чем молчаливая ошибка.

import { quatRot, quatConj } from '../geom/xform.js';

/** Допуски (мм и градусы) — из размеров мебели: 1.5 мм и 5°. */
const TOL_DIST = 1.5;
const TOL_ANGLE = Math.cos(5 * Math.PI / 180);

/** Точка в плоскости X/Y → 3D (Z — направление толщины). */
function local3(x, y) {
  return { x, y, z: 0 };
}

/** Точка локальная → мировая (по накопленной рамке {p, q}). */
function toWorld(frame, p) {
  const r = quatRot(frame.q, [p.x, p.y, p.z]);
  return { x: r[0] + frame.p.x, y: r[1] + frame.p.y, z: r[2] + frame.p.z };
}

/** Внешний контур детали — ломаная в локальных координатах (дуги — по трём точкам). */
export function outerPolyline(elems) {
  const pts = [];
  for (const e of elems || []) {
    if (e.t === 'line') { if (e.p1) pts.push({ x: e.p1.x, y: e.p1.y }); if (e.p2) pts.push({ x: e.p2.x, y: e.p2.y }); }
    else if (e.t === 'arc' && e.p1 && e.p2) {
      const c = e.c || {};
      const r = Math.hypot(e.p1.x - c.x, e.p1.y - c.y);
      let a1 = Math.atan2(e.p1.y - c.y, e.p1.x - c.x);
      let a2 = Math.atan2(e.p2.y - c.y, e.p2.x - c.x);
      let sweep = a2 - a1;
      while (sweep <= -Math.PI) sweep += Math.PI * 2;
      while (sweep > Math.PI) sweep -= Math.PI * 2;
      const mid = a1 + sweep / 2;
      pts.push({ x: e.p1.x, y: e.p1.y });
      pts.push({ x: c.x + r * Math.cos(mid), y: c.y + r * Math.sin(mid) });
      pts.push({ x: e.p2.x, y: e.p2.y });
    }
  }
  return pts;
}

/**
 * Мировые рёбра детали: отрезки контура и нормаль плоскости.
 * @param {object} panel {id, contour:{elems}, thickness, frame:{p,q}}
 */
export function panelEdges(panel) {
  const frame = panel && panel.frame;
  const elems = panel && panel.contour && panel.contour.elems;
  if (!frame || !elems || !elems.length) return { segments: [], normal: null, poly: [], toLocal: null };
  const pts = outerPolyline(elems);
  const world = pts.map(p => toWorld(frame, local3(p.x, p.y)));
  const segments = [];
  for (let i = 0; i + 1 < world.length; i++) {
    const a = world[i], b = world[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (len < 1e-6) continue;
    segments.push({ a, b, len });
  }
  const n = quatRot(frame.q, [0, 0, 1]);
  const qc = quatConj(frame.q);
  const toLocal = (p) => {
    const d = { x: p.x - frame.p.x, y: p.y - frame.p.y, z: p.z - frame.p.z };
    const r = quatRot(qc, [d.x, d.y, d.z]);
    return { x: r[0], y: r[1] };
  };
  return { segments, normal: { x: n[0], y: n[1], z: n[2] }, poly: pts, toLocal };
}

/** Проекция точки на отрезок (в 3D): {t, dist} — параметр вдоль и расстояние. */
function projectOnSeg3(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  if (l2 < 1e-12) return { t: 0, dist: Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) };
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2;
  const cx = a.x + t * dx, cy = a.y + t * dy, cz = a.z + t * dz;
  return { t, dist: Math.hypot(p.x - cx, p.y - cy, p.z - cz) };
}

/**
 * Общая часть двух сонаправленных отрезков (вдоль общей оси).
 * @returns {{from:number,to:number,len:number}|null} параметры вдоль оси a
 */
function overlap(a1, a2, b1, b2) {
  const lo = Math.max(Math.min(a1, a2), Math.min(b1, b2));
  const hi = Math.min(Math.max(a1, a2), Math.max(b1, b2));
  if (hi - lo <= 1e-6) return null;
  return { from: lo, to: hi, len: hi - lo };
}

/** Точка внутри многоугольника (алгоритм чередования лучей). */
function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Часть отрезка, лежащая внутри многоугольника (в локальных координатах).
 * @returns {{from:number,to:number}|null} параметры вдоль отрезка (0..1)
 */
function segmentInsidePoly(poly, a, b) {
  const pts = [];
  const dx = b.x - a.x, dy = b.y - a.y;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const x1 = poly[j].x, y1 = poly[j].y, x2 = poly[i].x, y2 = poly[i].y;
    // параметр пересечения отрезка AB с ребром многоугольника
    const den = dx * (y2 - y1) - dy * (x2 - x1);
    if (Math.abs(den) < 1e-12) continue;
    const t = ((x1 - a.x) * (y2 - y1) - (y1 - a.y) * (x2 - x1)) / den;
    const u = ((x1 - a.x) * dy - (y1 - a.y) * dx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) pts.push(t);
  }
  pts.push(0, 1);
  pts.sort((x, y) => x - y);
  let best = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const from = pts[i], to = pts[i + 1];
    if (to - from < 1e-9) continue;
    const mid = { x: a.x + dx * (from + to) / 2, y: a.y + dy * (from + to) / 2 };
    if (!pointInPoly(poly, mid.x, mid.y)) continue;
    if (!best || to - from > best.to - best.from) best = { from, to };
  }
  return best;
}

/**
 * Стыки деталей.
 * @param {Array} panels [{id, contour:{elems}, thickness, frame:{p,q}}]
 * @param {object} [opts] {minLength=1, maxJoints=200}
 * @returns {Array} [{id, panels:[idA,idB], length, thick1, thick2, edge:{p1,p2}, kind}]
 */
export function findJoints(panels, opts = {}) {
  const minLength = opts.minLength != null ? opts.minLength : 1;
  const list = (panels || []).filter(p => p && p.frame && p.contour);
  const prepared = list.map(p => ({ panel: p, ...panelEdges(p) }));
  const joints = [];

  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const A = prepared[i], B = prepared[j];
      if (!A.segments.length || !B.segments.length) continue;
      // плоскости деталей должны быть перпендикулярны
      const dot = A.normal.x * B.normal.x + A.normal.y * B.normal.y + A.normal.z * B.normal.z;
      if (Math.abs(dot) > TOL_ANGLE) continue;

      // 1) ребро к ребру: отрезки лежат на одной прямой
      let best = null;
      for (const sa of A.segments) {
        const dx = sa.b.x - sa.a.x, dy = sa.b.y - sa.a.y, dz = sa.b.z - sa.a.z;
        const l = Math.hypot(dx, dy, dz);
        if (l < 1e-6) continue;
        const ux = dx / l, uy = dy / l, uz = dz / l;
        for (const sb of B.segments) {
          const p1 = projectOnSeg3(sb.a, sa.a, sa.b);
          const p2 = projectOnSeg3(sb.b, sa.a, sa.b);
          if (p1.dist > TOL_DIST || p2.dist > TOL_DIST) continue;   // не на одной прямой
          const ov = overlap(p1.t * l, p2.t * l, 0, l);
          if (!ov || ov.len < minLength) continue;
          if (!best || ov.len > best.len) {
            best = {
              len: ov.len,
              kind: 'edge-to-edge',
              p1: { x: sa.a.x + ux * ov.from, y: sa.a.y + uy * ov.from, z: sa.a.z + uz * ov.from },
              p2: { x: sa.a.x + ux * ov.to, y: sa.a.y + uy * ov.to, z: sa.a.z + uz * ov.to },
            };
          }
        }
      }

      // 2) ребро в плоскость: ребро детали лежит на плоскости другой (Т-стык)
      if (!best) {
        for (const sa of A.segments) {
          const d1 = Math.abs((sa.a.x - B.segments[0].a.x) * B.normal.x + (sa.a.y - B.segments[0].a.y) * B.normal.y + (sa.a.z - B.segments[0].a.z) * B.normal.z);
          const d2 = Math.abs((sa.b.x - B.segments[0].a.x) * B.normal.x + (sa.b.y - B.segments[0].a.y) * B.normal.y + (sa.b.z - B.segments[0].a.z) * B.normal.z);
          if (d1 > TOL_DIST || d2 > TOL_DIST) continue;   // ребро не в плоскости B
          const la = B.toLocal(sa.a), lb = B.toLocal(sa.b);
          if (!B.poly.length) continue;
          const inside = segmentInsidePoly(B.poly, la, lb);
          if (!inside) continue;
          const len = sa.len * (inside.to - inside.from);
          if (len < minLength) continue;
          best = {
            len,
            kind: 'edge-to-face',
            p1: { x: sa.a.x + (sa.b.x - sa.a.x) * inside.from, y: sa.a.y + (sa.b.y - sa.a.y) * inside.from, z: sa.a.z + (sa.b.z - sa.a.z) * inside.from },
            p2: { x: sa.a.x + (sa.b.x - sa.a.x) * inside.to, y: sa.a.y + (sa.b.y - sa.a.y) * inside.to, z: sa.a.z + (sa.b.z - sa.a.z) * inside.to },
          };
          break;
        }
        // и наоборот: ребро B в плоскости A
        if (!best) {
          for (const sb of B.segments) {
            const d1 = Math.abs((sb.a.x - A.segments[0].a.x) * A.normal.x + (sb.a.y - A.segments[0].a.y) * A.normal.y + (sb.a.z - A.segments[0].a.z) * A.normal.z);
            const d2 = Math.abs((sb.b.x - A.segments[0].a.x) * A.normal.x + (sb.b.y - A.segments[0].a.y) * A.normal.y + (sb.b.z - A.segments[0].a.z) * A.normal.z);
            if (d1 > TOL_DIST || d2 > TOL_DIST) continue;
            const la = A.toLocal(sb.a), lb = A.toLocal(sb.b);
            if (!A.poly.length) continue;
            const inside = segmentInsidePoly(A.poly, la, lb);
            if (!inside) continue;
            const len = sb.len * (inside.to - inside.from);
            if (len < minLength) continue;
            best = {
              len,
              kind: 'edge-to-face',
              p1: { x: sb.a.x + (sb.b.x - sb.a.x) * inside.from, y: sb.a.y + (sb.b.y - sb.a.y) * inside.from, z: sb.a.z + (sb.b.z - sb.a.z) * inside.from },
              p2: { x: sb.a.x + (sb.b.x - sb.a.x) * inside.to, y: sb.a.y + (sb.b.y - sb.a.y) * inside.to, z: sb.a.z + (sb.b.z - sb.a.z) * inside.to },
            };
            break;
          }
        }
      }

      if (best) {
        joints.push({
          id: [A.panel.id, B.panel.id].join('|'),
          panels: [A.panel.id, B.panel.id],
          kind: best.kind,
          length: Math.round(best.len * 100) / 100,
          thick1: A.panel.thickness || null,
          thick2: B.panel.thickness || null,
          edge: { p1: best.p1, p2: best.p2 },
        });
      }
    }
  }
  joints.sort((a, b) => b.length - a.length);
  return opts.maxJoints ? joints.slice(0, opts.maxJoints) : joints;
}

/**
 * Панели дерева модели → вход для findJoints (с накопленной рамкой).
 * @param {object} root корень дерева модели
 * @param {object} worldFrame функция worldFrame(root, node) из src/geom/world.js
 */
export function panelsOfModel(root, worldFrame) {
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'panel' && n.panel && n.panel.contour) {
      const frame = worldFrame(root, n);
      if (frame) {
        out.push({
          id: String(n.uid != null ? n.uid : out.length),
          contour: n.panel.contour,
          thickness: n.panel.thickness || null,
          frame,
        });
      }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}
