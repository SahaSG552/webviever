// src/edge-view.js — кромки как ПОКРЫТИЕ ТОРЦЕВ панели (без отдельных мешей).
//
// Раньше на каждое ребро контура строилась отдельная полоса-меш (mesh+quads):
// 1204 полосы на MEBCOM1169 = 1204 объекта/вызова, z-fighting, клоны текстур.
// Теперь торец — это боковые треугольники САМОЙ геометрии панели: при сборке
// (черновая экструзия и BREP-тесселяция) треугольники классифицируются по
// элементам контура, сортируются группами (пласти + элементы 0..N), UV торцов
// переписываются под текстуру кромки. Цвет/текстура/«нет кромки» включаются
// группами материалов (material array) на том же одном Mesh панели.
//
// Данные кромок не меняются: panel.butts в модели/XML/.b3d — первоисточник;
// слой только отображает их (запись/чтение/сохранение — как раньше).

import * as THREE from 'three';
import { edgeElemLength, classifyEdgeTriangles } from './ops/edge-geometry.js';
import { edgeMaterialByName } from './materials.js';
import { loadMaterialMap, resolveMaterial } from './mattex.js';
import { applyPreset } from './ops/render-presets.js';
import { textureUrlSoft } from './store/tex-cache.js';
import { TECH_FACE_COLOR } from './viewmodes.js';
import { markRenderDirty } from './render-scheduler.js';

const DEFAULT_EDGE = '#b98a5a';
const DEFAULT_MISSING = '#ff6b6b';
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

// ── материалы кромок ────────────────────────────────────────────────────────
const matKeyOf = (butt) => String((butt && butt.mat) || '') + '\u0000' + String((butt && butt.matArt) || '');
const edgeFallbackOf = (butt) => (butt && (butt.edgeColor || butt.matColor)) || edgeFallbackColor();

const edgeColorByMat = new Map();   // matKey → цвет из БД материалов (applyEdgeColors)
const edgeTexByMat = new Map();     // matKey → { url, tvw, tvh, sig }
const edgeBaseCache = new Map();    // ключ( matKey+цвет+текст) → MeshStandardMaterial
const derivedCache = new WeakMap(); // baseMat → Map(mode|edgeColor → material)

function dropBaseCacheMatKey(matKey) {
  const pref = matKey + '\u0001';
  for (const k of [...edgeBaseCache.keys()]) if (k.startsWith(pref)) edgeBaseCache.delete(k);
}

let missingBase = null;
function getMissingBase() {
  if (!missingBase) {
    missingBase = new THREE.MeshStandardMaterial({
      color: edgeMissingColor(), roughness: 0.72, metalness: 0, side: THREE.DoubleSide,
    });
  }
  return missingBase;
}

/** Базовый материал кромки (цвет из БД / текстура кромочной ленты). */
function edgeBaseFor(butt) {
  const mk = matKeyOf(butt);
  const color = edgeColorByMat.get(mk) || edgeFallbackOf(butt);
  const tex = edgeTexByMat.get(mk);
  const texSig = tex ? tex.sig : '';
  const key = mk + '\u0001' + color + '\u0001' + texSig;
  let m = edgeBaseCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : color, roughness: 0.72, metalness: 0, side: THREE.DoubleSide,
    });
    if (tex) {
      if (butt && butt.mat) applyPreset(m, butt.mat);
      const t = edgeTexCloneFor(tex.url, tex.tvw, tex.tvh);
      if (t && t.image) { m.map = t; m.needsUpdate = true; }
    }
    edgeBaseCache.set(key, m);
  }
  return m;
}

/**
 * Материал кромочной грани в режиме отображения (кэш). Базовый материал
 * (текстура/цвет) НЕ мутируется: для xray/tech/wire берётся производный клон,
 * поэтому общие материалы кромок безопасны между панелями.
 */
export function edgeSlotMaterial(base, mode, edgeColor) {
  if (!base) return base;
  if (!mode || mode === 'shade' || mode === 'edges') return base;
  let map = derivedCache.get(base);
  if (!map) { map = new Map(); derivedCache.set(base, map); }
  const key = mode + '|' + (edgeColor == null ? '' : String(edgeColor));
  let m = map.get(key);
  if (!m) {
    m = base.clone();
    if (mode === 'xray') {
      m.transparent = true; m.opacity = 0.35; m.depthWrite = false;
      m.depthTest = true; m.wireframe = false;
    } else if (mode === 'tech') {
      m.transparent = false; m.opacity = 1; m.depthWrite = true;
      m.depthTest = true; m.wireframe = false;
      if (m.color) m.color.set(TECH_FACE_COLOR);
      m.map = null;
    } else if (mode === 'wire') {
      m.transparent = false; m.opacity = 1; m.depthWrite = true;
      m.depthTest = true; m.wireframe = true;
      if (edgeColor != null && m.color) m.color.set(edgeColor);
    }
    m.needsUpdate = true;
    map.set(key, m);
  }
  return m;
}

// ── текстуры кромочных лент ────────────────────────────────────────────────
const edgeTexOrig = new Map();      // url → загруженный THREE.Texture (или pending с image=null)
const edgeTexPending = new Set();
const edgeTexFailed = new Set();
const edgeTexCallbacks = new Map(); // url → Set<fn> (перерисовать панели после загрузки)
const edgeTexEntries = new Map();   // url → Map<matKey, {mk, tvw, tvh}>
const edgeTexCloneCache = new Map(); // url|tvw|tvh → общий клон (repeat 1000/ширина)

function applyTextureEntriesForUrl(url) {
  const entries = edgeTexEntries.get(url);
  if (!entries) return false;
  let changed = false;
  for (const e of entries.values()) {
    const sig = url + '|' + e.tvw + '|' + e.tvh;
    const cur = edgeTexByMat.get(e.mk);
    if (!cur || cur.sig !== sig) {
      edgeTexByMat.set(e.mk, { url, tvw: e.tvw, tvh: e.tvh, sig });
      dropBaseCacheMatKey(e.mk);
      changed = true;
    }
  }
  return changed;
}

function edgeTexCloneFor(url, tvw, tvh) {
  const key = url + '|' + tvw + '|' + tvh;
  let c = edgeTexCloneCache.get(key);
  if (c && c.image) return c;
  const orig = edgeTexOrig.get(url);
  if (!orig || !orig.image) return null;
  if (!c) {
    c = orig.clone();
    c.userData.shared = true;
    c.repeat.set(1000 / tvw, 1000 / tvh);
    c.needsUpdate = true;
    edgeTexCloneCache.set(key, c);
  }
  return c;
}

// ── классификация геометрии панели по контуру ─────────────────────────────

/** Пересортировать треугольники: пласти (elem -1) → элементы 0..N; UV торцов. */
function classifyPanelGeometry(mesh, panel) {
  let geom = mesh.geometry;
  if (!geom || !geom.attributes || !geom.attributes.position) return false;
  if (geom.index) {
    const ng = geom.toNonIndexed();
    mesh.geometry = ng;
    try { geom.dispose(); } catch { /* уже */ }
    geom = ng;
  }
  const posAttr = geom.attributes.position;
  const pos = posAttr.array;
  const elems = (panel && panel.contour && panel.contour.elems) || [];
  const count = posAttr.count | 0;
  const triCount = Math.floor(count / 3);
  const { triEdge, along } = classifyEdgeTriangles(pos, elems, { tol: 0.4 });
  const elemCount = elems.length;
  const counts = new Int32Array(elemCount + 1);
  let hasEdge = false;
  for (let t = 0; t < triCount; t++) {
    const e = triEdge[t];
    if (e >= 0) { counts[e + 1]++; hasEdge = true; }
    else counts[0]++;
  }
  geom.userData = geom.userData || {};
  geom.clearGroups();
  if (!hasEdge) {
    geom.userData.edgeClassified = true;
    geom.userData.edgeFaceRange = { start: 0, count };
    geom.userData.edgeElemRanges = new Array(elemCount).fill(null);
    geom.userData.triEdge = triEdge;
    return true;
  }
  const starts = new Int32Array(elemCount + 1);
  for (let i = 1; i <= elemCount; i++) starts[i] = starts[i - 1] + counts[i - 1];
  const cur = starts.slice();
  const order = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const b = triEdge[t] >= 0 ? triEdge[t] + 1 : 0;
    order[cur[b]++] = t;
  }
  const faceCount = counts[0] * 3;
  const ranges = new Array(elemCount).fill(null);
  let cursor = faceCount;
  for (let e = 0; e < elemCount; e++) {
    const c = counts[e + 1] * 3;
    if (c > 0) { ranges[e] = { start: cursor, count: c }; cursor += c; }
  }
  const newTriEdge = new Int32Array(triCount);
  for (let nt = 0; nt < triCount; nt++) newTriEdge[nt] = triEdge[order[nt]];

  const oldAttrs = geom.attributes;
  const oldUv = oldAttrs.uv ? oldAttrs.uv.array : null;
  const names = Object.keys(oldAttrs);
  for (const name of names) {
    if (name === 'uv') continue;
    const attr = oldAttrs[name];
    const itemSize = attr.itemSize;
    const old = attr.array;
    const Ctor = old.constructor;
    const arr = new Ctor(old.length);
    for (let nt = 0; nt < triCount; nt++) {
      const ot = order[nt];
      for (let k = 0; k < 3; k++) {
        const src = (ot * 3 + k) * itemSize;
        const dst = (nt * 3 + k) * itemSize;
        for (let j = 0; j < itemSize; j++) arr[dst + j] = old[src + j];
      }
    }
    geom.setAttribute(name, new THREE.BufferAttribute(arr, itemSize, attr.normalized));
  }
  // UV: для торцов — (путь вдоль ребра / 1000, z / 1000), как у полосы.
  const uvArr = new Float32Array(count * 2);
  for (let nt = 0; nt < triCount; nt++) {
    const ot = order[nt];
    const e = triEdge[ot];
    for (let k = 0; k < 3; k++) {
      const vi = ot * 3 + k;
      const d = (nt * 3 + k) * 2;
      if (e >= 0) {
        uvArr[d] = along[vi] / 1000;
        uvArr[d + 1] = pos[vi * 3 + 2] / 1000;
      } else if (oldUv) {
        uvArr[d] = oldUv[vi * 2];
        uvArr[d + 1] = oldUv[vi * 2 + 1];
      }
    }
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geom.userData.edgeClassified = true;
  geom.userData.edgeFaceRange = { start: 0, count: faceCount };
  geom.userData.edgeElemRanges = ranges;
  geom.userData.triEdge = newTriEdge;
  return true;
}

// ── сборка групп/материалов панели по panel.butts ──────────────────────────
function findButt(panel, elem) {
  const butts = (panel && panel.butts) || [];
  let best = null;
  for (const b of butts) {
    if (!b || Number(b.elem) !== Number(elem)) continue;
    const ci = Number(b.cutIndex == null ? -1 : b.cutIndex);
    if (!best || ci === -1 || Number(best.cutIndex == null ? -1 : best.cutIndex) !== -1) best = b;
  }
  return best;
}

function rebuildPanelEdges(mesh, node) {
  if (!mesh || !node || !node.panel) return;
  const geom = mesh.geometry;
  if (!geom || !geom.userData || !geom.userData.edgeClassified) return;
  const faceRange = geom.userData.edgeFaceRange || { start: 0, count: geom.attributes.position.count };
  const ranges = geom.userData.edgeElemRanges || [];
  const mode = mesh.userData.edgeMode || 'shade';
  const edgeShow = mesh.userData.edgeShow !== false;
  const missingShow = mesh.userData.edgeMissingShow !== false;
  const hover = mesh.userData.edgeHover || null;
  const selected = !!mesh.userData.origMat;
  const faceDisplay = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const origFace = selected
    ? (Array.isArray(mesh.userData.origMat) ? mesh.userData.origMat[0] : mesh.userData.origMat)
    : faceDisplay;
  const slots = [faceDisplay];
  const slotBase = [null];
  const slotKey = new Map();
  const idxFor = (mat, base) => {
    let idx = slotKey.get(mat);
    if (idx === undefined) {
      idx = slots.length;
      slotKey.set(mat, idx);
      slots.push(mat);
      slotBase.push(base);
    }
    return idx;
  };
  const elemSlot = new Array(ranges.length).fill(0);
  let edgeCount = 0, missingCount = 0;
  if (edgeShow) {
    for (let elem = 0; elem < ranges.length; elem++) {
      const r = ranges[elem];
      if (!r || !r.count) continue;
      const butt = findButt(node.panel, elem);
      let base = null;
      if (butt) {
        base = edgeBaseFor(butt);
        edgeCount++;
      } else {
        missingCount++;
        if (missingShow) base = getMissingBase();
      }
      if (!base) continue;
      let disp = edgeSlotMaterial(base, mode, node.edgeColor);
      if (hover && Number(hover.elem) === elem && hover.mat) disp = hover.mat;
      if (disp !== faceDisplay) elemSlot[elem] = idxFor(disp, base);
    }
  }
  geom.clearGroups();
  if (slots.length > 1) {
    const groups = [];
    const push = (start, count, mi) => {
      if (!(count > 0)) return;
      const last = groups[groups.length - 1];
      if (last && last.start + last.count === start && last.materialIndex === mi) last.count += count;
      else groups.push({ start, count, materialIndex: mi });
    };
    if (faceRange.count > 0) push(faceRange.start, faceRange.count, 0);
    for (let elem = 0; elem < ranges.length; elem++) {
      const r = ranges[elem];
      if (!r || !r.count) continue;
      push(r.start, r.count, elemSlot[elem] || 0);
    }
    for (const g of groups) geom.addGroup(g.start, g.count, g.materialIndex);
  }
  const displayMat = slots.length > 1 ? slots : slots[0];
  mesh.material = displayMat;
  mesh.userData.edgeSlotBases = slots.length > 1 ? slotBase : null;
  mesh.userData.edgeCount = edgeCount;
  mesh.userData.edgeMissingCount = missingCount;
  if (selected) {
    const origSlots = slots.map((m, i) => i === 0
      ? origFace
      : edgeSlotMaterial(slotBase[i] || m, mode, node.edgeColor));
    mesh.userData.origMat = origSlots.length > 1 ? origSlots : origFace;
  }
  markRenderDirty();
}

function panelMeshesIn(group) {
  const out = [];
  if (!group) return out;
  const visit = (o) => {
    if (o.isMesh && o.userData && o.userData.panelEdges) out.push(o);
    if (o.children) for (const c of o.children) visit(c);
  };
  visit(group);
  return out;
}

/** Все панельные меши в группе (совместимость с прежним API). */
export function edgeLayerMeshes(group) { return panelMeshesIn(group); }

function findPanelMesh(obj, node) {
  if (!obj) return null;
  if (obj.isMesh && obj.userData && obj.userData.node === node && obj.userData.node && obj.userData.node.panel) return obj;
  let found = null;
  if (obj.traverse) obj.traverse(o => {
    if (!found && o.isMesh && o.userData && o.userData.node === node && o.userData.node && o.userData.node.panel) found = o;
  });
  return found;
}

/**
 * Подготовить/перекрасить кромки панельного меша (вызывается при сборке узла
 * и после замены геометрии BREP/экструзии).
 */
export function preparePanelEdges(mesh, node, opts = {}) {
  if (!mesh || !node || !node.panel) return null;
  mesh.userData.panelEdges = true;
  if (mesh.userData.edgeShow === undefined) mesh.userData.edgeShow = opts.edgeShow !== false;
  if (mesh.userData.edgeMissingShow === undefined) mesh.userData.edgeMissingShow = opts.edgeMissingShow !== false;
  if (!mesh.userData.edgeMode) mesh.userData.edgeMode = 'shade';
  const geom = mesh.geometry;
  if (!geom || !geom.userData || !geom.userData.edgeClassified) {
    if (!classifyPanelGeometry(mesh, node.panel)) return null;
  }
  rebuildPanelEdges(mesh, node);
  return mesh;
}

/** Точечно обновить кромки у узла (без пересборки BREP). */
export function refreshEdgeLayer(obj, node, visible = true) {
  if (!obj || !node || !node.panel) return null;
  const mesh = findPanelMesh(obj, node);
  if (!mesh) return null;
  mesh.userData.edgeShow = !!visible;
  return preparePanelEdges(mesh, node);
}

/** Красить кромки по актуальной БД материалов (имя+артикул). */
export function applyEdgeColors(group, db) {
  if (!group || !db) return 0;
  const panels = panelMeshesIn(group);
  let n = 0, changed = false;
  for (const mesh of panels) {
    const node = mesh.userData.node;
    if (!node || !node.panel) continue;
    for (const b of (node.panel.butts || [])) {
      if (!b || !b.mat) continue;
      const mk = matKeyOf(b);
      const m = edgeMaterialByName(db, b.mat, b.matArt);
      const color = (m && m.color) || edgeFallbackColor();
      if (edgeColorByMat.get(mk) !== color) {
        edgeColorByMat.set(mk, color);
        dropBaseCacheMatKey(mk);
        changed = true;
      }
      n++;
    }
  }
  if (changed) for (const mesh of panels) rebuildPanelEdges(mesh, mesh.userData.node);
  return n;
}

/**
 * Текстуры кромочных лент из карты материалов: у торцов с UV подменяется
 * цвет материалом с map. Асинхронно, fire-and-forget.
 */
export async function applyEdgeTextures(group, onLoad) {
  if (!group) return 0;
  let map;
  try { map = await loadMaterialMap(); } catch { return 0; }
  if (!map || !map.byName || !map.byName.size) return 0;
  const panels = panelMeshesIn(group);
  const matKeys = new Map(); // matKey → butt
  for (const mesh of panels) {
    const node = mesh.userData.node;
    if (!node || !node.panel) continue;
    for (const b of (node.panel.butts || [])) {
      if (!b || !b.mat) continue;
      const mk = matKeyOf(b);
      if (!matKeys.has(mk)) matKeys.set(mk, b);
    }
  }
  const byUrl = new Map(); // url → [{mk, tvw, tvh}]
  for (const [mk, b] of matKeys) {
    let r = { url: null, texW: null, texH: null };
    try { r = resolveMaterial(map, b.mat); } catch { /* фолбэк — цвет */ }
    if (!r || !r.url) continue;
    const tvw = r.texW || 1000, tvh = r.texH || 1000;
    const arr = byUrl.get(r.url) || [];
    arr.push({ mk, tvw, tvh });
    byUrl.set(r.url, arr);
  }
  if (!byUrl.size) return 0;
  const blobUrl = new Map();
  await Promise.all([...byUrl.keys()].map(async (u) => blobUrl.set(u, await textureUrlSoft(u))));
  // регистрируем соответствие url → материалы (для применения после load)
  for (const [url, entries] of byUrl) {
    let em = edgeTexEntries.get(url);
    if (!em) { em = new Map(); edgeTexEntries.set(url, em); }
    for (const e of entries) em.set(e.mk, e);
  }
  const repaint = () => {
    for (const mesh of panels) {
      if (mesh.userData && mesh.userData.panelEdges && mesh.geometry && mesh.geometry.userData.edgeClassified) {
        rebuildPanelEdges(mesh, mesh.userData.node);
      }
    }
    if (onLoad) onLoad();
  };
  let n = 0;
  let changedNow = false;
  for (const [url, entries] of byUrl) {
    n += entries.length;
    if (edgeTexFailed.has(url)) continue;
    const orig = edgeTexOrig.get(url);
    if (orig && orig.image) {
      if (applyTextureEntriesForUrl(url)) changedNow = true;
      continue;
    }
    let cbs = edgeTexCallbacks.get(url);
    if (!cbs) { cbs = new Set(); edgeTexCallbacks.set(url, cbs); }
    cbs.add(repaint);
    if (edgeTexPending.has(url)) continue;
    edgeTexPending.add(url);
    const loader = new THREE.TextureLoader();
    const tex = loader.load(blobUrl.get(url) || url, () => {
      edgeTexPending.delete(url);
      applyTextureEntriesForUrl(url);
      const list = edgeTexCallbacks.get(url);
      edgeTexCallbacks.delete(url);
      if (list) for (const fn of list) { try { fn(); } catch { /* панель могла умереть */ } }
    }, undefined, () => {
      edgeTexPending.delete(url);
      edgeTexFailed.add(url);
      edgeTexCallbacks.delete(url);
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    edgeTexOrig.set(url, tex);
  }
  if (changedNow) repaint();
  return n;
}

/** Видимость торцов-кромок (группы материалов на панели). */
export function setEdgeLayerVisible(group, on) {
  let n = 0;
  for (const mesh of panelMeshesIn(group)) {
    const node = mesh.userData.node;
    if (!node || !node.panel) continue;
    mesh.userData.edgeShow = !!on;
    if (!mesh.geometry.userData.edgeClassified) {
      if (!classifyPanelGeometry(mesh, node.panel)) continue;
    }
    rebuildPanelEdges(mesh, node);
    n += mesh.userData.edgeCount || 0;
  }
  return n;
}

/** Видимость ТОЛЬКО индикации торцов без кромки (красным). */
export function setMissingEdgesVisible(group, on) {
  let n = 0;
  for (const mesh of panelMeshesIn(group)) {
    const node = mesh.userData.node;
    if (!node || !node.panel) continue;
    mesh.userData.edgeMissingShow = !!on;
    if (!mesh.geometry.userData.edgeClassified) {
      if (!classifyPanelGeometry(mesh, node.panel)) continue;
    }
    rebuildPanelEdges(mesh, node);
    n += mesh.userData.edgeMissingCount || 0;
  }
  return n;
}

/** Подсветка торца под кистью: только эта грань получает hover-материал. */
export function setEdgeHover(mesh, elem, mat) {
  if (!mesh || !mesh.userData.panelEdges) return;
  if (elem == null || !mat) mesh.userData.edgeHover = null;
  else mesh.userData.edgeHover = { elem: Number(elem), mat };
  rebuildPanelEdges(mesh, mesh.userData.node);
}

/** Индекс элемента контура по faceIndex из Raycaster (или -1). */
export function edgeElemAtHit(mesh, faceIndex) {
  const g = mesh && mesh.geometry;
  const tri = g && g.userData && g.userData.triEdge;
  if (!tri || faceIndex == null) return -1;
  const e = tri[faceIndex];
  return e === undefined ? -1 : e;
}

/** Описание кромки элемента (как userData.edge прежних полос). */
export function edgeInfoAt(mesh, elem) {
  const node = mesh && mesh.userData && mesh.userData.node;
  if (!node || !node.panel) return null;
  const panel = node.panel;
  const butt = findButt(panel, elem);
  const el = panel.contour && panel.contour.elems && panel.contour.elems[elem];
  const ci = butt && butt.cutIndex != null ? Number(butt.cutIndex) : -1;
  return {
    elem: Number(elem),
    cutIndex: ci,
    key: Number(elem) + '/' + ci,
    length: +(butt && Number(butt.len) > 0 ? Number(butt.len) : edgeElemLength(el)).toFixed(2),
    width: Number(butt && butt.width) || 0,
    missing: !butt,
    mat: (butt && butt.mat) || '',
    matArt: (butt && butt.matArt) || '',
  };
}

/** Сброс кэшей материалов (тема/БД/тесты). */
export function resetEdgeMaterials() {
  for (const m of edgeBaseCache.values()) m.dispose();
  edgeBaseCache.clear();
  for (const t of edgeTexCloneCache.values()) t.dispose();
  edgeTexCloneCache.clear();
  for (const t of edgeTexOrig.values()) t.dispose();
  edgeTexOrig.clear();
  edgeTexPending.clear();
  edgeTexFailed.clear();
  edgeTexCallbacks.clear();
  edgeTexEntries.clear();
  edgeColorByMat.clear();
  edgeTexByMat.clear();
  if (missingBase) { missingBase.dispose(); missingBase = null; }
  missingColor = null;
}
