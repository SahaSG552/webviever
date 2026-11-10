/**
 * Modify-операции над геометрией скетча — порт solidcraft.
 *
 * Эталон:
 *  • зеркало   — `sketch.mirror`            (crates/engine/src/cmd/sketch_modify.rs:2679)
 *  • копия     — `sketch.move` с copy=true   (там же: copy_through, :2882)
 *  • масштаб   — `sketch.scale`             (там же: transform_in_place, :2922)
 *  • массивы   — `sketch.pattern.rectangular` / `sketch.pattern.circular`
 *                (crates/engine/src/cmd/sketch_pattern.rs — разбор параметров,
 *                 crates/sketch/src/pattern.rs — РАСКЛАДКА копий и выравнивание)
 *
 * Отличия от solidcraft (наши, обоснованы в спецификации §46):
 *  1. Копии в solidcraft АССОЦИАТИВНЫ (паттерн хранится в модели, копии следуют
 *     за исходником). У нас модель скетча без паттернов, поэтому копии статичны.
 *  2. solidcraft не знает понятия «контур детали». У нас контур = сущности с
 *     `meta.loop`; копии по умолчанию идут ВНЕ контура (meta.loop не задан) —
 *     как любая нарисованная вспомогательная геометрия (см. bazis.js:71-88).
 *     Отдельная операция «зеркало всего контура» отражает контур НА МЕСТЕ.
 *  3. Размеры при копировании переносятся (solidcraft: copy_through переносит
 *     только точки и кривые, sketch_modify.rs:2617) — у нас копия детали не
 *     должна оставаться без размеров; ограничения копии — свои, а не ссылки
 *     на исходные точки.
 */

import * as M from './model.js';
import { cloneDims, mirrorDims } from './dims.js';

/** Предел копий (solidcraft: MAX_COPIES = 500, sketch_modify.rs:114). */
export const MAX_COPIES = 500;

/* ------------------------------------------------------------------ */
/* преобразования точек                                                */
/* ------------------------------------------------------------------ */

/** Сдвиг на вектор (dx, dy). */
export const translation = (dx, dy) => p => ({ x: p.x + dx, y: p.y + dy });

/** Поворот вокруг точки на угол deg (градусы, против часовой). */
export function rotation(center, deg) {
  const rad = deg * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return p => {
    const dx = p.x - center.x, dy = p.y - center.y;
    return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  };
}

/** Масштаб относительно точки с коэффициентом k. */
export const scaling = (center, k) => p => ({
  x: center.x + (p.x - center.x) * k,
  y: center.y + (p.y - center.y) * k
});

/**
 * Отражение относительно прямой a→b (solidcraft: `sketch.mirror`).
 * Формула: p' = a + 2(u·v)u − v, где u — единичный вектор оси, v = p − a.
 */
export function reflection(axis) {
  const a = axis.a, b = axis.b;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) throw new Error('ось отражения вырождена');
  const ux = dx / len, uy = dy / len;
  return p => {
    const vx = p.x - a.x, vy = p.y - a.y;
    const d = 2 * (vx * ux + vy * uy);
    return { x: a.x + d * ux - vx, y: a.y + d * uy - vy };
  };
}

/** Композиция преобразований (слева направо). */
export const composeXf = (...fns) => p => fns.reduce((acc, f) => f(acc), p);

/** Вектор направления после аффинного преобразования (перенос сокращается). */
export function xfVector(xf, v) {
  const a = xf({ x: 0, y: 0 });
  const b = xf({ x: v.x, y: v.y });
  return { x: b.x - a.x, y: b.y - a.y };
}

/* ------------------------------------------------------------------ */
/* выравнивание массива (solidcraft: crates/sketch/src/pattern.rs:20)  */
/* ------------------------------------------------------------------ */

/**
 * Множитель смещения копии по индексу.
 * Слот 0 — всегда исходник. «Центр» чередует стороны, чтобы id копий
 * оставались стабильными (solidcraft: multiplier, pattern.rs:20-28).
 */
export function alignMultiplier(index, align = 'right', reversed = false) {
  let v;
  if (align === 'left') v = -index;
  else if (align === 'center') v = index % 2 === 0 ? -(index / 2) : Math.ceil(index / 2);
  else v = index;
  const s = reversed ? -v : v;
  return s === 0 ? 0 : s;          // без -0 (иначе смещение −0 и сравнения −0 ≠ 0)
}

function normDir(d) {
  const l = Math.hypot(d.x, d.y);
  if (!(l > 1e-9)) return { x: 1, y: 0 };
  return { x: d.x / l, y: d.y / l };
}

/* ------------------------------------------------------------------ */
/* клонирование геометрии                                              */
/* ------------------------------------------------------------------ */

/**
 * Создать копии сущностей с преобразованием точек.
 * @param {object} sk скетч
 * @param {number[]} ids id исходных сущностей
 * @param {(p:{x,y}) => {x,y}} xf преобразование точки
 * @param {object} [opts]
 * @param {number} [opts.scale=1] множитель радиусов/полуосей
 * @param {boolean} [opts.flip=false] отражение: направление дуги меняется
 * @param {number} [opts.rotDelta=0] доворот эллипсов (градусы)
 * @param {object} [opts.meta] метаданные копий
 * @returns {{ids:number[], points:number[]}} id новых сущностей и точек
 */
export function cloneEntities(sk, ids, xf, opts = {}) {
  const scale = opts.scale == null ? 1 : opts.scale;
  const flip = !!opts.flip;
  const rotDelta = opts.rotDelta || 0;
  const meta = opts.meta || {};
  const newIds = [];
  const newPts = [];
  const map = new Map();
  const entMap = new Map();

  const pt = oldId => {
    if (map.has(oldId)) return map.get(oldId);
    const p = M.pointOf(sk, oldId);
    if (!p) return null;
    const q = xf(p);
    const id = M.addPoint(sk, q.x, q.y);
    map.set(oldId, id);
    newPts.push(id);
    return id;
  };

  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    if (e.type === 'line') {
      const a = pt(e.p1), b = pt(e.p2);
      const nid = (a != null && b != null) ? M.addLine(sk, a, b, meta) : null;
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    } else if (e.type === 'arc') {
      const c = pt(e.c), a = pt(e.p1), b = pt(e.p2);
      const nid = (c != null && a != null && b != null)
        ? M.addArc(sk, c, a, b, (e.r || 0) * scale, flip ? !e.dir : !!e.dir, meta)
        : null;
      /* Клон дуги получает СВОЮ точку-вершину (итерация 46): переносить
         meta.apex исходной дуги нельзя — это была бы общая точка, и
         перетаскивание вершины клона тянуло бы за собой исходную дугу. */
      if (nid != null) {
        const ne = M.entityOf(sk, nid);
        if (ne) M.setArcApex(sk, ne, null);
      }
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    } else if (e.type === 'circle') {
      const c = pt(e.c);
      const nid = c != null ? M.addCircle(sk, c, (e.r || 0) * scale, meta) : null;
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    } else if (e.type === 'ellipse') {
      const c = pt(e.c);
      const nid = c != null
        ? M.addEllipse(sk, c, (e.rx || 0) * scale, (e.ry || 0) * scale, (e.rot || 0) + rotDelta, meta)
        : null;
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    } else if (e.type === 'spline') {
      const ps = (e.pts || []).map(pt).filter(x => x != null);
      const nid = ps.length >= 2 ? M.addSpline(sk, ps, !!e.closed, meta) : null;
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    } else if (e.type === 'xline') {
      const p = pt(e.p1);
      if (p == null) continue;
      const d = xfVector(xf, { x: e.x, y: e.y });
      const nid = M.addXLine(sk, p, d.x, d.y, meta);
      if (nid) { newIds.push(nid); entMap.set(id, nid); }
    }
  }
  /* Размеры копии — копия детали не должна остаться без размеров
     (solidcraft: копия несёт свои размеры). */
  const dims = opts.dims === false ? [] : cloneDims(sk, { srcEnts: ids || [], entMap, ptMap: map, xf });
  return { ids: newIds, points: newPts, dims };
}

/* ------------------------------------------------------------------ */
/* операции                                                             */
/* ------------------------------------------------------------------ */

/**
 * Зеркало (solidcraft `sketch.mirror`): копии выбранных сущностей
 * относительно прямой. Оригинал остаётся на месте.
 * @param {object} sk скетч
 * @param {number[]} ids id сущностей
 * @param {{a:{x,y}, b:{x,y}}} axis прямая отражения
 */
export function mirrorEntities(sk, ids, axis, opts = {}) {
  const xf = reflection(axis);
  return cloneEntities(sk, ids, xf, { flip: true, ...opts });
}

/**
 * Копия со смещением (solidcraft `sketch.move` с copy=true):
 * оригинал остаётся, рядом появляется копия.
 */
export function copyEntities(sk, ids, dx, dy, opts = {}) {
  return cloneEntities(sk, ids, translation(dx, dy), opts);
}

/**
 * Масштаб НА МЕСТЕ (solidcraft `sketch.scale`): точки и радиусы выбранных
 * сущностей умножаются относительно базовой точки.
 * Точки, общие с другими сущностями, двигаются вместе с ними — как в solidcraft
 * (масштабируются точки кривых; «fixed or projected geometry cannot move»).
 * @returns {{ok:boolean, error?:string, points?:number[]}}
 */
export function scaleEntities(sk, ids, base, factor) {
  const k = Number(factor);
  if (!isFinite(k) || !(k > 0)) return { ok: false, error: 'коэффициент должен быть больше нуля' };
  if (Math.abs(k - 1) < 1e-12) return { ok: true, points: [] };
  const done = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (done.has(pid)) continue;
      done.add(pid);
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      p.x = base.x + (p.x - base.x) * k;
      p.y = base.y + (p.y - base.y) * k;
    }
    if (e.type === 'arc' || e.type === 'circle') e.r = (e.r || 0) * k;
    else if (e.type === 'ellipse') { e.rx = (e.rx || 0) * k; e.ry = (e.ry || 0) * k; }
  }
  return { ok: true, points: [...done] };
}

/**
 * Раскладка прямоугольного массива (solidcraft: pattern.rs:471-494).
 * Направление 1 по умолчанию — ось X скетча, направление 2 — перпендикуляр
 * первому (если направление 2 не задано).
 * @returns {Array<{i:number, j:number, offset:{x,y}}>}
 */
export function patternRectSlots(opts = {}) {
  const count = Math.max(1, Math.round(opts.count == null ? 3 : opts.count));
  const count2 = Math.max(1, Math.round(opts.count2 == null ? 1 : opts.count2));
  const spacing = opts.spacing == null ? 20 : opts.spacing;
  const spacing2 = opts.spacing2 == null ? spacing : opts.spacing2;
  const dir = normDir(opts.dir || { x: 1, y: 0 });
  const dir2 = opts.dir2 ? normDir(opts.dir2) : { x: -dir.y, y: dir.x };
  const align = opts.align || 'right';
  const align2 = opts.align2 || align;
  const out = [];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count2; j++) {
      if (i === 0 && j === 0) continue;              // слот 0 — исходник
      const d1 = spacing * alignMultiplier(i, align, !!opts.reversed);
      const d2 = spacing2 * alignMultiplier(j, align2, !!opts.reversed2);
      out.push({ i, j, offset: { x: dir.x * d1 + dir2.x * d2, y: dir.y * d1 + dir2.y * d2 } });
    }
  }
  return out;
}

/**
 * Раскладка кругового массива (solidcraft: pattern.rs:156-163).
 * Полный оборот: шаг = угол / количество; частичная дуга: угол / (количество−1).
 * @returns {Array<{i:number, deg:number, xf:Function}>}
 */
export function patternCircularSlots(opts = {}) {
  const count = Math.max(2, Math.round(opts.count == null ? 6 : opts.count));
  const angle = opts.angle == null ? 360 : opts.angle;
  const center = opts.center || { x: 0, y: 0 };
  const full = Math.abs(Math.abs(angle) - 360) < 1e-9;
  const step = angle / (full ? count : Math.max(count, 2) - 1);
  const align = opts.align || 'right';
  const out = [];
  for (let i = 1; i < count; i++) {
    const deg = step * alignMultiplier(i, align, !!opts.reversed);
    out.push({ i, deg, xf: rotation(center, deg) });
  }
  return out;
}

/**
 * Зеркало НА МЕСТЕ: контур отражается относительно прямой (структура петель
 * сохраняется — те же точки, те же связи). Дуги меняют направление обхода.
 * Наше расширение: в solidcraft `sketch.mirror` всегда создаёт копии, но у нас
 * контур детали — замкнутая петля, и «зеркальная деталь» получается именно
 * отражением на месте (см. спецификацию §46).
 */
export function mirrorInPlace(sk, ids, axis) {
  const xf = reflection(axis);
  const done = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (done.has(pid)) continue;
      done.add(pid);
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      const q = xf(p);
      p.x = q.x; p.y = q.y;
    }
    if (e.type === 'arc') e.dir = !e.dir;
    else if (e.type === 'ellipse') e.rot = -(e.rot || 0);
  }
  // размеры отражаются вместе с деталью (подпись — на своей стороне)
  const dims = mirrorDims(sk, ids, xf);
  return { ok: true, points: [...done], dims };
}

/**
 * Фантом копий — геометрия, которая появится после операции (предпросмотр).
 * solidcraft рисует новые кривые сплошной линией 2.5 px и залитые кружки
 * r = 3 в новых точках (crates/ui-egui/src/preview.rs:875-899).
 * @returns {Array<object>} примитивы: {type:'line'|'arc'|'circle'|'poly', …}
 */
export function ghostEntities(sk, ids, xf) {
  const out = [];
  const seen = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      if (!a || !b) continue;
      const A = xf(a), B = xf(b);
      out.push({ type: 'line', a: A, b: B });
    } else if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c), p1 = M.pointOf(sk, e.p1), p2 = M.pointOf(sk, e.p2);
      if (!c || !p1 || !p2) continue;
      const C = xf(c), A = xf(p1), B = xf(p2);
      const r = e.r > 0 ? e.r : Math.hypot(A.x - C.x, A.y - C.y);
      out.push({
        type: 'arc', c: C, r,
        a1: Math.atan2(A.y - C.y, A.x - C.x),
        a2: Math.atan2(B.y - C.y, B.x - C.x),
        ccw: !!e.dir
      });
    } else if (e.type === 'circle') {
      const c = M.pointOf(sk, e.c);
      if (!c) continue;
      const C = xf(c);
      out.push({ type: 'circle', c: C, r: e.r || 0 });
    } else if (e.type === 'spline') {
      const ps = (e.pts || []).map(id2 => M.pointOf(sk, id2)).filter(Boolean).map(xf);
      if (ps.length >= 2) out.push({ type: 'poly', pts: ps });
    }
    void seen;
  }
  return out;
}

/**
 * Прямоугольный массив (solidcraft `sketch.pattern.rectangular`):
 * count × count2 копий с шагом spacing/spacing2.
 */
export function patternRect(sk, ids, opts = {}) {
  const slots = patternRectSlots(opts);
  if (slots.length + 1 > MAX_COPIES) {
    return { ok: false, error: 'слишком много копий (максимум ' + MAX_COPIES + ')' };
  }
  const all = [];
  for (const s of slots) {
    const r = cloneEntities(sk, ids, translation(s.offset.x, s.offset.y), { meta: opts.meta });
    all.push(...r.ids);
  }
  return { ok: true, ids: all, count: slots.length };
}

/**
 * Круговой массив (solidcraft `sketch.pattern.circular`):
 * count копий, повёрнутых вокруг центра на угол (по умолчанию 360°).
 */
export function patternCircular(sk, ids, opts = {}) {
  const slots = patternCircularSlots(opts);
  if (slots.length + 1 > MAX_COPIES) {
    return { ok: false, error: 'слишком много копий (максимум ' + MAX_COPIES + ')' };
  }
  const all = [];
  for (const s of slots) {
    const r = cloneEntities(sk, ids, s.xf, { meta: opts.meta });
    all.push(...r.ids);
  }
  return { ok: true, ids: all, count: slots.length };
}
