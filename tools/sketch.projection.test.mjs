// tools/sketch.projection.test.mjs — подпроект C: геометрия камеры режима
// поворота проекции (кадром 2D-редактора владеет камера 3D).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  partBasis, cameraHalf, faceCamera, flipCamera, alignCameraToArea,
  fitCameraToBox, zoomCameraAt, cameraState,
} from '../src/part-drawing-mode.js';

const near = (a, b, eps = 1e-6) => {
  assert.ok(Math.abs(a.x - b.x) < eps, `x: ${a.x} ≈ ${b.x}`);
  assert.ok(Math.abs(a.y - b.y) < eps, `y: ${a.y} ≈ ${b.y}`);
  assert.ok(Math.abs(a.z - b.z) < eps, `z: ${a.z} ≈ ${b.z}`);
};
const nearNum = (a, b, eps = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) < eps, `${msg || ''} ${a} ≈ ${b}`);

function panel(over = {}) {
  return {
    uid: 1, type: 'panel',
    pos: { x: 10, y: 20, z: 30 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    panel: {
      thickness: 16,
      contour: {
        elems: [
          { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
          { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 400 } },
          { t: 'line', p1: { x: 600, y: 400 }, p2: { x: 0, y: 400 } },
          { t: 'line', p1: { x: 0, y: 400 }, p2: { x: 0, y: 0 } },
        ],
      },
    },
    gsize: { x: 600, y: 400, z: 16 },
    ...over,
  };
}

/** Ортокамера + настоящие OrbitControls (без DOM) — как в приложении. */
function rig({ half = 500, aspect = 1.6, pos = new THREE.Vector3(0, 0, 1000),
  target = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0) } = {}) {
  const camera = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, 1, 400000);
  camera.position.copy(pos);
  camera.up.copy(up);
  const controls = new OrbitControls(camera, null);
  controls.target.copy(target);
  controls.update();
  camera.updateMatrixWorld(true);
  return { camera, controls, half, aspect };
}

/** Экранные координаты точки мира (px холста). */
function project(camera, world, cw, ch) {
  const v = world.clone().project(camera);
  return { x: (v.x + 1) / 2 * cw, y: (1 - v.y) / 2 * ch };
}

/** Обратная проекция: px холста → точка на плоскости. */
function unproject(camera, px, py, cw, ch, plane) {
  const nx = (px / Math.max(1, cw)) * 2 - 1;
  const ny = -((py / Math.max(1, ch)) * 2 - 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, hit)) return null;
  return hit;
}

/** Установить полуразмер кадра (как это делает мост view3d в main.js). */
function setHalf(camera, half, aspect) {
  camera.zoom = 1;
  camera.top = half; camera.bottom = -half;
  camera.left = -half * aspect; camera.right = half * aspect;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

test('cameraHalf: эффективный полуразмер кадра (three.js делит фрустум на zoom)', () => {
  const { camera } = rig({ half: 500 });
  nearNum(cameraHalf(camera), 500, 1e-9);
  camera.zoom = 2;
  nearNum(cameraHalf(camera), 250, 1e-9, 'zoom=2 → фрустум вдвое мельче');
});

test('faceCamera: камера встаёт на нормаль грани, крен текущий', () => {
  const basis = partBasis(panel());
  const up0 = new THREE.Vector3(0.3, 0.9, 0.1).normalize();
  const { camera, controls } = rig({ up: up0 });
  const target = new THREE.Vector3(310, 220, 30);
  const v = faceCamera(basis, camera, controls, { face: 'top', target, distance: 800 });
  assert.equal(v.side, 1);
  const dir = v.position.clone().sub(v.target).normalize();
  nearNum(dir.dot(basis.n), 1, 1e-9, 'камера смотрит по нормали грани');
  near(v.up, up0, 1e-9, 'крен камеры не тронут');
  near(v.target, target);
  nearNum(v.position.distanceTo(v.target), 800, 1e-9);
});

test('faceCamera: обратная грань — камера с другой стороны, up тот же', () => {
  const basis = partBasis(panel());
  const up0 = new THREE.Vector3(0, 1, 0);
  const { camera, controls } = rig({ up: up0 });
  const v = faceCamera(basis, camera, controls, { face: 'bottom', target: new THREE.Vector3(), distance: 500 });
  assert.equal(v.side, -1);
  const dir = v.position.clone().sub(v.target).normalize();
  nearNum(dir.dot(basis.n), -1, 1e-9);
  near(v.up, up0, 1e-9);
});

test('faceCamera: цель — в плоскости детали', () => {
  const basis = partBasis(panel());
  const { camera, controls } = rig();
  const target = new THREE.Vector3(310, 220, 30);   // в плоскости панели (z = 30)
  const v = faceCamera(basis, camera, controls, { face: 'top', target, distance: 800 });
  nearNum(v.position.clone().sub(v.target).dot(basis.n), 800, 1e-9);
  nearNum(target.clone().sub(basis.origin).dot(basis.n), 0, 1e-9);
});

test('flipCamera: разворот на противоположную сторону — up тот же, цель на месте', () => {
  const basis = partBasis(panel());
  const up0 = new THREE.Vector3(0, 1, 0);
  const { camera, controls } = rig({ up: up0 });
  const v = faceCamera(basis, camera, controls, { face: 'top', target: new THREE.Vector3(), distance: 700 });
  camera.position.copy(v.position);
  camera.up.copy(v.up);
  camera.lookAt(v.target);
  camera.updateMatrixWorld(true);
  const target0 = controls.target.clone();
  const f = flipCamera(camera, controls);
  assert.ok(f, 'разворот вернул вид');
  const dir = f.position.clone().sub(f.target).normalize();
  nearNum(dir.dot(basis.n), -1, 1e-9, 'взгляд стал противоположным');
  near(f.up, up0, 1e-9, 'up сохранился — вид разворачивается, а не переворачивается');
  near(f.target, target0, 1e-9, 'цель на месте');
  nearNum(f.position.distanceTo(f.target), 700, 1e-9, 'расстояние сохранилось');
});

test('alignCameraToArea: фокус встаёт в центр зоны чертежа', () => {
  const { camera, controls } = rig({ half: 500, aspect: 1.6 });
  const cw = 1600, ch = 1000;
  const area = { x: 0, y: 0, w: 1200, h: 900 };
  // уводим камеру: фокус (ось взгляда) уже не в центре холста
  camera.position.set(400, 250, 1000);
  camera.lookAt(controls.target);
  camera.updateMatrixWorld(true);
  const focus = controls.target.clone();
  alignCameraToArea(camera, controls, area, cw, ch, focus);
  const p = project(camera, focus, cw, ch);
  nearNum(p.x, area.x + area.w / 2, 1e-6, 'центр зоны по X');
  nearNum(p.y, area.y + area.h / 2, 1e-6, 'центр зоны по Y');
  // операция идемпотентна: повторный вызов не уводит кадр
  const before = project(camera, focus, cw, ch);
  alignCameraToArea(camera, controls, area, cw, ch, focus);
  const after = project(camera, focus, cw, ch);
  nearNum(after.x, before.x, 1e-9);
  nearNum(after.y, before.y, 1e-9);
});

test('alignCameraToArea: фокус — фиксированная точка мира, она встаёт в центр зоны', () => {
  // alignCameraToArea — панорама: камера и цель едут вместе. Фокусом может быть
  // только фиксированная точка мира, иначе она уедет вместе с камерой.
  // Мост view3d.fit поэтому передаёт фокусом середину вписанного габарита.
  const { camera, controls } = rig({ half: 500, aspect: 1.6 });
  const cw = 1600, ch = 1000;
  const area = { x: 0, y: 0, w: 1200, h: 900 };
  const b = new THREE.Box3(
    new THREE.Vector3(-100, -60, 0),
    new THREE.Vector3(100, 60, 0)
  );
  const corners = [];
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y]) corners.push(new THREE.Vector3(x, y, 0));
  const r = fitCameraToBox(camera, controls, corners, area, cw, ch, 1.1);
  assert.ok(r, 'вписывание вернуло результат');
  setHalf(camera, r.half, 1.6);
  // фокус — середина вписанного габарита (r.target), а не цель взгляда
  alignCameraToArea(camera, controls, area, cw, ch, r.target);
  const p = project(camera, r.target, cw, ch);
  nearNum(p.x, area.x + area.w / 2, 1e-6, 'середина габарита по X в центре зоны');
  nearNum(p.y, area.y + area.h / 2, 1e-6, 'середина габарита по Y в центре зоны');
  // а цель взгляда осталась на оси взгляда (центр холста) — камера смотрит на неё
  const t = project(camera, controls.target, cw, ch);
  nearNum(t.x, cw / 2, 1e-6, 'цель взгляда — на оси камеры');
  nearNum(t.y, ch / 2, 1e-6, 'цель взгляда — на оси камеры');
});

test('alignCameraToArea: камера и цель едут вместе (направление взгляда не меняется)', () => {
  const { camera, controls } = rig();
  const dir0 = camera.position.clone().sub(controls.target).normalize();
  alignCameraToArea(camera, controls, { x: 0, y: 0, w: 800, h: 600 }, 1600, 1000, controls.target.clone());
  const dir1 = camera.position.clone().sub(controls.target).normalize();
  near(dir1, dir0, 1e-9);
});

test('fitCameraToBox: габарит вписан в зону, цель — центр габарита', () => {
  const { camera, controls } = rig({ half: 500, aspect: 1.6 });
  const cw = 1600, ch = 1000;
  const area = { x: 0, y: 0, w: 1200, h: 800 };
  const b = new THREE.Box3(
    new THREE.Vector3(-300, -200, -8),
    new THREE.Vector3(300, 200, 8)
  );
  const corners = [];
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) corners.push(new THREE.Vector3(x, y, z));
  const r = fitCameraToBox(camera, controls, corners, area, cw, ch, 1.1);
  assert.ok(r, 'вписывание вернуло результат');
  near(r.target, new THREE.Vector3(0, 0, 0), 1e-9, 'цель — середина габарита');
  assert.ok(r.half > 0);
  // после установки кадра все углы внутри фрустума
  setHalf(camera, r.half, 1.6);
  for (const c of corners) {
    const l = camera.worldToLocal(c.clone());
    assert.ok(Math.abs(l.x) <= r.half * 1.6 + 1e-6, `угол по X: ${l.x}`);
    assert.ok(Math.abs(l.y) <= r.half + 1e-6, `угол по Y: ${l.y}`);
  }
  // и при этом он НЕ пустой: габарит заметно меньше кадра
  assert.ok(r.half < 500, 'масштаб подобран по габариту, а не по старой камере');
});

test('zoomCameraAt: точка под курсором остаётся на месте', () => {
  const { camera, controls, half, aspect } = rig({ half: 500, aspect: 1.6 });
  const cw = 1600, ch = 1000;
  const px = 1250, py = 300;
  // мировая точка под курсором (в плоскости, перпендикулярной взгляду)
  const k = 2 * half / ch;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const world = controls.target.clone()
    .addScaledVector(right, (px - cw / 2) * k)
    .addScaledVector(up, -(py - ch / 2) * k);
  const before = project(camera, world, cw, ch);
  nearNum(before.x, px, 1e-6);
  nearNum(before.y, py, 1e-6);
  const r = zoomCameraAt(camera, controls, px, py, 0.5, cw, ch);
  assert.ok(r, 'зум вернул результат');
  setHalf(camera, r.half, aspect);
  const after = project(camera, world, cw, ch);
  nearNum(after.x, px, 1e-6, 'X под курсором не сдвинулся');
  nearNum(after.y, py, 1e-6, 'Y под курсором не сдвинулся');
  nearNum(r.half, half * 0.5, 1e-6, 'масштаб уменьшился вдвое');
});

test('zoomCameraAt: зум к центру кадр не двигает', () => {
  const { camera, controls } = rig();
  const target0 = controls.target.clone();
  zoomCameraAt(camera, controls, 800, 500, 0.5, 1600, 1000);
  near(controls.target, target0, 1e-9);
});

test('cameraState: cx/cy — панельные координаты цели, zoom — к «вписанному»', () => {
  const { camera, controls } = rig({ half: 500 });
  const toPanel = v => ({ x: v.x / 10, y: v.y / 10 });   // условный перевод в мм панели
  controls.target.set(120, 40, 0);
  const s = cameraState(camera, controls, toPanel, { halfW: 800, halfH: 500 });
  nearNum(s.cx, 12, 1e-9);
  nearNum(s.cy, 4, 1e-9);
  nearNum(s.zoom, 1, 1e-9);
  nearNum(s.base.halfH, 500, 1e-9);
  // масштаб вдвое мельче вписанного → zoom = 0.5
  setHalf(camera, 250, 1.6);
  const s2 = cameraState(camera, controls, toPanel, { halfW: 800, halfH: 500 });
  nearNum(s2.zoom, 0.5, 1e-9);
});

test('проекция часть → экран и экран → часть: round-trip', () => {
  const { camera, controls } = rig({ half: 500, aspect: 1.6 });
  const cw = 1600, ch = 1000;
  camera.position.set(200, 100, 900);
  camera.lookAt(controls.target);
  camera.updateMatrixWorld(true);
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const p = new THREE.Vector3(120, -60, 0);
  const s = project(camera, p, cw, ch);
  const back = unproject(camera, s.x, s.y, cw, ch, plane);
  assert.ok(back, 'обратная проекция попала в плоскость');
  near(back, p, 1e-6);
});
