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
import { resolveStrategy } from './strategies.js';

const TAU = Math.PI * 2;
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export const DEFAULT_CAM_PARAMS = { toolD: 6, rpm: 18000, feedXY: 3000, feedZ: 800, stepdown: 3, safeZ: 5, stepoverPct: 80, toolKind: 'endmill', sacrificialSheet: false };

export function resolveCamParams(params = {}) {
  const p = { ...DEFAULT_CAM_PARAMS, ...(params || {}) };
  const out = {
    toolD: num(p.toolD ?? p.toolDia ?? p.d, DEFAULT_CAM_PARAMS.toolD),
    rpm: num(p.rpm, DEFAULT_CAM_PARAMS.rpm),
    feedXY: num(p.feedXY ?? p.feed, DEFAULT_CAM_PARAMS.feedXY),
    feedZ: num(p.feedZ ?? p.plungeFeed, DEFAULT_CAM_PARAMS.feedZ),
    stepdown: num(p.stepdown, DEFAULT_CAM_PARAMS.stepdown),
    safeZ: num(p.safeZ, DEFAULT_CAM_PARAMS.safeZ),
    stepoverPct: p.stepoverPct !== undefined ? num(p.stepoverPct, DEFAULT_CAM_PARAMS.stepoverPct) : undefined,
    toolKind: typeof p.toolKind === 'string' && p.toolKind ? p.toolKind : DEFAULT_CAM_PARAMS.toolKind,
    sacrificialSheet: p.sacrificialSheet === true,
    strategyOverrides: p.strategyOverrides && typeof p.strategyOverrides === 'object' ? p.strategyOverrides : {},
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

function primLen(p) {
  if (!p) return 0;
  if (p.type === 'line') return Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
  if (p.type === 'arc') return Math.abs(p.r * (p.a2 - p.a1));
  if (p.type === 'circle') return TAU * Math.abs(p.r);
  return 0;
}

function primPointAt(p, t) {
  if (p.type === 'line') return { x: p.a.x + (p.b.x - p.a.x) * t, y: p.a.y + (p.b.y - p.a.y) * t };
  if (p.type === 'arc') {
    const a = p.a1 + (p.a2 - p.a1) * t;
    return { x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) };
  }
  if (p.type === 'circle') {
    const a = t * TAU;
    return { x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) };
  }
  return null;
}

// Точки пути с дуговой координатой s (старт включён); шаг -- мм по дуге.
function samplePrims(prims, step) {
  const out = [];
  let s = 0;
  for (const p of prims || []) {
    const len = primLen(p);
    if (!(len > 0)) continue;
    const n = Math.max(1, Math.ceil(len / Math.max(step, 0.1)));
    for (let i = out.length ? 1 : 0; i <= n; i++) {
      const pt = primPointAt(p, i / n);
      if (pt) out.push({ x: pt.x, y: pt.y, s: s + len * (i / n) });
    }
    s += len;
  }
  return { points: out, total: s };
}

// Эффективная стратегия операции: авто по текущему инструменту + сохранённые
// параметры операции + переопределения вызывающего (params.strategyOverrides[id]).
function effectiveStrategy(op, params) {
  const ov = (params.strategyOverrides && params.strategyOverrides[op.id]) || {};
  return resolveStrategy(op, params.toolD, ov, params);
}

function applyStrategy(tp, op, params) {
  const eff = effectiveStrategy(op, params);
  tp.strategy = eff.strategy;
  tp.strategyParams = eff.params;
  tp.report.strategy = eff.strategy;
  tp.report.strategyReason = eff.strategyReason;
  for (const w of eff.warnings) if (!tp.report.notes.includes(w)) tp.report.notes.push(w);
  return eff;
}

function baseToolpath(op, params) {
  return {
    id: op.id, type: op.type, side: op.side, depth: num(op.depth),
    toolD: params.toolD, rpm: params.rpm, feedXY: params.feedXY, feedZ: params.feedZ, safeZ: params.safeZ,
    moves: [], strategy: null, strategyParams: {},
    report: { offsetMode: 'arc', passes: [], notes: [], strategy: null, strategyReason: '' },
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
  let start, leadOut, seq, startDir = { x: 1, y: 0 };
  if (bestIdx >= 0) {
    const seg = loop[bestIdx];
    start = { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 };
    const ul = bestLen || 1;
    const ux = (seg.b.x - seg.a.x) / ul, uy = (seg.b.y - seg.a.y) / ul;
    startDir = { x: ux, y: uy };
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
    if (p0.type === 'line') {
      const l = Math.hypot(p0.b.x - p0.a.x, p0.b.y - p0.a.y) || 1;
      startDir = { x: (p0.b.x - p0.a.x) / l, y: (p0.b.y - p0.a.y) / l };
    } else if (p0.type === 'arc') {
      startDir = p0.dir ? { x: -Math.sin(p0.a1), y: Math.cos(p0.a1) } : { x: Math.sin(p0.a1), y: -Math.cos(p0.a1) };
    } else if (p0.type === 'circle') {
      startDir = { x: 0, y: 1 };
    }
    if (p0.type === 'arc' || p0.type === 'circle') {
      const r = p0.r || 1;
      nx = (start.x - p0.c.x) / r; ny = (start.y - p0.c.y) / r;
    }
    leadOut = { x: start.x + nx * params.toolD, y: start.y + ny * params.toolD };
    seq = loop;
  }

  const eff = applyStrategy(tp, op, params);
  const sp = eff.params;
  const leadMode = sp.leadIn === 'arc' || sp.leadIn === 'none' ? sp.leadIn : 'line';
  tp.report.leadInMode = leadMode;
  // дуговой вход: центр на касательной позади старта, вход наружу от центра
  const outN = { x: startDir.y, y: -startDir.x };
  const arcC = { x: start.x - startDir.x * params.toolD, y: start.y - startDir.y * params.toolD };
  const arcP0 = { x: arcC.x + outN.x * params.toolD, y: arcC.y + outN.y * params.toolD };
  tp.report.leadIn = leadMode === 'line' ? leadOut : leadMode === 'arc' ? arcP0 : null;

  const sampledAll = samplePrims(seq, Math.max(1, Math.min(5, params.toolD / 2)));
  const totalLen = sampledAll.total;
  // --- мостики: только последний проход, высота -- остаток от низа реза ---
  let tabWindows = [];
  const fullDepth = Math.abs(num(op.depth));
  const tabHeightRem = Math.max(0, Math.min(fullDepth, num(sp.tabHeight, fullDepth * 0.75)));
  const tabZ = -(fullDepth - tabHeightRem);
  if (sp.tabs && fullDepth > 0 && totalLen > 0) {
    const spacing = num(sp.tabSpacing) > 0 ? num(sp.tabSpacing) : 200;
    const tabWidth = num(sp.tabWidth) > 0 ? num(sp.tabWidth) : Math.max(2, Math.min(10, fullDepth * 0.4));
    const count = Math.max(1, Math.round(totalLen / spacing));
    const clear = Math.max(2.5 * params.toolD, tabWidth);
    const bounds = [];
    const segs = [];
    let acc = 0;
    for (const p of seq) { const a = acc; acc += primLen(p); bounds.push(acc); segs.push({ a, b: acc, type: p.type }); }
    const fine = samplePrims(seq, 1).points;
    const nearOk = (s) => {
      if (s < clear || totalLen - s < clear) return false;
      // перемычка -- только на прямом участке (wm-cam strategies.py), не на дуге
      if (!segs.some((sg) => sg.type === 'line' && s >= sg.a && s <= sg.b)) return false;
      return bounds.every((b) => b <= 0 || b >= totalLen || Math.abs(s - b) >= clear);
    };
    for (let i = 0; i < count; i++) {
      const ideal = (totalLen * (i + 0.5)) / count;
      let bestS = null, bestErr = Infinity;
      for (let s = Math.max(0, ideal - clear * 2); s <= Math.min(totalLen, ideal + clear * 2); s += 1) {
        if (!nearOk(s)) continue;
        if (tabWindows.some((w) => Math.abs(s - (w[0] + w[1]) / 2) < spacing * 0.45)) continue;
        const err = Math.abs(s - ideal);
        if (err < bestErr) { bestErr = err; bestS = s; }
      }
      if (bestS != null) tabWindows.push([Math.max(0, bestS - tabWidth / 2), Math.min(totalLen, bestS + tabWidth / 2)]);
    }
    tp.report.tabs = tabWindows.map(([a, b]) => {
      const s = (a + b) / 2;
      const pt = fine.reduce((best, p) => (!best || Math.abs(p.s - s) < Math.abs(best.s - s) ? p : best), null) || { x: start.x, y: start.y };
      return { s: Math.round(s * 1000) / 1000, x: Math.round(pt.x * 1000) / 1000, y: Math.round(pt.y * 1000) / 1000, width: tabWidth, height: Math.round(tabHeightRem * 1000) / 1000 };
    });
  } else {
    tp.report.tabs = [];
  }
  const zAtTab = (s, zDep) => {
    if (!tabWindows.length || zDep === tabZ) return zDep;
    const tlift = Math.max(0.5, Math.abs(tabZ - zDep));
    for (const [a, b] of tabWindows) {
      if (s >= a && s <= b) return tabZ;
      if (s > a - tlift && s < a) return zDep + (tabZ - zDep) * (1 - (a - s) / tlift);
      if (s < b + tlift && s > b) return zDep + (tabZ - zDep) * (1 - (s - b) / tlift);
    }
    return zDep;
  };

  const overshootPct = Math.max(0, num(sp.overshootPct));
  const overshootOn = overshootPct > 0 && params.sacrificialSheet === true && leadMode !== 'arc';
  const overshootLen = overshootOn ? totalLen * (overshootPct / 100) : 0;
  if (overshootPct > 0 && leadMode === 'arc' && params.sacrificialSheet === true) {
    tp.report.notes.push('overshoot-pct: с дуговым входом overshoot не применяется');
  }
  tp.report.overshootApplied = overshootOn;

  const depths = passDepths(op.depth, params.stepdown);
  tp.report.passes = depths;
  tp.report.finishPass = !!sp.finishPass;
  const iterations = depths.map((dep, i) => ({ dep, last: i === depths.length - 1 && !sp.finishPass, finish: false }));
  if (sp.finishPass && depths.length) iterations.push({ dep: fullDepth, last: true, finish: true });
  for (const it of iterations) {
    const z = -it.dep;
    const entryPt = leadMode === 'line' ? leadOut : leadMode === 'arc' ? arcP0 : start;
    tp.moves.push({ mode: 'RAPID', x: entryPt.x, y: entryPt.y, z: params.safeZ });
    if (leadMode === 'line') {
      tp.moves.push({ mode: 'FEED', x: leadOut.x, y: leadOut.y, z, feed: params.feedZ });
      tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedXY });
    } else if (leadMode === 'arc') {
      tp.moves.push({ mode: 'FEED', x: arcP0.x, y: arcP0.y, z, feed: params.feedZ });
      tp.moves.push({ mode: 'FEED', arc: true, ccw: true, x: start.x, y: start.y, z, cx: arcC.x, cy: arcC.y, feed: params.feedXY });
    } else {
      tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedZ });
    }
    if (sp.tabs && it.last && tabWindows.length) {
      // примитивы вне окон мостиков идут как есть (дуги остаются G2/G3);
      // сэмплируются только примитивы, пересекающиеся с окном (+зона рампы подъёма)
      const tlift = Math.max(0.5, Math.abs(tabZ - z));
      const tabStep = Math.max(1, Math.min(5, params.toolD / 2));
      let sAcc = 0;
      for (const p of seq) {
        const len = primLen(p);
        const hit = tabWindows.some(([a, b]) => sAcc + len > a - tlift && sAcc < b + tlift);
        if (hit) {
          for (const pt of samplePrims([p], tabStep).points.slice(1)) {
            tp.moves.push({ mode: 'FEED', x: pt.x, y: pt.y, z: zAtTab(sAcc + pt.s, z), feed: params.feedXY });
          }
        } else {
          traverse(tp.moves, [p], z, params.feedXY);
        }
        sAcc += len;
      }
    } else {
      traverse(tp.moves, seq, z, params.feedXY);
    }
    let exitPt = entryPt;
    if (it.last && overshootLen > 0) {
      const op2 = { x: start.x + startDir.x * overshootLen, y: start.y + startDir.y * overshootLen };
      tp.moves.push({ mode: 'FEED', x: op2.x, y: op2.y, z, feed: params.feedXY });
      exitPt = leadMode === 'none' ? op2 : entryPt;
    }
    if (leadMode === 'line') {
      tp.moves.push({ mode: 'FEED', x: leadOut.x, y: leadOut.y, z, feed: params.feedXY });
    } else if (leadMode === 'arc') {
      tp.moves.push({ mode: 'FEED', arc: true, ccw: false, x: arcP0.x, y: arcP0.y, z, cx: arcC.x, cy: arcC.y, feed: params.feedXY });
    }
    tp.moves.push({ mode: 'RAPID', x: exitPt.x, y: exitPt.y, z: params.safeZ });
  }
  return tp;
}

function drillToolpath(op, params) {
  const tp = baseToolpath(op, params);
  const eff = applyStrategy(tp, op, params);
  // Явные G0/G1 вместо canned G81: GRBL canned-циклы есть, но явное погружение
  // одинаково читается любым постприёмником и не зависит от модального состояния.
  const target = op.through ? num(op.depth) + 0.5 : num(op.depth); // сквозное -- на жертву
  const peck = !!eff.params.peck;
  const peckDepth = num(eff.params.peckDepth) > 0 ? num(eff.params.peckDepth) : Math.max(0.1, 2 * (num(op.d) || params.toolD));
  tp.report.peck = peck;
  tp.report.peckDepth = peckDepth;
  tp.report.passes = [target];
  if (Math.abs(num(op.d) - params.toolD) > 0.01) {
    tp.report.notes.push(`отверстие d=${num(op.d)} не равно диаметру инструмента ${params.toolD} -- нужен инструмент под это отверстие`);
  }
  const x = num(op.x), y = num(op.y);
  tp.moves.push({ mode: 'RAPID', x, y, z: params.safeZ });
  if (!peck || !(target > 0)) {
    tp.moves.push(
      { mode: 'FEED', x, y, z: -target, feed: params.feedZ },
      { mode: 'RAPID', x, y, z: params.safeZ },
    );
    return tp;
  }
  // peck: погружение шагами peckDepth, полный retract и быстрый возврат к достигнутой глубине
  let cur = 0;
  while (cur < target - 1e-9) {
    const next = Math.min(target, cur + peckDepth);
    tp.moves.push({ mode: 'FEED', x, y, z: -next, feed: params.feedZ });
    cur = next;
    if (cur < target - 1e-9) {
      tp.moves.push(
        { mode: 'RAPID', x, y, z: params.safeZ },
        { mode: 'RAPID', x, y, z: -cur },
      );
    }
  }
  tp.moves.push({ mode: 'RAPID', x, y, z: params.safeZ });
  return tp;
}

function pocketToolpath(op, params) {
  const tp = baseToolpath(op, params);
  const eff = applyStrategy(tp, op, params);
  const sp = eff.params;
  const entryMode = ['plunge', 'ramp', 'helix'].includes(sp.entry) ? sp.entry : 'plunge';
  tp.report.entry = entryMode;
  tp.report.finishPass = sp.finishPass !== false;
  const prims = elemsToPrims(op.elems);
  if (!prims.length) { tp.report.notes.push('нет геометрии кармана'); return tp; }
  const ovPct = params.strategyOverrides && params.strategyOverrides[op.id] ? params.strategyOverrides[op.id].stepoverPct : undefined;
  const stepoverPct = num(ovPct ?? params.stepoverPct ?? sp.stepoverPct, 80) || 80;
  const stepover = params.toolD * (stepoverPct / 100);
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
  let cutting = layers.slice().reverse(); // последняя очистка -- исходный контур минус D/2
  if (sp.finishPass === false && cutting.length > 1) cutting = cutting.slice(0, -1);
  tp.report.layers = cutting.map((l) => Math.round(l.dist * 1000) / 1000);
  tp.report.stepover = Math.round(stepover * 1000) / 1000;

  let helixNoted = false;
  function emitLayerEntry(layerPrims, z, zPrev) {
    const start = primStart(layerPrims[0]);
    if (!start) return false;
    tp.moves.push({ mode: 'RAPID', x: start.x, y: start.y, z: params.safeZ });
    const dz = Math.abs(z - zPrev);
    if (entryMode === 'plunge' || dz <= 1e-9) {
      tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedZ });
      return true;
    }
    tp.moves.push({ mode: 'RAPID', x: start.x, y: start.y, z: zPrev });
    if (entryMode === 'helix' && layerPrims.length === 1 && layerPrims[0].type === 'circle') {
      const c = layerPrims[0].c, r = layerPrims[0].r;
      const a0 = Math.atan2(start.y - c.y, start.x - c.x);
      const turns = Math.max(1, Math.ceil(dz / 1));
      const segs = turns * 12;
      for (let i = 1; i <= segs; i++) {
        const a = a0 + (TAU * i) / 12;
        tp.moves.push({ mode: 'FEED', x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a), z: zPrev + (z - zPrev) * (i / segs), feed: params.feedXY });
      }
      return true;
    }
    if (entryMode === 'helix' && !helixNoted) {
      helixNoted = true;
      tp.report.notes.push('helix-вход только для круглого кармана -- для этого слоя применён ramp');
    }
    // ramp: диагональный спуск вдоль пути слоя (угол ~10°), затем полный обход на глубине z
    const sampled = samplePrims(layerPrims, Math.max(0.5, params.toolD / 3));
    const rampLen = Math.min(sampled.total * 0.5, Math.max(params.toolD * 2, dz / Math.tan((10 * Math.PI) / 180)));
    for (const pt of sampled.points) {
      if (pt.s > rampLen && pt.s > 0) break;
      if (pt.s <= 0) continue;
      tp.moves.push({ mode: 'FEED', x: pt.x, y: pt.y, z: zPrev + (z - zPrev) * Math.min(1, pt.s / rampLen), feed: params.feedXY });
    }
    return true;
  }

  const depths = passDepths(op.depth, params.stepdown);
  tp.report.passes = depths;
  let prevZ = 0;
  for (const dep of depths) {
    const z = -dep;
    for (let li = 0; li < cutting.length; li++) {
      const layer = cutting[li];
      const zPrev = li === 0 ? prevZ : z;
      if (!emitLayerEntry(layer.prims, z, zPrev)) continue;
      traverse(tp.moves, layer.prims, z, params.feedXY);
      const lastM = tp.moves[tp.moves.length - 1];
      if (lastM) tp.moves.push({ mode: 'RAPID', x: lastM.x, y: lastM.y, z: params.safeZ });
    }
    prevZ = z;
  }
  return tp;
}

// Смещение элементов траектории паза по нормали N=(-Uy,Ux) (как размещение
// профиля в draw/groove.js). Линия сдвигается целиком, дуга меняет радиус.
function offsetTrajElems(elems, off) {
  const out = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) {
      const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * off, ny = (dx / l) * off;
      out.push({ t: 'line', p1: { x: e.p1.x + nx, y: e.p1.y + ny }, p2: { x: e.p2.x + nx, y: e.p2.y + ny } });
    } else if (e.t === 'arc' && e.c && e.p1 && e.p2) {
      const r = num(e.r) || Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      const ccw = isCcwDir(e.dir);
      const rNew = ccw ? r - off : r + off;
      if (!(rNew > 0.05)) return null;
      const scalePt = (p) => ({ x: e.c.x + (p.x - e.c.x) * (rNew / r), y: e.c.y + (p.y - e.c.y) * (rNew / r) });
      out.push({ t: 'arc', c: { ...e.c }, p1: scalePt(e.p1), p2: scalePt(e.p2), r: rNew, dir: e.dir });
    } else if (e.t === 'circle' && e.c) {
      const rNew = num(e.r) - off;
      if (!(rNew > 0.05)) return null;
      out.push({ t: 'circle', c: { ...e.c }, r: rNew });
    }
  }
  return out.length ? out : null;
}

function slotToolpath(op, params) {
  const tp = baseToolpath(op, params);
  const eff = applyStrategy(tp, op, params);
  const sp = eff.params;
  const strategy = ['slot', 'chamfer', 'fillet'].includes(eff.strategy) ? eff.strategy : 'slot';
  const toolKind = sp.toolKind || op.toolKind || 'endmill';
  tp.toolKind = toolKind;
  tp.report.toolKind = toolKind;
  const trajElems = op.elems || op.traj || [];
  if (!trajElems.length) { tp.report.notes.push('нет траектории паза'); return tp; }
  if ((strategy === 'chamfer' || strategy === 'fillet') && params.toolKind !== toolKind) {
    tp.report.notes.push(`стратегия ${strategy} требует инструмент ${toolKind} (в параметрах ${params.toolKind}) -- проход выдан по средней линии профиля`);
  }
  const width = Math.abs(num(op.width));
  const x0 = op.x0 != null ? num(op.x0) : -width / 2;
  const x1 = op.x1 != null ? num(op.x1) : width / 2;
  // порядок проходов: от края x0 к краю x1 шагом D*0.8 (последний -- у края x1)
  let offsets;
  if (strategy !== 'slot' || !(width > params.toolD)) {
    offsets = [(x0 + x1) / 2];
  } else {
    const step = params.toolD * ((num(sp.stepoverPct, 80) || 80) / 100);
    offsets = [];
    for (let o = x0 + params.toolD / 2; o < x1 - params.toolD / 2 - 1e-9; o += step) offsets.push(o);
    offsets.push(x1 - params.toolD / 2);
  }
  const effDepth = op.through ? num(op.depth) + 0.5 : num(op.depth);
  const depths = passDepths(effDepth, params.stepdown);
  tp.report.passes = depths;
  const offsetPasses = [];
  for (const off of offsets) {
    const oe = offsetTrajElems(trajElems, off);
    if (!oe) { tp.report.notes.push(`slot-offset ${Math.round(off * 1000) / 1000}: офсет схлопнулся (радиус дуги траектории)`); continue; }
    offsetPasses.push({ off: Math.round(off * 1000) / 1000, prims: elemsToPrims(oe) });
  }
  tp.report.offsets = offsetPasses.map((p) => p.off);
  for (const dep of depths) {
    const z = -dep;
    for (const pass of offsetPasses) {
      const start = primStart(pass.prims[0]);
      if (!start) continue;
      tp.moves.push({ mode: 'RAPID', x: start.x, y: start.y, z: params.safeZ });
      tp.moves.push({ mode: 'FEED', x: start.x, y: start.y, z, feed: params.feedZ });
      traverse(tp.moves, pass.prims, z, params.feedXY);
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
  if (op.type === 'slot') return slotToolpath(op, p);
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
