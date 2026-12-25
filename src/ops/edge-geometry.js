// src/ops/edge-geometry.js — геометрия кромки (без three/DOM).
//
// Кромка ставится на БОКОВУЮ грань панели: элемент плоского контура
// (линия/дуга/окружность) протягивается по толщине. Ширина ленты —
// метаданные (MATERIAL_ADVANCE.WIDTH), а не высота полосы: в 3D торец
// закрыт на всю толщину детали, иначе на панели видны щели.
//
// Единицы — миллиметры, СК панели: X/Y — контур, Z — толщина.


const isCcw = (e) => e.dir === true || e.dir === '1' || e.dir === 1;

/** Длина элемента контура (мм). Локально: ops не может зависеть от sketch. */
export function edgeElemLength(el) {
  if (!el) return 0;
  if (el.t === 'line') return Math.hypot(el.p2.x - el.p1.x, el.p2.y - el.p1.y);
  if (el.t === 'arc') {
    const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
    let a1 = Math.atan2(el.p1.y - el.c.y, el.p1.x - el.c.x);
    let a2 = Math.atan2(el.p2.y - el.c.y, el.p2.x - el.c.x);
    if (isCcw(el)) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    return Math.abs(a2 - a1) * r;
  }
  if (el.t === 'circle') return 2 * Math.PI * (el.r || 0);
  return 0;
}

/** Точки элемента для полосы; дуги — не грубее 2 мм по хорде. */
export function edgeElemPoints(el, n = 24) {
  if (!el) return [];
  if (el.t === 'line') return [el.p1, el.p2];
  if (el.t === 'circle') {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push({ x: el.c.x + el.r * Math.cos(a), y: el.c.y + el.r * Math.sin(a) });
    }
    return out;
  }
  if (el.t === 'arc') {
    const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
    let a1 = Math.atan2(el.p1.y - el.c.y, el.p1.x - el.c.x);
    let a2 = Math.atan2(el.p2.y - el.c.y, el.p2.x - el.c.x);
    if (isCcw(el)) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + (a2 - a1) * (i / n);
      out.push({ x: el.c.x + r * Math.cos(a), y: el.c.y + r * Math.sin(a) });
    }
    return out;
  }
  return [];
}

const buttKey = (b) => Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex);

/** Точка на ребре контура: расстояние и путь вдоль ребра от его начала (мм). */
export function nearestOnEdgeElem(el, x, y) {
  if (!el) return null;
  if (el.t === 'line') {
    const ax = el.p1.x, ay = el.p1.y, bx = el.p2.x, by = el.p2.y;
    const ex = bx - ax, ey = by - ay;
    const len2 = ex * ex + ey * ey;
    const len = Math.sqrt(len2);
    if (!(len > 1e-12)) return { dist: Math.hypot(x - ax, y - ay), along: 0 };
    let t = ((x - ax) * ex + (y - ay) * ey) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, py = ay + ey * t;
    return { dist: Math.hypot(x - px, y - py), along: t * len };
  }
  if (el.t === 'circle') {
    const r = Math.abs(Number(el.r) || 0);
    const cx = el.c.x, cy = el.c.y;
    let a = Math.atan2(y - cy, x - cx);
    if (a < 0) a += Math.PI * 2;
    const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
    return { dist: Math.hypot(x - px, y - py), along: a * r };
  }
  if (el.t === 'arc') {
    const r = Math.abs(el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y));
    const cx = el.c.x, cy = el.c.y;
    const a1 = Math.atan2(el.p1.y - cy, el.p1.x - cx);
    let a2 = Math.atan2(el.p2.y - cy, el.p2.x - cx);
    const ccw = isCcw(el);
    if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    const sweep = Math.abs(a2 - a1);
    const a = Math.atan2(y - cy, x - cx);
    let delta = ccw ? (a - a1) : (a1 - a);
    while (delta < 0) delta += Math.PI * 2;
    while (delta >= Math.PI * 2) delta -= Math.PI * 2;
    if (delta <= sweep) {
      const ang = ccw ? a1 + delta : a1 - delta;
      const px = cx + r * Math.cos(ang), py = cy + r * Math.sin(ang);
      return { dist: Math.hypot(x - px, y - py), along: delta * r };
    }
    const d1 = Math.hypot(x - el.p1.x, y - el.p1.y);
    const d2 = Math.hypot(x - el.p2.x, y - el.p2.y);
    return d1 <= d2 ? { dist: d1, along: 0 } : { dist: d2, along: sweep * r };
  }
  return null;
}

/**
 * Классифицировать треугольники геометрии панели по рёбрам контура.
 *
 * Торец — треугольник не в плоскости крышки (z не все равны), все три вершины
 * которого лежат на одном элементе контура (line/arc/circle) с допуском tol.
 * Пласти и стенки пазов/отверстий получают -1.
 *
 * @param {Float32Array|number[]} positions XYZ подряд (ЛСК панели, Z — толщина)
 * @param {Array} elems panel.contour.elems
 * @returns {{triEdge:Int32Array, along:Float32Array}}
 */
export function classifyEdgeTriangles(positions, elems, opts = {}) {
  const tol = opts.tol > 0 ? opts.tol : 0.4;
  const count = (positions.length / 3) | 0;
  const triCount = (count / 3) | 0;
  const triEdge = new Int32Array(triCount).fill(-1);
  const along = new Float32Array(count);
  const candidates = [];
  for (let i = 0; i < (elems || []).length; i++) {
    const el = elems[i];
    if (el && (el.t === 'line' || el.t === 'arc' || el.t === 'circle')) candidates.push([i, el]);
  }
  if (!candidates.length) return { triEdge, along };
  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const x0 = positions[base], y0 = positions[base + 1], z0 = positions[base + 2];
    const x1 = positions[base + 3], y1 = positions[base + 4], z1 = positions[base + 5];
    const x2 = positions[base + 6], y2 = positions[base + 7], z2 = positions[base + 8];
    if (Math.abs(z0 - z1) < 1e-4 && Math.abs(z1 - z2) < 1e-4) continue;
    let best = null;
    for (const [idx, el] of candidates) {
      const s0 = nearestOnEdgeElem(el, x0, y0);
      if (!s0 || s0.dist > tol) continue;
      const s1 = nearestOnEdgeElem(el, x1, y1);
      if (!s1 || s1.dist > tol) continue;
      const s2 = nearestOnEdgeElem(el, x2, y2);
      if (!s2 || s2.dist > tol) continue;
      const score = Math.max(s0.dist, s1.dist, s2.dist);
      if (!best || score < best.score) best = { idx, score, s0, s1, s2 };
    }
    if (!best) continue;
    triEdge[t] = best.idx;
    const vi = t * 3;
    along[vi] = best.s0.along;
    along[vi + 1] = best.s1.along;
    along[vi + 2] = best.s2.along;
  }
  return { triEdge, along };
}

/** Точность дуг: не грубее 2 мм по хорде (как в плоском пути build.js). */
function arcSegments(el) {
  if (!el || (el.t !== 'arc' && el.t !== 'circle')) return 0;
  const r = (el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y)) || 1;
  const len = edgeElemLength(el);
  return Math.max(2, Math.min(96, Math.ceil(len / 2)));
}

/** Z-диапазон полосы: тело экструзии идёт 0..thickness (при <0 — −d..0). */
export function edgeBandZ(thickness, overhang = 0) {
  const t = Number(thickness);
  const d = Math.abs(Number.isFinite(t) && t !== 0 ? t : 1);
  const over = Math.max(0, Number(overhang) || 0);
  return t < 0 ? { z0: -d - over, z1: over } : { z0: over ? -over : 0, z1: d + over };
}

/**
 * Одна кромка → плоская полоса по торцу.
 * @returns {null|{elem:number,cutIndex:number,key:string,length:number,
 *   positions:number[],indices:number[],z0:number,z1:number,width:number,color:string|null}}
 */
export function edgeRibbon(panel, butt, opts = {}) {
  const elems = (panel && panel.contour && panel.contour.elems) || [];
  const elem = Number(butt && butt.elem);
  const el = elems[elem];
  if (!el) return null;
  const pts = edgeElemPoints(el, arcSegments(el));
  if (!pts || pts.length < 2) return null;
  const z = edgeBandZ(opts.thickness != null ? opts.thickness : panel.thickness, butt.over);
  const positions = [];
  const indices = [];
  const uvs = [];
  let acc = 0;   // накопленная длина вдоль контура, мм
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    positions.push(+p.x, +p.y, z.z0, +p.x, +p.y, z.z1);
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      acc += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    }
    // UV в метрах: 1 повтор текстуры на 1000 мм длины, поперёк — по зоне ленты
    const u = acc / 1000;
    uvs.push(u, z.z0 / 1000, u, z.z1 / 1000);
  }
  const cutIndex = Number(butt.cutIndex == null ? -1 : butt.cutIndex);
  return {
    elem,
    cutIndex,
    key: buttKey({ elem, cutIndex }),
    length: +(Number(butt.len) > 0 ? Number(butt.len) : edgeElemLength(el)).toFixed(2),
    z0: z.z0,
    z1: z.z1,
    width: Number(butt.width) || 0,
    color: butt.edgeColor || butt.matColor || null,
    positions,
    uvs,
    indices,
  };
}

/** Все кромки панели → полосы (детерминированный порядок = порядок butts). */
export function edgeRibbons(panel, opts = {}) {
  const out = [];
  for (const b of (panel && panel.butts) || []) {
    const r = edgeRibbon(panel, b, opts);
    if (r) {
      r.butt = b;
      out.push(r);
    }
  }
  return out;
}

/**
 * Торцы БЕЗ кромки → полосы-маркеры (красная индикация необлицованных
 * торцов, как в БАЗИС «цвет необлицованных кромок»). Элемент контура
 * считается облицованным, если на нём есть кромка хотя бы одной грани.
 * @returns {Array<{elem:number,cutIndex:number,key:string,length:number,
 *   positions:number[],indices:number[],z0:number,z1:number}>}
 */
export function unEdgeRibbons(panel, opts = {}) {
  const elems = (panel && panel.contour && panel.contour.elems) || [];
  if (!elems.length) return [];
  const edged = new Set(((panel && panel.butts) || []).map(b => Number(b.elem)));
  const out = [];
  for (let i = 0; i < elems.length; i++) {
    if (edged.has(i)) continue;
    const r = edgeRibbon(panel, { elem: i, cutIndex: -1, over: 0 }, opts);
    if (r) {
      r.missing = true;
      out.push(r);
    }
  }
  return out;
}
