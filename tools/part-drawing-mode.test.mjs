// tools/part-drawing-mode.test.mjs — режим чертежа (проекция на плоскость детали)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  partBasis, localBounds, drawingView, captureCamera, applyCamera, restoreCamera, partVisibleFace,
} from '../src/part-drawing-mode.js';

const near = (a, b, eps = 1e-6) => {
  assert.ok(Math.abs(a.x - b.x) < eps, `x: ${a.x} ≈ ${b.x}`);
  assert.ok(Math.abs(a.y - b.y) < eps, `y: ${a.y} ≈ ${b.y}`);
  assert.ok(Math.abs(a.z - b.z) < eps, `z: ${a.z} ≈ ${b.z}`);
};

function panel(over = {}) {
  return {
    uid: 1, type: 'panel',
    pos: { x: 10, y: 20, z: 30 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    panel: {
      thickness: 16,
      contour: {
        elems: [
          { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
          { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 50 } },
          { t: 'line', p1: { x: 100, y: 50 }, p2: { x: 0, y: 50 } },
          { t: 'line', p1: { x: 0, y: 50 }, p2: { x: 0, y: 0 } },
        ],
      },
    },
    gsize: { x: 100, y: 50, z: 16 },
    ...over,
  };
}

test('базис детали: локальные оси в мире', () => {
  const b = partBasis(panel());
  near(b.origin, new THREE.Vector3(10, 20, 30));
  near(b.u, new THREE.Vector3(1, 0, 0));
  near(b.v, new THREE.Vector3(0, 1, 0));
  near(b.n, new THREE.Vector3(0, 0, 1));
});

test('базис детали: поворот узла поворачивает и нормаль', () => {
  const s = Math.SQRT1_2;
  const b = partBasis(panel({ quat: { x: 0, y: 0, z: s, w: s } }));  // 90° вокруг Z
  near(b.u, new THREE.Vector3(0, 1, 0));
  near(b.v, new THREE.Vector3(-1, 0, 0));
  near(b.n, new THREE.Vector3(0, 0, 1));
});

test('габарит контура в локальных координатах', () => {
  const b = localBounds(panel());
  assert.equal(b.minX, 0);
  assert.equal(b.minY, 0);
  assert.equal(b.maxX, 100);
  assert.equal(b.maxY, 50);
  assert.equal(b.sizeX, 100);
  assert.equal(b.sizeY, 50);
});

test('вид чертежа: камера спереди — чертёж не зеркальный', () => {
  const node = panel();
  const basis = partBasis(node);
  const bounds = localBounds(node);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 1000);
  camera.up.set(0, 1, 0);
  const controls = { target: new THREE.Vector3(0, 0, 0) };
  const v = drawingView(basis, bounds, camera, controls);
  assert.equal(v.face, 1);
  near(v.out, new THREE.Vector3(0, 0, 1));
  near(v.right, new THREE.Vector3(1, 0, 0));
  near(v.up, new THREE.Vector3(0, 1, 0));
  // цель — центр детали (локальный центр контура в мире)
  near(v.target, new THREE.Vector3(10 + 50, 20 + 25, 30));
  // камера — по нормали на расстоянии
  const d = v.position.clone().sub(v.target);
  near(d.clone().normalize(), new THREE.Vector3(0, 0, 1));
  assert.ok(Math.abs(d.length() - 100 * 2.4) < 1e-6);
});

test('вид чертежа: камера сзади — чертёж остаётся не зеркальным', () => {
  const node = panel();
  const basis = partBasis(node);
  const bounds = localBounds(node);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, -1000);
  camera.up.set(0, 1, 0);
  const controls = { target: new THREE.Vector3(0, 0, 0) };
  const v = drawingView(basis, bounds, camera, controls);
  assert.equal(v.face, -1);
  near(v.out, new THREE.Vector3(0, 0, -1));
  near(v.right, new THREE.Vector3(-1, 0, 0));   // X зеркалится, чтобы рисунок совпадал
  near(v.up, new THREE.Vector3(0, 1, 0));
});

test('крен камеры сохраняется с точностью до 90°', () => {
  const node = panel();
  const basis = partBasis(node);
  const bounds = localBounds(node);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 1000);
  camera.up.set(1, 0, 0);            // повернули вид на 90°
  const controls = { target: new THREE.Vector3(0, 0, 0) };
  const v = drawingView(basis, bounds, camera, controls);
  assert.equal(v.quarters, -1);
  near(v.up, new THREE.Vector3(1, 0, 0));
  near(v.right, new THREE.Vector3(0, -1, 0));
});

test('снимок камеры и возврат вида', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(3, 4, 5);
  camera.up.set(0, 1, 0);
  const controls = { target: new THREE.Vector3(1, 1, 1), update() {} };
  const snap = captureCamera(camera, controls);
  camera.position.set(0, 0, 0);
  controls.target.set(0, 0, 0);
  restoreCamera(camera, controls, snap);
  near(camera.position, new THREE.Vector3(3, 4, 5));
  near(controls.target, new THREE.Vector3(1, 1, 1));
});

test('применение вида к камере', () => {
  const node = panel();
  const basis = partBasis(node);
  const bounds = localBounds(node);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 1000);
  camera.up.set(0, 1, 0);
  const controls = { target: new THREE.Vector3(), update() {} };
  const v = drawingView(basis, bounds, camera, controls);
  applyCamera(camera, controls, v);
  near(camera.position, v.position);
  near(controls.target, v.target);
  near(camera.up, v.up);
});

test('видимая грань детали по камере: top / bottom', () => {
  const node = panel();
  const camera = new THREE.PerspectiveCamera();
  const controls = { target: new THREE.Vector3(0, 0, 0) };
  camera.position.set(0, 0, 1000);
  assert.equal(partVisibleFace(node, null, camera, controls), 'top', 'камера со стороны +Z — лицевая грань');
  camera.position.set(0, 0, -1000);
  assert.equal(partVisibleFace(node, null, camera, controls), 'bottom', 'камера с обратной стороны');
  // без камеры — по нормали детали
  assert.equal(partVisibleFace(node), 'top');
});
