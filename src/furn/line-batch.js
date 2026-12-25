/**
 * line-batch.js — объединение рёбер фурнитуры в один draw call на материал.
 *
 * На MEBCOM1169 2048 крепежей дают ~1800 видимых LineSegments
 * (`userData.furnitureEdge`) — больше трети всех draw calls. Сами линии не
 * выбираются и не подсвечиваются (у них нет userData.node): их можно собрать
 * в общий LineSegments на материал (edgeMat / issueEdgeMat — обычно 1–3).
 *
 * Источник истины — исходные LineSegments в дереве: их `visible` (включая
 * предков), трансформы и материалы не меняются, объекты остаются в сцене для
 * `isShown`/тестов. На рендер они перестают попадать переводом на служебный
 * слой (камера и Raycaster смотрят слой 0). Батч — дочерний объект modelGroup
 * с мировыми координатами относительно неё; при сдвиге узла (манипулятор,
 * `syncNodeTransform`) обновляются только диапазоны сдвинутых крепежей.
 * Структурные правки/скрытие меняют состав — батч пересобирается лениво в
 * начале кадра (`updateFurnitureLineBatches`).
 */
import * as THREE from 'three';

const BATCH_LAYER = 5;

let generation = 0;
let transformsDirty = false;
let stateDirty = true;
let explicitDirtyMode = false;
const states = new WeakMap();

/** Сообщить, что состав рёбер фурнитуры изменился (пересобрать батч). */
export function markFurnitureLinesChanged() { generation++; stateDirty = true; }

/** Сообщить, что узел сдвинулся (обновить только изменившиеся диапазоны). */
export function markFurnitureLinesMoved() { transformsDirty = true; }

/** Сообщить, что видимость или материал рёбер фурнитуры изменились. */
export function markFurnitureLinesStateDirty() { stateDirty = true; }

/**
 * Включить режим явного грязного флага: в простое (орбита) не обходить
 * все записи каждый кадр, если markFurnitureLinesStateDirty не вызывался.
 */
export function setFurnitureLinesExplicitDirty(v) { explicitDirtyMode = !!v; }

function effectiveVisible(obj, root) {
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
  return out;
}

function writeRange(rec, m, arr) {
  const { local, count, offset } = rec;
  const e = m.elements;
  const base = offset * 3;
  for (let i = 0, v = 0; i < count; i++, v += 3) {
    const x = local[v], y = local[v + 1], z = local[v + 2];
    arr[base + v] = e[0] * x + e[4] * y + e[8] * z + e[12];
    arr[base + v + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    arr[base + v + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
}

function disposeState(state) {
  if (!state) return;
  for (const r of state.records || []) {
    const o = r.obj;
    if (o && o.layers && o.userData && o.userData.furnitureEdge) o.layers.set(0);
  }
  if (state.group) {
    if (state.group.parent) state.group.parent.remove(state.group);
    state.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}

const _m = new THREE.Matrix4();

function buildState(root, old) {
  disposeState(old);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const records = [];
  root.traverse((o) => {
    if (!o.isLineSegments || !o.userData || !o.userData.furnitureEdge) return;
    if (o.userData.furnitureBatch) return;
    const local = collectLocal(o.geometry);
    if (!local) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!mat) return;
    const active = effectiveVisible(o, root);
    const rec = {
      obj: o,
      mat,
      local,
      count: local.length / 3,
      active,
      offset: 0,
      last: null,
      entry: null,
    };
    records.push(rec);
    o.layers.set(BATCH_LAYER);
  });
  const byMat = new Map();
  for (const r of records) {
    if (!r.active) continue;
    const key = r.mat;
    if (!byMat.has(key)) byMat.set(key, { mat: key, recs: [], total: 0 });
    const e = byMat.get(key);
    e.recs.push(r);
    e.total += r.count;
  }
  const group = new THREE.Group();
  group.name = 'furniture-lines-batch';
  group.userData.furnitureBatch = true;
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
      // последняя матрица — уже относительная (без invRoot)
      r.last = _m.elements.slice();
    }
    entry.arr = arr;
    entry.attr = attr;
    const lines = new THREE.LineSegments(geo, entry.mat);
    lines.userData.furnitureBatch = true;
    lines.frustumCulled = false;
    lines.matrixAutoUpdate = false;
    lines.raycast = () => {};
    lines.layers.set(0);   // батч рисуется основной камерой (слой 0)
    group.add(lines);
  }
  if (group.children.length) root.add(group);
  return { root, gen: generation, records, group };
}

/**
 * Обновить батчи под текущую сцену. Вызывается в начале кадра.
 * Дёшево в простое: сверяет видимость/материал записей; матрицы — только
 * после markFurnitureLinesMoved().
 */
export function updateFurnitureLineBatches(root) {
  if (!root) return;
  let state = states.get(root);
  if (!state || state.gen !== generation) {
    state = buildState(root, state);
    states.set(root, state);
    transformsDirty = false;
    stateDirty = false;
    return;
  }
  if (!explicitDirtyMode || stateDirty) {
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
