// src/furn/view.js — three-меш фурнитуры из публикации (F6).
//
// Это ТОЛЬКО визуал: узлы fast/fast.drill остаются данными, отверстия
// считаются отдельно. Группы-вырезы уже отброшены при экспорте, поэтому
// дублирующих цилиндров сверления здесь нет.

import * as THREE from 'three';
import { meshForFurnitureName } from './meshes.js';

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
