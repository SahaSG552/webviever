// Чистые geometry-fantoms для сессионных операций 2D-редактора.
// Эти функции НЕ мутируют скетч: они строят те же полилинии, что и коммит,
// чтобы onDynamic мог показать результат до подтверждения шага.

import { chamferBetweenLines, offsetLoop, primPolyline } from '../geom2d.js';

/** Дальний от `other` конец линейного примитива (как farEnd в shapeops). */
function farPoint(prim, other) {
  const da = Math.hypot(prim.a.x - other.x, prim.a.y - other.y);
  const db = Math.hypot(prim.b.x - other.x, prim.b.y - other.y);
  return db > da ? prim.b : prim.a;
}

/** Пересечение носителей двух отрезков; null — параллельные/вырожденные. */
function lineIntersection(pa, pb) {
  const d1 = { x: pa.b.x - pa.a.x, y: pa.b.y - pa.a.y };
  const d2 = { x: pb.b.x - pb.a.x, y: pb.b.y - pb.a.y };
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((pb.a.x - pa.a.x) * d2.y - (pb.a.y - pa.a.y) * d2.x) / den;
  return { x: pa.a.x + d1.x * t, y: pa.a.y + d1.y * t };
}

/**
 * Фантом фаски: два укороченных/продлённых отрезка и сегмент фаски.
 * Геометрия совпадает с applyChamferBetween, но скетч не изменяется.
 */
export function chamferPreviewPolys(pa, pb, dist) {
  if (!pa || !pb || pa.type !== 'line' || pb.type !== 'line' || !(dist > 0)) return null;
  const ch = chamferBetweenLines(pa, pb, dist);
  if (!ch) return null;
  return [
    [farPoint(pa, ch.t2), ch.t1],
    [farPoint(pb, ch.t1), ch.t2],
    [ch.t1, ch.t2],
  ];
}

/**
 * Фантом CONNECT: оба носителя доводятся до общей точки пересечения.
 * Использует тот же farEnd/пересечение, что и applyConnect.
 */
export function connectPreviewPolys(pa, pb) {
  if (!pa || !pb || pa.type !== 'line' || pb.type !== 'line') return null;
  const x = lineIntersection(pa, pb);
  if (!x) return null;
  return [
    [farPoint(pa, pb.a), x],
    [farPoint(pb, pa.a), x],
  ];
}

/** Фантом эквидистанты: полилинии результирующего контура без изменения скетча. */
export function offsetPreviewPolys(prims, dist, corners = 'round') {
  const result = offsetLoop(prims, dist, corners);
  if (!result) return null;
  const polys = result.map(pr => primPolyline(pr, 28)).filter(p => p.length > 1);
  return polys.length ? polys : null;
}
