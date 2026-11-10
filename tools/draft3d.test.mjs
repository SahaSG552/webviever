import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  vadd, vsub, vmul, vdot, vcross, vnorm, vlen, vdist,
  quatFromBasis, planeNormal, sizeFrame, sizeSide,
  size3dNode, line3dNode,
  parallelSegment, perpendicularSegment, angleSegment, angleSegments,
  bisectorInfo, bisectorSegment, closestOnLines,
  projectOnPlane, faceInPlaneDir, offsetFromFace, auxLength,
  faceParallelSegment, facePerpSegment, faceAngleSegments,
  faceEdgePoint, faceBisectorSegment, INFINITE_LENGTH,
  contourBBox, contourCorners, contourCentroid,
  panelLocalNodes, worldFrame, panelWorldNodes,
  normalTowardView, cameraSidePerp, cursorOffsetValue, infiniteLineNode,
  panelLocalEdges, polylineDirAt, edgeOffsetAxis, pointSegDistance,
} from '../src/draft3d/geom.js';
import { quatRot } from '../src/b3d/xform.js';

const EPS = 1e-9;
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg || ''}: ${a} ≠ ${b}`);
const vnear = (a, b, msg, eps = 1e-6) => {
  assert.ok(Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps,
    `${msg || ''}: (${a.x},${a.y},${a.z}) ≠ (${b.x},${b.y},${b.z})`);
};
/** Угол между векторами, градусы. */
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, vdot(a, b) / (vlen(a) * vlen(b))))) * 180 / Math.PI;

/* ===================== векторы ===================== */

test('векторы: длина, скалярное и векторное произведение', () => {
  const a = { x: 3, y: 0, z: 0 };
  const b = { x: 0, y: 4, z: 0 };
  near(vlen(a), 3);
  near(vdot(a, b), 0);
  vnear(vcross(a, b), { x: 0, y: 0, z: 12 }, 'a×b');
  near(vdist(a, b), 5);
  const n = vnorm({ x: 0, y: 0, z: 5 });
  vnear(n, { x: 0, y: 0, z: 1 }, 'нормализация');
  assert.equal(vnorm({ x: 0, y: 0, z: 0 }), null, 'нулевой вектор не нормализуется');
});

/* ===================== кватернион ===================== */

test('кватернион из базиса: тождественный и поворот 90° вокруг Z', () => {
  const id = quatFromBasis({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 });
  near(id.x, 0, 'qx'); near(id.y, 0, 'qy'); near(id.z, 0, 'qz'); near(id.w, 1, 'qw');

  const c = Math.SQRT1_2;
  const rz = quatFromBasis({ x: 0, y: 1, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  near(rz.z, c, 'qz поворота');
  near(rz.w, c, 'qw поворота');
  // поворот переносит локальную X в мировую Y
  const r = quatRot([rz.x, rz.y, rz.z, rz.w], [1, 0, 0]);
  vnear({ x: r[0], y: r[1], z: r[2] }, { x: 0, y: 1, z: 0 }, 'поворот X→Y');
});

/* ===================== размер 3D ===================== */

test('размер 3D: длина, значение и отвод', () => {
  const p1 = { x: 0, y: 0, z: 0 };
  const p2 = { x: 300, y: 400, z: 0 };
  const node = size3dNode(p1, p2, { normal: { x: 0, y: 0, z: 1 }, len: 20, side: 1 });
  assert.equal(node.type, 'size3d');
  near(node.body.size, 500, 'размер');
  near(node.body.val, 500, 'значение = размер');
  near(node.body.len, 20, 'отвод');
  vnear(node.pos, p1, 'позиция узла = первая точка');
});

test('размер 3D: знак отвода задаёт сторону', () => {
  const p1 = { x: 0, y: 0, z: 0 };
  const p2 = { x: 100, y: 0, z: 0 };
  const a = size3dNode(p1, p2, { normal: { x: 0, y: 0, z: 1 }, len: 15, side: 1 });
  const b = size3dNode(p1, p2, { normal: { x: 0, y: 0, z: 1 }, len: 15, side: -1 });
  near(a.body.len, 15);
  near(b.body.len, -15);
  // отводы противоположны по знаку, но узлы разные
  assert.notEqual(a.quat.w, undefined);
});

test('размер 3D: базис ЛСК правоориентированный, X вдоль отрезка', () => {
  const p1 = { x: 10, y: 20, z: 30 };
  const p2 = { x: 110, y: 20, z: 30 };
  const f = sizeFrame(p1, p2, { x: 0, y: 0, z: 1 });
  assert.ok(f);
  vnear(f.X, { x: 1, y: 0, z: 0 }, 'X вдоль отрезка');
  near(vdot(f.X, f.Y), 0, 'X ⟂ Y');
  near(vdot(f.X, f.Z), 0, 'X ⟂ Z');
  near(vdot(f.Y, f.Z), 0, 'Y ⟂ Z');
  vnear(vcross(f.X, f.Y), f.Z, 'X × Y = Z (правоориентированный базис)');
  near(f.L, 100, 'длина по базису');
});

test('размер 3D: нормаль грани, не перпендикулярная отрезку, приводится к плоскости', () => {
  const p1 = { x: 0, y: 0, z: 0 };
  const p2 = { x: 100, y: 0, z: 0 };
  const f = sizeFrame(p1, p2, { x: 1, y: 0, z: 1 });   // нормаль «мимо» отрезка
  assert.ok(f);
  near(vdot(f.X, f.Z), 0, 'Z ортогонализована к X');
  near(vlen(f.Z), 1, 'Z единичная');
});

test('размер 3D: кватернион поворачивает локальную ось X вдоль отрезка', () => {
  const p1 = { x: 0, y: 0, z: 0 };
  const p2 = { x: 0, y: 80, z: 0 };
  const node = size3dNode(p1, p2, { normal: { x: 0, y: 0, z: 1 }, len: 10 });
  const r = quatRot([node.quat.x, node.quat.y, node.quat.z, node.quat.w], [1, 0, 0]);
  vnear({ x: r[0], y: r[1], z: r[2] }, { x: 0, y: 1, z: 0 }, 'локальная X → мировая Y');
});

test('размер 3D: выбор стороны отвода по «верху экрана»', () => {
  const p1 = { x: 0, y: 0, z: 0 };
  const p2 = { x: 100, y: 0, z: 0 };
  const f = sizeFrame(p1, p2, { x: 0, y: 0, z: 1 });
  // при нормали (0,0,1) и отрезке вдоль X ось Y = Z × X = (0,1,0)
  vnear(f.Y, { x: 0, y: 1, z: 0 }, 'ось отвода');
  assert.equal(sizeSide(f, { x: 0, y: 1, z: 0 }), 1, 'отвод вверх');
  assert.equal(sizeSide(f, { x: 0, y: -1, z: 0 }), -1, 'отвод вниз');
});

test('размер 3D: вырожденный отрезок не создаётся', () => {
  assert.equal(size3dNode({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }), null);
});

/* ===================== отрезок 3D ===================== */

test('отрезок 3D: точки отрезка — в ЛСК узла', () => {
  const p1 = { x: 5, y: 6, z: 7 };
  const p2 = { x: 5, y: 106, z: 7 };
  const node = line3dNode(p1, p2, { name: 'Параллельная' });
  assert.equal(node.type, 'line3d');
  assert.equal(node.name, 'Параллельная');
  vnear(node.pos, p1, 'pos = начало отрезка');
  vnear(node.body.line.p1, { x: 0, y: 0, z: 0 }, 'локальное начало');
  vnear(node.body.line.p2, { x: 0, y: 100, z: 0 }, 'локальный конец');
  near(node.quat.w, 1, 'кватернион единичный');
});

/* ===================== параллельная ===================== */

test('параллельная: направление совпадает с опорным, длина — как у опорного', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const through = { x: 20, y: 50, z: 10 };
  const seg = parallelSegment(base, through);
  assert.ok(seg);
  vnear(seg.p1, through, 'начинается в заданной точке');
  vnear(seg.p2, { x: 120, y: 50, z: 10 }, 'конец');
  const d = vnorm(vsub(seg.p2, seg.p1));
  const db = vnorm(vsub(base.p2, base.p1));
  near(ang(d, db), 0, 'параллельна опорной');
  near(vdist(seg.p1, seg.p2), 100, 'длина');
});

test('параллельная: заданная длина', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const seg = parallelSegment(base, { x: 0, y: 0, z: 0 }, { length: 40 });
  near(vdist(seg.p1, seg.p2), 40, 'длина построения');
});

/* ===================== перпендикуляр ===================== */

test('перпендикуляр: перпендикулярен опорному и лежит в рабочей плоскости', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const through = { x: 50, y: 20, z: 0 };
  const normal = { x: 0, y: 0, z: 1 };
  const seg = perpendicularSegment(base, through, { normal });
  assert.ok(seg);
  const d = vnorm(vsub(seg.p2, seg.p1));
  const db = vnorm(vsub(base.p2, base.p1));
  near(ang(d, db), 90, 'перпендикулярен');
  near(vdot(d, normal), 0, 'лежит в плоскости с нормалью');
  vnear(seg.p1, through, 'начинается в заданной точке');
  near(vdist(seg.p1, seg.p2), 100, 'длина по умолчанию — опорный отрезок');
});

test('перпендикуляр: без рабочей плоскости строится в экране', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 0, y: 100, z: 0 } };
  const seg = perpendicularSegment(base, { x: 0, y: 0, z: 0 }, { normal: { x: 0, y: 0, z: 1 } });
  const d = vnorm(vsub(seg.p2, seg.p1));
  near(vdot(d, { x: 0, y: 0, z: 1 }), 0, 'в плоскости экрана');
});

/* ===================== линия под углом ===================== */

test('линия под углом: угол к опорному отрезку равен заданному', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const through = { x: 0, y: 30, z: 0 };
  const normal = { x: 0, y: 0, z: 1 };
  const seg = angleSegment(base, through, { normal, angle: 30 });
  const d = vnorm(vsub(seg.p2, seg.p1));
  const db = vnorm(vsub(base.p2, base.p1));
  near(ang(d, db), 30, 'угол');
  near(vdot(d, normal), 0, 'в рабочей плоскости');
});

test('линия под углом: знак угла меняет сторону', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const through = { x: 0, y: 0, z: 0 };
  const normal = { x: 0, y: 0, z: 1 };
  const a = angleSegment(base, through, { normal, angle: 45 });
  const b = angleSegment(base, through, { normal, angle: -45 });
  const da = vnorm(vsub(a.p2, a.p1));
  const db = vnorm(vsub(b.p2, b.p1));
  near(vdot(da, db), 0, 'вперёд/назад — симметрично');
});

test('линия под углом: как в Базисе — при ненулевом угле две прямые', () => {
  const base = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const through = { x: 0, y: 0, z: 0 };
  const normal = { x: 0, y: 0, z: 1 };
  assert.equal(angleSegments(base, through, { normal, angle: 30 }).length, 2, 'две прямые ±30°');
  assert.equal(angleSegments(base, through, { normal, angle: 0 }).length, 1, 'при 0° — одна прямая');
});

/* ===================== биссектриса ===================== */

test('биссектриса: делит угол между отрезками пополам', () => {
  const s1 = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const s2 = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 0, y: 100, z: 0 } };
  const seg = bisectorSegment(s1, s2);
  assert.ok(seg);
  vnear(seg.p1, { x: 0, y: 0, z: 0 }, 'вершина — общий конец');
  const d = vnorm(vsub(seg.p2, seg.p1));
  near(ang(d, { x: 1, y: 0, z: 0 }), 45, 'половина угла к первому лучу');
  near(ang(d, { x: 0, y: 1, z: 0 }), 45, 'половина угла ко второму лучу');
  near(vdist(seg.p1, seg.p2), 100, 'длина по умолчанию — длина первого отрезка');
});

test('биссектриса: общий конец в другом порядке', () => {
  const s1 = { p1: { x: 100, y: 0, z: 0 }, p2: { x: 0, y: 0, z: 0 } };
  const s2 = { p1: { x: 0, y: 100, z: 0 }, p2: { x: 0, y: 0, z: 0 } };
  const info = bisectorInfo(s1, s2);
  assert.ok(info);
  vnear(info.vertex, { x: 0, y: 0, z: 0 }, 'вершина');
  near(ang(info.dir, { x: 1, y: 0, z: 0 }), 45, 'внутренняя биссектриса');
});

test('биссектриса: отрезки без общей вершины — по пересечению прямых', () => {
  const s1 = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const s2 = { p1: { x: 50, y: -50, z: 0 }, p2: { x: 50, y: 50, z: 0 } };
  const info = bisectorInfo(s1, s2);
  assert.ok(info);
  vnear(info.vertex, { x: 50, y: 0, z: 0 }, 'точка пересечения');
  near(ang(info.dir, { x: 1, y: 0, z: 0 }), 45, 'биссектриса');
});

test('биссектриса: вырожденный случай не падает', () => {
  const s1 = { p1: { x: 0, y: 0, z: 0 }, p2: { x: 100, y: 0, z: 0 } };
  const s2 = { p1: { x: 0, y: 10, z: 0 }, p2: { x: 100, y: 10, z: 0 } };  // параллельны
  const info = bisectorInfo(s1, s2);
  assert.ok(info, 'вершина между отрезками');
  near(ang(info.dir, { x: 1, y: 0, z: 0 }), 0, 'биссектриса параллельных отрезков');
});

/* ===================== вспомогательное ===================== */

test('ближайшие точки прямых: пересечение и параллельность', () => {
  const cl = closestOnLines({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 50, y: -50, z: 0 }, { x: 0, y: 1, z: 0 });
  assert.ok(cl);
  near(cl.dist, 0, 'расстояние между прямыми');
  vnear(cl.point, { x: 50, y: 0, z: 0 }, 'точка пересечения');
  assert.equal(closestOnLines({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }), null);
});

test('нормаль рабочей плоскости: ортогонализуется к направлению', () => {
  const d = vnorm({ x: 1, y: 1, z: 0 });
  const n = planeNormal(d, { x: 0, y: 0, z: 1 });
  assert.ok(n);
  near(vdot(n, d), 0, 'нормаль ⟂ направлению');
  near(vlen(n), 1, 'единичная');
  // параллельная нормаль не годится — подбирается другая
  const n2 = planeNormal({ x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  assert.ok(n2 && Math.abs(vdot(n2, { x: 1, y: 0, z: 0 })) < 1e-9);
});

/* ===================== построения ПО ГРАНИ ===================== */

/** Грань: точка на ней + мировая нормаль. */
const face = (point, normal) => ({ point, normal });
/** Вид: «вправо экрана» и «вверх экрана». */
const VIEW = { viewRight: { x: 1, y: 0, z: 0 }, viewUp: { x: 0, y: 1, z: 0 } };

test('по грани: проекция на плоскость и направление в плоскости грани', () => {
  const n = { x: 0, y: 0, z: 1 };
  vnear(projectOnPlane({ x: 1, y: 0, z: 0 }, n), { x: 1, y: 0, z: 0 }, 'проекция «вправо»');
  assert.equal(projectOnPlane({ x: 0, y: 0, z: 5 }, n), null, 'вдоль нормали проекция вырождена');
  // «вправо экрана» лежит в плоскости грани — берём его
  vnear(faceInPlaneDir(n, VIEW.viewRight, VIEW.viewUp), { x: 1, y: 0, z: 0 }, 'направление в плоскости');
  // грань ребра к экрану: «вправо» вырождено — берём «вверх»
  vnear(faceInPlaneDir({ x: 1, y: 0, z: 0 }, VIEW.viewRight, VIEW.viewUp),
    { x: 0, y: 1, z: 0 }, 'запасное направление');
});

test('по грани: параллельная прямая лежит в плоскости грани и следует за точкой', () => {
  const f = face({ x: 10, y: 20, z: 0 }, { x: 0, y: 0, z: 1 });
  const seg = faceParallelSegment(f, Object.assign({ length: 100 }, VIEW));
  assert.ok(seg);
  near(vdist(seg.p1, seg.p2), 100, 'длина построения');
  near(seg.p1.z, 0, 'лежит в плоскости грани');
  near(seg.p2.z, 0, 'лежит в плоскости грани');
  // прямая параллельна плоскости грани: её направление ⟂ нормали
  const d = vnorm(vsub(seg.p2, seg.p1));
  near(vdot(d, { x: 0, y: 0, z: 1 }), 0, 'направление в плоскости грани');
  // проходит через точку грани
  const u = vnorm(vsub(seg.p2, seg.p1));
  const w = vsub({ x: 10, y: 20, z: 0 }, seg.p1);
  near(vdot(w, vnorm(vcross(u, { x: 0, y: 0, z: 1 }))), 0, 'точка грани лежит на прямой');
});

test('по грани: смещение от грани — на заданное расстояние (знак задаёт сторону)', () => {
  const f = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const a = faceParallelSegment(f, Object.assign({ offset: 50 }, VIEW));
  near(a.p1.z, 50, 'смещение 50 мм от грани');
  near(a.p2.z, 50, 'смещение 50 мм от грани');
  const b = faceParallelSegment(f, Object.assign({ offset: -50 }, VIEW));
  near(b.p1.z, -50, 'отрицательное смещение — другая сторона');
  // чистое смещение точки вдоль нормали
  vnear(offsetFromFace({ x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: 1 }, 10), { x: 1, y: 2, z: 13 }, 'смещение точки');
});

test('по грани: длина по умолчанию — бесконечная (максимальная)', () => {
  near(auxLength(0), INFINITE_LENGTH, 'без длины — бесконечная');
  near(auxLength(120), 120, 'заданная длина');
  const f = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const seg = faceParallelSegment(f, VIEW);
  near(vdist(seg.p1, seg.p2), INFINITE_LENGTH, 'длина прямой по грани');
});

test('по грани: перпендикуляр идёт вдоль нормали грани', () => {
  const f = face({ x: 5, y: 6, z: 7 }, { x: 0, y: 0, z: 1 });
  const seg = facePerpSegment(f, Object.assign({ length: 40 }, VIEW));
  assert.ok(seg);
  vnear(seg.p1, { x: 5, y: 6, z: 7 }, 'начинается в точке грани');
  vnear(seg.p2, { x: 5, y: 6, z: 47 }, 'идёт по нормали');
  near(vdist(seg.p1, seg.p2), 40, 'длина');
  // смещение — тоже вдоль нормали
  const s = facePerpSegment(f, Object.assign({ length: 40, offset: 10 }, VIEW));
  near(s.p1.z, 17, 'смещение вдоль нормали');
});

test('по грани: линия под углом — угол отсчитывается от плоскости грани', () => {
  const f = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const segs = faceAngleSegments(f, Object.assign({ angle: 30, length: 100 }, VIEW));
  assert.equal(segs.length, 2, 'при ненулевом угле — две прямые');
  for (const s of segs) {
    const d = vnorm(vsub(s.p2, s.p1));
    const toPlane = Math.asin(Math.abs(vdot(d, { x: 0, y: 0, z: 1 }))) * 180 / Math.PI;
    near(toPlane, 30, 'угол от плоскости грани');
    near(vdist(s.p1, s.p2), 100, 'длина');
  }
  // нулевой угол — одна прямая в плоскости грани
  const one = faceAngleSegments(f, Object.assign({ angle: 0, length: 100 }, VIEW));
  assert.equal(one.length, 1, 'при 0° — одна прямая');
  near(one[0].p1.z, 0, 'в плоскости грани');
});

test('по грани: биссектриса двух граней — равные углы к обеим, точка на ребре', () => {
  const f1 = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });   // грань «сверху»
  const f2 = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });   // грань «спереди»
  const seg = faceBisectorSegment(f1, f2, { length: 100 });
  assert.ok(seg);
  // начало — на шаг назад от ребра по направлению биссектрисы (0,1,1)/√2
  vnear(seg.p1, { x: 0, y: -35.355339, z: -35.355339 }, 'точка на ребре (начало — половина длины назад)');
  near(vdist(seg.p1, seg.p2), 100, 'длина');
  const d = vnorm(vsub(seg.p2, seg.p1));
  near(ang(d, { x: 0, y: 0, z: 1 }), 45, 'равный угол к первой грани');
  near(ang(d, { x: 0, y: 1, z: 0 }), 45, 'равный угол ко второй грани');
});

test('по грани: пересечение плоскостей граней (ребро) и ближайшая точка к курсору', () => {
  const f1 = face({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });   // плоскость z = 0
  const f2 = face({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 });   // плоскость y = 5
  vnear(faceEdgePoint(f1, f2), { x: 0, y: 5, z: 0 }, 'ребро');
  vnear(faceEdgePoint(f1, f2, { x: 30, y: 5, z: 0 }), { x: 30, y: 5, z: 0 }, 'точка у курсора');
  // параллельные грани — пересечения нет
  assert.equal(faceEdgePoint(f1, face({ x: 0, y: 0, z: 9 }, { x: 0, y: 0, z: 1 })), null);
});

/* ===================== узлы панели (углы и центры) ===================== */

/** Панель 400×300×16 с прямоугольным контуром. */
function panel() {
  return {
    type: 'panel',
    name: 'Боковина',
    uid: 'p1',
    pos: { x: 0, y: 0, z: 0 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    gsize: { x: 400, y: 300, z: 16 },
    panel: {
      thickness: 16,
      contour: {
        ccw: true,
        elems: [
          { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
          { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 300 } },
          { t: 'line', p1: { x: 400, y: 300 }, p2: { x: 0, y: 300 } },
          { t: 'line', p1: { x: 0, y: 300 }, p2: { x: 0, y: 0 } },
        ],
      },
    },
  };
}

test('контур: габарит, угловые точки и центр', () => {
  const n = panel();
  const elems = n.panel.contour.elems;
  const bb = contourBBox(elems);
  near(bb.x0, 0, 'габарит: начало X');
  near(bb.y0, 0, 'габарит: начало Y');
  near(bb.x1, 400, 'габарит: конец X');
  near(bb.y1, 300, 'габарит: конец Y');
  const corners = contourCorners(elems);
  assert.equal(corners.length, 4, 'четыре угловые точки (без повторов): ' + JSON.stringify(corners));
  const cc = contourCentroid(elems);
  near(cc.x, 200, 'центр контура X');
  near(cc.y, 150, 'центр контура Y');
});

test('панель: узлы детали — углы контура, центр контура и центр габарита', () => {
  const n = panel();
  const list = panelLocalNodes(n);
  const kinds = list.map(x => x.kind);
  assert.equal(kinds.filter(k => k === 'corner').length, 4, 'четыре угловые точки');
  assert.equal(kinds.filter(k => k === 'contour-center').length, 1, 'центр контура');
  assert.equal(kinds.filter(k => k === 'box-center').length, 1, 'центр габарита');
  const cc = list.find(x => x.kind === 'contour-center');
  vnear(cc.p, { x: 200, y: 150, z: 0 }, 'центр контура в плоскости контура');
  const bc = list.find(x => x.kind === 'box-center');
  vnear(bc.p, { x: 200, y: 150, z: 8 }, 'центр габарита — посередине по толщине');
});

test('мировая рамка узла: позиции локальные, накапливаются по дереву', () => {
  const n = panel();
  const root = { type: 'model', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [] };
  const parent = {
    type: 'block', pos: { x: 100, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [n],
  };
  root.children.push(parent);
  const f = worldFrame(root, n);
  assert.ok(f, 'рамка найдена');
  vnear(f.p, { x: 100, y: 0, z: 0 }, 'позиция узла сложена с позицией родителя');
  // угол контура панели — в мире
  const w = panelWorldNodes(root, n);
  const corner = w.find(x => x.kind === 'corner' && x.point.x === 100 && x.point.y === 0);
  assert.ok(corner, 'угловая точка в мировых координатах: ' + JSON.stringify(w.map(x => x.point)));
  assert.equal(worldFrame(root, { type: 'panel' }), null, 'чужой узел не найден');
});

/* ===================== смещение «от грани» ===================== */

test('смещение от грани: нормаль поворачивается в сторону камеры', () => {
  const fwd = { x: 0, y: 0, z: -1 };            // камера смотрит вглубь сцены (-Z)
  const n = normalTowardView({ x: 0, y: 0, z: 1 }, fwd);
  vnear(n, { x: 0, y: 0, z: 1 }, 'нормаль уже смотрит на камеру — не переворачиваем');
  const n2 = normalTowardView({ x: 0, y: 0, z: -1 }, fwd);
  vnear(n2, { x: 0, y: 0, z: 1 }, 'нормаль от камеры — переворачиваем');
});

test('смещение от грани: перпендикуляр к линии — в сторону камеры', () => {
  const toCam = { x: 0, y: 0, z: 1 };
  const e = cameraSidePerp({ x: 1, y: 0, z: 0 }, toCam);
  vnear(e, { x: 0, y: 0, z: 1 }, 'перпендикуляр смотрит на камеру');
  assert.equal(cameraSidePerp({ x: 0, y: 0, z: 0 }, toCam), null, 'вырожденное направление');
});

test('смещение от грани: значение — проекция экранной точки курсора на ось', () => {
  const anchor = { x: 0, y: 0, z: 0 };
  const axis = { x: 0, y: 0, z: 1 };
  near(cursorOffsetValue(anchor, axis, { x: 10, y: 10, z: 30 }), 30, 'смещение по оси');
  near(cursorOffsetValue(anchor, axis, { x: 10, y: 10, z: -30 }), -30, 'знак смещения');
  near(cursorOffsetValue(anchor, axis, { x: 10, y: 10, z: 0 }), 0, 'курсор в плоскости грани');
});

/* ===================== бесконечная вспомогательная линия ===================== */

test('бесконечная линия: узел line3d с признаком infinite, середина — в опорной точке', () => {
  const node = infiniteLineNode({ x: 10, y: 20, z: 30 }, { x: 1, y: 0, z: 0 }, { name: 'Параллельная' });
  assert.ok(node);
  assert.equal(node.type, 'line3d');
  assert.equal(node.name, 'Параллельная');
  assert.ok(node.line3d.infinite === true, 'признак бесконечной линии');
  vnear(node.pos, { x: 10, y: 20, z: 30 }, 'опорная точка = позиция узла');
  const H = INFINITE_LENGTH / 2;
  vnear(node.body.line.p1, { x: -H, y: 0, z: 0 }, 'начало — на половину длины «позади» опорной точки');
  vnear(node.body.line.p2, { x: H, y: 0, z: 0 }, 'конец — на половину длины «вперёд»');
  const mid = {
    x: (node.body.line.p1.x + node.body.line.p2.x) / 2,
    y: (node.body.line.p1.y + node.body.line.p2.y) / 2,
    z: (node.body.line.p1.z + node.body.line.p2.z) / 2,
  };
  vnear(mid, { x: 0, y: 0, z: 0 }, 'опорная точка — СЕРЕДИНА линии (равноудаляться от клика)');
  assert.ok(INFINITE_LENGTH >= 10000, 'линия максимально длинная (>= 10 м) — по ней строят другие объекты');
  assert.equal(infiniteLineNode({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), null, 'вырожденное направление');
});

/* ===================== РЁБРА ПАНЕЛИ ===================== */

const panelWithContour = () => ({
  type: 'panel', name: 'Боковина', uid: 'p1',
  pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
  panel: {
    thickness: 16,
    contour: {
      ccw: true,
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
        { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 300 } },
        { t: 'line', p1: { x: 400, y: 300 }, p2: { x: 0, y: 300 } },
        { t: 'line', p1: { x: 0, y: 300 }, p2: { x: 0, y: 0 } },
      ],
    },
  },
});

test('рёбра панели: контур снизу/сверху + вертикальные', () => {
  const edges = panelLocalEdges(panelWithContour());
  const bottom = edges.filter(e => e.kind === 'contour-bottom');
  const top = edges.filter(e => e.kind === 'contour-top');
  const vert = edges.filter(e => e.kind === 'vertical');
  assert.equal(bottom.length, 4, '4 ребра контура снизу');
  assert.equal(top.length, 4, '4 ребра контура сверху');
  assert.equal(vert.length, 4, '4 вертикальных ребра');
  // нижнее ребро лежит в z=0, верхнее — в z=толщина
  assert.ok(bottom.every(e => e.poly.every(p => p.z === 0)));
  assert.ok(top.every(e => e.poly.every(p => p.z === 16)));
});

test('рёбра панели: у панели без контура рёбер нет', () => {
  assert.deepEqual(panelLocalEdges({ type: 'panel', uid: 'x' }), []);
});

test('направление ребра в точке — по ближайшему сегменту ломаной', () => {
  const poly = [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 100, y: 100, z: 0 }];
  vnear(polylineDirAt(poly, { x: 50, y: 0, z: 0 }), { x: 1, y: 0, z: 0 }, 'на первом сегменте');
  vnear(polylineDirAt(poly, { x: 100, y: 50, z: 0 }), { x: 0, y: 1, z: 0 }, 'на втором сегменте');
  assert.equal(polylineDirAt([{ x: 0, y: 0, z: 0 }], { x: 1, y: 1, z: 0 }), null, 'вырожденная ломаная');
});

test('ось смещения перпендикулярна ребру и лежит в плоскости экрана', () => {
  const dir = { x: 1, y: 0, z: 0 };
  const camFwd = { x: 0, y: 0, z: -1 };        // взгляд вдоль −Z
  const axis = edgeOffsetAxis(dir, camFwd, { x: 0, y: 0, z: 1 });
  assert.ok(axis, 'ось построена');
  near(vdot(axis, dir), 0, 'ось перпендикулярна ребру');
  near(vdot(axis, camFwd), 0, 'ось лежит в плоскости экрана');
  near(vlen(axis), 1, 'ось единичная');
});

test('расстояние от точки до отрезка', () => {
  near(pointSegDistance({ x: 5, y: 5, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }), 5);
  near(pointSegDistance({ x: -5, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }), 5);
});
