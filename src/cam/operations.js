// operations.js -- модель CAM-операций панели (фаза N4, docs/agents/nesting-cam-plan.md).
//
// Источник: node.panel (контур, holes, cuts) в локальной СК панели.
// Контракт: frame:'panel-local' -- операции в ЛСК панели (z=0 -- грань z=0
// панели, координаты контура как в модели, без нормализации к (0,0)).
// Позиционирование листа (nesting placement) -- следующий шаг интеграции;
// здесь его нет сознательно.
//
// Сторона -- по §cuts (src/ops/side.js, единственный источник истины):
//   holeSide()/cutSide() дают сторону операции; sideState(side, face).own
//   решает, своя ли она для выбранной грани станка. Чужая сторона в операции
//   НЕ попадает -- уходит в skipped с причиной. Сквозные (side 'both') -- свои
//   с обеих граней. Торцевые (side 'side') формально свои на обеих больших
//   гранях, но плоская CAM их не делает: нужна другая установка/ось, поэтому
//   они всегда в skipped, а не молча теряются.
//
// Без opts.face операции строятся по СВОИМ сторонам как есть (авто-режим
// панели): сквозное отверстие получает машинную сторону 'top', сквозной
// контур -- сторону грани из opts.face или 'top'. С opts.face='top'|'bottom'
// гейт строгий, как в 2D-редакторе.

import { holeSide, cutSide, sideState } from '../ops/side.js';
import { kindOfCut } from '../ops/kinds.js';

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

function clonePt(p) {
  return p ? { x: num(p.x), y: num(p.y) } : null;
}

function cloneElems(elems) {
  const out = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) out.push({ t: 'line', p1: clonePt(e.p1), p2: clonePt(e.p2) });
    else if (e.t === 'arc' && e.c && e.p1 && e.p2) {
      out.push({ t: 'arc', c: clonePt(e.c), p1: clonePt(e.p1), p2: clonePt(e.p2), r: num(e.r), dir: e.dir !== false && e.dir !== '0' && e.dir !== 0 });
    } else if (e.t === 'circle' && e.c) out.push({ t: 'circle', c: clonePt(e.c), r: num(e.r) });
  }
  return out;
}

// Плоский контур выборки: type '2' без траектории, prof -- область в XY панели
// (как в sketch/ops.js: «выборка: prof -- замкнутая ОБЛАСТЬ в координатах панели»).
function isPocketCut(cut) {
  const hasTraj = !!(cut && cut.traj && cut.traj.elems && cut.traj.elems.length);
  const prof = cut && cut.prof && cut.prof.elems;
  return String(cut && cut.type) === '2' && !hasTraj && Array.isArray(prof) && prof.length >= 2;
}

function pocketDepth(cut) {
  const thick = Math.abs(num(cut.thick));
  if (thick > 0) return thick;
  const d = Math.abs(num(cut.d));
  return d > 0 ? d : 0;
}

/**
 * CAM-операции одной панели.
 * @param {object} panel node.panel ({contour, holes, cuts, thickness, ...})
 * @param {object} [opts] {face:'top'|'bottom', pos, uid, name, desig}
 * @returns {{frame:string, units:string, source:object, operations:Array, skipped:Array}}
 */
export function camOperationsForPanel(panel, opts = {}) {
  const thk = Math.abs(num(panel && panel.thickness) || 16);
  const face = opts.face === 'top' || opts.face === 'bottom' ? opts.face : null;
  const operations = [];
  const skipped = [];

  const skip = (entry) => skipped.push(entry);
  // своя ли сторона для выбранной грани (без грани -- своя всегда)
  const own = (side) => sideState(side, face).own;

  // --- наружный контур: сквозной рез по контуру панели ---
  const contourElems = cloneElems(panel && panel.contour && panel.contour.elems);
  if (contourElems.length >= 2) {
    operations.push({
      id: 'contour',
      type: 'contour-cut',
      side: face || 'top',
      depth: thk,
      through: true,
      frame: 'panel-local',
      elems: contourElems,
      ccw: panel.contour.ccw !== undefined ? !!panel.contour.ccw : null,
      source: { kind: 'panel', index: -1 },
    });
  } else {
    skip({ kind: 'panel', index: -1, type: 'contour-cut', side: face || 'top', reason: 'no-contour: у панели нет наружного контура' });
  }

  // --- отверстия ---
  (panel && panel.holes || []).forEach((h, i) => {
    if (!h) return;
    const side = holeSide(h, thk);
    const d = num(h.d) || num(h.r) * 2;
    const depthAbs = Math.abs(num(h.depth));
    const base = { kind: 'hole', index: i, type: 'drill', side, x: num(h.x), y: num(h.y), d, depth: depthAbs, fast: h.fast ?? null };
    if (side === 'side') {
      skip({ ...base, reason: 'end-axis: торцевое отверстие -- нужна другая установка/ось (боковая присадка), плоская CAM-фаза его пропускает' });
      return;
    }
    if (!(d > 0)) {
      skip({ ...base, reason: 'bad-hole: не задан диаметр' });
      return;
    }
    if (!own(side)) {
      skip({ ...base, reason: `foreign-side: отверстие на стороне ${side}, выбрана грань ${face}` });
      return;
    }
    const through = String(h.mode) === '1' || (thk > 0 && depthAbs >= thk - 0.5);
    operations.push({
      id: `hole:${i}`,
      type: 'drill',
      // сквозное -- свои обе стороны; машинная сторона -- выбранная грань (по умолчанию верх)
      side: side === 'both' ? (face || 'top') : side,
      mode: through ? 1 : 2,
      through,
      x: num(h.x), y: num(h.y),
      d, r: d / 2,
      depth: through ? thk : depthAbs,
      thickness: thk,
      fast: h.fast ?? null,
      frame: 'panel-local',
      source: { kind: 'hole', index: i },
    });
  });

  // --- пазы/выборки ---
  (panel && panel.cuts || []).forEach((cut, i) => {
    if (!cut) return;
    const side = cutSide(cut, thk);
    const base = { kind: 'cut', index: i, cutKind: kindOfCut(cut), side, name: cut.name || '' };
    if (!isPocketCut(cut)) {
      skip({ ...base, type: 'pocket', reason: 'unsupported-cut: в CAM-фазе только плоская выборка (type=2, prof -- область); паз по траектории/сечение не строится' });
      return;
    }
    const depth = pocketDepth(cut);
    if (!(depth > 0)) {
      skip({ ...base, type: 'pocket', reason: 'pocket-depth-unknown: нет глубины (thick/d пустые)' });
      return;
    }
    if (!own(side)) {
      skip({ ...base, type: 'pocket', depth, reason: `foreign-side: выборка на стороне ${side}, выбрана грань ${face}` });
      return;
    }
    if (side === 'side') {
      skip({ ...base, type: 'pocket', depth, reason: 'end-side: выборка привязана к торцу, плоская CAM-фаза пропускает' });
      return;
    }
    operations.push({
      id: `cut:${i}`,
      type: 'pocket',
      side: side === 'both' ? (face || 'top') : side,
      depth,
      through: false,
      thickness: thk,
      elems: cloneElems(cut.prof.elems),
      frame: 'panel-local',
      source: { kind: 'cut', index: i, name: cut.name || '', cutType: String(cut.type), ptype: cut.ptype ?? null },
    });
  });

  return {
    frame: 'panel-local',
    units: 'mm',
    source: {
      uid: opts.uid ?? null,
      pos: opts.pos ?? null,
      name: opts.name || '',
      desig: opts.desig || '',
      thickness: thk,
      material: (panel && panel.mat) || '',
      matArt: (panel && panel.matArt) || '',
    },
    operations,
    skipped,
  };
}

/**
 * CAM-документ по узлу модели.
 * @param {object} node узел дерева с node.panel
 * @param {object} [opts] {face, pos} -- см. camOperationsForPanel
 */
export function camDocumentForNode(node, opts = {}) {
  if (!node || !node.panel) {
    return {
      frame: 'panel-local', units: 'mm',
      source: { uid: (node && node.uid) ?? null, pos: opts.pos ?? null, name: (node && node.name) || '', desig: '', thickness: 0, material: '', matArt: '' },
      operations: [], skipped: [{ kind: 'node', index: -1, type: 'panel', reason: 'no-panel: выбранный узел -- не панель' }],
    };
  }
  return camOperationsForPanel(node.panel, {
    ...opts,
    uid: opts.uid ?? node.uid ?? null,
    name: opts.name || node.name || '',
    desig: opts.desig || node.desig || node.artPos || '',
  });
}
