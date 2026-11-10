// contour.js — общий чейнинг элементов контура (three.js initial + BREP-воркер):
// элементы XML идут подряд (outer, потом дырки НЕ в <list>), three соединил бы их
// прямыми в один Shape → артефакты. Разбиваем на замкнутые цепочки: max = outer.
export const CHAIN_TOL = 0.25;

export function isCcw(e) { return e.dir === true || e.dir === '1' || e.dir === 1; }

// XML-дуга хранит a1/a2 в ГРАДУСАХ. Углы в данных — от p1 к p2 по направлению dir.
// Единая точка правды для чтения/записи: convert Arc → градусы, arcAngles → радианы.
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;

// радианы дуги по точкам и направлению (как в brep-worker)
export function arcSweepRad(e) {
  const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  if (isCcw(e)) { while (a2 <= a1 + 1e-12) a2 += 2 * Math.PI; }
  else { while (a2 >= a1 - 1e-12) a2 -= 2 * Math.PI; }
  return { a1, a2, r };
}

// нормализованная пара углов дуги в градусах — как пишет БАЗИС:
// a1→a2 всегда идёт против часовой стрелки; при dir=0 (по часовой) p1/p2 меняются местами.
export function arcXmlAngles(e) {
  const { a1, a2 } = arcSweepRad(e);
  const n = d => ((d % 360) + 360) % 360;
  const d1 = n(a1 * R2D), d2 = n(a2 * R2D);
  return isCcw(e) ? { a1: d1, a2: d2 } : { a1: d2, a2: d1 };
}

// знак ориентированной площади контура: ½∮(x dy − y dx).
// Прямые и дуги — в одном масштабе; дуга берётся по направлению обхода (p1→p2, dir).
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

export function chainElems(elems) {
  const items = [];
  for (const e of elems) {
    if (e.t === 'line') {
      if (Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y) < CHAIN_TOL) continue;
      items.push({ e, used: false });
    } else if (e.t === 'arc') items.push({ e, used: false });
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
        if (near(cur, s)) { chain.push(items[j].e); items[j].used = true; cur = t; grew = true; }
        else if (near(cur, t)) { chain.push(revElem(items[j].e)); items[j].used = true; cur = s; grew = true; }
      }
    }
    chains.push({ elems: chain, circle: false });
  }
  return chains;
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
