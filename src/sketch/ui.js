import * as THREE from 'three';
import * as M from './model.js';
import { solve } from './solver.js';
import { dimStyleOf, setDimStyle, nextDimId } from './dims.js';
import { dimsInBox } from './dims.js';
import { trimEntity, trimByBoundary, extendEntity, intersectSnapEntities, removedPartByBoundary, extendPreview } from './interactions.js';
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
import { openMaterialPicker } from '../mateditor.js';
import { openEdgeEditor } from '../edgeeditor.js';
// Модель вида 2D-редактора (src/sketch/nav.js) удалена (подпроект C): кадром
// владеет камера 3D — 2D-слой проецируется той же камерой, что и сама деталь.
import { sketchPaletteGroups } from './ui/palette.js';
import { icon } from '../ui/design/icons.js';
import { syncThemeButton } from '../ui/design/theme.js';
import { announce } from '../ui/design/a11y.js';
import { createOptionsCard } from './ui/options.js';
import { buildSnapPanel } from './ui/snappanel.js';
// Модификации и семейства дуг — как namespace (используются как MOD./FAM.).
import { MOD, FAM } from './ui/geomarea.js';
import { drawSketchOverlays } from './ui/overlays.js';
import { conflictTitles } from './ui/panels.js';
import { openCtxMenu, closeCtxMenu } from './ui/ctxmenu.js';
import { buildStandardPanel } from './ui/panelbuild.js';
import { createSectionPanelController } from './ui/sectionpanel.js';
import { SECTION_TOOLS, sectionToEditor } from './section-editor.js';
import { createPanelCtx } from './ui/session-context.js';
import { createPointerHandlers } from './ui/pointer.js';
import { createDrawToolsHandler } from './ui/drawtools.js';
import { createSelectToolsHandler, NODE_EDIT_PROMPT, resetNodeEditState } from './ui/selecttools.js';
import { createCurveToolsHandler } from './ui/curvetools.js';
import { createOpToolsHandler } from './ui/optools.js';
import { createGeomToolsHandler } from './ui/geomtools.js';
import { createMiscToolsHandler } from './ui/misc-tools.js';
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
import { addPanel, removePanel, setPanelVisible, setPanelScope, isPanelVisible, onLayout } from '../panels.js';
import { createCmdBar } from './ui/cmdbar.js';
import { COMMANDS, findCommand, variantsOf, rememberVariant, lastVariant,
  CONSTRAINTS, entryForHotkey, titleOf } from './commands.js';
import { toolName, toolHelp, toolStep, toolSteps } from './tools.js';
import { mountSketchToolbars } from './ui/toolbands.js';
import { toolbarLayout } from '../toolbar.js';
import { createTheme } from './ui/theme.js';
import { createHistory } from './ui/history.js';
import { elementProps, applyProp } from './props.js';
// Размеры и выражения — одним входом (фасад П4).
import {
  makeLinearDim, makeRadiusDim, makeAngleDim, dimChain, setDimValue, rebuildDims,
  dimConstraintIds, DIM_TYPES, captureDimRefs, rebindDims, dimText,
  dimGripsOf, dimGripsAll, dimGripTarget, pickDimGrip, pickDim, moveDimLineTo,
  autoDims, AUTO_DIM_DEFAULTS,
  resolveExpressions, constList,
  looksLikeExpr, evaluate,
  openInlineEditor,
} from './ui/dimsarea.js';
import { createAutoDimActions } from './ui/autodim-actions.js';
// Привязки и выделение — одним входом (фасад П4).
import {
  snapCandidates, orthoPoint, polarPoint, nearestOnEntity,
  perpCandidates, tangentCandidates, parallelPoint,
  DEFAULT_SNAPS, SNAP_MODES, SNAP_LABEL, POLAR_STEP, ORTHO_ZONE_DEG, snapHotkeyKinds,
  selectInBox, applyBoxSelection, inRect, entityHitsBox,
  unitOf, unitElements, selectUnit, selectElements, toggleElement,
  boxSelectUnits, unitKeyOf, makeUnitsCache,
  findAlign,
  snapModel,
} from './ui/snaparea.js';
import { pickOsnap, dragSuppress } from './osnap.js';
import { tempReferenceSnapCandidates, nearestTempPoint } from './temp-points.js';
import { startSketchSession } from './ui/sessions.js';
import { syncSessionPreview } from './session.js';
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
  // Мировая рамка узла от хоста (с учётом повёрнутых родителей/блоков):
  // 2D-слой проецируется той же камерой 3D, поэтому localToWorld/localDir
  // обязаны быть мировыми, а не локальными n.pos/n.quat.
  const wf = deps.world;
  if (wf && wf.quat) quat.copy(wf.quat);
  else if (node.quat) quat.set(node.quat.x, node.quat.y, node.quat.z, node.quat.w);
  const pos = wf && wf.pos ? wf.pos.clone()
    : (node.pos ? new THREE.Vector3(node.pos.x, node.pos.y, node.pos.z) : new THREE.Vector3());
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
  const status = el('div', '');
  status.className = 'rcad-status sk-status-dof';
  root.append(cv);
  const statusHost = document.getElementById('statusbar');
  if (statusHost) statusHost.appendChild(status); else root.append(status);
  document.body.append(root);
  // 2D-режим: прячем интерфейс 3D (панели дерева/свойств, панели инструментов) — как в ClassCAD
  document.body.classList.add('sk2d');
  setPanelScope('sketch');
  const ctx = cv.getContext('2d');

  /* --- панель параметров (консоль инструмента) --- */
  const cmdBar = createCmdBar(root, {
    statusbar: statusHost,
    onUndoStep: () => (state.target === 'section' && sectionController.hasEditor()
      ? sectionController.cancel() : cancelStep()),
    onFinish: () => (state.target === 'section' && sectionController.hasEditor()
      ? sectionController.finish() : finishCommand()),
    onCancel: () => (state.target === 'section' && sectionController.hasEditor()
      ? sectionController.cancel() : cancelCommand()),
    onHelp: () => cmdBar.setMessage(toolHelp(state.target === 'section' ? sectionController.getState()?.tool || state.tool : state.tool), 'info'),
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
    showConstr: false, activeDim: null, showEdges: true, showLeaders: true,
    hoverEdge: null, selEdge: null,   // ребро под курсором / выбранное из таблицы кромок
    selEdges: new Set(),              // выбранные выносные линии (multi-select)
    hoverLeader: null,                // выносная линия под курсором
    leaderLabels: [],                 // rect'ы выносных линий для hit-testing (заполняются в draw)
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
    cursorRaw: null,      // сырая позиция курсора без привязки
    tempPoints: [],       // временные опорные точки Rhino (Ctrl — поставить/снять)
    tempPointSeq: 1,
    ctrlUsed: false,      // Ctrl использовался как модификатор, не как tap-точка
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
    previewShape: null,     // предпросмотр фигуры (окружность/эллипс/дуга)
    // P2-2: параметры после коммита привязаны к созданной геометрии.
    // filletCommitted/offsetCommitted хранят снимок скетча ДО операции и
    // параметры коммита — правка поля в панели пересобирает геометрию,
    // а не только состояние инструмента.
    filletCommitted: null,  // { ids, r, side, mode, which, beforeJson }
    offsetCommitted: null,  // { idx, dist, mode, corners, beforeJson }
    // P2-3: legacy drawing tools — params after commit привязаны к геометрии.
    // Каждый комммит хранит снимок скетча ДО операции (beforeJson) и исходные
    // параметры; правка поля в панели пересобирает геометрию из снимка.
    ellipseCommitted: null,    // { c:{x,y}, rx, ry, beforeJson }
    arcCommitted: null,        // { a:{x,y}, b:{x,y}, r, beforeJson }
    slotCommitted: null,       // { variant, pts:[...], w, beforeJson }
    polygonCommitted: null,    // { kind, center?|p0,p1?, r, n, beforeJson }
    circle2tanCommitted: null, // { lineIds:[id1,id2], r, near:{x,y}, beforeJson }
    rectRoundedCommitted: null,// { a:{x,y}, b:{x,y}, r, beforeJson }
    cutoutCommitted: null,     // { pts:[...], beforeJson }
    // P2: params after commit сессионных операций (chamfer/connect/offsetMultiple,
    // ui/sessions.js): снимок скетча ДО операции + параметры коммита.
    sessionCommitted: null,  // { tool, ids|entityId, params, beforeJson }
    // P2: params after commit трансформов (move/rotate, mirror/copy/scale/pattern):
    // снимок скетча ДО операции + параметры коммита; правка поля в панели
    // пересобирает геометрию из снимка (reapplyMove/reapplyMod).
    moveCommitted: null,  // { tool, ids, pts, base, params, beforeJson }
    modCommitted: null    // { kind, ids, base/axis/center/dir, wholeLoop, params, beforeJson }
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
      /* P2-2/P2-3: отмена/повтор сбрасывает комммитнутые операции — их снимок
         beforeJson больше не соответствует текущему скетчу. */
      state.filletCommitted = null;
      state.offsetCommitted = null;
      state.ellipseCommitted = null;
      state.arcCommitted = null;
      state.slotCommitted = null;
      state.polygonCommitted = null;
      state.circle2tanCommitted = null;
      state.rectRoundedCommitted = null;
      state.cutoutCommitted = null;
      state.sessionCommitted = null;
      state.moveCommitted = null;
      state.modCommitted = null;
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
    openSectionForCutEntity(ents[0]);
  }

  /** Выбор траектории паза открывает его профиль в отдельном редакторе.
   *  Сам профиль не создаётся в sk.entities и никогда не попадает на канвас детали. */
  function openSectionForCutEntity(e) {
    if (!e || !e.meta || e.meta.role !== 'cut') return false;
    const idx = e.meta.idx;
    const cut = (panel.cuts || [])[idx];
    if (!cut || !cut.traj || !cut.traj.elems || !cut.traj.elems.length) return false;
    return sectionController.openEditor(idx);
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
    // относятся именно к нему.
    const prev = (liveCache && liveCache.panel && liveCache.panel.contour)
      ? liveCache.panel.contour : panel.contour;
    const prevIds = (liveCache && liveCache.panel && liveCache.panel.ids)
      ? liveCache.panel.ids : [];
    // Исходные butts — из КЭША (live-результат предыдущего пересчёта), а не из
    // state.butts: state.butts обновляется только в commitButts(), иначе
    // livePanel() при каждом draw() кумулятивно пересчитывает кромки → дубли.
    const prevButts = (liveCache && liveCache.panel && liveCache.panel.butts)
      ? liveCache.panel.butts
      : (state.butts || []);
    const prevButtEid = (liveCache && liveCache.buttEid)
      ? liveCache.buttEid
      : (state.buttEid || []);
    // контур — плоским списком (как в БАЗИС): элементы всех граней подряд,
    // кромка адресуется парой (elem — индекс в списке, cutIndex — номер грани)
    const p = {
      ...panel,
      contour: { ccw: flat.ccw !== false, elems: flat.elems },
      ids: flat.ids,
      butts: prevButts.map(b => ({ ...b }))
    };
    // пересчёт кромок: сначала по ИСТОЧНИКУ ребра (id сущности — кромка едет
    // за своим ребром даже при растяжении стороны), затем по геометрии
    const r = remapButtsBySource(p, p.contour, { elems: flatContour({ contour: prev }).elems }, {
      inherit: true,
      src: prevButtEid,
      oldSrc: prevIds,
      newSrc: flat.ids
    });
    // НЕ обновляем state.butts здесь — только кэш. state.butts меняет commitButts().
    liveCache = { rev: skRev, sk, panel: p, ids: flat.ids, buttEid: r.src.slice() };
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
    liveCache = { rev: skRev, sk, panel: lp, ids, buttEid: state.buttEid.slice() };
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
          onEnter: () => { if (state.target !== 'section') commitAssign(); }
        };
      }
      return {
        key: f.key, label: f.label, unit: f.unit, value: f.value == null ? '' : String(f.value),
        onChange: v => { const n = toNumber(v); if (n != null) p[f.key] = n; },
        onEnter: v => { const n = toNumber(v); if (n != null) p[f.key] = n; if (state.target !== 'section') commitAssign(); }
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
    const operationSide = pending ? (pending.front === 'top' ? 'top' : 'bottom') : side;
    const p2 = pending ? { ...p, profile: '' } : p;
    const rec = buildNewCut(kind, {
      traj, thk: t,
      side: operationSide,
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
      e.meta = { ...(e.meta || {}), role: 'cut', idx, side: operationSide, kind: kindName, seg: i };
    });
    state.assign = null;
    state.variant = null;
    cmd.setParams(null);
    cmd.set(0, '');
    setActiveEntity('cut:' + idx);
    toast('Операция создана: ' + kindLabel(kind), 'ok');
    draw(); refreshPanel();
    if (pending) {
      const created = sk.entities.find(e => e.meta && e.meta.role === 'cut' && e.meta.idx === idx);
      if (created) openSectionForCutEntity(created);
    }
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

  /* Контекст сессии для панелей вынесен в ui/session-context.js (Ф1
     декомпозиция): createPanelCtx(deps) строит panelCtx() по явному
     deps-интерфейсу. Изменяемые значения сессии (sk, face, ext, exprState)
     и поздно объявленные const (cmd, sectionController, autoDimOpts)
     передаются getter'ами — callback'ы панелей читают живые значения, а не
     снимки. Поведение и публичный контракт панелей не изменились. */

  /**
   * Открыть редактор кромок для 2D-скетча: настроить кромку (материал,
   * артикул, толщина, ширина, припуск, подрез, свес) или выбрать из каталога.
   * После «Применить» параметры сохраняются в state.edge* (текущая кромка).
   * @param {object} [opts] { activateTool: boolean } — активировать инструмент
   *   нанесения кромки после применения (по умолчанию true).
   */
  function openEdgeConfig2D(opts = {}) {
    const activateTool = opts.activateTool !== false;
    const lp = livePanel();
    const pseudoNode = { panel: lp, artPos: 'Деталь', name: 'Деталь' };
    openEdgeEditor([pseudoNode], {
      applyEdges: (nodes, o) => {
        // сохраняем параметры кромки в state для инструмента «edge»
        state.edgeMat = o.mat || 'Кромка 1×19';
        state.edgeMatArt = o.matArt || '';
        state.edgeSign = o.sign || '';
        state.edgeThick = o.thick || 1;
        state.edgeWidth = o.width || 19;
        state.edgeAllow = o.allow != null ? o.allow : 1;
        state.edgeClip = o.clip !== false;
        state.edgeOver = o.over != null ? o.over : 0;
        if (activateTool) {
          // активируем инструмент нанесения кромки на рёбра контура
          setTool('edge');
          toast('Кромка настроена. Кликайте по рёбрам контура (ESC — завершить)', 'ok');
        } else {
          toast('Текущая кромка выбрана. Параметры — в панели «Новая кромка»', 'ok');
          refreshPanel();
        }
      }
    });
  }

  /** Назначить текущую кромку (state.edge*) на все рёбра всех граней детали. */
  function addEdgeToAllFaces() {
    const lp = livePanel();
    const prevButts = (lp.butts || []).map(x => ({ ...x }));
    const prevSrc = (state.buttEid || []).slice();
    const targets = [];
    for (const f of facesOfPanel(lp)) {
      for (const i of (f.idx || [])) targets.push({ elem: i, cutIndex: f.cutIndex });
    }
    assignButtsTo(lp, targets, {
      mat: state.edgeMat || 'Кромка 1×19',
      matArt: state.edgeMatArt || '',
      sign: state.edgeSign || state.edgeMat || '',
      thick: state.edgeThick || 1,
      width: state.edgeWidth || 19,
      allow: state.edgeAllow != null ? state.edgeAllow : 1,
      clip: state.edgeClip !== false,
      over: state.edgeOver != null ? state.edgeOver : 0,
    });
    commitButts(lp, prevButts, prevSrc);
    draw();
    refreshPanel();
    toast('Текущая кромка назначена на все грани', 'ok');
  }

  /** Снять все кромки со всех граней детали. */
  function clearAllEdges() {
    const lp = livePanel();
    const prevButts = (lp.butts || []).map(x => ({ ...x }));
    const prevSrc = (state.buttEid || []).slice();
    lp.butts = [];
    state.buttEid = [];
    commitButts(lp, prevButts, prevSrc);
    state.selEdges.clear();
    state.selEdge = null;
    draw();
    refreshPanel();
    toast('Все кромки сняты', 'ok');
  }

  const panelCtx = createPanelCtx({
    sk: () => sk, panel, face: () => face, thick, ext: () => ext, cutEdits,
    state, hist, node, M,
    exprState: () => exprState, cmd: () => cmd,
    sectionController: () => sectionController, autoDimOpts: () => autoDimOpts,
    toast, fail, SIDE_NAME, mapX, isSolid, visibleOn, draw,
    dimStyleOf, setDimStyle, elementProps, entityTree, unitsCache,
    buildHoleTable, grooveInfo, edgeRows, edgeSummary, edgeFaces, removeButt,
    facesOfPanel, assignButtsTo, setDimValue, loopsOf, applyOffset, deleteLoop,
    setOuterLoop, deleteAux, loadUser, holeEntity, editHoleOp, applyHoleSize,
    selectHole, getCutEdit, setCutEdit, selectCut, consts, setConst, addConst,
    removeConst, setDimName, setDimExpr, setPanelSize, exprFocus,
    clearNonDriving, livePanel, commitButts, setActiveEntity, activeOpInfo,
    setOpParam, refreshPanel, solveNow, setElementProp, withDimRebind,
    systemConsts,
    placeAutoDims: () => placeAutoDims(), clearAutoDims: () => clearAutoDims(),
    autoDimCount: () => autoDimCount(), setTool,
    removeConstraintsOnSelection, removeConstraintById, constraintsList,
    setOpKind, assignSectionToActiveOp, saveSectionToLibrary,
    renameProfileInLibrary, deleteProfileInLibrary, exportProfileLibrary,
    importProfileLibrary, openCtxMenuAt, openSketchPanel,
    openEdgeConfig2D, addEdgeToAllFaces, clearAllEdges,
  });

  /* --- панели редактора: как в основном интерфейсе — колонка справа,
         сворачиваются кликом по заголовку, стыкуются перетаскиванием --- */
  const SK_PANELS = [
    { id: 'options', title: 'Опции эскиза' },
    { id: 'snaps', title: 'Привязки' },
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
  function mountDockPanels() {
    // У 2D свой постоянный набор панелей и своя сохранённая раскладка.
    // options/edit открыты только при первом создании; дальше видимость
    // принадлежит пользователю и переживает выход из редактора.
    SK_PANELS.forEach(p => {
      let box = panelBoxes.get(p.id);
      if (!box) { box = el('div', ''); box.className = 'rcad-panel'; }
      panelBoxes.set(p.id, box);
      addPanel('sk-' + p.id, p.title, box, 'right', {
        scope: 'sketch',
        defaultHidden: p.id !== 'options' && p.id !== 'edit'
      });
    });
  }

  function unmountDockPanels() {
    for (const p of SK_PANELS) {
      // removePanel оставляет запись раскладки: следующее открытие 2D
      // восстановит положение и видимость, а не создаст панель заново.
      removePanel('sk-' + p.id);
      panelBoxes.delete(p.id);
    }
    opsBox = null;
  }

  /** Открыть панель 2D-режима (Ф3b: панели не исключают друг друга). */
  function openSketchPanel(id) {
    if (!isPanelVisible('sk-' + id)) togglePanel(id);
    else draw();
    // При нескольких открытых панелях колонка прокручивается: не оставляем
    // открытую панель (в частности «Сечение паза») за нижним краем окна.
    requestAnimationFrame(() => {
      const wrap = document.querySelector('.panel[data-pid="sk-' + id + '"]');
      if (wrap) wrap.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function togglePanel(id) {
    const key = 'sk-' + id;
    const vis = !isPanelVisible(key);
    setPanelVisible(key, vis);
    if (vis) {
      const box = panelBoxes.get(id);
      if (box && id !== 'options') { box.innerHTML = ''; buildPanel(id, box); }
    }
    draw();
  }

  /* --- редактор сечения (подпроект B) -------------------------------------
     Панель «Сечение паза» вынесена в ui/sectionpanel.js (Ф1 декомпозиция):
     контроллер инкапсулирует состояние редактора (singleton editor, draft,
     offset, грань, библиотека) и сборку DOM. Хост передаёт явный интерфейс
     deps — состояние и действия 2D-редактора. Поведение не меняется. */

  const sectionController = createSectionPanelController({
    thick, panel, state, cutEdits,
    getFace: () => face,
    toast, fail, draw, refreshPanel, setTarget, openSketchPanel,
    setStatus: msg => cmd.set(null, msg),
    getSectionBox: () => panelBoxes.get('section'),
    isPanelVisible,
    saveSectionToLibrary,
    commitPendingSection: () => {
      if (!state.assign || state.assign.kind !== 'profileGroove' || !state.sectionPending) return false;
      const before = (panel.cuts || []).length;
      commitAssign();
      return (panel.cuts || []).length === before + 1;
    },
  });

  function buildPanel(id, box) {
    if (id === 'options') return; // карточка создана один раз и обновляется в draw()
    if (id === 'snaps') {
      buildSnapPanel(box, {
        state, setSnapMode, draw, clearTempPoints,
      });
      return;
    }
    const ctx = panelCtx();
    if (id === 'section') { sectionController.buildPanel(box); return; }
    buildStandardPanel(id, box, ctx, { onOpsBox: b => { opsBox = b; } });
  }

  /** Пересобрать открытые панели — после правки операции, константы или выражения. */
  function refreshPanel() {
    for (const [id, box] of panelBoxes) {
      if (id === 'options') continue; // не пересоздаём статическую карточку опций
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
    // Зона чертежа: консоль параметров, док-панели и докированные полосы
    // инструментов не участвуют в чертеже. Особенно важен верхний отступ:
    // два ряда тулбаров иначе перекрывают геометрию и перехватывают клики.
    const tb = toolbarLayout();
    const bandPx = 52; // фиксированная высота/ширина dock-полосы toolbar.js
    let left = 0, right = 0, top = 0, bottom = 0;
    const bands = [...document.querySelectorAll('.tb-band')];
    if (!bands.length) {
      // Запас для первого кадра до renderBands: layout ещё не успел построить DOM.
      left = tb.left * bandPx; right = tb.right * bandPx;
      top = tb.top * bandPx; bottom = tb.bottom * bandPx;
    }
    const visibleRect = el => {
      const b = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return b.width > 0 && b.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' ? b : null;
    };
    // Берём фактические rect полос, а не только число полос: left/right dock и
    // несколько рядов тулбаров иначе отнимают неправильную зону от холста.
    for (const el of bands) {
      if (el.classList.contains('float')) continue;
      const b = visibleRect(el);
      if (!b) continue;
      const side = el.dataset.side;
      if (side === 'top') top = Math.max(top, b.bottom - r.top);
      else if (side === 'bottom') bottom = Math.max(bottom, r.bottom - b.top);
      else if (side === 'left') left = Math.max(left, b.right - r.left);
      else if (side === 'right') right = Math.max(right, r.right - b.left);
    }
    const dock = dockInsets(r);
    left = Math.max(left, dock.left); right = Math.max(right, dock.right);
    const statusBarEl = statusHost || (cmdBar && cmdBar.el ? cmdBar.el : null);
    const sb = statusBarEl ? visibleRect(statusBarEl) : null;
    if (sb) bottom = Math.max(bottom, r.bottom - sb.top);
    area = {
      x: left, y: top,
      w: Math.max(200, rw - left - right),
      h: Math.max(200, rh - top - bottom)
    };
    /* Кадр живёт в камере 3D: обновляем фрустум под текущий холст и вводим
       деталь в зону чертежа (иначе она уедет под правые панели). Масштаб при
       перестановке панелей не сбрасывается — окно не «прыгает». */
    view3d.layout(area, rw, rh);
  }

  /**
   * Занятые док-панелями полосы слева/справа (px). Считаем фактические видимые
   * панели, а не всю колонку: пустая колонка не должна блокировать холст.
   */
  function dockInsets(r) {
    let left = 0, right = 0;
    const canvasRight = r.left + r.width;
    const middle = r.left + r.width / 2;
    for (const col of document.querySelectorAll('.dockcol')) {
      const cb = col.getBoundingClientRect();
      const cs = getComputedStyle(col);
      if (!cb.width || cs.display === 'none' || cs.visibility === 'hidden') continue;
      let x0 = Infinity, x1 = -Infinity;
      for (const p of col.querySelectorAll(':scope > .panel')) {
        const pb = p.getBoundingClientRect();
        const ps = getComputedStyle(p);
        if (!pb.width || !pb.height || ps.display === 'none' || ps.visibility === 'hidden') continue;
        x0 = Math.min(x0, pb.left); x1 = Math.max(x1, pb.right);
      }
      if (!isFinite(x0)) continue;
      if (x1 <= middle) left = Math.max(left, x1 - r.left);
      else if (x0 >= middle) right = Math.max(right, canvasRight - x0);
    }
    return { left: Math.max(0, Math.min(r.width, left)), right: Math.max(0, Math.min(r.width, right)) };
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
    // Dock-панель привязок живёт независимо от всплывающего меню:
    // синхронизируем и её галочки при переключении из топбара.
    document.querySelectorAll('.rcad-snaprow input[data-snap]').forEach(cb => {
      cb.checked = !!state.snaps[cb.dataset.snap];
    });
  }

  /** Базовая точка для орто/полярной/параллельной/перпендикулярной привязки. */
  function snapBase() {
    /* Опорная точка под курсором — приоритет над базой команды.
       Это позволяет строить перпендикуляр/параллель FROM temp point
       без предварительного клика по ней (Rhino reference point). */
    if (isManipulating() && state.tempPoints && state.tempPoints.length) {
      const cur = state.cursor || state.cursorRaw;
      if (cur && Number.isFinite(cur.x) && Number.isFinite(cur.y)) {
        const near = nearestTempPoint(state.tempPoints, cur, SNAP_PX * mmPerPixel() * 2);
        if (near) return near;
      }
    }
    if (state.snap && state.snap.reference) return state.snap;
    /* Во время transform база команды — точка отсчёта орто/полярной,
       а не последняя вершина построения. */
    if (state.moveState && state.moveState.base) return state.moveState.base;
    if (state.mod && state.mod.base) return state.mod.base;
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

  /** Временная опорная точка Rhino: Ctrl — поставить, повторный Ctrl — снять.
   *  Точка существует только внутри активной редактуры/манипуляции. */
  function toggleTempPoint(p) {
    if (!isManipulating()) {
      if (state.tempPoints.length) clearTempPoints();
      return false;
    }
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    const s = project(p);
    const idx = (state.tempPoints || []).findIndex(t => {
      const q = project(t);
      return q && Math.hypot(q.x - s.x, q.y - s.y) <= SNAP_PX;
    });
    if (idx >= 0) {
      state.tempPoints.splice(idx, 1);
      toast('Временная опорная точка снята', 'info');
    } else {
      state.tempPoints.push({ id: state.tempPointSeq++, x: p.x, y: p.y });
      toast('Временная опорная точка поставлена — Ctrl ещё раз снимет её', 'ok');
    }
    draw(); refreshPanel();
    return true;
  }

  function clearTempPoints() {
    if (!state.tempPoints.length) return;
    state.tempPoints.length = 0;
    draw(); refreshPanel();
  }

  /**
   * Идёт ли манипуляция: активная команда (сессия), перетаскивание или
   * выбранный инструмент построения/правки. Привязки и их визуализация
   * считаются только в этот момент; простой ховерс курсора — нет.
   */
  function isManipulating() {
    return !state.pan && !!((state.session && !state.session.done) ||
      (state.drag && !state.drag.box) ||
      state.nodeEdit ||
      (state.moveState && state.moveState.phase > 0) ||
      (state.mod && state.mod.phase > 0) ||
      (!!state.tool && state.tool !== 'select'));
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
    /* Не привязываемся к геометрии, которая сама следует за курсором:
       nearest на перетаскиваемом отрезке иначе останавливает узел на полпути
       (обратная связь «движу — привязываюсь к двигающемуся объекту»). */
    const drag = state.drag;
    const dragEntityId = drag && (drag.id != null
      ? drag.id : (drag.gripTarget && drag.gripTarget.entityId));
    const dragPointIds = new Set(drag && drag.point != null
      ? [drag.point]
      : [...(drag && drag.ids ? drag.ids : []), ...(drag && drag.grabIds ? drag.grabIds : [])]);
    const transformIds = state.moveState && state.moveState.ids
      ? new Set(state.moveState.ids) : null;
    const modGhost = state.mod && state.mod.phase > 0 && state.mod.ghostSk
      ? state.mod : null;
    const modIds = modGhost && modGhost.ids ? new Set(modGhost.ids) : null;
    const solid = sk.entities.filter(e => {
      if (!isSolid(e)) return false;
      /* Исходник во время transform/modify доступен как отдельный
         ghost-candidate ниже; живая геометрия не должна перебивать его. */
      if (transformIds && transformIds.has(e.id)) return false;
      if (modIds && modIds.has(e.id)) return false;
      if (dragEntityId != null && e.id === dragEntityId) return false;
      if (dragPointIds.size && M.entityPoints(e).some(id => dragPointIds.has(id))) return false;
      return true;
    });
    const base = snapBase();
    // «горячие» привязки по клавишам (БАЗИС: Alt — ближайшая, Ctrl — концы/
    // центр/пересечение, F8 — середина) ограничивают набор привязок
    const hot = snapHotkeyKinds(state.keys);

    const intersectOpts = {
      intersect: intersectSnapEntities,
      cursor: p,
      tolerance: SNAP_PX * mmPerPixel(),
    };
    const cands = [
      ...(isManipulating() ? (state.tempPoints || []).map(t => ({
        x: t.x, y: t.y, kind: 'reference', reference: true, id: 'temp:' + t.id,
      })) : []),
      // Референсные линии между парами темп-точек: середина + проекция.
      // Кандидаты только для пар, где курсор близко (maxDist в мм).
      ...(isManipulating() && (state.tempPoints || []).length >= 2
        ? tempReferenceSnapCandidates(state.tempPoints, p, { maxDist: SNAP_PX * mmPerPixel() * 3 })
        : []),
      ...snapCandidates(sk, solid, intersectOpts),
    ];
    /* В времени трансформации исходник — отдельная цель привязки: он ещё
       виден призраком и не должен исчезать из оснапа вместе с живой геометрией. */
    const MV = state.moveState;
    if (MV && MV.ghostSk && MV.ids && MV.ids.length) {
      const ids = new Set(MV.ids);
      const ghostEnts = MV.ghostSk.entities.filter(e => ids.has(e.id));
      cands.push(...snapCandidates(MV.ghostSk, ghostEnts, intersectOpts));
    }
    if (modGhost && modGhost.ids && modGhost.ids.length) {
      const ids = new Set(modGhost.ids);
      const ghostEnts = modGhost.ghostSk.entities.filter(e => ids.has(e.id));
      cands.push(...snapCandidates(modGhost.ghostSk, ghostEnts, intersectOpts));
    }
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
      if (ev2) return { x: ev2.x, y: ev2.y, id: ev2.id, kind: ev2.kind, reference: !!ev2.reference };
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
      for (const ghost of [state.moveState, modGhost]) {
        if (!ghost || !ghost.ghostSk || !ghost.ids || !ghost.ids.length) continue;
        const ids = new Set(ghost.ids);
        for (const e of ghost.ghostSk.entities) {
          if (!ids.has(e.id)) continue;
          const q = nearestOnEntity(ghost.ghostSk, e, p);
          if (!q) continue;
          const s = project(q);
          const d = Math.hypot(s.x - pp.x, s.y - pp.y);
          if (d < nbd) { nbd = d; nb = q; }
        }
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
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return null;
    // Темп-id (temp:N, temp-mid:..., temp-line:...) — не id вершины скетча:
    // создаём настоящую точку, а не пробрасываем строковый ид.
    const id = s.id;
    const isTempId = typeof id === 'string' && id.startsWith('temp');
    if (merge && id != null && !isTempId) return id;
    // Координатный merge: если есть существующая точка в тех же координатах
    // (в т.ч. созданная ранее из темп-опоры) — переиспользуем её id.
    if (merge) {
      const eps = 1e-6;
      for (const p of (sk.points || [])) {
        if (Math.abs(p.x - s.x) <= eps && Math.abs(p.y - s.y) <= eps) return p.id;
      }
    }
    return M.addPoint(sk, s.x, s.y);
  }

  /**
   * Расчёт скетча. `opts` — параметры перетаскивания узла (stay/holdRadius/drag),
   * см. solveDrag. Обычный вызов solveNow() — расчёт только по ограничениям.
   */
  function solveNow(extra = [], opts = {}) {
    skRev++; // invalidate live edge cache — sketch may have changed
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
    const hasPatterns = () => sk.patterns && sk.patterns.length > 0;
    const MAX_PATTERN_ITER = 3;  // предохранитель от бесконечного цикла
    let patternIter = 0;
    let recalcChanged = false;

    do {
      recalcChanged = false;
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
        break;
      }
      /* Размеры перестраиваются под изменившуюся геометрию: значение, подпись
         и положение размерной линии — по факту. При правке самого размера
         (keepDimTargets) заданные значения не трогаем. */
      rebuildDims(sk, { follow: !keepDimTargets });
      /* Ассоциативные копии (P2): пересчитываем копии по текущей геометры
         исходников. Если копии изменились — решаем заново, чтобы
         ограничения копий были согласованы (итерация до стабилизации). */
      if (hasPatterns()) {
        const rr = MOD.recalcPatterns(sk);
        if (rr.updated > 0 || rr.dims > 0) {
          recalcChanged = true;
          patternIter++;
        }
      }
    } while (recalcChanged && patternIter < MAX_PATTERN_ITER);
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

  function pickEntityHit(p) {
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
      /* Примитивы (Rhino): point, text, hatch — пикинг по позиции */
      else if (e.type === 'point') {
        const sp = project({ x: e.x, y: e.y });
        const d = Math.hypot(pp.x - sp.x, pp.y - sp.y);
        if (d < bd) { bd = d; best = e; }
        continue;
      }
      else if (e.type === 'text') {
        const sp = project({ x: e.x, y: e.y });
        const d = Math.hypot(pp.x - sp.x, pp.y - sp.y);
        if (d < bd + 10) { bd = d; best = e; }  // текст — bigger pick area
        continue;
      }
      else if (e.type === 'hatch') {
        // Пикинг по bounding box/entities штриховки
        const ids = e.entityIds || [];
        for (const id of ids) {
          const ent = M.entityOf(sk, id);
          if (!ent) continue;
          const epts = entityPts(ent);
          for (let i = 1; i < epts.length; i++) {
            const a = project(epts[i - 1]), b = project(epts[i]);
            const d = segDist(pp, a, b);
            if (d < bd) { bd = d; best = e; }
          }
        }
        continue;
      }
      for (let i = 1; i < pts.length; i++) {
        const a = project(pts[i - 1]), b = project(pts[i]);
        const d = segDist(pp, a, b);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best ? { entity: best, distance: bd } : null;
  }

  function pickEntity(p) {
    return pickEntityHit(p)?.entity || null;
  }

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    if (!L2) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }

  function entityPts(e, sketch = sk) {
    if (e.type === 'line') {
      const a = M.pointOf(sketch, e.p1), b = M.pointOf(sketch, e.p2);
      return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    }
    if (e.type === 'arc' || e.type === 'circle') {
      const c = M.pointOf(sketch, e.c), r = e.r || 0;
      const a1 = e.type === 'circle' ? 0 : M.arcAngles(sketch, e).a1;
      const a2 = e.type === 'circle' ? 2 * Math.PI : M.arcAngles(sketch, e).a2;
      const out = [];
      for (let i = 0; i <= 32; i++) {
        const a = a1 + (a2 - a1) * (i / 32);
        out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
      }
      return out;
    }
    if (e.type === 'ellipse') return ellipsePts(sketch, e);
    if (e.type === 'spline') return catmull(e.pts.map(id => M.pointOf(sketch, id)), e.closed);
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
    const lp = livePanel();
    const geom = edgeGeometry(lp);
    if (!geom.length) return;
    // карта elem+cutIndex → индекс butt для multi-select подсветки.
    // ВАЖНО: берём butts из ЖИВОЙ панели (lp.butts), а не из state.butts —
    // после правки контура (разбиение грани) livePanel() уже пересчитал кромки
    // с наследованием, а state.butts обновляется только commitButts().
    const butts = lp.butts || [];
    const selSet = state.selEdges || new Set();
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.78;
    ctx.lineCap = 'round';
    for (const g of geom) {
      const pts = elemPoints(g).map(project);
      if (pts.length < 2) continue;
      // находим индекс butt по elem (и cutIndex, если есть)
      let bi = -1;
      for (let i = 0; i < butts.length; i++) {
        if (Number(butts[i].elem) === Number(g.elem)) { bi = i; break; }
      }
      const isSel = (bi >= 0 && selSet.has(bi)) || (g.elem != null && g.elem === state.selEdge);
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
   * Выносные линии (спецзнаки) кромок — как в БАЗИС: от середины облицованного
   * ребра наружу рисуется линия-выноска с подписью:
   *   номер кромки · подрезка (если включена) · артикул · толщина · ширина.
   * Rect'ы подписей сохраняются в state.leaderLabels для hit-testing.
   */
  function drawEdgeLeaders() {
    state.leaderLabels = [];
    const panel = livePanel();
    // ВАЖНО: берём butts из ЖИВОЙ панели (panel.butts = livePanel().butts),
    // а не из state.butts. state.butts обновляется только commitButts(), а
    // после правки контура (разбиение грани) livePanel() уже пересчитал кромки
    // с наследованием — без этого выноски наследованных кромок не рисуются.
    const butts = panel.butts || [];
    if (!butts.length) return;
    const rows = edgeRows(panel);
    const contour = (panel.contour && panel.contour.elems) || [];
    // центр панели — для направления выноски наружу
    const bb = contourBBox(panel.contour) || { cx: 0, cy: 0 };
    // габарит панели в пикселях — чтобы вынести текст за пределы детали
    const corners = [
      project({ x: bb.x0, y: bb.y0 }), project({ x: bb.x1, y: bb.y0 }),
      project({ x: bb.x0, y: bb.y1 }), project({ x: bb.x1, y: bb.y1 }),
    ].filter(Boolean);
    const pxBBox = corners.length ? {
      x0: Math.min(...corners.map(c => c.x)), x1: Math.max(...corners.map(c => c.x)),
      y0: Math.min(...corners.map(c => c.y)), y1: Math.max(...corners.map(c => c.y)),
    } : null;
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'middle';
    const placed = []; // уже занятые rect'ы — для простого избегания наложений
    // Последовательная нумерация кромок: сортируем по elem (порядок по контуру)
    // и присваиваем #1, #2, #3… только кромкам (без пропусков от рёбер без кромок).
    const seqNum = new Map();
    [...butts].sort((a, b) => Number(a.elem) - Number(b.elem))
      .forEach((b, i) => seqNum.set(b, i + 1));
    butts.forEach((b, bi) => {
      const el = contour[Number(b.elem)];
      if (!el) return;
      const row = rows[bi] || {};
      // середина ребра и перпендикулярное направление (нормаль)
      let mid, nx, ny;
      if (el.t === 'line') {
        mid = { x: (el.p1.x + el.p2.x) / 2, y: (el.p1.y + el.p2.y) / 2 };
        const ddx = el.p2.x - el.p1.x, ddy = el.p2.y - el.p1.y;
        const dl = Math.hypot(ddx, ddy) || 1;
        // перпендикуляр: (dy, -dx) — правая нормаль
        nx = ddy / dl; ny = -ddx / dl;
      } else if (el.t === 'arc' && el.c) {
        const a = (Math.atan2(el.p1.y - el.c.y, el.p1.x - el.c.x) + Math.atan2(el.p2.y - el.c.y, el.p2.x - el.c.x)) / 2;
        const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
        mid = { x: el.c.x + Math.cos(a) * r, y: el.c.y + Math.sin(a) * r };
        // радиальная нормаль от центра дуги
        nx = Math.cos(a); ny = Math.sin(a);
      } else return;
      // определяем знак нормали: какая сторона дальше от центра панели (наружу)
      const eps = 0.5;
      const dPlus = Math.hypot(mid.x + nx * eps - bb.cx, mid.y + ny * eps - bb.cy);
      const dMinus = Math.hypot(mid.x - nx * eps - bb.cx, mid.y - ny * eps - bb.cy);
      let dx = nx, dy = ny;
      if (dMinus > dPlus) { dx = -nx; dy = -ny; }
      // старт выноски — середина ребра
      const start = project(mid);
      if (!start) return;
      // подпись: номер кромки · символ подреза · артикул · толщина · ширина · припуск
      const parts = [];
      // Номер кромки — последовательный (#1, #2, #3…) в порядке следования
      // по контуру (сортировка по elem), без пропусков от рёбер без кромок.
      parts.push('#' + (seqNum.get(b) || (bi + 1)));       // последовательный номер
      if (row.clip) parts.push('≚');                       // символ подреза
      if (row.matArt) parts.push(row.matArt);              // артикул
      if (row.thick) parts.push('T' + row.thick);          // толщина
      if (row.width) parts.push('Ш' + row.width);          // ширина
      if (row.allow > 0) parts.push('ПР' + row.allow);     // припуск со значением
      const text = parts.join(' ');
      if (!text) return;
      ctx.font = '11px sans-serif';
      const tw = ctx.measureText(text).width;
      const th = 16;
      // длина выноски — чтобы текст был ЗА пределами детали
      // вычисляем, насколько нужно отодвинуться от центра, чтобы выйти за bbox
      let outDist = 30; // мм по умолчанию
      if (pxBBox) {
        const endPx = project({ x: mid.x + dx * outDist, y: mid.y + dy * outDist });
        if (endPx) {
          // если конец ещё внутри bbox — увеличиваем расстояние
          let guard = 0;
          while (endPx.x > pxBBox.x0 - 10 && endPx.x < pxBBox.x1 + 10 &&
                 endPx.y > pxBBox.y0 - 10 && endPx.y < pxBBox.y1 + 10 && guard < 20) {
            outDist += 15;
            const p2 = project({ x: mid.x + dx * outDist, y: mid.y + dy * outDist });
            if (!p2) break;
            endPx.x = p2.x; endPx.y = p2.y;
            guard++;
          }
        }
      }
      const endW = { x: mid.x + dx * outDist, y: mid.y + dy * outDist };
      const end = project(endW);
      if (!end) return;
      // позиция подписи — за концом выноски, с избеганием наложений.
      // Направление берём в ЭКРАННЫХ координатах (start→end), а не мировых —
      // при повороте камеры знак мирового dx может не совпадать с экранным.
      const screenDx = end.x - start.x;
      let lx = end.x + (screenDx >= 0 ? 4 : -tw - 8);
      let ly = end.y - th / 2;
      const rect = { x: lx - 2, y: ly - 2, w: tw + 8, h: th + 4 };
      // простое избегание наложений: сдвигаем вниз если пересекается
      let tries = 0;
      while (placed.some(r => !(rect.x + rect.w < r.x || rect.x > r.x + r.w || rect.y + rect.h < r.y || rect.y > r.y + r.h)) && tries < 10) {
        ly += th + 4;
        rect.y = ly - 2;
        tries++;
      }
      placed.push(rect);
      // рисуем выноску
      const isHover = state.hoverLeader === bi;
      const isSel = state.selEdges && state.selEdges.has(bi);
      ctx.strokeStyle = isSel ? THEME.select : (isHover ? THEME.preview : THEME.edge);
      ctx.lineWidth = isSel || isHover ? 1.6 : 1;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.lineTo(screenDx >= 0 ? lx - 2 : lx + tw + 6, ly + th / 2);
      ctx.stroke();
      // точка на ребре
      ctx.beginPath();
      ctx.arc(start.x, start.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      // фон подписи
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = isSel ? THEME.select : (THEME.bg2 || '#2a2a2a');
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.strokeStyle = isSel ? THEME.select : (THEME.line || '#555');
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      // текст
      ctx.fillStyle = isSel ? (THEME.selectInk || '#fff') : (THEME.ink || '#ddd');
      ctx.textAlign = 'left';
      ctx.fillText(text, lx + 2, ly + th / 2);
      // сохраняем для hit-testing
      state.leaderLabels.push({ ...rect, buttIndex: bi, elem: Number(b.elem), cutIndex: Number(b.cutIndex == null ? -1 : b.cutIndex) });
    });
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

  /** Узлы активного размера на холсте: размерная линия и измеряемые точки.
      Показываются, когда размер выбран (state.activeDim). */
  function drawDimGrips() {
    if (!editable) return;
    /* Ручки показываются для ВСЕХ размеров, не только для активного.
       Иначе размер невозможно выбрать кликом — ручек нет, клики не попадают.
       Активный размер подсвечивается ярче. */
    const activeId = state.activeDim;
    const allDims = (sk.dims || []).filter(d => d && !d.auto);
    if (!allDims.length) return;
    ctx.save();
    ctx.setLineDash([]);
    for (const d of allDims) {
      const isActive = d.id === activeId;
      const grips = dimGripsOf(sk, d);
      if (!grips.length) continue;
      for (const g of grips) {
        const s = project({ x: g.x, y: g.y });
        if (!s) continue;
        const col = isActive ? THEME.preview : THEME.sub;
        const alpha = isActive ? 1 : 0.5;
        if (g.kind === 'dimpoint') {
          // измеряемая точка — квадрат, как узел элемента
          const r = isActive ? 3 : 2;
          ctx.fillStyle = THEME.canvas;
          ctx.globalAlpha = alpha * 0.85;
          ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = col;
          ctx.lineWidth = isActive ? 1.2 : 0.8;
          ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
        } else {
          // размерная линия — круг с точкой inside (ручка положения)
          ctx.beginPath();
          ctx.arc(s.x, s.y, isActive ? 3.4 : 2.5, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = isActive ? 1.4 : 1;
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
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

  /** Пунктирный исходник transform/modify: снимок остаётся визуальной опорой
   *  и отдельной целью привязки, даже когда живая геометрия уже преобразована. */
  function drawGhostEntities(sourceSk, ids) {
    const idSet = new Set(ids);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = THEME.sub;
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = 1;
    for (const e of sourceSk.entities) {
      if (!idSet.has(e.id)) continue;
      let pts;
      if (e.type === 'xline') {
        const bb = M.sketchBounds(sourceSk);
        const pad = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, 100) * 2 + 1000;
        pts = xLinePoints(sourceSk, e, { x0: bb.x0 - pad, y0: bb.y0 - pad, x1: bb.x1 + pad, y1: bb.y1 + pad });
      } else pts = entityPts(e, sourceSk);
      pts = pts.map(project);
      if (pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMoveGhost() {
    const MV = state.moveState;
    if (MV && MV.ghostSk && MV.ids && MV.ids.length && MV.phase > 0) {
      drawGhostEntities(MV.ghostSk, MV.ids);
    }
    const MS = state.mod;
    if (MS && MS.phase > 0 && MS.ghostSk && MS.ids && MS.ids.length) {
      drawGhostEntities(MS.ghostSk, MS.ids);
    }
  }

  function draw() {
    /* Фон ПРОЗРАЧНЫЙ: под 2D-слоем видна 3D-деталь (режим поворота
       проекции). Непрозрачный лист здесь был бы «ширмой» поверх детали. */
    ctx.clearRect(0, 0, rw, rh);
    /* 2D-оверлей занимает весь 3D-канвас, но чертёж и сетка должны оставаться
       только в рабочей зоне. При зуме длинные xline/aux-линии иначе рисуются
       под док-панелями и тулбарами, хотя клики туда уже не попадают. */
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.x, area.y, Math.max(0, area.w), Math.max(0, area.h));
    ctx.clip();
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
    const modGhostIds = state.mod && state.mod.phase > 0 && state.mod.ghostSk && state.mod.ids
      ? new Set(state.mod.ids) : null;
    const rotateGhostIds = state.tool === 'rotate' && state.moveState
      && state.moveState.phase === 1 && state.moveState.ghostSk && state.moveState.ids
      ? new Set(state.moveState.ids) : null;
    // Кромка — под контуром: тонкая чернильная линия контура остаётся видимой,
    // а цвет кромки читается как узкий пояс снаружи.
    if (state.showEdges) drawEdges();
    if (state.showEdges && state.showLeaders) drawEdgeLeaders();
    drawMoveGhost();
    for (const e of order) {
      // Во время modify исходник рисуется только пунктирным ghost'ом,
      // а не двойным сплошным контуром под ним.
      if ((modGhostIds && modGhostIds.has(e.id))
        || (rotateGhostIds && rotateGhostIds.has(e.id))) continue;
      // торцевое отверстие — проекция сверла на грань: прямоугольник Ø × глубина
      if (e.meta && e.meta.role === 'hole' && e.meta.kind === 'end' && e.type === 'circle') {
        drawEndHole(e);
        continue;
      }
      /* Примитивы (Rhino): point, text, hatch — свой рисунок, не через entityPts */
      if (e.type === 'point') {
        const sp = project({ x: e.x, y: e.y });
        if (sp) {
          ctx.save();
          ctx.strokeStyle = isSelected(e, selUnits) ? THEME.select : THEME.end;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(sp.x - 6, sp.y); ctx.lineTo(sp.x + 6, sp.y);
          ctx.moveTo(sp.x, sp.y - 6); ctx.lineTo(sp.x, sp.y + 6);
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }
      if (e.type === 'text') {
        const sp = project({ x: e.x, y: e.y });
        if (sp) {
          ctx.save();
          ctx.fillStyle = isSelected(e, selUnits) ? THEME.select : THEME.ink;
          ctx.font = `${Math.max(10, e.height || 5)}px system-ui, sans-serif`;
          ctx.fillText(e.text || '', sp.x, sp.y);
          ctx.restore();
        }
        continue;
      }
      if (e.type === 'hatch') {
        // Штриховка: заполняем контур выбранных сущностей
        const ids = e.entityIds || [];
        const ents = ids.map(id => M.entityOf(sk, id)).filter(Boolean);
        if (ents.length) {
          ctx.save();
          ctx.beginPath();
          for (const ent of ents) {
            const pts = entityPts(ent).map(project);
            if (pts.length) {
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
              ctx.closePath();
            }
          }
          ctx.fillStyle = THEME.sub + '40';  // полупрозрачная заливка
          ctx.fill();
          ctx.restore();
        }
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
    drawDimGrips();   // узлы активного размера (размерная линия, точки)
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
    /* Временные опорные точки видны только внутри редактуры. Вне неё их
       состояние очищается, а если остаток есть — не рисуем и не snap-им. */
    for (const t of (isManipulating() ? (state.tempPoints || []) : [])) {
      const s = project(t);
      if (!s) continue;
      ctx.save();
      ctx.strokeStyle = THEME.preview;
      ctx.fillStyle = THEME.preview;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s.x - 5, s.y); ctx.lineTo(s.x + 5, s.y);
      ctx.moveTo(s.x, s.y - 5); ctx.lineTo(s.x, s.y + 5);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(s.x, s.y, 3, 0, Math.PI * 2); ctx.stroke();
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText('R' + t.id, s.x + 6, s.y - 6);
      ctx.restore();
    }
    /* Виртуальные референсные линии между парами темп-точек НЕ рисуются
       (по требованию пользователя): они существуют только как snap-кандидаты,
       маркеры привязки появляются при приближении курсора. */
    ctx.restore();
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
     здесь только то, чего в реестре нет (устаревшие/служебные id).
     P2-3: convert перенесён в реестр (COMMANDS, group 'edit', key null),
     его title берётся через titleOf — EXTRA больше не нужен. */
  const TOOL_TITLE_EXTRA = {};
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
    variant: null,     // вариант команды для variant-specific подсказок TOOL_INFO
                       // (P1-2: wired для dim — тип размера = вариант команды;
                       // остальные инструменты пока с общими шагами)
    step: 0,           // текущий шаг (0-based)
    steps: 1,          // всего шагов
    /** Начать команду: показать инструмент и первый шаг. */
    begin(tool, step = 0) {
      this.tool = tool;
      this.step = step;
      this.steps = toolSteps(tool, this.variant);
      cmdBar.setTool(toolName(tool));
      cmdBar.setPrompt(toolStep(tool, step, this.variant));
      cmdBar.setActions({ undo: step > 0, finish: false, cancel: true });
      // блок у курсора: подсказка шага и поля параметров (AutoCAD «динамический ввод»)
      cmdBar.setParams(null);
      cmdBar.showDyn(true);
      return this;
    },
    /** Перейти на шаг (или сменить подсказку). */
    set(step, prompt) {
      if (step != null) this.step = step;
      cmdBar.setPrompt(prompt != null ? prompt : toolStep(this.tool, this.step, this.variant));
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
      // P2: params after commit сессионных операций — восстановление снимка
      // ДО операции (reapplySessionCommit в ui/sessions.js)
      restoreSk(json) { sk = JSON.parse(json); sk.owner = state.activeEntity; },
      state, cmd, fail, toast, draw,
      withDimRebind,
      afterEdit() { clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel(); },
      commitLine, commitRect, commitRectC, commitRect3, commitRectRounded,
      commitCircle, commitCircle2, commitCircle3, finishChain,
      commitPoint, commitText, commitHatch,
      parseRadius, parseWH, FAM, circumcircle3,
      applyChamferBetween, applyConnect, applyOffset, loopsOf,
      // P2-3: params after commit для rectRounded (легаси drawing tool)
      reapplyRectRounded,
      // dim-сессия (P1-1): коммит через createDim хоста (hist.sync внутри),
      // вершины резолвятся тем же nearestPointId (6 px), что в легаси-потоке
      createDim, nearestPointId: pt => nearestPointId(pt, 6),
      pickEntity,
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
    /* Осевая ручка эллипса: возвращаем rx/ry — иначе эллипс останется
       пересчитанным, а узел вернётся на место. */
    if (d.gripTarget && d.gripTarget.mode === 'ellipseAxis' && d.ellipse0) {
      const e = M.entityOf(sk, d.gripTarget.entityId);
      if (e) { e.rx = d.ellipse0.rx; e.ry = d.ellipse0.ry; }
      solveNow();
      return;
    }
    /* Ручка РАЗМЕРНОЙ ЛИНИИ: возвращаем исходное положение линии. */
    if (d.dimGripTarget && d.dimGripTarget.mode === 'dimline' && d.origAt) {
      const dim = (sk.dims || []).find(x => x && x.id === d.dimId);
      if (dim) {
        dim.at = { x: d.origAt.x, y: d.origAt.y };
        if (d.origOff != null) dim.off = d.origOff;
        if (dim.label) { dim.label = dim.at; dim.x = dim.at.x; dim.y = dim.at.y; }
      }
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
    /* Сессия команды: Esc — шаг назад (Rhino «Undo» в сессии). На первом
       шаге back() = false: не оставляем активную сессию перехватывать клики,
       а отменяем команду целиком (иначе после Esc инструмент «зависает»). */
    if (state.session) {
      if (state.session.back()) { syncSessionPreview(state); draw(); return; }
      cancelCommand();
      return;
    }
    state.previewPolys = null;   // фантом операции — отменяем вместе с шагом
    if (state.tmp.length) { state.tmp = []; state.preview = null; }
    if (state.pick != null) state.pick = null;
    if (state.rubber) state.rubber = null;
    restoreDrag();
    // живой предпросмотр перемещения/поворота — назад к состоянию до жеста
    if (state.moveState && state.moveState.phase > 0) revertMove();
    // modify-операция — сброс шага (фантом снимается)
    if (state.mod && state.mod.phase > 0) { state.mod = newModState(); state.modGhost = null; }
    state.drag = null;
    state.snapExclude = null;
    state.selBox = null;
    clearTempPoints();
    if (cmd.tool) {
      cmd.step = 0;
      cmd.set(0);
      cmd.param(null);
      draw();
    }
  }

  /** Закончить команду (построение завершено) — вернуться к выбору. */
  function finishCommand() {
    if (state.tool === 'assign' && state.assign && state.target !== 'section') { commitAssign(); return; }
    if (state.session && state.session.enter()) { draw(); return; }
    if (state.tmp.length) { state.tmp = []; state.preview = null; }
    state.pick = null;
    state.rubber = null;
    if (state.tool === 'polyline' || state.tool === 'spline') finishChain();
    clearTempPoints();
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
    if (state.moveState && state.moveState.phase > 0) revertMove();
    state.drag = null;
    state.snapExclude = null;
    state.selBox = null;
    clearTempPoints();
    cmd.param(null);
    setTool('select');
    draw();
  }

  /**
   * Подтверждение активной команды (Rhino: Space / Enter / ПКМ).
   * Возвращает true, если жест подтверждения распознан.
   * Порядок: сессия → легаси-цепочка (polyline/spline) → join.
   */
  function confirmCommand() {
    if (state.tool === 'assign' && state.assign && state.target !== 'section') { commitAssign(); return true; }
    // Активная сессия (многошаговые команды)
    if (state.session && !state.session.done) {
      const before = state.session.done;
      state.session.enter();
      syncSessionPreview(state);
      draw();
      // enter() мог завершить сессию (достаточно точек) или нет
      // — в любом случае жест подтверждения обработан
      return true;
    }
    // Легаси-цепочка (polyline/spline без сессии)
    if ((state.tool === 'polyline' || state.tool === 'spline') && state.tmp.length > 1) {
      finishChain();
      draw();
      return true;
    }
    // Join: Enter завершает
    if (state.tool === 'join' && state.join && state.join.ids && state.join.ids.length >= 2) {
      applyJoin();
      return true;
    }
    return false;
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

  // Ф1 декомпозиция: drawing-tool ветки downInner (circle2tan/3tan, ellipse,
  // arcTan/arc, slot, polygon) вынесены в ui/drawtools.js. Фабрика вызывается
  // здесь — state (const, строка ~414) и cmd (const, строка ~2315) уже
  // объявлены; commit*/parse*/pickEntity/lineOf/draw/fail — function
  // declarations хоста (hoisted), передаются по ссылке без TDZ-проблем.
  const drawTools = createDrawToolsHandler({
    state, cmd, FAM,
    pickEntity, lineOf, fail, draw,
    parseRadius, parseWH,
    commitCircle2tan, commitCircle3tan, commitEllipse, commitArcTan,
    commitArc3, commitArcC, commitArc, commitSlot, commitPolygon,
  });

  // Ф1 декомпозиция: assign/select ветки downInner (assignPick, nodeEdit,
  // grip-логика, box selection) вынесены в ui/selecttools.js. Фабрика
  // вызывается здесь — все const deps (state, hist, project, toast, fail,
  // isSolid) уже объявлены; function declarations хоста (hoisted) и импорты
  // передаются по ссылке без TDZ-проблем. sk читается через getter getSk.
  const selectTools = createSelectToolsHandler({
    state, cmd, getSk: () => sk, M, project, screenPos, GRIP_PX, WORLD_FREE, hist,
    pickGrip, gripId, gripTarget, splitEntityAt,
    unitOf, unitElements, selectUnit, selectElements, toggleElement,
    isSolid, pickEntity, pickEntityHit, startNodeDrag,
    clearNonDriving, solveNow, snapPoints, arcState0,
    refreshSelectionInfo, addUnitToSel, removeUnitFromSel,
    worldKeyOf, setActiveEntity, openSectionForCut: openSectionForCutEntity,
    draw, refreshPanel, toast,
    assignPick,
    dimGripsAll, dimGripTarget, moveDimLineTo,
  });

  // Ф1 декомпозиция: curve-tool ветки downInner (join, explode, trim, extend,
  // split2) вынесены в ui/curvetools.js. Фабрика вызывается здесь — все const
  // deps (state, cmd, hist, M, toast, fail) уже объявлены; function declarations
  // хоста (hoisted) и импорты передаются по ссылке без TDZ-проблем.
  // sk — let хоста: читается через getSk, записывается через setSk (trim/extend
  // переприсваивают sk).
  const curveTools = createCurveToolsHandler({
    state, cmd, hist, M,
    getSk: () => sk, setSk: (v) => { sk = v; },
    pickEntity, fail, draw, toast,
    clearNonDriving, solveNow, refreshPanel,
    boundaryIdsOf, nearestEnd,
    resetSplit2, splitCursorPoint, splitParams, commitSplitPoint,
    explodeLoop, circleToArc, trimByBoundary, extendEntity,
  });

  // Ф1 декомпозиция: operation-tool ветки downInner (edge, offset,
  // union/subtract/intersect, fillet, loop) вынесены в ui/optools.js.
  // Фабрика вызывается здесь — все const deps (state, cmd, toast, fail)
  // уже объявлены; function declarations хоста (hoisted) и импорты
  // передаются по ссылке без TDZ-проблем. sk — let хоста: читается
  // через getSk в месте использования.
  const opTools = createOpToolsHandler({
    state, cmd,
    getSk: () => sk,
    pickEntity, fail, draw, toast, refreshPanel, clearNonDriving, solveNow,
    livePanel, commitButts,
    pickEdgeAt, facesOfPanel, buttAt, removeButt, assignButt,
    loopsOf, applyBoolean,
    setupOffsetParams, updateOffsetPreview, commitOffset,
    withDimRebind,
    filletCandidates, filletCornerPoint, setupFilletParams, commitFillet, filletOpts,
  });

  // Ф1 декомпозиция: geometry-tool ветки downInner (move/rotate, cutout,
  // xline, auxParallel/auxNormal, bisector) вынесены в ui/geomtools.js.
  // Фабрика вызывается здесь — все const deps (state, cmd, toast, fail)
  // уже объявлены; function declarations хоста (hoisted) и импорты
  // передаются по ссылке без TDZ-проблем. sk — let хоста: читается
  // через getSk в месте использования.
  const geomTools = createGeomToolsHandler({
    state, cmd,
    getSk: () => sk,
    pickEntity, fail, draw, toast, refreshPanel, solveNow,
    newMoveState, captureMovePoints, setupMoveParam,
    previewMove, previewRotate, commitMove,
    unitOf, selectUnit, selectElements, toggleElement, addUnitToSel, removeUnitFromSel,
    parseWH, commitCutout,
    addXLine, parallelLines, normalLine, bisectors,
  });

  // Ф1 декомпозиция: «прочие» ветки (rubber, convert) делегируются
  // ui/misc-tools.js. Фабрика вызывается здесь — все const deps
  // уже объявлены; function declarations хоста (hoisted) и импорты
  // передаются по ссылке без TDZ-проблем. sk — let хоста: читается
  // через getSk в месте использования.
  const miscTools = createMiscToolsHandler({
    state, cmd, hist,
    getSk: () => sk,
    pickEntity, ellipsePts, catmull,
    clearNonDriving, solveNow, draw, refreshPanel, toast,
  });

  function downInner(ev) {
    if (ev.ctrlKey || ev.metaKey) state.ctrlUsed = true;
    state.osnapHeld = null;   // новый жест — гистерезис привязки начинается заново
    // ПКМ по выносной линии кромки — контекстное меню (до панорамирования).
    // Если кликнутая выноска уже в выборе — меню применяется ко ВСЕМ выбранным.
    if (ev.button === 2 && state.leaderLabels && state.leaderLabels.length) {
      const sp = screenPos(ev);
      for (const lbl of state.leaderLabels) {
        if (sp.x >= lbl.x && sp.x <= lbl.x + lbl.w && sp.y >= lbl.y && sp.y <= lbl.y + lbl.h) {
          ev.preventDefault();
          if (!state.selEdges.has(lbl.buttIndex)) {
            state.selEdges.clear();
            state.selEdges.add(lbl.buttIndex);
          }
          state.selEdge = lbl.elem;
          openLeaderCtxMenu(lbl, sp.x, sp.y);
          draw();
          return;
        }
      }
    }
    // панорамирование: средняя или правая кнопка мыши (как в CAD)
    if (ev.button === 1 || ev.button === 2) {
      ev.preventDefault();
      state.tempPoints.length = 0; // панорамирование — не редактура, опоры не сохраняем
      state.snap = null;
      state.pan = { x: ev.clientX, y: ev.clientY, btn: ev.button };
      return;
    }
    if (ev.button !== 0 || !editable) return;
    ev.preventDefault();
    const raw = localOf(ev);
    if (!raw) return;
    // Hit-testing выносных линий кромок: клик по подписи — выбор кромки.
    // Shift+клик — добавление к выбору (multi-select).
    if (state.leaderLabels && state.leaderLabels.length) {
      const sp = screenPos(ev);
      for (const lbl of state.leaderLabels) {
        if (sp.x >= lbl.x && sp.x <= lbl.x + lbl.w && sp.y >= lbl.y && sp.y <= lbl.y + lbl.h) {
          if (ev.shiftKey) {
            if (state.selEdges.has(lbl.buttIndex)) state.selEdges.delete(lbl.buttIndex);
            else state.selEdges.add(lbl.buttIndex);
          } else {
            state.selEdges.clear();
            state.selEdges.add(lbl.buttIndex);
          }
          state.selEdge = lbl.elem;
          state.hoverLeader = lbl.buttIndex;
          draw();
          refreshPanel();
          return;
        }
      }
    }
    // Клик вне выноски — снять выделение кромок
    if (state.selEdges.size) {
      state.selEdges.clear();
      state.selEdge = null;
      draw();
      refreshPanel();
    }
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
      syncSessionPreview(state);   // P0-1: ghost сессии → state.preview* для draw()
      draw();
      return;
    }
    /* Сессия команды (Ф5а): активная сессия принимает точки (числовые шаги —
       кликом через fromPoint); легаси-каскад инструмента не вызывается. */
    if (state.session && !state.session.done && state.session.accepts('point')) {
      state.session.point(p);
      syncSessionPreview(state);   // P0-1: сбросить/обновить ghost после шага
      draw();
      return;
    }
    // Ф1 декомпозиция: assign/select ветки делегируются ui/selecttools.js.
    // Если ни одна ветка не подошла — handler вернёт false, downInner
    // падает в конец (как inline).
    if (selectTools(ev, raw, p, s)) return;
    // Ф1 декомпозиция: curve-tool ветки (join/explode/trim/extend/split2)
    // делегируются ui/curvetools.js. Если ни одна ветка не подошла —
    // handler вернёт false, downInner падает в конец (как inline).
    if (curveTools(ev, raw, p)) return;
    // Ф1 декомпозиция: operation-tool ветки (edge/offset/boolean/fillet/loop)
    // делегируются ui/optools.js. Если ни одна ветка не подошла — handler
    // вернёт false, downInner падает в конец (как inline).
    if (opTools(ev, raw, p, s)) return;

    // Ф1 декомпозиция: geometry-tool ветки (move/rotate, cutout, xline,
    // auxParallel/auxNormal, bisector) делегируются ui/geomtools.js. Если
    // ни одна ветка не подошла — handler вернёт false, downInner падает
    // в конец (как inline).
    if (geomTools(ev, raw, p)) return;
    // Ф1 декомпозиция: «прочие» ветки (rubber, convert) делегируются
    // ui/misc-tools.js. Если ни одна ветка не подошла — handler вернёт
    // false, downInner падает в конец (как inline).
    if (miscTools(ev, raw, p)) return;
    /* --- modify-операции solidcraft (Mod): зеркало / копия / масштаб / массив --- */
    if (MOD_TOOLS.has(state.tool)) {
      modifyClick(ev, p, raw);
      return;
    }
    if (state.tool === 'dim') {
      /* Параметричный размер (БАЗИС гл. 11): тип выбирается в панели параметров,
         значение — управляющее ограничение: изменили размер — двинулась геометрия.
         Все типы размера — сессионный контракт (ui/sessions.js, P1-1/P1-2);
         inline остаётся только режим цепочки. */
      // режим цепочки: копим точки, Enter — построить
      if (state.dimChainMode && state.dimChainMode !== 'single') {
        const vid = nearestPointId(raw, 6);
        if (vid == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); draw(); return; }
        state.tmp.push(vid);
        cmd.set(state.tmp.length, 'Укажите следующую точку цепочки (Enter — построить)');
        draw(); return;
      }
      return;
    }
    // Ф1 декомпозиция: drawing-tool ветки (circle2tan/3tan, ellipse, arcTan/arc,
    // slot, polygon) делегируются ui/drawtools.js. Если ни одна ветка не
    // подошла — handler вернёт false, downInner падает в конец (как inline).
    if (drawTools(raw, p)) return;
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

  /* --- Примитивы (Rhino: Point, Text, Hatch) --- */

  function commitPoint(p) {
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    const id = M.addPointEntity(sk, p, curveMeta());
    if (id == null) { fail('Не удалось создать точку'); return; }
    solveNow(); draw();
    toast('Точка создана', 'ok');
  }

  function commitText(p, text, opts) {
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    const id = M.addText(sk, p, text, opts, curveMeta());
    if (id == null) { fail('Не удалось создать текст'); return; }
    solveNow(); draw();
    toast('Текст добавлен: «' + text + '»', 'ok');
  }

  function commitHatch(entityIds, opts) {
    state.tmp = [];
    state.preview = null;
    cmd.param(null);
    const id = M.addHatch(sk, entityIds, opts, curveMeta());
    if (id == null) { fail('Не удалось создать штриховку'); return; }
    solveNow(); draw();
    toast('Штриховка создана', 'ok');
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
    /* P2-3: снимок скетча ДО операции — при правке параметра после коммита
       восстанавливаем его и пересобираем эллипс с новыми полуосями. */
    const beforeJson = JSON.stringify(sk);
    M.addEllipse(sk, usePoint(c), rx, ry, 0);
    state.tmp = [];
    state.preview = null;
    state.ellipseCommitted = { c: { x: c.x, y: c.y }, rx, ry, beforeJson };
    setupEllipseParams();
    cmd.set(0, 'Эллипс построен. Измените a×b — геометрия пересчитается, или укажите новый центр');
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Эллипс построен: ' + rx.toFixed(1) + '×' + ry.toFixed(1), 'ok');
  }

  function commitArc(a, b, r) {
    /* P2-3: снимок скетча ДО операции — при правке R пересобираем дугу
       из снимка с новым радиусом. */
    const beforeJson = JSON.stringify(sk);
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
    state.arcCommitted = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, r, beforeJson,
      attach: at ? { ...at, meta: at.meta ? { ...at.meta } : null } : null };
    setupArcParams();
    cmd.set(0, 'Дуга построена. Измените R — геометрия пересчитается, или укажите начало новой дуги');
    solveNow(); hist.sync(); draw(); refreshPanel();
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
    /* P2-3: снимок скетча ДО операции — при правке R пересобираем
       скруглённый прямоугольник из снимка. */
    const beforeJson = JSON.stringify(sk);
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
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null;
    state.rectRoundedCommitted = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, r: g.r, beforeJson };
    setupRectRoundedParams();
    cmd.set(0, 'Скруглённый прямоугольник построен. Измените R — геометрия пересчитается, или укажите новый угол');
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Скруглённый прямоугольник построен: R' + g.r.toFixed(2), 'ok');
  }

  /** Слот (solidcraft slot.*): lines + arcs + касание. */
  function commitSlot(g, raw) {
    if (!g) { fail('Слот не строится: проверьте размеры'); return; }
    /* P2-3: снимок скетча ДО операции — при правке W пересобираем слот
       из снимка с новой шириной. raw — исходные параметры построения. */
    const beforeJson = JSON.stringify(sk);
    applySlotGeometry(g);
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null;
    const committedW = raw && raw.w != null ? raw.w
      : (g.arcs.length === 2 && Math.abs(g.arcs[0].c.x - g.arcs[1].c.x) < 1e-9
        && Math.abs(g.arcs[0].c.y - g.arcs[1].c.y) < 1e-9
        ? g.arcs[0].r - g.arcs[1].r  // slotArc: outer.r − inner.r
        : g.arcs[0] ? g.arcs[0].r * 2 : 10);  // stadium: 2 * r
    state.slotCommitted = { raw: raw || null, w: committedW, beforeJson };
    setupSlotParams();
    cmd.set(0, 'Слот построен. Измените W — геометрия пересчитается, или укажите новую точку');
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Слот построен', 'ok');
  }

  /** Многоугольник (solidcraft polygon.*). */
  function commitPolygon(pts, raw) {
    if (!pts || pts.length < 3) { fail('Многоугольник не строится'); return; }
    /* P2-3: снимок скетча ДО операции — при правке R*N пересобираем
       многоугольник из снимка с новыми параметрами. */
    const beforeJson = JSON.stringify(sk);
    const ids = pts.map(q => usePoint(q));
    for (let i = 0; i < ids.length; i++) M.addLine(sk, ids[i], ids[(i + 1) % ids.length]);
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null;
    state.polygonCommitted = { raw: raw || null, n: pts.length, beforeJson };
    setupPolygonParams();
    cmd.set(0, 'Многоугольник построен. Измените R*N — геометрия пересчитается, или укажите новый центр');
    solveNow(); hist.sync(); draw(); refreshPanel();
    toast('Многоугольник построен: ' + pts.length + ' сторон', 'ok');
  }

  /** Окружность, касательная к двум сторонам (solidcraft circle.two_tangent). */
  function commitCircle2tan(lines, r, near) {
    /* P2-3: снимок скетча ДО операции — при правке R пересобираем окружность
       из снимка с новым радиусом. Стороны — по lineId (существуют в снимке). */
    const beforeJson = JSON.stringify(sk);
    const c = FAM.circleTangentTwo(lines, r, near);
    if (!c) { fail('Нет окружности, касательной к обеим сторонам'); return; }
    const cid = M.addCircle(sk, usePoint({ x: c.x, y: c.y }), c.r);
    for (const l of lines) {
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(cid)] });
    }
    state.tmp = []; state.preview = null; state.previewShape = null; state.previewPolys = null;
    state.circle2tanCommitted = {
      lineIds: lines.map(l => l.lineId),
      r: c.r,
      near: near ? { x: near.x, y: near.y } : null,
      beforeJson
    };
    setupCircle2tanParams();
    cmd.set(0, 'Окружность построена. Измените R — геометрия пересчитается, или укажите новые стороны');
    solveNow(); hist.sync(); draw(); refreshPanel();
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
      phase: 0,             // move: 0 — базовая, 1 — конечная; rotate: 0 — базовая, 1 — вектор, 2 — угол
      picking: !ids.length, // ничего не выбрано — сначала шаг выбора объектов
      base: null, reference: null, ids, pts: null, snapshot: null, ghostSk: null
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
    MV.applied = { dx, dy };   // P2: последний применённый сдвиг — для коммита
    solveNow(MOD.translatePoints(sk, MV.pts, dx, dy), { silent: true });
  }

  /** Живой предпросмотр поворота вокруг базовой точки.
   *  Как и move, rotate перестраивает живую геометрию; исходник хранится в
   *  MV.ghostSk и рисуется отдельным пунктиром. previewPolys здесь не используется:
   *  это оверлей результата операции, а не механизм transform preview. */
  function previewRotate(MV, deg) {
    if (!MV || !MV.pts || !MV.base) return;
    MV.applied = { angle: deg };   // P2: последний применённый угол — для коммита
    solveNow(MOD.rotatePoints(sk, MV.pts, MV.base, deg), { silent: true });
  }

  /** Зафиксировать перемещение/поворот — одна запись истории на весь жест. */
  function commitMove(MV, msg) {
    clearNonDriving();
    // склейка совпавших точек после переноса/поворота (FluidCAD §4.14)
    const mvIds = (MV && MV.pts ? MV.pts : []).map(q => q.id);
    const welded = mvIds.length ? M.weldPoints(sk, undefined, new Set(mvIds)).merged : 0;
    solveNow();
    hist.sync();
    /* P2: params after commit — снимок скетча ДО операции (MV.snapshot захвачен
       на шаге базовой точки) и параметры коммита (MV.applied). Панель показывает
       committed значения; их правка пересобирает геометрию из снимка
       (reapplyMove) с hist.sync — undo/redo работают. */
    if (MV && MV.snapshot && MV.applied && MV.pts) {
      state.moveCommitted = {
        tool: state.tool,
        ids: [...(MV.ids || [])],
        pts: MV.pts.map(q => ({ ...q })),
        base: MV.base ? { ...MV.base } : null,
        reference: MV.reference ? { ...MV.reference } : null,
        params: { ...MV.applied },
        beforeJson: MV.snapshot
      };
    }
    state.moveState = newMoveState();
    if (state.moveCommitted && showMoveCommittedParams()) {
      cmd.set(0, (state.tool === 'move' ? 'Перемещение' : 'Поворот')
        + ' построено. Измените параметры в панели — геометрия пересчитается,'
        + ' или укажите новые объекты/точки');
    } else {
      cmd.param(null);
      cmd.set(state.moveState.ids.length ? 1 : 0,
        state.moveState.ids.length ? 'Укажите базовую точку'
          : (state.tool === 'move' ? 'Укажите объекты для перемещения' : 'Укажите объекты для поворота'));
    }
    draw(); refreshPanel();
    toast(msg + (welded ? ' (склеено точек: ' + welded + ')' : ''), 'ok');
  }

  /**
   * P2: params after commit для move/rotate. Поля панели committed-операции:
   * Dx,Dy (move) или Fi (rotate) со значением коммита; правка пересобирает
   * геометрию из снимка ДО операции (reapplyMove).
   */
  function moveCommittedFields() {
    const C = state.moveCommitted;
    if (!C) return [];
    if (C.tool === 'move') {
      return [{
        key: 'Dx,Dy', label: 'Dx,Dy', unit: 'мм',
        value: `${C.params.dx} ${C.params.dy}`,
        onEnter: v => {
          const d = parseXY(v);
          if (!d) { fail('Нужно два числа: Dx Dy'); return; }
          reapplyMove({ dx: d.x, dy: d.y });
        }
      }];
    }
    return [{
      key: 'Fi', label: 'Fi', unit: '°', value: String(C.params.angle),
      onEnter: v => {
        const a = toNumber(v);
        if (a == null) { fail('Нужен угол в градусах'); return; }
        reapplyMove({ angle: a });
      }
    }];
  }

  /** Перерисовать панель параметров коммита (true, если поля показаны). */
  function showMoveCommittedParams() {
    const fields = moveCommittedFields();
    if (!fields.length) return false;
    cmd.setParams(fields);
    return true;
  }

  /**
   * P2: пересобрать комммитнутое перемещение/поворот с новыми параметрами.
   * Восстанавливаем скетч из снимка ДО операции и применяем заново
   * (та же схема, что reapplyFillet/reapplyOffset).
   * @param {object} patch изменения параметров ({dx,dy} для move, {angle} для rotate)
   */
  function reapplyMove(patch) {
    const C = state.moveCommitted;
    if (!C) return;
    const next = { ...C.params, ...patch };
    /* Восстанавливаем скетч ДО операции */
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    /* Тот же код трансформации, что в живом предпросмотре (MOD.translatePoints
       / MOD.rotatePoints) — поведение предпросмотра и пересборки не расходится. */
    if (C.tool === 'move') {
      solveNow(MOD.translatePoints(sk, C.pts, next.dx, next.dy), { silent: true });
    } else {
      solveNow(MOD.rotatePoints(sk, C.pts, C.base, next.angle), { silent: true });
    }
    /* Фиксация как в commitMove: склейка + solve + история */
    clearNonDriving();
    const mvIds = C.pts.map(q => q.id);
    const welded = mvIds.length ? M.weldPoints(sk, undefined, new Set(mvIds)).merged : 0;
    solveNow();
    hist.sync();
    /* Обновляем комммит с новыми параметрами */
    state.moveCommitted = { ...C, params: next };
    showMoveCommittedParams();
    draw(); refreshPanel();
    const msg = C.tool === 'move'
      ? `Перемещение пересобрано: Dx ${next.dx.toFixed(1)}, Dy ${next.dy.toFixed(1)}`
      : `Поворот пересобран: ${next.angle.toFixed(1)}°`;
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
    return { phase: ids.length ? 1 : 0, ids, base: null, p2: null, center: null, opts: null, ghostSk: null };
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
    /* P2: клик по холсту с активным modify-инструментом — начало НОВОГО
       цикла. Если комммит ещё висит на панели (modCommitted), снимаем его
       и очищаем поля — внутри активного цикла modCommitted уже null. */
    if (state.modCommitted) { state.modCommitted = null; cmd.param(null); }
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
      MS.ghostSk = JSON.parse(JSON.stringify(sk));   // исходник — цель ghost/snap
      cmd.set(1, modPrompt(MS));
      draw(); return;
    }

    /* шаг 1 — базовая точка / ось / направление / центр */
    if (MS.phase === 1) {
      MS.ghostSk = JSON.parse(JSON.stringify(sk));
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
    /* P2: params after commit — снимок скетча ДО операции (до mutations ниже);
       при правке параметра в панели восстанавливаем его и пересобираем
       геометрию (reapplyMod). */
    const beforeJson = JSON.stringify(sk);
    const wholeLoop = kind === 'mirror' ? modWholeLoop(ids) : false;
    let made = [];
    let msg = '';
    if (kind === 'mirror') {
      if (wholeLoop) {
        /* весь контур — отражаем НА МЕСТЕ: деталь становится зеркальной,
           структура петель сохраняется (наше расширение, §46) */
        MOD.mirrorInPlace(sk, ids, MS.axis);
        msg = 'Контур отражён относительно оси';
      } else {
        made = MOD.mirrorEntities(sk, ids, MS.axis).ids;
        msg = 'Зеркальных копий: ' + made.length;
      }
    } else if (kind === 'copy') {
      made = MOD.copyEntities(sk, ids, dx, dy, { associative: true }).ids;
      msg = 'Копий: ' + made.length;
    } else if (kind === 'scale') {
      const r = MOD.scaleEntities(sk, ids, MS.base, MS.opts && MS.opts.k);
      if (!r.ok) { fail(r.error); draw(); return; }
      msg = 'Масштаб K=' + (MS.opts && MS.opts.k);
    } else if (kind === 'patternRect') {
      const dir = MS.base && MS.p2 ? { x: MS.p2.x - MS.base.x, y: MS.p2.y - MS.base.y } : { x: 1, y: 0 };
      const r = MOD.patternRect(sk, ids, Object.assign({}, MS.opts, { dir, associative: true }));
      if (!r.ok) { fail(r.error); draw(); return; }
      made = r.ids;
      msg = 'Копий массива: ' + r.count;
    } else if (kind === 'patternCirc') {
      const r = MOD.patternCircular(sk, ids, Object.assign({}, MS.opts, { center: MS.center || { x: 0, y: 0 }, associative: true }));
      if (!r.ok) { fail(r.error); draw(); return; }
      made = r.ids;
      msg = 'Копий кругового массива: ' + r.count;
    }
    clearNonDriving();
    solveNow();  // solveNow уже вызывает MOD.recalcPatterns(sk)
    hist.sync();
    /* P2: комммит записан — панель показывает committed значения; их правка
       пересобирает геометрию из снимка ДО операции (reapplyMod). У mirror
       редактируемых параметров нет — панель не меняется (как у connect). */
    state.modCommitted = {
      kind,
      ids: [...ids],
      base: MS.base ? { ...MS.base } : null,
      axis: MS.axis ? { a: { ...MS.axis.a }, b: { ...MS.axis.b } } : null,
      center: MS.center ? { ...MS.center } : null,
      dir: (kind === 'patternRect' && MS.base && MS.p2)
        ? { x: MS.p2.x - MS.base.x, y: MS.p2.y - MS.base.y } : null,
      wholeLoop,
      params: kind === 'copy' ? { dx, dy }
        : kind === 'scale' ? { k: MS.opts && MS.opts.k }
        : (kind === 'patternRect' || kind === 'patternCirc') ? { ...MS.opts }
        : {},
      beforeJson
    };
    state.sel = new Set(made);
    state.selGranular = false;
    state.mod = newModState();
    state.modGhost = null;
    if (!showModCommittedParams()) {
      cmd.param(null);
      cmd.set(0, 'Готово');
    } else {
      cmd.set(0, 'Готово. Измените параметры в панели — геометрия пересчитается,'
        + ' или начните новую операцию');
    }
    draw(); refreshPanel();
    toast(msg, 'ok');
  }

  /**
   * P2: params after commit для modify-операций (mirror/copy/scale/pattern).
   * Поля панели committed-операции со значениями коммита; правка пересобирает
   * геометрию из снимка ДО операции (reapplyMod). У mirror полей нет.
   */
  function modCommittedFields() {
    const C = state.modCommitted;
    if (!C) return [];
    const num = v => {
      const s = String(v == null ? '' : v).trim().replace(',', '.');
      const m = /^[^0-9]*(-?[0-9]+(?:\.[0-9]+)?)/.exec(s);
      return m ? Number(m[1]) : NaN;
    };
    const numField = (key, label, unit, value, hint, apply, min) => ({
      key, label, unit, value: String(value),
      onEnter: v => {
        const n = num(v);
        if (!isFinite(n) || (min != null && n < min)) { fail(hint); return; }
        apply(n);
      }
    });
    if (C.kind === 'copy') {
      return [{
        key: 'Dx,Dy', label: 'Dx,Dy', unit: 'мм',
        value: `${C.params.dx} ${C.params.dy}`,
        onEnter: v => {
          const raw = String(v == null ? '' : v).trim().replace(',', ' ');
          const m = /^(-?[0-9]+(?:\.[0-9]+)?)\s+(-?[0-9]+(?:\.[0-9]+)?)$/.exec(raw);
          if (!m) { fail('Нужно два числа: Dx Dy'); return; }
          reapplyMod({ dx: Number(m[1]), dy: Number(m[2]) });
        }
      }];
    }
    if (C.kind === 'scale') {
      return [numField('K', 'K', '', C.params.k,
        'Нужно число — коэффициент масштаба', k => reapplyMod({ k }), 0.0001)];
    }
    if (C.kind === 'patternRect') {
      const P = C.params;
      return [
        numField('N', 'N', 'шт', P.count, 'Количество — от 1',
          n => reapplyMod({ count: Math.round(n) }), 1),
        numField('D', 'D', 'мм', P.spacing, 'Шаг — число',
          d => reapplyMod({ spacing: d })),
        numField('N2', 'N2', 'шт', P.count2, 'Количество 2 — от 1',
          n => reapplyMod({ count2: Math.round(n) }), 1),
        numField('D2', 'D2', 'мм', P.spacing2, 'Шаг 2 — число',
          d => reapplyMod({ spacing2: d }))
      ];
    }
    if (C.kind === 'patternCirc') {
      const P = C.params;
      return [
        numField('N', 'N', 'шт', P.count, 'Количество кругового массива — от 2',
          n => reapplyMod({ count: Math.round(n) }), 2),
        numField('Fi', 'Fi', '°', P.angle, 'Угол массива — от 1 до 360°',
          a => reapplyMod({ angle: a }))
      ];
    }
    return [];   // mirror: редактируемых параметров нет — панель не меняем
  }

  /** Перерисовать панель параметров коммита (true, если поля показаны). */
  function showModCommittedParams() {
    const fields = modCommittedFields();
    if (!fields.length) return false;
    cmd.setParams(fields);
    return true;
  }

  /**
   * P2: пересобрать комммитнутую modify-операцию с новыми параметрами.
   * Восстанавливаем скетч из снимка ДО операции и применяем заново
   * (та же схема, что reapplyFillet/reapplyOffset/reapplyMove).
   * Ассоциативность copy/pattern сохраняется как при комmite
   * (associative: true) — модель ассоциативности не меняется.
   * @param {object} patch изменения параметров
   */
  function reapplyMod(patch) {
    const C = state.modCommitted;
    if (!C) return;
    const next = { ...C.params, ...patch };
    /* Восстанавливаем скетч ДО операции */
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    let made = [];
    if (C.kind === 'copy') {
      made = MOD.copyEntities(sk, C.ids, next.dx, next.dy, { associative: true }).ids;
    } else if (C.kind === 'scale') {
      const r = MOD.scaleEntities(sk, C.ids, C.base, next.k);
      if (!r.ok) { fail('Масштаб: ' + r.error); draw(); return; }
    } else if (C.kind === 'patternRect') {
      const r = MOD.patternRect(sk, C.ids, Object.assign({}, next, { dir: C.dir, associative: true }));
      if (!r.ok) { fail('Массив: ' + r.error); draw(); return; }
      made = r.ids;
    } else if (C.kind === 'patternCirc') {
      const r = MOD.patternCircular(sk, C.ids, Object.assign({}, next, { center: C.center || { x: 0, y: 0 }, associative: true }));
      if (!r.ok) { fail('Массив: ' + r.error); draw(); return; }
      made = r.ids;
    } else {
      return;   // mirror: редактируемых параметров нет
    }
    clearNonDriving();
    solveNow();  // solveNow уже вызывает MOD.recalcPatterns(sk)
    hist.sync();
    /* Обновляем комммит с новыми параметрами */
    state.modCommitted = { ...C, params: next };
    if (made.length) {
      state.sel = new Set(made);
      state.selGranular = false;
    }
    showModCommittedParams();
    draw(); refreshPanel();
    const msg = C.kind === 'copy' ? `Копия пересобрана: Dx ${next.dx.toFixed(1)}, Dy ${next.dy.toFixed(1)}`
      : C.kind === 'scale' ? 'Масштаб пересобран: K=' + next.k
      : C.kind === 'patternRect' ? `Массив пересобран: N=${next.count}, D=${next.spacing}`
      : `Круговой массив пересобран: N=${next.count}, Fi=${next.angle}°`;
    toast(msg, 'ok');
  }

  /** Поставить цепочку размеров (последовательная или от базы). */
  function buildDimChain() {
    const mode = state.dimChainMode === 'base' ? 'base' : 'chain';
    const axis = state.dimType === 'aligned' ? 'aligned' : (state.dimAxis || 'x');
    const res = dimChain(sk, state.tmp, { mode, axis, offset: 20, side: 1 });
    state.tmp = [];
    state.dimChainMode = 'single';
    if (!res.ok) {
      // После завершения попытки не оставляем dim без сессии: клики снова
      // должны попадать в единичный размер, а не молчать.
      setTool('dim');
      fail('Цепочка: ' + res.error);
      draw();
      return;
    }
    solveNow(); hist.sync();
    // setTool перезапускает единичный dim-linear сессионный контракт;
    // без него после Enter цепочка оставляла инструмент без реакции на клики.
    setTool('dim');
    refreshPanel();
    toast('Поставлено размеров: ' + res.dims.length, 'ok');
  }

  /** Вырез: прямоугольник по двум точкам или произвольный контур. */
  function commitCutout(pts) {
    /* P2-3: снимок скетча ДО операции — при правке Ш×В пересобираем вырез
       из снимка с новыми размерами. */
    const beforeJson = JSON.stringify(sk);
    state.cutState = { pts: [] };
    state.tmp = [];
    state.preview = null;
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
    // для прямоугольного выреза храним угол и размеры — для правки Ш×В
    const isSimpleRect = pts.length === 2;
    state.cutoutCommitted = {
      pts: pts.map(q => ({ x: q.x, y: q.y })),
      w: x1 - x0,
      h: y1 - y0,
      isRect: isSimpleRect,
      beforeJson
    };
    setupCutoutParams();
    cmd.set(0, 'Вырез построен. Измените Ш×В — геометрия пересчитается, или укажите новый угол');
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

  /* ========================================================================
     P2-3: legacy drawing tools — params after commit.
     Паттерн как reapplyFillet/reapplyOffset: комммит хранит снимок скетча
     ДО операции (beforeJson) и исходные параметры; правка поля в панели
     восстанавливает снимок и пересобирает геометрию с новыми параметрами.
     ======================================================================== */

  /** Панель эллипса после коммита: a×b. */
  function setupEllipseParams() {
    const C = state.ellipseCommitted;
    if (!C) return;
    cmd.setParams([{
      key: 'ab', label: 'a×b', unit: 'мм',
      value: `${C.rx.toFixed(1)}×${C.ry.toFixed(1)}`,
      onEnter: v => {
        const wh = parseWH(v);
        if (!wh) { fail('Нужно два числа: a*b (например 120*60)'); return; }
        reapplyEllipse({ rx: wh.w, ry: wh.h });
      }
    }]);
  }

  /** Пересобрать комммитнутый эллипс с новыми полуосями. */
  function reapplyEllipse(patch) {
    const C = state.ellipseCommitted;
    if (!C) return;
    const rx = patch.rx != null ? patch.rx : C.rx;
    const ry = patch.ry != null ? patch.ry : C.ry;
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    M.addEllipse(sk, usePoint(C.c), rx, ry, 0);
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.ellipseCommitted = { ...C, rx, ry };
    setupEllipseParams();
    toast('Эллипс пересобран: ' + rx.toFixed(1) + '×' + ry.toFixed(1), 'ok');
  }

  /** Панель дуги после коммита: R. */
  function setupArcParams() {
    const C = state.arcCommitted;
    if (!C) return;
    cmd.setParams([{
      key: 'R', label: 'R', unit: 'мм',
      value: C.r.toFixed(2),
      onEnter: v => {
        const r = parseRadius(v);
        if (r == null) { fail('Нужно число — радиус дуги'); return; }
        reapplyArc({ r });
      }
    }]);
  }

  /** Пересобрать комммитнутую дугу с новым радиусом. */
  function reapplyArc(patch) {
    const C = state.arcCommitted;
    if (!C) return;
    const r = patch.r != null ? patch.r : C.r;
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    const a = C.a, b = C.b;
    const c = arcCenterAt(a, b, r);
    if (!c) { fail('Дуга не строится: точки на одной прямой'); draw(); return; }
    const dir = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0;
    const mid = arcMidPoint(c, a, b, dir);
    const apex = mid ? usePoint(mid) : null;
    const at = C.attach;
    const arcId = M.addArc(sk, usePoint(c),
      at && at.pid != null ? at.pid : usePoint(a), usePoint(b), r, dir,
      M.arcMeta(at ? at.meta : curveMeta(), apex));
    if (at && at.note) { freeOfWorld(arcId); toast(at.note, 'info'); }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.arcCommitted = { ...C, r };
    setupArcParams();
    toast('Дуга пересобрана: R' + r.toFixed(2), 'ok');
  }

  /** Панель слота после коммита: W. */
  function setupSlotParams() {
    const C = state.slotCommitted;
    if (!C) return;
    cmd.setParams([{
      key: 'W', label: 'W', unit: 'мм',
      value: C.w.toFixed(1),
      onEnter: v => {
        const w = parseRadius(v);
        if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
        reapplySlot({ w });
      }
    }]);
  }

  /** Пересобрать комммитнутый слот с новой шириной. */
  function reapplySlot(patch) {
    const C = state.slotCommitted;
    if (!C) return;
    const w = patch.w != null ? patch.w : C.w;
    const raw = C.raw;
    if (!raw) { fail('Слот: исходные параметры утеряны'); draw(); return; }
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    let g = null;
    if (raw.variant === 'slotArc') {
      g = FAM.slotArc(raw.centre, raw.r, raw.a1, raw.a2, w, raw.dir);
    } else if (raw.variant === 'slotOverall') {
      g = FAM.slotOverall(raw.a, raw.b, w);
    } else if (raw.variant === 'slotCenterPoint') {
      g = FAM.slotCenterPoint(raw.a, raw.b, w);
    } else {
      g = FAM.slotStadium(raw.a, raw.b, w);
    }
    if (!g) { fail('Слот не строится: проверьте размеры'); draw(); return; }
    applySlotGeometry(g);
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.slotCommitted = { ...C, w };
    setupSlotParams();
    toast('Слот пересобран: W' + w.toFixed(1), 'ok');
  }

  /** Применить геометрию слота (lines + arcs + касание) к текущему скетчу. */
  function applySlotGeometry(g) {
    const ls = g.lines.map(s => M.addLine(sk, usePoint(s.a), usePoint(s.b)));
    const as = g.arcs.map(x => {
      const id = M.addArc(sk, usePoint(x.c), usePoint(x.a), usePoint(x.b), x.r, x.dir);
      const ent = id != null ? M.entityOf(sk, id) : null;
      if (ent) M.setArcApex(sk, ent, null);
      return id;
    });
    for (const l of ls) {
      if (!l) continue;
      for (const a of as) {
        if (!a) continue;
        M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l), M.E(a)] });
      }
    }
  }

  /** Панель многоугольника после коммита: R*N. */
  function setupPolygonParams() {
    const C = state.polygonCommitted;
    if (!C) return;
    const raw = C.raw;
    if (!raw) return;
    let value, label;
    if (raw.kind === 'edge') {
      value = String(raw.n);
      label = 'N';
    } else {
      value = `${raw.r.toFixed(1)}*${raw.n}`;
      label = 'R*N';
    }
    cmd.setParams([{
      key: raw.kind === 'edge' ? 'N' : 'RN', label, unit: raw.kind === 'edge' ? 'шт' : '',
      value,
      onEnter: v => {
        if (raw.kind === 'edge') {
          const n = parseInt(v, 10);
          if (!(n >= 3)) { fail('Число сторон — от 3'); return; }
          reapplyPolygon({ n });
        } else {
          const m = String(v).match(/(-?[0-9.]+)\s*\*\s*(-?[0-9]+)/);
          if (!m) { fail('Нужно два числа: R*N (например 50*6)'); return; }
          const r = Number(m[1]), n = parseInt(m[2], 10);
          if (!(r > 0) || !(n >= 3)) { fail('Радиус — число, сторон — от 3'); return; }
          reapplyPolygon({ r, n });
        }
      }
    }]);
  }

  /** Пересобрать комммитнутый многоугольник с новыми параметрами. */
  function reapplyPolygon(patch) {
    const C = state.polygonCommitted;
    if (!C) return;
    const raw = C.raw;
    if (!raw) { fail('Многоугольник: исходные параметры утеряны'); draw(); return; }
    const n = patch.n != null ? patch.n : raw.n;
    const r = patch.r != null ? patch.r : raw.r;
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    let pts = null;
    if (raw.kind === 'edge') {
      pts = FAM.polygonPoints('edge', { p0: raw.p0, p1: raw.p1, sides: n });
    } else {
      pts = FAM.polygonPoints(raw.kind, { center: raw.center, radius: r, sides: n });
    }
    if (!pts || pts.length < 3) { fail('Многоугольник не строится'); draw(); return; }
    const ids = pts.map(q => usePoint(q));
    for (let i = 0; i < ids.length; i++) M.addLine(sk, ids[i], ids[(i + 1) % ids.length]);
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.polygonCommitted = { ...C, raw: { ...raw, n, r: r != null ? r : raw.r } };
    setupPolygonParams();
    toast('Многоугольник пересобран: ' + pts.length + ' сторон', 'ok');
  }

  /** Панель окружности к двум сторонам после коммита: R. */
  function setupCircle2tanParams() {
    const C = state.circle2tanCommitted;
    if (!C) return;
    cmd.setParams([{
      key: 'R', label: 'R', unit: 'мм',
      value: C.r.toFixed(2),
      onEnter: v => {
        const r = parseRadius(v);
        if (r == null || r <= 0) { fail('Нужно число — радиус окружности'); return; }
        reapplyCircle2tan({ r });
      }
    }]);
  }

  /** Пересобрать комммитнутую окружность к двум сторонам с новым радиусом. */
  function reapplyCircle2tan(patch) {
    const C = state.circle2tanCommitted;
    if (!C) return;
    const r = patch.r != null ? patch.r : C.r;
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    /* Стороны восстанавливаем по lineId из снимка. */
    const lines = [];
    for (const id of C.lineIds) {
      const ln = lineOf(id);
      if (!ln) { fail('Сторона не найдена в снимке'); draw(); return; }
      lines.push(ln);
    }
    const c = FAM.circleTangentTwo(lines, r, C.near);
    if (!c) { fail('Нет окружности, касательной к обеим сторонам'); draw(); return; }
    const cid = M.addCircle(sk, usePoint({ x: c.x, y: c.y }), c.r);
    for (const l of lines) {
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(cid)] });
    }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.circle2tanCommitted = { ...C, r: c.r };
    setupCircle2tanParams();
    toast('Окружность пересобрана: R' + c.r.toFixed(2), 'ok');
  }

  /** Панель скруглённого прямоугольника после коммита: R. */
  function setupRectRoundedParams() {
    const C = state.rectRoundedCommitted;
    if (!C) return;
    cmd.setParams([{
      key: 'R', label: 'R', unit: 'мм',
      value: C.r.toFixed(2),
      onEnter: v => {
        const r = parseRadius(v);
        if (r == null || r <= 0) { fail('Нужен радиус скругления'); return; }
        reapplyRectRounded({ r });
      }
    }]);
  }

  /** Пересобрать комммитнутый скруглённый прямоугольник с новым радиусом. */
  function reapplyRectRounded(patch) {
    const C = state.rectRoundedCommitted;
    if (!C) return;
    const r = patch.r != null ? patch.r : C.r;
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    const g = FAM.rectRounded(C.a, C.b, r);
    if (!g) { fail('Радиус скругления не помещается в прямоугольник'); draw(); return; }
    const ls = g.sides.map(s => M.addLine(sk, usePoint(s.a), usePoint(s.b)));
    const as = g.arcs.map(x => {
      const id = M.addArc(sk, usePoint(x.c), usePoint(x.a), usePoint(x.b), x.r, x.dir);
      const ent = id != null ? M.entityOf(sk, id) : null;
      if (ent) M.setArcApex(sk, ent, null);
      return id;
    });
    for (let i = 0; i < 4; i++) {
      const arc = as[i];
      if (!arc) continue;
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(ls[i]), M.E(arc)] });
      M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(ls[(i + 3) % 4]), M.E(arc)] });
    }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.rectRoundedCommitted = { ...C, r: g.r };
    setupRectRoundedParams();
    toast('Скруглённый прямоугольник пересобран: R' + g.r.toFixed(2), 'ok');
  }

  /** Панель выреза после коммита: Ш×В. */
  function setupCutoutParams() {
    const C = state.cutoutCommitted;
    if (!C || !C.isRect) return;
    cmd.setParams([{
      key: 'wh', label: 'Ш×В', unit: 'мм',
      value: `${C.w.toFixed(1)}×${C.h.toFixed(1)}`,
      onEnter: v => {
        const wh = parseWH(v);
        if (!wh) { fail('Нужно два числа: Ш*В (например 100*60)'); return; }
        reapplyCutout({ w: wh.w, h: wh.h });
      }
    }]);
  }

  /** Пересобрать комммитнутый прямоугольный вырез с новыми размерами. */
  function reapplyCutout(patch) {
    const C = state.cutoutCommitted;
    if (!C || !C.isRect) return;
    const w = patch.w != null ? patch.w : C.w;
    const h = patch.h != null ? patch.h : C.h;
    if (w < 0.5 || h < 0.5) { fail('Вырез: слишком маленький'); draw(); return; }
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    /* Угол — минимальные координаты исходного прямоугольника. */
    const xs = C.pts.map(q => q.x), ys = C.pts.map(q => q.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    const prims = rectPrims(x0, y0, x0 + w, y0 + h);
    const { res, rb } = withDimRebind(() => applyCutout(sk, prims));
    if (!res.ok) { fail('Вырез: ' + res.error); draw(); return; }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    state.cutoutCommitted = { ...C, w, h };
    setupCutoutParams();
    toast('Вырез пересобран: ' + w.toFixed(1) + '×' + h.toFixed(1), 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /**
   * Панель сопряжения (БАЗИС §13.3.12): сторона (внутрь/наружу) и режим
   * «только одна дуга» — сопрягается ОДИН элемент из двух, второй остаётся
   * как был (НАША трактовка: в БАЗИС режим описан словами «одна дуга»).
   *
   * P2-2: если есть комммитнутое скругление (state.filletCommitted), панель
   * показывает его параметры — их изменение пересобирает геометрию
   * (reapplyFillet), а не только состояние инструмента.
   */
  function setupFilletParams() {
    const C = state.filletCommitted;
    const F = state.fillet;
    if (!F && !C) return;
    /* Режим правки комммитнутого скругления: параметры берём из комммита. */
    const src = C || F;
    const prevR = C ? String(C.r) : (cmd.paramValueOf('R') || '');
    /* Поле R — ПЕРВОЕМ: общий селектор параметра (.rcad-cmd-in) берёт первое
       поле, а «Сторона»/«Режим» — выпадающие списки. Порядок «сначала
       значение, потом варианты» — как у смещения (Dl первым). */
    const params = [
      {
        key: 'R', label: 'R', unit: 'мм', value: prevR,
        onEnter: v => {
          const r = parseRadius(v);
          if (r == null) { fail('Нужен радиус скругления'); return; }
          if (C) reapplyFillet({ r });
          else commitFillet(F.ids, r, filletOpts());
        }
      },
      {
        key: 'side', label: 'Сторона', value: src.side,
        options: [{ v: 'in', t: 'Внутрь' }, { v: 'out', t: 'Наружу' }],
        onChange: v => {
          if (C) reapplyFillet({ side: v });
          else { F.side = v; draw(); }
        }
      },
      {
        key: 'mode', label: 'Режим', value: src.mode,
        options: [{ v: 'both', t: 'Оба элемента' }, { v: 'one', t: 'Только одна дуга' }],
        onChange: v => {
          if (C) reapplyFillet({ mode: v });
          else { F.mode = v; setupFilletParams(); draw(); }
        }
      }
    ];
    if (src.mode === 'one') {
      params.push({
        /* Выбор — ПО ОБХОДУ угла (каноническая пара filletPair), а не по порядку
           клика: результат не должен зависеть от того, что выбрано первым. */
        key: 'which', label: 'Элемент', value: src.which,
        options: [{ v: 'a', t: 'До угла' }, { v: 'b', t: 'После угла' }],
        onChange: v => {
          if (C) reapplyFillet({ which: v });
          else { F.which = v; draw(); }
        }
      });
    }
    cmd.setParams(params);
  }

  /**
   * P2-2: пересобрать комммитнутое скругление с новыми параметрами.
   * Восстанавливаем скетч из снимка ДО операции и применяем заново.
   * @param {object} patch { r?, side?, mode?, which? }
   */
  function reapplyFillet(patch) {
    const C = state.filletCommitted;
    if (!C) return;
    const next = {
      r: patch.r != null ? patch.r : C.r,
      side: patch.side != null ? patch.side : C.side,
      mode: patch.mode != null ? patch.mode : C.mode,
      which: patch.which != null ? patch.which : C.which
    };
    /* Восстанавливаем скетч ДО операции */
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    const o = {
      side: next.side,
      oneArc: next.mode === 'one',
      which: next.which
    };
    const shared = sharedVertex(C.ids[0], C.ids[1]);
    const { res, rb } = withDimRebind(() => (shared
      ? applyFillet(sk, C.ids[0], C.ids[1], next.r, o)
      : applyFilletBetween(sk, C.ids[0], C.ids[1], next.r, o)));
    if (!res.ok) { fail('Скругление: ' + res.error); draw(); return; }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    /* Обновляем комммит с новыми параметрами */
    state.filletCommitted = { ...C, ...next };
    state.fillet = {
      ids: [],
      side: next.side,
      mode: next.mode,
      which: next.which
    };
    setupFilletParams();
    const side = next.side === 'out' ? ', наружу' : '';
    const mode = next.mode === 'one' ? ', одна дуга' : '';
    toast('Скругление пересобрано: R' + next.r.toFixed(2) + side + mode, 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /** Применить сопряжение: общая вершина — скругление угла, иначе — тангенциальное. */
  function commitFillet(ids, r, opts) {
    const o = opts || {};
    if (!ids || ids.length < 2) { fail('Нужны два элемента для сопряжения'); draw(); return; }
    /* P2-2: снимок скетча ДО операции — при правке параметра после коммита
       восстанавливаем его и пересобираем геометрию с новыми параметрами. */
    const beforeJson = JSON.stringify(sk);
    const shared = sharedVertex(ids[0], ids[1]);
    const { res, rb } = withDimRebind(() => (shared
      ? applyFillet(sk, ids[0], ids[1], r, o)
      : applyFilletBetween(sk, ids[0], ids[1], r, o)));
    if (!res.ok) { fail('Скругление: ' + res.error); draw(); return; }
    clearNonDriving();
    solveNow(); hist.sync(); draw(); refreshPanel();
    /* Параметры привязаны к созданной геометрии: инструмент остаётся в режиме
       правки — панель показывает комммитнутые значения, их изменение
       пересобирает скругление (см. reapplyFillet). */
    state.filletCommitted = {
      ids: [...ids],
      r,
      side: o.side || 'in',
      mode: o.oneArc ? 'one' : 'both',
      which: o.which || 'a',
      beforeJson
    };
    state.fillet = {
      ids: [],
      side: o.side || 'in',
      mode: o.oneArc ? 'one' : 'both',
      which: o.which || 'a'
    };
    state.previewShape = null;
    setupFilletParams();
    cmd.set(0, 'Скругление построено. Измените R/сторона/режим — геометрия пересчитается, или укажите новые элементы');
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

  // P0-4 (gap #8): действия авторазмеров вынесены в модуль с hist.sync().
  const { placeAutoDims, clearAutoDims, autoDimCount } = createAutoDimActions({
    sk: () => sk,
    hist,
    autoDims,
    autoDimOpts,
    face: () => face,
    draw,
    refreshPanel,
    toast,
  });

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
      id: nextDimId(sk),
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

  function circleFrom3(a, b, c) {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x, y, r: Math.hypot(a.x - x, a.y - y) };
  }

  /* Обработчики ввод-событий (ввод-машина per-tool) вынесены в
     ui/pointer.js (Ф1 декомпозиция): createPointerHandlers(deps) собирает
     up(ev), move(ev) и key(ev) по явному deps-интерфейсу хоста. Живой sk
     читается через getter в каждом месте использования, rw/rh/area/face —
     через getter'ы (let, меняются на resize/смену стороны); screenOf
     оборачивается в arrow, т.к. объявлен const ниже места создания (TDZ).
     Регистрация событий (pointermove/pointerup/keydown) и порядок вызовов
     не изменились. */
  const pointer = createPointerHandlers({
    sk: () => sk, rw: () => rw, rh: () => rh, state, hist, M,
    sectionHistory: () => (state.target === 'section' ? sectionController : null),
    project, selectInBoxLocal, openCtxMenuAt, snapPoints, solveNow,
    conflictNames, refreshSelectionInfo, toast, draw,
    gripsInBox, gripId, boxSelectUnits, isSolid, applyBoxSelection,
    view3d, cmdBar, cmd, localOf, screenOf: p => screenOf(p), screenPos,
    isManipulating, snapPoint, clearTempPoints, pickEdgeAt, livePanel, pickGrip, GRIP_PX,
    pickEntity, arcThrough3, circumcircle3, arcCenterAt, FAM, slotPreviewPolys,
    usDist, solveDrag, setArcRadius, setCircleRadius, fail,
    updateOffsetPreview, updateFilletPreview, previewMove, previewRotate,
    updateModPreview, updateSplitPreview, filletCornerPoint, filletPreviewArc,
    removedPartByBoundary, extendPreview, MOD_TOOLS,
    // key(ev): editable + host-функции keyboard handling (hoisted declarations)
    editable, entryForHotkey, area: () => area, face: () => face,
    setTool, applyConstraint, openSketchPanel, applyTangency,
    removeConstraintsOnSelection, placeAutoDims, togglePanel,
    selectAll, saveModel, cancelStep, exitNodeEdit, cancelCommand,
    setActiveEntity, cancel, setFace, applyJoin, circleToArc, resetSplit2,
    clearNonDriving, refreshPanel, modPrompt, setupPatternParams,
    buildDimChain, commitCutout, fitAll, removeSelectedNodes, finishChain,
    moveDimLineTo, confirmCommand, dimsInBox,
  });
  const up = pointer.up;
  const move = pointer.move;
  const key = pointer.key;

  /** Отбор сущностей рамкой: 'window' — целиком внутри, 'crossing' — пересекает. */
  function selectInBoxLocal(box, mode) {
    return selectInBox(sk, box, mode, e => isSolid(e));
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
    // Двойной клик по выносной линии кромки — выбрать кромку и открыть панель «Кромки»
    if (state.leaderLabels && state.leaderLabels.length) {
      const sp = screenPos(ev);
      for (const lbl of state.leaderLabels) {
        if (sp.x >= lbl.x && sp.x <= lbl.x + lbl.w && sp.y >= lbl.y && sp.y <= lbl.y + lbl.h) {
          state.selEdges.clear();
          state.selEdges.add(lbl.buttIndex);
          state.selEdge = lbl.elem;
          openSketchPanel('edges');
          draw();
          return;
        }
      }
    }
    if (state.tool === 'select') {
      const raw = localOf(ev);
      /* Двойной клик по РАЗМЕРУ — инлайн-правка значения (число или
         выражение). Ищем размер по его узлам (размерная линия/точки). */
      if (raw) {
        const sp = screenPos(ev);
        let best = null, bd = GRIP_PX + 4;
        for (const g of dimGripsAll(sk)) {
          const s = project({ x: g.x, y: g.y });
          if (!s) continue;
          const dd = Math.hypot(s.x - sp.x, s.y - sp.y);
          if (dd <= bd) { bd = dd; best = g; }
        }
        if (best) {
          const d = (sk.dims || []).find(x => x && x.id === best.dimId);
          if (d) {
            state.activeDim = d.id;
            const at = d.at || { x: best.x, y: best.y };
            const s = screenOf(at);
            askValue({
              value: d.value != null ? String(+d.value.toFixed(2)) : '',
              x: s.x, y: s.y,
              onCommit: (v, expr) => {
                if (v == null && !expr) return;
                if (expr) {
                  // выражение — записываем в размер, вычисление — в solveNow
                  d.expr = expr;
                  const ex = resolveExpressions(sk, systemConsts());
                  try {
                    const num = evaluate(expr, n => (ex.values[n] != null ? ex.values[n] : NaN));
                    if (!isFinite(num)) { toast('Выражение не вычисляется', 'err'); return; }
                    const c = M.dimConstraint(sk, d);
                    if (c) c.value = d.type === 'angle' ? num * Math.PI / 180 : num;
                    d.value = num;
                    d.text = dimText(d, num);
                  } catch (e) { toast(e.message, 'err'); return; }
                } else {
                  const res = setDimValue(sk, d.id, v);
                  if (!res.ok) { toast('Размер: ' + res.error, 'err'); return; }
                }
                solveNow([], { keepDimTargets: true });
                hist.sync(); draw(); refreshPanel();
                toast('Значение размера обновлено', 'ok');
              }
            });
            draw();
            return;
          }
        }
      }
      // двойной клик — режим редактирования узлов (AutoCAD NODE, SolidWorks)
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
  const onToolbarLayout = () => { resize(); draw(); };
  const onTheme = () => { readTheme(); gridPatKey = ''; draw(); };
  window.addEventListener('bv-theme', onTheme);
  window.addEventListener('bv-layout', onToolbarLayout);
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
  const onKeyDownKeys = ev => {
    const ctrl = ev.key === 'Control' || ev.key === 'Meta';
    if (ctrl) {
      if (!state.keys.has(ev.key)) state.ctrlUsed = false;
    } else if (ev.ctrlKey || ev.metaKey) {
      state.ctrlUsed = true;   // Ctrl+Z/A/S и другие сочетания — не tap-точка
    }
    state.keys.add(ev.key);
    // F9 (SNAP OVERRIDE) — индикатор в строке состояния
    if (ev.key === 'F9') draw();
  };
  const onKeyUpKeys = ev => {
    const ctrl = ev.key === 'Control' || ev.key === 'Meta';
    state.keys.delete(ev.key);
    if (ctrl) {
      const used = state.ctrlUsed;
      state.ctrlUsed = false;
      const active = document.activeElement;
      const editing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
      if (!used && !editing && isManipulating()) {
        const p = state.snap && state.snap.kind !== 'free'
          ? state.snap : (state.cursorRaw || state.cursor);
        toggleTempPoint(p);
      } else if (!isManipulating() && state.tempPoints.length) {
        clearTempPoints();
      }
    }
    if (ev.key === 'F9') draw();
  };
  const onWindowBlur = () => state.keys.clear();
  addEventListener('keydown', onKeyDownKeys, true);
  addEventListener('keyup', onKeyUpKeys, true);
  addEventListener('blur', onWindowBlur);

  /* --- состав инструментов для командных бэндов --- */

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
  const optCard = createOptionsCard(document.createElement('div'), {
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
          sectionController.openEditor(null);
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
  panelBoxes.set('options', optCard.el);

  const toolBase = new Map(
    sketchPaletteGroups({ canEdit: editable }).flatMap(g => g.items)
      .map(item => [item.id, !!item.disabled])
  );

  /* Инструменты, доступные в цели «Сечение» (спека §4.3–4.4): геометрия и выбор.
     Опции и сама панель сечения остаются доступны; остальные панели детали
     гасятся так же, как раньше гасились кнопки старой палитры. */
  const SECTION_TOOL_IDS = new Set(SECTION_TOOLS);
  const SECTION_PANEL_IDS = new Set(['options', 'snaps', 'section']);

  /** Активная кнопка инструмента — в видимых бэндах toolbar.js. */
  function syncToolButtons(active) {
    for (const b of document.querySelectorAll('.sk2d-tb button[data-kind="tool"]')) {
      const on = b.dataset.id === active;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('on', on);
    }
  }

  /**
   * Активная цель: «Деталь» или «Сечение» (спека §4.4 — следует за последним кликом).
   * В цели «Сечение» инструменты детали гасятся, состав бэндов общий.
   */
  function setTarget(t) {
    const target = t === 'section' ? 'section' : 'detail';
    if (state.target === target) return;
    state.target = target;
    applyTargetTools();
    /* ВЕРНУЛИСЬ К ДЕТАЛИ: активная кнопка — инструмент детали
       (иначе «Прямоугольник» остался бы подсвечен, хотя рисование идёт
       в панели сечения, а чертёж детали живёт в режиме «Выбор»). */
    if (target === 'detail') syncToolButtons(state.tool || 'select');
    updateTargetHint();
    sectionController.syncEnabled();
    draw();
  }

  /**
   * Гашение инструментов детали в цели «Сечение».
   * toolBase хранит исходное disabled-состояние реестра; для видимых кнопок
   * toolbands инвертируем его при включении, иначе в цели «Деталь» погасились бы все.
   */
  function applyTargetTools() {
    const sec = state.target === 'section';
    for (const b of document.querySelectorAll('.sk2d-tb button[data-id]')) {
      const id = b.dataset.id;
      const baseEnabled = !toolBase.get(id);
      const allowed = b.dataset.kind === 'panel'
        ? SECTION_PANEL_IDS.has(id)
        : b.dataset.kind === 'constraint' || b.dataset.kind === 'variant'
          ? true
          : b.dataset.kind === 'action'
            ? ['dims', 'tangent', 'unconstrain'].includes(id)
            : SECTION_TOOL_IDS.has(id);
      b.disabled = sec ? !(allowed && baseEnabled) : !baseEnabled;
    }
  }

  /** Подсказка о цели — в командной строке 2D-режима.
   *  cmd.set(null, …) — не сбрасывать шаг идущей многошаговой команды. */
  function updateTargetHint() {
    if (state.target === 'section') {
      cmd.set(null, 'Цель: Сечение — рисуем сечение; клик по чертежу — вернуться к детали');
    } else if (state.tool && state.tool !== 'select') {
      cmd.set(null, toolStep(state.tool, cmd.step || 0, cmd.variant));
    } else {
      cmd.set(null, 'Цель: Деталь');
    }
  }

  function setTool(t, variantId, options = {}) {
    // Временные опоры принадлежат конкретной редактуре/команде, а не инструменту
    // навсегда: при смене инструмента или возврате к выбору они удаляются.
    if (t === 'select' || state.tool !== t) {
      state.tempPoints.length = 0;
      state.snap = null;
    }
    // В цели «Сечение» геометрические команды направляются в редактор сечения,
    // а не в основной чертёж детали — единый вход для бэндов и командной строки.
    if (state.target === 'section' && SECTION_TOOL_IDS.has(t) && sectionController.hasEditor()) {
      const CMD = COMMANDS.find(c => c.tool === t);
      cmd.variant = variantId || null;
      cmd.begin(t, 0);
      if (CMD && CMD.variants && CMD.variants.length) {
        const list = variantsOf(CMD);
        const current = variantId && list.some(v => v.id === variantId) ? variantId : list[0].id;
        cmd.setVariants(list.map(v => ({ id: v.id, title: v.title })), current, id => setTool(t, id));
      } else cmd.setVariants(null);
      sectionController.setTool(t, variantId || (CMD && CMD.variants ? variantsOf(CMD)[0].id : null));
      syncToolButtons(t);
      return;
    }
    /* chain mode — явное состояние dim-инструмента, а не побочный эффект
       порядка вызовов. startDimChain передаёт его через options; при смене
       варианта linear/aligned можно сохранить уже набранные точки цепочки. */
    const requestedChainMode = options.dimChainMode
      || (options.keepDimChain && state.dimChainMode) || 'single';
    const keepChainPoints = t === 'dim' && options.keepDimChain
      && requestedChainMode !== 'single';
    const dimChainMode = t === 'dim' ? requestedChainMode : 'single';
    // открытое поле значения закрываем — иначе оно «съедает» следующие клики
    if (activeEditor && activeEditor.input && activeEditor.input.isConnected) {
      activeEditor.cancel();
    }
    activeEditor = null;
    state.tool = t;
    resetNodeEditState(state);
    /* Заглушки для команд,registered но не реализованных UI-обработчиками.
       Показываем сообщение, чтобы пользователь понял, что команда в разработке. */
    const NOT_IMPLEMENTED = new Set([
      'rebuild', 'fair', 'match', 'fitcrv', 'simplifycrv', 'blendcrv',
      'flip', 'insertknot', 'removeknot'
    ]);
    if (NOT_IMPLEMENTED.has(t)) {
      toast('Команда «' + (COMMANDS.find(c => c.tool === t)?.title || t) + '» в разработке — UI-обработчик ещё не подключён', 'info');
    }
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
      cmd.setVariants(list.map(v => ({ id: v.id, title: v.title })), cur, id => {
        const chain = t === 'dim' && state.dimChainMode !== 'single' ? state.dimChainMode : null;
        const keep = chain && (id === 'dimlinear' || id === 'dimaligned');
        setTool(t, id, keep ? { dimChainMode: chain, keepDimChain: true } : undefined);
      });
    } else {
      cmd.setVariants(null);
    }
    // размер: вариант команды = тип размера (dimlinear/dimaligned/dimradius/dimdiameter/dimangle)
    if (t === 'dim') {
      const byVariant = { dimlinear: 'linear', dimaligned: 'aligned', dimradius: 'radius', dimdiameter: 'diameter', dimangle: 'angle' };
      state.dimType = byVariant[state.variant] || state.dimType || 'linear';
    }
    if (!keepChainPoints) state.tmp = [];
    state.preview = null;
    state.previewPolys = null;
    state.pick = null;          // первый контур булевой операции — с новым инструментом сбрасывается
    state.rubber = null;        // состояние «резиновой нити»
    state.fillet = { ids: [], side: 'in', mode: 'both', which: 'a' };// сопряжение: элементы + сторона/режим
    /* P2-2/P2-3: смена инструмента сбрасывает комммитнутые операции — иначе панель
       продолжала бы показывать параметры старой геометрии. */
    state.filletCommitted = null;
    state.offsetCommitted = null;
    state.ellipseCommitted = null;
    state.arcCommitted = null;
    state.slotCommitted = null;
    state.polygonCommitted = null;
    state.circle2tanCommitted = null;
    state.rectRoundedCommitted = null;
    state.cutoutCommitted = null;
    state.sessionCommitted = null;
    state.moveCommitted = null;
    state.modCommitted = null;
    state.offset = null;
    state.trim = { boundary: null, boundaryIds: null, keep: 'under' };// граница обрезки (элемент или весь контур) + режим «оставляемые части»
    state.join = { ids: [] };   // элементы для соединения (JOIN)
    state.explode = null;       // контур для разрыва (EXPLODE)
    state.dimState = { picks: [] };// параметричный размер — выбор объектов
    state.dimChainMode = dimChainMode;// единичный размер / цепочка / от базы
    state.previewShape = null;  // предпросмотр фигуры
    state.arcRadius = 0;
    state.hoverTrim = null;     // подсветка элемента в режиме обрезки
    state.hoverEdge = null;     // подсветка ребра в режиме «Кромка» (Ф6)
    state.trimGhost = null;      // красная подсветка удаляемой части
    state.extendGhost = null;    // фантом продления
    state.split2 = { ent: null, pts: [], phase: 0, arcs: null, preview: null };
    state.tan3 = null;          // касательная к трём сторонам — собранные стороны
    // незафиксированный предпросмотр перемещения/поворота — откатываем
    if (state.moveState && state.moveState.phase > 0) revertMove();
    // выделение НЕ сбрасываем — переключение инструмента не должно терять его
    syncToolButtons(t);
    /* variant-specific подсказки TOOL_INFO (P1-2): для dim вариант команды =
       тип размера (dimradius → «Укажите окружность или дугу» вместо generic
       linear-промпта); остальные инструменты пока с общими шагами. */
    cmd.variant = t === 'dim' ? state.variant : null;
    cmd.begin(t, 0);
    /* Сессия команды (Ф5а): migrated-инструменты получают очередь промптов
       GetPoint; для остальных startSketchSession вернёт null (легаси-путь). */
    state.session = state.dimChainMode === 'single'
      ? startSketchSession(t, state.variant, sketchSessionCtx())
      : null; // chain mode — легаси-коллектор точек, сессия не перехватывает клики
    if (t === 'dim' && state.dimChainMode !== 'single') {
      cmd.set(state.tmp.length, state.tmp.length
        ? 'Укажите следующую точку цепочки (Enter — построить)'
        : 'Укажите первую точку цепочки (Enter — построить)');
    }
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
      // выбор типа размера — в панели параметров (БАЗИС: тип задаётся параметром команды).
      // В единичном режиме сессия уже запущена, тип задаёт вариант команды;
      // в chain mode сессии нет, поэтому панель «Тип» остаётся доступной.
      state.dimType = state.dimType || 'linear';
      if (!state.session) {
        cmd.param({
          label: 'Тип', value: state.dimType,
          options: Object.keys(DIM_TYPES).map(k => ({ v: k, t: DIM_TYPES[k] })),
          onChange: v => {
            state.dimState = { picks: [] };
            const byType = {
              linear: 'dimlinear', aligned: 'dimaligned', radius: 'dimradius',
              diameter: 'dimdiameter', angle: 'dimangle'
            };
            const next = byType[v] || 'dimlinear';
            const chain = state.dimChainMode !== 'single' ? state.dimChainMode : null;
            // Chain collector поддерживает линейные размеры; при смене на
            // radius/diameter/angle явно возвращаемся к единичному сессионному режиму.
            const keep = chain && (next === 'dimlinear' || next === 'dimaligned');
            setTool('dim', next, keep
              ? { dimChainMode: chain, keepDimChain: true }
              : { dimChainMode: 'single' });
            if (chain && !keep) toast('Цепочка доступна для линейного и параллельного размера', 'info');
          }
        });
      }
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
    undo: () => (state.target === 'section' ? sectionController.undo() : hist.undo()),
    redo: () => (state.target === 'section' ? sectionController.redo() : hist.redo()),
    refreshSelectionInfo, apply, saveModel, syncThemeButton,
    cancel, setTool, applyConstraint, applyTangency, removeConstraintsOnSelection,
    placeAutoDims, togglePanel, openSketchPanel
  });
  applyTargetTools();
  syncToolButtons(state.tool);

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
    if (cmd) cmd.set(0, NODE_EDIT_PROMPT);
    draw();
  }

  function exitNodeEdit() {
    state.nodeEdit = null;
    clearTempPoints();
    state.hoverGrip = null;
    if (cmd) cmd.set(0, toolStep('select', 0));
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
      clearTempPoints();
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
      if (!tg || tg.mode === 'radius' || tg.mode === 'arcRadius' || tg.mode === 'arcApex'
        || tg.mode === 'ellipseAxis') continue;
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
      && tg0.mode !== 'arcApex' && tg0.mode !== 'ellipseAxis') {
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

  /**
   * Панель параметров смещения: Dl + направление + соединения (БАЗИС §12.4).
   *
   * P2-2: если есть комммитнутое смещение (state.offsetCommitted), панель
   * показывает его параметры — их изменение пересобирает геометрию
   * (reapplyOffset), а не только состояние инструмента.
   */
  function setupOffsetParams() {
    const C = state.offsetCommitted;
    const O = state.offset;
    if (!O && !C) return;
    /* Режим правки комммитнутого смещения: параметры берём из комммита. */
    const src = C || O;
    cmd.setParams([
      {
        key: 'dist', label: 'Dl', unit: 'мм', value: String(src.dist),
        onEnter: v => {
          const n = toNumber(v);
          if (n == null) { fail('Нужно расстояние'); return; }
          if (C) reapplyOffset({ dist: n });
          else { O.dist = n; updateOffsetPreview(); draw(); }
        }
      },
      {
        key: 'mode', label: 'Направление', value: src.mode,
        options: [{ v: 'free', t: 'Свободное' }, { v: 'x', t: 'По X' }, { v: 'y', t: 'По Y' }],
        onChange: v => {
          if (C) reapplyOffset({ mode: v });
          else { O.mode = v; updateOffsetPreview(); draw(); }
        }
      },
      {
        key: 'corners', label: 'Соединения', value: src.corners,
        options: [
          { v: 'round', t: 'Сглаженная' },
          { v: 'sharp', t: 'Угловая' },
          { v: 'chamfer', t: 'Фаска' }
        ],
        onChange: v => {
          if (C) reapplyOffset({ corners: v });
          else { O.corners = v; updateOffsetPreview(); draw(); }
        }
      }
    ]);
  }

  /**
   * P2-2: пересобрать комммитнутое смещение с новыми параметрами.
   * Восстанавливаем скетч из снимка ДО операции и применяем заново.
   * @param {object} patch { dist?, mode?, corners? }
   */
  function reapplyOffset(patch) {
    const C = state.offsetCommitted;
    if (!C) return;
    const next = {
      dist: patch.dist != null ? patch.dist : C.dist,
      mode: patch.mode != null ? patch.mode : C.mode,
      corners: patch.corners != null ? patch.corners : C.corners
    };
    /* Восстанавливаем скетч ДО операции */
    sk = JSON.parse(C.beforeJson);
    sk.owner = state.activeEntity;
    const loops = loopsOf(sk);
    const L = loops[C.idx];
    if (!L) { fail('Смещение: контур не найден'); draw(); return; }
    const O = { idx: C.idx, dist: next.dist, mode: next.mode, corners: next.corners };
    const d = signedOffsetDist(O, L, state.cursor);
    const { res, rb } = withDimRebind(() =>
      applyOffset(sk, C.idx, d, false, { mode: next.mode, corners: next.corners || 'round' }));
    if (!res.ok) { toast('Смещение: ' + res.error, 'err'); draw(); return; }
    clearNonDriving();
    solveNow();
    hist.sync();
    draw();
    refreshPanel();
    /* Обновляем комммит с новыми параметрами */
    state.offsetCommitted = { ...C, ...next };
    state.offset = null;
    state.previewPolys = null;
    setupOffsetParams();
    const dir = next.mode === 'x' ? 'по X ' : next.mode === 'y' ? 'по Y ' : '';
    toast('Смещение пересобрано: ' + dir + Math.abs(d).toFixed(2) + ' мм', 'ok');
    if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
  }

  /** Построить смещение по текущим параметрам. */
  function commitOffset() {
    const O = state.offset;
    if (!O) { draw(); return; }
    /* P2-2: снимок скетча ДО операции — при правке параметра после коммита
       восстанавливаем его и пересобираем геометрию с новыми параметрами. */
    const beforeJson = JSON.stringify(sk);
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
    /* Параметры привязаны к созданной геометрии: инструмент остаётся в режиме
       правки — панель показывает комммитнутые значения, их изменение
       пересобирает смещение (см. reapplyOffset). */
    state.offsetCommitted = {
      idx: O.idx,
      dist: O.dist,
      mode: O.mode,
      corners: O.corners || 'round',
      beforeJson
    };
    state.offset = null;
    state.previewPolys = null;
    setupOffsetParams();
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
    if (state.target === 'section' && sectionController.hasEditor()) {
      return sectionController.applyConstraint(type, n);
    }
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
    if (state.target === 'section' && sectionController.hasEditor()) {
      return sectionController.removeConstraints();
    }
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
    if (/^cut:\d+$/.test(worldId)) {
      const first = sk.entities.find(e => worldKeyOf(e) === worldId);
      if (first) openSectionForCutEntity(first);
    }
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
      /* Вход в редактор сечения существующей операции. Геометрия профиля
         записывается только через cut.prof после «Применить» в панели. */
      if (!cut.traj || !cut.traj.elems || !cut.traj.elems.length) {
        toast('Паз с профилем требует траектории — сначала назначьте паз', 'err');
        return false;
      }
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
   * Открыть профиль операции в панели «Сечение паза».
   *
   * Профиль больше не рисуется свободным контуром на канвасе детали и не
   * преобразуется в сущности role='profile'. Он существует только в cut.prof
   * и в отдельном sketches редактора сечения.
   */
  function assignSectionToActiveOp(idx) {
    const cut = (panel.cuts || [])[idx];
    if (!cut) { toast('Операция не найдена', 'err'); return false; }
    if (!cut.traj || !cut.traj.elems || !cut.traj.elems.length) {
      toast('У выборки нет траектории паза — сначала назначьте паз', 'err');
      return false;
    }
    return sectionController.openEditor(idx);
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
      /* cut.prof хранится в СК модели; библиотека — в каноне редактора.
         Переводим перед сохранением, иначе верхняя грань зеркалится дважды. */
      const canonical = sectionToEditor(cut.prof, cut.front ? 'top' : 'bottom', Math.abs(thick || 16));
      const rec = addProfile({ name: t, prof: canonical || { ccw: cut.prof.ccw !== false, elems } });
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
   * Контекстное меню выносной линии кромки (ПКМ по подписи).
   * Операции применяются ко ВСЕМ выбранным кромкам (state.selEdges).
   * @param {object} lbl — запись из state.leaderLabels (кликнутая)
   * @param {number} x — экранная координата X
   * @param {number} y — экранная координата Y
   */
  function openLeaderCtxMenu(lbl, x, y) {
    const panel = livePanel();
    // ВАЖНО: butts из ЖИВОЙ панели (panel.butts), а не state.butts —
    // иначе индексы selIdxs не совпадут с выносками после правки контура.
    const butts = panel.butts || [];
    // все выбранные индексы butt (включая кликнутую)
    const selIdxs = [...state.selEdges];
    if (!selIdxs.length) selIdxs.push(lbl.buttIndex);
    const selButts = selIdxs.map(i => butts[i]).filter(Boolean);
    if (!selButts.length) return;
    const multi = selIdxs.length > 1;
    const countLabel = multi ? ' (' + selIdxs.length + ')' : '';
    const items = [
      {
        label: 'Открыть панель «Кромки»',
        onClick: () => { openSketchPanel('edges'); draw(); }
      },
      {
        label: 'Снять кромку' + countLabel,
        onClick: () => {
          // ВАЖНО: selIdxs индексируют `butts` (panel.butts = livePanel().butts
          // на момент открытия меню). livePanel() при исполнении может
          // пересчитать кромки (если изменился контур) — поэтому маппим по
          // ключу (elem/cutIndex), а не по индексу. Фиксируем через
          // commitButts, иначе liveCache остаётся с удалёнными кромками.
          const lp = livePanel();
          const prevButts = (lp.butts || []).map(x => ({ ...x }));
          const prevSrc = (state.buttEid || []).slice();
          let removed = 0;
          for (const bi of selIdxs) {
            const src = butts[bi];           // кромка из массива выносок
            if (!src) continue;
            const key = Number(src.elem) + '/' + Number(src.cutIndex == null ? -1 : src.cutIndex);
            const target = (lp.butts || []).find(x =>
              Number(x.elem) + '/' + Number(x.cutIndex == null ? -1 : x.cutIndex) === key);
            if (target && removeButt(lp, Number(target.elem), Number(target.cutIndex == null ? -1 : target.cutIndex))) removed++;
          }
          commitButts(lp, prevButts, prevSrc);
          state.selEdges.clear();
          state.selEdge = null;
          hist.sync();
          draw();
          refreshPanel();
          toast('Кромок снято: ' + removed, 'ok');
        }
      },
      {
        label: 'Заменить материал…' + countLabel,
        onClick: () => {
          const lp = livePanel();
          const first = selButts[0];
          // открываем тот же edgeeditor, что и «Добавить кромку»,
          // но с параметрами первой выбранной кромки;
          // после «Применить» заменяем материал у ВСЕХ выбранных кромок
          const pseudoNode = {
            panel: { ...lp, butts: selButts.map(b => ({ ...b })) },
            artPos: 'Деталь', name: 'Деталь'
          };
          openEdgeEditor([pseudoNode], {
            applyEdges: (nodes, opts) => {
              const lp2 = livePanel();
              const prevButts = (lp2.butts || []).map(x => ({ ...x }));
              const prevSrc = (state.buttEid || []).slice();
              let changed = 0;
              for (const bi of selIdxs) {
                const src = butts[bi];
                if (!src) continue;
                const key = Number(src.elem) + '/' + Number(src.cutIndex == null ? -1 : src.cutIndex);
                const target = (lp2.butts || []).find(x =>
                  Number(x.elem) + '/' + Number(x.cutIndex == null ? -1 : x.cutIndex) === key);
                if (!target) continue;
                assignButtsTo(lp2, [{ elem: Number(target.elem), cutIndex: Number(target.cutIndex == null ? -1 : target.cutIndex) }], {
                  mat: opts.mat, matArt: opts.matArt, sign: opts.sign,
                  thick: opts.thick || Number(target.thick) || 1,
                  width: opts.width || Number(target.width) || 19,
                  allow: opts.allow != null ? opts.allow : Number(target.allow) || 0,
                  clip: opts.clip != null ? !!opts.clip : !!target.clip,
                  over: opts.over != null ? opts.over : Number(target.over) || 0,
                });
                changed++;
              }
              commitButts(lp2, prevButts, prevSrc);
              hist.sync();
              draw();
              refreshPanel();
              toast('Материал заменён у кромок: ' + changed, 'ok');
            }
          });
        }
      },
    ];
    openCtxMenu({ title: 'Кромка' + countLabel, items, x, y });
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
    // «Добавить кромку» — всегда в контекстном меню холста
    items.push({
      label: 'Добавить кромку…',
      hint: 'Настроить кромку и нанести на рёбра контура',
      onClick: () => openEdgeConfig2D()
    });
    items.push({ sep: true });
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
      /* Редактирование сечения — отдельный вход в панель, а не преобразование
         свободного контура в сущность. На канвасе детали профиля нет. */
      if (cur !== 'profileGroove') {
        items.push({
          label: 'Редактировать сечение паза…',
          hint: 'Открыть profile в панели «Сечение паза»',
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
        solveNow();
        hist.sync();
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
    if (state.target === 'section' && sectionController.hasEditor()) {
      return sectionController.applyConstraint('tangent', 2);
    }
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
    clearTempPoints();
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
    // Берём живые кромки из кэша livePanel() — они уже пересчитаны по текущему
    // контуру скетча. state.butts обновляется только commitButts().
    const lp = livePanel();
    out.butts = (lp.butts || []).map(b => ({ ...b }));
    const br = remapButtsBySource(out, out.contour, lp.contour, {
      inherit: true,
      src: (liveCache && liveCache.buttEid) || state.buttEid || [],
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
    state.tempPoints.length = 0;          // временные опоры не переживают редактор
    closeCtxMenu();                       // открытое контекстное меню не должно пережить редактор
    removeEventListener('resize', onResize);
    window.removeEventListener('bv-theme', onTheme);
    window.removeEventListener('bv-layout', onToolbarLayout);
    if (offLayout) offLayout();
    deps.renderer.domElement.removeEventListener('pointerdown', down);
    deps.renderer.domElement.removeEventListener('pointermove', move);
    deps.renderer.domElement.removeEventListener('pointerup', up);
    deps.renderer.domElement.removeEventListener('dblclick', dbl);
    deps.renderer.domElement.removeEventListener('wheel', wheel);
    document.removeEventListener('keydown', key, true);
    removeEventListener('keydown', onKeyDownKeys, true);
    removeEventListener('keyup', onKeyUpKeys, true);
    removeEventListener('blur', onWindowBlur);
    document.body.classList.remove('sk2d');
    // Сначала убираем 2D-полосы: иначе chromeInsets() видит их верхний
    // отступ и sanitize() сдвигает сохранённые float-панели главного окна.
    cleanupToolbars();
    setPanelScope('main');
    unmountDockPanels();
    cmdBar.destroy();
    status.remove();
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
      if (key.startsWith('cut:')) openSectionForCutEntity(e);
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
    setSelection: ids => {
      state.sel = new Set(ids || []); state.selGranular = false;
      const cutEntity = sk.entities.find(e => state.sel.has(e.id) && e.meta && e.meta.role === 'cut');
      if (cutEntity) openSectionForCutEntity(cutEntity);
      draw(); refreshPanel();
    },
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
      open: idx => sectionController.openEditor(idx),
      openPending: () => sectionController.openEditor(null),
      apply: () => sectionController.apply(),
      clear: () => sectionController.clear(),
      state: () => sectionController.getState(),
      contour: () => sectionController.getContour(),
      model: () => sectionController.getModel(),
      setTool: (t, variant) => sectionController.setTool(t, variant),
      setSelection: ids => sectionController.setSelection(ids),
      selectAll: () => sectionController.selectAll(),
      applyConstraint: (type, n) => sectionController.applyConstraint(type, n),
      removeConstraints: () => sectionController.removeConstraints(),
      setDimValue: (id, value) => sectionController.setDimValue(id, value),
      view: () => sectionController.view ? sectionController.view() : null,
      finish: () => sectionController.finish(),
      cancel: () => sectionController.cancel(),
      key: ev => sectionController.key(ev),
      setParam: (key, value) => sectionController.setParam(key, value),
      deleteSelection: () => sectionController.deleteSelection(),
      project: p => sectionController.project(p),
      isOpen: () => sectionController.isOpen(),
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
    tempPoints: () => state.tempPoints.map(t => ({ ...t })),
    clearTempPoints,
    toggleTempPoint: p => toggleTempPoint(p),
    // состояние сетки: включена ли, базовый шаг и ФАКТИЧЕСКИЙ нарисованный
    // шаг (адаптивный: при мелком зуме берётся кратный) — для подсказки и тестов
    grid: () => ({ show: !!state.showGrid, step: state.gridStep, shown: gridStepShown }),
    // состояние инструмента «Соединить» — для проверок и автотестов
    join: () => ({ ids: state.join ? [...state.join.ids] : [], sel: [...state.sel] }),
    // кромки детали (по граням) — для панелей и автотестов
    edgeRows: () => edgeRows(livePanel()),
    butts: () => (livePanel().butts || []).map(b => ({ ...b })),
    // зона чертежа (px в окне) — для проверок: под панелями чертежа нет
    area: () => ({ ...area })
  };
  mountDockPanels();
  resize();          // после появления панелей и тулбаров — зона чертежа учитывает их
  fitAll();          // начальный кадр должен помещаться между рядами и dock-панелями
  return mode;
}

