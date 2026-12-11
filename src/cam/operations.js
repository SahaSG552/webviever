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
import { cutMetrics } from '../ops/edit.js';
import { profileKindOf } from '../ops/profiles.js';
import { featuresOfOperation, selectStrategy } from './strategies.js';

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

// Паз по траектории (type 0|1 с traj): ширина/глубина и сдвиг профиля поперёк
// траектории. ptype 1|2 -- ширина = габарит сечения (cutMetrics, §cuts);
// прочие типы с параметрами -- w/d главнее габарита (ptype=3: в эталоне
// перепутаны); без w -- габарит. Глубина: |thick|, иначе |d|, иначе габарит
// сечения по Y в пределах толщины. x0/x1 -- края паза вдоль нормали профиля
// (0 -- линия траектории, как в draw/groove.js).
function slotGeom(cut, thk) {
  const m = cutMetrics(cut, thk);
  const pt = Number(cut.ptype);
  let width = 0, x0 = 0, x1 = 0;
  if ((pt === 1 || pt === 2) && m) { x0 = m.x0; x1 = m.x1; width = m.w; }
  else if (num(cut.w) > 0) {
    width = Math.abs(num(cut.w));
    const cx = m ? (m.x0 + m.x1) / 2 : 0;
    x0 = cx - width / 2; x1 = cx + width / 2;
  } else if (m) { x0 = m.x0; x1 = m.x1; width = m.w; }
  let depth = pocketDepth(cut);
  if (!(depth > 0) && m) depth = Math.min(thk, Math.max(0, m.d));
  return { width, x0, x1, depth, profBox: m ? { x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 } : null };
}

function isSlotCut(cut) {
  const t = String(cut && cut.type);
  return (t === '0' || t === '1') && !!(cut && cut.traj && cut.traj.elems && cut.traj.elems.length);
}

// Автовыбор стратегии (strategies.js): признаки + выбранная стратегия и причина.
function attachStrategy(op, toolD) {
  op.features = featuresOfOperation(op);
  const sel = selectStrategy(op, toolD);
  op.strategy = sel.strategy;
  op.strategyReason = sel.strategyReason;
  op.strategyParams = sel.params;
  op.warnings = sel.warnings;
  if (op.type === 'slot') op.toolKind = sel.params.toolKind || 'endmill';
  return op;
}

/**
 * CAM-операции одной панели.
 * @param {object} panel node.panel ({contour, holes, cuts, thickness, ...})
 * @param {object} [opts] {face:'top'|'bottom', pos, uid, name, desig, toolD}
 * @returns {{frame:string, units:string, source:object, operations:Array, skipped:Array}}
 */
export function camOperationsForPanel(panel, opts = {}) {
  const thk = Math.abs(num(panel && panel.thickness) || 16);
  const toolD = num(opts.toolD) > 0 ? num(opts.toolD) : 6;
  const face = opts.face === 'top' || opts.face === 'bottom' ? opts.face : null;
  const operations = [];
  const skipped = [];

  const skip = (entry) => skipped.push(entry);
  // своя ли сторона для выбранной грани (без грани -- своя всегда)
  const own = (side) => sideState(side, face).own;

  // --- наружный контур: сквозной рез по контуру панели ---
  const contourElems = cloneElems(panel && panel.contour && panel.contour.elems);
  if (contourElems.length >= 2) {
    operations.push(attachStrategy({
      id: 'contour',
      type: 'contour-cut',
      side: face || 'top',
      depth: thk,
      through: true,
      frame: 'panel-local',
      elems: contourElems,
      ccw: panel.contour.ccw !== undefined ? !!panel.contour.ccw : null,
      source: { kind: 'panel', index: -1 },
    }, toolD));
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
    operations.push(attachStrategy({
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
    }, toolD));
  });

  // --- пазы/выборки ---
  (panel && panel.cuts || []).forEach((cut, i) => {
    if (!cut) return;
    const side = cutSide(cut, thk);
    const base = { kind: 'cut', index: i, cutKind: kindOfCut(cut), side, name: cut.name || '' };
    if (isPocketCut(cut)) {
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
      const profElems = cloneElems(cut.prof.elems);
      operations.push(attachStrategy({
        id: `cut:${i}`,
        type: 'pocket',
        side: side === 'both' ? (face || 'top') : side,
        depth,
        through: false,
        thickness: thk,
        elems: profElems,
        ccw: cut.prof.ccw !== undefined ? !!cut.prof.ccw : null,
        frame: 'panel-local',
        source: { kind: 'cut', index: i, name: cut.name || '', cutType: String(cut.type), ptype: cut.ptype ?? null },
      }, toolD));
      return;
    }
    if (!isSlotCut(cut)) {
      skip({ ...base, type: 'slot', reason: 'unsupported-cut: паз без траектории и не плоская выборка (type=2 без traj) — строить нечего' });
      return;
    }
    // --- паз по траектории (type 0|1): своя сторона по §cuts, как у выборки ---
    const g = slotGeom(cut, thk);
    const profKind = profileKindOf(cut.prof, thk);
    const slotBase = { ...base, type: 'slot', depth: g.depth, width: g.width, profKind };
    if (!own(side)) {
      skip({ ...slotBase, reason: `foreign-side: паз на стороне ${side}, выбрана грань ${face}` });
      return;
    }
    if (side === 'side') {
      skip({ ...slotBase, reason: 'end-side: паз привязан к торцу, плоская CAM-фаза пропускает' });
      return;
    }
    if (!(g.width > 0) || !(g.depth > 0)) {
      skip({ ...slotBase, reason: 'slot-unknown: нет ширины/глубины паза (w/d/thick и профиль пусты)' });
      return;
    }
    if (profKind === 'custom' || base.cutKind === 'profileGroove' || base.cutKind === 'mill') {
      skip({ ...slotBase, reason: 'custom-profile: сечение паза не прямоугольное/треугольное/дуговое — нужен профильный инструмент, прямым пазом не заменяется' });
      return;
    }
    const trajElems = cloneElems(cut.traj.elems);
    operations.push(attachStrategy({
      id: `cut:${i}`,
      type: 'slot',
      side: side === 'both' ? (face || 'top') : side,
      depth: g.depth,
      through: g.depth >= thk - 0.5,
      thickness: thk,
      elems: trajElems,
      traj: trajElems,
      width: g.width,
      x0: g.x0,
      x1: g.x1,
      profBox: g.profBox,
      cutKind: base.cutKind,
      profKind,
      ang: num(cut.ang),
      r: num(cut.r),
      ptype: cut.ptype ?? null,
      frame: 'panel-local',
      source: { kind: 'cut', index: i, name: cut.name || '', cutType: String(cut.type), ptype: cut.ptype ?? null },
    }, toolD));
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
