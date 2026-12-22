import * as M from './model.js';

/**
 * Дуга с точкой-вершиной (итерация 46) — вершину можно перетащить.
 */
function addArcApex(sk, c, a, b, r, dir, meta) {
  const id = M.addArc(sk, c, a, b, r, dir, meta);
  const e = id != null ? M.entityOf(sk, id) : null;
  if (e) M.setArcApex(sk, e, null);
  return id;
}

/**
 * «Резиновая нить» (линейная) — по БАЗИС-Мебельщику, Drawings.pdf §10.1.8:
 * «выделенная часть объекта вырезается из него и перемещается в заданном
 * направлении; автоматически формируются отрезки прямых, соединяющие
 * вырезанную часть с оставшимся объектом».
 *
 * Порядок работы (как в БАЗИС):
 *   1. прямоугольник выделения (две диагональные вершины) — вырезаемая часть;
 *   2. начальное положение базовой точки;
 *   3. конечное положение базовой точки (вектор смещения Dx/Dy).
 *
 * Здесь — шаг 3: смещение геометрии внутри окна вектором (dx, dy).
 */

/** Точка внутри прямоугольника (с допуском). */
export function inBox(p, box, eps = 1e-6) {
  return p.x >= box.x0 - eps && p.x <= box.x1 + eps
    && p.y >= box.y0 - eps && p.y <= box.y1 + eps;
}

/** Отрезок, обрезанный по прямоугольнику (Liang–Barsky) → [t0,t1] или null. */
export function clipSegment(a, b, box) {
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - box.x0, box.x1 - a.x, a.y - box.y0, box.y1 - a.y];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return t1 - t0 > 1e-9 ? [t0, t1] : null;
}

/** Параметризация прямой: p(t) = a + t(b−a). */
function lineAt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Параметризация дуги: угол a1 + t·(a2−a1). */
function arcGeom(sk, e) {
  const c = M.pointOf(sk, e.c);
  const a = M.arcAngles(sk, e);
  return { c, a1: a.a1, a2: a.a2, r: a.r, dir: e.dir, p1: M.pointOf(sk, e.p1), p2: M.pointOf(sk, e.p2) };
}

function arcPoint(g, ang) {
  return { x: g.c.x + g.r * Math.cos(ang), y: g.c.y + g.r * Math.sin(ang) };
}

/** Интервалы параметра t∈[0,1], где точка дуги внутри окна. */
function arcInsideIntervals(g, box, samples = 96) {
  const span = g.a2 - g.a1;
  const out = [];
  let run = null;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = arcPoint(g, g.a1 + span * t);
    const inside = inBox(p, box);
    if (inside && !run) run = [t, t];
    else if (inside && run) run[1] = t;
    else if (!inside && run) { out.push(run); run = null; }
  }
  if (run) out.push(run);
  // уточняем границы бисекцией
  return out.map(([t0, t1]) => {
    const a0 = refineArc(g, box, t0, t1, true);
    const a1 = refineArc(g, box, t1, t0, false);
    return [a0, a1];
  });
}

/** Бисекция: граница «внутри/снаружи» по параметру t. */
function refineArc(g, box, tIn, tOut, inward) {
  let lo = Math.min(tIn, tOut), hi = Math.max(tIn, tOut);
  const p0 = arcPoint(g, g.a1 + (g.a2 - g.a1) * (inward ? tIn : tOut));
  const inside0 = inBox(p0, box);
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    const pm = arcPoint(g, g.a1 + (g.a2 - g.a1) * mid);
    const ins = inBox(pm, box);
    if (ins === inside0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Линейная резиновая нить: сместить часть геометрии внутри окна вектором.
 * @param {object} sk
 * @param {{x0:number,y0:number,x1:number,y1:number}} box окно выделения
 * @param {{x:number,y:number}} vec вектор смещения
 * @param {Array} entities сущности, которые можно деформировать (по умолчанию все линии/дуги)
 * @returns {{ok:boolean, changed:number, error?:string}}
 */
export function rubberLinear(sk, box, vec, entities) {
  if (!box || !vec) return { ok: false, changed: 0, error: 'нет окна или вектора' };
  if (Math.hypot(vec.x, vec.y) < 1e-9) return { ok: false, changed: 0, error: 'нулевое смещение' };
  const list = (entities || sk.entities.filter(e => e.type === 'line' || e.type === 'arc'))
    .map(x => (typeof x === 'number' ? M.entityOf(sk, x) : x))
    .filter(Boolean);
  let changed = 0;

  for (const e of list.slice()) {
    if (!sk.entities.includes(e)) continue;   // уже переработана
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      if (!a || !b) continue;
      const iv = clipSegment(a, b, box);
      if (!iv) continue;
      const [t0, t1] = iv;
      const c0 = lineAt(a, b, t0), c1 = lineAt(a, b, t1);
      const meta = e.meta;
      // статичные части (внешние отрезки исходной сущности)
      const parts = [];
      if (t0 > 1e-6) parts.push({ kind: 'line', a, b: c0 });
      if (t1 < 1 - 1e-6) parts.push({ kind: 'line', a: c1, b });
      // смещённая часть
      const moved = { kind: 'line', a: { x: c0.x + vec.x, y: c0.y + vec.y }, b: { x: c1.x + vec.x, y: c1.y + vec.y } };
      // соединительные отрезки (как в БАЗИС)
      const conn = [
        { kind: 'line', a: c0, b: moved.a },
        { kind: 'line', a: moved.b, b: c1 }
      ];
      M.removeEntity(sk, e.id);
      for (const p of parts) addPart(sk, p, meta);
      addPart(sk, moved, meta);
      for (const c of conn) addPart(sk, c, meta);
      changed++;
    } else if (e.type === 'arc') {
      const g = arcGeom(sk, e);
      if (!g.p1 || !g.p2) continue;
      const ivs = arcInsideIntervals(g, box);
      if (!ivs.length) continue;
      const meta = e.meta;
      // берём первый интервал (для одной дуги этого достаточно)
      const [t0, t1] = ivs[0];
      const ang0 = g.a1 + (g.a2 - g.a1) * t0;
      const ang1 = g.a1 + (g.a2 - g.a1) * t1;
      const s0 = arcPoint(g, ang0), s1 = arcPoint(g, ang1);
      const parts = [];
      if (t0 > 1e-6) parts.push({ kind: 'arc', g, a1: g.a1, a2: ang0, p1: g.p1, p2: s0 });
      if (t1 < 1 - 1e-6) parts.push({ kind: 'arc', g, a1: ang1, a2: g.a2, p1: s1, p2: g.p2 });
      const m0 = { x: s0.x + vec.x, y: s0.y + vec.y };
      const m1 = { x: s1.x + vec.x, y: s1.y + vec.y };
      const moved = { kind: 'arc', g: { ...g, c: { x: g.c.x + vec.x, y: g.c.y + vec.y } }, a1: ang0, a2: ang1, p1: m0, p2: m1 };
      const conn = [
        { kind: 'line', a: s0, b: m0 },
        { kind: 'line', a: m1, b: s1 }
      ];
      M.removeEntity(sk, e.id);
      for (const p of parts) addPart(sk, p, meta);
      addPart(sk, moved, meta);
      for (const c of conn) addPart(sk, c, meta);
      changed++;
    }
  }
  return { ok: true, changed };
}

/** Полилиния entity для geometry-preview (линия или дуга). */
function entityPreviewPolyline(sk, e) {
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    return a && b ? [a, b] : null;
  }
  if (e.type === 'arc') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const { a1, a2, r } = M.arcAngles(sk, e);
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const a = a1 + (a2 - a1) * (i / 24);
      pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    return pts;
  }
  return null;
}

/**
 * Фантом линейной резиновой нити: работает на клоне скетча и возвращает
 * только новые (смещённые/соединительные) полилинии. Исходный sk не мутируется.
 */
export function rubberLinearPreview(sk, box, vec, entities) {
  if (!sk || !box || !vec) return { ok: false, changed: 0, polys: [] };
  const work = M.cloneSketch(sk);
  const before = new Set(work.entities);
  const list = (entities || work.entities.filter(e => e.type === 'line' || e.type === 'arc'))
    .map(e => M.entityOf(work, typeof e === 'number' ? e : e.id))
    .filter(Boolean);
  const res = rubberLinear(work, box, vec, list);
  if (!res.ok || !res.changed) return { ok: res.ok, changed: res.changed || 0, polys: [] };
  const polys = [];
  for (const e of work.entities) {
    if (before.has(e)) continue;
    const poly = entityPreviewPolyline(work, e);
    if (poly) polys.push(poly);
  }
  return { ok: true, changed: res.changed, polys };
}

/** Добавить часть (отрезок или дугу) в скетч с сохранением meta. */
function addPart(sk, p, meta) {
  if (p.kind === 'line') {
    const a = M.addPoint(sk, p.a.x, p.a.y);
    const b = M.addPoint(sk, p.b.x, p.b.y);
    return M.addLine(sk, a, b, meta);
  }
  if (p.kind === 'arc') {
    const c = M.addPoint(sk, p.g.c.x, p.g.c.y);
    const a = M.addPoint(sk, p.p1.x, p.p1.y);
    const b = M.addPoint(sk, p.p2.x, p.p2.y);
    return addArcApex(sk, c, a, b, p.g.r, p.g.dir, meta);
  }
  return null;
}

/**
 * Угловая резиновая нить (БАЗИС §10.1.9): часть поворачивается вокруг центра;
 * соединяющие элементы — дуги.
 */
export function rubberAngular(sk, box, center, angleDeg, entities) {
  if (!box || !center) return { ok: false, changed: 0, error: 'нет окна или центра' };
  const rad = angleDeg * Math.PI / 180;
  const list = (entities || sk.entities.filter(e => e.type === 'line' || e.type === 'arc'))
    .map(x => (typeof x === 'number' ? M.entityOf(sk, x) : x))
    .filter(Boolean);
  let changed = 0;
  for (const e of list.slice()) {
    if (!sk.entities.includes(e)) continue;
    if (e.type !== 'line') continue;
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) continue;
    const iv = clipSegment(a, b, box);
    if (!iv) continue;
    const [t0, t1] = iv;
    const c0 = lineAt(a, b, t0), c1 = lineAt(a, b, t1);
    const rot = p => {
      const dx = p.x - center.x, dy = p.y - center.y;
      return { x: center.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: center.y + dx * Math.sin(rad) + dy * Math.cos(rad) };
    };
    const m0 = rot(c0), m1 = rot(c1);
    const meta = e.meta;
    const parts = [];
    if (t0 > 1e-6) parts.push({ kind: 'line', a, b: c0 });
    if (t1 < 1 - 1e-6) parts.push({ kind: 'line', a: c1, b });
    M.removeEntity(sk, e.id);
    for (const p of parts) addPart(sk, p, meta);
    addPart(sk, { kind: 'line', a: m0, b: m1 }, meta);
    // соединительные дуги: центр поворота, радиус = расстояние до точки
    addArcPart(sk, center, c0, m0, meta);
    addArcPart(sk, center, m1, c1, meta);
    changed++;
  }
  return { ok: true, changed };
}

/** Дуга между двумя точками вокруг центра (соединительный элемент). */
function addArcPart(sk, center, from, to, meta) {
  const r1 = Math.hypot(from.x - center.x, from.y - center.y);
  const r2 = Math.hypot(to.x - center.x, to.y - center.y);
  const r = (r1 + r2) / 2;
  if (!(r > 1e-9)) return null;
  const c = M.addPoint(sk, center.x, center.y);
  const a = M.addPoint(sk, from.x, from.y);
  const b = M.addPoint(sk, to.x, to.y);
  const ang1 = Math.atan2(from.y - center.y, from.x - center.x);
  const ang2 = Math.atan2(to.y - center.y, to.x - center.x);
  let sweep = ang2 - ang1;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  return addArcApex(sk, c, a, b, r, sweep >= 0, meta);
}
