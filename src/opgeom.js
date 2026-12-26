// opgeom.js — общая геометрия операций (паз/выборка): bbox профиля, станции пути, полигон сечения.
// Используется и в BREP (сборка вычитаемого тела), и в оверлее выделения — чтобы
// выделение совпадало с реально вырезанным телом, а не с его bbox.
import { isCcw } from './contour.js';

const D2R = Math.PI / 180;

// точный bbox профиля: вершины + кардинальные экстремумы дуг внутри sweep (канон DXF probe8:
// центры дуг — не точки контура; полный круг — только для circle)
export function profBBox(elems) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const dot = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const e of elems) {
    if (e.t === 'line') { dot(e.p1.x, e.p1.y); dot(e.p2.x, e.p2.y); }
    else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      dot(e.p1.x, e.p1.y); dot(e.p2.x, e.p2.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x) * 180 / Math.PI;
      let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x) * 180 / Math.PI;
      if (!isCcw(e)) { const q = a1; a1 = a2; a2 = q; }
      let sweep = (a2 - a1 + 360) % 360;
      if (sweep === 0) sweep = 360;
      for (let k = 0; k < 4; k++) {
        const crit = (((a1 + k * 90) % 360) + 360) % 360;
        if (((crit - a1 + 360) % 360) > sweep) continue;
        const rad = crit * D2R;
        dot(e.c.x + r * Math.cos(rad), e.c.y + r * Math.sin(rad));
      }
    } else if (e.t === 'circle') {
      dot(e.c.x - e.r, e.c.y); dot(e.c.x + e.r, e.c.y);
      dot(e.c.x, e.c.y - e.r); dot(e.c.x, e.c.y + e.r);
    } else if (e.t === 'list' && e.contour) {
      const b = profBBox(e.contour.elems);
      if (b) { dot(b.x0, b.y0); dot(b.x1, b.y1); }
    }
  }
  if (!(x1 > x0)) return null;
  return { x0, x1, y0, y1 };
}

// Профиль-фреза вынесен за толщину пласти и не перекрывает материал.
// Если сечение перекрывает [0,t] — это призмовый паз: Y профиля = Z панели
// напрямую (края клипуются по толщине), флаг front не применяется.
export function profileIsCutter(bb, t, tol = 0.5) {
  if (!bb || !(t > 0)) return false;
  return !(bb.y0 < t - tol && bb.y1 > tol);
}

// станции вдоль пути: {p, d} — точка и касательная. Дуги — каждые 5°, общий стык — один (биссектриса).
export function loftStations(traj) {
  const pts = [];
  const pushPt = (p, d) => {
    const l = pts[pts.length - 1];
    if (l && Math.hypot(l.p.x - p.x, l.p.y - p.y) < 1e-9) {
      const ax = l.d.x + d.x, ay = l.d.y + d.y;
      const al = Math.hypot(ax, ay);
      if (al > 1e-9) l.d = { x: ax / al, y: ay / al };
      return;
    }
    const dl = Math.hypot(d.x, d.y) || 1;
    pts.push({ p: { x: p.x, y: p.y }, d: { x: d.x / dl, y: d.y / dl } });
  };
  for (const e of traj) {
    if (e.t === 'line') {
      const d = { x: e.p2.x - e.p1.x, y: e.p2.y - e.p1.y };
      pushPt(e.p1, d); pushPt(e.p2, d);
    } else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      if (isCcw(e) && a2 < a1) a2 += 2 * Math.PI;
      if (!isCcw(e) && a2 > a1) a2 -= 2 * Math.PI;
      const sw = a2 - a1;
      const n = Math.max(1, Math.ceil(Math.abs(sw) / (5 * D2R)));
      for (let i = 0; i <= n; i++) {
        const a = a1 + sw * i / n;
        const tang = isCcw(e) ? { x: -Math.sin(a), y: Math.cos(a) } : { x: Math.sin(a), y: -Math.cos(a) };
        const p = (i === 0) ? e.p1 : ((i === n) ? e.p2 : { x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
        pushPt(p, tang);
      }
    }
  }
  return pts;
}

// полигон профиля-сечения (X=поперёк пути, Y=толщина): точки контура, дуги сэмплируются.
// Тот же обход, что у контура (по dir), — иначе оверлей «вывернут».
export function profPolygon(elems, div = 16) {
  const out = [];
  for (const e of elems) {
    if (e.t === 'line') { out.push({ x: e.p1.x, y: e.p1.y }); out.push({ x: e.p2.x, y: e.p2.y }); }
    else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      if (isCcw(e) && a2 <= a1) a2 += 2 * Math.PI;
      if (!isCcw(e) && a2 >= a1) a2 -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(a2 - a1) / (5 * D2R)));
      for (let i = 0; i <= n; i++) {
        const a = a1 + (a2 - a1) * i / n;
        out.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
      }
    } else if (e.t === 'circle') {
      for (let i = 0; i < 32; i++) {
        const a = i / 32 * 2 * Math.PI;
        out.push({ x: e.c.x + e.r * Math.cos(a), y: e.c.y + e.r * Math.sin(a) });
      }
    }
  }
  return out;
}
