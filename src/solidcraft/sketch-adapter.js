// src/solidcraft/sketch-adapter.js — адаптер модели эскиза вьювера к формату
// solidcraft (crates/ui-egui/src/drag_snap.rs).
//
// solidcraft ищет захват по плоскому списку кандидатов: точки, отрезки
// (середины) и кривые (проекция). Здесь этот список собирается из нашей
// модели эскиза (src/sketch/model.js): точки — sk.points, отрезки — сущности
// типа line, кривые — arc/circle/ellipse/spline.
//
// Модуль ничего не знает про наш решатель и ограничения: он только даёт
// кандидатов и геометрию для снаппинга.

/** Точка эскиза в формате solidcraft. */
function pt(p) { return { id: p.id, pos: [p.x, p.y] }; }

/**
 * Кандидаты для снаппинга.
 *
 * @param {object} sk модель эскиза
 * @param {Array} entities сущности, по которым ищем (обычно «сплошные»)
 * @param {Set<number>} exclude точки, которые едут вместе с переносом
 * @returns {{points:Array, lines:Array, curves:Array}}
 */
export function snapModel(sk, entities, exclude) {
  const ex = exclude instanceof Set ? exclude : new Set(exclude || []);
  const byId = new Map((sk.points || []).map(p => [p.id, p]));
  const points = [];
  const lines = [];
  const curves = [];

  for (const e of entities || []) {
    if (e.type === 'line') {
      const a = byId.get(e.p1), b = byId.get(e.p2);
      if (!a || !b) continue;
      if (ex.has(e.p1) || ex.has(e.p2)) continue;
      lines.push({ id: e.id, a: e.p1, b: e.p2 });
    } else if (e.type === 'arc' || e.type === 'circle') {
      const c = byId.get(e.c);
      if (!c) continue;
      if (e.c != null && ex.has(e.c)) continue;
      const r = e.r || 0;
      curves.push({
        id: e.id,
        dist: p => Math.abs(distToCenter(p, c, r)),
        project: p => projectOnCircle(p, c, r)
      });
    } else if (e.type === 'ellipse') {
      const c = byId.get(e.c);
      if (!c) continue;
      curves.push({
        id: e.id,
        dist: p => Math.abs(ellipseDist(p, c, e.rx || e.r || 0, e.ry || e.r || 0)),
        project: p => projectOnEllipse(p, c, e.rx || e.r || 0, e.ry || e.r || 0)
      });
    } else if (e.type === 'spline') {
      const pts = (e.pts || []).map(id => byId.get(id)).filter(Boolean);
      if (pts.length < 2) continue;
      curves.push({
        id: e.id,
        dist: p => distToPolyline(p, pts),
        project: p => projectOnPolyline(p, pts)
      });
    }
  }

  // целями служат только точки ЗАДАННЫХ сущностей (узлы контура): точки
  // отверстий и пазов — операции, они не участвуют в выравнивании
  const owned = new Set();
  for (const e of entities || []) for (const id of entityPoints(e)) owned.add(id);
  for (const p of sk.points || []) {
    if (ex.has(p.id)) continue;
    if (!owned.has(p.id)) continue;
    points.push(pt(p));
  }

  return { points, lines, curves };
}

/**
 * Точки, которые едут вместе с переносом: схваченная + те, что принадлежат
 * её элементам (solidcraft: `drag_snap::moving_points`).
 * @param {object} sk модель эскиза
 * @param {Array<number>} ids точки схваченного узла
 * @returns {{own:Array<number>, exclude:Set<number>}}
 */
export function movingPoints(sk, ids) {
  const own = Array.isArray(ids) ? ids.filter(id => id != null) : [];
  const ex = new Set(own);
  for (const e of sk.entities || []) {
    const used = entityPoints(e);
    if (used.some(id => ex.has(id))) for (const id of used) ex.add(id);
  }
  return { own, exclude: ex };
}

/** Точки сущности. */
export function entityPoints(e) {
  if (!e) return [];
  if (e.type === 'line') return [e.p1, e.p2];
  if (e.type === 'arc') return [e.c, e.p1, e.p2];
  if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
  if (e.type === 'spline') return Array.isArray(e.pts) ? e.pts.slice() : [];
  return [];
}

/* ------------------------------------------------------------------ */
/* Геометрия кривых для снаппинга                                       */
/* ------------------------------------------------------------------ */

function distToCenter(p, c, r) {
  return Math.hypot(p[0] - c.x, p[1] - c.y) - r;
}

function projectOnCircle(p, c, r) {
  const dx = p[0] - c.x, dy = p[1] - c.y;
  const L = Math.hypot(dx, dy);
  if (!(L > 1e-9) || !(r > 0)) return [c.x, c.y];
  return [c.x + dx / L * r, c.y + dy / L * r];
}

function ellipseDist(p, c, rx, ry) {
  if (!(rx > 0) || !(ry > 0)) return Infinity;
  const x = (p[0] - c.x) / rx, y = (p[1] - c.y) / ry;
  const k = Math.hypot(x, y);
  if (k < 1e-9) return -Math.min(rx, ry);
  return (k - 1) * Math.min(rx, ry);
}

function projectOnEllipse(p, c, rx, ry) {
  if (!(rx > 0) || !(ry > 0)) return [c.x, c.y];
  const x = (p[0] - c.x) / rx, y = (p[1] - c.y) / ry;
  const k = Math.hypot(x, y);
  if (k < 1e-9) return [c.x + rx, c.y];
  return [c.x + x / k * rx, c.y + y / k * ry];
}

function distToPolyline(p, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = distToSeg(p, [pts[i].x, pts[i].y], [pts[i + 1].x, pts[i + 1].y]);
    if (d < best) best = d;
  }
  return best;
}

function projectOnPolyline(p, pts) {
  let best = Infinity, at = [pts[0].x, pts[0].y];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = [pts[i].x, pts[i].y], b = [pts[i + 1].x, pts[i + 1].y];
    const q = projectOnSeg(p, a, b);
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < best) { best = d; at = q; }
  }
  return at;
}

function projectOnSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + t * dx, a[1] + t * dy];
}

function distToSeg(p, a, b) {
  const q = projectOnSeg(p, a, b);
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}
