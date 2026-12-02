// Геометрическое ядро 2D-редактора: булевы операции, скругление, смещение.
//
// Работает с «примитивами» — как и остальной скетчер:
//   line  {type:'line', a:{x,y}, b:{x,y}}
//   arc   {type:'arc',  c:{x,y}, r, a1, a2, dir}   dir=true — против часовой
//   circle {type:'circle', c:{x,y}, r}
//
// Дуги перед булевой раскладываются в многоугольник (шаг по дуге — с допуском),
// результат polygon-clipping сохраняет исходные вершины, поэтому дуги
// восстанавливаются обратно функцией fitArcs.

import polygonClipping from 'polygon-clipping';
import { fitArcs } from '../geom/curves.js';
import { offsetChainPrims, filletCornerSeg } from './smlib2d.js';

const TAU = 2 * Math.PI;
const EPS = 1e-9;

/** Длина дуги в радианах (по направлению). */
export function arcSweep(p) {
  let d = p.a2 - p.a1;
  if (p.dir) { while (d < 0) d += TAU; }
  else { while (d > 0) d -= TAU; }
  return d;
}

/** Точка на дуге под углом a. */
export function arcPointAt(p, a) {
  return { x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) };
}

/**
 * Знаковая дуга между углами в заданном направлении: (-2π, 2π).
 * Углы в модели нормализованы так, что дуга всегда идёт от a1 к a2
 * в сторону dir (иначе переход через ±π ломает дугу).
 */
export function sweepBetween(a1, a2, dir) {
  const d = ((a2 - a1) % TAU + TAU) % TAU;
  return dir ? d : d - TAU;
}

/** Привести дугу к нормализованному виду (a2 = a1 + sweep). */
export function normArc(c, r, a1, a2, dir) {
  const sw = sweepBetween(a1, a2, dir);
  return { type: 'arc', c: { ...c }, r, a1, a2: a1 + sw, dir };
}

/** Начало и конец примитива (для окружности — null). */
export function primEnds(p) {
  if (p.type === 'line') return { a: p.a, b: p.b };
  if (p.type === 'arc') return { a: arcPointAt(p, p.a1), b: arcPointAt(p, p.a2) };
  return null;
}

/**
 * Цепочка примитивов → точки (без повторов на стыках).
 * Дуги дискретизируются с допуском tol мм по стрелке прогиба.
 */
export function primsToPoints(prims, tol = 0.05) {
  const out = [];
  const push = p => {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-7) return;
    out.push({ x: p.x, y: p.y });
  };
  for (const p of prims || []) {
    if (p.type === 'line') { push(p.a); push(p.b); }
    else if (p.type === 'arc') {
      const sw = arcSweep(p);
      // шаг по углу из допуска по стрелке: s = r(1−cos(Δ/2)) ≤ tol
      const r = Math.max(p.r, 1e-6);
      const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / r)));
      const steps = Math.max(2, Math.ceil(Math.abs(sw) / (step || 1e-6)));
      for (let i = 0; i <= steps; i++) push(arcPointAt(p, p.a1 + sw * i / steps));
    }
  }
  return out;
}

/** Знаковая площадь кольца из примитивов (½∮(x dy − y dx)). */
export function primsArea(prims) {
  const pts = primsToPoints(prims, 0.02);
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * Пересекаются ли два контура (по площади пересечения).
 * Используется, чтобы отличить вырез внутри детали от частичного выреза в торце.
 */
export function primsIntersect(aPrims, bPrims, minArea = 1e-6) {
  const r = booleanPrims(aPrims, bPrims, 'intersection');
  if (!r || !r.loops.length) return false;
  return r.loops.some(l => Math.abs(primsArea(l.prims)) > minArea);
}

/** Точки → примитивы: прямые и дуги (fitArcs). */
export function pointsToPrims(pts, closed = true, tol = 0.12) {
  const prims = fitArcs(pts, closed, tol);
  // дуги огромного радиуса — это прямые (числительный шум при раскладке)
  return prims.filter(p => p.type !== 'arc' || (isFinite(p.r) && p.r < 1e5));
}

/** Кольцо многоугольника в формате polygon-clipping: [[x,y],…]. */
function toRing(pts) {
  const ring = pts.map(p => [p.x, p.y]);
  if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
    ring.push([ring[0][0], ring[0][1]]);
  }
  return ring;
}

/** Кольцо из polygon-clipping → точки. */
function fromRing(ring) {
  const pts = ring.map(p => ({ x: p[0], y: p[1] }));
  if (pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-7) pts.pop();
  }
  return pts;
}

/**
 * Восстановление кривых по исходным примитивам.
 *
 * polygon-clipping возвращает только исходные вершины и точки пересечения,
 * поэтому прямые углы и дуги надо вернуть самим: ребро результата, лежащее
 * на исходной дуге, становится дугой, остальные — прямыми. Так сохраняются
 * и скругления, и прямые углы (в отличие от общего подбора дуг по точкам).
 *
 * Ряд соседних рёбер на одной дуге склеивается в одну дугу — иначе дуга,
 * разбитая при дискретизации, вернулась бы сотней мелких дуг.
 */
export function restoreCurves(pts, sources, eps = 0.12) {
  const arcs = [];
  for (const s of sources || []) {
    if (s.type === 'arc') arcs.push(s);
    else if (s.type === 'circle') arcs.push({ type: 'circle', c: s.c, r: s.r });
  }
  const n = pts.length;
  // 1. для каждого ребра — исходная дуга (или null)
  const hit = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    for (const s of arcs) {
      const c = s.c, r = s.r;
      if (Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - r) > eps) continue;
      if (Math.abs(Math.hypot(q.x - c.x, q.y - c.y) - r) > eps) continue;
      const ap = Math.atan2(p.y - c.y, p.x - c.x);
      const aq = Math.atan2(q.y - c.y, q.x - c.x);
      if (s.type === 'circle') {
        hit[i] = { src: s, c, r, ap, aq, dir: true, sw: 0, circle: true };
        break;
      }
      const span = Math.abs(arcSweep(s));
      const t = ang => {
        let d = s.dir ? (ang - s.a1) : (s.a1 - ang);
        d = ((d % TAU) + TAU) % TAU;
        return d;
      };
      const tp = t(ap), tq = t(aq);
      if (tp > span + eps || tq > span + eps) continue;   // ребро вне исходной дуги
      const forward = tp <= tq;
      const dir = forward ? s.dir : !s.dir;
      const sw = forward ? (tq - tp) : -(tp - tq);
      hit[i] = { src: s, c, r, ap, aq, dir, sw };
      break;
    }
  }
  // 2. склейка соседних рёбер одной дуги + выдача результата
  const out = [];
  let i = 0;
  while (i < n) {
    const h = hit[i];
    if (!h) {
      const p = pts[i], q = pts[(i + 1) % n];
      out.push({ type: 'line', a: { ...p }, b: { ...q } });
      i++;
      continue;
    }
    if (h.circle) { out.push({ type: 'circle', c: { ...h.c }, r: h.r }); i++; continue; }
    // собираем непрерывный ряд рёбер той же дуги
    let j = i, sw = h.sw;
    while (j + 1 < n && hit[j + 1] && hit[j + 1].src === h.src && !hit[j + 1].circle) {
      j++;
      sw += hit[j].sw;
    }
    if (Math.abs(sw) < 1e-9) {
      const p = pts[i], q = pts[(i + 1) % n];
      out.push({ type: 'line', a: { ...p }, b: { ...q } });
    } else {
      out.push(normArc(h.c, h.r, h.ap, h.ap + sw, h.dir));
    }
    i = j + 1;
  }
  return out;
}

/**
 * Булева операция над двумя замкнутыми контурами.
 * @param {Array} aPrims примитивы первого контура
 * @param {Array} bPrims примитивы второго контура
 * @param {'union'|'difference'|'intersection'} op
 * @returns {{loops: Array<{prims: Array, hole: boolean}>}|null}
 */
export function booleanPrims(aPrims, bPrims, op) {
  const pa = primsToPoints(aPrims);
  const pb = primsToPoints(bPrims);
  if (pa.length < 3 || pb.length < 3) return null;
  const fn = polygonClipping[op];
  if (!fn) return null;
  let res;
  try {
    res = fn([toRing(pa)], [toRing(pb)]);
  } catch (e) {
    return null;
  }
  if (!res || !res.length) return { loops: [] };
  const sources = (aPrims || []).concat(bPrims || []);
  const loops = [];
  for (const poly of res) {
    poly.forEach((ring, ri) => {
      const pts = fromRing(ring);
      if (pts.length < 3) return;
      const prims = restoreCurves(pts, sources);
      if (prims.length) loops.push({ prims, hole: ri > 0 });
    });
  }
  return { loops };
}

/* ============================ скругление ============================ */

function lineLineIntersect(p1, d1, p2, d2) {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
}

/** Пересечение двух окружностей: 0, 1 или 2 точки. */
function circleCircle(c1, r1, c2, r2) {
  const dx = c2.x - c1.x, dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - a * a;
  const h = h2 > 0 ? Math.sqrt(h2) : 0;
  const mx = c1.x + a * dx / d, my = c1.y + a * dy / d;
  const ox = -dy * h / d, oy = dx * h / d;
  const out = [{ x: mx + ox, y: my + oy }];
  if (h > 1e-9) out.push({ x: mx - ox, y: my - oy });
  return out;
}

/** Пересечение прямой (точка a + единичное направление d) и окружности. */
function lineCircleIntersect(a, d, c, r) {
  const fx = a.x - c.x, fy = a.y - c.y;
  const b = 2 * (fx * d.x + fy * d.y);
  const cc = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * cc;
  if (disc < 0) return [];
  const sq = Math.sqrt(disc);
  const out = [];
  for (const t of [(-b - sq) / 2, (-b + sq) / 2]) {
    if (t >= -1e-9) out.push({ x: a.x + d.x * t, y: a.y + d.y * t });
  }
  return out;
}

/**
 * Множество центров окружности радиуса r, касательной к примитиву:
 *  - для прямой — две прямые, параллельные исходной, на расстоянии r;
 *  - для дуги/окружности — окружности с центром в C радиуса R+r (внешнее
 *    касание) и |R−r| (внутреннее).
 */
function tangencyLoci(p, r) {
  if (p.type === 'line') {
    const d = norm(p.b.x - p.a.x, p.b.y - p.a.y);
    if (!d.x && !d.y) return [];
    const n = { x: -d.y, y: d.x };
    return [
      { type: 'line', a: { x: p.a.x + n.x * r, y: p.a.y + n.y * r }, d },
      { type: 'line', a: { x: p.a.x - n.x * r, y: p.a.y - n.y * r }, d }
    ];
  }
  if (p.type === 'arc' || p.type === 'circle') {
    const out = [{ type: 'circle', c: p.c, r: p.r + r, mode: 'ext' }];
    const inner = Math.abs(p.r - r);
    if (inner > 1e-9) out.push({ type: 'circle', c: p.c, r: inner, mode: p.r > r ? 'int' : 'wrap' });
    return out;
  }
  return [];
}

/** Пересечения двух «множеств центров» (прямая/прямая, прямая/окружность, окружность/окружность). */
function intersectLoci(la, lb) {
  if (la.type === 'line' && lb.type === 'line') {
    const p = lineLineIntersect(la.a, la.d, lb.a, lb.d);
    return p ? [p] : [];
  }
  if (la.type === 'line' && lb.type === 'circle') return lineCircleIntersect(la.a, la.d, lb.c, lb.r);
  if (la.type === 'circle' && lb.type === 'line') return lineCircleIntersect(lb.a, lb.d, la.c, la.r);
  return circleCircle(la.c, la.r, lb.c, lb.r);
}

/** Расстояние от точки до примитива (0 — точка на примитиве). */
export function distToPrim(pt, p) {
  if (p.type === 'line') {
    const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) return Math.hypot(pt.x - p.a.x, pt.y - p.a.y);
    let t = ((pt.x - p.a.x) * dx + (pt.y - p.a.y) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(pt.x - (p.a.x + t * dx), pt.y - (p.a.y + t * dy));
  }
  if (p.type === 'arc' || p.type === 'circle') {
    const dr = Math.abs(Math.hypot(pt.x - p.c.x, pt.y - p.c.y) - p.r);
    if (p.type === 'circle') return dr;
    const a = Math.atan2(pt.y - p.c.y, pt.x - p.c.x);
    const sw = sweepBetween(p.a1, p.a2, p.dir);
    let rel = p.dir ? a - p.a1 : p.a1 - a;
    rel = ((rel % TAU) + TAU) % TAU;
    const span = Math.abs(sw);
    if (rel <= span + 1e-9 || (span > TAU - 1e-6 && rel >= span - TAU + 1e-9)) return dr;
    // вне дуги — расстояние до ближайшего конца
    const e1 = arcPointAt(p, p.a1), e2 = arcPointAt(p, p.a2);
    return Math.min(Math.hypot(pt.x - e1.x, pt.y - e1.y), Math.hypot(pt.x - e2.x, pt.y - e2.y));
  }
  return Infinity;
}

/**
 * Тангенциальное сопряжение двух элементов ЛЮБОГО типа (прямая, дуга,
 * окружность) — «сопряжение двух элементов» БАЗИС §9.2.13 в общем виде.
 * Ищется окружность радиуса r, касательная к обоим элементам; точки касания
 * лежат на самих элементах (если касание попало на продолжение — элемент
 * продлевается, об этом сообщает extA/extB).
 *
 * @param {object} pa примитив {type:'line'|'arc'|'circle', …}
 * @param {object} pb второй примитив
 * @param {number} radius радиус сопряжения
 * @param {object} [opts]
 * @param {'in'|'out'} [opts.side] сторона сопряжения: «внутрь» — дуга короче
 *   полуокружности (|развёртка| ≤ π), «наружу» — длинная дуга.
 * @returns {object|null} {c, r, t1, t2, dir, sweep, extA, extB, trimA, trimB}
 */
export function filletBetweenPrims(pa, pb, radius, opts = {}) {
  if (!pa || !pb || !(radius > 0)) return null;
  const lociA = tangencyLoci(pa, radius);
  const lociB = tangencyLoci(pb, radius);
  if (!lociA.length || !lociB.length) return null;
  const cands = [];
  for (const la of lociA) {
    for (const lb of lociB) {
      for (const O of intersectLoci(la, lb)) {
        const f = buildFillet(pa, pb, O, radius, la, lb);
        if (f) cands.push(f);
      }
    }
  }
  if (!cands.length) return null;
  // берём вариант, где касание приходится на сами элементы, а дуга короче
  cands.sort((x, y) => x.score - y.score);
  /* Сторона сопряжения (БАЗИС §13.3.12): «внутрь» — короткая дуга
     (развёртка ≤ 180°), «наружу» — длинная (AutoCAD FILLET: «major arc»
     при сопряжении двух дуг/окружностей). */
  if (opts.side === 'out') return majorArc(cands[0]);
  return cands[0];
}

/**
 * Длинная дуга той же окружности: та же пара точек касания, обход другой
 * стороной — развёртка > 180° (AutoCAD FILLET, «major arc»).
 *
 * @param {object} f дуга-кандидат {a1, a2, dir, …}
 * @returns {object} дуга с развёрткой > 180° (или исходная, если вырождено)
 */
function majorArc(f) {
  const X = ((f.a2 - f.a1) % TAU + TAU) % TAU;   // развёртка против часовой
  const dir = X <= Math.PI ? false : true;
  const sw = dir ? X : X - TAU;
  if (Math.abs(sw) <= Math.PI + 1e-9) return f;   // вырожденный случай
  return { ...f, dir, a2: f.a1 + sw, sweep: sw };
}

/** Точка касания на элементе: для прямой — проекция, для дуги — по радиусу. */
function tangentPointOn(p, O, mode) {
  if (p.type === 'line') {
    const d = norm(p.b.x - p.a.x, p.b.y - p.a.y);
    return projectOnLine(O.x, O.y, p.a.x, p.a.y, d.x, d.y);
  }
  const dx = O.x - p.c.x, dy = O.y - p.c.y;
  const l = Math.hypot(dx, dy) || 1;
  const s = mode === 'wrap' ? -1 : 1;
  return { x: p.c.x + s * p.r * dx / l, y: p.c.y + s * p.r * dy / l };
}

/** Собрать сопряжение по найденному центру O. */
function buildFillet(pa, pb, O, radius, la, lb) {
  const t1 = tangentPointOn(pa, O, la.mode);
  const t2 = tangentPointOn(pb, O, lb.mode);
  if (!t1 || !t2) return null;
  const a1 = Math.atan2(t1.y - O.y, t1.x - O.x);
  const a2 = Math.atan2(t2.y - O.y, t2.x - O.x);
  let sw = ((a2 - a1 + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const dir = sw >= 0;
  if (dir && sw < 0) sw += TAU;
  if (!dir && sw > 0) sw -= TAU;
  if (Math.abs(sw) < 1e-9) return null;
  // насколько касание «лежит» на элементах (0 — на самом элементе)
  const offA = distToPrim(t1, pa), offB = distToPrim(t2, pb);
  const score = offA + offB + Math.abs(sw) * radius * 0.01;
  return {
    type: 'arc', c: { x: O.x, y: O.y }, r: radius, a1, a2: a1 + sw, dir,
    t1, t2, sweep: sw, offA, offB, score
  };
}


/** Проекция точки на прямую. */
function projectOnLine(px, py, ax, ay, dx, dy) {
  const t = ((px - ax) * dx + (py - ay) * dy);
  return { x: ax + dx * t, y: ay + dy * t };
}

function norm(x, y) {
  const l = Math.hypot(x, y);
  if (l < 1e-12) return { x: 0, y: 0 };
  return { x: x / l, y: y / l };
}

/**
 * Скругление угла между двумя примитивами (prev → corner → next).
 *
 * @param {object} opts
 * @param {'in'|'out'} [opts.side='in'] сторона сопряжения: внутрь угла или
 *   наружу (БАЗИС §13.3.12 — внутреннее/внешнее сопряжение). По умолчанию
 *   центр скругления лежит внутри поворота.
 * @returns {object|null} примитив-дуга {type:'arc', c, r, a1, a2, dir} + точки касания
 */
export function filletCorner(prev, next, radius, opts = {}) {
  if (!prev || !next || !(radius > 0)) return null;
  const ep = primEnds(prev), en = primEnds(next);
  if (!ep || !en) return null;
  const C = ep.b;
  if (Math.hypot(C.x - en.a.x, C.y - en.a.y) > 1e-6) return null;
  /* Сторона сопряжения (БАЗИС §13.3.12): «внутрь» — центр внутри угла, дуга
     срезает угол (развёртка ≤ 180°); «наружу» — центр СНАРУЖИ угла: дуга
     обрастает угол (развёртка 180° + угол поворота), элементы при этом
     продлеваются до точки касания (AutoCAD FILLET в режиме Extend).
     У SMLib параметра стороны нет — наружное сопряжение строим своим кодом. */
  const isOut = opts.side === 'out';
  // SMLib: точная дуга касания (носитель-метод); отказ — откат на свой код.
  const exact = isOut ? null : filletCornerSeg(prev, next, radius);
  if (exact) return exact;

  // направления движения по пути
  const inDir = prev.type === 'line'
    ? norm(C.x - prev.a.x, C.y - prev.a.y)
    : (arcSweep(prev) > 0 ? norm(-(C.y - prev.c.y), C.x - prev.c.x) : norm(C.y - prev.c.y, -(C.x - prev.c.x)));
  // ponytail: у следующей дуги касательная берётся в её НАЧАЛЕ (это и есть угол),
  // а не в конце — иначе скругление вяжет не тот угол.
  const outDir = next.type === 'line'
    ? norm(en.b.x - C.x, en.b.y - C.y)
    : (arcSweep(next) > 0
      ? norm(-(en.a.y - next.c.y), en.a.x - next.c.x)
      : norm(en.a.y - next.c.y, -(en.a.x - next.c.x)));
  if (!inDir.x && !inDir.y) return null;
  const turn = inDir.x * outDir.y - inDir.y * outDir.x;   // >0 — поворот влево
  if (Math.abs(turn) < 1e-9) return null;               // прямая — скруглять нечего
  /* Центр скругления: внутри поворота (сторона «внутрь») или снаружи
     (сторона «наружу» — знак меняется). */
  const side = (isOut ? -1 : 1) * (turn > 0 ? 1 : -1);

  // Ограничения на центр: для прямой — параллельная прямая на расстоянии r,
  // для дуги — окружность радиуса R∓r вокруг центра дуги.
  const cands = [];
  for (const s of [1, -1]) {
    const c1 = [], c2 = [];
    if (prev.type === 'line') {
      const n = { x: -inDir.y * side, y: inDir.x * side };
      c1.push({ kind: 'line', p: { x: prev.a.x + n.x * radius, y: prev.a.y + n.y * radius }, d: inDir });
    } else {
      const R = prev.r;
      for (const rr of [R - radius, R + radius]) {
        if (rr <= 1e-6) continue;
        c1.push({ kind: 'circle', c: prev.c, r: rr });
      }
    }
    if (next.type === 'line') {
      const n = { x: -outDir.y * side, y: outDir.x * side };
      c2.push({ kind: 'line', p: { x: C.x + n.x * radius, y: C.y + n.y * radius }, d: outDir });
    } else {
      const R = next.r;
      for (const rr of [R - radius, R + radius]) {
        if (rr <= 1e-6) continue;
        c2.push({ kind: 'circle', c: next.c, r: rr });
      }
    }
    for (const k1 of c1) for (const k2 of c2) {
      let pts = [];
      if (k1.kind === 'line' && k2.kind === 'line') {
        const p = lineLineIntersect(k1.p, k1.d, k2.p, k2.d);
        if (p) pts = [p];
      } else if (k1.kind === 'circle' && k2.kind === 'circle') {
        pts = circleCircle(k1.c, k1.r, k2.c, k2.r);
      } else {
        const line = k1.kind === 'line' ? k1 : k2;
        const circ = k1.kind === 'circle' ? k1 : k2;
        // прямая: p + t·d ; окружность: |p + t·d − c| = r
        const fx = line.p.x - circ.c.x, fy = line.p.y - circ.c.y;
        const a = line.d.x * line.d.x + line.d.y * line.d.y;
        const b = 2 * (fx * line.d.x + fy * line.d.y);
        const cc = fx * fx + fy * fy - circ.r * circ.r;
        const disc = b * b - 4 * a * cc;
        if (disc < -1e-9) continue;
        const sq = Math.sqrt(Math.max(0, disc));
        for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
          pts.push({ x: line.p.x + line.d.x * t, y: line.p.y + line.d.y * t });
        }
      }
      for (const p of pts) {
        // центр должен лежать в зоне поворота: проекция на вход и выход — в нужную сторону
        const tPrev = prev.type === 'line'
          ? (p.x - prev.a.x) * inDir.x + (p.y - prev.a.y) * inDir.y
          : null;
        const tNext = next.type === 'line'
          ? (p.x - C.x) * outDir.x + (p.y - C.y) * outDir.y
          : null;
        /* Касание: для «внутрь» оно обязано лежать на самих элементах; для
           «наружу» — ЗА вершиной, элемент до него продлевается. */
        if (tPrev != null && tPrev < -1e-6) continue;
        if (tNext != null && (isOut ? tNext > 1e-6 : tNext < -1e-6)) continue;
        cands.push(p);
      }
    }
  }
  if (!cands.length) return null;
  // берём ближайший к углу — самое маленькое скругление
  cands.sort((p, q) => Math.hypot(p.x - C.x, p.y - C.y) - Math.hypot(q.x - C.x, q.y - C.y));
  const O = cands[0];

  // точки касания
  let t1, t2;
  if (prev.type === 'line') {
    t1 = projectOnLine(O.x, O.y, prev.a.x, prev.a.y, inDir.x, inDir.y);
  } else {
    const u = norm(O.x - prev.c.x, O.y - prev.c.y);
    t1 = { x: prev.c.x + prev.r * u.x, y: prev.c.y + prev.r * u.y };
  }
  if (next.type === 'line') {
    t2 = projectOnLine(O.x, O.y, C.x, C.y, outDir.x, outDir.y);
  } else {
    const u = norm(O.x - next.c.x, O.y - next.c.y);
    t2 = { x: next.c.x + next.r * u.x, y: next.c.y + next.r * u.y };
  }
  const a1 = Math.atan2(t1.y - O.y, t1.x - O.x);
  const a2 = Math.atan2(t2.y - O.y, t2.x - O.x);
  /* Развёртка дуги — в направлении dir. «Внутрь»: короткая дуга, дуга идёт
     по ходу поворота (|sw| ≤ 180°). «Наружу»: длинная дуга, дуга обрастает
     угол и идёт против поворота (|sw| > 180°). */
  const X = ((a2 - a1) % TAU + TAU) % TAU;   // развёртка против часовой
  const dir = isOut ? !(turn > 0) : (turn > 0);
  const sw = dir ? X : X - TAU;
  if (Math.abs(sw) < 1e-9) return null;
  return {
    type: 'arc', c: { x: O.x, y: O.y }, r: radius, a1, a2: a1 + sw, dir,
    t1, t2, sweep: sw
  };
}

/* ============================ сопряжение двух элементов ============================ */

/**
 * Тангенциальное сопряжение двух отрезков (БАЗИС §9.2.13 «Сопряжение двух
 * элементов»): строится дуга радиуса r, касательная к обоим отрезкам;
 * отрезки при необходимости продлеваются до точек касания.
 *
 * @param {object} pa отрезок {type:'line', a, b}
 * @param {object} pb второй отрезок
 * @param {number} radius радиус сопряжения
 * @returns {object|null} {arc, t1, t2, corner, extA, extB}
 */
export function filletBetweenLines(pa, pb, radius) {
  if (!pa || !pb || pa.type !== 'line' || pb.type !== 'line' || !(radius > 0)) return null;
  const d1 = norm(pa.b.x - pa.a.x, pa.b.y - pa.a.y);
  const d2 = norm(pb.b.x - pb.a.x, pb.b.y - pb.a.y);
  if (!d1.x && !d1.y) return null;
  if (!d2.x && !d2.y) return null;
  const X = lineLineIntersect(pa.a, d1, pb.a, d2);
  if (!X) return null;                        // параллельны
  const turn = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(turn) < 1e-9) return null;     // сонаправлены — скруглять нечего
  const side = turn > 0 ? 1 : -1;             // сторона поворота
  const n1 = { x: -d1.y * side, y: d1.x * side };
  const n2 = { x: -d2.y * side, y: d2.x * side };
  const bx = n1.x + n2.x, by = n1.y + n2.y;
  const bl = Math.hypot(bx, by);
  if (bl < 1e-9) return null;
  const b = { x: bx / bl, y: by / bl };        // биссектриса угла (в сторону поворота)
  const proj = b.x * n1.x + b.y * n1.y;
  if (Math.abs(proj) < 1e-9) return null;
  const t = radius / proj;
  const O = { x: X.x + b.x * t, y: X.y + b.y * t };
  const t1 = projectOnLine(O.x, O.y, pa.a.x, pa.a.y, d1.x, d1.y);
  const t2 = projectOnLine(O.x, O.y, pb.a.x, pb.a.y, d2.x, d2.y);
  const a1 = Math.atan2(t1.y - O.y, t1.x - O.x);
  const a2 = Math.atan2(t2.y - O.y, t2.x - O.x);
  let sw = ((a2 - a1 + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const dir = turn > 0;
  if (dir && sw < 0) sw += TAU;
  if (!dir && sw > 0) sw -= TAU;
  if (Math.abs(sw) < 1e-9) return null;
  // нужно ли продлить отрезки до точек касания
  const along1 = (t1.x - pa.a.x) * d1.x + (t1.y - pa.a.y) * d1.y;
  const along2 = (t2.x - pb.a.x) * d2.x + (t2.y - pb.a.y) * d2.y;
  const len1 = Math.hypot(pa.b.x - pa.a.x, pa.b.y - pa.a.y);
  const len2 = Math.hypot(pb.b.x - pb.a.x, pb.b.y - pb.a.y);
  return {
    type: 'arc', c: { x: O.x, y: O.y }, r: radius, a1, a2: a1 + sw, dir,
    t1, t2, corner: X, sweep: sw,
    extA: along1 > len1 + 1e-6,     // первый отрезок нужно продлить
    extB: along2 > len2 + 1e-6,     // второй отрезок нужно продлить
    trimA: along1 < len1 - 1e-6,    // первый отрезок нужно укоротить
    trimB: along2 < len2 - 1e-6
  };
}

/* ============================ фаска ============================ */

/**
 * Фаска двух отрезков (Rhino CHAMFER; БАЗИС §9.2.13 «Фаска»): от угла —
 * точки пересечения носителей — откладываются dist1/dist2 вдоль каждого
 * отрезка; между ними — прямой сегмент фаски.
 *
 * @param {object} pa первый отрезок {type:'line', a, b}
 * @param {object} pb второй отрезок
 * @param {number} dist1 отступ по первому отрезку от угла
 * @param {number} [dist2] отступ по второму (по умолчанию = dist1)
 * @returns {object|null} { t1, t2, corner, extA, extB, trimA, trimB }
 */
export function chamferBetweenLines(pa, pb, dist1, dist2) {
  if (!pa || !pb || pa.type !== 'line' || pb.type !== 'line') return null;
  if (!(dist1 > 0)) return null;
  if (dist2 == null) dist2 = dist1;
  if (!(dist2 > 0)) return null;
  const X = lineLineIntersect(pa.a, { x: pa.b.x - pa.a.x, y: pa.b.y - pa.a.y },
    pb.a, { x: pb.b.x - pb.a.x, y: pb.b.y - pb.a.y });
  if (!X) return null;                        // параллельны — фаски нет
  /* Направление «от угла» для каждого отрезка: смежные рёбра контура
     разнонаправлены (голова-к-хвосту), поэтому ось считается от ДАЛЬНЕГО
     конца к точке угла — отступ всегда уходит в тело отрезка. */
  const away = (p) => {
    const da = Math.hypot(p.a.x - X.x, p.a.y - X.y);
    const db = Math.hypot(p.b.x - X.x, p.b.y - X.y);
    return db > da
      ? { d: norm(p.b.x - X.x, p.b.y - X.y), len: Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) }
      : { d: norm(p.a.x - X.x, p.a.y - X.y), len: Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) };
  };
  const A = away(pa), B = away(pb);
  const t1 = { x: X.x + A.d.x * dist1, y: X.y + A.d.y * dist1 };
  const t2 = { x: X.x + B.d.x * dist2, y: X.y + B.d.y * dist2 };
  return {
    t1, t2, corner: X,
    extA: dist1 > A.len + 1e-6,     // первый отрезок нужно продлить
    extB: dist2 > B.len + 1e-6,     // второй отрезок нужно продлить
    trimA: dist1 < A.len - 1e-6,    // первый отрезок нужно укоротить (угол срезается)
    trimB: dist2 < B.len - 1e-6
  };
}



/* ============================ смещение ============================ */

/**
 * Сдвиг примитивов на вектор (dx, dy) — режим «смещение по X/по Y»
 * (в БАЗИС такого режима нет: там эквидистанта строится только перпендикулярно,
 * а сдвиг по координате делается инструментом «Сдвиг» с полями Dx/Dy).
 */
export function translatePrims(prims, dx, dy) {
  if (!prims) return [];
  return prims.map(p => {
    if (p.type === 'line') return { ...p, a: { x: p.a.x + dx, y: p.a.y + dy }, b: { x: p.b.x + dx, y: p.b.y + dy } };
    if (p.type === 'arc' || p.type === 'circle') return { ...p, c: { x: p.c.x + dx, y: p.c.y + dy } };
    return p;
  });
}

/** Точки примитива (для проверки «внутри контура»). */
export function primPolyline(p, arcSteps = 24) {
  if (p.type === 'line') return [{ x: p.a.x, y: p.a.y }, { x: p.b.x, y: p.b.y }];
  if (p.type === 'circle') {
    const out = [];
    for (let i = 0; i <= arcSteps; i++) {
      const a = (i / arcSteps) * TAU;
      out.push({ x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) });
    }
    return out;
  }
  if (p.type === 'arc') {
    const out = [];
    const sweep = p.a2 - p.a1;
    for (let i = 0; i <= arcSteps; i++) {
      const a = p.a1 + sweep * (i / arcSteps);
      out.push({ x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) });
    }
    return out;
  }
  return [];
}

/**
 * Точка внутри замкнутого контура? (лучевой метод). Этим выбирается сторона
 * смещения: БАЗИС §12.4 — эквидистанта строится с той стороны, где курсор.
 */
export function pointInPrims(prims, p) {
  if (!prims || !prims.length || !p) return false;
  const poly = [];
  for (const pr of prims) poly.push(...primPolyline(pr));
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y, yj = poly[j].y;
    if ((yi > p.y) !== (yj > p.y)) {
      const x = (poly[j].x - poly[i].x) * (p.y - yi) / (yj - yi) + poly[i].x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

/**
 * Смещение замкнутого контура.
 * dist > 0 — влево от направления обхода.
 * corners: 'round' — скругление стыков, 'sharp' — до пересечения, 'chamfer' — фаска.
 *
 * Основной путь — плоская геометрия SMLib (@classcad/smlibwasm, чистый JS):
 * она ТОЧНО подрезает смещённые отрезки по точкам касания и даёт настоящие
 * дуги на стыках. Прежняя реализация остаётся откатом (SMLib не берёт
 * окружности и отказывается, когда нужны булевы операции).
 */
export function offsetLoop(prims, dist, corners = 'round') {
  if (!prims || prims.length < 2 || !dist) return null;
  const exact = offsetChainPrims(prims, dist, corners, true);
  if (exact) return exact;
  return offsetLoopFallback(prims, dist, corners);
}

/**
 * Прежняя (приблизительная) реализация смещения — откат, если SMLib не смог.
 *
 * Режимы стыка (AutoCAD OFFSET):
 *  • `round`   — скругление стыка дугой радиуса |Dl|;
 *  • `sharp`   — мит: смещённые прямые до пересечения (при слишком длинном
 *                мите — срез, как «предел мита» в AutoCAD);
 *  • `chamfer` — срез угла: концы подрезаются назад по каждому отрезку на |Dl|.
 *
 * Раньше режим стыка здесь игнорировался: «Угловая» молча превращалась в
 * скругление.
 */
export function offsetLoopFallback(prims, dist, corners = 'round') {
  if (!prims || prims.length < 2 || !dist) return null;
  const rr = Math.abs(dist);
  const segs = [];
  for (const p of prims) {
    if (p.type === 'line') {
      const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y, L = Math.hypot(dx, dy);
      if (L < 1e-9) continue;
      const u = { x: dx / L, y: dy / L };
      const nrm = { x: -u.y, y: u.x };   // нормаль влево
      segs.push({
        kind: 'line',
        a: { x: p.a.x + nrm.x * dist, y: p.a.y + nrm.y * dist },
        b: { x: p.b.x + nrm.x * dist, y: p.b.y + nrm.y * dist },
        u, n: nrm
      });
    } else if (p.type === 'arc') {
      /* Радиус дуги — ПО ЗНАКУ ОБХОДА: при обходе против часовой стрелки
         нормаль влево смотрит к центру, поэтому радиус уменьшается. Раньше
         всегда было `r + dist` — смещение уходило не в ту сторону. */
      const r = p.dir ? p.r - dist : p.r + dist;
      if (r <= 1e-6) return null;
      segs.push({ kind: 'arc', c: { ...p.c }, r, a1: p.a1, a2: p.a2, dir: p.dir, u: null, n: null });
    } else return null;
  }
  if (segs.length < 2) return null;

  const n = segs.length;
  /* Стыки считаем отдельно: часть отрезков подрезается, а сам стык — отдельный
     примитив (дуга или прямая). */
  const joints = [];
  for (let i = 0; i < n; i++) {
    joints.push(offsetJoint(segs[i], segs[(i + 1) % n], primEndOf(prims[i]), dist, corners));
  }

  const out = [];
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const trimStart = joints[(i - 1 + n) % n].trimStart;
    const trimEnd = joints[i].trimEnd;
    if (s.kind === 'line') {
      const a = trimStart || s.a, b = trimEnd || s.b;
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-9) out.push({ type: 'line', a, b });
    } else {
      out.push({ type: 'arc', c: s.c, r: s.r, a1: s.a1, a2: s.a2, dir: s.dir });
    }
    if (joints[i].prim) out.push(joints[i].prim);
  }
  return out;
}

/** Концы смещённого примитива. */
function segEnds(s) {
  if (s.kind === 'line') return { a: s.a, b: s.b };
  return { a: arcPointAt(s, s.a1), b: arcPointAt(s, s.a2) };
}

/** Пересечения двух смещённых примитивов (прямая/прямая, прямая/дуга). */
function offsetPrimsIntersect(s, nx) {
  if (s.kind === 'line' && nx.kind === 'line') {
    const p = lineLineIntersect(s.a, s.u, nx.a, nx.u);
    return p ? [p] : [];
  }
  if (s.kind === 'line' && nx.kind === 'arc') return lineCircleIntersect(s.a, s.u, nx.c, nx.r);
  if (s.kind === 'arc' && nx.kind === 'line') return lineCircleIntersect(nx.a, nx.u, s.c, s.r);
  return [];
}

/**
 * Стык двух смещённых примитивов.
 * @returns {{prim:object|null, trimStart:object|null, trimEnd:object|null}}
 *   trimEnd — конец первого отрезка, trimStart — начало второго
 */
function offsetJoint(s, nx, corner, dist, corners) {
  const rr = Math.abs(dist);
  const e1 = segEnds(s);
  const p2Start = nx.kind === 'line' ? nx.a : arcPointAt(nx, nx.a1);
  if (!e1 || !p2Start) return { prim: null, trimStart: null, trimEnd: null };
  const gap = Math.hypot(p2Start.x - e1.b.x, p2Start.y - e1.b.y);
  if (gap < 1e-6) return { prim: null, trimStart: null, trimEnd: null };

  /* срез (фаска): концы подрезаются назад по каждому отрезку на |Dl| */
  if (corners === 'chamfer' && s.kind === 'line' && nx.kind === 'line' && corner) {
    const ca = { x: corner.x - s.u.x * rr, y: corner.y - s.u.y * rr };
    const cb = { x: corner.x + nx.u.x * rr, y: corner.y + nx.u.y * rr };
    return { prim: { type: 'line', a: ca, b: cb }, trimStart: cb, trimEnd: ca };
  }

  /* мит (угловая): смещённые прямые до пересечения; предел мита AutoCAD */
  if (corners === 'sharp' && s.kind === 'line' && nx.kind === 'line') {
    const p = lineLineIntersect(s.a, s.u, nx.a, nx.u);
    if (p) {
      const miter = Math.hypot(p.x - e1.b.x, p.y - e1.b.y);
      /* мит должен лежать ДО перпендикулярного конца (выпуклый угол) и быть
         не длиннее предела мита (AutoCAD) — иначе срез. */
      const back = (p.x - e1.b.x) * s.u.x + (p.y - e1.b.y) * s.u.y <= 1e-9;
      if (miter <= 3 * rr + 1e-9 && back) {
        return { prim: null, trimStart: null, trimEnd: p };
      }
    }
    return { prim: { type: 'line', a: { ...e1.b }, b: { ...p2Start } }, trimStart: null, trimEnd: null };
  }

  /* скругление (по умолчанию): короткая дуга вокруг исходной вершины */
  if (corner && s.kind === 'line' && nx.kind === 'line') {
    const cc = corner;
    const a1 = Math.atan2(e1.b.y - cc.y, e1.b.x - cc.x);
    const a2 = Math.atan2(p2Start.y - cc.y, p2Start.x - cc.x);
    const sw = ((a2 - a1 + Math.PI) % TAU + TAU) % TAU - Math.PI;
    if (Math.abs(sw) < 1e-9 || Math.abs(sw) > Math.PI + 1e-6) {
      return { prim: { type: 'line', a: { ...e1.b }, b: { ...p2Start } }, trimStart: null, trimEnd: null };
    }
    // если дуга не на своём круге (шарнир не на радиусе) — соединяем прямой
    const r1 = Math.hypot(e1.b.x - cc.x, e1.b.y - cc.y);
    const r2 = Math.hypot(p2Start.x - cc.x, p2Start.y - cc.y);
    if (Math.abs(r1 - rr) > 1e-3 || Math.abs(r2 - rr) > 1e-3) {
      return { prim: { type: 'line', a: { ...e1.b }, b: { ...p2Start } }, trimStart: null, trimEnd: null };
    }
    return {
      prim: { type: 'arc', c: { x: cc.x, y: cc.y }, r: rr, a1, a2: a1 + sw, dir: sw > 0 },
      trimStart: null, trimEnd: null
    };
  }

  /* стык с дугой: ищем пересечение смещённых примитивов — заусенца не будет */
  const xs = offsetPrimsIntersect(s, nx);
  if (xs.length) {
    let best = xs[0], bd = Infinity;
    for (const q of xs) {
      const d = Math.hypot(q.x - e1.b.x, q.y - e1.b.y);
      if (d < bd) { bd = d; best = q; }
    }
    return { prim: { type: 'line', a: { ...e1.b }, b: { ...best } }, trimStart: null, trimEnd: null };
  }
  return { prim: { type: 'line', a: { ...e1.b }, b: { ...p2Start } }, trimStart: null, trimEnd: null };
}

/** Конец примитива (у дуги — конец по dir). */
function primEndOf(p) {
  if (p.type === 'line') return p.b;
  if (p.type === 'arc') {
    const e = primEnds(p);
    return e ? e.b : null;
  }
  return null;
}

/** Развернуть примитивы (обход в обратную сторону). */
export function reversePrims(prims) {
  return prims.slice().reverse().map(p => {
    if (p.type === 'line') return { ...p, a: p.b, b: p.a };
    if (p.type === 'arc') return { ...p, a1: p.a2, a2: p.a1, dir: !p.dir };
    return { ...p };
  });
}

/** Направление обхода кольца (знак площади). */
export function ringOrientation(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s > 0 ? 1 : -1;
}

export { EPS };
