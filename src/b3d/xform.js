// src/b3d/xform.js — кватернионы, мировые рамки и проверка «точка в контуре».
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

/** Произведение кватернионов (x,y,z,w). */
export function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** Поворот вектора кватернионом. */
export function quatRot(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

/** Сопряжённый кватернион (обратный поворот). */
export const quatConj = (q) => [-q[0], -q[1], -q[2], q[3]];

/** Кватернион узла ({x,y,z,w}) → массив [x,y,z,w]. */
export const quatArr = (q) => (q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]);

/**
 * Полигон внешнего контура (для проверки попадания точки внутрь детали).
 * Дуги аппроксимируются ломаной; круг (замыкающий контур) игнорируется.
 */
export function contourPolygon(elems, areaOf) {
  let best = null;
  for (const ch of elems.chains || []) {
    if (ch.circle) continue;
    const a = Math.abs(areaOf(ch.elems));
    if (!best || a > Math.abs(best.area)) best = { area: a, elems: ch.elems };
  }
  if (!best) return null;
  const pts = [];
  for (const e of best.elems) {
    if (e.t === 'line') { pts.push(e.p1); pts.push(e.p2); continue; }
    if (e.t !== 'arc') continue;
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    if (e.dir) { while (a2 <= a1 + 1e-12) a2 += 2 * Math.PI; }
    else { while (a2 >= a1 - 1e-12) a2 -= 2 * Math.PI; }
    const steps = Math.max(2, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 36)));
    for (let i = 0; i <= steps; i++) {
      const t = a1 + (a2 - a1) * (i / steps);
      pts.push({ x: e.c.x + r * Math.cos(t), y: e.c.y + r * Math.sin(t) });
    }
  }
  return pts.length > 2 ? pts : null;
}

/** Точка внутри полигона (алгоритм чередования лучей). */
export function pointInPolygon(pts, x, y) {
  if (!pts || pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x; const yi = pts[i].y;
    const xj = pts[j].x; const yj = pts[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Расстояние от точки до границы полигона (по отрезкам).
 * Нужно движку сверления: отличить сверло, вошедшее в панель через БЛИЖАЙШУЮ
 * к детали кромку, от сверла, идущего вдоль кромки.
 */
export function distToPolygon(pts, x, y) {
  if (!pts || pts.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j];
    const b = pts[i];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len2 = ex * ex + ey * ey;
    let t = len2 > 0 ? ((x - a.x) * ex + (y - a.y) * ey) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + ex * t;
    const py = a.y + ey * t;
    const d = Math.hypot(x - px, y - py);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Пересечения прямой (o + t·d) с полигоном: [{t, x, y}], отсортированы по t.
 * Нужна движку сверления: точка входа отверстия = пересечение оси крепежа
 * с контуром панели (сверло входит в материал с грани/кромки).
 */
export function linePolygon(pts, ox, oy, dx, dy) {
  const out = [];
  if (!pts || pts.length < 3) return out;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j]; const b = pts[i];
    const ex = b.x - a.x; const ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - ox) * ey - (a.y - oy) * ex) / den;
    const u = ((a.x - ox) * dy - (a.y - oy) * dx) / den;
    if (u >= -1e-6 && u <= 1 + 1e-6) out.push({ t, x: ox + dx * t, y: oy + dy * t });
  }
  out.sort((p, q) => p.t - q.t);
  return out;
}
