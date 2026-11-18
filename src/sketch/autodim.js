// Авторазмеры по БАЗИС: размерные цепочки к отверстиям + габаритные размеры.
//
// Правила сняты с настоящих рабочих чертежей БАЗИС-Мебельщика
// («ЛЛЕНФ329 чертежи.pdf», листы 2–3) и с описания алгоритма (sapr.ru/article/19938):
//
//   * ЦЕПОЧКА строится ОТ БАЗЫ (края детали) через координаты отверстий
//     и замыкается на противоположный край: сумма звеньев = габарит по оси.
//     Пример с чертежа: 87,5 | 45 | 581 | 45 | 87,5*  (сумма 846 = высота).
//   * Каждая группа отверстий (вид крепежа) получает СВОЮ цепочку:
//     на чертеже ⌀3×1, ⌀5×12 и ⌀35×12 размечены разными цепочками.
//   * Цепочки разводятся по УРОВНЯМ, чтобы не пересекаться и не мешать чертежу.
//   * ГАБАРИТНЫЕ размеры — самый внешний уровень (дальше всех от детали).
//   * Замыкающее звено цепочки — справочный размер (звёздочка «*»):
//     оно вычисляется из габарита, а не снимается с чертежа.
//
// Размеры here — АННОТАЦИИ (как в БАЗИС, где 2D непараметричен): они не ведут
// геометрию, а показывают расстояние. Поэтому у них нет ограничения в решателе,
// только координаты концов и линии размера.

import * as M from './model.js';
import { HOLE, holeGroupLabel } from '../ops/holetable.js';

export const AUTO_DIM_DEFAULTS = {
  face: 'top',          // сторона панели: top | bottom
  chains: true,        // цепочки к отверстиям
  overall: true,       // габаритные размеры
  refMarks: true,      // помечать замыкающие звенья звёздочкой
  edgeGap: 10,         // мм от края детали до ближайшей размерной линии
  levelGap: 14,        // мм между уровнями размерных линий
  textGap: 4,          // мм от размерной линии до текста
  tol: 0.05,           // допуск совпадения координат
  base: 'left-bottom'  // база размеров: от какого края считаем цепочки
};

/** Формат числа как в БАЗИС: запятая, без хвостовых нулей. */
export function fmtAuto(v) {
  if (!isFinite(v)) return '—';
  const r = Math.round(v * 1000) / 1000;
  return String(r).replace('.', ',');
}

/** Тип отверстия по БАЗИС: сквозное / лицевое / обратное / торцевое. */
export function typeOf(h) {
  if (h && h.type) return h.type;
  const side = h && h.side;
  if (side === 'both') return HOLE.THROUGH;
  if (side === 'top') return HOLE.FRONT;
  if (side === 'bottom') return HOLE.BACK;
  return HOLE.END;
}

/**
 * Отверстия, видимые с текущей стороны, с координатами в системе панели.
 * @param {boolean} [includeOther] true — вернуть ВСЕ отверстия (в т.ч. с другой
 *        стороны): на чертеже они показываются пунктиром (как в БАЗИС).
 */
export function visibleHoles(sk, face, includeOther) {
  const out = [];
  for (const e of sk.entities || []) {
    const m = e.meta;
    if (!m || m.role !== 'hole' || e.type !== 'circle') continue;
    const type = typeOf(m);
    // видимость: сквозные и торцевые видны с обеих сторон, лицевые — только
    // с лицевой, обратные — только с обратной (как в БАЗИС)
    if (!includeOther) {
      if (face === 'top' && type === HOLE.BACK) continue;
      if (face === 'bottom' && type === HOLE.FRONT) continue;
    }
    const c = M.pointOf(sk, e.c);
    if (!c || !isFinite(c.x) || !isFinite(c.y)) continue;
    out.push({
      x: c.x, y: c.y,
      d: m.d != null ? m.d : (e.r || 0) * 2,
      // у сквозного глубина в таблице БАЗИС не указывается
      depth: type === HOLE.THROUGH ? null : (m.depth != null ? m.depth : null),
      type,
      side: m.side || 'both',
      kind: m.kind || 'face',
      idx: m.idx
    });
  }
  return out;
}

/** Габарит профиля панели в системе скетча (без отверстий и вспомогательной геометрии). */
export function profileBox(sk) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = p => {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  };
  for (const e of sk.entities || []) {
    const m = e.meta;
    if (m && (m.role === 'hole' || m.role === 'cut')) continue;
    // вспомогательная геометрия (нарисованная пользователем) в профиль не входит
    if (m && m.loop == null && !m.section) continue;
    for (const id of M.entityPoints(e)) put(M.pointOf(sk, id));
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/**
 * Подпись группы отверстий — та же строка, что заголовок группы в таблице
 * отверстий БАЗИС («4отв ⌀3×1»), чтобы цепочки и таблица говорили одинаково.
 */
export function groupLabel(g) {
  const base = holeGroupLabel((g.holes || []).length, g.d, g.depth);
  return g.type === HOLE.END ? base + ' торец' : base;
}

/**
 * Подпись типа отверстия в конце размерной цепочки — как в БАЗИС:
 * «Ø5×34 торц.», «Ø5×13 лиц.», «Ø8 сквоз.».
 */
export function chainTypeLabel(g) {
  const d = fmtAuto(g.d);
  const dep = g.depth != null && g.depth !== undefined ? '×' + fmtAuto(g.depth) : '';
  if (g.type === HOLE.END) return `Ø${d}${dep} торц.`;
  if (g.type === HOLE.THROUGH) return `Ø${d} сквоз.`;
  if (g.type === HOLE.FRONT) return `Ø${d}${dep} лиц.`;
  return `Ø${d}${dep} обр.`;
}

/**
 * Группировка отверстий — ТА ЖЕ, что в таблице отверстий: по виду крепежа
 * (тип БАЗИС + ⌀ + глубина). На этой группировке строятся размерные цепочки.
 */
export function groupHoles(holes, tol = AUTO_DIM_DEFAULTS.tol) {
  const groups = [];
  for (const h of holes) {
    const type = typeOf(h);
    let g = groups.find(x =>
      x.type === type &&
      Math.abs(x.d - h.d) < tol &&
      Math.abs((x.depth ?? -1) - (h.depth ?? -1)) < tol);
    if (!g) {
      g = { type, d: h.d, depth: h.depth, side: h.side, holes: [] };
      groups.push(g);
    }
    g.holes.push(h);
  }
  return groups;
}

/** Уникальные координаты отверстий по оси, отсортированные. */
function axisCoords(holes, axis, tol) {
  const vals = holes.map(h => h[axis]).sort((a, b) => a - b);
  const out = [];
  for (const v of vals) {
    if (!out.length || Math.abs(out[out.length - 1] - v) > tol) out.push(v);
  }
  return out;
}

/**
 * Звенья цепочки: от базового края через отверстия к противоположному краю.
 * @returns {Array<{a:object,b:object,value:number,ref:boolean}>}
 */
export function chainSegments(holes, axis, box, opts = {}) {
  const tol = opts.tol ?? AUTO_DIM_DEFAULTS.tol;
  const fromLeft = (opts.base || 'left-bottom').indexOf('left') >= 0;
  const edgeFrom = axis === 'x' ? (fromLeft ? box.x0 : box.x1) : (fromLeft ? box.y0 : box.y1);
  const edgeTo = axis === 'x' ? (fromLeft ? box.x1 : box.x0) : (fromLeft ? box.y1 : box.y0);
  const dir = edgeTo > edgeFrom ? 1 : -1;

  const coords = axisCoords(holes, axis, tol)
    .filter(v => v > Math.min(edgeFrom, edgeTo) + tol && v < Math.max(edgeFrom, edgeTo) - tol)
    .sort((a, b) => (dir > 0 ? a - b : b - a));

  if (!coords.length) return [];

  // узлы цепочки: край → отверстия → противоположный край
  const stops = [{ coord: edgeFrom, hole: null }]
    .concat(coords.map(c => ({ coord: c, hole: holes.find(h => Math.abs(h[axis] - c) <= tol) })))
    .concat([{ coord: edgeTo, hole: null }]);

  const segs = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const s1 = stops[i], s2 = stops[i + 1];
    const value = Math.abs(s2.coord - s1.coord);
    if (value < tol) continue;
    // точка на краю детали — на уровне соседнего отверстия
    const other = s2.hole || s1.hole;
    const cross = other ? (axis === 'x' ? other.y : other.x)
      : (axis === 'x' ? (box.y0 + box.y1) / 2 : (box.x0 + box.x1) / 2);
    const pt = (st, cc) => (axis === 'x' ? { x: st.coord, y: cc } : { x: cc, y: st.coord });
    const a = pt(s1, s1.hole ? s1.hole[axis === 'x' ? 'y' : 'x'] : cross);
    const b = pt(s2, s2.hole ? s2.hole[axis === 'x' ? 'y' : 'x'] : cross);
    // замыкающее звено (до противоположного края) — справочный размер
    const ref = !s2.hole;
    segs.push({ a, b, value, ref });
  }
  return segs;
}

/**
 * Авторазмеры по БАЗИС.
 *
 * @param {object} sk модель скетча
 * @param {object} [opts] настройки (см. AUTO_DIM_DEFAULTS)
 * @returns {{dims: Array, groups: Array, box: object|null}}
 */
export function autoDims(sk, opts = {}) {
  const o = { ...AUTO_DIM_DEFAULTS, ...opts };
  const box = profileBox(sk);
  if (!box) return { dims: [], groups: [], box: null };

  const skipped = new Set(o.skipHoleIdx || []);
  const holes = visibleHoles(sk, o.face).filter(h => !skipped.has(h.idx));
  const groups = groupHoles(holes, o.tol);
  const dims = [];
  let id = 1;

  const push = d => { d.id = id++; d.textGap = o.textGap; dims.push(d); };

  /* --- цепочки к отверстиям --- */
  // X-цепочки — над деталью, Y-цепочки — справа: габариты уйдут вниз и влево.
  const xChains = [], yChains = [];
  if (o.chains) {
    for (const g of groups) {
      const label = groupLabel(g);
      const typeLabel = chainTypeLabel(g);
      const segsX = chainSegments(g.holes, 'x', box, o);
      const segsY = chainSegments(g.holes, 'y', box, o);
      if (segsX.length) xChains.push({ g, label, typeLabel, segs: segsX, axis: 'x' });
      if (segsY.length) yChains.push({ g, label, typeLabel, segs: segsY, axis: 'y' });
    }
  }
  // больше отверстий — цепочка ближе к детали (её читают первой)
  const byHoles = (a, b) => b.g.holes.length - a.g.holes.length;

  /* --- горизонтальные цепочки (меряют X) --- */
  xChains.sort(byHoles);
  xChains.forEach((c, li) => {
    const at = box.y1 + o.edgeGap + li * o.levelGap;
    for (const s of c.segs) {
      push({
        auto: true, kind: 'chain', group: c.label, chainLabel: c.typeLabel,
        axis: 'x', level: li + 1, side: 'top',
        a: s.a, b: s.b, at, value: s.value, ref: s.ref && o.refMarks,
        text: (s.ref && o.refMarks ? fmtAuto(s.value) + '*' : fmtAuto(s.value))
      });
    }
  });

  /* --- вертикальные цепочки (меряют Y) --- */
  yChains.sort(byHoles);
  yChains.forEach((c, li) => {
    const at = box.x1 + o.edgeGap + li * o.levelGap;
    for (const s of c.segs) {
      push({
        auto: true, kind: 'chain', group: c.label, chainLabel: c.typeLabel,
        axis: 'y', level: li + 1, side: 'right',
        a: s.a, b: s.b, at, value: s.value, ref: s.ref && o.refMarks,
        text: (s.ref && o.refMarks ? fmtAuto(s.value) + '*' : fmtAuto(s.value))
      });
    }
  });

  /* --- габаритные размеры: самый внешний уровень --- */
  if (o.overall) {
    const xLevels = xChains.length, yLevels = yChains.length;
    // ширина — под деталью, ниже всех цепочек
    const atW = box.y0 - o.edgeGap - xLevels * o.levelGap - o.levelGap;
    push({
      auto: true, kind: 'overall', group: 'габарит', axis: 'x', level: 1, side: 'bottom',
      a: { x: box.x0, y: box.y0 }, b: { x: box.x1, y: box.y0 }, at: atW,
      value: box.w, ref: false, text: fmtAuto(box.w)
    });
    // высота — слева от детали, левее всех цепочек
    const atH = box.x0 - o.edgeGap - yLevels * o.levelGap - o.levelGap;
    push({
      auto: true, kind: 'overall', group: 'габарит', axis: 'y', level: 1, side: 'left',
      a: { x: box.x0, y: box.y0 }, b: { x: box.x0, y: box.y1 }, at: atH,
      value: box.h, ref: false, text: fmtAuto(box.h)
    });
  }

  return { dims, groups, box };
}

/** Позиция текста размера (в мм панели) — для рендера и для выбора. */
export function dimLabelPos(d) {
  const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
  const gap = d.textGap != null ? d.textGap : 4;
  if (d.axis === 'x') {
    const dy = d.side === 'bottom' ? -gap : gap;
    return { x: mid.x, y: d.at + dy };
  }
  const dx = d.side === 'left' ? -gap : gap;
  return { x: d.at + dx, y: mid.y };
}
