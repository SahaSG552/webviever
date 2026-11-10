// src/part-drawing-mode.js — РЕЖИМ ЧЕРТЕЖА: проекция сцены на плоскость детали.
//
// Что делает (по образцу Базиса и редактора PartEdit):
//   • по панели в структуре камера встаёт на НОРМАЛЬ детали — чертёж смотрит
//     на плоскость панели, а не «вбок»;
//   • сторона выбирается по текущему положению камеры: если деталь была видна
//     спереди (со стороны её +Z), чертёж тоже будет спереди — иначе рисунок
//     вышел бы зеркальным;
//   • экранные оси совпадают с локальными осями детали (X — вправо, Y — вверх),
//     а КРЕН камеры сохраняется с точностью до 90° (твой поворот вида);
//   • при выходе вид возвращается ровно тем, каким был.
//
// Модуль чистый: математика без DOM, поэтому тестируется в node.

import * as THREE from 'three';
import { worldFrame } from './treeops.js';

const EPS = 1e-6;

/**
 * Базис детали в мировых координатах.
 * @param {object} node узел модели (панель)
 * @param {object} root корень модели (для цепочки мировых рамок)
 * @returns {{origin:THREE.Vector3,u:THREE.Vector3,v:THREE.Vector3,n:THREE.Vector3}}
 */
export function partBasis(node, root = null) {
  const f = worldFrame(node, root);
  const q = new THREE.Quaternion(f.quat[0], f.quat[1], f.quat[2], f.quat[3]);
  const u = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const v = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
  return { origin: new THREE.Vector3(f.pos[0], f.pos[1], f.pos[2]), u, v, n, quat: q };
}

/**
 * Габарит контура детали в локальных координатах (плоскость панели — XY).
 * Центр считаем по концам элементов (надёжно для арок и окружностей),
 * размер — по габариту узла (gsize), если он есть.
 *
 * @returns {{minX,minY,maxX,maxY,sizeX,sizeY}}
 */
export function localBounds(node) {
  const elems = (node && node.panel && node.panel.contour && node.panel.contour.elems) || [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const e of elems) {
    if (!e) continue;
    if (e.t === 'circle') {
      if (e.c) add(e.c.x, e.c.y);
      continue;
    }
    if (e.p1) add(e.p1.x, e.p1.y);
    if (e.p2) add(e.p2.x, e.p2.y);
    if (e.t === 'arc' && e.c) add(e.c.x, e.c.y);
  }
  if (!Number.isFinite(minX)) {
    const g = node && node.gsize;
    minX = 0; minY = 0; maxX = (g && g.x) || 0; maxY = (g && g.y) || 0;
  }
  const g = node && node.gsize;
  const sizeX = Math.max(maxX - minX, (g && g.x) || 0);
  const sizeY = Math.max(maxY - minY, (g && g.y) || 0);
  return { minX, minY, maxX, maxY, sizeX, sizeY };
}

/**
 * Видимая грань детали по положению камеры.
 *
 * Имена — как в 2D-редакторе (`src/sketch/frames.js → faceOfNormal`), но в
 * ЛОКАЛЬНОЙ системе детали: 'top' — грань со стороны локального +Z (лицевая,
 * «пласть A»), 'bottom' — с обратной стороны.
 *
 * Нужен 2D-редактору, чтобы выбрать сторону скетча так же, как её видит
 * пользователь в 3Д.
 *
 * @param {object} node узел-панель
 * @param {object} root корень модели
 * @param {THREE.Camera} camera камера
 * @param {object} controls OrbitControls (цель взгляда)
 * @returns {'top'|'bottom'}
 */
export function partVisibleFace(node, root = null, camera = null, controls = null) {
  const basis = partBasis(node, root);
  let dir;
  if (camera && controls) {
    dir = new THREE.Vector3().subVectors(camera.position, controls.target);
    if (dir.lengthSq() < EPS) dir = basis.n.clone();
    dir.normalize();
  } else {
    dir = basis.n.clone();
  }
  return dir.dot(basis.n) >= 0 ? 'top' : 'bottom';
}

/**
 * Вид «чертежа» для детали: камера на нормали панели, крен — кратен 90°.
 *
 * @param {object} basis результат partBasis
 * @param {object} bounds результат localBounds
 * @param {THREE.Camera} camera текущая камера (даёт направление и крен)
 * @param {object} controls OrbitControls (даёт цель взгляда)
 * @param {object} opts { distance, orthoHalf }
 */
export function drawingView(basis, bounds, camera, controls, opts = {}) {
  const n = basis.n.clone().normalize();
  const camDir = new THREE.Vector3().subVectors(camera.position, controls.target);
  if (camDir.lengthSq() < EPS) camDir.copy(n);
  camDir.normalize();
  // сторона: +1 — камера со стороны локального +Z детали (лицевая грань)
  const side = camDir.dot(n) >= 0 ? 1 : -1;
  const out = n.clone().multiplyScalar(side);      // от детали к камере
  const right = basis.u.clone().multiplyScalar(side);
  const up = basis.v.clone();
  // крен камеры сохраняем, округляя до четвертей оборота
  let quarters = 0;
  const curUp = camera.up.clone().projectOnPlane(out);
  if (curUp.lengthSq() > EPS) {
    curUp.normalize();
    const angle = Math.atan2(new THREE.Vector3().crossVectors(up, curUp).dot(out), up.dot(curUp));
    quarters = Math.round(angle / (Math.PI / 2));
    right.applyAxisAngle(out, quarters * Math.PI / 2);
    up.applyAxisAngle(out, quarters * Math.PI / 2);
  }
  // центр детали в мире
  const target = basis.origin.clone()
    .addScaledVector(basis.u, (bounds.minX + bounds.maxX) / 2)
    .addScaledVector(basis.v, (bounds.minY + bounds.maxY) / 2);
  const size = Math.max(bounds.sizeX, bounds.sizeY, 1);
  const distance = opts.distance || size * 2.4;
  const position = target.clone().addScaledVector(out, distance);
  const zoom = opts.orthoHalf ? (2 * opts.orthoHalf) / (size * 1.5) : null;
  return { position, target, up, right, out, face: side, quarters, size, zoom };
}

/** Снимок камеры (для возврата к прежнему виду). */
export function captureCamera(camera, controls) {
  return {
    position: camera.position.clone(),
    up: camera.up.clone(),
    target: controls.target.clone(),
    zoom: camera.zoom,
  };
}

/** Применить вид к камере. */
export function applyCamera(camera, controls, view) {
  controls.target.copy(view.target);
  camera.position.copy(view.position);
  camera.up.copy(view.up);
  if (camera.isOrthographicCamera && view.zoom) camera.zoom = view.zoom;
  camera.lookAt(view.target);
  if (camera.isOrthographicCamera) camera.updateProjectionMatrix();
  controls.update();
}

/** Вернуть вид по снимку. */
export function restoreCamera(camera, controls, snap) {
  if (!snap) return;
  controls.target.copy(snap.target);
  camera.position.copy(snap.position);
  camera.up.copy(snap.up);
  if (camera.isOrthographicCamera && snap.zoom) {
    camera.zoom = snap.zoom;
    camera.updateProjectionMatrix();
  }
  camera.lookAt(snap.target);
  controls.update();
}

/* ────────────────────────────────────────────────────────────────────────────
   РЕЖИМ ПОВОРОТА ПРОЕКЦИИ (подпроект C): кадром 2D-редактора владеет камера 3D.
   Функции чистые (без DOM) — тестируются в node (tools/sketch.projection.test.mjs).
   ──────────────────────────────────────────────────────────────────────────── */

/** Границы полуразмера кадра (мм) — зум не уходит в ноль и в бесконечность. */
export const MIN_HALF = 0.5;
export const MAX_HALF = 1e6;

/**
 * Полуразмер кадра ортокамеры (мм, по высоте кадра).
 *
 * three.js в `OrthographicCamera.updateProjectionMatrix` ДЕЛИТ фрустум на zoom
 * (dx = (right − left) / (2·zoom)), поэтому эффективный полуразмер кадра =
 * (top − bottom) / 2 / zoom.
 *
 * @param {THREE.Camera} camera
 */
export function cameraHalf(camera) {
  if (!camera || !camera.isOrthographicCamera) return 0;
  const z = camera.zoom || 1;
  return Math.abs((camera.top - camera.bottom) / 2) / z;
}

/**
 * Камера на нормаль грани детали.
 *
 * Крен ТЕКУЩИЙ: `camera.up` не трогаем — чертёж ложится на деталь под тем же
 * поворотом, каким её видел пользователь (спека C §4.3). Отличие от
 * `drawingView`: там крен округляется до кратного 90°, здесь — нет.
 *
 * Сторона задаётся гранью: 'bottom' — камера с обратной стороны панели
 * (иначе чертёж вышел бы зеркальным).
 *
 * @param {object} basis результат partBasis
 * @param {THREE.Camera} camera текущая камера (даёт крен)
 * @param {object} controls OrbitControls (цель взгляда)
 * @param {object} opts {face:'top'|'bottom', side:±1, target:THREE.Vector3, distance:number}
 * @returns {{position:THREE.Vector3, target:THREE.Vector3, up:THREE.Vector3,
 *            side:number, out:THREE.Vector3}}
 */
export function faceCamera(basis, camera, controls, opts = {}) {
  const n = basis.n.clone().normalize();
  const side = opts.side != null ? (opts.side < 0 ? -1 : 1)
    : (opts.face === 'bottom' ? -1 : 1);
  const out = n.clone().multiplyScalar(side);       // от детали к камере
  const target = (opts.target || basis.origin.clone()).clone();
  const distance = opts.distance || 1000;
  const position = target.clone().addScaledVector(out, distance);
  const up = camera.up.clone();
  /* ВЫРОЖДЕННЫЙ СЛУЧАЙ: взгляд параллелен «up» — three.js не построит базис
     (cross = 0). Тогда крен сохранить нельзя — берём запасную вертикаль,
     ортогональную направлению взгляда. */
  if (Math.abs(out.dot(up)) > 0.999) {
    const alt = Math.abs(out.z) < 0.9
      ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(1, 0, 0);
    up.copy(alt).projectOnPlane(out).normalize();
  }
  return { position, target, up, side, out };
}

/**
 * Разворот камеры на противоположную сторону детали: направление взгляда
 * меняется на обратное, `up` сохраняется (вид «разворачивается», а не
 * «переворачивается»), цель и расстояние — на месте.
 *
 * @returns {{position, target, up}|null}
 */
export function flipCamera(camera, controls) {
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  const dist = dir.length();
  if (dist < EPS) return null;
  dir.normalize();
  const target = controls.target.clone();
  const position = target.clone().addScaledVector(dir, -dist);
  return { position, target, up: camera.up.clone() };
}

/**
 * Сдвинуть кадр так, чтобы точка фокуса встала в центр зоны чертежа.
 *
 * Зона — правая колонка панелей и консоль параметров (там клики не работают).
 * Сдвиг считается по ЭКРАННОМУ положению точки фокуса, поэтому операция
 * идемпотентна: повторный вызов (перестановка панелей) не «уводит» кадр.
 *
 * @param {THREE.Camera} camera ортокамера 3D
 * @param {object} controls OrbitControls
 * @param {{x,y,w,h}} area зона чертежа (px холста)
 * @param {number} canvasW ширина холста (px)
 * @param {number} canvasH высота холста (px)
 * @param {THREE.Vector3} [focus] точка в мире, которую вводим в зону
 *        (по умолчанию — цель взгляда)
 * @returns {THREE.Vector3|null} новая цель взгляда
 */
export function alignCameraToArea(camera, controls, area, canvasW, canvasH, focus) {
  if (!camera || !controls || !area) return null;
  camera.updateMatrixWorld(true);
  const halfH = cameraHalf(camera);
  if (!(halfH > 0)) return null;
  const k = 2 * halfH / Math.max(1, canvasH);        // мм на пиксель
  // где точка фокуса сейчас на экране
  const pr = (focus || controls.target).clone().project(camera);
  const sx = (pr.x + 1) / 2 * canvasW;
  const sy = (1 - pr.y) / 2 * canvasH;
  const dx = (area.x + area.w / 2) - sx;             // на сколько пикселей сдвинуть
  const dy = (area.y + area.h / 2) - sy;
  if (!dx && !dy) return controls.target.clone();
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  /* Камера+цель едут вместе — это панорама: содержимое уходит в противоположную
     сторону. Экранный Y растёт вниз, «вверх» камеры — вверх, поэтому по Y знак
     обратный. */
  const shift = right.multiplyScalar(-dx * k).add(up.multiplyScalar(dy * k));
  controls.target.add(shift);
  camera.position.add(shift);
  camera.lookAt(controls.target);
  camera.updateMatrixWorld(true);
  if (typeof controls.update === 'function') controls.update();
  return controls.target.clone();
}

/**
 * Зум с сохранением точки под курсором (как в CAD).
 *
 * Ортокамера: меняется полуразмер кадра h, точка под курсором остаётся на
 * месте — для этого цель сдвигается вдоль осей камеры на (X0·(1 − h1/h0),
 * Y0·(1 − h1/h0)), где X0/Y0 — координаты точки в camera-space (мм).
 *
 * @param {THREE.Camera} camera ортокамера 3D
 * @param {object} controls OrbitControls
 * @param {number} px точка под курсором, px холста
 * @param {number} py точка под курсором, px холста
 * @param {number} factor >1 — отдалить, <1 — приблизить
 * @param {number} canvasW ширина холста (px)
 * @param {number} canvasH высота холста (px)
 * @returns {{half:number, target:THREE.Vector3}|null} новый полуразмер и цель
 */
export function zoomCameraAt(camera, controls, px, py, factor, canvasW, canvasH) {
  if (!camera || !controls) return null;
  const h0 = cameraHalf(camera);
  if (!(h0 > 0)) return null;
  const h1 = Math.min(MAX_HALF, Math.max(MIN_HALF, h0 * factor));
  if (Math.abs(h1 - h0) < 1e-9) return { half: h0, target: controls.target.clone() };
  const k0 = 2 * h0 / Math.max(1, canvasH);
  const k1 = 2 * h1 / Math.max(1, canvasH);
  const X0 = (px - canvasW / 2) * k0;                // вправо от оси камеры (мм)
  const Y0 = -(py - canvasH / 2) * k0;               // вверх от оси камеры (мм)
  const s = 1 - k1 / k0;
  camera.updateMatrixWorld(true);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const shift = right.multiplyScalar(X0 * s).add(up.multiplyScalar(Y0 * s));
  controls.target.add(shift);
  camera.position.add(shift);
  camera.lookAt(controls.target);
  camera.updateMatrixWorld(true);
  if (typeof controls.update === 'function') controls.update();
  return { half: h1, target: controls.target.clone() };
}

/**
 * Вписать набор мировых точек в зону чертежа.
 *
 * Угол среза камеры произвольный (крен текущий), поэтому габарит считается по
 * углам в camera-space, а не по осям панели. Цель взгляда — середина габарита.
 *
 * @param {THREE.Camera} camera ортокамера 3D
 * @param {object} controls OrbitControls
 * @param {THREE.Vector3[]} corners углы габарита в мире
 * @param {{x,y,w,h}} area зона чертежа (px холста)
 * @param {number} canvasW ширина холста (px)
 * @param {number} canvasH высота холста (px)
 * @param {number} margin запас
 * @returns {{half:number, target:THREE.Vector3}|null} полуразмер кадра (мм) и цель
 */
export function fitCameraToBox(camera, controls, corners, area, canvasW, canvasH, margin = 1.15) {
  const box = new THREE.Box3();
  for (const p of corners || []) box.expandByPoint(p);
  if (box.isEmpty()) return null;
  const center = box.getCenter(new THREE.Vector3());
  // камера остаётся на прежнем расстоянии и с тем же наклоном, цель — центр габарита
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  const dist = dir.length() || 1000;
  if (dir.lengthSq() < EPS) dir.set(0, 0, 1); else dir.normalize();
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  // габарит в camera-space: смещения от оси камеры (цель лежит на оси −Z)
  let hw = 0, hh = 0;
  for (const p of corners) {
    const l = camera.worldToLocal(p.clone());
    hw = Math.max(hw, Math.abs(l.x));
    hh = Math.max(hh, Math.abs(l.y));
  }
  // полуразмер кадра (мм): габарит должен поместиться в ЗОНУ, а не в весь холст
  const half = Math.max(
    hw * canvasH / Math.max(1, area ? area.w : canvasW),
    hh * canvasH / Math.max(1, area ? area.h : canvasH)
  ) * margin;
  return { half, target: center.clone() };
}

/**
 * Состояние кадра по камере 3D — контракт `mode.view.state()`.
 *
 * `cx/cy` — панельные координаты цели взгляда (мм панели), `zoom` — текущий
 * масштаб относительно «вписанного», `base` — полуразмеры вписанного кадра (мм).
 *
 * @param {THREE.Camera} camera ортокамера 3D
 * @param {object} controls OrbitControls
 * @param {(world:THREE.Vector3)=>{x:number,y:number}} toPanel перевод точки мира в мм панели
 * @param {{halfW:number,halfH:number}} [base] полуразмеры «вписанного» кадра
 */
export function cameraState(camera, controls, toPanel, base) {
  const half = cameraHalf(camera);
  const t = controls.target;
  const p = toPanel ? toPanel(t) : { x: t.x, y: t.y };
  const b = base && base.halfH > 0 ? base : { halfW: half, halfH: half };
  return {
    cx: p.x,
    cy: p.y,
    zoom: b.halfH > 0 ? half / b.halfH : 1,
    base: { halfW: b.halfW, halfH: b.halfH }
  };
}

