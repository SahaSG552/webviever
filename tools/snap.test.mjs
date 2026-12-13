// tools/snap.test.mjs — привязки и smart track (§render3d-plan R5).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  collectSnapPoints, worldToScreen, nearestSnap, trackCursor,
  orthoLockScreen, snapAxisPoint, snapGridVec,
} from '../src/snap.js';

function sceneWithPanels() {
  const g = new THREE.Group();
  const mk = (uid, x, y, w, h) => {
    const geo = new THREE.BoxGeometry(w, h, 16);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
    m.position.set(x, y, 0);
    const hw = w / 2, hh = h / 2;
    // real model shape: contour = {ccw, elems} of line elements (adapter/parse)
    m.userData.node = { uid, type: 'panel', panel: { thickness: 16, contour: { ccw: true, elems: [
      { t: 'line', p1: { x: -hw, y: -hh }, p2: { x: hw, y: -hh } },
      { t: 'line', p1: { x: hw, y: -hh }, p2: { x: hw, y: hh } },
      { t: 'line', p1: { x: hw, y: hh }, p2: { x: -hw, y: hh } },
      { t: 'line', p1: { x: -hw, y: hh }, p2: { x: -hw, y: -hh } },
    ] } } };
    g.add(m);
    return m;
  };
  mk('1', 0, 0, 100, 200);
  mk('2', 300, 0, 100, 200);
  g.updateMatrixWorld(true);
  return g;
}

function cam() {
  const c = new THREE.PerspectiveCamera(45, 1.4, 1, 100000);
  c.position.set(0, 0, 2000);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  return c;
}
const W = 1400, H = 900;
function pxToWorld(px, py, depth, c) {
  return new THREE.Vector3((px / W) * 2 - 1, -(py / H) * 2 + 1, depth).unproject(c);
}

test('collectSnapPoints: вершины контуров панелей в мировых координатах', () => {
  const g = sceneWithPanels();
  const pts = collectSnapPoints(g, THREE);
  assert.ok(pts.length >= 16, 'по 8 вершин (2 z) на панель');
  // вершина угла первой панели: локальная (50,100) → мир (50,100,16)
  const has = pts.some(s => Math.abs(s.p[0] - 50) < 1e-6 && Math.abs(s.p[1] - 100) < 1e-6 && s.kind === 'vertex');
  assert.ok(has, 'угол контура найден в мире');
  assert.ok(pts.every(s => s.uid), 'у всех точек есть uid');
});

test('worldToScreen: центр экрана для точки на оптической оси', () => {
  const s = worldToScreen([0, 0, 0], cam(), W, H, THREE);
  assert.ok(Math.abs(s.x - W / 2) < 1, 'x по центру');
  assert.ok(Math.abs(s.y - H / 2) < 1, 'y по центру');
});

test('nearestSnap: магнит внутри порога, мимо порога — null', () => {
  const g = sceneWithPanels();
  const pts = collectSnapPoints(g, THREE);
  const c = cam();
  // точка (50,100,16) проецируется в экран; берём курсор рядом с ней
  const sp = worldToScreen([50, 100, 16], c, W, H, THREE);
  const near = pxToWorld(sp.x + 5, sp.y - 3, sp.z, c);
  const hit = nearestSnap([near.x, near.y, near.z], pts, c, W, H, 12, THREE);
  assert.ok(hit, 'внутри 12px — снап есть');
  assert.equal(hit.pt.kind, 'vertex');
  const far = pxToWorld(sp.x + 60, sp.y - 60, sp.z, c);
  assert.equal(nearestSnap([far.x, far.y, far.z], pts, c, W, H, 12, THREE), null, 'далеко — нет снапа');
});

test('trackCursor: вертикальное выравнивание на экране тянет точку по плоскости', () => {
  const g = sceneWithPanels();
  const pts = collectSnapPoints(g, THREE);
  const c = cam();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z=0
  // курсор на экранной вертикали точки (50,100): x экрана тот же, y другой
  const sp = worldToScreen([50, 100, 16], c, W, H, THREE);
  const cur = pxToWorld(sp.x + 0.5, sp.y - 120, sp.z, c);
  const r = trackCursor([cur.x, cur.y, cur.z], pts, c, W, H, 8, plane, THREE);
  assert.ok(r.guides.length >= 1, 'направляющая найдена');
  assert.ok(r.point, 'курсор притянут');
  const spc = worldToScreen(r.point, c, W, H, THREE);
  assert.ok(Math.abs(spc.x - sp.x) < 2, 'экранная X совпала с точкой трека');
});

test('orthoLockScreen: доминирующая ось экрана сохраняется, вторая — от старта', () => {
  const c = cam();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const locked = orthoLockScreen([0, 0, 0], [200, 40, 0], plane, c, W, H, THREE);
  const s = worldToScreen(locked, c, W, H, THREE);
  const s0 = worldToScreen([0, 0, 0], c, W, H, THREE);
  assert.ok(Math.abs(s.y - s0.y) < 2, 'по вертикали экрана — на старте (доминирует X)');
});

test('snapAxisPoint: t в сторону драга, чужие uid не исключаются', () => {
  const g = sceneWithPanels();
  const pts = collectSnapPoints(g, THREE);
  const c = cam();
  // движемся из (0,0,0) вдоль X; точка (50,100,16) проецируется на ось t=50
  const r = snapAxisPoint([0, 0, 0], [1, 0, 0], 80, pts, c, W, H, 20, THREE, '2');
  assert.ok(r && Math.abs(r.t - 50) < 30, 'магнит к проекции точки (50,100,16)');
  const none = snapAxisPoint([0, 0, 0], [1, 0, 0], 80, pts, c, W, H, 20, THREE, '1');
  // точки панели '1' исключены; точки панели '2' далеко — магнит может быть null
  assert.ok(none === null || Math.abs(none.t - 300) < 50, 'исключение своего uid работает');
});

test('collectSnapPoints: середины сторон контура и рёбер габарита', () => {
  const pts = collectSnapPoints(sceneWithPanels(), THREE);
  // середина нижней стороны панели 1: локальная (0,-100) → мир (0,-100,0/16)
  const mid = pts.find(s => s.kind === 'midpoint' && Math.abs(s.p[0]) < 1e-6 && Math.abs(s.p[1] + 100) < 1e-6 && Math.abs(s.p[2]) < 1e-6);
  assert.ok(mid, 'середина стороны контура в точках снапа');
  // тело без контура: углы + середины рёбер + центры граней/габарита
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(100, 200, 16), new THREE.MeshStandardMaterial());
  m.userData.node = { uid: '9', type: 'block' };
  g.add(m); g.updateMatrixWorld(true);
  const bp = collectSnapPoints(g, THREE);
  assert.equal(bp.filter(s => s.kind === 'corner').length, 8);
  assert.equal(bp.filter(s => s.kind === 'midpoint').length, 12);
  assert.ok(bp.some(s => s.kind === 'center' && Math.abs(s.p[2] - 8) < 1e-6), 'центр грани z=16 есть');
});

test('snapGridVec', () => {
  assert.deepEqual(snapGridVec([10.4, 31.6, -15.2], 8), [8, 32, -16]);
  assert.deepEqual(snapGridVec([1, 2, 3], 0), [1, 2, 3]);
});
