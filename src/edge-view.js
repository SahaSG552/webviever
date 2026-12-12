// src/edge-view.js — three-слой кромок панели.
//
// Данные/цвет — из src/materials.js (edgeMaterialByName), геометрия — из
// src/ops/edge-geometry.js. Слой не участвует в BREP и не пересобирает сцену:
// он живёт внутри группы узла и обновляется точечно вместе с панелью.

import * as THREE from 'three';
import { edgeRibbons, unEdgeRibbons } from './ops/edge-geometry.js';
import { edgeMaterialByName } from './materials.js';
import { loadMaterialMap, resolveMaterial } from './mattex.js';
import { applyPreset } from './ops/render-presets.js';
import { textureUrlSoft } from './store/tex-cache.js';

const DEFAULT_EDGE = '#b98a5a';
const DEFAULT_MISSING = '#ff6b6b';   // --bv-danger (тёмная тема); ниже — токен
const matCache = new Map();
let missingColor = null;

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

/** Цвет индикации торцов без кромки (токен --bv-danger). */
export function edgeMissingColor() {
  if (!missingColor) missingColor = cssToken('--bv-danger', DEFAULT_MISSING);
  return missingColor;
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
  const missing = unEdgeRibbons(panel);
  if (!ribbons.length && !missing.length) return null;
  const g = new THREE.Group();
  g.name = 'edge-layer';
  g.userData.edgeLayer = true;
  const fallback = edgeFallbackColor();
  const mkMesh = (r, color, missing) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
    geo.setIndex(r.indices);
    if (r.uvs && r.uvs.length === r.positions.length / 3 * 2) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(r.uvs, 2));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, edgeMaterial(color));
    mesh.name = missing ? 'edge-missing' : 'edge-band';
    mesh.renderOrder = 3;
    mesh.userData.node = node || null;
    mesh.userData.edge = {
      elem: r.elem,
      cutIndex: r.cutIndex,
      key: r.key,
      length: r.length,
      width: r.width,
      missing: !!missing,
      mat: r.butt && r.butt.mat || '',
      matArt: r.butt && r.butt.matArt || '',
    };
    if (!missing) mesh.userData.edgeMaterial = null;   // цвет проставит applyEdgeColors
    oEdgeList(g).push(mesh);
    g.add(mesh);
    return mesh;
  };
  for (const r of missing) mkMesh(r, edgeMissingColor(), true);
  for (const r of ribbons) mkMesh(r, r.color || fallback, false);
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

/** Красить полосы по актуальной БД материалов (имя+артикул); маркеры без
 *  кромки остаются цветом индикации. */
export function applyEdgeColors(group, db) {
  if (!group || !db) return 0;
  let n = 0;
  for (const mesh of edgeLayerMeshes(group)) {
    const e = mesh.userData.edge;
    if (e.missing) continue;
    const m = edgeMaterialByName(db, e.mat, e.matArt);
    const color = (m && m.color) || edgeFallbackColor();
    mesh.material = edgeMaterial(color);
    mesh.userData.edgeMaterial = m || null;
    n++;
  }
  return n;
}

// Кэш текстур кромок: url → THREE.Texture (RepeatWrapping, repeat 1 — масштаб
// несут UV полос: 1 повтор на 1000 мм). Клон — отдельно от панельных текстур,
// чтобы repeat панелей не портил масштаб кромок.
const edgeTexCache = new Map();

/**
 * Текстуры кромочных лент из карты материалов (materials-tex.json):
 * у полос с UV подменяется цвет материалом с map. Фолбэк — цвет из БД
 * (applyEdgeColors), missing-маркеры не трогаются. Асинхронно, fire-and-forget.
 * @returns число полос, получивших текстуру
 */
export async function applyEdgeTextures(group, onLoad) {
  if (!group) return 0;
  let map;
  try { map = await loadMaterialMap(); } catch { return 0; }
  if (!map || !map.byName || !map.byName.size) return 0;
  const loader = new THREE.TextureLoader();
  const urlOf = new Map();   // имя материала → {url, texW, texH} (резолв один раз)
  const meshes = edgeLayerMeshes(group).filter(m => !m.userData.edge.missing);
  for (const mesh of meshes) {
    const e = mesh.userData.edge;
    if (!e.mat || urlOf.has(e.mat)) continue;
    let r = { url: null, texW: null, texH: null };
    try { r = resolveMaterial(map, e.mat); } catch { /* фолбэк — цвет */ }
    urlOf.set(e.mat, r);
  }
  const uniqueUrls = new Set();
  for (const r of urlOf.values()) if (r && r.url) uniqueUrls.add(r.url);
  const blobUrl = new Map();
  await Promise.all([...uniqueUrls].map(async (u) => blobUrl.set(u, await textureUrlSoft(u))));
  let n = 0;
  for (const mesh of meshes) {
    const r = urlOf.get(mesh.userData.edge.mat);
    if (!r || !r.url) continue;
    let tex = edgeTexCache.get(r.url);
    if (tex && tex.userData && tex.userData.failed) continue;
    if (!tex) {
      tex = loader.load(blobUrl.get(r.url) || r.url, () => {
        // картинка пришла — только теперь вешаем текстуру на материалы
        for (const u of tex.userData.waiters) {
          if (u.material.map) u.material.map.needsUpdate = true;
          else { u.material.map = u.tex; u.material.needsUpdate = true; }
        }
        tex.userData.waiters = [];
        if (onLoad) onLoad();
      }, undefined, () => {
        tex.userData.failed = true;
        for (const u of tex.userData.waiters) {
          if (u.baseMat) u.mesh.material = u.baseMat;
          u.mesh.userData.edgeTex = false;
          u.material.dispose();
        }
        tex.userData.waiters = [];
      });
      tex.userData.waiters = [];   // [{mesh, material, baseMat, tex}] — ждут картинку (живут на текстуре: вызовов applyEdgeTextures несколько)
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      edgeTexCache.set(r.url, tex);
    }
    // UV полос — в метрах (1 повтор = 1000 мм); полотно из БД корректирует
    const tex2 = tex.clone();
    tex2.needsUpdate = true;
    tex2.repeat.set(1000 / (r.texW || 1000), 1000 / (r.texH || 1000));
    // Текстуру вешаем ТОЛЬКО когда картинка уже загружена (см. build.js:
    // image === null до load роняет WebGPU-кадр и замораживает канвас).
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    applyPreset(material, mesh.userData.edge.mat);   // M4
    const baseMat = mesh.material;
    mesh.material = material;
    mesh.userData.edgeTex = true;
    if (tex.image) { material.map = tex2; material.needsUpdate = true; }
    else (tex.userData.waiters ||= []).push({ mesh, material, baseMat, tex: tex2 });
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
 * Видимость ТОЛЬКО индикации торцов без кромки (красные полосы-маркеры);
 * назначенные кромки не трогает. Возвращает число маркеров.
 */
export function setMissingEdgesVisible(group, on) {
  let n = 0;
  if (!group) return n;
  group.traverse(o => {
    if (o.userData && o.userData.edge && o.userData.edge.missing) {
      o.visible = !!on;
      n++;
    }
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
