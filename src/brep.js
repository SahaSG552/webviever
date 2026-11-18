// brep.js — клиент BREP-ядра (движок живёт в brep-worker.js, сюда — только тесселляция)
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import BrepWorker from './brep-worker.js?worker';

let worker = null;
let seq = 0;
const pending = new Map();

export function ensureWorker() {
  if (!worker) {
    worker = new BrepWorker();
    worker.onmessage = ev => {
      const { id, ok, result, error } = ev.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'worker error'));
    };
    worker.onerror = e => {
      pending.forEach(p => { clearTimeout(p.timer); p.reject(new Error('worker: ' + e.message)); });
      pending.clear();
    };
  }
  return worker;
}

const CALL_TIMEOUT = 120000;

function call(op, payload, transfer) {
  ensureWorker();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(op + ': таймаут воркера'));
    }, CALL_TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, op, payload }, transfer || []);
  });
}

// прогрев воркера: ждём готовность движка до первого buildPanel
let warmed = false;
export async function warmWorker() {
  if (warmed) return;
  await call('ping', {});
  warmed = true;
}

// panel -> {verts: Float64Array, tris: Uint32Array, volume} (панельная ЛСК)
export async function buildPanelPart(uid, panel) {
  return call('buildPanel', { uid, panel });
}

// Тесселлировать панель после реального BREP-вычитания, не сохраняя OCCT solid в worker.
export async function buildPanelMesh(panel) {
  return call('buildPanelMesh', { panel });
}

export async function cutDebug(panel) {
  return call('cutDebug', { panel });
}

export async function panelDebug(panel) {
  return call('panelDebug', { panel });
}

export async function loftDebug(cut, thick) {
  return call('loftDebug', { cut, thick });
}

export async function exportStepWorld(items) {
  // items: [{uid, matrix: [16] column-major}] -> {step, count}
  return call('exportStep', { items });
}

export async function exportMeshWorld(format, items) {
  // format: 'stl'|'glb' -> {data: Uint8Array, mime, count}
  return call('exportMesh', { format, items });
}

export async function brepDispose(uid) {
  try { await call('dispose', { uid }); } catch (e) {}
}

export async function brepClear() {
  try { await call('clear', {}); } catch (e) {}
}

export function partGeometry(verts, tris, tol) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(tris), 1));
  // чёткие CAD-грани: рёбра жёстче 30° не сглаживаются (скругления R5/ogee остаются гладкими).
  // Один проход при сборке, на рендер не влияет.
  return toCreasedNormals(g, Math.PI / 6);
}

// мировая матрица three.js -> [16] для воркера
export function worldMatrixArray(obj3d) {
  obj3d.updateWorldMatrix(true, false);
  return [...obj3d.matrixWorld.elements];
}
