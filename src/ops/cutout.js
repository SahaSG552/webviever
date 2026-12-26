// ops/cutout.js — «Применить вырез»: тело-вырез (node.type='groove', класс 4006)
// → параметрический паз panel.cuts[] (та же запись, что у «Ручка С1» панели 211).
//
// Геометрия выреза (src/b3d/sweep.js): профиль (X — поперёк траектории,
// Y — толщина) протянут по траектории в ЛСК узла. В .b3d/node-вырез он лежит
// как отдельный меш; паз панели задаётся в ЛСК панели:
//   traj — путь в плоскости XY панели (z=0);
//   prof.x → нормаль N=(-Dy,Dx) траектории, prof.y → Z панели (0..толщина).
// Поэтому вырез переводится из мировой рамки узла в рамку панели и
// раскладывается на traj/prof (см. docs/agents/cuts.md §«Вырез 4006»).
//
// Модуль чистый (без DOM/three) — тестируется в node.
import { worldFrame } from '../treeops.js';
import { quatConj, quatMul, quatRot } from '../geom/xform.js';
import { chainElems, chainArea, isCcw, arcXmlAngles } from '../contour.js';
import { contourBBox } from '../geom/world.js';
import { sampleChain, sweep, sweepExtent } from '../b3d/sweep.js';
import { profBBox } from '../opgeom.js';

const round3 = (v) => Math.round(v * 1000) / 1000;
const r3p = (p) => ({ x: round3(p.x), y: round3(p.y) });

function pickChain(elems, byArea) {
  const chains = chainElems(elems || []);
  if (!chains.length) return elems || [];
  let best = chains[0];
  for (const ch of chains) {
    const better = byArea
      ? Math.abs(chainArea(ch.elems)) > Math.abs(chainArea(best.elems))
      : ch.elems.length > best.elems.length;
    if (better) best = ch;
  }
  return best.elems;
}

/** Габарит выреза в его ЛСК (по реальной протяжке профиля по траектории). */
export function cutoutExtent(node) {
  const b = node && node.body;
  if (!b || !b.prof || !b.traj) return null;
  const profPts = sampleChain(pickChain(b.prof.elems, true), { closed: true });
  const trajPts = sampleChain(pickChain(b.traj.elems, false), { closed: false });
  const ext = sweepExtent(sweep(profPts, trajPts));
  return ext ? { min: ext.gmin, max: ext.gmax } : null;
}

function worldBoxOfLocal(ext, frame) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const x of [ext.min.x, ext.max.x])
    for (const y of [ext.min.y, ext.max.y])
      for (const z of [ext.min.z, ext.max.z]) {
        const r = quatRot(frame.quat, [x, y, z]);
        for (let i = 0; i < 3; i++) {
          const v = frame.pos[i] + r[i];
          if (v < min[i]) min[i] = v;
          if (v > max[i]) max[i] = v;
        }
      }
  return { min, max };
}

function panelWorldBox(panel, frame) {
  const cb = contourBBox((panel.contour && panel.contour.elems) || []);
  if (!cb) return null;
  const t = Math.abs(Number(panel.thickness) || 0);
  return worldBoxOfLocal({ min: { x: cb.x0, y: cb.y0, z: 0 }, max: { x: cb.x1, y: cb.y1, z: t } }, frame);
}

function overlapVolume(a, b) {
  let v = 1;
  for (let i = 0; i < 3; i++) {
    const d = Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
    if (!(d > 1e-6)) return 0;
    v *= d;
  }
  return v;
}

/** Найти панель, в которую вписан вырез (максимальный объём пересечения габаритов). */
export function findCutoutPanel(cutout, root) {
  const ext = cutoutExtent(cutout);
  if (!ext) return null;
  const cbox = worldBoxOfLocal(ext, worldFrame(cutout, root));
  let best = null, bestV = 0;
  const walk = (n) => {
    if (n && n.panel && n.panel.contour) {
      const pbox = panelWorldBox(n.panel, worldFrame(n, root));
      const v = pbox ? overlapVolume(cbox, pbox) : 0;
      if (v > bestV) { bestV = v; best = n; }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return best;
}

function transformContour(contour, map, detSign) {
  if (!contour || !contour.elems) return null;
  const elems = contour.elems.map((e) => transformElem(e, map, detSign)).filter(Boolean);
  return { ccw: detSign < 0 ? !contour.ccw : !!contour.ccw, elems };
}

function transformElem(e, map, det) {
  if (!e) return e;
  if (e.t === 'line') return { ...e, p1: r3p(map(e.p1)), p2: r3p(map(e.p2)) };
  if (e.t === 'arc') {
    const arc = {
      ...e,
      c: r3p(map(e.c)),
      p1: r3p(map(e.p1)),
      p2: r3p(map(e.p2)),
      dir: det < 0 ? !isCcw(e) : isCcw(e),
    };
    if (arc.r !== undefined) arc.r = round3(arc.r);
    const a = arcXmlAngles(arc);
    arc.a1 = String(round3(a.a1));
    arc.a2 = String(round3(a.a2));
    return arc;
  }
  if (e.t === 'circle') {
    return { ...e, c: r3p(map(e.c)), ...(e.r !== undefined ? { r: round3(e.r) } : {}) };
  }
  if (e.t === 'list' && e.contour) return { ...e, contour: transformContour(e.contour, map, det) };
  return e;
}

function straightTraj(chain) {
  const lines = chain.filter((e) => e && e.t === 'line');
  if (!lines.length || lines.length !== chain.length) return null;
  const start = chain[0].p1, end = chain[chain.length - 1].p2;
  const dx = end.x - start.x, dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-6)) return null;
  const ux = dx / len, uy = dy / len;
  for (const e of chain) {
    for (const p of [e.p1, e.p2]) {
      const cross = Math.abs((p.x - start.x) * uy - (p.y - start.y) * ux);
      if (cross > 1e-3) return null;
    }
  }
  return { start, end, ux, uy, dx, dy, len };
}

/**
 * Вырез + панель → запись паза panel.cuts[] в ЛСК панели.
 * @returns {{cut:object}|{error:string}}
 */
export function cutoutToCut(cutout, panel, root) {
  const b = cutout && cutout.body;
  if (!b || !b.prof || !b.traj) return { error: 'у выреза нет профиля/траектории' };
  if (!panel || !panel.panel) return { error: 'не выбрана панель' };
  const fP = worldFrame(panel, root);
  const fC = worldFrame(cutout, root);
  const invP = quatConj(fP.quat);
  const qRel = quatMul(invP, fC.quat);
  const rel = [fC.pos[0] - fP.pos[0], fC.pos[1] - fP.pos[1], fC.pos[2] - fP.pos[2]];
  const T = quatRot(invP, rel);
  const c0 = quatRot(qRel, [1, 0, 0]);
  const c1 = quatRot(qRel, [0, 1, 0]);
  const vZ = quatRot(qRel, [0, 0, 1]);
  const p3 = (p) => {
    const r = quatRot(qRel, [p.x, p.y, 0]);
    return [T[0] + r[0], T[1] + r[1], T[2] + r[2]];
  };

  let traj, prof;
  if (Math.abs(vZ[2]) > 0.999) {
    // Случай A: плоскость траектории параллельна плоскости панели.
    const s = vZ[2] >= 0 ? 1 : -1;
    const z0 = T[2];
    const det2 = c0[0] * c1[1] - c0[1] * c1[0]; // = s
    const trajMap = (p) => ({
      x: T[0] + p.x * c0[0] + p.y * c1[0],
      y: T[1] + p.x * c0[1] + p.y * c1[1],
    });
    const profMap = (p) => ({ x: s * p.x, y: z0 + s * p.y });
    traj = transformContour(b.traj, trajMap, det2 >= 0 ? 1 : -1);
    prof = transformContour(b.prof, profMap, 1);
  } else {
    // Случай B: поперёк траектории (N) смотрит по Z панели — глубина берётся
    // из профиля.x, а профиль.y — поперёк траектории в плоскости панели.
    // Возможен только для прямолинейной траектории.
    const chain = pickChain(b.traj.elems, false);
    const st = straightTraj(chain);
    if (!st) return { error: 'вырез повёрнут: нужна прямолинейная траектория' };
    const Nn = { x: -st.uy, y: st.ux };
    const vN = quatRot(qRel, [Nn.x, Nn.y, 0]);
    if (Math.abs(vN[2]) < 0.999) return { error: 'вырез не параллелен плоскости панели' };
    const sN = vN[2] >= 0 ? 1 : -1;
    const a = p3(st.start), bb = p3(st.end);
    if (Math.abs(a[2] - bb[2]) > 1e-3) return { error: 'траектория выреза не лежит в плоскости панели' };
    const z0 = (a[2] + bb[2]) / 2;
    traj = {
      ccw: !!b.traj.ccw,
      elems: [{ t: 'line', p1: r3p({ x: a[0], y: a[1] }), p2: r3p({ x: bb[0], y: bb[1] }) }],
    };
    const profMap = (p) => ({ x: -sN * p.y, y: z0 + sN * p.x });
    prof = transformContour(b.prof, profMap, 1);
  }
  if (!traj || !traj.elems.length || !prof || !prof.elems.length) return { error: 'вырез пустой' };
  const pb = profBBox(prof.elems);
  if (!pb) return { error: 'не удалось построить профиль выреза' };
  const g = b.groove || {};
  const name = g.gname || cutout.name || 'Вырез';
  return {
    cut: {
      name,
      sign: g.gsign || cutout.name || name,
      w: round3(pb.x1 - pb.x0),
      d: round3(pb.y1 - pb.y0),
      type: '0',
      thick: 0,
      front: 0,
      traj,
      prof,
    },
  };
}
