/**
 * Osnap-движок v2 — по контракту Rhino 8
 * (RhinoMCP/research/rhino_gumball_and_snaps.md §2, Ф4 плана
 * docs/agents/2d-refactor-plan.md).
 *
 * Ключевые свойства контракта, воспроизведённые здесь:
 *  - режимы — БИТОВАЯ маска (числовой бит = приоритет: меньше бит — сильнее);
 *  - pick-box в ПИКСЕЛЯХ (OsnapPickboxRadius, по умолчанию 13);
 *  - компаратор кандидатов с гистерезисом ±5 % по расстоянию до курсора —
 *    маркер не «дёргается» между двумя близкими привязками;
 *  - режимы сильнее Center/Near/Focus важнее расстояния (правило 2);
 *  - End важнее Perpendicular/Tangent (правило 10) — далее числовой порядок
 *    битов (правило 11);
 *  - порог 0,25 с: в первые 250 мс перетаскивания привязка не защёлкивает
 *    (быстрые сдвиги не «прилипают»);
 *  - one-shot (горячие клавиши) перекрывают постоянный набор;
 *  - вторичные режимы: кандидаты с ТОЙ ЖЕ точкой показываются в подсказке.
 *
 * Модуль чистый (без DOM) — покрывается юнит-тестами (tools/sketch.osnap.test.mjs).
 */

/** Биты режимов (Rhino.ApplicationSettings.OsnapModes). */
export const OSNAP = {
  NONE: 0,
  NEAR: 0x2,
  FOCUS: 0x8,
  CENTER: 0x20,
  VERTEX: 0x40,
  KNOT: 0x80,
  QUADRANT: 0x200,
  MIDPOINT: 0x800,
  INTERSECTION: 0x2000,
  END: 0x20000,
  PERPENDICULAR: 0x80000,
  TANGENT: 0x200000,
  POINT: 0x8000000,
  REFERENCE_LINE: 0x1000000,
  REFERENCE_MID: 0x2000000
};

/** Радиус pick-box по умолчанию, px (Rhino OsnapPickboxRadius). */
export const OSNAP_PICKBOX_PX = 13;

/** Гистерезис расстояния (Rhino: ±5 %). */
export const OSNAP_HYSTERESIS = 0.05;

/** Порог защёлкивания при перетаскивании, мс (Rhino: 0,25 с). */
export const OSNAP_DRAG_THRESHOLD_MS = 250;

/** kind кандидата из snap.js → бит режима Rhino. */
export const KIND_BIT = {
  nearest: OSNAP.NEAR,
  center: OSNAP.CENTER,
  quadrant: OSNAP.QUADRANT,
  midpoint: OSNAP.MIDPOINT,
  intersect: OSNAP.INTERSECTION,
  endpoint: OSNAP.END,
  point: OSNAP.POINT,
  referenceLine: OSNAP.REFERENCE_LINE,
  referenceMid: OSNAP.REFERENCE_MID
};

/** Подпись режима — «пилюля» у курсора. */
export const OSNAP_LABEL = {
  [OSNAP.NEAR]: 'ближайшая',
  [OSNAP.FOCUS]: 'фокус',
  [OSNAP.CENTER]: 'центр',
  [OSNAP.VERTEX]: 'вершина',
  [OSNAP.KNOT]: 'узел',
  [OSNAP.QUADRANT]: 'квадрант',
  [OSNAP.MIDPOINT]: 'середина',
  [OSNAP.INTERSECTION]: 'пересечение',
  [OSNAP.END]: 'конец',
  [OSNAP.PERPENDICULAR]: 'перпендикуляр',
  [OSNAP.TANGENT]: 'касательная',
  [OSNAP.POINT]: 'точка',
  [OSNAP.REFERENCE_LINE]: 'опорная линия',
  [OSNAP.REFERENCE_MID]: 'середина опорной'
};

/**
 * Событие привязки — кандидат, переведённый в модель Rhino
 * (mode/точка/расстояние до курсора в пикселях).
 */
export function snapEvent(cand, distPx) {
  return {
    mode: KIND_BIT[cand.kind] != null ? KIND_BIT[cand.kind] : OSNAP.POINT,
    kind: cand.kind,
    x: cand.x,
    y: cand.y,
    id: cand.id,
    reference: !!cand.reference,
    distPx
  };
}

/**
 * Компаратор «кандидат a важнее b» — по §2.4 (CRhinoSnapEvent::operator<).
 * Правила в порядке проверок:
 *  1. пустой режим проигрывает;
 *  2. режим сильнее Center важнее расстояния (End/Mid/… бьют Center/Near);
 *  4. расстояние до курсора с гистерезисом ±5 %;
 *  10. End важнее Perpendicular/Tangent;
 *  11. меньший бит = выше приоритет;
 *  12. последний довод — a (стабильность перебора).
 * @returns {boolean} a важнее b
 */
export function snapEventBetter(a, b) {
  const aOn = !!a && a.mode !== OSNAP.NONE;
  const bOn = !!b && b.mode !== OSNAP.NONE;
  if (!aOn || !bOn) return aOn;                       // правило 1
  const LOW = OSNAP.CENTER;                            // Near/Focus/Center
  if (b.mode <= LOW && a.mode > LOW) return true;      // правило 2
  if (a.mode <= LOW && b.mode > LOW) return false;
  const va = a.distPx != null && isFinite(a.distPx) && a.distPx >= 0;
  const vb = b.distPx != null && isFinite(b.distPx) && b.distPx >= 0;
  if (va && vb) {                                      // правило 4
    const h = OSNAP_HYSTERESIS;
    const eq = b.distPx * (1 - h) <= a.distPx && a.distPx * (1 - h) <= b.distPx;
    if (!eq) return a.distPx < b.distPx;
  } else if (va !== vb) return va;                     // валидное расстояние сильнее
  if (a.mode === OSNAP.END && (b.mode === OSNAP.PERPENDICULAR || b.mode === OSNAP.TANGENT)) return true;  // правило 10
  if (b.mode === OSNAP.END && (a.mode === OSNAP.PERPENDICULAR || a.mode === OSNAP.TANGENT)) return false;
  if (a.mode !== b.mode) return a.mode < b.mode;       // правило 11
  return false;                                        // правило 12 — держим прежнего
}

/**
 * Лучший кандидат в pick-box — с гистерезисом относительно УДЕРЖАННОЙ
 * привязки (prev): новый кандидат побеждает только по компаратору, поэтому
 * маркер не перескакивает между двумя почти равноудалёнными точками.
 *
 * @param {Array} cands кандидаты snap.js ({x,y,kind,id?})
 * @param {{x:number,y:number}} p курсор (мировые координаты скетча)
 * @param {Function} project мировая → экран
 * @param {object} opts { pickbox, on (kind→bool), prev (удержанное событие) }
 * @returns {object|null} событие привязки или null (в pick-box пусто)
 */
export function pickOsnap(cands, p, project, opts = {}) {
  const pickbox = opts.pickbox != null ? opts.pickbox : OSNAP_PICKBOX_PX;
  const pp = project(p);
  let held = null;
  if (opts.prev && opts.prev.mode) {
    const s = project(opts.prev);
    const d = Math.hypot(s.x - pp.x, s.y - pp.y);
    if (d <= pickbox) held = { ...opts.prev, distPx: d };   // прежняя точка ещё в зоне
  }
  let best = held;
  for (const q of cands || []) {
    // on — WHITELIST: hot-клавиши (БАЗИС: «клавиша ограничивает набор»)
    // задают только разрешённые виды; постоянный набор state.snaps полон
    if (opts.on && opts.on[q.kind] !== true && !q.reference) continue;
    const s = project(q);
    const d = Math.hypot(s.x - pp.x, s.y - pp.y);
    if (d > pickbox) continue;
    const ev = snapEvent(q, d);
    if (!best || snapEventBetter(ev, best)) best = ev;
  }
  return best && best.mode !== OSNAP.NONE ? best : null;
}

/**
 * Вторичные режимы — кандидаты с ТОЙ ЖЕ точкой, что у лучшего события
 * (Rhino CRhinoSnapEvent::SecondarySnapModes): маска совпавших режимов
 * для подсказки «конец + вершина» и т.п.
 * @returns {Array<number>} биты режимов
 */
export function secondaryModes(best, cands, project) {
  if (!best || !best.mode) return [];
  const out = [];
  for (const q of cands || []) {
    const mode = KIND_BIT[q.kind] != null ? KIND_BIT[q.kind] : OSNAP.POINT;
    if (mode === best.mode) continue;
    if (Math.abs(q.x - best.x) > 1e-6 || Math.abs(q.y - best.y) > 1e-6) continue;
    if (!out.includes(mode)) out.push(mode);
  }
  return out;
}

/**
 * Порог защёлкивания при перетаскивании: в первые OSNAP_DRAG_THRESHOLD_MS
 * привязка не применяется (быстрый сдвиг не «прилипает»).
 * @param {number|null} t0 performance.now() начала жеста
 * @param {number} now текущее время
 * @returns {boolean} true — привязку в этот кадр подавить
 */
export function dragSuppress(t0, now) {
  if (t0 == null) return false;
  return (now - t0) < OSNAP_DRAG_THRESHOLD_MS;
}
