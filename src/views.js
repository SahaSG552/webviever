// views.js — виды, проекции, куб-гизмо
import * as THREE from 'three';

export const VIEWS = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0],
  right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0], iso: [0.7, 0.55, 0.7]
};
export const VIEW_TITLES = {
  front: 'Спереди', back: 'Сзади', left: 'Слева', right: 'Справа',
  top: 'Сверху', bottom: 'Снизу', iso: 'Изометрия'
};

export function setView(camera, controls, name) {
  const d = VIEWS[name];
  if (!d) return;
  const dist = Math.max(camera.position.distanceTo(controls.target), 1);
  const v = new THREE.Vector3(d[0], d[1], d[2]).normalize().multiplyScalar(dist);
  camera.position.copy(controls.target).add(v);
  if (name === 'top') camera.up.set(0, 0, -1);
  else if (name === 'bottom') camera.up.set(0, 0, 1);
  else camera.up.set(0, 1, 0);
  camera.lookAt(controls.target);
  controls.update();
}

const FACE_LABEL = { front: 'П', back: 'З', left: 'Л', right: 'Пр', top: 'В', bottom: 'Н' };

export function buildCube(container, onFace) {
  container.innerHTML = '<div class="vinner">' +
    Object.keys(FACE_LABEL).map(k => `<div class="vface v-${k}" data-v="${k}">${FACE_LABEL[k]}</div>`).join('') +
    '</div>';
  container.querySelectorAll('.vface').forEach(f => f.addEventListener('click', () => onFace(f.dataset.v)));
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
