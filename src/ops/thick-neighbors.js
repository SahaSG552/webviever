// thick-neighbors.js — смежные детали при смене толщины панели (задача «Материалы»).
//
// Правило пользователя: при замене материала на большую/меньшую толщину
// смежные элементы «наезжают» — их нужно укоротить (удлинить) на Δ.
// (В БАЗИС-Мебельщике авторасчёта нет — только эластичные плоскости
// БАЗИС-Шкафа; у нас — предпросмотр + подтверждение.)
//
// Чистая логика без DOM/three: вход — дерево модели и Δ по узлам,
// выход — список затронутых соседей с готовым действием «сдвинуть кромку
// контура внутрь на Δ». Все координаты — мм, мировые — через worldFrame.

import { quatRot, quatConj } from '../geom/xform.js';

const EPS = 0.5;         // допуск попадания точки в плоскость/линию, мм
const EPS_EQ = 0.01;     // допуск равенства точек контура, мм

/** Точка ЛСК → мировая (frame {p:{x,y,z}, q:[x,y,z,w]}). */
function toWorld(frame, p) {
  const r = quatRot(frame.q, [p.x || 0, p.y || 0, p.z || 0]);
  return { x: r[0] + frame.p.x, y: r[1] + frame.p.y, z: r[2] + frame.p.z };
}

/** Мировая → ЛСК (для отладки/тестов). */
export function toLocal(frame, w) {
  const d = { x: w.x - frame.p.x, y: w.y - frame.p.y, z: w.z - frame.p.z };
  const r = quatRot(quatConj(frame.q), [d.x, d.y, d.z]);
  return { x: r[0], y: r[1], z: r[2] };
}

/** Локальный габарит контура (по прямым и дугам). */
export function contourBounds(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = (p) => {
    if (!p || !Number.isFinite(+p.x) || !Number.isFinite(+p.y)) return;
    x0 = Math.min(x0, +p.x); x1 = Math.max(x1, +p.x);
    y0 = Math.min(y0, +p.y); y1 = Math.max(y1, +p.y);
  };
  for (const e of elems || []) { put(e.p1); put(e.p2); put(e.c); }
  if (!Number.isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}

/** 8 углов панели в мир (z — по толщине: 0..T, при ΔT — до T+dT). */
function panelCorners(frame, bounds, z0, z1) {
  const out = [];
  for (const x of [bounds.x0, bounds.x1]) {
    for (const y of [bounds.y0, bounds.y1]) {
      for (const z of [z0, z1]) out.push(toWorld(frame, { x, y, z }));
    }
  }
  return out;
}

/** AABB по точкам. */
function aabbOf(pts) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) {
    min[i] = Math.min(min[i], p[['x', 'y', 'z'][i]]);
    max[i] = Math.max(max[i], p[['x', 'y', 'z'][i]]);
  }
  // раздуть на EPS: касание по плоскости — уже пересечение
  for (let i = 0; i < 3; i++) { min[i] -= EPS; max[i] += EPS; }
  return { min, max };
}

function aabbHit(a, b) {
  for (let i = 0; i < 3; i++) if (a.max[i] < b.min[i] || b.max[i] < a.min[i]) return false;
  return true;
}

/**
 * Затронутые соседи при изменении толщины панелей.
 * @param {object} root корень дерева модели
 * @param {Function} wf worldFrame(root, node) из geom/world.js
 * @param {Array<{node:object, dT:number}>} changes узлы с изменением толщины
 * @returns {Array<{node:object, dT:number, owner:object, edges:number[],
 *   shift:{x:number,y:number}, label:string}>} — по одному элементу на соседа
 */
export function thicknessNeighbors(root, wf, changes) {
  const out = [];
  if (!root || !wf) return out;
  const panels = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'panel' && n.panel && n.panel.contour) {
      const frame = wf(root, n);
      if (frame) panels.push({ node: n, frame, bounds: contourBounds(n.panel.contour.elems) });
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);

  for (const ch of changes) {
    const dT = +ch.dT || 0;
    if (!dT || Math.abs(dT) < EPS_EQ) continue;
    const A = panels.find(p => p.node === ch.node);
    if (!A || !A.bounds) continue;
    const oldT = +ch.node.panel.thickness || 0;
    const newT = oldT + dT;
    // выросшая плита: z от min(T) до max(T) — сюда попадут соседи
    const slab = aabbOf(panelCorners(A.frame, A.bounds, Math.min(oldT, newT), Math.max(oldT, newT)));
    for (const B of panels) {
      if (B.node === ch.node || !B.bounds) continue;
      const bT = +B.node.panel.thickness || 0;
      const bb = aabbOf(panelCorners(B.frame, B.bounds, 0, bT));
      if (!aabbHit(slab, bb)) continue;
      const act = shortenAction(B, A, oldT, newT, dT);
      if (act) out.push(act);
    }
  }
  return out;
}

/**
 * Действие для соседа B: найти кромки его контура, лежащие в плоскости
 * подвижной пласти A (мировой z новой пласти, в ЛСК A), и сдвинуть их внутрь
 * на |Δ| (укорачивание при dT>0, удлинение при dT<0).
 */
function shortenAction(B, A, oldT, newT, dT) {
  const elems = B.node.panel.contour.elems || [];
  // подвижная пласти A: сосед примыкает к СТАРОЙ пласте (z=oldT — здесь он
  // стоит сейчас); после роста она уходит на newT и «наезжает» на соседа
  const planeZ = oldT;
  // мировая точка оси плоскости A
  const probe = toWorld(A.frame, { x: (A.bounds.x0 + A.bounds.x1) / 2, y: (A.bounds.y0 + A.bounds.y1) / 2, z: planeZ });
  const nA = quatRot(A.frame.q, [0, 0, 1]); // нормаль пласти A в мир

  // мировые точки контура B
  const pts = [];
  for (const e of elems) {
    if (e.t !== 'line' || !e.p1 || !e.p2) continue;
    pts.push({ e, w1: toWorld(B.frame, e.p1), w2: toWorld(B.frame, e.p2) });
  }
  // рёбра B, лежащие в плоскости подвижной пласти A
  const hit = [];
  for (const s of pts) {
    const d1 = (s.w1.x - probe.x) * nA[0] + (s.w1.y - probe.y) * nA[1] + (s.w1.z - probe.z) * nA[2];
    const d2 = (s.w2.x - probe.x) * nA[0] + (s.w2.y - probe.y) * nA[1] + (s.w2.z - probe.z) * nA[2];
    if (Math.abs(d1) < EPS && Math.abs(d2) < EPS) hit.push(s);
  }
  if (!hit.length) return null;

  // направление внутрь контура B: от середины ребра к центроиду (ЛСК B)
  let cx = 0, cy = 0, nPts = 0;
  for (const e of elems) {
    for (const p of [e.p1, e.p2]) {
      if (p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) { cx += +p.x; cy += +p.y; nPts++; }
    }
  }
  if (!nPts) return null;
  cx /= nPts; cy /= nPts;

  const edges = [];
  let shift = null;
  for (const s of hit) {
    const mid = { x: (+s.e.p1.x + +s.e.p2.x) / 2, y: (+s.e.p1.y + +s.e.p2.y) / 2 };
    const len = Math.hypot(+s.e.p2.x - +s.e.p1.x, +s.e.p2.y - +s.e.p1.y) || 1;
    // перпендикуляр к ребру, направленный внутрь (к центроиду)
    const ex = (+s.e.p2.x - +s.e.p1.x) / len, ey = (+s.e.p2.y - +s.e.p1.y) / len;
    let px = -ey, py = ex;
    if (px * (cx - mid.x) + py * (cy - mid.y) < 0) { px = -px; py = -py; }
    // внутрь на |Δ| — укорачивание; наружу — удлинение (уменьшение толщины)
    const d = dT > 0 ? Math.abs(dT) : -Math.abs(dT);
    shift = { x: +(px * d).toFixed(3), y: +(py * d).toFixed(3) };
    edges.push(elems.indexOf(s.e));
  }
  if (!edges.length || !shift) return null;
  const name = B.node.artPos || B.node.name || ('UID ' + B.node.uid);
  return {
    node: B.node,
    dT,
    owner: chOwner(A.node),
    edges,
    shift,
    label: (dT > 0 ? 'укоротить на ' : 'удлинить на ') + Math.abs(dT).toFixed(1) + ' мм',
    title: name,
  };
}

function chOwner(n) {
  return n.artPos || n.name || ('UID ' + n.uid);
}

/**
 * Применить укорачивание: сдвинуть в контуре B все точки, лежащие на
 * выбранных рёбрах (совпадающие точки смежных рёбер едут вместе — контур
 * остаётся замкнутым). Мутирует panel.contour.
 * @returns число сдвинутых точек
 */
export function applyContourShift(panel, edges, shift) {
  if (!panel || !panel.contour || !Array.isArray(edges) || !shift) return 0;
  const elems = panel.contour.elems || [];
  const edgeSet = new Set(edges);
  // опорные точки рёбер
  const anchors = [];
  for (const i of edgeSet) {
    const e = elems[i];
    if (e && e.t === 'line') { anchors.push(e.p1, e.p2); }
  }
  if (!anchors.length) return 0;
  const same = (a, b) => a && b && Math.abs(+a.x - +b.x) < EPS_EQ && Math.abs(+a.y - +b.y) < EPS_EQ;
  let moved = 0;
  const move = (p) => {
    if (!p) return;
    for (const a of anchors) {
      if (same(p, a)) { p.x = +(p.x + shift.x).toFixed(3); p.y = +(p.y + shift.y).toFixed(3); moved++; return; }
    }
  };
  for (const e of elems) {
    move(e.p1);
    move(e.p2);
    if (e.t === 'arc' && e.c) {
      // центр дуги двигаем, только если совпадает с якорной точкой (полуокружность)
      for (const a of anchors) if (same(e.c, a)) { e.c.x = +(e.c.x + shift.x).toFixed(3); e.c.y = +(e.c.y + shift.y).toFixed(3); moved++; break; }
    }
  }
  return moved;
}
