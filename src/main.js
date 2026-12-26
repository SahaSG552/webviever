// main.js — сцена, загрузка, выбор
import '@ui-sdk/web/dialog';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { parseBazisXml } from './parse.js';
import { cutProfileName } from './ops/profiles.js';
import { findCutoutPanel, cutoutToCut } from './ops/cutout.js';
import { isB3d, statsFromTree } from './b3d/readb3d.js';
import { readB3dSmart } from './b3d/readb3d-async.js';
import { markSchemes } from './furn/scheme.js';
import { updateFurnitureLineBatches, markFurnitureLinesStateDirty, setFurnitureLinesExplicitDirty } from './furn/line-batch.js';
import { updateDraftLineBatches, markDraftLinesStateDirty } from './draft-batch.js';
setFurnitureLinesExplicitDirty(true);
import { saveB3dBytes, verifyB3dRoundTrip } from './b3d/save.js';
import { buildScene, buildNode, highlight, shapeFromContour, setDraftVisible, setDraftBaseVisible, applyMaterialTextures, sizeTextSprite } from './build.js';
import { st, objByUid, brepByUid, renderer, scene, camera, controls, gpuDevice, gpuNote, fallbackToWebgl, threeWebgpuModule } from './app/state.js';
import { initSaveB3d, isB3dDoc, writeModelFile, bytesB64, modelPreviewPng, buildB3dSave, writeB3dFile } from './app/save-b3d.js';
import { SEL_EDGE_COLOR, kindOfNode, NODE_KIND, edgePlan } from './viewmodes.js';
import {
  applySceneState, applySelectedState, resetSelectionMaterials, refreshMeshEdges,
  dashedSegsFromEdges, disposeEdgesCache, setFastEdges, disposeSubtreeMaterials, prewarmEdgesCache,
} from './viewstate.js';
import { collectSceneNodes, cameraOf, sceneSignature, normalizeNode, occludes } from './xray.js';
import { syncNodeTransform, rebuildNodeInPlace, planChangedNodes, meshOf, syncSceneTree, stampSceneSignatures, refireCsgResults } from './scene-sync.js';
import { parseContainer, inflatePayload } from './b3d/container.js';
import { parseRecords } from './b3d/records.js';
import { toViewerModel } from './b3d/adapter.js';
import { planElasticResize } from './b3d/elastic.js';
import { planPanelResizeModel } from './b3d/elastic-model.js';
import { ElasticHandles } from './elastic-handles.js';
import { ContourHandles } from './contour-handles.js';
import { mountDraft3DToolbar as mountDraft3D } from './draft3d/index.js';
import { quatRot, quatConj, quatMul } from './b3d/xform.js';
import { loadFurniture, fastenerByKey, searchFasteners, fastenerTitle } from './furn/catalog.js';
import { loadFurnitureMeshes, meshForFurnitureName } from './furn/meshes.js';
import { buildFurnitureMesh, setFurnitureVisuals } from './furn/view.js';
import { initMcpApi } from './app/mcp-api.js';
import { openFurnitureModal } from './furn/ui.js';
import { openMaterialCatalogEditor } from './catalog/materials-ui.js';
import { mountDrills, mountName, normalizeMountInfo } from './furn/mount.js';
import { redrillFastener, drillCreated } from './scripts/adopt-drill.js';
import { nextUid, duplicateNode, findParentOf } from './treeops.js';
import { createFurnPlacer } from './furn/placer.js';
import { bodyRadius } from './furn/placement.js';
import { validateFurniture } from './furn/validate.js';
import { isFastenerScheme, schemeInfo, layoutScheme, schemeOffsets } from './furn/scheme.js';
import { furnitureOfNodes, moveFurniture, rotateFurniture, restorePanelFurniture, holePickTarget, unitQuat, quatDelta } from './furn/attach.js';
import { applyFurnitureReplacement, restoreFurniture } from './furn/replace.js';
import { VIEWS, VIEW_TITLES, setView, setViewAnimated, createViewportGizmo, fitAll, zoomSelected } from './views.js';
import { marqueeRect, selectByMarquee, projectObjectsPolys, projectNodeBounds, setMathClasses, hoverAllowed, hoverPickKey, hoverPickNeeded } from './interact.js';
import { collectSnapPoints, nearestSnap } from './snap.js';
import { axisIndex as tfAxisIndex, selectionBBox as tfSelectionBBox, alignDeltas, distributeDeltas, arrayOffsets, mirrorCoord, mirrorPlaneCoord } from './transform3d.js';
import { GpuPicker } from './pickgpu.js';
import { setHoverObject, clearHoverObject } from './viewstate.js';
import { markRenderDirty, consumeRenderDirty } from './render-scheduler.js';
import { PREPASS_LAYER } from './render-layers.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { initMeshBvh, ensureGeometryBvh, ensureObjectBvh } from './bvh.js';
initMeshBvh();
setMathClasses(THREE.Box3, THREE.Vector3);
import { createHistory } from './history.js';
import { mountPanels, addPanel, addPanelAction, resetLayout, chromeInsets, setPanelVisible, panelInsets } from './panels.js';
import { diagAdd, diagClear, diagList, diagCounts, diagCategorize } from './diag.js';
import { createDiagPanel } from './diag-panel.js';
import { createSelPanel } from './selpanel.js';
import { collectDrawing } from './draw/collect.js';
import { checkModelDfm } from './production/dfm-check.js';
import { icon } from './ui/design/icons.js';
import { initTheme, token } from './ui/design/theme.js';
import { initDensity } from './ui/design/density.js';
import { progressBegin, progressSet } from './ui/design/progress.js';
import { initTooltips } from './ui/design/tooltip.js';
import { onLayout } from './panels.js';
import { mountViewsToolbar, mountFileToolbar, mountEditToolbar, toolbarLayout, mountToolbarsDone } from './toolbar.js';
import { serializeModel, cp1251 } from './modelxml.js';
import { snapSave, snapLoad, snapDrop } from './modeldb.js';
import { cacheSource, loadSource, dropSource } from './store/source-cache.js';
import { initShortcuts, showShortcutsHelp } from './shortcuts.js';
import { buildCommands, openPalette, closePalette, paletteOpen } from './commands.js';
import { openMatEditor, openMaterialPicker } from './mateditor.js';
import { openThickConfirm } from './thick-preview.js';
import { thicknessNeighbors, applyContourShift } from './ops/thick-neighbors.js';
import { worldFrame } from './geom/world.js';
import { openEdgeEditor } from './edgeeditor.js';
import { openOpsEditor } from './opseditor.js';
import { edgeGroups, assignButtsTo, replaceButts, clearButts, normalizePanelContour } from './sketch/edgeops.js';
import { tcolorHexStr, loadMaterials } from './materials.js';
import { applyEdgeColors, applyEdgeTextures, setEdgeLayerVisible, setMissingEdgesVisible, refreshEdgeLayer, preparePanelEdges, setEdgeHover, edgeElemAtHit, edgeInfoAt } from './edge-view.js';
import { arrangePositions, checkPositions, fixPositionConflicts, arrangeHierarchical, selectConflictUids } from './positions.js';
import { evalNumericField } from './numexpr.js';
import { openEdgeMenu } from './edge-menu.js';
import { mountAgentPanel } from './agentpanel.js';
import { createScriptRuntime, stateArticleOf } from './scripts/runtime.js';
import { createPropertyPanel } from './scripts/ui/property-panel.js';
import { mountScriptPanel } from './scripts/panel.js';
import { createScriptSettings } from './scripts/script-settings.js';
import { createDirectoryStore } from './scripts/directory-store.js';
import { createFavoritesPanel } from './scripts/favorites-panel.js';
import { createEdgePickController } from './edgepick.js';
import { cutMetrics, holeMetrics, resizeCut, editHole, groupCuts, groupHoles, flipHoleSide, addHole, addCut, contourBBox, holeCylinder } from './ops/edit.js';
import { profBBox, loftStations, profPolygon, profileIsCutter } from './opgeom.js';
import { grooveGeom, grooveOutline } from './draw/groove.js';
import { openSketchMode } from './sketch/ui.js';
import { faceOfNormal } from './sketch/frames.js';
import { openCamPanel } from './cam/ui.js';
import { mountProductionPanel } from './production/ui.js';
import { buildPanelMesh } from './brep.js';
// Дерево модели и BREP-конструкции — по одному входу (фасады П4).
import {
  renderTree, treeHighlight, refreshRow, refreshFeatureRows, expandedUids, getSelected, isHidden,
  visState, revealUid, tcolorHex, paintVisBulk, setSelectedFeature,
  sortChildren, unparentNode, reparentNode, moveNode, createBlock, explodeBlock,
  setSuppressed, featuresOfNode, panelForBuild, carrySuppressed,
} from './app/tree.js';
import {
  buildPanelPartCached, partGeometry, worldMatrixArray, exportStepWorld, exportMeshWorld,
  brepDispose, brepClear, brepClearCache, brepCacheBytes, brepAbortBusy, warmWorker, warmKernel, brepSlots, brepPoolSize, cutDebug, panelDebug,
  planElasticResizeModel, planElasticMinResizeModel, applyElasticPlanModel,
  modelElasticPlanes, modelWorldBBox, modelWorldFrame, planDrivingDimensionResize,
  drivingDimensionOwner, planNodeRotate, axisIndex, planeWeight, AUTO_PLANE_GAP,
  subtreeBBoxLocal, rememberPanel,
  partBasis, localBounds, drawingView, captureCamera, restoreCamera, applyCamera,
  partVisibleFace, faceCamera, flipCamera, alignCameraToArea, fitCameraToBox,
  zoomCameraAt, cameraState,
} from './app/brep.js';

const app = document.getElementById('app');
app.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(innerWidth, innerHeight);
labelRenderer.domElement.style.position = 'fixed';
labelRenderer.domElement.style.inset = '0';
labelRenderer.domElement.style.pointerEvents = 'none';
labelRenderer.domElement.style.zIndex = '5';
app.appendChild(labelRenderer.domElement);
function sceneBg() {
  try { return new THREE.Color(token('--bv-canvas-3d', '#14161a')); }
  catch { return new THREE.Color(0x14161a); }
}
scene.background = sceneBg();
window.addEventListener('bv-theme', () => { scene.background = sceneBg(); markRenderDirty(); });
scene.add(new THREE.HemisphereLight(0xffffff, 0x555a66, 1.15));
const dir = new THREE.DirectionalLight(0xffffff, 1.6);
dir.position.set(1, 2, 1.5);
scene.add(dir);
const dir2 = new THREE.DirectionalLight(0xffffff, 0.5);
dir2.position.set(-1.5, -0.5, -1);
scene.add(dir2);

// камеры/режимы/куб (виды как в БАЗИС: проекции + орто/персп + MMB-меню)
let sketchMode = null;
/* Материалы панели в 2D-режиме: призрачные копии, которые нужно
   восстанавливать после applyViewMode/BREP (иначе панель снова плотная). */
let sketchGhostState = null;
/* Аттач мешей фурнитуры, пришедшийся на активный 2D-режим: выполняется при
   выходе из скетча (Ф2а) — иначе меши появились бы поверх проекции видимыми. */
let deferredFurnitureAttach = null;
let viewMode = 'shade';
let orthoHalf = 2000;

// живой цвет линий в каркасном режиме (без переключения рендера)
function wireColorLive(n, hex) {
  if (viewMode !== 'wire' || !n || !n.uid) return;
  const o = objByUid.get(String(n.uid));
  if (!o) return;
  const ms = [];
  if (o.isMesh) ms.push(o); else o.traverse(d => { if (d.isMesh) ms.push(d); });
  for (const m of ms) {
    if (m.userData.op || m.userData.origMat) continue; // подсвечен/оверлей — не трогаем
    const isArr = Array.isArray(m.material);
    const mats0 = isArr ? m.material : [m.material];
    if (!isArr && m.userData.baseColor === undefined) m.userData.baseColor = m.material.color.getHex();
    m.userData.modeColored = true;
    // материал из ОБЩЕГО кэша (§R4): свой цвет рёбер — только через клон,
    // иначе цвет протечёт всем деталям того же материала
    if (hex && !m.userData.ownMat) {
      m.material = isArr ? m.material.map(mm => mm.clone()) : m.material.clone();
      m.userData.ownMat = true;
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (isArr) {
      for (const mm of mats) {
        if (mm.color) { if (mm.userData._baseColor === undefined) mm.userData._baseColor = mm.color.getHex(); mm.color.set(hex || mm.userData._baseColor); }
      }
    } else {
      m.material.color.set(hex || m.userData.baseColor);
    }
  }
}

// рёбра элемента в его цвете из таблицы структуры (по умолчанию чёрный).
// Перестраиваются по правилам ТЕКУЩЕГО режима отображения (см. viewmodes.js):
// в «Гранях» — цвет ребра детали, в рентгене — сплошные видимые + пунктир
// скрытых, у выделенного — свой цвет.
function refreshEdgesFor(n) {
  if (!n || !n.uid) return;
  const o = objByUid.get(String(n.uid));
  if (!o) return;
  const ms = [];
  if (o.isMesh) ms.push(o); else o.traverse(d => { if (d.isMesh) ms.push(d); });
  for (const m of ms) refreshMeshEdges(m, viewMode);
}

function ensureOrtho() {
  if (!st.orthoCam) {
    const a = innerWidth / innerHeight;
    st.orthoCam = new THREE.OrthographicCamera(-orthoHalf * a, orthoHalf * a, orthoHalf, -orthoHalf, 1, 400000);
    st.orthoCam.position.copy(st.activeCam.position);
    st.orthoCam.up.copy(st.activeCam.up);
  }
  return st.orthoCam;
}

function dashedPolyline(pts, dash, gap) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = a.distanceTo(b);
    if (!(len > 1e-6)) continue;
    let t = 0;
    while (t < len) {
      const t2 = Math.min(t + dash, len);
      out.push(a.clone().lerp(b, t / len), a.clone().lerp(b, t2 / len));
      t = t2 + gap;
    }
  }
  return out;
}

// Рёбра меша строит src/viewstate.js → refreshMeshEdges (единый применятель,
// §render3d-plan R1); политики режимов — src/viewmodes.js → edgePlan.

/**
 * Применить режим отображения.
 *
 * Вся логика «как выглядит объект» — в src/viewstate.js (единый применятель,
 * §render3d-plan R1): общие материалы выделения сбрасываются под MODE_STYLE,
 * состояние применяется одним проходом, покрытие рентгена живёт в пер-мешевых
 * клонах. У каждого режима СВОЙ стиль выделения, поэтому «рентген → каркас»
 * не оставляет выделение в стиле рентгена.
 */
function applyViewMode() {
  if (!st.modelGroup) return;
  clearHoverObject();
  resetSelectionMaterials();
  applySceneState(st.modelGroup, { mode: viewMode, refreshEdges: true });
  xrayFacets.invalidate();
  syncSketchGhost();
  markRenderDirty();
}

/** Вернуть панели «призрачные» свойства после смены режима/пересборки. */
function syncSketchGhost() {
  const gh = sketchGhostState;
  if (!gh) return;
  for (const rec of gh.items) {
    const { o, ghost } = rec;
    if (!o || !ghost) continue;
    if (o.material !== ghost) o.material = ghost;
    const mats = Array.isArray(ghost) ? ghost : [ghost];
    for (const m of mats) {
      if (!m) continue;
      m.transparent = true;
      m.opacity = o.isMesh ? 0.04 : 0.12;
      m.depthWrite = false;
      if (m.emissive) m.emissive.setRGB(0, 0, 0);
      if (m.emissiveIntensity != null) m.emissiveIntensity = 0;
      m.needsUpdate = true;
    }
  }
}

// виды: плавно (flyTo ~220 мс, отключается prefers-reduced-motion)
const setViewSmart = (name) => setViewAnimated(st.activeCam, controls, name);

// ── РЕАЛИСТИЧНЫЙ СВЕТ (§render3d-plan R3): environment + ACES tone mapping ──
// По умолчанию выключен (плоский свет, как в Базисе); состояние помним.
let envOn = false;
try { envOn = localStorage.getItem('bv.env') === '1'; } catch (e) {}
let pmrem = null;
function applyRenderEnv() {
  renderer.toneMapping = envOn ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  if (envOn) {
    if (!scene.environment) {
      // PMREMGenerator из 'three' — WebGL-версия (GLSL); на WebGPU нужен свой
      // (NodeMaterial), иначе генератор падает.
      const PM = (renderer.isWebGPURenderer && threeWebgpuModule && threeWebgpuModule.PMREMGenerator) || THREE.PMREMGenerator;
      pmrem = pmrem || new PM(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    }
  } else {
    scene.environment = null;
  }
  // смена окружения/тонмаппинга требует пересборки программ материалов
  if (st.modelGroup) st.modelGroup.traverse(o => {
    if (!o.material) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) m.needsUpdate = true;
  });
  const b = document.getElementById('envbtn');
  if (b) b.classList.toggle('on', envOn);
}
document.getElementById('envbtn').addEventListener('click', () => {
  envOn = !envOn;
  try { localStorage.setItem('bv.env', envOn ? '1' : '0'); } catch (e) {}
  applyRenderEnv();
  setStats(envOn ? 'реалистичный свет: вкл' : 'плоский свет (как в Базисе)');
});
applyRenderEnv();

// ── БЫСТРЫЙ РЕНДЕР (§render3d-plan R4): pixelRatio 1, рёбра off, hover off ──
// Для тяжёлых моделей: честная деградация качества ради интерактивности.
// Полное слияние панелей в один меш ломает контракт objByUid/выделения —
// не делаем (кандидат на GPU-id picking в R5).
let fastOn = false;
try { fastOn = localStorage.getItem('bv.fast') === '1'; } catch (e) {}
function applyFast() {
  renderer.setPixelRatio(fastOn ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  setFastEdges(fastOn);
  const b = document.getElementById('fastbtn');
  if (b) b.classList.toggle('on', fastOn);
  applyViewMode(); // переставляет рёбра по флагу и метит dirty
}
document.getElementById('fastbtn').addEventListener('click', () => {
  fastOn = !fastOn;
  try { localStorage.setItem('bv.fast', fastOn ? '1' : '0'); } catch (e) {}
  applyFast();
  setStats(fastOn ? 'быстрый рендер: вкл (pixelRatio 1, без рёбер и наведения)' : 'быстрый рендер: выкл');
});
applyFast();

document.querySelectorAll('#vbar [data-view]').forEach(b => {
  b.title = VIEW_TITLES[b.dataset.view] || b.dataset.view;
  b.addEventListener('click', () => setViewSmart(b.dataset.view));
});
document.querySelectorAll('#vbar [data-mode]').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#vbar [data-mode]').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    viewMode = b.dataset.mode;
    applyViewMode();
  });
});
document.getElementById('proj').addEventListener('click', e => {
  const btn = e.currentTarget;
  if (st.activeCam === camera) {
    ensureOrtho();
    st.activeCam = st.orthoCam;
    controls.object = st.orthoCam;
    btn.classList.add('on');
    btn.title = 'Ортогональная (вкл) — клик: перспектива';
  } else {
    st.activeCam = camera;
    controls.object = camera;
    btn.classList.remove('on');
    btn.title = 'Перспектива/Ортогональная';
  }
  controls.update();
  viewGizmo.setCamera(st.activeCam);
});

function showVMenu(x, y) {
  let m = document.getElementById('vmenu');
  if (m) m.remove();
  m = document.createElement('div');
  m.id = 'vmenu';
  m.style.left = x + 'px';
  m.style.top = y + 'px';
  Object.keys(VIEW_TITLES).forEach(k => {
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.textContent = VIEW_TITLES[k];
    d.addEventListener('click', ev => { ev.stopPropagation(); m.remove(); setViewSmart(k); });
    m.appendChild(d);
  });
  document.body.appendChild(m);
  const hide = () => { m.remove(); document.removeEventListener('click', hide); };
  setTimeout(() => document.addEventListener('click', hide), 0);
}

const viewGizmo = createViewportGizmo(st.activeCam, renderer, controls, {
  container: document.getElementById('vcube'),
});

// ---------- навигация: одна кнопка zoom-fit (выделенное, иначе всё), проекция не меняется ----------
{
  document.getElementById('navZoom').innerHTML = icon('fit');
  const zoomBox = box => {
    if (!box || box.isEmpty() || !st.modelGroup) return;
    const c = box.getCenter(new THREE.Vector3());
    const size = Math.max(box.getSize(new THREE.Vector3()).length(), 1);
    const dir = st.activeCam.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0.7, 0.55, 0.7);
    dir.normalize();
    controls.target.copy(c);
    if (st.activeCam.isOrthographicCamera) {
      orthoHalf = size * 0.62;
      const a = innerWidth / innerHeight;
      st.activeCam.left = -orthoHalf * a; st.activeCam.right = orthoHalf * a;
      st.activeCam.top = orthoHalf; st.activeCam.bottom = -orthoHalf;
      st.activeCam.updateProjectionMatrix();
      st.activeCam.position.copy(c).addScaledVector(dir, size * 3);
    } else {
      st.activeCam.position.copy(c).addScaledVector(dir, size * 1.25);
    }
    controls.update();
  };
  document.getElementById('navZoom').addEventListener('click', () => {
    const picked = window.__picked || [];
    if (picked.length) {
      const box = new THREE.Box3();
      for (const m of picked) box.expandByObject(m);
      zoomBox(box);
    } else if (st.modelGroup) {
      zoomBox(new THREE.Box3().setFromObject(st.modelGroup));
    }
  });
}

// Ключ карты — ВСЕГДА строка: в .model.xml uid — строка, а в .b3d — ЧИСЛО.
// Раньше карта клалась «как есть», а часть кода искала по String(uid) ⇒ в .b3d-заказах
// не находился объект панели: не работала подсветка пазов/отверстий из панели свойств,
// правка свойств обработки и обводка рёбер.
const uk = uid => String(uid);
let opOverlay = null; // временный маркер подсвеченной обработки (Task 3)
let selOp = null; // {kind, i} — активная строка (primary, overlay); восстанавливается после showInfo
let selOps = []; // мультивыбор строк (Ctrl/Shift), все {kind,i}
let infoNode = null; // узел, показанный в #info (silent-выбор строки без перерендера)
const treeEl = document.getElementById('tree');
const hist = createHistory(document.getElementById('hist'));
// хром вокруг канваса: тулбар у края смещает колонки, куб видов уезжает от правой колонки
function updateChrome() {
  // колонки смещаются за полосами тулбаров — по РЕАЛЬНОЙ геометрии полос:
  // счётчик полос давал неверный отступ, и полоса накрывала заголовки панелей
  // (панель нельзя было ни свернуть, ни закрыть).
  const L = chromeInsets();
  const dockL = document.getElementById('dockL');
  const dockR = document.getElementById('dockR');
  // низ: статусбар (26) + полоса вкладок проектов — по реальной высоте
  const dockB = 26 + (document.getElementById('projtabs')?.offsetHeight || 0) + L.bottom;
  if (dockL) {
    dockL.style.left = L.left + 'px';
    dockL.style.top = L.top + 'px';
    dockL.style.bottom = dockB + 'px';
  }
  if (dockR) {
    dockR.style.right = L.right + 'px';
    dockR.style.top = L.top + 'px';
    dockR.style.bottom = dockB + 'px';
  }
  const vc = document.getElementById('vcube');
  if (vc) {
    const pin = panelInsets();
    vc.style.right = (14 + pin.right + L.right) + 'px';
    viewGizmo.domUpdate();
  }
  const ns = document.getElementById('navstack');
  if (ns && vc) ns.style.right = vc.style.right;
}
onLayout(updateChrome);
addEventListener('bv-layout', updateChrome);
addEventListener('resize', updateChrome);   // окно сузили — колонки пересчитываем

// Состояние вкладок проектов (объявлено ДО mountHistoryActions: его sync
// зовёт scheduleTabSave/renderProjTabs ещё при инициализации модуля).
let projTabs = [];                 // {id, title, file, empty} — без payload'ов!
let activeTabId = null;
let suppressTabCreate = false;     // восстановление/активация не плодит вкладки
let tabSaveTimer = null;

// Кнопки на заголовке «Истории»: шаг назад/вперёд и очистка. Это не команды
// модели, поэтому они живут в шапке панели, а не в её прокручиваемом теле.
function mountHistoryActions() {
  const actions = [];
  const add = (name, title, can, run) => {
    const b = document.createElement('button');
    b.innerHTML = icon(name, { size: 13 });
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', e => { e.stopPropagation(); if (!b.disabled) run(); });
    if (addPanelAction('hist', b)) actions.push({ b, can });
  };
  add('undo', 'Назад по истории · Ctrl+Z', () => hist.idx > 0, () => hist.undo());
  add('redo', 'Вперёд по истории · Ctrl+Shift+Z', () => hist.idx < hist.length - 1, () => hist.redo());
  add('trash', 'Очистить историю', () => hist.length > 1, () => hist.clear('Текущее состояние'));
  const sync = () => {
    for (const { b, can } of actions) b.disabled = !can();
    scheduleTabSave();       // автосейв сессии (дебаунс в scheduleTabSave)
    renderProjTabs();        // точка ● у активного проекта (hist.isDirty)
  };
  hist.onChange(sync);
  sync();
}

// стыкуемые панели: структура слева, свойства+история справа (как в БАЗИС)
mountPanels([
  { id: 'tree', title: 'Структура модели', el: treeEl },
  { id: 'info', title: 'Свойства', el: document.getElementById('info') },
  { id: 'hist', title: 'История', el: document.getElementById('hist') },
  { id: 'agent', title: 'Агент', el: document.getElementById('agent') }
]);
mountProductionPanel();
mountHistoryActions();

/**
 * Кнопка «Расставить позиции» в шапке «Структуры» + диалог параметров
 * (по БАЗИС: стартовый номер, шаг, промежуток между группами, порядок групп,
 * одинаковые детали — один номер). Проверка ошибок — там же (§positions.js).
 */
function mountPosButton() {
  const b = document.createElement('button');
  b.innerHTML = icon('positions', { size: 13 });
  b.title = 'Расставить позиции… (проверить / расставить заново / только новые)';
  b.setAttribute('aria-label', b.title);
  b.addEventListener('click', (e) => { e.stopPropagation(); openArrangePositions(); });
  addPanelAction('tree', b);
}
mountPosButton();

function openArrangePositions() {
  const model = st.currentModel;
  if (!model || !model.root) { setStats('модель не загружена'); return; }
  const box = document.createElement('div');
  box.className = 'bv-gumball-input';
  box.style.cssText = 'position:fixed;z-index:400;left:50%;top:80px;transform:translateX(-50%);'
    + 'background:var(--bv-bg-raised);border:1px solid var(--bv-accent);border-radius:var(--bv-r-sm);padding:10px 14px;'
    + 'font:var(--bv-fs) var(--bv-font-ui);color:var(--bv-ink);box-shadow:var(--bv-shadow-2);min-width:340px';
  const numField = (label, id, val) =>
    '<label style="display:flex;justify-content:space-between;gap:10px;margin:4px 0">' + label
    + '<input id="' + id + '" type="number" step="1" value="' + val + '" style="width:80px;background:var(--bv-bg-control);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-xs);color:var(--bv-ink);padding:2px 5px"/></label>';
  const chk = (id, label, on) =>
    '<label style="display:flex;gap:6px;margin:4px 0;cursor:pointer"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '/>' + label + '</label>';
  box.innerHTML =
    '<div style="font-weight:600;margin-bottom:6px">Расстановка позиций</div>'
    + numField('Стартовый номер', 'posStart', 1)
    + numField('Шаг', 'posStep', 1)
    + numField('Промежуток между группами', 'posGap', 0)
    + '<label style="display:flex;justify-content:space-between;gap:10px;margin:4px 0">Порядок групп'
    + '<select id="posOrder" style="background:var(--bv-bg-control);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-xs);color:var(--bv-ink)"><option value="panels">Панели → фурнитура</option><option value="fasteners">Фурнитура → панели</option></select></label>'
    + chk('posPanels', 'Панели', true)
    + chk('posFast', 'Фурнитура', true)
    + chk('posSame', 'Одинаковые детали — один номер', true)
    + chk('posNew', 'Только новые (без позиции)', false)
    + chk('posSel', 'Только выделенные', false)
    + '<label style="display:flex;justify-content:space-between;gap:10px;margin:4px 0">Режим'
    + '<select id="posMode" style="background:var(--bv-bg-control);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-xs);color:var(--bv-ink)"><option value="fix">Исправлять только конфликты</option><option value="full">Расставить заново</option></select></label>'
    + chk('posHier', 'Иерархическая расстановка (сборки)', false)
    + '<div id="posResult" style="white-space:pre-wrap;max-height:180px;overflow:auto;margin:8px 0;color:var(--bv-ink-2);font-size:12px"></div>'
    + '<div style="display:flex;gap:8px;justify-content:flex-end">'
    + '<button id="posCheck" type="button">Проверить</button>'
    + '<button id="posSelConf" type="button">Выделить конфликтующие</button>'
    + '<button id="posApply" type="button">Расставить</button>'
    + '<button id="posClose" type="button">Закрыть</button></div>';
  document.body.appendChild(box);
  const $ = (id) => box.querySelector(id);
  const opts = () => ({
    start: Number($('#posStart').value) || 1,
    step: Number($('#posStep').value) || 1,
    gap: Number($('#posGap').value) || 0,
    order: $('#posOrder').value,
    panels: $('#posPanels').checked,
    fasteners: $('#posFast').checked,
    groupSame: $('#posSame').checked,
    onlyNew: $('#posNew').checked,
    onlyUids: $('#posSel').checked ? new Set(getSelected().map(String)) : null,
  });
  const report = () => {
    const c = checkPositions(model);
    const lines = [];
    lines.push('Панелей: ' + c.total + ', без позиции: ' + c.missing.length);
    for (const d of c.dup.slice(0, 10)) lines.push('Одинаковая позиция ' + d.num + ' у разных деталей (' + d.uids.length + ' шт.)');
    for (const s of c.same.slice(0, 10)) lines.push('Одинаковая деталь с разными позициями: ' + s.nums.join(', '));
    if (c.dup.length > 10) lines.push('…и ещё ' + (c.dup.length - 10) + ' дублей');
    if (c.same.length > 10) lines.push('…и ещё ' + (c.same.length - 10) + ' групп');
    if (!c.missing.length && !c.dup.length && !c.same.length) lines.push('Ошибок расстановки нет.');
    return { c, text: lines.join('\n') };
  };
  $('#posCheck').addEventListener('click', () => {
    const r = report();
    $('#posResult').textContent = r.text;
    setStats('проверка позиций: без позиции ' + r.c.missing.length + ', дублей ' + r.c.dup.length + ', расхождений ' + r.c.same.length);
  });
  $('#posSelConf').addEventListener('click', () => {
    const uids = selectConflictUids(checkPositions(model));
    if (!uids.length) { $('#posResult').textContent = 'Конфликтов позиций нет.'; return; }
    selectByUids(uids);
    setStats('конфликтующие позиции: выделено ' + uids.length + ' деталей');
  });
  $('#posApply').addEventListener('click', () => {
    const o = opts();
    if (!o.panels && !o.fasteners) { $('#posResult').textContent = 'Не выбрана ни одна группа объектов.'; return; }
    if (o.onlyUids && !o.onlyUids.size) { $('#posResult').textContent = 'Нет выделения для режима «только выделенные».'; return; }
    let assign, desig = null;
    const mode = $('#posMode').value;
    if (mode === 'fix' && !$('#posHier').checked) {
      assign = fixPositionConflicts(model, o);
    } else if ($('#posHier').checked) {
      ({ assign, desig } = arrangeHierarchical(model, o));
    } else {
      assign = arrangePositions(model, o);
    }
    if (!assign.size) { $('#posResult').textContent = 'Расставлять нечего (конфликтов и новых объектов нет).'; return; }
    const before = new Map(), beforeDesig = new Map();
    for (const uid of assign.keys()) {
      const n = findNode(uid);
      if (n) { before.set(uid, n.artPos || ''); beforeDesig.set(uid, n.desig || ''); }
    }
    const apply = () => {
      for (const [uid, v] of assign) {
        const n = findNode(uid);
        if (!n) continue;
        n.artPos = v;
        if (desig && desig.has(uid)) n.desig = desig.get(uid);
        refreshRow(treeEl, n);
      }
      if (infoNode && assign.has(String(infoNode.uid))) showInfo(infoNode);
    };
    const revert = () => {
      for (const [uid, v] of before) {
        const n = findNode(uid);
        if (!n) continue;
        n.artPos = v;
        if (desig) n.desig = beforeDesig.get(uid) || '';
        refreshRow(treeEl, n);
      }
      if (infoNode && before.has(String(infoNode.uid))) showInfo(infoNode);
    };
    histOp('Расставить позиции (' + assign.size + ' объектов)', apply, revert);
    const r = report();
    $('#posResult').textContent = 'Изменено объектов: ' + assign.size + '\n' + r.text;
    setStats('позиции расставлены: изменено ' + assign.size + ' объектов');
  });
  $('#posClose').addEventListener('click', () => box.remove());
}
mountAgentPanel(document.getElementById('agent'), { model: () => st.currentModel });
mountViewsToolbar();
mountFileToolbar();
mountEditToolbar();
mountToolbarsDone();

// ── Скрипты Базиса (Ф0): движок + панель «Скрипты» ─────────────────────────
// Движок синхронный, realm — скрытый iframe (своя глобальная область, см.
// src/scripts/realm.js). Файлы добавляются в панель; виртуальная ФС живёт в
// памяти, записи скрипта видны как файлы вьювера (rt.vfs). Доступ из консоли
// и из автотестов — window.__viewer.scripts.
// Состояние модели движок тянет **провайдером** в момент запуска скрипта, а не
// толчками из мест правки: выделение меняется и мимо нашего кода (клик по сцене,
// «выбрать всё», откат истории), а `selectByUids` зовёт `showInfo()` РАНЬШЕ
// `treeHighlight()` — любой толчок отсюда читал бы ПРЕЖНЕЕ выделение.
// Идентификация записи истории последнего прогона (для update по sessionId).
let scriptHistIdx = -1;
let scriptHistSession = null;
const scriptsRt = createScriptRuntime({
  document,
  // флажок «кэш папки скриптов» (settings) — включается/выключается на лету
  folderCache: () => scriptsSettings.get().cacheFolder !== false,
  getModelState: () => ({
    root: st.currentModel && st.currentModel.root,
    file: st.currentModel && st.currentModel.file,
    // Флаг asmUnit корня (model.rootAsmUnit из header'а .b3d) — внутрь
    // article как _rootAsmUnit: setModel копирует article целиком, другие
    // ключи состояния отбрасывает (stateArticleOf, src/scripts/runtime.js).
    article: stateArticleOf(st.currentModel),
    selected: getSelected(),
  }),
  // Ф7: скрипт может загрузить модель из файла (`modelIOOperations.
  // LoadModelFromFile`) — сцена вьювера подменяется целиком, как в Базисе.
  // Третий аргумент — байты исходного .b3d: он становится шаблоном сохранения
  // (st.b3dBuf), иначе «Сохранить»/SaveModelToFile патчат чужой шаблон или
  // уходят в seed-схему (деградация сохранения).
  loadModel: (model, name, b3dBytes) => loadModel(model, name, b3dBytes),
  // При выборе ребра движок откатывает дерево к снимку перед повторным
  // запуском. Синхронизируем модель и пересобираем сцену вьювера.
  onModelRestored: (root) => {
    syncSceneModel(root);
    refreshSelPanel();
  },
  // Скрипт создал объекты (панели, крепёж) — они уже в дереве модели,
  // значит сцену надо обновить точечно: панель, построенная скриптом, видна сразу.
  onModelChanged: (root) => {
    syncSceneModel(root);
    refreshSelPanel();   // списки фильтра выделения — по живой структуре
  },
  // Завершённый прогон скрипта — одна запись истории (до/после дерева).
  // `update` приходит, когда форма скрипта достроила объекты после run().
  // Обновление — по ИДЕНТИФИКАТОРУ сессии (sessionId от движка): поиск
  // «последней script-записи» устаревал, если между прогонами были правки.
  onScriptHistory: ({ name, before, after, update, sessionId }) => {
    const apply = () => restoreHistoryRoot(after);
    if (update && Number.isFinite(Number(sessionId)) && Number(sessionId) === scriptHistSession
      && scriptHistIdx > 0 && hist.update(scriptHistIdx, apply)) return;
    hist.record('Скрипт: ' + name, apply, () => restoreHistoryRoot(before), {
      kind: 'script',
      journalName: 'Выполнение скрипта: ' + name,
      rw: 8,
      prop: false,
      user: 'webviewer',
      author: 'webviewer',
    });
    scriptHistIdx = hist.length - 1;
    scriptHistSession = Number.isFinite(Number(sessionId)) ? Number(sessionId) : null;
  },
  historyJournal: () => hist.journal(),
  modelTemplate: () => st.b3dBuf,
});
// Панель свойств операции (`Action.Properties`): пока скрипт держит операцию
// открытой (`Action.Continue`), «Свойства» показывают его дерево вместо
// свойств объекта. Выделение в это время только запоминается — выбор
// восстановится после Finish/Cancel.
let propertyPanel = null;
scriptsRt.onProperties((state) => {
  const el = document.getElementById('info');
  if (!el || !propertyPanel) return;
  if (state.open) { propertyPanel.render(el, state); return; }
  setActionMarker(null);
  if (!propertyPanel.isOpen) return;
  propertyPanel.close();
  showInfo(infoNode);
});
propertyPanel = createPropertyPanel({
  document,
  onPickMaterial: (item) => openMaterialPicker({ type: '2', title: 'Выбор материала', initial: item.Value }),
  onPickButt: (item) => openMaterialPicker({ type: '3', title: 'Выбор кромки', initial: item.Value }),
  onPickFurniture: (item) => pickFurniture(item.Value && (item.Value.Key || item.Value.key) ? { key: item.Value.Key || item.Value.key }
    : (item.Value && (item.Value.Name || item.Value.name) ? { name: item.Value.Name || item.Value.name } : {}))
    .then((f) => (f ? { Name: f.fastenerName || '', Key: f.fastenerKey || null, fastenerId: f.fastenerId, groupName: f.groupName, schemeName: f.schemeName, schemeKey: f.schemeKey || null, info: f.info || null, params: f.params, length: f.length } : null)),
  onCancel: () => scriptsRt.cancelAction(),
  onFinish: () => scriptsRt.finishAction(),
  onError: (e, item) => setStats('свойство «' + ((item && item.Name) || '?') + '»: ' + ((e && e.message) || e)),
});
// Действие в шапке «Свойств»: завершить операцию, не ища кнопку в дереве.
const propCloseBtn = document.createElement('button');
propCloseBtn.id = 'infoPropClose';
propCloseBtn.innerHTML = icon('close', { size: 12 });
propCloseBtn.title = 'Завершить операцию скрипта';
propCloseBtn.style.display = 'none';
propCloseBtn.addEventListener('click', () => scriptsRt.finishAction());
addPanelAction('info', propCloseBtn);
scriptsRt.onProperties((state) => {
  propCloseBtn.style.display = state.open ? '' : 'none';
});
// Проекция камеры для скриптов (`SetCamera(p3dFront)`) — вид меняет вьювер.
scriptsRt.camera.setProvider((name) => setView(st.activeCam, controls, name));
// Настройки панелей скриптов (localStorage) — переживают перезагрузку страницы:
// выбранная папка скриптов, избранное (быстрый запуск), параметры доступа.
const scriptsSettings = createScriptSettings({ storage: (() => { try { return localStorage; } catch (e) { return null; } })() });
const scriptsDirectoryStore = createDirectoryStore(window.indexedDB);
// Панель скриптов создаётся ниже; быстрый запуск обращается к ней только
// по клику, но первый render уже спрашивает isRunning — поэтому объявляем
// переменную заранее, иначе TDZ при создании панели.
let scriptsPanel = null;
// Панель быстрого запуска: избранные скрипты (значок, имя, порядок, запуск).
const scriptsFavorites = createFavoritesPanel({
  document,
  settings: scriptsSettings,
  onRun: (path) => { if (scriptsPanel) scriptsPanel.runScript(path); },
  onStop: (path) => { if (scriptsPanel) scriptsPanel.stopScript(path); },
  isRunning: (path) => !!(scriptsPanel && scriptsPanel.isRunning(path)),
  // Быстрый запуск: кнопка неактивна, пока скрипт не загружен (папка не смонтирована)
  isAvailable: (path) => !!(scriptsPanel && scriptsPanel.isLoaded && scriptsPanel.isLoaded(path)),
});
scriptsPanel = mountScriptPanel({
  runtime: scriptsRt,
  document,
  settings: scriptsSettings,
  directoryStore: scriptsDirectoryStore,
  onFavorites: () => setPanelVisible('scripts-fav', true),
  onStateChange: () => { try { scriptsFavorites.refresh(); } catch (e) { /* панель ещё не создана */ } },
});
// Диагностика и автотесты: панель скриптов нужна ДО загрузки модели
// (window.__viewer теперь тоже живёт от старта — см. buildViewerApi в конце файла).
window.__scripts = { panel: scriptsPanel, runtime: scriptsRt };
// Интерактивный GetEdge: скрипт приостанавливается, затем пользователь выбирает
// подсвеченное ребро кликом по холсту. Проекция и подсветка принадлежат вьюверу;
// чистую геометрию выбора держим в src/edgepick.js.
let edgePickLine = null;
let edgePickControlsEnabled = null;
const edgePickMaterial = new THREE.LineBasicMaterial({ color: 0x42d7ff, linewidth: 2, depthTest: false, depthWrite: false });
const edgePicker = createEdgePickController({
  runtime: scriptsRt,
  project: (p) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const v = new THREE.Vector3(p.x, p.y, p.z).project(st.activeCam);
    if (v.z < -1 || v.z > 1) return null;
    return { x: rect.left + (v.x + 1) * rect.width / 2, y: rect.top + (1 - v.y) * rect.height / 2 };
  },
  onChange: (state) => {
    if (edgePickLine) {
      scene.remove(edgePickLine);
      edgePickLine.geometry.dispose();
      edgePickLine = null;
    }
    if (state && state.hover && state.hover.candidate) {
      const points = state.hover.candidate.poly.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      edgePickLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), edgePickMaterial);
      edgePickLine.renderOrder = 10000;
      scene.add(edgePickLine);
    }
    if (state && !edgePickLine && state.candidates.length) {
      // Подсветить набор допустимых рёбер тонкими линиями до наведения.
      const positions = [];
      for (const c of state.candidates) for (let i = 0; i + 1 < c.poly.length; i++) {
        positions.push(new THREE.Vector3(c.poly[i].x, c.poly[i].y, c.poly[i].z), new THREE.Vector3(c.poly[i + 1].x, c.poly[i + 1].y, c.poly[i + 1].z));
      }
      if (positions.length) {
        edgePickLine = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(positions), edgePickMaterial);
        edgePickLine.renderOrder = 10000;
        scene.add(edgePickLine);
      }
    }
    if (state) {
      if (edgePickControlsEnabled === null) edgePickControlsEnabled = controls.enabled;
      controls.enabled = false;
    } else if (edgePickControlsEnabled !== null) {
      controls.enabled = edgePickControlsEnabled;
      edgePickControlsEnabled = null;
    }
  },
});
// Движок синхронный: провайдер лишь включает режим ожидания и возвращает null.
scriptsRt.setEdgeProvider((request) => { edgePicker.begin(request); return null; });
// Отмена из панели вызывает runtime напрямую; синхронизируем состояние пикера.
scriptsRt.onPick((state) => { if (!state && edgePicker.active()) edgePicker.clear(); });

// ── F1: интерактивная установка фурнитуры (фантом → грани панелей → монтаж) ──
const furnPlacer = createFurnPlacer({
  pick: (x, y) => pickPointAt(x, y),
  // нормаль грани — в ЛСК меша; в мир через накопленный кватернион узла
  worldNormal: (obj, n) => {
    const v = new THREE.Vector3(n.x, n.y, n.z).applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion()));
    return { x: v.x, y: v.y, z: v.z };
  },
  addToScene: (m) => scene.add(m),
  saveControls: (restore) => { controls.enabled = !!restore; },
  size: (info) => Math.max(8, bodyRadius(info) * 2),
  setStats,
  install: (picks, placement) => installPickedFurniture(picks, placement),
});
let furnInstall = null;   // выбор каталога, ждущий расстановки (info/params)
// Панель «Скрипты» — ПЛАВАЮЩАЯ (как «Структура»/«Свойства»/«История», но
// поверх холста): нужна рядом со сценой, в колонке ей не место. Система
// панелей рисует рамку/заголовок/крестик и умеет стыковать её перетаскиванием.
addPanel('scripts', 'Скрипты', scriptsPanel.el, 'right', { float: true });
// Панель быстрого запуска — обычная (не плавающая) панель правой колонки:
// выглядит как стандартная панель вьювера и не перекрывается с «Скриптами».
addPanel('scripts-fav', 'Быстрый запуск', scriptsFavorites.el, 'right', { float: false });
// Панель «Диагностика»: журнал ошибок/предупреждений открытого документа
// (тот же журнал, что отдаёт MCP get_diagnostics). Скрыта при ПЕРВОМ запуске
// (defaultHidden — один раз, пока нет записи в bv.layout.v1); дальше видимость
// — только решение пользователя (меню панелей ПКМ по тулбару), счётчик ошибок
// и так виден в строке состояния.
{
  const diagPanel = createDiagPanel();
  addPanel('diag', 'Диагностика', diagPanel.el, 'right', { float: true, defaultHidden: true });
}
// Панель «Выделение»: фильтр отбора узлов (материал/позиции/признаки/
// кромки/фурнитура) → selectByUids. Логика — src/selfilter.js.
let selPanel = null;
{
  selPanel = createSelPanel({
    getRoot: () => (st.currentModel && st.currentModel.root) || null,
    getPosByUid: () => {
      const m = new Map();
      try {
        for (const p of collectDrawing(st.currentModel).parts) for (const u of p.uids) m.set(String(u), p.pos);
      } catch (e) { /* модель не собрана — позиции недоступны */ }
      return m;
    },
    applySelect: (uids, add) => {
      const all = add ? [...new Set([...pickedNodes().map((n) => String(n.uid)), ...uids])] : uids;
      selectByUids(all);
    },
  });
  addPanel('selpanel', 'Выделение', selPanel.el, 'right', { float: false });
}

// Панель «Выделение» перечитывает списки фильтра по текущей модели. Зовётся
// после любых правок (история, скрипты, 2D-применение): очередь микрозадачи —
// одна пересборка на пачку синхронных изменений, а неизменные значения panel
// отсекает сам (см. selpanel.js).
let _selPanelQueued = false;
function refreshSelPanel() {
  if (_selPanelQueued) return;
  _selPanelQueued = true;
  const run = () => {
    _selPanelQueued = false;
    if (selPanel) selPanel.refresh();
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else setTimeout(run, 0);
}

hist.render();
updateChrome();
let userInteracting = false; // пауза фонового BREP пока крутят сцену
// любое действие пользователя (клик/колесо/клавиша) приоритетнее фоновой
// BREP-обработки: воркеры не должны душить вьювер в момент работы с моделью
let lastUiActionAt = -1e9;
const markUiAction = () => { lastUiActionAt = performance.now(); };
addEventListener('pointerdown', markUiAction, true);
addEventListener('wheel', markUiAction, { capture: true, passive: true });
addEventListener('keydown', markUiAction, true);
controls.addEventListener('start', () => { userInteracting = true; });
controls.addEventListener('end', () => { userInteracting = false; });
// потеря фокуса/уход вкладки в фон посреди жеста не должна оставлять паузу
// BREP навсегда (pointerup мог не дойти)
addEventListener('blur', () => { userInteracting = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) userInteracting = false; });

// обёртка правки в команду истории: treeApi операции → undo/redo.
// После apply/revert (включая undo/redo через панель «История») освежаем
// панель «Выделение»: материалы/толщины/кромки/фурнитура в модели могли измениться.
function histOp(name, apply, revert) {
  const wrap = (fn) => {
    if (typeof fn !== 'function') return fn;
    return function wrappedHistOp(...args) {
      const out = fn.apply(this, args);
      refreshSelPanel();   // синхронная часть mutate уже в модели
      if (out && typeof out.then === 'function') out.then(refreshSelPanel, refreshSelPanel);
      return out;
    };
  };
  hist.push(name, wrap(apply), wrap(revert));
}

/** Поставить дерево из снимка истории (запись скрипта/полный откат). */
function restoreHistoryRoot(root) {
  if (!st.currentModel || !root) return;
  highlight(null);
  syncSceneModel(structuredClone(root));
  showInfo(null);
  refreshSelPanel();
}

let _nodeIdxRoot = null;
let _nodeIdx = new Map();
let _parentIdx = new Map();

function invalidateNodeIndex() {
  _nodeIdxRoot = null;
}

function ensureNodeIndex(root) {
  if (!root) return;
  if (_nodeIdxRoot === root) return;
  _nodeIdx.clear();
  _parentIdx.clear();
  const stack = [[root, null]];
  while (stack.length) {
    const [n, p] = stack.pop();
    if (n && n.uid != null) {
      const k = String(n.uid);
      _nodeIdx.set(k, n);
      if (p) _parentIdx.set(k, p);
    }
    const ch = n && n.children;
    if (ch && ch.length) {
      for (let i = ch.length - 1; i >= 0; i--) stack.push([ch[i], n]);
    }
  }
  _nodeIdxRoot = root;
}

function findNode(uid) {
  if (uid == null) return null;
  const root = st.currentModel && st.currentModel.root;
  if (!root) return null;
  ensureNodeIndex(root);
  const k = String(uid);
  let n = _nodeIdx.get(k);
  if (!n) {
    // На случай мутации дерева в обход rerenderTree: однократно переиндексируем
    _nodeIdxRoot = null;
    ensureNodeIndex(root);
    n = _nodeIdx.get(k) || null;
  }
  return n;
}

function findParent(root, uid) {
  if (uid == null || !root) return null;   // без uid родителя нет — и это не 'undefined'-матч
  if (st.currentModel && root === st.currentModel.root) {
    ensureNodeIndex(root);
    const k = String(uid);
    let p = _parentIdx.get(k);
    if (!p && !_nodeIdx.has(k)) {
      _nodeIdxRoot = null;
      ensureNodeIndex(root);
      p = _parentIdx.get(k);
    }
    return p || null;
  }
  for (const c of root.children || []) {
    if (String(c.uid) === String(uid)) return root;
    const p = findParent(c, uid);
    if (p) return p;
  }
  return null;
}

function rerenderTree() {
  invalidateNodeIndex();
  const keep = expandedUids(treeEl);
  renderTree(st.currentModel.root, treeEl, treeApi, keep);
  refreshSelPanel();   // модель могли изменить мимо histOp (2D-правки, видимость и пр.)
}

const treeApi = {
  container: treeEl,
  findNode,
  onSelect: n => n.uid && selectByUids([n.uid]),
  onSelectMulti: uids => selectByUids(uids),
  onToggleVis: n => {
    // если узел среди нескольких выделенных — операция ко всему выделению (как в БАЗИС)
    const sel = getSelected().map(String);
    const hidden = isHidden(n.visible);
    if (sel.length > 1 && sel.includes(String(n.uid))) setVisOp(sel.map(findNode), hidden);
    else setVisOp([n], hidden);
  },
  onShowAll: () => setVisOp(allNodes(), true),
  onHideUnselected: () => {
    const sel = getSelected().map(findNode).filter(Boolean);
    if (!sel.length) return;
    const cover = selCover(sel);
    setVisOp(allNodes().filter(n => !cover.has(String(n.uid))), false);
  },
  onSelMode: deep => { selDeep = deep; },
  onFurnMode: on => {
    const sel = getSelected().filter(uid => {
      const n = findNode(uid);
      return n && n.type !== 'fastener';
    });
    if (sel.length) selectByUids(sel);
    else if (!on) selectByUids(getSelected());
  },
  onSetEdgeColor: (n, v) => {
    // цвет РЁБЕР элемента из таблицы структуры (в «Грани»/«Каркас»; лица — материал из БД)
    const before = n.edgeColor || '';
    if (before.toLowerCase() === String(v).toLowerCase()) return;
    histOp('Цвет рёбер: ' + (n.artPos || n.name || n.uid), () => {
      n.edgeColor = v;
      refreshEdgesFor(n);
      wireColorLive(n, v);
      refreshRow(treeEl, n);
    }, () => {
      n.edgeColor = before || null;
      refreshEdgesFor(n);
      wireColorLive(n, before || null);
      refreshRow(treeEl, n);
    });
  },
  onToggleFlag: (n, key) => {
    const attr = key === 'asm' ? 'asmUnit' : key;
    const before = n[attr];
    const off = before === 0 || before === '0' || before === false;
    const after = off ? 1 : 0;
    histOp('Флаг ' + key + ': ' + (n.artPos || n.name || n.uid), () => {
      n[attr] = after;
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    }, () => {
      n[attr] = before;
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    });
  },
  onRename: (n, v) => {
    const before = n.name;
    if ((before || '') === (v || '')) { refreshRow(treeEl, n); return; } // пустая правка — не история
    histOp('Переименовать: ' + (n.artPos || before || n.uid) + ' → ' + v, () => {
      n.name = v;
      const o = objByUid.get(uk(n.uid));
      if (o) o.name = (n.artPos || '') + ' ' + v;
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    }, () => {
      n.name = before;
      const o = objByUid.get(uk(n.uid));
      if (o) o.name = (n.artPos || '') + ' ' + before;
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    });
  },
  onSetPos: (n, v) => {
    const before = n.artPos;
    if ((before || '') === (v || '')) { refreshRow(treeEl, n); return; } // пустая правка — не история
    histOp('Позиция: ' + (n.name || n.uid) + ' → ' + v, () => {
      n.artPos = v;
      const o = objByUid.get(uk(n.uid));
      if (o) o.name = v + ' ' + (n.name || '');
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    }, () => {
      n.artPos = before;
      const o = objByUid.get(uk(n.uid));
      if (o) o.name = before + ' ' + (n.name || '');
      refreshRow(treeEl, n);
      if (pickedNodes().includes(n)) showInfo(n);
    });
  },
  onDelete: n => {
    const uids = new Set(getSelected().map(String));
    if (n && n.uid) uids.add(String(n.uid));
    if (!uids.size) return;
    // снапшот для undo: узел+родитель+индекс+сцена
    const removed = [];
    for (const uid of uids) {
      const target = findNode(uid);
      if (!target) continue;
      const parent = findParent(st.currentModel.root, uid);
      if (!parent) continue;
      const index = parent.children.indexOf(target);
      removed.push({ target, parent, index, obj: objByUid.get(uk(uid)) });
      parent.children = (parent.children || []).filter(c => String(c.uid) !== String(uid));
      const o = objByUid.get(uk(uid));
      if (o) {
        if (o.parent) o.parent.remove(o);
        const purge = x => { if (x.userData.node && x.userData.node.uid) { objByUid.delete(uk(x.userData.node.uid)); brepByUid.delete(uk(x.userData.node.uid)); brepDispose(x.userData.node.uid).catch(() => {}); } (x.children || []).forEach(purge); };
        purge(o);
      }
    }
    const apply = () => {
      for (const r of removed) {
        r.parent.children = (r.parent.children || []).filter(c => String(c.uid) !== String(r.target.uid));
        const o = objByUid.get(uk(r.target.uid)) || r.obj;
        if (o && o.parent) o.parent.remove(o);
        objByUid.delete(uk(r.target.uid));
        brepByUid.delete(uk(r.target.uid));
      }
      highlight(null); showInfo(null);
      treeHighlight(treeEl, null);
      refreshHiddenBox();
      // точечно: syncSceneModel убирает только удалённые поддеревы — полная
      // пересборка пересчитывала BREP всех панелей (секунды на больших моделях)
      syncSceneModel(st.currentModel.root);
      setStats();
    };
    const revert = () => {
      for (const r of removed) {
        if (r.index >= (r.parent.children || []).length) r.parent.children.push(r.target);
        else r.parent.children.splice(Math.min(r.index, r.parent.children.length), 0, r.target);
      }
      highlight(null); showInfo(null);
      treeHighlight(treeEl, null);
      refreshHiddenBox();
      // сцена достраивается по diff (свежие объекты, BREP — только у них):
      // прежний restore r.obj возвращал объект, чей wasm-BREP уже dispose
      syncSceneModel(st.currentModel.root);
      setStats();
    };
    histOp('Удалить: ' + removed.map(r => (r.target.artPos || '') + ' ' + (r.target.name || r.target.uid)).join(', '), apply, revert);
  },
  onMove: (n, dir) => {
    if (!n || !n.uid) return;
    const parent = findParent(st.currentModel.root, n.uid);
    if (!parent || !parent.children) return;
    const i = parent.children.findIndex(c => String(c.uid) === String(n.uid));
    const j = i + dir;
    if (i < 0 || j < 0 || j >= parent.children.length) return;
    const doSwap = () => {
      const tmp = parent.children[i];
      parent.children[i] = parent.children[j];
      parent.children[j] = tmp;
      const pObj = parent === st.currentModel.root ? st.modelGroup : objByUid.get(uk(parent.uid));
      if (pObj) {
        const order = new Map(parent.children.map((c, k) => [String(c.uid), k]));
        [...pObj.children].sort((a, b) => {
          const au = a.userData.node && a.userData.node.uid, bu = b.userData.node && b.userData.node.uid;
          const ai = au !== undefined ? (order.has(String(au)) ? order.get(String(au)) : 1e9) : 1e9;
          const bi = bu !== undefined ? (order.has(String(bu)) ? order.get(String(bu)) : 1e9) : 1e9;
          return ai - bi;
        }).forEach(ch => pObj.add(ch));
      }
      rerenderTree();
      treeHighlight(treeEl, n.uid);
    };
    histOp((dir < 0 ? 'Выше: ' : 'Ниже: ') + (n.artPos || n.name || n.uid), doSwap, doSwap);
  },
  // операции над структурой (панель «Структура модели»): создать/разрушить блок,
  // сортировка, извлечение из вложенности и вложение в другой узел.
  // ОБРАБОТКИ (features): подавление и удаление — как в solidcraft.
  onToggleFeature: (node, fid) => {
    if (!node || !node.panel || !fid) return;
    const cur = featuresOfNode(node).find(f => f.id === String(fid));
    if (!cur) { setStats('обработка не найдена'); return; }
    const to = !cur.suppressed;
    editNode(node, (to ? 'Подавить: ' : 'Восстановить: ') + cur.name, nn => { setSuppressed(nn, fid, to); });
    rerenderTree();
  },
  onDeleteFeature: (node, fid) => {
    if (!node || !node.panel || !fid) return;
    const f = featuresOfNode(node).find(x => x.id === String(fid));
    if (!f) { setStats('обработка не найдена'); return; }
    editNode(node, 'Удалить обработку: ' + f.name, nn => {
      const arr = f.source === 'cut' ? nn.panel.cuts : nn.panel.holes;
      const old = arr.slice();
      arr.splice(f.index, 1);
      // подавление привязано к индексу ⇒ переносим его на те же операции
      carrySuppressed(nn, f.source, old, arr);
    });
    rerenderTree();
  },
  // ВЫДЕЛЕНИЕ ОБРАБОТКИ из структуры: двусторонняя связь с таблицей операций
  // в панели «Свойства» и с подсветкой на канвасе. mode — Ctrl/Shift
  // мультивыделение строк (передаёт дерево).
  onSelectFeature: (node, fid, mode) => {
    if (!node || !fid) return;
    const f = featuresOfNode(node).find(x => x.id === String(fid));
    if (!f) { setStats('обработка не найдена'); return; }
    selectOpRow(node, f.source, f.index, mode);
  },
  // Дублировать отверстие-обработку из структуры (меню обработки): копия
  // рядом (+10 мм по X ЛСК панели), связь с фурнитурой у копии нет.
  onDuplicateFeature: (node, fid) => {
    if (!node || !node.panel || !fid) return;
    const f = featuresOfNode(node).find(x => x.id === String(fid));
    if (!f || f.source !== 'hole') return;
    editNode(node, 'Дублировать: ' + f.name, nn => {
      const src = (nn.panel.holes || [])[f.index];
      if (!src) return;
      const copy = JSON.parse(JSON.stringify(src));
      copy.x = round3((src.x || 0) + 10);
      delete copy.fast;
      nn.panel.holes.splice(f.index + 1, 0, copy);
    });
    setTimeout(() => {
      if (node.panel && (node.panel.holes || [])[f.index + 1]) selectOpRow(node, 'hole', f.index + 1);
    }, 0);
  },
  // РЕЖИМ ЧЕРТЕЖА: проекция сцены на плоскость детали (по текущему повороту камеры)
  onPartDrawing: node => openPartDrawing(node),
  // РЕДАКТИРОВАТЬ ЧЕРТЁЖ (2D): грань выбирается по камере (partVisibleFace),
  // 2D-редактор рисует в локальных XY панели в своей ортокамере — проекция 3D
  // на него не влияет, поэтому наследовать нечего.
  onEditSketch: node => editSketchFor(node),
  onTreeOp: (name, payload) => {
    const root = st.currentModel && st.currentModel.root;
    if (!root) return;
    const p = payload || {};
    const ops = [];
    let title = '';
    // ВЫРЕЗ → ПАЗ: тело-вырез (type='groove', класс 4006) вычитается из панели,
    // в которую он вписан (панель получает запись panel.cuts[]); сам вырез
    // убирается из дерева как израсходованный инструмент (undo возвращает оба).
    if (name === 'apply-cutout') {
      const cutout = p.node;
      if (!cutout || cutout.type !== 'groove' || !cutout.body) { setStats('применить вырез: не выбран вырез'); return; }
      const panel = findCutoutPanel(cutout, root);
      if (!panel) { setStats('применить вырез: панель под вырезом не найдена'); return; }
      const res = cutoutToCut(cutout, panel, root);
      if (!res.cut) { setStats('применить вырез: ' + (res.error || 'геометрия не преобразуется')); return; }
      const cut = res.cut;
      const parent = findParent(root, cutout.uid);
      if (!parent) { setStats('применить вырез: вырез не в дереве'); return; }
      const at = (parent.children || []).indexOf(cutout);
      const panelBefore = JSON.stringify(panel.panel);
      const label = 'Применить вырез: ' + (cut.name || cutout.name || 'вырез') + ' → ' + (panel.name || panel.uid);
      const apply = () => {
        panel.panel = JSON.parse(panelBefore);
        panel.panel.cuts = panel.panel.cuts || [];
        panel.panel.cuts.push(JSON.parse(JSON.stringify(cut)));
        if (parent.children) parent.children = parent.children.filter(c => c !== cutout);
        highlight(null); showInfo(null); treeHighlight(treeEl, null); refreshHiddenBox();
        syncSceneModel(root);
        selectByUids([String(panel.uid)]);
        setStats(label);
      };
      const revert = () => {
        panel.panel = JSON.parse(panelBefore);
        if (parent.children && at >= 0 && !parent.children.includes(cutout)) {
          parent.children.splice(Math.min(at, parent.children.length), 0, cutout);
        }
        highlight(null); showInfo(null); treeHighlight(treeEl, null); refreshHiddenBox();
        syncSceneModel(root);
        selectByUids([String(cutout.uid)]);
        setStats('Отмена: ' + label);
      };
      histOp(label, apply, revert);
      return;
    }
    if (name === 'create-block') {
      const op = createBlock(root, { name: p.name, nodes: p.nodes || [], parent: p.parent });
      if (!op) { setStats('создать блок не удалось'); return; }
      ops.push(op);
      title = 'Создать блок: ' + (p.name || '');
    } else if (name === 'explode-block') {
      const op = explodeBlock(root, p.node);
      if (!op) { setStats('разрушить блок не удалось'); return; }
      ops.push(op);
      title = 'Разрушить блок: ' + ((p.node && p.node.name) || (p.node && p.node.uid));
    } else if (name === 'explode-group') {
      // СЛОЙ/СБОРКА: «разгруппировать» — поднять содержимое к родителю контейнера.
      const op = explodeBlock(root, p.node);
      if (!op) { setStats('разгруппировать не удалось'); return; }
      ops.push(op);
      title = 'Разгруппировать: ' + ((p.node && p.node.name) || (p.node && p.node.uid));
    } else if (name === 'sort') {
      const op = sortChildren(p.parent || root, p.mode, { desc: !!p.desc, root });
      if (!op) { setStats('сортировка не выполнена'); return; }
      ops.push(op);
      title = 'Сортировка: ' + ((p.parent && p.parent.name) || 'корень модели');
    } else if (name === 'unparent') {
      for (const n of p.nodes || []) {
        const op = unparentNode(n, root);
        if (op) ops.push(op);
      }
      title = 'Извлечь из вложенности: ' + (p.nodes || []).length;
    } else if (name === 'reparent') {
      for (const n of p.nodes || []) {
        const op = reparentNode(n, p.parent, { root });
        if (op) ops.push(op);
      }
      title = 'Вложить в: ' + ((p.parent && p.parent.name) || (p.parent && p.parent.uid));
    } else if (name === 'move') {
      // ПЕРЕТАСКИВАНИЕ ЭЛЕМЕНТА СТРУКТУРЫ: изменить порядок или перенести в
      // другой узел (например — деталь из одного блока в другой).
      const node = p.node, target = p.target;
      if (!node || !target || node === target) { setStats('перенос: нет элемента или приёмника'); return; }
      let parent = target, index = null;
      if (p.mode === 'before' || p.mode === 'after') {
        parent = findParent(root, target.uid);
        if (!parent) { setStats('перенос: у приёмника нет родителя'); return; }
        index = parent.children.findIndex(x => String(x.uid) === String(target.uid));
        if (index < 0) { setStats('перенос: приёмник не найден среди детей'); return; }
        if (p.mode === 'after') index++;
      }
      const op = moveNode(root, node, parent, index);
      if (!op) { setStats('перенос невозможен: цикл или тот же родитель'); return; }
      ops.push(op);
      title = 'Перенести: ' + (node.name || node.artPos || node.uid)
        + ' → ' + (parent.name || parent.artPos || 'корень');
    } else if (name === 'move-feature') {
      // ПЕРЕТАСКИВАНИЕ ОБРАБОТКИ в другой узел: операция меняет владельца,
      // координаты остаются локальными (как в API Базиса: операция принадлежит
      // панели и задаётся в её системе координат).
      const op = moveFeatureOp(p.node, p.fid, p.target);
      if (!op) { setStats('перенос обработки невозможен'); return; }
      ops.push(op);
      title = 'Перенести обработку: ' + (op.name || p.fid);
    } else {
      setStats('операция недоступна');
      return;
    }
    if (!ops.length) { setStats('операция не выполнена'); return; }
    // Структурные операции меняют только ветки дерева — пересобираем сцену
    // точечно, не считая BREP всех панелей.
    const apply = () => { ops.forEach(o => o.apply()); syncSceneModel(st.currentModel.root); };
    const revert = () => { ops.slice().reverse().forEach(o => o.revert()); syncSceneModel(st.currentModel.root); };
    histOp(title, apply, revert);
    if (name === 'create-block' && ops[0].node) {
      const nb = ops[0].node;
      selectByUids([uk(nb.uid)]);
    }
    setStats(title);
  }
};

/**
 * ПЕРЕНОС ОБРАБОТКИ (паза/отверстия) в другой узел структуры.
 *
 * Операция меняет ВЛАДЕЛЬЦА: массив операций источника теряет элемент, массив
 * получателя его получает. Координаты остаются ЛОКАЛЬНЫМИ получателя (как в
 * API Базиса: операция принадлежит панели и задаётся в её системе координат).
 * Состояние подавления переносится на ту же операцию (индексы сдвигаются).
 *
 * @returns {null|{apply, revert, name}}
 */
function moveFeatureOp(src, fid, dst) {
  if (!src || !dst || src === dst) return null;
  if (!src.panel || !dst.panel) return null;
  const f = featuresOfNode(src).find(x => x.id === String(fid));
  if (!f) return null;
  const source = f.source;                       // 'cut' | 'hole'
  const raw = f.raw;
  const srcArr = source === 'cut' ? src.panel.cuts : src.panel.holes;
  const dstArr = source === 'cut' ? dst.panel.cuts : dst.panel.holes;
  if (srcArr.indexOf(raw) < 0) return null;
  const oldSrc = srcArr.slice();
  const oldDst = dstArr.slice();
  return {
    name: f.name,
    apply() {
      const a = source === 'cut' ? src.panel.cuts : src.panel.holes;
      const i = a.indexOf(raw);
      if (i >= 0) a.splice(i, 1);
      carrySuppressed(src, source, oldSrc, a);
      const b = source === 'cut' ? dst.panel.cuts : dst.panel.holes;
      b.push(raw);
    },
    revert() {
      const b = source === 'cut' ? dst.panel.cuts : dst.panel.holes;
      const i = b.indexOf(raw);
      if (i >= 0) b.splice(i, 1);
      const a = source === 'cut' ? src.panel.cuts : src.panel.holes;
      a.push(raw);
      carrySuppressed(src, source, oldSrc, a);
    }
  };
}

function findMesh(o) {
  if (o.isMesh) return o;
  for (const c of o.children || []) { const m = findMesh(c); if (m) return m; }
  return null;
}

// режим выделения: блок целиком (по умолчанию, как в БАЗИС) или отдельные элементы
let selDeep = localStorage.getItem('bv.selDeep') !== '0';

// верхний узел (прямой потомок корня) — владелец uid в режиме «блок целиком»
function topUid(uid) {
  let cur = findNode(uid);
  if (!cur) return uid;
  while (true) {
    const p = findParent(st.currentModel.root, cur.uid);
    if (!p || p === st.currentModel.root) return cur.uid;
    cur = p;
  }
}

// uid → список мешей: в режиме блока раскрывается во всё вложенное, иначе — сам узел
function expandUid(uid) {
  if (!selDeep) return [uid];
  const n = findNode(uid);
  if (!n) return [uid];
  const out = [];
  const walk = x => { out.push(x.uid); for (const c of x.children || []) walk(c); };
  walk(n);
  return out;
}

// эффективная видимость (флаг свой + все предки) — скрытые не кликаются
function isShown(o) { let x = o; while (x) { if (!x.visible) return false; x = x.parent; } return true; }

// пунктирные bbox выделенных, но эффективно скрытых (как в БАЗИС)
const hiddenBoxGroup = new THREE.Group();
scene.add(hiddenBoxGroup);
const dashMat = new THREE.LineBasicMaterial({ color: 0x9fb4d8 });
function refreshHiddenBox() {
  for (const c of [...hiddenBoxGroup.children]) { hiddenBoxGroup.remove(c); c.geometry.dispose(); }
  for (const uid of getSelected()) {
    const o = objByUid.get(String(uid));
    if (!o || isShown(o)) continue;
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) continue;
    const sz = box.getSize(new THREE.Vector3());
    const seg = new THREE.LineSegments(dashedSegsFromEdges(new THREE.EdgesGeometry(new THREE.BoxGeometry(sz.x, sz.y, sz.z)), 12, 8), dashMat);
    seg.position.copy(box.getCenter(new THREE.Vector3()));
    hiddenBoxGroup.add(seg);
  }
}

function pickedNodes() {
  // __picked — МЕШИ (у панели их несколько: тело + кромки + оверлеи): узлы
  // дедуплицируем по uid, иначе pk.length>1 рисовал групповые свойства после
  // каждой правки панели.
  const out = [];
  const seen = new Set();
  for (const m of window.__picked || []) {
    const n = m.userData && m.userData.node;
    if (!n) continue;
    if (n.uid !== undefined && n.uid !== null) {
      const k = String(n.uid);
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(n);
  }
  return out;
}

// выделение хранит «чистые» uid (что кликнули); расширение — только для 3D-подсветки.
// Иначе Shift-диапазон ломается: anchor после expansion указывал в глубину.
function schemeFasteners(node) {
  return (node && node.children ? node.children : []).filter(c => c && c.type === 'fastener');
}

function fastenersInSubtree(node, out = []) {
  if (!node) return out;
  if (node.type === 'fastener') out.push(node);
  for (const c of node.children || []) fastenersInSubtree(c, out);
  return out;
}

/** Схемы крепежа, привязанные к панели (их fastener-ы сверлят эту панель). */
function schemesOfPanel(panel) {
  if (!panel || !panel.panel || !st.currentModel) return [];
  const root = st.currentModel.root;
  const out = new Map();
  for (const h of panel.panel.holes || []) {
    if (h.fast == null) continue;
    const f = findNode(h.fast);
    if (!f || f.type !== 'fastener') continue;
    const p = findParent(root, f.uid);
    if (p && isFastenerScheme(p)) out.set(String(p.uid), p);
  }
  return [...out.values()];
}

/**
 * «Выделять фурнитуру вместе с панелями».
 *
 * Схемы крепежа (блоки из fastener-ов) прикреплены к панели всегда: при
 * переносе панели едет СХЕМА, а не отдельные fastener-ы. Одиночный крепёж
 * (не входящий в схему) добавляется только при включённом тумблере.
 */
function withPanelFurniture(uids) {
  const out = new Set((uids || []).map(String));
  if (localStorage.getItem('bv.selFurniture') !== '1') return [...out];
  for (const uid of [...out]) {
    const n = findNode(uid);
    if (!n || !n.panel) continue;
    const schemes = schemesOfPanel(n);
    const inScheme = new Set();
    for (const s of schemes) {
      out.add(String(s.uid));
      for (const f of fastenersInSubtree(s)) inScheme.add(String(f.uid));
    }
    // одиночный крепёж, не входящий в схему (старое поведение тумблера)
    for (const h of n.panel.holes || []) {
      if (h.fast == null || inScheme.has(String(h.fast))) continue;
      const f = findNode(h.fast);
      if (f && f.type === 'fastener') out.add(String(f.uid));
    }
    for (const c of n.children || []) {
      if (c.type === 'fastener' && !inScheme.has(String(c.uid))) out.add(String(c.uid));
    }
  }
  return [...out];
}

// opts.silent — не перерендеривать #info: клик по строке обработки не должен убивать
// dblclick (первый клик иначе уничтожает элемент → второй клик мимо).
function selectByUids(uids, opts) {
  // ВЫДЕЛЕНИЕ ХРАНИТ ТО, ЧТО ВЫБРАЛИ. Фурнитура панели может подсвечиваться
  // вместе с ней (#tfurn), но фокус/свойства/манипулятор остаются на панели —
  // иначе панель нельзя тянуть за узловые точки (выбор становился групповым).
  clearHoverObject(); // hover-клон не должен попасть в origMat при выделении
  const selected = [...new Set((uids || []).map(String))];
  const visual = withPanelFurniture(selected);
  const meshes = [];
  for (const u of visual) {
    for (const x of expandUid(u)) {
      const o = objByUid.get(uk(x));
      if (!o) continue;
      if (o.isMesh) meshes.push(o);
      else o.traverse(d => {
        if (d.userData.op || d.userData.issue) return; // overlay-операции/ошибки не подсвечиваем
        if (d.isMesh) meshes.push(d);
        else if (d.userData.draft) meshes.push(d);    // ЧЕРТЁЖНЫЙ узел (линия/спрайт)
      });
    }
  }
  highlight(meshes);
  if (!(opts && opts.silent)) {
    const nodes = selected.map(findNode).filter(Boolean);
    showInfo(nodes.length === 1 ? nodes[0] : (nodes.length ? nodes : null));
  }
  for (const u of selected) revealUid(treeEl, u, { scroll: false }); // выбор на канвасе раскрывает структуру
  treeHighlight(treeEl, selected);
  if (selected.length && selected.length <= 20) revealUid(treeEl, selected[selected.length - 1], { scroll: true });
  refreshHiddenBox();
  refreshPanelOpsHighlight();
  // выделение сменилось — манипулятор обязан переехать (иначе gumball
  // появлялся только после правки/пересборки сцены)
  refreshElasticHandles();
  markRenderDirty();
}

// покрытие выделения: сами узлы + все потомки + все предки (скрытие/показ не должны
// задевать выбранное: скрытый потомок выбранного блока и скрытый предок выбранного — рассинхрон)
function selCover(nodes) {
  const set = new Set();
  const markDown = n => { set.add(String(n.uid)); (n.children || []).forEach(markDown); };
  nodes.forEach(markDown);
  for (const n of nodes) {
    let cur = n;
    while (true) {
      const p = findParent(st.currentModel.root, cur.uid);
      if (!p) break;
      set.add(String(p.uid));
      cur = p;
    }
  }
  return set;
}

function allNodes() {
  const out = [];
  const walk = n => { for (const c of n.children || []) { out.push(c); walk(c); } };
  if (st.currentModel && st.currentModel.root) walk(st.currentModel.root);
  return out;
}

// групповая операция видимости → одна запись истории
function setVisOp(nodes, vis) {
  nodes = nodes.filter(Boolean);
  if (!nodes.length) return;
  const before = nodes.map(n => !isHidden(n.visible));
  const name = (vis ? 'Показать: ' : 'Скрыть: ') + (nodes.length > 1 ? nodes.length + ' эл.' : (nodes[0].artPos || nodes[0].name || nodes[0].uid));
  histOp(name, () => {
    for (const n of nodes) {
      const i = nodes.indexOf(n);
      if (before[i] === vis) continue;
      n.visible = vis ? 1 : 0;
      const o = objByUid.get(uk(n.uid));
      if (o) o.visible = vis;
    }
    paintVisBulk(treeEl, withAncestors(nodes)); // один проход: узлы + глаза ◐ у предков
    markFurnitureLinesStateDirty();
    markDraftLinesStateDirty();
    if (gpuPicker) gpuPicker.invalidateCache();
    if (pickedNodes().some(n => nodes.includes(n))) showInfo(pickedNodes().length === 1 ? pickedNodes()[0] : pickedNodes());
    refreshHiddenBox();
    xrayFacets.invalidate();   // состав сцены изменился ⇒ пересчёт видимости граней
  }, () => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.visible = before[i] ? 1 : 0;
      const o = objByUid.get(uk(n.uid));
      if (o) o.visible = before[i];
    }
    paintVisBulk(treeEl, withAncestors(nodes));
    markFurnitureLinesStateDirty();
    markDraftLinesStateDirty();
    if (gpuPicker) gpuPicker.invalidateCache();
    if (pickedNodes().some(n => nodes.includes(n))) showInfo(pickedNodes().length === 1 ? pickedNodes()[0] : pickedNodes());
    refreshHiddenBox();
    xrayFacets.invalidate();   // откат видимости тоже меняет состав сцены
  });
}

// узлы + все их предки (для ◐) одним списком
function withAncestors(nodes) {
  const out = [...nodes];
  const seen = new Set(nodes.map(n => String(n.uid)));
  for (const n of nodes) {
    let cur = n;
    while (true) {
      const p = st.currentModel && st.currentModel.root && findParent(st.currentModel.root, cur.uid);
      if (!p || p === st.currentModel.root || seen.has(String(p.uid))) break;
      seen.add(String(p.uid));
      out.push(p);
      cur = p;
    }
  }
  return out;
}

function refreshAncestors(nodes) {
  paintVisBulk(treeEl, withAncestors(nodes));
}

// Ошибки приложения: пишем в консоль И в строку состояния (подсказка) —
// раньше часть ошибок глоталась молча (пропавшее отверстие, сорванная операция).
const appErrors = [];
function logError(scope, err, extra) {
  const msg = err && err.message ? err.message : String(err);
  appErrors.push({ scope, msg: String(msg).slice(0, 200), extra: extra ? String(extra).slice(0, 120) : '' });
  if (appErrors.length > 60) appErrors.shift();
  // центральный журнал (панель «Диагностика» + MCP get_diagnostics)
  diagAdd(diagCategorize(scope), 'error', scope, msg, extra);
  console.error('[' + scope + ']', err, extra || '');
  const el = document.getElementById('stStats');
  if (el) {
    el.setAttribute('title', 'Ошибки (' + appErrors.length + '), последние:\n' +
      appErrors.slice(-12).map(e => e.scope + ': ' + e.msg + (e.extra ? ' — ' + e.extra : '')).join('\n'));
  }
}

function setStats(extra) {
  const s = st.currentModel && st.currentModel.stats || {};
  // Вызовы отрисовки и треугольники ПОСЛЕДНЕГО кадра: renderer.info сбрасывается
  // на каждый render(), поэтому цифра живая и показывает цену батчинга/видимости
  // без профилировщика.
  const info = renderer && renderer.info ? renderer.info.render : null;
  document.getElementById('stStats').textContent =
    `панелей ${s.panels || 0} · фурнитуры ${s.fasteners || 0} · отверстий ${s.holes || 0} · ` +
    `кромок ${s.butts || 0} · пазов ${s.cuts || 0} · мешей ${(() => { let n = 0; st.modelGroup && st.modelGroup.traverse(o => { if (o.isMesh) n++; }); return n; })()}` +
    (info && info.calls ? ` · вызовов ${info.calls} · треуг. ${Math.round((info.triangles || 0) / 1000)}K` : '') +
    (appErrors.length ? ` · ошибок ${appErrors.length}` : '') +
    (extra ? ' · ' + extra : '');
}

async function brepMesh(mesh, node) {
  // без brepDispose: воркер сам заменяет старую Part (dispose через disposeUid
  // здесь вытеснил бы плиту из кэша preDrills до buildPanel — правка отверстия
  // каждый раз строила бы плиту и пазы заново)
  // Кэш по содержимому панели: переключение вкладок/пересборка неизменённых
  // панелей не гоняет smlibwasm повторно (см. src/brep.js).
  const res = await buildPanelPartCached(node.uid, panelForBuild(node) || node.panel);
  mesh.geometry.dispose();
  mesh.geometry = partGeometry(res.verts, res.tris);
  try { preparePanelEdges(mesh, node); } catch (e) { /* кромки не должны ронять BREP */ }
  // preparePanelEdges может перевести геометрию в non-indexed (кромки) —
  // BVH строим уже по итоговой геометрии, иначе boundsTree теряется.
  ensureGeometryBvh(mesh.geometry, 48);
  mesh.userData.brep = true;
  mesh.userData.brepVol = res.volume;
  let errs = 0;
  if (res.valid === false) { st.brepErrors.push({ uid: node.uid, name: (node.artPos || '') + ' ' + (node.name || ''), err: 'isValid=false' }); errs++; }
  for (const cf of (res.cutFails || [])) {
    st.brepErrors.push({ uid: node.uid, name: (node.artPos || '') + ' ' + (node.name || '') + ' — паз «' + cf.name + '»', err: cf.err });
    logError('BREP паз', cf.err, (node.artPos || '') + ' ' + (node.name || '') + ' «' + cf.name + '»');
    errs++;
  }
  for (const hf of (res.holeFails || [])) {
    st.brepErrors.push({ uid: node.uid, name: (node.artPos || '') + ' ' + (node.name || '') + ' — отв. Ø' + (hf.d || '?') + ' @' + hf.x + ',' + hf.y, err: hf.err });
    logError('BREP отверстие', hf.err, (node.artPos || '') + ' ' + (node.name || '') + ' Ø' + (hf.d || '?') + ' @' + hf.x + ',' + hf.y);
    errs++;
  }
  if (node.uid) brepByUid.set(uk(node.uid), true);
  refreshMeshEdges(mesh, viewMode);
  markRenderDirty();   // геометрия пришла из воркера асинхронно — перерисовать кадр
  return errs;
}

async function buildAllBrep(auto) {
  if (!st.modelGroup) return;
  const myLoad = st.loadSeq;
  setStats('BREP: прогрев движка...');
  try {
    await warmWorker();
  } catch (e) {
    try { await warmWorker(); }
    catch (e2) { setStats('BREP: движок не стартовал: ' + e2.message); logError('BREP движок', e2); console.error('[brep] warm failed', e2); return; }
  }
  const meshes = [];
  let skippedBlank = 0;
  // Полосы кромок (edge-band) несут userData.node панели для выделения,
  // но это НЕ панели: BREP по ленте кромок — вырожденное тело и ошибка.
  // Панели без отверстий/пазов: черновой ExtrudeGeometry по контуру уже
  // совпадает с телом (BREP ничего не изменит) — не гоняем smlibwasm зря.
  st.modelGroup.traverse(o => {
    if (!(o.isMesh && o.userData.node && o.userData.node.panel && !o.userData.edge && !o.userData.edgeLayer && !o.userData.brep)) return;
    const p = o.userData.node.panel;
    if (!(p.holes && p.holes.length) && !(p.cuts && p.cuts.length)) {
      const uid = o.userData.node.uid;
      o.userData.brep = true;
      o.userData.brepDraft = true;
      if (uid) { brepByUid.set(uk(uid), true); }
      rememberPanel(uid, p);
      skippedBlank++;
      return;
    }
    meshes.push(o);
  });
  console.log('[brep] start: meshes=' + meshes.length + ' blank=' + skippedBlank + ' auto=' + auto + ' load=' + myLoad);
  if (!meshes.length) { if (!auto) setStats('BREP: все панели уже точные'); return; }
  // Прогрев ядра воркеров ПАРАЛЛЕЛЬНО (инициализация smlibwasm ≈ 15 с — замер
  // 20.12 на MEBCOM1217: первые 10 панелей 17 с, дальше ~40 мс на панель).
  // Без прогрева эту плату платит первая панель каждого слота — пользователь
  // ждёт её уже после открытия файла.
  if (meshes.length >= 60) {
    // ОДИН слот: четыре wasm-ядра в памяти (десятки МБ каждый) — на большой
    // модели это лишний расход, а выигрыш даёт прогрев одного слота.
    try { await warmKernel(brepSlots()[0]); } catch (e) { /* не критично */ }
  }
  const endProgress = progressBegin('BREP: построение');
  const t0 = performance.now();
  try {
  let done = 0, failed = 0, cursor = 0;
  // Второй воркер поднимает своё wasm-ядро (~десятки МБ и секунды прогрева):
  // на мелкой модели это дороже, чем выигрыш от параллельности.
  // ponytail: порог 60 панелей; поднимать, если замер покажет упор в CPU.
  const workers = Math.min(brepPoolSize(), meshes.length >= 60 ? 2 : 1);
  const uiBusy = () => !document.hidden && (userInteracting || performance.now() - lastUiActionAt < 350);
  const runOne = async () => {
    while (cursor < meshes.length) {
      // Не строим пока работают с моделью; в скрытой вкладке не ждём вовсе
      // (иначе таймеры скрытой вкладки заторможены до 1 с и BREP «стоит»).
      while (uiBusy() && myLoad === st.loadSeq) await new Promise(r => setTimeout(r, 120));
      if (myLoad !== st.loadSeq) return; // загрузили новую модель — стоп
      const m = meshes[cursor++];
      if (!m) break;
      try {
        const errs = await brepMesh(m, m.userData.node);
        done++;
        // Сюда входят и ошибки отдельных операций, которые не валят сборку всей панели.
        failed += errs || 0;
      }
      catch (e) {
        if (myLoad !== st.loadSeq) return; // модель уже другая — ошибка отмены не наша
        failed++;
        const n = m.userData.node;
        const name = (n.artPos || '') + ' ' + (n.name || '');
        st.brepErrors.push({ uid: n.uid, name, err: e.message });
        logError('BREP панель', e.message, name);
      }
      progressSet(done, meshes.length, `BREP ${done}/${meshes.length}`);
      // Темп сборки BREP в консоль: видно стоимость одной панели (на большой
      // модели это и есть длинная фаза открытия).
      if (done % 10 === 0 || done === meshes.length) {
        console.log(`[brep] ${done}/${meshes.length} · ${((performance.now() - t0) / Math.max(done, 1)).toFixed(0)} мс на панель`);
      }
      if (done % 10 === 0 || done === meshes.length) setStats(`BREP ${done}/${meshes.length}...`);
      // Уступаем кадру только в видимой вкладке: в скрытой setTimeout(0)
      // браузер клэмпит до 1 с ⇒ модель «BREP 1/137» висела бы минутами.
      if (!document.hidden) await new Promise(r => setTimeout(r, 0));
    }
  };
  await Promise.all(Array.from({ length: workers }, runOne));
  if (myLoad !== st.loadSeq) return;
  setStats(`BREP готово: ${done} панелей, ошибок ${failed}, ${(performance.now() - t0).toFixed(0)} мс`);
  console.log(`[brep] готово: ${done}/${meshes.length} панелей, ошибок ${failed}, ${(performance.now() - t0).toFixed(0)} мс`);
  if (st.brepErrors.length) console.warn('BREP ошибки:', st.brepErrors);
  } finally {
    endProgress();
  }
}

document.getElementById('brepSel').addEventListener('click', async () => {
  const nodes = pickedNodes().filter(n => n.panel);
  if (!nodes.length) { alert('Кликни на панель сначала'); return; }
  const t0 = performance.now();
  try {
    for (const node of nodes) {
      const mesh = (window.__picked || []).find(m => m.userData.node === node);
      if (mesh) await brepMesh(mesh, node);
    }
    setStats(`BREP панелей: ${nodes.length}, ${(performance.now() - t0).toFixed(0)} мс`);
  } catch (e) { alert('BREP ошибка: ' + e.message); }
});

document.getElementById('brepAll').addEventListener('click', async () => { await buildAllBrep(false); });

document.getElementById('stepOut').addEventListener('click', async () => {
  if (!st.modelGroup) return;
  const items = [];
  st.modelGroup.traverse(o => { if (o.isMesh && o.userData.brep) items.push({ uid: o.userData.node.uid, matrix: worldMatrixArray(o) }); });
  if (!items.length) { alert('Собери BREP хотя бы одной панели'); return; }
  // STEP в мировом расположении собирается в воркере (движок), сюда возвращается текст
  const t0 = performance.now();
  const { step, count } = await exportStepWorld(items);
  const blob = new Blob([step], { type: 'application/STEP' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (st.currentModel && st.currentModel.file || 'model').split('\\').pop().replace(/\.[^.]+$/, '') + '_world.step';
  a.click();
  URL.revokeObjectURL(a.href);
  setStats(`STEP: ${count} деталей в мировом расположении, ${(step.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} с`);
});

async function exportMesh(format) {
  if (!st.modelGroup) return;
  const items = [];
  st.modelGroup.traverse(o => { if (o.isMesh && o.userData.brep) items.push({ uid: o.userData.node.uid, matrix: worldMatrixArray(o) }); });
  if (!items.length) { alert('Собери BREP хотя бы одной панели'); return; }
  const t0 = performance.now();
  const { data, mime, count } = await exportMeshWorld(format, items);
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (st.currentModel && st.currentModel.file || 'model').split('\\').pop().replace(/\.[^.]+$/, '') + '_world.' + (format === 'glb' ? 'glb' : 'stl');
  a.click();
  URL.revokeObjectURL(a.href);
  setStats(`${format.toUpperCase()}: ${count} деталей, ${(data.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} с`);
}
document.getElementById('stlOut').addEventListener('click', () => exportMesh('stl'));
document.getElementById('glbOut').addEventListener('click', () => exportMesh('glb'));

// Каталог параметрической фурнитуры + схемы крепежа (как в Базисе):
// модальное окно с деревом групп, поиском, параметрами позиции и таблицей
// «длина → количество фурнитуры» из параметрической таблицы Fasteners.config.
// После выбора — интерактивная установка (F1): фантом → грани панелей.
document.getElementById('furnCat').addEventListener('click', async () => {
  const sel = await pickFurniture({});
  if (!sel) return;
  startFurniturePlacement(sel);
});

/** F1: запустить расстановку выбранной фурнитуры/схемы. */
function startFurniturePlacement(sel) {
  if (!st.currentModel || !st.currentModel.root) { setStats('Установка фурнитуры: сначала откройте модель'); return; }
  const mi = normalizeMountInfo(sel.info);
  if (!mi) { setStats('У фурнитуры нет паспорта info — установка невозможна'); return; }
  const paired = !!(mi.drilling && (mi.drilling.panel2 || []).length);
  furnInstall = { info: mi, params: sel.params || {}, schemeName: sel.schemeName || null, length: sel.length ?? null };
  furnPlacer.begin(mi, sel.params || {}, paired);
  setStats('Установка: ' + mountName(mi) + (paired ? ' — укажите грань панели 1, затем панель 2' : ' — укажите грань панели (Esc/ПКМ — отмена)'));
}

/** F1: монтаж узла крепежа + сверление панелей (та же геометрия, что у скриптов). */
async function installPickedFurniture(picks, placement) {
  const root = st.currentModel && st.currentModel.root;
  if (!root || !placement || !furnInstall) return null;
  const mi = furnInstall.info;
  const params = { ...furnInstall.params, position: placement.pos };
  const node = {
    type: 'fastener',
    name: mountName(mi),
    uid: nextUid(root),
    pos: placement.pos,
    quat: { x: placement.quat[0], y: placement.quat[1], z: placement.quat[2], w: placement.quat[3] },
    fast: {
      mat: mountName(mi),
      art: mi.article || mi.key || '',
      info: mi,
      params,
      drill: mountDrills(mi, params),
      owner: true,
    },
    children: [],
    visible: true,
  };
  // Форм сверления нет — значит присадки нет. Раньше подставлялась «дыра-заглушка»
  // Ø3×1 мм: она уходила в .b3d как настоящее сверление и в цех.
  const noDrill = !node.fast.drill.length;
  // Формы, которые паспорт не даёт разметить (нет координат / оси ответной
  // детали) — их не выдумываем, а говорим о них прямо.
  const unplaced = node.fast.drill.filter(d => d && d.unplaced).length;
  const panels = picks.map(p => p && p.node).filter(n => n && n.type === 'panel');
  const removeHoles = () => {
    const id = String(node.uid);
    const walk = (n) => {
      if (n && n.panel && Array.isArray(n.panel.holes)) {
        n.panel.holes = n.panel.holes.filter(h => h.fast == null || String(h.fast) !== id);
      }
      for (const c of (n && n.children) || []) walk(c);
    };
    walk(root);
  };
  histOp('Установить фурнитуру: ' + node.name, async () => {
    root.children.push(node);
    try { drillCreated([node, ...panels]); } catch (e) { /* сверление не роняет монтаж */ }
    rebuildScene();
    selectByUids([String(node.uid)]);
    setStats('Установлено: ' + node.name + (noDrill
      ? ' — ⚠ в каталоге нет форм сверления, присадка не выполнена'
      : (panels.length ? ' (панелей просверлено: ' + panels.length + ')' : ''))
      + (unplaced ? ' — ⚠ форм без разметки в паспорте: ' + unplaced : ''));
  }, async () => {
    root.children = root.children.filter(c => c !== node);
    removeHoles();
    rebuildScene();
    showInfo(null);
  });
  furnInstall = null;
  return { ok: true, uid: node.uid };
}

// правило экспорта: есть выделение → только оно; иначе всё видимое; скрытое — никогда
function collectBrepItems() {
  const items = [];
  if (!st.modelGroup) return items;
  const sel = getSelected().map(String);
  const useSel = sel.length > 0;
  const selSet = new Set(sel);
  st.modelGroup.traverse(o => {
    if (!(o.isMesh && o.userData.brep && o.userData.node)) return;
    if (useSel && !selSet.has(String(o.userData.node.uid))) return;
    if (!useSel && !isShown(o)) return;
    if (useSel && !isShown(o)) return; // и в выделении скрытые не сохраняем
    items.push({ uid: o.userData.node.uid, matrix: worldMatrixArray(o) });
  });
  return items;
}

// смена толщины панели: обработки едут за пластинами (глубина от лица сохраняется).
// Призмовые пазы: от нижней — стоят; от верхней — сдвиг на Δ; сквозные — растянуть ×k;
// середина — сдвиг на Δ/2; фрезерные (профиль вне [0,thk]) — посадка от лица, без изменений.
// Отверстия: сквозные — depth=newT; от верхней — z+=Δ; от нижней — стоят; торцевые — z+=Δ/2.
// Выборки type=2: от HighZ — автомат при сборке; сквозные — растянуть. dry=true — только отчёт.
function migratePanelThickness(p, oldT, newT, dry) {
  const notes = [];
  if (!(newT > 0) || Math.abs(newT - oldT) < 0.01) return notes;
  const d = newT - oldT, k = newT / oldT;
  const nm = c => '«' + (c.name || c.sign || 'паз') + '»';
  const shiftY = (elems, dy) => { for (const e of elems) for (const q of [e.p1, e.p2, e.c]) if (q) q.y += dy; };
  const scaleY = (elems, kk) => { for (const e of elems) for (const q of [e.p1, e.p2, e.c]) if (q) q.y *= kk; };
  for (const cut of (p.cuts || [])) {
    if (String(cut.type) === '2') {
      if (Math.abs(cut.thick || 0) >= oldT - 0.5) {
        notes.push('Выборка ' + nm(cut) + ': сквозная → ' + newT.toFixed(1));
        if (!dry) cut.thick = (cut.thick < 0 ? -1 : 1) * newT;
      }
      continue;
    }
    const pr = cut.prof && cut.prof.elems;
    if (!pr || !pr.length) continue;
    let y0 = Infinity, y1 = -Infinity;
    for (const e of pr) for (const q of [e.p1, e.p2]) { if (!q) continue; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
    if (!(y1 > y0)) continue;
    if (profileIsCutter({ y0, y1 }, oldT)) continue; // фрезерный профиль: посадка верхом на пласть — глубина сама сохранится
    const low = y0 < 0.5, high = y1 > oldT - 0.5;
    if (low && high) { notes.push('Паз ' + nm(cut) + ': сквозной, растянут ×' + k.toFixed(3)); if (!dry) scaleY(pr, k); }
    else if (!low && high) { notes.push('Паз ' + nm(cut) + ': от верхней пласти, сдвинут на ' + d.toFixed(1)); if (!dry) shiftY(pr, d); }
    else if (!low && !high) { notes.push('Паз ' + nm(cut) + ': в середине, сдвинут на ' + (d / 2).toFixed(1)); if (!dry) shiftY(pr, d / 2); }
  }
  for (const h of (p.holes || [])) {
    const alongZ = (h.dz || 0) !== 0;
    // through только вертикальные: торцевое depth=34 ≥ oldT не значит сквозное
    const through = String(h.mode) === '0' || (alongZ && Math.abs(h.depth) >= oldT - 0.5);
    if (through) {
      if (Math.abs(h.depth) >= oldT - 0.5) { notes.push('Отверстие Ø' + (h.d || '?') + ': сквозное → глубина ' + newT.toFixed(1)); if (!dry) h.depth = (h.depth < 0 ? -1 : 1) * newT; }
      continue;
    }
    if (!alongZ) { notes.push('Отверстие торцевое: сдвинуто на ' + (d / 2).toFixed(1)); if (!dry) h.z += d / 2; continue; }
    const fromTop = (h.z + Math.abs(h.depth)) >= oldT - 0.5 || h.z > oldT / 2;
    if (fromTop) { notes.push('Отверстие Ø' + (h.d || '?') + ': от верхней пласти, сдвинуто на ' + d.toFixed(1)); if (!dry) h.z += d; }
  }
  return notes;
}

/** Перетекстурировать объекты узлов (после смены материала/ориентации). */
function retextureNodes(nodes) {
  const objs = [];
  const seen = new Set();
  for (const n of nodes || []) {
    if (!n || n.uid == null) continue;
    const o = objByUid.get(uk(n.uid));
    if (o && !seen.has(o)) { seen.add(o); objs.push(o); }
  }
  if (objs.length) applyMaterialTextures(objs, markRenderDirty).catch(() => {});
}

// замена материала всем выделенным (одна запись истории + пересборка BREP)
async function applyMaterial(nodes, pickedRow, db, opts = {}) {
  const F = db.F;
  const mat = {
    name: pickedRow[F.NAME] || '', art: pickedRow[F.ARTICLE] || '',
    thick: parseFloat(pickedRow[F.THICKNESS]) || 0, color: tcolorHexStr(pickedRow[F.COLOR])
  };
  // M1 «во всём изделии»: расширить выбор панелями с тем же исходным материалом
  if (opts.expand) {
    const oldMats = new Set(nodes.map(n => n.panel && n.panel.mat).filter(Boolean));
    const sel = new Set(nodes);
    const extra = [];
    const walk = (n) => {
      if (!n) return;
      if (n.panel && oldMats.has(n.panel.mat) && !sel.has(n)) extra.push(n);
      for (const c of n.children || []) walk(c);
    };
    walk(st.currentModel && st.currentModel.root);
    if (extra.length) nodes = nodes.concat(extra);
  }
  // M2: смежные детали при изменении толщины — предпросмотр + подтверждение
  // (в БАЗИС-Мебельщике авторасчёта нет; здесь пользователь решает сам)
  let neighborActions = [];
  const root = st.currentModel && st.currentModel.root;
  if (root && mat.thick > 0) {
    const changes = nodes
      .map(n => ({ node: n, dT: mat.thick - (+n.panel.thickness || 0) }))
      .filter(c => Math.abs(c.dT) > 0.01);
    if (changes.length) {
      try {
        const affected = thicknessNeighbors(root, worldFrame, changes);
        if (affected.length) {
          if (opts.silent) { neighborActions = []; }   // MCP-вызов: без диалога
          else {
            const headline = changes.slice(0, 3)
              .map(c => (c.node.artPos || c.node.name || '') + ': ' + (+c.node.panel.thickness || 0) + ' → ' + mat.thick + ' мм')
              .join(' · ') + (changes.length > 3 ? ' (+' + (changes.length - 3) + ')' : '');
            neighborActions = await openThickConfirm(affected, headline) || [];
          }
        }
      } catch (e) { /* геометрический предпросмотр не должен ломать замену */ console.warn('thick-neighbors:', e); }
    }
  }
  const items = nodes.map(n => {
    const o = objByUid.get(String(n.uid));
    const ms = [];
    if (o) { if (o.isMesh) ms.push(o); else o.traverse(d => { if (d.isMesh) ms.push(d); }); }
    return { n, ms, snap: { mat: n.panel.mat, art: n.panel.matArt, thick: n.panel.thickness, mc: n.panel.matColor }, cuts: JSON.stringify(n.panel.cuts || null), holes: JSON.stringify(n.panel.holes || null) };
  });
  const paint = (it, toNew) => {
    const src = toNew ? { mat: mat.name, art: mat.art, thick: mat.thick > 0 ? mat.thick : it.snap.thick, mc: mat.color } : it.snap;
    it.n.panel.mat = src.mat; it.n.panel.matArt = src.art;
    it.n.panel.thickness = src.thick;
    it.n.panel.matColor = src.mc;
    refreshRow(treeEl, it.n);
  };
  const rebuild = async it => {
    const mesh = it.ms.find(m => m.userData.node && m.userData.node.panel && !m.userData.edge) || it.ms[0];
    if (mesh && it.n.panel) {
      try { await brepMesh(mesh, it.n); }
      catch (e) { st.brepErrors.push({ uid: it.n.uid, name: (it.n.artPos || '') + ' ' + (it.n.name || ''), err: e.message }); }
    }
  };
  const reshow = () => {
    const pk = pickedNodes();
    showInfo(pk.length === 1 ? pk[0] : (pk.length ? pk : null));
    // маркер обработки — по новым данным после rebuild (правка координат/толщины/undo)
    if (selOps.length && pk.length === 1 && pk[0] && pk[0].panel) markOps(pk[0], selOps.map(s => ({ kind: s.kind, i: s.i })));
    else if (pk.length !== 1) clearSelOp();
    else refreshPanelOpsHighlight();
  };
  // снапшоты контуров соседей для undo (M2: укорачивание/удлинение)
  const neighborItems = neighborActions.map(a => ({ a, contour: JSON.stringify(a.node.panel.contour || null) }));
  const rebuildUid = async (uid) => {
    const o = objByUid.get(String(uid));
    const mesh = o && (o.isMesh ? o : null) || (o && o.traverse ? (() => { let f = null; o.traverse(d => { if (!f && d.isMesh && d.userData.node) f = d; }); return f; })() : null);
    const n = findNode(uid);
    if (mesh && n) {
      try { await brepMesh(mesh, n); }
      catch (e) { st.brepErrors.push({ uid, name: n.artPos || n.name || '', err: e.message }); }
      refreshNodeEdges(n);
    }
  };
  histOp('Материал: ' + nodes.length + ' пн. → ' + (mat.name || mat.art), async () => {
    for (const it of items) {
      paint(it, true);
      if (mat.thick > 0) migratePanelThickness(it.n.panel, it.snap.thick, mat.thick, false);
    }
    // Сменить текстуру/цвет лица под новый материал (в т.ч. у выделенных —
    // через origMat) до и после пересборки BREP: preparePanelEdges сохраняет
    // материал лица, но пересобранный узел не должен остаться со старым map.
    retextureNodes(items.map(it => it.n));
    // M2: подтверждённые соседи — сдвиг кромки контура на Δ
    for (const nb of neighborItems) applyContourShift(nb.a.node.panel, nb.a.edges, nb.a.shift);
    for (const it of items) await rebuild(it);
    for (const nb of neighborItems) await rebuildUid(nb.a.node.uid);
    retextureNodes(items.map(it => it.n));
    reshow();
  }, async () => {
    for (const it of items) {
      paint(it, false);
      it.n.panel.cuts = JSON.parse(it.cuts);
      it.n.panel.holes = JSON.parse(it.holes);
    }
    retextureNodes(items.map(it => it.n));
    for (const nb of neighborItems) nb.a.node.panel.contour = JSON.parse(nb.contour);
    for (const it of items) await rebuild(it);
    for (const nb of neighborItems) await rebuildUid(nb.a.node.uid);
    retextureNodes(items.map(it => it.n));
    reshow();
  });
}

// правка одной панели: mutate снапшот → пересборка BREP → reshow; undo через JSON-снапшот panel+узла
function editNode(n, label, mutate) {
  if (!n) return;
  // Не-панель (фурнитура, блок, размер): у неё нет BREP-панели, но правка
  // позиции/имени должна работать и переживать undo. Для фурнитуры после
  // переноса пересчитывается её присадка (panel.holes с h.fast).
  if (!n.panel) {
    const schemeNode = isFastenerScheme(n);
    const own = () => {
      const out = {};
      for (const k of Object.keys(n)) {
        // схема меняет состав fastener-ов (добавление/удаление при ресайзе) —
        // для неё история обязана сохранять и children.
        if (k !== 'children' || schemeNode) out[k] = JSON.parse(JSON.stringify(n[k]));
      }
      return out;
    };
    const before = own();
    const rebuild = async () => {
      if (n.type === 'fastener') refreshFastenerHoles(n);
      else if (isFastenerScheme(n)) refreshSchemeFurniture(n);
      else rebuildNodeObject(n);
      refreshRow(treeEl, n);
      refreshFeatureRows(treeEl, n, treeApi);
    };
    const reshow = () => {
      // Пересборка заменяет объект в objByUid, а window.__picked хранит СТАРЫЕ
      // меши — после правки выделение «терялось» и свойства схемы исчезали.
      // Берём выделение из дерева и переустанавливаем подсветку по uid.
      const sel = getSelected().map(findNode).filter(Boolean);
      if (sel.length) selectByUids(sel.map(x => String(x.uid)), { silent: true });
      showInfo(sel.length === 1 ? sel[0] : (sel.length ? sel : null));
      refreshPanelOpsHighlight();
      refreshElasticHandles();
    };
    try { mutate(n); }
    catch (e) {
      Object.assign(n, JSON.parse(JSON.stringify(before)));
      rebuild(); reshow();
      logError('правка ' + label, e, (n.artPos || '') + ' ' + (n.name || ''));
      return;
    }
    const after = own();
    const apply = async () => { Object.assign(n, JSON.parse(JSON.stringify(after))); await rebuild(); reshow(); };
    const revert = async () => { Object.assign(n, JSON.parse(JSON.stringify(before))); await rebuild(); reshow(); };
    histOp(label, apply, revert);
    return;
  }
  const o = objByUid.get(String(n.uid));
  const ms = [];
  if (o) { if (o.isMesh) ms.push(o); else o.traverse(d => { if (d.isMesh) ms.push(d); }); }
  const snapPanel = JSON.stringify(n.panel);
  const snapNode = { name: n.name, artPos: n.artPos, desig: n.desig, pos: n.pos ? { ...n.pos } : null, quat: n.quat ? { ...n.quat } : null };
  const snapFeatures = n.features ? JSON.parse(JSON.stringify(n.features)) : null;
  const rebuild = async () => {
    const mesh = ms.find(m => m.userData.node && m.userData.node.panel && !m.userData.edge) || ms[0];
    if (mesh) {
      try { await brepMesh(mesh, n); }
      catch (e) { st.brepErrors.push({ uid: n.uid, name: (n.artPos || '') + ' ' + (n.name || ''), err: e.message }); logError('пересборка', e, (n.artPos || '') + ' ' + (n.name || '')); }
    }
    // Кромки — покрытие торцов панели: brepMesh уже переклассифицировал
    // геометрию; обновляем цвет/текстуру выбранной кромки.
    if (o && n.panel) {
      const pm = ms.find(m => m.userData && m.userData.panelEdges)
        || (o.children || []).find(c => c.userData && c.userData.panelEdges);
      if (pm && materialsDb) {
        refreshEdgeLayer(o, n, pm.userData.edgeShow !== false);
        applyEdgeColors(o, materialsDb);
        applyEdgeTextures(o).catch(() => {});
      }
    }
    if (o && n.pos) { o.position.set(n.pos.x || 0, n.pos.y || 0, n.pos.z || 0); o.updateMatrix(); }
    if (o) stampSceneSignatures(o);
    refreshRow(treeEl, n);
    // строки обработок узла тоже устаревают (имена из параметров, удалённые/
    // продублированные отверстия) — обновить точечно, без rerenderTree
    refreshFeatureRows(treeEl, n, treeApi);
  };
  const reshow = () => {
    const pk = pickedNodes();
    showInfo(pk.length === 1 ? pk[0] : (pk.length ? pk : null));
    // маркер обработки — по новым данным после rebuild (правка координат/undo)
    if (selOps.length && pk.length === 1 && pk[0] && pk[0].panel) markOps(pk[0], selOps.map(s => ({ kind: s.kind, i: s.i })));
    else if (pk.length !== 1) clearSelOp();
    else refreshPanelOpsHighlight();
  };
  const faceSnap = (p) => p ? [p.mat, p.matColor, p.tex].join('\u0001') : '';
  const faceBefore = faceSnap(n.panel);
  try {
    mutate(n);
  } catch (e) {
    // Правка упала ПОСЛЕ частичного изменения — возвращаем снимок, историю
    // не пишем: иначе в дереве остался бы «фантомный» результат без undo.
    Object.assign(n, snapNode);
    n.panel = JSON.parse(snapPanel);
    if (snapFeatures) n.features = JSON.parse(JSON.stringify(snapFeatures));
    else delete n.features;
    if (faceSnap(n.panel) !== faceBefore) retextureNodes([n]);
    refreshRow(treeEl, n);
    reshow();
    logError('правка ' + label, e, (n.artPos || '') + ' ' + (n.name || ''));
    return;
  }
  if (faceSnap(n.panel) !== faceBefore) retextureNodes([n]);
  // Снимок «после»: redo должен вернуть изменения, а не просто пересобрать
  // уже откатанный узел (иначе «вперёд» показывает состояние до правки).
  const afterPanel = JSON.stringify(n.panel);
  const afterNode = { name: n.name, artPos: n.artPos, desig: n.desig, pos: n.pos ? { ...n.pos } : null, quat: n.quat ? { ...n.quat } : null };
  const afterFeatures = n.features ? JSON.parse(JSON.stringify(n.features)) : null;
  const apply = async () => {
    const f0 = faceSnap(n.panel);
    Object.assign(n, afterNode);
    n.panel = JSON.parse(afterPanel);
    if (afterFeatures) n.features = JSON.parse(JSON.stringify(afterFeatures));
    else delete n.features;
    if (faceSnap(n.panel) !== f0) retextureNodes([n]);
    await rebuild();
    reshow();
  };
  histOp(label, apply, async () => {
    const f0 = faceSnap(n.panel);
    Object.assign(n, snapNode);
    n.panel = JSON.parse(snapPanel);
    if (snapFeatures) n.features = JSON.parse(JSON.stringify(snapFeatures));
    else delete n.features;
    if (faceSnap(n.panel) !== f0) retextureNodes([n]);
    await rebuild();
    reshow();
  });
}

function downloadBlob(data, mime, name) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
const baseName = () => (st.currentModel && st.currentModel.file || 'model').split('\\').pop().replace(/\.[^.]+$/, '');

async function exportDoc(format) {
  if (!st.modelGroup) return;
  const items = collectBrepItems();
  if (!items.length) { alert('Нет подходящих BREP-панелей (собери точную геометрию)'); return; }
  const what = getSelected().length ? 'выделенное: ' + items.length : 'видимое: ' + items.length;
  const t0 = performance.now();
  if (format === 'step') {
    const { step, count } = await exportStepWorld(items);
    downloadBlob(step, 'application/STEP', baseName() + '_world.step');
    setStats(`STEP (${what}), ${(step.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} с`);
  } else {
    const { data, mime, count } = await exportMeshWorld(format, items);
    downloadBlob(data, mime, baseName() + '_world.' + (format === 'glb' ? 'glb' : 'stl'));
    setStats(`${format.toUpperCase()} (${what}), ${(data.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} с`);
  }
}

function clearModel(statusMsg) {
  bumpHoverScene();
  if (st.modelGroup) { scene.remove(st.modelGroup); st.modelGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); }); disposeSubtreeMaterials(st.modelGroup); }
  disposeEdgesCache();
  clearHoverObject(); hoverUid = null;
  st.modelGroup = null;
  markRenderDirty();
  highlight(null);
  objByUid.clear();
  brepByUid.clear();
  st.brepErrors = [];
  st.loadSeq++;
  brepAbortBusy();
  brepClear();
  st.currentModel = { file: '', article: {}, stats: {}, root: { type: 'model', uid: '1', name: 'Model', children: [] } };
  renderTree(st.currentModel.root, treeEl, treeApi);
  showInfo(null);
  hist.clear();
  const modelEl = document.getElementById('modelname');
  if (modelEl) modelEl.textContent = '';
  document.getElementById('stModel').textContent = '—';
  document.title = 'БАЗИС WebViewer';
  setStats(statusMsg || 'документ закрыт');
}

let currentName = '';

// save-b3d: зависимости main.js (setStats/hist/baseName/currentName/saveArticleCache)
initSaveB3d({ setStats, hist, baseName, currentName: () => currentName, saveArticleCache, downloadBlob });

function pushRecent(name, snap) {
  if (!name) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem('bv.recent')) || []; } catch (e) {}
  list = [{ name, kind: /\.model\.xml$/i.test(name) ? 'sample' : 'upload', snap: !!snap }, ...list.filter(x => x.name !== name)].slice(0, 10);
  try { localStorage.setItem('bv.recent', JSON.stringify(list)); } catch (e) {}
}

function showRecent(x, y) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('bv.recent')) || []; } catch (e) {}
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = Math.min(x, innerWidth - 260) + 'px';
  m.style.top = Math.min(y, innerHeight - 40 - Math.max(list.length, 1) * 30) + 'px';
  if (!list.length) { const d = document.createElement('div'); d.className = 'tmenu-item'; d.style.color = 'var(--bv-ink-4)'; d.textContent = 'Пока пусто'; m.appendChild(d); }
  for (const r of list) {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.style.flex = '1';
    d.textContent = (r.snap ? '● ' : '') + r.name;
    d.title = r.snap ? 'Есть сохранённые изменения — откроются они' : (r.kind === 'sample' ? 'Образец' : 'Файл с диска');
    d.addEventListener('click', async () => {
      m.remove();
      if (r.snap) { await loadSnapshot(r.name); return; }
      if (r.kind !== 'sample') {
        // «Недавние» из кэша: байты загруженного файла оседают в store при
        // открытии; в кэше нет (вытеснен LRU, очищен) — как раньше, через alert.
        const bytes = await loadSource(r.name);
        if (bytes) { await openUploaded(bytes, r.name); return; }
        alert('«' + r.name + '» был загружен с диска — открой его снова (Файл → Открыть)');
        return;
      }
      const sel = document.getElementById('samples');
      if ([...sel.options].some(o => o.value === r.name)) { sel.value = r.name; sel.dispatchEvent(new Event('change')); }
    });
    const x = document.createElement('div');
    x.className = 'tmenu-item';
    x.innerHTML = icon('close', { size: 13 });
    x.title = 'Убрать из списка';
    x.setAttribute('aria-label', 'Убрать из списка');
    x.addEventListener('click', async ev => {
      ev.stopPropagation();
      // удаляем запись; если это текущий грязный файл — сначала предлагаем сохранить
      if (r.name === currentName && hist.isDirty()) {
        if (confirm('«' + r.name + '» изменён. Сохранить изменения перед удалением из списка?')) await saveChanges();
      }
      await snapDrop(r.name).catch(() => {});
      dropSource(r.name).catch(() => {});
      pushRecentDrop(r.name);
      m.remove();
    });
    row.appendChild(d); row.appendChild(x);
    m.appendChild(row);
  }
  document.body.appendChild(m);
  const hide = () => { m.remove(); document.removeEventListener('click', hide); };
  setTimeout(() => document.addEventListener('click', hide), 0);
}
function pushRecentDrop(name) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('bv.recent')) || []; } catch (e) {}
  try { localStorage.setItem('bv.recent', JSON.stringify(list.filter(x => x.name !== name))); } catch (e) {}
}

/**
 * Применить правки открытого 2D-режима к модели перед сохранением.
 * Иначе правки скетча остаются в редакторе и в файл/снапшот не попадают.
 */
function applySketchEdits() {
  if (!sketchMode || typeof sketchMode.applyEdits !== 'function') return false;
  try { return !!sketchMode.applyEdits(); }
  catch (e) { logError('применение правок скетча', e); return false; }
}

/**
 * Сохранение по Ctrl+S / «Сохранить» — из ЛЮБОГО режима:
 *   • в 3Д — выгрузка model.xml в файл;
 *   • в 2Д — правки применяются к детали, редактор закрывается, ФАЙЛ НЕ
 *     ПИШЕТСЯ (правило согласовано с 2D-сессией: выгрузка — только из 3Д).
 */
function saveFromAnyMode() {
  if (!sketchMode) { window.__fileops.saveFile(); return false; }
  if (typeof sketchMode.saveModel === 'function') { sketchMode.saveModel(); return true; }
  applySketchEdits();
  if (typeof sketchMode.dispose === 'function') sketchMode.dispose();
  return true;
}

async function saveChanges(silent) {
  if (!st.currentModel) return;
  applySketchEdits();
  const name = currentName || (st.currentModel.article && st.currentModel.article.name) || (st.currentModel.file || 'безымянный');
  const xml = serializeModel(st.currentModel);
  await snapSave(name, cp1251(xml), { file: st.currentModel.file });
  hist.checkpoint(); // точка «сохранено»: undo ниже неё = отмена несохранённого
  pushRecent(name, true);
  if (!silent) setStats('Изменения сохранены (снапшот «' + name + '»), ' + (xml.length / 1024).toFixed(0) + ' KB');
}

async function loadSnapshot(name) {
  const r = await snapLoad(name).catch(() => null);
  if (!r) { alert('Снапшот «' + name + '» не найден'); return; }
  loadText(new TextDecoder('windows-1251').decode(r.xml), name);
  hist.checkpoint();
}

/* ───────────────── вкладки проектов + автосейв сессии ─────────────────
   Несколько проектов открыты одновременно, но в памяти ЖИВЁТ ТОЛЬКО
   АКТИВНЫЙ: у неактивных вкладок остаются лишь метаданные в localStorage
   и снапшот в IndexedDB (modeldb). При переключении текущий проект
   сериализуется и уходит в IDB, сцена/геометрии/BREP-кэш старого проекта
   уничтожаются штатным путём loadModel (dispose + brepClear), новый
   поднимается из снапшота. Автосейв (дебаунс после правок + pagehide)
   переживает перезагрузку страницы: на старте восстанавливаем вкладки
   и активируем последнюю. */
const TABS_LS = 'bv.tabs.v1';
const tabKey = (id) => 'tab:' + id;

function persistTabsMeta() {
  try {
    localStorage.setItem(TABS_LS, JSON.stringify({
      tabs: projTabs.map((t) => ({ id: t.id, title: t.title, file: t.file || '', empty: !!t.empty })),
      active: activeTabId,
    }));
  } catch (e) { /* переполнение LS — не роняем UI */ }
}
function loadTabsMeta() {
  try { return JSON.parse(localStorage.getItem(TABS_LS) || 'null'); } catch (e) { return null; }
}
function newTabId() { return 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
function activeTab() { return projTabs.find((t) => t.id === activeTabId) || null; }
function ensureTabs() {
  if (!projTabs.length) {
    projTabs = [{ id: newTabId(), title: 'Новый проект', file: '', empty: true }];
    activeTabId = projTabs[0].id;
    persistTabsMeta();
  }
  return activeTab();
}

/** Сериализовать АКТИВНЫЙ проект в IDB (снапшот + шаблон .b3d, если был). */
async function saveActiveTab() {
  if (!projTabs.length) return;
  const tab = activeTab();
  if (!tab || !st.currentModel || !st.currentModel.root) return;
  try {
    // Пустой «Новый проект» НЕ становится непустым от автосейва: иначе
    // открытие .b3d из пустой вкладки плодило вторую вкладку вместо
    // переиспользования пустой (и таскало за собой пустой снапшот).
    const kids = st.currentModel.root.children || [];
    if (!kids.length) { tab.empty = true; tab.file = ''; persistTabsMeta(); return; }
    const xml = serializeModel(st.currentModel);
    await snapSave(tabKey(tab.id), cp1251(xml), { file: st.currentModel.file || tab.file || '' });
    if (st.b3dBuf) await snapSave(tabKey(tab.id) + ':tpl', st.b3dBuf, {});
    tab.empty = false;
    tab.file = st.currentModel.file || tab.file || '';
    persistTabsMeta();
  } catch (e) { /* IDB недоступен — автосейв нематериален */ }
}
function scheduleTabSave() {
  if (!projTabs.length) return;
  clearTimeout(tabSaveTimer);
  tabSaveTimer = setTimeout(() => {
    // Не блокировать главный поток синхронной XML-сериализацией во время орбиты/жеста
    if (userInteracting) { scheduleTabSave(); return; }
    saveActiveTab().then(() => renderProjTabs()).catch(() => {});
  }, 800);
}

/** Регистрация вкладки при открытии файла (loadModel); при восстановлении — нет. */
function registerTabOnLoad(name) {
  if (suppressTabCreate) return;
  const cur = ensureTabs();
  const title = String(name || 'Модель').split(/[\\/]/).pop() || 'Модель';
  if (cur && cur.empty) {
    cur.title = title; cur.file = name || ''; cur.empty = false;
  } else {
    const t = { id: newTabId(), title, file: name || '', empty: false };
    projTabs.push(t);
    activeTabId = t.id;
  }
  persistTabsMeta();
  renderProjTabs();
  scheduleTabSave();
}

function renderProjTabs() {
  const bar = document.getElementById('projtabs');
  if (!bar) return;
  ensureTabs();
  bar.replaceChildren();
  for (const t of projTabs) {
    const chip = document.createElement('div');
    chip.className = 'ptab' + (t.id === activeTabId ? ' on' : '');
    chip.title = t.file || t.title;
    const dot = document.createElement('span');
    dot.className = 'ptab-dot';
    dot.textContent = '●';
    dot.style.visibility = (t.id === activeTabId && hist.isDirty()) ? 'visible' : 'hidden';
    const label = document.createElement('span');
    label.className = 'ptab-title';
    label.textContent = t.title;
    const x = document.createElement('button');
    x.className = 'ptab-x';
    x.type = 'button';
    x.textContent = '×';
    x.title = 'Закрыть проект';
    x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t.id); });
    chip.append(dot, label, x);
    chip.addEventListener('click', () => activateTab(t.id));
    bar.appendChild(chip);
  }
  const plus = document.createElement('button');
  plus.className = 'ptab-plus';
  plus.type = 'button';
  plus.textContent = '+';
  plus.title = 'Открыть проект (новая вкладка)';
  plus.addEventListener('click', () => document.getElementById('file')?.click());
  bar.appendChild(plus);
}

/** Переключить вкладку: текущий проект — в IDB (память сцены освобождается
 *  штатным teardown в loadModel), целевой — поднят из снапшота. */
async function activateTab(id, force = false) {
  const target = projTabs.find((t) => t.id === id);
  if (!target) return;
  if (id === activeTabId && !force) return;
  if (sketchMode && !force) { setStats('Сначала выйдите из 2D-редактора'); return; }
  // при восстановлении сессии активная вкладка уже целевая, а живая модель —
  // пустая начальная: сохранять её поверх снапшота нельзя
  if (id !== activeTabId) await saveActiveTab();
  const r = await snapLoad(tabKey(id)).catch(() => null);
  activeTabId = id;
  persistTabsMeta();
  suppressTabCreate = true;
  try {
    if (r && r.xml) {
      const tpl = await snapLoad(tabKey(id) + ':tpl').catch(() => null);
      const text = new TextDecoder('windows-1251').decode(r.xml);
      currentName = target.file || target.title;
      loadModel(parseBazisXml(text), target.file || target.title, tpl && tpl.xml instanceof Uint8Array ? tpl.xml : null);
    } else {
      clearModel('пустой проект');
    }
  } finally {
    suppressTabCreate = false;
  }
  renderProjTabs();
}

async function closeTab(id) {
  const idx = projTabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  const t = projTabs[idx];
  if (id === activeTabId && hist.isDirty()
    && !confirm('Закрыть проект «' + t.title + '»? Несохранённые правки будут потеряны.')) return;
  const wasActive = id === activeTabId;
  projTabs.splice(idx, 1);
  await snapDrop(tabKey(id)).catch(() => {});
  await snapDrop(tabKey(id) + ':tpl').catch(() => {});
  // Память закрытой вкладки: кэш тесселляции BREP (до 96 МБ) держит меши этой
  // модели — без сброса она не освобождается (жалоба владельца, 20.12).
  brepClearCache();
  if (!projTabs.length) {
    projTabs = [{ id: newTabId(), title: 'Новый проект', file: '', empty: true }];
    activeTabId = projTabs[0].id;
    clearModel('документ закрыт');
  } else if (wasActive) {
    activeTabId = null;
    await activateTab(projTabs[Math.max(0, idx - 1)].id, true);
  }
  persistTabsMeta();
  renderProjTabs();
}

/** Восстановление сессии после перезагрузки страницы. */
async function restoreSession() {
  const meta = loadTabsMeta();
  if (!meta || !Array.isArray(meta.tabs) || !meta.tabs.length) {
    ensureTabs();
    renderProjTabs();
    return;
  }
  projTabs = meta.tabs;
  activeTabId = meta.active && projTabs.some((t) => t.id === meta.active) ? meta.active : projTabs[0].id;
  renderProjTabs();
  const t = activeTab();
  if (t && !t.empty) await activateTab(t.id, true);
}

// Снимок 3D-сцены (для титульного листа чертежей) — на белом фоне
function sceneSnapshot() {
  const oldBg = scene.background;
  try { scene.background = new THREE.Color(0xffffff); } catch (e) { /* фон не задаётся */ }
  renderer.render(scene, st.activeCam);
  const url = renderer.domElement.toDataURL('image/png');
  scene.background = oldBg;
  renderer.render(scene, st.activeCam);
  return url;
}

// Панель выгрузки чертежей (листы, спецификация, PDF/SVG) — ленивая загрузка
async function openDrawingPanel() {
  if (!st.currentModel || !st.currentModel.root) { setStats('Сначала откройте модель'); return null; }
  const { openDrawings } = await import('./draw/ui.js');
  return openDrawings({ model: st.currentModel, snapshot: sceneSnapshot, buildPanelMesh, panelForBuild });
}

// Окно раскроя листовых деталей (full-screen workspace, этапы WV) — ленивая загрузка
async function openNestingFromMenu() {
  if (!st.currentModel || !st.currentModel.root) { setStats('Сначала откройте модель'); return null; }
  const { openNestingWorkspace } = await import('./nesting/workspace.js');
  return openNestingWorkspace({ getModel: () => st.currentModel, setPartTex: setPartsTex });
}

/** Текстура деталей из раскроя: одна запись истории на все uid, панели перестраиваются точечно. */
function setPartsTex(uids, tex) {
  const nodes = [...new Set((uids || []).map(String))].map((u) => findNode(u)).filter((n) => n && n.panel);
  if (!nodes.length) return false;
  const before = nodes.map((n) => n.panel.tex);
  const applyVals = (vals) => {
    nodes.forEach((n, i) => { n.panel.tex = vals[i]; rebuildNodeObject(n); });
  };
  histOp('Текстура деталей: ' + tex, () => applyVals(nodes.map(() => tex)), () => applyVals(before));
  return true;
}

// Панель CAM (sk-cam, N4): операции выделенной панели -> траектории -> G-code.
function openCamFromMenu() {
  if (!st.currentModel || !st.currentModel.root) { setStats('Сначала откройте модель'); return null; }
  return openCamPanel({ getModel: () => st.currentModel, getSelectedNodes: () => editTargets() });
}

// Панель правки модели (тулбар «Редактирование»): материалы, кромки,
// фурнитура, пазы. Работают по ВЫДЕЛЕНИЮ — как в БАЗИС.
window.__editops = {
  materials: () => {
    const ns = editTargets();
    if (!ns.length) { setStats('выделите детали для замены материала'); return; }
    openMatEditor(ns, matEditorApi());
  },
  edges: () => {
    const ns = editTargets();
    if (!ns.length) { setStats('выделите детали для правки кромок'); return; }
    openEdgeEditor(ns, edgeEditorApi());
  },
  edgeBrush: () => startEdgeBrush(),
  catalogMaterials: () => openMaterialCatalogEditor({ onChanged: () => setStats('локальный каталог материалов изменён') }),
  catalogFurniture: async () => {
    let cat = null;
    try { cat = await loadFurniture(); } catch (e) { setStats('каталог фурнитуры недоступен: ' + (e && e.message ? e.message : e)); return; }
    const res = await openFurnitureModal({ catalog: cat, mode: 'edit', title: 'Редактор параметрической фурнитуры' });
    setStats(res && res.saved ? 'фурнитура сохранена в локальный каталог' : 'редактор фурнитуры закрыт');
  },
  furniture: async () => {
    const ns = editTargets();
    const sel = await pickFurniture({});
    if (!sel) return;
    const msg = [sel.fastenerName, sel.groupName, sel.schemeName].filter(Boolean).join(' · ');
    setStats('выбрано: ' + msg + (sel.length ? ' · длина ' + sel.length + ' мм' : '')
      + (sel.furnCount != null ? ' · фурнитуры ' + sel.furnCount : ''));
    if (!ns.length) { setStats('выбрана фурнитура ' + (sel.fastenerName || '') + ' — деталь не выбрана'); return; }
    setStats('фурнитура ' + (sel.fastenerName || '') + ' выбрана; установка по схеме — в следующем шаге');
  },
  cuts: () => {
    const ns = editTargets();
    if (!ns.length) { setStats('выделите детали для правки пазов и отверстий'); return; }
    openOpsEditor(ns, {
      addCut: (p) => editNode(p, 'Добавить паз', nn => { addCut(nn.panel); }),
      addHole: (p) => editNode(p, 'Добавить отверстие', nn => { addHole(nn.panel); }),
      delCut: (p, i) => editNode(p, 'Удалить паз', nn => { nn.panel.cuts.splice(i, 1); }),
      delHole: (p, i) => editNode(p, 'Удалить отверстие', nn => { nn.panel.holes.splice(i, 1); }),
      setCutSize: (p, i, w, d) => editNode(p, 'Паз: ширина/глубина', nn => { resizeCut(nn.panel.cuts[i], Math.abs(nn.panel.thickness || 16), w, d); }),
      setCutOffset: (p, i, off) => editNode(p, 'Паз: смещение', nn => { nn.panel.cuts[i].off = off; }),
      setHole: (p, i, o) => editNode(p, 'Отверстие', nn => { editHole(nn.panel.holes[i], Math.abs(nn.panel.thickness || 16), o); }),
    });
  },
  align3d: (axis, mode) => align3d(axis, mode),
  distribute3d: (axis) => distribute3d(axis),
  array3d: (axis) => array3d(axis),
  mirror3d: (axis) => mirror3d(axis),
  measure3d: () => meas3dSetOn(!meas3d.on),
  moveTool: () => moveToolSetOn(!moveTool.on),
};

window.__fileops = {
  newDoc: () => {
    if (st.currentModel && st.currentModel.root && (st.currentModel.root.children || []).length && hist.isDirty() && !confirm('Создать новый документ? Несохранённые правки будут потеряны.')) return;
    currentName = '';
    clearModel('новый документ');
  },
  openDoc: () => document.getElementById('file').click(),
  openMenu: () => {
    const items = [{ icon: 'open', title: 'Файл с диска…', onClick: () => document.getElementById('file').click() }];
    for (const o of document.getElementById('samples').options) {
      if (!o.value) continue;
      items.push({ icon: 'open', title: 'образец тест (Test.model.xml)', onClick: () => { const s = document.getElementById('samples'); s.value = o.value; s.dispatchEvent(new Event('change')); } });
    }
    // Шаблоны пользователя: «Сохранить → Как шаблон» кладёт model.xml в
    // снапшот-хранилище (ключ 'template:<имя>'), список имён — в localStorage.
    for (const name of templateList()) {
      items.push({
        icon: 'open', title: 'Шаблон: ' + name,
        onClick: () => loadTemplate(name),
        del: { title: 'Удалить шаблон «' + name + '»', onClick: () => dropTemplate(name) },
      });
    }
    return items;
  },
  saveFile: () => {
    if (!st.currentModel) return;
    // ПРАВИЛО (согласовано с 2D-сессией, итерация 50): файл пишется
    // ТОЛЬКО из 3Д. В 2Д-режиме «Сохранить» только применяет правки
    // к детали и возвращает в 3Д — файл не трогаем.
    if (sketchMode) { saveFromAnyMode(); return; }
    applySketchEdits();
    // Формат сохранения — как у открытого документа: .b3d остаётся .b3d,
    // XML — XML. Иначе правки .b3d-заказа молча уезжали в model.xml.
    if (isB3dDoc()) writeB3dFile();
    else writeModelFile();
  },
  saveXml: () => {
    if (!st.currentModel) return;
    if (sketchMode) { saveFromAnyMode(); return; }
    applySketchEdits();
    writeModelFile();
  },
  saveB3d: () => {
    if (!st.currentModel) return;
    if (sketchMode) { saveFromAnyMode(); return; }
    applySketchEdits();
    writeB3dFile();
  },
  // Патч исходного payload (verbatim): сохраняет то, что нативный writer не моделирует.
  saveB3dPatch: () => {
    if (!st.currentModel) return;
    if (sketchMode) { saveFromAnyMode(); return; }
    applySketchEdits();
    writeB3dFile({ mode: 'patch' });
  },
  saveChanges: () => saveChanges(false),
  // MCP: байты .b3d без скачивания (тот же buildB3dSave, что у «Сохранить»).
  b3dBytes: (mode) => {
    const b = buildB3dSave({ mode });
    if (!b.ok) throw new Error((b.errors || []).slice(0, 10).join('; ') || 'сохранение .b3d отменено');
    return { name: b.name, bytes: b.bytes, reused: b.reused, mode: b.mode, losses: b.losses || [], check: b.check, warnings: b.warnings || [] };
  },
  exportDoc,
  drawings: () => openDrawingPanel(),
  nesting: () => openNestingFromMenu(),
  cam: () => openCamFromMenu(),
  recent: e => showRecent((e && e.clientX || 100) + 6, (e && e.clientY || 100) + 6),
  closeDoc: () => { if (hist.isDirty() && !confirm('Закрыть документ? Несохранённые правки будут потеряны.')) return; currentName = ''; clearModel(); },
  saveTemplate: () => saveTemplate(),
};

// ── Шаблоны документов ──────────────────────────────────────────────────────
// Настроенный документ («Файл → Сохранить → Как шаблон») ложится в то же
// снапшот-хранилище, что «сохранить изменения», под ключом 'template:<имя>';
// список имён — в localStorage ('bv.templates'). Удалить шаблон можно
// крестиком в меню «Открыть» (del у пункта).
const TEMPLATE_LS = 'bv.templates';
const TEMPLATE_KEY = 'template:';

function templateList() {
  try { return JSON.parse(localStorage.getItem(TEMPLATE_LS)) || []; } catch (e) { return []; }
}
function saveTemplateList(list) {
  try { localStorage.setItem(TEMPLATE_LS, JSON.stringify(list)); } catch (e) {}
}
async function saveTemplate() {
  if (!st.currentModel || !st.currentModel.root) return;
  const def = templateList()[0] || (st.currentModel.article && st.currentModel.article.name) || 'Шаблон';
  const name = prompt('Имя шаблона:', def);
  if (!name) return;
  const xml = serializeModel(st.currentModel);
  await snapSave(TEMPLATE_KEY + name, cp1251(xml), { template: true });
  saveTemplateList([name, ...templateList().filter(t => t !== name)]);
  setStats('Шаблон «' + name + '» сохранён, ' + (xml.length / 1024).toFixed(0) + ' KB');
}
async function loadTemplate(name) {
  const r = await snapLoad(TEMPLATE_KEY + name).catch(() => null);
  if (!r) { alert('Шаблон «' + name + '» не найден'); dropTemplate(name); return; }
  loadText(new TextDecoder('windows-1251').decode(r.xml), 'Шаблон: ' + name);
  hist.checkpoint();
}
function dropTemplate(name) {
  snapDrop(TEMPLATE_KEY + name).catch(() => {});
  saveTemplateList(templateList().filter(t => t !== name));
  setStats('Шаблон «' + name + '» удалён');
}
addEventListener('beforeunload', e => { if (hist.isDirty()) e.preventDefault(); });

// Space/Esc/Ctrl+S (библиотека описаний — shortcuts.js, помощь — в тулбаре «Файл»)
function toggleSelDeep() {
  selDeep = !selDeep;
  try { localStorage.setItem('bv.selDeep', selDeep ? '1' : '0'); } catch (e) {}
  const b = document.getElementById('tseldeep');
  if (b) {
    b.innerHTML = icon(selDeep ? 'selectBlock' : 'selectItem');
    b.classList.toggle('on', selDeep);
    b.title = selDeep ? 'Выделение: блок целиком (Space — отдельные)' : 'Выделение: отдельные элементы (Space — блок)';
  }
  setStats(selDeep ? 'Выделение: блок целиком' : 'Выделение: отдельные элементы');
}
initShortcuts({
  toggleSelDeep,
  resetPanels: () => { resetLayout(); setStats('Раскладка панелей сброшена'); },
  clearSel: () => { clearSelOp(); highlight(null); showInfo(null); treeHighlight(treeEl, null); refreshHiddenBox(); },
  save: () => saveFromAnyMode()
});
window.__help = showShortcutsHelp;

// командная палитра у курсора: печатаешь без выделения — строка команд (AutoCAD-стиль)
const cmds = buildCommands({
  hideSel: vis => { const s = getSelected().map(findNode).filter(Boolean); if (s.length) setVisOp(s, vis); },
  hideRest: () => treeApi.onHideUnselected(),
  showAll: () => setVisOp(allNodes(), true),
  zoomFit: () => document.getElementById('navZoom').click(),
  view: v => setView(st.activeCam, controls, v),
  mode: m => window.__viewer.setMode(m),
  saveFile: () => window.__fileops.saveFile(),
  saveXml: () => window.__fileops.saveXml(),
  saveB3d: () => window.__fileops.saveB3d(),
  saveB3dPatch: () => window.__fileops.saveB3dPatch(),
  saveChanges: () => window.__fileops.saveChanges(),
  exportDoc: f => window.__fileops.exportDoc(f),
  undo: () => hist.undo(),
  redo: () => hist.redo(),
  brepAll: () => document.getElementById('brepAll').click(),
  brepSel: () => document.getElementById('brepSel').click(),
  align3d: () => align3dPrompt(),
  distribute3d: () => distribute3dPrompt(),
  array3d: () => array3dPrompt(),
  mirror3d: () => mirror3dPrompt(),
  measure3d: () => meas3dSetOn(!meas3d.on),
  matReplace: () => openMatEditor(getSelected().map(findNode).filter(Boolean), matEditorApi()),
  catalogMaterials: () => window.__editops.catalogMaterials(),
  catalogFurniture: () => window.__editops.catalogFurniture(),
  help: () => window.__help(lastMouse.x + 6, lastMouse.y + 6)
});
const lastMouse = { x: 300, y: 300 };
addEventListener('pointermove', e => { lastMouse.x = e.clientX; lastMouse.y = e.clientY; });
document.addEventListener('keydown', e => {
  if (paletteOpen()) return;
  // в 2D-режиме редактора своя командная строка и палитра инструментов —
  // палитра команд 3D здесь только мешает (перехватывала ввод параметров)
  if (document.body.classList.contains('sk2d')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!e.key || e.key.length !== 1 || e.key === ' ') return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!st.currentModel || !st.currentModel.root) return;
  e.preventDefault();
  openPalette(cmds, lastMouse.x, lastMouse.y, e.key);
});

// ── 3D-ручки ресайза эластичного блока ───────────────────────────────────
const elasticHandles = new ElasticHandles(scene, {
  getCamera: () => st.activeCam,
  getObject: (uid) => objByUid.get(uk(uid)),
  onResize: (node, axes) => handleElasticResize(node, axes),
  onMove: (node, delta) => handleElasticMove(node, delta),
  onCopy: (node, delta) => handleElasticCopy(node, delta),
  onRotate: (node, rot) => handleElasticRotate(node, rot),
  onPlaneMove: (node, pl) => handleElasticPlaneMove(node, pl),
  snapMove: (node, axis, dist, dir) => snapMoveDelta(node, axis, dist, dir),
  // точки для магнита/smart track (§render3d-plan R5); собираются на каждый
  // драг (эластичный хэндл сбрасывает кэш) — тысячи точек считаются за мс.
  // Ленивое замыкание: gumballState объявлен ниже по модулю (TDZ).
  getSnapPoints: () => (gumballState.snapPts ? collectSnapPoints(st.modelGroup, THREE) : null),
});
// R6: контурные ручки панели — attach ДО elasticHandles (порядок capture-
// слушателей): picked вершина перехватывает pointerdown раньше угловых ручек.
// var (не let): contourHandlesSync вызывается и до этой строки (hoist).
var contourHandles = null;
contourHandles = new ContourHandles(scene, {
  getCamera: () => st.activeCam,
  getObject: (uid) => objByUid.get(uk(uid)),
  getSnapPoints: () => (gumballState.snapPts ? collectSnapPoints(st.modelGroup, THREE) : null),
  setSnapFeedback: (m, g) => elasticHandles.setSnapFeedback(m, g),
  clearSnapFeedback: () => elasticHandles.clearSnapFeedback(),
  setCursor: (c) => { renderer.domElement.style.cursor = c || ''; },
  setStatus: (s) => setStats(s),
  onEdit: (node, label, mutate) => { editNode(node, label, mutate); },
});
contourHandles.attach(renderer.domElement);
elasticHandles.attach(renderer.domElement);
window.__elasticHandles = elasticHandles;   // доступ из e2e/отладки
window.__contourHandles = contourHandles;

// ── НАСТРОЙКИ МАНИПУЛЯТОРА (gumball) ─────────────────────────────────────
// По умолчанию манипулятор ВЫКЛЮЧЕН (кнопка в панели «Редактирование»).
// anchor — опорная точка (якорь) манипулятора: {kind:'center'|'corner'|'face'}.
// snap — шаг привязки поворота, ° (0 — без привязки).
const GUM_LS = 'bv.gumball';
const gumballState = { on: false, anchor: { kind: 'center' }, snap: 0, planar: true, snapPts: true };
try {
  const v = JSON.parse(localStorage.getItem(GUM_LS) || '{}');
  if (typeof v.on === 'boolean') gumballState.on = v.on;
  if (v.anchor && v.anchor.kind) gumballState.anchor = v.anchor;
  if (v.snap) gumballState.snap = Number(v.snap) || 0;
  if (typeof v.planar === 'boolean') gumballState.planar = v.planar;
  if (typeof v.snapPts === 'boolean') gumballState.snapPts = v.snapPts;
} catch (e) {}
function saveGumballState() {
  try { localStorage.setItem(GUM_LS, JSON.stringify(gumballState)); } catch (e) {}
}
/** Включить/выключить манипулятор и пересоздать его под текущее выделение. */
function setGumballOn(on) {
  gumballState.on = !!on;
  saveGumballState();
  refreshElasticHandles();
  setStats(gumballState.on ? 'манипулятор включён' : 'манипулятор выключен');
}
function setGumballAnchor(anchor) {
  gumballState.anchor = anchor;
  saveGumballState();
  refreshElasticHandles();
}
function setGumballSnap(deg) {
  gumballState.snap = Number(deg) || 0;
  saveGumballState();
  refreshElasticHandles();
}
/** Плоскостной ресайз: у блока показываем 4 грани/4 угла по двум большим осям. */
function setGumballPlanar(on) {
  gumballState.planar = !!on;
  saveGumballState();
  refreshElasticHandles();
  setStats(gumballState.planar ? 'ресайз: в плоскости панели' : 'ресайз: все оси');
}

/** Привязки манипулятора (§render3d-plan R5): точки + smart track вкл/выкл. */
function setGumballSnapPts(on) {
  gumballState.snapPts = !!on;
  saveGumballState();
  elasticHandles.clearSnapFeedback();
  setStats(gumballState.snapPts ? 'привязки: вкл (точки, smart track)' : 'привязки: выкл');
}

// меню кнопки gumball (выпадающий список вариантов привязки и шага)
const CORNER_NAMES = [
  '−X −Y −Z', '+X −Y −Z', '−X +Y −Z', '+X +Y −Z',
  '−X −Y +Z', '+X −Y +Z', '−X +Y +Z', '+X +Y +Z',
];
const FACE_NAMES = ['−X', '+X', '−Y', '+Y', '−Z', '+Z'];
function gumballMenuItems() {
  const out = [
    { icon: gumballState.on ? 'gumballOn' : 'gumball', title: gumballState.on ? 'Скрыть манипулятор' : 'Показать манипулятор', onClick: () => setGumballOn(!gumballState.on) },
    { sep: 1 },
    { icon: 'panel', title: 'Привязка: центр объекта', onClick: () => setGumballAnchor({ kind: 'center' }) },
  ];
  for (let i = 0; i < 8; i++) {
    const a = gumballState.anchor;
    const on = a.kind === 'corner' && a.idx === i;
    out.push({ icon: on ? 'moveOn' : 'move', title: 'Привязка: угол ' + CORNER_NAMES[i], onClick: () => setGumballAnchor({ kind: 'corner', idx: i }) });
  }
  for (let i = 0; i < 6; i++) {
    const a = gumballState.anchor;
    const ax = i >> 1, side = i & 1;
    const on = a.kind === 'face' && a.axis === ax && a.side === side;
    out.push({ icon: on ? 'moveOn' : 'move', title: 'Привязка: центр грани ' + FACE_NAMES[i], onClick: () => setGumballAnchor({ kind: 'face', axis: ax, side }) });
  }
  out.push({ sep: 1 });
  out.push({
    icon: gumballState.snapPts ? 'moveOn' : 'move',
    title: gumballState.snapPts ? 'Привязки: вкл (точки, smart track)' : 'Привязки: выкл',
    onClick: () => setGumballSnapPts(!gumballState.snapPts),
  });
  out.push({
    icon: gumballState.planar ? 'moveOn' : 'move',
    title: gumballState.planar ? 'Ресайз: только в плоскости' : 'Ресайз: все три оси',
    onClick: () => setGumballPlanar(!gumballState.planar),
  });
  for (const s of [0, 15, 45, 90]) {
    out.push({
      icon: gumballState.snap === s ? 'moveOn' : 'move',
      title: 'Шаг поворота: ' + (s ? s + '°' : 'без привязки'),
      onClick: () => setGumballSnap(s),
    });
  }
  return out;
}
window.__gumballMenu = gumballMenuItems;

/** Округление до 0.001 мм — как в движке ресайза. */
const round3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Мировой габарит узла.
 * Для блока берём габарит МОДЕЛИ (modelWorldBBox) — он совпадает с тем, на
 * котором считает движок ресайза, иначе рамка манипулятора «не совпадает» с
 * реальным размером блока. Для прочих узлов — по объектам сцены.
 */
function worldBoxOf(node) {
  if (!node) return null;
  // для блока — габарит МОДЕЛИ (совпадает с тем, на котором считает движок
  // ресайза); для прочих узлов — по объектам сцены. Формат: {min:[x,y,z],max:[x,y,z]}
  if (node.type === 'block') {
    try {
      const bb = modelWorldBBox(st.currentModel.root, node.uid);
      if (bb && Array.isArray(bb.min)) return { min: bb.min.slice(), max: bb.max.slice() };
    } catch (e) { /* к модели нет — считаем по сцене */ }
  }
  const o = objByUid.get(uk(node.uid));
  if (!o) return null;
  o.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  let any = false;
  o.traverse(d => {
    // ЧЕРТЁЖНЫЕ узлы рисуются линиями/спрайтами (габаритная рамка, отрезок) —
    // без них у манипулятора не было бы габарита (жалоба: рамки не выделяются
    // и не двигаются).
    if (!d.geometry) return;
    if (!d.isMesh && !d.isLine && !d.isSprite) return;
    if (typeof d.geometry.computeBoundingBox === 'function') d.geometry.computeBoundingBox();
    if (!d.geometry.boundingBox) return;
    const b = d.geometry.boundingBox.clone().applyMatrix4(d.matrixWorld);
    if (b.isEmpty()) return;
    box.union(b);
    any = true;
  });
  if (!any) return null;
  return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
}

/**
 * Габарит объекта сцены в ЕГО ЛСК (по геометрии) — для чертёжных узлов:
 * рамка манипулятора должна вращаться вместе с объектом (пункт 4).
 */
function localBoxOfObject(o) {
  if (!o || !o.traverse) return null;
  const box = new THREE.Box3();
  let any = false;
  o.traverse(d => {
    if (!d.geometry) return;
    if (!d.isMesh && !d.isLine && !d.isSprite) return;
    if (typeof d.geometry.computeBoundingBox === 'function') d.geometry.computeBoundingBox();
    if (!d.geometry.boundingBox) return;
    box.union(d.geometry.boundingBox);
    any = true;
  });
  if (!any) return null;
  return {
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
  };
}

/**
 * Показать манипулятор по выделенному узлу.
 * Для блока: грань/угол = ресайз, ось = перемещение, секущие плоскости — свои
 * манипуляторы. Для прочих узлов — только перемещение.
 */
function updateElasticHandles(n) {
  snapTargetsCache = null;
  opGumball = null;                            // узловой манипулятор — не операционный
  if (sketchMode) { elasticHandles.hide(); return; }
  if (!n || n.uid === undefined || n.uid === null) { elasticHandles.hide(); return; }
  if (!gumballState.on) { elasticHandles.hide(); return; }
  const box = worldBoxOf(n);
  if (!box) { elasticHandles.hide(); return; }
  // секущие плоскости блока (места разрыва, в которых идёт растяжение)
  const planes = n.type === 'block' ? elasticPlanesForInfo(n) : [];
  // ЛСК объекта: оси манипулятора = локальные оси узла; текущий поворот по осям
  const frame = modelWorldFrame(st.currentModel.root, n.uid);
  const quat = frame ? frame.quat : [0, 0, 0, 1];
  const rot = { 0: 0, 1: 0, 2: 0 };
  for (let a = 0; a < 3; a++) rot[a] = 2 * Math.atan2(quat[a], quat[3]);
  // ОРИЕНТИРОВАННЫЙ габарит: содержимое узла в ЕГО ЛСК (начало — мировая
  // позиция узла, оси — его поворот). Манипулятор строится в этой рамке ⇒
  // рамка, углы, грани и секущие плоскости ВРАЩАЮТСЯ ВМЕСТЕ С ОБЪЕКТОМ.
  let localBox = null;
  try { localBox = subtreeBBoxLocal(n); } catch (e) { localBox = null; }
  if (!localBox) {
    // ЧЕРТЁЖНЫЙ узел (габаритная рамка, отрезок): ориентированный габарит —
    // по СОБСТВЕННОЙ геометрии в ЛСК узла ⇒ рамка вращается вместе с объектом.
    try { localBox = localBoxOfObject(objByUid.get(uk(n.uid))); } catch (e) { localBox = null; }
  }
  if (localBox) {
    const bad = !isFinite(localBox.min[0]) || !isFinite(localBox.max[0])
      || (localBox.max[0] - localBox.min[0]) <= 0 && (localBox.max[1] - localBox.min[1]) <= 0;
    if (bad) localBox = null;
  }
  // ПЛОСКОСТНОЙ РЕЖИМ: у блока редактируем две наибольшие оси (толщина /
  // третья ось — через свойства). У панели это всегда локальные X/Y.
  // СХЕМА КРЕПЕЖА (linear): ресайз ТОЛЬКО вдоль линии крепежа — грани,
  // углы и стрелки осей поперёк линии скрыты.
  let resizeAxes = null;
  if (gumballState.planar && n.type === 'block' && localBox) {
    const sz = [localBox.max[0] - localBox.min[0], localBox.max[1] - localBox.min[1], localBox.max[2] - localBox.min[2]];
    resizeAxes = [0, 1, 2].sort((a, b) => sz[b] - sz[a]).slice(0, 2);
  }
  if (isFastenerScheme(n)) {
    const si = schemeInfo(n);
    if (si) resizeAxes = si.kind === 'kit' ? [] : [si.axis];
  }
  elasticHandles.show(n, {
    planes,
    resizeAxes,
    bbox: {
      min: [box.min[0], box.min[1], box.min[2]],
      max: [box.max[0], box.max[1], box.max[2]],
    },
    localBox,
    origin: frame ? frame.pos : null,
    quat, rot,
    anchor: gumballState.anchor,
    snap: gumballState.snap,
  });
}

/**
 * Пересоздать манипулятор под ТЕКУЩЕЕ выделение (или скрыть его).
 *
 * Вызывается после каждой пересборки сцены: модель могла измениться (правка
 * свойств, операция над структурой, откат/повтор) — манипулятор обязан
 * соответствовать модели, иначе рамка/ручки висят в старых координатах.
 * Несколько выделенных узлов / узел вне модели ⇒ манипулятор скрывается.
 */
function refreshElasticHandles() {
  if (sketchMode) { opGumball = null; elasticHandles.hide(); if (contourHandles) contourHandles.hide(); return; }
  // Выделение берём из ДЕРЕВА (uid'ы): в window.__picked для блока лежат меши
  // всех его панелей, и по нему «выделено» столько узлов, что манипулятор
  // после отката прятался.
  const sel = (getSelected() || []).map(x => String(x));
  if (!sel.length) { opGumball = null; elasticHandles.hide(); if (contourHandles) contourHandles.hide(); return; }
  if (sel.length === 1) {
    const n = findNode(sel[0]);
    if (!n || n.uid === undefined || n.uid === null) { elasticHandles.hide(); if (contourHandles) contourHandles.hide(); return; }
    // ВЫБРАНЫ ОБРАБОТКИ-ОТВЕРСТИЯ (одна или несколько одной панели) —
    // манипулятор на bbox выделенных сверлений (см. updateElasticHandlesForHolesOp).
    if (gumballState.on && n.panel && selOps.length && selOps.every(s => s.kind === 'hole')) {
      const linked = selOps.some(s => (n.panel.holes || [])[s.i] && (n.panel.holes || [])[s.i].fast != null);
      if (linked) {
        opGumball = null;
        elasticHandles.hide();
        if (contourHandles) contourHandles.hide();
        setStats('отверстие принадлежит фурнитуре — перемещайте крепёж, а не отверстие');
        return;
      }
      updateElasticHandlesForHolesOp(n, selOps);
      if (contourHandles) contourHandles.hide();
      return;
    }
    updateElasticHandles(n);
    contourHandlesSync(n);
    return;
  }
  updateElasticHandlesMulti(sel);
  if (contourHandles) contourHandles.hide();
}

/**
 * R6: контурные ручки панели — поверх узлового манипулятора. Одна панель,
 * gumball включён, не режим правки отверстий. Прямоугольные контуры и цепочки
 * с дугами ContourHandles.show пропускает (их ведут угловые ручки).
 */
function contourHandlesSync(n) {
  if (!contourHandles) return;
  try {
    if (sketchMode || !gumballState.on || !n || !n.panel) { contourHandles.hide(); return; }
    if (selOps.length && selOps.every(s => s.kind === 'hole')) { contourHandles.hide(); return; }
    contourHandles.show(n);
  } catch (e) { try { contourHandles.hide(); } catch (e2) {} }
}

/** Состояние манипулятора выбранной операции (отверстия) — см. updateElasticHandlesForHole. */
let opGumball = null;

/**
 * МАНИПУЛЯТОР ОТВЕРСТИЯ (opGumball): три стрелки переноса из точки входа,
 * в ЛСК панели — как gumball панели, но перемещает ЗАПИСЬ отверстия
 * (panel.holes[i].x/y/z), а не узел. Перетаскивание — по мировой оси,
 * дельта переводится обратным поворотом панели в её ЛСК (handleHoleMove).
 */
function updateElasticHandlesForHole(n, s) {
  if (sketchMode || !gumballState.on) { opGumball = null; elasticHandles.hide(); return; }
  const h = (n.panel.holes || [])[s.i];
  if (!h) { opGumball = null; elasticHandles.hide(); return; }
  const frame = modelWorldFrame(st.currentModel.root, n.uid);
  const quat = frame ? frame.quat : [0, 0, 0, 1];
  const r = Math.max(2, (h.d || (h.r || 0) * 2) / 2);
  const e = { x: h.x || 0, y: h.y || 0, z: (h.z == null ? 0 : h.z) };
  opGumball = { node: n, kind: 'hole', idx: s.i };
  elasticHandles.show(n, {
    bbox: { min: [e.x, e.y, e.z], max: [e.x + 0.001, e.y + 0.001, e.z + 0.001] },
    localBox: { min: [e.x - r, e.y - r, e.z - r], max: [e.x + r, e.y + r, e.z + r] },
    origin: frame ? frame.pos : [0, 0, 0],
    quat, rot: { 0: 0, 1: 0, 2: 0 },
    anchor: { kind: 'center' }, snap: 0,
    moveOnly: true,
  });
}

/**
 * Перенос отверстия манипулятором: мировая дельта → ЛСК панели → запись
 * x/y/z (точка входа). Глубина (вдоль оси сверла) не трогается: z зажимается
 * в полосу панели [0..толщина].
 */
/**
 * Вариант для одной или нескольких выделенных сверлений: анкор манипулятора —
 * AABB выделенных отверстий в ЛСК панели. Одна — как раньше; несколько — таже
 * стрелка переноса, но из центра bbox выделения (не панели).
 */
function updateElasticHandlesForHolesOp(n, ops) {
  if (sketchMode || !gumballState.on) { opGumball = null; elasticHandles.hide(); return; }
  const holes = n.panel.holes || [];
  const idxs = ops.map(s => s.i).filter(i => holes[i]);
  if (!idxs.length) { opGumball = null; elasticHandles.hide(); return; }
  if (idxs.length === 1) { updateElasticHandlesForHole(n, { kind: 'hole', i: idxs[0] }); return; }
  const frame = modelWorldFrame(st.currentModel.root, n.uid);
  const quat = frame ? frame.quat : [0, 0, 0, 1];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const i of idxs) {
    const h = holes[i];
    const r = Math.max(2, (h.d || (h.r || 0) * 2) / 2);
    const c = [h.x || 0, h.y || 0, h.z == null ? 0 : h.z];
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], c[a] - r); max[a] = Math.max(max[a], c[a] + r); }
  }
  opGumball = { node: n, kind: 'holes', idxs };
  elasticHandles.show(n, {
    bbox: { min, max },
    localBox: { min, max },
    origin: frame ? frame.pos : [0, 0, 0],
    quat, rot: { 0: 0, 1: 0, 2: 0 },
    anchor: { kind: 'center' }, snap: 0,
    moveOnly: true,
  });
}

function handleHoleMove(n, idx, delta) {
  const h = (n.panel.holes || [])[idx];
  if (!h || !delta) return;
  if (h.fast != null) { setStats('отверстие принадлежит фурнитуре — перемещайте крепёж'); return; }
  const frame = modelWorldFrame(st.currentModel.root, n.uid);
  const q = frame ? frame.quat : [0, 0, 0, 1];
  const local = quatRot(quatConj(q), [delta.x, delta.y, delta.z]);
  const thk = Math.abs(n.panel.thickness || 16);
  const to = {
    x: round3((h.x || 0) + local[0]),
    y: round3((h.y || 0) + local[1]),
    z: Math.min(thk, Math.max(0, round3((h.z == null ? 0 : h.z) + local[2]))),
  };
  editNode(n, 'Отверстие: перенос манипулятором', nn => {
    const hh = (nn.panel.holes || [])[idx];
    if (!hh) return;
    hh.x = to.x; hh.y = to.y; hh.z = to.z;
  });
  // маркер и манипулятор — на новом месте
  refreshElasticHandles();
}

/**
 * Перенос НЕСКОЛЬКИХ выделенных отверстий манипулятором: мировая дельта →
 * ЛСК панели → сдвиг каждой выделенной записи. Глубина (z) зажимается
 * в полосу панели [0..толщина] индивидуально.
 */
function handleHolesMove(n, idxs, delta) {
  if (!n || !idxs || !idxs.length || !delta) return;
  idxs = idxs.filter((i) => n.panel.holes[i] && n.panel.holes[i].fast == null);
  if (!idxs.length) { setStats('отверстия принадлежат фурнитуре — перемещайте крепёж'); return; }
  const frame = modelWorldFrame(st.currentModel.root, n.uid);
  const q = frame ? frame.quat : [0, 0, 0, 1];
  const local = quatRot(quatConj(q), [delta.x, delta.y, delta.z]);
  const thk = Math.abs(n.panel.thickness || 16);
  editNode(n, 'Отверстия: перенос манипулятором (' + idxs.length + ')', nn => {
    const holes = nn.panel.holes || [];
    for (const i of idxs) {
      const h = holes[i];
      if (!h) continue;
      h.x = round3((h.x || 0) + local[0]);
      h.y = round3((h.y || 0) + local[1]);
      h.z = Math.min(thk, Math.max(0, round3((h.z == null ? 0 : h.z) + local[2])));
    }
  });
  refreshElasticHandles();
}

/** Дублировать выбранное отверстие: копия со сдвигом +10 мм по X ЛСК панели. */
function duplicateSelectedHole() {
  if (!(selOps.length === 1 && selOps[0].kind === 'hole' && infoNode && infoNode.panel)) return;
  const idx = selOps[0].i;
  editNode(infoNode, 'Дублировать отверстие #' + (idx + 1), nn => {
    const hh = (nn.panel.holes || [])[idx];
    if (!hh) return;
    const copy = JSON.parse(JSON.stringify(hh));
    copy.x = round3((hh.x || 0) + 10);
    delete copy.fast;                                   // связь с фурнитурой — у копии нет
    nn.panel.holes.splice(idx + 1, 0, copy);
  });
  // восстановить выделение на копии (индекс idx+1)
  setTimeout(() => {
    if (infoNode && infoNode.panel && (infoNode.panel.holes || [])[idx + 1]) {
      selectOpRow(infoNode, 'hole', idx + 1);
    }
  }, 0);
}


/**
 * МНОЖЕСТВЕННОЕ выделение: манипулятор работает на общем bbox выделенных
 * узлов (перемещение/поворот — всех сразу; ресайз — только для одиночного
 * выделения блока).
 */
function updateElasticHandlesMulti(sel) {
  if (sketchMode || !gumballState.on) { elasticHandles.hide(); return; }
  const nodes = sel.map(findNode).filter(n => n && n.uid !== undefined && n.uid !== null);
  if (!nodes.length) { elasticHandles.hide(); return; }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (const n of nodes) {
    const b = worldBoxOf(n);
    if (!b) continue;
    for (let a = 0; a < 3; a++) {
      if (b.min[a] < min[a]) min[a] = b.min[a];
      if (b.max[a] > max[a]) max[a] = b.max[a];
    }
    any = true;
  }
  if (!any) { elasticHandles.hide(); return; }
  const virt = {
    uid: '__multi__', type: 'group', name: 'Выделение (' + nodes.length + ')',
    uids: nodes.map(n => n.uid),
  };
  elasticHandles.show(virt, {
    planes: [], bbox: { min, max },
    quat: [0, 0, 0, 1], rot: { 0: 0, 1: 0, 2: 0 },
    anchor: gumballState.anchor,
    snap: gumballState.snap,
  });
}

/** Крепёж, затронутый планом ресайза: сам внутри блока или его отверстия на панелях блока. */
function fastenersAffectedByPlans(root, plans) {
  const ids = new Set();
  for (const plan of plans || []) {
    for (const item of (plan && plan.tree ? plan.tree.nodes : []) || []) {
      const n = item.node;
      if (!n) continue;
      if (n.type === 'fastener' && n.fast && Array.isArray(n.fast.drill) && n.fast.drill.length) {
        ids.add(String(n.uid));
      }
      if (isFastenerScheme(n)) {
        for (const f of fastenersInSubtree(n)) ids.add(String(f.uid));
      }
      for (const h of (n.panel && n.panel.holes) || []) {
        if (h.fast != null) ids.add(String(h.fast));
      }
    }
  }
  if (!ids.size) return [];
  const out = [];
  const walk = (n) => {
    if (ids.has(String(n.uid)) && n.type === 'fastener'
        && n.fast && Array.isArray(n.fast.drill) && n.fast.drill.length) out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

/**
 * После упругого ресайза блока пересчитать присадку всех затронутых крепежей.
 * Ресайз двигает панели и фурнитуру, но отверстия — производные: без этого
 * они остаются на старом месте (жалоба: «сместил фурнитуру — отверстия стоят»).
 */
/** Переразложить схемы, попавшие в план ресайза, под новую длину блока. */
function relayoutSchemesInPlans(root, plans, offsetsByScheme) {
  const set = new Map();
  for (const plan of plans || []) {
    for (const item of (plan && plan.tree ? plan.tree.nodes : []) || []) {
      const n = item.node;
      if (n && isFastenerScheme(n)) set.set(String(n.uid), n);
    }
  }
  for (const [uid, n] of set) {
    const offs = offsetsByScheme && offsetsByScheme[uid];
    layoutScheme(root, n, offs ? { offsetsByUid: offs } : {});
  }
  return set.size;
}

/** Снять относительные offset-ы деталей схем ДО упругого ресайза. */
function captureSchemeOffsetsInPlans(plans) {
  const out = {};
  for (const plan of plans || []) {
    for (const item of (plan && plan.tree ? plan.tree.nodes : []) || []) {
      const n = item.node;
      if (n && isFastenerScheme(n)) out[String(n.uid)] = schemeOffsets(n);
    }
  }
  return out;
}

/** Панели, у которых план меняет контур (plan.scale). */
function scaledPanelsOf(plans) {
  const out = [];
  const seen = new Set();
  for (const plan of plans || []) {
    if (!plan || !plan.scale || typeof plan.scale.keys !== 'function') continue;
    for (const key of plan.scale.keys()) {
      const nd = findNode(key);
      if (nd && nd.panel && !seen.has(String(nd.uid))) { seen.add(String(nd.uid)); out.push(nd); }
    }
  }
  return out;
}

/**
 * Крепёж, чьи сверла геометрически попадают в (увеличенную) панель. Нужен
 * после ресайза панели: у крепежа, вынесенного за контур, отверстия были
 * сняты из panel.holes (их h.fast там уже нет), а после увеличения панели
 * присадку надо посчитать заново.
 */
function fastenersNearPanels(root, panels) {
  if (!root || !panels || !panels.length) return [];
  const pframes = [];
  for (const p of panels) {
    const fr = modelWorldFrame(root, p.uid);
    if (!fr) continue;
    const cb = contourBBox(p.panel.contour);
    pframes.push({ fr, cb, thk: Math.abs(p.panel.thickness || 16) });
  }
  if (!pframes.length) return [];
  const out = [];
  const walk = (n) => {
    if (n.type === 'fastener' && n.fast && Array.isArray(n.fast.drill) && n.fast.drill.length) {
      const ff = modelWorldFrame(root, n.uid);
      if (ff) {
        let near = false;
        for (const d of n.fast.drill) {
          if (!d || !(d.r > 0) || !(Math.abs(d.depth || 0) > 0)) continue;
          const wp = quatRot(ff.quat, [d.x || 0, d.y || 0, d.z || 0]).map((v, i) => v + ff.pos[i]);
          const m = Math.max(4, Math.abs(d.depth || 0), d.r || 0) + 2;
          for (const pf of pframes) {
            const rel = quatRot(quatConj(pf.fr.quat), wp.map((v, i) => v - pf.fr.pos[i]));
            if (rel[0] >= pf.cb.x0 - m && rel[0] <= pf.cb.x1 + m
              && rel[1] >= pf.cb.y0 - m && rel[1] <= pf.cb.y1 + m
              && rel[2] >= -m - pf.thk && rel[2] <= pf.thk * 2 + m) { near = true; break; }
          }
          if (near) break;
        }
        if (near) out.push(n);
      }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

function redrillPlansFurniture(root, plans) {
  const map = new Map();
  for (const f of fastenersAffectedByPlans(root, plans)) map.set(String(f.uid), f);
  for (const f of fastenersNearPanels(root, scaledPanelsOf(plans))) map.set(String(f.uid), f);
  const fasters = [...map.values()];
  if (fasters.length) return redrillFastenerBatch(root, fasters);
  validateFurniture(root);
  return 0;
}

/**
 * Пересверлить присадку крепежа, который после переноса/поворота панели
 * оказался НА ней: если крепёж ранее был вынесен за контур (h.fast убран из
 * panel.holes), в furnitureOfNodes он уже не попал — ищем геометрически по
 * новой рамке панели. Плюс пересчёт крепежа, чьи отверстия уже на панели.
 */
function redrillFurnitureAroundPanels(root, panels) {
  const list = (panels || []).filter(n => n && n.panel);
  if (!list.length) return 0;
  const map = new Map();
  for (const f of fastenersNearPanels(root, list)) map.set(String(f.uid), f);
  for (const p of list) {
    for (const h of (p.panel.holes || [])) {
      if (h.fast == null) continue;
      const f = findNode(h.fast);
      if (f && f.type === 'fastener' && f.fast && Array.isArray(f.fast.drill) && f.fast.drill.length) {
        map.set(String(f.uid), f);
      }
    }
  }
  const fasters = [...map.values()];
  if (fasters.length) return redrillFastenerBatch(root, fasters);
  validateFurniture(root);
  return 0;
}

/**
 * Ресайз по манипулятору.
 * axes: [{axis, delta, side}] — знаковое смещение вдоль мировой оси и сторона
 * грани (1 — дальняя/max, 0 — ближняя/min).
 *
 * Дальняя грань: работает механизм секущих плоскостей (плоскость блока едет
 * на delta ⇒ содержимое за ней едет ⇒ размер блока меняется).
 * Ближняя грань: обратный план — грань уходит внутрь (сжатие блока).
 *
 * Все оси применяются ПОДРЯД, но сцена пересобирается ОДИН раз — иначе
 * пересборка рвёт перетаскивание.
 */
async function handleElasticResize(node, axes) {
  if (!node || !axes || !axes.length) return;
  const root = st.currentModel.root;
  const plans = [];
  for (const a of axes) {
    const delta = Number(a.delta);
    if (!delta || !isFinite(delta)) continue;
    const isMin = a.side === 0;
    // Одиночная панель: секущих плоскостей нет — масштабируем её контур
    // относительно неподвижной грани (в плоскости панели).
    const plan = (node.panel && node.type !== 'block')
      ? planPanelResizeModel(root, { uid: node.uid, axis: a.axis, delta, side: a.side })
      : (isMin
        ? planElasticMinResizeModel(root, { blockUid: node.uid, axis: a.axis, delta })
        : planElasticResizeModel(root, { blockUid: node.uid, axis: a.axis, delta, autoPlanes: 'target' }));
    if (plan) plans.push({ plan, axis: a.axis, delta, isMin });
  }
  if (!plans.length) return;
  const planList = plans.map(p => p.plan);
  const snap = snapshotElasticPlans(planList);
  const schemeOffsetsBefore = captureSchemeOffsetsInPlans(planList);
  const applyAll = () => {
    for (const p of planList) applyElasticPlanModel(root, p);
    relayoutSchemesInPlans(root, planList, schemeOffsetsBefore);
    // Присадка фурнитуры пересчитывается и для одиночной панели: при
    // увеличении контура вынесенный за панель крепёж снова получает отверстия,
    // при уменьшении — отверстия вне материала убираются/помечаются.
    redrillPlansFurniture(root, planList);
  };
  applyAll();
  const reselect = () => {
    applyPlansToScene(planList);   // ТОЧЕЧНО: только изменённые узлы
    const a2 = findNode(node.uid);
    if (a2) { selectByUids([uk(a2.uid)]); updateElasticHandles(a2); }
  };
  const names = plans.map(p => AXIS_NAME[p.axis] + (p.delta > 0 ? '+' : '') + p.delta).join(', ');
  histOp('Ресайз блока: ' + (node.name || node.uid) + ' ' + names,
    () => { restoreElasticTree(snap); applyAll(); reselect(); },
    () => { restoreElasticTree(snap); reselect(); });
  // Ограничения размера (sizeMin/sizeMax/sizeStep): показываем, чем реально
  // сработал ресайз, если план был ограничен.
  const limited = plans.filter((p) => p.plan && p.plan.limited);
  let msg = 'ресайз: ' + names;
  if (limited.length) {
    msg += ' (ограничено: ' + limited.map((p) => AXIS_NAME[p.axis] + ' → '
      + (p.plan.delta > 0 ? '+' : '') + p.plan.delta
      + (p.plan.limitReason ? ' [' + p.plan.limitReason + ']' : '')).join(', ') + ')';
  }
  setStats(msg);
}

/**
 * УПРАВЛЯЮЩИЙ РАЗМЕР: размер (класс 9000) внутри эластичного блока задаёт
 * размер этого блока — новое значение ⇒ ресайз блока по оси размера.
 *
 * Размер — двусторонняя связь:
 *   • значение размера → ресайз блока (движок подбирает Δ так, чтобы меряемый
 *     отрезок стал нужной длины);
 *   • ресайз блока → пересчёт значения размера (фактическая длина отрезка) —
 *     это делает applyElasticPlanModel (updateDrivingDimensions).
 */
function applyDrivingDimension(node, value) {
  if (!node || node.uid === undefined) return false;
  const plan = planDrivingDimensionResize(st.currentModel.root, { dimUid: node.uid, value });
  if (!plan) {
    setStats('размер не управляет эластичным блоком');
    return false;
  }
  const snap = snapshotElasticPlans([plan.plan]);
  const schemeOffsetsBefore = captureSchemeOffsetsInPlans([plan.plan]);
  const applyAll = () => {
    applyElasticPlanModel(st.currentModel.root, plan.plan);
    relayoutSchemesInPlans(st.currentModel.root, [plan.plan], schemeOffsetsBefore);
    redrillPlansFurniture(st.currentModel.root, [plan.plan]);
    // значение размера пересчитано движком (фактическая длина меряемого отрезка)
    const upd = (plan.plan.dims || []).find(d => String(d.uid) === String(node.uid));
    if (upd && node.body) {
      node.body.size = upd.size;
      node.body.val = upd.val;
    } else if (node.body) {
      node.body.val = round3(plan.value);
      node.body.size = round3(plan.value);
    }
  };
  const reselect = () => {
    applyPlansToScene([plan.plan]);               // ТОЧЕЧНО: только изменённые узлы
    const a2 = findNode(node.uid);
    if (a2) selectByUids([uk(a2.uid)]);
  };
  const actual = (plan.plan.dims || []).find(d => String(d.uid) === String(node.uid));
  histOp('Управляющий размер: ' + (node.name || node.uid) + ' = ' + plan.value + ' мм',
    () => { restoreElasticTree(snap); applyAll(); reselect(); },
    () => { restoreElasticTree(snap); reselect(); });
  setStats('размер блока «' + (plan.blockName || '') + '»: ' + (actual ? actual.val : plan.value) + ' мм');
  return true;
}

/** Поле ввода значения рядом с подписью 3D-размера (клик по значению). */
function openDimInput(node, x, y) {
  const b = node.body || {};
  const val = Number(b.val !== undefined ? b.val : b.size) || 0;
  const box = document.createElement('div');
  box.className = 'bv-gumball-input';
  box.innerHTML = '<span style="color:var(--bv-ink-2)">Размер</span>'
    + '<input type="number" step="1" value="' + val + '"/> <span>мм</span>'
    + '<button class="bv-dim-ok" title="Применить" aria-label="Применить">' + icon('check') + '</button>'
    + '<button class="bv-dim-cancel" title="Отмена" aria-label="Отмена">' + icon('close') + '</button>';
  box.style.cssText = 'position:fixed;z-index:400;display:flex;gap:4px;align-items:center;'
    + 'background:var(--bv-bg-raised);border:1px solid var(--bv-accent);border-radius:var(--bv-r-sm);padding:3px 6px;'
    + 'font:var(--bv-fs) var(--bv-font-ui);color:var(--bv-ink);box-shadow:var(--bv-shadow-2)';
  box.style.left = Math.round(x + 12) + 'px';
  box.style.top = Math.round(y - 12) + 'px';
  document.body.appendChild(box);
  const inp = box.querySelector('input');
  inp.style.cssText = 'width:74px;background:var(--bv-bg-control);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-xs);color:var(--bv-ink);padding:2px 5px';
  inp.focus(); inp.select();
  const apply = () => {
    const v = Number(inp.value);
    box.remove();
    if (!isFinite(v)) return;
    applyDrivingDimension(node, v);
  };
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') apply();
    else if (e.key === 'Escape') box.remove();
  });
  box.querySelectorAll('button')[0].addEventListener('click', apply);
  box.querySelectorAll('button')[1].addEventListener('click', () => box.remove());
}

/**
 * Поворот узла манипулятором (кольцо gumball).
 *
 * Ось поворота — МИРОВАЯ (как нарисованное кольцо), точка опоры — центр
 * габарита узла (там же, где стоят стрелки осей). Угол приходит в радианах.
 */
/**
 * Копирование узла Ctrl-драгом стрелки манипулятора (§render3d-plan R6):
 * дубликат поддерева со свободными uid (duplicateNode), ставится в родителя
 * сразу после оригинала и сдвигается на дельту переноса (мировой вектор →
 * система родителя — как в handleElasticMove). Отверстия копии перепривязаны
 * к крепежу ВНУТРИ копии; отверстия с владельцем снаружи стали свободными —
 * иначе перенос копии уводил бы исходный крепёж. История — через histOp.
 */
function handleElasticCopy(node, delta) {
  if (!node || !delta) return;
  if (opGumball && opGumball.node === node) {
    setStats('копия: отверстия копируются через меню обработки'); return;
  }
  const root = st.currentModel && st.currentModel.root;
  if (!root) return;
  const op = duplicateNode(root, node);
  if (!op) { setStats('копия: узел вне дерева'); return; }
  const copy = op.node;
  // дельта — в мировой системе; pos узла — в системе родителя
  const o = objByUid.get(uk(node.uid));
  let local = new THREE.Vector3(delta.x, delta.y, delta.z);
  if (o && o.parent) {
    const q = new THREE.Quaternion();
    o.parent.getWorldQuaternion(q);
    local.applyQuaternion(q.invert());
  }
  const p0 = copy.pos || { x: 0, y: 0, z: 0 };
  copy.pos = { x: round3(p0.x + local.x), y: round3(p0.y + local.y), z: round3(p0.z + local.z) };
  const title = 'Копия: ' + (node.name || node.artPos || node.uid);
  const apply = () => {
    op.apply();
    syncSceneModel(root);
    selectByUids([uk(copy.uid)]);
  };
  const revert = () => { op.revert(); syncSceneModel(root); };
  histOp(title, apply, revert);
  setStats(title + ' → uid ' + copy.uid);
}

async function handleElasticRotate(node, rot) {
  if (!node || !rot) return;
  const angle = Number(rot.angle);
  if (!angle || !isFinite(angle)) return;
  const o = objByUid.get(uk(node.uid));
  if (!o) return;
  // Alt/Ctrl-драг кольца = копия (Rhino): дублируем узел, вращаем копию
  let copyOp = null;
  if (rot.copy) {
    copyOp = duplicateNode(st.currentModel.root, node);
    if (!copyOp) { setStats('копия при повороте: узел вне дерева'); return; }
    node = copyOp.node;
  }
  // точка опоры = ЯКОРЬ манипулятора (его выбрали в настройках), иначе — центр
  const box = worldBoxOf(node);
  const pivot = (rot.pivot && rot.pivot.length === 3)
    ? rot.pivot.slice()
    : (box ? [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2] : null);
  // ось поворота — направление нормали кольца (у повёрнутого объекта ось
  // манипулятора не совпадает с мировой X/Y/Z)
  const plan = planNodeRotate(st.currentModel.root, {
    uid: node.uid, axis: rot.axis, angle, pivot, axisDir: rot.axisDir || null,
  });
  if (!plan) return;
  const before = {
    pos: node.pos ? { ...node.pos } : { x: 0, y: 0, z: 0 },
    quat: node.quat ? { ...node.quat } : null,
  };
  // Поворот панели ПОВОРАЧИВАЕТ её фурнитуру (схемы целиком + одиночный крепёж):
  // отверстия — производные крепежа, поэтому присадка пересчитывается.
  const furn = node.panel ? furnitureOfNodes(st.currentModel.root, [node]) : null;
  const snapPanels = new Set(panelsOfFastener(node.uid));
  if (furn) for (const p of furn.panels) snapPanels.add(p);
  const holeSnap = snapHoles([...snapPanels]);
  const qFrom = unitQuat(before.quat || [0, 0, 0, 1]);
  const reselect = () => {
    syncNodeTransform(objByUid.get(uk(node.uid)), node);   // ТОЧЕЧНО: только трансформ
    const a2 = findNode(node.uid);
    if (a2) { selectByUids([uk(a2.uid)]); updateElasticHandles(a2); }
  };
  const apply = () => {
    if (copyOp) { copyOp.apply(); syncSceneModel(st.currentModel.root); }
    node.pos = { ...plan.pos };
    // план округляет кватернион до 3 знаков — нормируем: иначе присадка
    // «плывёт» (~0.1 мм на 150 мм из-за масштаба неединичного кватерниона)
    const qTo = unitQuat(plan.quat);
    node.quat = { x: qTo[0], y: qTo[1], z: qTo[2], w: qTo[3] };
    if (furn && furn.frames.length) {
      const panels = rotateFurniture(st.currentModel.root, furn, {
        pivot, quat: quatDelta(qFrom, qTo), angle,
      });
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
      for (const p of panels) rebuildNodeObject(p);
      for (const fr of furn.frames) rebuildNodeObject(fr.node);
    } else {
      syncNodeTransform(objByUid.get(uk(node.uid)), node);
      if (!node.panel) refreshFastenerHolesDeep(node);
    }
    if (node.panel) redrillFurnitureAroundPanels(st.currentModel.root, [node]);
    refireCsgResults([node], objByUid);                    // §L14: операнд CSG
    reselect();
  };
  const revert = () => {
    node.pos = { ...before.pos };
    node.quat = before.quat ? { ...before.quat } : { x: 0, y: 0, z: 0, w: 1 };
    syncNodeTransform(objByUid.get(uk(node.uid)), node);
    refireCsgResults([node], objByUid);                    // §L14
    if (furn) {
      restorePanelFurniture(furn);
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
    }
    restoreFastenerHoles(holeSnap);
    if (copyOp) copyOp.revert();
    reselect();
  };
  const deg = Math.round(angle * 180 / Math.PI * 10) / 10;
  histOp('Повернуть: ' + (node.name || node.uid) + ' ' + AXIS_NAME[rot.axis] + ' ' + deg + '°', apply, revert);
  setStats('поворот: ' + AXIS_NAME[rot.axis] + ' ' + deg + '°');
}

/** Перемещение узла манипулятором (ось gumball): сдвиг в мировой системе. */
async function handleElasticMove(node, delta) {
  if (!node || !delta) return;
  // БЫЛИ ВЫБРАНЫ ОБРАБОТКИ-отверстия: переносим ЗАПИСИ отверстий, не узел
  if (opGumball && opGumball.node === node) {
    if (opGumball.kind === 'holes') handleHolesMove(opGumball.node, opGumball.idxs, delta);
    else handleHoleMove(opGumball.node, opGumball.idx, delta);
    return;
  }
  // МНОЖЕСТВЕННОЕ выделение: сдвигаем все выделенные узлы
  if (Array.isArray(node.uids) && node.uids.length) {
    const list = node.uids.map(findNode).filter(Boolean);
    const before = list.map(n => ({ n, pos: n.pos ? { ...n.pos } : { x: 0, y: 0, z: 0 } }));
    // фурнитура выделенных панелей едет вместе с ними (если не выделена сама)
    const furn = furnitureOfNodes(st.currentModel.root, list);
    const panels = [...new Set([...list.flatMap(n => panelsOfFastener(n.uid)), ...(furn ? furn.panels : [])])];
    const holeSnap = snapHoles(panels);
    const apply = () => {
      for (const b of before) {
        b.n.pos = {
          x: round3(b.pos.x + delta.x), y: round3(b.pos.y + delta.y), z: round3(b.pos.z + delta.z),
        };
        syncNodeTransform(objByUid.get(uk(b.n.uid)), b.n);   // ТОЧЕЧНО: только трансформ
      }
      if (furn && furn.frames.length) {
        const moved = moveFurniture(st.currentModel.root, furn, { x: delta.x, y: delta.y, z: delta.z });
        for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
        for (const p of moved) rebuildNodeObject(p);
        for (const fr of furn.frames) rebuildNodeObject(fr.node);
      }
      refireCsgResults(before.map(b => b.n), objByUid);   // §L14: операнды CSG
      const selPanels = before.map(b => b.n).filter(n => n.panel);
      if (selPanels.length) redrillFurnitureAroundPanels(st.currentModel.root, selPanels);
      for (const b of before) if (!b.n.panel) refreshFastenerHolesDeep(b.n);
      refreshElasticHandles();
    };
    const revert = () => {
      for (const b of before) {
        b.n.pos = { ...b.pos };
        syncNodeTransform(objByUid.get(uk(b.n.uid)), b.n);
      }
      refireCsgResults(before.map(b => b.n), objByUid);   // §L14
      if (furn) {
        restorePanelFurniture(furn);
        for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
      }
      restoreFastenerHoles(holeSnap);
      refreshElasticHandles();
    };
    histOp('Сдвиг выделения', apply, revert);
    setStats('сдвиг: ' + Math.round(delta.length() * 10) / 10 + ' мм');
    return;
  }
  const o = objByUid.get(uk(node.uid));
  if (!o) return;
  // мировая система → система родителя узла
  const parent = o.parent;
  let local = delta.clone();
  if (parent) {
    const q = new THREE.Quaternion();
    parent.getWorldQuaternion(q);
    local.applyQuaternion(q.invert());
  }
  const before = node.pos ? { ...node.pos } : { x: 0, y: 0, z: 0 };
  // ПАНЕЛЬ ВЕЗЁТ СВОЮ ФУРНИТУРУ: схемы крепежа целиком и одиночный крепёж,
  // чьи отверстия лежат на ней (h.fast). Отверстия — производные фурнитуры,
  // поэтому после переноса её присадка пересчитывается (moveFurniture).
  const furn = node.panel ? furnitureOfNodes(st.currentModel.root, [node]) : null;
  const snapPanels = new Set(panelsOfFastener(node.uid));
  if (furn) for (const p of furn.panels) snapPanels.add(p);
  const holeSnap = snapHoles([...snapPanels]);
  const apply = () => {
    node.pos = {
      x: round3(before.x + local.x),
      y: round3(before.y + local.y),
      z: round3(before.z + local.z),
    };
    syncNodeTransform(objByUid.get(uk(node.uid)), node);   // ТОЧЕЧНО: только трансформ
    if (furn && furn.frames.length) {
      const panels = moveFurniture(st.currentModel.root, furn, { x: delta.x, y: delta.y, z: delta.z });
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
      for (const p of panels) rebuildNodeObject(p);
      for (const fr of furn.frames) rebuildNodeObject(fr.node);
    }
    // панель приехала на крепёж, потерявший отверстия ранее — пересверливаем;
    // для не-панели (крепёж/схема/блок) пересчитываем всё поддерево
    if (node.panel) redrillFurnitureAroundPanels(st.currentModel.root, [node]);
    else refreshFastenerHolesDeep(node);
    refireCsgResults([node], objByUid);                    // §L14: операнд CSG
    const a2 = findNode(node.uid);
    if (a2) { selectByUids([uk(a2.uid)]); updateElasticHandles(a2); }
  };
  const revert = () => {
    node.pos = { ...before };
    syncNodeTransform(objByUid.get(uk(node.uid)), node);
    refireCsgResults([node], objByUid);                    // §L14
    if (furn) {
      restorePanelFurniture(furn);
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
    }
    restoreFastenerHoles(holeSnap);
  };
  histOp('Переместить: ' + (node.name || node.uid), apply, revert);
  setStats('перемещение: ' + Math.round(delta.length() * 10) / 10 + ' мм');
}

// ── МУЛЬТИВЫБОР 3D: align / distribute / array / mirror ─────────────────────
// Математика дельт — src/transform3d.js (мировые габaриты); здесь — перевод
// дельты в систему родителя узла и одна запись истории на команду, как в
// handleElasticMove (фурнитура панели едет и пересверливается).

/** Выделенные узлы верхнего уровня (потомок выделенного предка отбрасывается — иначе двойной перенос). */
function selectedTopNodes() {
  const root = st.currentModel && st.currentModel.root;
  if (!root) return [];
  const uids = getSelected().map(String);
  const set = new Set(uids);
  const out = [];
  for (const uid of uids) {
    const n = findNode(uid);
    if (!n || n === root || n.uid == null) continue;
    let nested = false;
    const seen = new Set([String(n.uid)]);
    for (let p = findParent(root, n.uid); p && p.uid != null && !seen.has(String(p.uid)); p = findParent(root, p.uid)) {
      seen.add(String(p.uid));
      if (set.has(String(p.uid))) { nested = true; break; }
    }
    if (!nested) out.push(n);
  }
  return out;
}

/** Мировая дельта → локальная (система родителя узла), как в handleElasticMove. */
function parentLocalDeltaVec(node, world) {
  const v = world.clone();
  const o = objByUid.get(uk(node.uid));
  if (o && o.parent) {
    const q = new THREE.Quaternion();
    o.parent.getWorldQuaternion(q);
    v.applyQuaternion(q.invert());
  }
  return v;
}

/** Габaриты выделенного для transform3d ({uid, box} + узел рядом). */
function transformBoxItems(nodes) {
  const out = [];
  for (const n of nodes) {
    const box = worldBoxOf(n);
    if (box) out.push({ uid: String(n.uid), node: n, box });
  }
  return out;
}

/**
 * Применить мировые дельты [{node, delta:[x,y,z]}] одной записью истории.
 * Фурнитура каждой панели едет на дельту СВОЕЙ панели (снимки frames —
 * абсолютные, moveFurniture идемпотентна от снимка); крепёж, общий для
 * двух панелей, двигает первый владелец (дубли рамок отфильтрованы).
 */
function applyTransformDeltas(label, entries) {
  const root = st.currentModel && st.currentModel.root;
  if (!root || !entries.length) return false;
  const list = [];
  for (const e of entries) {
    const d = e.delta || [0, 0, 0];
    if (!d[0] && !d[1] && !d[2]) continue;
    list.push({
      node: e.node,
      pos: e.node.pos ? { ...e.node.pos } : { x: 0, y: 0, z: 0 },
      local: parentLocalDeltaVec(e.node, new THREE.Vector3(d[0], d[1], d[2])),
      delta: { x: d[0], y: d[1], z: d[2] },
    });
  }
  if (!list.length) { setStats(label + ': ничего не двигается'); return false; }
  const claimed = new Set();
  const groups = [];
  const holePanels = new Set();
  for (const b of list) {
    for (const p of panelsOfFastener(b.node.uid)) holePanels.add(p);
    if (!b.node.panel) continue;
    const g = furnitureOfNodes(root, [b.node]);
    if (!g || !g.frames.length) continue;
    const fresh = g.frames.filter(fr => !claimed.has(String(fr.node.uid)));
    for (const fr of fresh) claimed.add(String(fr.node.uid));
    groups.push({ delta: b.delta, furn: { frames: fresh, all: g.all, panels: g.panels }, full: g });
    for (const p of g.panels) holePanels.add(p);
  }
  const holeSnap = snapHoles([...holePanels]);
  const apply = () => {
    for (const b of list) {
      b.node.pos = {
        x: round3(b.pos.x + b.local.x), y: round3(b.pos.y + b.local.y), z: round3(b.pos.z + b.local.z),
      };
      syncNodeTransform(objByUid.get(uk(b.node.uid)), b.node);
    }
    const touched = new Set();
    for (const g of groups) {
      if (g.furn.frames.length) for (const p of moveFurniture(root, g.furn, g.delta)) touched.add(p);
      for (const fr of g.furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
    }
    for (const p of touched) rebuildNodeObject(p);
    for (const g of groups) for (const fr of g.furn.frames) rebuildNodeObject(fr.node);
    const movedPanels = list.map(b => b.node).filter(n => n && n.panel);
    if (movedPanels.length) redrillFurnitureAroundPanels(root, movedPanels);
    for (const b of list) if (b.node && !b.node.panel) refreshFastenerHolesDeep(b.node);
    refireCsgResults(list.map(b => b.node), objByUid);
    refreshElasticHandles();
  };
  const revert = () => {
    for (const b of list) {
      b.node.pos = { ...b.pos };
      syncNodeTransform(objByUid.get(uk(b.node.uid)), b.node);
    }
    for (const g of groups) restorePanelFurniture(g.full);
    restoreFastenerHoles(holeSnap);
    refireCsgResults(list.map(b => b.node), objByUid);
    refreshElasticHandles();
  };
  histOp(label, apply, revert);
  return true;
}

/** Выравнивание мультивыбора по оси к общей min/center/max габарита выделения. */
function align3d(axis, mode) {
  const ax = tfAxisIndex(axis);
  const items = transformBoxItems(selectedTopNodes());
  if (items.length < 2) { setStats('выравнивание: нужно ≥2 выделенных объектов'); return false; }
  const deltas = alignDeltas(items, ax, mode);
  const modeName = mode === 'max' ? 'max' : mode === 'center' ? 'центр' : 'min';
  const ok = applyTransformDeltas('Выровнять ' + 'XYZ'[ax] + ' (' + modeName + ')',
    items.map(it => ({ node: it.node, delta: deltas.get(it.uid) })));
  if (ok) setStats('выровнено по ' + 'XYZ'[ax] + ' (' + modeName + '), объектов: ' + items.length);
  return ok;
}

/** Распределение мультивыбора равными промежутками по оси (≥3, без перекрытий). */
function distribute3d(axis) {
  const ax = tfAxisIndex(axis);
  const items = transformBoxItems(selectedTopNodes());
  const r = distributeDeltas(items, ax);
  if (!r.ok) { setStats('распределение: ' + r.error); return false; }
  const ok = applyTransformDeltas('Распределить по ' + 'XYZ'[ax],
    items.map(it => ({ node: it.node, delta: r.deltas.get(it.uid) })));
  if (ok) setStats('распределено по ' + 'XYZ'[ax] + ', объектов: ' + items.length);
  return ok;
}

/**
 * Массив: копии выделенного вдоль мировой оси с шагом step (count — всего
 * в ряду с оригиналом). Без opts — prompt'ы. Копии создаются последовательно
 * (duplicateNode аллоцирует uid по дереву — следующий дубль видит предыдущий).
 */
function array3d(axis, opts) {
  const ax = tfAxisIndex(axis);
  const root = st.currentModel && st.currentModel.root;
  const nodes = selectedTopNodes();
  if (!root || !nodes.length) { setStats('массив: сначала выделите объекты'); return false; }
  let count = opts && opts.count != null ? opts.count : null;
  if (count == null) {
    const v = prompt('Массив по ' + 'XYZ'[ax] + ': количество в ряду (с оригиналом)', '3');
    if (v == null) return false;
    count = Number(v);
  }
  count = Math.round(Number(count) || 0);
  if (!(count >= 2 && count <= 500)) { setStats('массив: количество 2..500'); return false; }
  let step = opts && opts.step != null ? opts.step : null;
  if (step == null) {
    const bb = tfSelectionBBox(transformBoxItems(nodes));
    const def = bb ? Math.round(bb.max[ax] - bb.min[ax]) : 100;
    const v = prompt('Шаг массива по ' + 'XYZ'[ax] + ', мм', String(def || 100));
    if (v == null) return false;
    step = Number(String(v).replace(',', '.'));
  }
  if (!Number.isFinite(step) || step === 0) { setStats('массив: нужен ненулевой шаг, мм'); return false; }
  const offsets = arrayOffsets(count, ax, step);
  const ops = [], copies = [], originals = [];
  for (const node of nodes) {
    for (const off of offsets) {
      const op = duplicateNode(root, node);
      if (!op) continue;
      op.apply();                       // вставить сразу: следующий uid свободен
      const copy = op.node;
      const local = parentLocalDeltaVec(node, new THREE.Vector3(off[0], off[1], off[2]));
      const p0 = copy.pos || { x: 0, y: 0, z: 0 };
      copy.pos = { x: round3(p0.x + local.x), y: round3(p0.y + local.y), z: round3(p0.z + local.z) };
      ops.push(op); copies.push(copy);
    }
    originals.push(node);
  }
  if (!copies.length) { setStats('массив: не удалось создать копии'); return false; }
  const title = 'Массив по ' + 'XYZ'[ax] + ': ' + copies.length + ' коп. (шаг ' + step + ' мм)';
  histOp(title,
    () => { for (const op of ops) op.apply(); syncSceneModel(root); selectByUids(copies.map(c => uk(c.uid))); },
    () => { for (const op of ops) op.revert(); syncSceneModel(root); selectByUids(originals.map(c => uk(c.uid))); });
  setStats(title + ' ×' + count);
  return true;
}

/**
 * Зеркало: копии выделенного, отражённые относительно плоскости
 * axis = центр габарита выделения. Мировая рамка копии: позиция зеркалится,
 * ориентация — F·R·S (S — отражение в локальной СК объекта, â = Rᵀn).
 * ponytail: локальная геометрия копии не отражается (хиральность контуров/
 * слепых отверстий не зеркалится) — для плит и сквозных отверстий копия
 * геометрически точна, для асимметричных контуров нужен отдельный проход
 * по геометрии (отмечено в improvements-todo.md).
 */
function mirror3d(axis) {
  const ax = tfAxisIndex(axis);
  const root = st.currentModel && st.currentModel.root;
  const nodes = selectedTopNodes();
  if (!root || !nodes.length) { setStats('зеркало: сначала выделите объекты'); return false; }
  const items = transformBoxItems(nodes);
  const c = mirrorPlaneCoord(items, ax);
  if (c == null) { setStats('зеркало: нет выделенных объектов с габaритом'); return false; }
  const F = new THREE.Matrix4().makeScale(ax === 0 ? -1 : 1, ax === 1 ? -1 : 1, ax === 2 ? -1 : 1);
  const ops = [], copies = [], originals = [];
  for (const node of nodes) {
    const o = objByUid.get(uk(node.uid));
    const op = duplicateNode(root, node);
    if (!op || !o) continue;
    op.apply();
    const copy = op.node;
    o.updateWorldMatrix(true, false);
    const wp = o.getWorldPosition(new THREE.Vector3());
    const wq = o.getWorldQuaternion(new THREE.Quaternion());
    const mp = new THREE.Vector3(...mirrorCoord(wp.toArray(), ax, c));
    const R = new THREE.Matrix4().makeRotationFromQuaternion(wq);
    const S = R.clone().transpose().multiply(F).multiply(R);
    const R2 = F.clone().multiply(R).multiply(S);
    const q2 = new THREE.Quaternion().setFromRotationMatrix(R2);
    // Раскладка не отражена в локальной геометрии (см. ponytail выше): у плиты
    // толщина экструзии идёт от отражённой грани в обратную сторону — центр
    // габарита копии по оси зеркала уезжает на толщину. Компенсируем сдвигом
    // точки опоры так, чтобы габарит копии совпал с зеркальным точно.
    {
      const wb = new THREE.Box3().setFromObject(o);
      if (!wb.isEmpty()) {
        const Rinv = R.clone().transpose();
        let rMin = Infinity, rMax = -Infinity, tMin = Infinity, tMax = -Infinity;
        for (let i = 0; i < 8; i++) {
          const corner = new THREE.Vector3(
            i & 1 ? wb.max.x : wb.min.x, i & 2 ? wb.max.y : wb.min.y, i & 4 ? wb.max.z : wb.min.z);
          const local = corner.clone().sub(wp).applyMatrix4(Rinv);
          const rendered = local.clone().applyMatrix4(R2).add(mp);
          const tru = mirrorCoord(corner.toArray(), ax, c);
          rMin = Math.min(rMin, rendered.getComponent(ax)); rMax = Math.max(rMax, rendered.getComponent(ax));
          tMin = Math.min(tMin, tru[ax]); tMax = Math.max(tMax, tru[ax]);
        }
        if (Number.isFinite(rMin) && Number.isFinite(tMin)) {
          mp.setComponent(ax, mp.getComponent(ax) + ((tMin + tMax) - (rMin + rMax)) / 2);
        }
      }
    }
    const parent = o.parent;
    const pp = parent ? parent.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    const pq = parent ? parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const lp = mp.sub(pp).applyQuaternion(pq.clone().invert());
    const lq = pq.clone().invert().multiply(q2);
    const r6 = v => Math.round(v * 1e6) / 1e6;
    copy.pos = { x: round3(lp.x), y: round3(lp.y), z: round3(lp.z) };
    copy.quat = { x: r6(lq.x), y: r6(lq.y), z: r6(lq.z), w: r6(lq.w) };
    ops.push(op); copies.push(copy); originals.push(node);
  }
  if (!copies.length) { setStats('зеркало: не удалось создать копии'); return false; }
  const title = 'Зеркало по ' + 'XYZ'[ax] + ': ' + copies.length + ' коп.';
  histOp(title,
    () => { for (const op of ops) op.apply(); syncSceneModel(root); selectByUids(copies.map(cc => uk(cc.uid))); },
    () => { for (const op of ops) op.revert(); syncSceneModel(root); selectByUids(originals.map(cc => uk(cc.uid))); });
  setStats(title + ' (плоскость — центр выделения)');
  return true;
}

// prompt-обёртки для палитры команд: ось строкой, дальше — как кнопками
function tfPromptAxis(def) {
  const v = prompt('Ось: X, Y или Z', def || 'X');
  if (v == null) return null;
  const a = String(v).trim().toLowerCase();
  return (a === 'x' || a === 'y' || a === 'z') ? a : null;
}
function align3dPrompt() {
  const ax = tfPromptAxis('X'); if (ax == null) return false;
  const m = prompt('Выровнять: min, center или max', 'center');
  if (m == null) return false;
  const mode = String(m).trim().toLowerCase();
  return align3d(ax, ['min', 'center', 'max'].includes(mode) ? mode : 'center');
}
function distribute3dPrompt() { const ax = tfPromptAxis('X'); return ax == null ? false : distribute3d(ax); }
function array3dPrompt() { const ax = tfPromptAxis('X'); return ax == null ? false : array3d(ax); }
function mirror3dPrompt() { const ax = tfPromptAxis('X'); return ax == null ? false : mirror3d(ax); }

// ── ИЗМЕРЕНИЕ 3D (оверлей, без записи в модель) ─────────────────────────────
// Две точки под курсором: сначала снап к ключевой точке сцены (collectSnapPoints,
// порог 14px), иначе точка на поверхности (pick), иначе — плоскость взгляда.
// Линия + маркеры + подпись-спрайт; Esc — отменить текущую пару / выйти.
// Отличие от «Размера 3D» (draft3d): не создаёт узел модели, просто меряет.

const meas3d = {
  on: false, pts: [], hover: null, snapCache: null, down: null,
  group: new THREE.Group(), preview: new THREE.Group(), doneGroup: new THREE.Group(),
  done: [],
};
meas3d.group.name = 'measure3d';
meas3d.group.add(meas3d.doneGroup, meas3d.preview);
scene.add(meas3d.group);

function meas3dClearGroup(g) {
  while (g.children.length) {
    const ch = g.children.pop();
    ch.traverse(o => {
      if (o.isCSS2DObject && o.element && o.element.parentNode) o.element.remove();
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    g.remove(ch);
  }
}

function meas3dRadius(p) {
  const cam = st.activeCam;
  if (!cam) return 6;
  const d = cam.position.distanceTo(p);
  return Math.max(1.5, d * 0.006);
}

function meas3dMarker(p, color) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(meas3dRadius(p), 14, 10),
    new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
  m.position.copy(p);
  m.renderOrder = 1002;
  m.userData.measMarker = true;
  return m;
}

function meas3dLine(a, b, color) {
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
  l.renderOrder = 1002;
  return l;
}

function meas3dDrawPreview() {
  meas3dClearGroup(meas3d.preview);
  const pts = meas3d.pts.map(x => x.p);
  for (const x of meas3d.pts) meas3d.preview.add(meas3dMarker(x.p, x.snap ? 0x62d996 : 0x3aa0ff));
  if (meas3d.hover) {
    meas3d.preview.add(meas3dMarker(meas3d.hover.p, meas3d.hover.snap ? 0x62d996 : 0x3aa0ff));
    if (pts.length) meas3d.preview.add(meas3dLine(pts[0], meas3d.hover.p, 0x3aa0ff));
  }
  const last = meas3d.pts[meas3d.pts.length - 1];
  if (last && meas3d.hover) {
    const len = last.p.distanceTo(meas3d.hover.p);
    setStats('измерение: ' + Math.round(len * 10) / 10 + ' мм' + (meas3d.hover.snap ? ' · снап: ' + meas3d.hover.snap : ''));
  }
  markRenderDirty();
}

function meas3dFinish() {
  const [a, b] = meas3d.pts;
  const len = a.p.distanceTo(b.p);
  const g = new THREE.Group();
  g.add(meas3dLine(a.p, b.p, 0x3aa0ff));
  g.add(meas3dMarker(a.p, a.snap ? 0x62d996 : 0x3aa0ff));
  g.add(meas3dMarker(b.p, b.snap ? 0x62d996 : 0x3aa0ff));
  const mid = a.p.clone().add(b.p).multiplyScalar(0.5);
  const pill = document.createElement('div');
  pill.className = 'bv-meas-pill';
  pill.textContent = (Math.round(len * 10) / 10) + ' мм';
  const lbl = new CSS2DObject(pill);
  lbl.position.copy(mid);
  g.add(lbl);
  meas3d.doneGroup.add(g);
  meas3d.done.push({ a: a.p.toArray(), b: b.p.toArray(), len, snapA: a.snap || null, snapB: b.snap || null });
  meas3d.pts = [];
  meas3dDrawPreview();
  const d = [b.p.x - a.p.x, b.p.y - a.p.y, b.p.z - a.p.z].map(v => Math.round(v * 10) / 10);
  setStats('измерение: ΔX ' + (d[0] >= 0 ? '+' : '') + d[0] + '  ΔY ' + (d[1] >= 0 ? '+' : '') + d[1]
    + '  ΔZ ' + (d[2] >= 0 ? '+' : '') + d[2] + '  = ' + (Math.round(len * 10) / 10) + ' мм — Esc: выход, измерения останутся до выключения инструмента');
  markRenderDirty();
}

function meas3dPointAt(clientX, clientY) {
  const cam = st.activeCam;
  const dom = renderer.domElement;
  if (!cam || !dom || !st.modelGroup) return null;
  const hit = pickPointAt(clientX, clientY);
  if (hit && hit.point) {
    if (meas3d.snapCache && meas3d.snapCache.length) {
      const r = dom.getBoundingClientRect();
      const near = nearestSnap([hit.point.x, hit.point.y, hit.point.z], meas3d.snapCache, cam, r.width, r.height, 14, THREE);
      if (near) return { p: new THREE.Vector3(...near.pt.p), snap: near.pt.kind };
    }
    return { p: hit.point.clone(), snap: null };
  }
  // пустота: точка на плоскости взгляда через первую точку (или центр орбиты)
  const ref = meas3d.pts.length ? meas3d.pts[0].p : controls.target;
  const n = new THREE.Vector3();
  cam.getWorldDirection(n);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, ref);
  const r = dom.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  const out = new THREE.Vector3();
  return raycaster.ray.intersectPlane(plane, out) ? { p: out, snap: null } : null;
}

function meas3dClick(clientX, clientY) {
  const pt = meas3dPointAt(clientX, clientY);
  if (!pt) { setStats('измерение: нет точки под курсором'); return; }
  meas3d.pts.push(pt);
  if (meas3d.pts.length >= 2) { meas3dFinish(); return; }
  meas3dDrawPreview();
  setStats('измерение: первая точка' + (pt.snap ? ' (снап: ' + pt.snap + ')' : '') + ' — укажите вторую');
}

/** Перемасштабировать подписи/маркеры под текущую дистанцию камеры. */
function meas3dUpdateScales() {
  const cam = st.activeCam;
  if (!cam) return;
  meas3d.group.traverse(o => {
    if (o.userData.measMarker) {
      const s = meas3dRadius(o.position);
      const cur = o.geometry.parameters && o.geometry.parameters.radius;
      if (cur && Math.abs(cur - s) / s > 0.3) o.scale.setScalar(s / cur);
    }
    if (o.userData.measSprite) {
      const d = cam.position.distanceTo(o.getWorldPosition(new THREE.Vector3()));
      const th = o.userData.measSprite.th;
      const h = Math.max(th * 0.4, Math.min(th * 3, d * 0.03));
      o.scale.set(h * o.userData.measSprite.aspect, h, 1);
    }
  });
}

function meas3dSetOn(on) {
  meas3d.on = !!on;
  const dom = renderer.domElement;
  if (meas3d.on) {
    meas3d.pts = [];
    meas3d.snapCache = st.modelGroup ? collectSnapPoints(st.modelGroup, THREE) : null;
    meas3dClearGroup(meas3d.preview);
    dom.style.cursor = 'crosshair';
    setStats('измерение 3D: клик — первая точка (снап к углам/серединам/центрам), клик — вторая; Esc — выход');
  } else {
    meas3d.pts = [];
    meas3d.hover = null;
    meas3dClearGroup(meas3d.preview);
    meas3dClearGroup(meas3d.doneGroup);
    meas3d.done = [];
    dom.style.cursor = '';
    setStats('измерение 3D: выключено');
  }
  markRenderDirty();
}
function meas3dClearAll() {
  meas3d.pts = [];
  meas3d.hover = null;
  meas3dClearGroup(meas3d.preview);
  meas3dClearGroup(meas3d.doneGroup);
  meas3d.done = [];
  markRenderDirty();
}

/* ── ИНСТРУМЕНТ ПЕРЕМЕЩЕНИЯ (Ctrl+D / кнопка «Редактирование») ──────────
   Выделен элемент → клик стартовой точки (снап к углам/граням/центрам
   сцены, в т.ч. других объектов) → ведение курсора показывает смещение
   (readout у курсора + линия) → клик/Enter применяет, Tab открывает ввод
   ΔX/ΔY/ΔZ числами, Esc отменяет. Перенос — handleElasticMove (фурнитура
   едет вместе, присадка пересчитывается). */
const moveTool = {
  on: false, stage: 'origin', nodes: [], origin: null, hover: null,
  snapCache: null, down: null, lastXY: null, popup: null, readout: null,
  group: new THREE.Group(),
};
moveTool.group.name = 'movetool';
scene.add(moveTool.group);

function moveToolPointAt(clientX, clientY) {
  const cam = st.activeCam;
  const dom = renderer.domElement;
  if (!cam || !dom || !st.modelGroup) return null;
  const hit = pickPointAt(clientX, clientY);
  let p = null;
  if (hit && hit.point) p = hit.point.clone();
  else {
    const ref = moveTool.origin || controls.target;
    const n = new THREE.Vector3();
    cam.getWorldDirection(n);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, ref);
    const r = dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, cam);
    const out = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, out)) return null;
    p = out;
  }
  let snap = null;
  if (moveTool.snapCache && moveTool.snapCache.length) {
    const r = dom.getBoundingClientRect();
    const near = nearestSnap([p.x, p.y, p.z], moveTool.snapCache, cam, r.width, r.height, 14, THREE);
    if (near) {
      p = new THREE.Vector3(...near.pt.p); snap = near.pt.kind;
      // Перпендикулярная привязка: точка назначения — проекция СТАРТА на
      // плоскость грани чужого объекта (не сама снап-точка): установка
      // перпендикулярно другой панели от точки на своей.
      const selUids = new Set(moveTool.nodes.map((n) => String(n.uid)));
      if (moveTool.stage === 'drag' && moveTool.origin && near.pt.uid && !selUids.has(String(near.pt.uid))) {
        const fr = modelWorldFrame(st.currentModel.root, near.pt.uid);
        if (fr) {
          const nrm = quatRot(fr.quat, [0, 0, 1]);
          const nv = new THREE.Vector3(nrm[0], nrm[1], nrm[2]).normalize();
          const rel = moveTool.origin.clone().sub(p);
          p = moveTool.origin.clone().addScaledVector(nv, -rel.dot(nv));
          snap = 'перпендикулярно';
        }
      }
    }
  }
  return { p, snap };
}

function moveToolDelta() {
  if (!moveTool.origin || !moveTool.hover) return null;
  const d = moveTool.hover.p.clone().sub(moveTool.origin);
  if (moveTool.ortho) {
    // орто (Shift): только доминирующая мировая ось
    const ax = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
    const m = Math.max(...ax);
    if (ax[0] !== m) d.x = 0;
    if (ax[1] !== m) d.y = 0;
    if (ax[2] !== m) d.z = 0;
  }
  return d;
}

/** Фантом перемещаемых элементов: полупрозрачные копии в мировых координатах
 *  (как у gumball), pivot — стартовая точка; едет за курсором на delta. */
function moveToolGhostBuild() {
  moveToolGhostClear();
  if (!moveTool.origin || !moveTool.nodes.length) return;
  const fill = new THREE.MeshBasicMaterial({
    color: 0x4a90d9, transparent: true, opacity: 0.28,
    depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const edge = new THREE.LineBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.75, depthTest: false });
  const g = new THREE.Group();
  g.name = 'movetool-ghost';
  g.renderOrder = 1001;
  const p0 = moveTool.origin;
  const inv = new THREE.Matrix4().makeTranslation(-p0.x, -p0.y, -p0.z);
  for (const n of moveTool.nodes) {
    const src = objByUid.get(uk(n.uid));
    if (!src) continue;
    src.updateWorldMatrix(true, true);
    const c = src.clone(true);
    const drop = [];
    c.traverse((o) => {
      if (o.userData && (o.userData.op || o.userData.issue || o.userData.panelSel || o.userData.furnitureEdge || o.userData.fastenerAnchor)) drop.push(o);
      if (o.isMesh) o.material = fill;
      else if (o.isLine || o.isLineSegments || o.isLineLoop) o.material = edge;
    });
    for (const o of drop) if (o.parent) o.parent.remove(o);
    c.matrixAutoUpdate = false;
    c.matrix.copy(src.matrixWorld).premultiply(inv);
    c.matrixWorldNeedsUpdate = true;
    g.add(c);
  }
  g.position.copy(p0);
  moveTool.ghost = g;
  moveTool.ghostMats = [fill, edge];
  scene.add(g);
}
function moveToolGhostClear() {
  if (!moveTool.ghost) return;
  if (moveTool.ghost.parent) moveTool.ghost.parent.remove(moveTool.ghost);
  for (const m of moveTool.ghostMats || []) if (m && m.dispose) m.dispose();
  moveTool.ghost = null;
  moveTool.ghostMats = null;
}

function moveToolReadout(cx, cy, d) {
  if (!moveTool.readout) {
    const el = document.createElement('div');
    el.id = 'movetool-readout';
    el.style.cssText = 'position:fixed;z-index:400;pointer-events:none;background:var(--bv-bg-raised);border:1px solid var(--bv-accent);'
      + 'border-radius:var(--bv-r-sm);padding:3px 8px;font:var(--bv-fs-sm) var(--bv-font-mono);color:var(--bv-ink);box-shadow:var(--bv-shadow-2);white-space:nowrap';
    document.body.appendChild(el);
    moveTool.readout = el;
  }
  const f = (v) => (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10);
  const snapTxt = (moveTool.hover && moveTool.hover.snap ? ' · снап: ' + moveTool.hover.snap : '') + (moveTool.ortho ? ' · орто' : '');
  moveTool.readout.textContent = 'ΔX ' + f(d.x) + '  ΔY ' + f(d.y) + '  ΔZ ' + f(d.z)
    + '  = ' + (Math.round(d.length() * 10) / 10) + ' мм' + snapTxt + '  (Tab — числа)';
  moveTool.readout.style.left = (cx + 16) + 'px';
  moveTool.readout.style.top = (cy + 14) + 'px';
}
function moveToolReadoutHide() {
  if (moveTool.readout) { moveTool.readout.remove(); moveTool.readout = null; }
}

function moveToolDraw(cx, cy) {
  meas3dClearGroup(moveTool.group);
  if (moveTool.origin) moveTool.group.add(meas3dMarker(moveTool.origin, 0xffaa00));
  if (moveTool.hover) {
    moveTool.group.add(meas3dMarker(moveTool.hover.p, moveTool.hover.snap ? 0x62d996 : 0x3aa0ff));
    if (moveTool.origin) moveTool.group.add(meas3dLine(moveTool.origin, moveTool.hover.p, 0xffaa00));
  }
  const d = moveToolDelta();
  if (moveTool.ghost && d && moveTool.origin) moveTool.ghost.position.copy(moveTool.origin).add(d);
  if (d && cx != null) moveToolReadout(cx, cy, d);
  else moveToolReadoutHide();
  markRenderDirty();
}

function moveToolCommit(deltaOverride) {
  const d = deltaOverride || moveToolDelta();
  if (!d || !moveTool.nodes.length) return;
  if (moveTool.nodes.length === 1) handleElasticMove(moveTool.nodes[0], d);
  else handleElasticMove({ uids: moveTool.nodes.map((n) => String(n.uid)) }, d);
  moveTool.origin = null;
  moveTool.hover = null;
  moveTool.stage = 'origin';
  moveToolGhostClear();
  moveToolDraw();
  setStats('перемещение: сдвиг применён');
}

function moveToolPopupClose() {
  if (moveTool.popup) { moveTool.popup.remove(); moveTool.popup = null; }
}

function moveToolNumericInput() {
  moveToolPopupClose();
  const d = moveToolDelta() || new THREE.Vector3();
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:400;background:var(--bv-bg-raised);border:1px solid var(--bv-accent);'
    + 'border-radius:var(--bv-r-sm);padding:6px 10px;font:var(--bv-fs) var(--bv-font-ui);color:var(--bv-ink);box-shadow:var(--bv-shadow-2)';
  const [mx, my] = moveTool.lastXY || [200, 200];
  box.style.left = (mx + 16) + 'px';
  box.style.top = (my + 14) + 'px';
  const f1 = (v) => Math.round(v * 10) / 10;
  box.innerHTML = '<span style="color:var(--bv-ink-2)">Смещение Δ</span> '
    + ['X', 'Y', 'Z'].map((ax, i) =>
      '<label style="margin-left:6px">' + ax + ' <input type="number" step="0.1" style="width:64px;background:var(--bv-bg-control);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-xs);color:var(--bv-ink);padding:2px 5px" value="' + f1([d.x, d.y, d.z][i]) + '"/></label>').join('')
    + ' <span style="color:var(--bv-ink-3)">мм · Enter — применить, Esc — отмена</span>';
  document.body.appendChild(box);
  moveTool.popup = box;
  const inputs = [...box.querySelectorAll('input')];
  inputs[0].focus(); inputs[0].select();
  const apply = () => {
    const vals = inputs.map((inp) => evalNumericField(inp.value, 0));
    moveToolPopupClose();
    if (vals.some((v) => v == null)) { setStats('перемещение: неверные значения'); return; }
    moveToolCommit(new THREE.Vector3(vals[0], vals[1], vals[2]));
    if (moveTool.on) setStats('перемещение: укажите стартовую точку следующего сдвига (Esc — выход)');
  };
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') apply();
    else if (e.key === 'Escape') moveToolPopupClose();
    else if (e.key === 'Tab') {
      e.preventDefault();
      const i = inputs.indexOf(document.activeElement);
      const nx = inputs[(i + (e.shiftKey ? -1 : 1) + inputs.length) % inputs.length];
      if (nx) { nx.focus(); nx.select(); }
    }
  });
}

function moveToolSetOn(on) {
  if (on && !pickedNodes().length) { setStats('Перемещение: сначала выделите элемент'); return; }
  moveToolPopupClose();
  moveToolGhostClear();
  moveTool.on = !!on;
  moveTool.stage = 'origin';
  moveTool.origin = null;
  moveTool.hover = null;
  meas3dClearGroup(moveTool.group);
  moveToolReadoutHide();
  if (moveTool.on) {
    moveTool.nodes = pickedNodes();
    moveTool.snapCache = st.modelGroup ? collectSnapPoints(st.modelGroup, THREE) : null;
    renderer.domElement.style.cursor = 'crosshair';
    controls.enableRotate = false;   // зум/панорама остаются доступны
    elasticHandles.hide();           // gumball на время перемещения скрыт и неактивен
    if (contourHandles) contourHandles.hide();
    setStats('Перемещение: кликните стартовую точку (снап к углам/серединам/центрам) — затем точку назначения; Tab — ввод смещения');
  } else {
    renderer.domElement.style.cursor = '';
    controls.enableRotate = true;
    refreshElasticHandles();         // вернуть gumball под текущее выделение
    setStats('Перемещение: выключено');
  }
  markRenderDirty();
}

// клики перемещения — capture на окне (как измерение): клик <6px — точка.
// Цель — не строго canvas: поверх него лежат прозрачные оверлеи (скрипты),
// клик по 3D всё равно должен работать; отсекаем только интерактивные зоны.
const moveToolOnCanvas = (e) => {
  if (e.target === renderer.domElement) return true;
  const r = renderer.domElement.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false;
  return !(e.target.closest && e.target.closest('input, select, textarea, button, .phead'));
};
window.addEventListener('pointerdown', e => {
  if (!moveTool.on || e.button !== 0 || !moveToolOnCanvas(e)) return;
  moveTool.down = { x: e.clientX, y: e.clientY, stage: moveTool.stage };
  // рамка выделения на этот клик не должна стартовать (Shift — панорама, её не блокируем)
  if (!e.shiftKey) e.stopPropagation();
}, true);
window.addEventListener('pointermove', e => {
  if (!moveTool.on || !moveToolOnCanvas(e)) return;
  moveTool.lastXY = [e.clientX, e.clientY];
  moveTool.ortho = !!e.shiftKey;
  // подсветка и на выборе стартовой точки (origin), и на ведении (drag)
  moveTool.hover = moveToolPointAt(e.clientX, e.clientY);
  moveToolDraw(e.clientX, e.clientY);
}, true);
window.addEventListener('pointerup', e => {
  if (!moveTool.on || e.button !== 0 || !moveTool.down || !moveToolOnCanvas(e)) return;
  const moved = Math.hypot(e.clientX - moveTool.down.x, e.clientY - moveTool.down.y);
  const downStage = moveTool.down.stage;
  moveTool.down = null;
  if (moveTool.popup) return;
  // отпускание после драга в стадии назначения — применяем по точке отпускания
  if (downStage === 'drag' && moveTool.stage === 'drag') {
    e.stopPropagation();
    e.preventDefault();
    const pt = moveToolPointAt(e.clientX, e.clientY);
    if (pt) { moveTool.hover = pt; moveToolCommit(); }
    return;
  }
  if (moved > 6) return;
  const pt = moveToolPointAt(e.clientX, e.clientY);
  if (!pt) return;
  e.stopPropagation();
  e.preventDefault();
  if (moveTool.stage === 'origin') {
    moveTool.origin = pt.p;
    moveTool.hover = pt;
    moveTool.stage = 'drag';
    moveToolGhostBuild();
    moveToolDraw(e.clientX, e.clientY);
    setStats('Перемещение: стартовая точка' + (pt.snap ? ' (снап: ' + pt.snap + ')' : '') + ' — укажите назначение (Tab — числа, Esc — отмена)');
  } else {
    moveTool.hover = pt;
    moveToolCommit();
  }
}, true);
window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    e.preventDefault();
    moveToolSetOn(!moveTool.on);
    return;
  }
  if (!moveTool.on) return;
  if (moveTool.popup) return;                     // у попапа свой keydown
  if (e.key === 'Escape') {
    e.stopPropagation();
    e.preventDefault();
    if (moveTool.stage === 'drag') {
      moveTool.origin = null; moveTool.hover = null; moveTool.stage = 'origin';
      moveToolGhostClear();
      moveToolDraw();
      setStats('Перемещение: точка назначения отменена — укажите стартовую');
    } else moveToolSetOn(false);
  } else if (e.key === 'Tab' && moveTool.stage === 'drag') {
    e.preventDefault();
    moveToolNumericInput();
  } else if (e.key === 'Enter' && moveTool.stage === 'drag') {
    e.preventDefault();
    moveToolCommit();
    if (moveTool.on) setStats('Перемещение: укажите стартовую точку следующего сдвига (Esc — выход)');
  }
}, true);

// клики измерения — в capture на окне: раньше orbit/marquee/gumball на канвасе.
// Дистанция клика <6px — это постановка точки, а не вращение/рамка.
window.addEventListener('pointerdown', e => {
  if (!meas3d.on || e.button !== 0 || e.target !== renderer.domElement) return;
  meas3d.down = { x: e.clientX, y: e.clientY };
}, true);
window.addEventListener('pointerup', e => {
  if (!meas3d.on || e.button !== 0 || !meas3d.down || e.target !== renderer.domElement) return;
  const moved = Math.hypot(e.clientX - meas3d.down.x, e.clientY - meas3d.down.y);
  meas3d.down = null;
  if (moved > 6) return;
  e.stopPropagation();
  e.preventDefault();
  meas3dClick(e.clientX, e.clientY);
}, true);
window.addEventListener('pointermove', e => {
  if (!meas3d.on || e.target !== renderer.domElement) return;
  meas3d.hover = meas3dPointAt(e.clientX, e.clientY);
  meas3dDrawPreview();
}, true);
window.addEventListener('keydown', e => {
  if (!meas3d.on || e.key !== 'Escape') return;
  e.stopPropagation();
  if (meas3d.pts.length) {
    meas3d.pts = [];
    meas3d.hover = null;
    meas3dDrawPreview();
    setStats('измерение: пара отменена');
  } else meas3dSetOn(false);
}, true);
controls.addEventListener('change', meas3dUpdateScales);

/**
 * Пересобрать сцену из текущей модели (после правки модели на месте).
 * В отличие от loadModel — НЕ трогает историю и выделение.
 */
function rebuildScene() {
  if (!st.currentModel) return;
  bumpHoverScene();
  markRenderDirty();
  validateFurniture(st.currentModel.root);
  disposeEdgesCache(); // геометрии старой сцены умирают — кэш рёбер вслед за ними
  // Новый документ (Создать/Закрыть) начинается с st.modelGroup = null — выше
  // был ранний выход, и сцена скрипта, построившего панели в пустом документе,
  // не собиралась вовсе: «панели построены», а канвас пуст.
  if (st.modelGroup) {
    scene.remove(st.modelGroup);
    st.modelGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    disposeSubtreeMaterials(st.modelGroup); // per-node клоны (tex/draft/покрытие/пунктир) — perf3d(d)
  }
  st.modelGroup = buildScene(st.currentModel, scene);
  // Записи objByUid указывали на объекты УДАЛЁННОЙ сцены: выделение, наведение и
  // манипулятор работали по мёртвым объектам — подсветка не видна, правки не
  // появлялись. Регистрируем только новую сцену.
  objByUid.clear();
  st.modelGroup.traverse(o => { if (o.userData.node && o.userData.node.uid && !objByUid.has(uk(o.userData.node.uid))) objByUid.set(uk(o.userData.node.uid), o); });
  stampSceneSignatures(st.modelGroup);
  // Новая сцена собрана с базовыми материалами: без этого после скрипта,
  // установки фурнитуры или отката текстуры пропадали до перезагрузки страницы.
  applyMaterialTextures(st.modelGroup).catch(() => {});
  clearHoverObject(); hoverUid = null;       // hover ссылался на старую сцену
  applyDraft();
  clearDraftHover();         // маркеры наведения инструмента построений — к старой сцене
  rerenderTree();
  buildAllBrep(true);
  // НОВАЯ СЦЕНА — СТАРЫЙ РЕЖИМ И ВЫДЕЛЕНИЕ (§render3d-plan R1, инвариант 3):
  // без этого меши после скрипта/отката построены с «заводскими» материалами,
  // а window.__picked ссылается на мёртвые объекты.
  applyViewMode();
  const sels = getSelected();
  if (sels.length) selectByUids(sels, { silent: true });
  refreshElasticHandles();   // манипулятор должен соответствовать новой сцене
  if (gpuPicker) gpuPicker.invalidateCache();
}

/**
 * Единый вид узла панели независимо от источника (файл/скрипт): недостающие
 * поля досчитываются как в адаптере .b3d (gsize := габарит контура, z =
 * толщина; visible/front/tex — дефолты носителей). Панели из файлов и из
 * скриптов — одни сущности и не должны отличаться структурно.
 */
function normalizePanelFields(root) {
  if (!root) return;
  const walk = (n) => {
    if (!n) return;
    if (n.visible === undefined) n.visible = 1;
    if (n.panel && n.type !== 'block') {
      const p = n.panel;
      if (p.front === undefined) p.front = 2;
      if (p.tex === undefined) p.tex = 0;
      if (p.contour) {
        const cb = contourBBox(p.contour);
        if (cb && isFinite(cb.x0)) {
          p.contourBB = { x0: cb.x0, y0: cb.y0, x1: cb.x1, y1: cb.y1 };
          n.gsize = {
            x: round3(cb.x1 - cb.x0), y: round3(cb.y1 - cb.y0),
            z: Math.abs(Number(p.thickness) || 0),
          };
        }
      }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
}

/**
 * Точечно привести сцену к новому дереву модели (скрипт, откат истории).
 * Пересобираются только добавленные/изменённые узлы, BREP — только их панели;
 * остальная сцена (и её BREP) остаётся на месте.
 */
function syncSceneModel(root) {
  if (!st.currentModel || !root) return false;
  bumpHoverScene();
  markRenderDirty();
  st.currentModel.root = root;
  normalizePanelFields(root);
  validateFurniture(root);
  st.currentModel.stats = statsFromTree(root);
  if (!st.modelGroup) { rebuildScene(); return true; }
  const res = syncSceneTree(root, st.modelGroup, objByUid);
  if (!res.ok) { rebuildScene(); return true; }
  st.modelGroup = res.group;
  for (const uid of res.removed) { brepByUid.delete(uk(uid)); brepDispose(uid).catch(() => {}); }
  for (const node of res.panels) {
    const o = objByUid.get(uk(node.uid));
    const mesh = meshOf(o);
    if (!mesh) continue;
    brepByUid.delete(uk(node.uid));
    brepDispose(node.uid).catch(() => {});
    brepMesh(mesh, node).catch(e => logError('BREP', e.message, (node.artPos || '') + ' ' + (node.name || '')));
  }
  applyDraft();
  clearDraftHover();
  rerenderTree();
  refreshElasticHandles();
  if (res.added.length || res.rebuilt.length || res.removed.length) {
    setStats('точечная пересборка: +' + res.added.length + ' / ~' + res.rebuilt.length + ' / −' + res.removed.length);
  }
  return true;
}

/**
 * ТОЧЕЧНОЕ обновление сцены по планам эластичного ресайза.
 *
 * Геометрию меняют только растянутые панели и выросшие рамки — у них
 * пересобираются объект и BREP. Остальные узлы лишь сдвинулись — обновляется
 * трансформ группы. Остальная сцена и её brep НЕ трогаются: полная
 * пересборка пересчитывала brep ВСЕХ панелей (секунды на больших моделях)
 * и «всплывала» скрытые элементы.
 */
function applyPlansToScene(plans) {
  const list = (plans || []).filter(Boolean);
  if (!list.length) return;
  markRenderDirty();
  const geom = new Set(), moved = new Set();
  for (const plan of list) {
    const c = planChangedNodes(plan);
    for (const k of c.geom) geom.add(k);
    for (const k of c.moved) moved.add(k);
    // РАЗМЕРЫ (управляющий размер): изменилась длина/значение ⇒ объект
    // размера (линия + подпись) перестраивается, иначе подпись остаётся старой
    for (const d of (plan.dims || [])) geom.add(String(d.uid));
  }
  const panels = [];
  const touched = [];
  for (const plan of list) {
    for (const n of (plan.tree ? plan.tree.nodes : [])) {
      const key = String(n.uid);
      const node = n.node;
      if (!node) continue;
      if (geom.has(key)) {
        const fresh = rebuildNodeInPlace(node, objByUid);
        if (fresh && node.panel) panels.push({ node, mesh: meshOf(fresh) });
        if (fresh) touched.push(node);
      } else if (moved.has(key)) {
        const o = objByUid.get(key);
        if (o) { syncNodeTransform(o, node); touched.push(node); }
      }
    }
  }
  // §L14: операнд CSG сдвинулся/перестроился — булев результат устарел,
  // пересчитываем его (внешний CSG-предок каждого затронутого узла)
  refireCsgResults(touched, objByUid);
  // BREP — только у изменившихся панелей, в фоне (геометрия уже в сцене)
  for (const p of panels) {
    if (!p.mesh) continue;
    brepDispose(p.node.uid).catch(() => {});
    brepMesh(p.mesh, p.node).catch(e => logError('BREP', e.message, (p.node.artPos || '') + ' ' + (p.node.name || '')));
  }
  applyDraft();
  rerenderTree();
  setStats('точечная пересборка: ' + panels.length + ' пан.');
}

/**
 * Снимок поддерева блока для отката ресайза.
 * Снимются ТОЛЬКО изменяемые поля (pos, контур, габариты, плоскости) —
 * объекты узлов и их дети сохраняют идентичность (иначе план перестаёт
 * ссылаться на живые узлы после отката).
 */
function snapshotElasticTree(plan) {
  const out = [];
  for (const n of ((plan && plan.tree && plan.tree.nodes) || [])) {
    const nd = n.node;
    if (!nd || nd.uid === undefined) continue;
    out.push({
      node: nd,
      pos: nd.pos ? { ...nd.pos } : null,
      contour: nd.panel && nd.panel.contour ? JSON.stringify(nd.panel.contour) : null,
      holes: nd.panel && nd.panel.holes ? JSON.stringify(nd.panel.holes) : null,
      cuts: nd.panel && nd.panel.cuts ? JSON.stringify(nd.panel.cuts) : null,
      gsize: nd.gsize ? { ...nd.gsize } : null,
      gmin: nd.gmin ? { ...nd.gmin } : null,
      gmax: nd.gmax ? { ...nd.gmax } : null,
      body: nd.body ? JSON.parse(JSON.stringify(nd.body)) : null,
      planes: nd.elastic && nd.elastic.planes ? JSON.parse(JSON.stringify(nd.elastic.planes)) : null,
    });
  }
  return out;
}
/**
 * Снимок по нескольким планам сразу (ресайз по 2-3 осям одним действием):
 * узлы собираются из всех планов, повторы отбрасываются.
 */
function snapshotElasticPlans(plans) {
  const out = [];
  const seen = new Set();
  for (const plan of plans || []) {
    for (const s of snapshotElasticTree(plan)) {
      const k = String(s.node.uid);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

/** Откат поддерева блока к снимку. */
function restoreElasticTree(snap) {
  for (const s of snap || []) {
    const nd = s.node;
    if (s.pos) nd.pos = { ...s.pos };
    if (s.contour && nd.panel) nd.panel.contour = JSON.parse(s.contour);
    if (s.holes && nd.panel) nd.panel.holes = JSON.parse(s.holes);
    if (s.cuts && nd.panel) nd.panel.cuts = JSON.parse(s.cuts);
    if (s.gsize) nd.gsize = { ...s.gsize };
    if (s.gmin) nd.gmin = { ...s.gmin };
    if (s.gmax) nd.gmax = { ...s.gmax };
    if (s.body) nd.body = JSON.parse(JSON.stringify(s.body));
    if (s.planes && nd.elastic) nd.elastic.planes = JSON.parse(JSON.stringify(s.planes));
  }
}

const raycaster = new THREE.Raycaster();
let downX = 0, downY = 0, downBtn = 0;

// ── ON-DEMAND РЕНДЕР (§render3d-plan R4): источники dirty-флага ──
// Камера (орбита/зум/панорама/flyTo), любое движение/нажатие над канвасом
// (hover, рамка, манипулятор, режимы инструментов).
controls.addEventListener('change', markRenderDirty);

renderer.domElement.addEventListener('pointerdown', () => markRenderDirty());
renderer.domElement.addEventListener('pointermove', () => markRenderDirty());
renderer.domElement.addEventListener('wheel', () => markRenderDirty(), { passive: true });

// ── РАМКА ВЫБОРА (§render3d-plan R2): ЛКМ-драг с пустого места ──
// ЛКМ на объекте — орбита (как было); ЛКМ на пустоте — рамка (окно при
// драге слева-направо, пересечение — справа-налево). Перехват в capture-фазе
// ДО OrbitControls: если рамка началась — вращение на этот жест отключается.
let marquee = null;
const marqueeEl = document.createElement('div');
marqueeEl.className = 'marquee';
marqueeEl.style.display = 'none';
document.body.appendChild(marqueeEl);

/**
 * Экранные пороги рейкаста для линий/точек: three берёт params.Line.threshold
 * в МИРОВЫХ единицах (дефолт 1мм) — на отдалении линию/мелкий элемент вообще
 * невозможно кликнуть. Порог = ~6px на глубине цели камеры.
 */
function syncPickThresholds() {
  const cam = st.activeCam;
  if (!cam) return;
  const r = renderer.domElement.getBoundingClientRect();
  const hPx = Math.max(1, r.height);
  let wpp;
  if (cam.isOrthographicCamera) wpp = (cam.top - cam.bottom) / (cam.zoom || 1) / hPx;
  else {
    const d = controls.target ? cam.position.distanceTo(controls.target) : 1000;
    wpp = 2 * d * Math.tan(((cam.fov || 50) * Math.PI / 180) / 2) / hPx;
  }
  const t = Math.max(0.25, 6 * wpp);
  raycaster.params.Line.threshold = t;
  raycaster.params.Points.threshold = t;
}

function pickSolidAt(clientX, clientY) {
  if (!st.modelGroup) return null;
  syncPickThresholds();
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, st.activeCam);
  // Быстрый путь: используем кэш пикаемых мешей из gpuPicker (без обхода 3185 линий)
  let hits;
  if (gpuPicker && gpuPicker._cacheRoot === st.modelGroup && gpuPicker._cachePick) {
    const objs = [];
    for (let i = 0; i < gpuPicker._cachePick.length; i++) objs.push(gpuPicker._cachePick[i][0]);
    hits = raycaster.intersectObjects(objs, false);
  } else {
    hits = raycaster.intersectObject(st.modelGroup, true);
  }
  return hits.find(h => {
    const nd = h.object.userData && h.object.userData.node;
    return nd && !h.object.userData.op && !h.object.userData.issue
      && !h.object.userData.edge && !h.object.userData.edgeLayer
      && kindOfNode(nd) === NODE_KIND.SOLID && isShown(h.object);
  }) || null;
}

/**
 * Клик-допуск для мелких элементов: точный рейкаст промахнулся — берём объект,
 * чья экранная рамка (проекция bbox) ближе всего к курсору (в пределах ~10px).
 * При равенстве — меньшая площадь рамки (тонкая линия/мелкий крепёж важнее
 * большой панели позади), затем ближайшая глубина. Только клик, не hover.
 */
function pickNearAt(clientX, clientY) {
  if (!st.modelGroup) return null;
  const cam = st.activeCam;
  const r = renderer.domElement.getBoundingClientRect();
  const pt = new THREE.Vector3();
  const box = new THREE.Box3();
  let best = null, bestScore = Infinity, bestArea = Infinity, bestDepth = Infinity;
  st.modelGroup.traverse(o => {
    const ud = o.userData;
    if (!ud || !ud.node || ud.op || ud.issue || ud.edgeLayer) return;
    if (!(o.isMesh || o.isLine || o.isPoints) || !isShown(o)) return;
    box.setFromObject(o);
    if (box.isEmpty()) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, behind = false, depth = Infinity;
    for (let i = 0; i < 8; i++) {
      pt.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
      if (pt.z > 1) { behind = true; break; }
      const sx = r.left + (pt.x * 0.5 + 0.5) * r.width;
      const sy = r.top + (-pt.y * 0.5 + 0.5) * r.height;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
      if (pt.z < depth) depth = pt.z;
    }
    if (behind) return;
    const dx = clientX < minX ? minX - clientX : clientX > maxX ? clientX - maxX : 0;
    const dy = clientY < minY ? minY - clientY : clientY > maxY ? clientY - maxY : 0;
    const score = Math.hypot(dx, dy);
    const area = (maxX - minX) * (maxY - minY);
    if (score < bestScore - 0.001
      || (Math.abs(score - bestScore) <= 0.001 && (area < bestArea - 1 || (Math.abs(area - bestArea) <= 1 && depth < bestDepth)))) {
      best = o; bestScore = score; bestArea = area; bestDepth = depth;
    }
  });
  return bestScore <= 10 ? best : null;
}

// ── СЕЧЕНИЕ: drag ручки плоскости (§render3d-plan R3) ──
// Ручка тянется вдоль оси сечения; плоскость драга фиксирована на старте,
// сдвиг точки пересечения луча с ней → % слайдера secoff.
let secDrag = null;
function secRayAt(clientX, clientY) {
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, st.activeCam);
  return raycaster.ray.clone();
}
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button !== 0 || sketchMode || !secOn || !secHandle || !secHandle.visible) return;
  const ray = secRayAt(e.clientX, e.clientY);
  const hit = raycaster.intersectObject(secHandle, true)[0];
  if (!hit) return;
  const axis = secAxis;
  const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  // Плоскость драга содержит ОСЬ сечения (не сама секущая плоскость — на ней
  // координата оси не меняется): нормаль = axis × взгляд камеры.
  const camDir = new THREE.Vector3();
  st.activeCam.getWorldDirection(camDir);
  let pn = new THREE.Vector3().crossVectors(n, camDir);
  if (pn.lengthSq() < 1e-4) pn = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0));
  pn.normalize();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(pn, secHandle.position);
  const startPt = new THREE.Vector3();
  if (!ray.intersectPlane(plane, startPt)) return;
  const box = new THREE.Box3().setFromObject(st.modelGroup);
  const half = box.isEmpty() ? 1 : box.getSize(new THREE.Vector3())[axis] / 2;
  secDrag = { axis, plane, startPt, startVal: +document.getElementById('secoff').value, half };
  controls.enableRotate = false;
}, true);

renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button !== 0 || sketchMode || marquee || secDrag) return;
  if (edgeBrush || edgePicker.active() || furnPlacer.active() || elasticHandles.blockSelect) return;
  if (scriptsRt.actionState && scriptsRt.actionState() && scriptsRt.actionState().open) return;
  if (pickSolidAt(e.clientX, e.clientY)) return;        // на объекте — обычная орбита
  marquee = { x0: e.clientX, y0: e.clientY, additive: !!(e.ctrlKey || e.shiftKey) };
  controls.enableRotate = false;
}, true);

function marqueeEntries() {
  const out = [];
  if (!st.modelGroup) return out;
  const w = innerWidth, h = innerHeight;
  for (const [uid, o] of objByUid) {
    const nd = o.userData && o.userData.node;
    if (!nd || !isShown(o)) continue;
    if (kindOfNode(nd) !== NODE_KIND.SOLID) continue;  // чертёжные/спрайты мимо рамки
    // Только узлы с СОБСТВЕННОЙ геометрией (не контейнеры: корень, блок,
    // схема). Раньше рамка «пересечение» ловила bbox группы/корня и выделяла
    // её целиком, даже если в рамке не было ни одной детали.
    // Геометрию ищем РЕКУРСИВНО: у фурнитуры тело/сверления лежат внутри
    // группы `furniture-body`, а не прямыми детьми объекта узла.
    const own = [];
    const collectOwn = (obj) => {
      for (const d of obj.children || []) {
        const dn = d.userData && d.userData.node;
        if (dn && dn !== nd) continue; // чужой узел (дочерний блок/панель/крепёж)
        if (d.geometry && (d.isMesh || d.isLine || d.isLineSegments || d.isSprite)
          && !(d.userData && (d.userData.op || d.userData.issue || d.userData.edge || d.userData.edgeLayer))
          && isShown(d)) own.push(d);
        collectOwn(d);
      }
    };
    collectOwn(o);
    if (!own.length) continue;
    // Экранная проекция настоящих боксов мешей узла (повёрнутых!), а не
    // мирового AABB дерева: тонкая/повёрнутая панель не даёт ложных попаданий.
    const polys = projectObjectsPolys(own, st.activeCam, w, h);
    if (polys.length) out.push({ uid: String(uid), polys });
  }
  return out;
}

function marqueeFinish(e) {
  const m = marquee;
  marquee = null;
  controls.enableRotate = true;
  marqueeEl.style.display = 'none';
  const moved = Math.abs(e.clientX - m.x0) + Math.abs(e.clientY - m.y0);
  if (moved <= 4 || !st.modelGroup) {
    // клик по пустоте — снять всё (как обычный клик в пустоту)
    clearSelOp(); highlight(null); showInfo(null); treeHighlight(treeEl, null); refreshHiddenBox();
    return;
  }
  const rect = marqueeRect(m.x0, m.y0, e.clientX, e.clientY);
  const uids = selectByMarquee(marqueeEntries(), rect, m.additive, getSelected());
  selectByUids(uids);
  setStats(rect.window ? `рамка (окно): выбрано ${uids.length}` : `рамка (пересечение): выбрано ${uids.length}`);
}

renderer.domElement.addEventListener('pointerdown', e => { if (sketchMode) return; downX = e.clientX; downY = e.clientY; downBtn = e.button; });
renderer.domElement.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
// нативное меню выключено везде, кроме полей ввода (иначе всплывает поверх нашего)
document.addEventListener('contextmenu', e => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  e.preventDefault();
});
let lastCanvasClick = null;
// ── PREHIGHLIGHT (§render3d-plan R2): подсветка объекта под курсором ──
let hoverUid = null, hoverT = 0;
// perf3d(b): кэш пика по подписи (пиксель × камера × версия сцены) — при
// неизменном ключе повторный пик пропускаем вовсе; версию поднимают
// пересборки сцены (rebuildScene/clearModel/loadModel/syncSceneModel).
let hoverCacheKey = null, hoverSceneVer = 0;
function bumpHoverScene() { hoverSceneVer++; hoverCacheKey = null; }
function hoverCamSig() {
  const c = st.activeCam;
  if (!c) return '';
  const p = c.position, q = c.quaternion;
  return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, c.zoom || 1, c.fov || 0].map(v => (+v).toFixed(3)).join(',');
}
const stHoverEl = document.getElementById('stHover');
function setHoverObj(obj, uid, name) {
  if (uid !== hoverUid) {
    clearHoverObject();
    hoverUid = uid || null;
    if (obj) setHoverObject(obj);
    renderer.domElement.style.cursor = obj ? 'pointer' : '';
    markRenderDirty();
  }
  if (stHoverEl) stHoverEl.textContent = name ? '· ' + name : '';
}
let hoverSeq = 0;
async function maybeHover(e) {
  if (fastOn) return; // «Быстрый»: рейкаст наведения отключён (§render3d-plan R4)
  const now = performance.now();
  if (now - hoverT < 60) return;                      // троттлинг рейкаста
  hoverT = now;
  const ok = hoverAllowed({
    sketchMode, edgeBrush, edgePickerActive: edgePicker.active(),
    furnPlacerActive: furnPlacer.active(), buttons: e.buttons,
    marquee: !!marquee, elasticBlockSelect: elasticHandles.blockSelect,
    actionOpen: !!(scriptsRt.actionState && scriptsRt.actionState() && scriptsRt.actionState().open),
  });
  if (!ok || !st.modelGroup) { if (hoverUid !== null) setHoverObj(null, null, ''); return; }
  const key = hoverPickKey(e.clientX, e.clientY, hoverCamSig(), hoverSceneVer);
  if (!hoverPickNeeded(hoverCacheKey, key)) return;      // сцена/курсор стоят — пик уже был
  hoverCacheKey = key;
  // perf3d(b): сначала GPU-id проход (O отрисовок, без перебора треугольников);
  // успешный проход по фону (lastOk) — объекта нет, рейкаст не нужен. Полный
  // рейкаст остаётся только фолбэком на ошибку GPU-прохода. На WebGPU проход
  // асинхронный (pickAtAsync, ~1 кадр): seq-токен отсекает устаревшие ответы.
  const seq = ++hoverSeq;
  let hitObj = null, nd = null;
  if (gpuPicker) {
    const guid = await gpuPicker.pickAtAsync(e.clientX, e.clientY, st.activeCam, renderer.domElement);
    if (seq !== hoverSeq) return;   // мышь/камера успели уйти — ответ устарел
    if (guid != null) {
      const grp = objByUid.get(uk(guid));
      const gnd = grp && grp.userData && grp.userData.node;
      if (gnd && kindOfNode(gnd) === NODE_KIND.SOLID && isShown(grp)) { hitObj = grp; nd = gnd; }
    } else if (gpuPicker.lastOk) {
      if (hoverUid !== null) setHoverObj(null, null, '');
      return;
    }
  }
  if (!nd) {
    const hit = pickSolidAt(e.clientX, e.clientY);
    if (!hit) { if (hoverUid !== null) setHoverObj(null, null, ''); return; }
    hitObj = hit.object; nd = hit.object.userData.node;
  }
  const uid = String(nd.uid);
  if (uid === hoverUid) return;
  const group = objByUid.get(uk(uid));
  setHoverObj(group || hitObj, uid, (nd.artPos || '') + ' ' + (nd.name || ''));
}
renderer.domElement.addEventListener('pointermove', e => {
  if (secDrag) {
    const pt = new THREE.Vector3();
    if (secRayAt(e.clientX, e.clientY).intersectPlane(secDrag.plane, pt)) {
      const d = pt[secDrag.axis] - secDrag.startPt[secDrag.axis];
      const v = Math.max(-100, Math.min(100, secDrag.startVal + (d / secDrag.half) * 100));
      document.getElementById('secoff').value = Math.round(v);
      updateSection();
    }
    return;
  }
  if (marquee) {
    const x0 = Math.min(marquee.x0, e.clientX), y0 = Math.min(marquee.y0, e.clientY);
    const x1 = Math.max(marquee.x0, e.clientX), y1 = Math.max(marquee.y0, e.clientY);
    marqueeEl.style.display = 'block'; // '' возвращал CSS display:none — рамка была невидима
    marqueeEl.style.left = x0 + 'px'; marqueeEl.style.top = y0 + 'px';
    marqueeEl.style.width = (x1 - x0) + 'px'; marqueeEl.style.height = (y1 - y0) + 'px';
    marqueeEl.classList.toggle('crossing', e.clientX < marquee.x0 || e.clientY < marquee.y0);
    return;
  }
  if (edgeBrush) hoverEdgeBrush(e);
  else if (edgePicker.active()) edgePicker.hover({ x: e.clientX, y: e.clientY });
  else if (furnPlacer.active()) { furnPlacer.hover(e.clientX, e.clientY); return; }
  else maybeHover(e);
  // Интерактивный Action: Pos3/Get3DObject + OnMove. Только когда операция
  // скрипта открыта; иначе маркер сразу снимаем.
  const aState = scriptsRt.actionState ? scriptsRt.actionState() : null;
  if (aState && aState.open && !sketchMode && !edgeBrush && !edgePicker.active()) {
    const hit = pickPointAt(e.clientX, e.clientY);
    const ptr = scriptsRt.actionPointer(hit);
    setActionMarker(ptr && ptr.open && ptr.showPoints ? ptr.point : null);
  } else {
    setActionMarker(null);
  }
});
renderer.domElement.addEventListener('pointerup', e => {
  hoverCacheKey = null;   // perf3d(b): после жеста сцена могла сдвинуться — пик заново
  if (secDrag) { secDrag = null; controls.enableRotate = true; return; }
  if (edgeBrush) {
    const moved0 = Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY);
    if (e.button === 0 && moved0 <= 4) {
      const hit = edgeMeshAt(e.clientX, e.clientY);
      if (hit) { applyEdgeBrushAt(hit, e.altKey); hoverEdgeBrush(e); }
      else setStats('Кисть кромки: наведите на торец детали');
      return;
    }
    if (e.button === 2 && moved0 <= 4) { cancelEdgeBrush(); return; }
  }
  if (edgePicker.active()) {
    if (e.button === 0) edgePicker.click({ x: e.clientX, y: e.clientY });
    return; // во время GetEdge не менять выделение модели и не открывать меню
  }
  // F1: установка фурнитуры — ЛКМ фиксирует грань, ПКМ/Esc отменяет
  if (furnPlacer.active()) {
    const movedF = Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY);
    if (e.button === 0 && movedF <= 4) furnPlacer.click(e.clientX, e.clientY);
    else if (e.button === 2 && movedF <= 4) furnPlacer.cancel();
    return;
  }
  if (sketchMode) return;
  // Интерактивный Action.OnClick: клик принадлежит скрипту, выделение не меняем.
  {
    const aState = scriptsRt.actionState ? scriptsRt.actionState() : null;
    if (aState && aState.open) {
      const hit = pickPointAt(e.clientX, e.clientY);
      const act = scriptsRt.actionClick(hit);
      if (act && act.consumed) {
        setActionMarker(act.state && act.state.open && act.state.showPoints ? act.state.point : null);
        return;
      }
    }
  }
  if (marquee) { marqueeFinish(e); return; } // рамка выбора: точка/драг от пустого места
  if (elasticHandles.blockSelect) { lastCanvasClick = { x: e.clientX, y: e.clientY, blocked: 'blockSelect' }; return; }   // тянем ручку ресайза — не выбор
  const moved = Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY);
  if (e.button === 1 && moved <= 4) { showVMenu(e.clientX, e.clientY); return; } // СКМ-клик — выбор проекции (как в БАЗИС)
  if (e.button === 2 && moved <= 4) {
    // ПКМ по торцу → меню кромки (выделение не меняется; при мультивыборе
    // операции идут по всем выделенным деталям, §edges-plan K1/K2)
    const eHit = edgeMeshAt(e.clientX, e.clientY);
    if (eHit && eHit.object.userData.node && eHit.object.userData.node.panel) {
      const hitNode = eHit.object.userData.node;
      const sel = getSelected().map(findNode).filter(n => n && n.panel);
      const list = sel.length ? sel : [hitNode];
      if (!list.includes(hitNode)) list.unshift(hitNode);
      openEdgeMenu({
        x: e.clientX, y: e.clientY,
        edge: eHit.edge || eHit.object.userData.edge,
        nodes: list,
        api: {
          pickEdgeMaterial: () => openMaterialPicker({ type: '3', title: 'Кромка' }),
          histOp,
          refreshNodeEdges,
          setStats,
        },
      });
      return;
    }
    canvasMenu(e.clientX, e.clientY);
    return;
  } // ПКМ-клик — контекстное меню
  if (e.button !== 0 || moved > 4) return; // drag = орбита, не выбор
  if (!st.modelGroup) return;
  const ndc = new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  syncPickThresholds();
  raycaster.setFromCamera(ndc, st.activeCam);
  const hits = raycaster.intersectObject(st.modelGroup, true);
  // клик по маркеру обработки → подсветить строку в таблице (двусторонняя связь)
  const opHit = hits.find(h => h.object.userData.op);
  if (opHit) {
    const { node, kind, idx } = opHit.object.userData.op;
    if (kind === 'hole' && selectHoleAt3D(node, idx, (e.ctrlKey || e.metaKey) ? 'ctrl' : e.shiftKey ? 'shift' : null)) return;
    selectOpRow(node, kind, idx);
    return;
  }
  // клик по подписи 3D-размера → ввод значения (управляющий размер)
  const dimHit = hits.find(h => h.object.userData.node && h.object.userData.node.type === 'size3d' && isShown(h.object));
  // клик по отверстию панели (аналитический пик сверлений, см. pickHoleAt) —
  // раньше размера: расстояния до его подписи больше, чем до оси сверла
  const pHit = hits.find(h => h.object.userData.node && h.object.userData.node.panel && isShown(h.object));
  if (pHit) {
    const pnode = pHit.object.userData.node;
    const idx = pickHoleAt(pnode, raycaster.ray);
    if (idx >= 0) {
      const mode = (e.ctrlKey || e.metaKey) ? 'ctrl' : e.shiftKey ? 'shift' : null;
      // присадка фурнитуры выбирается через крепёж, а не как отдельное отверстие
      if (selectHoleAt3D(pnode, idx, mode)) return;
    }
  }
  if (dimHit) {
    openDimInput(dimHit.object.userData.node, e.clientX, e.clientY);
    return;
  }
  let hit = hits.find(h => h.object.userData.node && isShown(h.object));
  if (!hit) {
    // точный рейкаст промахнулся по мелкому элементу/линии — экранный допуск
    const near = pickNearAt(e.clientX, e.clientY);
    if (near) hit = { object: near };
  }
  lastCanvasClick = { x: e.clientX, y: e.clientY, hit: hit ? String(hit.object.userData.node.uid) : null };
  if (!hit) {
    // клик в пустоту — снять всё (как в БАЗИС); clearSelOp вызовет showInfo(null) ниже сам
    clearSelOp();
    highlight(null);
    showInfo(null);
    treeHighlight(treeEl, null);
    refreshHiddenBox();
    return;
  }
  const uidRaw = hit.object.userData.node.uid;
  const uid = selDeep ? (topUid(uidRaw) || uidRaw) : uidRaw; // блок целиком или отдельный элемент
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    // Ctrl/Shift+клик — добавить/убрать из выбора (двусторонняя связь со структурой)
    const cur = new Set(getSelected().map(String));
    if (cur.has(String(uid))) cur.delete(String(uid)); else cur.add(String(uid));
    selectByUids([...cur]);
  } else {
    selectByUids([uid]);
  }
});

// ── РЕЖИМ ЧЕРТЕЖА ────────────────────────────────────────────────────────────
// Проекция сцены на плоскость детали по текущему повороту камеры (как в БАЗИС
// и в редакторе PartEdit): камера встаёт на нормаль панели, сторона — та же,
// что была до перехода (иначе чертёж вышел бы зеркальным), крен камеры
// сохраняется кратно 90°. Остальные детали скрыты. Esc — вернуть прежний вид.
let partDrawing = null;

/**
 * Открыть 2D-редактор для детали: грань выбирается по текущему положению
 * камеры (partVisibleFace). Режим чертежа 3D перед этим закрывается — у 2D-режима
 * своя камера, и проекция 3D на него не влияет.
 * @param {object} node узел-панель
 */
function editSketchFor(node) {
  if (!node || !node.panel) { setStats('чертёж — только для детали (панели)'); return false; }
  if (partDrawing) closePartDrawing();
  const face = partVisibleFace(node, st.currentModel && st.currentModel.root, st.activeCam, controls);
  openSketchFor(node, face);
  return true;
}

/**
 * Войти в режим чертежа для детали (панели).
 * @param {object} n узел-панель
 */
function openPartDrawing(n) {
  if (!n || !n.panel) { setStats('режим чертежа — только для детали (панели)'); return false; }
  if (partDrawing) closePartDrawing();
  const root = st.currentModel && st.currentModel.root;
  const basis = partBasis(n, root);
  const bounds = localBounds(n);
  const view = drawingView(basis, bounds, st.activeCam, controls, {
    orthoHalf: st.activeCam.isOrthographicCamera ? orthoHalf : 0,
  });
  const hidden = [];
  const tuid = String(n.uid);
  st.modelGroup.traverse(o => {
    const uid = o.userData.node && String(o.userData.node.uid);
    if (o.isMesh && uid && uid !== tuid && o.visible) { o.visible = false; hidden.push(o); }
  });
  const camSnap = captureCamera(st.activeCam, controls);
  applyCamera(st.activeCam, controls, view);
  partDrawing = { node: n, hidden, cam: camSnap, view };
  const name = n.name || ('деталь ' + n.uid);
  const h = document.getElementById('stHint');
  if (h) {
    h.textContent = 'Режим чертежа: ' + name + ' · Esc — выйти · ';
    // прямо из режима чертежа — 2D-редактор на видимой грани
    const b = document.createElement('button');
    b.className = 'stlink';
    b.type = 'button';
    b.textContent = 'Редактировать чертёж (2D)';
    b.title = 'Открыть 2D-редактор на грани, видимой по камере';
    b.addEventListener('click', () => editSketchFor(n));
    h.appendChild(b);
  }
  setStats('режим чертежа: ' + name);
  return true;
}

/** Выйти из режима чертежа: вернуть видимость и прежний вид. */
function closePartDrawing() {
  if (!partDrawing) return;
  partDrawing.hidden.forEach(o => { o.visible = true; });
  restoreCamera(st.activeCam, controls, partDrawing.cam);
  partDrawing = null;
  const h = document.getElementById('stHint');
  if (h) h.textContent = '';
  setStats('выход из режима чертежа');
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !partDrawing) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  e.preventDefault();
  closePartDrawing();
});

/* ═══════════════════════════════════════════════════════════════════════════
   РЕЖИМ ПОВОРОТА ПРОЕКЦИИ (подпроект C): 2D-слой ПОВЕРХ 3D-детали.
   Кадром 2D-редактора владеет камера 3D (ортокамера, развёрнутая на грань
   детали; крен — текущий, без разворотов). Изолированного 2D-редактора
   больше нет: все входы (даблклик, пункт меню, deep-link, MCP) ведут сюда.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Углы габарита детали в мире (8 углов) — для вписывания в кадр камеры. */
function worldCornersOfPanel(node) {
  const basis = partBasis(node, st.currentModel && st.currentModel.root);
  const b = localBounds(node);
  const t = Math.abs(node.panel.thickness) || 0;
  const out = [];
  for (const x of [b.minX, b.maxX])
    for (const y of [b.minY, b.maxY])
      for (const z of [0, t]) {
        out.push(basis.origin.clone()
          .addScaledVector(basis.u, x)
          .addScaledVector(basis.v, y)
          .addScaledVector(basis.n, z));
      }
  return out;
}

/**
 * Открыть 2D-режим для узла и грани — режим поворота проекции:
 * камера 3D встаёт на грань, чертёж ложится поверх самой детали.
 * @param {object} n узел-панель
 * @param {'top'|'bottom'} fname грань (пласть A / пласть B)
 */
function openSketchFor(n, fname) {
  if (!n || !n.panel || sketchMode) return;
  const face = fname === 'bottom' ? 'bottom' : 'top';
  const root = st.currentModel && st.currentModel.root;
  /* В 2D-режиме не нужно 3D-выделение: его материал и манипулятор
     перекрывали бы чертёж. Снимаем выбор до «призрака» панели. */
  if (getSelected().length) selectByUids([]);

  /* 1. КАМЕРА: ортографическая. Тип камеры и вид запоминаем — вернём при выходе. */
  const wasPerspective = !st.activeCam.isOrthographicCamera;
  if (wasPerspective) {
    ensureOrtho();
    st.activeCam = st.orthoCam;
    controls.object = st.orthoCam;
    viewGizmo.setCamera(st.activeCam);
  }
  const camSnap = captureCamera(st.activeCam, controls);
  const targetSnap = controls.target.clone();
  const frustumSnap = {
    left: st.activeCam.left, right: st.activeCam.right,
    top: st.activeCam.top, bottom: st.activeCam.bottom,
    zoom: st.activeCam.zoom, orthoHalf
  };

  /* 2. КАМЕРА НА ГРАНЬ: направление — по нормали грани, крен — текущий,
     сторона — по грани (иначе чертёж вышел бы зеркальным). */
  const basis = partBasis(n, root);
  const bounds = localBounds(n);
  const center = basis.origin.clone()
    .addScaledVector(basis.u, (bounds.minX + bounds.maxX) / 2)
    .addScaledVector(basis.v, (bounds.minY + bounds.maxY) / 2);
  const distance = Math.max(bounds.sizeX, bounds.sizeY, 1) * 3;
  const fc = faceCamera(basis, st.activeCam, controls, { face, target: center, distance });
  st.activeCam.position.copy(fc.position);
  st.activeCam.up.copy(fc.up);
  controls.target.copy(fc.target);
  st.activeCam.lookAt(fc.target);
  controls.update();

  /* 3. ИЗОЛЯЦИЯ ДЕТАЛИ — БЕЛЫЙ СПИСОК (Ф2а плана 2д-рефакторинга): видимой
     остаётся только поддерево целевой панели (призрак); всё прочее — меши
     фурнитуры, рёбра, вспомогательные линии, объекты без userData.node —
     скрыто. В hidden попадают только ранее видимые объекты — восстановление
     не включает то, что было скрыто до входа. */
  const hidden = [];
  const ghostMats = [];
  const tuid = String(n.uid);
  const belongsToTarget = o => {
    for (let p = o; p; p = p.parent) {
      const nd = p.userData && p.userData.node;
      if (nd) return String(nd.uid) === tuid;
    }
    return false;
  };
  st.modelGroup.traverse(o => {
    if (!belongsToTarget(o)) {
      if (o.visible && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) {
        o.visible = false;
        hidden.push(o);
      }
      return;
    }
    if (!(o.isMesh || o.isLine) || !o.material) return;
    const paint = m => {
      if (!m) return m;
      const g = m.clone();
      g.transparent = true;
      g.opacity = o.isMesh ? 0.04 : 0.12;
      g.depthWrite = false;
      if (g.emissive) g.emissive.setRGB(0, 0, 0);
      if (g.emissiveIntensity != null) g.emissiveIntensity = 0;
      g.needsUpdate = true;
      return g;
    };
    const orig = o.material;
    const ghost = Array.isArray(orig) ? orig.map(paint) : paint(orig);
    o.material = ghost;
    ghostMats.push({ o, orig, ghost });
  });
  sketchGhostState = { uid: tuid, items: ghostMats };
  /* Манипулятор и маркеры обработок — не часть детали: в 2D-режиме они
     перекрывали бы чертёж и перехватывали мышь. */
  opGumball = null;
  elasticHandles.hide();
  let overlayWasVisible = false;
  if (opOverlay) { overlayWasVisible = opOverlay.visible; opOverlay.visible = false; }
  let edgePickWasVisible = false;
  if (edgePickLine) { edgePickWasVisible = edgePickLine.visible; edgePickLine.visible = false; }

  /* 4. МОСТ УПРАВЛЕНИЯ КАДРОМ: им пользуется 2D-редактор (вписывание, зум,
     панорама, разворот на противоположную грань). Владелец камеры — 3D. */
  const corners = worldCornersOfPanel(n);
  const focus = center.clone();
  // Мировая рамка панели (а не только локальные n.pos/n.quat): у панелей в
  // повёрнутых модулях/блоках родитель тоже трансформирован.
  const invMat = new THREE.Matrix4().compose(basis.origin, basis.quat, new THREE.Vector3(1, 1, 1)).invert();
  const toPanelMm = w => { const p = w.clone().applyMatrix4(invMat); return { x: p.x, y: p.y }; };
  let baseHalf = 0;
  const canvasAspect = () => {
    const r = renderer.domElement.getBoundingClientRect();
    return Math.max(1e-6, (r.width || innerWidth) / Math.max(1, r.height || innerHeight));
  };
  const setHalf = h => {
    const a = canvasAspect();
    orthoHalf = h;
    st.activeCam.zoom = 1;
    st.activeCam.top = h; st.activeCam.bottom = -h;
    st.activeCam.left = -h * a; st.activeCam.right = h * a;
    st.activeCam.updateProjectionMatrix();
    st.activeCam.updateMatrixWorld(true);
  };
  const view3d = {
    camera: st.activeCam,
    half: () => orthoHalf,
    setHalf,
    target: () => controls.target.clone(),
    /** фрустум под текущий холст + ввод детали в зону чертежа */
    layout: (area, cw, ch) => {
      setHalf(orthoHalf);
      if (!baseHalf) {
        const r = fitCameraToBox(st.activeCam, controls, corners, area, cw, ch);
        if (r) { setHalf(r.half); baseHalf = r.half; }
      }
      /* Центр детали (фиксированная точка мира) входит в зону чертежа. */
      alignCameraToArea(st.activeCam, controls, area, cw, ch, focus);
    },
    /** вписать набор мировых точек в зону чертежа */
    fit: (cs, area, cw, ch) => {
      const r = fitCameraToBox(st.activeCam, controls, cs, area, cw, ch);
      if (r) { setHalf(r.half); baseHalf = r.half; }
      /* Фокус — середина ВПИСАННОГО габарита (r.target, фиксированная точка
         мира): панорама приводит её в центр зоны. Фокусом детали здесь
         нельзя — камера уехала бы вместе с ним, и кадр не сдвинулся бы. */
      alignCameraToArea(st.activeCam, controls, area, cw, ch, r ? r.target : null);
    },
    /** зум с сохранением точки под курсором */
    zoomAt: (px, py, factor, cw, ch) => {
      const r = zoomCameraAt(st.activeCam, controls, px, py, factor, cw, ch);
      if (r) setHalf(r.half);
    },
    /** панорама: сдвиг цели вдоль осей камеры (содержимое следует за курсором) */
    pan: (dx, dy, cw, ch) => {
      const k = 2 * orthoHalf / Math.max(1, ch);
      st.activeCam.updateMatrixWorld(true);
      const right = new THREE.Vector3().setFromMatrixColumn(st.activeCam.matrixWorld, 0).normalize();
      const up = new THREE.Vector3().setFromMatrixColumn(st.activeCam.matrixWorld, 1).normalize();
      const shift = right.multiplyScalar(-dx * k).add(up.multiplyScalar(dy * k));
      controls.target.add(shift);
      st.activeCam.position.add(shift);
      st.activeCam.lookAt(controls.target);
      st.activeCam.updateMatrixWorld(true);
      controls.update();
    },
    /** разворот на противоположную грань: взгляд на 180°, up сохраняется */
    flip: () => {
      const f = flipCamera(st.activeCam, controls);
      if (!f) return;
      st.activeCam.position.copy(f.position);
      st.activeCam.up.copy(f.up);
      st.activeCam.lookAt(f.target);
      controls.update();
    },
    /** состояние кадра для mode.view.state() */
    state: () => cameraState(st.activeCam, controls, toPanelMm, {
      halfW: baseHalf * canvasAspect(), halfH: baseHalf
    })
  };

  controls.enabled = false;
  sketchMode = openSketchMode(n, {
    renderer, editNode, face,
    camera3d: st.activeCam,
    view3d,
    world: { pos: basis.origin, quat: basis.quat },
    toast: msg => { const h = document.getElementById('stHint'); if (h) h.textContent = msg; },
    onDispose: () => {
      hidden.forEach(o => { o.visible = true; });
      if (deferredFurnitureAttach) { const f = deferredFurnitureAttach; deferredFurnitureAttach = null; f(); }
      const drop = g => {
        if (!g) return;
        if (Array.isArray(g)) g.forEach(x => x && x.dispose && x.dispose());
        else if (g.dispose) g.dispose();
      };
      ghostMats.forEach(({ o, orig, ghost }) => {
        if (o.userData.origMat === ghost) delete o.userData.origMat;
        o.material = orig;
        drop(ghost);
      });
      if (sketchGhostState && sketchGhostState.items === ghostMats) sketchGhostState = null;
      if (opOverlay) opOverlay.visible = overlayWasVisible;
      if (edgePickLine) edgePickLine.visible = edgePickWasVisible;
      /* 5. ВЫХОД: вернуть вид и ТИП камеры (перспектива ↔ орто). */
      if (wasPerspective) {
        st.activeCam = camera;
        controls.object = camera;
        controls.target.copy(targetSnap);
        viewGizmo.setCamera(st.activeCam);
      } else {
        controls.target.copy(targetSnap);
        st.activeCam.position.copy(camSnap.position);
        st.activeCam.up.copy(camSnap.up);
        st.activeCam.zoom = camSnap.zoom;
        st.activeCam.lookAt(targetSnap);
      }
      const oc = ensureOrtho();
      oc.left = frustumSnap.left; oc.right = frustumSnap.right;
      oc.top = frustumSnap.top; oc.bottom = frustumSnap.bottom;
      oc.zoom = frustumSnap.zoom;
      oc.updateProjectionMatrix();
      orthoHalf = frustumSnap.orthoHalf;
      controls.enabled = true;
      controls.update();
      sketchMode = null;
      /* Манипулятор возвращаем только после выхода из 2D-режима. */
      refreshElasticHandles();
    }
  });
}

// даблклик по панели → 2D-режим поверх 3D (режим поворота проекции)
renderer.domElement.addEventListener('dblclick', e => {
  if (sketchMode) return;
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, st.activeCam);
  const hits = raycaster.intersectObject(st.modelGroup, true);
  // syncPickThresholds() раздувает Line.threshold до ~6px: впереди панели
  // ловятся LineSegments (габаритная рамка и пр.) с не-panel узлом. Берём
  // только грань меша панели.
  const hit = hits.find(h => h.object.isMesh && h.face
    && h.object.userData.node && h.object.userData.node.panel && isShown(h.object));
  if (!hit) return;
  const n = findNode(hit.object.userData.node.uid);
  if (n && n.panel) {
    let fname = 'top';
    if (hit.face) {
      const nrm = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
      // Нормаль к локальной СК панели: n.quat — только относительно родителя;
      // у панелей внутри повёрнутых модулей/блоков родитель тоже повёрнут,
      // поэтому берём мировую рамку узла через partBasis (иначе нормаль
      // пластей уезжает в left/right и даблклик отказывает «пласти A и B»).
      const basis = partBasis(n, st.currentModel && st.currentModel.root);
      const q = basis.quat.clone().invert();
      nrm.applyQuaternion(q);
      fname = faceOfNormal({ x: nrm.x, y: nrm.y, z: nrm.z });
    }
    /* РЕДАКТИРУЮТСЯ ТОЛЬКО ПЛАСТИ A и B: торец — просмотр (требование §2.8). */
    if (fname !== 'top' && fname !== 'bottom') {
      setStats('редактируются только пласти A и B');
      return;
    }
    openSketchFor(n, fname);
  }
});

// контекстное меню канваса: скрыть/показать выделенное, показать все, скрыть невыделенное
function canvasMenu(x, y) {
  let m = document.getElementById('vmenu');
  if (m) m.remove();
  m = document.createElement('div');
  m.id = 'vmenu';
  m.style.left = Math.min(x, innerWidth - 210) + 'px';
  m.style.top = Math.min(y, innerHeight - 220) + 'px';
  const sel = getSelected().map(findNode).filter(Boolean);
  const item = (t, fn) => {
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.textContent = t;
    d.addEventListener('click', ev => { ev.stopPropagation(); m.remove(); fn(); });
    m.appendChild(d);
  };
  // ВЫРЕЗ под курсором (или единственный выделенный): «Применить вырез» → паз панели
  let cutout = null;
  if (st.modelGroup) {
    const ndc = new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1);
    syncPickThresholds();
    raycaster.setFromCamera(ndc, st.activeCam);
    const ch = raycaster.intersectObject(st.modelGroup, true).find(h => h.object.userData.node && h.object.userData.node.type === 'groove');
    if (ch) cutout = ch.object.userData.node;
  }
  if (!cutout && sel.length === 1 && sel[0].type === 'groove') cutout = sel[0];
  if (cutout && cutout.body) {
    item('Применить вырез: ' + (cutout.name || 'вырез'), () => treeApi.onTreeOp('apply-cutout', { node: cutout }));
  }
  if (sel.length) {
    const anyVis = sel.some(n => !isHidden(n.visible));
    item(anyVis ? 'Скрыть выделенное' : 'Показать выделенное', () => setVisOp(sel, !anyVis));
    // скрываем только то, что не покрывает выделение (ни сами, ни потомки, ни предки выбранных)
    const cover = selCover(sel);
    item('Скрыть невыделенное', () => setVisOp(allNodes().filter(n => !cover.has(String(n.uid))), false));
  }
  item('Показать все', () => setVisOp(allNodes(), true));
  document.body.appendChild(m);
  const hide = () => { m.remove(); document.removeEventListener('click', hide); };
  setTimeout(() => document.addEventListener('click', hide), 0);
}

/**
 * Секция «Эластичный блок»: секущие плоскости блока (Drawing→Elastic→ArtPos).
 *
 * СЕКУЩАЯ ПЛОСКОСТЬ — место «разрыва», в котором происходит растяжение/сжатие
 * блока (документация Базиса: sapr.ru/article/24789, /25754). Плоскостей на
 * ось может быть сколько угодно: они задают ЗОНЫ растяжения и заморозки.
 * Вес плоскости = доля изменения размера, приходящаяся на неё.
 *
 * Правка ПОЛОЖЕНИЯ плоскости — только ПАРАМЕТР (партия 3, п.2): плоскость —
 * якорь ресайза, она делит блок на секции (места растяжения) и задаёт, КАК
 * изменится размер блока; сама размер блока не меняет. Размер меняют грани и
 * углы манипулятора и строки «Размер по …».
 * Правка ВЕСА — тоже только параметр (как доля изменения размера делится между
 * плоскостями оси при ресайзе блока).
 */
function elasticHtml(n) {
  const AX = ['X', 'Y', 'Z'];
  const planes = elasticPlanesForInfo(n);
  let h = secRow('Эластичный блок (секущие плоскости)');
  const bb = modelWorldBBox(st.currentModel.root, n.uid);
  // Границы и шаг размера (sizeMin/sizeMax/sizeStep) — есть только у
  // model.xml-источника; в .b3d они не сериализуются.
  const el = n.elastic || {};
  const limKey = ['x', 'y', 'z'];
  const limOf = (a) => {
    const g = (o) => (o ? Number(o[limKey[a]]) || 0 : 0);
    return { min: g(el.min), max: g(el.max), step: g(el.step) };
  };
  if (bb) {
    for (let a = 0; a < 3; a++) {
      const sz = bb.max[a] - bb.min[a];
      if (!(sz > 1e-6)) continue;
      const L = limOf(a);
      const limTxt = [];
      if (L.min > 0) limTxt.push('мин ' + L.min);
      if (L.max > 0) limTxt.push('макс ' + L.max);
      if (L.step > 0) limTxt.push('шаг ' + L.step);
      const title = limTxt.length ? ' title="Ограничения размера: ' + limTxt.join(' · ') + '"' : '';
      h += row('Размер по ' + AX[a],
        '<input class="nin nin-num" id="elSize' + a + '" type="number" step="0.001" value="' + escA(round3(sz)) + '"' + title + '/> мм'
        + (limTxt.length ? ' <span class="elLim">' + escA(limTxt.join(' · ')) + '</span>' : ''));
    }
  }
  const cnt = [0, 0, 0];
  planes.forEach((p, i) => {
    const ax = p.axis | 0;
    cnt[ax]++;
    const many = planes.filter((x) => (x.axis | 0) === ax).length > 1;
    h += row('Плоскость ' + AX[ax] + (many ? ' #' + cnt[ax] : '') + (p.auto ? ' (авто)' : ''),
      '<input class="nin nin-num" id="elPl' + i + '" type="number" step="0.001" value="' + escA(p.pos) + '" title="Положение плоскости по ' + AX[ax] + '"/> мм'
      + ' <input class="nin nin-num" id="elPw' + i + '" type="number" step="0.1" min="0.1" value="' + escA(p.weight || 1) + '" title="Вес плоскости — доля изменения размера"/>'
      + (p.auto ? '' : ' <button class="elDel" data-i="' + i + '" title="Удалить плоскость" aria-label="Удалить плоскость">' + icon('close') + '</button>'));
  });
  h += '<tr><td class="label"></td><td class="value">'
    + '<button id="elAdd0" title="Добавить секущую плоскость X">+ X</button> '
    + '<button id="elAdd1" title="Добавить секущую плоскость Y">+ Y</button> '
    + '<button id="elAdd2" title="Добавить секущую плоскость Z">+ Z</button>'
    + ' <span id="elasticMsg" style="color:var(--bv-ink-3)"></span></td></tr>';
  return h;
}

/**
 * Секущие плоскости блока для панели свойств и манипулятора (мировая СК).
 * Явные (node.elastic.planes) — либо, если их нет, АВТО-плоскости: границы
 * содержимого блока по осям (как в Базисе для блока без явных плоскостей).
 */
function elasticPlanesForInfo(n) {
  const list = (n && n.elastic && n.elastic.planes) || [];
  const frame = (n && n.uid !== undefined && n.uid !== null)
    ? modelWorldFrame(st.currentModel.root, n.uid) : null;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const localAxis = axisIndex(p.axis);
    const localPos = Number(p.pos) || 0;
    let axis = localAxis, pos = localPos, sign = 1;
    if (frame) {
      const m = localAxisInWorld(frame, localAxis);
      axis = m.axis;
      sign = m.sign;
      pos = frame.pos[axis] + localPos * sign;
    }
    out.push({
      axis, pos, localAxis, localPos, sign,
      weight: planeWeight(p.weight != null ? p.weight : p.w),
      ownIdx: i,
      auto: false,
    });
  }
  if (out.length) return out;
  const bb = modelWorldBBox(st.currentModel.root, n.uid);
  if (!bb) return out;
  for (let a = 0; a < 3; a++) {
    if (!(bb.max[a] - bb.min[a] > 1e-9)) continue;
    out.push({ axis: a, pos: round3(bb.max[a] - AUTO_PLANE_GAP), weight: 1, ownIdx: -1, auto: true });
  }
  return out;
}

/**
 * Локальная ось узла в мире: {axis — ведущая мировая ось, sign — знак, dir}.
 */
function localAxisInWorld(frame, localAxis) {
  const e = [0, 0, 0];
  e[localAxis | 0] = 1;
  const dir = quatRot(frame.quat, e);
  let axis = 0;
  if (Math.abs(dir[1]) > Math.abs(dir[0])) axis = 1;
  if (Math.abs(dir[2]) > Math.abs(dir[0]) && Math.abs(dir[2]) > Math.abs(dir[1])) axis = 2;
  return { axis, sign: dir[axis] >= 0 ? 1 : -1, dir };
}

/** Локальная ось узла, соответствующая мировой оси (для новых плоскостей). */
function localAxisForWorld(n, worldAxis) {
  const frame = (n && n.uid !== undefined && n.uid !== null)
    ? modelWorldFrame(st.currentModel.root, n.uid) : null;
  if (!frame) return axisIndex(worldAxis);
  const w = axisIndex(worldAxis);
  let best = 0, bestVal = -Infinity;
  for (let la = 0; la < 3; la++) {
    const m = localAxisInWorld(frame, la);
    const v = Math.abs(m.dir[w]);
    if (v > bestVal) { bestVal = v; best = la; }
  }
  return best;
}

/** Мировая позиция плоскости → её ЛОКАЛЬНОЕ значение (в системе владельца). */
function worldToLocalPlanePos(n, p, worldPos) {
  const frame = (n && n.uid !== undefined && n.uid !== null)
    ? modelWorldFrame(st.currentModel.root, n.uid) : null;
  if (!frame) return worldPos;
  const m = localAxisInWorld(frame, axisIndex(p.axis));
  return (worldPos - frame.pos[m.axis]) / (m.sign || 1);
}

/** Явные плоскости блока в модели (создаёт контейнер при отсутствии). */
function elasticPlanesOf(n) {
  if (!n.elastic) n.elastic = { planes: [] };
  if (!Array.isArray(n.elastic.planes)) n.elastic.planes = [];
  return n.elastic.planes;
}

/**
 * Изменить параметр секущей плоскости (положение или вес).
 * ownIdx < 0 ⇒ авто-плоскость: она превращается в явную.
 * Геометрия модели НЕ меняется — меняется только параметр плоскости.
 */
function setElasticPlaneParam(n, ownIdx, axis, patch) {
  const planes = elasticPlanesOf(n);
  let idx = ownIdx;
  if (idx < 0 || idx >= planes.length) {
    // авто-плоскость превращается в явную: её локальная ось — по мировой оси
    const la = localAxisForWorld(n, axis);
    idx = planes.findIndex((p) => axisIndex(p.axis) === la);
    if (idx < 0) {
      const lb = subtreeBBoxLocal(n);
      planes.push({ axis: la, pos: round3((lb.min[la] + lb.max[la]) / 2), weight: 1 });
      idx = planes.length - 1;
    }
  }
  const p = planes[idx];
  if (patch.pos !== undefined) {
    // patch.pos — МИРОВАЯ позиция плоскости; в модели хранится ЛОКАЛЬНАЯ
    p.pos = round3(worldToLocalPlanePos(n, p, Number(patch.pos)));
  }
  if (patch.weight !== undefined) p.weight = planeWeight(patch.weight);
  if (p.weight === undefined) p.weight = 1;
  return idx;
}

/** Удалить секущую плоскость (индекс в списке показа). */
function delElasticPlane(n, ownIdx) {
  const planes = elasticPlanesOf(n);
  if (ownIdx < 0 || ownIdx >= planes.length) return false;
  planes.splice(ownIdx, 1);
  return true;
}

/** Добавить секущую плоскость по оси (в середину габарита блока). */
function addElasticPlane(n, axis) {
  const planes = elasticPlanesOf(n);
  const la = localAxisForWorld(n, axis);
  const lb = subtreeBBoxLocal(n);
  const pos = round3((lb.min[la] + lb.max[la]) / 2);
  planes.push({ axis: la, pos, weight: 1 });
  return planes.length - 1;
}

/**
 * Правка секущих плоскостей с записью в историю.
 * Геометрия модели не меняется — меняются только параметры плоскостей.
 */
function editElasticPlanes(n, name, mutate) {
  const planes = elasticPlanesOf(n);
  const before = JSON.stringify(planes);
  mutate();
  const after = JSON.stringify(planes);
  if (before === after) return false;
  const set = (json) => {
    const l = elasticPlanesOf(n);
    l.length = 0;
    for (const p of JSON.parse(json)) l.push(p);
  };
  const reselect = () => {
    // геометрия модели не меняется (меняются только параметры плоскостей) ⇒
    // сцену пересобирать не нужно — обновляем манипулятор и панель свойств
    const n2 = findNode(n.uid);
    if (n2) { selectByUids([uk(n2.uid)]); updateElasticHandles(n2); showInfo(n2); }
  };
  // hist.push сам выполняет doFn ⇒ обновление происходит там
  histOp(name, () => { set(after); reselect(); }, () => { set(before); reselect(); });
  return true;
}

/**
 * Перенос секущей плоскости манипулятором: меняется ТОЛЬКО её положение
 * (параметр) — размер блока не трогаем.
 *
 * Секущая плоскость — якорь ресайза: она делит блок на секции (места, где
 * происходит растяжение при изменении РАЗМЕРА блока). Само положение
 * плоскости размер блока не меняет: размер меняют грани/углы блока
 * (манипулятор) и строки «Размер по …» в свойствах.
 */
function handleElasticPlaneMove(node, info) {
  if (!node || !info) return;
  const axis = axisIndex(info.axis);
  const newPos = Number(info.newPos);
  if (!isFinite(newPos)) return;
  const ok = editElasticPlanes(node, 'Плоскость ' + AXIS_NAME[axis] + ': ' + round3(newPos) + ' мм', () => {
    setElasticPlaneParam(node, info.index, axis, { pos: newPos });
  });
  if (ok) setStats('положение секущей плоскости ' + AXIS_NAME[axis] + ': ' + round3(newPos) + ' мм');
}

/**
 * НОВЫЙ РАЗМЕР блока по оси: ресайз через секущие плоскости (механизм Базиса).
 * Δ = новый размер − текущий; Δ делится между плоскостями оси по весам.
 */
function resizeElasticBlockTo(node, axis, size) {
  if (!node || node.uid === undefined) return false;
  const bb = modelWorldBBox(st.currentModel.root, node.uid);
  if (!bb) return false;
  const cur = bb.max[axis] - bb.min[axis];
  const delta = Number(size) - cur;
  if (!isFinite(delta) || Math.abs(delta) < 1e-9) return false;
  const root = st.currentModel.root;
  const plan = planElasticResizeModel(root, { blockUid: node.uid, axis, delta, autoPlanes: 'target' });
  if (!plan) { setStats('ресайз не применим'); return false; }
  const snap = snapshotElasticPlans([plan]);
  const schemeOffsetsBefore = captureSchemeOffsetsInPlans([plan]);
  const applyAll = () => {
    applyElasticPlanModel(root, plan);
    relayoutSchemesInPlans(root, [plan], schemeOffsetsBefore);
    redrillPlansFurniture(root, [plan]);
  };
  applyAll();
  const reselect = () => {
    applyPlansToScene([plan]);                     // ТОЧЕЧНО: только изменённые узлы
    const n2 = findNode(node.uid);
    if (n2) { selectByUids([uk(n2.uid)]); updateElasticHandles(n2); showInfo(n2); }
  };
  histOp('Размер блока ' + (node.name || node.uid) + ' ' + AXIS_NAME[axis] + ': ' + round3(size) + ' мм',
    () => { restoreElasticTree(snap); applyAll(); reselect(); },
    () => { restoreElasticTree(snap); reselect(); });
  let msg = 'размер блока по ' + AXIS_NAME[axis] + ': ' + round3(size) + ' мм';
  if (plan.limited) {
    msg += ' (ограничено размерами блока: ' + (plan.delta > 0 ? '+' : '') + round3(plan.delta)
      + (plan.limitReason ? ' [' + plan.limitReason + ']' : '') + ')';
  }
  setStats(msg);
  return true;
}

/**
 * НОВЫЙ РАЗМЕР одиночной панели из свойств: направление роста — от привязки
 * манипулятора (gumball): угол/грань фиксируют неподвижную сторону (рост от
 * якоря), центр (или грань чужой оси) — симметрично от середины.
 * localAxis: 0 = локальная X панели, 1 = локальная Y; curLen — текущий габарит.
 */
/** План ресайза панели от якоря gumball (общий для одиночной и групповой правки). */
function planPanelSizeEdit(node, localAxis, target, curLen) {
  if (!node || !node.panel || node.type === 'block') return null;
  target = Number(target); curLen = Number(curLen);
  if (!(target > 1) || !(target <= 10000) || !(curLen > 0) || Math.abs(target - curLen) < 1e-9) return null;
  const root = st.currentModel.root;
  const frame = modelWorldFrame(root, node.uid);
  const e = [0, 0, 0]; e[localAxis] = 1;
  const d = quatRot(frame ? frame.quat : [0, 0, 0, 1], e);
  let worldAxis = 0;
  for (let a = 1; a < 3; a++) if (Math.abs(d[a]) > Math.abs(d[worldAxis])) worldAxis = a;
  const s = d[worldAxis] >= 0 ? 1 : -1;
  const a = gumballState.anchor || { kind: 'center' };
  let fixed = null;                       // локальная неподвижная сторона; null = от центра
  if (a.kind === 'corner') fixed = localAxis === 0 ? (a.idx & 1) : ((a.idx >> 1) & 1);
  else if (a.kind === 'face' && a.axis === localAxis) fixed = a.side ? 1 : 0;
  if (fixed === null) {
    return planPanelResizeModel(root, { uid: node.uid, axis: worldAxis, center: true, length: target });
  }
  const movingLocal = 1 - fixed;
  const worldSide = s > 0 ? movingLocal : 1 - movingLocal;
  const delta = (movingLocal === 1 ? 1 : -1) * (target - curLen) * s;
  return planPanelResizeModel(root, { uid: node.uid, axis: worldAxis, delta, side: worldSide });
}

function applyPanelSizeEdit(node, localAxis, target, curLen) {
  const root = st.currentModel.root;
  const plan = planPanelSizeEdit(node, localAxis, target, curLen);
  if (!plan) { setStats('ресайз панели не применим'); return false; }
  const a = gumballState.anchor || { kind: 'center' };
  let fixed = null;
  if (a.kind === 'corner') fixed = localAxis === 0 ? (a.idx & 1) : ((a.idx >> 1) & 1);
  else if (a.kind === 'face' && a.axis === localAxis) fixed = a.side ? 1 : 0;
  const snap = snapshotElasticPlans([plan]);
  const applyAll = () => { applyElasticPlanModel(root, plan); redrillPlansFurniture(root, [plan]); };
  applyAll();
  const reselect = () => {
    applyPlansToScene([plan]);
    const n2 = findNode(node.uid);
    if (n2) { selectByUids([uk(n2.uid)]); updateElasticHandles(n2); showInfo(n2); }
  };
  histOp('Размер панели ' + (node.name || node.uid) + ' ' + (localAxis === 0 ? 'X' : 'Y') + ': ' + round3(target) + ' мм',
    () => { restoreElasticTree(snap); applyAll(); reselect(); },
    () => { restoreElasticTree(snap); reselect(); });
  setStats('размер панели ' + (localAxis === 0 ? 'по X' : 'по Y') + ': ' + round3(target) + ' мм'
    + (fixed === null ? ' (от центра)' : ' (от ' + (fixed ? '+стороны' : '−стороны') + ' привязки)'));
  return true;
}

const AXIS_NAME = ['X', 'Y', 'Z'];

// ── Фурнитура в свойствах узла (деталь/блок): список, замена, удаление ───
/** Крепёж, связанный с узлом: дети-крепёж блока + крепёж из отверстий панели. */
function furnitureOf(n) {
  const out = [];
  const seen = new Set();
  const add = (x) => {
    if (!x || x.type !== 'fastener') return;
    const k = uk(x.uid == null ? (x.name || '') : x.uid);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(x);
  };
  for (const c of (n.children || [])) add(c);
  for (const h of ((n.panel && n.panel.holes) || [])) {
    if (h.fast == null) continue;
    const fn = findNode(h.fast);
    if (fn) add(fn);
  }
  return out;
}

/** Гармошка «Фурнитура»: список крепежа узла + кнопки замены/удаления. */
function furnitureHtml(n) {
  const list = furnitureOf(n);
  let h = secRow('Фурнитура (' + list.length + ')');
  if (!list.length) return h + '<tr><td class="label"></td><td class="value">нет</td></tr>';
  const holes = (n.panel && n.panel.holes) || [];
  for (const x of list) {
    const id = uk(x.uid == null ? '' : x.uid);
    const nh = holes.filter(hh => hh.fast != null && uk(hh.fast) === id).length;
    h += '<tr><td class="label">' + esc(x.name || 'Фурнитура') + '</td><td class="value">'
      + esc(x.artPos || '') + (nh ? ' · отв. ' + nh : '')
      + ' <button class="furnHoles" data-uid="' + escA(id) + '" title="Показать/скрыть тела сверления (грани отверстий). Само отверстие в панели от этого не зависит">'
      + ((x.fast && x.fast.showHoles === false) ? 'Показать отв.' : 'Скрыть отв.') + '</button>'
      + ' <button class="furnRep" data-uid="' + escA(id) + '" title="Заменить на другую позицию каталога">Заменить…</button>'
      + ' <button class="furnDel" data-uid="' + escA(id) + '" title="Удалить крепёж и его отверстия">Удалить</button>'
      + '</td></tr>';
  }
  return h;
}

/**
 * Пересобрать 3D-объект узла (после смены свойств крепежа) — ТОЧЕЧНО:
 * остальная сцена не трогается.
 */
function rebuildNodeObject(node) {
  const fresh = rebuildNodeInPlace(node, objByUid);
  if (!fresh) return;
  // BREP панели после пересборки объекта потерян (buildNode делает простую
  // экструзию) — пересчитываем его в фоне, чтобы деталь осталась точной.
  const mesh = meshOf(fresh);
  if (mesh && node.panel) {
    brepDispose(node.uid).catch(() => {});
    brepMesh(mesh, node).catch(e => logError('BREP', e.message, (node.artPos || '') + ' ' + (node.name || '')));
  }
}

/** Панели, у которых есть отверстия данного крепежа. */
function panelsOfFastener(uid) {
  const id = uk(uid);
  const out = [];
  const walk = (n) => {
    if (n.panel && (n.panel.holes || []).some(h => h.fast != null && uk(h.fast) === id)) out.push(n);
    for (const c of (n.children || [])) walk(c);
  };
  if (st.currentModel && st.currentModel.root) walk(st.currentModel.root);
  return out;
}

/** Снимок отверстий панелей — для одной записи истории замены/удаления. */
function snapHoles(panels) {
  return panels.map(p => ({ node: p, holes: JSON.parse(JSON.stringify(p.panel.holes || [])) }));
}

function stripFastHoles(panels, uid) {
  const id = uk(uid);
  for (const p of panels) {
    p.panel.holes = (p.panel.holes || []).filter(h => h.fast == null || uk(h.fast) !== id);
  }
}

/**
 * Пересчитать присадку крепежа после переноса/поворота — отверстия принадлежат
 * фурнитуре (`h.fast`), а не панели. Снимаем её прежние записи и заново
 * прогоняем fast.drill по новой мировой рамке узла; затронутые панели
 * пересобираются точечно (BREP с новым вычитанием), сцена целиком не трогается.
 */
function refreshFastenerHoles(node) {
  if (!node || !node.fast || !Array.isArray(node.fast.drill) || !node.fast.drill.length) return [];
  // Панели ДО и ПОСЛЕ пересверливания: при уносе крепежа за панель отверстия
  // снимаются (панель надо пересобрать без выреза), при возврате на панель —
  // добавляются (панель раньше не находилась через panelsOfFastener и не
  // пересверливалась).
  const panels = new Map();
  for (const p of panelsOfFastener(node.uid)) panels.set(String(p.uid), p);
  redrillFastener(st.currentModel.root, node.uid);
  validateFurniture(st.currentModel.root);
  for (const p of panelsOfFastener(node.uid)) panels.set(String(p.uid), p);
  for (const p of panels.values()) rebuildNodeObject(p);
  rebuildNodeObject(node);   // цвет рёбер тела — по свежему _fastHealth
  return [...panels.values()];
}

/**
 * Пересверлить присадку узла и его поддерева после переноса/поворота:
 * у схемы/блока крепежа сам узел — не `fastener`, а отверстия принадлежат
 * его fastener-детям; раньше они оставались на старом месте.
 */
function refreshFastenerHolesDeep(node) {
  if (!node) return [];
  if (node.type === 'fastener') return refreshFastenerHoles(node);
  const fasts = fastenersInSubtree(node).filter(f => f && f.fast && Array.isArray(f.fast.drill) && f.fast.drill.length);
  if (!fasts.length) return [];
  redrillFastenerBatch(st.currentModel.root, fasts);
  return panelsOfFastenerTree(fasts);
}
function panelsOfFastenerTree(fasts) {
  const out = [];
  const seen = new Set();
  for (const f of fasts) for (const p of panelsOfFastener(f.uid)) {
    const k = String(p.uid);
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out;
}

/** Убрать отверстия, чей владелец-fastener больше не существует (после схемы). */
function pruneOrphanFastHoles(root) {
  const ids = new Set();
  const walkFast = (n) => {
    if (n.type === 'fastener' && n.uid != null) ids.add(String(n.uid));
    for (const c of n.children || []) walkFast(c);
  };
  walkFast(root);
  const walkPanel = (n) => {
    if (n.panel && Array.isArray(n.panel.holes)) {
      n.panel.holes = n.panel.holes.filter(h => h.fast == null || ids.has(String(h.fast)));
    }
    for (const c of n.children || []) walkPanel(c);
  };
  walkPanel(root);
}

/** Пакетный пересчёт присадки: один validate + точечная пересборка панелей. */
function redrillFastenerBatch(root, fasters, opts = {}) {
  const uniq = [...new Map((fasters || []).map(f => [String(f.uid), f])).values()]
    .filter(f => f && f.type === 'fastener' && f.fast && Array.isArray(f.fast.drill) && f.fast.drill.length);
  if (!uniq.length) return 0;
  const panels = new Map();
  // панели со старыми отверстиями (их надо пересобрать и после исчезновения разреза)
  for (const f of uniq) for (const p of panelsOfFastener(f.uid)) panels.set(String(p.uid), p);
  for (const f of uniq) {
    redrillFastener(root, f.uid);
    for (const p of panelsOfFastener(f.uid)) panels.set(String(p.uid), p);
  }
  validateFurniture(root);
  for (const p of panels.values()) rebuildNodeObject(p);
  if (opts.rebuildFast !== false) for (const f of uniq) rebuildNodeObject(f);
  return uniq.length;
}

/** Пересчитать схему после правки её состава/положения. */
function refreshSchemeFurniture(node) {
  if (!node || !isFastenerScheme(node)) return 0;
  pruneOrphanFastHoles(st.currentModel.root);
  const n = redrillFastenerBatch(st.currentModel.root, fastenersInSubtree(node), { rebuildFast: false });
  rebuildNodeObject(node);
  return n;
}

/** Локальные координаты схемы после изменения размера/состава. */
function relayoutScheme(root, node, opts = {}) {
  if (!node || !isFastenerScheme(node)) return null;
  const res = layoutScheme(root, node, opts);
  if (res) refreshSchemeFurniture(node);
  return res;
}

/** Вернуть отверстия панелей из снимка (откат переноса/поворота). */
function restoreFastenerHoles(snapshot) {
  const fastIds = new Set();
  for (const s of snapshot || []) {
    s.node.panel.holes = JSON.parse(JSON.stringify(s.holes));
    for (const h of s.node.panel.holes) if (h.fast != null) fastIds.add(String(h.fast));
  }
  // откат вернул прежние формы — снимаем отметку «потеряны при переносе»
  for (const id of fastIds) {
    const f = findNode(id);
    if (f) delete f._lostParts;
  }
  validateFurniture(st.currentModel.root);
  for (const id of fastIds) {
    const f = findNode(id);
    if (f) rebuildNodeObject(f);
  }
  for (const s of snapshot || []) rebuildNodeObject(s.node);
}

/**
 * Заменить крепёж: сохранить позицию/поворот, снять старые отверстия по
 * `fast`, просверлить новые по паспорту выбранной позиции. ОДНА запись истории.
 */
async function replaceFurniture(uid) {
  const node = findNode(uid);
  if (!node) return;
  const sel = await pickFurniture({ fastenerName: node.name });
  if (!sel) return;
  let snapshot = null;
  const apply = () => {
    snapshot = applyFurnitureReplacement(st.currentModel.root, node, sel);
    syncSceneModel(st.currentModel.root);
    const o = objByUid.get(uk(node.uid));
    if (o) o.name = (node.artPos || '') + ' ' + node.name;
    showInfo(node);
    setStats('фурнитура заменена: ' + (node.name || ''));
  };
  const revert = () => {
    restoreFurniture(snapshot);
    syncSceneModel(st.currentModel.root);
    const o = objByUid.get(uk(node.uid));
    if (o) o.name = (node.artPos || '') + ' ' + node.name;
    showInfo(node);
  };
  const nPanels = panelsOfFastener(node.uid).length;
  histOp('Заменить фурнитуру: ' + (sel.fastenerName || '') + ' · отв. ' + nPanels, apply, revert);
}

/**
 * Показать/скрыть тела сверления крепежа (грани его отверстий).
 * Тело фурнитуры и сами отверстия в панелях этим не трогаются: отверстия —
 * вычитания панелей, тела сверления — только их контурная обрисовка.
 */
function toggleFastenerHoles(uid) {
  const node = findNode(uid);
  if (!node || !node.fast) return;
  node.fast = node.fast || {};
  const before = node.fast.showHoles !== false;
  const apply = (v) => {
    node.fast.showHoles = v;
    rebuildNodeObject(node);
    showInfo(node);
  };
  histOp((before ? 'Скрыть' : 'Показать') + ' отверстия фурнитуры: ' + (node.name || node.uid),
    () => apply(!before), () => apply(before));
}

/**
 * Заменить вид крепежа в схеме: основную или вспомогательную роль целиком.
 * Все fastener-ы роли получают паспорт выбранной позиции и пересверливаются,
 * схема сохраняет рисунок (offset/шаг), история — одной записью.
 */
async function replaceSchemeRole(node, role) {
  if (!node || !isFastenerScheme(node)) return;
  const info = schemeInfo(node);
  if (!info) return;
  const mainSet = new Set(info.main);
  const targets = schemeFasteners(node).filter(f => (role === 'main' ? mainSet.has(f) : !mainSet.has(f)));
  if (!targets.length) {
    setStats(role === 'main' ? 'в схеме нет основного крепежа' : 'в схеме нет вспомогательного крепежа');
    return;
  }
  const sel = await pickFurniture({ fastenerName: targets[0].name, schemeName: node.scheme && node.scheme.name });
  if (!sel) return;
  const root = st.currentModel.root;
  const snaps = [];
  const apply = () => {
    snaps.length = 0;
    for (const t of targets) snaps.push(applyFurnitureReplacement(root, t, sel));
    node.scheme = { ...(node.scheme || {}) };
    if (role === 'main' && sel.fastenerName) node.scheme.mainName = sel.fastenerName;
    if (role === 'aux' && sel.fastenerName) node.scheme.auxName = sel.fastenerName;
    layoutScheme(root, node, {});
    refreshSchemeFurniture(node);
    syncSceneModel(root);
    showInfo(node);
    setStats('схема: заменён ' + (role === 'main' ? 'основной' : 'вспомогательный') + ' крепёж: ' + (sel.fastenerName || ''));
  };
  const revert = () => {
    for (let i = snaps.length - 1; i >= 0; i--) restoreFurniture(snaps[i]);
    syncSceneModel(root);
    showInfo(node);
  };
  histOp('Схема: заменить ' + (role === 'main' ? 'основной' : 'вспомогательный') + ' крепёж', apply, revert);
}

/** Сменить схему из каталога: имя схемы + основной крепёж из её состава. */
async function replaceSchemeFromCatalog(node) {
  if (!node || !isFastenerScheme(node)) return;
  const sel = await pickFurniture({ schemeName: node.scheme && node.scheme.name });
  if (!sel) return;
  const info = schemeInfo(node);
  const mainSet = new Set(info ? info.main : []);
  const targets = schemeFasteners(node).filter(f => !mainSet.size || mainSet.has(f));
  const root = st.currentModel.root;
  const snaps = [];
  const apply = () => {
    snaps.length = 0;
    if (sel.fastenerName) for (const t of targets) snaps.push(applyFurnitureReplacement(root, t, sel));
    node.scheme = {
      ...(node.scheme || {}),
      name: sel.schemeName || sel.fastenerName || node.scheme?.name || '',
      key: sel.schemeKey || node.scheme?.key || '',
    };
    if (sel.fastenerName) node.scheme.mainName = sel.fastenerName;
    layoutScheme(root, node, {});
    refreshSchemeFurniture(node);
    syncSceneModel(root);
    showInfo(node);
    setStats('схема заменена: ' + (sel.schemeName || sel.fastenerName || ''));
  };
  const revert = () => {
    for (let i = snaps.length - 1; i >= 0; i--) restoreFurniture(snaps[i]);
    syncSceneModel(root);
    showInfo(node);
  };
  histOp('Схема: заменить схему', apply, revert);
}

/** Удалить крепёж: узел из дерева + его отверстия в панелях. ОДНА запись. */
function removeFurniture(uid) {
  const node = findNode(uid);
  if (!node) return;
  const id = uk(uid);
  const parent = findParent(st.currentModel.root, id);
  if (!parent) return;
  const index = (parent.children || []).indexOf(node);
  const panels = panelsOfFastener(id);
  const holes = snapHoles(panels);
  const apply = () => {
    parent.children = (parent.children || []).filter(c => uk(c.uid) !== id);
    stripFastHoles(panels, id);
    syncSceneModel(st.currentModel.root);
    showInfo(null);
    setStats('Фурнитура удалена: ' + (node.name || ''));
  };
  const revert = () => {
    if (index >= (parent.children || []).length) parent.children.push(node);
    else parent.children.splice(Math.min(index, parent.children.length), 0, node);
    for (const h of holes) h.node.panel.holes = JSON.parse(JSON.stringify(h.holes));
    syncSceneModel(st.currentModel.root);
    showInfo(node);
  };
  histOp('Удалить фурнитуру: ' + (node.name || ''), apply, revert);
}

/** Каталог фурнитуры + схемы крепежа (модальное окно). */
async function pickFurniture(initial) {
  setStats('каталог фурнитуры…');
  let cat = null;
  try { cat = await loadFurniture(); }
  catch (e) { setStats('каталог фурнитуры недоступен: ' + (e && e.message ? e.message : e)); return null; }
  const fst = cat && cat.stats ? cat.stats : null;
  setStats(fst ? ('фурнитуры: ' + fst.fasteners + ' в ' + fst.groups + ' группах, схем: ' + fst.schemes) : 'каталог фурнитуры загружен');
  const init = { ...(initial || {}) };
  if (!init.fastenerId && cat) {
    let found = init.key ? fastenerByKey(cat, init.key) : null;
    if (!found && init.name) {
      const all = (cat.groups || []).flatMap(g => g.fasteners || []);
      found = all.find(f => f.name === init.name || fastenerTitle(f) === init.name)
        || searchFasteners(cat, init.name, '')[0] || null;
    }
    if (found) init.fastenerId = found.id;
  }
  return openFurnitureModal({ catalog: cat, initial: init });
}

/** Выделенные детали (для редакторов материалов/кромок/пазов). */
function editTargets() {
  return getSelected().map(findNode).filter(n => n && n.panel);
}

/* Подсветки свойств панели на 3D: стрелка текстуры / плоскость лицевой стороны.
   Показываются, пока курсор/фокус на соответствующей строке свойств. */
let propOverlay = null;
function hidePropOverlay() {
  if (!propOverlay) return;
  const o = propOverlay;
  propOverlay = null;
  if (o.parent) o.parent.remove(o);
  o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); });
  markRenderDirty();
}
function panelOverlayBox(node) {
  const o = objByUid.get(uk(node.uid));
  if (!o || !node.panel || !node.panel.contour) return null;
  const cb = contourBBox(node.panel.contour);
  const w = cb.x1 - cb.x0, hh = cb.y1 - cb.y0;
  if (!(w > 0 && hh > 0)) return null;
  return { o, x0: cb.x0, y0: cb.y0, w, h: hh, t: Math.abs(Number(node.panel.thickness) || 16) };
}
/** Стрелка вдоль текстуры: tex=1 — по локальной X, tex=2 — по Y, tex=0 — по X (default). */
function showTexArrow(node) {
  hidePropOverlay();
  const tex = Number(node.panel && node.panel.tex) || 0;
  if (tex === 3) return;                                  // произвольная — угол не храним
  const b = panelOverlayBox(node);
  if (!b) return;
  const vert = tex === 2;
  const len = (vert ? b.h : b.w) * 1.15;
  const dir = new THREE.Vector3(vert ? 0 : 1, vert ? 1 : 0, 0);
  const origin = new THREE.Vector3(
    b.x0 + b.w / 2 - dir.x * len / 2, b.y0 + b.h / 2 - dir.y * len / 2,
    b.t + Math.max(b.w, b.h) * 0.02);
  const arrow = new THREE.ArrowHelper(dir, origin, len, 0xffaa00, Math.min(len * 0.12, 40), Math.min(len * 0.07, 24));
  b.o.add(arrow);
  propOverlay = arrow;
  markRenderDirty();
}
/**
 * Плоскость лицевой стороны (бордовая, с гранями): домен FrontFace —
 * 0 = лицевая HighZ (сторона 1), 1 = обратная LowZ (сторона 2), 2 = не назначена.
 */
function showFrontPlane(node) {
  hidePropOverlay();
  const fr = Number(node.panel && node.panel.front);
  if (fr !== 0 && fr !== 1) return;                       // не назначена — подсвечивать нечего
  const b = panelOverlayBox(node);
  if (!b) return;
  const geo = new THREE.PlaneGeometry(b.w, b.h);
  const grp = new THREE.Group();
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0x800020, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthTest: false,
  }));
  m.renderOrder = 999;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color: 0x800020, depthTest: false }));
  edges.renderOrder = 1000;
  grp.add(m, edges);
  grp.position.set(b.x0 + b.w / 2, b.y0 + b.h / 2, fr === 0 ? b.t + 0.5 : -0.5);
  b.o.add(grp);
  propOverlay = grp;
  markRenderDirty();
}

function showInfo(n) {
  // панель «Свойства» по спеке БАЗИС 3.3; массив = групповой выбор
  const el = document.getElementById('info');
  /* В 2D-режиме панель «Свойства» снята (её место — панели скетча) — писать
     некуда, иначе падает «Cannot set properties of null». */
  if (!el) { infoNode = null; clearSelOp(); elasticHandles.hide(); return; }
  /* Открыта операция скрипта (`Action.Properties`) — «Свойства» заняты его
     деревом: выделение только запоминаем, панель не трогаем. */
  if (propertyPanel && propertyPanel.isOpen) {
    infoNode = Array.isArray(n) || !n ? null : n;
    if (!infoNode) { clearSelOp(); elasticHandles.hide(); }
    return;
  }
  if (!n || (Array.isArray(n) && !n.length)) {
    hidePropOverlay();
    infoNode = null; clearSelOp();
    // ВЫДЕЛЕНИЕ СНЯТО ⇒ манипулятор должен исчезнуть. Раньше здесь был
    // ранний return, и elasticHandles.hide() (ниже по функции) не
    // выполнялся — ручки «висели» в сцене после снятия выделения
    // (жалоба пользователя).
    elasticHandles.hide();
    showProject(el); return;
  }
  if (Array.isArray(n)) {
    infoNode = null;
    clearSelOp();
    showMulti(el, n);
    // манипулятор при множественном выделении — на общем bbox выделенных
    // (иначе оставался манипулятор одного узла — жалоба пользователя)
    updateElasticHandlesMulti(n.map(x => String(x.uid)).filter(Boolean));
    return;
  }
  if (infoNode !== n) clearSelOp(); // смена узла — строки чужой таблицы не переносим
  infoNode = n;
  const p = n.panel, f = n.fast, b = n.body;
  const nk = (k, val, cls) => '<input class="nin ' + (cls || '') + '" data-nk="' + k + '" value="' + escA(val == null ? '' : val) + '"/>';
  const selOpt = (k, val, opts) => '<select class="nin nin-num" data-nk="' + k + '">'
    + opts.map(([v, l]) => '<option value="' + v + '"' + (Number(val) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
  let h = '<table class="ptable"><colgroup><col style="width:40%"><col></colgroup>';
  h += '<tr class="phead"><td colspan="2">' + esc(n.artPos || '') + ' ' + esc(n.name || '') + '</td></tr>';
  h += row('Имя', nk('name', n.name)) + row('Позиция', nk('artPos', n.artPos)) + row('Обозначение', nk('desig', n.desig));
  h += row('Тип объекта', esc(n.type || '') + (n.furnType ? ' / ' + esc(n.furnType) : ''));
  h += row('Видимый', '<select class="nin" data-nk="visible">'
    + '<option value="1"' + (!isHidden(n.visible) ? ' selected' : '') + '>Да</option>'
    + '<option value="0"' + (isHidden(n.visible) ? ' selected' : '') + '>Нет</option></select>');
  const fh = n._fastHealth;
  if (fh) {
    const mark = fh.status === 'error' ? '✕ ' : fh.status === 'warning' ? '! ' : fh.status === 'ok' ? '✓ ' : '— ';
    h += secRow('Проверка установки') + row('Статус', mark + esc(fh.text));
    if (fh.parts) h += row('Форм сверления', fh.holes + ' / ' + fh.parts + ' (отверстий / форм)');
  }
  if (n.panel) {
    // цвет материала — нативный picker (как клик по свотчу в структуре)
    const mc = n.panel.matColor ? tcolorHex(n.panel.matColor) : '#000000';
    h += row('Цвет материала', '<input type="color" class="nin pv-color" data-nk="matColor" value="' + mc + '" title="Цвет материала: ' + mc + '"/>');
  }
  if (n.pos) h += secRow('Положение (ЛСК владельца)') + row('X', nk('pos.x', n.pos.x, 'nin-num')) + row('Y', nk('pos.y', n.pos.y, 'nin-num')) + row('Z', nk('pos.z', n.pos.z, 'nin-num'));
  {
    // Габарит: gsize узла, а у скриптовых панелей его нет — из контура.
    let gs = (n.gsize && (n.gsize.x || n.gsize.y || n.gsize.z)) ? n.gsize : null;
    let src = 'XML';
    if (!gs && p && p.contour) {
      const cb = contourBBox(p.contour);
      if (cb.x1 > cb.x0 || cb.y1 > cb.y0) {
        gs = { x: +(cb.x1 - cb.x0).toFixed(1), y: +(cb.y1 - cb.y0).toFixed(1), z: Math.abs(Number(p.thickness) || 0) };
        src = 'контур';
      }
    }
    if (gs) {
      const o = n.uid && objByUid.get(uk(n.uid));
      const mm = o && (o.isMesh ? o : (o.children || []).find(c => c.isMesh));
      if (mm && mm.userData.brep && mm.geometry) {
        mm.geometry.computeBoundingBox();
        const s = mm.geometry.boundingBox.getSize(new THREE.Vector3());
        if (s.x > 0 && s.y > 0 && s.z > 0) { gs = { x: +s.x.toFixed(1), y: +s.y.toFixed(1), z: +s.z.toFixed(1) }; src = 'BREP'; }
      }
      // Высота — первый размер, вдоль текстуры (tex=2 вертикаль: вдоль локальной Y);
      // у панели все три габариты редактируемы, рост — от привязки манипулятора.
      const t2 = Number(p && p.tex) === 2;
      if (p && n.type !== 'block') {
        const hint = ' title="Рост — от привязки манипулятора (угол/грань/центр)"';
        h += secRow('Габариты (' + src + ')')
          + row('Высота', nk('gsize.first', t2 ? gs.y : gs.x, 'nin-num') + '<span' + hint + '> мм</span>')
          + row('Ширина', nk('gsize.second', t2 ? gs.x : gs.y, 'nin-num') + '<span' + hint + '> мм</span>')
          + row('Толщина', nk('p.thickness', p.thickness, 'nin-num') + ' мм');
      } else {
        h += secRow('Габариты (' + src + ')') + row('Высота × Ширина × Толщина', (t2 ? gs.y : gs.x) + ' × ' + (t2 ? gs.x : gs.y) + ' × ' + gs.z + ' мм');
      }
    }
  }
  if (isFastenerScheme(n)) {
    const si = schemeInfo(n);
    if (si) {
      const names = [...new Set((n.children || []).filter(c => c.type === 'fastener').map(c => c.name).filter(Boolean))];
      const opt = (v, label, cur) => '<option value="' + escA(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>';
      const mainName = n.scheme && n.scheme.mainName ? n.scheme.mainName : si.mainName;
      h += secRow('Схема крепежа');
      if (n.scheme && n.scheme.name) h += row('Схема (каталог)', esc(n.scheme.name));
      h += row('Основной крепёж', '<select class="nin" data-nk="scheme.mainName">'
        + names.map(x => opt(x, x, mainName)).join('') + '</select>');
      h += row('Вспомогательный', '<select class="nin" data-nk="scheme.auxName">'
        + opt('', '— нет —', (n.scheme && n.scheme.auxName) || '')
        + names.filter(x => x !== mainName).map(x => opt(x, x, (n.scheme && n.scheme.auxName) || '')).join('') + '</select>');
      h += row('Состав', esc(names.join(' · ')));
      h += row('Отступ от начала', nk('scheme.offsetStart', Math.round(si.offsetStart * 10) / 10, 'nin-num'));
      h += row('Отступ от конца', nk('scheme.offsetEnd', Math.round(si.offsetEnd * 10) / 10, 'nin-num'));
      h += row('Шаг (макс.)', nk('scheme.step', Math.round(si.step * 10) / 10, 'nin-num'));
      h += row('Режим шага', '<select class="nin" data-nk="scheme.stepMode">'
        + '<option value="equal"' + (si.stepMode === 'equal' ? ' selected' : '') + '>равные доли</option>'
        + '<option value="grid32"' + (si.stepMode === 'grid32' ? ' selected' : '') + '>кратно 32 мм</option>'
        + '</select>');
      h += row('Количество', nk('scheme.count', si.countParam == null ? '' : si.countParam, 'nin-num')
        + ' <span class="hint">пусто = авто (' + si.autoCount + ')</span>');
      h += row('Длина схемы', Math.round(si.span.length * 10) / 10 + ' мм по ' + 'XYZ'[si.axis]);
      h += '<tr><td class="label"></td><td class="value">'
        + '<button class="schemeRep" data-role="main">Заменить основной…</button> '
        + '<button class="schemeRep" data-role="aux">Заменить вспомогательный…</button> '
        + '<button id="schemeReplace">Сменить схему…</button></td></tr>';
    }
  }
  if (p) {
    // материал: «Имя\rАртикул» — в поле имя (артикул сохраняется суффиксом)
    const matName = String(p.mat || '').split('\r')[0];
    h += secRow('Материал') + row('Наименование', nk('p.mat', matName));
    if (p.matArt) h += row('Артикул', p.matArt);
    const hs = (p.holes || []).map(h => h._health).filter(Boolean);
    const he = hs.filter(x => x.status === 'error').length, hw = hs.filter(x => x.status === 'warning').length;
    if (he || hw) h += row('Проверка присадки', (he ? '✕ ' + he + ' ошиб. ' : '') + (hw ? '! ' + hw + ' предупр.' : ''));
    h += row('Направление текстуры', selOpt('p.tex', p.tex, [[0, 'Не задана'], [1, 'Горизонтально'], [2, 'Вертикально'], [3, 'Произвольно']]))
      // домен FrontFace: 2 = не назначена, 0 = лицевая HighZ (сторона 1), 1 = обратная LowZ (сторона 2)
      + row('Лицевая сторона', selOpt('p.front', p.front == null ? 2 : p.front, [[2, 'Не задана'], [0, '1'], [1, '2']]));
    h += '<tr><td class="label"></td><td class="value"><button id="matReplaceBtn">Заменить…</button></td></tr>';
    if (p.butts && p.butts.length) {
      const gs = edgeGroups(p);
      h += secRow('Облицовка кромки (' + p.butts.length + ')') + p.butts.map(x => {
        const g = gs.find(y => y.idx.indexOf(Number(x.elem)) >= 0
          && Number(y.cutIndex) === Number(x.cutIndex == null ? -1 : x.cutIndex));
        return row('эл.' + x.elem + ' · ' + (g ? g.title : '') + ' · ' + x.len + ' мм',
          esc(x.mat) + ' ' + x.thick + '×' + x.width);
      }).join('');
    }
    h += '<tr><td class="label"></td><td class="value"><button id="edgeEditBtn">Кромки…</button></td></tr>';
    if (p.plastics && p.plastics.length) h += secRow('Облицовка пласти (' + p.plastics.length + ')') + p.plastics.map(x => row(esc(x.mat || ''), x.thick + ' мм')).join('');
    h += opTablesHtml(p);
  }
  if (f) {
    h += secRow('Фурнитура');
    if (f.art) h += row('Артикул', esc(f.art));
    h += row('Базирование', f.datum || '');
    if (f.holes && f.holes.length) h += row('Типов отверстий', f.holes.length);
  }
  h += furnitureHtml(n);
  if (b) h += secRow('Тело') + row('Толщина/парам.', [b.thick, b.w, b.h, b.d, b.r].filter(v => v).join(' × '));
  if (n.type === 'size3d' && b) {
    const dval = b.val !== undefined ? b.val : b.size;
    h += secRow('Размер 3D');
    h += row('Значение', '<input class="nin nin-num" id="dimVal" type="number" step="0.001" value="' + escA(dval) + '"/> мм');
    h += row('Длина базы', (b.size || 0) + ' мм');
    h += row('Отвод размерной линии', (b.len || 0) + ' мм');
    const own = drivingDimensionOwner(st.currentModel.root, n.uid);
    h += row('Управляет блоком', own
      ? esc((own.blockName || 'Блок ' + own.blockUid) + ' (ось ' + own.axisName + ')')
      : 'нет — размер вне эластичного блока');
  }
  if (n.type === 'block') h += elasticHtml(n);
  h += row('Учитывать в ЧПУ', n.cnc === 0 || n.cnc === '0' ? 'Нет' : 'Да');
  if (n.props && n.props.length) h += secRow('Пользовательские свойства (' + n.props.length + ')') + n.props.map(x => row(esc(x.n), esc(x.v))).join('');
  if (n.notes) h += secRow('Заметки') + '<tr><td class="label"></td><td class="value">' + esc(n.notes) + '</td></tr>';
  if (n.addm && n.addm.length) h += secRow('Дополнительные материалы (' + n.addm.length + ')') + n.addm.map(x => row(esc(x.n), x.cnt + ' ' + esc(x.unit || ''))).join('');
  h += row('UID', n.uid || '');
  h += '</table>';
  el.innerHTML = h;
  setupPropColResize(el);
  // выделение снято (n === null) — манипулятор должен исчезнуть, иначе он
  // «висит» в сцене после снятия выделения (жалоба пользователя)
  if (!n) elasticHandles.hide();
  else updateElasticHandles(n);
  const mb = el.querySelector('#matReplaceBtn');
  if (mb) mb.addEventListener('click', () => openMatEditor([n], matEditorApi()));
  const edgB = el.querySelector('#edgeEditBtn');
  if (edgB) edgB.addEventListener('click', () => openEdgeEditor([n], edgeEditorApi()));
  // управляющий размер: новое значение → размер блока
  const dv = el.querySelector('#dimVal');
  if (dv) {
    const applyDim = () => {
      const v = evalNumericField(dv.value, Number(dv.dataset.cur ?? dv._startVal ?? dval));
      if (v == null || !isFinite(v)) { showInfo(n); return; }
      if (!applyDrivingDimension(n, v)) showInfo(n);
    };
    dv.addEventListener('change', applyDim);
    dv.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); applyDim(); } });
  }
  el.querySelectorAll('button.furnHoles').forEach(b => b.addEventListener('click', () => toggleFastenerHoles(b.dataset.uid)));
  el.querySelectorAll('button.furnRep').forEach(b => b.addEventListener('click', () => replaceFurniture(b.dataset.uid)));
  el.querySelectorAll('button.furnDel').forEach(b => b.addEventListener('click', () => removeFurniture(b.dataset.uid)));
  el.querySelectorAll('button.schemeRep').forEach(b => b.addEventListener('click', () => replaceSchemeRole(n, b.dataset.role)));
  const schRep = el.querySelector('#schemeReplace');
  if (schRep) schRep.addEventListener('click', () => replaceSchemeFromCatalog(n));
  // ЭЛАСТИЧНЫЙ БЛОК: размеры (ресайз через плоскости) и параметры плоскостей.
  const planes0 = n.type === 'block' ? elasticPlanesForInfo(n) : [];
  const bindNum = (inp, apply) => {
    inp.addEventListener('change', apply);
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
    });
  };
  el.querySelectorAll('input[id^="elSize"]').forEach(inp => {
    const axis = Number(inp.id.slice(6));
    bindNum(inp, () => {
      const v = Number(inp.value);
      if (!isFinite(v)) { showInfo(n); return; }
      resizeElasticBlockTo(n, axis, v);
    });
  });
  el.querySelectorAll('input[id^="elPl"]').forEach(inp => {
    const p = planes0[Number(inp.id.slice(4))];
    if (!p) return;
    bindNum(inp, () => {
      const v = Number(inp.value);
      if (!isFinite(v)) { showInfo(n); return; }
      editElasticPlanes(n, 'Плоскость ' + AXIS_NAME[p.axis] + ': ' + round3(v) + ' мм', () => {
        setElasticPlaneParam(n, p.ownIdx, p.axis, { pos: v });
      });
    });
  });
  el.querySelectorAll('input[id^="elPw"]').forEach(inp => {
    const p = planes0[Number(inp.id.slice(4))];
    if (!p) return;
    bindNum(inp, () => {
      const v = Number(inp.value);
      if (!isFinite(v)) { showInfo(n); return; }
      editElasticPlanes(n, 'Вес плоскости ' + AXIS_NAME[p.axis] + ': ' + v, () => {
        setElasticPlaneParam(n, p.ownIdx, p.axis, { weight: v });
      });
    });
  });
  el.querySelectorAll('button.elDel').forEach(b => b.addEventListener('click', () => {
    const p = planes0[Number(b.dataset.i)];
    if (!p) return;
    editElasticPlanes(n, 'Удалена плоскость ' + AXIS_NAME[p.axis], () => { delElasticPlane(n, p.ownIdx); });
  }));
  el.querySelectorAll('button[id^="elAdd"]').forEach(b => b.addEventListener('click', () => {
    const axis = Number(b.id.slice(5));
    editElasticPlanes(n, 'Добавлена секущая плоскость ' + AXIS_NAME[axis], () => { addElasticPlane(n, axis); });
  }));
  bindPropEdit(el, n);
  tryFocusPending();
  // курсор/фокус на строке текстуры/лицевой стороны → подсветка детали в 3D
  hidePropOverlay();
  for (const [sel, fn] of [['select[data-nk="p.tex"]', showTexArrow], ['select[data-nk="p.front"]', showFrontPlane]]) {
    const sEl = el.querySelector(sel);
    if (!sEl) continue;
    const tr = sEl.closest('tr');
    const on = () => fn(n);
    if (tr) tr.addEventListener('mouseenter', on);
    sEl.addEventListener('focus', on);
    sEl.addEventListener('change', on);
    if (tr) tr.addEventListener('mouseleave', () => hidePropOverlay());
    sEl.addEventListener('blur', () => hidePropOverlay());
  }
  // восстановить подсветку строк после перерендера; невалидная (undo/del) → снять её
  if (selOps.length && n.panel) {
    selOps = selOps.filter(s => el.querySelector('tr.oprow[data-kind="' + s.kind + '"][data-i="' + s.i + '"]'));
    if (selOps.length) { selOp = selOps[selOps.length - 1]; applyOpSel(); }
    else clearSelOp();
  } else clearSelOp();
}

// снять подсветку конкретной обработки (строки + overlay)
function clearSelOp() {
  selOp = null;
  selOps = [];
  markOp(null);
  setSelectedFeature(null, null);
  // обработка снята с выделения — манипулятор возвращается к узлу (или прячется)
  refreshElasticHandles();
}

// применить .sel ко всем выбранным строкам таблицы обработок
function applyOpSel() {
  document.querySelectorAll('#info tr.oprow.sel').forEach(tr => tr.classList.remove('sel'));
  let vis = null;
  for (const s of selOps) {
    const tr = document.querySelector('#info tr.oprow[data-kind="' + s.kind + '"][data-i="' + s.i + '"]');
    if (tr) { tr.classList.add('sel'); vis = tr; }
  }
  // последняя выделенная строка — на виду: свёрнутую секцию развернуть, строку прокрутить
  if (vis) {
    const psec = [...document.querySelectorAll('#info tr.psec')].reverse().find(ps => ps.compareDocumentPosition(vis) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (psec && psec.classList.contains('closed')) psec.click();
    vis.scrollIntoView({ block: 'nearest' });
  }
}

// выбор конкретной обработки: строка(и) таблицы + overlay на канвасе (двусторонняя связь).
// mode: null — заменить выбор; 'ctrl' — переключить строку; 'shift' — диапазон строк.
// Если #info уже показывает этот узел — silent (без showInfo): иначе первый клик
// убивает элемент до dblclick и правка даблкликом не работает.
function selectOpRow(n, kind, i, mode) {
  const item = { kind, i };
  const key = s => s.kind + ':' + s.i;
  // СПЕКТР ВЫБРАННЫХ ОПЕРАЦИЙ считаем ДО смены узла: showInfo при смене узла
  // снимает выделение операций (clearSelOp), поэтому итоговое состояние
  // восстанавливаем ПОСЛЕ показа узла.
  let next = [item];
  if (mode === 'ctrl') {
    // мультивыделение осмысленно только внутри одного узла: операции другого
    // узла (индексы чужих массивов) не переносятся — заменяем выбор
    const cur = infoNode === n ? selOps.slice() : [];
    const at = cur.findIndex(s => key(s) === key(item));
    if (at >= 0) cur.splice(at, 1); else cur.push(item);
    next = cur;
    if (!next.length) { clearSelOp(); selectByUids([String(n.uid)], { silent: true }); return; }
  } else if (mode === 'shift' && selOps.length && infoNode === n) {
    const rows = [...document.querySelectorAll('#info tr.oprow')];
    const kOf = tr => tr.dataset.kind + ':' + tr.dataset.i;
    const a = rows.findIndex(tr => kOf(tr) === key(selOps[selOps.length - 1]));
    const b = rows.findIndex(tr => kOf(tr) === key(item));
    if (a >= 0 && b >= 0) {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      next = rows.slice(lo, hi + 1).map(tr => ({ kind: tr.dataset.kind, i: +tr.dataset.i }));
    } else next = [item];
  }
  selectByUids([String(n.uid)], { silent: infoNode === n });
  selOps = next;
  const last = selOps[selOps.length - 1];
  selOp = last;
  markOps(n, selOps.map(s => ({ kind: s.kind, i: s.i })));
  applyOpSel();
  // та же обработка(и) подсвечивается и в структуре (двусторонняя связь).
  // ВНИМАНИЕ: selectByUids мог снять выделение (clearSelOp) — берём обработки
  // из selOps, а не из selOp.
  setSelectedFeature(n.uid, selOps.map(s => s.kind + ':' + s.i));
  // selOps выставлены ПОСЛЕ selectByUids (там refresh видел старое состояние)
  // — пересоздать манипулятор под выбранное отверстие.
  refreshElasticHandles();
}

/**
 * Выбор отверстия в 3D: присадка фурнитуры (`h.fast`) выбирается ЧЕРЕЗ свой
 * крепёж — отверстие не самостоятельная сущность. Свободное отверстие
 * выбирается как обработка панели (строка таблицы + подсветка).
 * @returns {boolean} клик обработан?
 */
function selectHoleAt3D(n, idx, mode) {
  const t = holePickTarget(st.currentModel.root, n, idx);
  if (!t) return false;
  if (t.kind === 'hole') { selectOpRow(n, 'hole', idx, mode); return true; }
  if (t.kind === 'fastener') {
    const uid = uk(t.uid);
    if (mode === 'ctrl' || mode === 'shift') {
      const cur = new Set(getSelected().map(String));
      if (cur.has(uid)) cur.delete(uid); else cur.add(uid);
      selectByUids([...cur]);
    } else {
      selectByUids([uid]);
    }
    setStats('отверстие — присадка фурнитуры: ' + (t.node.name || t.uid));
    return true;
  }
  // Владелец потерян (битая ссылка fast): отдельного выбора отверстия нет —
  // клик поглощаем, чтобы отверстие не выделилось «само по себе».
  setStats('отверстие привязано к отсутствующему крепежу: ' + (t.hole.fast));
  return true;
}

// секции «Пазы»/«Отверстия»: сворачиваемые группы, свои колонки, даблклик-правка
// ponytail: секции с «+» рендерятся всегда (даже пустые) — иначе первую обработку не добавить
function opTablesHtml(p) {
  let h = '';
  const cuts = p.cuts || [], holes = p.holes || [];
  {
    h += secRow('Пазы (' + cuts.length + ') <button class="opadd" data-kind="cut" title="Добавить паз">+</button>');
    const groups = groupCuts(cuts);
    for (const g of groups) {
      h += '<tr class="opgroup"><td colspan="2">' + esc(g.title) + ' (' + g.indices.length + ')</td></tr>';
      let hdr;
      if (g.kind === 'straight') hdr = ['Имя', 'Ш', 'ГЛ', 'Смещ.', ''];
      else if (g.kind === 'bevel') hdr = ['Имя', 'Угол', 'ГЛ', ''];
      else if (g.kind === 'round') hdr = ['Имя', 'R', ''];
      else if (g.kind === 'contour') hdr = ['Имя', 'Sign', 'Контур', ''];
      else hdr = ['Имя', 'w', 'd', 'Угол', 'R', 'off', ''];
      h += '<tr class="opgw"><td colspan="2"><table class="opgrid"><thead><tr>' + hdr.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>';
      for (const i of g.indices) {
        const c = cuts[i], m = cutMetrics(c, p.thickness);
        const pn = cutProfileName(c);
        const nm = esc(c.name || c.sign || 'паз ' + (i + 1))
          + (pn && pn !== c.name && pn !== c.sign ? '<span class="opprof"> · ' + esc(pn) + '</span>' : '');
        h += '<tr class="oprow" data-kind="cut" data-i="' + i + '">';
        if (g.kind === 'contour') {
          h += '<td class="opnm">' + nm + '</td><td>' + esc(c.sign || '') + '</td>' +
            '<td><a class="opcontour" data-oi="' + i + '" href="#">открыть</a></td>' +
            '<td><button class="opdel" data-oi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        } else if (g.kind === 'straight') {
          const w = c.w || (m ? +m.w.toFixed(1) : ''), d = c.d || (m ? +m.d.toFixed(1) : '');
          h += '<td class="opnm">' + nm + '</td>' +
            opCell('cut', i, 'w', w) + opCell('cut', i, 'd', d) + opCell('cut', i, 'off', c.off || 0) +
            '<td><button class="opdel" data-oi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        } else if (g.kind === 'bevel') {
          h += '<td class="opnm">' + nm + '</td>' + opCell('cut', i, 'ang', c.ang || 0) +
            (m ? opCell('cut', i, 'd', c.d || +m.d.toFixed(1)) : '<td></td>') +
            '<td><button class="opdel" data-oi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        } else if (g.kind === 'round') {
          h += '<td class="opnm">' + nm + '</td>' + opCell('cut', i, 'r', c.r || 0) +
            '<td><button class="opdel" data-oi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        } else {
          h += '<td class="opnm">' + nm + '</td>' + opCell('cut', i, 'w', c.w || (m ? +m.w.toFixed(1) : '')) +
            opCell('cut', i, 'd', c.d || (m ? +m.d.toFixed(1) : '')) + opCell('cut', i, 'ang', c.ang || 0) +
            opCell('cut', i, 'r', c.r || 0) + opCell('cut', i, 'off', c.off || 0) +
            '<td><button class="opdel" data-oi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        }
        h += '</tr>';
      }
      h += '</tbody></table></td></tr>';
    }
  }
  {
    h += secRow('Отверстия (' + holes.length + ') <button class="opadd" data-kind="hole" title="Добавить отверстие">+</button>');
    const groups = groupHoles(holes);
    const bb = contourBBox(p.contour);
    for (const g of groups) {
      h += '<tr class="opgroup"><td colspan="2">' + esc(g.title) + ' (' + g.indices.length + ')</td></tr>';
      const hdr = g.kind === 'vert'
        ? ['X', 'Y', 'Ø', 'ГЛ', 'Режим', 'Сторона', '']
        : ['X', 'Y', 'Z', 'Ось', 'Ø', 'ГЛ', 'Смещ.', ''];
      h += '<tr class="opgw"><td colspan="2"><table class="opgrid"><thead><tr>' + hdr.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>';
      for (const i of g.indices) {
        const x = holes[i], hm = holeMetrics(x, p.thickness);
        h += '<tr class="oprow" data-kind="hole" data-i="' + i + '">';
        if (g.kind === 'vert') {
          const side = x.dz > 0 ? '1' : '2';
          h += opCell('hole', i, 'x', x.x) + opCell('hole', i, 'y', x.y) + opCell('hole', i, 'd', hm.dia) +
            opCell('hole', i, 'depth', hm.depth) + opCell('hole', i, 'mode', x.mode == null ? '0' : x.mode) +
            '<td class="opside" data-hi="' + i + '" title="Сменить сторону">' + side + '</td>' +
            '<td><button class="opdel" data-hi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        } else {
          const len = Math.hypot(x.dx || 0, x.dy || 0, x.dz || 0) || 1;
          const ax = Math.abs(x.dz) / len > 0.9 ? 'Z' : Math.abs(x.dx) / len >= Math.abs(x.dy) / len ? 'X' : 'Y';
          const coord = ax === 'X' ? x.x : ax === 'Y' ? x.y : x.z;
          const mid = ax === 'X' ? (bb.x1 - bb.x0) / 2 : ax === 'Y' ? (bb.y1 - bb.y0) / 2 : Math.abs(p.thickness || 16) / 2;
          const from0 = ax === 'X' ? bb.x0 : ax === 'Y' ? bb.y0 : 0;
          const offTxt = Math.abs(coord - (from0 + mid)) < 1 ? 'по центру' : String(Math.round(Math.min(Math.abs(coord - from0), Math.abs(coord - (from0 + 2 * mid)))));
          h += opCell('hole', i, 'x', x.x) + opCell('hole', i, 'y', x.y) + opCell('hole', i, 'z', x.z) +
            '<td class="opax">' + ax + '</td>' + opCell('hole', i, 'd', hm.dia) + opCell('hole', i, 'depth', hm.depth) +
            '<td class="opro">' + offTxt + '</td>' +
            '<td><button class="opdel" data-hi="' + i + '" title="Удалить" aria-label="Удалить">' + icon('close', { size: 12 }) + '</button></td>';
        }
        h += '</tr>';
      }
      h += '</tbody></table></td></tr>';
    }
  }
  return h;
}

function opCell(kind, i, f, v) {
  const data = kind === 'cut' ? 'data-oi="' + i + '"' : 'data-hi="' + i + '"';
  return '<td class="opval" ' + data + ' data-f="' + f + '" data-v="' + escA(v) + '" title="Двойной клик — правка">' + esc(v) + '</td>';
}

// подсветка конкретной обработки: отверстие — цветная вкладка его стенки/дна (внутри
// полости, видна через отверстие), паз — рамка bbox. ponytail: вершинный покрас грани
// не берём — материал HIGHLIGHT (общий для выделения) ломает vertexColors на чужих мешах.
function bboxOfElems(elems) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of elems) {
    if (e.t === 'circle') { const c = e.c, r = e.r || 0; x0 = Math.min(x0, c.x - r); x1 = Math.max(x1, c.x + r); y0 = Math.min(y0, c.y - r); y1 = Math.max(y1, c.y + r); continue; }
    for (const q of [e.p1, e.p2, e.c]) { if (!q) continue; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  }
  return { x0, x1, y0, y1 };
}

// полигон профиля (линии/дуги) → THREE.Shape для экструзии вдоль Z
// ponytail: shapeFromContour из build.js — умеет дуги (локальный shapeFromElems их терял →
// для выборки с дугой рисовался «странный контур»)
function shapeFromElems(elems) {
  return shapeFromContour({ elems }, THREE.Shape);
}

// Призма профиля, протянутая по пути: реальные грани операции.
// Раскладка как в BREP: X профиля → поперёк пути (N), Y → толщина (Z), станции — точки пути.
function sweepPrism(profPts, stations, zoff) {
  const n = profPts.length, m = stations.length;
  if (n < 3 || m < 2) return null;
  const V = (i, k) => {
    const s = stations[i], p = profPts[k];
    return { x: s.p.x - s.d.y * p.x, y: s.p.y + s.d.x * p.x, z: p.y + zoff };
  };
  const pos = [];
  for (let i = 0; i < m - 1; i++) {
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a = V(i, k), b = V(i, k2), c = V(i + 1, k2), d = V(i + 1, k);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      pos.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }
  for (const i of [0, m - 1]) {                       // торцы: полигон профиля на станции
    const poly = profPts.map((_, k) => V(i, k));
    let tris = [];
    try { tris = THREE.ShapeUtils.triangulateShape(poly, []); } catch (e) { tris = []; }
    for (const t of tris) {
      const a = poly[t[0]], b = poly[t[1]], c = poly[t[2]];
      if (i === 0) pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      else pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildOpObj(n, kind, idx, mesh) {
  if (kind === 'hole') {
    const h = (n.panel.holes || [])[idx];
    if (!h) return null;
    // геометрия сверла — та же, что в BREP (panelops.holeCylinder): вход на грани, глубина в материал
    const c = holeCylinder(h, n.panel.thickness);
    const through = c.through;
    const span = Math.max(0.5, c.depth);
    const r = Math.max(1, c.r) * 0.96;
    const p0 = new THREE.Vector3(c.entry.x, c.entry.y, c.entry.z);
    const dir = new THREE.Vector3(c.dir.x, c.dir.y, c.dir.z);
    if (dir.lengthSq() < 1e-9) dir.set(0, 0, 1);
    dir.normalize();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff5a1f, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false
    });
    const grp = new THREE.Group();
    const sol = [], dash = [];
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, span, 24, 1, true), mat);
    tube.position.copy(p0).addScaledVector(dir, span / 2);
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    grp.add(tube); sol.push(tube);
    if (!through) {
      // дно слепого отверстия — круг на конце оси
      const cap = new THREE.Mesh(new THREE.CircleGeometry(r, 24), mat);
      cap.position.copy(p0).addScaledVector(dir, span);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      grp.add(cap); sol.push(cap);
    }
    // пунктир входа/выхода + ось (LineDashedMaterial в этом стенде не рендерится — режем вручную)
    const dashMat = new THREE.LineBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.95, depthTest: false });
    const u = Math.abs(dir.y) < 0.9 ? new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)) : new THREE.Vector3().crossVectors(dir, new THREE.Vector3(1, 0, 0));
    const v = new THREE.Vector3().crossVectors(dir, u);
    const ring = c => {
      const pts = [];
      for (let a = 0; a <= 32; a++) { const th = a / 32 * Math.PI * 2; pts.push(new THREE.Vector3().copy(c).addScaledVector(u, r * Math.cos(th)).addScaledVector(v, r * Math.sin(th))); }
      const segs = dashedPolyline(pts, 10, 7);
      if (!segs.length) return null;
      return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(segs), dashMat);
    };
    const r1 = ring(p0); if (r1) { grp.add(r1); dash.push(r1); }
    const end = new THREE.Vector3().copy(p0).addScaledVector(dir, span);
    const r2 = ring(end); if (r2) { grp.add(r2); dash.push(r2); }
    const axisSegs = dashedPolyline([p0.clone(), end], 10, 7);
    if (axisSegs.length) { const axis = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axisSegs), dashMat); grp.add(axis); dash.push(axis); }
    grp.userData.vis = { sol, dash, through, p0: p0.clone().applyMatrix4(mesh.matrixWorld), dir: dir.clone().transformDirection(mesh.matrixWorld).normalize() };
    return grp;
  }
  const c = (n.panel.cuts || [])[idx];
  if (!c) return null;
  const t = Math.abs(n.panel.thickness || 16);
  const prof = c.prof && c.prof.elems;
  if (!prof || !prof.length) return null;
  const pb = bboxOfElems(prof);
  const grp = new THREE.Group();
  const sol = [], dash = [];
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false });
  // Пунктир: геометрия уже нарезана на штрихи (dashedSegsFromEdges), поэтому
  // материал — обычный LineBasic. LineDashedMaterial требует атрибут lineDistance,
  // которого здесь нет: на WebGPU three ругается «Vertex attribute "lineDistance"
  // not found», на WebGL пунктир вырождался в сплошную линию.
  const dashMat = new THREE.LineBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.95, depthTest: false });
  let geo, center = new THREE.Vector3(), quat = null, p0, through = false;

  const traj = c.traj && c.traj.elems;
  const isPocket = String(c.type) === '2' || !traj || !traj.length;
  if (isPocket) {
    // ВЫБОРКА/КАРМАН: prof — область в абсолютных XY панели, глубина |thick| вдоль Z.
    // Профиль уже в координатах панели — сдвигать его по bbox нельзя (было: «контур не на месте»).
    const d = Math.abs(c.thick || 0) || c.d || 0;
    if (!d) return null;
    through = d >= t - 0.5;
    const span = through ? t : d;
    const shape = shapeFromElems(prof);
    if (!shape) return null;
    geo = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false });
    // Z: thick<0 → от HighZ (как в BREP), иначе от LowZ
    const z0 = (c.thick || 0) < 0 ? t - d : 0;
    geo.translate(0, 0, z0);
    p0 = new THREE.Vector3((pb.x0 + pb.x1) / 2, (pb.y0 + pb.y1) / 2, z0);
  } else {
    // SWEEP-ПАЗ: prof — сечение (X=поперёк пути, Y=толщина), traj — путь на пласти.
    // Строим ПРИЗМУ по станциям пути (как BREP) — это реальные грани операции, не bbox.
    const stations = loftStations(traj);
    if (stations.length < 2) return null;
    const cbb = profBBox(prof);
    const isMill = !!(cbb && profileIsCutter(cbb, t)); // профиль фрезы (вне толщины)
    const faceZ = String(c.front) === '1' ? t : 0;
    const zoff = isMill ? faceZ - cbb.y1 : 0;                     // верх профиля — на грани
    through = !isMill && cbb && cbb.y0 <= 0.5 && cbb.y1 >= t - 0.5;
    const g = grooveGeom(c, t);
    const loops = !isMill && !g.closed && g.face !== 'none' ? grooveOutline(g) : [];
    const loop = loops[0];
    if (loop && loop.length >= 3) {
      // Обычный открытый паз подсвечиваем тем же митерным следом, который
      // строит чертёж. Экструзия по Z сохраняет фактическую глубину сечения.
      const shape = new THREE.Shape();
      shape.moveTo(loop[0].x, loop[0].y);
      for (let i = 1; i < loop.length; i++) shape.lineTo(loop[i].x, loop[i].y);
      shape.closePath();
      const y0 = Math.max(0, Math.min(t, cbb.y0));
      const y1 = Math.max(0, Math.min(t, cbb.y1));
      const depth = Math.max(0, y1 - y0);
      if (depth > 0) {
        geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
        geo.translate(0, 0, y0);
        through = depth >= t - 0.5;
        p0 = new THREE.Vector3(loop[0].x, loop[0].y, y0);
      }
    }
    if (!geo) geo = sweepPrism(profPolygon(prof), stations, zoff);
    if (!geo) return null;
    if (!p0) p0 = new THREE.Vector3(stations[0].p.x, stations[0].p.y, zoff);
  }
  const fill = new THREE.Mesh(geo, fillMat);
  fill.position.copy(center);
  if (quat) fill.quaternion.copy(quat);
  grp.add(fill); sol.push(fill);
  const eg = new THREE.EdgesGeometry(geo, 20);
  const solL = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0xff3333, depthTest: false }));
  solL.position.copy(center);
  if (quat) solL.quaternion.copy(quat);
  grp.add(solL); sol.push(solL);
  const dashL = new THREE.LineSegments(dashedSegsFromEdges(eg, 12, 8), dashMat);
  dashL.position.copy(center);
  if (quat) dashL.quaternion.copy(quat);
  grp.add(dashL); dash.push(dashL);
  // направление входа — вдоль +Z панели (вглубь), как у отверстий
  grp.userData.vis = { sol, dash, through, p0: p0.clone().applyMatrix4(mesh.matrixWorld), dir: new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld).normalize() };
  return grp;
}

// ── пик отверстия в 3D ──────────────────────────────────────────────────────
// Меши сверлений в сцене не живут (отверстие — вычитание в BREP-геометрии
// панели), поэтому «клик по отверстию» проверяется АНАЛИТИЧЕСКИ: локальный
// луч против осей сверлений панели (расстояние ≤ 0.96·R, как у оверлея).

/** Ближайшие точки луча (o, d — единичный) и отрезка p–p+vec: расстояние. */
function raySegDist(o, d, p, vec, len) {
  const w = o.clone().sub(p);
  const b = d.dot(vec), c = vec.dot(vec);
  const dd = d.dot(w), e = vec.dot(w);
  const den = c - b * b;
  let tSeg = den > 1e-9 ? (e - b * dd) / den : 0;
  tSeg = Math.max(0, Math.min(len, tSeg));
  const q = p.clone().addScaledVector(vec, tSeg / len);
  const tRay = q.clone().sub(o).dot(d);
  const dist = o.clone().addScaledVector(d, tRay).distanceTo(q);
  return { dist, tRay };
}

/**
 * Индекс отверстия панели под лучом камеры (или −1). Луч переводится в ЛСК
 * панели; сверло — сегмент entry→entry+dir·depth радиуса 0.96·R (как в BREP
 * panelops.holeCylinder); берётся отверстие с минимальным t вдоль луча.
 */
function pickHoleAt(n, ray) {
  const obj = objByUid.get(String(n.uid));
  if (!obj) return -1;
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const ro = ray.origin.clone().applyMatrix4(inv);
  const rd = new THREE.Vector3().copy(ray.direction).transformDirection(inv).normalize();
  const holes = (n.panel && n.panel.holes) || [];
  let best = -1, bestT = Infinity;
  for (let i = 0; i < holes.length; i++) {
    const c = holeCylinder(holes[i], n.panel.thickness);
    if (!(c.r > 0)) continue;
    const p0 = new THREE.Vector3(c.entry.x, c.entry.y, c.entry.z);
    let dir = new THREE.Vector3(c.dir.x, c.dir.y, c.dir.z);
    if (dir.lengthSq() < 1e-9) dir.set(0, 0, 1);
    dir.normalize();
    const r = raySegDist(ro, rd, p0, dir, c.depth);
    // 0.5 мм — допуск на толщину стенки у входа; tRay ≥ 0 — перед камерой
    if (r.dist <= c.r * 0.96 + 0.5 && r.tRay >= 0 && r.tRay < bestT) {
      bestT = r.tRay; best = i;
    }
  }
  return best;
}

// выделить набор операций узла: одна группа-оверлей, у каждого объекта — своя видимость по стороне камеры
function markOps(n, ops, style) {
  if (sketchMode) return;
  if (opOverlay) {
    if (opOverlay.parent) opOverlay.parent.remove(opOverlay);
    const drop = o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); };
    if (opOverlay.traverse) opOverlay.traverse(drop); else drop(opOverlay);
    opOverlay = null;
  }
  if (!n || !n.panel || !ops || !ops.length) return;
  const o = objByUid.get(String(n.uid));
  const mesh = o && (o.isMesh ? o : (o.children || []).find(c => c.isMesh));
  if (!mesh) return;
  const panelSel = style === 'panel';
  const selFill = panelSel ? new THREE.MeshBasicMaterial({
    color: token('--bv-accent', '#4a90d9'), side: THREE.DoubleSide, transparent: true, opacity: 0.45,
    depthWrite: false, depthTest: false,
  }) : null;
  const selLine = panelSel ? new THREE.LineBasicMaterial({
    color: token('--bv-accent', '#4a90d9'), transparent: true, opacity: 0.95, depthTest: false,
  }) : null;
  const grp = new THREE.Group();
  for (const { kind, i } of ops) {
    const obj = buildOpObj(n, kind, i, mesh);
    if (!obj) continue;
    obj.traverse(c => {
      c.renderOrder = 999;
      if (panelSel && c.material) c.material = c.isLine ? selLine : selFill;
      c.userData.op = { node: n, kind, idx: i };
      if (panelSel) c.userData.panelSel = true;
    });
    grp.add(obj);
  }
  if (!grp.children.length) return;
  mesh.add(grp);
  opOverlay = grp;
}

function markOp(n, kind, idx) {
  markOps(n, kind != null && idx != null && idx >= 0 ? [{ kind, i: idx }] : []);
}

/** Все обработки панели (отверстия + пазы/выборки) — для подсветки панели. */
function allPanelOps(n) {
  if (!n || !n.panel) return [];
  const out = [];
  (n.panel.holes || []).forEach((_, i) => out.push({ kind: 'hole', i }));
  (n.panel.cuts || []).forEach((_, i) => out.push({ kind: 'cut', i }));
  return out;
}

/** Панель выделена — показать её отверстия/пазы/выборки гранями выделения. */
function refreshPanelOpsHighlight() {
  if (selOps.length) return; // выбрана конкретная строка — её подсветит markOps
  const panels = getSelected().map(findNode).filter(n => n && n.panel);
  if (panels.length === 1) markOps(panels[0], allPanelOps(panels[0]), 'panel');
  else markOps(null);
}

// ── СТЫКОВКА ПРИ ПЕРЕНОСЕ ────────────────────────────────────────────────
// Магнит к граням других панелей/блоков вдоль оси переноса. Кэш габаритов
// строится на один drag (модель во время перетаскивания не меняется).
let snapTargetsCache = null;
let snapTargetsCacheRoot = null;

function snapTargetsFor(node) {
  const root = st.currentModel && st.currentModel.root;
  if (!root) return [];
  if (snapTargetsCache && snapTargetsCacheRoot === root) return snapTargetsCache;
  const skip = new Set();
  const addSub = (n) => { if (n.uid != null) skip.add(String(n.uid)); for (const c of n.children || []) addSub(c); };
  addSub(node);
  // Предки: только с uid и без повторов — узлы БЕЗ uid (старые нативные
  // блоки) ломали цикл: findParent(root, undefined) возвращал одного и того
  // же предка вечно → браузер зависал при переносе фурнитуры магнитом.
  for (let p = findParent(root, node.uid); p; ) {
    if (p.uid == null) break;
    const pk = String(p.uid);
    if (skip.has(pk)) break;
    skip.add(pk);
    p = findParent(root, pk);
  }
  const out = [];
  const walk = (n, skipped) => {
    if (!n) return;
    const sk = skipped || skip.has(String(n.uid));
    if (!sk && !isHidden(n.visible) && (n.panel || n.type === 'block')) {
      const b = worldBoxOf(n);
      if (b) out.push({ uid: n.uid, name: n.name || '', box: b });
    }
    for (const c of n.children || []) walk(c, sk);
  };
  walk(root, false);
  snapTargetsCache = out;
  snapTargetsCacheRoot = root;
  return out;
}

/**
 * Скорректировать смещение вдоль оси так, чтобы ближняя/дальняя грань
 * перемещаемого объекта встала вплотную к грани другой панели (порог 8 мм).
 */
function snapMoveDelta(node, axis, dist, dir) {
  if (!node || !dir || !st.currentModel || !st.currentModel.root) return { dist };
  const wa = [0, 1, 2].reduce((best, a) => Math.abs(dir[a] || 0) > Math.abs(dir[best] || 0) ? a : best, 0);
  const coef = Number(dir[wa]) || 0;
  if (Math.abs(coef) < 0.25) return { dist };   // ось почти в плоскости — не магнитим
  const box = worldBoxOf(node);
  if (!box) return { dist };
  const shift = coef * dist;
  const prop = [box.min[wa] + shift, box.max[wa] + shift];
  let best = null;
  for (const t of snapTargetsFor(node)) {
    for (const edge of [t.box.min[wa], t.box.max[wa]]) {
      for (let i = 0; i < 2; i++) {
        const diff = edge - prop[i];
        if (Math.abs(diff) <= 8 && (!best || Math.abs(diff) < Math.abs(best.diff))) {
          best = { diff, edge, name: t.name, i };
        }
      }
    }
  }
  if (!best) return { dist: Math.round(dist * 10) / 10 };
  return {
    dist: dist + best.diff / coef,
    snap: (best.i === 0 ? 'min' : 'max') + '→' + Math.round(best.edge * 10) / 10 + (best.name ? ' ' + best.name : ''),
  };
}

/** Параметр схемы крепежа: отступы, шаг, режим — с переразложением и историей. */
function commitSchemeField(n, field, value) {
  if (!n || !isFastenerScheme(n)) return;
  const label = field === 'offsetStart' ? 'Схема: отступ от начала'
    : field === 'offsetEnd' ? 'Схема: отступ от конца'
      : field === 'step' ? 'Схема: шаг'
        : field === 'stepMode' ? 'Схема: режим шага'
          : field === 'count' ? 'Схема: количество'
            : field === 'mainName' ? 'Схема: основной крепёж'
              : field === 'auxName' ? 'Схема: вспомогательный крепёж'
                : 'Схема: ' + field;
  editNode(n, label + ' → ' + value, nn => {
    nn.scheme = { ...(nn.scheme || {}) };
    if (field === 'stepMode') nn.scheme.stepMode = value === 'grid32' ? 'grid32' : 'equal';
    else if (field === 'mainName' || field === 'auxName') {
      if (!value) delete nn.scheme[field];
      else nn.scheme[field] = value;
    } else if (field === 'count') {
      if (value === '' || value == null) delete nn.scheme.count;
      else nn.scheme.count = Math.max(1, Math.round(Number(value) || 1));
    } else nn.scheme[field] = Math.max(0, Number(value) || 0);
    if (field !== 'mainName' && field !== 'auxName') layoutScheme(st.currentModel.root, nn, {});
  });
}

/** Перенос панели из свойств: вместе с ней едет ВСЯ присоединённая фурнитура. */
function editPanelPosWithSchemes(n, ax, val) {
  if (!n || !n.panel) return;
  const root = st.currentModel.root;
  const furn = furnitureOfNodes(root, [n]);
  const beforePos = n.pos ? { ...n.pos } : { x: 0, y: 0, z: 0 };
  const delta = Number(val) - (Number(beforePos[ax]) || 0);
  // pos.* — ЛОКАЛЬНАЯ ось панели, а фурнитура двигается в мире: переводим ось
  const axI = ax === 'x' ? 0 : ax === 'y' ? 1 : 2;
  const frame = modelWorldFrame(root, n.uid);
  // pos.* — в осях РОДИТЕЛЯ: мировой поворот родителя = мировой * обратный свой
  const qw = frame && Array.isArray(frame.quat) ? frame.quat : [0, 0, 0, 1];
  const qn = n.quat ? [n.quat.x, n.quat.y, n.quat.z, n.quat.w] : [0, 0, 0, 1];
  const unit = [0, 0, 0];
  unit[axI] = 1;
  const dir = quatRot(quatMul(qw, quatConj(qn)), unit);
  const world = { x: dir[0] * delta, y: dir[1] * delta, z: dir[2] * delta };
  const panels = new Set([n]);
  if (furn) for (const p of furn.panels) panels.add(p);
  const holeSnap = snapHoles([...panels]);
  const hasFurn = !!(furn && furn.frames.length);
  const apply = () => {
    n.pos = { ...(n.pos || {}), [ax]: Number(val) };
    syncNodeTransform(objByUid.get(uk(n.uid)), n);
    if (hasFurn) {
      const touched = moveFurniture(root, furn, world);
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
      for (const p of touched) if (String(p.uid) !== String(n.uid)) rebuildNodeObject(p);
      for (const fr of furn.frames) rebuildNodeObject(fr.node);
    }
    rebuildNodeObject(n);
    // панель переехала на крепёж без отверстий (вынесенный ранее) — пересверливаем
    redrillFurnitureAroundPanels(root, [n]);
  };
  const revert = () => {
    n.pos = { ...beforePos };
    syncNodeTransform(objByUid.get(uk(n.uid)), n);
    if (hasFurn) {
      restorePanelFurniture(furn);
      for (const fr of furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
    }
    restoreFastenerHoles(holeSnap);
    rebuildNodeObject(n);
    if (hasFurn) for (const fr of furn.frames) rebuildNodeObject(fr.node);
  };
  histOp('Позиция панели ' + 'XYZ'[axI] + ' → ' + val, apply, revert);
}

/* Tab-навигация по полям свойств: правка перерендеривает панель и фокус
   теряется — запоминаем направление и восстанавливаем на следующем рендере. */
let pendingTabFocus = null;
function tryFocusPending(force = false) {
  if (!pendingTabFocus) return false;
  // pending живёт короткое окно: правка перерендеривает свойства дважды
  // (reselect: selectByUids + showInfo) — фокус восстанавливаем на КАЖДОМ
  // рендере, пока окно не истекло или пользователь не ушёл в другое поле.
  if (!force && Date.now() > pendingTabFocus.until) { pendingTabFocus = null; return false; }
  const inputs = [...document.querySelectorAll('#info input.nin, #info select.nin')]
    .filter(i => i.offsetParent !== null || i === document.activeElement);
  const idx = inputs.findIndex(i => i.dataset.nk === pendingTabFocus.key);
  if (idx < 0) return false;                    // DOM ещё старый/перерендер не пришёл
  // прежний элемент на месте при dirty-правке = перерендер ещё не случился:
  // фокусироваться в него бессмысленно (его вот-вот заменят) — ждём новый DOM
  if (inputs[idx] === pendingTabFocus.el && pendingTabFocus.dirty && !force) return false;
  const target = inputs[idx + pendingTabFocus.dir];
  pendingTabFocus.focused = true;
  if (target) { target.focus(); if (target.select) try { target.select(); } catch (e) { /* select div */ } }
  return true;
}

// inline-правка свойств: change → editNode (история + пересборка BREP)
function bindPropEdit(el, n) {
  const num = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : null; };
  el.querySelectorAll('input.nin, select.nin').forEach(inp => {
    inp.addEventListener('focus', () => { inp._startVal = inp.value; });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') showInfo(n);
      // Enter вне формы не fires change — применяем через blur (иначе правка «не работает»)
      else if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
      // Tab/Shift+Tab: blur применяет правку (перерендер), фокус восстанавливаем дальше
      else if (e.key === 'Tab') {
        e.preventDefault();
        const dirty = inp._startVal !== undefined && inp.value !== inp._startVal;
        pendingTabFocus = { key: inp.dataset.nk, dir: e.shiftKey ? -1 : 1, el: inp, dirty, focused: false, until: Date.now() + 1500 };
        inp.blur();
        if (!dirty) tryFocusPending(true);
        else {
          // повторять, пока showInfo не перерендерит и не заберёт pending;
          // в конце — форсированно в текущий DOM (правка могла не примениться)
          let tries = 0;
          const retry = () => {
            if (!pendingTabFocus || pendingTabFocus.focused) return;
            if (tryFocusPending()) return;
            if (++tries < 40) setTimeout(retry, 50);
            else tryFocusPending(true);
          };
          setTimeout(retry, 50);
        }
      }
    });
    inp.addEventListener('change', () => {
      const k = inp.dataset.nk;
      if (k) {
        // поля узла/панели
        const isCount = k === 'scheme.count';
        // числовое поле с математикой: «+20» к текущему, «58+20» — выражение
        const val = inp.classList.contains('nin-num')
          ? (isCount && String(inp.value).trim() === '' ? ''
            : evalNumericField(inp.value, Number(inp._startVal), { minusRelative: !k.startsWith('pos.') }))
          : inp.value;
        if (val == null && inp.classList.contains('nin-num')) { showInfo(n); return; }
        if (k === 'visible') {
          setVisOp([n], val === '1' || val === 1);
        } else if (k === 'matColor') {
          // css #rrggbb → Delphi TColor (0x00BBGGRR) строкой, как в файлах
          const m = String(val).match(/^#([0-9a-f]{6})$/i);
          if (!m) { showInfo(n); return; }
          const r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4, 6), 16);
          const delphi = (((b << 16) | (g << 8) | r) >>> 0).toString(16).padStart(6, '0');
          const before = n.panel.matColor || '';
          if (before === delphi) return;
          histOp('Цвет материала: ' + (n.artPos || n.name || n.uid), () => {
            n.panel.matColor = delphi;
            rebuildNodeObject(n);
          }, () => {
            n.panel.matColor = before;
            rebuildNodeObject(n);
          });
        } else if (k.startsWith('pos.')) {
          const ax = k.slice(4);
          if (n.panel) editPanelPosWithSchemes(n, ax, val);
          else editNode(n, 'Позиция ' + ax + ' → ' + val, nn => { nn.pos = nn.pos || { x: 0, y: 0, z: 0 }; nn.pos[ax] = val; });
        } else if (k.startsWith('gsize.')) {
          const t2 = Number(n.panel && n.panel.tex) === 2;
          const localAxis = (k === 'gsize.first') ? (t2 ? 1 : 0) : (t2 ? 0 : 1);
          // текущая длина — по контуру (движок ресайза считает от него; у скриптовых панелей gsize нет)
          const cb = n.panel && n.panel.contour ? contourBBox(n.panel.contour) : null;
          const cur = localAxis === 0
            ? (cb ? cb.x1 - cb.x0 : (n.gsize && n.gsize.x))
            : (cb ? cb.y1 - cb.y0 : (n.gsize && n.gsize.y));
          if (!applyPanelSizeEdit(n, localAxis, val, cur)) showInfo(n);
        } else if (k.startsWith('scheme.')) {
          commitSchemeField(n, k.slice(7), val);
        } else if (k === 'p.mat') {
          // имя материала: новый в проекте ⇒ предупредить о создании; существующий ⇒ о переносе
          const oldMat = String(n.panel.mat || '');
          const suffix = oldMat.includes('\r') ? oldMat.slice(oldMat.indexOf('\r')) : '';
          const newMat = String(val) + suffix;
          if (newMat === oldMat) { showInfo(n); return; }
          let exists = false;
          for (const x of allNodes()) {
            if (x !== n && x.panel && String(x.panel.mat || '') === newMat) { exists = true; break; }
          }
          const msg = exists
            ? 'Материал «' + val + '» уже есть в проекте. Перенести деталь в этот материал?'
            : 'Материал «' + val + '» отсутствует в проекте. Создать новый материал для детали?';
          if (!confirm(msg)) { showInfo(n); return; }
          editNode(n, 'Материал → ' + val, nn => { nn.panel.mat = newMat; });
        } else if (k.startsWith('p.')) {
          const f = k.slice(2);
          editNode(n, 'Панель: ' + f + ' → ' + val, nn => {
            if (f === 'thickness') {
              const oldT = nn.panel.thickness;
              migratePanelThickness(nn.panel, oldT, val, false);
            }
            nn.panel[f] = val;
          });
        } else {
          editNode(n, (k === 'name' ? 'Имя' : k === 'artPos' ? 'Позиция' : 'Обозн.') + ' → ' + val, nn => { nn[k] = val; });
        }
      }
    });
  });

  bindOpsTables(el, () => n);
}

/**
 * Привязки таблиц обработок (пазы/отверстия): даблклик-правка, flip стороны,
 * +/удаление, выбор строки. ownerOf(elm) → панель-владелец (в мультивыделении
 * таблицы нескольких панелей подряд, владелец — по ближайшей строке-маркеру).
 * hooks: {multi, onBack} — в мульти перерендер через onBack, выбор строки
 * не схлопывает мультивыделение в одиночное.
 */
function bindOpsTables(el, ownerOf, hooks = {}) {
  const num = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : null; };
  const back = (n) => { if (hooks.onBack) hooks.onBack(); else showInfo(n); };
  el.querySelectorAll('td.opval').forEach(td => {
    td.addEventListener('dblclick', () => {
      const n = ownerOf(td);
      if (!n || td.querySelector('input')) return;
      const raw = String(td.dataset.v != null ? td.dataset.v : td.textContent).trim();
      const inp = document.createElement('input');
      inp.className = 'nin nin-num opin';
      inp.value = raw;
      td.textContent = '';
      td.appendChild(inp);
      inp.focus(); inp.select();
      inp.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') back(n);
        if (e.key === 'Enter') { inp.blur(); }
      });
      inp.addEventListener('change', () => {
        const cv = num(inp.value);
        if (cv == null) { back(n); return; }
        commitOpCell(n, td, cv, hooks);
      });
    });
  });
  el.querySelectorAll('td.opside').forEach(td => {
    td.addEventListener('click', () => {
      const n = ownerOf(td);
      if (!n) return;
      const i = +td.dataset.hi;
      const h = (n.panel.holes || [])[i];
      if (h && h.fast != null) { setStats('сторона отверстия задаётся фурнитурой — измените её форму сверления'); return; }
      editNode(n, 'Отв. #' + (i + 1) + ': сторона → ' + (td.textContent.trim() === '1' ? '2' : '1'), nn => {
        flipHoleSide(nn.panel.holes[i], nn.panel.thickness);
      });
    });
  });
  el.querySelectorAll('button.opdel').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = ownerOf(btn);
      if (!n) return;
      const isCut = btn.dataset.oi != null;
      const i = +(isCut ? btn.dataset.oi : btn.dataset.hi);
      const arr = isCut ? n.panel.cuts : n.panel.holes;
      if (!arr || !arr[i]) return;
      const nm = isCut ? (arr[i].name || arr[i].sign || '#' + (i + 1)) : ('#' + (i + 1) + ' Ø' + (arr[i].d || ''));
      const h = !isCut ? arr[i] : null;
      if (h && h.fast != null) {
        // Удаление отверстия фурнитуры = удаление соответствующей формы
        // сверления у владельца; иначе redrill вернёт его обратно.
        const fastNode = findNode(h.fast);
        const part = Number.isInteger(h._part) ? h._part : -1;
        if (fastNode && fastNode.fast && fastNode.fast.drill && fastNode.fast.drill[part]) {
          editNode(fastNode, 'Удалить форму сверления: ' + (fastNode.name || ''), nn => {
            nn.fast.drill.splice(part, 1);
          });
          if (!hooks.multi) setTimeout(() => { if (findNode(n.uid)) selectByUids([String(n.uid)]); }, 0);
        } else setStats('не найдена форма сверления этого отверстия');
        return;
      }
      editNode(n, (isCut ? 'Удалить паз ' : 'Удалить отв. ') + nm, nn => {
        (isCut ? nn.panel.cuts : nn.panel.holes).splice(i, 1);
      });
    });
  });
  el.querySelectorAll('button.opadd').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation(); // «+» внутри заголовка psec — не сворачивать секцию
      const n = ownerOf(btn);
      if (!n) return;
      const isCut = btn.dataset.kind === 'cut';
      const kind = isCut ? 'cut' : 'hole';
      let j = -1;
      editNode(n, isCut ? 'Добавить паз' : 'Добавить отверстие', nn => {
        j = isCut ? addCut(nn.panel) : addHole(nn.panel);
      });
      // editNode→reshow перерисует таблицу; маркер и строка — после этого
      if (!hooks.multi) setTimeout(() => { if (j >= 0) selectOpRow(n, kind, j); }, 0);
    });
  });
  el.querySelectorAll('a.opcontour').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      alert('Редактор контуров — в разработке (задача 2 линейки)');
    });
  });
  el.querySelectorAll('tr.oprow').forEach(tr => {
    tr.addEventListener('click', e => {
      if (e.target.closest('input,button,a,td.opside')) return;
      const n = ownerOf(tr);
      if (!n) return;
      if (hooks.multi) {
        document.querySelectorAll('#info tr.oprow.sel').forEach(x => x.classList.remove('sel'));
        tr.classList.add('sel');
        clearSelOp();
        markOps(n, [{ kind: tr.dataset.kind, i: +tr.dataset.i }]);
        return;
      }
      const mode = (e.ctrlKey || e.metaKey) ? 'ctrl' : e.shiftKey ? 'shift' : null;
      selectOpRow(n, tr.dataset.kind, +tr.dataset.i, mode);
    });
  });
}

// коммит даблклик-ячейки таблицы обработок
function commitOpCell(n, td, v, hooks = {}) {
  const back = () => { if (hooks.onBack) hooks.onBack(); else showInfo(n); };
  const isCut = td.dataset.oi != null;
  const i = +(isCut ? td.dataset.oi : td.dataset.hi);
  const f = td.dataset.f;
  if (isCut) {
    const c = n.panel.cuts[i];
    if (f === 'w' || f === 'd') {
      const m = cutMetrics(c, n.panel.thickness);
      const w = f === 'w' ? v : (c.w || (m ? +m.w.toFixed(1) : 0));
      const d = f === 'd' ? v : (c.d || (m ? +m.d.toFixed(1) : 0));
      if (!(w > 0) || !(d > 0)) { back(); return; }
      editNode(n, 'Паз ' + (c.name || c.sign || '#' + (i + 1)) + ': Ш' + w + ' ГЛ' + d, nn => {
        resizeCut(nn.panel.cuts[i], nn.panel.thickness, w, d);
      });
    } else {
      editNode(n, 'Паз ' + (c.name || c.sign || '#' + (i + 1)) + ': ' + f + ' → ' + v, nn => { nn.panel.cuts[i][f] = v; });
    }
  } else {
    const h = n.panel.holes[i];
    if (h && h.fast != null) {
      // Отверстие — производное фурнитуры: правим её форму сверления.
      // Глубина/диаметр/режим меняют и фурнитуру, и отверстие; координаты
      // двигаются только вместе с крепежом.
      const fastNode = findNode(h.fast);
      const part = Number.isInteger(h._part) ? h._part : -1;
      const form = fastNode && fastNode.fast && fastNode.fast.drill && fastNode.fast.drill[part];
      if (!form) { setStats('не найдена форма сверления этого отверстия'); back(); return; }
      if (f === 'x' || f === 'y' || f === 'z') {
        setStats('координата отверстия задаётся положением фурнитуры — перемещайте крепёж');
        back();
        return;
      }
      editNode(fastNode, 'Фурнитура ' + (fastNode.name || '') + ': ' + f + ' → ' + v, nn => {
        const d = nn.fast.drill[part];
        if (f === 'd') d.r = v / 2;
        else if (f === 'depth') d.depth = Math.abs(v) || d.depth;
        else if (f === 'mode') d.mode = Number(v);
      });
      if (!hooks.multi) setTimeout(() => { if (findNode(n.uid)) selectByUids([String(n.uid)]); }, 0);
      return;
    }
    if (f === 'mode') {
      editNode(n, 'Отв. #' + (i + 1) + ': режим → ' + v, nn => { nn.panel.holes[i].mode = String(v); });
    } else {
      editNode(n, 'Отв. #' + (i + 1) + ': ' + f + ' → ' + v, nn => {
        editHole(nn.panel.holes[i], nn.panel.thickness,
          f === 'd' ? { dia: v } : f === 'depth' ? { depth: v } : f === 'x' ? { x: v } : { y: v });
      });
    }
  }
}
function row(k, v) { return '<tr><td class="label">' + k + '</td><td class="value">' + (v == null ? '' : v) + '</td></tr>'; }

// групповой выбор: общие свойства, несовпадения — прочерк (редактор «правка всем» — следующим этапом)
/** Батч-правка панелей ОДНОЙ записью истории: снапшот panel+pos+quat каждого
 *  узла, apply = восстановить снапшот → fn → пересборка узла; revert — откат. */
function batchEditPanels(panels, label, fn) {
  const snaps = panels.map((n) => ({
    n,
    panel: JSON.stringify(n.panel),
    pos: n.pos ? { ...n.pos } : null,
    quat: n.quat ? { ...n.quat } : null,
    name: n.name, artPos: n.artPos, desig: n.desig,
  }));
  const restore = (s) => {
    s.n.panel = JSON.parse(s.panel);
    if (s.pos) s.n.pos = { ...s.pos };
    if (s.quat) s.n.quat = { ...s.quat };
    s.n.name = s.name; s.n.artPos = s.artPos; s.n.desig = s.desig;
  };
  const apply = () => {
    for (const s of snaps) {
      restore(s);
      fn(s.n);
      rebuildNodeObject(s.n);
      refreshRow(treeEl, s.n);
    }
  };
  const revert = () => {
    for (const s of snaps) {
      restore(s);
      rebuildNodeObject(s.n);
      refreshRow(treeEl, s.n);
    }
  };
  histOp(label, apply, revert);
}

/** Батч-габарит панелей (Высота/Ширина) одним планом на узел, одна запись истории. */
function batchResizePanels(panels, first, target) {
  const plans = [];
  for (const n of panels) {
    const t2 = Number(n.panel.tex) === 2;
    const localAxis = first ? (t2 ? 1 : 0) : (t2 ? 0 : 1);
    const cb = n.panel.contour ? contourBBox(n.panel.contour) : null;
    const cur = cb ? (localAxis === 0 ? cb.x1 - cb.x0 : cb.y1 - cb.y0) : 0;
    const plan = planPanelSizeEdit(n, localAxis, target, cur);
    if (plan) plans.push(plan);
  }
  if (!plans.length) return false;
  const root = st.currentModel.root;
  const snap = snapshotElasticPlans(plans);
  const applyAll = () => { for (const p of plans) applyElasticPlanModel(root, p); redrillPlansFurniture(root, plans); };
  applyAll();
  const reselect = () => {
    applyPlansToScene(plans);
    selectByUids(panels.map((n) => String(n.uid)));
  };
  histOp('Габарит панелей (' + panels.length + '): ' + (first ? 'Высота' : 'Ширина') + ' → ' + round3(target) + ' мм',
    () => { restoreElasticTree(snap); applyAll(); reselect(); },
    () => { restoreElasticTree(snap); reselect(); });
  return true;
}

/** Батч-правка Положения панелей: pos[ax]=val каждой + фурнитура едет миром
 *  (как editPanelPosWithSchemes, но одним шагом истории на всех). */
function batchEditPanelPos(panels, ax, val) {
  const root = st.currentModel.root;
  const axI = ax === 'x' ? 0 : ax === 'y' ? 1 : 2;
  const per = panels.map((n) => {
    const beforePos = n.pos ? { ...n.pos } : { x: 0, y: 0, z: 0 };
    const frame = modelWorldFrame(root, n.uid);
    const qw = frame && Array.isArray(frame.quat) ? frame.quat : [0, 0, 0, 1];
    const qn = n.quat ? [n.quat.x, n.quat.y, n.quat.z, n.quat.w] : [0, 0, 0, 1];
    const unit = [0, 0, 0]; unit[axI] = 1;
    const dir = quatRot(quatMul(qw, quatConj(qn)), unit);
    const delta = Number(val) - (Number(beforePos[ax]) || 0);
    return {
      n, beforePos,
      world: { x: dir[0] * delta, y: dir[1] * delta, z: dir[2] * delta },
      furn: furnitureOfNodes(root, [n]),
    };
  });
  const furnAll = furnitureOfNodes(root, panels);
  const holeSnap = snapHoles([...new Set([...panels, ...(furnAll ? furnAll.panels : [])])]);
  const apply = () => {
    for (const it of per) {
      it.n.pos = { ...(it.n.pos || {}), [ax]: Number(val) };
      syncNodeTransform(objByUid.get(uk(it.n.uid)), it.n);
      const touched = moveFurniture(root, it.furn, it.world);
      for (const fr of it.furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
      for (const p of touched) if (String(p.uid) !== String(it.n.uid)) rebuildNodeObject(p);
      rebuildNodeObject(it.n);
      for (const fr of it.furn.frames) rebuildNodeObject(fr.node);
    }
    redrillFurnitureAroundPanels(root, panels);
  };
  const revert = () => {
    for (const it of per) {
      it.n.pos = { ...it.beforePos };
      syncNodeTransform(objByUid.get(uk(it.n.uid)), it.n);
    }
    if (furnAll) restorePanelFurniture(furnAll);
    for (const it of per) for (const fr of it.furn.frames) syncNodeTransform(objByUid.get(uk(fr.node.uid)), fr.node);
    restoreFastenerHoles(holeSnap);
    for (const it of per) {
      rebuildNodeObject(it.n);
      for (const fr of it.furn.frames) rebuildNodeObject(fr.node);
    }
  };
  histOp('Положение панелей ' + ax.toUpperCase() + ' → ' + val + ' (' + panels.length + ')', apply, revert);
}

function showMulti(el, nodes) {
  const FIELDS = [
    ['Позиция', n => n.artPos || ''],
    ['Обозначение', n => n.desig || ''],
    ['Тип объекта', n => (n.type || '') + (n.furnType ? ' / ' + n.furnType : '')],
    ['Видимый', n => isHidden(n.visible) ? 'Нет' : 'Да'],
    ['Материал', n => (n.panel && n.panel.mat) || (n.fast && n.fast.mat) || (n.body && n.body.mat) || ''],
    ['Толщина', n => String((n.panel && n.panel.thickness) || (n.body && n.body.thick) || '')],
    ['Габариты', n => n.gsize && (n.gsize.x || n.gsize.y || n.gsize.z) ? (Number(n.panel && n.panel.tex) === 2 ? n.gsize.y + ' × ' + n.gsize.x : n.gsize.x + ' × ' + n.gsize.y) + ' × ' + n.gsize.z : ''],
    ['Цвет рёбер', n => n.edgeColor || ''],
    ['Сб. ед.', n => (n.asmUnit === 1 || n.asmUnit === '1') ? icon('check') : '—'],
    ['Смета', n => (n.estimate === 0 || n.estimate === '0') ? '—' : icon('check')],
    ['Раскрой', n => (n.cutting === 0 || n.cutting === '0') ? '—' : icon('check')],
    ['ЧПУ', n => (n.cnc === 0 || n.cnc === '0') ? '—' : icon('check')]
  ];
  const pn = nodes.filter(n => n && n.panel);
  const allPanels = pn.length === nodes.length && pn.length > 0;
  // Структура — ТА ЖЕ, что у одной панели: общие значения показаны,
  // различающиеся — символом «≠»; ввод задаёт параметр всем выбранным.
  const commonOf = (list, fn) => {
    const vals = list.map(fn);
    const same = vals.every(v => String(v) === String(vals[0]));
    return { same, val: vals[0] };
  };
  const diffTxt = (c) => c.same ? esc(c.val ?? '—') : '<span class="pdash" title="Значения различаются">≠</span>';
  const numInp = (k, c, suffix = '') => '<input class="nin nin-num" data-mk="' + k + '" value="' + (c.same ? escA(c.val ?? '') : '')
    + '" placeholder="' + (c.same ? '' : '≠') + '" title="' + (c.same ? '' : 'Значения различаются — введите, чтобы задать всем') + '"/>' + suffix;
  const selInp = (k, c, opts) => '<select class="nin nin-num" data-mk="' + k + '">'
    + (c.same ? '' : '<option value="" selected>≠ различаются</option>')
    + opts.map(([v, l]) => '<option value="' + v + '"' + (c.same && Number(c.val) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
  let h = '<table class="ptable"><colgroup><col style="width:40%"><col></colgroup>';
  h += '<tr class="phead"><td colspan="2">Выбрано элементов: ' + nodes.length + '</td></tr>';
  if (allPanels) {
    const txtInp = (k, c) => '<input class="nin" data-mk="' + k + '" value="' + (c.same ? escA(c.val ?? '') : '')
      + '" placeholder="' + (c.same ? '' : '≠') + '" title="' + (c.same ? '' : 'Значения различаются — введите, чтобы задать всем') + '"/>';
    h += row('Имя', txtInp('name', commonOf(pn, n => n.name || '')))
      + row('Позиция', txtInp('artPos', commonOf(pn, n => n.artPos || '')))
      + row('Обозначение', txtInp('desig', commonOf(pn, n => n.desig || '')))
      + row('Видимый', selInp('visible', commonOf(nodes, n => isHidden(n.visible) ? 0 : 1), [[1, 'Да'], [0, 'Нет']]));
    const mcC = commonOf(pn, n => n.panel.matColor ? tcolorHex(n.panel.matColor) : '#000000');
    h += row('Цвет материала', '<input type="color" class="nin pv-color" data-mk="matColor" value="' + (mcC.same ? mcC.val : '#000000')
      + '" title="' + (mcC.same ? 'Цвет материала: ' + mcC.val : 'Цвета различаются — выберите, чтобы задать всем') + '"/>');
    const posC = (ax) => commonOf(pn, n => (n.pos && n.pos[ax] != null) ? n.pos[ax] : 0);
    h += secRow('Положение (ЛСК владельца)')
      + row('X', numInp('pos.x', posC('x'))) + row('Y', numInp('pos.y', posC('y'))) + row('Z', numInp('pos.z', posC('z')));
    const dimOf = (first) => commonOf(pn, n => {
      const cb = n.panel.contour ? contourBBox(n.panel.contour) : null;
      if (!cb) return '';
      const t2 = Number(n.panel.tex) === 2;
      const v = first ? (t2 ? cb.y1 - cb.y0 : cb.x1 - cb.x0) : (t2 ? cb.x1 - cb.x0 : cb.y1 - cb.y0);
      return Math.round(v * 10) / 10;
    });
    h += secRow('Габариты')
      + row('Высота', numInp('gsizeFirst', dimOf(true), ' мм'))
      + row('Ширина', numInp('gsizeSecond', dimOf(false), ' мм'))
      + row('Толщина', numInp('thickness', commonOf(pn, n => n.panel.thickness), ' мм'));
    h += secRow('Материал')
      + row('Наименование', txtInp('mat', commonOf(pn, n => String(n.panel.mat || '').split('\r')[0])))
      + row('Направление текстуры', selInp('tex', commonOf(pn, n => Number(n.panel.tex) || 0), [[0, 'Не задана'], [1, 'Горизонтально'], [2, 'Вертикально'], [3, 'Произвольно']]))
      + row('Лицевая сторона', selInp('front', commonOf(pn, n => n.panel.front == null ? 2 : Number(n.panel.front)), [[2, 'Не задана'], [0, '1'], [1, '2']]))
      + '<tr><td class="label"></td><td class="value"><button id="matReplaceBtn">Заменить…</button></td></tr>'
      + '<tr><td class="label"></td><td class="value"><button id="edgeEditBtn">Кромки…</button></td></tr>';
    // Таблицы пазов/отверстий КАЖДОЙ панели — те же, что у одиночной
    // (правка/выбор/удаление работают по владельцу строки-маркера opowner)
    for (const n of pn) {
      h += '<tr class="opowner" data-owner="' + escA(n.uid) + '"><td colspan="2"><b>' + esc(n.artPos || '') + ' ' + esc(n.name || '') + '</b></td></tr>';
      h += opTablesHtml(n.panel);
    }
      // Фурнитура выбранных панелей (уникальные узлы крепежа)
      const furnMap = new Map();
      for (const n of pn) for (const x of furnitureOf(n)) furnMap.set(String(x.uid), x);
      h += secRow('Фурнитура (' + furnMap.size + ')');
      if (!furnMap.size) h += row('', 'нет');
      for (const x of furnMap.values()) {
        const id = uk(x.uid == null ? '' : x.uid);
        h += '<tr><td class="label">' + esc(x.name || 'Фурнитура') + '</td><td class="value">'
          + esc(x.artPos || '')
          + ' <button class="furnHoles" data-uid="' + escA(id) + '" title="Показать/скрыть тела сверления">'
          + ((x.fast && x.fast.showHoles === false) ? 'Показать отв.' : 'Скрыть отв.') + '</button>'
          + ' <button class="furnRep" data-uid="' + escA(id) + '" title="Заменить на другую позицию каталога">Заменить…</button>'
          + ' <button class="furnDel" data-uid="' + escA(id) + '" title="Удалить крепёж и его отверстия">Удалить</button>'
          + '</td></tr>';
      }
  } else {
    for (const [label, get] of FIELDS) {
      const vals = nodes.map(get);
      const same = vals.every(v => v === vals[0]);
      const html = same && String(vals[0] || '').startsWith('<svg');
      h += row(label, same ? (html ? vals[0] : esc(vals[0] || '—')) : '<span class="pdash" title="Значения различаются">≠</span>');
    }
    h += secRow('Общие параметры')
      + row('Видимый', selInp('visible', commonOf(nodes, n => isHidden(n.visible) ? 0 : 1), [[1, 'Да'], [0, 'Нет']]));
  }
  h += secRow('Состав (' + Math.min(nodes.length, 60) + (nodes.length > 60 ? ' из ' + nodes.length : '') + ') — клик: панель, ×: исключить');
  nodes.slice(0, 60).forEach((x) => {
    h += '<tr class="srow" data-uid="' + escA(x.uid) + '" style="cursor:pointer" title="Открыть свойства панели">'
      + '<td class="label">' + esc(x.type || '') + '</td>'
      + '<td class="value">' + esc(x.artPos || '') + ' ' + esc(x.name || '')
      + ' <button type="button" class="srow-x" data-uid="' + escA(x.uid) + '" title="Исключить из выделения" style="float:right">×</button></td></tr>';
  });
  h += '</table>';
  el.innerHTML = h;
  setupPropColResize(el);
  const mb2 = el.querySelector('#matReplaceBtn');
  if (mb2) mb2.addEventListener('click', () => openMatEditor(nodes.filter(n => n && n.panel), matEditorApi()));
  const eb2 = el.querySelector('#edgeEditBtn');
  if (eb2) eb2.addEventListener('click', () => openEdgeEditor(nodes.filter(n => n && n.panel), edgeEditorApi()));
  // Состав: клик по строке — свойства одной панели; × — исключить из выделения
  el.querySelectorAll('tr.srow').forEach(tr => {
    tr.addEventListener('click', (e) => {
      if (e.target.classList.contains('srow-x')) return;
      selectByUids([tr.dataset.uid]);
    });
  });
  el.querySelectorAll('.srow-x').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rest = nodes.map((n) => String(n.uid)).filter((u) => u !== btn.dataset.uid);
      selectByUids(rest);
    });
  });
  // строки таблиц операций лежат во вложенных таблицах — владелец строки
  // проставляем по порядку документа (от строки-маркера opowner)
  {
    let curOwner = null;
    el.querySelectorAll('#info tr').forEach(tr => {
      if (tr.classList.contains('opowner')) curOwner = tr.dataset.owner;
      else if (curOwner && (tr.classList.contains('oprow') || tr.classList.contains('psec') || tr.classList.contains('opgroup') || tr.classList.contains('opgw'))) tr.dataset.owner = curOwner;
    });
  }
  bindOpsTables(el, (elm) => {
    const r = elm.closest('tr');
    return r && r.dataset.owner ? findNode(r.dataset.owner) : null;
  }, { multi: true, onBack: () => showMulti(el, nodes) });
  el.querySelectorAll('button.furnHoles').forEach(b => b.addEventListener('click', () => toggleFastenerHoles(b.dataset.uid)));
  el.querySelectorAll('button.furnRep').forEach(b => b.addEventListener('click', () => replaceFurniture(b.dataset.uid)));
  el.querySelectorAll('button.furnDel').forEach(b => b.addEventListener('click', () => removeFurniture(b.dataset.uid)));
  const rerender = () => selectByUids(nodes.map((n) => String(n.uid)));
  // применение общих параметров ко всем выбранным панелям (одна запись истории)
  el.querySelectorAll('[data-mk]').forEach(inp => {
    inp.addEventListener('focus', () => { inp._startVal = inp.value; });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') showMulti(el, nodes);
      else if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
    });
    inp.addEventListener('change', () => {
      const k = inp.dataset.mk;
      if (k === 'visible') {
        if (inp.value === '') { showMulti(el, nodes); return; }
        setVisOp(nodes, inp.value === '1');
        return;
      }
      if (!pn.length) return;
      if (k === 'matColor') {
        const m = String(inp.value).match(/^#([0-9a-f]{6})$/i);
        if (!m) { showMulti(el, nodes); return; }
        const r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4, 6), 16);
        const delphi = (((b << 16) | (g << 8) | r) >>> 0).toString(16).padStart(6, '0');
        batchEditPanels(pn, 'Цвет материала (' + pn.length + ' панелей)', (n) => { n.panel.matColor = delphi; });
        rerender();
        return;
      }
      if (k === 'name' || k === 'artPos' || k === 'desig') {
        const v = inp.value;
        const common = commonOf(pn, (n) => n[k] || '');
        if (common.same && String(common.val ?? '') === v) { showMulti(el, nodes); return; }
        batchEditPanels(pn, (k === 'name' ? 'Имя' : k === 'artPos' ? 'Позиция' : 'Обозначение') + ' (' + pn.length + ' панелей) → ' + v, (n) => { n[k] = v; });
        rerender();
        return;
      }
      if (k === 'mat') {
        const v = inp.value.trim();
        if (!v || v === '≠') { showMulti(el, nodes); return; }
        batchEditPanels(pn, 'Материал (' + pn.length + ' панелей) → ' + v, (n) => {
          const old = String(n.panel.mat || '');
          const suf = old.includes('\r') ? old.slice(old.indexOf('\r')) : '';
          n.panel.mat = v + suf;
        });
      } else if (k === 'tex' || k === 'front') {
        if (inp.value === '') { showMulti(el, nodes); return; }
        const v = Number(inp.value);
        batchEditPanels(pn, (k === 'tex' ? 'Текстура' : 'Лицевая сторона') + ' (' + pn.length + ' панелей) → ' + v, (n) => { n.panel[k] = v; });
      } else {
        const v = evalNumericField(inp.value, Number(inp._startVal), { minusRelative: !k.startsWith('pos.') });
        if (v == null || !isFinite(v) || String(inp.value).trim() === '') { showMulti(el, nodes); return; }
        if (k === 'thickness') {
          batchEditPanels(pn, 'Толщина (' + pn.length + ' панелей) → ' + v, (n) => {
            migratePanelThickness(n.panel, n.panel.thickness, v, false);
            n.panel.thickness = v;
          });
        } else if (k === 'gsizeFirst' || k === 'gsizeSecond') {
          if (!batchResizePanels(pn, k === 'gsizeFirst', v)) { showMulti(el, nodes); return; }
          return;   // reselect внутри batchResizePanels перерендерит сам
        } else if (k.startsWith('pos.')) {
          batchEditPanelPos(pn, k.slice(4), v);
        }
      }
      rerender();
    });
  });
}
function edRow(k, val, key) { return '<tr><td class="label">' + k + '</td><td class="value"><input data-k="' + key + '" value="' + escA(val || '') + '"/></td></tr>'; }
function secRow(title) { return '<tr class="psec"><td colspan="2">' + title + '</td></tr>'; }

// Параметры изделия (БАЗИС: без выделения панель показывает свойства проекта, редактируемые)
function showProject(el) {
  const a = (st.currentModel && st.currentModel.article) || {};
  const root = st.currentModel && st.currentModel.root;
  const props = (root && root.props) || [];
  const addm = (root && root.addm) || [];
  let h = '<table class="ptable"><colgroup><col style="width:40%"><col></colgroup>';
  h += '<tr class="phead"><td colspan="2">Параметры изделия</td></tr>';
  h += edRow('Наименование', a.name, 'art:name');
  h += edRow('Артикул', a.code, 'art:code');
  h += edRow('Префикс обозначения', a.shortSign, 'art:shortSign');
  h += edRow('Заказ', a.order, 'art:order');
  h += secRow('Пользовательские (' + props.length + ' шт.)');
  props.forEach((p, i) => { h += edRow(esc(p.n || ('Свойство ' + (i + 1))), p.v, 'prop:' + i); });
  h += secRow('Дополнительные материалы (' + addm.length + ' шт.)');
  addm.forEach((m, i) => {
    h += '<tr><td class="label">' + esc(m.n || '') + (m.a ? ' · ' + esc(m.a) : '') + '</td><td class="value"><input data-k="addm:' + i + '" value="' + escA(m.cnt || '') + '" style="width:64px"/> ' + esc(m.unit || '') + '</td></tr>';
  });
  h += secRow('Заметки');
  h += '<tr><td class="label"></td><td class="value"><textarea data-k="notes">' + esc((root && root.notes) || '') + '</textarea></td></tr>';
  h += secRow('Кромки');
  h += '<tr><td class="label"></td><td class="value"><button id="edgeAllBtn">Кромки (все детали)…</button></td></tr>';
  h += '</table>';
  el.innerHTML = h;
  setupPropColResize(el);
  el.querySelectorAll('[data-k]').forEach(inp => {
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { showProject(el); } });
    inp.addEventListener('change', () => commitProject(inp.dataset.k, inp.value));
  });
  const eab = el.querySelector('#edgeAllBtn');
  if (eab) eab.addEventListener('click', () => openEdgeEditor(allNodes().filter(n => n && n.panel), edgeEditorApi()));
}

function setupPropColResize(el) {
  const t = el.querySelector('.ptable');
  if (!t) return;
  const col = t.querySelector('colgroup col');
  if (!col) return;
  const saved = localStorage.getItem('bv.propcol');
  if (saved) col.style.width = saved;
  const grip = document.createElement('div'); grip.className = 'colgrip';
  el.appendChild(grip);
  const place = () => {
    const w = parseFloat(col.style.width || '40');
    grip.style.left = Math.max(0, el.clientWidth * w / 100 - 4) + 'px';
  };
  requestAnimationFrame(place);
  // свёрнутость секций («гармошек») переживает смену выделения: состояние —
  // по заголовку секции (без суффиксов в скобках), в localStorage.
  const secKey = (sec) => (sec.textContent || '').trim().split('(')[0].trim();
  let collapsedSecs = new Set();
  try { collapsedSecs = new Set(JSON.parse(localStorage.getItem('bv.infoSections') || '[]')); } catch (e) { /* пусто */ }
  const paintSec = (sec) => {
    const hide = collapsedSecs.has(secKey(sec));
    sec.classList.toggle('closed', hide);
    let r = sec.nextElementSibling;
    while (r && !r.classList.contains('psec') && !r.classList.contains('phead')) {
      r.classList.toggle('prow-hidden', hide);
      r = r.nextElementSibling;
    }
  };
  t.querySelectorAll('tr.psec').forEach(sec => {
    paintSec(sec);
    sec.addEventListener('click', () => {
      const k = secKey(sec);
      if (collapsedSecs.has(k)) collapsedSecs.delete(k); else collapsedSecs.add(k);
      try { localStorage.setItem('bv.infoSections', JSON.stringify([...collapsedSecs])); } catch (e) { /* без персиста */ }
      paintSec(sec);
    });
  });
  grip.addEventListener('pointerdown', e => {
    e.preventDefault();
    const x0 = e.clientX, w0 = parseFloat(col.style.width || '40');
    const mv = ev => { col.style.width = Math.max(15, Math.min(80, w0 + (ev.clientX - x0) / el.clientWidth * 100)) + '%'; place(); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); localStorage.setItem('bv.propcol', col.style.width); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}

/** Ключ локального слоя параметров изделия для .b3d (в файле их нет). */
function articleCacheKey(file) {
  const f = String(file || '');
  return /\.b3d$/i.test(f) ? 'bv.article@' + f : '';
}

function readArticleCache(file) {
  const key = articleCacheKey(file);
  if (!key) return null;
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
}

function saveArticleCache() {
  if (!st.currentModel) return;
  const key = articleCacheKey(currentName || st.currentModel.file || '');
  if (!key) return;
  const a = st.currentModel.article || {};
  try {
    localStorage.setItem(key, JSON.stringify({
      name: a.name || '', code: a.code || '', shortSign: a.shortSign || '', order: a.order || '',
    }));
  } catch (e) { /* переполнение LS — не роняем UI */ }
}

function commitProject(key, v) {
  if (!st.currentModel) return;
  const a = st.currentModel.article || (st.currentModel.article = {});
  const root = st.currentModel.root;
  const [kind, idx] = key.split(':');
  const get = () => kind === 'art' ? (a[idx] || '') : kind === 'prop' ? ((root.props[idx] || {}).v || '') : kind === 'addm' ? ((root.addm[idx] || {}).cnt || '') : ((root && root.notes) || '');
  const before = get();
  if ((before || '') === (v || '')) return;
  const titles = { name: 'Наименование', code: 'Артикул', shortSign: 'Префикс', order: 'Заказ' };
  const label = kind === 'art' ? ('Параметр: ' + (titles[idx] || idx)) : kind === 'prop' ? ('Свойство: ' + ((root.props[idx] || {}).n || idx)) : kind === 'addm' ? ('Доп. материал: ' + ((root.addm[idx] || {}).n || idx)) : 'Заметки';
  const beforeSynthetic = a._orderSynthetic;
  histOp(label, () => {
    if (kind === 'art') {
      a[idx] = v;
      if (idx === 'order') delete a._orderSynthetic;   // явный заказ — пишем полем
    }
    else if (kind === 'prop') root.props[idx].v = v;
    else if (kind === 'addm') root.addm[idx].cnt = v;
    else if (root) root.notes = v;
    saveArticleCache();
    showProject(document.getElementById('info'));
  }, () => {
    if (kind === 'art') {
      a[idx] = before;
      if (beforeSynthetic) a._orderSynthetic = true; else delete a._orderSynthetic;
    }
    else if (kind === 'prop') root.props[idx].v = before;
    else if (kind === 'addm') root.addm[idx].cnt = before;
    else if (root) root.notes = before;
    saveArticleCache();
    showProject(document.getElementById('info'));
  });
}
const E38 = String.fromCharCode(38);
function esc(s) { return String(s).split(E38).join(E38 + 'amp;').split('<').join(E38 + 'lt;').split('>').join(E38 + 'gt;'); }
function escA(s) { return esc(s).split('"').join('&quot;'); }

function loadText(text, name) {
  loadModel(parseBazisXml(text), name);
}

/**
 * F6: объёмные меши фурнитуры из .f3d/.fr3d (публикация furniture-meshes.json).
 * Только визуал; отверстия/сверление не дублируются.
 */
async function attachFurnitureMeshes(model, group) {
  if (!model || !group) return 0;
  let cat = null, meshes = null;
  try {
    [cat, meshes] = await Promise.all([loadFurniture(), loadFurnitureMeshes()]);
  } catch { return 0; }
  if (st.currentModel !== model || !st.modelGroup) return 0;
  if (sketchMode) { deferredFurnitureAttach = () => attachFurnitureMeshes(model, group); return 0; }
  setFurnitureVisuals(cat, meshes);
  let n = 0;
  group.traverse(o => {
    const nd = o.userData && o.userData.node;
    if (!nd || nd.type !== 'fastener') return;
    if ((o.children || []).some(c => c.userData && c.userData.furnitureMesh)) return;
    const entry = meshForFurnitureName(cat, meshes, nd.name || (nd.fast && nd.fast.mat) || '');
    if (!entry) return;
    const m = buildFurnitureMesh(entry, nd);
    if (m) { o.add(m); n++; }
  });
  return n;
}

// Загрузка разобранной модели (parse.js XML или readb3d.js .b3d) в сцену.
function loadModel(model, name, b3dBytes) {
  const t0 = performance.now();
  // подсказка статуса — ошибки именно этого документа (не копим 60 за сессию)
  if (typeof appErrors !== 'undefined') appErrors.length = 0;
  const stElErr = document.getElementById('stStats');
  if (stElErr) stElErr.removeAttribute('title');
  diagClear();   // журнал диагностики — журнал ОТКРЫТОГО документа
  elasticHandles.hide();   // манипулятор прошлого проекта не должен висеть над новым
  // Шаблон сохранения: байты только что загруженного .b3d, либо null (XML /
  // модель без файла) — иначе «Сохранить» патчит шаблон ПРЕДЫДУЩЕЙ модели.
  st.b3dBuf = b3dBytes instanceof Uint8Array ? b3dBytes : null;
  // Разметка схем крепежа: линейная/комплект — ОДИН раз при импорте,
  // дальше ось ресайза и раскладка опираются на метку (kind/axis),
  // а не на эвристику по позициям крепежа.
  markSchemes(model && model.root);
  const tParse = 0; // парсинг уже выполнен вызывающим (XML-путь) либо входит в сборку (.b3d)
  bumpHoverScene();
  if (st.modelGroup) { scene.remove(st.modelGroup); st.modelGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); }); disposeSubtreeMaterials(st.modelGroup); }
  highlight(null); showInfo(null);
  st.loadSeq++; // отмена фонового BREP прошлой модели
  brepByUid.clear();
  st.brepErrors = [];
  objByUid.clear();
  brepAbortBusy(); // занятый воркер с очередью прошлой модели не ждём — перезапуск
  brepClear(); // чистим Parts в воркере (без ожидания)
  hist.clear(); // новая модель — новая история
  for (const c of [...hiddenBoxGroup.children]) { hiddenBoxGroup.remove(c); c.geometry.dispose(); }
  st.currentModel = model;
  if (!st.currentModel.file && name) st.currentModel.file = name;   // имя документа (для .b3d article приходит из header)
  // .b3d отдаёт article из header-объекта (src/b3d/header.js). Если header пуст
  // (бывает у рабочих файлов), подставляем имя файла; XML-article не трогаем.
  if (!st.currentModel.article || typeof st.currentModel.article !== 'object') st.currentModel.article = {};
  {
    const root = st.currentModel.root || {};
    const a = st.currentModel.article;
    if (!Array.isArray(root.props)) root.props = [];
    if (!Array.isArray(root.addm)) root.addm = [];
    const isB3dFile = /\.b3d$/i.test(String(name || st.currentModel.file || ''));
    if (isB3dFile) {
      const base = String(name || st.currentModel.file || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      const hadName = !!a.name;
      if (base) {
        if (!a.name) a.name = base;
        if (!a.order) { a.order = a.name; a._orderSynthetic = true; }
        // обозначение/префикс из имени файла — только когда header не дал
        // вообще ничего (иначе выдуманный код хуже пустого поля).
        if (!hadName && !a.code) a.code = (root.desig && root.desig !== '00') ? root.desig : base;
        if (!hadName && !a.shortSign) a.shortSign = base;
      }
      const cached = readArticleCache(name || st.currentModel.file || '');
      if (cached && typeof cached === 'object') {
        // header авторитетнее кэша; кэш добирает только отсутствующие поля
        for (const k of ['name', 'code', 'shortSign', 'order']) if (cached[k] && !a[k]) a[k] = cached[k];
      }
    }
  }
  normalizePanelFields(model.root);
  validateFurniture(model.root);
  if (selPanel) selPanel.refresh();   // списки фильтра — по новой модели
  st.modelGroup = buildScene(model, scene);
  st.modelGroup.traverse(o => { if (o.userData.node && o.userData.node.uid && !objByUid.has(uk(o.userData.node.uid))) objByUid.set(uk(o.userData.node.uid), o); });
  stampSceneSignatures(st.modelGroup);
  applyDraft();   // чертёжные элементы — по сохранённому состоянию переключателя
  applyEdges();   // полосы кромок — по сохранённому состоянию переключателя
  // цвет кромки — из каталога материалов; до загрузки БД остаётся нейтральный
  loadMaterials().then(db => {
    materialsDb = db;
    if (st.currentModel === model && st.modelGroup) {
      applyEdgeColors(st.modelGroup, db);
      applyEdgeTextures(st.modelGroup, markRenderDirty).catch(() => {});
    }
  }).catch(() => {});
  attachFurnitureMeshes(model, st.modelGroup);
  renderTree(model.root, treeEl, treeApi);
  showInfo(null); // проект-панель после привязки st.currentModel (ранний вызов видел старую модель)
  const tBuild = performance.now() - t0 - tParse;
  fitView();
  // текстуры материалов (БД материалов → карта public/materials-tex.json):
  // подмена заливки панелей; фолбэк — цвет материала
  applyMaterialTextures(st.modelGroup, markRenderDirty).then(n => {
    if (n) setStats(`текстур материалов: ${n}`);
    syncSketchGhost();
    markRenderDirty();
  }).catch(() => {});
  const dispName = (name || model.file || '').split('\\').pop();
  const modelEl = document.getElementById('modelname');
  if (modelEl) modelEl.textContent = '· ' + dispName;
  document.getElementById('stModel').textContent = dispName || '—';
  document.title = dispName ? ('БАЗИС WebViewer · ' + dispName) : 'БАЗИС WebViewer';
  currentName = name || model.file || '';
  pushRecent(currentName, false);
  let meshes = 0;
  st.modelGroup.traverse(o => { if (o.isMesh) meshes++; });
  setStats(`парсинг ${tParse | 0} мс · сборка ${tBuild | 0} мс`);
  prewarmEdgesCache(st.modelGroup, { isPaused: () => userInteracting });
  ensureObjectBvh(st.modelGroup);
  try {
    const dfm = checkModelDfm(model.root);
    for (const issue of dfm.issues) {
      if (issue.severity === 'info') continue;
      diagAdd('model', issue.severity === 'error' ? 'error' : 'warning', 'DFM · ' + issue.name, issue.message);
    }
  } catch (e) { /* DFM-проверка не должна блокировать загрузку модели */ }
  if (typeof renderer.compileAsync === 'function') {
    renderer.compileAsync(scene, st.activeCam).catch(() => {});
  }
  // Замер фаз открытия — в консоль: по большой модели видно, где уходит время
  // (парсинг .b3d / сборка сцены / сборка BREP).
  console.log(`[load] ${name || ''}: парсинг ${tParse | 0} мс · сборка сцены ${tBuild | 0} мс · мешей ${meshes}`);
  // BREP сразу: модель живёт в движке smlibwasm, three.js — только рендер тесселляции
  buildAllBrep(true);
  registerTabOnLoad(name);   // вкладка проекта + автосейв (при восстановлении — suppress)
  openSketchFromLink();
}

// Deep-link в 2D-редактор: ?sketch=<uid>&face=top|bottom — открыть чертёж панели сразу.
// Нужен и для сценария «агент строит модель» (ссылка на конкретный чертёж), и для QA.
function openSketchFromLink() {
  const q = new URLSearchParams(location.search);
  const uid = q.get('sketch');
  if (!uid) return;
  const n = findNode(uid);
  if (!n || !n.panel) { setStats('Ссылка на скетч: панель ' + uid + ' не найдена'); return; }
  const face = q.get('face') === 'bottom' ? 'bottom' : 'top';
  openSketchFor(n, face);
}

function fitView() {
  const box = new THREE.Box3().setFromObject(st.modelGroup);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  controls.target.copy(c);
  camera.position.set(c.x + size * 0.7, c.y + size * 0.55, c.z + size * 0.7);
  camera.near = Math.max(size / 1000, 0.1);
  camera.far = size * 20;
  camera.updateProjectionMatrix();
  orthoHalf = size * 0.45;
  if (st.orthoCam) {
    const a = innerWidth / innerHeight;
    st.orthoCam.left = -orthoHalf * a; st.orthoCam.right = orthoHalf * a;
    st.orthoCam.top = orthoHalf; st.orthoCam.bottom = -orthoHalf;
    st.orthoCam.updateProjectionMatrix();
    st.orthoCam.position.copy(camera.position);
  }
  controls.update();
}

// загрузчики

/**
 * Сброс журнала диагностики под новую модель + импорт-сводка:
 * неизвестные сущности (журнал unknowns) и предупреждения читателя .b3d.
 */
function resetDiagForModel(readResult) {
  diagClear();
  const r = readResult || {};
  for (const w of r.warnings || []) diagAdd('import', 'warning', 'b3d', w);
  for (const u of r.unknown || []) {
    diagAdd('import', 'warning', 'неизвестная сущность', u.kind + ' [' + u.key + ']',
      '×' + u.count + ' в ' + u.fileCount + ' файл(ах), напр. ' + (u.samples && u.samples[0] && u.samples[0].name || '?'));
  }
}

/** Открытие загруженного файла (input/drop/«Недавние» из кэша). */
async function openUploaded(buf, name) {
  if (isB3d(buf)) {
    setStats('читаю .b3d (' + Math.round(buf.byteLength / 1048576) + ' МБ)…');
    try {
      const tRead = performance.now();
      const r = await readB3dSmart(buf);
      // Замер чтения .b3d (распаковка + разбор записей) — в консоль: по
      // большой модели видно, сколько стоит открытие до сборки сцены.
      console.log(`[load] ${name}: чтение .b3d ${(performance.now() - tRead).toFixed(0)} мс (${(buf.byteLength / 1048576).toFixed(1)} МБ)`);
      loadModel(r.model, name, buf);
      // журнал диагностики — нового документа: импорт-сводка (неизвестные
      // сущности + предупреждения читателя) вместо хвоста прошлого файла
      resetDiagForModel(r);
      // records есть только у шаблонного пути (нативный writer записей не имеет)
      setStats('.b3d: ' + r.stats.panels + ' панелей'
        + (r.stats.records != null ? ', ' + r.stats.records + ' записей' : '')
        + (r.stats.truncated ? ' ⚠ ' + r.stats.warning : ''));
    }
    catch (eb) { console.error(eb); setStats('ошибка чтения .b3d: ' + eb.message); }
    return;
  }
  st.b3dBuf = null;
  loadText(new TextDecoder('windows-1251').decode(buf), name);
}

document.getElementById('file').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  // байты — в локальный кэш: «Недавние» переоткроют файл без повторного выбора
  cacheSource(f.name, buf).catch(() => {});
  await openUploaded(buf, f.name);
});

// Образцы для проверки. MEBCOM12xx/MEBCOM1233 — боевые проекты с реальными
// сверлениями (holes) и пазами (cuts): на них проверяется 2D-редактор.
// По запросу: в «Открыть» остаются только «Файл с диска» и «образец тест» —
// прочие образцы вычищены (файлы в public/samples никуда не делись).
const SAMPLES = ['Test.model.xml'];
const sel = document.getElementById('samples');
for (const s of SAMPLES) {
  const o = document.createElement('option');
  o.value = s; o.textContent = s.replace('.model.xml', '');
  sel.appendChild(o);
}

// Боевые проекты БАЗИС: лежат в рабочей папке рядом с .b3d. Открываем выгрузку
// .model.xml прямо с диска (/@fs/) — файлы не копируются в репозиторий.
// Индекс собирает tools/projects-index.mjs.
const PROJECTS_DIR = 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';
// двоеточие диска не кодируем — /@fs/ ждёт «E:/...», остальные сегменты кодируем
const projectsUrl = '/@fs/' + PROJECTS_DIR.replace(/\\/g, '/').split('/')
  .map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/');

async function fetchSampleBytes(name) {
  // Vite на неизвестный путь отдаёт index.html с кодом 200 — проверяем content-type,
  // иначе вместо файла уедет HTML-заглушка.
  const grab = async url => {
    const r = await fetch(url);
    if (!r.ok) return null;
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;
    return r.arrayBuffer();
  };
  const a = await grab('/samples/' + encodeURIComponent(name));
  if (a) return a;
  const b = await grab(projectsUrl + '/' + encodeURIComponent(name));
  if (b) return b;
  throw new Error('файл не найден: ' + name);
}

async function loadSampleByName(name) {
  try {
    const buf = await fetchSampleBytes(name);
    const u8 = new Uint8Array(buf);
    if (isB3d(u8)) {
      const r = await readB3dSmart(u8);
      loadModel(r.model, name, u8);   // исходный .b3d — шаблон сохранения
      resetDiagForModel(r);
      setStats('.b3d: ' + r.stats.panels + ' панелей'
        + (r.stats.records != null ? ', ' + r.stats.records + ' записей' : '')
        + (r.stats.truncated ? ' ⚠ ' + r.stats.warning : ''));
      return;
    }
    loadText(new TextDecoder('windows-1251').decode(buf), name);
  } catch (e) {
    console.error(e);
    setStats('ошибка загрузки: ' + e.message);
  }
}

sel.addEventListener('change', () => {
  if (sel.value) loadSampleByName(sel.value);
});
sel.value = '';
// ?sample=<имя файла> — открыть сразу нужный проект (для проверки и для ссылок агента).
// Без него вьювер стартует с ПУСТЫМ документом: пользователь сам решает —
// открыть файл (тулбар «Открыть») или работать в новом.
const qSample = new URLSearchParams(location.search).get('sample');
if (qSample) { sel.value = SAMPLES.includes(qSample) ? qSample : ''; loadSampleByName(qSample); }
else clearModel('новый документ');

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (st.orthoCam) {
    const a = innerWidth / innerHeight;
    st.orthoCam.left = -orthoHalf * a; st.orthoCam.right = orthoHalf * a;
    st.orthoCam.top = orthoHalf; st.orthoCam.bottom = -orthoHalf;
    st.orthoCam.updateProjectionMatrix();
  }
  renderer.setSize(innerWidth, innerHeight);
  labelRenderer.setSize(innerWidth, innerHeight);
  markRenderDirty();
});

document.addEventListener('keydown', e => {
  if (sketchMode) return;
  const active = document.activeElement;
  const tag = active && active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return;
  // Физическая клавиша, а не e.key: в русской раскладке Ctrl+Z даёт «я»,
  // и сочетание истории переставало работать.
  const key = e.code && /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3).toLowerCase()
    : String(e.key || '').toLowerCase();
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  if (e.key === 'Escape' && edgeBrush) {
    e.preventDefault();
    cancelEdgeBrush();
    return;
  }
  if (e.key === 'Delete') {
    // выбранное отверстие (обработка) удаляется само, без узла-панели
    if (selOps.length === 1 && selOps[0].kind === 'hole' && infoNode && infoNode.panel
      && (infoNode.panel.holes || [])[selOps[0].i]) {
      const idx = selOps[0].i;
      editNode(infoNode, 'Удалить отверстие #' + (idx + 1), nn => { nn.panel.holes.splice(idx, 1); });
      return;
    }
    const sel = getSelected();
    if (sel.length) treeApi.onDelete(null);
  } else if (mod && key === 'd') {
    // Дублировать выбранное отверстие рядом (+10 мм по X панели)
    e.preventDefault();
    duplicateSelectedHole();
  } else if (mod && key === 'z') {
    e.preventDefault();
    if (e.shiftKey) hist.redo(); else hist.undo();
  } else if (mod && key === 'y') {
    e.preventDefault();
    hist.redo();
  }
});

// сечение плоскостью (classcad.ai-style): клип по оси с ползунком
const secbar = document.getElementById('secbar');
let secOn = false, secAxis = 'y', secFlip = false;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
renderer.localClippingEnabled = true;
document.getElementById('secbtn').addEventListener('click', () => {
  secOn = !secOn;
  secbar.classList.toggle('on', secOn);
  document.getElementById('secbtn').classList.toggle('on', secOn);
  updateSection();
});
document.getElementById('secaxis').addEventListener('change', e => { secAxis = e.target.value; updateSection(); });
document.getElementById('secoff').addEventListener('input', e => { updateSection(); });
document.getElementById('secflip').addEventListener('click', () => { secFlip = !secFlip; updateSection(); });

// ── СЕЧЕНИЕ: кэп разреза + ручка перетаскивания плоскости (§render3d-plan R3)
// Кэп — квад чуть ЗА плоскостью (глобальный клиппинг на материал не отключить),
// ручка — стрелка вдоль оси на центре плоскости; drag вдоль оси двигает off.
let secCap = null, secHandle = null;
function ensureSectionHelpers() {
  if (secCap && secHandle) return;
  secCap = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: token('--bv-accent', '#4a90d9'), transparent: true, opacity: 0.22,
      side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  secCap.renderOrder = 900;
  secCap.userData.secHelper = true;
  secHandle = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 1.6, 90, 10),
    new THREE.MeshBasicMaterial({ color: token('--bv-accent', '#4a90d9'), depthWrite: false }),
  );
  shaft.rotation.x = Math.PI / 2; shaft.position.z = 45;
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(7, 18, 12),
    new THREE.MeshBasicMaterial({ color: token('--bv-accent', '#4a90d9'), depthWrite: false }),
  );
  tip.rotation.x = Math.PI / 2; tip.position.z = 96;
  secHandle.add(shaft, tip);
  secHandle.traverse(o => { o.userData.secHelper = true; o.renderOrder = 901; });
  scene.add(secCap, secHandle);
}
/** Раскладка кэпа/ручки по текущей плоскости (base/axis/center/size — из updateSection). */
function layoutSectionHelpers(base, axis, center, size) {
  if (!secOn) { if (secCap) secCap.visible = false; if (secHandle) secHandle.visible = false; return; }
  ensureSectionHelpers();
  secCap.visible = true; secHandle.visible = true;
  const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  if (secFlip) n.negate();
  // кэп — чуть в ОСТАВЛЯЕМУЮ сторону: renderer.clippingPlanes — глобальные и
  // режут в том числе сам кэп, в отсечённую сторону его ставить нельзя.
  // Плоскость разреза при secFlip=false оставляет p<=base, при true — p>=base.
  const eps = Math.max(size[axis] * 0.0015, 0.2);
  const capOff = secFlip ? eps : -eps;
  secCap.position.set(
    axis === 'x' ? base + capOff : center.x,
    axis === 'y' ? base + capOff : center.y,
    axis === 'z' ? base + capOff : center.z,
  );
  // плоскость кэпа перпендикулярна оси сечения
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  secCap.quaternion.copy(q);
  // габарит квада — максимум из двух поперечных размеров
  const cross = Math.max(...['x', 'y', 'z'].filter(a => a !== axis).map(a => size[a]));
  secCap.scale.set(cross, cross, 1);
  // ручка — на центре плоскости, стрелка по нормали (в видимую сторону)
  secHandle.position.set(
    axis === 'x' ? base : center.x,
    axis === 'y' ? base : center.y,
    axis === 'z' ? base : center.z,
  );
  secHandle.quaternion.copy(q);
  const hs = Math.max(cross * 0.06, 40);
  secHandle.scale.set(hs / 90, hs / 90, hs / 90);
}

// чертёжные элементы (габаритные рамки, размеры, отрезки, контуры-тексты):
// в корпусе 4664 рамок — показываются только по запросу (тулбар «Виды»).
// Состояние запоминается: «чертёж» обычно нужен на всей сессии работы.
let draftOn = false;
try { draftOn = localStorage.getItem('bv.draft') === '1'; } catch (e) {}
let draftCount = 0;
function applyDraft() {
  markRenderDirty();
  draftCount = setDraftVisible(st.modelGroup, draftOn);
  try { localStorage.setItem('bv.draft', draftOn ? '1' : '0'); } catch (e) {}
}

// кромки (облицовка) — отдельный слой; включён по умолчанию, состояние помним
let edgeOn = true;
try { edgeOn = localStorage.getItem('bv.edges') !== '0'; } catch (e) {}
// индикация торцов БЕЗ кромки красным (как «цвет необлицованных кромок» в Базисе)
let edgeMissingOn = true;
try { edgeMissingOn = localStorage.getItem('bv.edges-missing') !== '0'; } catch (e) {}
let edgeCount = 0;
let materialsDb = null;
let edgeBrush = null;
let edgeBrushHover = null;
function applyEdges() {
  edgeCount = setEdgeLayerVisible(st.modelGroup, edgeOn);
  setMissingEdgesVisible(st.modelGroup, edgeOn && edgeMissingOn);
  try { localStorage.setItem('bv.edges', edgeOn ? '1' : '0'); } catch (e) {}
  try { localStorage.setItem('bv.edges-missing', edgeMissingOn ? '1' : '0'); } catch (e) {}
}
const edgeHoverMat = new THREE.MeshStandardMaterial({
  color: SEL_EDGE_COLOR, emissive: 0x123f55, roughness: 0.4, metalness: 0,
  side: THREE.DoubleSide, depthTest: false,
});
edgeHoverMat.polygonOffset = true;
edgeHoverMat.polygonOffsetFactor = -2;
edgeHoverMat.polygonOffsetUnits = -4;

/** Материал кисти из ответа openMaterialPicker (тип 3 — кромка). */
function edgeMaterialFromPicker(item) {
  if (!item) return null;
  return {
    mat: item.Name || item.name || 'Кромка',
    matArt: item.Article || item.article || '',
    sign: item.Sign || item.Article || item.Name || '',
    thick: parseFloat(item.Thickness) || 1,
    width: parseFloat(item.Width) > 0 ? parseFloat(item.Width) : 19,
    allow: 1,
    clip: item.Clip === 0 ? false : true,
    over: 0,
  };
}

function edgeBrushTitle() {
  const m = edgeBrush && edgeBrush.mat;
  return m ? (m.mat + (m.width ? ' ' + m.thick + '×' + m.width : '')) : '';
}

async function startEdgeBrush() {
  const item = await openMaterialPicker({ type: '3', title: 'Кромка для кисти' });
  const mat = edgeMaterialFromPicker(item);
  if (!mat) return;
  try { materialsDb = await loadMaterials(); } catch (e) { /* цвет — нейтральный */ }
  cancelEdgeBrush();
  edgeBrush = { mat };
  renderer.domElement.style.cursor = 'crosshair';
  setStats('Кисть кромки: ' + edgeBrushTitle() + ' · клик по торцу — назначить, Alt+клик — снять, Esc — выход');
}

function cancelEdgeBrush() {
  if (edgeBrushHover) {
    setEdgeHover(edgeBrushHover.mesh, null);
    edgeBrushHover = null;
  }
  if (!edgeBrush) return;
  edgeBrush = null;
  renderer.domElement.style.cursor = '';
  setStats('Кисть кромки выключена');
}

/** Видимый торец-кромка под курсором (теперь это треугольник меша панели). */
function edgeMeshAt(clientX, clientY) {
  if (!st.modelGroup) return null;
  const r = renderer.domElement.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const ndc = new THREE.Vector2(
    ((clientX - r.left) / r.width) * 2 - 1,
    -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, st.activeCam);
  const hits = raycaster.intersectObject(st.modelGroup, true);
  const firstSolid = hits.find(h => h.object.isMesh && !h.object.userData.edge && isShown(h.object));
  const limit = firstSolid ? firstSolid.distance + 1 : Infinity;
  for (const h of hits) {
    if (h.distance > limit) break;
    const o = h.object;
    const ud = o.userData || {};
    if (!o.isMesh || !ud.panelEdges || !isShown(o)) continue;
    if (ud.edgeShow === false) continue;
    const elem = edgeElemAtHit(o, h.faceIndex);
    if (elem < 0) continue;
    const node = ud.node;
    if (!node || !node.panel) continue;
    const butt = (node.panel.butts || []).some(b => Number(b.elem) === Number(elem));
    if (!butt && ud.edgeMissingShow === false) continue;
    const info = edgeInfoAt(o, elem);
    if (info) return { ...h, edge: info, object: o };
  }
  return null;
}

function hoverEdgeBrush(e) {
  const hit = edgeMeshAt(e.clientX, e.clientY);
  const mesh = hit && hit.object;
  const elem = hit && hit.edge ? hit.edge.elem : null;
  if (edgeBrushHover && edgeBrushHover.mesh === mesh && edgeBrushHover.elem === elem) return;
  if (edgeBrushHover) {
    setEdgeHover(edgeBrushHover.mesh, null);
    edgeBrushHover = null;
  }
  if (mesh && elem != null) {
    setEdgeHover(mesh, elem, edgeHoverMat);
    edgeBrushHover = { mesh, elem };
    renderer.domElement.style.cursor = 'pointer';
  } else if (edgeBrush) {
    renderer.domElement.style.cursor = 'crosshair';
  }
}

/** Пересобрать только слой кромок узла (BREP панели не трогаем). */
function refreshNodeEdges(node) {
  if (!node || !node.panel) return;
  const o = objByUid.get(uk(node.uid));
  if (o) {
    const g = refreshEdgeLayer(o, node, edgeOn);
    if (g && materialsDb) {
      applyEdgeColors(g, materialsDb);
      applyEdgeTextures(g).catch(() => {});
    }
    setMissingEdgesVisible(o, edgeOn && edgeMissingOn);
  }
  try { refreshRow(treeEl, node); } catch (e) { /* дерево могло не отрисоваться */ }
  if (infoNode === node) showInfo(node);
}

function edgeApplyState(node, json) {
  node.panel.butts = JSON.parse(json);
  refreshNodeEdges(node);
}

/** Клик кистью: назначить/заменить (Alt — снять), одна запись истории. */
function applyEdgeBrushAt(hit, remove) {
  const mesh = hit && hit.object;
  const node = mesh && mesh.userData.node;
  const e = hit && (hit.edge || (mesh && mesh.userData.edge));
  if (!node || !node.panel || !e) return false;
  const before = JSON.stringify(node.panel.butts || []);
  const saved = JSON.parse(before);
  let next;
  if (remove) {
    next = saved.filter(b => !(Number(b.elem) === Number(e.elem)
      && Number(b.cutIndex == null ? -1 : b.cutIndex) === Number(e.cutIndex)));
  } else {
    node.panel.butts = saved;
    assignButtsTo(node.panel, [{ elem: e.elem, cutIndex: e.cutIndex }], edgeBrush.mat);
    next = node.panel.butts;
    node.panel.butts = saved;
  }
  const after = JSON.stringify(next || []);
  if (before === after) {
    setStats(remove ? 'На этом торце кромки нет' : 'Кромка уже назначена');
    return false;
  }
  const where = (node.artPos || node.name || ('UID ' + node.uid)) + ' · эл.' + e.elem
    + ' · ' + (e.cutIndex < 0 ? 'периметр' : 'вырез ' + (e.cutIndex + 1));
  const label = (remove ? 'Снять кромку: ' : 'Кромка: ') + where;
  histOp(label, () => edgeApplyState(node, after), () => edgeApplyState(node, before));
  setStats((remove ? 'Кромка снята: ' : 'Кромка назначена: ') + where);
  return true;
}

/**
 * Точка под курсором в 3D: пересечение луча с моделью.
 * Используется инструментами построения (src/draft3d) и манипулятором.
 * @returns {null|{point: THREE.Vector3, node, face}}
 */
function pickPointAt(clientX, clientY) {
  if (!st.modelGroup) return null;
  syncPickThresholds();
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - r.left) / r.width) * 2 - 1,
    -((clientY - r.top) / r.height) * 2 + 1);
  // R7: быстрый id-проход — узел находится за O(N) отрисовок вместо
  // O(треугольников) рейкаста; точка/грань добираются УЗКИМ рейкастом по
  // мешам найденного узла. Ошибка/фон GPU-прохода → фолбэк на полный рейкаст.
  if (gpuPicker) {
    const uid = gpuPicker.pickAt(clientX, clientY, st.activeCam, renderer.domElement);
    if (uid != null) {
      const obj = objByUid.get(uk(uid));
      if (obj) {
        const meshes = [];
        if (obj.isMesh) meshes.push(obj);
        else obj.traverse(d => { if (d.isMesh && d.userData.node && isShown(d)) meshes.push(d); });
        raycaster.setFromCamera(ndc, st.activeCam);
        const hit = raycaster.intersectObjects(meshes, false)[0];
        if (hit) return { point: hit.point, node: hit.object.userData.node, face: hit.face };
      }
      // uid найден, но меши недоступны/не попали — тянемся дальше (фолбэк)
    }
  }
  raycaster.setFromCamera(ndc, st.activeCam);
  const hit = raycaster.intersectObject(st.modelGroup, true)
    .find(h => h.object.userData.node && isShown(h.object));
  if (!hit) return null;
  return { point: hit.point, node: hit.object.userData.node, face: hit.face };
}

// ── GPU-id picking (§render3d-plan R7): uid под курсором из id-прохода ──
const gpuPicker = new GpuPicker(renderer, {
  getRoot: () => st.modelGroup,
  filter: (o) => o.userData.node && isShown(o),
});
gpuPicker.setTHREE(THREE);
window.__gpuPickUid = (x, y) => (st.modelGroup
  // WebGPU: Promise (async readback); WebGL2: синхронный uid. Оба — await-safe.
  ? (renderer.isWebGPURenderer
    ? gpuPicker.pickAtAsync(x, y, st.activeCam, renderer.domElement)
    : gpuPicker.pickAt(x, y, st.activeCam, renderer.domElement))
  : null);
window.__gpuPicker = gpuPicker;   // отладка/e2e

// ── ПОДСВЕТКА НАВЕДЕНИЯ (инструмент построений в 3D) ───────────────────────────
// Отдельная от выделения (highlight): подсветка выделения снимает прежнюю,
// поэтому наведение рисуем своими маркерами — сферой в точке и «пятном»
// на грани (диск, ориентированный по нормали грани).
let hoverPointMarker = null;
let hoverFaceMarker = null;
let hoverEdgeMarker = null;   // подсветка РЕБРА под курсором (основа построения)
let actionMarker = null;      // точка интерактивного Action (ShowPoints)

/** Маркер точки Action: переиспользуем один меш, не создаём на каждый move. */
function setActionMarker(point) {
  if (!point) {
    if (actionMarker) {
      scene.remove(actionMarker);
      actionMarker.geometry.dispose();
      actionMarker.material.dispose();
      actionMarker = null;
    }
    return;
  }
  if (!actionMarker) {
    const color = token('--bv-accent', '#62d996');
    actionMarker = new THREE.Mesh(
      new THREE.SphereGeometry(6, 14, 10),
      new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 })
    );
    actionMarker.renderOrder = 1002;
    scene.add(actionMarker);
  }
  actionMarker.position.set(point.x || 0, point.y || 0, point.z || 0);
}

function clearDraftHover() {
  if (hoverPointMarker) {
    scene.remove(hoverPointMarker);
    hoverPointMarker.geometry.dispose();
    hoverPointMarker.material.dispose();
    hoverPointMarker = null;
  }
  if (hoverFaceMarker) {
    scene.remove(hoverFaceMarker);
    hoverFaceMarker.geometry.dispose();
    hoverFaceMarker.material.dispose();
    hoverFaceMarker = null;
  }
  if (hoverEdgeMarker) {
    scene.remove(hoverEdgeMarker);
    hoverEdgeMarker.geometry.dispose();
    hoverEdgeMarker.material.dispose();
    hoverEdgeMarker = null;
  }
}

function setDraftHover(hit) {
  clearDraftHover();
  if (!hit) return;
  if (hit.point) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(6, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0x62d996, depthTest: false, transparent: true, opacity: 0.95 })
    );
    m.position.set(hit.point.x || 0, hit.point.y || 0, hit.point.z || 0);
    m.renderOrder = 1002;
    scene.add(m);
    hoverPointMarker = m;
  }
  // РЕБРО под курсором: подсвечиваем ломаную ребра (как в Базисе — «грань»
  // элемента, от которой строится параллельная линия).
  if (hit.kind === 'edge' && hit.edgePoly && hit.edgePoly.length >= 2) {
    const pos = [];
    for (let i = 0; i < hit.edgePoly.length - 1; i++) {
      const a = hit.edgePoly[i], b = hit.edgePoly[i + 1];
      if (!a || !b) continue;
      pos.push(a.x || 0, a.y || 0, a.z || 0, b.x || 0, b.y || 0, b.z || 0);
    }
    if (pos.length >= 6) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        color: 0x62d996, depthTest: false, transparent: true, opacity: 0.95,
      }));
      ln.renderOrder = 1003;
      scene.add(ln);
      hoverEdgeMarker = ln;
    }
  }
  if (hit.kind === 'face' && hit.normal && hit.point) {
    const n = new THREE.Vector3(hit.normal.x || 0, hit.normal.y || 0, hit.normal.z || 0);
    if (n.lengthSq() < 1e-9) n.set(0, 0, 1); else n.normalize();
    const d = new THREE.Mesh(
      new THREE.CircleGeometry(26, 32),
      new THREE.MeshBasicMaterial({ color: 0x62d996, depthTest: false, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    d.position.set(hit.point.x || 0, hit.point.y || 0, hit.point.z || 0);
    d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    d.renderOrder = 1001;
    scene.add(d);
    hoverFaceMarker = d;
  }
}

// ── инструмент построения в 3D (размеры, параллель, перпендикуляр, угол, биссектриса)
const draft3dTool = mountDraft3D({
  getModel: () => st.currentModel,
  getRoot: () => st.currentModel && st.currentModel.root,
  getCamera: () => st.activeCam,
  renderer, scene,
  domElement: renderer.domElement,
  pickPoint: pickPointAt,
  addNode: (node, parent) => {
    const p = parent || (st.currentModel && st.currentModel.root);
    if (!p) return;
    p.children = p.children || [];
    p.children.push(node);
  },
  removeNode: (node) => {
    const root = st.currentModel && st.currentModel.root;
    if (!root) return;
    const rm = n => {
      const i = (n.children || []).indexOf(node);
      if (i >= 0) n.children.splice(i, 1);
      for (const c of n.children || []) rm(c);
    };
    rm(root);
    const o = objByUid.get(uk(node.uid));
    if (o && o.parent) o.parent.remove(o);
    objByUid.delete(uk(node.uid));
  },
  histOp: (name, apply, revert) => histOp(name, apply, revert),
  // точечная синхронизация (diff по uid) вместо полной пересборки сцены
  syncSceneModel: () => { if (st.currentModel && st.currentModel.root) syncSceneModel(st.currentModel.root); },
  rebuildScene: () => rebuildScene(),
  rerenderTree: () => rerenderTree(),
  selectByUids: uids => selectByUids(uids),
  setStats: t => setStats(t),
  // чертёжные узлы по умолчанию скрыты — показываем их, чтобы новый размер был виден
  setDraftVisible: on => { draftOn = !!on; applyDraft(); },
  // ПОДСВЕТКА НАВЕДЕНИЯ (грань/узел объекта под курсором) — для инструмента
  // построений в 3D: маркер в точке наведения и «пятно» на грани.
  setHover: (hit) => { setDraftHover(hit); },
});

function updateSection() {
  if (!secOn) {
    renderer.clippingPlanes = [];
    layoutSectionHelpers(0, secAxis, new THREE.Vector3(), new THREE.Vector3());
    markRenderDirty();
    return;
  }
  const box = new THREE.Box3().setFromObject(st.modelGroup);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  const off = (document.getElementById('secoff').value / 100) * (s[secAxis] / 2);
  const base = c[secAxis] + off;
  const n = new THREE.Vector3(secAxis === 'x' ? 1 : 0, secAxis === 'y' ? 1 : 0, secAxis === 'z' ? 1 : 0);
  if (secFlip) { n.negate(); clipPlane.set(n, -base); } else clipPlane.set(n, base);
  clipPlane.normal.negate();
  // WebGPU: глобальных renderer.clippingPlanes у three нет (нужен ClippingGroup
  // в графе сцены) — сечение там не режется. Говорим об этом прямо, а не
  // молча показываем целую модель.
  if (renderer.isWebGPURenderer) {
    setStats('Сечение недоступно на WebGPU — переключитесь на WebGL2 (кнопка в «Диагностике»)');
    layoutSectionHelpers(base, secAxis, c, s);
    markRenderDirty();
    return;
  }
  renderer.clippingPlanes = [clipPlane];
  layoutSectionHelpers(base, secAxis, c, s);
  markRenderDirty();
  document.getElementById('secval').textContent = Math.round(base);
}

let fpsFrames = 0, fpsT0 = performance.now();
const vcubeEl = document.getElementById('vcube');
// рентген с гранями: препрош — только глубина (colorWrite off), затем основной кадр.
// сплошные рёбра проходят z-тест (видимые), серый пунктир с GreaterDepth — только скрытые.
/**
 * РЕНТГЕН: видимость граней пересчитывается, а не решается один раз.
 *
 * Перекрытый объект рисуется полупрозрачно (видны только его рёбра) — это
 * и есть «скрытые грани». Когда перекрывающий элемент убирают (скрывают),
 * подпись состава сцены меняется ⇒ пересчёт выполняется заново ⇒ грани
 * объекта проявляются (жалоба пользователя: «скрыл все объекты кроме
 * этого — грани остались невидимыми»).
 *
 * Считаем только для ВЫДЕЛЕННЫХ узлов (обычно 1) ⇒ стоимость O(узлы сцены)
 * на пересчёт, а не O(n²). Пересчёт инициируется сменой состава сцены или
 * движением камеры (не чаще раза в 150 мс).
 */
const xrayFacets = {
  key: null,
  camKey: null,
  selKey: '',
  last: 0,
  dirty: true,
  invalidate() { this.dirty = true; this.key = null; },
  update(cam, now) {
    const sel = pickedNodes();
    if (!sel.length) { this.invalidate(); return; }
    // ДЕШЁВЫЙ ГЕЙТ: камера и выбор не менялись — обход сцены (десятки тысяч
    // объектов) не нужен вовсе. Раз в секунду всё равно сверяемся подписью
    // состава сцены: видимость может поменяться в обход invalidate().
    const camInfo = cameraOf(cam);
    const selKey = sel.map(n => String(n.uid)).join(',');
    const camKey = camInfo.position.x.toFixed(1) + ',' + camInfo.position.y.toFixed(1) + ',' + camInfo.position.z.toFixed(1)
      + '|' + camInfo.direction.x.toFixed(3) + ',' + camInfo.direction.y.toFixed(3) + ',' + camInfo.direction.z.toFixed(3);
    if (!this.dirty) {
      if (camKey === this.camKey && selKey === this.selKey && now - this.last < 1000) return;
      // ТРОТТЛИНГ: камера/выбор двигаются — не чаще 6 раз в секунду.
      if (now - this.last < 150) return;
    }
    this.dirty = false;
    this.last = now;
    this.camKey = camKey;
    this.selKey = selKey;
    const nodes = collectSceneNodes(st.modelGroup);
    const sig = sceneSignature(nodes);
    const key = sig + '|' + selKey + '|' + camKey;
    if (key === this.key) return;
    this.key = key;
    // перекрытие: выделенный узел перекрыт ВИДИМЫМ непрозрачным узлом
    const list = nodes.map(normalizeNode).filter(Boolean);
    const byId = new Map(list.map(x => [x.id, x]));
    const selIds = new Set(sel.map(n => String(n.uid)));
    const blockers = list.filter(x => x.visible && x.opaque && !selIds.has(x.id));
    // МЕШИ выделения берём из ТЕКУЩЕЙ сцены: у узла карта objByUid может
    // указывать на ГРУППУ (без материала), а window.__picked после
    // перестроения сцены содержит уже удалённые объекты.
    const covered = new Set();
    // ref из collectSceneNodes — второго обхода сцены не нужно.
    for (const n of list) {
      if (!selIds.has(n.id) || !n.ref || !n.ref.isMesh || !n.ref.material) continue;
      for (const b of blockers) {
        if (occludes(b, n, camInfo)) { covered.add(n.ref); break; }
      }
    }
    // покрытие применяется через ЕДИНЫЙ применятель (src/viewstate.js):
    // состояние скрытых мешей живёт в ПЕР-МЕШЕВЫХ клонах, общие материалы
    // выделения никогда не мутируются (причина «залипания» после рентгена)
    applySelectedState(st.modelGroup, { mode: viewMode, covered });
  },
};

const depthPrepassMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });

function renderFrame() {
  /* В 2D-режиме 3D-сцену рисуем: 2D-слой лежит ПОВЕРХ детали (режим поворота
     проекции), а деталь в сцене изолирована — один меш, а не тысячи. */
  if (st.modelGroup) {
    updateFurnitureLineBatches(st.modelGroup);
    updateDraftLineBatches(st.modelGroup);
  }
  const cam = st.activeCam;
  // двухпроходный рендер нужен режимам СО СКРЫТЫМИ рёбрами (рентген,
  // технический): препроход пишет z-буфер, пунктир скрытых живёт на GreaterDepth.
  // Технический — непрозрачные грани с depthWrite, препроход не нужен.
  // Рентген: грани полупрозрачные (depthWrite:false) ⇒ нужен depth-prepass.
  const hiddenEdges = edgePlan(viewMode, false, null).hidden;
  const needPrepass = hiddenEdges && viewMode === 'xray';
  if (!needPrepass) { renderer.render(scene, cam); return; }
  // ПЕРЕСЧЁТ видимости граней (до препрохода: он читает z-буфер, а материалы
  // уже должны быть с правильной прозрачностью).
  if (viewMode === 'xray') { try { xrayFacets.update(cam, performance.now()); } catch (e) { /* не ломаем рендер */ } }
  // Препроход идёт ТОЛЬКО по слою PREPASS_LAYER (меши тел: панели, кромки,
  // фурнитура): линии/скрытые зоны/оверлеи/ручки его не пишут, а лежат на
  // обычном слое. Раньше renderFrame на КАЖДЫЙ кадр обходил всю сцену и
  // дёргал visible у сотен линий/оверлеев — при орбите это заметный CPU.
  const prevMask = cam.layers.mask;
  const prevOverride = scene.overrideMaterial;
  cam.layers.set(PREPASS_LAYER);
  scene.overrideMaterial = depthPrepassMat;
  renderer.autoClear = false;
  // ПРЕПРОХОД: глубина с нуля — только тела одним шейдером.
  renderer.autoClearDepth = true;
  try {
    renderer.render(scene, cam);
  } finally {
    cam.layers.mask = prevMask;
    scene.overrideMaterial = prevOverride;
  }
  // ОСНОВНОЙ КАДР: глубину очищать НЕЛЬЗЯ — в ней лежит z-буфер препрохода.
  // Причина: у сцены есть scene.background (Color) ⇒ three.js принудительно
  // чистит цвет+глубину в начале КАЖДОГО render() (forceClear) ⇒ без
  // autoClearDepth=false препроход затирался, и:
  //   • сплошные рёбра проходили z-тест ВЕЗДЕ (скрытые рёбра рисовались
  //     цветом объекта — «дублирование», жалоба пользователя);
  //   • серый пунктир скрытых (GreaterDepth) не рисовался вовсе.
  renderer.autoClearDepth = false;
  try {
    renderer.render(scene, cam); // рентген: полупрозрачные грани + рёбра по z-буферу
  } finally {
    renderer.autoClearDepth = true;
    renderer.autoClear = true;
  }
}
let gpuWarmFrames = 0;
// ── ПРОБА ВАЛИДАЦИИ КАДРА (WebGPU) ────────────────────────────────────────
// Невалидный command buffer отбрасывается на submit МОЛЧА: render() возвращается,
// канвас остаётся с прежним кадром. Раз в ~12 кадров (и первые кадры после
// загрузки) оборачиваем кадр в error scope: три подряд ошибки валидации ⇒
// кадры не доходят до экрана ⇒ откат на WebGL2.
let gpuFrames = 0, gpuBad = 0, gpuProbeBusy = false;
function renderFrameSafe() {
  try { renderFrame(); } catch (e) {
    // Исключение внутри three._renderScene оставляет renderer._renderTarget на
    // внутреннем framebuffer-таргете: выходной проход на канвас больше не
    // выполняется, и картинка замирает НАВСЕГДА (куб видов при этом крутится).
    // Сбрасываем таргет, пишем в журнал и заказываем следующий кадр.
    try { renderer.setRenderTarget(null); } catch (e2) { /* чинить нечего */ }
    gpuNote('сбой кадра: ' + (e && e.message));
    markRenderDirty();
  }
}
function renderFrameChecked() {
  const probe = gpuFrames < 3 || gpuFrames % 12 === 0;
  gpuFrames++;
  if (!gpuDevice || gpuProbeBusy || !probe) { renderFrameSafe(); return; }
  gpuProbeBusy = true;
  try { gpuDevice.pushErrorScope('validation'); } catch (e) { gpuProbeBusy = false; renderFrameSafe(); return; }
  try { renderFrameSafe(); } finally {
    gpuDevice.popErrorScope().then((err) => {
      gpuProbeBusy = false;
      if (!err) { gpuBad = 0; return; }
      gpuBad++;
      gpuNote(err.message);
      if (gpuBad >= 3) fallbackToWebgl('кадры не проходят валидацию: ' + err.message);
    }, () => { gpuProbeBusy = false; });
  }
}
renderer.setAnimationLoop(() => {
  // On-demand рендер (§render3d-plan R4): без изменений сцены/камеры кадр
  // не рисуется — в простое GPU/батарея не расходуются. Все источники
  // изменений (камера, мышь над канвасом, операции, режимы) метят dirty.
  if (!consumeRenderDirty()) { gpuWarmFrames = 0; return; }
  // Gumball: живой рескейл под зум (экранный размер постоянен, как в Rhino)
  try { elasticHandles.maybeRescale(); } catch (e) { /* манипулятор не должен ронять кадр */ }
  renderFrameChecked();
  if (meas3d.doneGroup.children.length || labelRenderer.domElement.childElementCount) {
    labelRenderer.render(scene, st.activeCam);
  }
  // WebGPU: пайплайны компилируются асинхронно, первый кадр после смены
  // материалов может пропустить объекты. Пара повторных кадров через 50 мс
  // доводит картинку до полной; в простое бюджет сбрасывается (см. выше).
  if (renderer.isWebGPURenderer && gpuWarmFrames < 3) {
    gpuWarmFrames++;
    setTimeout(markRenderDirty, 50);
  }
  viewGizmo.render();
  fpsFrames++;
  if (fpsFrames >= 60) {
    const fps = Math.round(fpsFrames * 1000 / (performance.now() - fpsT0));
    fpsFrames = 0; fpsT0 = performance.now();
    document.getElementById('stFps').textContent = fps + ' FPS';
    // счётчики рендера для diag-панели (§render3d-plan R0): снимаются сразу
    // после кадра — renderer.info сбрасывается в начале следующего рендера
    const ri = renderer.info || {};
    window.__renderInfo = {
      fps,
      backend: renderer.isWebGPURenderer ? 'webgpu' : 'webgl2',
      calls: (ri.render && ri.render.calls) || 0,
      tris: (ri.render && ri.render.triangles) || 0,
      programs: ri.programs ? ri.programs.length : 0,
      geometries: (ri.memory && ri.memory.geometries) || 0,
      textures: (ri.memory && ri.memory.textures) || 0,
    };
  }
});


function matEditorApi() {
  return {
    applyMaterial,
    migratePreview: (panel, oldT, newT) => migratePanelThickness(panel, oldT, newT, true),
    // M1: все панели модели с данным материалом (для «во всём изделии»)
    panelsByMat: (matName) => {
      const out = [];
      const root = st.currentModel && st.currentModel.root;
      const walk = (n) => {
        if (!n) return;
        if (n.panel && n.panel.mat === matName) out.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(root);
      return out;
    },
    // M2: строки предпросмотра смежных при смене толщины
    neighborsPreview: (node, oldT, newT) => {
      const root = st.currentModel && st.currentModel.root;
      if (!root || !node || !node.panel) return [];
      try {
        return thicknessNeighbors(root, worldFrame, [{ node, dT: newT - oldT }])
          .map(a => (a.title || '') + ' — ' + a.label);
      } catch { return []; }
    },
  };
}

// --- пакетное редактирование кромок (облицовки) ---
function edgeEditorApi() {
  return { applyEdges: (nodes, opts) => applyEdgesToNodes(nodes, opts) };
}

/**
 * Применить операцию с кромками к деталям (одна запись истории на деталь).
 * • assign  — назначить кромку на рёбра выбранных граней;
 * • replace — заменить облицовку (по текущему материалу или у всех);
 * • clear   — снять кромки.
 */
function applyEdgesToNodes(nodes, opts) {
  nodes = (nodes || []).filter(n => n && n.panel);
  if (!nodes.length) return 0;
  let total = 0;
  for (const n of nodes) {
    editNode(n, 'Кромки', nn => {
      const p = nn.panel;
      normalizePanelContour(p);
      if (opts.mode === 'clear') {
        total += clearButts(p).removed;
        return;
      }
      if (opts.mode === 'replace') {
        total += replaceButts(p, {
          from: opts.from, mat: opts.mat, matArt: opts.matArt, sign: opts.sign,
          thick: opts.thick, width: opts.width,
          allow: opts.allow, clip: opts.clip, over: opts.over
        }).changed;
        return;
      }
      const groups = edgeGroups(p);
      const targets = [];
      for (const g of groups) {
        if (opts.scope === 'outer' && g.loop !== 0) continue;
        if (opts.scope === 'holes' && g.loop === 0) continue;
        for (const e of g.idx) targets.push({ elem: e, cutIndex: g.cutIndex });
      }
      total += assignButtsTo(p, targets, {
        mat: opts.mat, matArt: opts.matArt, sign: opts.sign,
        thick: opts.thick, width: opts.width,
        allow: opts.allow, clip: opts.clip, over: opts.over
      }).added;
    });
  }
  setStats('Кромки обновлены у ' + nodes.length + ' пн. (операций: ' + total + ')');
  return total;
}

// --- MCP bridge api (?mcp=PORT → tools/viewer-mcp.mjs) ---
// Сборка api — в src/app/mcp-api.js (П4): композиционный корень только
// передаёт зависимости, прикладные модули MCP его не касаются.

// GUI скриптов для MCP-моста: контролы UI скрипта — реальные DOM-элементы
// с data-bv-ui (src/scripts/ui/dom.js). Агент их перечисляет, кликает и
// заполняет — так тестируется полный флоу GUI-скрипта (дашборд → «Построить»).
const MCP_GUI_KINDS = new Set([
  'button', 'buttoninput', 'checkbox', 'textedit',
  'floatinput', 'buttmaterialinput', 'combobox', 'listbox',
]);
function mcpGuiEls() {
  return Array.from(document.querySelectorAll('[data-bv-ui]'))
    .filter(el => MCP_GUI_KINDS.has(el.getAttribute('data-bv-ui')));
}
function mcpGuiText(el) {
  const kind = el.getAttribute('data-bv-ui');
  if (kind === 'checkbox') {
    const s = el.querySelector('span');
    return s ? s.textContent : '';
  }
  if (kind === 'combobox' || kind === 'listbox') {
    const opt = el.selectedIndex >= 0 && el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '';
    return (el.options ? el.options.length : 0) + ' item.' + (opt ? ' · выбрано: ' + opt : '');
  }
  return (el.textContent || '').trim();
}
function mcpGuiFind(spec) {
  const els = mcpGuiEls();
  if (spec == null || spec === '') return null;
  if (typeof spec === 'number' || /^\d+$/.test(String(spec))) {
    const i = Number(spec);
    return els[i] || null;
  }
  const needle = String(spec).toLowerCase();
  return els.find(el => mcpGuiText(el).toLowerCase().includes(needle)) || null;
}
function mcpGuiList() {
  return mcpGuiEls().map((el, i) => ({
    i, kind: el.getAttribute('data-bv-ui'), text: mcpGuiText(el), value: el.value == null ? null : String(el.value),
  }));
}
function mcpGuiClick(spec) {
  const el = mcpGuiFind(spec);
  if (!el) throw new Error('gui_click: контрол не найден: ' + spec);
  const target = el.getAttribute('data-bv-ui') === 'checkbox' ? (el.querySelector('input') || el) : el;
  target.click();
  return { ok: true, clicked: mcpGuiText(el) };
}
/**
 * Клик по кнопке вьювера (не GUI-скрипта): тулбар и панели.
 * spec.bid — точный data-bid кнопки («bv.filetb:Создать»); spec.title —
 * подстрока title кнопки (по нему ищем, если bid не задан).
 */
function mcpUiClickBid(spec) {
  const arg = spec || {};
  let el = null;
  if (arg.bid != null) {
    el = document.querySelector('[data-bid="' + String(arg.bid).replace(/"/g, '\\"') + '"]');
    if (!el) throw new Error('ui_click: кнопка data-bid не найдена: ' + arg.bid);
  } else if (arg.title != null) {
    const needle = String(arg.title).toLowerCase();
    const list = [...document.querySelectorAll('button[data-bid], .tb-band button')];
    el = list.find(b => (b.title || '').toLowerCase().includes(needle));
    if (!el) throw new Error('ui_click: кнопка не найдена по title: ' + arg.title);
  } else {
    throw new Error('ui_click: нужен bid или title');
  }
  el.click();
  return { ok: true, clicked: el.getAttribute('data-bid') || el.title || '' };
}
function mcpGuiSet(spec, value) {
  const el = mcpGuiFind(spec);
  if (!el) throw new Error('gui_set: контрол не найден: ' + spec);
  const kind = el.getAttribute('data-bv-ui');
  if (el.tagName === 'SELECT') {
    // option-ы создаются без value — выбор только по тексту пункта.
    const needle = String(value).toLowerCase();
    let idx = -1;
    for (let i = 0; i < el.options.length; i++) {
      if ((el.options[i].text || '').toLowerCase().indexOf(needle) >= 0) { idx = i; break; }
    }
    if (idx < 0) throw new Error('gui_set: пункт не найден: ' + value);
    el.selectedIndex = idx;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, set: selectedIndexText(el) };
  }
  if (typeof el.value === 'undefined') throw new Error('gui_set: контрол без значения: ' + spec);
  el.value = String(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, set: mcpGuiText(el) };
}
function selectedIndexText(el) {
  if (el.selectedIndex >= 0 && el.options[el.selectedIndex]) return el.options[el.selectedIndex].text;
  return '';
}
initTheme();
initDensity();
initTooltips();

// Пиктограммы экспорта/направления: текст остаётся, знак — из общего набора.
for (const [id, name, label] of [['stepOut', 'download', 'STEP'], ['stlOut', 'download', 'STL'], ['glbOut', 'download', 'GLB']]) {
  const b = document.getElementById(id);
  if (b) b.innerHTML = icon(name, { size: 12 }) + '<span>' + label + '</span>';
}
{
  const b = document.getElementById('secflip');
  if (b) { b.innerHTML = icon('swap', { size: 13 }); b.setAttribute('aria-label', 'Направление'); }
}

initMcpApi({
  getModel: () => st.currentModel,
  hist,
  findNode,
  selectByUids,
  setVisByUids: (uids, vis) => setVisOp(uids.map(findNode).filter(Boolean), vis),
  openSketchFor,
  partVisibleFace,
  editNode,
  renderer,
  scene,
  getActiveCam: () => st.activeCam,
  controls,
  setDraft: on => { draftOn = !!on; applyDraft(); return { ok: true, draftOn, count: draftCount }; },
  get edgeOn() { return edgeOn; },
  setEdges: on => { edgeOn = !!on; applyEdges(); return { ok: true, edgeOn, count: edgeCount }; },
  get edgeMissingOn() { return edgeMissingOn; },
  setEdgeMissing: on => { edgeMissingOn = !!on; applyEdges(); return { ok: true, edgeMissingOn }; },
  setDraftBaseVisible,
  getModelGroup: () => st.modelGroup,
  collectBrepItems,
  exportStepWorld,
  exportMeshWorld,
  loadText,
  runtime: scriptsRt,
  loadCatalog: loadFurniture,
  rebuildScene: () => rebuildScene(),
  buildAllBrep,
  panelDebug,
  scriptRun: name => scriptsRt.run(name),
  scriptLogs: () => scriptsRt.lines(),
  guiList: mcpGuiList,
  guiClick: mcpGuiClick,
  guiSetValue: mcpGuiSet,
  uiClickBid: mcpUiClickBid,
  mountScriptsDirHost: (prefix, entries) => scriptsPanel.loadScriptFolderHost(prefix, entries),
  saveB3d: (mode) => {
    const b = window.__fileops.b3dBytes(mode);
    return { ok: true, name: b.name, bytes: b.bytes.length, b64: bytesB64(b.bytes), reused: !!b.reused, mode: b.mode, losses: b.losses || [], warnings: b.warnings || [], check: b.check };
  },
  openB3d: async (buf, name) => { await openUploaded(buf, name || 'mcp-open.b3d'); return { ok: true }; },
  // M1/M2: замена материала по MCP (uid/uids, mat — имя; all — во всём изделии)
  applyMaterialFn: (nodes, row, db, opts) => applyMaterial(nodes, row, db, opts),
  loadMaterialsDb: () => loadMaterials(),
});
// debug hook (ponytail: временно для валидации скетча; убрать после QA)
window.__sel = uid => selectByUids([String(uid)]);
window.__markOp = (uid, kind, i) => { const n = findNode(uid); if (n) markOp(n, kind, i); };
window.__openSketch = (uid, face) => { const n = findNode(uid); if (n) openSketchFor(n, face); return !!n; };
// F1: установка фурнитуры из моста/автотестов (sel — выбор каталога fastenerId/info)
window.__furnPlace = startFurniturePlacement;

/**
 * Публичный API вьювера для тулбара/палитры/моста/автотестов. Live-объект:
 * геттеры читают текущие module-переменные, поэтому создаётся ОДИН раз при
 * старте — пустой документ тоже документ, и setMode/setDraft/setEdges/гамбол
 * изводимы до первого loadModel (раньше — TypeError: тулбар без модели падал,
 * аудит arch2 P1-1). Геттеры null-safe: st.modelGroup/model = null до загрузки.
 */
function buildViewerApi() {
  return {
    get modelGroup() { return st.modelGroup; },
    get scene() { return scene; },
    get selected() { return getSelected().map(String); },
    // выделение по uid (e2e/MCP-проба): тот же путь, что клик по сцене
    selectUids: uids => selectByUids((uids || []).map(String)),
    get lastClick() { return lastCanvasClick; },
    // движок скриптов Базиса: rt.addScriptFile(name, text) → rt.run(name)
    scripts: { runtime: scriptsRt, panel: scriptsPanel, favorites: scriptsFavorites, settings: scriptsSettings },
    elasticPlan: planElasticResizeModel,
    elasticApply: applyElasticPlanModel,
    get model() { return st.currentModel; },
    get brepByUid() { return brepByUid; },
    get brepErrors() { return st.brepErrors; },
    // журнал диагностики (панель «Диагностика» + MCP get_diagnostics)
    diag: { list: diagList, counts: diagCounts, clear: diagClear },
    // диагностика BREP для автотестов: что вырезает каждая операция (объём/габарит)
    brepDebug: { cutDebug, panelDebug },
    // диагностика переноса: тот же путь, что drag манипулятором (поиск зависаний
    // переноса фурнитуры — жалоба на LERCOM1053)
    debugMove: handleElasticMove,

    get xrayFacets() { return xrayFacets; },    get viewMode() { return viewMode; },
    get moveToolOn() { return moveTool.on; },
    setMoveTool: (on) => moveToolSetOn(!!on),
    get gumballOn() { return gumballState.on; },
    setGumball: on => setGumballOn(on),
    setGumballAnchor: a => setGumballAnchor(a),
    setGumballSnap: d => setGumballSnap(d),
    setGumballPlanar: on => setGumballPlanar(on),
    setMode: m => {
      if (!['shade', 'edges', 'wire', 'xray', 'tech'].includes(m)) return;
      viewMode = m;
      applyViewMode();
    },
    get draftOn() { return draftOn; },
    get draftCount() { return draftCount; },
    setDraft: on => { draftOn = !!on; applyDraft(); },
    get edgeOn() { return edgeOn; },
    setEdges: on => { edgeOn = !!on; applyEdges(); },
    get edgeMissingOn() { return edgeMissingOn; },
    setEdgeMissing: on => { edgeMissingOn = !!on; applyEdges(); },
    // диагностика кисти/тестов: что за кромка под экранной точкой
    edgeAt: (x, y) => {
      const h = edgeMeshAt(x, y);
      if (!h) return null;
      const e = h.edge || h.object.userData.edge || {};
      return { uid: h.object.userData.node && h.object.userData.node.uid, elem: e.elem, cutIndex: e.cutIndex, key: e.key };
    },
    worldMatrixArray,
    get camera() { return camera; },
    get activeCam() { return st.activeCam; },
    pickPoint: pickPointAt,
    worldBox: (uid) => worldBoxOf(findNode(uid)),
    get draft3d() { return draft3dTool; },
    // мультивыбор 3D + измерение (тулбар «Редактирование», палитра, e2e)
    align3d: (axis, mode) => align3d(axis, mode),
    distribute3d: (axis) => distribute3d(axis),
    array3d: (axis, opts) => array3d(axis, opts),
    mirror3d: (axis) => mirror3d(axis),
    measure3d: {
      get on() { return meas3d.on; },
      start: () => meas3dSetOn(true),
      stop: () => meas3dSetOn(false),
      clear: () => meas3dClearAll(),
      clickAt: (x, y) => meas3dClick(x, y),
      list: () => meas3d.done.map(m => ({ ...m })),
    },
    rebuild: () => rebuildScene(),
    // зум на ВЫДЕЛЕННЫЕ узлы: ручки манипулятора не уходят под панели
    zoomSelected: () => {
      const sel = getSelected().map(String);
      const meshes = [];
      if (st.modelGroup) st.modelGroup.traverse(o => {
        const nd = o.userData && o.userData.node;
        if (nd && nd.uid !== undefined && sel.includes(String(nd.uid))) meshes.push(o);
      });
      if (!meshes.length) { fitAll(camera, controls, st.modelGroup ? [st.modelGroup] : []); return; }
      zoomSelected(camera, controls, meshes);
    },
    get renderer() { return renderer; },
    get controls() { return controls; },
    get sketchMode() { return sketchMode; },
    render: () => renderFrame(),
    opVis: () => { if (!opOverlay) return null; return opOverlay.children.map(c => { const v = c.userData.vis; return v ? { sol: v.sol.map(o => o.visible), dash: v.dash.map(o => o.visible), through: !!v.through, front: !!v.front } : null; }); },
    openDrawings: () => openDrawingPanel(),
    openNesting: () => openNestingFromMenu(),
    openCam: () => openCamFromMenu(),
    stats: () => st.currentModel && st.currentModel.stats
  };
}
// от старта, один раз (см. buildViewerApi)
window.__viewer = buildViewerApi();

// Восстановление сессии: вкладки проектов поднимаются из IndexedDB
// (активная — сразу, остальные — лениво при переключении).
restoreSession().catch(() => {});
addEventListener('pagehide', () => { saveActiveTab().catch(() => {}); persistTabsMeta(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveActiveTab().catch(() => {});
});

