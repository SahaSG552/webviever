// tools/viewstate.test.mjs — инварианты единого применятеля визуального состояния
// (§render3d-plan R1): режим × выделение × покрытие рентгена × фрейм × draft × wire.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  applySceneState, applySelectedState, selectionMaterial, resetSelectionMaterials,
  refreshMeshEdges, HIGHLIGHT, disposeEdgesCache, dropEdgesCacheFor, setFastEdges,
  disposeSubtreeMaterials, setHoverObject, clearHoverObject,
} from '../src/viewstate.js';
import { MODE_STYLE } from '../src/viewmodes.js';

function mesh(colorHex, node = { uid: '1', type: 'panel' }) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    new THREE.MeshStandardMaterial({ color: colorHex }),
  );
  m.userData.node = node;
  return m;
}

function select(o) {
  o.userData.origMat = o.material;
  return o;
}

test('инвариант 1: покрытие рентгена не мутирует общий материал выделения', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = select(mesh(0xcc0000));
  g.add(a);
  applySceneState(g, { mode: 'xray', covered: new Set([a]) });
  const shared = selectionMaterial('xray');
  assert.equal(shared, MODE_STYLE.xray ? shared : shared);
  // общий материал остался в стиле СВОЕГО режима (не скрытом состоянии)
  assert.equal(shared.opacity, MODE_STYLE.xray.sel.opacity);
  assert.equal(shared.depthWrite, MODE_STYLE.xray.sel.depthWrite);
  // а меш получил пер-мешевый клон со скрытым состоянием
  assert.ok(a.userData.selCoverMat, 'клон покрытия создан');
  assert.ok(a.userData.selCoverMat !== shared);
  assert.ok(a.userData.selCoverMat.opacity <= 0.12 + 1e-9);
  assert.equal(a.material, a.userData.selCoverMat);
});

test('инвариант 2: выход из рентгена освобождает клоны и возвращает стиль режима', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = select(mesh(0xcc0000));
  g.add(a);
  applySceneState(g, { mode: 'xray', covered: new Set([a]) });
  applySceneState(g, { mode: 'shade' });
  assert.equal(a.userData.selCoverMat, null, 'клон покрытия освобождён');
  assert.equal(a.material, selectionMaterial('shade'));
  assert.equal(a.material, HIGHLIGHT);
  assert.equal(a.material.transparent, false);
});

test('инвариант 4: смена режима переприменяет стиль к текущему выделению', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = select(mesh(0x00cc00));
  g.add(a);
  for (const mode of ['xray', 'wire', 'edges', 'shade']) {
    applySceneState(g, { mode, refreshEdges: true });
    const expect = MODE_STYLE[mode].sel;
    assert.equal(a.material.transparent, !!expect.transparent, mode + ': transparent');
    assert.equal(a.material.wireframe, !!expect.wireframe, mode + ': wireframe');
    assert.equal(a.material.opacity, expect.opacity, mode + ': opacity');
  }
});

test('не выделенный меш получает свойства режима и восстанавливает базовый цвет после каркаса', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = mesh(0xff0000, { uid: '2', type: 'panel', edgeColor: 0x00ff00 });
  g.add(a);
  applySceneState(g, { mode: 'wire', refreshEdges: true });
  assert.equal(a.material.color.getHex(), 0x00ff00, 'в каркасе цвет ребра детали');
  assert.equal(a.material.wireframe, true);
  applySceneState(g, { mode: 'shade' });
  assert.equal(a.material.color.getHex(), 0xff0000, 'после каркаса — базовый цвет');
  assert.equal(a.material.wireframe, false);
});

test('каркас фурнитуры в выделении: свой материал, покрытие его не мутирует', async () => {
  const { frameSelectionMaterial } = await import('../src/furn/view.js');
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = select(mesh(0x0000cc, { uid: '3', type: 'fastener' }));
  a.userData.furnitureFrame = true;
  g.add(a);
  const shared = frameSelectionMaterial();
  applySceneState(g, { mode: 'xray', covered: new Set([a]) });
  assert.equal(a.material, shared, 'фрейм в выделении — общий материал фрейма');
  assert.equal(shared.transparent, false, 'общий материал фрейма НЕ переведён в скрытое состояние');
});

test('чертёжный узел: выделение — свой клон, прочее — свойства режима', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x9aa3b0 }));
  line.userData.node = { uid: '4', type: 'line3d' };
  line.userData.draft = true;
  line.userData.draftMat = line.material;
  g.add(line);
  applySceneState(g, { mode: 'xray' });
  assert.equal(line.material.transparent, true, 'чертёжная линия тоже живёт по режиму');
  select(line);
  applySceneState(g, { mode: 'xray' });
  assert.equal(line.material.color.getHex(), 0x8fd8ff, 'выделенный чертёжный узел — цвет выделения');
});

test('дифф-гвард: повторный проход не дёргает needsUpdate', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = mesh(0x123456);
  g.add(a);
  applySceneState(g, { mode: 'shade' });
  const v1 = a.material.version;
  applySceneState(g, { mode: 'shade' });
  assert.equal(a.material.version, v1, 'свойства не менялись — needsUpdate не ставился');
});

test('refreshMeshEdges: рёбра по режиму, у выделенного — свои', () => {
  resetSelectionMaterials();
  const a = mesh(0x444444, { uid: '9', type: 'panel' });
  refreshMeshEdges(a, 'edges');
  assert.ok(a.userData.edges, 'в «Гранях» рёбра есть');
  refreshMeshEdges(a, 'shade');
  assert.equal(a.userData.edges, null, 'в «Заливке» рёбер нет');
  select(a);
  refreshMeshEdges(a, 'edges');
  assert.ok(a.userData.edges);
  assert.equal(a.userData.edges.material.color.getHex(), 0x8fd8ff, 'цвет выделенного ребра');
});

test('applySelectedState: покрытие меняет только выделенные меши', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const a = select(mesh(0x111111));
  const b = mesh(0x222222, { uid: '5' });
  g.add(a, b);
  applySelectedState(g, { mode: 'xray', covered: new Set([a]) });
  assert.ok(a.userData.selCoverMat, 'выделенный покрытый — клон');
  assert.equal(b.material.transparent, false, 'невыделенный не тронут');
});

// ── R4: кэш EdgesGeometry ──
test('R4: кэш рёбер — одна EdgesGeometry на исходную геометрию между refresh-ами', () => {
  resetSelectionMaterials();
  const geo = new THREE.BoxGeometry(10, 10, 10);
  const a = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x444444 }));
  a.userData.node = { uid: '20', type: 'panel' };
  const b = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x444444 }));
  b.userData.node = { uid: '21', type: 'panel' };
  refreshMeshEdges(a, 'edges');
  refreshMeshEdges(b, 'edges');
  assert.notEqual(a.userData.edges, b.userData.edges, 'LineSegments свои');
  assert.equal(a.userData.edges.geometry, b.userData.edges.geometry, 'геометрия общая из кэша');
  const g1 = a.userData.edges.geometry;
  refreshMeshEdges(a, 'shade'); refreshMeshEdges(a, 'edges');
  assert.equal(a.userData.edges.geometry, g1, 'после цикла режимов геометрия переиспользована');
  disposeEdgesCache();
  assert.ok(true, 'disposeEdgesCache не падает');
});

test('perf3d(c): пунктир только в режимах со скрытыми рёбрами (xray), кэш переиспользуется', () => {
  resetSelectionMaterials();
  const a = mesh(0x444444, { uid: '60', type: 'panel' });
  refreshMeshEdges(a, 'edges');
  assert.ok(a.userData.edges, 'в «Гранях» сплошные рёбра есть');
  assert.equal(a.userData.edgesDash, null, 'в «Гранях» пунктира нет');
  refreshMeshEdges(a, 'xray');
  assert.ok(a.userData.edgesDash, 'в xray пунктир скрытых рёбер есть');
  // пунктир — шейдером LineDashedMaterial (без геометрического размножения рёбер)
  assert.equal(a.userData.edgesDash.material.type, 'LineDashedMaterial');
  assert.equal(a.userData.edgesDash.material.depthFunc, THREE.GreaterDepth);
  assert.equal(a.userData.edgesDash.material.depthWrite, false);
  assert.ok(a.userData.edgesDash.geometry.attributes.lineDistance, 'lineDistance посчитан');
  const solid1 = a.userData.edges.geometry, dash1 = a.userData.edgesDash.geometry;
  assert.equal(dash1, solid1, 'пунктир делит геометрию рёбер');
  refreshMeshEdges(a, 'edges');
  assert.equal(a.userData.edgesDash, null, 'возврат в «Грани» снимает пунктир');
  assert.equal(a.userData.edges.geometry, solid1, 'solid из кэша по uuid');
  refreshMeshEdges(a, 'xray');
  assert.equal(a.userData.edgesDash.geometry, dash1, 'dash из кэша по uuid, не пересчитан');
  refreshMeshEdges(a, 'tech');
  assert.ok(a.userData.edgesDash, 'в tech скрытые — пунктиром');
  refreshMeshEdges(a, 'shade');
  assert.equal(a.userData.edges, null);
  assert.equal(a.userData.edgesDash, null);
  disposeEdgesCache();
});

test('perf3d(b): hover клонирует только тело меша — линии и кромки без клонов', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const body = mesh(0x777777, { uid: '80', type: 'panel' });
  const edge = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x999999 }));
  edge.userData.edge = true;
  const ln = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x555555 }));
  g.add(body, edge, ln);
  const bodyMat = body.material, edgeMat = edge.material, lineMat = ln.material;
  assert.equal(setHoverObject(g), true);
  assert.notEqual(body.material, bodyMat, 'тело получило hover-клон');
  assert.equal(edge.material, edgeMat, 'кромка не клонируется');
  assert.equal(ln.material, lineMat, 'линия не клонируется');
  assert.equal(setHoverObject(g), false, 'повторный set тем же объектом — no-op');
  clearHoverObject();
  assert.equal(body.material, bodyMat, 'снятие вернуло базовый материал');
});

test('perf3d(d): disposeSubtreeMaterials — каждый материал один раз, per-node клоны и tex-клон, baseMat цел', () => {
  resetSelectionMaterials();
  const spy = (m) => { m.__n = 0; const orig = m.dispose.bind(m); m.dispose = () => { m.__n++; orig(); }; return m; };
  const g = new THREE.Group();
  const shared = spy(new THREE.MeshStandardMaterial({ color: 0x111111 }));
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared);
  a.userData.node = { uid: '70', type: 'panel' };
  const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared);
  b.userData.node = { uid: '71', type: 'panel' };
  const cover = spy(new THREE.MeshStandardMaterial({ color: 0x222222 }));
  a.userData.selCoverMat = cover;
  const draftBase = spy(new THREE.LineBasicMaterial({ color: 0x333333 }));
  const line = new THREE.Line(new THREE.BufferGeometry(), draftBase);
  line.userData.draft = true; line.userData.draftMat = draftBase;
  const baseMat = spy(new THREE.MeshStandardMaterial({ color: 0x444444 }));
  const texMat = spy(new THREE.MeshStandardMaterial({ color: 0xffffff }));
  const texClone = spy(Object.assign(new THREE.Texture(), {}));
  texMat.map = texClone;
  const c = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), texMat);
  c.userData.node = { uid: '72', type: 'panel' };
  c.userData.texMat = true; c.userData.baseMat = baseMat;
  g.add(a, b, line, c);
  const n = disposeSubtreeMaterials(g);
  assert.equal(shared.__n, 1, 'общий материал — один dispose на два меша');
  assert.equal(cover.__n, 1, 'клон покрытия dispose');
  assert.equal(draftBase.__n, 1, 'draftMat dispose один раз');
  assert.equal(texMat.__n, 1, 'tex-материал dispose');
  assert.equal(texClone.__n, 1, 'tex-клон dispose');
  assert.equal(baseMat.__n, 0, 'baseMat (общий кэш) не тронут');
  assert.equal(a.userData.selCoverMat, null, 'ссылки на клоны очищены');
  assert.ok(n >= 4);
  assert.equal(disposeSubtreeMaterials(null), 0);
});

test('R4: dropEdgesCacheFor выбрасывает записи умерших геометрий', () => {
  resetSelectionMaterials();
  const a = mesh(0x444444, { uid: '30', type: 'panel' });
  refreshMeshEdges(a, 'edges');
  const g1 = a.userData.edges.geometry;
  const uuid = a.geometry.uuid;
  dropEdgesCacheFor(a);
  refreshMeshEdges(a, 'edges');
  assert.notEqual(a.userData.edges.geometry, g1, 'после сброса геометрия пересоздана');
  assert.equal(a.geometry.uuid, uuid);
  disposeEdgesCache();
});

test('R4: setFastEdges(true) — рёбра не строятся, слоты сняты', () => {
  resetSelectionMaterials();
  setFastEdges(false);
  const a = mesh(0x444444, { uid: '40', type: 'panel' });
  refreshMeshEdges(a, 'edges');
  assert.ok(a.userData.edges);
  setFastEdges(true);
  refreshMeshEdges(a, 'edges');
  assert.equal(a.userData.edges, null, 'в быстром режиме рёбер нет');
  setFastEdges(false);
  refreshMeshEdges(a, 'edges');
  assert.ok(a.userData.edges, 'флаг снят — рёбра вернулись');
  disposeEdgesCache();
});

test('R4: wire + edgeColor красит клон, общий материал соседа не протекает', () => {
  resetSelectionMaterials();
  const shared = new THREE.MeshStandardMaterial({ color: 0xcc9900 });
  const a = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), shared);
  a.userData.node = { uid: '50', type: 'panel', edgeColor: 0xff0000 };
  const b = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), shared);
  b.userData.node = { uid: '51', type: 'panel' };
  const g = new THREE.Group(); g.add(a, b);
  applySceneState(g, { mode: 'wire' });
  assert.notEqual(a.material, shared, 'узел с edgeColor получил клон (build.js nodeMat даёт то же)');
  assert.equal(a.material.color.getHex(), 0xff0000, 'клон покрашен edgeColor узла');
  assert.equal(b.material, shared, 'сосед остаётся на общем материале');
  assert.equal(shared.color.getHex(), 0xcc9900, 'общий материал не закрашен');
  disposeEdgesCache();
});

test('панель с кромками: массив материалов переживает xray и выделение', () => {
  resetSelectionMaterials();
  const g = new THREE.Group();
  const face = new THREE.MeshStandardMaterial({ color: 0xff0000 });
  const edgeBase = new THREE.MeshStandardMaterial({ color: 0x00ff00 });
  const a = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), [face, edgeBase]);
  a.userData.node = { uid: 'p-arr', type: 'panel' };
  a.userData.panelEdges = true;
  a.userData.edgeSlotBases = [null, edgeBase];
  g.add(a);
  applySceneState(g, { mode: 'xray' });
  assert.ok(Array.isArray(a.material));
  assert.equal(a.material.length, 2);
  assert.equal(edgeBase.transparent, false, 'базовый материал кромки не мутирован');
  assert.equal(a.material[1].transparent, true);
  assert.equal(a.material[1].opacity, 0.35);
  select(a);
  applySceneState(g, { mode: 'xray' });
  assert.equal(a.material.length, 2, 'выделение не потеряло кромки');
  assert.equal(a.material[0], selectionMaterial('xray'));
  assert.equal(a.material[1].transparent, true);
});
