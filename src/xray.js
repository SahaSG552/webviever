/**
 * xray.js — РЕНТГЕН: пересчёт видимости граней (скрытых/видимых).
 *
 * Зачем отдельный модуль: решение «видима ли грань» должно ПЕРЕСЧИТЫВАТЬСЯ
 * при изменении состава сцены (скрытие/показ объекта, смена режима,
 * перестроение сцены). Если решение принято один раз, объект остаётся
 * «скрытыми гранями» даже после того, как перекрывающий элемент убран.
 *
 * Модуль ЧИСТЫЙ: без three, без DOM, без node:-API — поэтому:
 *   • тестируется в node без браузера;
 *   • подключается к сцене минимальной правкой (см. отчёт по задаче).
 *
 * МОДЕЛЬ ОККЛЮЗИИ (в мировых координатах):
 *   • узел описывается «шаром»: центр {x,y,z} + радиус (габарит узла);
 *   • камера: позиция + направление взгляда (единичный вектор);
 *   • глубина узла = (центр − позиция камеры) · направление взгляда
 *     (больше = дальше от камеры);
 *   • узел A ПЕРЕКРЫТ узлом B, если
 *       — B видим (visible !== false),
 *       — B непрозрачен (opaque !== false),
 *       — B ≠ A (узел НЕ перекрывает сам себя; узлы сравниваются по id),
 *       — B БЛИЖЕ к камере, чем A (depthB < depthA),
 *       — проекции A и B пересекаются: расстояние между центрами в плоскости,
 *         перпендикулярной взгляду, < rA + rB.
 */

import { styleOf } from './viewmodes.js';

/** Допуски и значения по умолчанию для рентгена. */
export const XRAY_DEFAULTS = {
  eps: 1e-4,            // численный допуск (мм)
  hiddenOpacity: 0.12,  // заливка СКРЫТЫХ граней (узел перекрыт целиком)
  visibleOpacity: 0.35, // заливка ВИДИМЫХ граней (узел не перекрыт)
  // ДОЛЯ перекрытия, при которой узел считается «скрытым»: тонкая рейка
  // перед панелью закрывает лишь полоску — из-за неё весь узел гасить нельзя.
  coverRatio: 0.2,
};

/** Точка → {x,y,z} с безопасными значениями. */
function v3(p) {
  if (!p) return { x: 0, y: 0, z: 0 };
  return {
    x: Number.isFinite(p.x) ? p.x : 0,
    y: Number.isFinite(p.y) ? p.y : 0,
    z: Number.isFinite(p.z) ? p.z : 0,
  };
}

/** Вектор: разность, скалярное произведение, длина, нормализация. */
function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function len(a) { return Math.hypot(a.x, a.y, a.z); }
function norm(a) {
  const l = len(a);
  return l > 0 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 1 };
}

/**
 * Привести произвольный дескриптор узла к нормализованному виду.
 *
 * Допустимые входы:
 *   { id, visible?, opaque?, center:{x,y,z}, radius? }
 *   { id, visible?, opaque?, min:{x,y,z}, max:{x,y,z} }  → шар по габариту
 *
 * @returns {null|{id:string, visible:boolean, opaque:boolean, center:object,
 *                  radius:number, kind:string|null, facets:Array}}
 */
export function normalizeNode(node) {
  if (!node) return null;
  const id = node.id === undefined || node.id === null ? null : String(node.id);
  if (id === null) return null;
  let center = node.center ? v3(node.center) : null;
  let radius = Number.isFinite(node.radius) ? node.radius : 0;
  const box = node.min && node.max ? { min: v3(node.min), max: v3(node.max) } : null;
  if (!center && box) {
    const mn = box.min, mx = box.max;
    center = {
      x: (mn.x + mx.x) / 2,
      y: (mn.y + mx.y) / 2,
      z: (mn.z + mx.z) / 2,
    };
    radius = Math.max(radius, Math.hypot(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z) / 2);
  }
  if (!center) return null;
  return {
    id,
    visible: node.visible !== false,
    opaque: node.opaque !== false,
    center,
    radius,
    box,
    kind: node.kind === undefined || node.kind === null ? null : String(node.kind),
    facets: Array.isArray(node.facets) ? node.facets : null,
  };
}

/**
 * Подпись состава сцены: отсортированные id видимых узлов.
 * Меняется при скрытии/показе объекта ⇒ по ней главный код понимает, что
 * пора ПЕРЕСЧИТАТЬ видимость граней (по событию, а не каждый кадр).
 */
export function sceneSignature(nodes) {
  const list = (nodes || []).map(normalizeNode).filter(Boolean);
  return list.filter(n => n.visible).map(n => n.id).sort().join(',');
}

/**
 * Глубина узла относительно камеры (больше = дальше).
 * @param {{center:object}} n
 * @param {{position:object, direction:object}} camera
 */
export function depthOf(n, camera) {
  return dot(sub(n.center, camera.position), camera.direction);
}

/**
 * Перекрывает ли узел B узел A.
 *
 * Основной режим — ТОЧНЫЙ, по габаритным параллелепипедам (AABB):
 *   • AABB каждого узла проецируется в систему камеры ⇒ прямоугольник
 *     (right, up) и диапазон глубины;
 *   • B перекрывает A, если прямоугольники пересекаются И B находится перед
 *     A (ближняя грань B ближе дальней грани A).
 * Шар габарита (fallback, когда AABB нет) — грубо: у мебельной панели шар
 * заметно больше самой панели ⇒ объект помечался «скрытым» тем, что его
 * на самом деле не касается.
 *
 * @param {object} b кандидат-окклюдер (нормализованный узел)
 * @param {object} a перекрываемый (нормализованный узел)
 * @param {{position:object, direction:object, right?:object, up?:object}} camera
 * @param {number} eps допуск
 */
export function occludes(b, a, camera, eps = XRAY_DEFAULTS.eps) {
  if (!b || !a || b.id === a.id) return false;   // узел не перекрывает себя
  if (!b.visible || !b.opaque) return false;      // невидимое/прозрачное не перекрывает
  const dB = depthOf(b, camera);
  const dA = depthOf(a, camera);
  if (dB >= dA - eps) return false;               // b не ближе, чем a
  if (b.box && a.box && camera && camera.right && camera.up) {
    const pb = projectBox(b.box, camera);
    const pa = projectBox(a.box, camera);
    if (!pb || !pa) return sphereOccludes(b, a, camera, eps);
    const ix0 = Math.max(pa.u0, pb.u0), ix1 = Math.min(pa.u1, pb.u1);
    const iy0 = Math.max(pa.v0, pb.v0), iy1 = Math.min(pa.v1, pb.v1);
    if (ix1 - ix0 <= eps || iy1 - iy0 <= eps) return false;   // проекции не пересекаются
    // доля перекрытия: тонкая рейка перед панелью перекрывает лишь полоску —
    // считать весь узел «скрытым» из-за неё нельзя (жалоба пользователя:
    // после снятия перекрытия грани остаются невидимыми).
    const areaA = Math.max(1e-9, (pa.u1 - pa.u0) * (pa.v1 - pa.v0));
    const ratio = ((ix1 - ix0) * (iy1 - iy0)) / areaA;
    if (ratio < XRAY_DEFAULTS.coverRatio) return false;
    // B должен быть перед A: ближняя грань B — ближе дальней грани A
    return pb.d0 < pa.d1 - eps;
  }
  return sphereOccludes(b, a, camera, eps);
}

/**
 * Окклюзия по шарам (fallback и юнит-тесты без AABB).
 */
function sphereOccludes(b, a, camera, eps = XRAY_DEFAULTS.eps) {
  const dB = depthOf(b, camera);
  const dA = depthOf(a, camera);
  if (dB >= dA - eps) return false;
  // расстояние между центрами в плоскости, перпендикулярной взгляду
  const rel = sub(a.center, b.center);
  const along = dot(rel, camera.direction);
  const perp = { x: rel.x - camera.direction.x * along, y: rel.y - camera.direction.y * along, z: rel.z - camera.direction.z * along };
  return len(perp) < a.radius + b.radius - eps;  // проекции пересекаются
}

/**
 * Проекция мирового AABB в систему камеры:
 *   {u0,u1,v0,v1} — прямоугольник на плоскости взгляда, d0/d1 — глубины.
 */
export function projectBox(box, camera) {
  if (!box || !box.min || !box.max || !camera || !camera.right || !camera.up) return null;
  const pos = camera.position;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const rx = x - pos.x, ry = y - pos.y, rz = z - pos.z;
        const u = rx * camera.right.x + ry * camera.right.y + rz * camera.right.z;
        const v = rx * camera.up.x + ry * camera.up.y + rz * camera.up.z;
        const d = rx * camera.direction.x + ry * camera.direction.y + rz * camera.direction.z;
        if (u < u0) u0 = u; if (u > u1) u1 = u;
        if (v < v0) v0 = v; if (v > v1) v1 = v;
        if (d < d0) d0 = d; if (d > d1) d1 = d;
      }
    }
  }
  return { u0, u1, v0, v1, d0, d1 };
}

/**
 * ПЕРЕСЧЁТ видимости граней.
 *
 * @param {Array} nodes узлы сцены (см. normalizeNode); у узла можно указать
 *        facets: [{id, center:{x,y,z}, radius}] — тогда считается и видимость
 *        ОТДЕЛЬНЫХ граней.
 * @param {{position:object, direction:object}} camera
 * @param {{eps?:number}} [opts]
 * @returns {{byId:object, hidden:string[], signature:string}}
 */
export function computeVisibleFacets(nodes, camera, opts = {}) {
  // второй аргумент может быть и камерой, и пакетом опций {camera, eps}
  if (camera && !camera.position) {
    opts = camera;
    camera = opts.camera;
  }
  const eps = opts.eps === undefined ? XRAY_DEFAULTS.eps : opts.eps;
  const list = (nodes || []).map(normalizeNode).filter(Boolean);
  const byId = {};
  for (const n of list) {
    byId[n.id] = {
      id: n.id,
      visible: n.visible,
      opaque: n.opaque,
      kind: n.kind,
      center: n.center,
      radius: n.radius,
      depth: camera ? depthOf(n, camera) : 0,
      hidden: false,
      hiddenBy: [],
      facets: {},
    };
  }
  // кандидаты в окклюдеры: видимые непрозрачные узлы
  const blockers = list.filter(n => n.visible && n.opaque);

  for (const a of list) {
    if (!a.visible) continue;
    const rec = byId[a.id];
    for (const b of blockers) {
      if (!occludes(b, a, camera, eps)) continue;
      rec.hidden = true;
      rec.hiddenBy.push(b.id);
    }
    // пофацетно (если узел описал грани)
    if (a.facets && a.facets.length) {
      for (const f of a.facets) {
        const fc = v3(f.center);
        const fr = Number.isFinite(f.radius) ? f.radius : 0;
        const fake = { id: a.id, visible: true, opaque: true, center: fc, radius: fr };
        const hiddenBy = [];
        for (const b of blockers) {
          if (b.id === a.id) continue;  // грань не перекрывается своей же панелью
          if (occludes(b, fake, camera, eps)) hiddenBy.push(b.id);
        }
        rec.facets[String(f.id)] = { id: String(f.id), hidden: hiddenBy.length > 0, hiddenBy };
      }
    }
  }
  const hidden = Object.keys(byId).filter(id => byId[id].hidden);
  return { byId, hidden, signature: sceneSignature(list) };
}

/**
 * Свойства материала узла в рентгене — по (режим, перекрыт ли узел).
 *
 * ЕДИНО для всех типов узлов: тот же набор для панели, профиля, фурнитуры,
 * блока и чертёжного узла. Различие только в ЗАЛИВКЕ скрытых граней:
 * перекрытый узел рисуется полупрозрачно (видны только его рёбра).
 *
 * @param {string} mode
 * @param {{hidden?:boolean, selected?:boolean}} [state]
 */
export function xrayMaterialState(mode, state = {}) {
  const st = styleOf(mode);
  const base = state.selected ? st.sel : st.mesh;
  const hidden = !!state.hidden;
  const baseOpacity = base.opacity === undefined ? XRAY_DEFAULTS.visibleOpacity : base.opacity;
  return {
    mode: mode || 'shade',
    hidden,
    selected: !!state.selected,
    wireframe: !!base.wireframe,
    transparent: true,
    opacity: hidden ? Math.min(baseOpacity, XRAY_DEFAULTS.hiddenOpacity) : baseOpacity,
    depthWrite: base.depthWrite === undefined ? false : !!base.depthWrite,
    depthTest: true,
    colorWrite: true,
  };
}

/**
 * Применить состояние рентгена к материалу (three.js Material или любой
 * объект с такими полями).
 */
export function applyXrayMaterial(material, state) {
  if (!material || !state) return material;
  material.wireframe = !!state.wireframe;
  material.transparent = !!state.transparent;
  material.opacity = state.opacity === undefined ? 1 : state.opacity;
  material.depthWrite = !!state.depthWrite;
  material.depthTest = state.depthTest !== false;
  if ('colorWrite' in material && state.colorWrite !== undefined) material.colorWrite = !!state.colorWrite;
  material.needsUpdate = true;
  return material;
}

/**
 * Удобная обёртка: пересчитать видимость и применить её к материалам узлов.
 *
 * @param {Array} nodes узлы (см. computeVisibleFacets)
 * @param {Map|object} materialsMap id узла → материал
 * @param {string} mode текущий режим ('xray')
 * @param {{selected?:Set|Array, eps?:number}} [opts]
 */
export function applyXrayToNodes(nodes, materialsMap, mode = 'xray', opts = {}) {
  const res = computeVisibleFacets(nodes, opts.camera, opts);
  const selected = opts.selected instanceof Set ? opts.selected : new Set(opts.selected || []);
  const get = (id) => {
    if (!materialsMap) return null;
    if (typeof materialsMap.get === 'function') return materialsMap.get(id) || null;
    return materialsMap[id] || null;
  };
  for (const id of Object.keys(res.byId)) {
    const rec = res.byId[id];
    const found = get(id);
    if (!found) continue;
    const mats = Array.isArray(found) ? found : [found];
    for (const mat of mats) {
      applyXrayMaterial(mat, xrayMaterialState(mode, { hidden: rec.hidden, selected: selected.has(id) }));
    }
  }
  return res;
}

// ───────────────────────── АДАПТЕРЫ ДЛЯ three.js ─────────────────────────
//
// Модуль остаётся без импорта three (чистый, тестируется в node), но умеет
// читать объекты three «duck typing»-ом: достаточно .isMesh/.visible/
// .geometry/.matrixWorld/.userData.

/** Мировой шар объекта three: {center:{x,y,z}, radius}. */
export function worldSphere(obj) {
  if (!obj || !obj.geometry) return null;
  const geo = obj.geometry;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const bs = geo.boundingSphere;
  if (!bs) return null;
  const c = bs.center && bs.center.clone ? bs.center.clone() : v3(bs.center);
  // масштаб берём из matrixWorld (getWorldScale требует Vector3 — не duck-type)
  const m = obj.matrixWorld;
  let s = 1;
  if (m && m.elements) {
    const e = m.elements;
    s = Math.max(
      Math.hypot(e[0], e[1], e[2]),
      Math.hypot(e[4], e[5], e[6]),
      Math.hypot(e[8], e[9], e[10]),
    );
  }
  const r = Math.abs(bs.radius) * s;
  if (obj.localToWorld) obj.localToWorld(c);
  return { center: { x: c.x, y: c.y, z: c.z }, radius: r };
}

/**
 * Мировой AABB объекта (габаритный параллелепипед).
 *
 * Нужен для ТОЧНОЙ окклюзии: шар габарита у мебельной панели сильно больше
 * самой панели ⇒ по шару объект «перекрыт» тем, что его на самом деле не
 * касается (жалоба: объект остаётся полупрозрачным/«скрытым» после того,
 * как перекрывающий элемент убран).
 *
 * @returns {null|{min:{x,y,z}, max:{x,y,z}}} мировые границы
 */
export function worldBox(obj) {
  if (!obj || !obj.geometry) return null;
  const geo = obj.geometry;
  if (!geo.boundingBox) {
    if (typeof geo.computeBoundingBox !== 'function') return null;   // нет данных о габарите
    geo.computeBoundingBox();
  }
  const bb = geo.boundingBox;
  if (!bb || !isFinite(bb.min.x) || !isFinite(bb.max.x)) return null;
  const m = obj.matrixWorld;
  const e = m && m.elements ? m.elements : null;
  let min = null, max = null;
  for (const x of [bb.min.x, bb.max.x]) {
    for (const y of [bb.min.y, bb.max.y]) {
      for (const z of [bb.min.z, bb.max.z]) {
        const p = e ? applyMat4(e, x, y, z) : { x, y, z };
        if (!min) { min = { x: p.x, y: p.y, z: p.z }; max = { x: p.x, y: p.y, z: p.z }; }
        else {
          min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z);
          max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z);
        }
      }
    }
  }
  if (!min) return null;
  return { min, max };
}

/** Точка → мировая через матрицу (column-major, как three). */
function applyMat4(e, x, y, z) {
  const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
  return {
    x: (e[0] * x + e[4] * y + e[8] * z + e[12]) * w,
    y: (e[1] * x + e[5] * y + e[9] * z + e[13]) * w,
    z: (e[2] * x + e[6] * y + e[10] * z + e[14]) * w,
  };
}

/**
 * Описать узлы сцены для расчёта окклюзии.
 *
 * @param {object} root группа three (modelGroup)
 * @param {{visible?:boolean, opaque?:boolean, kind?:string}} [defaults]
 * @returns {Array} дескрипторы для computeVisibleFacets
 */
// Кэш мировых габаритов по объекту: ключ — геометрия + matrixWorld.
// Орбита камеры матриц панелей не меняет ⇒ worldBox/worldSphere (8 углов на
// меш) не пересчитываются; сдвинулась панель — меняется только её ключ.
const _nodeCache = new WeakMap();
function _matrixKey(o) {
  const e = o.matrixWorld && o.matrixWorld.elements;
  if (!e) return '';
  let s = '';
  for (let i = 0; i < 16; i++) s += e[i].toFixed(3) + ',';
  return s;
}
export function clearSceneNodesCache() { /* WeakMap сам чистит мёртвое; функция — для явного сброса в тестах */ }

export function collectSceneNodes(root, defaults = {}) {
  const out = [];
  if (!root || !root.traverse) return out;
  root.traverse((o) => {
    if (!o.isMesh && !o.isLine) return;
    const node = o.userData && o.userData.node;
    if (!node) return;
    const mk = _matrixKey(o) + '|' + (o.geometry ? o.geometry.uuid : '');
    let hit = _nodeCache.get(o);
    if (!hit || hit.key !== mk) {
      const sphere = worldSphere(o);
      if (!sphere) return;
      hit = { key: mk, sphere, box: o.isMesh ? worldBox(o) : null };
      _nodeCache.set(o, hit);
    }
    const sphere = { center: { ...hit.sphere.center }, radius: hit.sphere.radius };
    const id = node.uid === undefined || node.uid === null ? (o.id || '') : String(node.uid);
    const box = hit.box;
    out.push({
      id,
      ref: o,
      visible: o.visible !== false,
      // ПЕРЕКРЫВАТЬ могут только ОБЪЁМНЫЕ узлы: линии (габаритные рамки,
      // отрезки, размеры) не пишут глубину и ничего не закрывают (жалоба
      // пользователя: после снятия перекрытия грани оставались невидимыми —
      // виновата была габаритная рамка, охватывающая весь блок).
      opaque: o.isMesh ? (defaults.opaque === undefined ? true : defaults.opaque) : false,
      center: sphere.center,
      radius: sphere.radius,
      min: box ? box.min : undefined,
      max: box ? box.max : undefined,
      kind: defaults.kind === undefined ? null : defaults.kind,
    });
  });
  return out;
}

/**
 * Камера в виде {position, direction} для computeVisibleFacets.
 *
 * Направление взгляда берём из matrixWorld (третья колонка, с минусом) —
 * это не требует three-типов и работает с любым объектом-камерой.
 *
 * @param {object} cam three-камера
 */
export function cameraOf(cam) {
  if (!cam) return { position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };
  const p = cam.position || { x: 0, y: 0, z: 0 };
  let d = { x: 0, y: 0, z: -1 };
  let right = { x: 1, y: 0, z: 0 };
  let up = { x: 0, y: 1, z: 0 };
  const m = cam.matrixWorld;
  if (m && m.elements) {
    const e = m.elements;
    d = norm({ x: -e[8], y: -e[9], z: -e[10] });
    right = norm({ x: e[0], y: e[1], z: e[2] });
    up = norm({ x: e[4], y: e[5], z: e[6] });
  }
  return { position: { x: p.x, y: p.y, z: p.z }, direction: d, right, up };
}

// ───────────────────── КОНТРОЛЛЕР ПЕРЕСЧЁТА («РЕШЕНИЕ ПРИНИМАЕТСЯ ОДИН РАЗ») ─────────────────────
//
// Главная жалоба: «видима ли грань» решается ОДИН раз и не пересчитывается —
// объект остаётся «скрытыми гранями», даже когда перекрывающий элемент убран.
//
// Решение здесь: пересчёт привязан к СОСТАВУ СЦЕНЫ (подписи sceneSignature) и
// к камере. Изменился состав (скрыли/показали объект, перестроили сцену) или
// сдвинулась камера ⇒ пересчёт; не изменилось ⇒ пересчёта нет (дёшево).

/** Ключ состояния: состав сцены + положение камеры. */
export function xrayStateKey(nodes, camera) {
  const sig = sceneSignature(nodes);
  if (!camera) return 'sig:' + sig;
  const p = camera.position || { x: 0, y: 0, z: 0 };
  const d = camera.direction || { x: 0, y: 0, z: -1 };
  return `sig:${sig}|cam:${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)},${d.x.toFixed(3)},${d.y.toFixed(3)},${d.z.toFixed(3)}`;
}

/**
 * Контроллер пересчёта видимости граней.
 *
 * Использование в главном коде:
 *   const xr = createXrayController();
 *   // в renderFrame или после смены состава сцены:
 *   xr.update(collectSceneNodes(modelGroup), cameraOf(cam), materialsByUid, viewMode);
 *   // ⇒ пересчёт выполнится САМ, если состав сцены или камера изменились.
 */
export function createXrayController() {
  let key = null;
  let result = { byId: {}, hidden: [], signature: '' };
  return {
    /** Последний результат пересчёта. */
    get result() { return result; },
    /** Ключ последнего пересчёта (null ⇒ пересчёта ещё не было). */
    get key() { return key; },
    /** Пересчитывает ли контроллер при следующем update(). */
    isStale(nodes, camera) { return xrayStateKey(nodes, camera) !== key; },
    /**
     * Пересчитать (если состояние изменилось) и применить к материалам.
     * @returns {object} результат пересчёта
     */
    update(nodes, camera, materialsMap, mode = 'xray', opts = {}) {
      const k = xrayStateKey(nodes, camera);
      if (k === key) return result;
      key = k;
      result = applyXrayToNodes(nodes, materialsMap, mode, { ...opts, camera });
      return result;
    },
    /** Сбросить кэш (например, после полной пересборки сцены). */
    invalidate() { key = null; },
  };
}
