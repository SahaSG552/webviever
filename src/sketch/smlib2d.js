/**
 * Мост между примитивами скетча и плоской геометрией SMLib.
 *
 * Наш примитив:  {type:'line', a, b} | {type:'arc', c, r, a1, a2, dir} | {type:'circle', c, r}
 * Сегмент SMLib: Line2(a, b) | Arc2(c, r, a0, sweep) — sweep со знаком: >0 — против часовой.
 *
 * Соглашение о стороне смещения у нас и у SMLib совпадает: положительное
 * смещение — ВЛЕВО от направления обхода (для контура детали, обходящегося
 * против часовой, это внутрь).
 */
import { Line2, Arc2, cx, offsetChain, filletCorner } from './smlib-planar.js';

/** Наш примитив → сегмент SMLib (окружность сегментом не является). */
export function toSeg(p) {
  if (!p) return null;
  if (p.type === 'line') return new Line2(cx(p.a.x, p.a.y), cx(p.b.x, p.b.y));
  if (p.type === 'arc') return new Arc2(cx(p.c.x, p.c.y), p.r, p.a1, p.a2 - p.a1);
  return null;
}

/** Сегмент SMLib → наш примитив. */
export function fromSeg(s) {
  if (!s) return null;
  if (s.kind === 'line') {
    return { type: 'line', a: { x: s.start.re, y: s.start.im }, b: { x: s.end.re, y: s.end.im } };
  }
  if (s.kind === 'arc') {
    return {
      type: 'arc', c: { x: s.c.re, y: s.c.im }, r: s.r,
      a1: s.a0, a2: s.a0 + s.sweep, dir: s.sweep > 0
    };
  }
  return null;
}

/**
 * Смещение цепочки примитивов через SMLib.
 *
 * @param {Array} prims цепочка примитивов (lines/arcs)
 * @param {number} dist смещение; >0 — влево от обхода
 * @param {'round'|'sharp'|'chamfer'} corners стыки: скругление / угол / фаска
 * @param {boolean} closed контур замкнут
 * @returns {Array|null} null — если SMLib построить не смог
 */
export function offsetChainPrims(prims, dist, corners = 'round', closed = false) {
  if (!prims || !prims.length) return null;
  const segs = [];
  for (const p of prims) {
    const s = toSeg(p);
    if (!s) return null;              // окружность/сплайн — SMLib не умеет
    segs.push(s);
  }
  let out;
  try {
    out = offsetChain(segs, dist, corners, closed, 1e-6);
  } catch (e) {
    return null;                      // NeedBooleans / GeometryError — откат на свой код
  }
  const res = [];
  for (const s of out) {
    const p = fromSeg(s);
    if (!p) return null;
    res.push(p);
  }
  return res.length ? res : null;
}

/**
 * Скругление угла между двумя примитивами через SMLib.
 * prev кончается в вершине, next начинается в ней же (наше соглашение).
 *
 * @returns {object|null} {type:'arc', c, r, a1, a2, dir, t1, t2, sweep, back, ahead}
 */
export function filletCornerSeg(prev, next, radius) {
  if (!prev || !next || !(radius > 0)) return null;
  const s1 = toSeg(prev), s2 = toSeg(next);
  if (!s1 || !s2) return null;
  let arc;
  try {
    arc = filletCorner(s1, s2, radius)[2];
  } catch (e) {
    return null;                      // касание/разворот/нет дуги — откат на свой код
  }
  if (!arc) return null;
  return {
    type: 'arc',
    c: { x: arc.c.re, y: arc.c.im },
    r: arc.r,
    a1: arc.a0, a2: arc.a0 + arc.sweep, dir: arc.sweep > 0,
    t1: { x: arc.start.re, y: arc.start.im },
    t2: { x: arc.end.re, y: arc.end.im },
    sweep: arc.sweep
  };
}
