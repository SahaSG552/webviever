import {
  cloneSketch, entityOf, pointOf, addPoint, addLine, addArc, removeEntity, arcAngles, entityPoints,
  remapPatternSources
} from './model.js';

const EPS = 1e-9;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (u, v) => u.x * v.x + u.y * v.y;
const cro = (u, v) => u.x * v.y - u.y * v.x;
const vlen = v => Math.hypot(v.x, v.y);
const TAU = 2 * Math.PI;
const norm2pi = a => ((a % TAU) + TAU) % TAU;

function lineLine(a, ad, b, bd) {
  const den = cro(ad, bd);
  if (Math.abs(den) < 1e-12) return [];
  const t = cro(sub(b, a), bd) / den;
  const u = cro(sub(b, a), ad) / den;
  return [{ p: { x: a.x + t * ad.x, y: a.y + t * ad.y }, t, u }];
}

function lineCircle(a, ad, cen, r) {
  const f = sub(a, cen);
  const A = dot(ad, ad);
  if (A < 1e-18) return [];
  const B = 2 * dot(f, ad), C = dot(f, f) - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return [];
  const sq = Math.sqrt(disc);
  return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].map(t => ({
    p: { x: a.x + t * ad.x, y: a.y + t * ad.y }, t
  }));
}

function circleCircle(c1, r1, c2, r2) {
  const d = Math.hypot(c2.x - c1.x, c2.y - c1.y);
  if (d < 1e-12 || d > r1 + r2 || d < Math.abs(r1 - r2)) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - a * a;
  const h = Math.sqrt(Math.max(0, h2));
  const ux = (c2.x - c1.x) / d, uy = (c2.y - c1.y) / d;
  const bx = c1.x + a * ux, by = c1.y + a * uy;
  if (h < 1e-12) return [{ x: bx, y: by }];
  return [
    { x: bx - h * uy, y: by + h * ux },
    { x: bx + h * uy, y: by - h * ux }
  ];
}

function circleOf(sk, e) {
  if (e.type === 'circle') return { cen: pointOf(sk, e.c), r: e.r };
  if (e.type === 'arc') {
    const { r } = arcAngles(sk, e);
    return { cen: pointOf(sk, e.c), r };
  }
  return null;
}

function lineOf(sk, e, includeInfinite = false) {
  if (e.type === 'xline' && includeInfinite) {
    const a = pointOf(sk, e.p1);
    return a ? { a, d: { x: e.x || 0, y: e.y || 0 }, b: null, infinite: true } : null;
  }
  if (e.type !== 'line') return null;
  const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
  return { a, d: sub(b, a), b };
}

function inArc(sk, e, p) {
  if (e.type !== 'arc') return true;
  const { a1, a2, r } = arcAngles(sk, e);
  const c = pointOf(sk, e.c);
  const ang = Math.atan2(p.y - c.y, p.x - c.x);
  const s = e.dir ? norm2pi(ang - a1) : norm2pi(a1 - ang);
  return s <= Math.abs(a2 - a1) + 1e-7 || Math.abs(r - Math.hypot(p.x - c.x, p.y - c.y)) > 1e-6;
}

function rawIntersections(sk, A, B, includeInfinite = false) {
  const la = lineOf(sk, A, includeInfinite), lb = lineOf(sk, B, includeInfinite);
  const ca = circleOf(sk, A), cb = circleOf(sk, B);
  const out = [];
  if (la && lb) {
    for (const h of lineLine(la.a, la.d, lb.a, lb.d)) out.push({
      p: h.p, ta: la.infinite ? null : h.t, tb: lb.infinite ? null : h.u,
    });
  } else if (la && cb) {
    for (const h of lineCircle(la.a, la.d, cb.cen, cb.r)) out.push({ p: h.p, ta: la.infinite ? null : h.t });
  } else if (ca && lb) {
    for (const h of lineCircle(lb.a, lb.d, ca.cen, ca.r)) out.push({ p: h.p, tb: lb.infinite ? null : h.t });
  } else if (ca && cb) {
    for (const p of circleCircle(ca.cen, ca.r, cb.cen, cb.r)) out.push({ p });
  }
  return out;
}

/** Параметр пересечения лежит на ОТРЕЗКЕ прямой (0..1)? */
const onSegParam = v => v == null || (v >= -1e-6 && v <= 1 + 1e-6);

export function intersectEntities(sk, ida, idb, includeInfinite = false) {
  const A = entityOf(sk, ida), B = entityOf(sk, idb);
  if (!A || !B) return [];
  /* Пересечение — ОБЩАЯ ТОЧКА элементов: прямая ограничена своим отрезком.
     Раньше считалось пересечение с БЕСКОНЕЧНОЙ прямой — обрезка по окружности
     брала лишнюю точку за пределами элемента и «раздувала» отрезок
     (251 мм → 1497 мм). Продление (extendEntity) считает пересечения
     отдельно (rawIntersections) и на бесконечных прямых — как в AutoCAD. */
  return rawIntersections(sk, A, B, includeInfinite)
    .filter(h => onSegParam(h.ta) && onSegParam(h.tb))
    .filter(h => inArc(sk, A, h.p) && inArc(sk, B, h.p))
    .map(h => h.p);
}

/** Пересечения для привязок: бесконечные aux/xline участвуют как бесконечные
 *  прямые, но trim/extend по-прежнему вызывают intersectEntities без этого флага. */
export function intersectSnapEntities(sk, ida, idb) {
  return intersectEntities(sk, ida, idb, true);
}

function paramOf(sk, e, p) {
  if (e.type === 'line') {
    const { a, d } = lineOf(sk, e);
    const dd = dot(d, d);
    return dd < 1e-18 ? 0 : dot(sub(p, a), d) / dd;
  }
  const c = pointOf(sk, e.c);
  const ang = Math.atan2(p.y - c.y, p.x - c.x);
  if (e.type === 'circle') return norm2pi(ang);
  const { a1 } = arcAngles(sk, e);
  return e.dir ? norm2pi(ang - a1) : norm2pi(a1 - ang);
}

function pointAt(sk, e, s) {
  if (e.type === 'line') {
    const { a, d } = lineOf(sk, e);
    return { x: a.x + d.x * s, y: a.y + d.y * s };
  }
  const c = pointOf(sk, e.c);
  const r = circleOf(sk, e).r;
  let ang;
  if (e.type === 'circle') ang = s;
  else {
    const { a1 } = arcAngles(sk, e);
    ang = a1 + (e.dir ? s : -s);
  }
  return { x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) };
}

function cutsOn(sk, id) {
  const e = entityOf(sk, id);
  const out = [];
  for (const o of sk.entities) {
    if (o.id === id) continue;
    for (const p of intersectEntities(sk, id, o.id)) out.push(paramOf(sk, e, p));
  }
  return [...new Set(out.map(s => +s.toFixed(9)))];
}

export function trimEntity(sk, id, pick) {
  const e = entityOf(sk, id);
  if (!e) return null;
  if (e.type !== 'line' && e.type !== 'arc' && e.type !== 'circle') return null;
  const sp = paramOf(sk, e, pick);
  const span = e.type === 'line' ? 1 : e.type === 'circle' ? TAU : Math.abs(arcAngles(sk, e).a2 - arcAngles(sk, e).a1);
  const floor = e.type === 'circle' ? -EPS : EPS;
  const cuts = cutsOn(sk, id).filter(s => s > floor && s < span - EPS).sort((a, b) => a - b);
  if (!cuts.length) return null;

  let lo, hi;
  if (e.type === 'circle') {
    if (cuts.length < 2) return null;
    lo = cuts.filter(s => s < sp).pop();
    hi = cuts.find(s => s > sp);
    if (lo == null) lo = cuts[cuts.length - 1] - TAU;
    if (hi == null) hi = cuts[0] + TAU;
  } else {
    lo = cuts.filter(s => s < sp).pop() ?? 0;
    hi = cuts.find(s => s > sp) ?? span;
  }
  if (hi - lo < 1e-7) return null;

  const out = cloneSketch(sk);
  const oe = entityOf(out, id);
  const pieces = [];
  if (e.type === 'circle') {
    pieces.push({ type: 'circle-arc', s0: hi, s1: lo + TAU });
  } else {
    if (lo > 1e-7) pieces.push({ s0: 0, s1: lo });
    if (hi < span - 1e-7) pieces.push({ s0: hi, s1: span });
  }
  if (!pieces.length) return null;
  const made = [];
  for (const pc of pieces) {
    const p0 = pointAt(out, oe, pc.s0), p1 = pointAt(out, oe, pc.s1);
    if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-7 && oe.type !== 'circle') continue;
    const id0 = addPoint(out, p0.x, p0.y), id1 = addPoint(out, p1.x, p1.y);
    if (oe.type === 'line') made.push(addLine(out, id0, id1));
    else {
      const r = oe.type === 'circle' ? oe.r : arcAngles(out, oe).r;
      made.push(addArc(out, oe.c, id0, id1, r, oe.type === 'circle' ? true : oe.dir));
    }
  }
  removeEntity(out, id);
  // P2: ассоциативные паттерны — обновляем sourceIds на новые сущности
  if (made.length) remapPatternSources(out, [id], made.filter(x => x != null));
  return made.length ? out : null;
}

/**
 * Параметры ОСТАВАЕМОЙ части при обрезке по границе (БАЗИС §9.2.14):
 * граница — boundaryId, pick — точка на обрезаемом объекте.
 *
 * Режимы `opts.keep` (панель «Оставляемые части»):
 *  • `under` — остаётся часть, содержащая точку клика (по умолчанию);
 *  • `left`  — остаётся часть ДО перехвата (по ходу параметра);
 *  • `right` — остаётся часть ПОСЛЕ перехвата.
 *
 * @returns {{e:object, s0:number, s1:number, span:number}|null}
 */
export function keptSpanByBoundary(sk, id, boundaryId, pick, opts = {}) {
  const keep = opts.keep || 'under';
  const e = entityOf(sk, id);
  if (!e) return null;
  if (e.type !== 'line' && e.type !== 'arc' && e.type !== 'circle') return null;
  /* Граница — элемент ИЛИ ВЕСЬ КОНТУР (массив id): контур детали —
     замкнутый объект, и обрезать можно по нему целиком (жалоба: «контур
     должен восприниматься как геометрический элемент»). */
  const bs = Array.isArray(boundaryId) ? boundaryId : [boundaryId];
  const xs = [];
  for (const bid of bs) {
    if (!entityOf(sk, bid)) continue;
    for (const p of intersectEntities(sk, id, bid)) xs.push(p);
  }
  if (!xs.length) return null;

  const sp = paramOf(sk, e, pick);
  const span = e.type === 'line' ? 1 : e.type === 'circle' ? TAU : Math.abs(arcAngles(sk, e).a2 - arcAngles(sk, e).a1);
  /* Параметр ПРЯМОЙ — доля длины (0..1): угловая нормализация (+TAU) здесь
     недопустима — она выносила отрезок за пределы элемента. Для дуг и
     окружностей параметр угловой, нормализация нужна. */
  const cuts = xs.map(p => paramOf(sk, e, p))
    .map(v => (e.type === 'line' ? v : (v < -1e-9 ? v + TAU : v)))
    .filter(v => v >= -1e-6 && v <= span + 1e-6)
    .sort((a, b) => a - b);
  if (!cuts.length) return null;

  let s0, s1;   // параметры оставляемой части
  if (e.type === 'circle') {
    if (cuts.length < 2) return null;
    // часть, содержащая pick: между двумя ближайшими перехватами
    const a = cuts[0], b = cuts[1];
    if (keep === 'left') { s0 = a; s1 = b; }
    else if (keep === 'right') { s0 = b; s1 = a + TAU; }
    else {
      const inside = (sp >= a && sp <= b);
      s0 = inside ? a : b;
      s1 = inside ? b : a + TAU;
      if (!inside) { s0 = b; s1 = a + TAU; }
    }
    if (s1 - s0 > TAU - 1e-9) return null;
  } else {
    /* Граница может пересечь объект дважды (контур-замкнутый объект, окружность):
       остаётся ТОТ кусок, который содержит точку клика, — между двумя
       ближайшими перехватами. Раньше брался «ближайший перехват» и часть от
       него до конца — при двух перехватах это давало не тот кусок. */
    const first = cuts[0], last = cuts[cuts.length - 1];
    if (cuts.length === 1) {
      if (sp <= first) { s0 = 0; s1 = first; }
      else { s0 = first; s1 = span; }
    } else if (sp < first) { s0 = 0; s1 = first; }
    else if (sp > last) { s0 = last; s1 = span; }
    else {
      s0 = first; s1 = cuts[1];
      for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts[i] <= sp && sp <= cuts[i + 1]) { s0 = cuts[i]; s1 = cuts[i + 1]; break; }
      }
    }
    /* режимы «до/после перехвата» — по БЛИЖАЙШЕМУ перехвату к точке клика */
    let best = cuts[0], bd = Math.abs(cuts[0] - sp);
    for (const c of cuts) {
      const d = Math.abs(c - sp);
      if (d < bd) { bd = d; best = c; }
    }
    if (keep === 'left') { s0 = 0; s1 = best; }
    else if (keep === 'right') { s0 = best; s1 = span; }
    if (s1 - s0 < 1e-7) return null;
  }
  return { e, s0, s1, span };
}

/**
 * Удаляемая часть при обрезке по границе — для КРАСНОЙ подсветки до
 * подтверждения (solidcraft/FluidCAD: удаляемое показывают красным).
 *
 * @returns {Array<Array<{x,y}>>} ломаные удаляемых кусков (мировые координаты)
 */
export function removedPartByBoundary(sk, id, boundaryId, pick, opts = {}) {
  const k = keptSpanByBoundary(sk, id, boundaryId, pick, opts);
  if (!k) return [];
  const { e, s0, s1, span } = k;
  const pieces = [];
  if (e.type === 'circle') {
    // остаётся дуга [s0; s1], удаляется остаток окружности
    pieces.push([s1, s0 + TAU]);
  } else {
    if (s0 > 1e-7) pieces.push([0, s0]);
    if (s1 < span - 1e-7) pieces.push([s1, span]);
  }
  const N = 24;
  return pieces.map(([a, b]) => {
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const s = a + (b - a) * (i / N);
      const p = pointAt(sk, e, s);
      if (p) pts.push({ x: p.x, y: p.y });
    }
    return pts;
  });
}

/**
 * Обрезка по границе (БАЗИС §9.2.14 «Обрезка и продление до границы»):
 * сначала указывается объект, задающий границу, затем — части, которые должны
 * остаться. Здесь: граница — boundaryId, pick — точка на обрезаемом объекте;
 * остаётся часть, содержащая pick.
 *
 * @returns {object|null} новый скетч или null
 */
export function trimByBoundary(sk, id, boundaryId, pick) {
  const k = keptSpanByBoundary(sk, id, boundaryId, pick);
  if (!k) return null;
  const { e, s0, s1 } = k;
  const out = cloneSketch(sk);
  const oe = entityOf(out, id);
  const p0 = pointAt(out, oe, s0), p1 = pointAt(out, oe, s1);
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-7) return null;
  const id0 = addPoint(out, p0.x, p0.y), id1 = addPoint(out, p1.x, p1.y);
  let made;
  if (oe.type === 'line') made = addLine(out, id0, id1, oe.meta);
  else {
    const r = oe.type === 'circle' ? oe.r : arcAngles(out, oe).r;
    made = addArc(out, oe.c, id0, id1, r, oe.type === 'circle' ? true : oe.dir, oe.meta);
  }
  removeEntity(out, id);
  return made ? out : null;
}

/**
 * Фантом продления: куда растянется конец элемента (solidcraft preview).
 * @returns {{ext:Array<{x,y}>, full:Array<{x,y}>}|null}
 */
export function extendPreview(sk, id, end, targetId) {
  const e = entityOf(sk, id);
  if (!e || (e.type !== 'line' && e.type !== 'arc')) return null;
  const target = entityOf(sk, targetId);
  if (!target) return null;
  const span = e.type === 'line' ? 1 : Math.abs(arcAngles(sk, e).a2 - arcAngles(sk, e).a1);
  const endS = end === 0 ? 0 : span;
  let best = null;
  for (const h of rawIntersections(sk, e, target)) {
    const s = paramOf(sk, e, h.p);
    const go = end === 0 ? s < -1e-7 : s > span + 1e-7;
    if (!go) continue;
    const dist = Math.abs(s - endS);
    if (!best || dist < best.dist) best = { s, dist, p: h.p };
  }
  if (!best) return null;
  const N = e.type === 'line' ? 1 : 24;
  const a = end === 0 ? best.s : 0;
  const b = end === 0 ? span : best.s;
  const full = [];
  for (let i = 0; i <= N; i++) {
    const s = a + (b - a) * (i / N);
    const p = pointAt(sk, e, s);
    if (p) full.push({ x: p.x, y: p.y });
  }
  const oldEnd = end === 0 ? pointOf(sk, e.p1) : pointOf(sk, e.p2);
  const ext = oldEnd
    ? [{ x: oldEnd.x, y: oldEnd.y }, { x: best.p.x, y: best.p.y }]
    : [{ x: best.p.x, y: best.p.y }];
  return { ext, full };
}

export function extendEntity(sk, id, end, targetId) {
  const e = entityOf(sk, id);
  if (!e || (e.type !== 'line' && e.type !== 'arc')) return null;
  const target = entityOf(sk, targetId);
  if (!target) return null;
  const span = e.type === 'line' ? 1 : Math.abs(arcAngles(sk, e).a2 - arcAngles(sk, e).a1);
  const endS = end === 0 ? 0 : span;
  let best = null;
  for (const h of rawIntersections(sk, e, target)) {
    const s = paramOf(sk, e, h.p);
    const go = end === 0 ? s < -1e-7 : s > span + 1e-7;
    if (!go) continue;
    const dist = Math.abs(s - endS);
    if (!best || dist < best.dist) best = { s, dist, p: h.p };
  }
  if (!best) return null;
  const out = cloneSketch(sk);
  const oe = entityOf(out, id);
  const pt = pointAt(out, oe, best.s);
  const idx = end === 0 ? 1 : 2;
  const slot = end === 0 ? 'p1' : 'p2';
  const pid = oe[slot];
  const shared = out.entities.some(o => o.id !== id && entityPoints(o).includes(pid));
  if (shared) {
    const np = addPoint(out, pt.x, pt.y);
    oe[slot] = np;
  } else {
    const p = pointOf(out, pid);
    p.x = pt.x; p.y = pt.y;
  }
  if (oe.type === 'arc') {
    const c = pointOf(out, oe.c), q = pointOf(out, oe[idx]);
    oe.r = Math.hypot(q.x - c.x, q.y - c.y);
  }
  return out;
}
