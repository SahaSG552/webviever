import * as M from './model.js';

/**
 * Вспомогательные построения — по БАЗИС-Мебельщику, Drawings.pdf §9.2.4:
 *   «Линия под углом», «Линия под углом к отрезку», «Нормаль к элементу»,
 *   «Биссектриса», «Параллельные линии».
 *
 * Все построения дают БЕСКОНЕЧНУЮ прямую (тип линии «Вспомогательная»:
 * отображается на экране, но не выводится на печать).
 *
 * Прямая хранится как сущность { type: 'xline', p1, x, y }:
 * p1 — точка на прямой, (x, y) — направляющий вектор.
 */

const AUX = { aux: true };

/** Добавить бесконечную прямую. */
export function addXLine(sk, through, dx, dy, meta = AUX) {
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return null;
  const id = M.addPoint(sk, through.x, through.y);
  return M.addXLine(sk, id, dx / len, dy / len, meta);
}

/** Есть ли в скетче бесконечные прямые. */
export function hasXLines(sk) {
  return (sk.entities || []).some(e => e.type === 'xline');
}

/** Удалить вспомогательные построения: по выбору (ids) или все. */
export function deleteAux(sk, ids) {
  const set = ids && ids.length ? new Set(ids) : null;
  let n = 0;
  for (const e of (sk.entities || []).slice()) {
    const aux = e.meta && e.meta.aux;
    if (!aux) continue;
    if (set && !set.has(e.id)) continue;
    M.removeEntity(sk, e.id);
    n++;
  }
  return n;
}

/** Прямая, описывающая сущность: точка + направление. */
export function lineOf(sk, e) {
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-9) return null;
    return { p: { x: a.x, y: a.y }, d: { x: dx / l, y: dy / l } };
  }
  if (e.type === 'xline') {
    // бесконечная прямая — источник для параллельной/нормали/биссектрисы
    const p = M.pointOf(sk, e.p1);
    if (!p) return null;
    const len = Math.hypot(e.x || 0, e.y || 0);
    if (len < 1e-9) return null;
    return { p: { x: p.x, y: p.y }, d: { x: e.x / len, y: e.y / len } };
  }
  if (e.type === 'arc' || e.type === 'circle') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const r = e.r || 0;
    if (e.type === 'circle') return { p: { x: c.x, y: c.y }, d: { x: 1, y: 0 }, circle: true };
    const a = M.arcAngles(sk, e);
    const am = (a.a1 + a.a2) / 2;
    const p = { x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) };
    // касательная в середине дуги
    const s = a.a2 > a.a1 ? 1 : -1;
    const d = { x: -Math.sin(am) * s, y: Math.cos(am) * s };
    return { p, d };
  }
  return null;
}

/** Пересечение двух прямых (или null). */
export function intersectLines(l1, l2) {
  const den = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
  if (Math.abs(den) < 1e-9) return null;   // параллельны
  const dx = l2.p.x - l1.p.x, dy = l2.p.y - l1.p.y;
  const t = (dx * l2.d.y - dy * l2.d.x) / den;
  return { x: l1.p.x + l1.d.x * t, y: l1.p.y + l1.d.y * t };
}

/**
 * Прямая через точку, параллельная (normal=false) или перпендикулярная
 * (normal=true) линии l = {p,d} (БАЗИС §9.2.4 «Параллельные линии», §9.2.5
 * «Нормаль к элементу»). Чистая геометрия — без записи в sk; общий источник
 * для commit (parallelLines/normalLine) и ghost-превью (ui/entitypreview.js),
 * чтобы фантом показывал ровно то, что будет построено по клику.
 * @returns {{p:{x,y}, d:{x,y}}|null}
 */
export function auxThrough(l, through, normal = false) {
  if (!l || !through) return null;
  const d = normal ? { x: -l.d.y, y: l.d.x } : { x: l.d.x, y: l.d.y };
  return { p: { x: through.x, y: through.y }, d };
}

/**
 * Две взаимно перпендикулярные биссектрисы угла между прямыми l1, l2
 * (БАЗИС §9.2.4 «Биссектриса»). Чистая геометрия — без записи в sk; общий
 * источник для commit (bisectors) и ghost-превью. Прямые проходят через
 * точку пересечения объектов (или их продолжений), при параллельных — через l1.p.
 * @returns {Array<{p:{x,y}, d:{x,y}}>} 1–2 прямой (одна — элементы параллельны)
 */
export function bisectorLines(l1, l2) {
  if (!l1 || !l2) return [];
  const ip = intersectLines(l1, l2);
  const base = ip || l1.p;
  const out = [];
  for (const v of [
    { x: l1.d.x + l2.d.x, y: l1.d.y + l2.d.y },
    { x: l1.d.x - l2.d.x, y: l1.d.y - l2.d.y }
  ]) {
    const len = Math.hypot(v.x, v.y);
    if (len < 1e-9) continue;   // сонаправлены/противоположно направлены
    out.push({ p: { x: base.x, y: base.y }, d: { x: v.x / len, y: v.y / len } });
  }
  return out;
}

/**
 * Параллельные прямые через точку — ЧИСТАЯ геометрия (БАЗИС §9.2.4
 * «Параллельные линии»). Общий источник для commit (parallelLines) и
 * ghost-превью (ui/entitypreview.js), чтобы фантом показывал ровно то,
 * что будет построено по клику.
 *
 * dist задан (|dist| > 1e-9): точка на объекте даёт ДВЕ прямые ±dist по
 * обе стороны (как в БАЗИС), вне объекта — одну со сдвигом n·dist.
 * dist не задан — параллель через точку (auxThrough).
 * @returns {Array<{p:{x,y}, d:{x,y}}>}]
 */
export function parallelGeom(l, through, dist) {
  if (!l || !through) return [];
  const n = { x: -l.d.y, y: l.d.x };
  if (dist != null && Math.abs(dist) > 1e-9) {
    // точка на объекте → две прямые по обе стороны
    const onObject = Math.abs((through.x - l.p.x) * n.x + (through.y - l.p.y) * n.y) < 1e-6;
    if (onObject) {
      return [1, -1].map(s => ({
        p: { x: through.x + n.x * dist * s, y: through.y + n.y * dist * s },
        d: { x: l.d.x, y: l.d.y },
      }));
    }
    return [{ p: { x: through.x + n.x * dist, y: through.y + n.y * dist }, d: { x: l.d.x, y: l.d.y } }];
  }
  const g = auxThrough(l, through);
  return g ? [g] : [];
}

/**
 * Параллельная прямая через точку (БАЗИС §9.2.4 «Параллельные линии»).
 * Если задано расстояние L и точка лежит на самом объекте — строятся две
 * прямые по обе стороны от объекта (как в БАЗИС). Геометрия — parallelGeom.
 */
export function parallelLines(sk, e, through, dist) {
  const l = lineOf(sk, e);
  if (!l) return [];
  const out = [];
  for (const g of parallelGeom(l, through, dist)) {
    const id = addXLine(sk, g.p, g.d.x, g.d.y);
    if (id) out.push(id);
  }
  return out;
}

/**
 * Нормаль (перпендикуляр) к элементу через точку (БАЗИС §9.2.5).
 * Длина перпендикуляра не задаётся — прямая бесконечная.
 */
export function normalLine(sk, e, through) {
  const l = lineOf(sk, e);
  if (!l) return [];
  const g = auxThrough(l, through, true);
  const id = g ? addXLine(sk, g.p, g.d.x, g.d.y) : null;
  return id ? [id] : [];
}

/**
 * Биссектриса угла, образованного двумя объектами (БАЗИС §9.2.4):
 * строятся ДВЕ взаимно перпендикулярные биссектрисы, проходящие через
 * точку пересечения объектов (или их продолжений).
 */
export function bisectors(sk, e1, e2) {
  const l1 = lineOf(sk, e1), l2 = lineOf(sk, e2);
  if (!l1 || !l2) return [];
  const out = [];
  for (const g of bisectorLines(l1, l2)) {
    const id = addXLine(sk, g.p, g.d.x, g.d.y);
    if (id) out.push(id);
  }
  return out;
}

/**
 * Прямая под заданным углом к оси X через точку (БАЗИС §9.2.4 «Линия под углом»).
 */
export function angleLineXY(sk, through, deg) {
  const r = deg * Math.PI / 180;
  const id = addXLine(sk, through, Math.cos(r), Math.sin(r));
  return id ? [id] : [];
}

/**
 * Прямая под заданным углом к отрезку через точку (БАЗИС §9.2.4
 * «Линия под углом к отрезку»). При заданном угле строятся две прямые
 * (со знаком ±), как в БАЗИС.
 */
export function angleLineTo(sk, e, through, deg) {
  const l = lineOf(sk, e);
  if (!l) return [];
  const base = Math.atan2(l.d.y, l.d.x);
  const r = deg * Math.PI / 180;
  const out = [];
  for (const s of deg === 0 ? [1] : [1, -1]) {
    const a = base + r * s;
    const id = addXLine(sk, through, Math.cos(a), Math.sin(a));
    if (id) out.push(id);
  }
  return out;
}

/** Точки бесконечной прямой для отрисовки (по видимой области). */
export function xLinePoints(sk, e, box) {
  const p = M.pointOf(sk, e.p1);
  if (!p) return [];
  const d = { x: e.x, y: e.y };
  const len = Math.hypot(d.x, d.y) || 1;
  const ux = d.x / len, uy = d.y / len;
  const diag = Math.hypot(box.x1 - box.x0, box.y1 - box.y0) || 1;
  return [
    { x: p.x - ux * diag, y: p.y - uy * diag },
    { x: p.x + ux * diag, y: p.y + uy * diag }
  ];
}
