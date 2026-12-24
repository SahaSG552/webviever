/**
 * Временные опоры и виртуальные референсные линии.
 * Чистый модуль: геометрия не знает ни DOM, ни скетч.
 *
 * each pair of temp points forms a virtual segment. Snap candidates:
 *   referenceMid  — середина отрезка между парой
 *   referenceLine — проекция курсора на отрезок (только внутри, t∈[0,1])
 *
 * Линии генерируются между ВСЕМИ парами точек, но кандидаты возвращаются
 * только для тех пар, где курсор близко к отрезку (иначе слишком много
 * мусора в pick-box).
 */

/** Виртуальный отрезок между двумя точками. */
export function tempReferenceLine(a, b) {
  if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y)
    || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-9) return null;
  return {
    a: { x: a.x, y: a.y },
    b: { x: b.x, y: b.y },
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    key: `${a.id ?? 'a'}:${b.id ?? 'b'}`
  };
}

/** Ближайшая точка на конечном отрезке; вне отрезка — null. */
export function projectOnTempReferenceLine(line, p) {
  if (!line || !p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return null;
  const t = ((p.x - line.a.x) * dx + (p.y - line.a.y) * dy) / len2;
  if (t < 0 || t > 1) return null;
  return { x: line.a.x + t * dx, y: line.a.y + t * dy, t };
}

/** Расстояние от точки до отрезка (в мировых единицах). */
export function distToTempReferenceLine(line, p) {
  if (!line || !p) return Infinity;
  const q = projectOnTempReferenceLine(line, p);
  if (q) return Math.hypot(q.x - p.x, q.y - p.y);
  // вне отрезка — расстояние до ближайшего конца
  const da = Math.hypot(p.x - line.a.x, p.y - line.a.y);
  const db = Math.hypot(p.x - line.b.x, p.y - line.b.y);
  return Math.min(da, db);
}

/**
 * Кандидаты reference-snap для ВСЕХ пар временных точек.
 * Возвращаются только для пар, где курсор близко к отрезку
 * (в пределах maxDist мировых единиц) — иначе слишком много кандидатов.
 *
 * @param {Array} points временные точки [{id, x, y}]
 * @param {{x,y}} p курсор
 * @param {object} opts { maxDist, midpoint, line }
 */
export function tempReferenceSnapCandidates(points, p, { maxDist = 50, midpoint = true, line = true } = {}) {
  if (!points || points.length < 2 || !p) return [];
  const out = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const ref = tempReferenceLine(points[i], points[j]);
      if (!ref) continue;
      const d = distToTempReferenceLine(ref, p);
      if (d > maxDist) continue;  // курсор далеко — не генерируем кандидатов
      if (midpoint) {
        out.push({
          x: ref.mid.x, y: ref.mid.y, kind: 'referenceMid', reference: true,
          id: 'temp-mid:' + ref.key
        });
      }
      if (line) {
        const q = projectOnTempReferenceLine(ref, p);
        if (q) out.push({
          x: q.x, y: q.y, kind: 'referenceLine', reference: true,
          id: 'temp-line:' + ref.key, t: q.t
        });
      }
    }
  }
  return out;
}

/**
 * Ближайшая временная точка к курсору (для использования как базы
 * перпендикулярной/параллельной привязки).
 * @returns {{x,y}|null}
 */
export function nearestTempPoint(points, p, maxDist = Infinity) {
  if (!points || !points.length || !p) return null;
  let best = null, bd = maxDist;
  for (const t of points) {
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    if (d <= bd) { bd = d; best = t; }
  }
  return best ? { x: best.x, y: best.y } : null;
}
