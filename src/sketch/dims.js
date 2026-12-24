/**
 * Параметричные размеры 2D-редактора.
 *
 * По БАЗИС-Мебельщику (Drawings.pdf, гл. 11):
 *   11.4 линейные — 11.4.2 линейный, 11.4.4 цепной, 11.4.5 с общей размерной
 *        линией, 11.4.6 от общей базы; опции: ортогональность выносных линий,
 *        размер вдоль элемента, параллельный;
 *   11.5 угловые (в т.ч. цепной и от общей базы);
 *   11.6 радиальные, 11.7 диаметральные;
 *   11.2/11.3 параметры надписи (шрифт, курсив, точность, «звезда» — справочный).
 *
 * Размер здесь — УПРАВЛЯЮЩЕЕ ограничение: изменение значения двигает связанную
 * геометрию (в отличие от авторазмеров «по БАЗИС», которые аннотации).
 */
import * as M from './model.js';

export const DIM_TYPES = {
  linear: 'Линейный',
  aligned: 'Параллельный',
  radius: 'Радиус',
  diameter: 'Диаметр',
  angle: 'Угловой'
};

/** Точка по id. */
const P = (sk, id) => M.pointOf(sk, id);

/** Уникальный id размера. */
export function nextDimId(sk) {
  let m = 0;
  for (const d of sk.dims || []) if (d.id > m) m = d.id;
  return m + 1;
}

/**
 * Линейный размер между двумя точками.
 * @param {object} sk скетч
 * @param {number} p1 id первой точки
 * @param {number} p2 id второй точки
 * @param {object} opt {axis:'x'|'y'|'aligned', at:{x,y} — положение размерной линии,
 *                      value — значение (по умолчанию текущее), text, level}
 */
export function makeLinearDim(sk, p1, p2, opt = {}) {
  const a = P(sk, p1), b = P(sk, p2);
  if (!a || !b) return { ok: false, error: 'точки не найдены' };
  const axis = opt.axis || 'aligned';
  let value = opt.value;
  if (value == null) {
    if (axis === 'x') value = Math.abs(b.x - a.x);
    else if (axis === 'y') value = Math.abs(b.y - a.y);
    else value = Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (!(value > 0)) return { ok: false, error: 'размер должен быть больше нуля' };
  const cDist = { type: 'distancePP', refs: [M.P(p1), M.P(p2)], value, driving: true };
  // выравнивание по оси — чтобы размер управлял проекцией, а не косым расстоянием;
  // помечаем auxOf, чтобы ограничение пережило сброс вместе со своим размером
  const aux = axis === 'x' ? { type: 'horizontal', refs: [M.P(p1), M.P(p2)], driving: false }
    : axis === 'y' ? { type: 'vertical', refs: [M.P(p1), M.P(p2)], driving: false }
      : null;
  if (aux) M.addConstraint(sk, aux);
  M.addConstraint(sk, cDist);
  if (aux) aux.auxOf = cDist.id;
  const at = opt.at || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  /* Отступ размерной линии от измеряемой геометрии — фиксируем СРАЗУ:
     при правке геометрии линия остаётся на том же расстоянии и следует за
     отрезком (AutoCAD: размерная линия параллельна отрезку). */
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let off;
  if (axis === 'x') off = at.y - mid.y;
  else if (axis === 'y') off = at.x - mid.x;
  else {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    off = (at.x - mid.x) * nx + (at.y - mid.y) * ny;
  }
  const dim = {
    id: nextDimId(sk),
    type: axis === 'aligned' ? 'aligned' : 'linear',
    axis,
    p1, p2,
    at,
    off,
    value,
    text: opt.text != null ? opt.text : String(+value.toFixed(2)),
    constraint: cDist,          // ссылка на объект ограничения (не индекс!)
    level: opt.level || 0
  };
  sk.dims.push(dim);
  return { ok: true, dim };
}

/**
 * Радиальный или диаметральный размер по окружности/дуге.
 * @param {object} sk скетч
 * @param {number} entId id окружности или дуги
 * @param {object} opt {kind:'radius'|'diameter', value, at:{x,y}}
 */
export function makeRadiusDim(sk, entId, opt = {}) {
  const e = M.entityOf(sk, entId);
  if (!e || (e.type !== 'circle' && e.type !== 'arc')) return { ok: false, error: 'нужна окружность или дуга' };
  const kind = opt.kind === 'diameter' ? 'diameter' : 'radius';
  const value = opt.value != null ? opt.value : (kind === 'diameter' ? (e.r || 0) * 2 : (e.r || 0));
  if (!(value > 0)) return { ok: false, error: 'размер должен быть больше нуля' };
  const cR = { type: kind, refs: [M.E(entId)], value, driving: true };
  M.addConstraint(sk, cR);
  const c = P(sk, e.c);
  const at = opt.at || { x: c ? c.x + (e.r || 0) : 0, y: c ? c.y : 0 };
  /* Выносная линия: угол и длина за центром — запоминаем, чтобы подпись
     следовала за окружностью, а не оставалась на месте. */
  const ang = c ? Math.atan2(at.y - c.y, at.x - c.x) : 0;
  const len = c ? Math.hypot(at.x - c.x, at.y - c.y) - (e.r || 0) : 0;
  const dim = {
    id: nextDimId(sk),
    type: kind,
    ent: entId,
    at,
    off: { angle: ang, len },
    value,
    text: (kind === 'diameter' ? 'Ø' : 'R') + (+value.toFixed(2)),
    constraint: cR,
    level: opt.level || 0
  };
  sk.dims.push(dim);
  return { ok: true, dim };
}

/**
 * Угловой размер между двумя отрезками (их пересечение — вершина угла).
 * @param {object} sk скетч
 * @param {number} e1 id первого отрезка
 * @param {number} e2 id второго отрезка
 * @param {object} opt {value (градусы), at:{x,y}}
 */
export function makeAngleDim(sk, e1, e2, opt = {}) {
  const a = M.entityOf(sk, e1), b = M.entityOf(sk, e2);
  if (!a || !b || a.type !== 'line' || b.type !== 'line') return { ok: false, error: 'нужны два отрезка' };
  const pa = P(sk, a.p1), pb = P(sk, a.p2), qa = P(sk, b.p1), qb = P(sk, b.p2);
  if (!pa || !pb || !qa || !qb) return { ok: false, error: 'точки не найдены' };
  const d1 = { x: pb.x - pa.x, y: pb.y - pa.y }, d2 = { x: qb.x - qa.x, y: qb.y - qa.y };
  const ang = Math.atan2(d1.x * d2.y - d1.y * d2.x, d1.x * d2.x + d1.y * d2.y) * 180 / Math.PI;
  const value = opt.value != null ? opt.value : Math.abs(ang);
  const cA = { type: 'angle', refs: [M.E(e1), M.E(e2)], value: value * Math.PI / 180, driving: true };
  M.addConstraint(sk, cA);
  const at = opt.at || { x: (pa.x + qa.x) / 2, y: (pa.y + qa.y) / 2 };
  // вершина угла — пересечение отрезков; смещение подписи от неё запоминаем
  const vertex = lineIntersect(pa, pb, qa, qb) || pa;
  const dim = {
    id: nextDimId(sk),
    type: 'angle',
    e1, e2,
    at,
    off: { x: at.x - vertex.x, y: at.y - vertex.y },
    value,
    text: (+value.toFixed(1)) + '°',
    constraint: cA,
    level: opt.level || 0
  };
  sk.dims.push(dim);
  return { ok: true, dim };
}

/**
 * Цепочка размеров.
 * @param {object} sk скетч
 * @param {Array<number>} ptIds точки в порядке обхода
 * @param {object} opt {mode:'chain'|'base', axis:'x'|'y'|'aligned', offset (мм),
 *                      side:1|-1, level}
 * @returns {{ok:boolean, dims?:Array, error?:string}}
 */
export function dimChain(sk, ptIds, opt = {}) {
  const ids = (ptIds || []).filter(id => P(sk, id));
  if (ids.length < 2) return { ok: false, error: 'нужно минимум две точки' };
  const mode = opt.mode === 'base' ? 'base' : 'chain';
  const axis = opt.axis || 'x';
  const offset = opt.offset != null ? opt.offset : 12;
  const side = opt.side === -1 ? -1 : 1;
  const made = [];
  const first = P(sk, ids[0]);
  if (axis === 'x') {
    const at = { x: 0, y: first.y + side * offset };
    for (let i = 0; i < ids.length - 1; i++) {
      const a = P(sk, ids[i]), b = P(sk, ids[i + 1]);
      const r = makeLinearDim(sk, ids[i], ids[i + 1], {
        axis: 'x', at: { x: (a.x + b.x) / 2, y: at.y }, level: opt.level || 0
      });
      if (!r.ok) return r;
      made.push(r.dim);
    }
  } else if (axis === 'y') {
    const at = { x: first.x - side * offset, y: 0 };
    for (let i = 0; i < ids.length - 1; i++) {
      const a = P(sk, ids[i]), b = P(sk, ids[i + 1]);
      const r = makeLinearDim(sk, ids[i], ids[i + 1], {
        axis: 'y', at: { x: at.x, y: (a.y + b.y) / 2 }, level: opt.level || 0
      });
      if (!r.ok) return r;
      made.push(r.dim);
    }
  } else {
    // параллельные размеры (вдоль элемента) — от базы или по цепочке
    for (let i = 0; i < ids.length - 1; i++) {
      const a = P(sk, ids[i]), b = P(sk, ids[i + 1]);
      const r = makeLinearDim(sk, ids[i], ids[i + 1], {
        axis: 'aligned',
        at: { x: (a.x + b.x) / 2 + side * offset * 0.7, y: (a.y + b.y) / 2 + side * offset * 0.7 },
        level: opt.level || 0
      });
      if (!r.ok) return r;
      made.push(r.dim);
    }
  }
  // «от общей базы» — размеры от первой точки до каждой следующей
  if (mode === 'base') {
    const base = ids[0];
    for (let i = 2; i < ids.length; i++) {
      const a = P(sk, base), b = P(sk, ids[i]);
      const r = makeLinearDim(sk, base, ids[i], {
        axis: axis === 'aligned' ? 'aligned' : axis,
        at: axis === 'x' ? { x: (a.x + b.x) / 2, y: a.y + side * offset }
          : axis === 'y' ? { x: a.x - side * offset, y: (a.y + b.y) / 2 }
            : { x: (a.x + b.x) / 2 + side * offset * 0.7, y: (a.y + b.y) / 2 + side * offset * 0.7 },
        level: opt.level || 0
      });
      if (!r.ok) return r;
      made.push(r.dim);
    }
  }
  return { ok: true, dims: made };
}

/* ============================================================================
 * ПЕРЕСТРОЙКА РАЗМЕРОВ ПОД ИЗМЕНЕНИЯ ГЕОМЕТРИИ
 *
 * Правило пользователя: «размеры должны перестраиваться под изменения».
 * Значит размер — не «замороженная подпись», а живая привязка к геометрии:
 *   * при правке ГЕОМЕТРИИ размер пересчитывается по ней (измерение → значение
 *     → подпись), а его ограничение перестаёт мешать правке;
 *   * при правке САМОГО РАЗМЕРА ограничение работает как прежде — геометрия
 *     подстраивается под заданное значение.
 *
 * Это поведение AutoCAD (DIMASSOC=2, ассоциативный размер) и solidcraft:
 * перенос узла не «упирается» в размер, а тянет его за собой.
 * ========================================================================== */

/** Тип размера: явный (`d.type`) или по полям (старые размеры без type). */
export function dimKind(d) {
  if (!d) return null;
  if (d.type) return d.type;
  if (d.ent != null) return 'radius';
  if (d.e1 != null && d.e2 != null) return 'angle';
  if (d.p1 != null && d.p2 != null) {
    return (d.axis === 'x' || d.axis === 'y') ? 'linear' : 'aligned';
  }
  return null;
}

/** Радиус сущности. У дуги радиуса нет — он выводится из точек (solidcraft). */
export function entityRadius(sk, e) {
  if (!e) return 0;
  if (e.type === 'arc') {
    const c = M.pointOf(sk, e.c), p = M.pointOf(sk, e.p1);
    if (c && p) return Math.hypot(p.x - c.x, p.y - c.y);
  }
  return e.r || 0;
}

/** Угол между двумя отрезками (градусы, как в makeAngleDim). */
export function angleBetween(sk, id1, id2) {
  const a = M.entityOf(sk, id1), b = M.entityOf(sk, id2);
  if (!a || !b || a.type !== 'line' || b.type !== 'line') return null;
  const pa = P(sk, a.p1), pb = P(sk, a.p2), qa = P(sk, b.p1), qb = P(sk, b.p2);
  if (!pa || !pb || !qa || !qb) return null;
  const d1 = { x: pb.x - pa.x, y: pb.y - pa.y }, d2 = { x: qb.x - qa.x, y: qb.y - qa.y };
  const ang = Math.atan2(d1.x * d2.y - d1.y * d2.x, d1.x * d2.x + d1.y * d2.y) * 180 / Math.PI;
  return Math.abs(ang);
}

/**
 * Фактическое измерение размера по текущей геометрии (мм).
 * @returns {number|null} null — измерять нечего (геометрия исчезла)
 */
export function measureDim(sk, d) {
  const kind = dimKind(d);
  if (kind === 'linear' || kind === 'aligned') {
    const a = P(sk, d.p1), b = P(sk, d.p2);
    if (!a || !b) return null;
    if (d.axis === 'x') return Math.abs(b.x - a.x);
    if (d.axis === 'y') return Math.abs(b.y - a.y);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (kind === 'radius' || kind === 'diameter') {
    const e = M.entityOf(sk, d.ent);
    if (!e) return null;
    const r = entityRadius(sk, e);
    if (!(r > 0)) return null;
    return kind === 'diameter' ? r * 2 : r;
  }
  if (kind === 'angle') {
    const a = angleBetween(sk, d.e1, d.e2);
    return a == null ? null : a;
  }
  return null;
}

/** Подпись размера для значения. */
export function dimText(d, value) {
  const kind = dimKind(d);
  if (kind === 'diameter') return 'Ø' + (+value.toFixed(2));
  if (kind === 'radius') return 'R' + (+value.toFixed(2));
  if (kind === 'angle') return (+value.toFixed(1)) + '°';
  return String(+value.toFixed(2));
}

/**
 * Идентификаторы ограничений, принадлежащих размерам.
 * Их надо исключать из расчёта при правке геометрии: иначе размер «упирается»
 * и перенос узла молча ничего не делает.
 */
export function dimConstraintIds(sk) {
  const ids = new Set();
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;
    const c = M.dimConstraint(sk, d);
    if (c && c.id != null) ids.add(String(c.id));
  }
  return ids;
}

/**
 * Значение, которое надо записать в ограничение размера.
 * Ограничение линейного размера — ЕВКЛИДОВО расстояние, а показываем мы
 * проекцию по оси; они совпадают, пока держится вспомогательное выравнивание
 * (horizontal/vertical). Если выравнивание потерялось — пишем евклидово,
 * иначе ограничение и подпись разойдутся.
 */
function constraintValue(sk, d, measured) {
  const kind = dimKind(d);
  if (kind === 'angle') return measured * Math.PI / 180;
  if (kind === 'linear' && (d.axis === 'x' || d.axis === 'y')) {
    const a = P(sk, d.p1), b = P(sk, d.p2);
    if (a && b) {
      const euclid = Math.hypot(b.x - a.x, b.y - a.y);
      if (Math.abs(euclid - measured) > 0.01) return euclid;
    }
  }
  return measured;
}

/** Пересечение двух прямых (для вершины углового размера). */
function lineIntersect(p1, p2, q1, q2) {
  const d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  const d2x = q2.x - q1.x, d2y = q2.y - q1.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q1.x - p1.x) * d2y - (q1.y - p1.y) * d2x) / den;
  return { x: p1.x + d1x * t, y: p1.y + d1y * t };
}

/** Поставить размер на место: `at` — у новых размеров, `label` — у старых. */
function setDimAt(d, p) {
  d.at = { x: p.x, y: p.y };
  if (d.label) { d.label = d.at; d.x = d.at.x; d.y = d.at.y; }
}

/**
 * Поставить размерную линию на место: она сохраняет ОТСТУП от измеряемой
 * геометрии и следует за ней (AutoCAD: размерная линия остаётся параллельной
 * отрезку на том же расстоянии).
 */
function repositionDim(sk, d) {
  const kind = dimKind(d);
  const at = d.at || d.label || null;
  if (kind === 'linear' || kind === 'aligned') {
    const a = P(sk, d.p1), b = P(sk, d.p2);
    if (!a || !b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (d.axis === 'x') {
      const off = d.off != null ? d.off : (at ? at.y - mid.y : 0);
      d.off = off;
      setDimAt(d, { x: mid.x, y: mid.y + off });
    } else if (d.axis === 'y') {
      const off = d.off != null ? d.off : (at ? at.x - mid.x : 0);
      d.off = off;
      setDimAt(d, { x: mid.x + off, y: mid.y });
    } else {
      // параллельный: линия параллельна отрезку, отступ по нормали сохраняется
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      let off = d.off;
      if (off == null) off = at ? (at.x - mid.x) * nx + (at.y - mid.y) * ny : 0;
      d.off = off;
      setDimAt(d, { x: mid.x + nx * off, y: mid.y + ny * off });
    }
    return;
  }
  if (kind === 'radius' || kind === 'diameter') {
    const e = M.entityOf(sk, d.ent);
    if (!e) return;
    const c = P(sk, e.c);
    if (!c) return;
    const r = entityRadius(sk, e);
    let ang, len;
    if (d.off && typeof d.off === 'object') { ang = d.off.angle; len = d.off.len; }
    else if (at) {
      ang = Math.atan2(at.y - c.y, at.x - c.x);
      len = Math.hypot(at.x - c.x, at.y - c.y) - r;
    } else { ang = 0; len = 10; }
    d.off = { angle: ang, len };
    const rr = r + len;
    setDimAt(d, { x: c.x + Math.cos(ang) * rr, y: c.y + Math.sin(ang) * rr });
    return;
  }
  if (kind === 'angle') {
    const a = M.entityOf(sk, d.e1), b = M.entityOf(sk, d.e2);
    if (!a || !b) return;
    const pa = P(sk, a.p1), pb = P(sk, a.p2);
    const qa = P(sk, b.p1), qb = P(sk, b.p2);
    if (!pa || !pb || !qa || !qb) return;
    const v = lineIntersect(pa, pb, qa, qb) || pa;
    let off = d.off;
    if (!off) off = at ? { x: at.x - v.x, y: at.y - v.y } : { x: 0, y: 0 };
    d.off = off;
    setDimAt(d, { x: v.x + off.x, y: v.y + off.y });
  }
}

/**
 * Перестроить размеры под текущую геометрию.
 *
 * @param {object} sk скетч
 * @param {object} [opts]
 * @param {boolean} [opts.follow=true] true — размер ПОДТОЛКНУТЬ под геометрию:
 *   значение, подпись и ограничение становятся измеренными (правка геометрии
 *   тянет размер за собой); false — только пересчитать измерение, цели
 *   (значение размера) не трогать (правка самого размера).
 * @returns {{changed:number, broken:Array}} сколько размеров перестроено и
 *   каким нечего мерить (геометрия исчезла)
 */
export function rebuildDims(sk, opts = {}) {
  const { follow = true } = opts;
  const out = { changed: 0, broken: [] };
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;              // авторазмеры — аннотации БАЗИС
    if (!dimKind(d)) continue;
    const measured = measureDim(sk, d);
    if (measured == null || !isFinite(measured)) { out.broken.push(d.id); continue; }
    d.measured = measured;
    // размер с выражением — ведущий по формуле (БАЗИС: «размер по параметру»):
    // его значение переписывает выражение, а не геометрия
    if (!d.expr && follow) {
      const c = M.dimConstraint(sk, d);
      d.value = measured;
      d.text = dimText(d, measured);
      if (c) c.value = constraintValue(sk, d, measured);
    }
    repositionDim(sk, d);
    out.changed++;
  }
  return out;
}

/**
 * Скопировать размеры вместе с копиями геометрии (solidcraft: копия несёт
 * свои размеры). Размер, измеряющий НЕ скопированную геометрию, не копируется.
 *
 * @param {object} sk скетч
 * @param {object} o
 * @param {number[]} o.srcEnts исходные сущности
 * @param {Map<number,number>} o.entMap старая сущность → новая
 * @param {Map<number,number>} o.ptMap старая точка → новая
 * @param {(p:{x,y}) => {x,y}} o.xf преобразование точки
 * @returns {Array} новые размеры
 */
export function cloneDims(sk, { srcEnts = [], entMap = new Map(), ptMap = new Map(), xf = p => p } = {}) {
  const srcPts = new Set();
  for (const id of srcEnts) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) srcPts.add(pid);
  }
  const out = [];
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;
    const kind = dimKind(d);
    const src = M.dimConstraint(sk, d);
    let nd = null;
    let cons = null;
    if ((kind === 'linear' || kind === 'aligned') && d.p1 != null && d.p2 != null) {
      if (!srcPts.has(d.p1) || !srcPts.has(d.p2)) continue;
      const p1 = ptMap.get(d.p1), p2 = ptMap.get(d.p2);
      if (p1 == null || p2 == null) continue;
      cons = { type: 'distancePP', refs: [M.P(p1), M.P(p2)], value: src ? src.value : d.value, driving: true };
      M.addConstraint(sk, cons);
      // вспомогательное выравнивание оси (horizontal/vertical) — своё для копии
      const aux = (sk.constraints || []).find(c => c.auxOf != null && src && String(c.auxOf) === String(src.id));
      if (aux && (aux.type === 'horizontal' || aux.type === 'vertical')) {
        const na = { type: aux.type, refs: [M.P(p1), M.P(p2)], driving: false };
        M.addConstraint(sk, na);
        na.auxOf = cons.id;
      }
      nd = { ...d, id: nextDimId(sk), p1, p2, constraint: cons };
    } else if ((kind === 'radius' || kind === 'diameter') && d.ent != null) {
      const ent = entMap.get(d.ent);
      if (ent == null) continue;
      cons = { type: kind, refs: [M.E(ent)], value: src ? src.value : d.value, driving: true };
      M.addConstraint(sk, cons);
      nd = { ...d, id: nextDimId(sk), ent, constraint: cons };
    } else if (kind === 'angle' && d.e1 != null && d.e2 != null) {
      const e1 = entMap.get(d.e1), e2 = entMap.get(d.e2);
      if (e1 == null || e2 == null) continue;
      cons = { type: 'angle', refs: [M.E(e1), M.E(e2)], value: src ? src.value : d.value, driving: true };
      M.addConstraint(sk, cons);
      nd = { ...d, id: nextDimId(sk), e1, e2, constraint: cons };
    } else continue;

    // положение — по преобразованию; отступ пересчитается от новой геометрии
    delete nd.off;
    if (d.at) nd.at = xf(d.at);
    if (d.label) { nd.label = xf(d.label); nd.x = nd.label.x; nd.y = nd.label.y; }
    sk.dims.push(nd);
    out.push(nd);
  }
  return out;
}

/**
 * Отразить размеры вместе с геометрией (зеркало НА МЕСТЕ): подпись отражается
 * вместе с деталью, отступ пересчитывается от новой геометрии.
 * @param {object} sk скетч
 * @param {number[]} entIds отражаемые сущности
 * @param {(p:{x,y}) => {x,y}} xf отражение
 */
export function mirrorDims(sk, entIds, xf) {
  const ents = new Set(entIds || []);
  const pts = new Set();
  for (const id of ents) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) pts.add(pid);
  }
  const out = [];
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;
    const kind = dimKind(d);
    let hit = false;
    if (kind === 'linear' || kind === 'aligned') {
      hit = d.p1 != null && d.p2 != null && pts.has(d.p1) && pts.has(d.p2);
    } else if (kind === 'radius' || kind === 'diameter') {
      hit = d.ent != null && ents.has(d.ent);
    } else if (kind === 'angle') {
      hit = d.e1 != null && d.e2 != null && ents.has(d.e1) && ents.has(d.e2);
    }
    if (!hit) continue;
    delete d.off;                    // отступ пересчитается от новой геометрии
    if (d.at) d.at = xf(d.at);
    if (d.label) { d.label = xf(d.label); d.x = d.label.x; d.y = d.label.y; }
    out.push(d);
  }
  return out;
}

/**
 * Изменить значение размера (параметрично) — двигает связанную геометрию.
 * @returns {{ok:boolean, error?:string}}
 */
export function setDimValue(sk, dimId, value) {
  const d = (sk.dims || []).find(x => x && x.id === dimId);
  if (!d) return { ok: false, error: 'размер не найден' };
  if (!(value > 0)) return { ok: false, error: 'значение должно быть больше нуля' };
  const c = M.dimConstraint(sk, d);
  if (!c) return { ok: false, error: 'размер не связан с геометрией' };
  c.value = d.type === 'angle' ? value * Math.PI / 180 : value;
  d.value = value;
  d.text = d.type === 'diameter' ? 'Ø' + (+value.toFixed(2))
    : d.type === 'radius' ? 'R' + (+value.toFixed(2))
      : d.type === 'angle' ? (+value.toFixed(1)) + '°'
        : String(+value.toFixed(2));
  return { ok: true };
}

/* ============================================================================
 * ПЕРЕПРИВЯЗКА РАЗМЕРОВ ПОСЛЕ ПЕРЕСОЗДАНИЯ ГЕОМЕТРИИ
 *
 * Смещение, булевы, вырез, разбиение и скругление ПЕРЕСОЗДАЮТ геометрию:
 * старые точки и сущности исчезают, а вместе с ними исчезает и размер
 * (removeEntity удаляет размер, чьё ограничение исчезло). Пользователь при
 * этом теряет размеры — а по правилу «размеры должны перестраиваться под
 * изменения» (итерация 28, AutoCAD DIMASSOC=2) они должны выжить.
 *
 * Поэтому: СНИМОК привязок ДО операции → операция → ПЕРЕПРИВЯЗКА к новой
 * геометрии → размер снова живой и перестраивается по ней.
 *
 * Как ищем новую цель:
 *   * линейный/параллельный — ближайшие угловые точки к прежним (с учётом
 *     перестановки концов) + проверка, что новое значение правдоподобно;
 *   * радиус/диаметр — сущность того же типа с тем же радиусом рядом;
 *   * угловой — две прямые с тем же направлением рядом.
 * ========================================================================== */

/** Угловые точки сущности (для линейных размеров): концы отрезка/дуги. */
function cornerPointIds(e) {
  if (!e) return [];
  if (e.type === 'line') return [e.p1, e.p2];
  if (e.type === 'arc') return [e.p1, e.p2];
  if (e.type === 'spline') return e.pts || [];
  return [];
}

/** Все угловые точки скетча с координатами. */
function cornerPointList(sk) {
  const out = [];
  const seen = new Set();
  for (const e of sk.entities) {
    for (const pid of cornerPointIds(e)) {
      if (seen.has(pid)) continue;
      seen.add(pid);
      const p = P(sk, pid);
      if (p) out.push({ id: pid, x: p.x, y: p.y });
    }
  }
  return out;
}

/**
 * Допуск перепривязки: 15 % от диагонали габарита, но не меньше 5 мм.
 * Смещение/скругление сдвигают точки на величину своих параметров (Dl, R),
 * поэтому допуск должен быть заметно больше типичного сдвига.
 */
function rebindTol(sk) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of sk.entities) {
    for (const pid of M.entityPoints(e)) {
      const p = P(sk, pid);
      if (!p) continue;
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
  }
  if (!isFinite(x0)) return 5;
  return Math.max(5, Math.hypot(x1 - x0, y1 - y0) * 0.15);
}

/** Измерение между двумя точками по оси размера. */
function axisValue(axis, a, b) {
  if (axis === 'x') return Math.abs(b.x - a.x);
  if (axis === 'y') return Math.abs(b.y - a.y);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Жив ли размер: ограничение на месте и цели измерения существуют. */
function dimAlive(sk, d) {
  const c = M.dimConstraint(sk, d);
  if (!c) return false;
  const kind = dimKind(d);
  if (kind === 'linear' || kind === 'aligned') return !!(P(sk, d.p1) && P(sk, d.p2));
  if (kind === 'radius' || kind === 'diameter') return !!M.entityOf(sk, d.ent);
  if (kind === 'angle') return !!(M.entityOf(sk, d.e1) && M.entityOf(sk, d.e2));
  return true;
}

/**
 * Снимок привязок размеров — ДО операции, пересоздающей геометрию.
 * @param {object} sk скетч
 * @returns {Array} по размеру: что он измерял и где это было
 */
export function captureDimRefs(sk) {
  const out = [];
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;              // авторазмеры — аннотации БАЗИС
    const kind = dimKind(d);
    if (!kind) continue;
    const rec = { dim: d, kind, id: d.id, value: measureDim(sk, d) };
    rec.tol = rebindTol(sk);        // масштаб ДО операции — допуск не должен «схлопнуться»
    if (kind === 'linear' || kind === 'aligned') {
      const a = P(sk, d.p1), b = P(sk, d.p2);
      if (!a || !b) continue;
      rec.p1 = { x: a.x, y: a.y };
      rec.p2 = { x: b.x, y: b.y };
      rec.axis = d.axis || 'aligned';
    } else if (kind === 'radius' || kind === 'diameter') {
      const e = M.entityOf(sk, d.ent);
      if (!e) continue;
      const c = P(sk, e.c);
      if (!c) continue;
      rec.c = { x: c.x, y: c.y };
      rec.r = entityRadius(sk, e);
    } else if (kind === 'angle') {
      const e1 = M.entityOf(sk, d.e1), e2 = M.entityOf(sk, d.e2);
      if (!e1 || !e2 || e1.type !== 'line' || e2.type !== 'line') continue;
      const a1 = P(sk, e1.p1), b1 = P(sk, e1.p2), a2 = P(sk, e2.p1), b2 = P(sk, e2.p2);
      if (!a1 || !b1 || !a2 || !b2) continue;
      rec.l1 = { a: { x: a1.x, y: a1.y }, b: { x: b1.x, y: b1.y } };
      rec.l2 = { a: { x: a2.x, y: a2.y }, b: { x: b2.x, y: b2.y } };
    } else continue;
    out.push(rec);
  }
  return out;
}

/** Ближайшие точки к двум прежним точкам (с учётом перестановки концов). */
function rebindLinear(rec, pts, tol) {
  /* Допуск для конкретного размера: сдвиг обычно соразмерен самому размеру
     (смещение на 10 мм у размера 100 мм), поэтому берём меньшее из общего
     допуска и половины прежнего значения — и не меньше 5 мм. */
  const lim = rec.value > 0
    ? Math.max(5, Math.min(tol, rec.value * 0.5))
    : tol;
  const near = (from) => {
    const list = [];
    for (const q of pts) {
      const d = Math.hypot(q.x - from.x, q.y - from.y);
      if (d <= lim) list.push({ q, d });
    }
    list.sort((a, b) => a.d - b.d);
    return list.slice(0, 6);
  };
  const best = (X, Y) => {
    let r = null;
    for (const a of X) for (const b of Y) {
      if (a.q.id === b.q.id) continue;
      const cost = a.d + b.d;
      if (!r || cost < r.cost) r = { q1: a.q, q2: b.q, cost };
    }
    return r;
  };
  const A = near(rec.p1), B = near(rec.p2);
  if (!A.length || !B.length) return null;
  const direct = best(A, B);
  const swapped = best(B, A);
  let pick = null;
  if (direct && swapped) pick = direct.cost <= swapped.cost ? direct : { q1: swapped.q2, q2: swapped.q1, cost: swapped.cost };
  else if (direct) pick = direct;
  else if (swapped) pick = { q1: swapped.q2, q2: swapped.q1, cost: swapped.cost };
  if (!pick) return null;
  const v = axisValue(rec.axis, pick.q1, pick.q2);
  if (!(v > 0)) return null;
  // новое значение должно остаться правдоподобным — иначе это не тот размер
  if (rec.value > 0 && Math.abs(v - rec.value) > Math.max(1.5, rec.value * 0.5)) return null;
  return pick;
}

/** Радиусный/диаметральный: та же окружность (или дуга) рядом. */
function rebindRadius(sk, rec, tol) {
  let best = null;
  for (const e of sk.entities) {
    if (e.type !== 'circle' && e.type !== 'arc') continue;
    const c = P(sk, e.c);
    if (!c) continue;
    const r = entityRadius(sk, e);
    if (!(r > 0)) continue;
    if (Math.abs(r - rec.r) > Math.max(0.05, rec.r * 0.02)) continue;
    const d = Math.hypot(c.x - rec.c.x, c.y - rec.c.y);
    if (d > tol) continue;
    if (!best || d < best.d) best = { ent: e.id, d, r };
  }
  return best;
}

/** Прямая с тем же направлением рядом с прежней. */
function findLineByDir(sk, old, tol) {
  const od = { x: old.b.x - old.a.x, y: old.b.y - old.a.y };
  const ol = Math.hypot(od.x, od.y) || 1;
  const om = { x: (old.a.x + old.b.x) / 2, y: (old.a.y + old.b.y) / 2 };
  let best = null;
  for (const e of sk.entities) {
    if (e.type !== 'line') continue;
    const a = P(sk, e.p1), b = P(sk, e.p2);
    if (!a || !b) continue;
    const d = { x: b.x - a.x, y: b.y - a.y };
    const l = Math.hypot(d.x, d.y) || 1;
    // отрезок не ориентирован — направление сравниваем до знака
    const cosang = Math.abs((d.x * od.x + d.y * od.y) / (l * ol));
    if (cosang < Math.cos(0.3 * Math.PI / 180)) continue;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.hypot(m.x - om.x, m.y - om.y);
    if (dist > tol) continue;
    if (!best || dist < best.dist) best = { id: e.id, dist };
  }
  return best ? best.id : null;
}

/** Угловой: две прямые с прежними направлениями. */
function rebindAngle(sk, rec, tol) {
  const e1 = findLineByDir(sk, rec.l1, tol);
  const e2 = findLineByDir(sk, rec.l2, tol);
  if (!e1 || !e2 || e1 === e2) return null;
  return { e1, e2 };
}

/** Пересоздать ограничение размера на новой цели. */
function applyRebind(sk, d, rec, hit) {
  if (rec.kind === 'linear' || rec.kind === 'aligned') {
    const v = axisValue(rec.axis, hit.q1, hit.q2);
    if (!(v > 0)) return false;
    d.p1 = hit.q1.id;
    d.p2 = hit.q2.id;
    const c = { type: 'distancePP', refs: [M.P(d.p1), M.P(d.p2)], value: v, driving: true };
    M.addConstraint(sk, c);
    if (rec.axis === 'x' || rec.axis === 'y') {
      const aux = {
        type: rec.axis === 'x' ? 'horizontal' : 'vertical',
        refs: [M.P(d.p1), M.P(d.p2)],
        driving: false
      };
      M.addConstraint(sk, aux);
      aux.auxOf = c.id;
    }
    d.constraint = c;
    d.value = v;
    d.text = dimText(d, v);
    return true;
  }
  if (rec.kind === 'radius' || rec.kind === 'diameter') {
    d.ent = hit.ent;
    const c = { type: rec.kind, refs: [M.E(d.ent)], value: hit.r, driving: true };
    M.addConstraint(sk, c);
    d.constraint = c;
    d.value = rec.kind === 'diameter' ? hit.r * 2 : hit.r;
    d.text = dimText(d, d.value);
    return true;
  }
  if (rec.kind === 'angle') {
    const ang = angleBetween(sk, hit.e1, hit.e2);
    if (ang == null) return false;
    d.e1 = hit.e1;
    d.e2 = hit.e2;
    const c = { type: 'angle', refs: [M.E(hit.e1), M.E(hit.e2)], value: ang * Math.PI / 180, driving: true };
    M.addConstraint(sk, c);
    d.constraint = c;
    d.value = ang;
    d.text = dimText(d, ang);
    return true;
  }
  return false;
}

/**
 * Перепривязать размеры к новой геометрии (после операции, пересоздавшей её).
 *
 * @param {object} sk скетч
 * @param {Array} snap снимок из captureDimRefs
 * @returns {{rebound:number, lost:Array}} сколько размеров перепривязано и
 *   каким не нашлось новой цели
 */
export function rebindDims(sk, snap) {
  const out = { rebound: 0, lost: [] };
  if (!snap || !snap.length) return out;
  const pts = cornerPointList(sk);
  const tol0 = rebindTol(sk);
  for (const rec of snap) {
    const d = rec.dim;
    if (dimAlive(sk, d)) continue;            // размер выжил — пересчитает rebuildDims
    const tol = Math.max(tol0, rec.tol || 0);
    let hit = null;
    if (rec.kind === 'linear' || rec.kind === 'aligned') hit = rebindLinear(rec, pts, tol);
    else if (rec.kind === 'radius' || rec.kind === 'diameter') hit = rebindRadius(sk, rec, tol);
    else if (rec.kind === 'angle') hit = rebindAngle(sk, rec, tol);
    if (!hit || !applyRebind(sk, d, rec, hit)) { out.lost.push(d.id); continue; }
    if (!(sk.dims || []).includes(d)) sk.dims.push(d);
    out.rebound++;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* стиль размеров (DimensionStyle, контракт Rhino — подмножество:      */
/* TextHeight, ArrowType, ExtensionLineOffset/Extension,               */
/* LengthResolution, ZeroSuppress, Prefix/Suffix) — Ф5г плана          */
/* ------------------------------------------------------------------ */

/** Стиль по умолчанию (значения текущего рендера — засечка Plotter, 10 px). */
export const DEFAULT_DIM_STYLE = {
  textHeight: 10,        // высота текста, px экрана
  arrow: 'slash',        // 'slash' | 'arrow' | 'dot' — засечка/стрелка/точка
  extOffset: 0,          // отступ выносной от измеряемой точки, мм
  extExtend: 0,          // вынос за размерную линию, мм
  resolution: 2,         // знаков после запятой (LengthResolution)
  zeroSuppress: false,   // убирать хвостовые нули (ZeroSuppress)
  prefix: '',            // префикс текста размера
  suffix: ''             // суффикс текста размера
};

const ARROWS = new Set(['slash', 'arrow', 'dot']);

/** Нормализованный стиль скетча: поля поверх умолчаний, без мусора. */
export function dimStyleOf(sk) {
  const s = (sk && sk.dimStyle) || {};
  const out = { ...DEFAULT_DIM_STYLE };
  if (isFinite(s.textHeight) && s.textHeight >= 6 && s.textHeight <= 40) out.textHeight = s.textHeight;
  if (ARROWS.has(s.arrow)) out.arrow = s.arrow;
  if (isFinite(s.extOffset) && s.extOffset >= 0) out.extOffset = s.extOffset;
  if (isFinite(s.extExtend) && s.extExtend >= 0) out.extExtend = s.extExtend;
  if (Number.isInteger(s.resolution) && s.resolution >= 0 && s.resolution <= 4) out.resolution = s.resolution;
  out.zeroSuppress = !!s.zeroSuppress;
  out.prefix = typeof s.prefix === 'string' ? s.prefix : '';
  out.suffix = typeof s.suffix === 'string' ? s.suffix : '';
  return out;
}

/** Записать стиль в скетч (патч поверх текущего), вернёт нормализованный. */
export function setDimStyle(sk, patch = {}) {
  sk.dimStyle = { ...(sk.dimStyle || {}), ...patch };
  sk.dimStyle = dimStyleOf(sk);
  return sk.dimStyle;
}

/**
 * Текст размера по значению и стилю (Rhino dimText + DimensionStyle).
 * Символ вида — Ø/R/°; затем значение с точностью resolution;
 * ZeroSuppress убирает хвостовые нули; префикс/суффикс — вокруг всего.
 * @returns {string}
 */
export function formatDimValue(value, style, kind) {
  const st = style ? dimStyleOf({ dimStyle: style }) : DEFAULT_DIM_STYLE;
  const v = Number(value) || 0;
  let num = v.toFixed(st.resolution);
  if (st.zeroSuppress) {
    num = st.resolution > 0 ? num.replace(/\.?0+$/, '') : num;
    num = num === '-0' ? '0' : num;
  }
  let body;
  if (kind === 'diameter') body = 'Ø' + num;
  else if (kind === 'radius') body = 'R' + num;
  else if (kind === 'angle') body = num + '°';
  else body = num;
  return (st.prefix || '') + body + (st.suffix || '');
}

/* ============================================================================
 * УЗЛОВЫЕ ТОЧКИ РАЗМЕРОВ (grips) — редактирование на холсте
 *
 * Размер — живая привязка к геометрии (AutoCAD DIMASSOC=2). Узловые ручки:
 *   * 'dimpoint' — измеряемые точки (p1/p2 у линейного, центр у радиального);
 *     перетаскивание двигает точку скетча, решатель тянет геометрию,
 *     размер следует за ней (associativity сохраняется);
 *   * 'dimline' — позиция размерной линии (at); перетаскивание меняет
 *     отступ/положение линии, ЗНАЧЕНИЕ РАЗМЕРА НЕ МЕНЯЕТСЯ.
 * ========================================================================== */

/**
 * Узловые точки параметричного размера.
 * @param {object} sk скетч
 * @param {object} d размер
 * @returns {Array<{key:string, kind:string, ptId:number|null, dimId:number, x:number, y:number}>}
 *   kind: 'dimpoint' | 'dimline'
 */
export function dimGripsOf(sk, d) {
  const out = [];
  if (!d || d.auto) return out;
  const kind = dimKind(d);
  if (kind === 'linear' || kind === 'aligned') {
    const a = P(sk, d.p1), b = P(sk, d.p2);
    if (a) out.push({ key: 'p1', kind: 'dimpoint', ptId: d.p1, dimId: d.id, x: a.x, y: a.y });
    if (b) out.push({ key: 'p2', kind: 'dimpoint', ptId: d.p2, dimId: d.id, x: b.x, y: b.y });
    const at = d.at || d.label;
    if (at) out.push({ key: 'line', kind: 'dimline', ptId: null, dimId: d.id, x: at.x, y: at.y });
  } else if (kind === 'radius' || kind === 'diameter') {
    const e = M.entityOf(sk, d.ent);
    const c = e ? P(sk, e.c) : null;
    if (c) out.push({ key: 'center', kind: 'dimpoint', ptId: e.c, dimId: d.id, x: c.x, y: c.y });
    const at = d.at || d.label;
    if (at) out.push({ key: 'line', kind: 'dimline', ptId: null, dimId: d.id, x: at.x, y: at.y });
  } else if (kind === 'angle') {
    const at = d.at || d.label;
    if (at) out.push({ key: 'line', kind: 'dimline', ptId: null, dimId: d.id, x: at.x, y: at.y });
  }
  return out;
}

/**
 * Узлы всех параметричных размеров (для подсветки/подбора).
 * @param {object} sk скетч
 * @returns {Array} узлы с dimId
 */
export function dimGripsAll(sk) {
  const out = [];
  for (const d of (sk.dims || [])) {
    for (const g of dimGripsOf(sk, d)) out.push(g);
  }
  return out;
}

/**
 * Цель перетаскивания узла размера.
 * @returns {{mode:'point'|'dimline', dimId:number, points:number[]}|null}
 */
export function dimGripTarget(sk, grip) {
  const d = (sk.dims || []).find(x => x && x.id === grip.dimId);
  if (!d) return null;
  if (grip.kind === 'dimpoint' && grip.ptId != null) {
    return { mode: 'point', dimId: d.id, points: [grip.ptId] };
  }
  if (grip.kind === 'dimline') {
    return { mode: 'dimline', dimId: d.id, points: [] };
  }
  return null;
}

/**
 * Ближайший узел размера к курсору (экранные пиксели).
 * @param {object} sk скетч
 * @param {{x:number,y:number}} screen курсор в пикселях
 * @param {(p:object)=>{x:number,y:number}} project мировые → экранные
 * @param {number} tolPx радиус захвата, px
 * @returns {{dimId:number, key:string, kind:string, ptId:number|null, x:number, y:number}|null}
 */
export function pickDimGrip(sk, screen, project, tolPx = 7) {
  let best = null, bd = tolPx;
  for (const g of dimGripsAll(sk)) {
    const s = project({ x: g.x, y: g.y });
    if (!s) continue;
    const d = Math.hypot(s.x - screen.x, s.y - screen.y);
    if (d <= bd) { bd = d; best = g; }
  }
  return best;
}

/**
 * Ближайший размер к курсору по его узлам (для клика — выбрать размер).
 * @returns {{dimId:number}|null}
 */
export function pickDim(sk, screen, project, tolPx = 7) {
  const g = pickDimGrip(sk, screen, project, tolPx);
  return g ? { dimId: g.dimId } : null;
}

/**
 * ID размеров, попадающих в прямоугольник (для рамочного выделения).
 * Проверяем габарит размерной линии и узлов.
 * @param {object} sk скетч
 * @param {{x0,y0,x1,y1}} box прямоугольник в мировых координатах
 * @param {'window'|'crossing'} mode
 * @returns {number[]} ID размеров
 */
export function dimsInBox(sk, box, mode = 'crossing') {
  const out = [];
  const b = {
    x0: Math.min(box.x0, box.x1), x1: Math.max(box.x0, box.x1),
    y0: Math.min(box.y0, box.y1), y1: Math.max(box.y0, box.y1)
  };
  for (const d of (sk.dims || [])) {
    if (!d || d.auto) continue;
    const grips = dimGripsOf(sk, d);
    if (!grips.length) continue;
    // габарит всех узлов размера
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const g of grips) {
      x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x);
      y0 = Math.min(y0, g.y); y1 = Math.max(y1, g.y);
    }
    if (!isFinite(x0)) continue;
    const inside = x0 >= b.x0 && x1 <= b.x1 && y0 >= b.y0 && y1 <= b.y1;
    const intersects = !(x1 < b.x0 || x0 > b.x1 || y1 < b.y0 || y0 > b.y1);
    if (mode === 'window' ? inside : (inside || intersects)) out.push(d.id);
  }
  return out;
}

/**
 * Переместить размерную линию в новую позицию (значение не меняется).
 * Отступ пересчитывается от измеряемой геометрии.
 * @param {object} sk скетч
 * @param {number} dimId id размера
 * @param {{x:number,y:number}} at новая позиция линии (мировые координаты)
 * @returns {{ok:boolean, error?:string}}
 */
export function moveDimLineTo(sk, dimId, at) {
  const d = (sk.dims || []).find(x => x && x.id === dimId);
  if (!d) return { ok: false, error: 'размер не найден' };
  const kind = dimKind(d);
  if (kind === 'linear' || kind === 'aligned') {
    const a = P(sk, d.p1), b = P(sk, d.p2);
    if (!a || !b) return { ok: false, error: 'геометрия размера исчезла' };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (d.axis === 'x') {
      d.off = at.y - mid.y;
      d.at = { x: mid.x, y: at.y };
    } else if (d.axis === 'y') {
      d.off = at.x - mid.x;
      d.at = { x: at.x, y: mid.y };
    } else {
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      d.off = (at.x - mid.x) * nx + (at.y - mid.y) * ny;
      d.at = { x: mid.x + nx * d.off, y: mid.y + ny * d.off };
    }
    if (d.label) { d.label = d.at; d.x = d.at.x; d.y = d.at.y; }
    return { ok: true };
  }
  if (kind === 'radius' || kind === 'diameter') {
    const e = M.entityOf(sk, d.ent);
    const c = e ? P(sk, e.c) : null;
    if (!c) return { ok: false, error: 'геометрия размера исчезла' };
    const r = entityRadius(sk, e);
    const ang = Math.atan2(at.y - c.y, at.x - c.x);
    const len = Math.hypot(at.x - c.x, at.y - c.y) - r;
    d.off = { angle: ang, len };
    const rr = r + len;
    d.at = { x: c.x + Math.cos(ang) * rr, y: c.y + Math.sin(ang) * rr };
    if (d.label) { d.label = d.at; d.x = d.at.x; d.y = d.at.y; }
    return { ok: true };
  }
  if (kind === 'angle') {
    const a = M.entityOf(sk, d.e1), b = M.entityOf(sk, d.e2);
    if (!a || !b) return { ok: false, error: 'геометрия размера исчезла' };
    const pa = P(sk, a.p1), pb = P(sk, a.p2);
    const qa = P(sk, b.p1), qb = P(sk, b.p2);
    if (!pa || !pb || !qa || !qb) return { ok: false, error: 'геометрия размера исчезла' };
    const v = lineIntersect(pa, pb, qa, qb) || pa;
    d.off = { x: at.x - v.x, y: at.y - v.y };
    d.at = { x: at.x, y: at.y };
    if (d.label) { d.label = d.at; d.x = d.at.x; d.y = d.at.y; }
    return { ok: true };
  }
  return { ok: false, error: 'неизвестный тип размера' };
}
