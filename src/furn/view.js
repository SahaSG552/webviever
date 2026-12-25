// src/furn/view.js — three-меш фурнитуры из публикации (F6).
//
// Это ТОЛЬКО визуал: узлы fast/fast.drill остаются данными, отверстия
// считаются отдельно. Группы-вырезы уже отброшены при экспорте, поэтому
// дублирующих цилиндров сверления здесь нет.

import * as THREE from 'three';
import { meshForFurnitureName } from './meshes.js';
import { holeCylinder } from '../ops/edit.js';
import { markPrepassMesh } from '../render-layers.js';

const matCache = new Map();
let visualIndex = null;

/** Подготовить индекс каталог+меши для синхронной сборки узлов (buildNode). */
export function setFurnitureVisuals(catalog, meshes) {
  visualIndex = catalog && meshes ? { catalog, meshes } : null;
}

/** Готовый меш по имени позиции — или null. */
export function furnitureMeshForName(name) {
  if (!visualIndex) return null;
  return meshForFurnitureName(visualIndex.catalog, visualIndex.meshes, name);
}

function cssToken(name, fallback) {
  try {
    if (typeof document === 'undefined') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

function hardwareMaterial(groupName) {
  const n = String(groupName || '').toLowerCase();
  let key = 'metal';
  if (/пластик|plastic|нейлон|nylon/.test(n)) key = 'plastic';
  else if (/хром|chrome|нерж|steel|металл/.test(n)) key = 'chrome';
  else if (/латун|brass|золот/.test(n)) key = 'brass';
  if (matCache.has(key)) return matCache.get(key);
  const palette = {
    metal: cssToken('--bv-ink-3', '#9aa3b0'),
    chrome: cssToken('--bv-ink', '#dfe3e8'),
    brass: '#b99a5b',
    plastic: '#6f7887',
  };
  const m = new THREE.MeshStandardMaterial({
    color: palette[key], roughness: key === 'chrome' ? 0.28 : 0.62,
    metalness: key === 'plastic' ? 0.05 : 0.55,
  });
  matCache.set(key, m);
  return m;
}


/** Материал тела фурнитуры: показываем ГРАНИ, а не сетку-каркас. */
function frameMaterial() {
  if (matCache.has('frame')) return matCache.get('frame');
  const m = new THREE.MeshStandardMaterial({
    color: cssToken('--bv-ink-3', '#9aa3b0'),
    roughness: 0.62,
    metalness: 0.55,
    side: THREE.DoubleSide,
  });
  matCache.set('frame', m);
  return m;
}

/** Материал тела сверления: торцы 100% прозрачные — отверстие показывается только ГРАНЯМИ (как в Базисе). colorWrite:false — страховка: даже если какой-то путь переключит opacity, плоскостей не нарисуется. */
function holeBodyMaterial() {
  if (matCache.has('hole-body')) return matCache.get('hole-body');
  const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  matCache.set('hole-body', m);
  return m;
}

// ponytail: геометрии тел сверления шарятся по ключу (r, depth, сегменты) на
// весь сеанс. dispose() в three освобождает только GPU-буферы — атрибуты
// остаются в JS, и расшаренная геометрия соседа перегружается при рендере,
// поэтому traverse-dispose в rebuild/clear сцены её не ломает. Ключей —
// каталог размеров сверления, а не число деталей модели.
const drillGeoCache = new Map();
function sharedPair(key, makeGeo) {
  let rec = drillGeoCache.get(key);
  if (!rec) {
    const geo = makeGeo();
    rec = { geo, edges: new THREE.EdgesGeometry(geo, 22) };
    drillGeoCache.set(key, rec);
  }
  return rec;
}
const anchorGeo = new Map();
/** Невидимая зона выбора + крестик-маркер для фурнитуры без сверлений. */
function anchorBoxGeo(size) {
  const k = 'box:' + size;
  if (!anchorGeo.has(k)) anchorGeo.set(k, new THREE.BoxGeometry(size, size, size));
  return anchorGeo.get(k);
}
function anchorCrossGeo(size) {
  const k = 'cross:' + size;
  if (!anchorGeo.has(k)) {
    const s = size / 2;
    const a = new Float32Array([-s, 0, 0, s, 0, 0, 0, -s, 0, 0, s, 0, 0, 0, -s, 0, 0, s]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    anchorGeo.set(k, g);
  }
  return anchorGeo.get(k);
}
function drillPair(r, depth) {
  return sharedPair(`cyl20:${r}:${depth}`, () => {
    const geo = new THREE.CylinderGeometry(r, r, depth, 20, 1, false);
    geo.translate(0, depth / 2, 0); // основание — в точке входа
    return geo;
  });
}

/** Выделение фурнитуры — обычная заливка, без проволочной сетки. */
export function frameSelectionMaterial() {
  if (matCache.has('frame-sel')) return matCache.get('frame-sel');
  const m = new THREE.MeshStandardMaterial({
    color: cssToken('--bv-accent', '#4a90d9'),
    emissive: cssToken('--bv-accent', '#225577'),
    roughness: 0.4,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  matCache.set('frame-sel', m);
  return m;
}

/** Сбросить материал выделения каркаса (при смене режима: §render3d-plan R1). */
export function resetFrameSelectionMaterial() {
  const m = matCache.get('frame-sel');
  if (m) { m.dispose(); matCache.delete('frame-sel'); }
}

/** Тонкие рёбра поверх граней — чтобы форма читалась без меш-сетки. */
function edgeMaterial() {
  if (matCache.has('frame-edge')) return matCache.get('frame-edge');
  const m = new THREE.LineBasicMaterial({
    color: cssToken('--bv-ink-5', '#4b5563'),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  matCache.set('frame-edge', m);
  return m;
}

function issueEdgeMaterial(status) {
  const key = status === 'error' ? 'frame-edge-error' : 'frame-edge-warn';
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.LineBasicMaterial({
    color: status === 'error' ? cssToken('--bv-danger', '#ff6b6b') : cssToken('--bv-warn', '#e6c26a'),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  matCache.set(key, m);
  return m;
}

/**
 * Условное ТЕЛО параметрической фурнитуры.
 *
 * В .b3d у крепежа нет меша (геометрия лежит в библиотеке .fr3d), зато есть
 * записи fast.drill: ось/радиус/глубина каждой детали. Тело сверления —
 * НЕ тело фурнитуры, а вычитание в панели: показываем его только гранями
 * (торцы 100% прозрачные), рёбра — цветом здоровья присадки. Скрывается
 * отдельно (`fast.showHoles=false`) и не зависит от видимости крепежа:
 * само отверстие в панели (BREP-вычитание) принадлежит панели и остаётся,
 * даже когда крепёж скрыт. Меша у фурнитуры нет — маркер в точке установки.
 * Если деталей сверления нет (крышечка, кронштейн), показываем небольшой
 * маркер в точке установки.
 */
export function buildFastenerFrame(node) {
  if (!node) return null;
  const g = new THREE.Group();
  g.name = 'furniture-body';
  g.userData.furnitureFrame = true;
  g.userData.node = node;
  const mat = frameMaterial();
  const health = node._fastHealth && node._fastHealth.status;
  const edgeMat = (health === 'error' || health === 'warning') ? issueEdgeMaterial(health) : edgeMaterial();
  const drills = (node.fast && Array.isArray(node.fast.drill)) ? node.fast.drill : [];
  const showHoles = !(node.fast && node.fast.showHoles === false);
  const up = new THREE.Vector3(0, 1, 0);

  const addPart = (pair, position, quaternion, hole = false) => {
    const part = new THREE.Group();
    if (hole) { part.userData.holeBody = true; part.visible = showHoles; }
    const mesh = new THREE.Mesh(pair.geo, hole ? holeBodyMaterial() : mat);
    mesh.userData.furnitureFrame = true;
    if (hole) mesh.userData.holeBody = true;
    mesh.userData.node = node;
    mesh.position.copy(position);
    mesh.quaternion.copy(quaternion);
    part.add(mesh);
    const edges = new THREE.LineSegments(pair.edges, edgeMat);
    edges.userData.furnitureEdge = true;
    edges.position.copy(position);
    edges.quaternion.copy(quaternion);
    part.add(edges);
    g.add(part);
  };

  let drew = 0;
  for (const d of drills) {
    const r = Math.abs(Number(d && d.r) || 0);
    const depth = Math.abs(Number(d && d.depth) || 0);
    if (!(r > 0) || !(depth > 0)) continue;
    const axis = (d.axis === 0 || d.axis === 1 || d.axis === 2) ? d.axis : 2;
    const sign = d.sign < 0 ? -1 : 1;
    const dir = new THREE.Vector3(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
    addPart(drillPair(r, depth), new THREE.Vector3(Number(d.x) || 0, Number(d.y) || 0, Number(d.z) || 0), quat, true);
    drew++;
  }
  if (!drew) {
    // Нет сверлений и нет опубликованного меша (фиксаторы/уголки/направляющие):
    // сплошной серый куб выглядел чужеродным. Показываем тонкий крестик-маркер,
    // а клик/рамку обеспечивает невидимая зона выбора (holeBody → не красится
    // выделением и режимами: highlight/viewstate её пропускают).
    const size = 8;
    const hit = new THREE.Mesh(anchorBoxGeo(size), holeBodyMaterial());
    hit.userData.furnitureFrame = true;
    hit.userData.holeBody = true;
    hit.userData.fastenerAnchor = true;   // не клонировать в ghost-предпросмотр
    hit.userData.node = node;
    const cross = new THREE.LineSegments(anchorCrossGeo(size), edgeMat);
    const part = new THREE.Group();
    part.add(hit, cross);
    g.add(part);
  }
  return g;
}


/**
 * Контур проблемного отверстия: ошибка — красный, предупреждение — янтарный.
 * Это НЕ тело фурнитуры: подсвечивается именно геометрия присадки, которая
 * вышла за панель / не сформировалась, чтобы её было видно в модели.
 */
export function buildHoleIssueOverlay(h, thickness) {
  const st = h && h._health && h._health.status;
  if (st !== 'error' && st !== 'warning') return null;
  const c = holeCylinder(h, thickness);
  if (!(c.r > 0) || !(c.depth > 0)) return null;
  const color = st === 'error' ? cssToken('--bv-danger', '#ff6b6b') : cssToken('--bv-warn', '#e6c26a');
  const mat = new THREE.MeshBasicMaterial({
    color, wireframe: true, transparent: true, opacity: 0.95,
    depthWrite: false, depthTest: true,
  });
  const geo = new THREE.CylinderGeometry(c.r, c.r, c.depth, 18, 1, false);
  geo.translate(0, c.depth / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.issue = true;
  mesh.renderOrder = 1000;
  mesh.position.set(c.entry.x, c.entry.y, c.entry.z);
  const dir = new THREE.Vector3(c.dir.x, c.dir.y, c.dir.z);
  if (dir.lengthSq() < 1e-9) dir.set(0, 0, 1);
  dir.normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const g = new THREE.Group();
  g.userData.issue = true;
  g.add(mesh);
  return g;
}

/**
 * Собрать группу мешей фурнитуры.
 * @param {object} entry запись из public/furniture-meshes.json
 * @param {object} node узел модели
 */
export function buildFurnitureMesh(entry, node) {
  if (!entry || !Array.isArray(entry.groups) || !entry.groups.length) return null;
  const g = new THREE.Group();
  g.name = 'furniture-mesh';
  g.userData.furnitureMesh = true;
  for (const grp of entry.groups) {
    const pos = new Float32Array(grp.positions || []);
    if (pos.length < 9 || pos.length % 9) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (grp.normals && grp.normals.length === pos.length) {
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(grp.normals), 3));
    } else {
      geo.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geo, hardwareMaterial(grp.name));
    markPrepassMesh(mesh);
    mesh.name = 'furniture-part';
    mesh.userData.node = node || null;
    mesh.userData.furnitureMesh = true;
    g.add(mesh);
  }
  return g.children.length ? g : null;
}

/** Убрать ранее добавленный меш (точечная замена, без пересборки сцены). */
export function clearFurnitureMesh(obj) {
  if (!obj) return;
  const old = (obj.children || []).find(c => c.userData && c.userData.furnitureMesh);
  if (!old) return;
  obj.remove(old);
  old.traverse(c => { if (c.geometry) c.geometry.dispose(); });
}

export function setFurnitureMeshVisible(group, on) {
  let n = 0;
  if (!group) return n;
  group.traverse(o => { if (o.userData && o.userData.furnitureMesh) { o.visible = !!on; n++; } });
  return n;
}
