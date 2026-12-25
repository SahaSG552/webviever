// scene-sync.test.mjs — точечная пересборка сцены (AGENTS.md §29).
import test from 'node:test';
import assert from 'node:assert';
import * as THREE from 'three';
import { buildNode } from '../src/build.js';
import { syncNodeTransform, rebuildNodeInPlace, planChangedNodes, registerSubtree, meshOf, syncSceneTree, stampSceneSignatures, nodeSignature } from '../src/scene-sync.js';

function panelNode(uid, name) {
  return {
    uid, name: name || ('Панель ' + uid), type: 'panel',
    pos: { x: 0, y: 0, z: 0 },
    panel: {
      thickness: 16, matColor: 'a0a6b0',
      contour: { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }, { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } }, { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 0, y: 100 } }, { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } }] },
    },
  };
}

function sceneWith(root) {
  const scene = new THREE.Group();
  const container = new THREE.Group();
  container.name = 'bazis-model';
  scene.add(container);
  buildNode(root, container);
  const map = new Map();
  registerSubtree(container, map);
  stampSceneSignatures(container);
  return { scene, container, map };
}

function modelWith(children) {
  return { uid: 'root', type: 'model', name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children };
}

test('syncSceneTree: добавляет только новый узел, не трогая остальные', () => {
  const a = panelNode('a');
  const c = panelNode('c');
  const root = modelWith([a]);
  const { container, map } = sceneWith(root);
  const oldA = map.get('a');
  root.children.push(c);
  const res = syncSceneTree(root, container, map);
  assert.equal(res.ok, true);
  assert.deepEqual(res.added.map(n => n.uid), ['c']);
  assert.deepEqual(res.rebuilt, []);
  assert.equal(map.get('a'), oldA, 'старая панель осталась тем же объектом');
  assert.ok(map.get('c'), 'новая панель построена');
  assert.ok(meshOf(map.get('c')), 'у новой панели есть геометрия');
});

test('syncSceneTree: удаляет исчезнувший узел и пересобирает изменённый', () => {
  const a = panelNode('a');
  const b = panelNode('b');
  const root = modelWith([a, b]);
  const { container, map } = sceneWith(root);
  const oldA = map.get('a');
  root.children = [a];
  let res = syncSceneTree(root, container, map);
  assert.deepEqual([...new Set(res.removed)], ['b']);
  assert.equal(map.has('b'), false);
  assert.equal(map.get('a'), oldA);
  a.panel.thickness = 20;
  res = syncSceneTree(root, container, map);
  assert.deepEqual(res.rebuilt.map(n => n.uid), ['a']);
  assert.notEqual(map.get('a'), oldA, 'изменённая панель пересобрана');
  assert.equal(root.children[0], a);
});

test('syncSceneTree: перестановка детей не пересобирает геометрию', () => {
  const a = panelNode('a');
  const b = panelNode('b');
  const root = modelWith([a, b]);
  const { container, map } = sceneWith(root);
  const oldA = map.get('a');
  const oldB = map.get('b');
  root.children = [b, a];
  const res = syncSceneTree(root, container, map);
  assert.deepEqual(res.added, []);
  assert.deepEqual(res.rebuilt, []);
  assert.equal(map.get('a'), oldA);
  assert.equal(map.get('b'), oldB);
  const ids = container.children[0].children.map(o => String(o.userData.node.uid));
  assert.deepEqual(ids, ['b', 'a']);
});

test('syncNodeTransform: обновляет позицию и кватернион', () => {
  const g = new THREE.Group();
  const node = { pos: { x: 10, y: 20, z: 30 }, quat: { x: 0, y: 0, z: 0, w: 1 } };
  assert.equal(syncNodeTransform(g, node), true);
  assert.deepEqual([g.position.x, g.position.y, g.position.z], [10, 20, 30]);
  assert.equal(g.quaternion.w, 1);
  // повторный вызов с тем же значением — изменений нет
  assert.equal(syncNodeTransform(g, node), false);
});

test('syncNodeTransform: не трогает геометрию', () => {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  g.add(m);
  const before = m.geometry;
  syncNodeTransform(g, { pos: { x: 5, y: 0, z: 0 } });
  assert.equal(m.geometry, before);
});

test('rebuildNodeInPlace: объект пересобирается на месте, карта uid обновлена', () => {
  const root = new THREE.Group();
  const a = panelNode(1, 'A');
  const b = panelNode(2, 'B');
  const ga = buildNode(a, root);
  const gb = buildNode(b, root);
  const map = new Map();
  registerSubtree(root, map);
  assert.equal(map.get('1'), ga);
  assert.equal(root.children.length, 2);

  // порядок детей: A, B — после пересборки A он должен остаться первым
  const fresh = rebuildNodeInPlace(a, map);
  assert.ok(fresh, 'объект перестроен');
  assert.notEqual(fresh, ga, 'это новый объект');
  assert.equal(root.children.length, 2, 'дублей в children нет');
  assert.equal(root.children[0], fresh, 'порядок детей сохранён');
  assert.equal(map.get('1'), fresh, 'карта uid обновлена');
  assert.equal(map.get('2'), gb, 'соседний узел не тронут');
});

test('rebuildNodeInPlace: скрытый узел не строится (скрытые не всплывают)', () => {
  const root = new THREE.Group();
  const a = panelNode(1, 'A');
  buildNode(a, root);
  const map = new Map();
  registerSubtree(root, map);
  a.visible = 0;                       // дерево пишет число 0
  const fresh = rebuildNodeInPlace(a, map);
  assert.equal(fresh, null, 'скрытый узел не строит объект');
  assert.equal(root.children.length, 0, 'объект убран из сцены');
  assert.equal(map.has('1'), false, 'uid убран из карты');
});

test('rebuildNodeInPlace: узла нет в сцене — ничего не делаем', () => {
  const root = new THREE.Group();
  const a = panelNode(1, 'A');
  buildNode(a, root);
  const map = new Map();
  registerSubtree(root, map);
  const c = panelNode(3, 'C');
  const fresh = rebuildNodeInPlace(c, map);
  assert.equal(fresh, null, 'несуществующий объект не пересобирается');
  assert.equal(root.children.length, 1, 'сцена не тронута');
});

test('planChangedNodes: растянутые — геометрия, сдвинутые — трансформ', () => {
  const plan = {
    scale: new Map([['10', { steps: [] }]]),
    grow: new Map([['11', { d: 1 }]]),
    shift: new Map([['12', [1, 0, 0]], ['13', [0, 2, 0]]]),
    tree: { nodes: [{ uid: 10 }, { uid: 11 }, { uid: 12 }, { uid: 13 }, { uid: 14 }] },
  };
  const c = planChangedNodes(plan);
  assert.ok(c.geom.has('10') && c.geom.has('11'), 'растянутые/выросшие — геометрия');
  assert.ok(c.moved.has('12') && c.moved.has('13'), 'сдвинутые — трансформ');
  assert.ok(!c.moved.has('14'), 'не тронутые — ни там, ни там');
  assert.ok(!c.geom.has('14'));
});

test('meshOf: находит меш панели внутри группы узла', () => {
  const root = new THREE.Group();
  const a = panelNode(7, 'A');
  const g = buildNode(a, root);
  const m = meshOf(g);
  assert.ok(m && m.isMesh);
});

// --- §L14 unknown-log: пересчёт CSG после сдвига/перестройки операндов ---

import { csgOuterAncestor, refireCsgResults } from '../src/scene-sync.js';

const RECT_ELEMS = [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
  { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
  { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 0, y: 100 } },
  { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } },
];

function extNode(uid, x) {
  return {
    uid, name: 'Ext ' + uid, type: 'extrusion',
    pos: { x: x || 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { thick: 50, matColor: 'b8a89a', contour: { elems: RECT_ELEMS } },
  };
}

function csgOf(uid, children, csgType) {
  return { uid, name: 'CSG ' + uid, type: 'csg', csgType: csgType ?? 0, pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children };
}

test('refireCsgResults: перенос операнда пересобирает CSG-предка на месте', () => {
  const e1 = extNode('e1', 0), e2 = extNode('e2', 50);
  const csg = csgOf('c1', [e1, e2]);
  const { map } = sceneWith(modelWith([csg]));
  const before = map.get('c1');
  e1.pos = { x: 30, y: 0, z: 0 };
  syncNodeTransform(map.get('e1'), e1);
  const fired = refireCsgResults([e1], map);
  assert.equal(fired.length, 1, 'один CSG пересобран');
  assert.notEqual(map.get('c1'), before, 'объект CSG заменён');
  assert.equal(map.get('e1').parent, map.get('c1'), 'операнд в новом CSG-объекте');
});

test('refireCsgResults: два операнда одного CSG — одна пересборка', () => {
  const e1 = extNode('e1', 0), e2 = extNode('e2', 50);
  const csg = csgOf('c1', [e1, e2]);
  const { map } = sceneWith(modelWith([csg]));
  const once = map.get('c1');
  const fired = refireCsgResults([e1, e2], map);
  assert.equal(fired.length, 1, 'дедупликация по CSG-предку');
  assert.notEqual(map.get('c1'), once);
});

test('refireCsgResults: вложенные CSG — пересобирается только внешний', () => {
  const e1 = extNode('e1', 0), e2 = extNode('e2', 50);
  const inner = csgOf('ci', [e1, e2], 0);
  const e3 = extNode('e3', 0);
  const outer = csgOf('co', [inner, e3], 0);
  const { map } = sceneWith(modelWith([outer]));
  const beforeOut = map.get('co');
  e1.pos = { x: 10, y: 0, z: 0 };
  syncNodeTransform(map.get('e1'), e1);
  const fired = refireCsgResults([e1], map);
  assert.equal(fired.length, 1, 'внешний CSG один');
  assert.equal(fired[0].userData.node.uid, 'co', 'это внешний CSG');
  assert.notEqual(map.get('co'), beforeOut, 'внешний пересобран');
  assert.notEqual(map.get('ci'), undefined, 'вложенный пересобран вместе с ним');
});

test('refireCsgResults: узел вне CSG и без объекта — тихий холостой ход', () => {
  const a = panelNode('a');
  const { map } = sceneWith(modelWith([a]));
  assert.equal(csgOuterAncestor(map.get('a')), null, 'панель вне CSG');
  assert.deepEqual(refireCsgResults([a], map), [], 'пересборок нет');
  assert.deepEqual(refireCsgResults([{ uid: 'ghost' }], map), [], 'нет объекта — нет пересборки');
});

test('nodeSignature: большие числовые массивы (importmesh tris) — короткая подпись', () => {
  const a = { uid: '1', type: 'importmesh', body: { tris: new Float32Array(200000).fill(1) } };
  const b = { uid: '1', type: 'importmesh', body: { tris: new Float32Array(200000).fill(2) } };
  const sa = nodeSignature(a);
  assert.ok(sa.length < 500, 'без сериализации всего массива');
  assert.notEqual(nodeSignature(b), sa, 'изменение геометрии видно');
});

test('panel edges painted into panel mesh (no edge-layer objects)', () => {
  const n = panelNode('e1');
  n.panel.butts = [{ elem: 0, cutIndex: -1, mat: 'Кромка', matArt: 'K1', thick: 1, width: 19 }];
  const parent = new THREE.Group();
  const obj = buildNode(n, parent);
  const meshes = [];
  obj.traverse((d) => { if (d.isMesh) meshes.push(d); });
  assert.equal(meshes.length, 1, 'одна геометрия панели, отдельных мешей кромок нет');
  const m = meshes[0];
  assert.equal(m.userData.panelEdges, true);
  assert.ok(Array.isArray(m.material), 'кромки — группы материалов на том же меше');
  assert.ok(m.geometry.groups.length >= 2, 'есть группа торцов');
  assert.equal(m.geometry.userData.edgeElemRanges.filter(Boolean).length, 4, 'все 4 торца классифицированы');
  assert.equal(m.userData.edgeCount, 1, 'назначена 1 кромка');
  assert.equal(m.userData.edgeMissingCount, 3, 'остальные 3 — без кромки');
  assert.equal(n.panel.butts.length, 1, 'данные кромки не изменились');
});
