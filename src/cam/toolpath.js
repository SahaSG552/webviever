// toolpath.js -- траектории CAM (фаза N4): операции -> плоские перемещения.
//
// Координаты: мм, ЛСК панели (frame:'panel-local' из operations.js).
// Z в траектории -- машинная СК рабочей грани: z=0 на рабочей грани детали,
// вглубь материала -- минус. Для bottom-операций(panel-local z: верх=0,
// деталь [-thk,0]) это зеркало z_m = -(z_p+thk): рабочая грань -- низ,
// после переворота детали оператор переобнуляет Z на ней (см. коммент в
// grbl.js перед bottom-операцией). XY при перевороте вокруг оси -- следующий
// шаг интеграции с раскроем, здесь XY остаются панельными.
//
// Офсет: существующий offsetLoop (SMLib, sketch/geom2d.js) -- дуги СОХРАНЯЕТ
// дугами (линия -> линия, дуга -> дуга с r-дист по знаку обхода). Если он не
// построил (null), пробуем плоский офсет полилинии и честно помечаем
// report.offsetMode='flat-fallback' -- не тихо.

import { offsetLoop, primsArea, primsToPoints, primEnds, reversePrims, sweepBetween } from '../sketch/geom2d.js';

const TAU = Math.PI * 2;
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export const DEFAULT_CAM_PARAMS = { toolD: 6, rpm: 18000, feedXY: 3000, feedZ: 800, stepdown: 3, safeZ: 5 };

export function resolveCamParams(params = {}) {
  const p = { ...DEFAULT_CAM_PARAMS, ...(params || {}) };
  const out = {
    toolD: num(p.toolD ?? p.toolDia ?? p.d, DEFAULT_CAM_PARAMS.toolD),
    rpm: num(p.rpm, DEFAULT_CAM_PARAMS.rpm),
    feedXY: num(p.feedXY ?? p.feed, DEFAULT_CAM_PARAMS.feedXY),
    feedZ: num(p.feedZ ?? p.plungeFeed, DEFAULT_CAM_PARAMS.feedZ),
    stepdown: num(p.stepdown, DEFAULT_CAM_PARAMS.stepdown),
    safeZ: num(p.safeZ, DEFAULT_CAM_PARAMS.safeZ),
  };
  if (!(out.toolD > 0)) out.toolD = DEFAULT_CAM_PARAMS.toolD;
  if (!(out.stepdown > 0)) out.stepdown = DEFAULT_CAM_PARAMS.stepdown;
  if (!(out.safeZ > 0)) out.safeZ = DEFAULT_CAM_PARAMS.safeZ;
  return out;
}

const isCcwDir = (dir) => dir !== false && dir !== '0' && dir !== 0;

/** Элементы контура WV ({t:'line'|'arc'|'circle'}) -> примитивы скетча. */
export function elemsToPrims(elems) {
  const out = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) out.push({ type: 'line', a: { x: e.p1.x, y: e.p1.y }, b: { x: e.p2.x, y: e.p2.y } });
    else if (e.t === 'arc' && e.c && e.p1 && e.p2) {
      const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      const dir = isCcwDir(e.dir);
      const r = num(e.r) || Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      out.push({ type: 'arc', c: { x: e.c.x, y: e.c.y }, r, a1, a2: a1 + sweepBetween(a1, a2, dir), dir });
    } else if (e.t === 'circle' && e.c) out.push({ type: 'circle', c: { x: e.c.x, y: e.c.y }, r: num(e.r) });
  }
  return out;
}

function orientCcw(prims) {
  if (!prims || prims.length < 2) return prims;
  return primsArea(prims) < 0 ? reversePrims(prims) : prims;
}

// плоский офсет полилинии (CCW): митер по нормалям; только fallback-лестница.
// dist>0 -- внутрь: нормаль ВЛЕВО от обхода (как offsetLoop).
function flatOffsetPrims(ptsRaw, dist) {
  const pts = ptsRaw.filter((p, i, a) => i === 0 || Math.hypot(p.x - a[i - 1].x, p.y - a[i - 1].y) > 1e-9);
  if (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-9) pts.pop();
  if (pts.length < 3) return null;
  const n = pts.length;
  const norm = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  const off = pts.map((v, i) => {
    const uPrev = norm(pts[(i - 1 + n) % n], v);
    const uNext = norm(v, pts[(i + 1) % n]);
    const nPrev = { x: -uPrev.y, y: uPrev.x }; // влево от обхода -- внутрь для CCW
    const nNext = { x: -uNext.y, y: uNext.x };
    let mx = nPrev.x + nNext.x, my = nPrev.y + nNext.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) return { x: v.x + nPrev.x * dist, y: v.y + nPrev.y * dist };
    mx /= ml; my /= ml;
    const denom = Math.max(0.2, mx * nPrev.x + my * nPrev.y);
    const s = dist / denom;
    return { x: v.x + mx * s, y: v.y + my * s };
  });
  const prims = off.map((p, i) => ({ type: 'line', a: p, b: off[(i + 1) % n] }));
  return prims;
}

function primsBounds(prims) {
  const pts = primsToPoints(prims, 0.05);
  if (!pts.length) return null;
  return {
    x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)),
  };
}

// результат обязан быть одной замкнутой цепочкой с положительной площадью;
// SMLib при схлопывании отдаёт разорванные сегменты -- их площадь врёт.
function validOffset(prims) {
  if (!prims || prims.length < 2 || !(primsArea(prims) > 1e-6)) return false;
  for (let i = 0; i < prims.length; i++) {
    const end = primEnd(prims[i]);
    const start = primStart(prims[(i + 1) % prims.length]);
    if (!end || !start || Math.hypot(end.x - start.x, end.y - start.y) > 1e-3) return false;
  }
  return true;
}

/**
 * Офсет контура. dist>0 -- внутрь (для CCW-контура), dist<0 -- наружу.
 * @returns {{prims:Array, mode:'arc'|'flat-fallback'}|null}
 */
export function offsetPrims(prims, dist) {
  if (!prims || !prims.length || !dist) return null;
  if (prims.length === 1 && prims[0].type === 'circle') {
    const r = prims[0].r - dist;
    if (!(r > 1e-6)) return null;
    return { prims: [{ type: 'circle', c: { ...prims[0].c }, r }], mode: 'arc' };
  }
  const ccw = orientCcw(prims);
  if (dist > 0) {
    // эрозия области внутри bbox не шире bbox, сжатого на dist с каждой стороны
    const b = primsBounds(ccw);
    if (b && (2 * dist >= b.x1 - b.x0 - 1e-9 || 2 * dist >= b.y1 - b.y0 - 1e-9)) return null;
  }
  const exact = offsetLoop(ccw, dist, 'sharp');
  if (validOffset(exact)) return { prims: exact, mode: 'arc' };
  const flat = flatOffsetPrims(primsToPoints(ccw, 0.05), dist);
  if (validOffset(flat)) return { prims: flat, mode: 'flat-fallback' };
  return null;
}

function primStart(p) {
  if (!p) return null;
  if (p.type === 'circle') return { x: p.c.x + p.r, y: p.c.y };
  const e = primEnds(p);
  return e ? e.a : null;
}

function primEnd(p) {
  if (!p) return null;
  if (p.type === 'circle') return { x: p.c.x + p.r, y: p.c.y };
  const e = primEnds(p);
  return e ? e.b : null;
}

// перемещения по цепочке примитивов на глубине z (старт -- точка from)
function traverse(moves, prims, z, feed) {
  for (const p of prims) {
    const end = primEnd(p);
    if (!end) continue;
    if (p.type === 'arc') {
      moves.push({ mode: 'FEED', arc: true, ccw: !!p.dir, x: end.x, y: end.y, z, cx: p.c.x, cy: p.c.y, feed });
    } else if (p.type === 'circle') {
      moves.push({ mode: 'FEED', arc: true, ccw: true, x: end.x, y: end.y, z, cx: p.c.x, cy: p.c.y, feed });
    } else {
      moves.push({ mode: 'FEED', x: end.x, y: end.y, z, feed });
    }
  }
}

function passDepths(depth, stepdown) {
  const d = Math.abs(num(depth));
  if (!(d > 0)) return [];
  const sd = num(stepdown) > 0 ? num(stepdown) : d;
  const out = [];
  for (let done = 0; done < d - 1e-9;) {
    done = Math.min(d, done + sd);
    out.push(done);
  }
  return out;
}

function baseToolpath(op, params) {
  return {
    id: op.id, type: op.type, side: op.side, depth: num(op.depth),
    toolD: params.toolD, rpm: params.rpm, feedXY: params.feedXY, feedZ: params.feedZ, safeZ: params.safeZ,
    moves: [], report: { offsetMode: 'arc', passes: [], notes: [] },
  };
}

function contourCutToolpath(op, params) {
  const tp = baseToolpath(op, params);
  const prims = elemsToPrims(op.elems);
  if (!prims.length) { tp.report.notes.push('нет геометрии контура'); return tp; }
  const off = offsetPrims(prims, -params.toolD / 2); // внутрь минус = наружу, инструмент снаружи детали
  if (!off) { tp.report.notes.push('офсет контура схлопнулся (инструмент не помещается)'); tp.report.offsetMode = 'none'; return tp; }
  tp.report.offsetMode = off.mode;
  if (off.mode === 'flat-fallback') tp.report.notes.push('offsetMode=flat-fallback: дуги расплющены в полилинию (SMLib офсет недоступен)');
  const loop = orientCcw(off.prims);

  // старт: середина самого длинного прямого ребра; lead-in снаружи, lead-out обратно
  let bestIdx = -1, bestLen = -1;
  loop.forEach((p, i) => {
    if (p.type !== 'line') return;
    const l = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
    if (l > bestLen) { bestLen = l; bestIdx = i; }
  });
  let start, leadOut, seq;
  if (bestIdx >= 0) {
    const seg = loop[bestIdx];
    start = { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 };
    const ul = bestLen || 1;
    const ux = (seg.b.x - seg.a.x) / ul, uy = (seg.b.y - seg.a.y) / ul;
    // наружная нормаль CCW-контура -- правая
    leadOut = { x: start.x + uy * params.toolD, y: start.y - ux * params.toolD };
    seq = [
      { type: 'line', a: { ...start }, b: { ...seg.b } },
      ...loop.slice(bestIdx + 1), ...loop.slice(0, bestIdx),
      { type: 'line', a: { ...seg.a }, b: { ...start } },
    ];
  } else {
    start = primStart(loop[0]);
    if (!start) { tp.report.notes.push('контур без начала'); return tp; }
    const p0 = loop[0];
    let nx = 1, ny = 0;
    if (p0.type === 'arc' || p0.type === 'circle') {
      const r = p0.r || 1;
      nx = (start.x - p0.c.x) / r; ny = (start.y - p0.c.y) / r;
    }
    leadOut = { x: start.x + nx * params.toolD, y: start.y + ny * params.toolD };
    seq = loop;
  }
  tp.report.leadIn = leadOut;

  const depths = passDepths(op.depth, params.stepdown);
  tp.report.passes = depths;
  for (const dep of depths) {
    const z = -dep;
    tp.moves.push({ mode: 'RAPID', x: leadOut.x, y: leadOut.y, z: params.safeZ });
    tp.moves.push({ mode: 'FEED', x: leadOut.x, y: leadOut.y, z, feed: params.feedZ });
    tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedXY });
    traverse(tp.moves, seq, z, params.feedXY);
    tp.moves.push({ mode: 'FEED', x: leadOut.x, y: leadOut.y, z, feed: params.feedXY });
    tp.moves.push({ mode: 'RAPID', x: leadOut.x, y: leadOut.y, z: params.safeZ });
  }
  return tp;
}

function drillToolpath(op, params) {
  const tp = baseToolpath(op, params);
  // Явные G0/G1 вместо canned G81: GRBL canned-циклы есть, но явное погружение
  // одинаково читается любым постприёмником и не зависит от модального состояния.
  const target = op.through ? num(op.depth) + 0.5 : num(op.depth); // сквозное -- на жертву
  tp.report.passes = [target];
  if (Math.abs(num(op.d) - params.toolD) > 0.01) {
    tp.report.notes.push(`отверстие d=${num(op.d)} не равно диаметру инструмента ${params.toolD} -- нужен инструмент под это отверстие`);
  }
  tp.moves.push(
    { mode: 'RAPID', x: num(op.x), y: num(op.y), z: params.safeZ },
    { mode: 'FEED', x: num(op.x), y: num(op.y), z: -target, feed: params.feedZ },
    { mode: 'RAPID', x: num(op.x), y: num(op.y), z: params.safeZ },
  );
  return tp;
}

function pocketToolpath(op, params) {
  const tp = baseToolpath(op, params);
  const prims = elemsToPrims(op.elems);
  if (!prims.length) { tp.report.notes.push('нет геометрии кармана'); return tp; }
  const stepover = params.toolD * 0.8;
  // слои от финальной очистки (D/2 внутрь) всё глубже внутрь с шагом stepover;
  // режем наоборот: сначала внутренние слои, последней -- финальная очистка D/2.
  const layers = [];
  let flat = false;
  for (let dist = params.toolD / 2, guard = 0; guard < 1000; guard++, dist += stepover) {
    const off = offsetPrims(prims, dist);
    if (!off) break;
    if (off.mode === 'flat-fallback') flat = true;
    layers.push({ dist, prims: orientCcw(off.prims) });
  }
  if (!layers.length) { tp.report.notes.push('инструмент не помещается в карман'); tp.report.offsetMode = 'none'; return tp; }
  tp.report.offsetMode = flat ? 'flat-fallback' : 'arc';
  if (flat) tp.report.notes.push('offsetMode=flat-fallback: дуги расплющены в полилинию (SMLib офсет недоступен)');
  const cutting = layers.slice().reverse(); // последняя очистка -- исходный контур минус D/2
  tp.report.layers = cutting.map((l) => Math.round(l.dist * 1000) / 1000);

  const depths = passDepths(op.depth, params.stepdown);
  tp.report.passes = depths;
  for (const dep of depths) {
    const z = -dep;
    for (const layer of cutting) {
      const start = primStart(layer.prims[0]);
      if (!start) continue;
      tp.moves.push({ mode: 'RAPID', x: start.x, y: start.y, z: params.safeZ });
      tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedZ });
      traverse(tp.moves, layer.prims, z, params.feedXY);
      tp.moves.push({ mode: 'RAPID', x: start.x, y: start.y, z: params.safeZ });
    }
  }
  return tp;
}

/** Траектория одной операции. */
export function toolpathForOperation(op, params = {}) {
  const p = resolveCamParams(params);
  if (!op) return null;
  if (op.type === 'contour-cut') return contourCutToolpath(op, p);
  if (op.type === 'drill') return drillToolpath(op, p);
  if (op.type === 'pocket') return pocketToolpath(op, p);
  const tp = baseToolpath(op, p);
  tp.report.notes.push(`неподдерживаемый тип операции: ${op.type}`);
  tp.report.offsetMode = 'none';
  return tp;
}

/** Траектории списка операций (порядок операций сохраняется). */
export function toolpathsForOperations(operations, params = {}) {
  const p = resolveCamParams(params);
  return (operations || []).map((op) => toolpathForOperation(op, p)).filter(Boolean);
}
