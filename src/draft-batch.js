/**
 * draft-batch.js — объединение чертёжных линий (userData.draft) в один draw call
 * на материал (по паттерну src/furn/line-batch.js).
 *
 * На MEBCOM1169 базовый слой чертежа (draftBase: limits/line3d/auxline) даёт
 * 1049 отдельных LineSegments и 1049 draw calls. Батч сливает видимые
 * невыделенные линии в один LineSegments на материал под modelGroup; исходники
 * остаются в дереве и сцене (visible, userData.node, raycast на слое 5),
 * а на рендер попадает только батч на слое 0.
 */
import * as THREE from 'three';

const BATCH_LAYER = 5;

let generation = 0;
let transformsDirty = false;
let stateDirty = true;
const states = new WeakMap();

/** Сообщить, что состав чертёжных линий изменился (пересобрать батч). */
export function markDraftLinesChanged() { generation++; stateDirty = true; }

/** Сообщить, что трансформы узлов сдвинулись. */
export function markDraftLinesMoved() { transformsDirty = true; }

/** Сообщить, что видимость или выделение/материал чертёжных линий изменились. */
export function markDraftLinesStateDirty() { stateDirty = true; }

function effectiveVisible(obj, root) {
  if (obj.userData && obj.userData.origMat) return false; // выделенные рисуются своим объектом
  const mat = obj.material;
  if (mat && !Array.isArray(mat) && mat.visible === false) return false;
  let o = obj;
  for (; o && o !== root; o = o.parent) {
    if (o.visible === false) return false;
  }
  return o === root;
}

function collectLocal(geo) {
  const pos = geo && geo.attributes && geo.attributes.position;
  if (!pos || !pos.array) return null;
  const idx = geo.index;
  const count = idx ? idx.count : pos.count;
  if (!count) return null;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const vi = idx ? idx.getX(i) : i;
    out[i * 3] = pos.getX(vi);
    out[i * 3 + 1] = pos.getY(vi);
    out[i * 3 + 2] = pos.getZ(vi);
  }
  return { out, count };
}

const _m = new THREE.Matrix4();

function writeRange(rec, mat4, dst) {
  const src = rec.local;
  const e = mat4.elements;
  const m0 = e[0], m1 = e[1], m2 = e[2];
  const m4 = e[4], m5 = e[5], m6 = e[6];
  const m8 = e[8], m9 = e[9], m10 = e[10];
  const m12 = e[12], m13 = e[13], m14 = e[14];
  let di = rec.offset * 3;
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    dst[di++] = m0 * x + m4 * y + m8 * z + m12;
    dst[di++] = m1 * x + m5 * y + m9 * z + m13;
    dst[di++] = m2 * x + m6 * y + m10 * z + m14;
  }
}

function disposeGroup(group) {
  if (!group) return;
  if (group.parent) group.parent.remove(group);
  for (const ch of group.children) {
    if (ch.geometry) ch.geometry.dispose();
  }
}

function buildState(root, prev) {
  if (prev && prev.group) disposeGroup(prev.group);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const records = [];
  root.traverse(o => {
    if (!o.isLineSegments || !o.userData || !o.userData.draft || o.userData.draftBatch) return;
    if (o.userData.origMat) {
      // Выделенный чертёжный узел рисуется сам на слое 0
      o.layers.set(0);
      records.push({ obj: o, local: null, count: 0, active: false, mat: o.material, offset: 0, entry: null, last: null });
      return;
    }
    const loc = collectLocal(o.geometry);
    if (!loc) return;
    o.layers.set(BATCH_LAYER);
    const active = effectiveVisible(o, root);
    records.push({
      obj: o,
      local: loc.out,
      count: loc.count,
      active,
      mat: o.material,
      offset: 0,
      entry: null,
      last: null,
    });
  });

  const byMat = new Map();
  for (const r of records) {
    if (!r.active || !r.mat) continue;
    const bk = r.mat.userData && r.mat.userData.draftBatchKey;
    const key = bk ? 'k:' + bk : (r.mat.uuid || r.mat);
    if (!byMat.has(key)) byMat.set(key, { mat: r.mat, recs: [], total: 0, arr: null, attr: null });
    const e = byMat.get(key);
    e.recs.push(r);
    e.total += r.count;
  }

  const group = new THREE.Group();
  group.name = 'draft-lines-batch';
  group.userData.draftBatch = true;
  group.matrixAutoUpdate = false;
  for (const entry of byMat.values()) {
    if (!entry.total) continue;
    const arr = new Float32Array(entry.total * 3);
    const attr = new THREE.BufferAttribute(arr, 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', attr);
    let off = 0;
    for (const r of entry.recs) {
      r.offset = off;
      r.entry = entry;
      _m.copy(invRoot).multiply(r.obj.matrixWorld);
      writeRange(r, _m, arr);
      off += r.count;
      r.last = _m.elements.slice();
    }
    entry.arr = arr;
    entry.attr = attr;
    const lines = new THREE.LineSegments(geo, entry.mat);
    lines.userData.draftBatch = true;
    lines.frustumCulled = false;
    lines.matrixAutoUpdate = false;
    lines.raycast = () => {};
    lines.layers.set(0);
    group.add(lines);
  }
  if (group.children.length) root.add(group);
  return { root, gen: generation, records, group };
}

/** Обновить батчи чертёжных линий (вызывается в начале кадра). */
export function updateDraftLineBatches(root) {
  if (!root) return;
  let state = states.get(root);
  if (!state || state.gen !== generation) {
    state = buildState(root, state);
    states.set(root, state);
    transformsDirty = false;
    stateDirty = false;
    return;
  }
  if (stateDirty) {
    stateDirty = false;
    let changed = false;
    for (const r of state.records) {
      if (effectiveVisible(r.obj, root) !== r.active || r.obj.material !== r.mat) { changed = true; break; }
    }
    if (changed) {
      state = buildState(root, state);
      states.set(root, state);
      transformsDirty = false;
      return;
    }
  }
  if (!transformsDirty) return;
  transformsDirty = false;
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const r of state.records) {
    if (!r.active || !r.entry) continue;
    _m.multiplyMatrices(invRoot, r.obj.matrixWorld);
    const e = _m.elements;
    let same = true;
    for (let i = 0; i < 16; i++) if (e[i] !== r.last[i]) { same = false; break; }
    if (same) continue;
    writeRange(r, _m, r.entry.arr);
    for (let i = 0; i < 16; i++) r.last[i] = e[i];
    r.entry.attr.needsUpdate = true;
  }
}
