// views.js — виды, проекции, куб-гизмо, плавная камера
import * as THREE from 'three';
import { markRenderDirty } from './render-scheduler.js';

export const VIEWS = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0],
  right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0], iso: [0.7, 0.55, 0.7]
};
export const VIEW_TITLES = {
  front: 'Спереди', back: 'Сзади', left: 'Слева', right: 'Справа',
  top: 'Сверху', bottom: 'Снизу', iso: 'Изометрия'
};

/** Направление и up вида; 'iso:sx,sy,sz' — изометрия по октанту (углы куба). */
export function viewPose(name) {
  let d;
  if (typeof name === 'string' && name.startsWith('iso:')) {
    const [sx, sy, sz] = name.slice(4).split(',').map(Number);
    if (![sx, sy, sz].every(Number.isFinite)) return null;
    d = [sx, sy, sz];
  } else {
    d = VIEWS[name];
    if (!d) return null;
  }
  const up = name === 'top' ? [0, 0, -1] : name === 'bottom' ? [0, 0, 1] : [0, 1, 0];
  return { dir: new THREE.Vector3(d[0], d[1], d[2]).normalize(), up: new THREE.Vector3(...up) };
}

export function setView(camera, controls, name) {
  const pose = viewPose(name);
  if (!pose) return;
  const dist = Math.max(camera.position.distanceTo(controls.target), 1);
  camera.position.copy(controls.target).addScaledVector(pose.dir, dist);
  camera.up.copy(pose.up);
  camera.lookAt(controls.target);
  controls.update();
}

// ── плавная камера (§render3d-plan R2): flyTo с easeInOutCubic ──
let flyToken = 0;
function reducedMotion() {
  try { return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch { return false; }
}

/**
 * Плавно привести камеру к позе. Мгновенно при prefers-reduced-motion или ms<=0.
 */
export function flyTo(camera, controls, toPos, toTarget, toUp, ms = 220) {
  if (reducedMotion() || !(ms > 0)) {
    camera.position.copy(toPos);
    controls.target.copy(toTarget);
    if (toUp) camera.up.copy(toUp);
    camera.lookAt(toTarget);
    controls.update();
    markRenderDirty();
    return;
  }
  const fromPos = camera.position.clone();
  const fromT = controls.target.clone();
  const fromUp = camera.up.clone();
  const up = toUp || fromUp;
  const token = ++flyToken;
  const t0 = performance.now();
  const step = () => {
    if (token !== flyToken) return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(fromPos, toPos, e);
    controls.target.lerpVectors(fromT, toTarget, e);
    camera.up.copy(fromUp).lerp(up, e).normalize();
    camera.lookAt(controls.target);
    controls.update();
    markRenderDirty();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Плавно встать на вид (проекция/изометрия/октант куба). */
export function setViewAnimated(camera, controls, name, ms = 220) {
  const pose = viewPose(name);
  if (!pose) return;
  const dist = Math.max(camera.position.distanceTo(controls.target), 1);
  const toPos = controls.target.clone().addScaledVector(pose.dir, dist);
  flyTo(camera, controls, toPos, controls.target.clone(), pose.up, ms);
}

const FACE_LABEL = { front: 'П', back: 'З', left: 'Л', right: 'Пр', top: 'В', bottom: 'Н' };

/** Углы куба — изометрия по октанту (кликабельны). */
const CORNER_SIGNS = (() => {
  const out = [];
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) out.push([sx, sy, sz]);
  return out;
})();

export function buildCube(container, onFace) {
  const corners = CORNER_SIGNS.map(([sx, sy, sz]) =>
    `<div class="vcorner" data-v="iso:${sx},${sy},${sz}" style="transform:translate3d(${sx * 30}px,${sy * 30}px,${sz * 30}px)"></div>`
  ).join('');
  container.innerHTML = '<div class="vinner">' +
    Object.keys(FACE_LABEL).map(k => `<div class="vface v-${k}" data-v="${k}">${FACE_LABEL[k]}</div>`).join('') +
    corners +
    '</div>';
  container.querySelectorAll('[data-v]').forEach(f => f.addEventListener('click', () => onFace(f.dataset.v)));
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
export function updateCube(container, camera) {
  const inner = container.querySelector('.vinner');
  if (!inner) return;
  _q.copy(camera.quaternion).invert();
  _m.makeRotationFromQuaternion(_q);
  inner.style.transform = 'matrix3d(' + [..._m.elements].map(v => v.toFixed(4)).join(',') + ')';
}

// Центровка всей модели (fit all / home)
export function fitAll(camera, controls, objects) {
  const box = new THREE.Box3();
  objects.forEach(o => box.expandByObject(o));
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  controls.target.copy(c);
  camera.position.set(c.x + size * 0.7, c.y + size * 0.55, c.z + size * 0.7);
  camera.near = Math.max(size / 1000, 0.1);
  camera.far = size * 20;
  camera.updateProjectionMatrix();
  camera.lookAt(c);
  controls.update();
}

// Зум на выделенное (mesh-объекты с userData.node)
export function zoomSelected(camera, controls, meshes) {
  if (!meshes.length) return fitAll(camera, controls, meshes);
  const box = new THREE.Box3();
  meshes.forEach(m => box.expandByObject(m));
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const dist = Math.max(size * 0.9, 1);
  const d = camera.position.clone().sub(controls.target).normalize();
  camera.position.copy(c).add(d.multiplyScalar(dist));
  camera.near = Math.max(size / 1000, 0.1);
  camera.far = size * 50;
  camera.updateProjectionMatrix();
  camera.lookAt(c);
  controls.update();
}
