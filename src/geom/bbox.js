/** Минимальный прямоугольник точек {x,y}; нечисловые/бесконечные координаты пропускаются. */
export function bboxOfPoints(points) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points || []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

/** Габарит панели по вершинам line/arc и полной окружности; пустой вид — 400×200. */
export function panelContourBBox(contour) {
  const elems = contour && contour.elems;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const elem of elems || []) {
    if (!elem) continue;
    if (elem.t === 'circle' && elem.c) {
      const r = elem.r || 0;
      x0 = Math.min(x0, elem.c.x - r);
      x1 = Math.max(x1, elem.c.x + r);
      y0 = Math.min(y0, elem.c.y - r);
      y1 = Math.max(y1, elem.c.y + r);
      continue;
    }
    for (const point of [elem.p1, elem.p2, elem.c]) {
      if (!point) continue;
      if (point.x < x0) x0 = point.x;
      if (point.x > x1) x1 = point.x;
      if (point.y < y0) y0 = point.y;
      if (point.y > y1) y1 = point.y;
    }
  }
  if (!(x1 > x0) || !(y1 > y0)) {
    return { cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200 };
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, y0, x1, y1 };
}
