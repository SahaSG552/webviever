// strategies.js — браузерные стратегии раскроя (порт МЕХАНИЗМОВ оригиналов
// wm-nesting app/nesting/solvers/* + race.py на наши данные groupParts).
//
// Данные: group {key, params, instances} как у solver.js; деталь — outer-
// полигон contours[0].outer (нет контура — прямоугольник заготовки),
// kerf+spacing раздувает полигон (miter-offset на gap/2; для прямоугольников
// точно, для прочих — приближение без pyclipper), trim — usable area.
// Выход тот же, что у MaxRects-солвера: {sheets:[{groupKey, format, offset,
// placements:[{instanceId, part_id, x, y, w, h, rot}], usedArea, wastePct}],
// unplaced}. (x,y) — bbox-min повёрнутого ОРИГИНАЛА в usable-СК.
//
// Стратегии:
//  blf        — bottom-left-fill по candidate-точкам (контакты вершин
//               placed×moving + экстремумы/проекции + (0,0)); сортировка
//               кандидатов по packAxis (x: (y,x), y: (x,y), optimal — обе оси);
//               коллизия — пересечение ПОЛИГОНОВ (segment intersection +
//               point-in-polygon), дырки игнорируются как в sparrow.
//               NFP оригинала не строится: кандидаты-контакты — адаптация.
//  extreme    — extreme points оригинала (solvers/extreme.py): EP-список на
//               лист (кардинальные экстремумы + все reflex-вершины placed),
//               кандидаты anchor×moving-vertex, выбор по score (ключ оси);
//               нормали/bound-отсечки оригинала не переносим — список мал,
//               полный скан по score детерминирован.
//  guillotine — 2-stage пила оригинала: полосы на всю ширину, детали слева
//               направо, полоса задаётся первой деталью, best-fit по пулу
//               полос поперёк листов; повороты — только allowedRotations.
//  linear     — shelf-полки оригинала (solvers/linear.py): строки/колонки,
//               first-fit по строкам; поворот — первый допустимый
//               allowedRotations (оригинал не поворачивает вовсе — адаптация
//               под зерно листа).
//  sparrow    — sparrow-LITE: НЕ порт jagua-rs. Начальная укладка BLF +
//               локальный поиск перестановок порядка (swap/move) с
//               детерминированным PRNG (mulberry32, seed фиксирован);
//               бюджет — число итераций от размера задачи, не wall-time;
//               score = (неразмещённые, листы, суммарный отход).
//               В UI подпись стратегии остаётся «sparrow» без «(jagua-rs)».
//  maxrects   — прежний solver.js, фолбэк пустого выбора (не в UI-списке).
//
// Гонка (race.py): по отмеченным группамworkspace запускает ВЫБРАННЫЕ
// стратегии группы (params.strategies), побеждает (unplaced asc, листы asc,
// отход asc) — raceGroupStrategies ниже.

import { rotatePoint } from './export.js';
import { allowedRotations, solveNesting } from './solver.js';

export { allowedRotations };

const EPS = 1e-6;
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

// --- геометрия полигонов -----------------------------------------------------

function bboxOf(pts) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segProperIntersect(p1, p2, p3, p4) {
  const o1 = orient(p3[0], p3[1], p4[0], p4[1], p1[0], p1[1]);
  const o2 = orient(p3[0], p3[1], p4[0], p4[1], p2[0], p2[1]);
  const o3 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  const o4 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  const e = 1e-7;
  return ((o1 > e && o2 < -e) || (o1 < -e && o2 > e))
    && ((o3 > e && o4 < -e) || (o3 < -e && o4 > e));
}

function pointOnSegment(px, py, ax, ay, bx, by) {
  if (Math.abs(orient(ax, ay, bx, by, px, py)) > 1e-6) return false;
  return px >= Math.min(ax, bx) - 1e-6 && px <= Math.max(ax, bx) + 1e-6
    && py >= Math.min(ay, by) - 1e-6 && py <= Math.max(ay, by) + 1e-6;
}

/** Строго внутри полигона (на границе — false: касание не пересечение). */
export function pointStrictInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (pointOnSegment(x, y, xi, yi, xj, yj)) return false;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Точка строго внутри полигона: площадной центроид (shoelace), иначе
 * середина диагонали вершин (поиск ограничен). Среднее по вершинам НЕ
 * годится: на вогнутых и неравномерно сэмплированных контурах оно ложится
 * вне полигона. Результат кэшируется по идентичности массива: размещённые
 * полигоны переиспользуются тысячами проверок.
 */
const interiorCache = new WeakMap();
export function polygonInteriorPoint(poly) {
  if (!poly?.length) return null;
  if (interiorCache.has(poly)) return interiorCache.get(poly);
  const compute = () => {
    let a2 = 0; let cx = 0; let cy = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i]; const [x2, y2] = poly[(i + 1) % poly.length];
      const cross = x1 * y2 - x2 * y1;
      a2 += cross;
      cx += (x1 + x2) * cross;
      cy += (y1 + y2) * cross;
    }
    if (Math.abs(a2) > EPS) {
      const p = [cx / (3 * a2), cy / (3 * a2)];
      if (pointStrictInPolygon(p[0], p[1], poly)) return p;
    }
    let tries = 0;
    for (let i = 0; i < poly.length && tries < 240; i++) {
      for (let j = i + 2; j < poly.length && tries < 240; j++) {
        if (i === 0 && j === poly.length - 1) continue;
        tries++;
        const p = [(poly[i][0] + poly[j][0]) / 2, (poly[i][1] + poly[j][1]) / 2];
        if (pointStrictInPolygon(p[0], p[1], poly)) return p;
      }
    }
    return null;
  };
  const result = compute();
  interiorCache.set(poly, result);
  return result;
}

function pointOnAnySegment(x, y, poly) {
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length];
    if (pointOnSegment(x, y, p[0], p[1], q[0], q[1])) return true;
  }
  return false;
}

/** Трансверсальное пересечение отрезков во внутренних точках обоих (не касание в концах). */
function segmentsCrossInterior(p1, p2, p3, p4) {
  const rx = p2[0] - p1[0]; const ry = p2[1] - p1[1];
  const sx = p4[0] - p3[0]; const sy = p4[1] - p3[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return false;
  const qpx = p3[0] - p1[0]; const qpy = p3[1] - p1[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9;
}

/** Коллинеарное перекрытие рёбер с положительной длиной: середина перекрытия, сдвиг внутрь каждого — внутри другого? */
function collinearOverlapHit(p1, p2, p3, p4, a, b) {
  const rx = p2[0] - p1[0]; const ry = p2[1] - p1[1];
  const sx = p4[0] - p3[0]; const sy = p4[1] - p3[1];
  const lenR = Math.hypot(rx, ry); const lenS = Math.hypot(sx, sy);
  if (!lenR || !lenS) return false;
  if (Math.abs(rx * sy - ry * sx) > 1e-9 * lenR * lenS) return false;
  // p3 на прямой p1p2 (расстояние в мм)
  if (Math.abs((p3[0] - p1[0]) * ry - (p3[1] - p1[1]) * rx) / lenR > 1e-6) return false;
  const useX = Math.abs(rx) >= Math.abs(ry);
  const proj = (p) => (useX ? p[0] : p[1]);
  const lo = Math.max(Math.min(proj(p1), proj(p2)), Math.min(proj(p3), proj(p4)));
  const hi = Math.min(Math.max(proj(p1), proj(p2)), Math.max(proj(p3), proj(p4)));
  if (hi - lo <= EPS) return false;
  const mid = (lo + hi) / 2;
  const t = useX ? (mid - p1[0]) / rx : (mid - p1[1]) / ry;
  const m = [p1[0] + rx * t, p1[1] + ry * t];
  const inward = (from, to, poly) => {
    const dx = (to[0] - from[0]) / (Math.hypot(to[0] - from[0], to[1] - from[1]) || 1);
    const dy = (to[1] - from[1]) / (Math.hypot(to[0] - from[0], to[1] - from[1]) || 1);
    return signedArea2(poly) >= 0 ? [-dy, dx] : [dy, -dx];
  };
  const na = inward(p1, p2, a);
  if (pointStrictInPolygon(m[0] + na[0] * 1e-3, m[1] + na[1] * 1e-3, b)) return true;
  const nb = inward(p3, p4, b);
  return pointStrictInPolygon(m[0] + nb[0] * 1e-3, m[1] + nb[1] * 1e-3, a);
}

/** Вершина на границе другого: ε-шаг к своей внутренней точке внутри другого — клин-пересечение (T-junction). */
function vertexEpsilonHits(poly, other, interior) {
  if (!interior) return false;
  for (const [vx, vy] of poly) {
    if (!pointOnAnySegment(vx, vy, other)) continue;
    const dx = interior[0] - vx; const dy = interior[1] - vy;
    const len = Math.hypot(dx, dy);
    if (!(len > EPS)) continue;
    if (pointStrictInPolygon(vx + (dx / len) * 1e-3, vy + (dy / len) * 1e-3, other)) return true;
  }
  return false;
}

/**
 * Пересекаются ли полигоны по ПЛОЩАДИ (касание/общая граница — нет):
 * bbox-отсев; proper и трансверсальные пересечения рёбер; коллинеарные
 * перекрытия; вершины/середины рёбер строго внутри другого; вершина на
 * границе с клин-тестом; гарантированные внутренние точки. Экспортируется
 * для тестов; единая коллизия стратегий и редактора (editor.js
 * реэкспортирует отсюда).
 */
export function polygonsOverlap(a, b, hints = null) {
  if (!a?.length || !b?.length) return false;
  const ba = hints?.bboxA || bboxOf(a);
  const bb = hints?.bboxB || bboxOf(b);
  if (!(ba.x0 < bb.x1 - EPS && ba.x1 > bb.x0 + EPS && ba.y0 < bb.y1 - EPS && ba.y1 > bb.y0 + EPS)) return false;
  // внутренние точки — лениво и только если подсказки не дали (дорого на кандидатах)
  let pa = hints?.interiorA;
  let pb = hints?.interiorB;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i]; const p2 = a[(i + 1) % a.length];
    if (pointStrictInPolygon(p1[0], p1[1], b)) return true;
    if (pointStrictInPolygon((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, b)) return true;
    for (let j = 0; j < b.length; j++) {
      const q1 = b[j]; const q2 = b[(j + 1) % b.length];
      if (segProperIntersect(p1, p2, q1, q2)) return true;
      if (segmentsCrossInterior(p1, p2, q1, q2)) return true;
      if (collinearOverlapHit(p1, p2, q1, q2, a, b)) return true;
    }
  }
  for (let j = 0; j < b.length; j++) {
    if (pointStrictInPolygon(b[j][0], b[j][1], a)) return true;
    const q1 = b[j]; const q2 = b[(j + 1) % b.length];
    if (pointStrictInPolygon((q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2, a)) return true;
  }
  if (pa === undefined) pa = polygonInteriorPoint(a);
  if (pb === undefined) pb = polygonInteriorPoint(b);
  if (pa && pointStrictInPolygon(pa[0], pa[1], b)) return true;
  if (pb && pointStrictInPolygon(pb[0], pb[1], a)) return true;
  return vertexEpsilonHits(a, b, pa) || vertexEpsilonHits(b, a, pb);
}


function cleanPoly(poly) {
  const out = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-7) out.push([p[0], p[1]]);
  }
  if (out.length > 1) {
    const f = out[0]; const l = out[out.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) <= 1e-7) out.pop();
  }
  return out;
}

/**
 * Miter-offset простого полигона наружу на d (приближение pyclipper
 * apply_kerf без библиотеки): смещённые прямые рёбер, вершина — пересечение
 * соседних прямых. Самопересекающийся результат вызывающий заменяет bbox.
 */
export function offsetPolygon(polyIn, d) {
  const poly = cleanPoly(polyIn);
  if (!(d > 0) || poly.length < 3) return poly;
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]; const [x2, y2] = poly[(i + 1) % poly.length];
    area2 += x1 * y2 - x2 * y1;
  }
  if (Math.abs(area2) < EPS) return poly;
  const ccw = area2 > 0;
  const n = poly.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = poly[i]; const [qx, qy] = poly[(i + 1) % n];
    const len = Math.hypot(qx - px, qy - py) || 1;
    const dx = (qx - px) / len; const dy = (qy - py) / len;
    const nx = ccw ? dy : -dy; const ny = ccw ? -dx : dx; // наружу
    lines.push({ x: px + nx * d, y: py + ny * d, dx, dy, nx, ny });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i + n - 1) % n]; const curr = lines[i];
    const denom = prev.dx * curr.dy - prev.dy * curr.dx;
    if (Math.abs(denom) < 1e-12) {
      out.push([poly[i][0] + curr.nx * d, poly[i][1] + curr.ny * d]);
    } else {
      const t = ((curr.x - prev.x) * curr.dy - (curr.y - prev.y) * curr.dx) / denom;
      out.push([prev.x + prev.dx * t, prev.y + prev.dy * t]);
    }
  }
  return cleanPoly(out);
}

function hasSelfIntersection(poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // соседние рёбра
      if (segProperIntersect(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

function signedArea2(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]; const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s;
}

function reflexFlags(poly) {
  const sign = signedArea2(poly) >= 0 ? 1 : -1;
  return poly.map((p, i) => {
    const prev = poly[(i + poly.length - 1) % poly.length];
    const next = poly[(i + 1) % poly.length];
    return orient(prev[0], prev[1], p[0], p[1], next[0], next[1]) * sign < -1e-7;
  });
}

/** Индексы «контактных» вершин: кардинальные экстремумы + reflex (якоря extreme и кандидаты BLF). */
function contactIndices(poly) {
  const bb = bboxOf(poly);
  const flags = reflexFlags(poly);
  const out = [];
  poly.forEach(([x, y], i) => {
    if (flags[i] || Math.abs(x - bb.x0) <= 1e-6 || Math.abs(x - bb.x1) <= 1e-6
      || Math.abs(y - bb.y0) <= 1e-6 || Math.abs(y - bb.y1) <= 1e-6) out.push(i);
  });
  return out.length ? out : poly.map((_, i) => i);
}

const contactVertsOf = (poly) => contactIndices(poly).map((i) => poly[i]);

/**
 * Вершины-кандидаты движущейся детали [x, y, reflex]: все при ≤24 точек;
 * на дугах (59+ точек) — только контактные, иначе кандидаты взрываются.
 */
function moverContact(o) {
  if (!o._reflex) o._reflex = reflexFlags(o.inflated);
  if (o.inflated.length <= 24) return o.inflated.map(([x, y], i) => [x, y, o._reflex[i]]);
  if (!o._mcontact) o._mcontact = contactIndices(o.inflated).map((i) => [o.inflated[i][0], o.inflated[i][1], o._reflex[i]]);
  return o._mcontact;
}

// --- подготовка группы --------------------------------------------------------

const gapOf = (params) => Math.max(0, (Number(params?.kerf) || 0) + (Number(params?.spacing) || 0));
const usableOf = (format, trim) => ({
  w: Number(format.w) - 2 * trim,
  h: Number(format.h) - 2 * trim,
});

function baseOuterOf(part, inst) {
  const outer = part?.contours?.[0]?.outer;
  if (Array.isArray(outer) && outer.length >= 3) {
    const pts = outer.filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
      .map((p) => [Number(p[0]), Number(p[1])]);
    if (pts.length >= 3) {
      const bb = bboxOf(pts);
      if (bb.x1 - bb.x0 > EPS && bb.y1 - bb.y0 > EPS) {
        return cleanPoly(pts.map(([x, y]) => [x - bb.x0, y - bb.y0]));
      }
    }
  }
  const w = Number(inst?.w) || Number(part?.blank?.blankW) || Number(part?.size?.w) || 0;
  const h = Number(inst?.h) || Number(part?.blank?.blankH) || Number(part?.size?.h) || 0;
  return cleanPoly([[0, 0], [w, 0], [w, h], [0, h]]);
}

function inflateOf(R, gap) {
  if (gap <= 0) return R.map((p) => [...p]);
  const d = gap / 2;
  const off = offsetPolygon(R, d);
  const bb = off.length >= 3 ? bboxOf(off) : null;
  const ok = bb && bb.x1 - bb.x0 > EPS && bb.y1 - bb.y0 > EPS && !hasSelfIntersection(off);
  if (ok) return off;
  const rb = bboxOf(R); // консервно: раздутый bbox (безопасно, без пересечений)
  return [[rb.x0 - d, rb.y0 - d], [rb.x1 + d, rb.y0 - d], [rb.x1 + d, rb.y1 + d], [rb.x0 - d, rb.y1 + d]];
}

/** Ориентации экземпляров: повёрнутый outer + раздутая копия, локальный ноль — bbox-min раздутой. */
function prepareGroup(group) {
  const params = group.params || {};
  const gap = gapOf(params);
  const trim = Number(params.trimMm) || 0;
  const baseCache = new Map();
  const preps = (group.instances || []).map((inst, idx) => {
    const part = inst.part || inst;
    if (!baseCache.has(part)) baseCache.set(part, baseOuterOf(part, inst));
    const base = baseCache.get(part);
    const seen = new Set();
    const orients = [];
    for (const rot of allowedRotations(part, params)) {
      const R = base.map(([x, y]) => { const p = rotatePoint(x, y, rot); return [p.x, p.y]; });
      const ob = bboxOf(R);
      const key = R.map(([x, y]) => `${r3(x - ob.x0)},${r3(y - ob.y0)}`).join(';');
      if (seen.has(key)) continue; // прямоугольник: 0 и 180 — одна форма
      seen.add(key);
      const I = inflateOf(R, gap);
      const ib = bboxOf(I);
      orients.push({
        rot,
        inflated: I.map(([x, y]) => [x - ib.x0, y - ib.y0]),
        iw: ib.x1 - ib.x0,
        ih: ib.y1 - ib.y0,
        ow: ob.x1 - ob.x0,
        oh: ob.y1 - ob.y0,
        dx: ob.x0 - ib.x0,
        dy: ob.y0 - ib.y0,
      });
    }
    return {
      idx, inst, part, orients,
      area: Number(inst.area) || (Number(inst.w) || 0) * (Number(inst.h) || 0),
      // площадь самого контура: стратегии кладут outer, отход честный по нему
      // (blank больше контура на кромку — по нему отход уходил в минус)
      polyArea: Math.abs(signedArea2(base)) / 2,
    };
  });

  const formats = (params.sheets || []).filter((f) => Number(f.w) > 0 && Number(f.h) > 0);
  let format = null;
  if (formats.length) {
    const byArea = [...formats].sort((a, b) => (a.w * a.h) - (b.w * b.h));
    format = byArea.find((f) => {
      const u = usableOf(f, trim);
      return u.w > 0 && u.h > 0 && preps.every((p) => !p.orients.length
        || p.orients.some((o) => o.iw <= u.w + EPS && o.ih <= u.h + EPS));
    }) || byArea[byArea.length - 1];
  }
  return { params, gap, trim, preps, format, usable: format ? usableOf(format, trim) : { w: 0, h: 0 } };
}

const GRAIN_REASON = 'grain: направление текстуры детали не совпадает с текстурой листа при фиксированном повороте';
const oversizeReason = (prep, ctx) => `oversize: заготовка ${prep.inst.w}x${prep.inst.h} не помещается в формат ${ctx.format.w}x${ctx.format.h} с обрезкой ${ctx.trim} мм`;
const noFormatUnplaced = (ctx) => ctx.preps.map((p) => ({
  instanceId: p.inst.instanceId, part_id: p.inst.part_id, reason: 'oversize: нет пригодного формата листа',
}));

function makeSheet(group, ctx) {
  return {
    groupKey: group.key,
    format: { w: ctx.format.w, h: ctx.format.h },
    offset: { x: ctx.trim, y: ctx.trim },
    placements: [],
    usedArea: 0,
    wastePct: 100,
    _world: [],
    _placed: [], // {world, bbox, verts} для bbox-префильтра и кандидатов
    _anchors: [],
  };
}

function finalizeSheets(sheets, ctx, unplaced) {
  for (const [i, s] of sheets.entries()) {
    const u = usableOf(s.format, ctx.trim);
    const usableArea = Math.max(0, u.w) * Math.max(0, u.h);
    s.wastePct = usableArea > 0
      ? Math.min(100, Math.max(0, Math.round(100 * (1 - s.usedArea / usableArea) * 100) / 100))
      : 100;
    s.sheetNo = i + 1;
    delete s._world;
    delete s._placed;
    delete s._anchors;
    delete s._version;
  }
  return { sheets, unplaced };
}

/** px,py — позиция bbox-min РАЗДУТОГО полигона в usable; в выход — оригинал (+dx,dy). */
function commitPlacement(sheet, prep, orient, px, py, ctx) {
  const world = orient.inflated.map(([x, y]) => [x + px, y + py]);
  sheet._world.push(world);
  sheet._placed.push({ world, bbox: bboxOf(world), verts: contactVertsOf(world), interior: polygonInteriorPoint(world) });
  sheet._version = (sheet._version || 0) + 1;
  sheet.placements.push({
    instanceId: prep.inst.instanceId,
    part_id: prep.inst.part_id,
    x: r3(px + orient.dx),
    y: r3(py + orient.dy),
    w: r3(orient.ow),
    h: r3(orient.oh),
    rot: orient.rot,
  });
  sheet.usedArea = r3(sheet.usedArea + (prep.polyArea ?? prep.area));
  if (sheet._anchors) addAnchors(sheet, world);
  return world;
}

const translate = (poly, px, py) => poly.map(([x, y]) => [x + px, y + py]);
const fitsUsable = (o, u) => o.iw <= u.w + EPS && o.ih <= u.h + EPS;
const inBounds = (px, py, o, u) => px >= -EPS && py >= -EPS && px + o.iw <= u.w + EPS && py + o.ih <= u.h + EPS;
const candBBox = (px, py, o) => ({ x0: px, y0: py, x1: px + o.iw, y1: py + o.ih });

function orientInterior(o) {
  if (!('_ipoint' in o)) o._ipoint = polygonInteriorPoint(o.inflated);
  return o._ipoint;
}

/** bbox-префильтр по сохранённым bbox размещённых: мир строится только для соседей, коллизия — с подсказками. */
function collidesAt(o, px, py, sheet) {
  const wbb = candBBox(px, py, o);
  let world = null;
  let wi = null;
  for (const p of sheet._placed) {
    const bb = p.bbox;
    if (!(wbb.x0 < bb.x1 - EPS && wbb.x1 > bb.x0 + EPS && wbb.y0 < bb.y1 - EPS && wbb.y1 > bb.y0 + EPS)) continue;
    if (!world) {
      world = translate(o.inflated, px, py);
      const ip = orientInterior(o);
      wi = ip ? [ip[0] + px, ip[1] + py] : null;
    }
    if (polygonsOverlap(world, p.world, { bboxA: wbb, bboxB: bb, interiorA: wi, interiorB: p.interior })) return true;
  }
  return false;
}
const keyOf = (px, py, axis) => (axis === 'y' ? [px, py] : [py, px]);
const keyLess = (a, b) => a[0] < b[0] - EPS || (Math.abs(a[0] - b[0]) <= EPS && a[1] < b[1] - EPS);
const CAND_CAP = 8000;

function sortCandidates(cands, axis) {
  cands.sort((a, b) => {
    const ka = keyOf(a[0], a[1], axis); const kb = keyOf(b[0], b[1], axis);
    return (ka[0] - kb[0]) || (ka[1] - kb[1]);
  });
  return cands.slice(0, CAND_CAP);
}

const axesFor = (params) => (params?.packAxis === 'x' ? ['x'] : params?.packAxis === 'y' ? ['y'] : ['x', 'y']);
const byAreaDesc = (preps) => preps
  .map((p, i) => ({ p, i }))
  .sort((a, b) => (b.p.area - a.p.area) || (a.i - b.i))
  .map((x) => x.p);

// --- BLF ----------------------------------------------------------------------

function blfCandidates(sheet, orient) {
  const map = new Map();
  const add = (x, y) => { const k = `${r3(x)},${r3(y)}`; if (!map.has(k)) map.set(k, [x, y]); };
  add(0, 0);
  const mover = moverContact(orient);
  for (const placed of sheet._placed) {
    const wb = placed.bbox;
    for (const [ax, ay] of placed.verts) { // экстремумы/reflex placed — кандидаты по задаче
      for (const [vx, vy] of mover) add(ax - vx, ay - vy); // контакт вершин
      add(ax, 0); add(0, ay); // проекции экстремумов на стены
    }
    add(wb.x1, 0); add(0, wb.y1); add(wb.x1, wb.y1); add(wb.x0, wb.y1); add(wb.x1, wb.y0);
  }
  return [...map.values()];
}

function findBLF(sheet, prep, ctx, axis) {
  let best = null;
  for (const o of prep.orients) {
    if (!fitsUsable(o, ctx.usable)) continue;
    const cands = sortCandidates(blfCandidates(sheet, o), axis);
    for (const [px, py] of cands) {
      if (!inBounds(px, py, o, ctx.usable)) continue;
      if (collidesAt(o, px, py, sheet)) continue;
      const key = keyOf(px, py, axis);
      if (!best || keyLess(key, best.key)) best = { key, orient: o, px, py };
      break; // кандидаты по score: первый легальный — лучший для этого поворота
    }
  }
  return best;
}

function packBLF(group, ctx, order, axis) {
  const failedMemo = new Set();
  const sheets = [];
  const unplaced = [];
  for (const prep of order) {
    if (!prep.orients.length) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: GRAIN_REASON });
      continue;
    }
    let done = false;
    for (let si = 0; si < sheets.length; si++) {
      const sheet = sheets[si];
      if (sheet.usedArea + (prep.polyArea ?? prep.area) > ctx.usable.w * ctx.usable.h + EPS) continue; // площадь листа исчерпана
      const memoKey = `${si}:${sheet._version || 0}:${prep.idx}`;
      if (failedMemo.has(memoKey)) continue; // та же деталь на неизменённом листе уже не влезла
      const found = findBLF(sheet, prep, ctx, axis); // листы — строго по порядку (оригинал)
      if (found) { commitPlacement(sheet, prep, found.orient, found.px, found.py, ctx); done = true; break; }
      failedMemo.add(memoKey);
    }
    if (done) continue;
    if (!prep.orients.some((o) => fitsUsable(o, ctx.usable))) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: oversizeReason(prep, ctx) });
      continue;
    }
    const sheet = makeSheet(group, ctx);
    sheets.push(sheet);
    const found = findBLF(sheet, prep, ctx, axis);
    commitPlacement(sheet, prep, found.orient, found.px, found.py, ctx);
  }
  return finalizeSheets(sheets, ctx, unplaced);
}

// --- Extreme points -------------------------------------------------------------

function addAnchors(sheet, world) {
  const bb = bboxOf(world);
  sheet._anchors = sheet._anchors.filter((a) => !(a.x > bb.x0 + EPS && a.x < bb.x1 - EPS && a.y > bb.y0 + EPS && a.y < bb.y1 - EPS));
  const flags = reflexFlags(world);
  const seen = new Set(sheet._anchors.map((a) => `${r3(a.x)},${r3(a.y)}`));
  world.forEach(([x, y], i) => {
    const extreme = Math.abs(x - bb.x0) <= 1e-6 || Math.abs(x - bb.x1) <= 1e-6
      || Math.abs(y - bb.y0) <= 1e-6 || Math.abs(y - bb.y1) <= 1e-6;
    if (!extreme && !flags[i]) return;
    const k = `${r3(x)},${r3(y)}`;
    if (seen.has(k)) return;
    seen.add(k);
    sheet._anchors.push({ x, y, reflex: flags[i] });
  });
}

function findExtreme(sheet, prep, ctx, axis) {
  let best = null;
  for (const o of prep.orients) {
    if (!fitsUsable(o, ctx.usable)) continue;
    const map = new Map();
    const add = (x, y) => { const k = `${r3(x)},${r3(y)}`; if (!map.has(k)) map.set(k, [x, y]); };
    add(0, 0);
    for (const [vx, vy, vReflex] of moverContact(o)) {
      for (const a of sheet._anchors) {
        if (a.reflex && vReflex) continue; // reflex-якорь не держит reflex-угол
        add(a.x - vx, a.y - vy);
      }
    }
    const cands = sortCandidates([...map.values()], axis);
    for (const [px, py] of cands) {
      if (!inBounds(px, py, o, ctx.usable)) continue;
      if (collidesAt(o, px, py, sheet)) continue;
      const key = keyOf(px, py, axis);
      if (!best || keyLess(key, best.key)) best = { key, orient: o, px, py };
      break;
    }
  }
  return best;
}

function packExtreme(group, ctx, order, axis) {
  const failedMemo = new Set();
  const sheets = [];
  const unplaced = [];
  for (const prep of order) {
    if (!prep.orients.length) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: GRAIN_REASON });
      continue;
    }
    let done = false;
    for (let si = 0; si < sheets.length; si++) {
      const sheet = sheets[si];
      if (sheet.usedArea + (prep.polyArea ?? prep.area) > ctx.usable.w * ctx.usable.h + EPS) continue; // площадь листа исчерпана
      const memoKey = `${si}:${sheet._version || 0}:${prep.idx}`;
      if (failedMemo.has(memoKey)) continue; // та же деталь на неизменённом листе уже не влезла
      const found = findExtreme(sheet, prep, ctx, axis);
      if (found) { commitPlacement(sheet, prep, found.orient, found.px, found.py, ctx); done = true; break; }
      failedMemo.add(memoKey);
    }
    if (done) continue;
    if (!prep.orients.some((o) => fitsUsable(o, ctx.usable))) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: oversizeReason(prep, ctx) });
      continue;
    }
    const sheet = makeSheet(group, ctx);
    sheets.push(sheet);
    const found = findExtreme(sheet, prep, ctx, axis);
    commitPlacement(sheet, prep, found.orient, found.px, found.py, ctx);
  }
  return finalizeSheets(sheets, ctx, unplaced);
}

// --- Guillotine (2-stage полосы оригинала) -------------------------------------

function packGuillotine(group, ctx, dirX) {
  const { w: Uw, h: Uh } = ctx.usable;
  const span = dirX ? Uw : Uh;
  const stackLim = dirX ? Uh : Uw;
  const alongOf = (o) => (dirX ? o.iw : o.ih);
  const acrossOf = (o) => (dirX ? o.ih : o.iw);
  const choicesOf = (prep) => {
    const nat = prep.orients.find((o) => o.rot % 180 === 0);
    const rot = prep.orients.find((o) => o.rot % 180 !== 0);
    return [nat, rot].filter(Boolean);
  };
  const sorted = ctx.preps
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const ca = choicesOf(a.p)[0]; const cb = choicesOf(b.p)[0];
      return ((cb ? acrossOf(cb) : 0) - (ca ? acrossOf(ca) : 0)) || (b.p.area - a.p.area) || (a.i - b.i);
    })
    .map((x) => x.p);

  const sheets = [];
  const unplaced = [];
  const strips = []; // {sheet, base, limit, fill} в (along, across) СК раздутых
  let stripBase = 0;

  const openSheet = () => { const s = makeSheet(group, ctx); sheets.push(s); return s; };
  const tryOpen = (choices, base) => {
    for (const o of choices) {
      if (alongOf(o) <= span + EPS && base + acrossOf(o) <= stackLim + EPS) return o;
    }
    return null;
  };

  for (const prep of sorted) {
    if (!prep.orients.length) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: GRAIN_REASON });
      continue;
    }
    const choices = choicesOf(prep);
    if (!choices.some((o) => fitsUsable(o, ctx.usable))) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: oversizeReason(prep, ctx) });
      continue;
    }
    let best = null;
    strips.forEach((st, si) => {
      for (const o of choices) {
        if (acrossOf(o) > st.limit + EPS) continue;
        if (st.fill + alongOf(o) > span + EPS) continue;
        const leftover = span - (st.fill + alongOf(o));
        if (!best || leftover < best.leftover - EPS) best = { leftover, si, orient: o, alongPos: st.fill };
        break; // первый влезающий поворот этой полосы (natural раньше rotated)
      }
    });
    if (!best) {
      if (!sheets.length) openSheet();
      let opened = tryOpen(choices, stripBase);
      if (!opened) {
        openSheet();
        stripBase = 0;
        opened = tryOpen(choices, 0);
      }
      const st = { sheet: sheets[sheets.length - 1], base: stripBase, limit: acrossOf(opened), fill: 0 };
      strips.push(st);
      stripBase += acrossOf(opened);
      best = { leftover: span - alongOf(opened), si: strips.length - 1, orient: opened, alongPos: 0 };
    }
    const st = strips[best.si];
    st.fill = best.alongPos + alongOf(best.orient);
    const px = dirX ? best.alongPos : st.base;
    const py = dirX ? st.base : best.alongPos;
    commitPlacement(st.sheet, prep, best.orient, px, py, ctx);
  }
  return finalizeSheets(sheets, ctx, unplaced);
}

// --- Linear (shelf-полки оригинала) ----------------------------------------------

function packLinear(group, ctx, dirX) {
  const span = dirX ? ctx.usable.w : ctx.usable.h;
  const stackLim = dirX ? ctx.usable.h : ctx.usable.w;
  const alongOf = (o) => (dirX ? o.iw : o.ih);
  const acrossOf = (o) => (dirX ? o.ih : o.iw);
  const choiceOf = (prep) => prep.orients.find((o) => o.rot === 0) || prep.orients[0];
  const sorted = ctx.preps
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (acrossOf(choiceOf(b.p) || { iw: 0, ih: 0 }) - acrossOf(choiceOf(a.p) || { iw: 0, ih: 0 })) || (a.i - b.i))
    .map((x) => x.p);

  const sheets = [];
  const unplaced = [];
  let rows = []; // {base, height, fill} текущего листа
  let sheet = null;
  for (const prep of sorted) {
    if (!prep.orients.length) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: GRAIN_REASON });
      continue;
    }
    const orient = [choiceOf(prep), ...prep.orients].find((o) => o && fitsUsable(o, ctx.usable));
    if (!orient) {
      unplaced.push({ instanceId: prep.inst.instanceId, part_id: prep.inst.part_id, reason: oversizeReason(prep, ctx) });
      continue;
    }
    const along = alongOf(orient);
    const across = acrossOf(orient);
    let target = rows.findIndex((r) => r.fill + along <= span + EPS && across <= r.height + EPS);
    if (target < 0) {
      let base = rows.length ? rows[rows.length - 1].base + rows[rows.length - 1].height : 0;
      if (!sheet || base + across > stackLim + EPS) {
        sheet = makeSheet(group, ctx);
        sheets.push(sheet);
        rows = [];
        base = 0;
      }
      rows.push({ base, height: across, fill: 0 });
      target = rows.length - 1;
    }
    const row = rows[target];
    const px = dirX ? row.fill : row.base;
    const py = dirX ? row.base : row.fill;
    row.fill += along;
    commitPlacement(sheet, prep, orient, px, py, ctx);
  }
  return finalizeSheets(sheets, ctx, unplaced);
}

// --- Sparrow-lite (локальный поиск в стиле sparrow; НЕ jagua-rs) ------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Score раскроя: [неразмещённые, листы, суммарный отход мм²] (лексикографически). */
export function scoreResult(result, trimMm = 0) {
  let waste = 0;
  for (const s of result?.sheets || []) {
    const u = usableOf(s.format, Number(s.offset?.x ?? trimMm) || 0);
    waste += Math.max(0, u.w) * Math.max(0, u.h) - (Number(s.usedArea) || 0);
  }
  return { unplaced: (result?.unplaced || []).length, sheets: (result?.sheets || []).length, waste: Math.round(waste) };
}

const scoreLess = (a, b) => a.unplaced !== b.unplaced ? a.unplaced < b.unplaced
  : a.sheets !== b.sheets ? a.sheets < b.sheets : a.waste < b.waste;
const scoreLet = (a, b) => !scoreLess(b, a);

function solveSparrowLite(group, ctx) {
  const axis = group.params?.packAxis === 'y' ? 'y' : 'x';
  const canonical = byAreaDesc(ctx.preps);
  let best = packBLF(group, ctx, canonical, axis);
  let bestScore = scoreResult(best, ctx.trim);
  const n = canonical.length;
  if (n < 2) return best;
  // Нижняя граница листов по площади: достигнута — дальше улучшать нечего.
  const usableArea = Math.max(1, ctx.usable.w * ctx.usable.h);
  const minSheets = Math.ceil(ctx.preps.reduce((s, p) => s + (p.polyArea ?? p.area), 0) / usableArea);
  if (bestScore.unplaced === 0 && bestScore.sheets <= minSheets) return best;
  const seed = (Number(group.params?.seed) >>> 0) || 1234567;
  const rng = mulberry32(seed);
  const budget = Math.max(3, Math.min(90, Math.round(500 / n))); // итерации, не время; пол — чтобы большая группа не висела минутами
  let curOrder = [...canonical];
  let curScore = bestScore;
  for (let iter = 0; iter < budget; iter++) {
    const neighbor = [...curOrder];
    const i = Math.floor(rng() * n);
    let j = Math.floor(rng() * n);
    if (rng() < 0.5) { // swap
      if (j === i) j = (j + 1) % n;
      [neighbor[i], neighbor[j]] = [neighbor[j], neighbor[i]];
    } else { // move
      const [moved] = neighbor.splice(i, 1);
      neighbor.splice(j, 0, moved);
    }
    const res = packBLF(group, ctx, neighbor, axis);
    const sc = scoreResult(res, ctx.trim);
    if (scoreLet(sc, curScore)) { curOrder = neighbor; curScore = sc; }
    if (scoreLess(sc, bestScore)) {
      best = res; bestScore = sc;
      if (bestScore.unplaced === 0 && bestScore.sheets <= minSheets) break;
    }
  }
  return best;
}

// --- публичный интерфейс ----------------------------------------------------------

function withFormat(group, run) {
  const ctx = prepareGroup(group);
  if (!ctx.format) return { sheets: [], unplaced: noFormatUnplaced(ctx) };
  return run(ctx);
}

function bestOfAxes(group, run) {
  return withFormat(group, (ctx) => {
    let best = null;
    let bestScore = null;
    for (const axis of axesFor(group.params)) {
      const res = run(ctx, axis);
      const sc = scoreResult(res, ctx.trim);
      if (!best || scoreLess(sc, bestScore)) { best = res; bestScore = sc; }
    }
    return best;
  });
}

const solveBLF = (group) => bestOfAxes(group, (ctx, axis) => packBLF(group, ctx, byAreaDesc(ctx.preps), axis));
const solveExtreme = (group) => bestOfAxes(group, (ctx, axis) => packExtreme(group, ctx, byAreaDesc(ctx.preps), axis));
const solveGuillotine = (group) => bestOfAxes(group, (ctx, axis) => packGuillotine(group, ctx, axis === 'y' ? false : true));
const solveLinear = (group) => bestOfAxes(group, (ctx, axis) => packLinear(group, ctx, axis === 'y' ? false : true));

/** Стратегии браузера по id (id совпадают с params.strategies групп). */
export const BROWSER_STRATEGIES = {
  blf: solveBLF,
  extreme: solveExtreme,
  guillotine: solveGuillotine,
  linear: solveLinear,
  sparrow: (group) => withFormat(group, (ctx) => solveSparrowLite(group, ctx)),
};
export const BROWSER_STRATEGY_IDS = Object.keys(BROWSER_STRATEGIES);

/** Одна группа одной стратегией: {sheets, unplaced}. Неизвестный id — maxrects-фолбэк. */
export function solveGroupWithStrategy(group, id) {
  if (id === 'maxrects') return solveNesting([group]);
  const fn = BROWSER_STRATEGIES[id];
  return fn ? fn(group) : solveNesting([group]);
}

/**
 * Гонка стратегий одной группы (race.py): выбранные стратегии по очереди,
 * побеждает (unplaced asc, листы asc, отход asc). Пустой/неизвестный выбор —
 * внутренний фолбэк maxrects (не в UI-списке).
 */
export function raceGroupStrategies(group, ids) {
  const list = [...new Set((ids || []).filter((id) => id === 'maxrects' || BROWSER_STRATEGIES[id]))];
  const finalIds = list.length ? list : ['maxrects'];
  let best = null;
  for (const id of finalIds) {
    const res = solveGroupWithStrategy(group, id);
    const score = scoreResult(res, Number(group.params?.trimMm) || 0);
    if (!best || scoreLess(score, best.score)) best = { ...res, strategy: id, score };
  }
  return best;
}
