// views.js — виды, проекции, куб-гизмо, плавная камера
import * as THREE from 'three';
import { ViewportGizmo } from 'three-viewport-gizmo';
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

// Геометрия куба, px: полусфера и срез угла по ребру. Грани срезаны восьмиугольником,
// углы — равносторонние треугольники в плоскости среза (нормаль (sx,sy,sz)/√3),
// вершина треугольника — на вертикальном ребре, основание — на горизонтальной грани.
const HALF = 25;
const CHAMFER = 12;
const CORNER_W = CHAMFER * Math.SQRT2;         // сторона треугольника
const CORNER_H = CHAMFER * Math.sqrt(6) / 2;   // высота треугольника
const CUT = CHAMFER / (2 * HALF) * 100;                            // срез угла грани, % от её стороны
const CUT_PCT = CUT.toFixed(2) + '%', CUT_REST = (100 - CUT).toFixed(2) + '%';
const FACE_CLIP = `polygon(${CUT_PCT} 0, ${CUT_REST} 0, 100% ${CUT_PCT}, 100% ${CUT_REST}, ` +
  `${CUT_REST} 100%, ${CUT_PCT} 100%, 0 ${CUT_REST}, 0 ${CUT_PCT})`;

/** Размер и matrix3d треугольника-фаски на вершине (sx,sy,sz); центр элемента — центр куба. */
function cornerStyle([sx, sy, sz]) {
  const n = [sx, sy, sz].map(k => k / Math.sqrt(3));          // нормаль среза (лицевая сторона — наружу)
  const v = [-sx, 2 * sy, -sz].map(k => k / Math.sqrt(6));    // «вниз» элемента: от вершины к основанию
  const u = [sz, 0, -sx].map(k => k / Math.SQRT2);            // «вправо»; u × v = n
  const d = (3 * HALF - CHAMFER) / Math.sqrt(3);              // центр куба → плоскость среза
  const t = n.map((k, i) => d * k - CORNER_H / 6 * v[i]);     // центр элемента = центроид − H/6·v
  const m = [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, t[0], t[1], t[2], 1];
  return `width:${CORNER_W.toFixed(2)}px;height:${CORNER_H.toFixed(2)}px;` +
    `margin:${(-CORNER_H / 2).toFixed(2)}px 0 0 ${(-CORNER_W / 2).toFixed(2)}px;` +
    `transform:matrix3d(${m.map(x => +x.toFixed(5)).join(',')})`;
}

export function buildCube(container, onFace) {
  const corners = CORNER_SIGNS.map(s =>
    `<div class="vcorner" data-v="iso:${s.join(',')}" style="${cornerStyle(s)}"></div>`
  ).join('');
  container.innerHTML = '<div class="vinner">' +
    Object.keys(FACE_LABEL).map(k => `<div class="vface v-${k}" data-v="${k}" style="clip-path:${FACE_CLIP}">${FACE_LABEL[k]}</div>`).join('') +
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

function gizmoThemeOptions() {
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const tok = (name, fb) => (cs ? cs.getPropertyValue(name).trim() : '') || fb;
  const faceColor = tok('--bv-bg-raised', '#22262e');
  const labelColor = tok('--bv-ink', '#dfe3e8');
  const borderColor = tok('--bv-line-strong', '#3a4150');
  const accent = tok('--bv-accent', '#4a90d9');
  const accentInk = tok('--bv-accent-ink', '#ffffff');
  const face = (label) => ({
    // Пробелы уменьшают автоподгонку кегля в three-viewport-gizmo:
    // иначе однобуквенные подписи занимают почти всю грань.
    label: `  ${label}  `,
    color: faceColor,
    labelColor,
    border: { size: 1, color: borderColor },
    hover: { color: accent, labelColor: accentInk, border: { size: 1, color: accent } },
  });
  return {
    background: { enabled: false },
    edges: { enabled: false },
    front: face('П'),
    back: face('З'),
    left: face('Л'),
    right: face('Пр'),
    top: face('В'),
    bottom: face('Н'),
    corners: {
      enabled: true,
      color: borderColor,
      hover: { color: accent },
    },
  };
}

/**
 * Создаёт интерактивный 3D-куб видов на базе three-viewport-gizmo.
 * Поддерживает WebGL2/WebGPU, drag-орбиту по кубу, клик по граням/рёбрам/углам,
 * темы dark/light из tokens.css и on-demand рендер через markRenderDirty().
 */
export function createViewportGizmo(camera, renderer, controls, { container } = {}) {
  const baseOptions = {
    container,
    type: 'cube',
    size: 84,
    placement: 'bottom-right',
    offset: { right: 0, bottom: 0 },
    animated: true,
    speed: 1.4,
    font: { family: 'Roboto, Inter, Segoe UI, system-ui, sans-serif', weight: '500' },
  };
  // Свой WebGL-холст: на WebGPU-рендере main-канваса ViewportGizmo не рисуется
  // (setViewport/render его сцены не попадает в кадр). Маленький отдельный
  // контекст рисует куб в обоих бэкендах и не зависит от viewport основного.
  const host = container || document.body;
  const canvas = document.createElement('canvas');
  canvas.className = 'bv-gizmo-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
  host.appendChild(canvas);
  const gRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  gRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const syncSize = () => {
    const w = host.clientWidth || 84, h = host.clientHeight || 84;
    if (canvas.width !== Math.round(w * gRenderer.getPixelRatio()) || canvas.height !== Math.round(h * gRenderer.getPixelRatio())) {
      gRenderer.setSize(w, h, false);
    }
  };
  syncSize();
  const theme = gizmoThemeOptions();
  const gizmo = new ViewportGizmo(camera, gRenderer, { ...baseOptions, ...theme });
  gizmo.attachControls(controls);
  gizmo.addEventListener('start', markRenderDirty);
  gizmo.addEventListener('change', markRenderDirty);
  gizmo.addEventListener('end', markRenderDirty);
  if (container) {
    container.addEventListener('pointermove', markRenderDirty, { passive: true });
    container.addEventListener('pointerleave', markRenderDirty, { passive: true });
  }
  const onTheme = () => {
    gizmo.set({ ...baseOptions, ...gizmoThemeOptions() });
    markRenderDirty();
  };
  window.addEventListener('bv-theme', onTheme);
  return {
    gizmo,
    render() {
      // #vcube — position:fixed, поэтому offsetParent === null всегда; проверяем
      // реальную видимость через getClientRects (иначе куб не рисуется никогда).
      if (container && !container.isConnected) return;
      if (container && container.getClientRects().length === 0) return;
      syncSize();
      gizmo.render();
      if (gizmo.animating) markRenderDirty();
    },
    setCamera(cam) {
      gizmo.camera = cam;
      gizmo.update();
      markRenderDirty();
    },
    domUpdate() {
      syncSize();
      gizmo.domUpdate();
    },
    dispose() {
      window.removeEventListener('bv-theme', onTheme);
      gizmo.dispose();
      gRenderer.dispose();
      canvas.remove();
    },
  };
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
