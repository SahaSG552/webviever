// tools/perf3d-bench.mjs — синтетический замер рендер/пикинг-слоя (perf3d).
// Модель: 1000 панелей + 200 крепежей × 2 тела сверления (одинаковые r/depth).
// Мерит: buildScene, подсчёт объектов (draw calls ≈ рендерабельных объектов;
// в node нет WebGL → renderer.info недоступен), applySceneState по режимам,
// полный рейкаст (аналог pickSolidAt из main.js).
// Запуск: node tools/perf3d-bench.mjs
import * as THREE from 'three';
import { buildScene } from '../src/build.js';
import { applySceneState, disposeEdgesCache } from '../src/viewstate.js';
import { kindOfNode, NODE_KIND } from '../src/viewmodes.js';

const N_PANELS = 1000, N_FAST = 200;
const contour = { elems: [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 400 } },
  { t: 'line', p1: { x: 600, y: 400 }, p2: { x: 0, y: 400 } },
  { t: 'line', p1: { x: 0, y: 400 }, p2: { x: 0, y: 0 } },
] };
const Q = { x: 0, y: 0, z: 0, w: 1 };
const children = [];
for (let i = 0; i < N_PANELS; i++) {
  children.push({ uid: 'p' + i, type: 'panel', name: 'Панель ' + i,
    pos: { x: (i % 32) * 700, y: Math.floor(i / 32) * 700, z: 0 }, quat: Q,
    panel: { thickness: 16, matColor: 'a0a6b0', contour, holes: [] }, children: [] });
}
for (let i = 0; i < N_FAST; i++) {
  children.push({ uid: 'f' + i, type: 'fastener', name: 'Minifix ' + i,
    pos: { x: (i % 32) * 700 + 50, y: Math.floor(i / 32) * 700 + 50, z: 16 }, quat: Q,
    fast: { mat: 'Minifix', drill: [
      { x: 0, y: 0, z: 0, r: 2.5, depth: 12, axis: 2, sign: -1 },
      { x: 34, y: 0, z: 0, r: 2.5, depth: 12, axis: 2, sign: -1 },
    ] }, children: [] });
}
const model = { root: { uid: 'root', type: 'model', name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: Q, children } };

const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1].toFixed(1);
function timeit(fn, runs = 3) { const ts = []; for (let i = 0; i < runs; i++) { const t0 = performance.now(); fn(); ts.push(performance.now() - t0); } return med(ts); }

// buildScene (каждый замер — новая сцена; геометрии прошлой диспозим как clearModel)
let group = null;
const tBuild = timeit(() => {
  if (group) group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  disposeEdgesCache();
  group = buildScene(model, new THREE.Scene());
});

const stats = { mesh: 0, lines: 0, visMesh: 0, visLines: 0, geoTotal: 0, geoUuids: new Set(), mats: new Set(), drillMesh: 0, drillGeoUuids: new Set(), edgeLayers: 0, dashLayers: 0 };
group.traverse(o => {
  if (o.isMesh) stats.mesh++;
  if (o.isLineSegments || o.isLine) stats.lines++;
  if (o.visible !== false && o.isMesh) stats.visMesh++;
  if (o.visible !== false && (o.isLineSegments || o.isLine)) stats.visLines++;
  if (o.geometry) { stats.geoTotal++; stats.geoUuids.add(o.geometry.uuid); }
  if (o.material) stats.mats.add(o.material);
  if (o.userData.holeBody && o.isMesh) { stats.drillMesh++; stats.drillGeoUuids.add(o.geometry.uuid); }
  if (o.userData.edges) stats.edgeLayers++;
});

// режимы (перестройка рёбер на 1000 панелей)
const tEdges = timeit(() => { disposeEdgesCache(); applySceneState(group, { mode: 'edges', refreshEdges: true }); });
group.traverse(o => { if (o.userData.edgesDash) stats.dashLayers++; });
const tShadeAfterEdges = timeit(() => applySceneState(group, { mode: 'shade', refreshEdges: true }));
const tXray = timeit(() => { disposeEdgesCache(); applySceneState(group, { mode: 'xray', refreshEdges: true }); });

// полный рейкаст как pickSolidAt (main.js): луч в центр панели №500
group.updateMatrixWorld(true);
const camera = new THREE.PerspectiveCamera(50, 1.6, 1, 100000);
camera.position.set(32 * 700 / 2, 32 * 700 / 2, 30000);
camera.lookAt(32 * 700 / 2, 32 * 700 / 2, 0);
camera.updateMatrixWorld(true);
const raycaster = new THREE.Raycaster();
function pickSolid() {
  raycaster.setFromCamera(new THREE.Vector2(0.02, 0.02), camera);
  return raycaster.intersectObject(group, true).find(h => {
    const nd = h.object.userData && h.object.userData.node;
    return nd && !h.object.userData.op && !h.object.userData.issue && !h.object.userData.edge
      && kindOfNode(nd) === NODE_KIND.SOLID;
  }) || null;
}
const tPick = timeit(pickSolid, 9);
const hit = pickSolid();

console.log(JSON.stringify({
  panels: N_PANELS, fasteners: N_FAST,
  buildSceneMs: +tBuild,
  meshes: stats.mesh, lineObjects: stats.lines,
  drawCallsApproxVisible: stats.visMesh + stats.visLines,
  geoInstances: stats.geoTotal, uniqueGeometries: stats.geoUuids.size,
  uniqueMaterials: stats.mats.size,
  drillMeshes: stats.drillMesh, drillUniqueGeometries: stats.drillGeoUuids.size,
  applyEdgesMs: +tEdges, applyShadeMs: +tShadeAfterEdges, applyXrayMs: +tXray,
  dashLayersAfterEdgesMode: stats.dashLayers,
  raycastFullMs_median9: +tPick, raycastHitUid: hit ? String(hit.object.userData.node.uid) : null,
}, null, 1));
