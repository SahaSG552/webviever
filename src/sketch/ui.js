import * as THREE from 'three';
import * as M from './model.js';
import { solve } from './solver.js';
import { dimStyleOf, setDimStyle } from './dims.js';
import { trimEntity, trimByBoundary, extendEntity, intersectEntities, removedPartByBoundary, extendPreview } from './interactions.js';
import { fitArcs } from '../geom/curves.js';
import { sketchToContour, sketchToContourFlat, contourToSketchModel, sketchWithoutOps } from './bazis.js';
import { remapButts, remapButtsBySource, assignButt, removeButt, buttAt, pickEdgeAt } from './edgeband.js';
import { facesOfPanel, bindButts, loopTitle, panelLoops, flattenLoops } from './contours.js';
import { assignButtsTo, flatContour } from './edgeops.js';
import { frames, to2d, to3d } from './frames.js';
import { arcThrough3, circumcircle3, arcMidPoint } from '../geom/arc3.js';
import { edgeGeometry, edgeRows, edgeSummary, elemPoints, edgeFaces } from './edges.js';
import { loadMaterials, edgeMaterialByName } from '../materials.js';
import { profElems, elemsBBox, grooveInfo } from './grooves.js';
import { anchorCuts, remapGrooves } from './grooveanchor.js';
// Модель вида 2D-редактора (src/sketch/nav.js) удалена (подпроект C): кадром
// владеет камера 3D — 2D-слой проецируется той же камерой, что и сама деталь.
import { createPalette, sketchPaletteGroups } from './ui/palette.js';
import { icon } from '../ui/design/icons.js';
import { syncThemeButton } from '../ui/design/theme.js';
import { announce } from '../ui/design/a11y.js';
import { createOptionsCard } from './ui/options.js';
// Модификации и семейства дуг — как namespace (используются как MOD./FAM.).
import { MOD, FAM } from './ui/geomarea.js';
import { drawSketchOverlays } from './ui/overlays.js';
import { conflictTitles } from './ui/panels.js';
import { openCtxMenu, closeCtxMenu } from './ui/ctxmenu.js';
import { buildStandardPanel } from './ui/panelbuild.js';
import { worldKeyOf, worldMapOfPoints, WORLD_FREE } from '../ops/world-rules.js';
import { entityTree } from '../ops/entity-tree.js';
// Операции детали, профили и параметры — одним входом (фасад П4).
import {
  opsToSketch, sketchToOps, visibleOn, solidOn, opEditable, endHoleRect,
  cutSide, holeSide, sideState,
  geomKindOf, kindsFor, kindLabel, chainOf, chainContour, chainFromEntity,
  buildNewCut, buildNewHole, paramFields, applyParamEdit, applyEditsToPanel,
  applySectionEdit, applyParamTo,
  resizeCut, editHole, flipHoleSide,
  buildHoleTable, holeAxis,
  kindOfCut, paramsOfKind,
  profileOptions, addProfile, removeProfile, renameProfile, loadUser, profileByIdAny,
  toJson, importJson, geomOf, anchorProfile, allProfiles,
} from './ui/opsarea.js';
import {
  createSectionEditor, sectionBoundsOf, sectionFromEditor, offsetContourX
} from './section-editor.js';
// Геометрические операции — одним входом (фасад П4).
import {
  loopsOf, applyBoolean, applyFillet, applyFilletBetween, applyOffset, applyCutout,
  applyChamferBetween, applyConnect,
  rectPrims, deleteLoop, setOuterLoop, primsOf, filletPair, joinEntities, explodeLoop,
  filletCorner, filletBetweenLines, filletBetweenPrims, offsetLoop,
  translatePrims, pointInPrims, primPolyline, primEnds,
  splitBetween, pointOn, paramOf, segmentPoly, circleArcs, circleToArc, arcDist,
  addXLine, parallelLines, normalLine, bisectors, angleLineXY, angleLineTo,
  deleteAux, xLinePoints,
  gripsForSelection, pickGrip, gripTarget, gripId, gripsInBox, splitEntityAt,
  removeGrip, GRIP_PX,
} from './ui/geomarea.js';
import { addPanel, removePanel, setPanelTempVisible, isPanelVisible, onLayout, panelMenuEntries } from '../panels.js';
import { createCmdBar } from './ui/cmdbar.js';
import { COMMANDS, findCommand, variantsOf, rememberVariant, lastVariant,
  CONSTRAINTS, entryForHotkey, titleOf } from './commands.js';
import { toolName, toolHelp, toolStep, toolSteps } from './tools.js';
import { mountSketchToolbars } from './ui/toolbands.js';
import { createTheme } from './ui/theme.js';
import { createHistory } from './ui/history.js';
import { elementProps, applyProp } from './props.js';
// Размеры и выражения — одним входом (фасад П4).
import {
  makeLinearDim, makeRadiusDim, makeAngleDim, dimChain, setDimValue, rebuildDims,
  dimConstraintIds, DIM_TYPES, captureDimRefs, rebindDims,
  autoDims, AUTO_DIM_DEFAULTS,
  resolveExpressions, constList,
  looksLikeExpr, evaluate,
  openInlineEditor,
} from './ui/dimsarea.js';
// Привязки и выделение — одним входом (фасад П4).
import {
  snapCandidates, orthoPoint, polarPoint, nearestOnEntity,
  perpCandidates, tangentCandidates, parallelPoint,
  DEFAULT_SNAPS, SNAP_MODES, SNAP_LABEL, POLAR_STEP, ORTHO_ZONE_DEG, snapHotkeyKinds,
  selectInBox, applyBoxSelection, inRect, entityHitsBox,
  unitOf, unitElements, selectUnit, selectElements, toggleElement,
  boxSelectUnits, unitKeyOf, makeUnitsCache,
  rubberLinear, rubberAngular,
  findAlign,
  snapModel,
} from './ui/snaparea.js';
import { pickOsnap, dragSuppress } from './osnap.js';
import { startSketchSession } from './ui/sessions.js';
import '../ui/theme.css';

// Цвет кромки в 2D — из каталога материалов (после загрузки); до неё — THEME.edge.
let edgeColorDb = null;
loadMaterials().then(db => { edgeColorDb = db; }).catch(() => {});

const SNAP_PX = 8;
const GRID = 10;
/**
 * Радиус захвата тела элемента, экранных пикселей. FluidCAD: радиус захвата
 * вершины и тела — ОДИН и тот же (`pickRadiusPx`). Разные радиусы оставляли
 * «мёртвое кольцо» между ними: клик рядом с отрезком не попадал ни в вершину,
 * ни в тело.
 */
const PICK_PX = SNAP_PX;

function el(tag, css, html) {
  const d = document.createElement(tag);
  if (css) d.style.cssText = css;
  if (html != null) d.innerHTML = html;
  return d;
}

function contourBBox(c) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x, y) => {
    if (!isFinite(x) || !isFinite(y)) return;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  };
  const walk = cc => {
    for (const e of (cc && cc.elems) || []) {
      if (e.t === 'line') { take(e.p1.x, e.p1.y); take(e.p2.x, e.p2.y); }
      else if (e.t === 'arc') {
        // дуга по точкам и направлению (a1/a2 в XML — градусы, не используем)
        const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
        let t1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), t2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
        const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
        if (ccw) { while (t2 <= t1 + 1e-12) t2 += Math.PI * 2; }
        else { while (t2 >= t1 - 1e-12) t2 -= Math.PI * 2; }
        for (let i = 0; i <= 16; i++) {
          const a = t1 + (t2 - t1) * (i / 16);
          take(e.c.x + r * Math.cos(a), e.c.y + r * Math.sin(a));
        }
        take(e.p1.x, e.p1.y); take(e.p2.x, e.p2.y);
      } else if (e.t === 'circle') { take(e.c.x - e.r, e.c.y - e.r); take(e.c.x + e.r, e.c.y + e.r); }
      else if (e.t === 'list') walk(e.contour);
    }
  };
  walk(c);
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

function catmull(pts, closed) {
  const n = pts.length;
  if (n < 2) return pts.slice();
  const get = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
  const out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let k = 0; k < 12; k++) {
      const t = k / 12, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  out.push(closed ? pts[0] : pts[n - 1]);
  return out;
}

function ellipsePts(sk, e) {
  const c = M.pointOf(sk, e.c), cr = Math.cos(e.rot || 0), sr = Math.sin(e.rot || 0);
  const out = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * 2 * Math.PI, x = e.rx * Math.cos(a), y = e.ry * Math.sin(a);
    out.push({ x: c.x + x * cr - y * sr, y: c.y + x * sr + y * cr });
  }
  return out;
}

export function openSketchMode(node, deps) {
  /* Изолированного 2D-редактора больше нет (подпроект C): кадром 2D-слоя
     владеет камера 3D, а мост управления ею приходит из 3D-стороны. */
  if (!deps.camera3d || !deps.view3d) {
    if (deps.toast) deps.toast('2D-режим: нет камеры 3D');
    return null;
  }
  const panel = node.panel;
  const bb = contourBBox(panel.contour) || { cx: 0, cy: 0, x0: 0, y0: 0, x1: 200, y1: 100 };
  /* КОНТУР — МАСТЕР-ГЕОМЕТРИЯ (Ф2b): panel.sketch — чертёж КОНТУРА, а не
     самостоятельная геометрия. Деталь могли править в 3D (ресайз, эластичная
     вставка) после прошлой сессии 2D — тогда сохранённый скетч устарел.
     Сверяем габарит контура скетча с габаритом контура детали (одинаковая
     метрика — contourBBox); расхождение больше допуска — скетч пересобирается
     из контура, иначе чертёж рисуется мимо детали. */
  const panelSketch = (() => {
    const s = panel.sketch;
    const flat = (s && s.points && s.entities && s.entities.length) ? sketchToContourFlat(s) : null;
    const sb = flat ? contourBBox(flat) : null;
    const tol = 0.5;
    const stale = !sb
      || Math.abs(sb.x0 - bb.x0) > tol || Math.abs(sb.y0 - bb.y0) > tol
      || Math.abs(sb.x1 - bb.x1) > tol || Math.abs(sb.y1 - bb.y1) > tol;
    if (stale && panel.contour) {
      if (s && deps.toast) deps.toast('Скетч устарел относительно контура детали — пересобран из контура');
      return contourToSketchModel(panel.contour);
    }
    return (s && s.points) ? s : (panel.contour ? contourToSketchModel(panel.contour) : M.createSketch());
  })();
  let sk = JSON.parse(JSON.stringify(panelSketch));
  if (!sk.constraints) sk.constraints = [];
  if (!sk.dims) sk.dims = [];
  if (!sk.consts) sk.consts = [];

  const thick = Math.abs(panel.thickness) || 16;

  // кадр переключаем (лицевая ↔ обратная): данные скетча общие, меняется только камера
  const frameOf = f => frames(thick, { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 })[f];
  let F = frameOf(deps.face || 'top');
  let face = F.face;
  const editable = !!F.editable && !deps.readonly;

  const quat = new THREE.Quaternion();
  if (node.quat) quat.set(node.quat.x, node.quat.y, node.quat.z, node.quat.w);
  const pos = node.pos ? new THREE.Vector3(node.pos.x, node.pos.y, node.pos.z) : new THREE.Vector3();
  const mat = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  const inv = mat.clone().invert();
  const localToWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(mat);
  const localDir = (d) => new THREE.Vector3(d.x, d.y, d.z).applyQuaternion(quat);
  const world2 = (p) => { const q = to3d(F, p); return localToWorld(q.x, q.y, q.z); };

  const calcExt = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const x of [bb.x0, bb.x1]) for (const y of [bb.y0, bb.y1]) for (const z of [0, thick]) {
      const q = to2d(F, { x, y, z });
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  };
  let ext = calcExt();

  /* ЖИВОЙ ГАБАРИТ (Ф2b): правки контура (растяжка грани, обрезка, скругление)
     сразу видны в системных константах и габарите — пересчёт по НАРУЖНОМУ
     циклу текущего скетча, а не по снимку контура на момент входа.
     Для пластиков top/bottom координаты скетча = локальные X/Y панели,
     поэтому габарит сопоставим с ext напрямую. */
  function liveExt() {
    if (!editable) return ext;
    const flat = sketchToContourFlat(sk);
    const lb = flat ? contourBBox(flat) : null;
    if (!lb || !(lb.w > 0) || !(lb.h > 0)) return ext;
    return { x0: lb.x0, y0: lb.y0, x1: lb.x1, y1: lb.y1, cx: lb.cx, cy: lb.cy, w: lb.w, h: lb.h };
  }

  if (!editable) {
    sk = M.createSketch();
    const x0 = ext.cx - ext.w / 2, y0 = ext.cy - ext.h / 2, x1 = ext.cx + ext.w / 2, y1 = ext.cy + ext.h / 2;
    const p = (x, y) => M.addPoint(sk, x, y);
    const a = p(x0, y0), b = p(x1, y0), c = p(x1, y1), d = p(x0, y1);
    M.addLine(sk, a, b, { loop: 0, section: 1 }); M.addLine(sk, b, c, { loop: 0, section: 1 });
    M.addLine(sk, c, d, { loop: 0, section: 1 }); M.addLine(sk, d, a, { loop: 0, section: 1 });
    (panel.holes || []).forEach((h, i) => {
      const side = visibleOn('side', face);
      const q = to2d(F, { x: h.x, y: h.y, z: h.z || 0 });
      if (!side || q.x < x0 - 1 || q.x > x1 + 1 || q.y < y0 - 1 || q.y > y1 + 1) return;
      M.addCircle(sk, M.addPoint(sk, q.x, q.y), (h.d || 0) / 2, { role: 'hole', idx: i, side: 'side' });
    });
  } else {
    opsToSketch(panel, thick, sk);
  }

  /* --- якоря пазов: паз задан ОТНОСИТЕЛЬНО ГРАНИ (БАЗИС) ---
     В файле БАЗИС траектория паза лежит на ребре контура детали (у паза
     «Четверть 4х10» в MEBCOM1245 — ровно на ребре), а сечение хранится в
     локальной системе. Запоминаем, на каком ребре сидит каждый сегмент
     траектории: правка грани тянет за собой паз (итерация 22). */
  const initialFlat = editable ? sketchToContourFlat(sk) : null;
  const initialIds = (initialFlat && initialFlat.ids) || [];
  let cutAnchors = anchorCuts(panel.cuts || [], initialFlat, initialIds);
  let origCuts = JSON.parse(JSON.stringify(panel.cuts || []));

  /* --- КАДРОМ ВЛАДЕЕТ КАМЕРА 3D (подпроект C: режим поворота проекции) ---
     Своей ортокамеры у 2D-редактора больше нет: 2D-слой проецируется той же
     камерой 3D, что и сама деталь, — поэтому чертёж ложится на деталь под её
     поворотом и масштабом (до пикселя). Камера и мост управления кадром
     приходят из 3D-стороны (main.js): deps.camera3d — камера, deps.view3d —
     операции над кадром (зум, панорама, вписывание, разворот на другую
     грань). Единицы — мм панели (масштаб узла 1:1). */
  const cam3d = deps.camera3d;
  const view3d = deps.view3d;
  let nW = new THREE.Vector3();
  // Размер окна 2D-оверлея (px) — совпадает с прямоугольником 3D-канваса.
  let rw = 1, rh = 1;
  // Зона чертежа внутри холста: консоль параметров снизу и правые док-панели
  // занимают место — под ними чертёж не рисуется, а клики до холста не доходят.
  let area = { x: 0, y: 0, w: 1, h: 1 };

  /** Оси кадра детали в мире (нормаль грани). */
  function applyFrame() {
    nW = localDir(F.n);
  }
  applyFrame();

  /** Габарит панели в мм (локальные X,Y панели). */
  function panelBoundsMm() {
    return {
      x0: ext.cx - ext.w / 2, y0: ext.cy - ext.h / 2,
      x1: ext.cx + ext.w / 2, y1: ext.cy + ext.h / 2
    };
  }

  /** Углы габарита (мм панели) в мире — для вписывания в кадр камеры. */
  function worldCornersOfBox(box) {
    const out = [];
    for (const x of [box.x0, box.x1])
      for (const y of [box.y0, box.y1])
        for (const z of [0, thick]) out.push(localToWorld(x, y, z));
    return out;
  }

  /** Габарит набора точек скетча (мм панели). */
  function pointsBoxOf(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts || []) {
      if (!p || !isFinite(p.x) || !isFinite(p.y)) continue;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    if (!isFinite(x0)) return null;
    return { x0, y0, x1, y1 };
  }

  /**
   * Показать всё: панель + всё нарисованное (операции, свободные точки).
   *
   * В изолированном редакторе «Показать всё» показывало весь чертёж, а не
   * одну панель: точки и операции могут лежать вне габарита детали (шов,
   * построение «в стороне»), и они должны быть видны.
   */
  function fitAll() {
    const bb = panelBoundsMm();
    const sb = pointsBoxOf(sk.points.map(p => ({ x: p.x, y: p.y })));
    const box = sb
      ? {
        x0: Math.min(bb.x0, sb.x0), y0: Math.min(bb.y0, sb.y0),
        x1: Math.max(bb.x1, sb.x1), y1: Math.max(bb.y1, sb.y1)
      }
      : bb;
    view3d.fit(worldCornersOfBox(box), area, rw, rh);
    draw();
  }

  /** Показать прямоугольник панели (мм). */
  function showBox(box) {
    if (!box) return;
    view3d.fit(worldCornersOfBox(box), area, rw, rh);
    draw();
  }

  /** Показать выделенное/выбранное — если что-то выбрано. */
  function zoomToSelection() {
    const ents = selectedEntities();
    const pts = [];
    for (const e of ents) for (const id of M.entityPoints(e)) pts.push(M.pointOf(sk, id));
    if (!pts.length) { fitAll(); return; }
    const box = pointsBoxOf(pts);
    if (box) showBox(box);
  }

  /** Границы кадра в мм панели — по четырём углам холста (обратная проекция). */
  function frameBoundsMm() {
    const pts = [unproject(0, 0), unproject(rw, 0), unproject(rw, rh), unproject(0, rh)].filter(Boolean);
    if (!pts.length) return { left: 0, right: 0, top: 0, bottom: 0 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return { left: x0, right: x1, top: y1, bottom: y0 };
  }

  const root = el('div', 'position:fixed;inset:0;pointer-events:none;z-index:60');
  root.id = 'skmode';
  const cv = el('canvas', 'position:absolute;inset:0;pointer-events:none');
  cv.id = 'skcanvas';
  const paletteEl = el('div', '');
  paletteEl.className = 'rcad-palette';
  const status = el('div', '');
  status.className = 'rcad-status';
  root.append(cv, paletteEl, status);
  document.body.append(root);
  // 2D-режим: прячем интерфейс 3D (панели дерева/свойств, панели инструментов) — как в ClassCAD
  document.body.classList.add('sk2d');
  const ctx = cv.getContext('2d');

  /* --- панель параметров (консоль инструмента) --- */
  const cmdBar = createCmdBar(root, {
    onUndoStep: () => cancelStep(),
    onFinish: () => finishCommand(),
    onCancel: () => cancelCommand(),
    onHelp: () => cmdBar.setMessage(toolHelp(state.tool), 'info'),
    // командная строка: имя команды или варианта («arc», «arc3pt», «l»)
    onRun: text => runCommand(text)
  });

  const toast = (msg, kind = 'info') => {
    console.warn('[2D-режим]', msg);
    cmdBar.setMessage(msg, kind);
    if (deps.toast) deps.toast(msg);
    // Скринридер: подсказки инструмента не читаем (их слишком много),
    // а ошибки — читаем сразу.
    if (kind === 'err') announce(msg, 'assertive');
  };
  /** Ошибка инструмента — показывается в панели параметров красным. */
  const fail = msg => toast(msg, 'err');

  const state = {
    tool: 'select', phase: 0, tmp: [], sel: new Set(), hover: null,
    /* СЕЧЕНИЕ PENDING (подпроект B): нарисованное сечение нового «паза с
       профилем» — операции ещё нет, сечение переносится в неё при создании */
    sectionPending: null,
    /* ЦЕЛЬ (подпроект B): 'detail' — чертеж детали, 'section' — сечение паза.
       Следует за последним кликом (спека §4.4): клик по панели сечения —
       цель «Сечение», клик по чертежу детали — цель «Деталь». */
    target: 'detail',
    /* активная сущность (мир): к ним относятся новые построения —
       'contour:0' — контур детали, 'cut:i'/'hole:i' — операция */
    activeEntity: 'contour:0',
    /* «Назначить сущность»: геометрия → операция детали */
    assign: null,
    /* ЕДИНИЦА ВЫДЕЛЕНИЯ (итерация 44): по умолчанию выделяется СУЩНОСТЬ
       (контур детали / операция / нарисованная цепочка), а не отдельный
       элемент; отдельные элементы и точки — только по Ctrl+Shift.
       Кэша единиц НЕТ: состав единиц выводится на лету (selUnitsNow) из
       state.sel и state.selGranular — кэш расходился с выделением. */
    selGranular: false,       // режим выделения: Ctrl+Shift — посегментно
    drag: null, preview: null, snap: null, value: null,
    showConstr: false, activeDim: null, showEdges: true,
    hoverEdge: null, selEdge: null,   // ребро под курсором / выбранное из таблицы кромок
    edgeAllow: 1, edgeClip: true, edgeOver: 0, // припуск/подрезка/свес новой кромки
    // рабочие кромки детали (правятся в 2D-режиме, применяются в «Применить»)
    butts: (panel.butts || []).map(b => ({ ...b })),
    // источник (id сущности скетча) каждого ребра с кромкой — параллельно butts
    buttEid: [],
    edgeMat: ((panel.butts || [])[0] && panel.butts[0].mat) || '',
    edgeMatArt: ((panel.butts || [])[0] && panel.butts[0].matArt) || '',
    edgeSign: ((panel.butts || [])[0] && panel.butts[0].sign) || '',
    edgeThick: 1, edgeWidth: 19,
    // правки материала детали (панель «Материал») — применяются в «Применить»
    matEdits: {},
    pan: null, autoDim: false,
    pick: null,            // первый выбранный контур булевой операции
    snaps: { ...DEFAULT_SNAPS },   // привязки (БАЗИС)
    gridStep: 10,          // шаг сетки, мм
    showGrid: false,
    selBox: null,          // рамка выделения
    rubber: null,          // состояние «резиновой нити»
    arcRadius: 0,          // зафиксированный радиус дуги
    variant: null,         // вариант построения команды (arc2pt/arc3pt/…)
    hoverGrip: null,       // узловая точка под курсором
    nodeEdit: null,       // режим редактирования узлов: {ids:Set, sel:Set}
    keys: new Set(),       // нажатые клавиши (горячие привязки БАЗИС: Alt/Ctrl/F8)
    cursor: null,         // последняя позиция курсора (мировые координаты)
    offset: null,         // состояние инструмента «Смещение»
    previewPolys: null,   // фантом результата операции (ломаные, мировые координаты)
    hoverTrim: null,       // элемент под курсором в режиме обрезки (подсветка)
    trimGhost: null,        // удаляемая часть — красная подсветка (solidcraft)
    extendGhost: null,      // фантом продления (solidcraft preview)
    split2: null,          // «Разбить элемент 2 точками» (БАЗИС §9.3.7)
    snapExclude: null,     // точки, исключённые из привязки (перетаскиваемый узел)
    osnapHeld: null,       // удержанная объектная привязка (гистерезис, Rhino §2.3)
    session: null,         // сессия команды GetPoint (src/sketch/session.js, Ф5а)
    dragT0: null,          // performance.now() начала жеста перетаскивания (порог 0,25 с)
    autoAxis: false,         // авто-вывод H/V для осевых отрезков (solidcraft "infer")
    mod: null,               // modify-операция solidcraft (зеркало/копия/масштаб/массив)
    lineType: 'normal',      // тип создаваемой линии: normal | aux | center | infinite
    modGhost: null,          // фантом результата modify-операции (solidcraft preview)
    previewShape: null     // предпросмотр фигуры (окружность/эллипс/дуга)
  };
  // мир активной сущности — новые построения попадают в него (model.js → ownerOf)
  sk.owner = state.activeEntity;

  /* --- правки операций сеанса: до createHistory (единый снимок Ф8 их читает) --- */
  const cutEdits = {};
  const holeEdits = {};   // итоговые значения правок отверстий (глубина/сторона) — переносим последним

  // --- история: отмена/повтор — движок в ui/history.js ---
  /* ЕДИНЫЙ СНИМОК СЕАНСА (Ф8): скетч + кромки + правки операций + материал.
     Кромки живут на панели модели (livePanel), а не в sk, правки cutEdits/
     holeEdits/matEdits — словари сеанса: без них undo после «кромка →
     операция → формула» возвращал бы только геометрию. */
  const hist = createHistory({
    serialize: () => {
      try {
        return JSON.stringify({
          sk,
          butts: state.butts || [],
          buttEid: state.buttEid || [],
          cutEdits, holeEdits,
          matEdits: state.matEdits || {}
        });
      } catch (e) { return null; }
    },
    restore: json => {
      const snap = JSON.parse(json);
      // совместимость со старыми снимками (только скетч)
      const hasSk = snap && typeof snap === 'object' && snap.sk;
      sk = hasSk ? snap.sk : snap;
      sk.owner = state.activeEntity;   // мир активной сущности переживает отмену
      if (hasSk) {
        // кромки: обратно в живую панель и в зеркала сеанса
        const lp = livePanel();
        if (lp) {
          lp.butts = (snap.butts || []).map(x => ({ ...x }));
          liveCache = null;              // кэш живых кромок больше не валиден
        }
        state.butts = (snap.butts || []).map(x => ({ ...x }));
        state.buttEid = (snap.buttEid || []).slice();
        // правки операций сеанса
        for (const k of Object.keys(cutEdits)) delete cutEdits[k];
        Object.assign(cutEdits, snap.cutEdits || {});
        for (const k of Object.keys(holeEdits)) delete holeEdits[k];
        Object.assign(holeEdits, snap.holeEdits || {});
        state.matEdits = snap.matEdits || {};
      }
      // ограничения и размеры восстанавливаются вместе со скетчем — снимок самосогласован
      solveNow();
      draw();
      refreshPanel();
    },
    toast
  });
  let skRev = 0;          // счётчик правок скетча — кэш «живых» кромок
  let liveCache = null;
  let lastSolve = null;

  /* --- цвета холста из токенов дизайн-системы (вынесено в ui/theme.js, Ф1) --- */
  const { theme: THEME, readTheme } = createTheme();

  // Правило: видимая на текущей стороне операция — редактируема, невидимая (пунктир) — нет.
  const isSolid = e => solidOn(e, face);

  /**
   * Цвет сущности по её виду (итерация 42): контур детали, вырез, паз,
   * выборка, фрезеровка, сверление — свои цвета, как в 3D-дереве.
   */
  function colorOfEntity(e) {
    const m = e && e.meta;
    if (!m) return THEME.free;
    if (m.role === 'cut') {
      if (m.kind === 'mill') return THEME.mill;
      if (m.kind === 'pocket') return THEME.pocket;
      return THEME.groove;
    }
    if (m.role === 'hole') {
      if (m.kind === 'end') return THEME.end;
      if (m.type === 'back') return THEME.drillDim;
      return THEME.drill;
    }
    if (m.loop != null) return m.loop === 0 ? THEME.ink : THEME.inkDim;
    // геометрия, построенная в мире активной сущности, — цвет этого мира:
    // линия, проведённая в контуре детали, — как контур; в пазу — как паз
    if (m.entityId) {
      const w = String(m.entityId);
      if (w.startsWith('hole:')) return THEME.drill;
      if (w.startsWith('cut:')) return THEME.groove;
      if (w === 'contour:0') return THEME.ink;
      if (w.startsWith('contour:')) return THEME.inkDim;
    }
    return THEME.free;
  }

  // (cutEdits/holeEdits объявлены выше — до createHistory, Ф8: снимок их читает)
  const SIDE_NAME = { top: 'Лицевая (Z+)', bottom: 'Обратная (Z−)' };
  let opsBox = null;

  /* --- боковые панели: операции / кромки / детали / константы --- */

  const panelBoxes = new Map();

  /* --- операции: отверстия и пазы --- */

  // X на «спине» зеркалится (камера смотрит снизу) — в таблице координаты как на чертеже
  const mapX = x => (face === 'bottom' ? (ext.x0 + ext.x1 - x) : x);

  function holeEntity(i) {
    for (const e of sk.entities) {
      if (e.meta && e.meta.role === 'hole' && e.meta.idx === i && e.type === 'circle') return e;
    }
    return null;
  }

  function holeEntities(i) {
    return sk.entities.filter(e => e.meta && e.meta.role === 'hole' && e.meta.idx === i);
  }

  /** Правка отверстия: глубина, сторона (лицевая ↔ обратная). Меняем модель и сущность скетча. */
  function editHoleOp(i, patch) {
    const h = (panel.holes || [])[i];
    if (!h) return;
    if (patch.flip) {
      if (!flipHoleSide(h, thick)) { toast('Сторону меняют только сверления по нормали'); return; }
    } else if (patch.depth != null) {
      if (!(patch.depth > 0)) return;
      editHole(h, thick, { depth: patch.depth });
    }
    // запоминаем итог — переносим в модель последним, после пересчёта из скетча
    holeEdits[i] = { depth: h.depth, dz: h.dz, z: h.z };
    // синхронизируем сущности скетча (глубина — для проекции торцевого, сторона — для видимости)
    for (const e of holeEntities(i)) {
      if (!e.meta) continue;
      e.meta.depth = Math.abs(h.depth || 0);
      if (e.meta.kind !== 'end') e.meta.side = sideOfHole(h);
      else e.meta.side = 'both';
    }
    draw();
    refreshOpsPanel();
  }

  /** Сторона отверстия для скетча: верх/низ/обе/торец. */
  function sideOfHole(h) {
    const a = holeAxis(h);
    if (a.end) return 'both';
    const t = Math.abs(thick || 16);
    if (String(h.mode) === '1' || Math.abs(h.depth || 0) >= t - 0.5) return 'both';
    const z = h.z || 0;
    if (z <= 0.5) return 'bottom';
    if (t > 0 && z >= t - 0.5) return 'top';
    return 'both';
  }

  /** Диаметр отверстия: правим сущность и запись модели (чтобы таблица была сразу). */
  function applyHoleSize(i, d) {
    const h = (panel.holes || [])[i];
    if (!h || !(d > 0)) return;
    h.d = d; h.r = d / 2;
    const e = holeEntity(i);
    if (e) e.r = d / 2;
    draw();
  }

  function selectHole(i) {
    const ents = holeEntities(i);
    if (!ents.length) return;
    state.sel = new Set(ents.map(e => e.id));
    state.selGranular = false;
    draw();
  }

  /* --- пазы: траектория (на чертеже) и сечение (в мини-виде) --- */

  function getCutEdit(i) {
    return cutEdits[i] || (cutEdits[i] = {});
  }

  function setCutEdit(i, patch) {
    const ed = getCutEdit(i);
    Object.assign(ed, patch);
    draw();
  }

  function selectCut(i) {
    const ents = sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === i);
    if (!ents.length) return;
    state.sel = new Set(ents.map(e => e.id));
    state.selGranular = false;
    draw();
  }

  /* --- константы и именованные размеры (выражения) --- */

  let exprState = { ok: true, errors: [], values: {}, applied: [] };

  function consts() { return constList(sk); }

  function setConst(i, patch) {
    if (!sk.consts[i]) return;
    Object.assign(sk.consts[i], patch);
    applyExpr();
  }

  function addConst() {
    sk.consts.push({ name: 'К' + (sk.consts.length + 1), value: 0 });
    applyExpr();
  }

  function removeConst(i) {
    sk.consts.splice(i, 1);
    applyExpr();
  }

  function setDimName(id, name) {
    const d = (sk.dims || []).find(x => x && x.id === id);
    if (!d) return;
    d.name = name || undefined;
    if (!name) delete d.name;
    applyExpr();
  }

  function setDimExpr(id, expr) {
    const d = (sk.dims || []).find(x => x && x.id === id);
    if (!d) return;
    if (expr) d.expr = expr; else delete d.expr;
    applyExpr();
  }

  /**
   * Ширина/Высота детали из панели «Константы» (Ф7): масштабирует контур
   * скетча по оси до заданного габарита от левого-нижнего угла bbox.
   * Подтверждение — отдельный шаг undo (hist.sync); габарит ext пересчитывается
   * живьём по контуру (Ф2b), кромки/пазы едут по своим правилам ремапа.
   */
  function setPanelSize(axis, value) {
    const v = Number(String(value).replace(',', '.'));
    if (!isFinite(v) || !(v > 1) || !(v <= 4000)) { fail('Нужен размер в мм (1…4000)'); return false; }
    const cur = axis === 'w' ? ext.w : ext.h;
    if (!isFinite(cur) || !(cur > 0)) { fail('Габарит детали не определён'); return false; }
    const k = v / cur;
    if (Math.abs(k - 1) < 1e-9) return true;
    const all = sk.entities.map(e => e.id);
    const bb = MOD.selectionBBox(sk, all);
    if (!bb) { fail('Контур детали пуст'); return false; }
    const r = MOD.scaleEntitiesXY(sk, all, { x: bb.x0, y: bb.y0 },
      axis === 'w' ? k : 1, axis === 'h' ? k : 1);
    if (!r.ok) { fail(r.error || 'Масштабирование не выполнено'); return false; }
    clearNonDriving();
    solveNow([], { keepDimTargets: true });
    hist.sync();
    draw();
    refreshPanel();
    toast((axis === 'w' ? 'Ширина' : 'Высота') + ': ' + cur.toFixed(0) + ' → ' + v.toFixed(0) + ' мм', 'ok');
    return true;
  }

  /** Клик по ошибке выражения → источник: подсветить размер на чертеже. */
  function exprFocus(name) {
    const d = (sk.dims || []).find(x => x && x.name === name);
    if (!d) return false;
    state.activeDim = d.id;
    state.sel = new Set();
    draw();
    return true;
  }

  /** Пересчитать выражения, пересобрать геометрию и обновить панели. */
  function applyExpr() {
    const ex = resolveExpressions(sk, systemConsts());
    exprState = ex;
    if (!ex.ok) toast('Выражения: ' + ex.errors[0]);
    else solveNow([], { keepDimTargets: true });
    draw();
    refreshPanel();
  }

  /**
   * Сбросить вспомогательные ограничения, сохранив управляющие:
   * параметричные размеры (driving) переживают правку геометрии — иначе
   * «изменил размер — ничего не двигается».
   *
   * Раньше фильтр был инвертирован (управляющие размеры сносились, а
   * вспомогательные оставались) — и индексы ограничений в sk.dims (1-based)
   * сдвигались, из-за чего размеры указывали на чужие ограничения.
   */
  function clearNonDriving() {
    M.clearNonDriving(sk);
  }

  /**
   * Панель с кромками, пересчитанными по текущему контуру скетча: кромка
   * следует за контуром уже во время правки («обрезал контур кругом — кромка
   * осталась на месте»), а не только после «Применить».
   *
   * Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и ребру
   * этой грани; при правке контура пересчёт идёт по правилам §33:
   * ребро сохранилось → кромка едет с ним; ребро укорочено → кромка остаётся;
   * ребро удалено → кромка снята; сторона расщеплена → кромка наследуется
   * частям (наше расширение, в БАЗИС §22.5.5 — только на одном).
   */
  function livePanel() {
    if (liveCache && liveCache.rev === skRev && liveCache.sk === sk) return liveCache.panel;
    const flat = sketchToContourFlat(sk);
    if (!flat) return panel;
    // сопоставляем с ПРЕДЫДУЩИМ кадром правки — тогда изменения накапливаются.
    // ВАЖНО: предыдущий кадр — последний ПОСЧИТАННЫЙ контур (liveCache), а не
    // исходный контур модели: индексы кромок (b.elem) и их источники (buttEid)
    // относятся именно к нему. Иначе после правки, создавшей новый объект
    // скетча (обрезка, скругление), кромка сверялась с чужим ребром и «уезжала»
    // на него (582 мм → 2606 мм).
    const prev = (liveCache && liveCache.panel && liveCache.panel.contour)
      ? liveCache.panel.contour : panel.contour;
    const prevIds = (liveCache && liveCache.panel && liveCache.panel.ids)
      ? liveCache.panel.ids : [];
    // контур — плоским списком (как в БАЗИС): элементы всех граней подряд,
    // кромка адресуется парой (elem — индекс в списке, cutIndex — номер грани)
    const p = {
      ...panel,
      contour: { ccw: flat.ccw !== false, elems: flat.elems },
      ids: flat.ids,
      butts: (state.butts || []).map(b => ({ ...b }))
    };
    // пересчёт кромок: сначала по ИСТОЧНИКУ ребра (id сущности — кромка едет
    // за своим ребром даже при растяжении стороны), затем по геометрии
    const r = remapButtsBySource(p, p.contour, { elems: flatContour({ contour: prev }).elems }, {
      inherit: true,
      src: state.buttEid || [],
      oldSrc: prevIds,
      newSrc: flat.ids
    });
    state.butts = r.butts.map(b => ({ ...b }));
    state.buttEid = r.src.slice();
    liveCache = { rev: skRev, sk, panel: p, ids: flat.ids };
    return p;
  }

  /**
   * Зафиксировать рабочие кромки 2D-режима вместе с источниками рёбер.
   * @param {object} lp живая панель (её butts уже изменены)
   * @param {Array} prevButts кромки ДО правки
   * @param {Array} prevSrc источники рёбер ДО правки
   */
  function commitButts(lp, prevButts, prevSrc) {
    state.butts = (lp.butts || []).map(x => ({ ...x }));
    const map = new Map();
    (prevButts || []).forEach((b, i) => {
      map.set(Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex),
        (prevSrc || [])[i] != null ? prevSrc[i] : null);
    });
    const ids = (lp && lp.ids) || [];
    state.buttEid = state.butts.map(b => {
      const k = Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex);
      if (map.has(k)) return map.get(k);
      const s = ids[Number(b.elem)];
      return s != null ? s : null;
    });
    liveCache = { rev: skRev, sk, panel: lp, ids };
  }

  /**
   * Активная сущность (мир): к ней относятся новые построения, к ней
   * сводятся операции детали. Escape возвращает к контуру детали.
   */
  function setActiveEntity(id) {
    const v = id || 'contour:0';
    if (state.activeEntity === v) return;
    state.activeEntity = v;
    if (sk) sk.owner = v;
    draw();
    refreshPanel();
  }

  /* ───────────── назначение сущности (итерация 43) ───────────── */

  /**
   * Каталог профилей для передачи в движок операций (L3 → L2): список
   * собственных и встроенных записей. Передаётся ЯВНО (`opts.catalog`), чтобы
   * L2 не знал про localStorage.
   */
  function profileCatalog() {
    return allProfiles();
  }

  /** Параметры по умолчанию для вида операции. */
  function defaultAssignParams(kind, ents) {
    const t = Math.abs(thick || 16);
    const p = { side: face === 'bottom' ? 'bottom' : 'top' };
    const circ = ents && ents[0] && ents[0].type === 'circle' ? ents[0] : null;
    if (kind === 'drill') {
      p.d = circ && circ.r ? Math.abs(circ.r * 2) : 5;
      p.depth = t;
      return p;
    }
    if (kind === 'pocket') { p.depth = t; return p; }
    if (kind === 'slot') { p.w = 10; p.d = 8; return p; }
    if (kind === 'corner') { p.ang = 45; return p; }
    if (kind === 'chamfer') { p.d = 8; p.ang = 45; return p; }
    if (kind === 'fillet') { p.r = 5; return p; }
    /* «Паз с профилем» берёт сечение из библиотеки: без профиля операция
       не строится, поэтому значение по умолчанию — первый профиль списка. */
    if (kind === 'profileGroove') { p.profile = (profileOptions(profileCatalog())[0] || {}).value || ''; return p; }
    return p;
  }

  /** Выбор геометрии для назначения: окружность, контур или траектория. */
  function assignPick(raw) {
    let ents = state.sel.size ? sk.entities.filter(e => state.sel.has(e.id)) : [];
    if (!ents.length) {
      const e = pickEntity(raw);
      /* клик по отрезку — вся связанная цепочка (замкнутый контур или траектория) */
      if (e) ents = chainFromEntity(sk, e) || [e];
    }
    if (!ents.length) { fail('Укажите окружность или контур'); draw(); return; }
    const geom = geomKindOf(sk, ents);
    if (!geom) {
      fail('Нужен замкнутый контур или непрерывная цепочка элементов');
      draw(); return;
    }
    const kinds = kindsFor(geom);
    state.assign = { ents, geom, kinds, kind: kinds[0], params: defaultAssignParams(kinds[0], ents) };
    state.variant = kinds[0];
    setupAssignParams();
    draw();
  }

  /** Поля параметров назначенной операции (командная строка). */
  function setupAssignParams() {
    const A = state.assign;
    if (!A) { cmd.setParams(null); return; }
    const p = A.params;
    const fields = paramFields(A.kind, p, thick, { catalog: profileCatalog() }).map(f => {
      if (f.type === 'select') {
        return {
          key: f.key, label: f.label, value: f.value,
          options: (f.options || []).map(o => ({ v: o.value, t: o.label })),
          onChange: v => { p[f.key] = v; },
          onEnter: () => commitAssign()
        };
      }
      return {
        key: f.key, label: f.label, unit: f.unit, value: f.value == null ? '' : String(f.value),
        onChange: v => { const n = toNumber(v); if (n != null) p[f.key] = n; },
        onEnter: v => { const n = toNumber(v); if (n != null) p[f.key] = n; commitAssign(); }
      };
    });
    cmd.setParams(fields);
    cmd.set(0, 'Задайте параметры операции и Enter');
  }

  /** Создать операцию детали по назначенной геометрии. */
  function commitAssign() {
    const A = state.assign;
    if (!A) return;
    const kind = A.kind;
    const p = A.params;
    const t = Math.abs(thick || 16);
    const side = p.side === 'bottom' ? 'bottom' : 'top';
    /* ВЫБОРКА ТРЕБУЕТ ЗАМКНУТОГО КОНТУРА (итерация 44): незамкнутый контур
       стал бы «выборкой» без области, а дорисовка его — ломала бы профиль. */
    if (kind === 'pocket' && A.geom !== 'closed') {
      fail('Выборка требует замкнутого контура');
      return;
    }
    if (kind === 'drill') {
      const circ = A.ents[0];
      const c = circ && circ.type === 'circle' ? M.pointOf(sk, circ.c) : null;
      if (!c) { fail('Сверление — только по окружности'); return; }
      const d = Math.abs(Number(p.d) || (circ.r ? circ.r * 2 : 0));
      if (!(d > 0)) { fail('Задайте диаметр отверстия'); return; }
      const depth = Math.abs(Number(p.depth) || t);
      const rec = buildNewHole({ x: c.x, y: c.y, d, depth, side, thk: t });
      panel.holes = panel.holes || [];
      const idx = panel.holes.length;
      panel.holes.push(rec);
      circ.meta = {
        ...(circ.meta || {}), role: 'hole', idx, side, kind: 'face',
        type: side === 'top' ? 'front' : 'back', d, depth
      };
      state.assign = null;
      state.variant = null;
      cmd.setParams(null);
      cmd.set(0, '');
      setActiveEntity('hole:' + idx);
      toast('Сверление создано: Ø' + d + '×' + depth, 'ok');
      draw(); refreshPanel();
      return;
    }
    // паз / выборка / скос / скругление — по траектории или замкнутому контуру
    const chain = chainOf(sk, A.ents);
    if (!chain) { fail('Нужна непрерывная цепочка элементов'); return; }
    const traj = chainContour(sk, chain, A.geom === 'closed');
    if (!traj) { fail('Не удалось собрать траекторию'); return; }
    /* НОВЫЙ «ПАЗ С ПРОФИЛЕМ» с нарисованным сечением (pending): сечение
       создаётся в редакторе сечения до операции — переносим его в запись.
       keep — без привязки к началу: позиция поперёк траектории живёт в X. */
    const pending = kind === 'profileGroove' ? state.sectionPending : null;
    const p2 = pending ? { ...p, profile: '' } : p;
    const rec = buildNewCut(kind, {
      traj, thk: t,
      side: pending ? (pending.front === 'top' ? 'top' : 'bottom') : side,
      params: p2,
      prof: pending ? pending.prof : undefined,
      keep: !!pending,
      catalog: profileCatalog()
    });
    if (!rec) { fail('Такой вид операции не поддерживается'); return; }
    panel.cuts = panel.cuts || [];
    const idx = panel.cuts.length;
    panel.cuts.push(rec);
    if (pending) {
      /* сечение — на грань операции (placeSectionOnFace) и в карту правок */
      applySectionEdit(rec, 'profileGroove', pending.prof, t, idx, cutEdits, { keep: true, final: true });
      state.sectionPending = null;
    }
    const kindName = kindOfCut(rec);
    chain.forEach((step, i) => {
      const e = step.e;
      e.meta = { ...(e.meta || {}), role: 'cut', idx, side, kind: kindName, seg: i };
    });
    state.assign = null;
    state.variant = null;
    cmd.setParams(null);
    cmd.set(0, '');
    setActiveEntity('cut:' + idx);
    toast('Операция создана: ' + kindLabel(kind), 'ok');
    draw(); refreshPanel();
  }

  /**
   * Виды операций, у которых профиль задан в ЛОКАЛЬНОЙ СК СЕЧЕНИЯ
   * (X поперёк, Y по толщине) — именно его показывает превью (итерация 44).
   * У выборки и фрезы профиль лежит в плоскости панели — это не сечение.
   */
  const SECTION_KINDS = new Set(['slot', 'corner', 'chamfer', 'fillet', 'profileGroove', 'groove']);

  /** Параметры активной операции — по общему словарю. */
  function activeOpInfo() {
    const id = state.activeEntity || '';
    const m = /^(cut|hole):(\d+)$/.exec(id);
    if (!m) return null;
    const i = +m[2];
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция знает свою сторону и «свою»
       для текущей грани — по этому признаку её нельзя править на чужой. */
    if (m[1] === 'hole') {
      const h = (panel.holes || [])[i];
      if (!h) return null;
      const kind = 'drill';
      const p = paramsOfKind(kind, h, thick);
      const side = holeSide(h, thick);
      return { kind, title: kindLabel(kind), idx: i, fields: paramFields(kind, p, thick, { catalog: profileCatalog() }), side, own: sideState(side, face).own };
    }
    const c = (panel.cuts || [])[i];
    if (!c) return null;
    const kind = kindOfCut(c);
    const p = paramsOfKind(kind, c, thick);
    /* ПРЕВЬЮ СЕЧЕНИЯ (итерация 44): элементы профиля сечения + толщина плиты */
    const section = SECTION_KINDS.has(kind) && c.prof && c.prof.elems ? c.prof.elems : null;
    const side = cutSide(c, thick);
    return {
      kind, title: kindLabel(kind), idx: i, fields: paramFields(kind, p, thick, { catalog: profileCatalog() }),
      side, own: sideState(side, face).own,
      profile: section, thick
    };
  }

  /** Правка параметра активной операции — пишет в запись панели. */
  function setOpParam(key, value) {
    const op = activeOpInfo();
    if (!op) return false;
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны не правится. */
    if (op.own === false) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
    const rec = op.kind === 'drill' ? (panel.holes || [])[op.idx] : (panel.cuts || [])[op.idx];
    if (!rec) return false;
    /* 'side' и 'profile' — строковые значения, их нельзя гнать через toNumber */
    const v = key === 'side' || key === 'profile' ? value : toNumber(value);
    if (key !== 'side' && key !== 'profile' && v == null) { fail('Нужно число'); return false; }
    const edits = op.kind === 'drill' ? holeEdits : cutEdits;
    if (!applyParamEdit(rec, op.kind, key, v, thick, op.idx, edits, { catalog: profileCatalog() })) { fail('Параметр не применим'); return false; }
    if (op.kind === 'drill') {
      // Ø — радиус окружности в скетче; глубина — для проекции торцевого
      if (key === 'd') {
        for (const e of holeEntities(op.idx)) {
          if (e.type === 'circle') e.r = Math.abs(v) / 2;
          if (e.meta) e.meta.d = Math.abs(v);
        }
      }
      if (key === 'depth') {
        holeEdits[op.idx] = { depth: rec.depth, dz: rec.dz, z: rec.z };
        for (const e of holeEntities(op.idx)) if (e.meta) e.meta.depth = Math.abs(rec.depth || 0);
      }
      if (key === 'side') {
        for (const e of holeEntities(op.idx)) {
          if (!e.meta) continue;
          e.meta.side = e.meta.kind === 'end' ? 'both' : sideOfHole(rec);
        }
      }
    }
    draw();
    refreshPanel();
    return true;
  }

  function panelCtx() {
    return {
      sk, panel, face, thick, ext, cutEdits,
      /* ЕДИНИЦЫ ВЫДЕЛЕНИЯ (итерация 44): панель «Сущности» подсвечивает
         строку выделенной единицы (не только активной сущности). */
      selUnits: () => [...unitsCache().get()],
      isSolid, visibleOn, draw,
      // стиль размеров (Ф5г): чтение и запись патчем + перерисовка
      getDimStyle: () => dimStyleOf(sk),
      setDimStyle: patch => { setDimStyle(sk, patch); hist.sync(); draw(); },
      sideName: f => SIDE_NAME[f] || f,
      setSelection: ids => { state.sel = new Set(ids); state.selGranular = false; },
      setActiveDim: id => { state.activeDim = id; },
      // свойства выделенного элемента (панель «Скетч»)
      selIds: () => [...state.sel],
      elementProps: id => elementProps(sk, id),
      setElementProp: (id, key, value) => setElementProp(id, key, value),
      // дерево сущностей и активная сущность (панель «Сущности»)
      node, thickness: thick,
      entityTree: () => entityTree(node, thick, sk, face),
      activeEntity: () => state.activeEntity,
      setActiveEntity: id => setActiveEntity(id),
      // параметры активной операции (по общему словарю)
      activeOp: () => activeOpInfo(),
      setOpParam: (key, value) => setOpParam(key, value),
      // профиль операции (итерация 47): сечение из выбранного контура и
      // сохранение его в библиотеку — panel «Сущности» зовёт именно это
      assignSectionToOp: idx => assignSectionToActiveOp(idx),
      saveSectionToLibrary: (idx, name) => saveSectionToLibrary(idx, name),
      /* библиотека профилей (итерация 51): переименование, удаление,
         выгрузка и загрузка — те же функции, что и в публичном API */
      profileLib: {
        list: () => loadUser(),
        rename: (id, name) => renameProfileInLibrary(id, name),
        remove: id => deleteProfileInLibrary(id),
        exportFile: () => exportProfileLibrary(),
        importFile: () => importProfileLibrary(),
      },
      // отверстия
      holeRows: buildHoleTable(panel.holes || [], thick, mapX),
      holeEntity, selectHole, editHole: editHoleOp, applyHoleSize,
      // пазы
      grooveInfo: i => grooveInfo((panel.cuts || [])[i], thick),
      getCutEdit, setCutEdit, selectCut,
      /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): открыть панель сечения для операции */
      openSectionEditor: idx => openSectionEditor(idx),
      // кромки
      edgeRows: edgeRows(livePanel()),
      edgeSummary: edgeSummary(edgeRows(livePanel())),
      edgeFaces: edgeFaces(livePanel()),
      showEdges: () => state.showEdges,
      setShowEdges: on => { state.showEdges = !!on; draw(); },
      // параметры новой кромки (те же, что у инструмента «Кромка»)
      edgeParams: () => ({ mat: state.edgeMat, matArt: state.edgeMatArt, sign: state.edgeSign, thick: state.edgeThick, width: state.edgeWidth, allow: state.edgeAllow, clip: state.edgeClip, over: state.edgeOver }),
      setEdgeParams: p => {
        if (p.mat != null) state.edgeMat = p.mat;
        if (p.matArt != null) state.edgeMatArt = p.matArt;
        if (p.sign != null) state.edgeSign = p.sign;
        if (p.thick != null) state.edgeThick = p.thick;
        if (p.width != null) state.edgeWidth = p.width;
        if (p.allow != null) state.edgeAllow = p.allow;
        if (p.clip != null) state.edgeClip = !!p.clip;
        if (p.over != null) state.edgeOver = p.over;
        draw();
        refreshPanel();
      },
      // выбор строки таблицы кромок ↔ подсветка ребра на чертеже (Ф6)
      selEdge: () => state.selEdge,
      selectEdge: i => {
        const b = (livePanel().butts || [])[i];
        state.selEdge = b ? Number(b.elem) : null;
        draw();
      },
      // материал строки из каталога (имя + артикул + толщина/ширина)
      setEdgeMaterial: (i, item) => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b || !item) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        b.mat = item.Name || b.mat;
        b.matArt = item.Article || '';
        b.sign = item.Sign || item.Article || item.Name || b.sign;
        if (item.Thickness > 0) b.thick = Number(item.Thickness);
        if (item.Width > 0) b.width = Number(item.Width);
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // правка кромки в строке таблицы (материал / толщина / ширина)
      setEdgeProp: (i, key, value) => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        if (key === 'mat') { b.mat = value; b.matArt = value; b.sign = value; }
        else b[key] = value;
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // снять кромку с ребра
      removeEdge: i => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        removeButt(lp, Number(b.elem), Number(b.cutIndex == null ? -1 : b.cutIndex));
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // назначить кромку на все рёбра грани (наружный периметр или вырез)
      assignFace: loop => {
        const lp = livePanel();
        const f = facesOfPanel(lp).find(x => x.loop === loop);
        if (!f) return;
        const targets = (f.idx || []).map(e => ({ elem: e, cutIndex: f.cutIndex }));
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        assignButtsTo(lp, targets, {
          mat: state.edgeMat || 'Кромка 1×19',
          matArt: state.edgeMatArt || state.edgeMat || '',
          sign: state.edgeSign || state.edgeMatArt || state.edgeMat || '',
          thick: state.edgeThick || 1,
          width: state.edgeWidth || 19
        });
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка назначена на ' + targets.length + ' рёбер грани', 'ok');
        draw();
        refreshPanel();
      },
      // снять кромки со всех рёбер грани
      clearFace: loop => {
        const lp = livePanel();
        const f = facesOfPanel(lp).find(x => x.loop === loop);
        if (!f) return;
        const keys = new Set((f.idx || []).map(e => Number(e) + '/' + Number(f.cutIndex)));
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        lp.butts = (lp.butts || []).filter(b =>
          !keys.has(Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex)));
        commitButts(lp, prevButts, prevSrc);
        toast('Кромки грани сняты', 'ok');
        draw();
        refreshPanel();
      },
      // материал детали (правится в 2D, применяется в «Применить»)
      matFields: () => ({
        mat: state.matEdits.mat != null ? state.matEdits.mat : (panel.mat || ''),
        matArt: state.matEdits.matArt != null ? state.matEdits.matArt : (panel.matArt || ''),
        thickness: state.matEdits.thickness != null ? state.matEdits.thickness : (panel.thickness || 16),
        tex: state.matEdits.tex != null ? state.matEdits.tex : (panel.tex || ''),
        front: state.matEdits.front != null ? state.matEdits.front : (panel.front == null ? 1 : panel.front)
      }),
      setMatField: (k, v) => { state.matEdits[k] = v; draw(); },
      // фурнитура детали (список; правка — в 3D-режиме)
      furnRows: () => {
        const out = [];
        const f = node && node.fast;
        if (f) out.push({ title: (f.art || f.name || 'Фурнитура') + (f.mat ? ' · ' + f.mat : '') });
        for (const c of (node && node.children) || []) {
          if (!c) continue;
          if (c.fast || c.type === 'fast') {
            out.push({ title: (c.artPos || c.name || c.type) + (c.fast && c.fast.art ? ' · ' + c.fast.art : '') });
          }
        }
        return out;
      },
      // переключение панелей 2D-режима (панель-хаб «Редактирование детали»)
      openPanel: id => openSketchPanel(id),
      // константы и выражения
      consts, setConst, addConst, removeConst,
      setPanelSize, exprFocus,
      // геометрические ограничения (константы): список и снятие
      constraintsList: () => constraintsList(),
      removeConstraint: id => removeConstraintById(id),
      removeConstraintsOnSelection: () => removeConstraintsOnSelection(),
      // контекстное меню (итерация 45) и смена вида операции
      onEntityContext: (worldId, ev) => {
        ev.preventDefault();
        openCtxMenuAt(ev.clientX, ev.clientY, worldId);
      },
      setOpKind: (idx, kind) => setOpKind(idx, kind),
      setDimName, setDimExpr,
      sysConsts: systemConsts,
      exprValues: () => exprState.values || {},
      exprErrors: () => exprState.errors || [],
      exprWarnings: () => exprState.warnings || [],
      // авторазмеры по БАЗИС
      placeAutoDims, clearAutoDims, autoDimCount, autoDimOpts, toast,
      // параметричные размеры (управляющие)
      paramDims: () => (sk.dims || []).filter(d => d && !d.auto && d.type),
      setParamDimValue: (id, value) => {
        const d = (sk.dims || []).find(x => x && x.id === id);
        const c = d ? M.dimConstraint(sk, d) : null;
        const was = c ? { v: c.value, dv: d.value, text: d.text } : null;
        const res = setDimValue(sk, id, value);
        if (!res.ok) { toast('Размер: ' + res.error, 'err'); return res; }
        const r = solveNow([], { keepDimTargets: true });
        /* Размер перевернул угол (solidcraft §4.18) — изменение отменяем,
           значение возвращаем прежним: иначе размер говорит одно, а
           геометрия другое. */
        if (r && r.folded && r.folded.length && was) {
          c.value = was.v; d.value = was.dv; d.text = was.text;
          solveNow([], { silent: true, keepDimTargets: true });
          hist.sync(); draw(); refreshPanel();
          return { ok: false, error: 'угол переворачивается' };
        }
        hist.sync(); draw(); refreshPanel();
        return res;
      },
      startDimChain: mode => {
        state.dimChainMode = mode;
        state.tmp = [];
        state.dimState = { picks: [] };
        setTool('dim');
        cmd.set(0, mode === 'base'
          ? 'Укажите точки цепочки «от базы» (Enter — построить)'
          : 'Укажите точки последовательной цепочки (Enter — построить)');
        draw();
      },
      dimChainMode: () => state.dimChainMode || 'single',
      dimAxis: () => state.dimAxis || 'x',
      setDimAxis: ax => { state.dimAxis = ax; draw(); },
      // контур и вырезы
      contourLoops: () => loopsOf(sk),
      selectLoop: idx => {
        const L = loopsOf(sk)[idx];
        if (!L) return;
        state.sel = new Set(L.entities.map(e => e.id));
        state.selGranular = false;
        draw();
      },
      contourOffset: (idx, dist) => {
        const res = withDimRebind(() => applyOffset(sk, idx, dist, false)).res;
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      contourDelete: idx => {
        const res = deleteLoop(sk, idx);
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      contourMakeOuter: idx => {
        const res = setOuterLoop(sk, idx);
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      // удаление вспомогательных построений (БАЗИС §9.2.4)
      contourDeleteAux: () => {
        const n = deleteAux(sk);
        if (!n) { toast('Вспомогательной геометрии нет'); return 0; }
        hist.sync(); solveNow(); draw(); refreshPanel();
        toast('Удалено вспомогательных построений: ' + n);
        return n;
      },
      refresh: () => refreshPanel()
    };
  }

  /* --- панели редактора: как в основном интерфейсе — колонка справа,
         сворачиваются кликом по заголовку, стыкуются перетаскиванием --- */
  const SK_PANELS = [
    { id: 'edit', title: 'Редактирование детали' },
    { id: 'mat', title: 'Материал' },
    { id: 'furn', title: 'Фурнитура' },
    { id: 'edges', title: 'Кромки' },
    { id: 'gaps', title: 'Пазы' },
    { id: 'ops', title: 'Операции: отверстия и пазы' },
    { id: 'contour', title: 'Контур и вырезы' },
    { id: 'dims', title: 'Параметричные размеры' },
    { id: 'expressions', title: 'Константы и выражения' },
    { id: 'details', title: 'Скетч' },
    { id: 'cons', title: 'Ограничения' },
    { id: 'entities', title: 'Сущности' },
    { id: 'section', title: 'Сечение паза' }
  ];
  // Панели 3D, скрываемые на время 2D-режима: ВСЕ панели registry, кроме
  // временных панелей самого 2D-режима ('sk-*'). Ручной список не заводим —
  // он разъезжался с registry (панель «Диагностика» оставалась висеть поверх
  // чертежа). Новая панель addPanel() попадает сюда автоматически.
  const main3dPanelIds = () => panelMenuEntries().map(e => e.id).filter(id => !id.startsWith('sk-'));

  function mountDockPanels() {
    // 2D-панели — плавающие, как инструменты в основном канвасе: их можно
    // перетащить в колонку или оставить поверх чертежа. Каскад по индексу,
    // чтобы открытые подряд панели не вставали ровно друг на друга.
    SK_PANELS.forEach((p, i) => {
      const box = el('div', '');
      box.className = 'rcad-panel';
      panelBoxes.set(p.id, box);
      const w = 360;
      const x = Math.max(80, innerWidth - w - 24 - (i % 3) * 22);
      const y = 76 + (i % 7) * 22;
      addPanel('sk-' + p.id, p.title, box, 'right', {
        temp: true,
        float: { x, y, w, h: 460 },
      });
      setPanelTempVisible('sk-' + p.id, false);
    });
    // основные панели 3D на время 2D-режима убираем — освобождаем колонки.
    // Скрытие ВРЕМЕННОЕ: в раскладку (localStorage) оно не попадает, иначе
    // после перезагрузки страницы панели остались бы скрытыми (итерация 49).
    for (const id of main3dPanelIds()) setPanelTempVisible(id, false);
    // сброс раскладки (Ctrl+Shift+P) не должен выводить панели 3D поверх чертежа
    document.addEventListener('bv-layout-reset', onLayoutReset);
  }

  function onLayoutReset() {
    for (const id of main3dPanelIds()) setPanelTempVisible(id, false);
    const wasVisible = [...panelBoxes.keys()].filter(id => isPanelVisible('sk-' + id));
    closePanels();
    wasVisible.forEach(togglePanel);
  }

  function unmountDockPanels() {
    document.removeEventListener('bv-layout-reset', onLayoutReset);
    for (const p of SK_PANELS) {
      removePanel('sk-' + p.id);
      panelBoxes.delete(p.id);
    }
    // основные панели возвращаются в том виде, в каком их оставил пользователь:
    // сохранённая раскладка не менялась, снимаем только ВРЕМЕННОЕ скрытие
    for (const id of main3dPanelIds()) setPanelTempVisible(id, true);
    opsBox = null;
  }

  function closePanels() {
    for (const [id] of panelBoxes) setPanelTempVisible('sk-' + id, false);
  }

  /** Открыть панель 2D-режима (Ф3b: панели не исключают друг друга). */
  function openSketchPanel(id) {
    if (!isPanelVisible('sk-' + id)) togglePanel(id);
    else draw();
  }

  function togglePanel(id) {
    const key = 'sk-' + id;
    const vis = !isPanelVisible(key);
    setPanelTempVisible(key, vis);
    if (vis) {
      const box = panelBoxes.get(id);
      if (box) { box.innerHTML = ''; buildPanel(id, box); }
    }
    draw();
  }

  /* --- редактор сечения (подпроект B) -------------------------------------
     Собственный чертёж сечения паза: свой холст, своя проекция, свои
     инструменты (модуль src/sketch/section-editor.js).

     Редактор — ОДИН экземпляр на весь редактор: панель пересобирается при
     каждой правке (refreshPanel), поэтому его DOM переносится в новую коробку.
     Нарисованное сечение живёт в sectionDraft (в СК модели — как в записи
     операции) и восстанавливается при пересборке панели; смещение по X
     (sectionOffset) хранится рядом — иначе пересборка сбросила бы его. */

  let sectionEditor = null;
  let sectionCtx = null;        // { idx, front, own, title }
  let sectionDraft = null;      // нарисованное сечение (СК модели, без смещения)
  let sectionDirty = false;     // есть несохранённые изменения сечения
  let sectionOffset = 0;        // смещение сечения по X (мм)
  let sectionLoadedKey = '';    // что загружено в редактор (чтобы не перезагружать)
  let sectionRestoring = false; // идёт восстановление — флаг «dirty» не трогаем

  /** Грань сечения как число (1 — верхняя, 0 — нижняя): отражение СК. */
  const sectionFrontNum = front => (front === 'top' || front === 1 ? 1 : 0);

  /** Контекст сечения из операции (канон редактора: грань при Y=0). */
  function sectionContext() {
    const t = Math.abs(Number(thick) || 16);
    const front = (sectionCtx && sectionCtx.front) || 'bottom';
    if (!sectionCtx || sectionCtx.idx == null) {
      return { prof: null, front, thk: t, idx: null, own: true };
    }
    const cut = (panel.cuts || [])[sectionCtx.idx];
    if (!cut) return { prof: null, front, thk: t, idx: null, own: true };
    return {
      prof: cut.prof || null,
      front: cut.front ? 'top' : 'bottom',
      thk: t,
      idx: sectionCtx.idx,
      own: sectionCtx.own !== false,
    };
  }

  /** Ключ загруженного состояния: операция + грань + толщина + геометрия. */
  function sectionStateKey(info) {
    const prof = sectionDraft || info.prof;
    return [info.idx, info.front, info.thk, prof ? JSON.stringify(prof) : ''].join('|');
  }

  /** Нарисованное сечение изменилось: запомнить черновик, обновить поля. */
  function onSectionChanged() {
    const prof = sectionEditor ? sectionEditor.contour() : null;
    if (!prof) {
      sectionDraft = null;
      if (!sectionRestoring) sectionDirty = false;
      refreshSectionFields();
      return;
    }
    /* черновик хранится БЕЗ смещения: смещение — сдвиг профиля относительно
       траектории, в координатах сечения он уже учтён */
    const raw = offsetContourX(prof, -sectionOffset);
    sectionDraft = sectionFromEditor(
      raw,
      sectionFrontNum((sectionCtx && sectionCtx.front) || 'bottom'),
      Math.abs(Number(thick) || 16)
    );
    if (!sectionRestoring) sectionDirty = true;
    refreshSectionFields();
  }

  /**
   * Редактор сечения активен, когда цель — «Сечение» И операция на своей
   * стороне (правило стороны, итерация A). Иначе холст сечения гаснут.
   */
  function syncSectionEnabled() {
    if (!sectionEditor) return;
    const info = sectionContext();
    sectionEditor.setEnabled(state.target === 'section' && info.own !== false);
  }

  /** Перерисовать поля панели сечения (габарит нарисованного). */
  function refreshSectionFields() {
    const box = panelBoxes.get('section');
    if (!box || !isPanelVisible('sk-section')) return;
    const prof = sectionEditor ? sectionEditor.contour() : null;
    const bb = prof ? sectionBoundsOf(prof) : null;
    const wEl = box.querySelector('.rcad-sk-w');
    const dEl = box.querySelector('.rcad-sk-d');
    if (wEl) wEl.textContent = bb ? bb.w.toFixed(2) : '—';
    if (dEl) dEl.textContent = bb ? bb.h.toFixed(2) : '—';
  }

  /**
   * Панель «Сечение паза» (подпроект B): свой холст, поля и кнопки.
   */
  function buildSectionPanel(box, ctx) {
    if (!sectionEditor) {
      sectionEditor = createSectionEditor({
        getThk: () => thick,
        getFront: () => (sectionCtx && sectionCtx.front) || 'bottom',
        onStatus: msg => { if (msg) cmd.set(null, msg); },
        onFocus: () => setTarget('section'),
        onChange: () => onSectionChanged(),
        onApply: prof => applySectionToOp(prof),
        onClear: () => { sectionDraft = null; sectionDirty = false; refreshSectionFields(); },
        onSave: () => saveSectionToLibrary(sectionCtx && sectionCtx.idx),
        onPickLibrary: () => pickSectionFromLibrary(),
      });
    }
    const info = sectionContext();
    const key = sectionStateKey(info);
    if (key !== sectionLoadedKey) {
      sectionLoadedKey = key;
      sectionEditor.setContext({
        prof: sectionDraft || info.prof,
        front: info.front,
        thk: info.thk,
        idx: info.idx,
        own: info.own,
      });
      sectionRestoring = true;
      try { sectionEditor.setOffsetX(sectionOffset); } finally { sectionRestoring = false; }
    }
    syncSectionEnabled();

    /* шапка */
    const head = document.createElement('div');
    head.className = 'rcad-sk-row';
    const hLbl = document.createElement('span');
    hLbl.textContent = sectionCtx && sectionCtx.title ? sectionCtx.title : 'Сечение паза';
    head.appendChild(hLbl);
    box.appendChild(head);

    box.appendChild(sectionEditor.element);

    /* габарит сечения */
    const row1 = document.createElement('div');
    row1.className = 'rcad-sk-row';
    const wLbl = document.createElement('span'); wLbl.textContent = 'Ширина (W)';
    const wVal = document.createElement('span');
    wVal.className = 'rcad-sk-val rcad-sk-w'; wVal.textContent = '—';
    const dLbl = document.createElement('span'); dLbl.textContent = 'Глубина (D)';
    const dVal = document.createElement('span');
    dVal.className = 'rcad-sk-val rcad-sk-d'; dVal.textContent = '—';
    row1.appendChild(wLbl); row1.appendChild(wVal);
    row1.appendChild(dLbl); row1.appendChild(dVal);
    box.appendChild(row1);

    /* смещение по X и грань */
    const row2 = document.createElement('div');
    row2.className = 'rcad-sk-row';
    const xLbl = document.createElement('span'); xLbl.textContent = 'Смещение по X';
    const xIn = document.createElement('input');
    xIn.type = 'number';
    xIn.className = 'rcad-cell-in';
    xIn.step = '0.5';
    xIn.value = String(sectionOffset);
    xIn.title = 'смещение сечения от линии траектории, мм';
    xIn.oninput = () => {
      sectionOffset = Number(xIn.value) || 0;
      if (sectionEditor) sectionEditor.setOffsetX(sectionOffset);
    };
    const fLbl = document.createElement('span'); fLbl.textContent = 'Грань';
    const fSel = document.createElement('select');
    fSel.className = 'rcad-sk-face';
    for (const [v, t2] of [['top', 'Лицевая (Z+)'], ['bottom', 'Обратная (Z−)']]) {
      const op = document.createElement('option');
      op.value = v; op.textContent = t2;
      fSel.appendChild(op);
    }
    fSel.value = info.front;
    fSel.onchange = () => {
      if (sectionCtx) sectionCtx.front = fSel.value;
      sectionLoadedKey = '';            // смена грани — сечение грузится заново
      if (sectionCtx && sectionCtx.idx != null) {
        applySectionToOp(sectionEditor ? sectionEditor.contour() : null);
      } else {
        refreshPanel();
      }
    };
    row2.appendChild(xLbl); row2.appendChild(xIn);
    row2.appendChild(fLbl); row2.appendChild(fSel);
    box.appendChild(row2);

    /* профиль из библиотеки */
    const libRow = document.createElement('div');
    libRow.className = 'rcad-sk-row';
    const libLbl = document.createElement('span');
    libLbl.textContent = 'Из библиотеки';
    const libSel = document.createElement('select');
    libSel.className = 'rcad-sk-profile';
    const libOpts = profileOptions(profileCatalog());
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = libOpts.length ? '— выберите профиль —' : 'библиотека пуста';
    libSel.appendChild(blank);
    for (const o of libOpts) {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = o.label;
      libSel.appendChild(op);
    }
    libSel.onchange = () => {
      if (!libSel.value) return;
      const rec = profileByIdAny(libSel.value);
      const t = Math.abs(Number(thick) || 16);
      const raw = rec ? geomOf(rec, t) : null;
      if (!raw) { toast('Профиль не найден', 'err'); return; }
      if (!sectionEditor) return;
      /* библиотечный профиль хранится ПРИВЯЗАННЫМ к началу (profilelib.js) —
         в редактор он попадает в том же виде, а в СК модели верхней грани
         зеркалится (иначе редактор показал бы перевёрнутое сечение) */
      const anchored = anchorProfile(raw);
      if (!anchored) { toast('Профиль пуст', 'err'); return; }
      const model = sectionFromEditor(anchored.prof, sectionFrontNum(info.front), t);
      sectionEditor.setContext({
        prof: model, front: info.front, thk: info.thk, idx: info.idx, own: info.own
      });
      sectionLoadedKey = '';
      sectionDirty = true;
      refreshSectionFields();
    };
    libRow.appendChild(libLbl);
    libRow.appendChild(libSel);
    box.appendChild(libRow);

    /* кнопки */
    const acts = document.createElement('div');
    acts.className = 'rcad-sk-actions';
    const mk = (label, title, fn, dis) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rcad-tree-btn';
      b.textContent = label;
      b.title = title;
      b.disabled = !!dis;
      b.onclick = fn;
      acts.appendChild(b);
      return b;
    };
    mk('Из библиотеки…', 'Взять профиль из библиотеки профилей', () => pickSectionFromLibrary());
    mk('Сохранить в библиотеку…', 'Сохранить нарисованное сечение в библиотеку профилей',
      () => saveSectionDraftToLibrary());
    mk('Применить к операции', 'Записать сечение в операцию (в модель — по «Применить»)',
      () => sectionEditor && sectionEditor.apply(),
      !(sectionCtx && sectionCtx.own !== false));
    mk('Очистить', 'Очистить холст сечения', () => sectionEditor && sectionEditor.clear());
    box.appendChild(acts);

    refreshSectionFields();
    requestAnimationFrame(() => sectionEditor.render());
  }

  /**
   * Открыть редактор сечения.
   * @param {number|null} idx индекс операции; null — новое сечение (pending)
   */
  function openSectionEditor(idx) {
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (idx != null && !cut) { toast('Операция не найдена', 'err'); return false; }
    let own = true;
    if (cut) {
      const side = cutSide(cut, thick);
      own = sideState(side, face).own;
      if (!own) {
        fail('Операция на другой стороне — переключите сторону, чтобы править сечение');
        return false;
      }
    }
    sectionCtx = {
      idx: idx == null ? null : idx,
      front: cut ? (cut.front ? 'top' : 'bottom') : 'bottom',
      own,
      title: cut ? (kindLabel(kindOfCut(cut)) + ' #' + (idx + 1)) : 'Новый паз с профилем',
    };
    sectionDraft = null;
    sectionDirty = false;
    sectionOffset = 0;
    sectionLoadedKey = '';
    openSketchPanel('section');
    setTarget('section');
    return true;
  }

  /**
   * «Применить к операции»: сечение из редактора → карта правок операции.
   *
   * Запись идёт существующим путём: applySectionEdit кладёт в карту
   * {profEdited, profElems, profCc, w, d, params.side}; в модель её переносит
   * applyEdits (ui.js) вместе с гейтом стороны итерации A.
   *
   * @param {object} prof контур в СК редактора (канон: грань при Y=0)
   */
  function applySectionToOp(prof) {
    if (!prof) { fail('Сечение не нарисовано'); return false; }
    const t = Math.abs(thick || 16);
    if (sectionCtx && sectionCtx.idx == null) {
      /* НОВОЕ сечение (pending): операции ещё нет — ждём создания */
      state.sectionPending = { prof: JSON.parse(JSON.stringify(prof)), front: sectionCtx.front };
      toast('Сечение готово — подтвердите создание операции', 'ok');
      refreshSectionFields();
      return true;
    }
    const idx = sectionCtx ? sectionCtx.idx : null;
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (!cut) { fail('Операция не найдена'); return false; }
    /* ПРАВИЛО СТОРОНЫ (итерация A): чужую сторону не правим */
    if (!sideState(cutSide(cut, t), face).own) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
    /* грань — из панели сечения */
    const front = (sectionCtx.front === 'top') ? 'top' : 'bottom';
    if ((cut.front ? 'top' : 'bottom') !== front) {
      applyParamTo(cut, 'profileGroove', 'side', front, t);
    }
    /* сечение — каноном (грань при Y=0); посадку на грань делает
       placeSectionOnFace внутри applySectionEdit */
    if (!applySectionEdit(cut, 'profileGroove', prof, t, idx, cutEdits, { keep: true, final: true })) {
      fail('Сечение не применено');
      return false;
    }
    sectionDirty = false;
    sectionDraft = null;
    sectionLoadedKey = '';
    draw();
    refreshPanel();
    toast('Сечение применено к операции', 'ok');
    return true;
  }

  /** Профиль из библиотеки — в редактор сечения (копия геометрии). */
  function pickSectionFromLibrary() {
    const opts = profileOptions(profileCatalog());
    if (!opts.length) { toast('Библиотека профилей пуста', 'info'); return false; }
    const box = panelBoxes.get('section');
    const sel = box ? box.querySelector('select.rcad-sk-profile') : null;
    if (sel) { sel.focus(); return true; }
    toast('Выберите профиль в списке панели сечения', 'info');
    return false;
  }

  /** Сохранить нарисованное сечение (черновик) в библиотеку профилей. */
  function saveSectionDraftToLibrary() {
    const prof = sectionDraft;
    if (!prof || !prof.elems || !prof.elems.length) {
      /* черновика нет — сохраняем сечение операции (как раньше) */
      if (sectionCtx && sectionCtx.idx != null) return saveSectionToLibrary(sectionCtx.idx);
      toast('Сечение не нарисовано', 'err');
      return false;
    }
    const rec = addProfile({
      name: 'Профиль ' + (sectionCtx && sectionCtx.title ? sectionCtx.title : ''),
      prof: { ccw: prof.ccw !== false, elems: prof.elems }
    });
    if (!rec) { toast('Профиль не сохранён', 'err'); return false; }
    refreshPanel();
    toast('Профиль сохранён: ' + rec.name, 'ok');
    return true;
  }

  function buildPanel(id, box) {
    const ctx = panelCtx();
    // панель сечения — в ui.js (зависит от состояния редактора), остальные — в ui/panelbuild.js
    if (id === 'section') { buildSectionPanel(box, ctx); return; }
    buildStandardPanel(id, box, ctx, { onOpsBox: b => { opsBox = b; } });
  }

  /** Пересобрать открытые панели — после правки операции, константы или выражения. */
  function refreshPanel() {
    for (const [id, box] of panelBoxes) {
      if (!isPanelVisible('sk-' + id)) continue;
      const scroll = box.scrollTop;
      box.innerHTML = '';
      buildPanel(id, box);
      box.scrollTop = scroll;
    }
  }

  /** Пересобрать панель операций — при смене стороны или правке операции. */
  function refreshOpsPanel() { refreshPanel(); }

  function resize() {
    readTheme();
    const r = deps.renderer.domElement.getBoundingClientRect();
    // ponytail: оверлей живёт ровно над 3D-канвасом — иначе картинка и клик расходятся
    cv.width = Math.round(r.width * devicePixelRatio);
    cv.height = Math.round(r.height * devicePixelRatio);
    cv.style.left = r.left + 'px';
    cv.style.top = r.top + 'px';
    cv.style.width = r.width + 'px';
    cv.style.height = r.height + 'px';
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    rw = r.width; rh = r.height;
    // Зона чертежа: консоль параметров снизу и правые панели — их место не
    // участвует в чертеже (БАЗИС: панель параметров — отдельная строка под чертежом).
    area = {
      x: 0, y: 0,
      w: Math.max(200, rw - dockWidth(r)),
      h: Math.max(200, rh - cmdBarHeight())
    };
    /* Кадр живёт в камере 3D: обновляем фрустум под текущий холст и вводим
       деталь в зону чертежа (иначе она уедет под правые панели). Масштаб при
       перестановке панелей не сбрасывается — окно не «прыгает». */
    view3d.layout(area, rw, rh);
  }

  /**
   * Ширина правых док-панелей (px) — под НИМИ чертежа нет.
   * Считаем только ЗАНЯТУЮ часть: если все панели колонки скрыты, колонка
   * пустая и чертеж должен идти до края окна (иначе в этой полосе не работают
   * ни рамка выделения, ни панорамирование).
   */
  function dockWidth(r) {
    let w = 0;
    const right = r.left + r.width;
    for (const col of document.querySelectorAll('.dockcol')) {
      const b = col.getBoundingClientRect();
      if (!b.width) continue;
      const cs = getComputedStyle(col);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (b.left < r.left + r.width * 0.5) continue;   // только правый док
      // колонка без видимых панелей чертеж не перекрывает (иначе справа
      // остаётся мёртвая полоса: ни рамка, ни панорамирование не работают)
      let has = false;
      for (const p of col.querySelectorAll(':scope > .panel')) {
        const pb = p.getBoundingClientRect();
        if (pb.width && pb.height) { has = true; break; }
      }
      if (!has) continue;
      w = Math.max(w, right - b.left);
    }
    return Math.max(0, Math.min(r.width, w));
  }

  /** Высота консоли параметров (px) — её место не участвует в чертеже. */
  function cmdBarHeight() {
    const h = cmdBar && cmdBar.el ? cmdBar.el.getBoundingClientRect().height : 0;
    return Math.max(0, Math.round(h));
  }

  /* Проекция — КАМЕРОЙ 3D: тот же путь, что и у самой детали, поэтому 2D-слой
     ложится на деталь под тем же поворотом и масштабом (до пикселя).
     Координаты — пиксели холста (2D-оверлей лежит ровно на 3D-канвасе). */
  const project = p => {
    const v = world2(p).project(cam3d);
    return {
      x: (v.x + 1) / 2 * rw,
      y: (1 - v.y) / 2 * rh
    };
  };
  /**
   * Миллиметров на пиксель текущего кадра — для порогов solidcraft, которые
   * заданы в пикселях экрана (точка 8 px, кривая 6 px, выравнивание 6 px).
   */
  function mmPerPixel() {
    const a = project({ x: 0, y: 0 });
    const b = project({ x: 10, y: 0 });
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    return d > 1e-9 ? 10 / d : 0;
  }

  const originWorld = new THREE.Vector3();
  const plane = new THREE.Plane();
  function applyPlane() {
    originWorld.copy(world2({ x: 0, y: 0 }));
    plane.set(nW.clone(), -originWorld.dot(nW));
  }
  applyPlane();
  const ray = new THREE.Raycaster();
  /* Обратная проекция: луч от камеры 3D до плоскости грани. NDC считается от
     ВСЕГО холста (проекция 2D-слоя идёт по всему холсту); зона чертежа при
     этом остаётся зоной ВЗАИМОДЕЙСТВИЯ (под панелями кликать нельзя). */
  const unproject = (px, py) => {
    const nx = (px / Math.max(1, rw)) * 2 - 1;
    const ny = -((py / Math.max(1, rh)) * 2 - 1);
    ray.setFromCamera(new THREE.Vector2(nx, ny), cam3d);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    hit.applyMatrix4(inv);
    // ponytail: to2d ждёт полный 3D- пункт — без z получаем NaN
    return to2d(F, { x: hit.x, y: hit.y, z: hit.z });
  };

  /* --- режимы привязки: орто и полярное взаимоисключающие (AutoCAD) --- */

  /** Кнопки топбара и галочки меню привязок — для синхронизации состояния. */
  const snapUi = { orthoBtn: null, polarBtn: null, boxes: new Map() };

  /**
   * Включение/выключение режима привязки.
   *
   * AutoCAD: орто (F8) и полярное отслеживание (F10) **взаимоисключающие** —
   * включение одного выключает другое (AutoCAD Help, «Precision»: «Ortho mode
   * and polar tracking are mutually exclusive»). То же и в меню привязок:
   * галочка «Полярная» снимает «Орто» и наоборот.
   */
  function setSnapMode(id, on) {
    state.snaps[id] = !!on;
    if (state.snaps[id] && (id === 'ortho' || id === 'polar')) {
      state.snaps[id === 'ortho' ? 'polar' : 'ortho'] = false;
    }
    syncSnapUi();
    draw();
  }

  /** Синхронизация кнопок топбара и галочек меню привязок с состоянием. */
  function syncSnapUi() {
    if (snapUi.orthoBtn) snapUi.orthoBtn.classList.toggle('on', !!state.snaps.ortho);
    if (snapUi.polarBtn) snapUi.polarBtn.classList.toggle('on', !!state.snaps.polar);
    for (const [id, cb] of snapUi.boxes) cb.checked = !!state.snaps[id];
  }

  /** Базовая точка для орто/полярной привязки. */
  function snapBase() {
    if (state.tmp && state.tmp.length) {
      const last = state.tmp[state.tmp.length - 1];
      if (last && typeof last.x === 'number') return last;   // у построений в tmp лежит сущность
    }
    if (state.rubber && state.rubber.base) return state.rubber.base;
    /* Сессия команды (Ф5а): точки шагов лежат в session.results, а не в
       state.tmp — базой отслеживания служит последний точечный результат
       (AutoCAD: вектор отслеживания всегда от последней указанной точки).
       Без этого орто/полярная/перпендикуляр не работали в сессиях (оснап
       команд Ф5). Числа/enum/массивы-не-точки не подходят. */
    const sess = state.session;
    if (sess && !sess.done && sess.results) {
      const vals = Object.values(sess.results);
      for (let i = vals.length - 1; i >= 0; i--) {
        const v = vals[i];
        if (v && typeof v.x === 'number' && typeof v.y === 'number') return v;
        if (Array.isArray(v)) {
          const q = v[v.length - 1];
          if (q && typeof q.x === 'number' && typeof q.y === 'number') return q;
        }
      }
    }
    return null;
  }

  /**
   * Идёт ли манипуляция: активная команда (сессия), перетаскивание или
   * выбранный инструмент построения/правки. Привязки и их визуализация
   * считаются только в этот момент; простой ховерс курсора — нет.
   */
  function isManipulating() {
    return (state.session && !state.session.done) ||
      !!state.drag ||
      (!!state.tool && state.tool !== 'select');
  }

  /**
   * «Продолжение хода» — направление предыдущего отрезка цепочки.
   *
   * НАШЕ РАСШИРЕНИЕ: в AutoCAD углы полярного отслеживания всегда абсолютны
   * (от базового направления чертежа; POLARANG/POLARADDANG), «последнего
   * угла» там нет. Здесь направление предыдущего отрезка — ещё один луч, к
   * которому притягивается курсор: удобно вести ряд деталей под одним углом.
   */
  function lastPolarAngle() {
    const tmp = state.tmp;
    if (!tmp || tmp.length < 2) return null;
    const a = tmp[tmp.length - 2], b = tmp[tmp.length - 1];
    if (!a || !b || typeof a.x !== 'number' || typeof b.x !== 'number') return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 1e-9) return null;
    return Math.atan2(dy, dx);
  }

  /** «37°» — значение отслеживаемого угла. */
  function polarAngleLabel(ang) {
    let deg = ang * 180 / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    return (Math.round(deg * 10) / 10) + '°';
  }

  /**
   * Привязка точки курсора — по БАЗИС (привязки + режим Орто).
   * @returns {{x:number,y:number,kind:string,id?:number}}
   */
  function snapPoint(p) {
    if (!p) return null;
    /* F9 — SNAP OVERRIDE (AutoCAD): удержание временно отключает привязки.
       В БАЗИС-режиме Ctrl и Alt заняты «горячими» привязками (концы/центр/
       ближайшая), поэтому для подавления выбрана свободная клавиша F9. */
    if (state.keys.has('F9')) return { x: p.x, y: p.y, kind: 'free' };
    const solid = sk.entities.filter(isSolid);
    const base = snapBase();
    // «горячие» привязки по клавишам (БАЗИС: Alt — ближайшая, Ctrl — концы/
    // центр/пересечение, F8 — середина) ограничивают набор привязок
    const hot = snapHotkeyKinds(state.keys);

    const cands = snapCandidates(sk, solid, { intersect: intersectEntities });
    // захваченный узел исключается из привязки — иначе точка «прилипает» к себе
    const excl = state.snapExclude;
    const use = (excl && excl.size)
      ? cands.filter(c => !(c.id != null && excl.has(c.id)))
      : cands;
    /* Osnap v2 (Rhino §2, docs/agents/2d-refactor-plan.md Ф4): pick-box,
       гистерезис против удержанной привязки (маркер не «дёргается» между
       двумя почти равноудалёнными точками), whitelist-набор (hot-клавиши
       БАЗИС ограничивают виды), компаратор «режимы важнее расстояния».
       Порог 0,25 с: в начале перетаскивания объектные привязки подавлены —
       быстрый сдвиг не «прилипает» к проходимым точкам. */
    const dragging = !!state.drag;
    if (!dragging) state.dragT0 = null;
    else if (state.dragT0 == null) state.dragT0 = performance.now();
    const dragHold = dragging && dragSuppress(state.dragT0, performance.now());
    if (dragHold) {
      state.osnapHeld = null;
    } else {
      const ev2 = pickOsnap(use, p, project, { pickbox: SNAP_PX, on: hot || state.snaps, prev: state.osnapHeld });
      state.osnapHeld = ev2 || null;
      if (ev2) return { x: ev2.x, y: ev2.y, id: ev2.id, kind: ev2.kind };
    }

    /* ПЕРПЕНДИКУЛЯР и КАСАТЕЛЬНАЯ (Rhino Perp/Tan): объектные привязки с
       базовой точкой — точки на элементах, где отрезок от базы падает на
       элемент под прямым углом / касается его. После обычного оснапа и ДО
       орто/полярной: в Rhino объектная привязка перебивает отслеживание.
       Горячие клавиши (БАЗИС) сужают набор — режимы с базой не действуют. */
    if (base && !hot) {
      if (state.snaps.perp !== false) {
        const cands = perpCandidates(sk, base, p, solid, project, SNAP_PX);
        if (cands.length) return { x: cands[0].x, y: cands[0].y, kind: 'perp' };
      }
      if (state.snaps.tangent !== false) {
        const cands = tangentCandidates(sk, base, p, solid, project, SNAP_PX);
        if (cands.length) return { x: cands[0].x, y: cands[0].y, kind: 'tangent' };
      }
    }

    /* ОРТО — ПОСЛЕ объектных привязок: в AutoCAD объектная привязка
       перебивает орто (osnap overrides ortho). Раньше орто проверялся первым,
       и точка, взятая на вершине другого объекта, «уезжала» на ось —
       привязка к объекту не срабатывала (жалоба: окружность по трём точкам). */
    if (base && state.snaps.ortho && !hot) {
      const o = orthoPoint(base, p, project, 8, ORTHO_ZONE_DEG);
      if (o) return { x: o.x, y: o.y, kind: 'ortho' };
    }

    /* Полярное отслеживание (AutoCAD POLAR): угол притягивается к лучу от
       базовой точки, длина остаётся свободной. Проверяется ПОСЛЕ объектных
       привязок: в AutoCAD osnap приоритетнее отслеживания — если курсор в
       зоне захвата вершины, берётся вершина, а луч не рисуется. */
    if (base && state.snaps.polar && !hot) {
      const o = polarPoint(base, p, POLAR_STEP, { rel: lastPolarAngle() });
      if (o) return { x: o.x, y: o.y, kind: 'polar', ang: o.ang };
    }

    /* ПАРАЛЛЕЛЬНО (Rhino Parallel): луч от базовой точки параллельно
       направлению ближайшего отрезка — после орто/полярной, в угловой зоне
       (иначе перехватывал бы свободное рисование). Направляющая — пунктиром
       (drawSnapGuides читает snap.guides, как у выравнивания). */
    if (base && state.snaps.parallel && !hot) {
      const o = parallelPoint(sk, base, p, solid, project);
      if (o) {
        return {
          x: o.x, y: o.y, kind: 'parallel', ang: o.ang,
          guides: [[[base.x, base.y], [o.x, o.y]]]
        };
      }
    }

    // ближайшая точка элемента
    if (hot ? hot.nearest : state.snaps.nearest) {
      const pp = project(p);
      let nb = null, nbd = SNAP_PX;
      for (const e of solid) {
        const q = nearestOnEntity(sk, e, p);
        if (!q) continue;
        const s = project(q);
        const d = Math.hypot(s.x - pp.x, s.y - pp.y);
        if (d < nbd) { nbd = d; nb = q; }
      }
      if (nb) return { x: nb.x, y: nb.y, kind: 'nearest' };
    }
    /* ВЫРАВНИВАНИЕ (solidcraft, drag_snap.rs:144-175): ближайшая по
       горизонтали и ближайшая по вертикали точка СПЛОШНОЙ геометрии; курсор
       притягивается к её уровню/отступу, рисуется пунктирная направляющая.
       Шаг идёт ПОСЛЕ объектных привязок (как в solidcraft: point → mid →
       curve → align): иначе выравнивание перехватывало бы перетаскивание. */
    if (state.snaps.align !== false && !hot) {
      const al = alignPoint(p, excl);
      if (al) return { x: al.x, y: al.y, kind: 'align', guides: al.guides };
    }

    // узел сетки
    if (state.snaps.grid && state.gridStep > 0) {
      const g = state.gridStep;
      const gx = Math.round(p.x / g) * g, gy = Math.round(p.y / g) * g;
      const gs = project({ x: gx, y: gy }), pp = project(p);
      if (Math.hypot(gs.x - pp.x, gs.y - pp.y) < SNAP_PX) return { x: gx, y: gy, kind: 'grid' };
    }
    return { x: p.x, y: p.y, kind: 'free' };
  }

  /**
   * Выравнивание по другим точкам эскиза — порт solidcraft (findAlign).
   * @param {{x:number,y:number}} p положение курсора
   * @param {Set<number>} exclude точки, которые едут вместе с переносом
   * @returns {{x:number,y:number,guides:Array}|null}
   */
  function alignPoint(p, exclude) {
    // цели — только узлы КОНТУРА (meta.loop): отверстия и пазы — операции,
    // их центры не участвуют в выравнивании (иначе курсор утягивало бы на
    // уровень отверстия)
    const contourEnts = sk.entities.filter(e => e.meta && e.meta.loop != null);
    if (!contourEnts.length) return null;
    const model = snapModel(sk, contourEnts, exclude);
    if (!model.points.length) return null;
    const al = findAlign(model, [{ id: 'cursor', pos: [p.x, p.y] }], exclude, mmPerPixel());
    if (!al) return null;
    return { x: al.at[0], y: al.at[1], guides: al.guides || [] };
  }

  function usePoint(s, { merge = true } = {}) {
    if (merge && s.id != null) return s.id;
    return M.addPoint(sk, s.x, s.y);
  }

  /**
   * Расчёт скетча. `opts` — параметры перетаскивания узла (stay/holdRadius/drag),
   * см. solveDrag. Обычный вызов solveNow() — расчёт только по ограничениям.
   */
  function solveNow(extra = [], opts = {}) {
    // silent — не сообщать о конфликте (живые предпросмотры: там конфликт —
    // норма, тост сыпался бы на каждый pointermove)
    /* keepDimTargets — размеры ведут себя как прежде: их ограничение входит
       в расчёт, заданное значение сохраняется (правка САМОГО размера).
       По умолчанию размеры ПЕРЕСТРАИВАЮТСЯ под изменения: ограничение размера
       снимается на время расчёта, иначе ведущий размер «упирается» и правка
       геометрии молча ничего не делает (AutoCAD DIMASSOC=2, solidcraft:
       ассоциативный размер следует за геометрией). */
    const { silent, keepDimTargets, ...sopt } = opts;
    // выражения констант и именованных размеров — перед расчётом
    const ex = resolveExpressions(sk, systemConsts());
    exprState = ex;
    if (!ex.ok) {
      toast('Выражения: ' + ex.errors[0]);
      return { ok: false, residual: NaN, conflicts: [], sketch: sk, iterations: 0, dof: 0 };
    }
    let r;
    try {
      r = solve(sk, { extra, exclude: keepDimTargets ? null : dimConstraintIds(sk), ...sopt });
    } catch (e) {
      // неразрешимые/битые ограничения — не роняем редактор
      toast('Расчёт не выполнен: ' + (e && e.message ? e.message : e));
      return { ok: false, residual: NaN, conflicts: [], sketch: sk, iterations: 0, dof: 0 };
    }
    if (r.ok && Math.abs(r.residual) < 1e-4) sk = Object.assign(sk, r.sketch);
    else if (!silent && !state.drag) {
      /* Угол сложился (solidcraft §4.18): скругления больше нет — расчёт
         отклонён, геометрия осталась прежней. Это не конфликт размеров,
         а отказ: сообщаем отдельно. */
      if (r.folded && r.folded.length) {
        toast('Угол сложился — изменение отменено: ' + conflictNames(r.folded), 'err');
      } else {
        // конфликт ограничений больше не «молчит» (во время перетаскивания
        // сообщаем один раз — по отпусканию кнопки)
        toast('Конфликт ограничений: ' + conflictNames(r.conflicts), 'err');
      }
    }
    /* Размеры перестраиваются под изменившуюся геометрию: значение, подпись
       и положение размерной линии — по факту. При правке самого размера
       (keepDimTargets) заданные значения не трогаем. */
    rebuildDims(sk, { follow: !keepDimTargets });
    lastSolve = r;
    return r;
  }

  /**
   * Названия конфликтующих ограничений — «Касание (c3)», а не «c3»:
   * ограничение без id вообще не подсвечивалось и не называлось.
   */
  function conflictNames(ids) {
    return conflictTitles(sk, ids);
  }

  /** Снимок позиций всех точек скетча — опора «остаться на месте». */
  function snapPoints() {
    const out = {};
    for (const p of sk.points) out[p.id] = { x: p.x, y: p.y };
    return out;
  }

  /**
   * ОКРУЖНОСТИ, у которых перетаскивается узел: их радиус не меняется
   * (solidcraft, `Hold.radii`).
   *
   * ДУГИ здесь нет: у дуги собственного радиуса нет (solidcraft:
   * CurveKind::Arc { c, a, b }, r = |c − a|). Замораживать его значило бы
   * запретить концу дуги дойти до курсора — дуга «упиралась» и правка
   * откатывалась. Теперь конец тянется за курсор, а дуга деформируется так,
   * чтобы оба конца остались на одной окружности (solidcraft: остаток
   * |c − b| − |c − a| = 0).
   */
  function holdRadiusFor(ids) {
    const out = new Set();
    if (!ids || !ids.size) return out;
    for (const e of sk.entities) {
      if (e.type !== 'circle') continue;
      if ([e.c].some(id => id != null && ids.has(id))) out.add(e.id);
    }
    return out;
  }

  /**
   * Перетаскивание узла — решение в два прохода (FluidCAD,
   * `lib/sketch-solver/solve.ts`: мягкая тяга → повторный расчёт без мягких целей):
   *  1) схваченная точка мягко тянется к курсору, остальные точки скетча —
   *     «остаются на месте» (минимум движения — как в CAD);
   *  2) без мягкой цели: ограничения выполняются точно, схваченная точка
   *     остаётся там, куда её допускает многообразие ограничений.
   */
  /**
   * Куда тянуть схваченную точку, если жёсткая закрепка невыполнима (её не
   * пускает ограничение). Проекция курсора на направление, разрешённое
   * ограничением: «горизонтально» — движение по X, «вертикально» — по Y,
   * угол с обоими — точка неподвижна (цель = вершина).
   *
   * @param {{id:number,x:number,y:number}} pt схваченная точка (курсор)
   * @returns {{x:number,y:number}} цель мягкой тяги
   */
  function dragFallbackTarget(pt) {
    const H = [], V = [];
    for (const c of sk.constraints || []) {
      if (c.type !== 'horizontal' && c.type !== 'vertical') continue;
      for (const ref of c.refs || []) {
        const eid = M.refEntityId(ref);
        if (eid == null) continue;
        const e = M.entityOf(sk, eid);
        if (!e || e.type !== 'line') continue;
        if (e.p1 !== pt.id && e.p2 !== pt.id) continue;
        (c.type === 'horizontal' ? H : V).push(e);
      }
    }
    const lineY = (e) => {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      return a && b ? (a.y + b.y) / 2 : pt.y;
    };
    const lineX = (e) => {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      return a && b ? (a.x + b.x) / 2 : pt.x;
    };
    if (H.length && V.length) return { x: lineX(V[0]), y: lineY(H[0]) };  // угол
    if (H.length) return { x: pt.x, y: lineY(H[0]) };                     // по X
    if (V.length) return { x: lineX(V[0]), y: pt.y };                     // по Y
    return { x: pt.x, y: pt.y };
  }

  function solveDrag(targets, reference) {
    const dragged = new Set(targets.map(t => t.id));
    const stay = {};
    for (const p of sk.points) {
      if (dragged.has(p.id)) continue;
      if (p.fixed) continue;
      const o = (state.drag && state.drag.stay0 && state.drag.stay0[p.id]) || p;
      stay[p.id] = { x: o.x, y: o.y };
    }
    const holdRadius = holdRadiusFor(dragged);
    /* Схваченная точка ЗАКРЕПЛЕНА на курсоре (solidcraft: dragged point is
       pinned — crates/engine/src/cmd/sketch_drag.rs, Path::Slide). Мягкая
       «тяга» (drag) остаётся как добивающий член, но жёсткая закрепка
       требует от решателя изменить геометрию так, чтобы точка реально
       оказалась под курсором. */
    const fixed = {};
    for (const t of targets) if (t && t.id != null) fixed[t.id] = { x: t.x, y: t.y };
    /* Склейка совпавших по значению точек (FluidCAD §4.14) — в ОБОИХ проходах:
       кластер едет как одно; во втором проходе без строк склейки «остаться на
       месте» разорвал бы кластер, и шов вернулся бы. */
    /* Опора на позиции ДО переноса (reference): смысл касания сравнивается с
       началом жеста, а не с результатом первого прохода (solidcraft
       `solve_sensed`: «Positions are compared with reference (an interactive
       move's start)»). Иначе второй проход «забыл» бы, что угол был другим. */
    const r1 = solveNow([], { stay, drag: targets, fixed, holdRadius, glue: true, reference });
    if (r1 && r1.ok) return solveNow([], { stay, fixed, holdRadius, glue: true, reference });
    /* Жёсткая закрепка схваченной точки невыполнима — мешает ограничение.
       solidcraft (crates/engine/src/cmd/sketch_drag.rs): «a point or line whose
       exact pin fails instead minimizes cursor distance in the design's
       remaining freedom» — ограничение выигрывает, точка едет по нему к
       курсору. Снимаем закрепку и оставляем мягкую тягу. */
    const soft = solveNow([], {
      stay,
      drag: targets.map(t => ({ id: t.id, ...dragFallbackTarget(t) })),
      holdRadius, glue: true, reference
    });
    if (soft && soft.ok) return soft;
    return r1;
  }

  function pickEntity(p) {
    const pp = project(p);
    let best = null, bd = PICK_PX;
    for (const e of sk.entities) {
      if (!isSolid(e)) continue; // пунктир (чужая сторона) не выбирается
      let pts = [];
      if (e.type === 'line') {
        const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
        pts = [a, b];
      } else if (e.type === 'circle' || e.type === 'arc') {
        const c = M.pointOf(sk, e.c), r = e.r || 0;
        if (e.type === 'circle' && e.meta && e.meta.kind === 'end') {
          /* ТОРЦЕВОЕ СВЕРЛЕНИЕ рисуется ПРЯМОУГОЛЬНИКОМ следа сверла
             (drawEndHole / endHoleRect) — кликается оно по тому же контуру,
             а не по окружности: клик по следу сверла попадал в отверстие,
             а клик по остальному прямоугольнику — нет. */
          const rect = endHoleRect({ x: c.x, y: c.y }, e.meta.dir || { x: 1, y: 0 }, e.meta.depth || 0, r);
          pts = rect.corners.concat([rect.corners[0]]);
        } else {
          const a1 = e.type === 'circle' ? 0 : M.arcAngles(sk, e).a1;
          const a2 = e.type === 'circle' ? 2 * Math.PI : M.arcAngles(sk, e).a2;
          for (let i = 0; i <= 24; i++) {
            const a = a1 + (a2 - a1) * (i / 24);
            pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
          }
        }
      } else if (e.type === 'ellipse') pts = ellipsePts(sk, e);
      else if (e.type === 'xline') {
        const bb = M.sketchBounds(sk);
        const pad = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, 100) * 2 + 1000;
        pts = xLinePoints(sk, e, { x0: bb.x0 - pad, y0: bb.y0 - pad, x1: bb.x1 + pad, y1: bb.y1 + pad });
      }
      else if (e.type === 'spline') pts = catmull(e.pts.map(id => M.pointOf(sk, id)), e.closed);
      for (let i = 1; i < pts.length; i++) {
        const a = project(pts[i - 1]), b = project(pts[i]);
        const d = segDist(pp, a, b);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    if (!L2) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }

  function entityPts(e) {
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    }
    if (e.type === 'arc' || e.type === 'circle') {
      const c = M.pointOf(sk, e.c), r = e.r || 0;
      const a1 = e.type === 'circle' ? 0 : M.arcAngles(sk, e).a1;
      const a2 = e.type === 'circle' ? 2 * Math.PI : M.arcAngles(sk, e).a2;
      const out = [];
      for (let i = 0; i <= 32; i++) {
        const a = a1 + (a2 - a1) * (i / 32);
        out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
      }
      return out;
    }
    if (e.type === 'ellipse') return ellipsePts(sk, e);
    if (e.type === 'spline') return catmull(e.pts.map(id => M.pointOf(sk, id)), e.closed);
    return [];
  }

  // Замкнутая цепь сплошной геометрии — по ней заливаем лицо панели.
  // Отрезки и дуги соединяем по общим концам (допуск — в мм чертежа).
  function solidChain() {
    const ents = sk.entities.filter(e => isSolid(e) && (e.type === 'line' || e.type === 'arc'));
    if (ents.length < 2) return null;
    const parts = ents.map(e => ({ pts: entityPts(e), used: false }));
    const tol = 0.6;
    const near = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;
    const chain = [];
    let cur = parts[0];
    cur.used = true;
    chain.push(...cur.pts);
    let guard = 0;
    while (guard++ < parts.length + 2) {
      const tail = chain[chain.length - 1];
      if (parts.length && near(tail, chain[0])) break;
      let next = null, rev = false;
      for (const p of parts) {
        if (p.used) continue;
        if (near(p.pts[0], tail)) { next = p; rev = false; break; }
        if (near(p.pts[p.pts.length - 1], tail)) { next = p; rev = true; break; }
      }
      if (!next) break;
      next.used = true;
      const pts = rev ? next.pts.slice().reverse() : next.pts;
      chain.push(...pts.slice(1));
    }
    return chain.length > 2 ? chain : null;
  }

  /**
   * Торцевое отверстие (ось в плоскости пласти) на лицевой проекции — прямоугольник:
   * ширина Ø, длина = глубина сверления от точки входа. Плюс осевая линия сверла.
   */
  function drawEndHole(e) {
    const c = M.pointOf(sk, e.c);
    const rect = endHoleRect({ x: c.x, y: c.y }, e.meta.dir || { x: 1, y: 0 }, e.meta.depth || 0, e.r);
    const sel = state.sel.has(e.id);
    const pts = rect.corners.map(project);
    ctx.setLineDash(sel ? [9, 5] : [5, 3]);
    ctx.strokeStyle = sel ? THEME.select : THEME.end;
    ctx.lineWidth = sel ? 1.6 : 1.2;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();
    // ось сверла — от входа вглубь
    const a = project({ x: rect.c.x, y: rect.c.y });
    const b = project({ x: rect.tip.x, y: rect.tip.y });
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.stroke();
    // опознавательный крест в точке входа
    ctx.setLineDash([]);
    ctx.strokeStyle = sel ? THEME.select : THEME.sub;
    const k = 4;
    ctx.beginPath();
    ctx.moveTo(a.x - k, a.y); ctx.lineTo(a.x + k, a.y);
    ctx.moveTo(a.x, a.y - k); ctx.lineTo(a.x, a.y + k);
    ctx.stroke();
  }

  /** Облицованные кромки: грани панели с кромкой — толстой линией своего цвета. */
  function drawEdges() {
    const geom = edgeGeometry(livePanel());
    if (!geom.length) return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.78;
    ctx.lineCap = 'round';
    for (const g of geom) {
      const pts = elemPoints(g).map(project);
      if (pts.length < 2) continue;
      const isSel = g.elem != null && g.elem === state.selEdge;
      const isHover = g.elem != null && g.elem === state.hoverEdge;
      const em = edgeColorDb ? edgeMaterialByName(edgeColorDb, g.mat, g.matArt) : null;
      if (isSel || isHover) {
        // выбранная строка таблицы / ребро под курсором — поверх, акцентом
        ctx.save();
        ctx.lineWidth = isSel ? 5 : 4.2;
        ctx.strokeStyle = isSel ? THEME.select : THEME.preview;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = (em && em.color) || THEME.edge;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Узловые точки (grips) выделенных элементов — как в CAD:
   * семантические точки (концы, центр) — квадраты, средняя точка и радиальные
   * ручки — кружки. Точка под курсором подсвечивается (FluidCAD: `vertex-picking`).
   */
  /** Слот (линии + дуги) → ломаные для фантома-пунктира. */
  function slotPreviewPolys(g) {
    if (!g) return [];
    const out = [];
    for (const l of g.lines || []) out.push([l.a, l.b]);
    for (const a of g.arcs || []) {
      const pts = [];
      let a1 = Math.atan2(a.a.y - a.c.y, a.a.x - a.c.x);
      let a2 = Math.atan2(a.b.y - a.c.y, a.b.x - a.c.x);
      if (a.dir) { while (a2 <= a1) a2 += Math.PI * 2; }
      else { while (a2 >= a1) a2 -= Math.PI * 2; }
      for (let i = 0; i <= 24; i++) {
        const t = a1 + (a2 - a1) * i / 24;
        pts.push({ x: a.c.x + Math.cos(t) * a.r, y: a.c.y + Math.sin(t) * a.r });
      }
      out.push(pts);
    }
    return out;
  }

  /** Фантом результата операции (БАЗИС «фантом»; solidcraft — зелёное превью). */
  function drawPreviewPolys() {
    const polys = state.previewPolys;
    if (!polys || !polys.length) return;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = THEME.preview;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 1.1;
    for (const poly of polys) {
      ctx.beginPath();
      let started = false;
      for (const pt of poly) {
        const s = project(pt);
        if (!s) continue;
        if (!started) { ctx.moveTo(s.x, s.y); started = true; } else ctx.lineTo(s.x, s.y);
      }
      if (started) ctx.stroke();
    }
    ctx.restore();
  }

  function drawGrips() {
    if (!editable) return;
    const ne = state.nodeEdit;
    const ids = ne ? [...ne.ids] : (state.sel.size ? [...state.sel] : null);
    if (!ids || !ids.length) return;
    const grips = gripsForSelection(sk, ids);
    if (!grips.length) return;
    const hov = state.hoverGrip;
    ctx.save();
    ctx.setLineDash([]);
    for (const g of grips) {
      const s = project({ x: g.x, y: g.y });
      if (!s) continue;
      const on = !!(hov && hov.entityId === g.entityId && hov.key === g.key)
        || !!(ne && ne.sel.has(gripId(g)));
      const col = on ? THEME.preview : THEME.select;
      /* Plotter: узлы — полые, тонкая обводка; заливка только у активной ручки. */
      if (g.kind === 'end' || g.kind === 'center' || g.kind === 'apex') {
        const r = on ? 3.2 : 2.6;
        ctx.fillStyle = THEME.canvas;
        ctx.globalAlpha = on ? 0.95 : 0.75;
        ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = col;
        ctx.lineWidth = on ? 1.4 : 1;
        ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, on ? 3.4 : 2.6, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = on ? 1.4 : 1;
        ctx.stroke();
      }
      /* Подпись радиуса у дуги: ручка середины дуги — это ручка РАДИУСА
         (solidcraft: Path::ArcRadius), и значение видно сразу. Показываем,
         только когда дуга на экране крупная: на мелком масштабе подпись
         налезала бы на подсказку привязки. */
      if (g.kind === 'mid') {
        const ge = M.entityOf(sk, g.entityId);
        if (ge && ge.type === 'arc') {
          const cpt = M.pointOf(sk, ge.c);
          const cs = cpt ? project(cpt) : null;
          const rr = M.arcAngles(sk, ge).r;
          const px = cs ? Math.hypot(s.x - cs.x, s.y - cs.y) : 0;
          if (rr > 0 && px >= 28) {
            /* подпись — с внешней стороны дуги (от центра) */
            const ux = px > 0 ? (s.x - cs.x) / px : 1, uy = px > 0 ? (s.y - cs.y) / px : 0;
            const lx = s.x + ux * 14 - 2, ly = s.y + uy * 14 + 4;
            ctx.font = '400 10px ' + (typeof getComputedStyle === 'function'
              ? getComputedStyle(document.documentElement).getPropertyValue('--rcad-font-ui').trim() : 'sans-serif');
            const txt = 'R' + rr.toFixed(1);
            ctx.setLineDash([]);
            ctx.save();
            ctx.globalAlpha = 0.72;
            ctx.fillStyle = col;
            ctx.fillText(txt, lx, ly);
            ctx.restore();
          }
        }
      }
    }
    ctx.restore();
  }

  /* ---------------- сетка узором ---------------- */

  /* Узор сетки — canvas-pattern: одна маленькая плитка, повторяемая по экрану.
     Прежний вариант рисовал сетку тысячами отрезков (по две проекции на
     линию) — при включённой сетке кадр вставал с 16.5 до 28 мс, и курсор
     «дёргался» (жалоба: «сетка перегружает процессор», «курсор двигается
     рывками»). Узор рисуется за один fillRect.
     Шаг сетки подстраивается: если между линиями меньше 5 px, сетка не
     рисуется (AutoCAD: слишком частая сетка только мешает). */
  const GRID_TILE = 8;              // размер плитки узора, пикселей устройства
  const GRID_MIN_PX = 5;            // минимальное расстояние между линиями, px
  const GRID_MUL = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  let gridPat = null, gridPatKey = '';
  let gridStepShown = 0;            // фактический нарисованный шаг (для подсказки)

  function gridPattern(cellPx) {
    const dpr = devicePixelRatio || 1;
    const key = cellPx.toFixed(3) + '@' + dpr + '@' + THEME.grid;
    if (gridPat && gridPatKey === key) return gridPat;
    const t = document.createElement('canvas');
    t.width = GRID_TILE; t.height = GRID_TILE;
    const c = t.getContext('2d');
    c.strokeStyle = THEME.grid;
    /* толщина плитки подгоняется так, чтобы после масштаба узора линия была
       ровно в один пиксель устройства */
    c.lineWidth = Math.max(0.05, GRID_TILE / (cellPx * dpr));
    c.beginPath();
    // линии на краях плитки: половины соседних плиток срастаются в одну линию
    c.moveTo(0, 0); c.lineTo(0, GRID_TILE);
    c.moveTo(0, 0); c.lineTo(GRID_TILE, 0);
    c.stroke();
    const pat = ctx.createPattern(t, 'repeat');
    if (pat && pat.setTransform) {
      /* период узора = ровно шаг сетки в пикселях экрана (иначе линии
         «уезжают» от мировой сетки) */
      const k = cellPx / GRID_TILE;
      pat.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
    }
    gridPat = pat; gridPatKey = key;
    return pat;
  }

  function drawGrid() {
    const g0 = state.gridStep;
    const mmPx = mmPerPixel();
    if (!(mmPx > 0)) return;
    /* Адаптивный шаг (AutoCAD: сетка остаётся видимой при любом зуме):
       базовый шаг тоньше GRID_MIN_PX — рисуем кратный (10→20→50→100→200…). */
    let g = g0, cellPx = g / mmPx;
    for (const m of GRID_MUL) {
      g = g0 * m;
      cellPx = g / mmPx;
      if (cellPx >= GRID_MIN_PX) break;
    }
    if (cellPx < GRID_MIN_PX) return;         // совсем мелко — не рисуем
    gridStepShown = g;
    const pat = gridPattern(cellPx);
    if (!pat) return;
    const o = project({ x: 0, y: 0 });        // мировой ноль на экране
    const ox = ((o.x % cellPx) + cellPx) % cellPx;
    const oy = ((o.y % cellPx) + cellPx) % cellPx;
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = pat;
    ctx.translate(ox, oy);
    /* Сетка — по всему холсту: проекция 2D-слоя идёт по всему холсту
       (зона чертежа — только зона взаимодействия). */
    ctx.fillRect(-ox, -oy, rw, rh);
    ctx.restore();
  }

  /**
   * Стиль отрисовки сущности. Решение вынесено из цикла отрисовки, чтобы
   * правило стороны можно было проверить снаружи (mode.entityStyle) — и
   * чтобы «бледный пунктир» был описан в одном месте.
   *
   * ЧУЖАЯ СТОРОНА (итерация A): alpha 0.32, мелкий пунктир [2;3], линия 1 px.
   *
   * @param {object} e сущность скетча
   * @param {object} [opts] picked/hovered/selected — состояние взаимодействия
   * @returns {{width:number, dash:number[], color:string, alpha:number}}
   */
  function styleOf(e, opts) {
    const o = opts || {};
    const solid = isSolid(e);
    const center = !!(e && e.meta && e.meta.centerline);
    let dash, color, alpha;
    if (o.picked) { dash = [7, 5]; color = THEME.preview; alpha = 1; }
    else if (o.selected) { dash = [9, 5]; color = THEME.select; alpha = 1; }
    else if (center) { dash = [11, 4, 2, 4]; color = solid ? colorOfEntity(e) : THEME.sub; alpha = solid ? 0.86 : 0.30; }
    else if (solid) { dash = []; color = colorOfEntity(e); alpha = 1; }
    else { dash = [2, 3]; color = THEME.sub; alpha = 0.30; }
    if (o.hovered) { color = THEME.preview; alpha = 1; }
    /* Plotter: толщина одна; иерархия — тоном и штрихом, не весом линии. */
    const width = o.hovered || o.selected || o.picked ? 1.6 : (solid ? 1.35 : 0.9);
    return { width, dash, color, alpha };
  }

  function draw() {
    /* Фон ПРОЗРАЧНЫЙ: под 2D-слоем видна 3D-деталь (режим поворота
       проекции). Непрозрачный лист здесь был бы «ширмой» поверх детали. */
    ctx.clearRect(0, 0, rw, rh);
    // сетка (БАЗИС: ЛСК — линия сетки координат) — УЗОРОМ, а не тысячами отрезков
    if (state.showGrid && state.gridStep > 0) drawGrid();
    // первый контур булевой операции (индекс в loopsOf) — подсветка пунктиром
    const pickIds = new Set();
    if (state.pick != null) {
      const L = loopsOf(sk)[state.pick];
      if (L) for (const e of L.entities) pickIds.add(e.id);
    }
    /* Лицо панели «бумагой» НЕ заливаем: в режиме поворота проекции под
       чертежом видна сама 3D-деталь — заливка её бы закрыла. */
    ctx.lineWidth = 2;
    const order = [...sk.entities].sort((a, b) => Number(isSolid(a)) - Number(isSolid(b)));
    /* ЕДИНИЦЫ ВЫДЕЛЕНИЯ (итерация 44): считаются ОДИН раз на кадр — иначе
       10 500 сущностей × 63 мс на кадр. Кэш сбрасывается в начале кадра. */
    unitsCache().invalidate();
    const selUnits = unitsCache().get();
    // Кромка — под контуром: тонкая чернильная линия контура остаётся видимой,
    // а цвет кромки читается как узкий пояс снаружи.
    if (state.showEdges) drawEdges();
    for (const e of order) {
      // торцевое отверстие — проекция сверла на грань: прямоугольник Ø × глубина
      if (e.meta && e.meta.role === 'hole' && e.meta.kind === 'end' && e.type === 'circle') {
        drawEndHole(e);
        continue;
      }
      const pts = entityPts(e).map(project);
      if (!pts.length && e.type !== 'xline') continue;
      // вспомогательная бесконечная прямая — тонким пунктиром (БАЗИС: тип линии «Вспомогательная»)
      if (e.type === 'xline') {
        const bb = M.sketchBounds(sk);
        const pad = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, 100) * 2 + 1000;
        const wbox = { x0: bb.x0 - pad, y0: bb.y0 - pad, x1: bb.x1 + pad, y1: bb.y1 + pad };
        const lp = xLinePoints(sk, e, wbox).map(project);
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 0.9;
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = isSelected(e, selUnits) ? THEME.select : THEME.aux;
        ctx.beginPath();
        ctx.moveTo(lp[0].x, lp[0].y);
        ctx.lineTo(lp[1].x, lp[1].y);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);
        continue;
      }
      // первый контур булевой операции подсвечиваем — видно, что выбрано
      const picked = pickIds.has(e.id);
      // в режиме обрезки подсвечиваем элемент под курсором — видно, что останется
      const hovered = state.hoverTrim != null && state.hoverTrim === e.id;
      /* ЧУЖАЯ СТОРОНА (итерация A): стиль решает styleOf() — бледный пунктир. */
      const st = styleOf(e, { picked, hovered, selected: isSelected(e, selUnits) });
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.setLineDash(st.dash);
      ctx.strokeStyle = st.color;
      if (st.alpha !== 1) ctx.globalAlpha = st.alpha;
      ctx.stroke();
      if (st.alpha !== 1) ctx.globalAlpha = 1;
      if (e.type === 'arc' || e.type === 'circle') {
        const c = project(M.pointOf(sk, e.c));
        const pr = e.type === 'circle' && e.r
          ? Math.hypot(project({ x: M.pointOf(sk, e.c).x + e.r, y: M.pointOf(sk, e.c).y }).x - c.x,
            project({ x: M.pointOf(sk, e.c).x + e.r, y: M.pointOf(sk, e.c).y }).y - c.y)
          : 0;
        ctx.setLineDash([]);
        // На мелком масштабе центр не рисуем: крест шире самого отверстия
        // и превращает чертёж в частокол плюсов.
        if (pr >= 3 || e.type === 'arc') {
          ctx.strokeStyle = isSelected(e, selUnits) ? THEME.select : THEME.sub;
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 0.9;
          const k = e.meta && e.meta.role === 'hole' ? 4 : 2.2;
          ctx.beginPath();
          ctx.moveTo(c.x - k, c.y); ctx.lineTo(c.x + k, c.y);
          ctx.moveTo(c.x, c.y - k); ctx.lineTo(c.x, c.y + k);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    // точки показываем только у видимых (редактируемых) сущностей; свободные — всегда
    const owned = new Set(), solidIds = new Set(), opIds = new Set();
    for (const e of sk.entities) for (const id of M.entityPoints(e)) owned.add(id);
    for (const e of sk.entities) if (isSolid(e)) for (const id of M.entityPoints(e)) solidIds.add(id);
    // у операций (отверстия/пазы) центр помечен опознавательным крестом — точка не нужна
    for (const e of sk.entities) if (e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut')) {
      for (const id of M.entityPoints(e)) opIds.add(id);
    }
    for (const p of (editable ? sk.points : [])) {
      if (opIds.has(p.id)) continue;
      if (owned.has(p.id) && !solidIds.has(p.id)) continue;
      const s = project(p);
      ctx.setLineDash([]);
      ctx.globalAlpha = p.fixed ? 0.9 : 0.42;
      ctx.fillStyle = p.fixed ? THEME.fixed : THEME.node;
      ctx.beginPath();
      ctx.arc(s.x, s.y, p.fixed ? 2 : 1.35, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // узловые точки (grips) выделенных элементов — их можно брать и тянуть
    drawGrips();
    drawPreviewPolys();   // фантом операции (смещение, сопряжение)
    if (state.preview && state.preview.length > 1 && state.preview[0] && state.preview[state.preview.length - 1]) {
      const pts = state.preview.map(project);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = THEME.preview;
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // предпросмотр фигуры: окружность / эллипс / дуга — пунктиром
    if (state.previewShape) {
      const ps = state.previewShape;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = THEME.preview;
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      if (ps.kind === 'circle' || ps.kind === 'ellipse') {
        const c = project(ps.c);
        const r = ps.kind === 'circle'
          ? Math.hypot(project({ x: ps.c.x + ps.r, y: ps.c.y }).x - c.x, project({ x: ps.c.x + ps.r, y: ps.c.y }).y - c.y)
          : Math.hypot(project({ x: ps.c.x + ps.rx, y: ps.c.y }).x - c.x, project({ x: ps.c.x + ps.rx, y: ps.c.y }).y - c.y);
        ctx.ellipse(c.x, c.y, Math.max(0.5, r), Math.max(0.5, ps.kind === 'circle' ? r : r * (ps.ry / ps.rx)), 0, 0, Math.PI * 2);
      } else if (ps.kind === 'arc') {
        const c = project(ps.c);
        const r = Math.hypot(project({ x: ps.c.x + ps.r, y: ps.c.y }).x - c.x, project({ x: ps.c.x + ps.r, y: ps.c.y }).y - c.y);
        const a0 = Math.atan2(ps.a1.y - ps.c.y, ps.a1.x - ps.c.x);
        let a1 = Math.atan2(ps.a2.y - ps.c.y, ps.a2.x - ps.c.x);
        if (ps.ccw) { while (a1 <= a0) a1 += Math.PI * 2; }
        else { while (a1 >= a0) a1 -= Math.PI * 2; }
        ctx.arc(c.x, c.y, Math.max(0.5, r), -a0, -a1, !ps.ccw);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    drawSketchOverlays(ctx, {
      sk, project, state, theme: THEME,
      conflicts: lastSolve ? lastSolve.conflicts : [],
      toolTitle: toolTitle(state.tool),
      snapLabel: state.snap ? (SNAP_LABEL[state.snap.kind] || '') : '',
      snapBase, polarLabel: polarAngleLabel, pointOf: M.pointOf,
      tangentCircle: FAM.circleTangentThree,
    });
    if (!lastSolve) lastSolve = solveNow();
    const r = lastSolve;
    const dof = r.dof != null ? r.dof : '—';
    /* карточка «Sketch Options»: варианты семейства, тип линии, полоса свободы */
    optCard.update({
      toolTitle: toolTitle(state.tool),
      variants: (variantsForTool(state.tool) || []).map(v => ({ id: v.id, title: v.title })),
      variant: state.variant,
      lineType: state.lineType,
      dof: r.dof,
      maxDof: Math.max(1, sk.points.length * 2)
    });
    status.innerHTML =
      '<b>DOF</b> ' + dof +
      (r.ok ? '' : ' <span class="rcad-warn">конфликт: ' + escapeHtml(conflictNames(r.conflicts)) + '</span>') +
      ' <b>·</b> ' + escapeHtml(SIDE_NAME[face] || face) +
      ' <b>·</b> ' + escapeHtml(toolTitle(state.tool)) +
      (state.keys.has('F9') ? ' <b>·</b> <span class="rcad-warn">привязки отключены (F9)</span>' : '');
  }

  /* Названия инструментов — из единого реестра (commands.js: titleOf);
     здесь только то, чего в реестре нет (устаревшие/служебные id). */
  const TOOL_TITLE_EXTRA = { convert: 'Convert' };
  const toolTitle = id => titleOf(id) || TOOL_TITLE_EXTRA[id] || id || '—';

  // инструменты, работающие по РЁБРАМ: им нужен посегментный выбор (Ctrl+Shift).
  // «Смещение» (offset) сюда НЕ входит: оно выбирает КОНТУР целиком
  // (ui.js:2716-2735, loopsOf → индекс контура), а не рёбра.
  const EDGE_TOOLS = new Set(['join', 'trim', 'extend', 'fillet']);

  /* =====================================================================
     КОМАНДА: пошаговый диалог инструмента + панель параметров.
     Аналог «Панели параметров» БАЗИС-Мебельщика (Drawings.pdf, гл. 9.2):
     при вызове команды появляются поля параметров и подсказка, что делать
     дальше; кнопки «Закончить» / «Отмена» / отмена шага.
     ===================================================================== */
  const cmd = {
    tool: null,        // id активного инструмента
    step: 0,           // текущий шаг (0-based)
    steps: 1,          // всего шагов
    /** Начать команду: показать инструмент и первый шаг. */
    begin(tool, step = 0) {
      this.tool = tool;
      this.step = step;
      this.steps = toolSteps(tool);
      cmdBar.setTool(toolName(tool));
      cmdBar.setPrompt(toolStep(tool, step));
      cmdBar.setActions({ undo: step > 0, finish: false, cancel: true });
      // блок у курсора: подсказка шага и поля параметров (AutoCAD «динамический ввод»)
      cmdBar.setParams(null);
      cmdBar.showDyn(true);
      return this;
    },
    /** Перейти на шаг (или сменить подсказку). */
    set(step, prompt) {
      if (step != null) this.step = step;
      cmdBar.setPrompt(prompt != null ? prompt : toolStep(this.tool, this.step));
      cmdBar.setActions({ undo: this.step > 0, finish: false, cancel: true });
      return this;
    },
    /** Поле параметра (R, D, L, Fi, Dx, Dy …). */
    param(p) { cmdBar.setParam(p); return this; },
    /** Несколько полей параметров сразу (БАЗИС: «появляются элементы управления» —
     *  например, «Смещение»: Dl + Направление + Соединения). */
    setParams(list) { cmdBar.setParams(list); return this; },
    /** Живое значение параметра (предпросмотр). */
    paramValue(v, key) { cmdBar.setParamValue(v, key); return this; },
    /** Текущее значение поля параметра. */
    paramValueOf(key) { return cmdBar.paramValueOf(key); },
    /** Ввести символ в поле параметра (цифровой ввод с холста → параметр). */
    insertParam(ch, key) { return cmdBar.insertParam(ch, key); },
    /** Варианты построения команды (список в панели). */
    setVariants(list, current, onChange) { cmdBar.setVariants(list, current, onChange); return this; },
    /** Выполнить команду по имени (командная строка). */
    run(text) { runCommand(text); return this; },
    /** Завершить команду — панель очищается. */
    end(msg) {
      this.tool = null;
      this.step = 0;
      cmdBar.setTool(null);
      cmdBar.setPrompt('');
      cmdBar.setParam(null);
      cmdBar.showDyn(false);
      cmdBar.setActions({});
      if (msg) cmdBar.setMessage(msg, 'ok');
      return this;
    }
  };

  /**
   * Командная строка: выполнить команду по имени или имени варианта
   * («arc», «arc3pt», «l», «rec»). Неизвестное имя — сообщение.
   */
  function runCommand(text) {
    const m = findCommand(text);
    if (!m) { fail('Команда не найдена: ' + text); return; }
    const t = m.cmd.tool;
    setTool(t, m.variant ? m.variant.id : null);
    /* Сообщение собираем С ТЕКСТОМ ПОДСКАЗКИ: setTool() уже показал подсказку
       в канале сообщений, но тут же тот же канал перезаписывается — без хвоста
       подсказка пропала бы ещё до отрисовки (итерация 44, фикс-раунд 1). */
    const hint = EDGE_TOOLS.has(t) ? edgesHintText() : '';
    cmdBar.setMessage('Команда: ' + (m.variant ? m.variant.id : m.cmd.id)
      + (hint ? ' — ' + hint : ''), 'ok');
  }

  /* Замыкание для сессий команд (ui/sessions.js): коммиты и парсеры построений. */
  function sketchSessionCtx() {
    return {
      get sk() { return sk; },     // живой скетч (заменяется при применении правок)
      state, cmd, fail, toast,
      withDimRebind,
      afterEdit() { clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel(); },
      commitLine, commitRect, commitRectC, commitRect3, commitRectRounded,
      commitCircle, commitCircle2, commitCircle3, finishChain,
      parseRadius, parseWH, FAM, circumcircle3,
      applyChamferBetween, applyConnect, applyOffset, loopsOf,
      selIds: () => [...state.sel]
    };
  }

  /** Откат перетаскивания: точки — на исходные места (в историю не пишется). */
  function restoreDrag() {
    const d = state.drag;
    if (!d || d.box) return;
    if (d.gripTarget && d.gripTarget.mode === 'radius') {
      if (d.radius0 != null) {
        const e = M.entityOf(sk, d.gripTarget.entityId);
        if (e) e.r = d.radius0;
      }
      solveNow();
      return;
    }
    /* Ручка вершины дуги: откатываем и ЦЕНТР/радиус/направление — иначе
       вершина вернётся на место, а дуга останется пересчитанной. */
    if (d.gripTarget && d.gripTarget.mode === 'arcApex' && d.arc0) {
      const e = M.entityOf(sk, d.gripTarget.entityId);
      const c = e ? M.pointOf(sk, e.c) : null;
      if (e && c) { c.x = d.arc0.cx; c.y = d.arc0.cy; e.r = d.arc0.r; e.dir = d.arc0.dir; }
    }
    if (!d.orig || !d.orig.length) return;
    const ids = d.point != null ? [d.point] : d.ids;
    ids.forEach((pid, k) => {
      const p = M.pointOf(sk, pid);
      const o = d.orig[k];
      if (p && o) { p.x = o.x; p.y = o.y; }
    });
    solveNow();
  }

  /** Отменить текущий шаг команды (вернуться на шаг назад / сбросить ввод). */
  function cancelStep() {
    /* Сессия команды: Esc — шаг назад (Rhino «Undo» в сессии); на первом
       шаге back() = false — сработает легаси-очистка/отмена команды. */
    if (state.session && state.session.back()) { draw(); return; }
    state.previewPolys = null;   // фантом операции — отменяем вместе с шагом
    if (state.tmp.length) { state.tmp = []; state.preview = null; }
    if (state.pick != null) state.pick = null;
    if (state.rubber) state.rubber = null;
    restoreDrag();
    // живой предпросмотр перемещения/поворота — назад к состоянию до жеста
    if (state.moveState && state.moveState.phase === 1) revertMove();
    // modify-операция — сброс шага (фантом снимается)
    if (state.mod && state.mod.phase > 0) { state.mod = newModState(); state.modGhost = null; }
    state.drag = null;
    state.snapExclude = null;
    state.selBox = null;
    if (cmd.tool) {
      cmd.step = 0;
      cmd.set(0);
      cmd.param(null);
      draw();
    }
  }

  /** Закончить команду (построение завершено) — вернуться к выбору. */
  function finishCommand() {
    if (state.session && state.session.enter()) { draw(); return; }
    if (state.tmp.length) { state.tmp = []; state.preview = null; }
    state.pick = null;
    state.rubber = null;
    if (state.tool === 'polyline' || state.tool === 'spline') finishChain();
    setTool('select');
    draw();
  }

  /** Отменить команду целиком. */
  function cancelCommand() {
    if (state.session) { state.session.cancel(); state.session = null; }
    state.previewPolys = null;   // фантом операции
    state.offset = null;
    state.tmp = [];
    state.preview = null;
    state.pick = null;
    state.rubber = null;
    restoreDrag();
    if (state.moveState && state.moveState.phase === 1) revertMove();
    state.drag = null;
    state.snapExclude = null;
    state.selBox = null;
    cmd.param(null);
    setTool('select');
    draw();
  }


  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, ch =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  }

  /** Позиция курсора в пикселях холста (то же пространство, что у project()). */
  function screenPos(ev) {
    const r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function localOf(ev) {
    const r = cv.getBoundingClientRect();
    const px = ev.clientX - r.left, py = ev.clientY - r.top;
    // вне зоны чертежа (консоль параметров, правые панели) — клик не обрабатываем
    if (px < area.x || py < area.y || px > area.x + area.w || py > area.y + area.h) return null;
    const q = unproject(px, py);
    return (q && isFinite(q.x) && isFinite(q.y)) ? q : null;
  }

  function down(ev) {
    /* ЦЕЛЬ (спека §4.4): клик по чертежу детали — цель «Деталь» */
    if (state.target !== 'detail') setTarget('detail');
    // клик по холсту подтверждает открытое инлайн-поле значения
    if (activeEditor && activeEditor.input && activeEditor.input.isConnected) {
      activeEditor.commit();
      return;
    }
    activeEditor = null;
    const raw = localOf(ev);
    try { downInner(ev); } finally { hist.sync(); }
    /* Привязка пересчитывается после клика: базовая точка отслеживания могла
       смениться (только что построенный отрезок), а луч-подсказка полярного
       отслеживания должен переanchориться от новой точки (AutoCAD: вектор
       отслеживания всегда от последней точки). */
    if (raw) {
      /* Пересчёт привязки после клика — только при манипуляции (см. move()):
         в покое визуализация привязок не остаётся висеть после клика. */
      state.snap = isManipulating() ? snapPoint(raw) : null;
    }
    draw();
  }

  function downInner(ev) {
    state.osnapHeld = null;   // новый жест — гистерезис привязки начинается заново
    // панорамирование: средняя или правая кнопка мыши (как в CAD)
    if (ev.button === 1 || ev.button === 2) {
      ev.preventDefault();
      state.pan = { x: ev.clientX, y: ev.clientY, btn: ev.button };
      return;
    }
    if (ev.button !== 0 || !editable) return;
    ev.preventDefault();
    const raw = localOf(ev);
    if (!raw) return;
    const s = snapPoint(raw);
    state.snap = s;
    // блок подсказки и параметров идёт за курсором (AutoCAD «динамический ввод»)
    const sp = screenOf(raw);
    cmdBar.setCursor(sp.x, sp.y);
    // id привязанной точки сохраняем: клик по существующему концу — это ОБЩАЯ
    // точка (как в CAD), иначе углы построенных линий не скругляются
    const p = s.id != null ? { x: s.x, y: s.y, id: s.id } : { x: s.x, y: s.y };
    /* Сессия команды (Ф5б): шаги-объекты (GetObject) — клик по элементу. */
    if (state.session && !state.session.done && state.session.accepts('object')) {
      const oe = pickEntity(raw);
      if (oe) state.session.object(oe);
      draw();
      return;
    }
    /* Сессия команды (Ф5а): активная сессия принимает точки (числовые шаги —
       кликом через fromPoint); легаси-каскад инструмента не вызывается. */
    if (state.session && !state.session.done && state.session.accepts('point')) {
      state.session.point(p);
      draw();
      return;
    }
    if (state.tool === 'assign') {
      assignPick(raw);
      return;
    }
    if (state.tool === 'select') {
      /* РЕЖИМ РЕДАКТИРОВАНИЯ УЗЛОВ (AutoCAD NODE / SolidWorks «изменить эскиз» /
         FluidCAD Split+Trim): рамка выбирает узлы, клик по ребру вставляет вершину,
         Delete удаляет выбранные узлы, перетаскивание двигает их все. */
      if (state.nodeEdit) {
        const ne = state.nodeEdit;
        const ngrip = pickGrip(sk, [...ne.ids], screenPos(ev), project, GRIP_PX);
        if (ngrip) {
          const gid = gripId(ngrip);
          if (ev.ctrlKey) ne.sel.delete(gid);
          else if (ev.shiftKey) ne.sel.add(gid);
          else if (!ne.sel.has(gid)) { ne.sel.clear(); ne.sel.add(gid); }
          const nd = startNodeDrag(ngrip, raw);
          if (nd) { state.drag = nd; state.snapExclude = new Set(nd.ids); }
          draw(); return;
        }
        const ne2 = pickEntity(raw);
        if (ne2 && ne.ids.has(ne2.id)) {
          const r = splitEntityAt(sk, ne2, p);   // клик по ребру — вставить вершину
          if (r) {
            clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
            toast('Вставлена вершина', 'ok');
          } else {
            toast('Вершину здесь вставить нельзя', 'info');
            draw();
          }
          return;
        }
        // пустое место — рамка выбирает УЗЛЫ
        state.drag = { box: true, grips: true, start: raw, shift: ev.shiftKey, ctrl: ev.ctrlKey };
        state.selBox = { x0: raw.x, y0: raw.y, x1: raw.x, y1: raw.y };
        draw(); return;
      }
      /* Узловая точка (grip) выделенного элемента имеет приоритет над телом
         элемента — как в CAD (FluidCAD: «Vertices win outright»). Захват узла
         тянет связанную геометрию: точку скетча двигает решатель. */
      const granularGesture = !!(ev.ctrlKey && ev.shiftKey);
      const grip = granularGesture ? null
        : pickGrip(sk, state.sel, screenPos(ev), project, GRIP_PX);

      const gTarget = grip ? gripTarget(sk, grip) : null;
      /* Ручка «середина» (перенос элемента целиком) уступает переносу ТЕЛА
         ЕДИНИЦЫ: иначе перетаскивание контура или цепочки двигало бы одно
         звено (дальний конец соседнего остался бы на месте). Операции
         (паз/выборка/сверление) исключены — их нельзя перетаскивать.
         Узловые ручки (концы элемента) приоритет сохраняют. */
      const gripUnit = gTarget && gTarget.entityId != null
        ? unitOf(sk, M.entityOf(sk, gTarget.entityId)) : null;
      const bodyYields = !!(gTarget && gTarget.mode === 'body' && gripUnit
        && gripUnit.kind !== 'cut' && gripUnit.kind !== 'hole'
        && unitElements(sk, gripUnit).length > 1);
      if (grip && gTarget && !bodyYields) {
        const orig = gTarget.points.map(pid => {
          const q = M.pointOf(sk, pid);
          return { x: q ? q.x : 0, y: q ? q.y : 0 };
        });
        /* Ручка «середина отрезка» (mode 'body') — перенос элемента ЦЕЛИКОМ:
           оба конца едут на одно смещение, а не в точку курсора (иначе отрезок
           схлопывался в точку). Опора смещения — сама середина. */
        const isBody = gTarget.mode === 'body';
        state.drag = {
          grip, gripTarget: gTarget, start: raw,
          ids: gTarget.mode === 'radius' ? [] : gTarget.points,
          grabIds: (gTarget.mode === 'radius' || isBody) ? [] : gTarget.points.slice(),
          orig,
          // исходная позиция схваченного узла — от неё считается смещение
          grabOrig: isBody
            ? { x: grip.x, y: grip.y }
            : (orig.length ? { x: orig[0].x, y: orig[0].y } : null),
          stay0: snapPoints(),
          radius0: gTarget.mode === 'radius'
            ? ((M.entityOf(sk, gTarget.entityId) || {}).r || null)
            : null,
          /* Ручка вершины дуги: запоминаем центр/радиус/направление — их
             надо вернуть при отмене перетаскивания (Esc). */
          arc0: arcState0(gTarget),
          /* Вершина на хорде — предупреждение один раз за перетаскивание. */
          arcApexWarned: false
        };
        // захваченная точка исключается из привязки — иначе узел «прилипает» к себе
        state.snapExclude = new Set(gTarget.points);
        draw();
        return;
      }
      const e = pickEntity(raw);
      /* ponytail: ВЕРШИНА приоритетнее тела элемента (FluidCAD: «Vertices win
         outright»). Снап отдаёт кандидата «конец» раньше кандидата «вершина»
         (обе точки совпадают, побеждает первый), поэтому вершину ловим и по
         «концу» — иначе клик по вершине контура тянул ВЕСЬ ОТРЕЗОК. */
      const pt = (s.kind === 'point' || s.kind === 'endpoint') ? M.pointOf(sk, s.id) : null;
      if (pt) {
        // вершина может принадлежать нескольким элементам — берём владельца
        const owners = sk.entities.filter(en => isSolid(en) && M.entityPoints(en).includes(pt.id));
        /* ВЫДЕЛЕНИЕ ПО ЕДИНИЦЕ (итерация 44): клик по вершине выделяет
           ЕДИНИЦУ владельца точки (контур/операцию/цепочку), а не отдельные
           элементы; Ctrl+Shift — посегментно, один элемент-владелец. */
        const granular = granularGesture;
        const wasGranular = state.selGranular;   // ПРЕЖНИЙ режим — читаем ДО записи
        state.selGranular = granular;
        const unit = owners.length ? unitOf(sk, owners[0]) : null;
        const ownerId = owners.length ? owners[0].id : null;
        if (granular) {
          /* Ctrl+Shift — клик ПЕРЕКЛЮЧАЕТ элемент (множественный выбор). */
          if (wasGranular) toggleElement(sk, state, ownerId);
          else selectElements(sk, state, ownerId != null ? [ownerId] : []);
        } else if (ev.ctrlKey) {
          removeUnitFromSel(sk, unit);
          refreshSelectionInfo(); draw(); return;
        } else if (ev.shiftKey) {
          addUnitToSel(sk, unit);
        } else if (unit) {
          /* Граб вершины УЖЕ ВЫБРАННОГО элемента (посегментное выделение) —
             выделение не трогаем: иначе выбор пропадёт ещё до начала переноса. */
          const keep = wasGranular && ownerId != null && state.sel.has(ownerId);
          if (!keep) selectUnit(sk, state, unit);
        } else {
          state.sel.clear();
        }
        state.drag = {
          point: pt.id, start: raw, orig: [{ x: pt.x, y: pt.y }],
          grabOrig: { x: pt.x, y: pt.y }, stay0: snapPoints()
        };
        // захваченная точка исключается из привязки — иначе узел «прилипает» к себе
        state.snapExclude = new Set([pt.id]);
      } else if (e) {
        /* ВЫДЕЛЕНИЕ ПО ЕДИНИЦЕ (итерация 44): по умолчанию — вся сущность
           (контур детали / операция / нарисованная цепочка); Ctrl+Shift —
           посегментно, только этот элемент. */
        const granular = granularGesture;
        const wasGranular = state.selGranular;   // ПРЕЖНИЙ режим — читаем ДО записи
        const already = !!(state.sel && state.sel.has(e.id));
        state.selGranular = granular;
        const unit = unitOf(sk, e);
        if (granular) {
          /* Ctrl+Shift — клик ПЕРЕКЛЮЧАЕТ элемент (множественный выбор). */
          if (wasGranular) toggleElement(sk, state, e.id);
          else selectElements(sk, state, [e.id]);
        } else if (wasGranular && already) {
          /* Граб УЖЕ ВЫБРАННОГО элемента: выделение не трогаем — иначе оно
             теряется ещё до начала перетаскивания, и выбранные элементы
             нельзя сдвинуть вместе (итерация 49). */
        } else if (ev.ctrlKey) {
          removeUnitFromSel(sk, unit);
          refreshSelectionInfo(); draw(); return;
        } else if (ev.shiftKey) {
          addUnitToSel(sk, unit);
        } else {
          selectUnit(sk, state, unit);
        }
        /* выбранный элемент задаёт активную сущность (мир): новые построения
           попадают в неё — контур детали, вырез или операцию.
           СВОБОДНАЯ геометрия активную сущность не перехватывает: нарисованное
           сечение паза лежит в мире «free», и после его выделения контекстное
           меню операции («Изменить сущность: Паз с профилем») стало бы
           недоступно — активной сущностью стал бы мир «free». */
        const wk = worldKeyOf(e);
        if (wk !== WORLD_FREE || !/^(cut|hole):/.test(state.activeEntity)) setActiveEntity(wk);
        refreshSelectionInfo();
        // отверстия и пазы — операции модели: их нельзя «перетащить» в скетче,
        // они правятся в таблице операций (иначе выделение двигает отверстие
        // в чертеже, но не в модели — выглядит как «случайное» поведение).
        if (e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut')) {
          toast('Отверстие/паз правится в таблице операций', 'info');
          draw();
          return;
        }
        const cp = (pid) => { const q = M.pointOf(sk, pid); return { x: q.x, y: q.y }; };
        /* ТЕЛО ЕДИНИЦЫ (итерация 44): тянем элемент — едет вся единица
           (контур/операция/цепочка целиком), как в CAD. Посегментно
           (Ctrl+Shift) — тянется только этот элемент. */
        const whole = !granular;
        /* ПЕРЕНОС ВЫБРАННЫХ ЭЛЕМЕНТОВ (итерация 49): выделение посегментное
           и схвачен уже выбранный элемент — двигаем ВЫБРАННЫЕ элементы, а не
           всю единицу («после выделения элементов я хочу их переместить
           курсором»). Точки берём у всех выбранных элементов — иначе едет
           только один из них. */
        const moveSel = !granular && wasGranular && already && state.sel.size > 0;
        const ids = moveSel
          ? [...new Set([...state.sel].flatMap(id => {
              const x = M.entityOf(sk, id);
              return x ? M.entityPoints(x) : [];
            }))]
          : (whole
              ? [...new Set(unitElements(sk, unit).flatMap(x => M.entityPoints(x)))]
              : (e.type === 'line' ? [e.p1, e.p2] : [e.c]));
        state.drag = { id: e.id, start: raw, ids, orig: ids.map(cp), stay0: snapPoints() };
      } else {
        // пустое место → рамка выделения (лево→право — «в окне», право→лево — «через»)
        state.drag = {
          box: true, start: raw, shift: ev.shiftKey, ctrl: ev.ctrlKey,
          base: (ev.shiftKey || ev.ctrlKey) ? new Set(state.sel) : null
        };
        state.selBox = { x0: raw.x, y0: raw.y, x1: raw.x, y1: raw.y };
      }
      draw();
      return;
    }
    /* Соединить (JOIN): выбрать элементы → Enter → они сшиваются в контур. */
    if (state.tool === 'join') {
      const J = state.join || (state.join = { ids: [] });
      const e = pickEntity(raw);
      if (!e) { fail('Укажите элементы для соединения'); draw(); return; }
      if (ev.shiftKey) {
        const i = J.ids.indexOf(e.id);
        if (i >= 0) J.ids.splice(i, 1); else J.ids.push(e.id);
      } else {
        J.ids = [e.id];
      }
      state.sel = new Set(J.ids);
      state.selGranular = false;
      cmd.set(1, 'Укажите элементы для соединения (Shift — добавить/снять), Enter — соединить');
      draw(); return;
    }
    /* Разорвать (EXPLODE): клик по ребру контура — контур распадается на
       отдельные элементы. */
    if (state.tool === 'explode') {
      const e = pickEntity(raw);
      if (!e) { fail('Укажите контур для разрыва на отдельные элементы'); draw(); return; }
      const lp = e.meta && e.meta.loop != null ? e.meta.loop : null;
      if (lp == null) { fail('Это не контур — разрывать нечего'); draw(); return; }
      const r = explodeLoop(sk, lp);
      if (!r.ok) { fail(r.error); draw(); return; }
      clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
      toast('Контур разорван на отдельные элементы: ' + r.edges, 'ok');
      return;
    }
    if (state.tool === 'trim') {
      /* БАЗИС §9.2.14: сначала объект, задающий границу, затем — части,
         которые должны остаться. */
      const T = state.trim || (state.trim = { boundary: null, boundaryIds: null, keep: 'under' });
      const e = pickEntity(raw);
      if (!e) { fail('Укажите объект: сначала границу, затем оставляемую часть'); draw(); return; }
      if (!T.boundary) {
        T.boundary = e.id;
        /* КОНТУР — замкнутый объект: клик по ребру контура задаёт границей
           весь контур (а не одно ребро). */
        T.boundaryIds = boundaryIdsOf(e);
        cmd.set(1, 'Укажите части, которые должны остаться');
        toast(T.boundaryIds.length > 1
          ? 'Граница задана — контур, ' + T.boundaryIds.length + ' рёбер'
          : 'Граница задана — укажите часть, которая должна остаться');
        draw(); return;
      }
      if (e.id === T.boundary) { fail('Это граница — укажите обрезаемый объект'); draw(); return; }
      /* Shift — продлить до границы вместо обрезки (Rhino TRIM: Shift
         инвертирует операцию; конец — ближайший к точке клика). */
      if (ev.shiftKey) {
        const end = nearestEnd(e, p);
        const ext = extendEntity(sk, e.id, end, T.boundary)
          || extendEntity(sk, e.id, end ? 0 : 1, T.boundary);
        if (!ext) { fail('Продление невозможно: нет пересечения с границей'); draw(); return; }
        sk = ext;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        toast('Продлено до границы (Shift)', 'ok');
        return;
      }
      const out = trimByBoundary(sk, e.id, T.boundaryIds && T.boundaryIds.length ? T.boundaryIds : T.boundary, p, { keep: T.keep });
      if (!out) { fail('Обрезка невозможна: объект не пересекает границу'); draw(); return; }
      sk = out;
      clearNonDriving();
      solveNow(); hist.sync(); draw(); refreshPanel();
      toast('Обрезано по границе', 'ok');
      return;
    }
    if (state.tool === 'extend') {
      if (!state.tmp.length) {
        const e0 = pickEntity(raw);
        if (!e0) { fail('Укажите элемент, который продлеваем'); draw(); return; }
        state.tmp = [p, e0];
        /* Какой конец тянем — ближайший к точке клика (AutoCAD EXTEND:
           указывается сторона элемента). */
        state.extendEnd = nearestEnd(e0, p);
        cmd.set(1, 'Укажите границу (до неё продлить)');
        draw();
        return;
      }
      const e = pickEntity(raw), first = state.tmp[1];
      if (e && first) {
        const end = state.extendEnd;
        const out = extendEntity(sk, first.id, end, e.id)
          || extendEntity(sk, first.id, end ? 0 : 1, e.id);
        if (out) sk = out; else toast('Продление: нет пересечения');
      }
      state.tmp = [];
      state.extendEnd = 1;
      solveNow();
      draw();
      return;
    }
    if (state.tool === 'split2') {
      /* БАЗИС §9.3.7 «Разбить элемент двумя точками с удалением»: сначала
         указывается элемент, затем две точки; часть между точками удаляется,
         а элемент разбивается на два. */
      const S = state.split2 || (state.split2 = { ent: null, pts: [], phase: 0, arcs: null, preview: null });
      if (!S.ent) {
        const e = pickEntity(raw);
        if (!e || (e.type !== 'line' && e.type !== 'arc' && e.type !== 'circle')) {
          fail('Укажите отрезок, дугу или окружность');
          draw(); return;
        }
        S.ent = e.id; S.pts = []; S.phase = 1;
        cmd.set(1, 'Укажите первую точку разбиения');
        splitParams(null);
        draw(); return;
      }
      const e = M.entityOf(sk, S.ent);
      if (!e) { resetSplit2(); fail('Элемент не найден'); draw(); return; }
      if (S.phase === 3) {
        // окружность: выбираем нужную дугу (курсором; Enter — ближайшая)
        const arc = S.arcs ? S.arcs.list[S.arcs.hot] : null;
        if (!arc) { fail('Укажите дугу окружности'); draw(); return; }
        const nid = circleToArc(sk, e, arc);
        resetSplit2();
        clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
        toast(nid ? 'Окружность заменена дугой' : 'Не удалось заменить окружность дугой', nid ? 'ok' : 'err');
        return;
      }
      const pt = splitCursorPoint(e, raw);
      if (!pt) { fail('Точка разбиения не определена'); draw(); return; }
      commitSplitPoint(pt);
      draw();
      return;
    }
    if (state.tool === 'edge') {
      /* КРОМКА (облицовка): назначение и снятие на ребре контура детали.
         Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и ребру
         этой грани — см. §33. Клик по ребру без кромки — назначить; клик по
         ребру с кромкой — снять. */
      const lp = livePanel();
      const elems = lp.contour.elems;
      const idx = pickEdgeAt(elems, raw, 14);
      if (idx < 0) { toast('Укажите ребро контура для кромки'); draw(); return; }
      // грань, к которой относится ребро
      let cutIndex = -1;
      for (const f of facesOfPanel(lp)) {
        if (f.idx.indexOf(idx) >= 0) { cutIndex = f.cutIndex; break; }
      }
      const has = buttAt(lp, idx, cutIndex);
      const prevButts = (lp.butts || []).map(x => ({ ...x }));
      const prevSrc = (state.buttEid || []).slice();
      if (has) {
        removeButt(lp, idx, cutIndex);
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка снята с ребра', 'ok');
      } else {
        const mat = state.edgeMat || 'Кромка 1×19';
        const nb = assignButt(lp, elems, idx, {
          mat, sign: mat, matArt: mat,
          thick: state.edgeThick || 1, width: state.edgeWidth || 19,
          allow: state.edgeAllow != null ? state.edgeAllow : 1,
          clip: state.edgeClip !== false,
          over: state.edgeOver != null ? state.edgeOver : 0
        }, cutIndex);
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка назначена: ' + (nb ? nb.len + ' мм' : ''), 'ok');
      }
      draw();
      return;
    }
    if (state.tool === 'offset') {
      /* «Эквидистанта» (БАЗИС §12.4): выбираем контур, задаём расстояние (Dl),
         сторону — курсором, строим кликом. Направление: «Свободное» —
         перпендикулярно контуру (БАЗИС/FluidCAD), «По X»/«По Y» — сдвиг вдоль
         координаты (наше расширение; в БАЗИС это «Сдвиг» с полями Dx/Dy). */
      const O = state.offset || (state.offset = { idx: -1, dist: 10, mode: 'free', corners: 'round' });
      if (O.idx < 0) {
        const e = pickEntity(raw);
        const loops = loopsOf(sk);
        const idx = e ? loops.findIndex(l => l.entities.some(x => x.id === e.id)) : -1;
        if (idx < 0) { toast('Смещение: выберите контур'); draw(); return; }
        O.idx = idx;
        setupOffsetParams();
        cmd.set(1, 'Ведите мышь — сторона смещения; клик — построить');
        updateOffsetPreview(raw);
        draw(); return;
      }
      commitOffset();
      return;
    }
    /* --- булевы операции над контурами: клик по первому, клик по второму --- */
    if (state.tool === 'union' || state.tool === 'subtract' || state.tool === 'intersect') {
      const e = pickEntity(raw);
      const loops = loopsOf(sk);
      const idx = e ? loops.findIndex(l => l.entities.some(x => x.id === e.id)) : -1;
      if (idx < 0) { toast('Выберите контур (клик по его линии)'); draw(); return; }
      if (state.pick == null) {
        state.pick = idx;
        toast('Выберите второй контур');
        draw();
        return;
      }
      const a = state.pick, b = idx;
      state.pick = null;
      if (a === b) { toast('Нужны два разных контура'); draw(); return; }
      const op = state.tool === 'union' ? 'union' : state.tool === 'subtract' ? 'difference' : 'intersection';
      const { res, rb } = withDimRebind(() => applyBoolean(sk, a, b, op));
      if (!res.ok) { toast('Операция не удалась: ' + res.error); draw(); return; }
      clearNonDriving();
      solveNow(); draw(); refreshPanel();
      if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
      return;
    }
    /* --- скругление угла: клик по вершине контура --- */
    if (state.tool === 'fillet') {
      /* Сопряжение (БАЗИС §9.2.13): выбираются ДВА элемента — можно указать
         вершину угла (тогда берутся два смежных отрезка контура) или сами
         отрезки; далее задаётся радиус — курсором (предпросмотр дуги) или
         числом в панели параметров. */
      const F = state.fillet || (state.fillet = { ids: [], side: 'in', mode: 'both', which: 'a' });
      if (F.ids.length < 2) {
        const cand = filletCandidates(s, raw);
        if (!cand.length) {
          fail('Укажите отрезок или вершину угла контура');
          draw(); return;
        }
        // вершина угла сразу даёт оба элемента; иначе копим по одному
        if (cand.length === 2) F.ids = cand;
        else F.ids.push(cand[0]);
        if (F.ids.length === 1) {
          cmd.set(1, 'Укажите второй элемент для сопряжения');
        } else {
          setupFilletParams();
          cmd.set(2, 'Задайте радиус (R): ведите мышь или введите значение и Enter');
        }
        draw(); return;
      }
      // радиус курсором (от угла до курсора) — предпросмотр и подтверждение
      const c0 = filletCornerPoint(F.ids);
      const r = c0 ? Math.max(0.5, Math.hypot(p.x - c0.x, p.y - c0.y)) : 0;
      if (r < 0.5) { draw(); return; }
      cmd.paramValue(r.toFixed(2), 'R');
      commitFillet(F.ids, r, filletOpts());
      return;
    }
    /* --- выбор контура целиком (solidcraft: entity list) ---
       Контур детали переносится/копируется/отражается ГРУППОЙ: сначала
       выбираем контур целиком, потом — операция над выборкой. Размеры контура
       переезжают вместе с ним (см. rebuildDims). */
    if (state.tool === 'loop') {
      const e = pickEntity(raw);
      const loops = loopsOf(sk);
      const L = e ? loops.find(l => l.entities.some(x => x.id === e.id)) : null;
      if (!L) { toast('Кликните по ребру контура'); draw(); return; }
      const ids = L.entities.map(x => x.id);
      if (!ev.shiftKey) state.sel = new Set(ids);
      else for (const id of ids) state.sel.add(id);
      state.selGranular = false;
      cmd.set(0, 'Контур выбран: рёбер ' + ids.length + ' — «Перемещение», «Зеркало», «Копия»');
      toast('Контур выбран: ' + ids.length + ' рёбер', 'ok');
      draw(); refreshPanel();
      return;
    }
    /* --- перемещение и поворот (БАЗИС §12.3 «Сдвиг и поворот», §12.2) --- */
    if (state.tool === 'move' || state.tool === 'rotate') {
      /* Поток — как в AutoCAD/БАЗИС: объекты → базовая точка → конечная точка.
         После базовой точки объект ЖИВЫМ ПРЕДПРОСМОТРОМ следует за курсором
         (FluidCAD: pointermove → dragSolve → перестроение геометрии); клик
         фиксирует результат — одна запись истории на весь жест. */
      const MV = state.moveState || (state.moveState = newMoveState());
      if (MV.phase === 0) {
        if (MV.picking) {
          // шаг выбора объектов: берём элемент (остальные — предустановленная выборка)
          const e = pickEntity(raw);
          if (!e) { fail('Укажите объект для перемещения'); draw(); return; }
          if (!ev.shiftKey) state.sel.clear();
          state.sel.add(e.id);
          state.selGranular = false;
          MV.ids = [...state.sel];
          MV.picking = false;
          cmd.set(1, 'Укажите базовую точку');
          draw(); return;
        }
        // базовая точка — дальше объект едет за курсором
        MV.base = p;
        MV.phase = 1;
        MV.pts = captureMovePoints(MV.ids);
        MV.snapshot = JSON.stringify(sk);
        cmd.set(2, state.tool === 'move'
          ? 'Укажите конечную точку (или введите Dx, Dy и Enter)'
          : 'Укажите конечную точку (или введите угол Fi и Enter)');
        setupMoveParam(MV);
        draw(); return;
      }
      // шаг конечной точки — подтверждение
      if (state.tool === 'move') {
        const dx = p.x - MV.base.x, dy = p.y - MV.base.y;
        if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) { fail('Смещение нулевое'); draw(); return; }
        previewMove(MV, dx, dy);
        commitMove(MV, `Перемещено: Dx ${dx.toFixed(1)}, Dy ${dy.toFixed(1)}`);
      } else {
        if (Math.hypot(p.x - MV.base.x, p.y - MV.base.y) < 1e-6) { fail('Нужен угол поворота'); draw(); return; }
        const a = Math.atan2(p.y - MV.base.y, p.x - MV.base.x) * 180 / Math.PI;
        previewRotate(MV, a);
        commitMove(MV, `Поворот: ${a.toFixed(1)}°`);
      }
      return;
    }
    /* --- modify-операции solidcraft (Mod): зеркало / копия / масштаб / массив --- */
    if (MOD_TOOLS.has(state.tool)) {
      modifyClick(ev, p, raw);
      return;
    }
    /* --- вырез: прямоугольник. Внутри детали — внутренний контур (вырез в теле),
           пересекающий край — частичный вырез в торце (выемка в контуре) --- */
    if (state.tool === 'cutout') {
      /* Вырез (БАЗИС): прямоугольный — с размерами в панели параметров,
         либо произвольный контур — последовательностью вершин (Enter — замкнуть). */
      const C = state.cutState || (state.cutState = { pts: [] });
      if (!C.pts.length) {
        C.pts = [p];
        cmd.set(1, 'Задайте размеры выреза (Ш*В) или укажите вершины контура (Enter — замкнуть)');
        cmd.param({ label: 'Ш×В', unit: 'мм', value: '', onEnter: v => {
          const wh = parseWH(v);
          if (!wh) { fail('Нужно два числа: Ш*В (например 100*60)'); return; }
          const a = C.pts[0];
          commitCutout([a, { x: a.x + wh.w, y: a.y + wh.h }]);
        } });
        draw(); return;
      }
      C.pts.push(p);
      cmd.set(C.pts.length, 'Укажите следующую вершину выреза (Enter — замкнуть)');
      draw();
      return;
    }
    /* --- вспомогательные построения (БАЗИС §9.2.4) --- */
    if (state.tool === 'xline') {
      // бесконечная прямая через две точки
      if (!state.tmp.length) { state.tmp = [p]; draw(); return; }
      const a = state.tmp[0];
      state.tmp = [];
      const dx = p.x - a.x, dy = p.y - a.y;
      if (Math.hypot(dx, dy) < 1e-6) { toast('Нужны две разные точки'); draw(); return; }
      if (!addXLine(sk, a, dx, dy)) { toast('Не удалось построить прямую'); draw(); return; }
      // вспомогательная геометрия профиль не трогает — ограничения сохраняются
      solveNow(); draw(); refreshPanel();
      toast('Прямая построена (вспомогательная)');
      return;
    }
    if (state.tool === 'auxParallel' || state.tool === 'auxNormal') {
      // параллельная / нормаль к элементу — через указанную точку
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите элемент'); draw(); return; }
        state.tmp = [e];
        toast(state.tool === 'auxParallel' ? 'Укажите точку для параллельной' : 'Укажите точку для перпендикуляра');
        draw();
        return;
      }
      const e = state.tmp[0];
      state.tmp = [];
      const ids = state.tool === 'auxParallel' ? parallelLines(sk, e, p) : normalLine(sk, e, p);
      if (!ids.length) { toast('Построение невозможно'); draw(); return; }
      solveNow(); draw(); refreshPanel();
      toast(state.tool === 'auxParallel' ? 'Параллельная построена' : 'Перпендикуляр построен');
      return;
    }
    if (state.tool === 'bisector') {
      // биссектриса угла: два элемента → две биссектрисы
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите первый элемент'); draw(); return; }
        state.tmp = [e];
        toast('Выберите второй элемент');
        draw();
        return;
      }
      const e1 = state.tmp[0];
      state.tmp = [];
      const e2 = pickEntity(raw);
      if (!e2 || e2.id === e1.id) { toast('Нужны два разных элемента'); draw(); return; }
      const ids = bisectors(sk, e1, e2);
      if (!ids.length) { toast('Биссектриса не строится (элементы параллельны)'); draw(); return; }
      solveNow(); draw(); refreshPanel();
      toast('Биссектрисы построены');
      return;
    }
    /* --- резиновая нить (БАЗИС §10.1.8): окно → базовая точка → смещение --- */
    if (state.tool === 'rubber') {
      const R = state.rubber || (state.rubber = { phase: 0 });
      if (R.phase === 0) { R.corner = p; R.phase = 1; draw(); return; }
      if (R.phase === 1) {
        R.box = {
          x0: Math.min(R.corner.x, p.x), y0: Math.min(R.corner.y, p.y),
          x1: Math.max(R.corner.x, p.x), y1: Math.max(R.corner.y, p.y)
        };
        R.phase = 2;
        toast('Укажите начальную точку смещения');
        draw();
        return;
      }
      if (R.phase === 2) { R.base = p; R.phase = 3; toast('Укажите конечную точку смещения'); draw(); return; }
      const vec = { x: p.x - R.base.x, y: p.y - R.base.y };
      const ents = sk.entities.filter(e => e.meta && e.meta.loop != null);
      const res = rubberLinear(sk, R.box, vec, ents);
      state.rubber = { phase: 0 };
      state.preview = null;
      if (!res.ok || !res.changed) { toast('Резиновая нить: нечего смещать'); draw(); return; }
      clearNonDriving();
      solveNow(); draw(); refreshPanel();
      toast('Резиновая нить: смещено фрагментов — ' + res.changed);
      return;
    }
    if (state.tool === 'convert') {
      if (!state.sel.size) { const e = pickEntity(raw); if (e) state.sel.add(e.id); }
      for (const id of [...state.sel]) {
        const e = M.entityOf(sk, id);
        if (!e || (e.type !== 'ellipse' && e.type !== 'spline')) continue;
        const poly = e.type === 'ellipse' ? ellipsePts(sk, e) : catmull(e.pts.map(q => M.pointOf(sk, q)), e.closed);
        const prims = fitArcs(poly, e.type === 'ellipse' ? true : !!e.closed, e.type === 'ellipse' ? 0.05 : 0.1);
        const made = [];
        for (const pr of prims) {
          if (pr.type === 'line') { const l = M.addLine(sk, M.addPoint(sk, pr.a.x, pr.a.y), M.addPoint(sk, pr.b.x, pr.b.y)); if (l) made.push(l); }
          else {
            const p1 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a1), pr.c.y + pr.r * Math.sin(pr.a1));
            const p2 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a2), pr.c.y + pr.r * Math.sin(pr.a2));
            const a = M.addArc(sk, M.addPoint(sk, pr.c.x, pr.c.y), p1, p2, pr.r, pr.dir);
            /* Вершина дуги (итерация 46): своя точка-вершина — её можно
               перетащить (инверсия четверти). */
            if (a) {
              const ae = M.entityOf(sk, a);
              if (ae) M.setArcApex(sk, ae, null);
              made.push(a);
            }
          }
        }
        M.removeEntity(sk, id);
      }
      state.sel.clear();
      state.selGranular = false;
      solveNow();
      draw();
      return;
    }
    if (state.tool === 'dim') {
      /* Параметричный размер (БАЗИС гл. 11): тип выбирается в панели параметров,
         значение — управляющее ограничение: изменили размер — двинулась геометрия. */
      const D = state.dimState || (state.dimState = { picks: [] });
      const type = state.dimType || 'linear';
      // режим цепочки: копим точки, Enter — построить
      if (state.dimChainMode && state.dimChainMode !== 'single') {
        const vid = nearestPointId(raw, 6);
        if (vid == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); draw(); return; }
        state.tmp.push(vid);
        cmd.set(state.tmp.length, 'Укажите следующую точку цепочки (Enter — построить)');
        draw(); return;
      }
      if (D.picks.length === 0) {
        if (type === 'radius' || type === 'diameter') {
          const e = pickEntity(raw);
          if (!e || (e.type !== 'circle' && e.type !== 'arc')) { fail('Укажите окружность или дугу'); draw(); return; }
          D.picks.push(e.id);
          cmd.set(1, 'Укажите положение размера (размерная линия)');
        } else if (type === 'angle') {
          const e = pickEntity(raw);
          if (!e || e.type !== 'line') { fail('Укажите отрезок'); draw(); return; }
          D.picks.push(e.id);
          cmd.set(1, 'Укажите второй отрезок');
        } else {
          const vid = nearestPointId(raw, 6);
          if (vid == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); draw(); return; }
          D.picks.push(vid);
          cmd.set(1, 'Укажите вторую точку');
        }
        draw(); return;
      }
      if (type === 'angle' && D.picks.length === 1) {
        const e = pickEntity(raw);
        if (!e || e.type !== 'line') { fail('Укажите второй отрезок'); draw(); return; }
        D.picks.push(e.id);
        cmd.set(2, 'Укажите положение размера (размерная линия)');
        draw(); return;
      }
      if ((type === 'linear' || type === 'aligned') && D.picks.length === 1) {
        const vid = nearestPointId(raw, 6);
        if (vid == null) { fail('Укажите вторую точку (вершину) детали'); draw(); return; }
        D.picks.push(vid);
        cmd.set(2, 'Укажите положение размера (размерная линия)');
        draw(); return;
      }
      // последний шаг — положение размерной линии
      createDim(type, D, p);
      return;
    }
    /* ------------------------------------------------------------------
       Геометрия: динамическое построение с параметрами.
       БАЗИС (Drawings.pdf, гл. 9.2.1–9.2.3): при вызове команды на панели
       параметров появляются поля L/H/D/R/Fi, при перемещении курсора значения
       соответствуют текущему положению; ввод + <Enter> фиксирует.
       ------------------------------------------------------------------ */
    /* окружность, касательная к двум сторонам (solidcraft circle.two_tangent) */
    if (state.tool === 'circle' && state.variant === 'circle2tan') {
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return; }
      state.tmp.push(ln);
      cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую сторону' : 'Задайте радиус (R) и Enter');
      if (state.tmp.length === 2) {
        cmd.param({ label: 'R', unit: 'мм', value: '10', onEnter: v => {
          const r = parseRadius(v);
          if (r == null || r <= 0) { fail('Нужно число — радиус окружности'); return; }
          commitCircle2tan(state.tmp, r, state.cursor);
        } });
      }
      draw(); return;
    }
    /* окружность, касательная к трём сторонам (solidcraft circle.three_tangent) */
    if (state.tool === 'circle' && state.variant === 'circle3tan') {
      /* Решений до четырёх (вписанная и три вневписанные) — выбирает курсор,
         как в solidcraft (near). После трёх сторон — клик ставит окружность. */
      if (state.tan3 && state.tan3.lines.length === 3) {
        const c = FAM.circleTangentThree(state.tan3.lines, state.cursor);
        if (!c) { fail('Нет окружности, касательной к трём сторонам'); draw(); return; }
        commitCircle3tan(state.tan3.lines, c);
        return;
      }
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return; }
      state.tmp = state.tmp || [];
      if (state.tmp.length >= 3) state.tmp = [];
      state.tmp.push(ln);
      cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую сторону'
        : 'Укажите третью сторону');
      if (state.tmp.length === 3) {
        state.tan3 = { lines: state.tmp.slice() };
        cmd.set(3, 'Укажите, какую окружность построить (курсором)');
      }
      draw(); return;
    }

    if (state.tool === 'ellipse') {
      if (!state.tmp.length) {
        state.tmp = [p];
        cmd.set(1, 'Задайте полуоси: ведите мышь или введите «a*b» и Enter');
        cmd.param({ label: 'a×b', unit: 'мм', value: '', onEnter: v => {
          const wh = parseWH(v);
          if (!wh) { fail('Нужно два числа: a*b (например 120*60)'); return; }
          const c = state.tmp[0];
          commitEllipse(c, wh.w, wh.h);
        } });
        draw(); return;
      }
      const c = state.tmp[0];
      const rx = Math.abs(p.x - c.x), ry = Math.abs(p.y - c.y);
      if (rx < 0.5 || ry < 0.5) { draw(); return; }
      cmd.paramValue(`${rx.toFixed(1)}×${ry.toFixed(1)}`);
      commitEllipse(c, rx, ry);
      return;
    }
    /* дуга, касательная к стороне (solidcraft arc.tangent) */
    if (state.tool === 'arc' && state.variant === 'arcTan') {
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return; }
      cmd.set(1, 'Укажите конец дуги');
      commitArcTan(ln, p);
      return;
    }

    if (state.tool === 'arc') {
      const AV = state.variant || 'arc2pt';
      if (AV === 'arc3pt') {
        // дуга по трём точкам — AutoCAD ARC 3P
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую точку дуги'
          : state.tmp.length === 2 ? 'Укажите третью точку дуги' : '');
        if (state.tmp.length === 3) commitArc3(state.tmp[0], state.tmp[1], state.tmp[2]);
        draw(); return;
      }
      if (AV === 'arcC') {
        // дуга от центра — AutoCAD ARC ‹C› (центр → начало → конец)
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите начальную точку дуги' : 'Укажите конечную точку дуги');
          draw(); return;
        }
        commitArcC(state.tmp[0], state.tmp[1], p);
        return;
      }
      if (!state.tmp.length) {
        state.tmp = [p];
        cmd.set(1, 'Задайте радиус (R): ведите мышь или введите значение и Enter');
        cmd.param({ label: 'R', unit: 'мм', value: '', onEnter: v => {
          const r = parseRadius(v);
          if (r == null) { fail('Нужно число — радиус дуги'); return; }
          state.arcRadius = r;
          cmd.paramValue(r.toFixed(2));
          cmd.set(2, 'Укажите конечную точку дуги');
        } });
        draw(); return;
      }
      const a = state.tmp[0];
      const r = state.arcRadius || Math.hypot(p.x - a.x, p.y - a.y);
      if (r < 0.05) { draw(); return; }
      cmd.paramValue(r.toFixed(2));
      commitArc(a, p, r);
      return;
    }
    /* --- семейства solidcraft: слот, многоугольник, касательные --- */
    if (state.tool === 'slot') {
      const SV = state.variant || 'slotC2C';
      if (SV === 'slotArc3pt') {
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую точку дуги'
          : state.tmp.length === 2 ? 'Укажите третью точку дуги' : 'Задайте ширину (W) и Enter');
        if (state.tmp.length === 3) {
          const arc = FAM.arcThrough3(state.tmp[0], state.tmp[1], state.tmp[2]);
          if (!arc) { fail('Точки лежат на одной прямой'); state.tmp = []; draw(); return; }
          state.arcSlot = arc;
          cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
            const w = parseRadius(v);
            if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
            commitSlot(FAM.slotArc(arc.centre, arc.r, arc.a1, arc.a2, w, arc.dir));
          } });
        }
        draw(); return;
      }
      if (SV === 'slotArcCenter') {
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите начало дуги' : 'Укажите конец дуги');
          draw(); return;
        }
        const c = state.tmp[0], s = state.tmp[1];
        const r = Math.hypot(s.x - c.x, s.y - c.y);
        if (r < 0.05) { fail('Начало совпадает с центром'); return; }
        const a1 = Math.atan2(s.y - c.y, s.x - c.x);
        cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
          const w = parseRadius(v);
          if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
          const sweep = Math.PI / 2;
          commitSlot(FAM.slotArc(c, r, a1, a1 + sweep, w, true));
        } });
        draw(); return;
      }
      /* слоты на прямых: центр–центр, общий размер, центр–точка */
      if (state.tmp.length < 2) {
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1
          ? (SV === 'slotOverall' ? 'Укажите второй конец (общий размер)' : 'Укажите вторую точку')
          : 'Задайте ширину (W) и Enter');
        if (state.tmp.length === 2) {
          const a = state.tmp[0], b = state.tmp[1];
          cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
            const w = parseRadius(v);
            if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
            let g = null;
            if (SV === 'slotOverall') g = FAM.slotOverall(a, b, w);
            else if (SV === 'slotCenterPoint') g = FAM.slotCenterPoint(a, b, w);
            else g = FAM.slotStadium(a, b, w);
            commitSlot(g);
          } });
        }
        draw(); return;
      }
    }
    if (state.tool === 'polygon') {
      const PV = state.variant || 'polyInscribed';
      if (PV === 'polyEdge') {
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите второй конец стороны' : 'Задайте число сторон (N) и Enter');
          if (state.tmp.length === 2) {
            cmd.param({ label: 'N', unit: 'шт', value: '6', onEnter: v => {
              const n = parseInt(v, 10);
              if (!(n >= 3)) { fail('Число сторон — от 3'); return; }
              commitPolygon(FAM.polygonPoints('edge', { p0: state.tmp[0], p1: state.tmp[1], sides: n }));
            } });
          }
          draw(); return;
        }
      }
      if (!state.tmp.length) {
        state.tmp = [p];
        cmd.set(1, 'Задайте радиус (R) и число сторон (N) — например «50*6» — и Enter');
        cmd.param({ label: 'R*N', unit: '', value: '50*6', onEnter: v => {
          const m = String(v).match(/(-?[0-9.]+)\s*\*\s*(-?[0-9]+)/);
          if (!m) { fail('Нужно два числа: R*N (например 50*6)'); return; }
          const r = Number(m[1]), n = parseInt(m[2], 10);
          if (!(r > 0) || !(n >= 3)) { fail('Радиус — число, сторон — от 3'); return; }
          commitPolygon(FAM.polygonPoints(PV === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
            { center: state.tmp[0], radius: r, sides: n }));
        } });
        draw(); return;
      }
    }
    /* line/polyline/spline/circle/rect — шаги обрабатывает сессия команды
       (ui/sessions.js, Ф5а): каскад ниже них не доходит, ветки сняты (Ф5д).
       Касательные окружности (circle2tan/3tan) — сессии нет, ветки выше. */
  }

  /** Центр дуги по началу, концу и радиусу (центр — слева от направления a→b). */
  function arcCenterAt(a, b, r) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6 || !(r > 0) || d > 2 * r) return null;
    const h = Math.sqrt(Math.max(0, r * r - (d / 2) * (d / 2)));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const ux = -dy / d, uy = dx / d;
    return { x: mx + ux * h, y: my + uy * h, r };
  }

  /* --- разбор параметров, вводимых в панели параметров --- */

  /** «12», «12.5», «D30», «⌀30» → радиус (D/2). null — если не число. */
  function parseRadius(v) {
    const raw = String(v == null ? '' : v).trim().replace(',', '.');
    if (!raw) return null;
    const m = /^[^0-9]*([0-9]+(?:\.[0-9]+)?)$/.exec(raw);
    if (!m) return null;
    const n = Number(m[1]);
    if (!isFinite(n) || n <= 0) return null;
    const isDia = /^(d|⌀|diam)/i.test(raw.trim());
    return isDia ? n / 2 : n;
  }

  /** «300*200» или «300x200» → {w, h}. */
  function parseWH(v) {
    const raw = String(v == null ? '' : v).trim().replace(',', '.');
    const m = /^([0-9]+(?:\.[0-9]+)?)\s*[x*×х]\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(raw);
    if (!m) return null;
    const w = Number(m[1]), h = Number(m[2]);
    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
  }

  /* --- завершение геометрических построений --- */

  /**
   * Мета создаваемой кривой по типу линии (solidcraft: у кривой есть флаги
   * construction / centerline / infinite). «Вспомогательная» — геометрия вне
   * контура детали; «осевая» — тонкая пунктирная осевая.
   */
  function curveMeta() {
    if (state.lineType === 'aux') return { aux: true };
    if (state.lineType === 'center') return { aux: true, centerline: true };
    return null;
  }

  /* ── ДОРИСОВКА СЕГМЕНТОВ В ОПЕРАЦИЮ (итерация 44, задача 5) ─────────────
     Активна операция-паз → новый сегмент, примыкающий к СВОБОДНОМУ КОНЦУ её
     траектории, становится частью операции (паз из 1 линии → паз из 2 линий).
     Не примыкает — сегмент остаётся свободной геометрией, пользователь
     получает сообщение: иначе операция распалась бы на две цепочки, а
     ops.js → ordered() берёт только ПЕРВУЮ — кусок молча пропал бы из
     траектории при «Применить». */

  /** Порядковый номер сегмента в траектории операции (для meta.seg). */
  function segOfCut(idx) {
    return sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === idx).length;
  }

  /**
   * Свободные концы траектории операции — узлы, которые использует РОВНО один
   * её элемент (начало и конец цепочки). Внутренние узлы свободными концами
   * не являются: дорисовка в середину разорвала бы цепь.
   */
  function cutFreeEnds(idx) {
    const use = new Map();
    for (const e of sk.entities) {
      if (!e.meta || e.meta.role !== 'cut' || e.meta.idx !== idx) continue;
      const ids = e.type === 'line' ? [e.p1, e.p2] : (e.type === 'arc' ? [e.p1, e.p2] : []);
      for (const pid of ids) use.set(pid, (use.get(pid) || 0) + 1);
    }
    const out = new Set();
    for (const [pid, n] of use) if (n === 1) out.add(pid);
    return out;
  }

  /** Убрать элемент из мира операции — он становится свободной геометрией. */
  function freeOfWorld(id) {
    const e = M.entityOf(sk, id);
    if (e && e.meta && e.meta.entityId != null) {
      const m = { ...e.meta };
      delete m.entityId;
      e.meta = m;
    }
  }

  /**
   * Ближайший свободный конец траектории к точке (в мм).
   * Клик рядом с концом (снап не поймал узел) — привязываем к самому узлу.
   */
  function nearestCutEnd(pt, ends) {
    let best = null, bd = 1.5;
    for (const pid of ends) {
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < bd) { bd = d; best = pid; }
    }
    return best;
  }

  /**
   * Можно ли дорисовать сегмент в активную операцию.
   * @param {object} pt — точка начала сегмента (клик); id — привязанный узел
   * @returns {{meta: object, note: string}|null} null — активна не операция
   */
  function cutAttach(pt) {
    if (state.lineType === 'aux' || state.lineType === 'center') return null;
    const m = /^cut:(\d+)$/.exec(state.activeEntity || '');
    if (!m) return null;
    const idx = +m[1];
    const rec = (panel.cuts || [])[idx];
    if (!rec) return null;
    const n = segOfCut(idx);
    if (!n) return null;
    const kind = kindOfCut(rec);
    const meta = { role: 'cut', idx, side: cutSide(rec, thick), kind, seg: n };
    if (kind === 'pocket') meta.loop = 0;   // дорисованные элементы — профиль выборки
    const ends = cutFreeEnds(idx);
    if (pt && pt.id != null && ends.has(pt.id)) return { meta, note: null, pid: pt.id };
    const near = pt ? nearestCutEnd(pt, ends) : null;
    if (near != null) return { meta, note: null, pid: near };
    return { meta: null, note: 'Сегмент не примыкает к траектории операции — остался свободной геометрией' };
  }

  function commitCircle(c, r) {
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    cmd.set(0, 'Укажите центр окружности');
    M.addCircle(sk, usePoint(c), r, curveMeta());
    solveNow(); draw();
    toast('Окружность построена: R' + r.toFixed(2) + ' (D' + (r * 2).toFixed(2) + ')', 'ok');
  }

  function commitRect(a, b) {
    const pts = [
      M.addPoint(sk, a.x, a.y), M.addPoint(sk, b.x, a.y),
      M.addPoint(sk, b.x, b.y), M.addPoint(sk, a.x, b.y)
    ];
    const ls = [];
    const cm = curveMeta();
    for (let i = 0; i < 4; i++) ls.push(M.addLine(sk, pts[i], pts[(i + 1) % 4], cm));
    M.addConstraint(sk, { type: 'horizontal', refs: [M.E(ls[0])] });
    M.addConstraint(sk, { type: 'horizontal', refs: [M.E(ls[2])] });
    M.addConstraint(sk, { type: 'vertical', refs: [M.E(ls[1])] });
    M.addConstraint(sk, { type: 'vertical', refs: [M.E(ls[3])] });
    if (state.autoDim) { autoDim(pts[0], pts[1]); autoDim(pts[0], pts[3]); }
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    cmd.set(0, 'Укажите угол прямоугольника');
    solveNow(); draw();
    toast('Прямоугольник построен', 'ok');
  }

  /* Окружность через три точки — в общем модуле arc3.js (circumcircle3 /
     arcThrough3): та же геометрия нужна и дуге по трём точкам. */

  /** Окружность по двум точкам (диаметр). */
  function commitCircle2(p1, p2) {
    const c = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const r = Math.hypot(p2.x - p1.x, p2.y - p1.y) / 2;
    if (r < 0.05) { fail('Точки совпадают'); return; }
    M.addCircle(sk, usePoint(c), r, curveMeta());
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите центр окружности');
    solveNow(); draw();
    toast('Окружность построена: D' + (r * 2).toFixed(2), 'ok');
  }

  /** Окружность по трём точкам. */
  function commitCircle3(p1, p2, p3) {
    const cc = circumcircle3(p1, p2, p3);
    if (!cc) { fail('Точки лежат на одной прямой'); return; }
    M.addCircle(sk, usePoint({ x: cc.x, y: cc.y }), cc.r);
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите центр окружности');
    solveNow(); draw();
    toast('Окружность построена: R' + cc.r.toFixed(2), 'ok');
  }

  /** Дуга по трём точкам (через вторую) — итерация 46.
   *  Дуга задана ТРЕМЯ точками: начало (p1), вершина (p2), конец (p3);
   *  центр, радиус и направление — производные (arcThrough3). */
  function commitArc3(p1, p2, p3) {
    const g = arcThrough3(p1, p2, p3);
    if (!g) { fail('Точки лежат на одной прямой'); return; }
    /* Вершина дуги — точка скетча: её можно схватить и перетащить —
       дуга пересчитается по трём точкам (инверсия четверти).
       id исходной точки НЕ наследуем: вершина — параметр дуги, а не узел
       контура (общий узел при перетаскизации тянул бы за собой чужую
       геометрию — как в AutoCAD у ручки середины дуги). */
    const apex = usePoint({ x: p2.x, y: p2.y });
    M.addArc(sk, usePoint({ x: g.c.x, y: g.c.y }), usePoint(p1), usePoint(p3), g.r, g.dir,
      M.arcMeta(curveMeta(), apex));
    state.tmp = []; state.preview = null; state.arcRadius = 0; cmd.param(null);
    cmd.set(0, 'Укажите начало дуги');
    solveNow(); draw();
    toast('Дуга построена: R' + g.r.toFixed(2), 'ok');
  }

  /** Дуга от центра: центр → начало → конец. */
  function commitArcC(c, a, b) {
    const r = Math.hypot(a.x - c.x, a.y - c.y);
    if (r < 0.05) { fail('Начальная точка совпадает с центром'); return; }
    /* Вершина дуги — середина дуги (итерация 46): точка скетча, её можно
       перетащить — дуга пересчитается по трём точкам. */
    const mid = arcMidPoint({ x: c.x, y: c.y }, a, b, true);
    const apex = mid ? usePoint(mid) : null;
    M.addArc(sk, usePoint(c), usePoint(a), usePoint(b), r, true,
      M.arcMeta(curveMeta(), apex));
    state.tmp = []; state.preview = null; state.arcRadius = 0; cmd.param(null);
    cmd.set(0, 'Укажите начало дуги');
    solveNow(); draw();
    toast('Дуга построена: R' + r.toFixed(2), 'ok');
  }

  /** Прямоугольник от центра до угла. */
  function commitRectC(center, corner) {
    const dx = corner.x - center.x, dy = corner.y - center.y;
    if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) { fail('Слишком маленький прямоугольник'); return; }
    const c = { x: center.x, y: center.y };
    const a = { x: center.x - dx, y: center.y - dy };
    const b = { x: center.x + dx, y: center.y + dy };
    commitRect(a, b);
  }

  function commitEllipse(c, rx, ry) {
    M.addEllipse(sk, usePoint(c), rx, ry, 0);
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    cmd.set(0, 'Укажите центр эллипса');
    solveNow(); draw();
    toast('Эллипс построен', 'ok');
  }

  function commitArc(a, b, r) {
    const c = arcCenterAt(a, b, r);
    if (!c) { fail('Дуга не строится: точки на одной прямой'); return; }
    const dir = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0;
    /* Вершина дуги — середина дуги (итерация 46): точка скетча, её можно
       перетащить — дуга пересчитается по трём точкам. */
    const mid = arcMidPoint(c, a, b, dir);
    const apex = mid ? usePoint(mid) : null;
    /* ДОРИСОВКА В ОПЕРАЦИЮ (итерация 44): дуга — тоже сегмент траектории. */
    const at = cutAttach(a);
    const arcId = M.addArc(sk, usePoint(c), at && at.pid != null ? at.pid : usePoint(a), usePoint(b), r, dir,
      M.arcMeta(at ? at.meta : curveMeta(), apex));
    if (at && at.note) { freeOfWorld(arcId); toast(at.note, 'info'); }
    state.tmp = [];
    state.preview = null;
    state.arcRadius = 0;
    cmd.param(null);
    cmd.set(0, 'Укажите начало дуги');
    solveNow(); draw();
    toast('Дуга построена: R' + r.toFixed(2), 'ok');
  }

  /* --- СЕМЕЙСТВА SOLIDCRAFT (src/sketch/families.js) --- */

  /** Прямоугольник по трём точкам (solidcraft rectangle.three_point). */
  function commitRect3(p0, p1, p2) {
    const g = FAM.rectThreePoint(p0, p1, p2);
    if (!g) { fail('Точки задают вырожденный прямоугольник'); return; }
    const pts = g.pts.map(q => usePoint(q));
    const ls = [];
    for (let i = 0; i < 4; i++) ls.push(M.addLine(sk, pts[i], pts[(i + 1) % 4]));
    // прямоугольник — параметрический: противоположные стороны параллельны,
    // соседние перпендикулярны (solidcraft: rectangle построен ограничениями)
    M.addConstraint(sk, { type: 'parallel', refs: [M.E(ls[0]), M.E(ls[2])] });
    M.addConstraint(sk, { type: 'parallel', refs: [M.E(ls[1]), M.E(ls[3])] });
    M.addConstraint(sk, { type: 'perpendicular', refs: [M.E(ls[0]), M.E(ls[1])] });
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите угол прямоугольника');
    solveNow(); draw();
    toast('Прямоугольник построен', 'ok');
  }

  /** Скруглённый прямоугольник (solidcraft rectangle.rounded). */
  function commitRectRounded(a, b, r) {
    const g = FAM.rectRounded(a, b, r);
    if (!g) { fail('Радиус скругления не помещается в прямоугольник'); return; }
    const ls = g.sides.map(s => M.addLine(sk, usePoint(s.a), usePoint(s.b)));
    /* Вершина дуги (итерация 46): у дуги скругления/слота — своя
       точка-вершина (её можно перетащить — инверсия четверти). */
    const as = g.arcs.map(x => {
      const id = M.addArc(sk, usePoint(x.c), usePoint(x.a), usePoint(x.b), x.r, x.dir);
      const ent = id != null ? M.entityOf(sk, id) : null;
      if (ent) M.setArcApex(sk, ent, null);
      return id;
    });
    /* Касание прямых и дуг — solidcraft: скругление остаётся скруглением
       при правке (tangent × 4). Точки стыка общие — работает стыковая форма
       остатка (constraints.js: junctionOf). */
    for (let i = 0; i < 4; i++) {
      const arc = as[i];
      if (!arc) continue;
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(ls[i]), M.E(arc)] });
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(ls[(i + 3) % 4]), M.E(arc)] });
    }
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите угол прямоугольника');
    solveNow(); draw();
    toast('Скруглённый прямоугольник построен: R' + g.r.toFixed(2), 'ok');
  }

  /** Слот (solidcraft slot.*): lines + arcs + касание. */
  function commitSlot(g) {
    if (!g) { fail('Слот не строится: проверьте размеры'); return; }
    const ls = g.lines.map(s => M.addLine(sk, usePoint(s.a), usePoint(s.b)));
    /* Вершина дуги (итерация 46): у дуги скругления/слота — своя
       точка-вершина (её можно перетащить — инверсия четверти). */
    const as = g.arcs.map(x => {
      const id = M.addArc(sk, usePoint(x.c), usePoint(x.a), usePoint(x.b), x.r, x.dir);
      const ent = id != null ? M.entityOf(sk, id) : null;
      if (ent) M.setArcApex(sk, ent, null);
      return id;
    });
    // касание: каждая прямая — с обеими дугами (solidcraft: tangent × 4)
    for (const l of ls) {
      if (!l) continue;
      for (const a of as) {
        if (!a) continue;
        M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l), M.E(a)] });
      }
    }
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите точку');
    solveNow(); draw();
    toast('Слот построен', 'ok');
  }

  /** Многоугольник (solidcraft polygon.*). */
  function commitPolygon(pts) {
    if (!pts || pts.length < 3) { fail('Многоугольник не строится'); return; }
    const ids = pts.map(q => usePoint(q));
    for (let i = 0; i < ids.length; i++) M.addLine(sk, ids[i], ids[(i + 1) % ids.length]);
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите центр многоугольника');
    solveNow(); draw();
    toast('Многоугольник построен: ' + pts.length + ' сторон', 'ok');
  }

  /** Окружность, касательная к двум сторонам (solidcraft circle.two_tangent). */
  function commitCircle2tan(lines, r, near) {
    const c = FAM.circleTangentTwo(lines, r, near);
    if (!c) { fail('Нет окружности, касательной к обеим сторонам'); return; }
    const cid = M.addCircle(sk, usePoint({ x: c.x, y: c.y }), c.r);
    for (const l of lines) {
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(cid)] });
    }
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите центр окружности');
    solveNow(); draw();
    toast('Окружность построена: R' + c.r.toFixed(2), 'ok');
  }

  /** Окружность, касательная к трём сторонам (solidcraft circle.three_tangent). */
  function commitCircle3tan(lines, c) {
    const cid = M.addCircle(sk, usePoint({ x: c.x, y: c.y }), c.r);
    for (const l of lines) {
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(cid)] });
    }
    state.tmp = []; state.tan3 = null; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите центр окружности');
    solveNow(); draw();
    toast('Окружность построена: R' + c.r.toFixed(2), 'ok');
  }

  /** Дуга, касательная к стороне в её конце (solidcraft arc.tangent). */
  function commitArcTan(line, end) {
    const g = FAM.arcTangentToLine(line, end);
    if (!g) { fail('Дуга не строится'); return; }
    /* Вершина дуги — середина дуги (итерация 46). */
    const mid = arcMidPoint({ x: g.c.x, y: g.c.y }, g.a, g.b, g.dir);
    const apex = mid ? usePoint(mid) : null;
    const aid = M.addArc(sk, usePoint({ x: g.c.x, y: g.c.y }), usePoint(g.a), usePoint(g.b), g.r, g.dir,
      M.arcMeta(curveMeta(), apex));
    M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(line.lineId), M.E(aid)] });
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null; cmd.param(null);
    cmd.set(0, 'Укажите начало дуги');
    solveNow(); draw();
    toast('Дуга построена: R' + g.r.toFixed(2), 'ok');
  }

  /** Прямая элемента как «сторона» для касательных построений. */
  function lineOf(id) {
    const e = M.entityOf(sk, id);
    if (!e || e.type !== 'line') return null;
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return null;
    return { lineId: id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  }

  function commitLine(a, b) {
    /* ДОРИСОВКА В ОПЕРАЦИЮ (итерация 44): активна операция-паз — сегмент,
       примыкающий к концу её траектории, становится частью операции.
       Начало сегмента — УЗЕЛ свободного конца (иначе цепь рвётся). */
    const at = cutAttach(a);
    const pa = at && at.pid != null ? at.pid : usePoint(a);
    const pb = usePoint(b);
    const id = M.addLine(sk, pa, pb, at ? at.meta : curveMeta());
    /* вырожденный отрезок: привязка свела начало и конец в одну точку */
    if (!id) { fail('Отрезок вырожден: начало и конец совпадают'); return; }
    if (at && at.note) {
      /* сегент остаётся СВОБОДНОЙ геометрией: и в мире операции он не числится
         (иначе выделялся бы вместе с ней, а сообщение вводило бы в заблуждение) */
      freeOfWorld(id);
      toast(at.note, 'info');
    }
    if (state.autoAxis) inferAxis(pa, pb, id);
    if (state.autoDim) autoDim(pa, pb);
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    cmd.set(0, 'Укажите начало отрезка');
    solveNow(); draw();
  }

  /**
   * Вывод ограничения «горизонтально/вертикально» для отрезка, лёгшего
   * строго по оси (solidcraft: команда sketch.line с "infer": !angled —
   * движок сам ставит Horizontal/Vertical, если отрезок строго осевой).
   *
   * У нас отрезок «строго осевой» получается при срабатывании орто-привязки
   * (курсор притягивается к оси) или при совпадении уровней — поэтому
   * ограничение ставится само, как в solidcraft, и геометрия дальше
   * ведёт себя параметрически.
   */
  function inferAxis(pa, pb, lineId) {
    if (lineId == null || pa == null || pb == null) return;
    // точки приходят как id — разрешаем в координаты
    const A = (typeof pa.x === 'number') ? pa : M.pointOf(sk, pa);
    const B = (typeof pb.x === 'number') ? pb : M.pointOf(sk, pb);
    if (!A || !B) return;
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) return;
    if (Math.abs(dy) <= len * 1e-9) M.addConstraint(sk, { type: 'horizontal', refs: [M.E(lineId)] });
    else if (Math.abs(dx) <= len * 1e-9) M.addConstraint(sk, { type: 'vertical', refs: [M.E(lineId)] });
  }

  function usDist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

  /** «12,34» или «12 34» → {x, y}. */
  function parseXY(v) {
    const raw = String(v == null ? '' : v).trim().replace(',', ' ');
    const m = /^(-?[0-9]+(?:\.[0-9]+)?)\s+(-?[0-9]+(?:\.[0-9]+)?)$/.exec(raw);
    if (!m) return null;
    return { x: Number(m[1]), y: Number(m[2]) };
  }

  /** Точки выбранных объектов (с учётом общих точек — двигаем вместе). */
  function selectedPointIds(ids) {
    const out = new Set();
    for (const id of ids) {
      const e = M.entityOf(sk, id);
      if (!e) continue;
      for (const pid of M.entityPoints(e)) out.add(pid);
    }
    return [...out];
  }

  /**
   * Радиус окружности (радиальная ручка узла): меняем R и ведущий размер,
   * если он есть (иначе размер вернёт старый радиус).
   */
  /**
   * Радиус дуги по курсору (solidcraft: Path::ArcRadius — концы дуги скользят
   * по своим лучам от центра, углы сохраняются; центр на месте).
   * @param {number} entId id дуги
   * @param {number} r новый радиус, мм
   */
  function setArcRadius(entId, r) {
    const e = M.entityOf(sk, entId);
    if (!e || e.type !== 'arc' || !(r > 0.05)) return false;
    const c = M.pointOf(sk, e.c);
    if (!c) return false;
    for (const pid of [e.p1, e.p2]) {
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      const dx = p.x - c.x, dy = p.y - c.y;
      const l = Math.hypot(dx, dy);
      if (!(l > 1e-9)) continue;
      p.x = c.x + dx / l * r;
      p.y = c.y + dy / l * r;
    }
    /* Вершина дуги (итерация 46) едет по своему лучу от центра — иначе
       она сойдёт с дуги (радиус изменился, вершина осталась на месте). */
    const apexId = e.meta && e.meta.apex != null ? e.meta.apex : null;
    const ap = apexId != null ? M.pointOf(sk, apexId) : null;
    if (ap) {
      const dx = ap.x - c.x, dy = ap.y - c.y;
      const l = Math.hypot(dx, dy);
      if (l > 1e-9) { ap.x = c.x + dx / l * r; ap.y = c.y + dy / l * r; }
    }
    e.r = r;
    return true;
  }

  /** Снимок состояния дуги (центр/радиус/направление) — для отката перетаскивания. */
  function arcState0(gTarget) {
    if (!gTarget || gTarget.mode !== 'arcApex') return null;
    const e = M.entityOf(sk, gTarget.entityId);
    const c = e ? M.pointOf(sk, e.c) : null;
    if (!e || !c) return null;
    return { cx: c.x, cy: c.y, r: e.r, dir: e.dir };
  }

  /**
   * Обновить ВЕДУЩИЙ радиальный размер элемента (иначе размер вернёт прежний
   * радиус: ограничение сильнее правки геометрии).
   */
  function syncRadiusDim(entId, r) {
    for (const d of (sk.dims || [])) {
      if (!d || d.ent !== entId || (d.type !== 'radius' && d.type !== 'diameter')) continue;
      if (d.expr) continue;                       // размер задан выражением — не трогаем
      const c = M.dimConstraint(sk, d);
      if (!c || c.driving === false) continue;
      c.value = d.type === 'diameter' ? r * 2 : r;
      d.value = c.value;
      d.text = (d.type === 'diameter' ? 'Ø' : 'R') + (+c.value.toFixed(2));
    }
  }

  /**
   * Правка свойства элемента числом (панель «Скетч»).
   *
   * Правила — как в реальных CAD:
   *  • радиус дуги — ЦЕНТР НА МЕСТЕ, концы дуги едут по своим лучам, углы
   *    сохраняются (solidcraft: Path::ArcRadius — crates/engine/src/cmd/
   *    sketch_drag.rs:50-51 «An arc's ends move along their rays from the
   *    centre»);
   *  • радиус окружности — центр на месте;
   *  • длина и угол отрезка — начало на месте.
   *
   * Ведущий радиальный размер обновляется вместе с радиусом — иначе
   * ограничение вернуло бы прежнее значение.
   */
  function setElementProp(id, key, value) {
    const e = M.entityOf(sk, id);
    if (!e) { toast('Элемент не найден', 'err'); return { ok: false }; }
    const res = applyProp(sk, id, key, value);
    if (!res.ok) { toast(res.error || 'Правка не выполнена', 'err'); draw(); refreshPanel(); return res; }
    if (key === 'r') syncRadiusDim(id, Math.abs(value));
    clearNonDriving();
    solveNow();
    hist.sync();
    draw();
    refreshPanel();
    toast('Свойства элемента обновлены', 'ok');
    return { ok: true };
  }

  function setCircleRadius(entId, r) {
    const e = M.entityOf(sk, entId);
    if (!e || e.type !== 'circle' || !(r > 0.05)) return false;
    e.r = r;
    syncRadiusDim(entId, r);
    return true;
  }

  /* --- перемещение/поворот: состояние, живой предпросмотр, фиксация --- */

  /** Новое состояние команды: предустановленная выборка — с неё начинаем. */
  function newMoveState() {
    const ids = [...state.sel];
    return {
      phase: 0,             // 0 — базовая точка, 1 — конечная точка (живой предпросмотр)
      picking: !ids.length, // ничего не выбрано — сначала шаг выбора объектов
      base: null, ids, pts: null, snapshot: null
    };
  }

  /** Исходные координаты точек перемещаемых объектов (снимок для предпросмотра). */
  function captureMovePoints(ids) {
    const out = [];
    for (const pid of selectedPointIds(ids)) {
      const p = M.pointOf(sk, pid);
      if (p) out.push({ id: pid, x: p.x, y: p.y });
    }
    return out;
  }

  /** Поле параметра команды (Dx,Dy или Fi): числовой ввод фиксирует результат. */
  function setupMoveParam(MV) {
    if (state.tool === 'move') {
      cmd.param({ label: 'Dx,Dy', unit: 'мм', value: '', onEnter: v => {
        const d = parseXY(v);
        if (!d) { fail('Нужно два числа: Dx Dy'); return; }
        previewMove(MV, d.x, d.y);
        commitMove(MV, `Перемещено: Dx ${d.x.toFixed(1)}, Dy ${d.y.toFixed(1)}`);
      } });
    } else {
      cmd.param({ label: 'Fi', unit: '°', value: '', onEnter: v => {
        const a = toNumber(v);
        if (a == null) { fail('Нужен угол в градусах'); return; }
        previewRotate(MV, a);
        commitMove(MV, `Поворот: ${a.toFixed(1)}°`);
      } });
    }
  }

  /**
   * Живой предпросмотр перемещения: точки — на исходное место + смещение,
   * решатель тянет связанную геометрию (FluidCAD: на каждом pointermove
   * пересчитывается геометрия, а не рисуется картинка).
   */
  function previewMove(MV, dx, dy) {
    if (!MV || !MV.pts) return;
    for (const q of MV.pts) {
      const p = M.pointOf(sk, q.id);
      if (p) { p.x = q.x + dx; p.y = q.y + dy; }
    }
    solveNow(MV.pts.map(q => ({
      type: 'fixPoint', refs: [M.P(q.id)], at: { x: q.x + dx, y: q.y + dy }
    })), { silent: true });
  }

  /** Живой предпросмотр поворота вокруг базовой точки. */
  function previewRotate(MV, deg) {
    if (!MV || !MV.pts || !MV.base) return;
    const c = MV.base;
    const rad = deg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const at = MV.pts.map(q => {
      const dx = q.x - c.x, dy = q.y - c.y;
      return { id: q.id, x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
    });
    for (const t of at) {
      const p = M.pointOf(sk, t.id);
      if (p) { p.x = t.x; p.y = t.y; }
    }
    solveNow(at.map(t => ({ type: 'fixPoint', refs: [M.P(t.id)], at: { x: t.x, y: t.y } })), { silent: true });
  }

  /** Зафиксировать перемещение/поворот — одна запись истории на весь жест. */
  function commitMove(MV, msg) {
    clearNonDriving();
    // склейка совпавших точек после переноса/поворота (FluidCAD §4.14)
    const mvIds = (MV && MV.pts ? MV.pts : []).map(q => q.id);
    const welded = mvIds.length ? M.weldPoints(sk, undefined, new Set(mvIds)).merged : 0;
    solveNow();
    hist.sync();
    state.moveState = newMoveState();
    cmd.param(null);
    cmd.set(state.moveState.ids.length ? 1 : 0,
      state.moveState.ids.length ? 'Укажите базовую точку'
        : (state.tool === 'move' ? 'Укажите объекты для перемещения' : 'Укажите объекты для поворота'));
    draw(); refreshPanel();
    toast(msg + (welded ? ' (склеено точек: ' + welded + ')' : ''), 'ok');
  }

  /**
   * Откат живого предпросмотра (Esc): геометрия возвращается в исходное
   * состояние, в историю ничего не пишется (FluidCAD: resetPreview).
   */
  function revertMove() {
    const MV = state.moveState;
    if (MV && MV.snapshot) {
      sk = JSON.parse(MV.snapshot);
      skRev++;
      solveNow();
    }
    state.moveState = newMoveState();
    cmd.param(null);
    draw();
  }

  /* =====================================================================
     MODIFY-ОПЕРАЦИИ SOLIDCRAFT (Mod)
     Источник: crates/ui-egui/src/sketch_modify_ui.rs (enum Mod),
     crates/engine/src/cmd/sketch_modify.rs (геометрия),
     crates/engine/src/cmd/sketch_pattern.rs + crates/sketch/src/pattern.rs
     (раскладка массивов).
     Флоу — как в AutoCAD: объекты → базовая точка → подтверждение.
     ===================================================================== */

  const MOD_TOOLS = new Set(['mirror', 'copy', 'scale', 'pattern']);

  /** Новое состояние modify-операции: предустановленная выборка — с неё начинаем. */
  function newModState() {
    const ids = [...state.sel];
    // предустановленная выборка — сразу шаг «базовая точка» (как «Перемещение»)
    return { phase: ids.length ? 1 : 0, ids, base: null, p2: null, center: null, opts: null };
  }

  /** Объекты операции: выбранные; если ничего не выбрано — контур детали целиком. */
  function modTargets() {
    const MS = state.mod;
    if (MS && MS.ids.length) return MS.ids;
    return sk.entities.filter(e => e.meta && e.meta.loop === 0).map(e => e.id);
  }

  /** Выбран ли весь контур детали (тогда зеркало — на месте: контур остаётся деталью). */
  function modWholeLoop(ids) {
    const loopEnts = sk.entities.filter(e => e.meta && e.meta.loop === 0);
    if (!loopEnts.length || loopEnts.length !== ids.length) return false;
    const set = new Set(ids);
    return loopEnts.every(e => set.has(e.id));
  }

  /** Подсказка текущего шага modify-операции. */
  function modPrompt(MS) {
    const t = state.tool;
    if (MS.phase === 0) return 'Выберите объекты (Shift — добавить/снять), Enter — продолжить';
    if (MS.phase === 1) {
      if (t === 'mirror') return 'Укажите ось зеркала: клик по прямой скетча или базовая точка';
      if (t === 'copy') return 'Укажите базовую точку копии';
      if (t === 'scale') return 'Укажите базовую точку масштаба';
      if (state.variant === 'patternCirc') return 'Укажите центр кругового массива';
      return 'Укажите первую точку направления массива (Enter — по оси X)';
    }
    if (MS.phase === 2) {
      if (t === 'mirror') return 'Укажите вторую точку оси зеркала';
      if (t === 'copy') return 'Укажите конечную точку (или введите Dx,Dy и Enter)';
      if (t === 'scale') return 'Задайте коэффициент масштаба (K) и Enter';
      return 'Укажите вторую точку направления массива';
    }
    return 'Задайте параметры массива и Enter';
  }

  /** Поле коэффициента масштаба (solidcraft: Factor, по умолчанию 2). */
  function setupScaleParam(MS) {
    cmd.setParams([{
      key: 'K', label: 'K', unit: '', value: '2',
      onChange: v => {
        const k = Number(v);
        if (!isFinite(k) || !(k > 0)) return;
        MS.opts = { k };
        updateModPreview(state.cursor);
        draw();
      },
      onEnter: v => {
        const k = Number(v);
        if (!isFinite(k) || !(k > 0)) { fail('Нужно число — коэффициент масштаба'); return; }
        MS.opts = { k };
        commitModify('scale');
      }
    }]);
  }

  /** Поле смещения копии (solidcraft: X/Y Distance). */
  function setupCopyParam(MS) {
    cmd.setParams([{
      key: 'Dx,Dy', label: 'Dx,Dy', unit: 'мм', value: '',
      onEnter: v => {
        const d = parseXY(v);
        if (!d) { fail('Нужно два числа: Dx Dy'); return; }
        commitModify('copy', d.x, d.y);
      }
    }]);
  }

  /**
   * Поля параметров массива (solidcraft: Quantity/Spacing, count 3, spacing 20;
   * круговой — Quantity 6, Total angle 360°). Количество ВКЛЮЧАЕТ исходник.
   */
  function setupPatternParams(MS) {
    const circ = state.variant === 'patternCirc';
    const upd = () => { updateModPreview(state.cursor); draw(); };
    const num = v => {
      const s = String(v == null ? '' : v).trim().replace(',', '.');
      const m = /^[^0-9]*(-?[0-9]+(?:\.[0-9]+)?)/.exec(s);
      return m ? Number(m[1]) : NaN;
    };
    if (circ) {
      MS.opts = { count: 6, angle: 360, align: 'right' };
      cmd.setParams([
        {
          key: 'N', label: 'N', unit: 'шт', value: '6',
          onChange: v => { const n = num(v); if (n >= 2) { MS.opts.count = Math.round(n); upd(); } },
          onEnter: v => {
            const n = num(v);
            if (!(n >= 2)) { fail('Количество кругового массива — от 2'); return; }
            MS.opts.count = Math.round(n);
            commitModify('patternCirc');
          }
        },
        {
          key: 'Fi', label: 'Fi', unit: '°', value: '360',
          onChange: v => { const a = num(v); if (isFinite(a) && a !== 0) { MS.opts.angle = a; upd(); } },
          onEnter: v => {
            const a = num(v);
            if (!isFinite(a) || a === 0 || Math.abs(a) > 360) { fail('Угол массива — от 1 до 360°'); return; }
            MS.opts.angle = a;
            commitModify('patternCirc');
          }
        }
      ]);
      return;
    }
    MS.opts = { count: 3, count2: 1, spacing: 20, spacing2: 20, align: 'right', align2: 'right' };
    cmd.setParams([
      {
        key: 'N', label: 'N', unit: 'шт', value: '3',
        onChange: v => { const n = num(v); if (n >= 1) { MS.opts.count = Math.round(n); upd(); } },
        onEnter: v => {
          const n = num(v);
          if (!(n >= 1)) { fail('Количество — от 1'); return; }
          MS.opts.count = Math.round(n);
          commitModify('patternRect');
        }
      },
      {
        key: 'D', label: 'D', unit: 'мм', value: '20',
        onChange: v => { const d = num(v); if (isFinite(d)) { MS.opts.spacing = d; upd(); } },
        onEnter: v => {
          const d = num(v);
          if (!isFinite(d)) { fail('Шаг — число'); return; }
          MS.opts.spacing = d;
          commitModify('patternRect');
        }
      },
      {
        key: 'N2', label: 'N2', unit: 'шт', value: '1',
        onChange: v => { const n = num(v); if (n >= 1) { MS.opts.count2 = Math.round(n); upd(); } },
        onEnter: v => {
          const n = num(v);
          if (!(n >= 1)) { fail('Количество 2 — от 1'); return; }
          MS.opts.count2 = Math.round(n);
          commitModify('patternRect');
        }
      },
      {
        key: 'D2', label: 'D2', unit: 'мм', value: '20',
        onChange: v => { const d = num(v); if (isFinite(d)) { MS.opts.spacing2 = d; upd(); } },
        onEnter: v => {
          const d = num(v);
          if (!isFinite(d)) { fail('Шаг 2 — число'); return; }
          MS.opts.spacing2 = d;
          commitModify('patternRect');
        }
      }
    ]);
  }

  /**
   * Пошаговый диалог modify-операции.
   * @param {MouseEvent} ev событие мыши
   * @param {{x:number,y:number}} p привязанная точка курсора
   * @param {{x:number,y:number}} raw «сырая» точка курсора (без привязок)
   */
  function modifyClick(ev, p, raw) {
    const MS = state.mod || (state.mod = newModState());
    const tool = state.tool;

    /* шаг 0 — выбор объектов (solidcraft: ввод «Entities», мульти-выбор) */
    if (MS.phase === 0) {
      const e = pickEntity(raw);
      if (e) {
        if (ev.shiftKey) {
          if (state.sel.has(e.id)) state.sel.delete(e.id); else state.sel.add(e.id);
        } else {
          state.sel.clear();
          state.sel.add(e.id);
        }
        state.selGranular = false;
        MS.ids = [...state.sel];
        cmd.set(1, modPrompt(MS));
        draw(); return;
      }
      MS.ids = [...state.sel];
      if (!MS.ids.length) { fail('Сначала выберите объекты'); draw(); return; }
      MS.phase = 1;
      cmd.set(1, modPrompt(MS));
      draw(); return;
    }

    /* шаг 1 — базовая точка / ось / направление / центр */
    if (MS.phase === 1) {
      if (tool === 'mirror') {
        /* ось зеркала — прямая скетча (solidcraft: «Mirror line» = straight curve) */
        const e = pickEntity(raw);
        if (e && e.type === 'line') {
          const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
          if (a && b) {
            MS.axis = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
            commitModify('mirror');
            return;
          }
        }
        MS.base = p;
      } else if (tool === 'copy' || tool === 'scale') {
        MS.base = p;
      } else if (state.variant === 'patternCirc') {
        MS.center = p;
        MS.phase = 3;
        setupPatternParams(MS);
        draw(); return;
      } else {
        MS.base = p;                       // первая точка направления массива
      }
      MS.phase = 2;
      cmd.set(2, modPrompt(MS));
      if (tool === 'scale') setupScaleParam(MS);
      else if (tool === 'copy') setupCopyParam(MS);
      draw(); return;
    }

    /* шаг 2 — вторая точка / подтверждение */
    if (MS.phase === 2) {
      if (tool === 'mirror') {
        MS.axis = { a: MS.base, b: p };
        commitModify('mirror');
        return;
      }
      if (tool === 'copy') {
        commitModify('copy', p.x - MS.base.x, p.y - MS.base.y);
        return;
      }
      if (tool === 'scale') return;        // применяется по Enter в поле K
      MS.p2 = p;                          // вторая точка направления массива
      MS.phase = 3;
      setupPatternParams(MS);
      draw(); return;
    }
  }

  /** Фантом результата modify-операции (solidcraft preview.rs:875-899). */
  function updateModPreview(s) {
    const MS = state.mod;
    state.modGhost = null;
    if (!MS || !s) return;
    const ids = modTargets();
    if (!ids.length) return;
    const ghost = [];
    const push = xf => { for (const g of MOD.ghostEntities(sk, ids, xf)) ghost.push(g); };
    if (state.tool === 'mirror' && MS.base && MS.phase >= 2) {
      push(MOD.reflection({ a: MS.base, b: s }));
    } else if (state.tool === 'copy' && MS.base && MS.phase >= 2) {
      push(MOD.translation(s.x - MS.base.x, s.y - MS.base.y));
    } else if (state.tool === 'scale' && MS.base && MS.opts && MS.opts.k) {
      push(MOD.scaling(MS.base, MS.opts.k));
    } else if (state.tool === 'pattern' && MS.opts) {
      if (state.variant === 'patternCirc') {
        if (!MS.center) return;
        for (const slot of MOD.patternCircularSlots(Object.assign({}, MS.opts, { center: MS.center }))) push(slot.xf);
      } else if (MS.base && MS.p2) {
        const dir = { x: MS.p2.x - MS.base.x, y: MS.p2.y - MS.base.y };
        for (const slot of MOD.patternRectSlots(Object.assign({}, MS.opts, { dir }))) {
          push(MOD.translation(slot.offset.x, slot.offset.y));
        }
      }
    }
    state.modGhost = ghost;
  }

  /** Применить modify-операцию (solidcraft: OK в диалоге). */
  function commitModify(kind, dx, dy) {
    const MS = state.mod;
    const ids = modTargets();
    if (!ids.length) { fail('Нет объектов для операции'); draw(); return; }
    let made = [];
    let msg = '';
    if (kind === 'mirror') {
      if (modWholeLoop(ids)) {
        /* весь контур — отражаем НА МЕСТЕ: деталь становится зеркальной,
           структура петель сохраняется (наше расширение, §46) */
        MOD.mirrorInPlace(sk, ids, MS.axis);
        msg = 'Контур отражён относительно оси';
      } else {
        made = MOD.mirrorEntities(sk, ids, MS.axis).ids;
        msg = 'Зеркальных копий: ' + made.length;
      }
    } else if (kind === 'copy') {
      made = MOD.copyEntities(sk, ids, dx, dy).ids;
      msg = 'Копий: ' + made.length;
    } else if (kind === 'scale') {
      const r = MOD.scaleEntities(sk, ids, MS.base, MS.opts && MS.opts.k);
      if (!r.ok) { fail(r.error); draw(); return; }
      msg = 'Масштаб K=' + (MS.opts && MS.opts.k);
    } else if (kind === 'patternRect') {
      const dir = MS.base && MS.p2 ? { x: MS.p2.x - MS.base.x, y: MS.p2.y - MS.base.y } : { x: 1, y: 0 };
      const r = MOD.patternRect(sk, ids, Object.assign({}, MS.opts, { dir }));
      if (!r.ok) { fail(r.error); draw(); return; }
      made = r.ids;
      msg = 'Копий массива: ' + r.count;
    } else if (kind === 'patternCirc') {
      const r = MOD.patternCircular(sk, ids, Object.assign({}, MS.opts, { center: MS.center || { x: 0, y: 0 } }));
      if (!r.ok) { fail(r.error); draw(); return; }
      made = r.ids;
      msg = 'Копий кругового массива: ' + r.count;
    }
    clearNonDriving();
    solveNow();
    hist.sync();
    state.sel = new Set(made);
    state.selGranular = false;
    state.mod = newModState();
    state.modGhost = null;
    cmd.param(null);
    cmd.set(0, 'Готово');
    draw(); refreshPanel();
    toast(msg, 'ok');
  }

  /** Поставить цепочку размеров (последовательная или от базы). */
  function buildDimChain() {
    const mode = state.dimChainMode === 'base' ? 'base' : 'chain';
    const axis = state.dimAxis || 'x';
    const res = dimChain(sk, state.tmp, { mode, axis, offset: 20, side: 1 });
    state.tmp = [];
    state.dimChainMode = 'single';
    cmd.set(0, 'Укажите первую точку');
    if (!res.ok) { fail('Цепочка: ' + res.error); draw(); return; }
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Поставлено размеров: ' + res.dims.length, 'ok');
  }

  /** Вырез: прямоугольник по двум точкам или произвольный контур. */
  function commitCutout(pts) {
    state.cutState = { pts: [] };
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    cmd.set(0, 'Укажите первый угол выреза');
    if (!pts || pts.length < 2) { fail('Нужны две точки выреза'); draw(); return; }
    const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) { fail('Вырез: слишком маленький'); draw(); return; }
    // произвольный контур — если вершин больше двух и это не прямоугольник
    const isRect = pts.length === 2
      || (pts.length === 4 && Math.abs((pts[0].x - pts[1].x) * (pts[0].y - pts[3].y)
        - (pts[1].x - pts[2].x) * (pts[3].y - pts[0].y)) < 1);
    const prims = isRect
      ? rectPrims(x0, y0, x1, y1)
      : pts.map((q, i) => ({ type: 'line', a: q, b: pts[(i + 1) % pts.length] }));
    const { res, rb } = withDimRebind(() => applyCutout(sk, prims));
    if (!res.ok) { fail('Вырез: ' + res.error); draw(); return; }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast(res.mode === 'notch'
      ? 'Частичный вырез в торце — выемка вычтена из контура'
      : 'Вырез добавлен — внутренний контур (вырез в теле)', 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /** Поставить параметричный размер выбранного типа. */
  function createDim(type, D, at) {
    let res;
    if (type === 'radius' || type === 'diameter') {
      res = makeRadiusDim(sk, D.picks[0], { kind: type, at });
    } else if (type === 'angle') {
      res = makeAngleDim(sk, D.picks[0], D.picks[1], { at });
    } else {
      const axis = type === 'aligned' ? 'aligned' : (state.dimAxis || 'x');
      res = makeLinearDim(sk, D.picks[0], D.picks[1], { axis, at });
    }
    state.dimState = { picks: [] };
    if (!res || !res.ok) {
      fail('Размер: ' + ((res && res.error) || 'не удалось поставить'));
      cmd.set(0, 'Укажите первую точку');
      draw(); return;
    }
    cmd.set(0, 'Укажите первую точку');
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Размер поставлен: ' + res.dim.text, 'ok');
  }

  /** Ближайшая точка скетча к курсору (в экранных пикселях) — вершина. */
  function nearestPointId(raw, tolPx = 6) {
    const pp = project(raw);
    let best = null, bd = tolPx;
    for (const p of sk.points) {
      const q = project(p);
      const d = Math.hypot(q.x - pp.x, q.y - pp.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best ? best.id : null;
  }

  /** Текст о текущем выделении — «Выбрано: 3 отверстия, 2 отрезка». */
  function describeSelection() {
    const ids = [...state.sel];
    if (!ids.length) return 'Ничего не выбрано';
    const by = {};
    for (const id of ids) {
      const e = M.entityOf(sk, id);
      if (!e) continue;
      let k;
      if (e.meta && e.meta.role === 'hole') k = 'отверстий';
      else if (e.meta && e.meta.role === 'cut') k = 'пазов';
      else if (e.type === 'line') k = 'отрезков';
      else if (e.type === 'arc') k = 'дуг';
      else if (e.type === 'circle') k = 'окружностей';
      else if (e.type === 'xline') k = 'вспомогательных прямых';
      else k = 'объектов';
      by[k] = (by[k] || 0) + 1;
    }
    const parts = Object.entries(by).map(([k, v]) => v + ' ' + k);
    return 'Выбрано: ' + (parts.join(', ') || '—');
  }

  /** Обновить строку состояния выделения в панели параметров. */
  function refreshSelectionInfo() {
    /* панель «Скетч» показывает свойства ВЫДЕЛЕННОГО элемента — перестраиваем
       её при каждой смене выделения */
    refreshPanel();
    if (state.tool !== 'select' && state.sel.size === 0) return;
    cmdBar.setMessage(describeSelection(), 'info');
  }

  /* ── ЕДИНИЦА ВЫДЕЛЕНИЯ (итерация 44) ─────────────────────────────────────
     Ядро — src/sketch/selection.js (задача 1): контур детали, операция
     (паз/выборка/сверление) или нарисованная цепочка. Здесь — только
     применение к жестам мыши.

     Кэша единиц НЕТ. Источник истины — state.sel (что выделено) и
     state.selGranular (посегментно или по единицам): кэш расходился с
     выделением при Esc/Delete/«выделить всё», а задачи 3 и 7 читают
     состояние напрямую. */

  /**
   * Единицы текущего выделения — ключи миров выделенных сущностей.
   * Посегментный выбор (Ctrl+Shift) единиц не даёт: выбраны элементы.
   * Свободная цепочка единицей не считается — это набор рёбер
   * (в дереве «Сущности» у неё нет строки).
   * @returns {Set<string>}
   */
  function selUnitsNow() {
    return unitsCache().get();
  }

  /** Кэш единиц выделения (создаётся один раз, смотрит на ТЕКУЩИЙ скетч). */
  let _unitsCache = null;
  function unitsCache() {
    if (!_unitsCache) _unitsCache = makeUnitsCache(() => sk, state);
    return _unitsCache;
  }

  /**
   * Выбран ли элемент: он в выделении ИЛИ его единица выделена целиком.
   * @param {object} e элемент
   * @param {Set<string>} [units] единицы выделения (считаются один раз на кадр)
   */
  function isSelected(e, units) {
    if (!e) return false;
    if (state.sel.has(e.id)) return true;
    if (!units) return false;
    const k = unitKeyOf(sk, e);
    return !!k && units.has(k.key);
  }

  /** Shift — добавить единицу к выделению. */
  function addUnitToSel(sk, unit) {
    if (!unit) return;
    for (const x of unitElements(sk, unit)) state.sel.add(x.id);
  }

  /** Ctrl — снять единицу из выделения. */
  function removeUnitFromSel(sk, unit) {
    if (!unit) return;
    for (const x of unitElements(sk, unit)) state.sel.delete(x.id);
  }

  /**
   * «Мир» элемента: контур детали, вырез/паз или свободные построения.
   * Скругление берёт пару элементов из одного мира (БАЗИС §9.2.13).
   */
  function worldKey(e) {
    const m = e && e.meta;
    if (!m) return 'free';
    if (m.loop != null) return 'loop' + m.loop;
    if (m.role) return 'role:' + m.role;
    return 'free';
  }

  /** Направление от вершины к «другому» концу элемента. */
  function dirOfEntity(sk, e, v) {
    const other = e.type === 'arc' || e.type === 'line'
      ? (e.p1 === v.id ? e.p2 : e.p1) : null;
    const o = other != null ? M.pointOf(sk, other) : null;
    return o ? Math.atan2(o.y - v.y, o.x - v.x) : 0;
  }

  /** Пара элементов, образующих угол в сторону курсора. */
  function cornerPair(sk, ents, v, raw) {
    if (ents.length === 2) return ents;
    const dir = Math.atan2(raw.y - v.y, raw.x - v.x);
    const dirs = ents.map(e => ({ e, a: dirOfEntity(sk, e, v) })).sort((p, q) => p.a - q.a);
    let best = null, bd = Infinity;
    for (let i = 0; i < dirs.length; i++) {
      const j = (i + 1) % dirs.length;
      const a1 = dirs[i].a;
      let span = dirs[j].a - a1; if (span <= 0) span += Math.PI * 2;
      let d = dir - a1; if (d < 0) d += Math.PI * 2;
      if (d > span) d = Math.PI * 2 - (d - span);
      if (d < bd) { bd = d; best = [dirs[i].e, dirs[j].e]; }
    }
    return best;
  }

  /**
   * Кандидаты сопряжения: вершина угла (два смежных элемента) или сам элемент.
   * Вершина ищется среди ВСЕХ элементов чертежа (не только контура детали —
   * сопрягать можно и вспомогательные построения, вырезы, свободные линии),
   * но берётся пара из одного «мира»: контур детали, вырез или построения.
   */
  function filletCandidates(s, raw) {
    const vid = nearestPointId(raw, 6);
    if (vid != null) {
      const v = M.pointOf(sk, vid);
      const ents = sk.entities.filter(e => isSolid(e) && M.entityPoints(e).includes(vid));
      if (ents.length >= 2 && v) {
        // группируем по «миру» — в углу контура может сходиться паз
        const groups = new Map();
        for (const e of ents) {
          const k = worldKey(e);
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(e);
        }
        let best = null;
        for (const g of groups.values()) {
          if (g.length < 2) continue;
          if (!best || g.length > best.length
            || (g.length === best.length && worldKey(g[0]) !== 'free' && worldKey(best[0]) === 'free')) best = g;
        }
        if (best) {
          const pair = cornerPair(sk, best, v, raw);
          if (pair) return [pair[0].id, pair[1].id];
        }
      }
    }
    const e = pickEntity(raw);
    if (e && (e.type === 'line' || e.type === 'arc')) return [e.id];
    return [];
  }

  /** Общая вершина двух элементов (если есть) — значит скругляем угол. */
  function sharedVertex(idA, idB) {
    const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
    if (!eA || !eB) return null;
    const pa = M.pointOf(sk, eA.p1), pb = M.pointOf(sk, eA.p2);
    const qa = M.pointOf(sk, eB.p1), qb = M.pointOf(sk, eB.p2);
    const near = (u, v) => u && v && Math.hypot(u.x - v.x, u.y - v.y) < 1e-6;
    if (near(pa, qa)) return pa;
    if (near(pa, qb)) return pa;
    if (near(pb, qa)) return pb;
    if (near(pb, qb)) return pb;
    return null;
  }

  /**
   * Граница обрезки: если элемент входит в контур — границей становится ВЕСЬ
   * контур (контур детали — замкнутый объект, с ним можно взаимодействовать
   * целиком); иначе — сам элемент.
   */
  function boundaryIdsOf(e) {
    const lp = e.meta && e.meta.loop != null ? e.meta.loop : null;
    if (lp == null) return [e.id];
    const L = loopsOf(sk).find(l => l.loop === lp);
    const ids = L ? L.entities.map(x => x.id) : [e.id];
    return ids.includes(e.id) ? ids : [e.id];
  }

  /** Соединить выбранные элементы в один замкнутый контур (JOIN). */
  function applyJoin() {
    const J = state.join;
    const ids = (J && J.ids.length ? J.ids : [...state.sel]);
    if (ids.length < 2) { fail('Выберите минимум два элемента'); return; }
    const r = joinEntities(sk, ids);
    if (!r.ok) { fail(r.error); draw(); return; }
    clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
    state.join = { ids: [] };
    state.sel.clear();
    state.selGranular = false;
    cmd.set(0, 'Укажите элементы для соединения (Shift — добавить/снять), Enter — соединить');
    toast('Соединено в контур: ' + r.edges + ' рёбер'
      + (r.welded ? ' (сварено точек: ' + r.welded + ')' : ''), 'ok');
  }

  /** Точка угла — от неё курсором задаётся радиус. */
  function filletCornerPoint(ids) {
    if (!ids || !ids.length) return null;
    if (ids.length > 1) {
      const sh = sharedVertex(ids[0], ids[1]);
      if (sh) return sh;
    }
    const eA = M.entityOf(sk, ids[0]);
    return eA ? M.pointOf(sk, eA.p1) : null;
  }

  /** Параметры сопряжения из состояния инструмента (БАЗИС §13.3.12). */
  function filletOpts() {
    const F = state.fillet || {};
    return {
      side: F.side || 'in',
      oneArc: F.mode === 'one',
      which: F.which || 'a'
    };
  }

  /**
   * Панель сопряжения (БАЗИС §13.3.12): сторона (внутрь/наружу) и режим
   * «только одна дуга» — сопрягается ОДИН элемент из двух, второй остаётся
   * как был (НАША трактовка: в БАЗИС режим описан словами «одна дуга»).
   */
  function setupFilletParams() {
    const F = state.fillet;
    if (!F) return;
    const prevR = cmd.paramValueOf('R');
    /* Поле R — ПЕРВОЕМ: общий селектор параметра (.rcad-cmd-in) берёт первое
       поле, а «Сторона»/«Режим» — выпадающие списки. Порядок «сначала
       значение, потом варианты» — как у смещения (Dl первым). */
    const params = [
      {
        key: 'R', label: 'R', unit: 'мм', value: prevR || '',
        onEnter: v => {
          const r = parseRadius(v);
          if (r == null) { fail('Нужен радиус скругления'); return; }
          commitFillet(F.ids, r, filletOpts());
        }
      },
      {
        key: 'side', label: 'Сторона', value: F.side,
        options: [{ v: 'in', t: 'Внутрь' }, { v: 'out', t: 'Наружу' }],
        onChange: v => { F.side = v; draw(); }
      },
      {
        key: 'mode', label: 'Режим', value: F.mode,
        options: [{ v: 'both', t: 'Оба элемента' }, { v: 'one', t: 'Только одна дуга' }],
        onChange: v => { F.mode = v; setupFilletParams(); draw(); }
      }
    ];
    if (F.mode === 'one') {
      params.push({
        /* Выбор — ПО ОБХОДУ угла (каноническая пара filletPair), а не по порядку
           клика: результат не должен зависеть от того, что выбрано первым. */
        key: 'which', label: 'Элемент', value: F.which,
        options: [{ v: 'a', t: 'До угла' }, { v: 'b', t: 'После угла' }],
        onChange: v => { F.which = v; draw(); }
      });
    }
    cmd.setParams(params);
  }

  /** Применить сопряжение: общая вершина — скругление угла, иначе — тангенциальное. */
  function commitFillet(ids, r, opts) {
    const o = opts || {};
    /* Настройки сохраняем для следующего сопряжения: инструмент остаётся
       активным, и выбор «наружу»/«одна дуга» не должен слетать (CAD). */
    state.fillet = {
      ids: [],
      side: o.side || 'in',
      mode: o.oneArc ? 'one' : 'both',
      which: o.which || 'a'
    };
    state.previewShape = null;
    setupFilletParams();
    cmd.set(0, 'Укажите первый элемент для сопряжения');
    if (!ids || ids.length < 2) { fail('Нужны два элемента для сопряжения'); draw(); return; }
    const shared = sharedVertex(ids[0], ids[1]);
    const { res, rb } = withDimRebind(() => (shared
      ? applyFillet(sk, ids[0], ids[1], r, o)
      : applyFilletBetween(sk, ids[0], ids[1], r, o)));
    if (!res.ok) { fail('Скругление: ' + res.error); draw(); return; }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    const side = o.side === 'out' ? ', наружу' : '';
    const mode = o.oneArc ? ', одна дуга' : '';
    toast('Скругление построено: R' + r.toFixed(2) + side + mode, 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /**
   * Геометрия сопряжения для предпросмотра — ТА ЖЕ, что и в коммите:
   * общая вершина — скругление угла (filletCorner), иначе — тангенциальное
   * сопряжение (filletBetweenPrims); сторона — из панели.
   */
  function filletGeom(ids, r, opts) {
    if (!ids || ids.length < 2 || !(r > 0)) return null;
    const eA = M.entityOf(sk, ids[0]), eB = M.entityOf(sk, ids[1]);
    if (!eA || !eB) return null;
    const pa = primsOf(sk, [eA])[0], pb = primsOf(sk, [eB])[0];
    if (!pa || !pb) return null;
    const o = opts || filletOpts();
    if (!sharedVertex(ids[0], ids[1])) {
      const f = filletBetweenPrims(pa, pb, r, { side: o.side });
      return f ? { f, shared: false } : null;
    }
    /* Порядок обхода — по топологии (filletPair): предпросмотр совпадает с
       результатом независимо от того, какой элемент выбран первым
       (AutoCAD FILLET, solidcraft: скругление наносится на угол). */
    const pair = filletPair(sk, ids[0], ids[1]);
    if (!pair) return null;
    const f = filletCorner(pair.prev, pair.next, r, { side: o.side });
    return f ? { f, shared: true } : null;
  }

  /** Дуга сопряжения для предпросмотра. */
  function filletPreviewArc(ids, r) {
    const g = filletGeom(ids, r);
    if (!g) return null;
    const f = g.f;
    return { kind: 'arc', c: f.c, r: f.r, a1: f.t1, a2: f.t2, ccw: !!f.dir };
  }

  /**
   * Операция, пересоздающая геометрию (смещение, булевы, вырез, разбиение,
   * скругление): размеры, привязанные к старой геометрии, исчезают вместе с
   * ней. Поэтому снимаем привязки ДО операции и перепривязываем ПОСЛЕ —
   * размеры переживают изменение геометрии (AutoCAD DIMASSOC, итерация 28).
   *
   * @param {Function} fn операция над скетчем
   * @returns {{res:object, rb:{rebound:number, lost:Array}}}
   */
  function withDimRebind(fn) {
    const snap = captureDimRefs(sk);
    const res = fn();
    const rb = (res && res.ok) ? rebindDims(sk, snap) : { rebound: 0, lost: [] };
    return { res, rb };
  }

  /* --- параметризация: системные величины панели и авторазмеры --- */

  /** Параметры панели — «база размеров» (БАЗИС): ширина, высота, толщина.
   *  Ширина/Высота — ЖИВЫЕ (Ф2b): по текущему контуру скетча, а не по снимку
   *  на момент входа в 2D-режим. */
  function systemConsts() {
    const e = liveExt();
    return { 'Ширина': +e.w.toFixed(2), 'Высота': +e.h.toFixed(2), 'Толщина': +thick.toFixed(2) };
  }

  /** Константа (системная или пользовательская) с таким же значением — для привязки размера. */
  function constByValue(v) {
    const sys = systemConsts();
    for (const [name, val] of Object.entries(sys)) if (Math.abs(val - v) < 0.5) return { name, value: val };
    for (const c of constList(sk)) {
      if (!c || !c.name) continue;
      const val = Number(c.value);
      if (isFinite(val) && Math.abs(val - v) < 0.5) return { name: c.name, value: val };
    }
    return null;
  }

  /* --- авторазмеры по БАЗИС: цепочки к отверстиям + габаритные --- */

  const autoDimOpts = { ...AUTO_DIM_DEFAULTS };

  /**
   * Проставить размеры по БАЗИС. Прежние авторазмеры заменяются.
   * Цепочки к отверстиям — ближе к детали, габаритные — внешним уровнем.
   */
  function placeAutoDims() {
    const res = autoDims(sk, { ...autoDimOpts, face });
    if (!res.dims.length) { toast('Нет отверстий — цепочки строить нечего'); return 0; }
    sk.dims = (sk.dims || []).filter(d => !d || !d.auto);
    let maxId = 0;
    for (const d of sk.dims) if (d && d.id > maxId) maxId = d.id;
    for (const d of res.dims) { d.id = ++maxId; sk.dims.push(d); }
    draw();
    refreshPanel();
    return res.dims.length;
  }

  /** Убрать авторазмеры (обычные размеры остаются). */
  function clearAutoDims() {
    const before = (sk.dims || []).length;
    sk.dims = (sk.dims || []).filter(d => !d || !d.auto);
    const n = before - sk.dims.length;
    draw();
    refreshPanel();
    return n;
  }

  function autoDimCount() {
    return (sk.dims || []).filter(d => d && d.auto).length;
  }

  /**
   * Авторазмер: ведущий размер между двумя точками; если значение совпадает
   * с константой (в т.ч. с параметром панели) — размер привязывается к ней
   * и показывает её имя (БАЗИС: размер по параметру).
   */
  function autoDim(pa, pb) {
    const a = M.pointOf(sk, pa), b = M.pointOf(sk, pb);
    const len = usDist(a, b);
    if (!(len > 0.5)) return null;
    const bind = constByValue(len);
    M.addConstraint(sk, { type: 'distancePP', refs: [M.P(pa), M.P(pb)], value: len, driving: true });
    // подпись — по середине, с отступом от линии
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const off = 12;
    const mid = { x: (a.x + b.x) / 2 + nx * off, y: (a.y + b.y) / 2 + ny * off };
    const dim = {
      id: sk.dims.length + 1,
      constraint: sk.constraints.length,
      // точки измерения — чтобы размер можно было перестроить по геометрии
      p1: pa, p2: pb, axis: 'aligned',
      x: mid.x, y: mid.y, label: mid,
      text: bind ? bind.name : String(+len.toFixed(1))
    };
    if (bind) dim.expr = bind.name;
    sk.dims.push(dim);
    return dim;
  }

  function dimSelection() {
    const ents = selectedEntities();
    const ask = (defValue, at, make, format, refs) => {
      const s = screenOf(at);
      askValue({
        value: format ? format(defValue) : String(defValue),
        x: s.x,
        y: s.y,
        onCommit: (v, expr) => {
          if (v == null && !expr) return;
          let num = v;
          if (expr) {
            const ex = resolveExpressions(sk, systemConsts());
            try {
              num = evaluate(expr, n => (ex.values[n] != null ? ex.values[n] : NaN));
            } catch (e) { toast(e.message); return; }
            if (!isFinite(num)) { toast('Выражение не вычисляется'); return; }
          }
          M.addConstraint(sk, make(num));
          const dim = {
            id: sk.dims.length + 1,
            constraint: sk.constraints.length,
            // ссылки на измеряемую геометрию — размер перестраивается по ней
            ...(refs || {}),
            x: at.x, y: at.y, label: at,
            text: expr || (format ? format(num) : num)
          };
          if (expr) dim.expr = expr;
          sk.dims.push(dim);
          const r = solveNow([], { silent: true });
          if (!r.ok) toast('Размер не решается: ' + conflictNames(r.conflicts), 'err');
          draw();
        }
      });
    };

    if (ents.length === 1 && ents[0].type === 'line') {
      const e = ents[0], a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      ask(usDist(a, b), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        v => ({ type: 'length', refs: [M.E(e.id)], value: v, driving: true }),
        null, { p1: e.p1, p2: e.p2, axis: 'aligned' });
    } else if (ents.length === 1 && (ents[0].type === 'circle' || ents[0].type === 'arc')) {
      const e = ents[0], c = M.pointOf(sk, e.c);
      ask(e.r, { x: c.x, y: c.y },
        v => ({ type: 'radius', refs: [M.E(e.id)], value: v, driving: true }),
        v => 'R' + v, { ent: e.id });
    } else if (ents.length === 2 && ents.every(e => e.type === 'line')) {
      const [e1, e2] = ents;
      const d = (e) => { const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2); return { x: b.x - a.x, y: b.y - a.y }; };
      const u = d(e1), w = d(e2);
      const cur = Math.atan2(u.x * w.y - u.y * w.x, u.x * w.x + u.y * w.y) * 180 / Math.PI;
      ask(cur, M.pointOf(sk, e1.p1),
        v => ({ type: 'angle', refs: [M.E(e1.id), M.E(e2.id)], value: v * Math.PI / 180, driving: true }),
        v => v + '°', { e1: e1.id, e2: e2.id });
    } else {
      toast('Размер: выберите 1 линию, 1 круг/дугу или 2 линии');
    }
  }

  function circleFrom3(a, b, c) {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x, y, r: Math.hypot(a.x - x, a.y - y) };
  }

  function move(ev) {
    // панорамирование держим приоритет над курсором/привязкой
    if (state.pan) {
      const dx = ev.clientX - state.pan.x, dy = ev.clientY - state.pan.y;
      state.pan.x = ev.clientX; state.pan.y = ev.clientY;
      if (dx || dy) {
        view3d.pan(dx, dy, rw, rh);
        draw();
      }
      return;
    }
    const raw = localOf(ev);
    if (!raw) return;
    /* Привязки — только при МАНИПУЛЯЦИИ (Rhino/БАЗИС): активная команда
       (сессия), перетаскивание или выбранный инструмент построения/правки.
       На простое движение курсора привязка не считается и не рисуется —
       иначе маркеры точек, пунктирные направляющие выравнивания и пилюля
       координат преследуют курсор по холсту без всякого жеста. */
    const s = isManipulating() ? snapPoint(raw) : null;
    state.snap = s;
    // блок подсказки и параметров идёт за курсором (AutoCAD «динамический ввод»)
    {
      const sp = screenOf(raw);
      cmdBar.setCursor(sp.x, sp.y);
    }
    /* Сессия команды (Ф5а): динамический предпросмотр шага (OnDynamicDraw). */
    if (state.session && !state.session.done) {
      state.cursor = raw;
      state.session.cursor(s);
      draw();
      return;
    }
    /* Кромка (Ф6): ребро под курсором подсвечивается до клика. */
    if (state.tool === 'edge') {
      const he = pickEdgeAt(livePanel().contour.elems, raw, 14);
      const h = he >= 0 ? he : null;
      if (h !== state.hoverEdge) { state.hoverEdge = h; draw(); }
    }
    // узловая точка под курсором — подсветка (узел приоритетнее тела элемента)
    state.hoverGrip = (state.tool === 'select' && !state.drag)
      ? pickGrip(sk, state.sel, screenPos(ev), project, GRIP_PX)
      : null;
    if (state.drag) {
      if (state.drag.box) {
        state.selBox = { x0: state.drag.start.x, y0: state.drag.start.y, x1: raw.x, y1: raw.y };
        draw();
        return;
      }
      if (state.drag.gripTarget && state.drag.gripTarget.mode === 'arcApex') {
        /* РУЧКА ВЕРШИНЫ ДУГИ (итерация 46): тянем вершину — концы дуги на
           месте, дуга пересчитывается по трём точкам (начало, вершина,
           конец). Вершина перешла хорду — обход перевернулся, дуга стала
           противоположной четвертью (инверсия). */
        const t = state.drag.gripTarget;

        const e = M.entityOf(sk, t.entityId);
        const ap = t.apexId != null ? M.pointOf(sk, t.apexId) : null;
        const p1 = e ? M.pointOf(sk, e.p1) : null;
        const p2 = e ? M.pointOf(sk, e.p2) : null;
        if (e && ap && p1 && p2) {
          /* Привязка может держать вершину на месте: квадрантная привязка
             дуги (её собственные точки 0/90/180/270°) совпадает с вершиной,
             когда вершина стоит в квадранте. Тогда ведём вершину за курсором —
             иначе перетаскивание невозможно (привязка тянет обратно). */
          const stuck = Math.hypot(s.x - ap.x, s.y - ap.y) < 0.01;
          const at = stuck ? raw : s;
          /* СНАЧАЛА геометрия — потом движение вершины (F2): arcThrough3
             возвращает null, когда вершина на хорде (arc3.js:49). Раньше
             точка двигалась безусловно: вершина оказывалась вне дуги, а
             c/r/dir оставались прежними — инвариант «вершина на дуге»
             ломался, и следующее перетаскивание строило другую окружность. */
          const g = arcThrough3(p1, { x: at.x, y: at.y }, p2);
          if (g) {
            ap.x = at.x; ap.y = at.y;
            const c = M.pointOf(sk, e.c);
            if (c) { c.x = g.c.x; c.y = g.c.y; }
            e.r = g.r;
            e.dir = g.dir;
            solveNow();
            /* Решатель про вершину не знает: после расчёта пересчитываем
               ПРОИЗВОДНЫЕ величины дуг, у которых сдвинулись параметры
               (центр/радиус/направление выводятся из трёх точек). Старый
               syncArcApexes() пересчитывал вершину из c/r/dir — по старой
               модели, и это ломало инверсию при переходе через хорду. */
            M.syncArcDeriveds(sk, state.drag.stay0);
            state.drag.moved = true;
          } else if (!state.drag.arcApexWarned) {
            /* Вершина на хорде — дуга не определена: точку НЕ двигаем (иначе
               арка «уедет» без обратной связи) и сообщаем ОДИН раз за
               перетаскивание (иначе сообщение сыпалось бы на каждом
               mousemove). */
            state.drag.arcApexWarned = true;
            fail('Вершина на хорде — дуга не определена');
          }
        }
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'arcRadius') {
        /* Ручка «середина дуги» — радиус по курсору (solidcraft: концы дуги
           скользят по своим лучам от центра, углы сохраняются). */
        const t = state.drag.gripTarget;
        const c = M.pointOf(sk, t.centerId);
        if (c) {
          const r = Math.hypot(raw.x - c.x, raw.y - c.y);
          if (r > 0.05 && setArcRadius(t.entityId, r)) {
            solveNow();
            /* Радиус дуги с вершиной — производный: после расчёта приводим
               центр/радиус/направление к трём опорным точкам. */
            M.syncArcDeriveds(sk, state.drag.stay0);
            state.drag.moved = true;
          }
        }
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'radius') {
        // радиальная ручка окружности — меняем радиус
        const t = state.drag.gripTarget;
        const c = M.pointOf(sk, t.centerId);
        if (c) {
          const r = Math.hypot(raw.x - c.x, raw.y - c.y);
          if (r > 0.05 && setCircleRadius(t.entityId, r)) {
            solveNow();
            state.drag.moved = true;
          }
        }
      } else {
        /* узел тянется за курсором и МАГНИТИТСЯ к ближайшему узлу/точке:
           движение считаем по привязанной позиции курсора (s), а не по сырой (raw).
           Смещение отсчитываем от ИСХОДНОЙ позиции схваченного узла — иначе узел
           отставал от курсора на величину захвата. */
        const go = state.drag.grabOrig;
        const dx = go ? s.x - go.x : s.x - state.drag.start.x;
        const dy = go ? s.y - go.y : s.y - state.drag.start.y;
        const ids = state.drag.point != null ? [state.drag.point] : state.drag.ids;
        const grabbed = state.drag.grabIds || [];
        const targets = ids.map((pid, k) => {
          const o = state.drag.orig[k];
          const at = grabbed.includes(pid)
            ? { x: s.x, y: s.y }                                   // схваченный узел — точно в привязку
            : { x: (o ? o.x : s.x) + dx, y: (o ? o.y : s.y) + dy };  // остальные — на то же смещение
          return { id: pid, x: at.x, y: at.y };
        });
        const dr = solveDrag(targets, state.drag.stay0);
        if (dr && dr.folded && dr.folded.length) state.drag.folded = dr.folded;
        /* Параметры дуги сдвинулись — пересчитываем производные величины
           (центр/радиус/направление) из трёх точек. */
        M.syncArcDeriveds(sk, state.drag.stay0);
        state.drag.moved = true;
      }
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР (БАЗИС «фантом»): смещение и сопряжение показывают
       результат до подтверждения. */
    if (state.tool === 'offset' && state.offset) {
      state.cursor = raw;
      updateOffsetPreview(raw);
      draw();
      return;
    }
    if (state.tool === 'fillet' && state.fillet && state.fillet.ids.length === 2) {
      state.cursor = raw;
      updateFilletPreview(state.fillet, raw);
      draw();
      return;
    }
    /* Курсор выбирает одно из решений (вписанная/вневписанные) для окружности,
       касательной к трём сторонам (solidcraft circle.three_tangent, near). */
    if (state.tool === 'circle' && state.variant === 'circle3tan'
        && state.tan3 && state.tan3.lines.length === 3) {
      state.cursor = raw;
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР перемещения/поворота: после базовой точки объект
       едет за курсором (AutoCAD MOVE: base point → объект следует за курсором
       → клик фиксирует). Числовой ввод в панели параметров — параллельно. */
    if ((state.tool === 'move' || state.tool === 'rotate') && state.moveState && state.moveState.phase === 1) {
      const MV = state.moveState;
      if (state.tool === 'move') {
        const dx = s.x - MV.base.x, dy = s.y - MV.base.y;
        previewMove(MV, dx, dy);
        cmd.paramValue(`${dx.toFixed(2)} ${dy.toFixed(2)}`);
      } else {
        const a = Math.atan2(s.y - MV.base.y, s.x - MV.base.x) * 180 / Math.PI;
        previewRotate(MV, a);
        cmd.paramValue(a.toFixed(2));
      }
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР modify-операций (solidcraft: новые кривые рисуются
       сплошной линией 2.5 px цветом preview_sketch — preview.rs:875-899). */
    if (MOD_TOOLS.has(state.tool) && state.mod) {
      state.cursor = raw;
      updateModPreview(s);
      draw();
      return;
    }
    if (state.tool === 'split2' && state.split2 && state.split2.ent) {
      updateSplitPreview(raw);
      draw();
      return;
    }
    if (state.tool === 'fillet' && state.fillet && state.fillet.ids.length >= 2) {
      // предпросмотр дуги сопряжения: радиус — расстояние от угла до курсора
      const c0 = filletCornerPoint(state.fillet.ids);
      const r = c0 ? Math.max(0.5, Math.hypot(s.x - c0.x, s.y - c0.y)) : 0;
      state.previewShape = filletPreviewArc(state.fillet.ids, r);
      cmd.paramValue(r ? r.toFixed(2) : '', 'R');
    } else if (state.tool === 'rubber' && state.rubber) {
      const R = state.rubber;
      if (R.phase === 1) {
        R.live = {
          x0: Math.min(R.corner.x, s.x), y0: Math.min(R.corner.y, s.y),
          x1: Math.max(R.corner.x, s.x), y1: Math.max(R.corner.y, s.y)
        };
        state.preview = null;
      } else if (R.phase === 3) {
        state.preview = [R.base, { x: s.x, y: s.y }];
      } else state.preview = null;
    } else if (state.tool === 'cutout' && state.cutState && state.cutState.pts.length >= 1) {
      // предпросмотр выреза: ломаная до курсора + замыкание
      const c = state.cutState.pts;
      const poly = c.concat([{ x: s.x, y: s.y }]);
      state.preview = poly.concat([poly[0]]);
    } else if (state.tool === 'trim' && state.trim && state.trim.boundary != null) {
      // в режиме обрезки подсвечиваем элемент под курсором (что останется)
      const e = pickEntity(raw);
      state.hoverTrim = (e && e.id !== state.trim.boundary) ? e.id : null;
      /* КРАСНАЯ подсветка удаляемой части (solidcraft/FluidCAD: удаляемое
         показывают красным до подтверждения). Остаётся та часть, по которой
         кликнули (БАЗИС §9.2.14). */
      state.trimGhost = (e && e.id !== state.trim.boundary)
        ? removedPartByBoundary(sk, e.id,
          (state.trim.boundaryIds && state.trim.boundaryIds.length) ? state.trim.boundaryIds : state.trim.boundary,
          raw, { keep: state.trim.keep })
        : null;
    } else if (state.tool === 'extend' && state.tmp.length === 2) {
      /* Фантом продления: показываем, куда растянется конец элемента
         (solidcraft preview). Пробуем оба конца — берём тот, что тянется. */
      const e = pickEntity(raw);
      const first = state.tmp[1];
      const end = state.extendEnd == null ? 1 : state.extendEnd;
      state.extendGhost = (e && first && e.id !== first.id)
        ? (extendPreview(sk, first.id, end, e.id) || extendPreview(sk, first.id, end ? 0 : 1, e.id))
        : null;
    } else if (state.tmp.length) {
      const a = state.tmp[state.tmp.length - 1];
      const cur = { x: s.x, y: s.y };
      const T = state.tool, V = state.variant || '';
      state.preview = [a, cur];
      state.previewShape = null;
      state.previewPolys = null;

      /* --- ghost-превью до клика: видно будущий результат, а не только линию --- */
      if (T === 'circle' && V === 'circle3pt') {
        if (state.tmp.length >= 2) {
          const cc = circumcircle3(state.tmp[0], state.tmp[1], cur);
          if (cc) { state.previewShape = { kind: 'circle', c: { x: cc.x, y: cc.y }, r: cc.r }; state.preview = null; }
          else state.preview = [state.tmp[0], state.tmp[1], cur];
        }
      } else if (T === 'circle' && V === 'circle2pt') {
        const c = { x: (state.tmp[0].x + cur.x) / 2, y: (state.tmp[0].y + cur.y) / 2 };
        const r = Math.hypot(cur.x - state.tmp[0].x, cur.y - state.tmp[0].y) / 2;
        if (r > 0.05) { state.previewShape = { kind: 'circle', c, r }; state.preview = null; }
      } else if (T === 'arc' && V === 'arc3pt') {
        if (state.tmp.length >= 2) {
          const g = arcThrough3(state.tmp[0], state.tmp[1], cur);
          if (g) {
            state.previewShape = {
              kind: 'arc', c: { x: g.c.x, y: g.c.y }, r: g.r,
              a1: state.tmp[0], a2: cur, ccw: g.dir
            };
            state.preview = null;
          } else state.preview = [state.tmp[0], state.tmp[1], cur];
        } else state.preview = [state.tmp[0], cur];
      } else if (T === 'rect' && V === 'rect3pt') {
        if (state.tmp.length >= 2) {
          const g = FAM.rectThreePoint(state.tmp[0], state.tmp[1], cur);
          if (g) state.preview = g.pts.concat([g.pts[0]]);
          else state.preview = [state.tmp[0], state.tmp[1], cur];
        } else state.preview = [state.tmp[0], cur];
      } else if (T === 'rect' && (state.tmp.length === 1 || (V === 'rectRounded' && state.tmp.length >= 2))) {
        const b = state.tmp.length >= 2 ? state.tmp[1] : cur;
        state.preview = [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }, { x: a.x, y: a.y }];
      } else if (T === 'slot') {
        if (V === 'slotArc3pt') {
          if (state.tmp.length >= 3 && state.arcSlot) {
            const g = state.arcSlot;
            state.previewPolys = slotPreviewPolys(FAM.slotArc(g.centre, g.r, g.a1, g.a2, 10, g.dir));
            state.preview = null;
          } else if (state.tmp.length >= 2) {
            const g = FAM.arcThrough3(state.tmp[0], state.tmp[1], cur);
            if (g) {
              state.previewShape = { kind: 'arc', c: { x: g.centre.x, y: g.centre.y }, r: g.r, a1: state.tmp[0], a2: cur, ccw: g.dir };
              state.preview = null;
            } else state.preview = [state.tmp[0], state.tmp[1], cur];
          }
        } else if (V === 'slotArcCenter') {
          if (state.tmp.length >= 2) {
            const c = state.tmp[0], st = state.tmp[1];
            const r = Math.hypot(st.x - c.x, st.y - c.y);
            const a1 = Math.atan2(st.y - c.y, st.x - c.x);
            state.previewPolys = slotPreviewPolys(FAM.slotArc(c, r, a1, a1 + Math.PI / 2, 10, true));
            state.preview = null;
          }
        } else {
          const g = V === 'slotOverall' ? FAM.slotOverall(state.tmp[0], cur, 10)
            : V === 'slotCenterPoint' ? FAM.slotCenterPoint(state.tmp[0], cur, 10)
              : FAM.slotStadium(state.tmp[0], cur, 10);
          if (g) { state.previewPolys = slotPreviewPolys(g); state.preview = null; }
        }
      } else if (T === 'polygon') {
        const PV = state.variant || 'polyInscribed';
        if (PV === 'polyEdge' && state.tmp.length >= 2) {
          const pts = FAM.polygonPoints('edge', { p0: state.tmp[0], p1: state.tmp[1], sides: 6 });
          if (pts) state.preview = pts.concat([pts[0]]);
        } else if (PV !== 'polyEdge') {
          const rr = Math.hypot(cur.x - state.tmp[0].x, cur.y - state.tmp[0].y);
          const pts = FAM.polygonPoints(PV === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
            { center: state.tmp[0], radius: rr, sides: 6 });
          if (pts) { state.preview = pts.concat([pts[0]]); state.previewShape = null; }
        }
      } else if (T === 'polyline' || T === 'spline') {
        state.preview = state.tmp.concat([cur]);
      }

      // предпросмотр фигуры: окружность / эллипс / дуга
      if (T === 'circle' && V !== 'circle2pt' && V !== 'circle3pt' && state.tmp.length === 1) {
        const r = Math.hypot(s.x - a.x, s.y - a.y);
        state.previewShape = r > 0.05 ? { kind: 'circle', c: { x: a.x, y: a.y }, r } : null;
        cmd.paramValue(r > 0.05 ? r.toFixed(2) : '');
      } else if (T === 'ellipse' && state.tmp.length === 1) {
        const rx = Math.abs(s.x - a.x), ry = Math.abs(s.y - a.y);
        state.previewShape = (rx > 0.5 && ry > 0.5) ? { kind: 'ellipse', c: { x: a.x, y: a.y }, rx, ry } : null;
        cmd.paramValue(rx > 0.5 && ry > 0.5 ? `${rx.toFixed(1)}×${ry.toFixed(1)}` : '');
      } else if (T === 'arc' && V !== 'arc3pt' && state.tmp.length === 1) {
        const r = state.arcRadius || Math.hypot(s.x - a.x, s.y - a.y);
        const c = arcCenterAt(a, { x: s.x, y: s.y }, r);
        state.previewShape = c
          ? { kind: 'arc', c: { x: c.x, y: c.y }, r, a1: { x: a.x, y: a.y }, a2: { x: s.x, y: s.y }, ccw: true }
          : null;
        cmd.paramValue(r > 0.05 ? r.toFixed(2) : '');
      } else if (T === 'line' && state.tmp.length === 1) {
        cmd.paramValue(usDist(a, { x: s.x, y: s.y }).toFixed(2));
      }
    } else { state.preview = null; state.previewShape = null; state.previewPolys = null; }
    draw();
  }

  function up(ev) {
    if (state.pan) {
      // ПКМ-клик (без перетаскивания) — контекстное меню (итерация 45);
      // ПКМ-перетаскивание — панорама (как в CAD).
      const p = state.pan;
      state.pan = null;
      if (p.btn === 2 && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) {
        openCtxMenuAt(ev.clientX, ev.clientY);
      }
      return;
    }
    if (!state.drag) return;
    if (state.drag.box) {
      const d = state.drag;
      const b = state.selBox;
      state.drag = null;
      state.snapExclude = null;
      state.selBox = null;
      if (b) {
        const w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
        if (d.grips && state.nodeEdit) {
          // рамка в режиме узлов выбирает УЗЛЫ (узлы — точки: «в окне» и «через» совпадают)
          const gs = gripsInBox(sk, [...state.nodeEdit.ids], b);
          const ne = state.nodeEdit;
          if (d.ctrl) for (const g of gs) ne.sel.delete(gripId(g));
          else if (d.shift) for (const g of gs) ne.sel.add(gripId(g));
          else { ne.sel.clear(); for (const g of gs) ne.sel.add(gripId(g)); }
        } else if (w < 1e-6 && h < 1e-6) {
          // клик по пустому месту без рамки — снять выделение
          if (!d.shift && !d.ctrl) { state.sel.clear(); state.selGranular = false; }
    refreshSelectionInfo();
        } else {
          const a = project({ x: b.x0, y: b.y0 }), c = project({ x: b.x1, y: b.y1 });
          const mode = c.x >= a.x ? 'window' : 'crossing';
          /* РАМКА ПО ЕДИНИЦАМ (итерация 44): по умолчанию выбирается сущность
             (контур/операция/цепочка) целиком; Ctrl+Shift — посегментно,
             рамка по элементам. */
          const granular = !!(d.ctrl && d.shift);
          state.selGranular = granular;
          const ids = granular
            ? selectInBoxLocal(b, mode)
            : boxSelectUnits(sk, b, mode).filter(e => isSolid(e)).map(e => e.id);
          state.sel = applyBoxSelection(state.sel, ids,
            d.ctrl && !d.shift ? 'remove' : d.shift && !d.ctrl ? 'add' : 'replace');
        }
      }
      hist.sync();
      draw();
      return;
    }
    const moved = state.drag.moved;
    const folded = state.drag.folded || [];
    const dragIds = state.drag.ids && state.drag.ids.length
      ? state.drag.ids.slice()
      : (state.drag.point != null ? [state.drag.point] : []);
    state.drag = null;
    state.snapExclude = null;
    /* СКЛЕЙКА совпавших точек (FluidCAD §4.14): узел, опущенный на другой узел,
       становится с ним ОДНОЙ точкой — контур без «шва». Склеиваются только
       кластеры, которых касается перенесённый узел. */
    let welded = 0;
    if (moved && dragIds.length) {
      welded = M.weldPoints(sk, undefined, new Set(dragIds)).merged;
    }
    /* Финальный расчёт после перетаскивания (F3): решатель прогоняется ещё
       раз и может сдвинуть дуги — тогда вершины надо пересчитать, иначе
       они остались бы на старых местах (решатель про вершину не знает). */
    /* Финальный расчёт после перетаскивания: снимок позиций ДО расчёта —
       по нему поймём, у каких дуг сдвинулись параметры. */
    const before = snapPoints();
    const rs = solveNow([], { silent: true });
    M.syncArcDeriveds(sk, before);
    if (welded) toast('Склеено совпавших точек: ' + welded, 'ok');
    // ограничения не выполнены — говорим об этом, а не теряем правку молча
    // (сообщение о сложении важнее склейки — идёт последним)
    if (moved && folded && folded.length) {
      toast('Угол сложился — перемещение отменено: ' + conflictNames(folded), 'err');
    } else if (moved && rs && !rs.ok) {
      toast('Ограничения конфликтуют — узел перемещён частично: ' + conflictNames(rs.conflicts), 'info');
    }
    hist.sync();
    draw();
  }

  /** Отбор сущностей рамкой: 'window' — целиком внутри, 'crossing' — пересекает. */
  function selectInBoxLocal(box, mode) {
    return selectInBox(sk, box, mode, e => isSolid(e));
  }

  /* Хоткеи инструментов/ограничений/действий/панелей — из единого реестра
     (commands.js: hotkeyIndex). Раньше здесь были три таблицы (TOOL_KEYS,
     SHIFT_TOOLS, CONS_KEYS), расходившиеся с подписями палитры. */

  /* Символы, которыми вводят ЧИСЛО в поле параметра (цифры и десятичный
     разделитель — «,» в русской раскладке). */
  const NUM_KEY = /^[0-9.,]$/;
  const CYR = {
    a: 'ф', b: 'и', c: 'с', d: 'в', e: 'у', f: 'а', g: 'п', h: 'р', i: 'ш', j: 'о',
    k: 'л', l: 'д', m: 'ь', n: 'т', o: 'щ', p: 'з', q: 'й', r: 'к', s: 'ы', t: 'е',
    u: 'г', v: 'м', w: 'ц', x: 'ч', y: 'н', z: 'я'
  };
  /** Клавиша совпадает с латинской буквой или с её аналогом в русской раскладке. */
  const keyIs = (ev, letter) => {
    const k = String(ev.key || '').toLowerCase();
    return k === letter || k === CYR[letter];
  };
  /** Латинская буква нажатой клавиши (учёт русской раскладки) или null. */
  const letterOf = ev => {
    for (const letter of Object.keys(CYR)) if (keyIs(ev, letter)) return letter;
    return null;
  };
  /** Нормализованный хоткей события: 'x' / 'shift+x' ( commands.js: entryForHotkey ). */
  const hotkeyOf = ev => {
    const letter = letterOf(ev);
    if (!letter) return null;
    return ev.shiftKey ? 'shift+' + letter : letter;
  };

  /**
   * Диспетчер по реестру: инструмент / ограничение / действие / панель.
   * @returns {boolean} событие обработано
   */
  function runRegistryEntry(e) {
    if (!e) return false;
    if (e.kind === 'tool') { setTool(e.tool || e.id); return true; }
    if (e.kind === 'constraint') { applyConstraint(e.id, e.arity); return true; }
    if (e.kind === 'panel') { openSketchPanel(e.id); return true; }
    if (e.kind === 'action') {
      if (e.id === 'tangent') applyTangency();
      else if (e.id === 'unconstrain') removeConstraintsOnSelection();
      else if (e.id === 'dims') {
        const n = placeAutoDims();
        toast(n ? 'Размеров поставлено: ' + n : 'Размеры не поставлены', n ? 'ok' : 'info');
        togglePanel('dims');
      }
      return true;
    }
    return false;
  }

  function key(ev) {
    if (!editable) return;
    // поля ввода перехватывают клавиши первыми — иначе Esc закрыл бы весь режим
    const tg = ev.target;
    const isField = !!(tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable));
    /* Цифровой ввод при активном параметре уходит В ПОЛЕ параметра, а не в
       командную строку и не в палитру команд 3D (AutoCAD: цифра задаёт текущий
       параметр). Без этого «10» превращалось в команду и значение ввести было
       невозможно. */
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && NUM_KEY.test(ev.key || '')) {
      const inCmdLine = !!(tg && tg.classList && tg.classList.contains('rcad-cmd-line'));
      if (!isField || inCmdLine) {
        if (cmdBar.insertParam(ev.key)) {
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      }
    }
    if (isField) return;
    /* TAB / SHIFT+TAB — переход по ОПЦИЯМ КОМАНДЫ (AutoCAD: опции команды
       перебираются клавишей Tab; Shift+Tab — обратно). Работает, когда фокус
       на холсте: поля параметров (R, сторона, режим, …) подхватывают фокус по
       очереди. */
    if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      ev.stopPropagation(); ev.preventDefault();
      cmdBar.cycleParams(ev.shiftKey ? -1 : 1);
      return;
    }
    // история: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z)
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      const hk = String(ev.key || '').toLowerCase();
      if (hk === 'z') { ev.stopPropagation(); ev.preventDefault(); if (ev.shiftKey) hist.redo(); else hist.undo(); return; }
      if (hk === 'y') { ev.stopPropagation(); ev.preventDefault(); hist.redo(); return; }
      // Ctrl+A — «выделить всё» (БАЗИС §5.9)
      if (hk === 'a' && !ev.shiftKey) { ev.stopPropagation(); ev.preventDefault(); selectAll(); return; }
      // Ctrl+S в 2D-режиме: ПРАВКИ ПРИМЕНЯЮТСЯ к детали, редактор закрывается.
      // ФАЙЛ НЕ ПИШЕТСЯ — выгрузка model.xml это отдельное действие в 3D-режиме
      // (Ctrl+S / «Сохранить в файл»). Раньше кнопка/хоткей чертежа выбрасывали
      // файл без спроса (жалоба пользователя).
      if (hk === 's' && !ev.shiftKey) {
        ev.stopPropagation(); ev.preventDefault();
        saveModel();
        return;
      }
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    if (ev.key === 'Escape') {
      ev.stopPropagation(); ev.preventDefault();
      // Esc: сначала отменяем текущий шаг команды, потом — инструмент,
      // потом — выделение, и только затем закрываем редактор.
      if (state.tmp.length || state.pick != null || state.rubber || state.drag
        || (state.session && state.session.idx > 0)
        || (state.moveState && state.moveState.phase === 1)
        || (state.mod && state.mod.phase > 0)) {
        cancelStep();
        toast('Шаг отменён');
        return;
      }
      if (state.nodeEdit) {
        exitNodeEdit();
        toast('Режим узлов выключен', 'ok');
        return;
      }
      if (state.tool !== 'select') {
        cancelCommand();
        toast('Команда отменена', 'ok');
        return;
      }
      if (state.sel.size) {
        state.sel.clear();
        state.selGranular = false;
        setActiveEntity('contour:0');   // снятие выделения — возврат к контуру детали
        draw(); refreshSelectionInfo(); toast('Выделение снято', 'ok'); return;
      }
      cancel();
      return;
    }
    // SPACE — переключить сторону (лицевая ↔ обратная): данные те же, меняется камера и набор правки
    if (ev.key === ' ' || ev.code === 'Space') {
      ev.stopPropagation(); ev.preventDefault();
      setFace(face === 'top' ? 'bottom' : 'top');
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'join') {
      ev.stopPropagation();
      applyJoin();
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'split2' && state.split2 && state.split2.phase === 3) {
      ev.stopPropagation();
      const S = state.split2;
      const e = M.entityOf(sk, S.ent);
      const arc = S.arcs ? S.arcs.list[S.arcs.hot] : null;
      if (!e || !arc) { fail('Укажите дугу окружности'); return; }
      const nid = circleToArc(sk, e, arc);
      resetSplit2();
      clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
      toast(nid ? 'Окружность заменена дугой' : 'Не удалось заменить окружность дугой', nid ? 'ok' : 'err');
      return;
    }
    /* Enter — завершить многошаговый ввод сессии (ломаная/сплайн). */
    if (ev.key === 'Enter' && state.session && state.session.enter()) {
      ev.stopPropagation();
      draw();
      return;
    }
    if (ev.key === 'Enter' && (state.tool === 'polyline' || state.tool === 'spline') && state.tmp.length > 1) {
      ev.stopPropagation();
      finishChain();
      draw();
      return;
    }
    /* Enter в modify-операции: конец выбора объектов; для прямоугольного
       массива — направление по умолчанию (ось X скетча). */
    if (ev.key === 'Enter' && MOD_TOOLS.has(state.tool) && state.mod) {
      const MS = state.mod;
      if (MS.phase === 0) {
        MS.ids = [...state.sel];
        if (!MS.ids.length) { fail('Сначала выберите объекты'); return; }
        MS.phase = 1;
        cmd.set(1, modPrompt(MS));
        draw(); return;
      }
      if (MS.phase === 1 && state.tool === 'pattern' && state.variant !== 'patternCirc') {
        MS.p2 = { x: MS.base.x + 1, y: MS.base.y };
        MS.phase = 3;
        setupPatternParams(MS);
        draw(); return;
      }
    }
    if (ev.key === 'Enter' && state.tool === 'dim' && state.dimChainMode && state.dimChainMode !== 'single' && state.tmp.length > 1) {
      ev.stopPropagation();
      buildDimChain();
      draw();
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'cutout' && state.cutState && state.cutState.pts.length >= 3) {
      ev.stopPropagation();
      commitCutout(state.cutState.pts);
      draw();
      return;
    }
    // --- навигация вида ---
    if (ev.key === 'Home') { ev.stopPropagation(); fitAll(); return; }
    if (ev.key === '+' || ev.key === '=' || ev.code === 'NumpadAdd') {
      ev.stopPropagation();
      view3d.zoomAt(area.x + area.w / 2, area.y + area.h / 2, 1 / 1.25, rw, rh);
      draw();
      return;
    }
    if (ev.key === '-' || ev.code === 'NumpadSubtract') {
      ev.stopPropagation();
      view3d.zoomAt(area.x + area.w / 2, area.y + area.h / 2, 1.25, rw, rh);
      draw();
      return;
    }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.stopPropagation();
      const step = ev.shiftKey ? 120 : 40;
      const dx = ev.key === 'ArrowLeft' ? step : ev.key === 'ArrowRight' ? -step : 0;
      const dy = ev.key === 'ArrowUp' ? step : ev.key === 'ArrowDown' ? -step : 0;
      view3d.pan(dx, dy, rw, rh);
      draw();
      return;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.nodeEdit && state.nodeEdit.sel.size) {
      ev.stopPropagation();
      removeSelectedNodes();
      return;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.sel.size) {
      ev.stopPropagation();
      for (const id of state.sel) M.removeEntity(sk, id);
      state.sel.clear();
      state.selGranular = false;
      refreshSelectionInfo();
      solveNow();
      draw();
      return;
    }
    // Shift+H — показывать глифы ограничений всегда
    if (ev.shiftKey && keyIs(ev, 'h')) {
      ev.stopPropagation();
      state.showConstr = !state.showConstr;
      draw();
      return;
    }
    /* Хоткеи — из единого реестра (commands.js): инструменты, ограничения,
       действия, панели. Один индекс для Shift- и без-Shift веток. */
    const hk = hotkeyOf(ev);
    if (hk && runRegistryEntry(entryForHotkey(hk))) {
      ev.stopPropagation();
      return;
    }
  }

  function finishChain(ptsIn) {
    const pts = ptsIn || state.tmp;
    state.tmp = [];
    state.preview = null;
    if (pts.length < 2) return;
    if (state.tool === 'polyline') {
      const ids = pts.map(p => usePoint(p));
      for (let i = 1; i < ids.length; i++) {
        const id = M.addLine(sk, ids[i - 1], ids[i]);
        if (state.autoAxis) inferAxis(pts[i - 1], pts[i], id);
      }
    } else {
      M.addSpline(sk, pts.map(p => usePoint(p)), false);
    }
    solveNow();
  }

  function dbl(ev) {
    if (state.tool === 'select') {
      // двойной клик — режим редактирования узлов (AutoCAD NODE, SolidWorks)
      const raw = localOf(ev);
      const e = raw ? pickEntity(raw) : null;
      if (e) {
        enterNodeEdit(e.id);
        toast('Режим узлов: рамка — выбрать узлы, клик по ребру — вставить вершину, Del — удалить', 'info');
      }
      return;
    }
    if (state.tool !== 'polyline' && state.tool !== 'spline') return;
    ev.preventDefault();
    finishChain();
    draw();
  }

  function wheel(ev) {
    ev.preventDefault();
    const r = cv.getBoundingClientRect();
    const px = ev.clientX - r.left, py = ev.clientY - r.top;
    // колесо вверх — приблизить (factor < 1 — отдалить)
    const factor = ev.deltaY > 0 ? 1 / 1.12 : 1.12;
    // зум ведёт камеру 3D; точка под курсором остаётся на месте
    view3d.zoomAt(px, py, factor, rw, rh);
    draw();
  }

  const onResize = () => { resize(); draw(); };
  const onTheme = () => { readTheme(); gridPatKey = ''; draw(); };
  window.addEventListener('bv-theme', onTheme);
  addEventListener('resize', onResize);
  // панели открыли/скрыли → зона чертежа изменилась (пересчитываем)
  const offLayout = onLayout(() => { resize(); draw(); });
  deps.renderer.domElement.addEventListener('pointerdown', down);
  deps.renderer.domElement.addEventListener('pointermove', move);
  deps.renderer.domElement.addEventListener('pointerup', up);
  deps.renderer.domElement.addEventListener('dblclick', dbl);
  deps.renderer.domElement.addEventListener('wheel', wheel, { passive: false });
  // Не даём браузеру уводить фокус с инлайн-поля ввода на холст (иначе
  // введённое значение теряется — «инструмент не работает»).
  deps.renderer.domElement.addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); }, true);
  document.addEventListener('keydown', key, true);
  // нажатые клавиши — для горячих привязок (Alt/Ctrl/F8)
  addEventListener('keydown', ev => {
    state.keys.add(ev.key);
    // F9 (SNAP OVERRIDE) — индикатор в строке состояния
    if (ev.key === 'F9') draw();
  }, true);
  addEventListener('keyup', ev => {
    state.keys.delete(ev.key);
    if (ev.key === 'F9') draw();
  }, true);
  addEventListener('blur', () => state.keys.clear());

  /* --- палитра инструментов --- */

  /* Арности ограничений — из реестра (commands.js: CONSTRAINTS). */
  const CONS_ARITY = Object.fromEntries(CONSTRAINTS.map(c => [c.id, c.arity]));

  /** Варианты семейства для инструмента (solidcraft sketch_families.rs). */
  function variantsForTool(id) {
    // «Назначить сущность»: варианты — допустимые виды операции (по геометрии)
    if (id === 'assign' && state.assign) {
      return state.assign.kinds.map(k => ({ id: k, title: kindLabel(k) }));
    }
    const CMD = COMMANDS.find(c => c.tool === id);
    return CMD ? variantsOf(CMD) : null;
  }

  /* КАРТОЧКА «SKETCH OPTIONS» (solidcraft: панель опций эскиза) —
     варианты семейства кнопками, тип линии, полоса степеней свободы. */
  const optCard = createOptionsCard(root, {
    onVariant: id => {
      if (state.tool === 'assign' && state.assign) {
        state.assign.kind = id;
        state.assign.params = defaultAssignParams(id, state.assign.ents);
        state.variant = id;
        setupAssignParams();
        draw();
        /* НОВЫЙ «ПАЗ С ПРОФИЛЕМ»: редактор сечения открывается сразу
           (спека §4.7) — сечение рисуется до создания операции. */
        if (id === 'profileGroove') {
          state.sectionPending = null;
          openSectionEditor(null);
        }
        return;
      }
      setTool(state.tool, id); draw();
    },
    onLineType: t => {
      state.lineType = t;
      if (t === 'infinite') { setTool('xline'); toast('Бесконечная прямая'); }
      draw();
    }
  });

  const palette = createPalette(paletteEl, {
    groups: sketchPaletteGroups({ canEdit: editable }),
    // семейство вариантов: solidcraft (sketch_families.rs) — у команды с
    // вариантами их список показывается шевроном, запоминается последний
    variantsOf: id => variantsForTool(id),
    onSelect: (item, variantId) => {
      const id = item.id;
      /* ЦЕЛЬ «СЕЧЕНИЕ»: инструменты рисуют в панели сечения (палитра одна) */
      if (state.target === 'section' && SECTION_TOOL_IDS.has(id)) {
        if (sectionEditor) {
          sectionEditor.setTool(id);
          palette.setActive(id);
        }
        return;
      }
      if (id === 'details' || id === 'ops' || id === 'expressions' || id === 'edges'
        || id === 'contour' || id === 'edit' || id === 'mat' || id === 'furn' || id === 'gaps'
        || id === 'cons' || id === 'entities') {
        openSketchPanel(id);
        return;
      }
      if (id === 'dims') {
        // «Размеры»: ставим размеры по правилам БАЗИС и открываем панель настроек
        const n = placeAutoDims();
        toast(n ? 'Размеров поставлено: ' + n : 'Размеры не поставлены', n ? 'ok' : 'info');
        togglePanel('dims');
        return;
      }
      if (id === 'unconstrain') {
        removeConstraintsOnSelection();
        return;
      }
      if (id === 'tangent') {
        applyTangency();
        return;
      }
      if (id in CONS_ARITY) {
        applyConstraint(id, CONS_ARITY[id]);
        return;
      }
      if (id === 'dim') {
        // параметричный размер: выбираем точки/элементы кликами по холсту
        setTool(id);
        return;
      }
      setTool(id, variantId);
    }
  });

  /* Исходная доступность кнопок палитры (для восстановления при смене цели):
     при !editable инструменты детали выключены, и гашение по цели не должно
     их «оживить». */
  const paletteBase = new Map([...palette.buttons].map(([id, b]) => [id, !!b.disabled]));

  /* Инструменты, доступные в цели «Сечение» (спека §4.3–4.4): геометрия и выбор. */
  const SECTION_TOOL_IDS = new Set(['select', 'line', 'polyline', 'rect', 'circle',
    'arc', 'slot', 'polygon', 'ellipse', 'spline']);

  /**
   * Активная цель: «Деталь» или «Сечение» (спека §4.4 — следует за последним кликом).
   * В цели «Сечение» инструменты детали гасятся, палитра общая.
   */
  function setTarget(t) {
    const target = t === 'section' ? 'section' : 'detail';
    if (state.target === target) return;
    state.target = target;
    applyTargetPalette();
    /* ВЕРНУЛИСЬ К ДЕТАЛИ: активный инструмент палитры — инструмент детали
       (иначе «Прямоугольник» остался бы подсвечен, хотя рисование идёт
       в панели сечения, а чертёж детали живёт в режиме «Выбор»). */
    if (target === 'detail') palette.setActive(state.tool || 'select');
    updateTargetHint();
    syncSectionEnabled();
    draw();
  }

  /**
   * Гашение инструментов детали в цели «Сечение».
   *
   * paletteBase хранит ДИЗАБЛ-состояние кнопки (b.disabled), а setEnabled(id, on)
   * ждёт ВКЛ-состояние (b.disabled = !on). Поэтому бит инвертируем: иначе в цели
   * «Деталь» гасились бы ВСЕ кнопки (инструменты детали должны работать).
   */
  function applyTargetPalette() {
    const sec = state.target === 'section';
    for (const [id] of palette.buttons) {
      const baseEnabled = !paletteBase.get(id);
      palette.setEnabled(id, sec ? (SECTION_TOOL_IDS.has(id) && baseEnabled) : baseEnabled);
    }
  }

  /** Подсказка о цели — в командной строке 2D-режима.
   *  cmd.set(null, …) — не сбрасывать шаг идущей многошаговой команды. */
  function updateTargetHint() {
    if (state.target === 'section') {
      cmd.set(null, 'Цель: Сечение — рисуем сечение; клик по чертежу — вернуться к детали');
    } else if (state.tool && state.tool !== 'select') {
      cmd.set(null, toolStep(state.tool, cmd.step || 0));
    } else {
      cmd.set(null, 'Цель: Деталь');
    }
  }

  function setTool(t, variantId) {
    // открытое поле значения закрываем — иначе оно «съедает» следующие клики
    if (activeEditor && activeEditor.input && activeEditor.input.isConnected) {
      activeEditor.cancel();
    }
    activeEditor = null;
    state.tool = t;
    // инструменты по рёбрам работают с посегментным выбором (итерация 44)
    if (EDGE_TOOLS.has(t)) edgesHint();
    // вариант построения: у команды бывает несколько способов (arc2pt/arc3pt/…)
    const CMD = COMMANDS.find(c => c.tool === t);
    state.variant = null;
    if (CMD) {
      const list = variantsOf(CMD);
      // без явного варианта — последний использованный (solidcraft: Choices)
      const mem = lastVariant(t);
      const cur = (variantId && list.some(v => v.id === variantId)) ? variantId
        : (mem && list.some(v => v.id === mem) ? mem : list[0].id);
      state.variant = cur;
      rememberVariant(t, cur);
      cmd.setVariants(list.map(v => ({ id: v.id, title: v.title })), cur, id => setTool(t, id));
    } else {
      cmd.setVariants(null);
    }
    // размер: вариант команды = тип размера (dimlinear/dimaligned/dimradius/dimdiameter/dimangle)
    if (t === 'dim') {
      const byVariant = { dimlinear: 'linear', dimaligned: 'aligned', dimradius: 'radius', dimdiameter: 'diameter', dimangle: 'angle' };
      state.dimType = byVariant[state.variant] || state.dimType || 'linear';
    }
    state.tmp = [];
    state.preview = null;
    state.previewPolys = null;
    state.pick = null;          // первый контур булевой операции — с новым инструментом сбрасывается
    state.rubber = null;        // состояние «резиновой нити»
    state.fillet = { ids: [], side: 'in', mode: 'both', which: 'a' };// сопряжение: элементы + сторона/режим
    state.trim = { boundary: null, boundaryIds: null, keep: 'under' };// граница обрезки (элемент или весь контур) + режим «оставляемые части»
    state.join = { ids: [] };   // элементы для соединения (JOIN)
    state.explode = null;       // контур для разрыва (EXPLODE)
    state.dimState = { picks: [] };// параметричный размер — выбор объектов
    state.dimChainMode = 'single';// единичный размер / цепочка / от базы
    state.previewShape = null;  // предпросмотр фигуры
    state.arcRadius = 0;
    state.hoverTrim = null;     // подсветка элемента в режиме обрезки
    state.hoverEdge = null;     // подсветка ребра в режиме «Кромка» (Ф6)
    state.trimGhost = null;      // красная подсветка удаляемой части
    state.extendGhost = null;    // фантом продления
    state.split2 = { ent: null, pts: [], phase: 0, arcs: null, preview: null };
    state.tan3 = null;          // касательная к трём сторонам — собранные стороны
    // незафиксированный предпросмотр перемещения/поворота — откатываем
    if (state.moveState && state.moveState.phase === 1) revertMove();
    // выделение НЕ сбрасываем — переключение инструмента не должно терять его
    palette.setActive(t);
    cmd.begin(t, 0);
    /* Сессия команды (Ф5а): migrated-инструменты получают очередь промптов
       GetPoint; для остальных startSketchSession вернёт null (легаси-путь). */
    state.session = startSketchSession(t, state.variant, sketchSessionCtx());
    if (MOD_TOOLS.has(t)) {
      // modify-операция (solidcraft Mod): предустановленная выборка — с неё начинаем
      state.mod = newModState();
      state.modGhost = null;
      cmd.set(state.mod.ids.length ? 1 : 0, modPrompt(state.mod));
    }
    if (t === 'move' || t === 'rotate') {
      // предустановленная выборка — сразу шаг «базовая точка»
      state.moveState = newMoveState();
      cmd.set(state.moveState.ids.length ? 1 : 0,
        state.moveState.ids.length ? 'Укажите базовую точку'
          : (t === 'move' ? 'Укажите объекты для перемещения' : 'Укажите объекты для поворота'));
    }
    if (t === 'fillet') {
      setupFilletParams();
    }
    if (t === 'assign') {
      state.assign = null;
      cmd.set(0, 'Укажите окружность или контур — назначить операцией');
    }
    if (t === 'join') {
      state.join = { ids: [...state.sel] };
      cmd.set(state.join.ids.length ? 1 : 0,
        'Укажите элементы для соединения (Shift — добавить/снять), Enter — соединить');
    }
    if (t === 'explode') {
      cmd.set(0, 'Укажите контур: разорвать на отдельные элементы');
    }
    if (t === 'trim') {
      state.trim = { boundary: null, keep: 'under' };
      setupTrimParams();
      cmd.set(0, 'Укажите объект: сначала граница, затем оставляемая часть');
    }
    if (t === 'edge') {
      // материал/толщина/ширина кромки — по последней назначенной (БАЗИС §9.1)
      const last = (state.butts && state.butts[state.butts.length - 1]) || {};
      state.edgeMat = state.edgeMat || last.mat || 'Кромка 1×19';
      state.edgeThick = state.edgeThick || last.thick || 1;
      state.edgeWidth = state.edgeWidth || last.width || 19;
      cmd.setParams([
        { key: 'mat', label: 'Материал', value: state.edgeMat, onEnter: v => { state.edgeMat = v; } },
        { key: 'thick', label: 'Т', unit: 'мм', value: String(state.edgeThick), onEnter: v => { const n = toNumber(v); if (n) state.edgeThick = n; } },
        { key: 'width', label: 'Ш', unit: 'мм', value: String(state.edgeWidth), onEnter: v => { const n = toNumber(v); if (n) state.edgeWidth = n; } },
        { key: 'allow', label: 'Припуск', unit: 'мм', value: String(state.edgeAllow), onEnter: v => { const n = toNumber(v); if (n != null) state.edgeAllow = n; } },
        { key: 'over', label: 'Свес', unit: 'мм', value: String(state.edgeOver), onEnter: v => { const n = toNumber(v); if (n != null) state.edgeOver = n; } },
        { key: 'clip', label: 'Подрезка (да/нет)', value: state.edgeClip ? 'да' : 'нет', onEnter: v => { state.edgeClip = /^(да|y|yes|1|true)$/i.test(String(v).trim()); } }
      ]);
      cmd.set(0, 'Укажите ребро контура: назначить кромку (повторный клик — снять)');
    }
    if (t === 'dim') {
      // выбор типа размера — в панели параметров (БАЗИС: тип задаётся параметром команды)
      state.dimType = state.dimType || 'linear';
      cmd.param({
        label: 'Тип', value: state.dimType,
        options: Object.keys(DIM_TYPES).map(k => ({ v: k, t: DIM_TYPES[k] })),
        onChange: v => {
          state.dimType = v;
          state.dimState = { picks: [] };
          cmd.set(0, toolStep('dim', 0));
          draw();
        }
      });
    }
    draw();
  }

  /* --- «Разбить элемент 2 точками» (БАЗИС §9.3.7) --- */

  /** Сброс состояния инструмента «Разбить элемент 2 точками». */
  function resetSplit2() {
    state.split2 = { ent: null, pts: [], phase: 0, arcs: null, preview: null };
    cmd.setParams(null);
    cmd.set(0, '');
  }

  /**
   * «Возможная точка» — точка элемента под курсором: БАЗИС — «перемещайте
   * курсор в окрестностях объекта; по нему соответствующим образом
   * перемещается возможная точка».
   */
  function splitCursorPoint(e, raw) {
    return pointOn(sk, e, raw, true);
  }

  /**
   * Поля координат точки разбиения (БАЗИС: «точные координаты точки можно
   * задать, используя поля ввода координат») — отсюда доступен случай
   * «точка разбиения вне элемента».
   */
  function splitParams(pt) {
    cmd.setParams([
      { key: 'X', label: 'X', unit: 'мм', value: pt ? pt.x.toFixed(2) : '', onEnter: () => splitByCoords() },
      { key: 'Y', label: 'Y', unit: 'мм', value: pt ? pt.y.toFixed(2) : '', onEnter: () => splitByCoords() }
    ]);
  }

  /** Точка разбиения по введённым координатам. */
  function splitByCoords() {
    const S = state.split2;
    if (!S || !S.ent) return;
    const xv = toNumber(cmd.paramValueOf('X'));
    const yv = toNumber(cmd.paramValueOf('Y'));
    if (xv == null || yv == null) { fail('Введите координаты X и Y'); return; }
    commitSplitPoint({ x: xv, y: yv });
  }

  /** Фиксация точки разбиения (кликом или по координатам). */
  function commitSplitPoint(pt) {
    const S = state.split2;
    if (!S) return;
    const e = M.entityOf(sk, S.ent);
    if (!e) { resetSplit2(); fail('Элемент не найден'); draw(); return; }
    if (S.phase === 1) {
      S.pts = [pt];
      S.phase = 2;
      cmd.set(2, 'Укажите вторую точку разбиения');
      splitParams(pt);
      draw();
      return;
    }
    if (S.phase !== 2) return;
    S.pts.push(pt);
    if (e.type === 'circle') {
      const list = circleArcs(sk, e, S.pts[0], pt);
      if (!list.length) { fail('Не удалось разбить окружность'); draw(); return; }
      S.arcs = { list, hot: 0 };
      S.phase = 3;
      cmd.set(3, 'Укажите нужную дугу окружности');
      cmd.setParams(null);
      draw();
      return;
    }
    const { res: r, rb } = withDimRebind(() => splitBetween(sk, e, S.pts[0], pt));
    if (!r.ok) { fail(r.error || 'Разбить не удалось'); draw(); return; }
    resetSplit2();
    clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
    toast(r.removed ? 'Элемент удалён целиком' : 'Часть удалена — элемент разбит на два', 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /** Предпросмотр: удаляемая часть, точки разбиения, дуги окружности. */
  function updateSplitPreview(raw) {
    const S = state.split2;
    if (!S || !S.ent) { if (S) S.preview = null; return; }
    const e = M.entityOf(sk, S.ent);
    if (!e) { S.preview = null; return; }
    if (S.phase === 3) {
      // окружность: обе дуги, ближайшая к курсору — выделяется
      const list = S.arcs ? S.arcs.list : [];
      let hot = 0, bd = Infinity;
      list.forEach((a, i) => { const d = arcDist(a, raw); if (d < bd) { bd = d; hot = i; } });
      if (S.arcs) S.arcs.hot = hot;
      S.preview = { marks: [], deleted: null, arcs: list.map((a, i) => ({ pts: a.pts, hot: i === hot })) };
      return;
    }
    const pt = splitCursorPoint(e, raw);
    if (!pt) { S.preview = null; return; }
    cmd.paramValue(pt.x.toFixed(2), 'X');
    cmd.paramValue(pt.y.toFixed(2), 'Y');
    const marks = S.pts.slice();
    marks.push(pt);
    let deleted = null;
    if (S.phase === 2 && S.pts.length === 1) {
      const u0 = paramOf(sk, e, S.pts[0]);
      const u1 = paramOf(sk, e, pt);
      if (u0 != null && u1 != null) deleted = segmentPoly(sk, e, u0, u1);
    }
    S.preview = { marks, deleted, arcs: [] };
  }

  /* --- тулбары 2д в бэндах toolbar.js (Ф3а): докинг/стейт как у 3д-полос --- */
  const { sideBtn, cleanup: cleanupToolbars } = mountSketchToolbars({
    editable, getFace: () => face, SIDE_NAME, setFace, fitAll, view3d, rw, rh, draw, state,
    toast, setSnapMode, snapUi, syncSnapUi, toggleSnapMenu,
    undo: hist.undo, redo: hist.redo, refreshSelectionInfo, apply, saveModel, syncThemeButton,
    cancel, setTool
  });
  palette.setActive(state.tool);

  /* --- меню привязок --- */
  let snapMenu = null;
  function toggleSnapMenu(anchor) {
    if (snapMenu) { snapMenu.remove(); snapMenu = null; snapUi.boxes.clear(); return; }
    snapUi.boxes.clear();
    const m = el('div', '');
    m.className = 'rcad-snapmenu';
    for (const mode of SNAP_MODES) {
      const row = document.createElement('label');
      row.className = 'rcad-snaprow';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!state.snaps[mode.id];
      cb.onchange = () => {
        if (mode.id === 'ortho' || mode.id === 'polar') setSnapMode(mode.id, cb.checked);
        else { state.snaps[mode.id] = cb.checked; draw(); }
      };
      snapUi.boxes.set(mode.id, cb);
      row.appendChild(cb);
      const t = document.createElement('span');
      t.textContent = mode.name;
      t.title = mode.hint;
      row.appendChild(t);
      m.appendChild(row);
    }
    /* Авто-вывод осевых ограничений (solidcraft: движок ставит H/V отрезку,
       лёгшему строго по оси). У нас — опция: по умолчанию выключена, потому
       что в контуре детали почти все рёбра осевые и авто-ограничение забирает
       свободу правки узла (БАЗИС 2D непараметричен). */
    {
      const row = document.createElement('label');
      row.className = 'rcad-snaprow';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!state.autoAxis;
      cb.onchange = () => { state.autoAxis = cb.checked; draw(); };
      row.appendChild(cb);
      const t = document.createElement('span');
      t.textContent = 'Осевые ограничения';
      t.title = 'отрезок, лёгший строго по оси, получает ограничение «горизонтально/вертикально» (solidcraft)';
      row.appendChild(t);
      m.appendChild(row);
    }
    root.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(4, r.left - 120) + 'px';
    m.style.top = (r.bottom + 4) + 'px';
    snapMenu = m;
    const close = ev => {
      if (m.contains(ev.target)) return;
      m.remove();
      snapMenu = null;
      document.removeEventListener('pointerdown', close, true);
    };
    setTimeout(() => document.addEventListener('pointerdown', close, true), 0);
  }

  /* --- инлайн-ввод числа на холсте (вместо window.prompt) --- */

  const toNumber = t => {
    const v = Number(String(t).replace(',', '.').replace(/\s+/g, ''));
    return isFinite(v) ? v : null;
  };

  /** Открытый инлайн-редактор (если есть) — клик по холсту его подтверждает. */
  let activeEditor = null;

  function askNumber({ value, x, y, width = 96, onCommit, onCancel }) {
    const ed = openInlineEditor(root, {
      x, y, value, width,
      validate: t => (toNumber(t) == null ? 'не число' : null),
      onCommit: t => { activeEditor = null; onCommit(toNumber(t)); },
      onCancel: () => { activeEditor = null; if (onCancel) onCancel(); }
    });
    activeEditor = ed;
  }

  /**
   * Ввод значения размера: число или выражение (БАЗИС — «выражение»).
   * Выражение записывается в размер (dim.expr) и вычисляется при расчёте.
   */
  function askValue({ value, x, y, width = 96, onCommit, onCancel }) {
    const ed = openInlineEditor(root, {
      x, y, value, width,
      validate: t => {
        if (toNumber(t) != null) return null;
        if (!looksLikeExpr(t)) return 'не число';
        const ex = resolveExpressions(sk, systemConsts());
        try {
          const probe = evaluate(t, n => (ex.values[n] != null ? ex.values[n] : NaN));
          if (!isFinite(probe)) return 'выражение не вычисляется';
        } catch (e) { return e.message; }
        return null;
      },
      onCommit: t => {
        activeEditor = null;
        const n = toNumber(t);
        if (n != null) { if (onCommit) onCommit(n, null); return; }
        if (onCommit) onCommit(null, String(t).trim());
      },
      onCancel: () => { activeEditor = null; if (onCancel) onCancel(); }
    });
    activeEditor = ed;
  }

  /** Экранная позиция точки скетча в координатах контейнера оверлея. */
  const screenOf = p => {
    const s = project(p);
    return { x: cv.offsetLeft + s.x, y: cv.offsetTop + s.y };
  };

  /* ---------------- режим редактирования узлов ---------------- */

  /**
   * Режим редактирования узлов — AutoCAD «NODE», SolidWorks «изменить эскиз»,
   * FluidCAD «Split»/«Trim»: рамка выбирает узлы, Delete удаляет их, клик по
   * ребру вставляет вершину, перетаскивание двигает выбранные узлы.
   */
  function enterNodeEdit(entityId) {
    state.nodeEdit = { ids: new Set([entityId]), sel: new Set() };
    state.sel.clear();
    state.sel.add(entityId);
    state.selGranular = false;
    draw();
  }

  function exitNodeEdit() {
    state.nodeEdit = null;
    state.hoverGrip = null;
    draw();
  }

  /** Удалить выбранные узлы (правила — FluidCAD Trim / AutoCAD NODE). */
  function removeSelectedNodes() {
    const ne = state.nodeEdit;
    if (!ne) return;
    const grips = gripsForSelection(sk, [...ne.ids]).filter(g => ne.sel.has(gripId(g)));
    let done = 0, err = '';
    for (const g of grips) {
      const r = removeGrip(sk, g);
      if (r.ok) { done++; ne.sel.delete(gripId(g)); }
      else if (!err) err = r.error || '';
    }
    ne.ids = new Set([...ne.ids].filter(id => M.entityOf(sk, id)));
    // режим узлов закрываем: иначе клик и рамка выбирали бы узлы, а не элементы
    const wasNode = done > 0;
    if (wasNode) {
      state.nodeEdit = null;
      state.sel = new Set([...ne.ids]);
      state.selGranular = false;
    }
    clearNonDriving();
    solveNow();
    hist.sync();
    draw();
    refreshPanel();
    toast(done ? ('Удалено узлов: ' + done + (err ? ' — ' + err : '')) : (err || 'Узлы не удалены'), done ? 'ok' : 'err');
  }

  /** Захват узлов в режиме узлов: тянем все выделенные узлы вместе. */
  function startNodeDrag(grip, raw) {
    const ne = state.nodeEdit;
    if (!ne) return null;
    const grips = gripsForSelection(sk, [...ne.ids]);
    const sel = grips.filter(g => ne.sel.has(gripId(g)));
    const list = sel.length ? sel : [grip];
    const ids = [], orig = [];
    for (const g of list) {
      const tg = gripTarget(sk, g);
      if (!tg || tg.mode === 'radius' || tg.mode === 'arcRadius' || tg.mode === 'arcApex') continue;
      for (const pid of tg.points) {
        if (ids.includes(pid)) continue;
        const q = M.pointOf(sk, pid);
        if (!q) continue;
        ids.push(pid); orig.push({ x: q.x, y: q.y });
      }
    }
    if (!ids.length) return null;
    /* Схваченный узел едет за курсором; остальные выделенные узлы — на то же
       смещение от своих исходных позиций (иначе все узлы схлопывались в точку
       курсора). Смещение считается от схваченного узла (FluidCAD). */
    const grabbedIds = [];
    const tg0 = gripTarget(sk, grip);
    /* Ручка «середина отрезка» (body) — элемент едет целиком: концы не
       привязываются к курсору (иначе отрезок схлопывался в точку). */
    if (tg0 && tg0.mode !== 'radius' && tg0.mode !== 'arcRadius' && tg0.mode !== 'body'
      && tg0.mode !== 'arcApex') {
      for (const pid of tg0.points) if (!grabbedIds.includes(pid)) grabbedIds.push(pid);
    }
    let grabOrig = null;
    if (tg0 && tg0.mode === 'body') grabOrig = { x: grip.x, y: grip.y };
    else if (grabbedIds.length) {
      const q = M.pointOf(sk, grabbedIds[0]);
      if (q) grabOrig = { x: q.x, y: q.y };
    }
    return {
      grip, gripTarget: null, start: raw, ids, orig,
      grabIds: grabbedIds, grabOrig, stay0: snapPoints(), nodeDrag: true
    };
  }

  /* ---------------- «Смещение контура» (эквидистанта) ---------------- */

  /** Знак смещения: в режиме «Свободное» сторону задаёт курсор (БАЗИС §12.4),
   *  в режимах «По X/По Y» — знак введённого значения. */
  function signedOffsetDist(O, L, cursor) {
    const a = Math.abs(O.dist);
    if (O.mode !== 'free') return O.dist;
    if (!cursor) return a;
    return pointInPrims(L.prims, cursor) ? a : -a;
  }

  /** Фантом смещения: контур-призрак (БАЗИС «фантом», solidcraft — зелёное превью). */
  function updateOffsetPreview(cursor) {
    const O = state.offset;
    if (!O || O.idx < 0) { state.previewPolys = null; return; }
    const loops = loopsOf(sk);
    const L = loops[O.idx];
    if (!L) { state.previewPolys = null; return; }
    const d = signedOffsetDist(O, L, cursor || state.cursor);
    const prims = O.mode === 'x' ? translatePrims(L.prims, d, 0)
      : O.mode === 'y' ? translatePrims(L.prims, 0, d)
        : offsetLoop(L.prims, d, O.corners || 'round');
    const polys = [];
    for (const pr of (prims || [])) {
      const poly = primPolyline(pr, 28);
      if (poly.length > 1) polys.push(poly);
    }
    state.previewPolys = polys.length ? polys : null;
  }

  /** Ближайший к точке конец элемента (0 — p1, 1 — p2). */
  function nearestEnd(e, p) {
    const a = e.p1 != null ? M.pointOf(sk, e.p1) : null;
    const b = e.p2 != null ? M.pointOf(sk, e.p2) : null;
    if (!a) return 1;
    if (!b) return 0;
    return Math.hypot(p.x - a.x, p.y - a.y) <= Math.hypot(p.x - b.x, p.y - b.y) ? 0 : 1;
  }

  /**
   * Панель «Обрезать»: что оставляем (БАЗИС §9.2.14 «Обрезка и продление до
   * границы»). «Под курсором» — остаётся часть, по которой кликнули;
   * «Слева/справа от границы» — выбор явно, без указания точки.
   */
  function setupTrimParams() {
    const T = state.trim;
    if (!T) return;
    cmd.setParams([
      {
        key: 'keep', label: 'Оставляемые части', value: T.keep,
        options: [
          { v: 'under', t: 'Под курсором' },
          { v: 'left', t: 'Слева от границы' },
          { v: 'right', t: 'Справа от границы' }
        ],
        onChange: v => { T.keep = v; draw(); }
      }
    ]);
  }

  /** Панель параметров смещения: Dl + направление + соединения (БАЗИС §12.4). */
  function setupOffsetParams() {
    const O = state.offset;
    if (!O) return;
    cmd.setParams([
      {
        key: 'dist', label: 'Dl', unit: 'мм', value: String(O.dist),
        onEnter: v => {
          const n = toNumber(v);
          if (n == null) { fail('Нужно расстояние'); return; }
          O.dist = n;
          updateOffsetPreview();
          draw();
        }
      },
      {
        key: 'mode', label: 'Направление', value: O.mode,
        options: [{ v: 'free', t: 'Свободное' }, { v: 'x', t: 'По X' }, { v: 'y', t: 'По Y' }],
        onChange: v => { O.mode = v; updateOffsetPreview(); draw(); }
      },
      {
        key: 'corners', label: 'Соединения', value: O.corners,
        options: [
          { v: 'round', t: 'Сглаженная' },
          { v: 'sharp', t: 'Угловая' },
          { v: 'chamfer', t: 'Фаска' }
        ],
        onChange: v => { O.corners = v; updateOffsetPreview(); draw(); }
      }
    ]);
  }

  /** Построить смещение по текущим параметрам. */
  function commitOffset() {
    const O = state.offset;
    state.offset = null;
    state.previewPolys = null;
    cmd.setParams(null);
    if (!O) { draw(); return; }
    const loops = loopsOf(sk);
    const L = loops[O.idx];
    if (!L) { draw(); return; }
    const d = signedOffsetDist(O, L, state.cursor);
    const { res, rb } = withDimRebind(() =>
      applyOffset(sk, O.idx, d, false, { mode: O.mode, corners: O.corners || 'round' }));
    if (!res.ok) { toast('Смещение: ' + res.error, 'err'); draw(); return; }
    clearNonDriving();
    solveNow();
    hist.sync();
    draw();
    refreshPanel();
    const dir = O.mode === 'x' ? 'по X ' : O.mode === 'y' ? 'по Y ' : '';
    toast('Смещение построено: ' + dir + Math.abs(d).toFixed(2) + ' мм', 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /** Фантом сопряжения (БАЗИС §13.3.12 «Динамически»; FluidCAD — превью дуги). */
  function updateFilletPreview(F, cursor) {
    const ids = F && F.ids;
    if (!ids || ids.length !== 2 || !cursor) { state.previewPolys = null; return; }
    const c0 = filletCornerPoint(ids);
    if (!c0) { state.previewPolys = null; return; }
    const r = Math.max(0.5, Math.hypot(cursor.x - c0.x, cursor.y - c0.y));
    const eA = M.entityOf(sk, ids[0]), eB = M.entityOf(sk, ids[1]);
    if (!eA || !eB) { state.previewPolys = null; return; }
    const pa = primsOf(sk, [eA])[0], pb = primsOf(sk, [eB])[0];
    /* Фантом считаем ТОЙ ЖЕ геометрией, что и коммит (общая вершина — угол). */
    const g = filletGeom(ids, r);
    if (!g) { state.previewPolys = null; return; }
    const fil = g.f;
    const polys = [];
    const arc = [];
    const steps = 24;
    const sweep = fil.dir ? (fil.a2 - fil.a1) : (fil.a2 - fil.a1);
    for (let i = 0; i <= steps; i++) {
      const a = fil.a1 + sweep * (i / steps);
      arc.push({ x: fil.c.x + fil.r * Math.cos(a), y: fil.c.y + fil.r * Math.sin(a) });
    }
    polys.push(arc);
    // подрезанные отрезки: от дальнего конца элемента до точки касания
    const far = (prim, at) => {
      if (!prim || prim.type !== 'line') return null;
      const d1 = (prim.a.x - at.x) ** 2 + (prim.a.y - at.y) ** 2;
      const d2 = (prim.b.x - at.x) ** 2 + (prim.b.y - at.y) ** 2;
      return d1 >= d2 ? prim.a : prim.b;
    };
    const fa = far(pa, fil.t1), fb = far(pb, fil.t2);
    if (fa) polys.push([fa, fil.t1]);
    if (fb) polys.push([fil.t2, fb]);
    state.previewPolys = polys;
    cmd.paramValue(r.toFixed(2));
  }

  /** «Выделить всё» (БАЗИС §5.9). */
  function selectAll() {
    state.sel.clear();
    state.selGranular = false;
    for (const e of sk.entities) {
      if (!isSolid(e)) continue;
      const role = e.meta && e.meta.role;
      if (role === 'hole' || role === 'cut') continue;
      state.sel.add(e.id);
    }
    refreshSelectionInfo();
    draw();
  }

  function selectedEntities() {
    return [...state.sel].map(id => M.entityOf(sk, id)).filter(Boolean);
  }
  function selectedPoints() {
    const pts = [];
    for (const e of selectedEntities()) for (const id of M.entityPoints(e)) if (!pts.includes(id)) pts.push(id);
    return pts;
  }

  /**
   * Выделены ли РЁБРА (а не единица)? Инструменты по рёбрам (обрезка, продление,
   * скругление, соединение) работают только с посегментным выбором —
   * Ctrl+Shift (итерация 44).
   *
   * Рёбра выделены в трёх случаях: режим жеста посегментный (Ctrl+Shift),
   * выделена свободная цепочка (это набор рёбер, единицей она не считается)
   * или выделена ЧАСТЬ единицы (выделенное одно ребро контура — ещё не контур).
   */
  function granularSelection() {
    if (!state.sel.size) return false;
    if (state.selGranular) return true;
    for (const e of sk.entities) {
      if (!state.sel.has(e.id)) continue;
      const u = unitOf(sk, e);                  // у элемента единица есть всегда
      if (u.kind === 'chain') return true;      // цепочка — это рёбра
      const ents = unitElements(sk, u);
      if (ents.some(x => !state.sel.has(x.id))) return true; // выделена часть единицы
    }
    return false;
  }

  /**
   * Текст подсказки инструментам по рёбрам (пусто, если подсказка не нужна).
   * Единица выделяется целиком — инструментам по рёбрам нужен посегментный выбор.
   */
  function edgesHintText() {
    if (!state.sel.size) return '';             // ничего не выделено — нечего подсказывать
    if (granularSelection()) return '';          // посегментный выбор — подсказка не нужна
    if (!selUnitsNow().size) return '';          // выделены элементы, а не целая единица
    return 'Выделите рёбра: Ctrl+Shift (единица выделяется целиком)';
  }

  /**
   * Показать подсказку. Сообщение идёт в КАНАЛ СООБЩЕНИЙ (.rcad-cmd-msg), а не
   * в подсказку шага (.rcad-cmd-prompt) — иначе её не видно и e2e её не находит.
   */
  function edgesHint() {
    const t = edgesHintText();
    if (t) toast(t, 'info');
  }

  /**
   * Ограничение по выделению.
   *
   * Итерация 45: константа применяется ко ВСЕМ выделенным однотипным элементам,
   * а не к первому попавшему: выделил три отрезка — нажал «Горизонталь» —
   * горизонтальными стали все три (AutoCAD, solidcraft). Для парных ограничений
   * (параллель/перпендикуляр/равный радиус/равная длина) ставится ограничение на
   * КАЖДУЮ пару выделенных.
   *
   * Объекты подбираются ПО ТИПУ: «Горизонталь» — отрезок, «Равный радиус» —
   * окружности, иначе ограничение падало с ошибкой на неверном типе.
   *
   * @returns {number} сколько ограничений добавлено
   */
  function applyConstraint(type, n) {
    const ents = selectedEntities(), pts = selectedPoints();
    const added = [];
    if (type === 'fixPoint' || type === 'coincident') {
      const refs = pts.slice(0, n).map(M.P);
      if (refs.length < n) { toast('Выберите ' + n + ' точки'); return 0; }
      const c = { type, refs };
      if (type === 'fixPoint') c.at = { x: M.pointOf(sk, pts[0]).x, y: M.pointOf(sk, pts[0]).y };
      M.addConstraint(sk, c);
      added.push(c);
    } else if (type === 'horizontal' || type === 'vertical') {
      const lines = ents.filter(e => e.type === 'line');
      if (!lines.length) { toast('Выберите отрезок'); return 0; }
      /* ЕДИНИЦА (контур) может быть выбрана целиком — тогда константа не должна
       * её схлопывать: рёбра, ПЕРПЕНДИКУЛЯРНЫЕ цели, пропускаем (вертикальные
       * для «Горизонталь», горизонтальные для «Вертикаль»). Без этого «H» на
       * прямоугольнике клал четыре горизонтальных ограничения и решатель
       * превращал прямоугольник в линию (замер: tools/_probe45c.mjs).
       * ОДИН отрезок выделен — применяем без исключений: пользователь просит
       * выпрямить именно его. */
      const isPerp = l => {
        const a = M.pointOf(sk, l.p1), b = M.pointOf(sk, l.p2);
        const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
        if (dx < 1e-6 && dy < 1e-6) return false;           // вырожденный отрезок
        return type === 'horizontal' ? dx < 1e-6 : dy < 1e-6;
      };
      const targets = lines.length === 1 ? lines : lines.filter(l => !isPerp(l));
      if (!targets.length) {
        toast(type === 'horizontal' ? 'Выбранные отрезки вертикальные' : 'Выбранные отрезки горизонтальные', 'info');
        return 0;
      }
      const skipped = lines.length - targets.length;
      for (const l of targets) added.push(M.addConstraint(sk, { type, refs: [M.E(l.id)] }));
      if (skipped) toast('Константа не применена к ' + skipped + ' перпендикулярным отрезкам', 'info');
    } else if (type === 'equalRadius') {
      const circs = ents.filter(e => e.type === 'circle' || e.type === 'arc');
      if (circs.length < 2) { toast('Выберите две окружности'); return 0; }
      for (let i = 0; i < circs.length; i++)
        for (let j = i + 1; j < circs.length; j++)
          added.push(M.addConstraint(sk, { type, refs: [M.E(circs[i].id), M.E(circs[j].id)] }));
    } else {
      // параллель / перпендикуляр / равная длина — на каждую пару прямых
      const lines = ents.filter(e => e.type === 'line');
      if (lines.length < 2) { toast('Выберите ' + n + ' прямые'); return 0; }
      for (let i = 0; i < lines.length; i++)
        for (let j = i + 1; j < lines.length; j++)
          added.push(M.addConstraint(sk, { type, refs: [M.E(lines[i].id), M.E(lines[j].id)] }));
    }
    solveNow();                       // о конфликте сообщает solveNow — с названиями
    draw();
    refreshPanel();
    return added.length;
  }

  /**
   * Снять ограничения с выделенных объектов (итерация 45: «снять константу»).
   * Снимаются ограничения, ссылающиеся на выделенные элементы или точки.
   * @returns {number} сколько ограничений снято
   */
  function removeConstraintsOnSelection() {
    const ents = selectedEntities(), pts = selectedPoints();
    const refs = new Set([...ents.map(e => M.E(e.id)), ...pts.map(p => M.P(p.id))]);
    if (!refs.size) { toast('Выберите элемент — с него снимается ограничение', 'info'); return 0; }
    const n = M.removeConstraints(sk, c => (c.refs || []).some(r => refs.has(r)));
    if (!n) { toast('На выделенном ограничений нет', 'info'); return 0; }
    solveNow();
    draw();
    refreshPanel();
    toast('Ограничений снято: ' + n, 'ok');
    return n;
  }

  /** Снять одно ограничение по id (панель «Ограничения»). */
  function removeConstraintById(id) {
    if (!M.removeConstraint(sk, id)) return 0;
    solveNow();
    draw();
    refreshPanel();
    return 1;
  }

  /** Названия ограничений — для панели «Ограничения». */
  const CONSTRAINT_TITLE = {
    coincident: 'Совпадение', pointOnLine: 'Точка на прямой', pointOnCircle: 'Точка на окружности',
    horizontal: 'Горизонталь', vertical: 'Вертикаль', parallel: 'Параллель',
    perpendicular: 'Перпендикуляр', tangent: 'Касание', tangentLineCircle: 'Касание',
    tangentCircleCircle: 'Касание', equalLength: 'Равная длина', equalRadius: 'Равный радиус',
    fixPoint: 'Фиксация', symmetric: 'Симметрия', midpoint: 'Середина', collinear: 'Коллинеарность',
    concentric: 'Концентричность', distancePP: 'Размер', distancePL: 'Размер', length: 'Длина',
    radius: 'Радиус', diameter: 'Диаметр', angle: 'Угол'
  };
  const ENTITY_TITLE = { line: 'отрезок', arc: 'дуга', circle: 'окружность', polyline: 'ломаная' };

  /** Список наложенных ограничений — для панели «Ограничения». */
  function constraintsList() {
    return (sk.constraints || []).map(c => {
      const refs = (c.refs || []).map(r => {
        if (r[0] === 'e') {
          const e = M.entityOf(sk, +r.slice(1));
          return e ? (ENTITY_TITLE[e.type] || 'элемент') + ' ' + r.slice(1) : r;
        }
        return 'точка ' + r.slice(1);
      });
      return {
        id: c.id,
        type: c.type,
        title: CONSTRAINT_TITLE[c.type] || c.type,
        refs: refs.join(' · '),
        driving: c.driving !== false
      };
    });
  }

  /* ───────────────── контекстное меню (итерация 45, задача 2) ───────────────── */

  /** Название сущности по её миру ('cut:3' → «Паз (1)»). */
  function worldTitle(worldId) {
    if (!worldId) return '';
    const t = entityTree(node, thick, sk, face);
    if (t.contour && t.contour.id === worldId) return t.contour.title;
    for (const c of t.cutouts || []) if (c.id === worldId) return c.title;
    for (const g of t.groups || [])
      for (const c of g.categories || [])
        for (const it of c.items || []) if (it.id === worldId) return it.title;
    return worldId;
  }

  /** Заголовок меню: сущность + имя контура. */
  function ctxTitle(worldId) {
    const w = worldId || state.activeEntity;
    const name = worldTitle(w);
    const t = entityTree(node, thick, sk, face);
    const contour = t.contour && t.contour.title ? t.contour.title : '';
    if (!name) return contour;
    return contour && contour !== name ? name + ' · ' + contour : name;
  }

  /** Название и миры элементов категории дерева ('cat:grooves' → пазы). */
  function categoryInfo(catId) {
    const key = String(catId || '').slice(4);
    const t = entityTree(node, thick, sk, face);
    for (const g of t.groups || [])
      for (const c of g.categories || [])
        if (c.key === key) return { title: c.title, worlds: (c.items || []).map(it => it.id) };
    return { title: catId, worlds: [] };
  }

  /** Выделить на холсте элементы сущности (мир 'cut:3' → элементы паза). */
  function selectWorld(worldId) {
    if (!worldId) return 0;
    const ids = sk.entities.filter(e => worldKeyOf(e) === worldId).map(e => e.id);
    state.sel = new Set(ids);
    state.selGranular = false;
    draw();
    refreshPanel();
    return ids.length;
  }

  /**
   * Сменить вид операции (итерация 45: «изменить сущность (паз → выборка)»).
   *
   * ПАЗ (траектория + профиль) → ВЫБОРКА (замкнутая область траектории, глубина
   * = толщина панели); обратно — паз с прежним профилем. Запись паза правится в
   * панели детали (node.panel) — как и параметры операции (setOpParam).
   */
  function setOpKind(idx, kind) {
    const cut = (panel.cuts || [])[idx];
    if (!cut) { toast('Операция не найдена', 'err'); return false; }
    const cur = kindOfCut(cut);
    if (cur === kind) return false;
    if (kind === 'pocket') {
      if (!cut.traj || !cut.traj.elems || !cut.traj.elems.length) {
        toast('Выборкой можно сделать только паз с траекторией', 'err');
        return false;
      }
      const depth = Math.abs(Number(cut.d) || thick);
      state.cutKindBack = state.cutKindBack || {};
      state.cutKindBack[idx] = {
        traj: cut.traj, prof: cut.prof, ptype: cut.ptype, type: cut.type,
        thick: cut.thick, d: cut.d, name: cut.name, sign: cut.sign
      };
      cut.type = '2';
      delete cut.ptype;
      cut.thick = (cut.front === 0 ? 1 : -1) * depth;
      cut.d = depth;
      cut.prof = { ccw: cut.traj.ccw !== false, elems: cut.traj.elems };
      delete cut.traj;
      cut.name = cut.sign = 'Выборка';
    } else if (kind === 'groove') {
      const bk = state.cutKindBack && state.cutKindBack[idx];
      if (!bk) { toast('Прежний вид операции не сохранён', 'err'); return false; }
      Object.assign(cut, bk);
      delete state.cutKindBack[idx];
    } else if (kind === 'profileGroove') {
      /* «Паз с профилем»: сечение берётся из выбранного на холсте замкнутого
         контура. Функция сама перерисовывает панель и сообщает результат —
         отсюда ранний return (иначе тост и meta.kind применились бы дважды). */
      return assignSectionToActiveOp(idx);
    } else {
      toast('Этот вид операции в 2D-редакторе недоступен', 'err');
      return false;
    }
    // вид в скетче — чтобы цвет и подпись совпадали с видом в панели
    for (const e of sk.entities) {
      if (e.meta && e.meta.role === 'cut' && e.meta.idx === idx) e.meta.kind = kind;
    }
    draw();
    refreshPanel();
    toast('Вид операции: ' + kindLabel(kind), 'ok');
    return true;
  }

  /**
   * Назначить нарисованный замкнутый контур СЕЧЕНИЕМ операции — «паз с
   * профилем» (итерация 47).
   *
   * Сечение — это НЕ траектория: роль у него своя ('profile'), иначе
   * ops.js → sketchToOps записал бы его поверх траектории паза (у операции
   * траектория важнее сечения).
   */
  function assignSectionToActiveOp(idx) {
    const cut = (panel.cuts || [])[idx];
    if (!cut) { toast('Операция не найдена', 'err'); return false; }
    const ents = sk.entities.filter(e => state.sel.has(e.id));
    if (!ents.length) { toast('Нарисуйте замкнутый контур сечения и выберите его', 'err'); return false; }
    const busy = ents.find(e => e.meta && e.meta.role && e.meta.role !== 'profile');
    if (busy) { toast('Сечение рисуйте свободной геометрией — в выборке уже есть операция', 'err'); return false; }
    if (geomKindOf(sk, ents) !== 'closed') { toast('Сечение — замкнутый контур', 'err'); return false; }
    const chain = chainOf(sk, ents);
    if (!chain) { toast('Контур сечения разорван', 'err'); return false; }
    const prof = chainContour(sk, chain, true);
    if (!prof || !prof.elems.length) { toast('Не удалось собрать сечение', 'err'); return false; }
    if (!applySectionEdit(cut, kindOfCut(cut), prof, thick, idx, cutEdits)) {
      toast('Сечение не применено', 'err');
      return false;
    }
    /* прежнее сечение операции перестаёт быть профилем — иначе на чертеже
       висело бы два сечения одной операции */
    for (const e of sk.entities) {
      if (e.meta && e.meta.role === 'profile' && e.meta.idx === idx) {
        e.meta = { ...e.meta };
        delete e.meta.role;
        delete e.meta.idx;
        delete e.meta.kind;
        delete e.meta.side;
      }
    }
    const side = cutSide(cut, thick);
    chain.forEach(step => {
      const e = step.e;
      /* entityId убираем: мир берётся ПО НЁМУ ПЕРВЫМ (worlds.js → worldOf),
         поэтому цепочка, нарисованная, когда операция была активной сущностью,
         осталась бы в мире ТРАЕКТОРИИ и склеилась бы с её вершинами.
         side — нужен ops.js → solidOn, чтобы сечение было толстым на своей
         грани и пунктиром на чужой. */
      const { entityId, ...rest } = e.meta || {};
      e.meta = { ...rest, role: 'profile', idx, side, kind: 'profileGroove' };
    });
    setActiveEntity('cut:' + idx);
    draw();
    refreshPanel();
    toast('Сечение назначено профилем операции', 'ok');
    return true;
  }

  /**
   * Сохранить текущее сечение операции в библиотеку профилей под именем.
   * Имя спрашиваем инлайн-редактором (как у значения размера) — окно
   * prompt() в редакторе не используем.
   */
  function saveSectionToLibrary(idx, name) {
    const cut = (panel.cuts || [])[idx];
    const elems = cut && cut.prof && cut.prof.elems;
    if (!elems || !elems.length) { toast('У операции нет сечения', 'err'); return false; }
    const store = (t) => {
      const rec = addProfile({ name: t, prof: { ccw: cut.prof.ccw !== false, elems } });
      if (!rec) { toast('Профиль не сохранён', 'err'); return false; }
      refreshPanel();
      toast('Профиль сохранён: ' + rec.name, 'ok');
      return true;
    };
    if (name != null && String(name).trim()) return store(String(name).trim());
    const bb = elemsBBox(elems);
    const at = bb ? { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 } : { x: 0, y: 0 };
    const s = screenOf(at);
    const ed = openInlineEditor(root, {
      x: s.x, y: s.y, value: '', width: 160,
      validate: t => (String(t).trim() ? null : 'нужно имя'),
      onCommit: t => { activeEditor = null; store(String(t).trim()); },
      onCancel: () => { activeEditor = null; }
    });
    activeEditor = ed;
    return true;
  }

  /** Переименовать пользовательский профиль библиотеки. */
  function renameProfileInLibrary(id, name) {
    const rec = profileByIdAny(id);
    if (!rec) { toast('Профиль не найден', 'err'); return false; }
    if (rec.source !== 'user') { toast('Встроенный профиль не переименовать', 'err'); return false; }
    const n = String(name || '').trim();
    if (!n) { toast('Нужно имя профиля', 'err'); return false; }
    if (!renameProfile(id, n)) { toast('Профиль не переименован', 'err'); return false; }
    refreshPanel();
    toast('Профиль переименован: ' + n, 'ok');
    return true;
  }

  /** Удалить пользовательский профиль из библиотеки. */
  function deleteProfileInLibrary(id) {
    const rec = profileByIdAny(id);
    if (!rec) { toast('Профиль не найден', 'err'); return false; }
    if (rec.source !== 'user') { toast('Встроенный профиль не удалить', 'err'); return false; }
    if (!removeProfile(id)) { toast('Профиль не удалён', 'err'); return false; }
    refreshPanel();
    toast('Профиль удалён: ' + rec.name, 'ok');
    return true;
  }

  /** Выгрузить библиотеку профилей в файл .json. */
  function exportProfileLibrary() {
    const list = loadUser();
    if (!list.length) { toast('Библиотека профилей пуста', 'err'); return false; }
    const blob = new Blob([toJson(list)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bazis-sketch-profiles.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Библиотека выгружена: профилей ' + list.length, 'ok');
    return true;
  }

  /** Загрузить библиотеку профилей из файла .json. */
  function importProfileLibrary() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'application/json,.json';
    inp.style.display = 'none';
    inp.onchange = () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const before = loadUser().length;
        const list = importJson(String(reader.result || ''));
        const added = list.length - before;
        refreshPanel();
        toast(added > 0 ? 'Импортировано профилей: ' + added : 'Новых профилей нет',
          added > 0 ? 'ok' : 'err');
      };
      reader.readAsText(file);
    };
    document.body.appendChild(inp);
    inp.click();
    return true;
  }

  /** Пункты «добавить/снять константу» (требуют выделения). */
  function constItems() {
    const has = state.sel.size > 0;
    const mk = (label, type, arity) => ({
      label,
      hint: type === 'tangent' ? 'Касание (Shift+A)' : label + ' — применить к выделенному',
      disabled: !has,
      onClick: () => {
        if (type === 'tangent') applyTangency();
        else applyConstraint(type, arity);
      }
    });
    return [
      mk('Горизонталь', 'horizontal', 1),
      mk('Вертикаль', 'vertical', 1),
      mk('Перпендикуляр', 'perpendicular', 2),
      mk('Касание', 'tangent', 1),
      {
        label: 'Снять ограничение',
        hint: 'Снять константы с выделенного (Shift+X)',
        disabled: !has,
        onClick: () => removeConstraintsOnSelection()
      }
    ];
  }

  /**
   * Контекстное меню 2D-редактора: заголовок — сущность и имя контура; пункты —
   * по контексту (выделение, активная операция).
   *
   * @param {number} x экранная координата
   * @param {number} y экранная координата
   * @param {string} [worldId] мир сущности (для меню из дерева «Сущности»)
   */
  function openCtxMenuAt(x, y, worldId) {
    const world = worldId || state.activeEntity;
    const op = activeOpInfo();
    const items = [];
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны не правится —
       вместо пунктов правки предлагаем переход на другую пласть. */
    const otherFace = (() => {
      const wc = /^cut:(\d+)$/.exec(String(world || ''));
      const wh = /^hole:(\d+)$/.exec(String(world || ''));
      const rec = wc ? (panel.cuts || [])[+wc[1]] : (wh ? (panel.holes || [])[+wh[1]] : null);
      if (!rec) return null;
      const side = wc ? cutSide(rec, thick) : holeSide(rec, thick);
      if (sideState(side, face).own) return null;
      return face === 'top' ? 'bottom' : 'top';
    })();
    if (worldId) {
      const cat = String(worldId).startsWith('cat:') ? categoryInfo(worldId) : null;
      const worlds = cat ? cat.worlds : [worldId];
      const name = cat ? cat.title : worldTitle(worldId);
      items.push({
        label: 'Выделить на холсте',
        hint: 'Выделить элементы «' + name + '»',
        onClick: () => {
          let n = 0;
          for (const w of worlds) n += selectWorld(w);
          state.sel = new Set(sk.entities
            .filter(e => worlds.includes(worldKeyOf(e)))
            .map(e => e.id));
          draw();
          refreshPanel();
          toast(n ? 'Выделено элементов: ' + n : 'У сущности нет элементов на холсте', n ? 'ok' : 'info');
        }
      });
      items.push({
        label: 'Параметры…',
        hint: 'Показать параметры сущности',
        onClick: () => {
          setActiveEntity(worldId);
          openSketchPanel('entities');
        }
      });
      items.push({ sep: true });
    }
    // «изменить сущность» — для операции-паза: паз ⇄ выборка
    const cutIdx = world && world.startsWith('cut:') ? +world.slice(4) : null;
    if (cutIdx != null && (panel.cuts || [])[cutIdx] && !otherFace) {
      const c = panel.cuts[cutIdx];
      const cur = kindOfCut(c);
      const other = cur === 'pocket' ? 'groove' : 'pocket';
      items.push({
        label: 'Изменить сущность: ' + kindLabel(other),
        hint: cur === 'pocket' ? 'Сделать пазом' : 'Сделать выборкой',
        onClick: () => setOpKind(cutIdx, other)
      });
      /* «Паз с профилем» — сечение берётся с холста: пункт активен только
         когда замкнутый контур уже выделен (назначать нечего — иначе он
         молча отказал бы тостом). */
      if (cur !== 'profileGroove') {
        items.push({
          label: 'Изменить сущность: ' + kindLabel('profileGroove'),
          hint: state.sel.size ? 'Сечение — выбранный на холсте контур' : 'Выделите замкнутый контур сечения',
          disabled: !state.sel.size,
          onClick: () => setOpKind(cutIdx, 'profileGroove')
        });
      }
      items.push({ sep: true });
    }
    for (const it of constItems()) items.push(it);
    items.push({ sep: true });
    /* ПРАВИЛО СТОРОНЫ (итерация A): переход на другую пласть — единственное
       действие с чужой операцией (правки недоступны). */
    if (otherFace) {
      items.push({
        label: 'Перейти на пласть ' + (otherFace === 'bottom' ? 'B (обратная)' : 'A (лицевая)'),
        hint: 'Операция на другой стороне — переключить сторону, чтобы править',
        onClick: () => { setActiveEntity(world); setFace(otherFace); }
      });
    }
    items.push({
      label: 'Удалить выделенное',
      hint: 'Delete',
      disabled: state.sel.size === 0,
      onClick: () => {
        for (const id of state.sel) M.removeEntity(sk, id);
        state.sel.clear();
        state.selGranular = false;
        draw();
        refreshPanel();
      }
    });
    if (op) {
      items.push({
        label: 'Параметры операции…',
        hint: op.title,
        onClick: () => {
          setActiveEntity(world);
          openSketchPanel('entities');
        }
      });
    }
    openCtxMenu({ title: ctxTitle(world), items, x, y });
  }


  /**
   * «Касание» (FluidCAD, `lib/sketch-solver`): линия/дуга — окружность/дуга.
   *  * в общей точке — «стыковая» форма: радиус в стыке перпендикулярен линии
   *    (остаток линейный — тянуть вдоль дуги предсказуемо);
   *  * без общей точки — расстояние от центра до прямой = радиусу, а сторона
   *    касания ЗАПИРАЕТСЯ (solidcraft): иначе повторное решение перескакивает
   *    на другую касательную.
   */
  function applyTangency() {
    const ents = selectedEntities();
    const line = ents.find(e => e.type === 'line');
    const circs = ents.filter(e => e.type === 'circle' || e.type === 'arc');
    let c;
    if (line && circs.length) {
      const le = M.entityOf(sk, line.id), ce = M.entityOf(sk, circs[0].id);
      const a = M.pointOf(sk, le.p1), b = M.pointOf(sk, le.p2), cen = M.pointOf(sk, ce.c);
      // сторона касания — знак векторного произведения (запоминается)
      const side = Math.sign((b.x - a.x) * (cen.y - a.y) - (b.y - a.y) * (cen.x - a.x)) || 1;
      c = { type: 'tangentLineCircle', refs: [M.E(line.id), M.E(circs[0].id)], side };
    } else if (circs.length >= 2) {
      c = { type: 'tangentCircleCircle', refs: [M.E(circs[0].id), M.E(circs[1].id)] };
    } else {
      toast('Выберите прямую и окружность (или две окружности)');
      return;
    }
    M.addConstraint(sk, c);
    const r = solveNow([], { silent: true });
    if (!r.ok) toast('Касание не выполняется: ' + conflictNames(r.conflicts), 'err');
    else toast('Касание задано', 'ok');
    draw();
    refreshPanel();
  }

  // Переключение стороны: данные скетча общие — меняем кадр, камеру, таблицу операций.
  function setFace(next) {
    if (!editable) return;
    if (next !== 'top' && next !== 'bottom') return;
    if (next === face) return;
    F = frameOf(next);
    face = F.face;
    ext = calcExt();
    applyFrame();
    /* Камера едет на другую сторону детали: чертёж «обходит» деталь, а не
       переворачивается (up сохраняется). Порядок важен: сначала камера
       (она определяет, с какой стороны видно), потом кадр грани. */
    view3d.flip();
    applyPlane();
    state.sel.clear(); state.selGranular = false;
    state.drag = null; state.tmp = []; state.preview = null;
    refreshOpsPanel();
    resize();
    draw();
    if (sideBtn) sideBtn.setText('Сторона: ' + (SIDE_NAME[face] || face));
  }

  /**
   * Применить правки 2D-режима к модели (редактор остаётся открытым).
   * @returns {boolean} применено ли
   */
  function applyEdits() {
    const r = solve(sk);
    if (!r.ok) { toast('Скетч противоречив: ' + conflictNames(r.conflicts), 'err'); return false; }
    const finalSk = r.sketch;
    const flatFinal = sketchToContourFlat(finalSk);
    if (!flatFinal) { toast('Пустой скетч'); return false; }
    if (!editable) return false;
    const out = JSON.parse(JSON.stringify(node.panel));
    // правки материала детали (панель «Материал»)
    for (const [k, v] of Object.entries(state.matEdits || {})) out[k] = v;
    // контур в БАЗИС-виде: плоский список элементов (наружный + вырезы)
    out.contour = { ccw: flatFinal.ccw !== false, elems: flatFinal.elems };
    // кромки следуют за контуром по правилам §33: ребро сохранилось — кромка
    // едет с ним; укоротилось — остаётся; удалилось — снимается; сторона
    // расщеплена — кромка наследуется частям (наше расширение).
    // Берём уже пересчитанные кромки живой панели (правки накопились).
    const lp = livePanel();
    out.butts = (state.butts || lp.butts || []).map(b => ({ ...b }));
    const br = remapButtsBySource(out, out.contour, lp.contour, {
      inherit: true,
      src: state.buttEid || [],
      oldSrc: (liveCache && liveCache.ids) || [],
      newSrc: flatFinal.ids
    });
    if (br.changed || br.dropped || br.moved || br.added) {
      toast('Кромки пересчитаны: уточнено ' + br.changed + ', перепривязано ' + br.moved
        + ', удалено ' + br.dropped + (br.added ? ', добавлено ' + br.added : ''), 'ok');
    }
    // в панель — только чертёж: операции живут в cuts/holes, иначе 2-я сессия их размножит
    out.sketch = sketchWithoutOps(finalSk);
    const opWarns = [];
    sketchToOps(finalSk, out, thick, face, opWarns);
    if (opWarns.length) toast(opWarns.join('; '), 'info');
    // ПАЗ СЛЕДУЕТ ЗА ГРАНЬЮ (БАЗИС): паз задан относительно ребра контура,
    // поэтому правка грани тянет за собой траекторию. Траекторию, которую
    // правили руками, не трогаем — правка пользователя главнее привязки.
    const gr = remapGrooves(out, cutAnchors, out.contour, flatFinal.ids, origCuts);
    if (gr.moved) {
      toast('Пазы пересчитаны по граням: ' + gr.moved + (gr.notes.length ? ' · ' + gr.notes.join('; ') : ''), 'ok');
    } else if (gr.notes.length) {
      toast(gr.notes.join('; '), 'info');
    }
    // якоря пересчитываем на новое ребро — следующая правка продолжит цепочку
    cutAnchors = anchorCuts(out.cuts || [], out.contour, flatFinal.ids);
    origCuts = JSON.parse(JSON.stringify(out.cuts || []));
    /* ПРАВИЛО СТОРОНЫ (итерация A): правки операций чужой стороны в модель
       не переносятся — раньше они попадали в неё в обход правила. */
    const sideWarns = [];
    const ownCutEdits = {};
    for (const [i, ed] of Object.entries(cutEdits)) {
      const c = out.cuts && out.cuts[+i];
      if (c && !sideState(cutSide(c, thick), face).own) {
        sideWarns.push('Правка паза на другой стороне не применена');
        continue;
      }
      ownCutEdits[i] = ed;
    }
    const ownHoleEdits = {};
    for (const [i, ed] of Object.entries(holeEdits)) {
      const h = out.holes && out.holes[+i];
      if (h && !sideState(holeSide(h, thick), face).own) {
        sideWarns.push('Правка отверстия на другой стороне не применена');
        continue;
      }
      ownHoleEdits[i] = ed;
    }
    if (sideWarns.length) toast(sideWarns.join('; '), 'info');
    // правки отверстий (глубина, сторона) — после пересчёта из скетча, иначе их затрёт
    for (const [i, ed] of Object.entries(ownHoleEdits)) {
      const h = out.holes && out.holes[i];
      if (!h) continue;
      if (ed.depth != null) h.depth = ed.depth;
      if (ed.dz != null) h.dz = ed.dz;
      if (ed.z != null) h.z = ed.z;
    }
    for (const [i, ed] of Object.entries(ownCutEdits)) {
      const c = out.cuts && out.cuts[i];
      if (!c) continue;
      if (ed.profEdited && ed.profElems) {
        // сечение правили отдельно от траектории — переносим профиль как есть
        const bb = elemsBBox(ed.profElems);
        c.prof = { ccw: ed.profCc != null ? ed.profCc : (c.prof && c.prof.ccw !== undefined ? c.prof.ccw : true), elems: ed.profElems };
        c.w = ed.w != null ? ed.w : (bb ? +bb.w.toFixed(2) : c.w);
        c.d = ed.d != null ? ed.d : (bb ? +bb.h.toFixed(2) : c.d);
        continue;
      }
      if (ed.w != null) c.w = ed.w;
      if (ed.d != null) c.d = ed.d;
      resizeCut(c, thick, c.w, c.d);
    }
    // ПРАВКА ПАРАМЕТРА ОПЕРАЦИИ ПЕРЕЖИЛА «ПРИМЕНИТЬ» (итерация 44): профиль
    // пересобирается из значения (R5 → R10), иначе sketchToOps затрёт правку
    // геометрией скетча.
    applyEditsToPanel(out, ownCutEdits, ownHoleEdits, thick, face, m => sideWarns.push(m));
    deps.editNode(node, 'Скетч', n => { n.panel = out; });
    // габарит вслед за применённым контуром (Ф2b): камера/зеркалление «спины»
    // работают по актуальной геометрии, а не по снимку на входе
    ext = liveExt();
    return true;
  }

  /** «Применить»: правки → модель, затем закрыть редактор. */
  function apply() {
    if (!editable) { dispose(); return false; }
    if (!applyEdits()) return false;
    dispose();
    return true;
  }

  /**
   * «Сохранить»: применить правки к детали и вернуться в 3D-режим.
   *
   * ФАЙЛ НЕ ПИШЕТСЯ. Выгрузка model.xml — отдельное действие в 3D-режиме
   * (Ctrl+S / «Сохранить в файл»), как в БАЗИС/ClassCAD: чертеж применяется
   * к детали, а файл выгружается один раз, осознанно. Раньше кнопка чертежа
   * при возврате в 3D ещё и выбрасывала файл без спроса (жалоба пользователя:
   * «кнопка сохранения чертежа триггерит сохранение файла при возвращении
   * в 3д режим»).
   *
   * Порядок прежний: после применения геометрия паза в скетче может устареть
   * (паз переехал за гранью), поэтому редактор закрываем.
   */
  function saveModel() {
    if (!editable) { dispose(); return; }
    if (!applyEdits()) { toast('Правки не применены', 'err'); return; }
    dispose();
    toast('Правки применены к детали — файл сохраните в 3D (Ctrl+S)', 'ok');
  }

  function cancel() { dispose(); }

  function dispose() {
    closeCtxMenu();                       // открытое контекстное меню не должно пережить редактор
    removeEventListener('resize', onResize);
    window.removeEventListener('bv-theme', onTheme);
    if (offLayout) offLayout();
    deps.renderer.domElement.removeEventListener('pointerdown', down);
    deps.renderer.domElement.removeEventListener('pointermove', move);
    deps.renderer.domElement.removeEventListener('pointerup', up);
    deps.renderer.domElement.removeEventListener('dblclick', dbl);
    deps.renderer.domElement.removeEventListener('wheel', wheel);
    document.removeEventListener('keydown', key, true);
    document.body.classList.remove('sk2d');
    cleanupToolbars();
    unmountDockPanels();
    cmdBar.destroy();
    root.remove();
    if (deps.onDispose) deps.onDispose();
  }

  const mode = {
    camera: cam3d,
    get sketch() { return sk; },
    get selection() { return [...state.sel]; },
    /* выделенные ЕДИНИЦЫ (итерация 44): 'contour:0' / 'cut:3' / 'hole:1'.
       Кэша нет — состав выводится на лету из выделения (selUnitsNow). */
    selUnits: () => [...selUnitsNow()],
    /* Выделить единицу по ключу ('cut:3', 'contour:0', 'hole:1') —
       для панели «Сущности», MCP-моста и автотестов. */
    selectUnitByKey: key => {
      const e = sk.entities.find(x => {
        const k = unitKeyOf(sk, x);
        return !!k && k.key === key;
      });
      if (!e) return 0;
      selectUnit(sk, state, unitOf(sk, e));
      draw(); refreshPanel();
      return state.sel.size;
    },
    /* режим последнего жеста выделения: true — посегментно (Ctrl+Shift) */
    selGranular: () => state.selGranular,
    view: {
      project, unproject,
      fit: () => { resize(); draw(); },
      /* Состояние кадра — по камере 3D: cx/cy — панельные координаты цели
         взгляда (мм), zoom — масштаб относительно «вписанного». */
      state: () => view3d.state(),
      /* Границы кадра в мм панели — по четырём углам холста (обратная
         проекция): при произвольном крене камеры это осевой габарит. */
      bounds: () => frameBoundsMm(),
      fitAll, zoomToSelection, showBox,
      // зум/панорама в пикселях экрана (для программного управления)
      zoom: f => { view3d.zoomAt(area.x + area.w / 2, area.y + area.h / 2, f, rw, rh); draw(); },
      pan: (dx, dy) => { view3d.pan(dx, dy, rw, rh); draw(); },
      zoomAtPixel: (px, py, f) => { view3d.zoomAt(px, py, f, rw, rh); draw(); }
    },
    setTool,
    /* Правка размера извне (панель параметров, MCP-мост, автотесты):
       тот же путь, что и ввод значения в панели, — размер ведёт геометрию. */
    setDimValue: (id, value) => panelCtx().setParamDimValue(id, value),
    /* Выделение и свойства элемента (панель «Скетч», автотесты, MCP-мост) */
    setSelection: ids => { state.sel = new Set(ids || []); state.selGranular = false; draw(); refreshPanel(); },
    elementProps: id => elementProps(sk, id),
    setElementProp: (id, key, value) => setElementProp(id, key, value),
    /* стиль отрисовки сущности — по правилу стороны (проверки, MCP-мост) */
    entityStyle: id => {
      const e = sk.entities.find(x => x.id === id);
      if (!e) return null;
      return styleOf(e, { selected: isSelected(e, unitsCache().get()) });
    },
    /* активная сущность (мир): что правим и куда попадают новые построения */
    activeEntity: () => state.activeEntity,
    setActiveEntity: id => setActiveEntity(id),
    /* текущая грань и её переключение (правило стороны, автотесты, MCP-мост) */
    face: () => face,
    setFace: f => { setFace(f); return face; },
    /* параметры активной операции (для панели «Сущности» и MCP-моста) */
    activeOp: () => activeOpInfo(),
    setOpParam: (key, value) => setOpParam(key, value),
    /* профиль операции (итерация 47): назначение сечения и запись в
       библиотеку — тот же путь, что и кнопки панели «Сущности» */
    assignSectionToOp: idx => assignSectionToActiveOp(idx),
    saveSectionToLibrary: (idx, name) => saveSectionToLibrary(idx, name),
    /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): свой чертёж сечения паза */
    section: {
      open: idx => openSectionEditor(idx),
      openPending: () => openSectionEditor(null),
      apply: () => (sectionEditor ? sectionEditor.apply() : false),
      state: () => {
        if (!sectionEditor) return null;
        /* «dirty» ведём здесь: перезагрузка контекста в редакторе сбрасывает
           его собственный флаг, а несохранённое сечение живёт в sectionDraft.
           «own» считаем СВЕЖЕ: после смены грани операция могла оказаться
           на другой стороне — правило стороны (итерация A) должно это видеть. */
        const own = sectionCtx && sectionCtx.idx != null
          ? sideState(cutSide((panel.cuts || [])[sectionCtx.idx] || {}, thick), face).own
          : true;
        return { ...sectionEditor.state(), own, dirty: sectionDirty };
      },
      contour: () => (sectionEditor ? sectionEditor.contour() : null),
      setTool: t => sectionEditor && sectionEditor.setTool(t),
      project: p => (sectionEditor ? sectionEditor.project(p) : null),
      isOpen: () => !!sectionCtx,
    },
    /* библиотека профилей (итерация 51): список, переименование, удаление,
       выгрузка и загрузка — управление записями извне и из панели */
    profileLib: {
      list: () => loadUser(),
      rename: (id, name) => renameProfileInLibrary(id, name),
      remove: id => deleteProfileInLibrary(id),
      exportFile: () => exportProfileLibrary(),
      importFile: () => importProfileLibrary(),
    },
    /* миры точек (id точки → мир) — для проверок склейки */
    pointWorlds: () => Object.fromEntries(worldMapOfPoints(sk)),
    /* цвета видов сущностей — для проверок на холсте */
    entityColors: () => ({
      ink: THEME.ink, inkDim: THEME.inkDim, groove: THEME.groove,
      pocket: THEME.pocket, mill: THEME.mill, drill: THEME.drill,
      drillDim: THEME.drillDim, end: THEME.end
    }),
    solve: () => solve(sk),
    // геометрические ограничения (итерация 45)
    constraintsList: () => constraintsList(),
    removeConstraints: () => removeConstraintsOnSelection(),
    // контекстное меню (итерация 45)
    ctxMenuAt: (x, y, worldId) => openCtxMenuAt(x, y, worldId),
    ctxMenuOpen: () => !!document.querySelector('.rcad-ctxmenu'),
    ctxMenuClose: () => closeCtxMenu(),
    setOpKind: (idx, kind) => setOpKind(idx, kind),
    apply,
    applyEdits,
    saveModel,
    cancel,
    dispose,
    // узловые точки выделенного — для проверок и внешних инструментов
    grips: () => gripsForSelection(sk, state.sel),
    hoverGrip: () => state.hoverGrip,
    // режим редактирования узлов и фантом операции — для проверок
    nodeEdit: () => (state.nodeEdit
      ? { ids: [...state.nodeEdit.ids], sel: [...state.nodeEdit.sel] }
      : null),
    previewPolys: () => state.previewPolys,
    // активная привязка курсора — для проверок и автотестов
    snap: () => (state.snap ? { ...state.snap } : null),
    // состояние сетки: включена ли, базовый шаг и ФАКТИЧЕСКИЙ нарисованный
    // шаг (адаптивный: при мелком зуме берётся кратный) — для подсказки и тестов
    grid: () => ({ show: !!state.showGrid, step: state.gridStep, shown: gridStepShown }),
    // состояние инструмента «Соединить» — для проверок и автотестов
    join: () => ({ ids: state.join ? [...state.join.ids] : [], sel: [...state.sel] }),
    // кромки детали (по граням) — для панелей и автотестов
    edgeRows: () => edgeRows(livePanel()),
    butts: () => (state.butts || []).map(b => ({ ...b })),
    // зона чертежа (px в окне) — для проверок: под панелями чертежа нет
    area: () => ({ ...area })
  };
  mountDockPanels();
  togglePanel('edit');
  resize();          // после появления панелей — зона чертежа учитывает их ширину
  draw();
  return mode;
}

