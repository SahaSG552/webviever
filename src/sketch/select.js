import * as M from './model.js';

/**
 * Выделение рамкой — как в CAD: «в окне» (слева направо) и «через» (справа налево).
 * Выделение рамкой снимает/добавляет объекты по Shift/Ctrl — как в БАЗИС и ClassCAD.
 *
 * Правила (AutoCAD/БАЗИС «рамка выделения»):
 *  * рамка СЛЕВА НАПРАВО — «в окне»: выбираются элементы, которые целиком
 *    помещаются в прямоугольник;
 *  * рамка СПРАВА НАЛЕВО — «через»: выбираются элементы, которые пересекают
 *    прямоугольник ЛИБО целиком лежат внутри него;
 *  * углы рамки приходят в любом порядке — прямоугольник нормализуется
 *    (иначе в режиме «через» элементы, целиком лежащие внутри рамки, не
 *    выбирались: проверка «внутри» читалась по неперевёрнутым углам).
 */

const TAU = Math.PI * 2;

/** Нормализовать прямоугольник рамки: углы могут быть заданы в любом порядке. */
export function normBox(box) {
  return {
    x0: Math.min(box.x0, box.x1), y0: Math.min(box.y0, box.y1),
    x1: Math.max(box.x0, box.x1), y1: Math.max(box.y0, box.y1)
  };
}

/** Точка внутри прямоугольника (прямоугольник нормализован). */
export function inRect(p, box) {
  return p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
}

/** Пересекаются ли два отрезка. */
export function segIntersect(p1, p2, p3, p4) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/** Точки контура сущности (для проверки попадания в рамку). */
export function outlinePts(sk, e) {
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    return a && b ? [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] : [];
  }
  if (e.type === 'arc' || e.type === 'circle') {
    const c = M.pointOf(sk, e.c);
    if (!c) return [];
    const r = e.r || 0;
    const ang = e.type === 'circle' ? { a1: 0, a2: 2 * Math.PI } : M.arcAngles(sk, e);
    const out = [];
    for (let i = 0; i <= 32; i++) {
      const a = ang.a1 + (ang.a2 - ang.a1) * (i / 32);
      out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    return out;
  }
  if (e.type === 'ellipse') {
    const c = M.pointOf(sk, e.c);
    if (!c) return [];
    const t = (e.rot || 0) * Math.PI / 180;
    const ct = Math.cos(t), st = Math.sin(t);
    const out = [];
    for (let i = 0; i <= 32; i++) {
      const a = TAU * (i / 32);
      const x = e.rx * Math.cos(a), y = e.ry * Math.sin(a);
      out.push({ x: c.x + x * ct - y * st, y: c.y + x * st + y * ct });
    }
    return out;
  }
  if (e.type === 'spline') {
    // сплайн идёт по опорным точкам — для рамки берём их ломаную
    const out = [];
    for (const id of (e.pts || [])) {
      const q = M.pointOf(sk, id);
      if (q) out.push({ x: q.x, y: q.y });
    }
    return out;
  }
  if (e.type === 'point' || e.type === 'text') return [{ x: e.x, y: e.y }];
  return [];
}

/**
 * Габарит сущности (габаритная рамка) — для режима «в окне».
 * Считается точно, а не по выборке точек: элемент «в окне» тогда и только тогда,
 * когда его габарит целиком внутри прямоугольника рамки.
 * @returns {{x0:number,y0:number,x1:number,y1:number}|null}
 */
export function entityBounds(sk, e) {
  if (!e) return null;
  const box = (xs, ys) => ({
    x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys)
  });
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return null;
    return box([a.x, b.x], [a.y, b.y]);
  }
  if (e.type === 'circle') {
    const c = M.pointOf(sk, e.c), r = e.r || 0;
    if (!c) return null;
    return { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r };
  }
  if (e.type === 'arc') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const ang = M.arcAngles(sk, e);
    const lo = Math.min(ang.a1, ang.a2), hi = Math.max(ang.a1, ang.a2);
    const r = ang.r;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const put = a => {
      const x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    };
    put(lo); put(hi);
    // крайние точки дуги по осям — только если ось попадает в дугу
    for (const q of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      for (const k of [-1, 0, 1]) {
        const a = q + k * TAU;
        if (a >= lo - 1e-12 && a <= hi + 1e-12) put(a);
      }
    }
    return { x0, y0, x1, y1 };
  }
  if (e.type === 'ellipse') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const t = (e.rot || 0) * Math.PI / 180;
    const w = Math.hypot(e.rx * Math.cos(t), e.ry * Math.sin(t));
    const h = Math.hypot(e.rx * Math.sin(t), e.ry * Math.cos(t));
    return { x0: c.x - w, y0: c.y - h, x1: c.x + w, y1: c.y + h };
  }
  if (e.type === 'spline') {
    const ps = (e.pts || []).map(id => M.pointOf(sk, id)).filter(Boolean);
    if (!ps.length) return null;
    return box(ps.map(p => p.x), ps.map(p => p.y));
  }
  if (e.type === 'point' || e.type === 'text') {
    return { x0: e.x, y0: e.y, x1: e.x, y1: e.y };
  }
  return null;
}

/** Пересекает ли сущность прямоугольник (хотя бы одной точкой или ребром). */
export function entityHitsBox(sk, e, box) {
  const b = normBox(box);
  if ((e.type === 'point' || e.type === 'text') && Number.isFinite(e.x) && Number.isFinite(e.y)) {
    return inRect({ x: e.x, y: e.y }, b);
  }
  const pts = outlinePts(sk, e);
  if (!pts.length) return false;
  const corners = [
    { x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 },
    { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }
  ];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], d = pts[(i + 1) % pts.length];
    for (let k = 0; k < 4; k++) {
      if (segIntersect(a, d, corners[k], corners[(k + 1) % 4])) return true;
    }
  }
  return false;
}

/** Пересекает ли бесконечная прямая прямоугольник (отрезок параметров t). */
export function xlineHitsBox(sk, e, box) {
  const p = M.pointOf(sk, e.p1);
  if (!p) return false;
  const d = { x: e.x || 0, y: e.y || 0 };
  if (Math.hypot(d.x, d.y) < 1e-12) return false;
  // Liang–Barsky для бесконечного параметра t ∈ (-∞; +∞)
  let t0 = -Infinity, t1 = Infinity;
  const axes = [[p.x, d.x, box.x0, box.x1], [p.y, d.y, box.y0, box.y1]];
  for (const [pp, dd, lo, hi] of axes) {
    if (Math.abs(dd) < 1e-12) { if (pp < lo || pp > hi) return false; continue; }
    let ta = (lo - pp) / dd, tb = (hi - pp) / dd;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Отбор сущностей рамкой.
 * @param {object} sk
 * @param {{x0:number,y0:number,x1:number,y1:number}} box
 * @param {'window'|'crossing'} mode «в окне» (целиком внутри) или «через» (пересекает
 *   либо целиком внутри)
 * @param {(e:object)=>boolean} filter какие сущности можно выбирать
 * @returns {Set<number>} id выбранных сущностей
 */
export function selectInBox(sk, box, mode, filter) {
  const b = normBox(box);
  const ids = new Set();
  for (const e of sk.entities) {
    if (filter && !filter(e)) continue;
    if (e.type === 'xline') {
      // бесконечная прямая не может быть «целиком в окне» — берём её по пересечению
      if (mode === 'crossing' && xlineHitsBox(sk, e, b)) ids.add(e.id);
      continue;
    }
    const bb = entityBounds(sk, e);
    if (!bb) continue;
    const inside = bb.x0 >= b.x0 && bb.x1 <= b.x1 && bb.y0 >= b.y0 && bb.y1 <= b.y1;
    if (mode === 'window') {
      if (inside) ids.add(e.id);
      continue;
    }
    // «через» — пересекает рамку ЛИБО лежит в ней целиком
    if (inside || entityHitsBox(sk, e, b)) ids.add(e.id);
  }
  return ids;
}

/**
 * Применение рамки к текущему выделению.
 * @param {Set<number>} sel текущее выделение
 * @param {Set<number>} ids найденные рамкой
 * @param {'replace'|'add'|'remove'} mode
 */
export function applyBoxSelection(sel, ids, mode) {
  if (mode === 'add') { for (const id of ids) sel.add(id); return sel; }
  if (mode === 'remove') { for (const id of ids) sel.delete(id); return sel; }
  return new Set(ids);
}
