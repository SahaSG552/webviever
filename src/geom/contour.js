// Геометрия контуров: чейнинг, площади и преобразование углов дуг.
export const CHAIN_TOL = 0.25;

/** Допуск объединения практически совпадающих концов сегментов при чейнинге.
 * Замер по корпусу (913 контуров, REA NOR518): «двойники» углов в blob'ах
 * отличаются не более чем на 6.5e-4 мм (MEBCOM1169), после XML round-trip
 * (округление до 0.001, src/modelxml.js → f) эти дельты схлопываются в 0.
 * Минимальная фича корпуса — 0.01 мм (NOR518, микросегменты прямоугольника
 * 16×0.01). Порог 0.002 — в 3 раза выше шума концов и в 5 раз ниже минимальной
 * фичи: микросегменты ~0.01 мм попадают в цепь и не сливаются с соседними углами.
 * CHAIN_TOL (0.25) остаётся допуском для прочих сравнений (near по умолчанию). */
export const CHAIN_JOIN_TOL = 0.002;

export function isCcw(e) { return e.dir === true || e.dir === '1' || e.dir === 1; }

export const D2R = Math.PI / 180, R2D = 180 / Math.PI;

export function arcSweepRad(e) {
  const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  if (isCcw(e)) { while (a2 <= a1 + 1e-12) a2 += 2 * Math.PI; }
  else { while (a2 >= a1 - 1e-12) a2 -= 2 * Math.PI; }
  return { a1, a2, r };
}

export function arcXmlAngles(e) {
  const { a1, a2 } = arcSweepRad(e);
  const n = d => ((d % 360) + 360) % 360;
  const d1 = n(a1 * R2D), d2 = n(a2 * R2D);
  return isCcw(e) ? { a1: d1, a2: d2 } : { a1: d2, a2: d1 };
}

export function contourArea(elems) {
  let s = 0;
  for (const e of elems || []) {
    if (e.t === 'line') s += 0.5 * (e.p1.x * e.p2.y - e.p2.x * e.p1.y);
    else if (e.t === 'arc') {
      const { a1, a2, r } = arcSweepRad(e);
      s += 0.5 * (r * r * (a2 - a1) + e.c.x * r * (Math.sin(a2) - Math.sin(a1)) - e.c.y * r * (Math.cos(a2) - Math.cos(a1)));
    } else if (e.t === 'circle') s += Math.PI * e.r * e.r;
    else if (e.t === 'list') s += contourArea(e.contour.elems);
  }
  return s;
}

function startPt(e) { return e.t === 'circle' ? null : e.p1; }
function endPt(e) { return e.t === 'circle' ? null : e.p2; }
export function near(a, b, tol) { return a && b && Math.abs(a.x - b.x) < (tol || CHAIN_TOL) && Math.abs(a.y - b.y) < (tol || CHAIN_TOL); }
export function revElem(e) {
  if (e.t === 'line') return { t: 'line', p1: e.p2, p2: e.p1 };
  if (e.t === 'arc') return { t: 'arc', c: e.c, p1: e.p2, p2: e.p1, dir: !isCcw(e), r: e.r };
  return e;
}

/** Цепочки элементов по концам (с разворотом сегментов). Все сегменты попадают
 * в цепь, включая микросегменты короче CHAIN_TOL (REA NOR518: прямоугольник
 * 16×0.01 мм, сегменты 0.01 мм — отбрасывать их нельзя, цепь ломается).
 * Стыковка концов — по CHAIN_JOIN_TOL (практически совпадающие концы), а не
 * по CHAIN_TOL: иначе углы, разнесённые на 0.01 мм, сливаются и цепь идёт
 * с «прыжком» между разными углами. */
export function chainElems(elems, joinTol = CHAIN_JOIN_TOL) {
  const items = [];
  for (const e of elems) {
    if (e.t === 'line') items.push({ e, used: false });
    else if (e.t === 'arc') items.push({ e, used: false });
    else if (e.t === 'circle') items.push({ e, used: false, circle: true });
  }
  const chains = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].used) continue;
    items[i].used = true;
    const chain = [items[i].e];
    if (items[i].circle) { chains.push({ elems: chain, circle: true }); continue; }
    let cur = endPt(items[i].e);
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < items.length; j++) {
        if (items[j].used || items[j].circle) continue;
        const s = startPt(items[j].e), t = endPt(items[j].e);
        if (near(cur, s, joinTol)) { chain.push(items[j].e); items[j].used = true; cur = t; grew = true; }
        else if (near(cur, t, joinTol)) { chain.push(revElem(items[j].e)); items[j].used = true; cur = s; grew = true; }
      }
    }
    chains.push({ elems: chain, circle: false });
  }
  return chains;
}

/** Вложенные {t:'list'} (вырезы, острова) разворачиваются в свои элементы. */
function flatElems(elems) {
  const out = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'list') out.push(...flatElems(e.contour && e.contour.elems));
    else out.push(e);
  }
  return out;
}

/** Замкнутые цепи контура, по убыванию |площади|: первая — наружный контур.
 * Цепь замкнута, если её последний конец практически совпадает с первым
 * (CHAIN_JOIN_TOL); цепи короче 3 элементов и одиночные окружности — не контуры. */
export function closedChains(elems) {
  const out = [];
  for (const ch of chainElems(flatElems(elems))) {
    if (ch.circle || ch.elems.length < 3) continue;
    const first = ch.elems[0], last = ch.elems[ch.elems.length - 1];
    if (!near(endPt(last), startPt(first), CHAIN_JOIN_TOL)) continue;   // незамкнутая цепь — не контур
    out.push({ ch, area: contourArea(ch.elems) });
  }
  out.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  return out;
}

/** Универсальное правило ccw контура (REA NOR518): знак ориентированной площади
 * ИСТИННОЙ замкнутой цепи, считая ВСЕ сегменты, включая микросегменты <0.25 мм;
 * внешний контур — цепь с максимумом |площади|. Окружности — по тегам блоба
 * (0x14 → true, 0x11 → false). Без замкнутой цепи — наивная сумма по порядку
 * элементов (fallback). Используют primsToContour (src/b3d/native-doc.js) и
 * API IsCounterClockWise (src/scripts/api/contour.js) — результаты согласованы. */
export function contourCcw(elems) {
  const ce = elems || [];
  if (ce.length && ce.every((e) => e.t === 'circle' && e.tag)) {
    const tag = ce[0].tag;
    if (ce.every((e) => e.tag === tag)) {
      if (tag === 0x14) return true;
      if (tag === 0x11) return false;
    }
  }
  const chains = closedChains(ce);
  return chains.length ? chains[0].area > 0 : contourArea(ce) > 0;
}

export function chainArea(elems) {
  const pts = [];
  for (const e of elems) {
    if (e.t === 'line') { pts.push(e.p1); pts.push(e.p2); }
    else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      if (isCcw(e) && a2 < a1) a2 += 2 * Math.PI;
      if (!isCcw(e) && a2 > a1) a2 -= 2 * Math.PI;
      const am = (a1 + a2) / 2;
      pts.push(e.p1); pts.push({ x: e.c.x + r * Math.cos(am), y: e.c.y + r * Math.sin(am) }); pts.push(e.p2);
    } else if (e.t === 'circle') { pts.push({ x: e.c.x + e.r, y: e.c.y }); pts.push({ x: e.c.x - e.r, y: e.c.y }); }
  }
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}
