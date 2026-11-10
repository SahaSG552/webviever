// tools/b3d-cut-edge.mjs — паз у кромки детали: почему Boolean падает (SM_ERR) и что помогает.
//
// Случай АР261: панель «10 Дверь1», паз «R4» (профиль-скругление R4, стенка которого
// лежит РОВНО на кромке детали; верхняя грань инструмента копиланарна грани детали).
// OCCT отказывается делать boolean на такой конфигурации. Проверено на smlibwasm в node.
// Замер: измерить геометрию паза и перебрать варианты инструмента (сдвиг поперёк
// траектории + «хвост» профиля над пластью).
// Запуск: node tools/b3d-cut-edge.mjs
import * as S from '@classcad/smlibwasm';

const T = 12;
const FRONT = 1;
const PANEL = [
  { t: 'line', p1: { x: 386.052, y: 248.001 }, p2: { x: -59.948, y: 248.001 } },
  { t: 'line', p1: { x: -59.948, y: 248.001 }, p2: { x: -59.947, y: 395 } },
  { t: 'line', p1: { x: -59.947, y: 395 }, p2: { x: 386.053, y: 395 } },
  { t: 'line', p1: { x: 386.053, y: 395 }, p2: { x: 386.052, y: 248.001 } },
];
const PROF = [
  { t: 'line', p1: { x: 0, y: 22 }, p2: { x: 4, y: 22 } },
  { t: 'arc', c: { x: 4, y: 18 }, p1: { x: 4, y: 22 }, p2: { x: 0, y: 18 }, r: 4, dir: 1 },
  { t: 'line', p1: { x: 0, y: 18 }, p2: { x: 0, y: 22 } },
];
const TRAJ = [{ t: 'line', p1: { x: 386.052, y: 248.001 }, p2: { x: 386.053, y: 395 } }];

const arcMid = (e) => {
  const r = e.r;
  const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
  const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  const am = (a1 + a2) / 2;
  return { x: e.c.x + r * Math.cos(am), y: e.c.y + r * Math.sin(am) };
};
function wire(elems) {
  const edges = [];
  for (const e of elems) {
    if (e.t === 'line') edges.push(S.Line([e.p1.x, e.p1.y], [e.p2.x, e.p2.y]));
    else { const m = arcMid(e); edges.push(S.ThreePointArc([e.p1.x, e.p1.y], [m.x, m.y], [e.p2.x, e.p2.y])); }
  }
  let w;
  try { w = new S.Wire(edges, { sort: false }); } catch (e) { w = new S.Wire(edges); }
  return w;
}
const part0 = S.extrude(S.makeFace(wire(PANEL)), T);

function tool(profElems, nudge) {
  const face = S.makeFace(wire(profElems));
  const p1 = TRAJ[0].p1;
  const p2 = TRAJ[0].p2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  const D = [dx / len, dy / len, 0];
  const N = [-D[1], D[0], 0];
  const n = nudge || 0;
  const bb = profElems.reduce((a, e) => {
    for (const q of [e.p1, e.p2, e.c]) {
      if (!q) continue;
      a.x0 = Math.min(a.x0, q.x); a.x1 = Math.max(a.x1, q.x);
      a.y0 = Math.min(a.y0, q.y); a.y1 = Math.max(a.y1, q.y);
    }
    return a;
  }, { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
  const zoff = (FRONT ? T : 0) - bb.y1;
  const solid = S.extrude(face, len).moved(new S.Location([
    [N[0], 0, D[0], p1.x + N[0] * n],
    [N[1], 0, D[1], p1.y + N[1] * n],
    [0, 1, 0, zoff],
    [0, 0, 0, 1]
  ]));
  const b = solid.bbox();
  const dz = (FRONT ? T : 0) - b.max.z;
  return Math.abs(dz) > 0.01 ? solid.translate(0, 0, dz) : solid;
}

// вариант профиля: верхняя прямая поднята (треугольный «хвост» выше пласти)
function topExtended(up) {
  return [
    { t: 'line', p1: { x: 0, y: 22 + up }, p2: { x: 4, y: 22 } },
    { t: 'arc', c: { x: 4, y: 18 }, p1: { x: 4, y: 22 }, p2: { x: 0, y: 18 }, r: 4, dir: 1 },
    { t: 'line', p1: { x: 0, y: 18 }, p2: { x: 0, y: 22 + up } },
  ];
}
function shrunk(eps) {
  const e = PROF[1];
  const r = e.r;
  const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
  const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  const da = eps / r;
  const A1 = a1 + da;
  const A2 = a2 - da;
  const p1 = { x: e.c.x + r * Math.cos(A1), y: e.c.y + r * Math.sin(A1) };
  const p2 = { x: e.c.x + r * Math.cos(A2), y: e.c.y + r * Math.sin(A2) };
  return [
    { t: 'line', p1: { x: 0, y: 22 }, p2: p1 },
    { t: 'arc', c: e.c, p1, p2, r, dir: 1 },
    { t: 'line', p1: p2, p2: { x: 0, y: 22 } },
  ];
}
function tryCut(label, profElems, nudge) {
  try {
    const t = tool(profElems, nudge);
    const res = part0.cut(t);
    let valid = null;
    try { valid = res.isValid(); } catch (e) { valid = 'err'; }
    const dv = part0.volume - res.volume;
    console.log(`${label}: OK  Δобъёма=${dv.toFixed(1)} (инструмент ${t.volume.toFixed(1)}), valid=${valid}`);
    return true;
  } catch (e) {
    console.log(`${label}: ОШИБКА — ${String(e.message || e).slice(0, 80)}`);
    return false;
  }
}
tryCut('1) верх +1 мм, без сдвига', topExtended(1), 0);
tryCut('2) верх +1 мм, сдвиг -0.05', topExtended(1), -0.05);
tryCut('3) верх +1 мм, сдвиг +0.05', topExtended(1), 0.05);
tryCut('4) верх +2 мм, сдвиг -0.5', topExtended(2), -0.5);
tryCut('5) дуга сжата 0.5, без сдвига', shrunk(0.5), 0);
tryCut('6) дуга сжата 1.0, без сдвига', shrunk(1.0), 0);
tryCut('7) верх +1 мм и дуга сжата 0.5', topExtended(1).map((e, i) => (i === 0 ? { t: 'line', p1: { x: 0, y: 23 }, p2: { x: 4, y: 22 } } : e)), 0);
