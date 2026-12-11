// strategies.js -- каталог CAM-стратегий и автовыбор из признаков операции.
//
// Источники геометрии правил (wm-cam, чтение): strategies.py (tabs шаг 200 мм,
// ширина 0.4 толщины, врезание ramp/helix/plunge), drill.py (peck 2*D при
// глубоком отверстии), pocket.py (кольца stepover, helix для кругов, ramp),
// contour.py (lead-in/outside, tabs только на последнем проходе), presets.py
// (entry=ramp, tab_height, stepover_pct). V-carve/rest в мебели не портируются
// как рельефные стратегии -- см. docs/agents/nesting-cam-plan.md §"Каталог стратегий".
//
// Автовыбор НЕ чинит геометрию: внутренний радиус < r инструмента -- только
// warning (inner-radius<tool-r), дугу меньшего радиуса фреза не вырежет.

const TAU = Math.PI * 2;
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const r3 = (v) => Math.round(num(v) * 1000) / 1000;
const isCcwDir = (dir) => dir !== false && dir !== '0' && dir !== 0;

export function elemLength(e) {
  if (!e) return 0;
  if (e.t === 'line' && e.p1 && e.p2) return Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
  if (e.t === 'circle') return TAU * Math.abs(num(e.r));
  if (e.t === 'arc' && e.c && e.p1 && e.p2) {
    const r = num(e.r) || Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    let sweep = isCcwDir(e.dir) ? a2 - a1 : a1 - a2;
    while (sweep <= 0) sweep += TAU;
    return r * sweep;
  }
  return 0;
}

function samplePoints(elems) {
  const pts = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) { pts.push(e.p1); pts.push(e.p2); }
    else if (e.t === 'circle' && e.c) {
      const r = num(e.r);
      for (let i = 0; i < 16; i++) pts.push({ x: e.c.x + r * Math.cos((i / 16) * TAU), y: e.c.y + r * Math.sin((i / 16) * TAU) });
    } else if (e.t === 'arc' && e.c && e.p1 && e.p2) {
      const r = num(e.r) || Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      let sweep = elemLength(e) / (r || 1);
      if (!isCcwDir(e.dir)) sweep = -sweep;
      const n = Math.max(2, Math.ceil(Math.abs(sweep) / 0.3));
      for (let i = 0; i <= n; i++) {
        const a = a1 + sweep * (i / n);
        pts.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
      }
    }
  }
  return pts;
}

function loopIsCcw(elems, hint) {
  if (typeof hint === 'boolean') return hint;
  const pts = samplePoints(elems);
  if (pts.length < 3) return true;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area >= 0;
}

/**
 * Признаки геометрии для автовыбора.
 * @param {Array} elems примитивы {t:'line'|'arc'|'circle'}
 * @param {object} [opts] {ccw: boolean|null}
 */
export function featuresOfElems(elems, opts = {}) {
  const list = (elems || []).filter(Boolean);
  let perimeter = 0, maxEdgeLen = 0, maxLineLen = 0, minArcR = null, hasArcs = false;
  for (const e of list) {
    const len = elemLength(e);
    perimeter += len;
    maxEdgeLen = Math.max(maxEdgeLen, len);
    if (e.t === 'line') maxLineLen = Math.max(maxLineLen, len);
    if (e.t === 'arc' || e.t === 'circle') {
      hasArcs = true;
      const r = num(e.r) || (e.c && e.p1 ? Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y) : 0);
      if (r > 0) minArcR = minArcR == null ? r : Math.min(minArcR, r);
    }
  }
  let closed = false;
  if (list.length === 1 && list[0].t === 'circle') closed = true;
  else if (list.length >= 2) {
    const first = list[0], last = list[list.length - 1];
    if (first.p1 && last.p2 && Math.hypot(last.p2.x - first.p1.x, last.p2.y - first.p1.y) < 1e-6) closed = true;
  }
  const ccw = loopIsCcw(list, opts.ccw);
  let minInnerR = null;
  if (closed) {
    for (const e of list) {
      if (e.t !== 'arc') continue;
      const r = num(e.r) || (e.c && e.p1 ? Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y) : 0);
      if (!(r > 0)) continue;
      // выпуклая дуга обходится в ту же сторону, что и контур; вогнутая -- наоборот
      const concave = isCcwDir(e.dir) !== ccw;
      if (concave) minInnerR = minInnerR == null ? r : Math.min(minInnerR, r);
    }
  }
  return {
    closed, hasArcs,
    minArcR: minArcR == null ? null : r3(minArcR),
    minInnerR: minInnerR == null ? null : r3(minInnerR),
    maxEdgeLen: r3(maxEdgeLen), maxLineLen: r3(maxLineLen),
    perimeter: r3(perimeter), length: r3(perimeter), edgeCount: list.length,
  };
}

/** Признаки операции целиком (для drill -- диаметр/глубина, для slot -- ширина). */
export function featuresOfOperation(op) {
  if (!op) return {};
  if (op.type === 'drill') {
    const d = num(op.d) || num(op.r) * 2;
    const depth = num(op.depth);
    return { d: r3(d), depth: r3(depth), depthRatio: d > 0 ? r3(depth / d) : 0 };
  }
  const f = featuresOfElems(op.elems || op.traj || [], { ccw: op.ccw });
  if (op.type === 'slot') {
    return { ...f, width: r3(op.width || 0), depth: r3(op.depth || 0), cutKind: op.cutKind || null, profKind: op.profKind || null, ang: op.ang != null ? num(op.ang) : 0, r: op.r != null ? num(op.r) : 0 };
  }
  return f;
}

function innerRadiusWarning(f, toolD) {
  if (f.minInnerR != null && f.minInnerR < toolD / 2 - 1e-9) {
    return `inner-radius<tool-r: внутренний радиус ${f.minInnerR} меньше радиуса инструмента ${r3(toolD / 2)} — дуга точно не вырежется`;
  }
  return null;
}

/**
 * Автовыбор стратегии по признакам операции.
 * @param {object} op операция (type, elems|traj, depth, d, width, cutKind, profKind, ang, r, strategyParams?)
 * @param {number} [toolD] диаметр инструмента, мм
 * @param {object} [runtime] {sacrificialSheet:boolean} -- модель инструмента/станка
 * @returns {{strategy:string, strategyReason:string, params:object, warnings:string[]}}
 */
export function selectStrategy(op, toolD = 6, runtime = {}) {
  const D = num(toolD) > 0 ? num(toolD) : 6;
  const warnings = [];
  if (!op) return { strategy: 'unknown', strategyReason: 'нет операции', params: {}, warnings };
  const f = op.features && op.features.perimeter != null ? op.features : featuresOfOperation(op);
  const depth = Math.abs(num(op.depth));

  if (op.type === 'contour-cut') {
    const leadIn = f.maxLineLen >= 50 ? 'line' : (f.maxLineLen >= 15 || f.hasArcs) ? 'arc' : 'none';
    const tabs = !!f.closed && f.perimeter >= 400;
    const params = {
      leadIn, tabs,
      tabHeight: depth > 0 ? r3(depth * 0.75) : 0,
      tabSpacing: 200, tabWidth: r3(Math.max(2, Math.min(10, depth * 0.4))),
      finishPass: false, overshootPct: 0,
    };
    const w = innerRadiusWarning(f, D);
    if (w) warnings.push(w);
    const reason = `leadIn=${leadIn} (длиннейшее ребро ${f.maxLineLen} мм); tabs ${tabs ? `авто: замкнутый контур, периметр ${f.perimeter} мм, шаг 200 мм` : 'выкл: контур не замкнут или периметр < 400 мм'}`;
    return { strategy: `contour-${leadIn}`, strategyReason: reason, params, warnings };
  }

  if (op.type === 'drill') {
    const d = num(op.d) || num(op.r) * 2 || D;
    const ratio = d > 0 ? depth / d : 0;
    const peck = ratio > 3;
    const params = { peck, peckDepth: r3(Math.min(depth || 2 * d, 2 * d)) };
    return {
      strategy: peck ? 'peck' : 'direct',
      strategyReason: peck
        ? `peck авто: глубина ${r3(depth)} > 3×Ø${r3(d)} (отношение ${r3(ratio)})`
        : `direct авто: глубина ${r3(depth)} ≤ 3×Ø${r3(d)}`,
      params, warnings,
    };
  }

  if (op.type === 'pocket') {
    const elems = op.elems || [];
    const isCircle = elems.length === 1 && elems[0].t === 'circle';
    const entry = depth > D ? (isCircle ? 'helix' : 'ramp') : 'plunge';
    const params = { entry, stepoverPct: 80, finishPass: true };
    const w = innerRadiusWarning(f, D);
    if (w) warnings.push(w);
    const reason = entry === 'plunge'
      ? `plunge авто: глубина ${r3(depth)} ≤ Ø${r3(D)}`
      : entry === 'helix'
        ? `helix авто: круглый карман, глубина ${r3(depth)} > Ø${r3(D)}`
        : `ramp авто: глубина ${r3(depth)} > Ø${r3(D)}`;
    return { strategy: entry, strategyReason: reason, params, warnings };
  }

  if (op.type === 'slot') {
    const kind = op.cutKind || f.cutKind;
    const profKind = op.profKind || f.profKind;
    const ang = Math.abs(num(op.ang ?? f.ang));
    let strategy = 'slot', toolKind = op.toolKind || 'endmill';
    if (kind === 'chamfer' || profKind === 'chamfer') { strategy = 'chamfer'; toolKind = 'v-bit'; }
    else if (kind === 'fillet' || profKind === 'fillet') { strategy = 'fillet'; toolKind = 'bit'; }
    else if (kind === 'corner' || ang > 1e-9) { strategy = 'chamfer'; toolKind = 'v-bit'; }
    const params = { toolKind, stepoverPct: 80 };
    if (strategy === 'slot' && num(op.width) > 0 && num(op.width) < D - 1e-9) {
      warnings.push(`slot-width<tool-d: ширина паза ${r3(op.width)} меньше Ø инструмента ${r3(D)} — один проход расширит паз`);
    }
    const reason = strategy === 'slot'
      ? `slot авто: паз по траектории, профиль ${profKind || 'rect'}, ширина ${r3(op.width || 0)} мм`
      : `${strategy} авто: профиль ${profKind || kind || 'corner'}${ang ? `, ang=${r3(ang)}` : ''} — нужен инструмент ${toolKind}, прямым пазом не заменяется`;
    return { strategy, strategyReason: reason, params, warnings };
  }

  return { strategy: op.type, strategyReason: 'автовыбор не задан для этого типа', params: {}, warnings };
}

/**
 * Эффективная стратегия: авто (по текущему инструменту) + сохранённые
 * параметры операции + явные переопределения UI (params того же имени сильнее).
 * @param {object} op
 * @param {number} [toolD]
 * @param {object} [overrides] ключи стратегии ИЛИ {strategy, ...}
 * @param {object} [runtime] {sacrificialSheet}
 */
export function resolveStrategy(op, toolD = 6, overrides = {}, runtime = {}) {
  const auto = selectStrategy(op, toolD, runtime);
  const params = { ...auto.params, ...(op.strategyParams || {}) };
  let strategy = auto.strategy;
  let reason = auto.strategyReason;
  const ov = overrides || {};
  if (ov.strategy && ov.strategy !== 'auto') {
    strategy = ov.strategy;
    reason = `выбрано вручную: ${ov.strategy}`;
    if (op.type === 'contour-cut' && /^contour-(line|arc|none)$/.test(ov.strategy)) params.leadIn = ov.strategy.slice(8);
    if (op.type === 'contour-cut' && ov.strategy === 'contour') params.leadIn = params.leadIn || auto.params.leadIn;
    if (op.type === 'drill') params.peck = ov.strategy === 'peck';
    if (op.type === 'pocket') params.entry = ov.strategy;
    if (op.type === 'slot') {
      if (ov.strategy === 'chamfer') params.toolKind = 'v-bit';
      if (ov.strategy === 'fillet') params.toolKind = 'bit';
      if (ov.strategy === 'slot') params.toolKind = 'endmill';
    }
  }
  for (const k of ['leadIn', 'tabs', 'tabHeight', 'tabSpacing', 'tabWidth', 'finishPass', 'overshootPct', 'peck', 'peckDepth', 'entry', 'stepoverPct', 'toolKind']) {
    if (ov[k] !== undefined) params[k] = ov[k];
  }
  const warnings = [...auto.warnings];
  if (op.type === 'contour-cut' && num(params.overshootPct) > 0 && !runtime.sacrificialSheet) {
    warnings.push('overshoot-ignored: overshoot задан, но жертвенный лист в модели инструмента не принят — проход не удлиняется');
  }
  return { strategy, strategyReason: reason, params, warnings, features: op.features || auto.features || featuresOfOperation(op) };
}

/** Каталог для UI/документации: операция -> доступные стратегии. */
export const STRATEGY_CATALOG = {
  'contour-cut': ['contour-line', 'contour-arc', 'contour-none'],
  drill: ['direct', 'peck'],
  pocket: ['plunge', 'ramp', 'helix'],
  slot: ['slot', 'chamfer', 'fillet'],
};
