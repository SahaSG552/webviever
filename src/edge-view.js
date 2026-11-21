// src/edge-view.js — three-слой кромок панели.
//
// Данные/цвет — из src/materials.js (edgeMaterialByName), геометрия — из
// src/ops/edge-geometry.js. Слой не участвует в BREP и не пересобирает сцену:
// он живёт внутри группы узла и обновляется точечно вместе с панелью.

import * as THREE from 'three';
import { edgeRibbons } from './ops/edge-geometry.js';
import { edgeMaterialByName } from './materials.js';

const DEFAULT_EDGE = '#b98a5a';
const matCache = new Map();

function cssToken(name, fallback) {
  try {
    if (typeof document === 'undefined') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

export function edgeFallbackColor() {
  return cssToken('--bv-edge-band', DEFAULT_EDGE);
}

function edgeMaterial(color) {
  const key = String(color || DEFAULT_EDGE);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: key,
    roughness: 0.72,
    metalness: 0,
    side: THREE.DoubleSide,
    // полоса лежит ровно на боковой грани экструзии — сдвигаем её вперёд
    // по глубине, чтобы не мерцала с гранью панели.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  matCache.set(key, m);
  return m;
}

/**
 * Собрать слой кромок панели.
 * @param {object} panel панель (contour + thickness + butts)
 * @param {object} node узел модели (для выделения/дерева)
 * @returns {THREE.Group|null}
 */
export function buildEdgeLayer(panel, node) {
  const ribbons = edgeRibbons(panel);
  if (!ribbons.length) return null;
  const g = new THREE.Group();
  g.name = 'edge-layer';
  g.userData.edgeLayer = true;
  const fallback = edgeFallbackColor();
  for (const r of ribbons) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
    geo.setIndex(r.indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, edgeMaterial(r.color || fallback));
    mesh.name = 'edge-band';
    mesh.renderOrder = 3;
    mesh.userData.node = node || null;
    mesh.userData.edge = {
      elem: r.elem,
      cutIndex: r.cutIndex,
      key: r.key,
      length: r.length,
      width: r.width,
      mat: r.butt && r.butt.mat || '',
      matArt: r.butt && r.butt.matArt || '',
    };
    oEdgeList(g).push(mesh);
    g.add(mesh);
  }
  return g;
}

function oEdgeList(g) {
  if (!g.userData.edgeMeshes) g.userData.edgeMeshes = [];
  return g.userData.edgeMeshes;
}

/** Все полосы кромок в группе/сцене. */
export function edgeLayerMeshes(group) {
  const out = [];
  if (!group) return out;
  group.traverse(o => { if (o.userData && o.userData.edge) out.push(o); });
  return out;
}

/** Красить полосы по актуальной БД материалов (имя+артикул). */
export function applyEdgeColors(group, db) {
  if (!group || !db) return 0;
  let n = 0;
  for (const mesh of edgeLayerMeshes(group)) {
    const e = mesh.userData.edge;
    const m = edgeMaterialByName(db, e.mat, e.matArt);
    const color = (m && m.color) || edgeFallbackColor();
    mesh.material = edgeMaterial(color);
    mesh.userData.edgeMaterial = m || null;
    n++;
  }
  return n;
}

/** Видимость слоя кромок (не трогает панель и BREP). */
export function setEdgeLayerVisible(group, on) {
  let n = 0;
  if (!group) return n;
  group.traverse(o => {
    if (!o.userData || !(o.userData.edgeLayer || o.userData.edge)) return;
    o.visible = !!on;
    n++;
  });
  return n;
}

/**
 * Точечно заменить слой кромок у уже построенного объекта узла.
 * BREP панели не трогается: кромка — отдельный слой, а не геометрия детали.
 */
export function refreshEdgeLayer(obj, node, visible = true) {
  if (!obj || !node || !node.panel) return null;
  const old = (obj.children || []).find(c => c.userData && c.userData.edgeLayer);
  if (old) {
    obj.remove(old);
    old.traverse(c => {
      if (c.geometry) c.geometry.dispose();
    });
  }
  const g = buildEdgeLayer(node.panel, node);
  if (!g) return null;
  g.visible = !!visible;
  obj.add(g);
  return g;
}

/** Сбросить кэш материалов (после смены темы/БД). */
export function resetEdgeMaterials() {
  for (const m of matCache.values()) m.dispose();
  matCache.clear();
}
