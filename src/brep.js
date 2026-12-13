// brep.js — клиент BREP-ядра (движок живёт в brep-worker.js, сюда — только тесселляция)
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import BrepWorker from './brep-worker.js?worker';
import { createWatchdog } from './brep-watchdog.js';
import { diagAdd } from './diag.js';
import { planarUv } from './geom/uv.js';

// Пул слотов: BREP-ядро (wasm) живёт в каждом воркере, поэтому потолок мал —
// 2–3 сборки параллельно, дальше память кончается раньше, чем ядра.
// ponytail: потолок 3; поднимать, только если профиль покажет упор в CPU.
const CORES = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
const POOL_SIZE = Math.max(1, Math.min(3, CORES - 1));
const slots = Array.from({ length: POOL_SIZE }, (_, idx) => ({
  idx,
  worker: null,
  pending: new Map(),
  warmed: false,
  disabled: false,
  uids: new Set(),
  watchdog: null,
}));
let seq = 0;
const lastPanelByUid = new Map();

const CALL_TIMEOUT = 120000;
const PING_TIMEOUT = 15000;

function activeSlots() {
  const ok = slots.filter(s => !s.disabled);
  return ok.length ? ok : [slots[0]];
}

function slotForUid(uid) {
  const pool = activeSlots();
  if (uid == null || pool.length === 1) return pool[0];
  const s = String(uid);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return pool[(h >>> 0) % pool.length];
}

/** Убить воркер слота: все ожидающие вызовы получают ошибку, следующий
 *  ensureSlotWorker() создаст свежего. */
function killSlot(slot, reason) {
  const w = slot.worker;
  slot.worker = null;
  slot.warmed = false;
  slot.uids.clear();
  slot.pending.forEach((p) => p.reject(new Error('BREP-воркер уничтожен: ' + reason)));
  slot.pending.clear();
  if (slot.watchdog) slot.watchdog.clear();
  if (w) { try { w.terminate(); } catch (e) { /* уже мёртв */ } }
  // гибель/перезапуск движка — в журнал диагностики (раньше только статус-бар:
  // агент по get_diagnostics не видел, почему BREP не построился)
  diagAdd('brep', 'error', 'BREP воркер', reason);
}

function ensureSlotWorker(slot) {
  if (!slot.watchdog) {
    slot.watchdog = createWatchdog({
      timeoutMs: CALL_TIMEOUT,
      onExpire: ({ label }) => killSlot(slot, `операция «${label}» не отвечала ${CALL_TIMEOUT / 1000} с — перезапуск`),
    });
  }
  if (!slot.worker) {
    const w = new BrepWorker();
    slot.worker = w;
    w.onmessage = ev => {
      const { id, ok, result, error } = ev.data;
      slot.watchdog.settle(id);
      const p = slot.pending.get(id);
      if (!p) return;
      slot.pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'worker error'));
    };
    w.onerror = e => {
      // воркер умер (ошибка загрузки/wasm): не копим вечные таймауты —
      // reject всех ожидающих + пересоздание при следующем вызове
      killSlot(slot, 'сбой воркера: ' + (e && e.message));
    };
  }
  return slot.worker;
}

export function ensureWorker() {
  return ensureSlotWorker(slots[0]);
}

function callSlot(slot, op, payload, transfer) {
  const w = ensureSlotWorker(slot);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    slot.pending.set(id, { resolve, reject });
    slot.watchdog.arm(id, op);
    w.postMessage({ id, op, payload }, transfer || []);
  });
}

function call(op, payload, transfer) {
  return callSlot(slots[0], op, payload, transfer);
}

// прогрев воркеров: основной слот 0 обязателен; дополнительные прогреваются
// последовательно и при сбое не блокируют сборку (работа уйдёт в слот 0)
export async function warmWorker() {
  if (!slots[0].warmed) {
    // Без отдельного рейса: ping отвечает только после конца инициализации
    // воркера (onmessage назначается после загрузки smlibwasm) — на холодном
    // кэше это легко >15 с, а killSlot по таймауту убивал живой воркер и
    // вторая попытка грузила движок с нуля. Страж — общий watchdog 120 с.
    try {
      await callSlot(slots[0], 'ping', {});
      slots[0].warmed = true;
    } catch (e) {
      killSlot(slots[0], e.message || 'сбой прогрева');
      throw e;
    }
  }
  for (let i = 1; i < slots.length; i++) {
    const slot = slots[i];
    if (slot.warmed || slot.disabled) continue;
    let timer = null;
    try {
      await Promise.race([
        callSlot(slot, 'ping', {}),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('таймаут доп. воркера')), PING_TIMEOUT); }),
      ]);
      slot.warmed = true;
    } catch (e) {
      slot.disabled = true;
      killSlot(slot, 'доп. воркер отключён: ' + (e.message || e));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export function brepPoolSize() { return activeSlots().length; }

// Старт прогрева сразу при загрузке приложения: загрузка smlibwasm идёт
// параллельно с инициализацией рендерера и загрузкой модели, а не ждёт
// buildAllBrep в самом конце loadModel. Ошибка здесь не фатальна —
// buildAllBrep повторит warmWorker() перед сборкой.
warmWorker().catch(() => {});

// panel -> {verts: Float64Array, tris: Uint32Array, volume} (панельная ЛСК)
export async function buildPanelPart(uid, panel) {
  const slot = slotForUid(uid);
  if (uid != null) {
    lastPanelByUid.set(String(uid), panel);
    slot.uids.add(String(uid));
  }
  return callSlot(slot, 'buildPanel', { uid, panel });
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

function attachMissingPanels(items) {
  const s0 = slots[0].uids;
  return items.map(it => s0.has(String(it.uid)) ? it : { ...it, panel: lastPanelByUid.get(String(it.uid)) });
}

export async function exportStepWorld(items) {
  // items: [{uid, matrix: [16] column-major}] -> {step, count}
  return call('exportStep', { items: attachMissingPanels(items) });
}

export async function exportMeshWorld(format, items) {
  // format: 'stl'|'glb' -> {data: Uint8Array, mime, count}
  return call('exportMesh', { format, items: attachMissingPanels(items) });
}

export async function brepDispose(uid) {
  const k = String(uid);
  lastPanelByUid.delete(k);
  const slot = slotForUid(uid);
  slot.uids.delete(k);
  slots[0].uids.delete(k);
  try { await callSlot(slot, 'dispose', { uid }); } catch (e) {}
  if (slot !== slots[0] && slots[0].worker) {
    try { await callSlot(slots[0], 'dispose', { uid }); } catch (e) {}
  }
}

export async function brepClear() {
  lastPanelByUid.clear();
  await Promise.all(slots.map(async (slot) => {
    slot.uids.clear();
    if (!slot.worker) return;
    try { await callSlot(slot, 'clear', {}); } catch (e) {}
  }));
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
