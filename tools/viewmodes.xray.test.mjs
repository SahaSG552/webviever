// viewmodes.xray.test.mjs — ЕДИНОЕ правило режимов + пересчёт видимости граней
// в рентгене (AGENTS.md §30).
//
// Покрывает:
//   1. единое правило применения режима — одинаковый результат для ВСЕХ типов
//      узлов (панель, профиль, фурнитура, блок, чертёжный узел);
//   2. рентген: перекрытый объект vs проявляющийся;
//   3. пересчёт видимости при изменении состава сцены (скрыли перекрыватель);
//   4. несколько объектов; сам узел не перекрывает себя.
import test from 'node:test';
import assert from 'node:assert';
import {
  VIEW_MODES, MODE_STYLE, styleOf, edgePlan, SEL_EDGE_COLOR,
  NODE_KIND, DRAFT_NODE_TYPES, kindOfNode, kindOfSceneObject,
  modeMaterialProps, applyModePropsTo,
} from '../src/viewmodes.js';
import {
  XRAY_DEFAULTS, normalizeNode, sceneSignature, depthOf, occludes,
  computeVisibleFacets, xrayMaterialState, applyXrayMaterial, applyXrayToNodes,
  collectSceneNodes, cameraOf, xrayStateKey, createXrayController,
  worldBox, projectBox,
} from '../src/xray.js';

// Камера стоит в z = +1000 и смотрит вдоль −Z (как three.js): чем БОЛЬШЕ z,
// тем БЛИЖЕ объект к камере.
const CAM = { position: { x: 0, y: 0, z: 1000 }, direction: { x: 0, y: 0, z: -1 } };
// камера с базисом (нужен для точной окклюзии по AABB)
const CAM_BASIS = {
  position: { x: 0, y: 0, z: 1000 },
  direction: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
};
const box = (id, x0, y0, z0, x1, y1, z1) => ({
  id, visible: true, opaque: true,
  min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 },
});

// ───────────────────────── 1. ЕДИНОЕ ПРАВИЛО РЕЖИМА ─────────────────────────

test('kindOfNode: чертёжные узлы — DRAFT, объёмные — SOLID', () => {
  assert.equal(kindOfNode({ type: 'panel' }), NODE_KIND.SOLID);
  assert.equal(kindOfNode({ type: 'extrusion' }), NODE_KIND.SOLID);
  assert.equal(kindOfNode({ type: 'fastener' }), NODE_KIND.SOLID);
  assert.equal(kindOfNode({ type: 'block' }), NODE_KIND.SOLID);
  assert.equal(kindOfNode({ type: 'limits' }), NODE_KIND.DRAFT);
  assert.equal(kindOfNode({ type: 'line3d' }), NODE_KIND.DRAFT);
  assert.equal(kindOfNode({ type: 'contour3d' }), NODE_KIND.DRAFT);
  assert.equal(kindOfNode({ type: 'auxline' }), NODE_KIND.DRAFT);
  assert.equal(kindOfNode(null), NODE_KIND.SOLID, 'узел без типа считается объёмным');
});

test('все чертёжные типы из build.js покрыты DRAFT_NODE_TYPES', () => {
  for (const t of ['limits', 'size3d', 'line3d', 'contour3d', 'auxline']) {
    assert.ok(DRAFT_NODE_TYPES.includes(t), t + ' — чертёжный тип');
    assert.equal(kindOfNode({ type: t }), NODE_KIND.DRAFT, t);
  }
});

test('kindOfSceneObject: mesh → SOLID, линии → DRAFT, спрайт → TEXT', () => {
  assert.equal(kindOfSceneObject({ isMesh: true }), NODE_KIND.SOLID);
  assert.equal(kindOfSceneObject({ isLine: true }), NODE_KIND.DRAFT);
  assert.equal(kindOfSceneObject({ isLineSegments: true }), NODE_KIND.DRAFT);
  assert.equal(kindOfSceneObject({ isSprite: true }), NODE_KIND.TEXT);
  assert.equal(kindOfSceneObject(null), NODE_KIND.SOLID);
});

test('ЕДИНОЕ правило: в каждом режиме ВСЕ типы узлов дают ОДИНАКОВЫЕ свойства', () => {
  for (const mode of VIEW_MODES) {
    const solid = modeMaterialProps(mode, NODE_KIND.SOLID);
    const draft = modeMaterialProps(mode, NODE_KIND.DRAFT);
    const text = modeMaterialProps(mode, NODE_KIND.TEXT);
    for (const key of ['wireframe', 'transparent', 'opacity', 'depthWrite', 'depthTest', 'edges']) {
      assert.equal(draft[key], solid[key], `${mode}/${key}: DRAFT отличается от SOLID`);
      assert.equal(text[key], solid[key], `${mode}/${key}: TEXT отличается от SOLID`);
    }
  }
});

test('ЕДИНОЕ правило: свойства режима совпадают с MODE_STYLE', () => {
  for (const mode of VIEW_MODES) {
    const p = modeMaterialProps(mode, NODE_KIND.SOLID);
    const st = MODE_STYLE[mode];
    assert.equal(p.wireframe, st.mesh.wireframe, mode);
    assert.equal(p.transparent, st.mesh.transparent, mode);
    assert.equal(p.opacity, st.mesh.opacity, mode);
    assert.equal(p.depthWrite, st.mesh.depthWrite, mode);
    assert.equal(p.edges, st.edges, mode);
  }
});

test('ЕДИНОЕ правило: режим «wire» — каркас для всех типов, «xray» — прозрачно', () => {
  assert.equal(modeMaterialProps('wire', NODE_KIND.SOLID).wireframe, true);
  assert.equal(modeMaterialProps('wire', NODE_KIND.DRAFT).wireframe, true);
  assert.equal(modeMaterialProps('xray', NODE_KIND.SOLID).transparent, true);
  assert.equal(modeMaterialProps('xray', NODE_KIND.DRAFT).transparent, true);
  assert.equal(modeMaterialProps('xray', NODE_KIND.SOLID).opacity, MODE_STYLE.xray.mesh.opacity);
});

test('ЕДИНОЕ правило: только у объёмных узлов есть заливка и рёбра', () => {
  assert.equal(modeMaterialProps('xray', NODE_KIND.SOLID).hasFill, true);
  assert.equal(modeMaterialProps('xray', NODE_KIND.DRAFT).hasFill, false);
  assert.equal(modeMaterialProps('xray', NODE_KIND.SOLID).hasEdges, true);
  assert.equal(modeMaterialProps('xray', NODE_KIND.DRAFT).hasEdges, false);
});

test('ЕДИНОЕ правило: неизвестный режим ⇒ заливка (как styleOf)', () => {
  const p = modeMaterialProps('нет-такого', NODE_KIND.SOLID);
  assert.equal(p.mode, 'shade');
  assert.equal(p.transparent, MODE_STYLE.shade.mesh.transparent);
  assert.equal(p.opacity, MODE_STYLE.shade.mesh.opacity);
});

test('applyModePropsTo переносит единый набор на материал', () => {
  const mat = {};
  applyModePropsTo(mat, modeMaterialProps('xray', NODE_KIND.SOLID));
  assert.equal(mat.wireframe, false);
  assert.equal(mat.transparent, true);
  assert.equal(mat.opacity, 0.35);
  assert.equal(mat.depthWrite, false);
  assert.equal(mat.depthTest, true);
  assert.equal(mat.needsUpdate, true);
});

// ───────────────────── 2. РЕНТГЕН: ОККЛЮЗИЯ И ПЕРЕСЧЁТ ─────────────────────

test('рентген: объект перекрыт другим — считается скрытым', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100 },   // ближе к камере
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100 },    // дальше
  ];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.front.hidden, false, 'ближний объект не перекрыт');
  assert.equal(res.byId.back.hidden, true, 'дальний объект перекрыт');
  assert.deepEqual(res.byId.back.hiddenBy, ['front']);
  assert.deepEqual(res.hidden, ['back']);
});

test('рентген: перекрывающий объект СКРЫТ ⇒ грани проявляются (пересчёт)', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100, visible: true },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100, visible: true },
  ];
  assert.equal(computeVisibleFacets(nodes, CAM).byId.back.hidden, true);

  // пользователь скрывает перекрыватель → пересчёт ⇒ дальний объект ВИДИМ
  const after = nodes.map(n => (n.id === 'front' ? { ...n, visible: false } : n));
  const res2 = computeVisibleFacets(after, CAM);
  assert.equal(res2.byId.back.hidden, false, 'после снятия перекрытия грани проявляются');
  assert.equal(res2.byId.front.visible, false, 'скрытый узел не виден');
  assert.deepEqual(res2.hidden, []);
});

test('рентген: объект ВНЕ кадра (сбоку) не перекрывает', () => {
  const nodes = [
    { id: 'a', center: { x: -500, y: 0, z: 900 }, radius: 50 },
    { id: 'b', center: { x: 500, y: 0, z: 400 }, radius: 50 },
  ];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.b.hidden, false, 'проекции не пересекаются — не перекрыт');
});

test('рентген: узел НЕ перекрывает сам себя', () => {
  const nodes = [{ id: 'solo', center: { x: 0, y: 0, z: 900 }, radius: 100 }];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.solo.hidden, false);
  assert.deepEqual(res.byId.solo.hiddenBy, []);
});

test('рентген: прозрачный (неперекрывающий) объект не перекрывает', () => {
  const nodes = [
    { id: 'ghost', center: { x: 0, y: 0, z: 900 }, radius: 100, opaque: false },
    { id: 'solid', center: { x: 0, y: 0, z: 400 }, radius: 100 },
  ];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.solid.hidden, false, 'прозрачный элемент не перекрывает');
});

test('рентген: несколько объектов — перекрытие по цепочке', () => {
  const nodes = [
    { id: 'a', center: { x: 0, y: 0, z: 900 }, radius: 100 },
    { id: 'b', center: { x: 0, y: 0, z: 600 }, radius: 100 },
    { id: 'c', center: { x: 0, y: 0, z: 300 }, radius: 100 },
  ];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.a.hidden, false);
  assert.equal(res.byId.b.hidden, true);
  assert.equal(res.byId.c.hidden, true);
  assert.deepEqual(res.byId.c.hiddenBy.sort(), ['a', 'b']);

  // скрываем 'a' — 'c' всё ещё перекрыт 'b'
  const after = nodes.map(n => (n.id === 'a' ? { ...n, visible: false } : n));
  const res2 = computeVisibleFacets(after, CAM);
  assert.equal(res2.byId.c.hidden, true);
  assert.deepEqual(res2.byId.c.hiddenBy, ['b']);
});

test('рентген: подпись состава сцены меняется при скрытии объекта', () => {
  const nodes = [
    { id: 'a', center: { x: 0, y: 0, z: 0 }, radius: 10 },
    { id: 'b', center: { x: 0, y: 0, z: 50 }, radius: 10 },
  ];
  const s1 = sceneSignature(nodes);
  const s2 = sceneSignature(nodes.map(n => (n.id === 'a' ? { ...n, visible: false } : n)));
  assert.notEqual(s1, s2, 'подпись изменилась ⇒ пора пересчитывать');
  assert.equal(sceneSignature(nodes.map(n => (n.id === 'a' ? { ...n, visible: false } : n))), 'b');
});

test('рентген: пофацетно — грань перекрыта, если перед ней видимый непрозрачный узел', () => {
  const nodes = [
    { id: 'blocker', center: { x: 0, y: 0, z: 900 }, radius: 100 },
    {
      id: 'panel',
      center: { x: 0, y: 0, z: 400 },
      radius: 100,
      facets: [
        { id: 'near', center: { x: 0, y: 0, z: 500 }, radius: 20 },
        { id: 'far', center: { x: 0, y: 0, z: 300 }, radius: 20 },
      ],
    },
  ];
  const res = computeVisibleFacets(nodes, CAM);
  assert.equal(res.byId.panel.facets.near.hidden, true, 'ближняя грань перекрыта');
  assert.equal(res.byId.panel.facets.far.hidden, true, 'дальняя грань перекрыта');
  assert.deepEqual(res.byId.panel.facets.near.hiddenBy, ['blocker']);
});

test('рентген: normalizeNode принимает габарит min/max', () => {
  const n = normalizeNode({ id: 7, min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 20, z: 30 } });
  assert.equal(n.id, '7');
  assert.deepEqual(n.center, { x: 5, y: 10, z: 15 });
  assert.ok(n.radius > 0);
});

test('рентген: depthOf — ближе к камере = меньше глубина', () => {
  const near = normalizeNode({ id: 'n', center: { x: 0, y: 0, z: 900 }, radius: 1 });
  const far = normalizeNode({ id: 'f', center: { x: 0, y: 0, z: 100 }, radius: 1 });
  assert.ok(depthOf(near, CAM) < depthOf(far, CAM));
});

test('рентген: occludes уважает видимость и непрозрачность', () => {
  const a = normalizeNode({ id: 'a', center: { x: 0, y: 0, z: 400 }, radius: 10 });
  const b = normalizeNode({ id: 'b', center: { x: 0, y: 0, z: 900 }, radius: 10 });
  assert.equal(occludes(b, a, CAM), true);
  assert.equal(occludes({ ...b, visible: false }, a, CAM), false);
  assert.equal(occludes({ ...b, opaque: false }, a, CAM), false);
  assert.equal(occludes(a, a, CAM), false, 'сам себя не перекрывает');
});

// ───────────────── 3. ЕДИНОЕ ПРИМЕНЕНИЕ МАТЕРИАЛА В РЕНТГЕНЕ ─────────────────

test('рентген: одинаковый тип узлов ⇒ одинаковый результат (консистентность)', () => {
  const s1 = xrayMaterialState('xray', { hidden: false });
  const s2 = xrayMaterialState('xray', { hidden: false });
  assert.deepEqual(s1, s2);
  // у выделенного — свой стиль, но тот же для всех типов узлов
  const sel = xrayMaterialState('xray', { hidden: false, selected: true });
  assert.equal(sel.opacity, MODE_STYLE.xray.sel.opacity);
  assert.equal(sel.transparent, true);
});

test('рентген: перекрытый узел рисуется прозрачнее видимого', () => {
  const vis = xrayMaterialState('xray', { hidden: false });
  const hid = xrayMaterialState('xray', { hidden: true });
  assert.ok(hid.opacity < vis.opacity, 'скрытый объект бледнее');
  assert.ok(hid.opacity <= XRAY_DEFAULTS.hiddenOpacity);
  assert.equal(vis.transparent, true);
  assert.equal(hid.transparent, true);
});

test('рентген: applyXrayMaterial переносит состояние на материал', () => {
  const mat = { transparent: false, opacity: 1, depthWrite: true };
  applyXrayMaterial(mat, xrayMaterialState('xray', { hidden: true }));
  assert.equal(mat.transparent, true);
  assert.ok(mat.opacity <= XRAY_DEFAULTS.hiddenOpacity);
  assert.equal(mat.depthWrite, false);
  assert.equal(mat.needsUpdate, true);
});

test('рентген: applyXrayToNodes пересчитывает и применяет по всем узлам', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100 },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100 },
  ];
  const mats = { front: {}, back: {} };
  const res = applyXrayToNodes(nodes, mats, 'xray', { camera: CAM });
  assert.equal(res.byId.back.hidden, true);
  assert.ok(mats.back.opacity < mats.front.opacity, 'перекрытый узел бледнее');
});

test('рентген: applyXrayToNodes пересчитывает после снятия перекрытия', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100, visible: true },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100, visible: true },
  ];
  const mats = { front: {}, back: {} };
  applyXrayToNodes(nodes, mats, 'xray', { camera: CAM });
  const dimmed = mats.back.opacity;

  const after = nodes.map(n => (n.id === 'front' ? { ...n, visible: false } : n));
  applyXrayToNodes(after, mats, 'xray', { camera: CAM });
  assert.ok(mats.back.opacity > dimmed, 'после снятия перекрытия узел стал виднее');
  assert.equal(mats.back.opacity, MODE_STYLE.xray.mesh.opacity);
});

// ───────────────────────── 4. АДАПТЕРЫ three.js ─────────────────────────

test('контроллер: пересчёт происходит только при изменении состава сцены', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100, visible: true },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100, visible: true },
  ];
  const mats = { front: {}, back: {} };
  const xr = createXrayController();
  const r1 = xr.update(nodes, CAM, mats, 'xray');
  assert.equal(r1.byId.back.hidden, true);
  const dimmed = mats.back.opacity;

  // тот же состав ⇒ пересчёта нет (результат тот же, материалы не тронуты)
  mats.back.opacity = 0.999;
  const r2 = xr.update(nodes, CAM, mats, 'xray');
  assert.equal(r2, r1, 'результат переиспользован');
  assert.equal(mats.back.opacity, 0.999, 'материалы не переприменяются без изменения сцены');

  // скрыли перекрыватель ⇒ пересчёт ⇒ грани проявляются
  const after = nodes.map(n => (n.id === 'front' ? { ...n, visible: false } : n));
  const r3 = xr.update(after, CAM, mats, 'xray');
  assert.notEqual(r3, r1, 'пересчёт выполнен');
  assert.equal(r3.byId.back.hidden, false);
  assert.ok(mats.back.opacity > dimmed, 'после снятия перекрытия узел проявился');
});

test('контроллер: сдвиг камеры тоже инициирует пересчёт', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100 },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100 },
  ];
  const xr = createXrayController();
  const r1 = xr.update(nodes, CAM, {}, 'xray');
  const cam2 = { position: { x: 3000, y: 0, z: 1000 }, direction: { x: 0, y: 0, z: -1 } };
  const r2 = xr.update(nodes, cam2, {}, 'xray');
  assert.notEqual(r2, r1, 'камера сдвинулась ⇒ пересчёт');
});

test('контроллер: invalidate сбрасывает кэш', () => {
  const nodes = [{ id: 'a', center: { x: 0, y: 0, z: 900 }, radius: 10 }];
  const xr = createXrayController();
  xr.update(nodes, CAM, {}, 'xray');
  assert.equal(xr.isStale(nodes, CAM), false);
  xr.invalidate();
  assert.equal(xr.isStale(nodes, CAM), true);
});

test('xrayStateKey меняется при скрытии объекта и при сдвиге камеры', () => {
  const nodes = [{ id: 'a', center: { x: 0, y: 0, z: 900 }, radius: 10 }];
  const k1 = xrayStateKey(nodes, CAM);
  const k2 = xrayStateKey(nodes.map(n => ({ ...n, visible: false })), CAM);
  assert.notEqual(k1, k2);
  assert.notEqual(k1, xrayStateKey(nodes, { position: { x: 5, y: 0, z: 1000 }, direction: CAM.direction }));
});
test('applyXrayToNodes принимает и список материалов узла', () => {
  const nodes = [
    { id: 'front', center: { x: 0, y: 0, z: 900 }, radius: 100 },
    { id: 'back', center: { x: 0, y: 0, z: 400 }, radius: 100 },
  ];
  const m1 = {}, m2 = {}, m3 = {};
  const mats = { front: [m1, m2], back: [m3] };
  applyXrayToNodes(nodes, mats, 'xray', { camera: CAM });
  // оба материала узла 'front' (не перекрыт) ⇒ одинаковое состояние
  assert.equal(m1.opacity, m2.opacity);
  // узел 'back' перекрыт ⇒ бледнее видимого
  assert.ok(m3.opacity < m1.opacity, 'перекрытый узел бледнее');
});
test('адаптеры: cameraOf берёт позицию и направление из matrixWorld', () => {
  const cam = {
    position: { x: 10, y: 20, z: 30 },
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
  };
  const c = cameraOf(cam);
  assert.deepEqual(c.position, { x: 10, y: 20, z: 30 });
  assert.deepEqual(c.direction, { x: 0, y: 0, z: -1 }, 'взгляд по умолчанию в −Z');
});

test('адаптеры: collectSceneNodes описывает меши сцены', () => {
  const geo = { boundingSphere: null, computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0, clone() { return { ...this.center }; } }, radius: 10 }; } };
  const mesh = {
    isMesh: true, isLine: false, visible: true, geometry: geo,
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    userData: { node: { uid: 42, type: 'panel' } },
    localToWorld(v) { return v; },
  };
  const root = { traverse(cb) { cb(mesh); } };
  const nodes = collectSceneNodes(root);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].id, '42');
  assert.equal(nodes[0].radius, 10);
  assert.equal(nodes[0].visible, true);
});

test('адаптеры: невидимый узел попадает в список, но помечается visible=false', () => {
  const geo = { boundingSphere: { center: { x: 1, y: 2, z: 3 }, radius: 5 } };
  const mesh = {
    isMesh: true, visible: false, geometry: geo,
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    userData: { node: { uid: 7, type: 'panel' } },
    localToWorld(v) { return v; },
  };
  const nodes = collectSceneNodes({ traverse(cb) { cb(mesh); } });
  assert.equal(nodes[0].visible, false);
  // и не перекрывает
  const res = computeVisibleFacets(
    nodes.concat([{ id: 'x', center: { x: 1, y: 2, z: 3 }, radius: 5 }]),
    CAM,
  );
  assert.equal(res.byId.x.hidden, false);
});

// ───────────────── 3. ТОЧНАЯ ОККЛЮЗИЯ ПО AABB (пункт 8) ─────────────────

test('окклюзия по AABB: объект прямо перед ⇒ перекрывает', () => {
  const a = normalizeNode(box('back', -50, -50, 300, 50, 50, 320));
  const b = normalizeNode(box('front', -50, -50, 600, 50, 50, 620));
  assert.equal(occludes(b, a, CAM_BASIS), true);
  assert.equal(occludes(a, b, CAM_BASIS), false, 'дальний объект не перекрывает ближний');
});

test('окклюзия по AABB: объект СБОКУ (габарит не достаёт) ⇒ НЕ перекрывает', () => {
  // шар габарита перекрывал бы (панель 600 мм, рельс рядом на 400 мм),
  // а габариты — нет ⇒ объект НЕ перекрыт (жалоба пользователя)
  const a = normalizeNode(box('panel', -300, -100, 300, 300, 100, 316));
  const b = normalizeNode(box('rail', 320, -10, 400, 340, 10, 410));
  assert.equal(occludes(b, a, CAM_BASIS), false, 'рельс рядом не перекрывает панель');
});

test('окклюзия по AABB: объект ПОЗАДИ ⇒ не перекрывает', () => {
  const a = normalizeNode(box('front', -50, -50, 600, 50, 50, 620));
  const b = normalizeNode(box('back', -50, -50, 300, 50, 50, 320));
  assert.equal(occludes(b, a, CAM_BASIS), false);
});

test('окклюзия по AABB: перекрытие видно и по габаритам, и по сферам (совпадение)', () => {
  const a = normalizeNode(box('back', -50, -50, 300, 50, 50, 320));
  const b = normalizeNode(box('front', -50, -50, 600, 50, 50, 620));
  assert.equal(occludes(b, a, CAM_BASIS), true);
  // без базиса камеры — fallback на сферы (тот же результат)
  assert.equal(occludes(b, a, CAM), true);
});

test('projectBox: прямоугольник в плоскости взгляда и диапазон глубины', () => {
  const b = normalizeNode(box('p', -100, -50, 200, 100, 50, 400));
  const p = projectBox(b.box, CAM_BASIS);
  assert.equal(p.u0, -100);
  assert.equal(p.u1, 100);
  assert.equal(p.v0, -50);
  assert.equal(p.v1, 50);
  assert.equal(p.d0, 600);    // 1000 − 400 (ближняя грань)
  assert.equal(p.d1, 800);    // 1000 − 200 (дальняя грань)
});

test('worldBox: мировой габарит по матрице объекта', () => {
  const geo = {
    boundingBox: { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } },
    computeBoundingBox() {},
  };
  const obj = {
    geometry: geo,
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1] },
  };
  const b = worldBox(obj);
  assert.deepEqual(b.min, { x: 9, y: 19, z: 29 });
  assert.deepEqual(b.max, { x: 11, y: 21, z: 31 });
});

test('worldBox: без данных о габарите ⇒ null (fallback на сферы)', () => {
  assert.equal(worldBox({ geometry: {} }), null);
});

// ───────────────── 4. ЛИНИИ НЕ ПЕРЕКРЫВАЮТ ОБЪЁМНЫЕ УЗЛЫ ─────────────────

test('габаритная рамка (линия) не считается перекрывателем объёмной панели', () => {
  const geo = {
    boundingSphere: { center: { x: 0, y: 0, z: 0 }, radius: 10 },
    boundingBox: { min: { x: -5, y: -5, z: -5 }, max: { x: 5, y: 5, z: 5 } },
    computeBoundingBox() {},
  };
  const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const panel = {
    isMesh: true, visible: true, geometry: geo, matrixWorld: { elements: M },
    userData: { node: { uid: 1, type: 'panel' } }, localToWorld(v) { return v; },
  };
  // ЛИНИЯ (габаритная рамка) вокруг панели
  const line = {
    isLine: true, visible: true, geometry: geo, matrixWorld: { elements: M },
    userData: { node: { uid: 2, type: 'limits' } }, localToWorld(v) { return v; },
  };
  const nodes = collectSceneNodes({ traverse(cb) { cb(panel); cb(line); } });
  const byId = {};
  for (const n of nodes) byId[n.id] = n;
  assert.equal(byId['2'].opaque, false, 'линия непрозрачна для окклюзии = false');
  assert.equal(byId['1'].opaque, true);
  // линия не может перекрыть панель
  const cam = cameraOf({
    position: { x: 0, y: 0, z: 100 },
    matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -100, 1] },
  });
  assert.equal(occludes(byId['2'], byId['1'], cam), false);
});

test('габаритная рамка не входит в подпись состава сцены как непрозрачная', () => {
  const geo = {
    boundingSphere: { center: { x: 0, y: 0, z: 0 }, radius: 10 },
    computeBoundingSphere() {},
  };
  const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const line = {
    isLine: true, visible: true, geometry: geo, matrixWorld: { elements: M },
    userData: { node: { uid: 2, type: 'limits' } }, localToWorld(v) { return v; },
  };
  const nodes = collectSceneNodes({ traverse(cb) { cb(line); } });
  assert.equal(nodes[0].opaque, false);
});
