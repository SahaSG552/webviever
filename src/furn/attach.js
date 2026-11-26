// src/furn/attach.js — привязка фурнитуры к панели через `h.fast`.
//
// Отверстие панели с `fast = UID крепежа` — ПРОИЗВОДНАЯ этого крепежа, а не
// самостоятельная сущность. Поэтому:
//   • перенос/поворот панели тянет прикреплённую фурнитуру (схемы целиком и
//     одиночный крепёж вне схем) и пересчитывает её присадку;
//   • клик по такому отверстию выбирает владельца-крепёж, а не «отдельное
//     отверстие»; свободные отверстия (`fast == null`) остаются своими.
//
// Модуль чистый (дерево модели + геометрия), без three.js и DOM: его можно
// прогонять тестами без сцены.

import { findParentOf, findByUid, worldFrame } from '../treeops.js';
import { quatMul, quatRot, quatConj } from '../geom/xform.js';
import { redrillFastener } from '../scripts/adopt-drill.js';
import { validateFurniture } from './validate.js';
import { isFastenerScheme } from './scheme.js';

const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

function walk(node, fn) {
  if (!node) return;
  fn(node);
  for (const c of node.children || []) walk(c, fn);
}

function normQuat(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Единичный кватернион [x,y,z,w] из массива или узла — рамка без масштаба. */
export function unitQuat(q) {
  if (Array.isArray(q)) return normQuat(q);
  if (!q) return [0, 0, 0, 1];
  return normQuat([q.x || 0, q.y || 0, q.z || 0, q.w === undefined ? 1 : q.w]);
}

/** Поворот из мировой рамки before в рамку after (точный, единичный). */
export function quatDelta(before, after) {
  return normQuat(quatMul(unitQuat(after), quatConj(unitQuat(before))));
}

/** Отверстие — производное фурнитуры (в записи есть `fast`). */
export function isFurnitureHole(hole) {
  return !!hole && hole.fast != null;
}

/** Владелец отверстия — узел `fastener` (или null: свободное/потерянное). */
export function holeOwner(root, hole) {
  if (!root || !isFurnitureHole(hole)) return null;
  const f = findByUid(root, hole.fast);
  return f && f.type === 'fastener' ? f : null;
}

/**
 * Что выбирает клик по отверстию панели (в 3D). Отверстие с владельцем
 * выбирается ЧЕРЕЗ крепёж; свободное — как раньше; потерявшее владельца
 * (битая ссылка) отдельно не выбирается вовсе.
 *
 * @returns {{kind:'fastener', uid:number, node:object, hole:object}
 *         | {kind:'hole', index:number, hole:object}
 *         | {kind:'none', hole:object} | null}
 */
export function holePickTarget(root, panel, index) {
  const holes = (panel && panel.panel && panel.panel.holes) || [];
  const hole = holes[index];
  if (!hole) return null;
  if (!isFurnitureHole(hole)) return { kind: 'hole', index, hole };
  const owner = holeOwner(root, hole);
  if (!owner) return { kind: 'none', hole };
  return { kind: 'fastener', uid: owner.uid, node: owner, hole };
}

/** Крепёж, чьи отверстия лежат на панели (`fast = UID`). */
export function fastenersOfPanel(root, panel) {
  if (!root || !panel || !panel.panel) return [];
  const out = new Map();
  for (const h of panel.panel.holes || []) {
    if (!isFurnitureHole(h)) continue;
    const key = String(h.fast);
    if (out.has(key)) continue;
    const f = findByUid(root, h.fast);
    if (f && f.type === 'fastener') out.set(key, f);
  }
  return [...out.values()];
}

/** Панели, на которых есть отверстия перечисленных крепежей. */
export function panelsDrilledBy(root, fasteners) {
  const ids = new Set((fasteners || []).map((f) => String(f.uid)));
  const out = [];
  if (!root || !ids.size) return out;
  walk(root, (n) => {
    if (n.panel && (n.panel.holes || []).some((h) => isFurnitureHole(h) && ids.has(String(h.fast)))) out.push(n);
  });
  return out;
}

/**
 * Фурнитура панели одним списком того, что нужно ДВИГАТЬ:
 *   • schemes   — блоки-схемы крепежа целиком (их fastener-ы не двигаем
 *                 по отдельности, иначе они уедут дважды);
 *   • fasteners — одиночный крепёж вне схем;
 *   • frames    — снимок мировых рамок для абсолютного переноса/поворота;
 *   • all       — все fastener-ы, чью присадку надо пересчитать;
 *   • panels    — панели, у которых есть их отверстия (для снимка/пересборки).
 */
export function panelFurniture(root, panel) {
  const owners = fastenersOfPanel(root, panel);
  const schemes = [];
  const seen = new Set();
  const inScheme = new Set();
  for (const f of owners) {
    const parent = findParentOf(root, f);
    if (!parent || !isFastenerScheme(parent)) continue;
    const key = String(parent.uid);
    if (!seen.has(key)) { seen.add(key); schemes.push(parent); }
    walk(parent, (n) => { if (n.type === 'fastener') inScheme.add(String(n.uid)); });
  }
  const fasteners = owners.filter((f) => !inScheme.has(String(f.uid)));
  const nodes = [...schemes, ...fasteners];
  const frames = nodes.map((node) => ({
    node,
    pos: node.pos ? { ...node.pos } : { x: 0, y: 0, z: 0 },
    quat: node.quat ? { ...node.quat } : null,
    world: worldFrame(node, root),
  }));
  const all = [...fasteners];
  for (const s of schemes) walk(s, (n) => { if (n.type === 'fastener') all.push(n); });
  return { schemes, fasteners, nodes, frames, all, panels: panelsDrilledBy(root, all) };
}

/**
 * Фурнитура НЕСКОЛЬКИХ узлов (панелей из выделения): то, что нужно двигать,
 * минус то, что уже входит в их поддеревья (такое едет само). Одинаковые
 * крепежи/схемы не дублируются.
 */
export function furnitureOfNodes(root, nodes) {
  const skip = new Set();
  const mark = (x) => { skip.add(String(x.uid)); for (const c of x.children || []) mark(c); };
  for (const n of nodes || []) if (n) mark(n);
  const frames = [];
  const all = [];
  const panels = [];
  const seen = new Set();
  const seenAll = new Set();
  const seenPanel = new Set();
  for (const n of nodes || []) {
    if (!n || !n.panel) continue;
    const f = panelFurniture(root, n);
    for (const fr of f.frames) {
      const k = String(fr.node.uid);
      if (skip.has(k) || seen.has(k)) continue;
      seen.add(k);
      frames.push(fr);
    }
    for (const x of f.all) {
      const k = String(x.uid);
      if (seenAll.has(k)) continue;
      seenAll.add(k);
      all.push(x);
    }
    for (const p of f.panels) {
      const k = String(p.uid);
      if (seenPanel.has(k)) continue;
      seenPanel.add(k);
      panels.push(p);
    }
  }
  return { frames, all, panels };
}

/** Вернуть рамки фурнитуры из снимка (для отмены переноса/поворота). */
export function restorePanelFurniture(furn) {
  if (!furn || !furn.frames) return;
  for (const fr of furn.frames) {
    fr.node.pos = { ...fr.pos };
    if (fr.quat) fr.node.quat = { ...fr.quat };
  }
}

// ── абсолютная установка мировых рамок ───────────────────────────────────

function setWorldFrame(root, node, wpos, wquat) {
  const parent = findParentOf(root, node);
  const pf = parent ? worldFrame(parent, root) : { pos: [0, 0, 0], quat: [0, 0, 0, 1] };
  const inv = quatConj(pf.quat);
  const rel = [wpos[0] - pf.pos[0], wpos[1] - pf.pos[1], wpos[2] - pf.pos[2]];
  const lp = quatRot(inv, rel);
  const lq = normQuat(quatMul(inv, wquat));
  node.pos = { x: r3(lp[0]), y: r3(lp[1]), z: r3(lp[2]) };
  node.quat = { x: lq[0], y: lq[1], z: lq[2], w: lq[3] };
}

function rotQuat(axisDir, axis, angle) {
  let dir = null;
  if (Array.isArray(axisDir) && axisDir.length === 3) {
    const l = Math.hypot(axisDir[0], axisDir[1], axisDir[2]);
    if (l > 1e-9) dir = [axisDir[0] / l, axisDir[1] / l, axisDir[2] / l];
  }
  if (!dir) {
    const i = (axis === 0 || axis === 1 || axis === 2) ? axis : 2;
    dir = [0, 0, 0];
    dir[i] = 1;
  }
  const s = Math.sin(angle / 2);
  return normQuat([dir[0] * s, dir[1] * s, dir[2] * s, Math.cos(angle / 2)]);
}

// ── перенос / поворот ────────────────────────────────────────────────────

/** Пересверлить фурнитуру после движения; возвращает затронутые панели. */
function redrillFurniture(root, furn) {
  const panels = new Set(furn.panels);
  for (const f of furn.all) {
    redrillFastener(root, f.uid);
    for (const p of panelsDrilledBy(root, [f])) panels.add(p);
  }
  validateFurniture(root);
  return [...panels];
}

/** Перенести фурнитуру панели на мировую дельту (от снимка — идемпотентно). */
export function moveFurniture(root, furn, delta) {
  const d = {
    x: Number(delta && delta.x) || 0,
    y: Number(delta && delta.y) || 0,
    z: Number(delta && delta.z) || 0,
  };
  if (!furn || !furn.frames.length || (!d.x && !d.y && !d.z)) return [];
  for (const fr of furn.frames) {
    setWorldFrame(root, fr.node,
      [fr.world.pos[0] + d.x, fr.world.pos[1] + d.y, fr.world.pos[2] + d.z],
      fr.world.quat);
  }
  return redrillFurniture(root, furn);
}

/**
 * Повернуть фурнитуру панели вокруг мировой опоры (от снимка).
 * Поворот задаётся либо готовым единичным кватернионом rot.quat — от
 * фактической рамки панели (точно), либо осью/углом.
 */
export function rotateFurniture(root, furn, rot) {
  const angle = Number(rot && rot.angle);
  const pivot = rot && Array.isArray(rot.pivot) && rot.pivot.length === 3 ? rot.pivot : null;
  if (!furn || !furn.frames.length || !pivot) return [];
  let qW = null;
  if (rot && Array.isArray(rot.quat) && rot.quat.length === 4) qW = normQuat(rot.quat);
  else if (angle && isFinite(angle)) qW = rotQuat(rot.axisDir, rot.axis, angle);
  if (!qW) return [];
  for (const fr of furn.frames) {
    const rel = [
      fr.world.pos[0] - pivot[0],
      fr.world.pos[1] - pivot[1],
      fr.world.pos[2] - pivot[2],
    ];
    const rp = quatRot(qW, rel);
    setWorldFrame(root, fr.node,
      [pivot[0] + rp[0], pivot[1] + rp[1], pivot[2] + rp[2]],
      quatMul(qW, fr.world.quat));
  }
  return redrillFurniture(root, furn);
}
