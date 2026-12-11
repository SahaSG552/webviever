// brep.js — клиент BREP-ядра (движок живёт в brep-worker.js, сюда — только тесселляция)
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import BrepWorker from './brep-worker.js?worker';
import { createWatchdog } from './brep-watchdog.js';
import { diagAdd } from './diag.js';
import { planarUv } from './geom/uv.js';

let worker = null;
let seq = 0;
const pending = new Map();

const CALL_TIMEOUT = 120000;

/** Убить воркер: все ожидающие вызовы получают ошибку, следующий
 *  ensureWorker() создаст свежего (warmWorker разогреет заново). */
function killWorker(reason) {
  const w = worker;
  worker = null;
  warmed = false;
  pending.forEach((p) => p.reject(new Error('BREP-воркер уничтожен: ' + reason)));
  pending.clear();
  watchdog.clear();
  if (w) { try { w.terminate(); } catch (e) { /* уже мёртв */ } }
  // гибель/перезапуск движка — в журнал диагностики (раньше только статус-бар:
  // агент по get_diagnostics не видел, почему BREP не построился)
  diagAdd('brep', 'error', 'BREP воркер', reason);
}

// Сторож: зависшая операция воркера не должна оставлять мёртвый воркер
// постоянным источником вечных таймаутов (см. аудит).
const watchdog = createWatchdog({
  timeoutMs: CALL_TIMEOUT,
  onExpire: ({ label }) => killWorker(`операция «${label}» не отвечала ${CALL_TIMEOUT / 1000} с — перезапуск`),
});

export function ensureWorker() {
  if (!worker) {
    worker = new BrepWorker();
    worker.onmessage = ev => {
      const { id, ok, result, error } = ev.data;
      watchdog.settle(id);
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'worker error'));
    };
    worker.onerror = e => {
      // воркер умер (ошибка загрузки/wasm): не копим вечные таймауты —
      // reject всех ожидающих + пересоздание при следующем вызове
      killWorker('сбой воркера: ' + (e && e.message));
    };
  }
  return worker;
}

function call(op, payload, transfer) {
  ensureWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    watchdog.arm(id, op);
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

// CSG-булева операция (1004): csgType=1 — объединение, иначе вычитание;
// ops: [{elems, thick, matrix}] — экструзии в СК CSG (matrix — column-major 16)
export async function buildCsgMesh(csgType, ops) {
  return call('buildCsg', { csgType, ops });
}

export function partGeometry(verts, tris, tol) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(tris), 1));
  // чёткие CAD-грани: рёбра жёстче 30° не сглаживаются (скругления R5/ogee остаются гладкими).
  // Один проход при сборке, на рендер не влияет.
  const out = toCreasedNormals(g, Math.PI / 6);
  // UV — ПОСЛЕ toCreasedNormals: он разворачивает геометрию в неиндексированную,
  // и у каждого треугольника свои вершины (иначе общий узел пласти и торца
  // получил бы UV последнего записавшего треугольника).
  out.setAttribute('uv', new THREE.BufferAttribute(planarUv(out.getAttribute('position')), 2));
  return out;
}

// мировая матрица three.js -> [16] для воркера
export function worldMatrixArray(obj3d) {
  obj3d.updateWorldMatrix(true, false);
  return [...obj3d.matrixWorld.elements];
}
