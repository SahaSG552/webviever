/**
 * viewstate.js — ЕДИНЫЙ ПРИМЕНИТЕЛЬ ВИЗУАЛЬНОГО СОСТОЯНИЯ (§render3d-plan R1).
 *
 * Единственное место, где решается «как выглядит объект сцены». Раньше в
 * материалы писали несколько «хозяев» (applyViewMode, рентген-проход,
 * highlight, wireColorLive, ghost 2D-режима), причём некоторые мутировали
 * ОБЩИЕ материалы (выделения, каркаса фурнитуры) — из-за этого выделение
 * «залипало» после рентгена, каркасы оставались полупрозрачными, клоны
 * материалов не освобождались.
 *
 * Правила модуля:
 *   1. Общий материал (селект по режиму, каркас выделения, кэши рёбер) НИКОГДА
 *      не мутируется состоянием отдельного объекта. Покрытие рентгена живёт в
 *      ПЕР-МЕШЕВОМ клоне (userData.selCoverMat) и освобождается при выходе из
 *      xray / снятии выделения / смене режима.
 *   2. Смена режима сбрасывает общие материалы (resetSelectionMaterials) и
 *      переприменяет стиль ко всей сцене одним проходом (applySceneState).
 *   3. Свойства материала пишутся только при реальном изменении (writeIfDiff)
 *      — лишние needsUpdate не дёргают шейдерный кэш.
 *
 * Модуль импортирует three и чистые viewmodes/xray; node-тесты гоняют его на
 * duck-typed материалах (tools/viewstate.test.mjs).
 */

import * as THREE from 'three';
import {
  MODE_STYLE, edgePlan, SEL_EDGE_COLOR, modeMaterialProps,
  kindOfSceneObject, kindOfNode, NODE_KIND, TECH_FACE_COLOR,
} from './viewmodes.js';
import { xrayMaterialState, applyXrayMaterial } from './xray.js';
import { frameSelectionMaterial, resetFrameSelectionMaterial } from './furn/view.js';
import { edgeSlotMaterial } from './edge-view.js';
import { markFurnitureLinesStateDirty } from './furn/line-batch.js';
import { markDraftLinesStateDirty } from './draft-batch.js';

// ─────────────────────── материалы выделения (по режиму) ───────────────────────

/** Базовый материал выделения = заливка режима «Заливка». */
export const HIGHLIGHT = new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x225577, roughness: 0.4 });

const selMats = new Map();

/** Материал выделения режима (кэш по имени; 'shade' → HIGHLIGHT). */
export function selectionMaterial(mode) {
  const name = (mode && MODE_STYLE[mode]) ? mode : 'shade';
  if (name === 'shade') return HIGHLIGHT;
  let m = selMats.get(name);
  if (!m) {
    const st = MODE_STYLE[name].sel;
    m = new THREE.MeshStandardMaterial({
      color: st.color,
      emissive: st.emissive || 0x000000,
      roughness: st.roughness === undefined ? 0.4 : st.roughness,
      metalness: st.metalness || 0,
    });
    m.wireframe = !!st.wireframe;
    m.transparent = !!st.transparent;
    m.opacity = st.opacity === undefined ? 1 : st.opacity;
    m.depthWrite = st.depthWrite === undefined ? true : !!st.depthWrite;
    selMats.set(name, m);
  }
  return m;
}

/**
 * Сбросить общие материалы выделения под текущие MODE_STYLE.
 * Вызывается при СМЕНЕ РЕЖИМА: материалы режима могли быть мутированы
 * состоянием покрытия (историческая причина «залипания» после рентгена).
 */
export function resetSelectionMaterials() {
  for (const m of selMats.values()) m.dispose();
  selMats.clear();
  resetFrameSelectionMaterial();
}

// ─────────────────────── чертёжные узлы: материал выделения ───────────────────────

export const DRAFT_SEL_COLOR = 0x8fd8ff;

/** Свой материал выделения чертёжного узла (кэш в userData.selMat). */
export function draftSelMaterial(obj) {
  if (obj.userData.selMat) return obj.userData.selMat;
  const base = obj.userData.draftMat || obj.material;
  const m = base.clone();
  if (m.color) m.color.set(DRAFT_SEL_COLOR);
  m.opacity = 1;
  m.transparent = false;
  obj.userData.selMat = m;
  return m;
}

// ─────────────────────── рёбра: материалы и построение ───────────────────────

const edgeMat = new THREE.LineBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.55 });

const perEdgeMats = new Map();
function perEdgeMat(hex) {
  let mt = perEdgeMats.get(hex);
  if (!mt) {
    mt = new THREE.LineBasicMaterial({ color: new THREE.Color(hex), transparent: true, opacity: 0.9 });
    perEdgeMats.set(hex, mt);
  }
  return mt;
}

// рёбра для рентгена: читают z-буфер, но не пишут — иначе пунктир GreaterDepth
// совпадает с z сплошных рёбер и никогда не проходит
const xEdgeMats = new Map();
function xEdgeMat(hex) {
  let mt = xEdgeMats.get(hex || 'def');
  if (!mt) {
    mt = new THREE.LineBasicMaterial({ color: hex ? new THREE.Color(hex) : new THREE.Color(0x0a0a0a), transparent: true, opacity: 0.9, depthTest: true, depthWrite: false });
    xEdgeMats.set(hex || 'def', mt);
  }
  return mt;
}

let selEdgeMatCache = null;
function selEdgeMat() {
  if (!selEdgeMatCache) {
    selEdgeMatCache = new THREE.LineBasicMaterial({
      color: SEL_EDGE_COLOR, transparent: true, opacity: 0.95,
      depthTest: true, depthWrite: false,
    });
  }
  return selEdgeMatCache;
}

// Скрытые рёбра считаются ОДНОЙ геометрией (lineDistance в атрибутах) —
// LineDashedMaterial рисует пунктир шейдером. Раньше dashedSegsFromEdges
// расписывал каждое ребро в десятки отрезков dash/gap: на 1000 панелей в xray
// это миллионы вершин и секунды на переключение режима.
const hiddenEdgeMats = new Map();
function hiddenEdgeMat(hex) {
  const key = hex === undefined || hex === null ? 0x9aa3ad : hex;
  let m = hiddenEdgeMats.get(key);
  if (!m) {
    m = new THREE.LineDashedMaterial({
      color: key, dashSize: 10, gapSize: 7, scale: 1,
      transparent: true, opacity: 0.9,
      depthTest: true, depthFunc: THREE.GreaterDepth, depthWrite: false,
    });
    hiddenEdgeMats.set(key, m);
  }
  return m;
}
function ensureLineDistances(geo) {
  if (geo.attributes.lineDistance) return;
  const pos = geo.attributes.position;
  if (!pos) return;
  const dist = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 2) {
    const dx = pos.getX(i + 1) - pos.getX(i);
    const dy = pos.getY(i + 1) - pos.getY(i);
    const dz = pos.getZ(i + 1) - pos.getZ(i);
    dist[i] = i === 0 ? 0 : dist[i - 1];
    dist[i + 1] = dist[i] + Math.hypot(dx, dy, dz);
  }
  geo.setAttribute('lineDistance', new THREE.BufferAttribute(dist, 1));
}

/** Пунктир без LineDashedMaterial: подотрезки dash/gap, красим LineBasic. */
export function dashedSegsFromEdges(srcGeo, dash, gap) {
  const pos = srcGeo.attributes.position;
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 2) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    const len = a.distanceTo(b);
    if (!(len > 1e-6)) continue;
    let t = 0;
    while (t < len) {
      const t2 = Math.min(t + dash, len);
      out.push(a.clone().lerp(b, t / len), a.clone().lerp(b, t2 / len));
      t = t2 + gap;
    }
  }
  return new THREE.BufferGeometry().setFromPoints(out);
}

/**
 * Кэш EdgesGeometry (§render3d-plan R4): EdgesGeometry дорога (перебор всех
 * рёбер + угол 25°), а refreshMeshEdges вызывается на каждую смену режима и
 * смену выделения. Ключ — uuid исходной геометрии; солидный и пунктирный
 * слои переиспользуются. Живёт до disposeEdgesCache() (пересборка/закрытие
 * модели — геометрия меша умерла вместе с uuid).
 */
const edgesGeoCache = new Map(); // geometry.uuid → { solid, dash }

/** Тумблер «Быстрый» (§render3d-plan R4): рёбра не строятся вовсе. */
let fastEdges = false;
export function setFastEdges(v) { fastEdges = !!v; }

/** Сбросить кэш рёбер (пересборка/закрытие модели). */
export function disposeEdgesCache() {
  for (const { solid, dash } of edgesGeoCache.values()) {
    solid.dispose();
    if (dash && dash !== solid) dash.dispose();
  }
  edgesGeoCache.clear();
}

/** Выбросить из кэша рёбер записи исходных геометрий объекта (он.dispose-ится). */
export function dropEdgesCacheFor(obj) {
  obj.traverse(d => {
    const uuid = d.geometry && d.geometry.uuid;
    if (!uuid) return;
    const rec = edgesGeoCache.get(uuid);
    if (rec) { rec.solid.dispose(); if (rec.dash && rec.dash !== rec.solid) rec.dash.dispose(); edgesGeoCache.delete(uuid); }
  });
}

/**
 * Рёбра меша — по правилам режима (src/viewmodes.js → edgePlan).
 * Перестраивает LineSegments-слои mesh.userData.edges / edgesDash.
 */
export function refreshMeshEdges(mesh, mode) {
  for (const k of ['edges', 'edgesDash']) {
    const e = mesh.userData[k];
    if (e) mesh.remove(e);
    mesh.userData[k] = null;
  }
  // геометрии и материалы снятых слоёв НЕ dispose-им: они в кэше (см. выше)
  const n = mesh.userData.node;
  // рёбра — для ВСЕХ объёмных узлов (тела, фурнитура, блоки), не только панелей
  const withEdges = n && kindOfNode(n) === NODE_KIND.SOLID;
  if (!withEdges || fastEdges) return;
  const selected = !!mesh.userData.origMat;
  const plan = edgePlan(mode, selected, n.edgeColor);
  if (!plan.solid) return;
  let cached = edgesGeoCache.get(mesh.geometry.uuid);
  if (!cached) {
    cached = { solid: new THREE.EdgesGeometry(mesh.geometry, 25), dash: null };
    edgesGeoCache.set(mesh.geometry.uuid, cached);
  }
  // perf3d(c): пунктир считаем ЛЕНИВО — только когда план реально скрытый
  // (xray/tech). В 'edges'/'wire' dashedSegs — чистая трата на каждый меш.
  const eGeo = cached.solid;
  const mat = (mode === 'xray')
    ? xEdgeMat(plan.color)
    : (selected ? selEdgeMat() : (n.edgeColor ? perEdgeMat(n.edgeColor) : edgeMat));
  const eg = new THREE.LineSegments(eGeo, mat);
  // локальный трансформ рёбер всегда единичный — не пересчитывать матрицу
  // на каждом кадре (scene.updateMatrixWorld ходит по всем линиям сцены)
  eg.matrixAutoUpdate = false;
  eg.updateMatrix();
  mesh.add(eg);
  mesh.userData.edges = eg;
  if (plan.hidden) {
    // Та же геометрия рёбер + lineDistance (один раз на геометрию), пунктир
    // рисует шейдер LineDashedMaterial. Кэш dash сохраняем для тестов/совместимости.
    if (!cached.dash) {
      ensureLineDistances(eGeo);
      cached.dash = eGeo;
    }
    const dg = new THREE.LineSegments(cached.dash, hiddenEdgeMat(plan.hiddenColor));
    dg.matrixAutoUpdate = false;
    dg.updateMatrix();
    mesh.add(dg);
    mesh.userData.edgesDash = dg;
  }
}

// ─────────────────────── применение состояния ───────────────────────

/** Записать свойство материала только при реальном изменении. */
function setIf(mat, key, value) {
  if (mat[key] !== value) mat[key] = value;
}

/**
 * Свойства режима на материал — с дифф-гвардом: needsUpdate ставится только
 * когда что-то реально изменилось (частые проходы рентгена не дёргают
 * шейдерный кэш всех материалов сцены).
 */
function applyPropsGuarded(mat, props) {
  if (!mat || !props) return mat;
  let changed = false;
  const w = (key, value) => { if (mat[key] !== value) { mat[key] = value; changed = true; } };
  w('wireframe', !!props.wireframe);
  w('transparent', !!props.transparent);
  w('opacity', props.opacity === undefined ? 1 : props.opacity);
  w('depthWrite', !!props.depthWrite);
  w('depthTest', props.depthTest !== false);
  if ('colorWrite' in mat && props.colorWrite !== undefined) w('colorWrite', !!props.colorWrite);
  if (changed) mat.needsUpdate = true;
  return mat;
}

/**
 * Освободить пер-мешевый клон покрытия рентгена (если был).
 */
export function disposeSelCover(o) {
  const m = o.userData && o.userData.selCoverMat;
  if (m) {
    m.dispose();
    o.userData.selCoverMat = null;
  }
}

/**
 * Освободить материалы умирающего поддерева (perf3d(d)): закрытие/переоткрытие
 * модели и точечные пересборки раньше диспозили только геометрии — per-node
 * клоны (edgeColor, draft, tex, пунктир, покрытие, hover) текли в GPU.
 * Каждый материал диспозится ОДИН раз (Set): общие кэшированные материалы
 * после dispose() переинициализируются three при следующем рендере, поэтому
 * dispose общего материала соседа безопасен. userData.baseMat НЕ трогаем —
 * это общий материал из кэша build.js, а не per-node клон. Текстуру-клон
 * (texMat) диспозим вместе с материалом; исходник в texCache не трогаем.
 * @returns {number} сколько материалов освобождено
 */
export function disposeSubtreeMaterials(root) {
  if (!root || !root.traverse) return 0;
  const seen = new Set();
  let n = 0;
  const kill = (m) => {
    if (m && !seen.has(m)) { seen.add(m); if (m.dispose) m.dispose(); n++; }
  };
  root.traverse(o => {
    const ud = o.userData || {};
    if (ud.selCoverMat) { kill(ud.selCoverMat); ud.selCoverMat = null; }
    if (ud.selMat) { kill(ud.selMat); ud.selMat = null; }
    if (ud.hoverMat) { kill(ud.hoverMat); delete ud.hoverMat; delete ud.hoverBase; }
    if (ud.draftMat) { kill(ud.draftMat); ud.draftMat = null; }
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m && !(m.userData && m.userData.shared)) kill(m);
      if ((ud.texMat || ud.edgeTex) && m && m.map && m.map.dispose) {
        // общие клоны текстур (texCloneCache/edgeTexCloneCache) переживают
        // точечную пересборку узла — иначе соседние панели/кромки потеряли бы
        // GPU-текстуру и перезагружали её заново
        if (!(m.map.userData && m.map.userData.shared)) m.map.dispose();
      }
    }
  });
  return n;
}

/** Каркас фурнитуры в выделении остаётся каркасом (свой материал). */
function applyFrameSelection(o, ctx) {
  o.material = frameSelectionMaterial();
  return o.material;
}

/** Перекрасить материал ЛИЦА панели/обычного меша по режиму (как раньше). */
function applyFaceMatState(o, ud, mt, ctx) {
  const mode = ctx.mode;
  const kind = kindOfSceneObject(o);
  applyPropsGuarded(mt, modeMaterialProps(mode, kind));
  // технический режим: гасим текстуру (map) — ч/б вид без полотна БД.
  // Общий материал texMatCache нельзя мутировать (иначе map пропадёт у других
  // панелей при удалении первой): подменяем на baseMat или клон.
  if (mode === 'tech') {
    if (mt.map && !ud.techMap) {
      if (mt.userData && mt.userData.shared) {
        ud.techTexMat = mt;
        mt = ud.baseMat || mt.clone();
        if (mt.map) { mt = mt.clone(); mt.map = null; }
      } else {
        ud.techMap = mt.map;
        mt.map = null;
        mt.needsUpdate = true;
      }
    }
  } else if (ud.techTexMat) {
    mt = ud.techTexMat;
    delete ud.techTexMat;
  } else if (ud.techMap) {
    mt.map = ud.techMap; delete ud.techMap; mt.needsUpdate = true;
  }
  if (mt.color) {
    // базовый цвет детали снимаем ДО перекраски режимом; флаг ud.modeColored
    // означает «цвет сейчас перекрашен режимом (wire/tech)»
    if (!ud.modeColored) ud.baseColor = mt.color.getHex();
    if (mode === 'tech') {
      ud.modeColored = true;
      mt.color.set(TECH_FACE_COLOR);
    } else if (mode === 'wire') {
      const n = ud.node;
      // материал из ОБЩЕГО кэша (§R4): свой edgeColor — только через клон
      if (n && n.edgeColor && !ud.ownMat) { mt = mt.clone(); ud.ownMat = true; }
      ud.modeColored = true;
      mt.color.set(n && n.edgeColor ? n.edgeColor : (ud.baseColor !== undefined ? ud.baseColor : mt.color.getHex()));
    } else {
      if (ud.modeColored) {
        mt.color.set(ud.baseColor !== undefined ? ud.baseColor : mt.color.getHex());
        ud.modeColored = false;
      }
    }
  }
  return mt;
}

/** Применить визуальное состояние к одному объекту сцены.
 * Возвращает материал, назначенный объекту (или null — не трогали).
 */
function applyObjectState(o, ctx) {
  const ud = o.userData;
  if (ud.op || ud.issue) return null;               // оверлеи живут своими материалами
  if (ud.holeBody) return null;                     // тело сверления — только рёбра, материал не трогаем
  if (ud.furnitureFrame) {
    // каркасы фурнитуры: у выделения — свой материал; прочие не трогаем
    if (ud.origMat) return applyFrameSelection(o, ctx);
    return null;
  }
  const mode = ctx.mode;
  if (ud.panelEdges) ud.edgeMode = mode;
  const selected = !!ud.origMat;
  const isArr = Array.isArray(o.material);
  const edgeColor = ud.node && ud.node.edgeColor;

  if (selected && ud.draft) {
    o.material = draftSelMaterial(o);
    return o.material;
  }

  const covered = ctx.covered ? ctx.covered.has(o) : false;

  if (selected) {
    const base = selectionMaterial(mode);
    let face = base;
    if (covered) {
      // покрытие рентгена — только в ПЕР-МЕШЕВОМ клоне: общий материал
      // выделения не должен «помнить» скрытое состояние
      let m = ud.selCoverMat;
      if (!m) { m = base.clone(); ud.selCoverMat = m; }
      applyXrayMaterial(m, xrayMaterialState('xray', { hidden: true, selected: true }));
      face = m;
    } else {
      disposeSelCover(o);
    }
    if (isArr) {
      const arr = o.material;
      const bases = ud.edgeSlotBases || [];
      const out = [face];
      for (let i = 1; i < arr.length; i++) {
        const baseEdge = bases[i] || arr[i];
        out.push(edgeSlotMaterial(baseEdge, mode, edgeColor));
      }
      o.material = out;
      // origMat (для снятия выделения) обновляем на текущий режим по кромкам
      if (Array.isArray(ud.origMat)) {
        const origOut = ud.origMat.slice();
        for (let i = 1; i < origOut.length; i++) {
          const baseEdge = bases[i] || origOut[i];
          origOut[i] = edgeSlotMaterial(baseEdge, mode, edgeColor);
        }
        ud.origMat = origOut;
      }
      return out;
    }
    o.material = face;
    return face;
  }

  // не выделен
  disposeSelCover(o);
  let mt = o.material;
  if (!mt) return null;
  if (isArr) {
    const arr = mt;
    const out = [applyFaceMatState(o, ud, arr[0], ctx)];
    const bases = ud.edgeSlotBases || [];
    for (let i = 1; i < arr.length; i++) {
      const baseEdge = bases[i] || arr[i];
      out.push(edgeSlotMaterial(baseEdge, mode, edgeColor));
    }
    o.material = out;
    if (ctx.refreshEdges && o.isMesh) refreshMeshEdges(o, mode);
    return out;
  }
  mt = applyFaceMatState(o, ud, mt, ctx);
  if (o.material !== mt) o.material = mt;
  if (ctx.refreshEdges && o.isMesh) refreshMeshEdges(o, mode);
  return mt;
}

/**
 * Применить визуальное состояние ко всей сцене ОДНИМ проходом.
 *
 * @param {Object3D} group корень модели (st.modelGroup)
 * @param {object} ctx
 *   mode          — режим отображения ('shade'|'edges'|'wire'|'xray')
 *   covered       — Set мешей, перекрытых в рентгене (для выделения);
 *                   без поля — покрытия нет (выход из xray освобождает клоны)
 *   refreshEdges  — перестроить слои рёбер (только при смене режима)
 * @returns {number} сколько объектов обработано
 */
export function applySceneState(group, ctx) {
  if (!group) return 0;
  let n = 0;
  group.traverse(o => {
    if (applyObjectState(o, ctx) !== null) n++;
  });
  markFurnitureLinesStateDirty();
  markDraftLinesStateDirty();
  return n;
}

let prewarmToken = 0;
/**
 * Фоновый прогрев кэша EdgesGeometry порциями по budgetMs, чтобы первое
 * переключение в режим «С рёбрами» не блокировало главный поток.
 */
export function prewarmEdgesCache(group, opts = {}) {
  const token = ++prewarmToken;
  if (!group || fastEdges) return () => {};
  const budgetMs = opts.budgetMs || 6;
  const isPaused = opts.isPaused || (() => false);
  const geos = [];
  const seen = new Set();
  group.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    const n = o.userData && o.userData.node;
    if (!n || kindOfNode(n) !== NODE_KIND.SOLID) return;
    const g = o.geometry;
    if (!seen.has(g.uuid) && !edgesGeoCache.has(g.uuid)) {
      seen.add(g.uuid);
      geos.push(g);
    }
  });
  if (!geos.length) return () => {};
  let idx = 0;
  const schedule = (typeof requestIdleCallback === 'function')
    ? (fn) => requestIdleCallback(fn, { timeout: 120 })
    : (fn) => setTimeout(fn, 16);
  const step = () => {
    if (token !== prewarmToken || fastEdges) return;
    if (isPaused()) { schedule(step); return; }
    const t0 = performance.now();
    while (idx < geos.length && (performance.now() - t0) < budgetMs) {
      const g = geos[idx++];
      if (g && !edgesGeoCache.has(g.uuid)) {
        try { edgesGeoCache.set(g.uuid, { solid: new THREE.EdgesGeometry(g, 25), dash: null }); } catch {}
      }
    }
    if (idx < geos.length) schedule(step);
  };
  schedule(step);
  return () => { if (token === prewarmToken) prewarmToken++; };
}

/**
 * Переприменить состояние к выделенным мешам (после рентген-пересчёта).
 * Дешевле полного прохода: покрытие меняет только выделение.
 */
export function applySelectedState(group, ctx) {
  if (!group) return;
  group.traverse(o => {
    if (o.userData && o.userData.origMat) applyObjectState(o, ctx);
  });
}

// ─────────────────────────── hover (prehighlight) ───────────────────────────
//
// Подсветка объекта под курсором: клон материала узла с лёгким emissive.
// Клон — чтобы не мутировать материал узла (в R4 материалы станут общими);
// живёт ровно один — на объекте под курсором.

const HOVER_EMISSIVE = 0x17334a;
let hoverTarget = null;

/** Пройти мешы/линии узла (сам объект или его поддерево). */
function eachVisual(obj, fn) {
  if (!obj) return;
  if (obj.isMesh || obj.isLine) fn(obj);
  if (obj.traverse) obj.traverse(o => { if ((o.isMesh || o.isLine) && o !== obj) fn(o); });
}

function hoverMesh(m) {
  // perf3d(b): линии клонировать бессмысленно (emissive у LineBasic нет),
  // кромочные полосы — не тело узла; клон только на меши тела.
  if (!m.isMesh || m.userData.edge || m.userData.edgeLayer) return;
  if (m.userData.op || m.userData.issue || m.userData.origMat) return;
  if (m.userData.holeBody) return;   // тело сверления не подсвечиваем плоскостью
  if (m.userData.hoverMat) return;
  const base = m.material;
  if (!base) return;
  if (Array.isArray(base)) {
    // панель с кромками: подсвечиваем только лицо, кромки не трогаем
    if (!base[0]) return;
    const mat = base[0].clone();
    if (mat.emissive) mat.emissive.set(HOVER_EMISSIVE);
    m.userData.hoverBase = base;
    m.userData.hoverMat = mat;
    m.material = [mat, ...base.slice(1)];
    return;
  }
  const mat = base.clone();
  if (mat.emissive) mat.emissive.set(HOVER_EMISSIVE);
  m.userData.hoverBase = base;
  m.userData.hoverMat = mat;
  m.material = mat;
}

/**
 * Назначить hover-подсветку узлу (группа/меш). Выделенный не ховерится.
 * @returns {boolean} true — объект сменился
 */
export function setHoverObject(obj) {
  if (hoverTarget === obj) return false;
  clearHoverObject();
  if (!obj || obj.userData.origMat) return false;
  hoverTarget = obj;
  eachVisual(obj, hoverMesh);
  return true;
}

/** Снять hover-подсветку. @returns {boolean} true — был снят */
export function clearHoverObject() {
  if (!hoverTarget) return false;
  const t = hoverTarget;
  hoverTarget = null;
  eachVisual(t, m => {
    if (m.userData.hoverMat) {
      m.material = m.userData.hoverBase;
      m.userData.hoverMat.dispose();
      delete m.userData.hoverMat;
      delete m.userData.hoverBase;
    }
  });
  return true;
}

/** Объект под курсором (для сброса при пересборке сцены). */
export function currentHover() { return hoverTarget; }
