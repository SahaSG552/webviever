// src/draft3d/geom.js — геометрия построений в 3D (образец 2D-инструментов Базиса,
// src/sketch/construct.js: параллельная, перпендикуляр, линия под углом, биссектриса).
//
// Модуль ЧИСТЫЙ: без three.js и без node:-API — работает в браузере и в node-тестах
// (tools/draft3d.test.mjs). Все точки/векторы — простые объекты {x,y,z},
// координаты — мировые (модель вьювера, мм).
//
// Формат узлов — как читает src/build.js:
//   size3d (класс 9000): body = {size, len, val}; ЛСК узла: X — вдоль размера,
//     Y — отвод размерной линии (знак len задаёт сторону), Z — нормаль плоскости.
//   line3d (класс 8001): body = {line:{p1,p2}}; точки — в ЛСК узла (начало = pos).
//     БЕСКОНЕЧНАЯ вспомогательная линия (новый режим построений) — тот же тип
//     line3d, но с признаком node.line3d.infinite = true: у такой линии нет
//     «начала/конца» как редактируемых точек, длина не редактируется.
//
// Импорты — только из чистых модулей вьювера (src/b3d/xform.js — кватернионы,
// src/contour.js — чейнинг контура); three.js здесь НЕ используется.

import { quatRot, quatMul, quatArr } from '../b3d/xform.js';
import { chainElems, chainArea, arcSweepRad } from '../contour.js';

const EPS = 1e-9;

/* ─────────────────────────── векторы ─────────────────────────── */

export const v3 = (x, y, z) => ({ x, y, z });
export const vcopy = (a) => ({ x: a.x, y: a.y, z: a.z });
export const vadd = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vmul = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const vlen = (a) => Math.hypot(a.x, a.y, a.z);
export const vdist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vlerp = (a, b, t) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Векторное произведение. */
export function vcross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Единичный вектор; null — вырожденный (нулевой). */
export function vnorm(a) {
  const l = vlen(a);
  return l > EPS ? vmul(a, 1 / l) : null;
}

/* ─────────────────────────── базис ЛСК ─────────────────────────── */

/**
 * Кватернион из ортонормированного базиса (столбцы матрицы поворота = X, Y, Z).
 * Аналог three.js Matrix4.setFromRotationMatrix, но без импорта three.
 */
export function quatFromBasis(X, Y, Z) {
  const m00 = X.x, m01 = Y.x, m02 = Z.x;
  const m10 = X.y, m11 = Y.y, m12 = Z.y;
  const m20 = X.z, m21 = Y.z, m22 = Z.z;
  const tr = m00 + m11 + m22;
  let qw, qx, qy, qz;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  return { x: qx, y: qy, z: qz, w: qw };
}

/**
 * Нормаль рабочей плоскости: ортогонализована к направлению d.
 * Если заданная нормаль параллельна d — берётся любая другая (построение
 * в 3D неоднозначно, но не падаем).
 */
export function planeNormal(d, normal) {
  const cands = [];
  if (normal) cands.push(vcopy(normal));
  cands.push(Math.abs(d.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 });
  for (const c of cands) {
    const n = vnorm(vsub(c, vmul(d, vdot(c, d))));
    if (n) return n;
  }
  return null;
}

/**
 * Базис ЛСК 3D-размера:
 *   X — вдоль отрезка, Y — отвод размерной линии, Z — нормаль плоскости.
 * Базис ПРАВООРИЕНТНЫЙ (X × Y = Z) — иначе кватернион перевернёт чертёж.
 */
export function sizeFrame(p1, p2, normal) {
  const d = vsub(p2, p1);
  const L = vlen(d);
  if (!(L > 1e-6)) return null;
  const X = vmul(d, 1 / L);
  const Z = planeNormal(X, normal);
  if (!Z) return null;
  const Y = vnorm(vcross(Z, X));
  if (!Y) return null;
  return { X, Y, Z, L, mid: vlerp(p1, p2, 0.5) };
}

/**
 * Знак отвода размерной линии: сторона, где линия выше на экране
 * (up — «верх экрана» в мировых координатах).
 */
export function sizeSide(frame, up) {
  if (!frame || !up) return 1;
  const d = vdot(frame.Y, up);
  if (Math.abs(d) < 1e-6) return 1;
  return d > 0 ? 1 : -1;
}

/* ─────────────────────────── узлы модели ─────────────────────────── */

/**
 * Узел 3D-размера (тип size3d). body = {size, len, val}.
 * opts: {normal, len (отвод, мм), side (+1/-1), name}.
 */
export function size3dNode(p1, p2, opts = {}) {
  const f = sizeFrame(p1, p2, opts.normal);
  if (!f) return null;
  const off = Math.abs(opts.len == null ? 20 : opts.len);
  const side = opts.side < 0 ? -1 : 1;
  return {
    type: 'size3d',
    name: opts.name || 'Размер',
    pos: vcopy(p1),
    quat: quatFromBasis(f.X, f.Y, f.Z),
    body: { size: f.L, len: off * side, val: f.L },
  };
}

/**
 * Узел 3D-отрезка (тип line3d). Точки отрезка — в ЛСК узла,
 * начало отрезка совпадает с pos узла (мировые координаты).
 */
export function line3dNode(p1, p2, opts = {}) {
  const d = vsub(p2, p1);
  if (!(vlen(d) > 1e-6)) return null;
  return {
    type: 'line3d',
    name: opts.name || 'Линия',
    pos: vcopy(p1),
    quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { line: { p1: { x: 0, y: 0, z: 0 }, p2: { x: d.x, y: d.y, z: d.z } } },
  };
}

/* ─────────────────────── вспомогательные построения ─────────────────────── */

/** Длина построения: заданная или длина опорного отрезка. */
function segLength(base, length) {
  if (length != null && isFinite(length) && length > 1e-6) return length;
  return vdist(base.p1, base.p2);
}

/* ─────────────────────── построения ПО ГРАНИ ───────────────────────
 *
 * Как в Базисе: вспомогательное построение задаётся относительно грани
 * элемента — прямая следует за курсором по плоскости грани.
 * Грань задаётся точкой на ней (point) и мировой нормалью (normal).
 */

/**
 * Длина «бесконечной» прямой по умолчанию, мм.
 *
 * Прямая должна быть МАКСИМАЛЬНО Длинной: по ней строят другие объекты
 * (отступы, размеры, петли), поэтому она должна перекрывать всю модель с
 * запасом (жалоба пользователя: «линия должна быть максимально длинной,
 * чтобы относительно неё можно было строить другие объекты»).
 */
export const INFINITE_LENGTH = 20000;

/**
 * Рёбра панели в ЛСК панели (контур лежит в плоскости XY, выдавливание по Z).
 *
 * В Базисе вспомогательное построение (параллельная линия) строится ОТ РЕБРА
 * элемента, а не от поверхности: ребро задаёт НАПРАВЛЕНИЕ линии, а отступ
 * отсчитывается перпендикулярно ребру.
 *
 * kind: 'contour-bottom' | 'contour-top' | 'vertical'
 * poly — ломаная ребра в ЛСК (для дуг — аппроксимация отрезками).
 */
export function panelLocalEdges(node) {
  const p = node && node.panel;
  if (!p || !p.contour || !p.contour.elems) return [];
  const th = p.thickness || 0;
  const out = [];
  for (const e of p.contour.elems) {
    if (e.t === 'line') {
      const a = { x: e.p1.x, y: e.p1.y, z: 0 };
      const b = { x: e.p2.x, y: e.p2.y, z: 0 };
      out.push({ poly: [a, b], kind: 'contour-bottom' });
      out.push({
        poly: [{ x: a.x, y: a.y, z: th }, { x: b.x, y: b.y, z: th }],
        kind: 'contour-top',
      });
    } else if (e.t === 'arc') {
      const poly = arcPolyline(e, 12);
      if (poly.length >= 2) {
        out.push({ poly: poly.map(q => ({ x: q.x, y: q.y, z: 0 })), kind: 'contour-bottom' });
        out.push({ poly: poly.map(q => ({ x: q.x, y: q.y, z: th })), kind: 'contour-top' });
      }
    }
  }
  // вертикальные рёбра — в угловых точках контура
  for (const c of contourCorners(p.contour.elems)) {
    out.push({
      poly: [{ x: c.x, y: c.y, z: 0 }, { x: c.x, y: c.y, z: th }],
      kind: 'vertical',
    });
  }
  return out;
}

/** Аппроксимация дуги ломаной (n отрезков). */
export function arcPolyline(e, n = 12) {
  if (!e || !e.c) return [];
  const { a1, a2, r } = arcSweepRad(e);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a1 + (a2 - a1) * (i / n);
    pts.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
  }
  return pts;
}

/**
 * Направление ребра (ломаной) в точке: по ближайшему сегменту.
 * null — вырождено.
 */
export function polylineDirAt(poly, point) {
  if (!poly || poly.length < 2 || !point) return null;
  let best = null, bestD = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1];
    const d = pointSegDistance(point, a, b);
    if (d < bestD) { bestD = d; best = { a, b }; }
  }
  if (!best) return null;
  return vnorm(vsub(best.b, best.a));
}

/** Расстояние от точки до отрезка. */
export function pointSegDistance(p, a, b) {
  const ab = vsub(b, a);
  const l2 = vdot(ab, ab);
  if (!(l2 > 1e-12)) return vdist(p, a);
  const t = Math.max(0, Math.min(1, vdot(vsub(p, a), ab) / l2));
  const proj = vadd(a, vmul(ab, t));
  return vdist(p, proj);
}

/**
 * Ось смещения ПЕРПЕНДИКУЛЯРНО ребру, лежащая в плоскости экрана:
 * cross(dir, направление взгляда) — перпендикулярна ребру в 3D и «лежит»
 * на экране ⇒ смещение видно и ведётся курсором.
 * null — вырождено (ребро параллельно взгляду).
 */
export function edgeOffsetAxis(dir, camForward, toCam) {
  const d = vnorm(dir);
  const f = vnorm(camForward);
  if (!d || !f) return null;
  let a = vnorm(vcross(d, f));
  if (!a) {
    // ребро параллельно взгляду — берём перпендикуляр в плоскости экрана
    a = vnorm(vcross(d, toCam || f));
  }
  if (!a) return null;
  // сторона — «наружу» от материала: смотрим, с какой стороны ребра лежит
  // камера, и отодвигаем в противоположную (чтобы отступ увеличивал зазор).
  return a;
}

/** Проекция вектора на плоскость с нормалью n; null — проекция вырождена. */
export function projectOnPlane(v, n) {
  const nn = vnorm(n);
  if (!nn || !v) return null;
  const p = vsub(v, vmul(nn, vdot(v, nn)));
  return vnorm(p);
}

/**
 * Направление линии в плоскости грани: проекция направления «вправо экрана»
 * на плоскость грани. Если грань ребра к экрану — берём «вверх экрана»,
 * затем — любое направление в плоскости (грань всегда даёт направление).
 */
export function faceInPlaneDir(normal, viewRight, viewUp) {
  const n = vnorm(normal);
  if (!n) return null;
  const d1 = projectOnPlane(viewRight, n);
  if (d1) return d1;
  const d2 = projectOnPlane(viewUp, n);
  if (d2) return d2;
  const axis = Math.abs(n.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  return projectOnPlane(axis, n);
}

/** Точка, смещённая от грани на offset мм вдоль нормали (знак — сторона). */
export function offsetFromFace(point, normal, offset) {
  const n = vnorm(normal);
  if (!n) return vcopy(point);
  const d = Number(offset);
  return vadd(point, vmul(n, isFinite(d) ? d : 0));
}

/** Длина построения: заданная или «бесконечная» (INFINITE_LENGTH). */
export function auxLength(length) {
  const L = Number(length);
  if (isFinite(L) && L > 1e-6) return L;
  return INFINITE_LENGTH;
}

/**
 * Прямая, параллельная грани: лежит в плоскости, смещённой от грани
 * на offset мм вдоль нормали. Направление — в плоскости грани.
 * Длина — «бесконечная» (INFINITE_LENGTH), если длина не задана.
 */
export function faceParallelSegment(face, opts = {}) {
  const n = vnorm(face && face.normal);
  if (!n) return null;
  const dir = faceInPlaneDir(n, opts.viewRight, opts.viewUp);
  if (!dir) return null;
  const c = offsetFromFace(face.point, n, opts.offset);
  const h = vmul(dir, auxLength(opts.length) / 2);
  return { p1: vsub(c, h), p2: vadd(c, h), dir, normal: n, center: c };
}

/**
 * Прямая, перпендикулярная грани: идёт от точки грани вдоль нормали
 * (наружу от материала). Длина — «бесконечная», если не задана.
 */
export function facePerpSegment(face, opts = {}) {
  const n = vnorm(face && face.normal);
  if (!n) return null;
  const c = offsetFromFace(face.point, n, opts.offset);
  const L = auxLength(opts.length);
  return { p1: vcopy(c), p2: vadd(c, vmul(n, L)), dir: n, normal: n, center: c };
}

/**
 * Прямые под углом к грани: угол отсчитывается ОТ ПЛОСКОСТИ грани
 * (0° — в плоскости грани, 90° — перпендикулярно ей).
 * При ненулевом угле — две прямые (±угол), как в Базисе.
 */
export function faceAngleSegments(face, opts = {}) {
  const n = vnorm(face && face.normal);
  if (!n) return [];
  const u = faceInPlaneDir(n, opts.viewRight, opts.viewUp);
  if (!u) return [];
  const c = offsetFromFace(face.point, n, opts.offset);
  const a = (Number(opts.angle) || 0) * Math.PI / 180;
  const signs = Math.abs(a) < 1e-9 ? [1] : [1, -1];
  const out = [];
  for (const s of signs) {
    const dir = vnorm(vadd(vmul(u, Math.cos(a)), vmul(n, Math.sin(a) * s)));
    if (!dir) continue;
    const h = vmul(dir, auxLength(opts.length) / 2);
    out.push({ p1: vsub(c, h), p2: vadd(c, h), dir, normal: n, center: c });
  }
  return out;
}

/**
 * Точка пересечения плоскостей двух граней; cursor — точка рядом с курсором,
 * тогда берётся ближайшая к ней точка на линии пересечения (ребре).
 * null — плоскости параллельны (пересечения нет).
 */
export function faceEdgePoint(face1, face2, cursor) {
  const n1 = vnorm(face1 && face1.normal);
  const n2 = vnorm(face2 && face2.normal);
  if (!n1 || !n2) return null;
  const c = vdot(n1, n2);
  const den = 1 - c * c;
  if (den < 1e-9) return null;                                  // плоскости параллельны
  const k = vdot(n2, vsub(face1.point, face2.point));
  const alpha = k * c / den;
  const beta = -k / den;
  const x0 = vadd(face1.point, vadd(vmul(n1, alpha), vmul(n2, beta)));
  const d = vnorm(vcross(n1, n2));
  if (!d || !cursor) return x0;
  return vadd(x0, vmul(d, vdot(vsub(cursor, x0), d)));
}

/**
 * Биссектриса угла между двумя гранями: направление — сумма нормалей
 * (равные углы к обеим граням), точка — на ребре (пересечении плоскостей).
 */
export function faceBisectorSegment(face1, face2, opts = {}) {
  const n1 = vnorm(face1 && face1.normal);
  const n2 = vnorm(face2 && face2.normal);
  if (!n1 || !n2) return null;
  let dir = vnorm(vadd(n1, n2));
  if (!dir) dir = vnorm(vsub(n1, n2));
  if (!dir) return null;
  const c = faceEdgePoint(face1, face2, opts.cursor) || vcopy(face1.point);
  const h = vmul(dir, auxLength(opts.length) / 2);
  return { p1: vsub(c, h), p2: vadd(c, h), dir, center: c };
}

/** Параллельная линия через точку (Базис §9.2.4 «Параллельные линии»). */
export function parallelSegment(base, through, opts = {}) {
  const d = vnorm(vsub(base.p2, base.p1));
  if (!d) return null;
  const L = segLength(base, opts.length);
  return { p1: vcopy(through), p2: vadd(through, vmul(d, L)) };
}

/**
 * Перпендикуляр к отрезку через точку (Базис §9.2.5 «Нормаль к элементу»).
 * В 3D перпендикуляр не единственен — направление берётся в рабочей плоскости
 * (нормаль opts.normal: грань детали, иначе — плоскость экрана).
 */
export function perpendicularSegment(base, through, opts = {}) {
  const d = vnorm(vsub(base.p2, base.p1));
  if (!d) return null;
  const n = planeNormal(d, opts.normal);
  if (!n) return null;
  const p = vnorm(vcross(n, d));
  if (!p) return null;
  const L = segLength(base, opts.length);
  return { p1: vcopy(through), p2: vadd(through, vmul(p, L)) };
}

/**
 * Линия под углом к опорному отрезку через точку (Базис §9.2.4).
 * Поворот направления на угол вокруг нормали рабочей плоскости.
 */
export function angleSegment(base, through, opts = {}) {
  const d = vnorm(vsub(base.p2, base.p1));
  if (!d) return null;
  const n = planeNormal(d, opts.normal);
  if (!n) return null;
  const a = (opts.angle || 0) * Math.PI / 180;
  const dir = vnorm(vadd(vmul(d, Math.cos(a)), vmul(vcross(n, d), Math.sin(a))));
  if (!dir) return null;
  const L = segLength(base, opts.length);
  return { p1: vcopy(through), p2: vadd(through, vmul(dir, L)) };
}

/**
 * Линии под углом ±a к опорному отрезку — как в БАЗИС: при a ≠ 0 строятся
 * две прямые (со знаком ±), при a = 0 — одна (параллельная опорной).
 */
export function angleSegments(base, through, opts = {}) {
  const a = opts.angle || 0;
  const one = angleSegment(base, through, Object.assign({}, opts, { angle: a }));
  if (!one) return [];
  if (Math.abs(a) < 1e-9) return [one];
  const two = angleSegment(base, through, Object.assign({}, opts, { angle: -a }));
  return two ? [one, two] : [one];
}

/** Ближайшие точки двух прямых (p1+t·d1, p2+s·d2); null — параллельны. */
export function closestOnLines(p1, d1, p2, d2) {
  const w0 = vsub(p1, p2);
  const a = vdot(d1, d1), b = vdot(d1, d2), c = vdot(d2, d2);
  const d = vdot(d1, w0), e = vdot(d2, w0);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-9) return null;
  const t = (b * e - c * d) / den;
  const s = (a * e - b * d) / den;
  const P = vadd(p1, vmul(d1, t));
  const Q = vadd(p2, vmul(d2, s));
  return { t, s, p1: P, p2: Q, dist: vdist(P, Q), point: vlerp(P, Q, 0.5) };
}

/** Луч от вершины V вдоль отрезка (к его середине). */
function rayFrom(seg, V) {
  const mid = vlerp(seg.p1, seg.p2, 0.5);
  let d = vnorm(vsub(mid, V));
  if (!d) {
    d = vnorm(vsub(seg.p2, seg.p1));
    if (d && vdist(seg.p2, V) < vdist(seg.p1, V)) d = vmul(d, -1);
  }
  return d;
}

/**
 * Биссектриса угла между двумя отрезками (Базис §9.2.4 «Биссектриса»).
 * Вершина: общий конец отрезков, иначе — точка пересечения прямых,
 * иначе — середина между серединами отрезков (вырожденный случай).
 * Возвращает {vertex, dir, r1, r2} — dir единичный вектор биссектрисы.
 */
export function bisectorInfo(seg1, seg2, tol = 0.1) {
  const d1 = vnorm(vsub(seg1.p2, seg1.p1));
  const d2 = vnorm(vsub(seg2.p2, seg2.p1));
  if (!d1 || !d2) return null;
  const e1 = [seg1.p1, seg1.p2];
  const e2 = [seg2.p1, seg2.p2];
  let V = null, r1 = null, r2 = null;
  for (let i = 0; i < 2 && !V; i++) {
    for (let j = 0; j < 2; j++) {
      if (vdist(e1[i], e2[j]) > tol) continue;
      V = vcopy(e1[i]);
      r1 = vnorm(vsub(e1[1 - i], e1[i]));
      r2 = vnorm(vsub(e2[1 - j], e2[j]));
      break;
    }
  }
  if (!V) {
    const cl = closestOnLines(seg1.p1, d1, seg2.p1, d2);
    if (cl && cl.dist <= tol) {
      V = cl.point;
      r1 = rayFrom(seg1, V);
      r2 = rayFrom(seg2, V);
    }
  }
  if (!V) {
    V = vlerp(vlerp(seg1.p1, seg1.p2, 0.5), vlerp(seg2.p1, seg2.p2, 0.5), 0.5);
    r1 = d1;
    r2 = d2;
  }
  if (!r1 || !r2) return null;
  let dir = vnorm(vadd(r1, r2));
  if (!dir) dir = vnorm(vsub(r1, r2));
  if (!dir) return null;
  return { vertex: V, dir, r1, r2 };
}

/** Отрезок-биссектриса: от вершины угла в направлении биссектрисы. */
export function bisectorSegment(seg1, seg2, opts = {}) {
  const info = bisectorInfo(seg1, seg2, opts.tol);
  if (!info) return null;
  const L = segLength(seg1, opts.length);
  return { p1: vcopy(info.vertex), p2: vadd(info.vertex, vmul(info.dir, L)) };
}

/* ─────────────────────── узлы панели (углы и центры) ───────────────────────
 *
 * Интерактив построений работает не только с гранями, но и с УЗЛАМИ детали:
 * угловыми точками контура и центральными точками (центр контура, центр
 * габарита). Здесь — чистая геометрия: контур панели → точки в ЛСК панели,
 * дерево модели → мировая рамка узла → точки в мире.
 */

/** Габарит контура в его локальной плоскости (X/Y), мм. */
export function contourBBox(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p) => {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  };
  for (const e of elems || []) {
    if (e.t === 'line') { add(e.p1); add(e.p2); }
    else if (e.t === 'arc') { add(e.p1); add(e.p2); add(e.c); }
    else if (e.t === 'circle') {
      add(e.c);
      add({ x: e.c.x + (e.r || 0), y: e.c.y });
      add({ x: e.c.x - (e.r || 0), y: e.c.y });
    }
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}

/**
 * Угловые точки контура: концы прямых и дуг, центры кругов.
 * Повторы (общая точка двух элементов) убираются.
 */
export function contourCorners(elems) {
  const out = [];
  const seen = new Set();
  const push = (p) => {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    const key = p.x.toFixed(2) + '|' + p.y.toFixed(2);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x: p.x, y: p.y });
  };
  for (const e of elems || []) {
    if (e.t === 'line') { push(e.p1); push(e.p2); }
    else if (e.t === 'arc') { push(e.p1); push(e.p2); }
    else if (e.t === 'circle') push(e.c);
  }
  return out;
}

/** Многоугольник внешней цепочки контура (дуги — по трём точкам). */
function outerPolygon(elems) {
  const chains = chainElems((elems || []).filter(e => e.t !== 'list'));
  let outer = null, best = -1;
  for (const ch of chains) {
    const a = Math.abs(chainArea(ch.elems));
    if (a > best) { best = a; outer = ch; }
  }
  if (!outer) return null;
  const pts = [];
  for (const e of outer.elems) {
    if (e.t === 'line') { pts.push(e.p1, e.p2); }
    else if (e.t === 'arc') {
      const { a1, a2, r } = arcSweepRad(e);
      const am = (a1 + a2) / 2;
      pts.push(e.p1, { x: e.c.x + r * Math.cos(am), y: e.c.y + r * Math.sin(am) }, e.p2);
    } else if (e.t === 'circle') {
      pts.push({ x: e.c.x + (e.r || 0), y: e.c.y }, { x: e.c.x - (e.r || 0), y: e.c.y });
    }
  }
  return pts.length >= 3 ? pts : null;
}

/** Центр контура — центроид внешней цепочки по площади. */
export function contourCentroid(elems) {
  const pts = outerPolygon(elems);
  if (!pts) return null;
  let s = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const cr = p.x * q.y - q.x * p.y;
    s += cr;
    cx += (p.x + q.x) * cr;
    cy += (p.y + q.y) * cr;
  }
  if (Math.abs(s) < 1e-9) return null;
  return { x: cx / (3 * s), y: cy / (3 * s) };
}

/**
 * Узлы панели в ЛСК панели (контур лежит в плоскости XY, выдавливание по Z):
 *   kind 'corner'        — угловая точка контура;
 *   kind 'contour-center' — центральная точка контура;
 *   kind 'box-center'    — центральная точка габарита (по толщине — середина).
 */
export function panelLocalNodes(node) {
  const p = node && node.panel;
  if (!p || !p.contour || !p.contour.elems) return [];
  const elems = p.contour.elems;
  const out = [];
  for (const c of contourCorners(elems)) out.push({ p: { x: c.x, y: c.y, z: 0 }, kind: 'corner' });
  const cc = contourCentroid(elems);
  if (cc) out.push({ p: { x: cc.x, y: cc.y, z: 0 }, kind: 'contour-center' });
  const bb = contourBBox(elems);
  if (bb) {
    const th = p.thickness || 0;
    out.push({ p: { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2, z: th / 2 }, kind: 'box-center' });
  }
  return out;
}

/**
 * Мировая рамка узла в дереве: накопленные позиция и кватернион
 * (позиции узлов — локальные, см. docs/agents/bodies.md).
 * null — узел не найден в дереве.
 */
export function worldFrame(root, target) {
  if (!root || !target) return null;
  const walk = (n, pq, pp) => {
    const q = quatMul(pq, quatArr(n.quat));
    const pos = n.pos || { x: 0, y: 0, z: 0 };
    const r = quatRot(pq, [pos.x || 0, pos.y || 0, pos.z || 0]);
    const p = { x: r[0] + pp.x, y: r[1] + pp.y, z: r[2] + pp.z };
    if (n === target) return { p, q };
    for (const c of n.children || []) {
      const res = walk(c, q, p);
      if (res) return res;
    }
    return null;
  };
  return walk(root, [0, 0, 0, 1], { x: 0, y: 0, z: 0 });
}

/** Точка ЛСК → мировая (по накопленной рамке). */
export function localToWorld(frame, p) {
  if (!frame) return vcopy(p);
  const r = quatRot(frame.q, [p.x || 0, p.y || 0, p.z || 0]);
  return { x: r[0] + frame.p.x, y: r[1] + frame.p.y, z: r[2] + frame.p.z };
}

/** Узлы панели в мировых координатах: [{point, kind}]. */
export function panelWorldNodes(root, node) {
  const local = panelLocalNodes(node);
  if (!local.length) return [];
  const frame = worldFrame(root, node);
  return local.map(n => ({ point: localToWorld(frame, n.p), kind: n.kind }));
}

/* ─────────────────────── смещение «от грани» ─────────────────────── */

/**
 * Нормаль, повёрнутая в сторону камеры: camForward — направление взгляда
 * камеры (вглубь сцены), поэтому «к камере» — это dot(n, camForward) < 0.
 */
export function normalTowardView(normal, camForward) {
  const n = vnorm(normal);
  if (!n) return null;
  const f = vnorm(camForward);
  if (!f) return n;
  return vdot(n, f) > 0 ? vmul(n, -1) : n;
}

/**
 * Перпендикуляр к направлению d, направленный к камере
 * (towardCamera — направление НА камеру). null — вырождено.
 */
export function cameraSidePerp(d, towardCamera) {
  const dir = vnorm(d);
  const f = vnorm(towardCamera);
  if (!dir || !f) return null;
  const e = vnorm(vsub(f, vmul(dir, vdot(dir, f))));
  if (e) return e;
  return vnorm(vcross(dir, { x: 0, y: 1, z: 0 })) || vnorm(vcross(dir, { x: 1, y: 0, z: 0 }));
}

/**
 * Смещение от грани, ведомое курсором: знаковое расстояние от опорной точки
 * до экранной точки курсора вдоль оси смещения (перпендикулярно грани).
 */
export function cursorOffsetValue(anchor, axis, screenPoint) {
  const a = vnorm(axis);
  if (!a || !screenPoint || !anchor) return 0;
  return vdot(vsub(screenPoint, anchor), a);
}

/* ─────────────────────── бесконечная вспомогательная линия ─────────────────────── */

/**
 * Узел «условно бесконечной» линии (тип line3d, как читает src/build.js):
 *   pos     — опорная точка (СЕРЕДИНА линии, ЛСК узла = мировые оси);
 *   body.line = {p1: −dir·L/2, p2: +dir·L/2} — линия СИММЕТРИЧНА относительно
 *     опорной точки (требование пользователя: «старт должен быть в середине
 *     линии, чтобы равноудаляться от точки клика»);
 *   line3d.infinite = true — признак бесконечной линии: концов нет,
 *   длину не править, можно только сместить положение или удалить узел.
 */
export function infiniteLineNode(anchor, dir, opts = {}) {
  const d = vnorm(dir);
  if (!d) return null;
  const L = auxLength(opts.length);
  const h = vmul(d, L / 2);
  return {
    type: 'line3d',
    name: opts.name || 'Линия',
    pos: vcopy(anchor),
    quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { line: { p1: { x: -h.x, y: -h.y, z: -h.z }, p2: { x: h.x, y: h.y, z: h.z } } },
    line3d: { infinite: true, dir: { x: d.x, y: d.y, z: d.z } },
  };
}
