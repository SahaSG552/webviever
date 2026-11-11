/** Проекция точки на отрезок в 2D (координаты объектов {x,y}). */
export function projectOnSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1e-12) return { x: a.x, y: a.y };

  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Расстояние от точки до отрезка в 2D (координаты объектов {x,y}). */
export function distToSeg(p, a, b) {
  const q = projectOnSeg(p, a, b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Проекция точки на отрезок; аргументы и результат — пары [x, y]. */
export function projectOnSegArr(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Расстояние от точки до отрезка; аргументы — пары [x, y]. */
export function distToSegArr(p, a, b) {
  const q = projectOnSegArr(p, a, b);
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}
