// brep.js — клиент BREP-ядра (движок живёт в brep-worker.js, сюда — только тесселляция)
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import BrepWorker from './brep-worker.js?worker';
import { createWatchdog } from './brep-watchdog.js';
import { diagAdd } from './diag.js';
import { planarUv } from './geom/uv.js';
import { getSharedStore } from './store/opfs.js';

// Пул слотов: BREP-ядро (wasm) живёт в каждом воркере и это дорого по памяти
// (десятки МБ на слот × на каждую вкладку). Воркеры поднимаются по факту
// первой сборки (см. callSlot) — не при старте страницы.
// Замер (20.12, MEBCOM1169: 281 панель): сборка BREP — самая длинная фаза
// открытия, и она ПАРАЛЛЕЛЬНА. Но воркеры занимают ядра, а на большой модели
// это ровно то, из-за чего «тормозит даже после полной загрузки» ⇒ потолок 2
// (на 4+ ядрах), сборка идёт в фоне (модель на экране уже через 3 с) и
// встаёт на паузу, пока пользователь крутит сцену.
const CORES = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
const POOL_SIZE = Math.max(1, Math.min(2, CORES - 1));
const slots = Array.from({ length: POOL_SIZE }, (_, idx) => ({
  idx,
  worker: null,
  pending: new Map(),
  ready: false,      // воркер сообщил {ready:true} (модуль загружен)
  queue: [],         // вызовы, ждущие готовности воркера
  warmed: false,
  disabled: false,
  uids: new Set(),
  watchdog: null,
}));
let seq = 0;
const lastPanelByUid = new Map();

const CALL_TIMEOUT = 120000;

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
function killSlot(slot, reason, quiet, expectW) {
  const w = slot.worker;
  // устаревшая ошибка старого воркера НЕ должна убивать уже созданный новый
  if (expectW && w !== expectW) return;
  slot.worker = null;
  slot.warmed = false;
  slot.ready = false;
  slot.queue = [];
  slot.uids.clear();
  slot.pending.forEach((p) => p.reject(new Error('BREP-воркер уничтожен: ' + reason)));
  slot.pending.clear();
  if (slot.watchdog) slot.watchdog.clear();
  if (w) { try { w.terminate(); } catch (e) { /* уже мёртв */ } }
  // гибель/перезапуск движка — в журнал диагностики (раньше только статус-бар:
  // агент по get_diagnostics не видел, почему BREP не построился)
  if (!quiet) diagAdd('brep', 'error', 'BREP воркер', reason);
}

/**
 * Отменить фоновую очередь BREP (загружена новая модель): если воркер занят
 * длинной очередью buildPanel прошлого проекта, новые запросы ждали бы её
 * минуты — «движок стоит». Занятый слот перезапускаем сразу; свободный не трогаем.
 */
export function brepAbortBusy() {
  for (const slot of slots) {
    if (!slot.pending || !slot.pending.size) continue;
    let busy = false;
    for (const p of slot.pending.values()) if (p.op && p.op !== 'ping') { busy = true; break; }
    if (busy) killSlot(slot, 'отменено: загружена новая модель', true);
  }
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
    slot.ready = false;
    slot.queue = [];
    w.onmessage = ev => {
      const d = ev.data || {};
      if (d.ready) {
        // модуль воркера загружен — можно слать вызовы; накопленное ожидание
        // (warmWorker стартует сразу после new BrepWorker) отправляем сейчас
        if (slot.worker !== w) return;
        slot.ready = true;
        const q = slot.queue;
        slot.queue = [];
        for (const m of q) { try { w.postMessage(m.msg, m.transfer); } catch (e) { /* умер */ } }
        return;
      }
      const { id, ok, result, error } = d;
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
      killSlot(slot, 'сбой воркера: ' + (e && e.message), false, w);
    };
  }
  return slot.worker;
}

export function ensureWorker() {
  return ensureSlotWorker(slots[0]);
}

function callSlot(slot, op, payload, transfer, forceW) {
  const w = forceW || ensureSlotWorker(slot);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    slot.pending.set(id, { resolve, reject, op });
    slot.watchdog.arm(id, op);
    const msg = { id, op, payload };
    if (slot.ready && slot.worker === w) w.postMessage(msg, transfer || []);
    else slot.queue.push({ msg, transfer: transfer || [] });
  });
}

function call(op, payload, transfer) {
  return callSlot(slots[0], op, payload, transfer);
}

// прогрев основного слота: без него не работает ни одна операция. Доп. слоты
// поднимаются лениво, при первом реальном использовании (см. callSlot).
export async function warmWorker() {
  if (!slots[0].warmed) {
    // Без отдельного рейса: ping отвечает только после конца инициализации
    // воркера (onmessage назначается после загрузки smlibwasm) — на холодном
    // кэше это легко >15 с, а killSlot по таймауту убивал живой воркер и
    // вторая попытка грузила движок с нуля. Страж — общий watchdog 120 с.
    const w = ensureSlotWorker(slots[0]);
    try {
      await callSlot(slots[0], 'ping', {}, null, w);
      slots[0].warmed = true;
    } catch (e) {
      // убиваем ТОЛЬКО свой воркер: если его уже заменил повторный прогрев
      // (killSlot в момент отмены очереди), чужой новый воркер не трогаем
      killSlot(slots[0], e.message || 'сбой прогрева', false, w);
      throw e;
    }
  }
  // Доп. слоты НЕ прогреваем на старте: вкладка не должна аллоцировать второе
  // wasm-ядро, пока ей нечего собирать. callSlot создаст слот при первом use —
  // сообщение ждёт в порте, пока воркер не назначит onmessage после init.
}

export function brepPoolSize() { return activeSlots().length; }

/** Слоты пула (для прогрева ядра всех воркеров сразу). */
export function brepSlots() { return activeSlots(); }

/**
 * Прогреть ГЕОМЕТРИЧЕСКОЕ ЯДРО воркера: первый настоящий boolean-cut инициализирует
 * smlibwasm (замер 20.12, MEBCOM1217: первые 10 панелей — 17 с, дальше ~40 мс
 * на панель ⇒ инициализация ядра ≈ 15 с).
 *
 * Если не прогревать заранее, эти 15 с платятся ПЕРВОЙ панелью модели — то
 * есть пользователь ждёт их после открытия файла. Прогрев делаем на пустой
 * плите 1×1 мм: ядро инициализируется, панель не страдает.
 */
export async function warmKernel(slot) {
  const s0 = slot || activeSlots()[0];
  const panel = {
    thickness: 1,
    contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 } }, { t: 'line', p1: { x: 1, y: 0 }, p2: { x: 1, y: 1 } }, { t: 'line', p1: { x: 1, y: 1 }, p2: { x: 0, y: 1 } }, { t: 'line', p1: { x: 0, y: 1 }, p2: { x: 0, y: 0 } }] },
    holes: [], cuts: [], butts: [],
  };
  const t0 = Date.now();
  try {
    await callSlot(s0, 'buildPanel', { uid: null, panel });
    console.log(`[brep] ядро прогрето за ${Date.now() - t0} мс`);
  } catch (e) {
    console.warn('[brep] прогрев ядра не удался:', e && e.message);
  }
  return true;
}

// Старт прогрева сразу при загрузке приложения: загрузка smlibwasm идёт
// параллельно с инициализацией рендерера и загрузкой модели, а не ждёт
// buildAllBrep в самом конце loadModel. Ошибка здесь не фатальна —
// buildAllBrep повторит warmWorker() перед сборкой.
warmWorker()
  .then(() => warmKernel(activeSlots()[0]))
  .catch(() => {});

// panel -> {verts: Float64Array, tris: Uint32Array, volume} (панельная ЛСК)
export async function buildPanelPart(uid, panel) {
  const slot = slotForUid(uid);
  if (uid != null) {
    lastPanelByUid.set(String(uid), panel);
    slot.uids.add(String(uid));
  }
  return callSlot(slot, 'buildPanel', { uid, panel });
}

// ── Кэш тесселляции BREP по СОДЕРЖИМОМУ панели ────────────────────────────
// Переключение вкладок проекта пересоздаёт модель из XML-снимка, но панели
// не менялись ⇒ результат smlibwasm тот же. Ключ — стабильный JSON панели
// (с отсортированными ключами), поэтому правка отверстия/паза даёт новый ключ.
// ponytail: память процесса, LRU 96 МБ; для перезапусков — IndexedDB/OPFS kv.
const PANEL_CACHE_MAX_BYTES = 96 * 1024 * 1024;
const panelCache = new Map(); // key -> {verts, tris, volume, valid, cutFails, holeFails}
let panelCacheBytes = 0;

// Персистентный кэш тесселляции между перезагрузками/вкладками (MEBCOM1169:
// 281 панель/3115 отверстий — повторный smlibwasm занимает ~25 с CPU).
// Ключ — тот же канонический хеш панели; версия в префиксе сбрасывает старые.
// v2: сброс кэша, накопленного до исправления классификации профилей-пазов
// (паз «Ручка С1» считался фрезой и кэшировался без вычитания с cutFails=[]).
const PERSIST_PREFIX = 'brep-panel-v2:';
const PERSIST_INDEX_KEY = 'brep-panel-index-v1';
const PERSIST_MAX_BYTES = 80 * 1024 * 1024;
let persistStoreP = null;
let persistIndex = null;
let persistChain = Promise.resolve();

function pStore() {
  if (!persistStoreP) persistStoreP = getSharedStore().catch(() => null);
  return persistStoreP;
}
function pBytes(res) {
  return ((res && res.verts && res.verts.byteLength) || 0) + ((res && res.tris && res.tris.byteLength) || 0);
}
async function persistGet(key) {
  const s = await pStore();
  if (!s || !s.hasKv) return null;
  try {
    const r = await s.kv.get(PERSIST_PREFIX + key);
    if (!r || !r.verts || !r.tris) return null;
    return r;
  } catch { return null; }
}
function persistPut(key, res) {
  const bytes = pBytes(res);
  if (!bytes || bytes > PERSIST_MAX_BYTES / 4) return;
  persistChain = persistChain.then(async () => {
    const s = await pStore();
    if (!s || !s.hasKv || !s.hasKv()) return;
    if (!persistIndex) {
      try { persistIndex = (await s.kv.get(PERSIST_INDEX_KEY)) || []; } catch { persistIndex = []; }
      if (!Array.isArray(persistIndex)) persistIndex = [];
    }
    const val = {
      verts: res.verts, tris: res.tris, volume: res.volume, valid: res.valid,
      cutFails: res.cutFails || [], holeFails: res.holeFails || [], size: bytes, at: Date.now(),
    };
    const old = persistIndex.findIndex((e) => e && e.key === key);
    if (old >= 0) persistIndex.splice(old, 1);
    try { await s.kv.put(PERSIST_PREFIX + key, val); } catch { return; }
    persistIndex.push({ key, size: bytes });
    let total = 0;
    for (const e of persistIndex) total += e.size || 0;
    while (total > PERSIST_MAX_BYTES && persistIndex.length > 1) {
      const ev = persistIndex.shift();
      total -= ev.size || 0;
      try { await s.kv.delete(PERSIST_PREFIX + ev.key); } catch { /* пусто */ }
    }
    try { await s.kv.put(PERSIST_INDEX_KEY, persistIndex); } catch { /* не критично */ }
  }).catch(() => {});
}

/** Запомнить панель для экспорта/дозапроса воркера (панели без вырезов). */
export function rememberPanel(uid, panel) {
  if (uid != null && panel) lastPanelByUid.set(String(uid), panel);
}

function stableStr(v) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t !== 'object') {
    if (t === 'number' && !Number.isFinite(v)) return String(v);
    if (t === 'undefined' || t === 'function') return 'null';
    if (t === 'string') {
      // XML-снимок вкладки хранит числа строками («2» вместо 2) и меняет
      // переводы строк в именах — для ключа это одно и то же.
      const str = v.trim();
      if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(str) && !/^0\d/.test(str)) return stableStr(Number(str));
      return JSON.stringify(v.replace(/\s+/g, ' '));
    }
    // Квантование 0.001: XML округляет координаты
    // (−51.99999999999994 → −52), а геометрия та же.
    const q = Math.round(v * 1000) / 1000;
    return String(q === 0 ? 0 : q);
  }
  if (Array.isArray(v)) {
    let s = '[';
    for (let i = 0; i < v.length; i++) s += (i ? ',' : '') + stableStr(v[i]);
    return s + ']';
  }
  if (ArrayBuffer.isView(v)) return JSON.stringify(Array.from(v));
  const keys = Object.keys(v).sort();
  let s = '{';
  let first = true;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    // служебные/оформительские поля не влияют на BREP (health-статус, цвет,
    // имя операции, привязки) — в ключ не входят
    if (k[0] === '_' || k === 'name' || k === 'mat' || k === 'matArt' || k === 'src') continue;
    const val = v[k];
    if (val === undefined || typeof val === 'function') continue;
    s += (first ? '' : ',') + JSON.stringify(k) + ':' + stableStr(val);
    first = false;
  }
  return s + '}';
}
function hash2(s, seed) {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
function canonContour(c) {
  if (!c) return null;
  const elems = (c.elems || []).map(e => {
    if (!e) return null;
    const o = { t: e.t };
    for (const k of ['p1', 'p2', 'c', 'r', 'dir']) if (e[k] != null) o[k] = e[k];
    if (e.contour) o.contour = canonContour(e.contour);
    return o;
  });
  return { elems };
}

function panelCacheKey(panel) {
  // Только поля, влияющие на BREP (контур, толщина, пазы, отверстия):
  // XML-снимок вкладки добирает дефолты/строки (cut.ang/off/off2:0,
  // hole.mode:"2", len:0 у butts) — ключ от этого зависеть не должен.
  const holes = (panel.holes || []).map(h => ({
    x: h.x || 0, y: h.y || 0, z: h.z || 0,
    dx: h.dx || 0, dy: h.dy || 0, dz: h.dz || 0,
    d: h.d || 0, r: h.r || 0, depth: h.depth || 0, mode: String(h.mode || ''),
  }));
  const cuts = (panel.cuts || []).map(c => ({
    type: String(c.type || ''), thick: c.thick || 0, d: c.d || 0,
    front: String(c.front || ''), prof: canonContour(c.prof), traj: canonContour(c.traj),
  }));
  const s = stableStr({
    thickness: panel.thickness || 16,
    contour: canonContour(panel.contour),
    cuts, holes,
  });
  return hash2(s, 0) + ':' + hash2(s, 0x9e3779b9) + ':' + s.length;
}

function rememberMemory(key, res) {
  const bytes = pBytes(res);
  if (bytes > PANEL_CACHE_MAX_BYTES) return;
  if (!panelCache.has(key)) panelCacheBytes += bytes;
  panelCache.delete(key);
  panelCache.set(key, res);
  while (panelCacheBytes > PANEL_CACHE_MAX_BYTES && panelCache.size) {
    const k0 = panelCache.keys().next().value;
    const e0 = panelCache.get(k0);
    panelCache.delete(k0);
    panelCacheBytes -= pBytes(e0);
  }
}

export async function buildPanelPartCached(uid, panel) {
  const key = panelCacheKey(panel);
  const hit = panelCache.get(key);
  if (hit) {
    panelCache.delete(key);
    panelCache.set(key, hit); // LRU: свежий — в конец
    if (uid != null) lastPanelByUid.set(String(uid), panel);
    return hit;
  }
  // повторное открытие/вкладка: тесселяция уже считалась — без smlibwasm
  const saved = await persistGet(key);
  if (saved) {
    const res = {
      verts: saved.verts, tris: saved.tris, volume: saved.volume, valid: saved.valid,
      cutFails: saved.cutFails || [], holeFails: saved.holeFails || [],
    };
    rememberMemory(key, res);
    if (uid != null) lastPanelByUid.set(String(uid), panel);
    return res;
  }
  const res = await buildPanelPart(uid, panel);
  rememberMemory(key, res);
  persistPut(key, res);
  return res;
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

/**
 * Очистить кэш тесселляции BREP (панельные меши в памяти страницы).
 *
 * Нужен при закрытии вкладки: кэш живёт 96 МБ и держит меши ЗАКРЫТОЙ модели —
 * без очистки память не освобождается (жалоба владельца, 20.12).
 */
export function brepClearCache() {
  panelCache.clear();
  panelCacheBytes = 0;
}

/** Сколько байт занимает кэш тесселляции (диагностика). */
export function brepCacheBytes() { return panelCacheBytes; }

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
  // Санитарная проверка тесселляции: smlibwasm на вырожденных телах
  // (нулевая толщина/вырожденный контур) отдаёт NaN в вершинах ⇒ three.js
  // ругается на computeBoundingBox, а геометрия ломает отсечение. Невозможные
  // значения заменяем нулём и считаем их — в журнал диагностики.
  const pos = new Float32Array(verts);
  let bad = 0;
  for (let i = 0; i < pos.length; i++) {
    if (!Number.isFinite(pos[i])) { pos[i] = 0; bad++; }
  }
  if (bad) {
    console.warn(`[brep] тесселляция: ${bad} нечисловых значений заменено нулём`);
    diagAdd('brep', 'warn', 'BREP', `тесселляция: ${bad} нечисловых значений`);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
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
