/**
 * scene-sync.js — ТОЧЕЧНАЯ ПЕРЕСБОРКА СЦЕНЫ.
 *
 * Правка модели на месте (ресайз эластичного блока, перемещение, поворот,
 * замена крепежа) не должна пересобирать всю сцену: при полной пересборке
 * на каждый чих заново считаются ВСЕ brep (долго на больших моделях), а
 * вместе со сценой «всплывают» скрытые элементы.
 *
 * Здесь три операции:
 *   • syncNodeTransform  — изменилась только ПОЗИЦИЯ/ПОВОРОТ узла: обновляем
 *     трансформ группы, геометрия не трогается вообще;
 *   • rebuildNodeInPlace — изменилась ГЕОМЕТРИЯ узла: перестраиваем объект
 *     узла на месте (теми же buildNode), остальная сцена не трогается;
 *   • planChangedNodes   — разбор плана эластичного ресайза: какие узлы
 *     изменили геометрию (растянутые панели/рамки), а какие только сдвинулись.
 *
 * Модуль — чистый ESM (только three), без node:-API: работает в браузере и
 * в node-тестах.
 */
import { buildNode, applyMaterialTextures } from './build.js';
import { applyEdgeTextures } from './edge-view.js';
import { markRenderDirty } from './render-scheduler.js';
import { ensureObjectBvh } from './bvh.js';
import { dropEdgesCacheFor, disposeSubtreeMaterials } from './viewstate.js';
import { markFurnitureLinesChanged, markFurnitureLinesMoved } from './furn/line-batch.js';
import { markDraftLinesChanged, markDraftLinesMoved } from './draft-batch.js';

/**
 * Обновить трансформ группы узла по модели (позиция + кватернион).
 * Геометрия при этом НЕ перестраивается — меняется только где стоит узел.
 *
 * @param {object} obj группа узла в сцене (three.Object3D)
 * @param {object} node узел модели
 * @returns {boolean} true — если трансформ реально обновлён
 */
export function syncNodeTransform(obj, node) {
  if (!obj || !node) return false;
  let changed = false;
  const p = node.pos;
  if (p && (p.x !== undefined || p.y !== undefined || p.z !== undefined)) {
    const x = p.x || 0, y = p.y || 0, z = p.z || 0;
    if (obj.position.x !== x || obj.position.y !== y || obj.position.z !== z) {
      obj.position.set(x, y, z);
      changed = true;
    }
  }
  const q = node.quat;
  if (q && (q.x !== undefined || q.y !== undefined || q.z !== undefined || q.w !== undefined)) {
    const x = q.x || 0, y = q.y || 0, z = q.z || 0, w = q.w === undefined ? 1 : q.w;
    if (obj.quaternion.x !== x || obj.quaternion.y !== y || obj.quaternion.z !== z || obj.quaternion.w !== w) {
      obj.quaternion.set(x, y, z, w);
      changed = true;
    }
  }
  if (!changed) return false;
  obj.updateMatrix();
  markFurnitureLinesMoved();
  markDraftLinesMoved();
  markRenderDirty();
  return true;
}

/** uid'ы всех узлов поддерева объекта (в т.ч. сам объект). */
function subtreeUids(obj, out = []) {
  const n = obj.userData && obj.userData.node;
  if (n && n.uid !== undefined && n.uid !== null) out.push(String(n.uid));
  for (const c of obj.children || []) subtreeUids(c, out);
  return out;
}

/**
 * Перерегистрировать поддерево объекта в карте uid → объект.
 *
 * У узла и его меша ОДИН И ТОТ ЖЕ userData.node ⇒ один и тот же uid.
 * В карте должен лежать ОБЪЕКТ УЗЛА (группа), а не меш: по группе строятся
 * трансформ и пересборка. Поэтому первый найденный (группа обходится раньше
 * своих детей) и не перезаписывается.
 */
export function registerSubtree(obj, objByUid) {
  if (!obj || !objByUid) return 0;
  let n = 0;
  obj.traverse(o => {
    const nd = o.userData && o.userData.node;
    if (!nd || nd.uid === undefined || nd.uid === null) return;
    const key = String(nd.uid);
    if (objByUid.has(key)) return;
    objByUid.set(key, o);
    n++;
  });
  return n;
}

// Пересобранный объект строится с базовыми материалами (цвет материала):
// возвращаем на панели текстуры материалов и кромочных лент, иначе после
// правки контура/толщины/материала текстура «слетает» до перезагрузки.
function retextureRebuilt(fresh) {
  if (!fresh) return;
  applyMaterialTextures(fresh, markRenderDirty).catch(() => {});
  applyEdgeTextures(fresh, markRenderDirty).catch(() => {});
}

/**
 * Пересобрать объект узла НА МЕСТЕ: старый объект удаляется, новый строится
 * тем же buildNode и возвращается на прежнее место в списке детей (порядок
 * влияет на порядок отрисовки и на перехват клика).
 *
 * Узел скрыт (visible = 0/'0'/false) ⇒ объект не строится — ровно как при
 * полной пересборке сцены (скрытые элементы не «всплывают»).
 *
 * @param {object} node узел модели
 * @param {Map} objByUid карта uid → объект сцены
 * @returns {object|null} новый объект узла (null — узел скрыт/не найден)
 */
export function rebuildNodeInPlace(node, objByUid) {
  if (!node || node.uid === undefined || node.uid === null) return null;
  markRenderDirty();
  const key = String(node.uid);
  const old = objByUid.get(key);
  if (!old || !old.parent) return null;
  const parent = old.parent;
  const idx = parent.children.indexOf(old);
  // убрать старое поддерево из карты (uid'ы потомков сменятся)
  for (const u of subtreeUids(old)) objByUid.delete(u);
  parent.remove(old);
  old.traverse(d => { if (d.geometry) d.geometry.dispose(); });
  disposeSubtreeMaterials(old); // perf3d(d): per-node клоны старого поддерева
  dropEdgesCacheFor(old); // исходные геометрии умерли — их рёбра из кэша вслед
  const fresh = buildNode(node, parent);
  markFurnitureLinesChanged();
  markDraftLinesChanged();
  if (!fresh) return null;                 // узел скрыт — объекта нет
  ensureObjectBvh(fresh, 48);
  retextureRebuilt(fresh);
  // buildNode добавил объект в конец списка детей — вернуть на прежнее место
  const at = parent.children.indexOf(fresh);
  if (at >= 0) parent.children.splice(at, 1);
  parent.children.splice(Math.max(0, Math.min(idx, parent.children.length)), 0, fresh);
  registerSubtree(fresh, objByUid);
  stampSceneSignatures(fresh);
  return fresh;
}

/**
 * Внешний CSG-предок объекта (§L14): последний вверх по цепочке родителей
 * узел-булева (класс 1004). Вложенные булевы (1004 в 1004, §L13) пересчитываются
 * целиком пересборкой внешнего — collectCsgOps собирает операнды рекурсивно.
 *
 * @param {object} obj объект узла в сцене (three.Object3D)
 * @returns {object|null} группа внешнего CSG-узла (null — объекта нет вне CSG)
 */
export function csgOuterAncestor(obj) {
  let found = null;
  for (let x = obj && obj.parent; x; x = x.parent) {
    const n = x.userData && x.userData.node;
    if (n && n.type === 'csg' && n.csgType !== undefined) found = x;
  }
  return found;
}

/**
 * Пересчитать результаты CSG после сдвига/перестройки операндов (§L14):
 * булев результат — меш-ребёнок группы CSG, при переносе операнда манипулятором
 * или его точечной пересборке (ресайз) он остаётся старым. Пересобираем
 * внешнего CSG-предка каждого затронутого узла на месте (buildNode перезапустит
 * булеву в BREP-воркере; в node-тестах воркера нет — остаёмся на частях).
 * Каждый CSG-предок пересобирается не более одного раза за вызов.
 *
 * @param {object[]} nodes затронутые узлы модели (сдвинутые/перестроенные)
 * @param {Map} objByUid карта uid → объект сцены
 * @returns {object[]} пересобранные CSG-узлы
 */
export function refireCsgResults(nodes, objByUid) {
  const out = [];
  const seen = new Set();
  for (const n of nodes || []) {
    if (!n || n.uid === undefined || n.uid === null) continue;
    const o = objByUid.get(String(n.uid));
    if (!o) continue;
    const a = csgOuterAncestor(o);
    const an = a && a.userData && a.userData.node;
    if (!an || an.uid === undefined || an.uid === null) continue;
    const key = String(an.uid);
    if (seen.has(key)) continue;
    seen.add(key);
    const fresh = rebuildNodeInPlace(an, objByUid);
    if (fresh) out.push(fresh);
  }
  return out;
}

/**
 * Разбор плана эластичного ресайза: какие узлы изменили ГЕОМЕТРИЮ
 * (растянутые панели и выросшие рамки), а какие только сдвинулись.
 *
 * @param {object} plan план planElasticResizeModel / planElasticMinResizeModel
 * @returns {{geom: Set<string>, moved: Set<string>}}
 */
export function planChangedNodes(plan) {
  const geom = new Set();
  const moved = new Set();
  if (!plan || !plan.tree) return { geom, moved };
  for (const k of (plan.scale ? plan.scale.keys() : [])) geom.add(String(k));
  for (const k of (plan.grow ? plan.grow.keys() : [])) geom.add(String(k));
  for (const n of plan.tree.nodes || []) {
    const key = String(n.uid);
    if (geom.has(key)) continue;                 // геометрия важнее сдвига
    if (plan.shift && plan.shift.has(key)) moved.add(key);
  }
  return { geom, moved };
}

/** Первый меш внутри объекта узла (панель/тело) — для пересборки BREP. */
export function meshOf(obj) {
  if (!obj) return null;
  if (obj.isMesh && !obj.userData.edge) return obj;
  let found = null;
  // полосы кромок (edge-band) несут node панели, но телом панели не являются
  obj.traverse(d => { if (!found && d.isMesh && d.userData && d.userData.node && !d.userData.edge) found = d; });
  return found;
}

/* ───────────────────────── синхронизация по дереву модели ─────────────────────────
 *
 * После скрипта/отката нельзя пересобирать ВСЮ сцену: это заново считает BREP
 * всех панелей. Здесь дерево модели сравнивается с уже построенной сценой по
 * uid и подписи собственных полей узла (без детей):
 *   • новый узел — строится только его поддерево;
 *   • изменённый узел — пересобирается только он (и его дети — как buildNode);
 *   • неизменившийся — остаётся в сцене, обновляется только userData.node;
 *   • исчезнувший — удаляется из сцены.
 * BREP пересчитывается хозяином только для added/rebuilt-панелей.
 */

function keyOf(node) {
  const u = node && node.uid;
  return u === undefined || u === null ? null : String(u);
}

// Большие массивы чисел (треугольники importmesh: на MEBCOM1169 84 узла дают
// ~590 МБ JSON) не сериализуем целиком — длина + сэмплированный хеш.
function sigArrayHash(a) {
  const n = a.length;
  let h = 2166136261;
  const step = Math.max(1, Math.floor(n / 128));
  for (let i = 0; i < n; i += step) {
    const x = Number(a[i]) || 0;
    h ^= Math.round(x * 1000);
    h = Math.imul(h, 16777619);
  }
  return '#' + n + ':' + (h >>> 0) + ':' + (a[0] || 0) + ':' + (a[n - 1] || 0);
}
function sigReplacer(key, value) {
  if (value == null) return value;
  if (ArrayBuffer.isView(value)) return sigArrayHash(value);
  if (Array.isArray(value) && value.length > 1000 && typeof value[0] === 'number') return sigArrayHash(value);
  return value;
}
/** Подпись СОБСТВЕННЫХ полей узла — дети сравниваются отдельно, по uid. */
export function nodeSignature(node) {
  if (!node) return '';
  const { children, ...own } = node;
  try { return JSON.stringify(own, sigReplacer); }
  catch (e) { return String(own && own.name); }
}

/** Запомнить подписи всего поддерева — база для следующего точечного сравнения. */
export function stampSceneSignatures(obj) {
  if (!obj) return;
  // один узел модели висит на нескольких сценовых объектах (группа, меш,
  // кромки) — подпись считаем один раз на объект-узел
  const cache = new WeakMap();
  const walk = (o) => {
    const n = o.userData && o.userData.node;
    if (n) {
      let sig = cache.get(n);
      if (sig === undefined) { sig = nodeSignature(n); cache.set(n, sig); }
      o.userData.__sig = sig;
    }
    for (const c of o.children || []) walk(c);
  };
  walk(obj);
}

function dropSubtree(obj, objByUid, removed) {
  if (!obj) return;
  for (const u of subtreeUids(obj)) {
    objByUid.delete(u);
    if (removed) removed.push(u);
  }
  const parent = obj.parent;
  if (parent) parent.remove(obj);
  obj.traverse(d => { if (d.geometry) d.geometry.dispose(); });
  disposeSubtreeMaterials(obj); // perf3d(d): per-node клоны удалённого поддерева
  markFurnitureLinesChanged();
  markDraftLinesChanged();
}

function placeAt(parent, obj, index) {
  const at = parent.children.indexOf(obj);
  if (at < 0) return;
  if (at === index) return;
  parent.children.splice(at, 1);
  parent.children.splice(Math.max(0, Math.min(index, parent.children.length)), 0, obj);
}

function syncChildren(node, parentObj, objByUid, out) {
  const ownKey = keyOf(node);
  // Геометрия/рёбра внутри объекта узла переиспользуют userData.node родителя —
  // это НЕ дети модели, их нельзя ни удалять, ни искать в карте uid.
  const desired = (node.children || []).filter(c => keyOf(c) !== null && keyOf(c) !== ownKey);
  const wanted = new Set(desired.map(keyOf));
  // Сначала убрать то, чего больше нет в модели (целым поддеревом).
  for (const o of [...parentObj.children]) {
    const nd = o.userData && o.userData.node;
    const k = keyOf(nd);
    if (k === null || k === ownKey) continue;
    if (!wanted.has(k)) dropSubtree(o, objByUid, out.removed);
  }
  // Построить/обновить детей, затем выставить порядок как в модели.
  for (const child of desired) syncNode(child, parentObj, objByUid, out);
  let cursor = 0;
  for (const child of desired) {
    const o = objByUid.get(keyOf(child));
    if (!o || o.parent !== parentObj) continue;
    placeAt(parentObj, o, cursor);
    cursor++;
  }
}

function syncNode(node, parentObj, objByUid, out) {
  const key = keyOf(node);
  if (key === null) return null;
  let obj = objByUid.get(key);
  if (obj && obj.parent !== parentObj) { dropSubtree(obj, objByUid, out.removed); obj = null; }
  const sig = nodeSignature(node);
  if (!obj) {
    const fresh = buildNode(node, parentObj);
    if (!fresh) return null;
    ensureObjectBvh(fresh, 48);
    retextureRebuilt(fresh);
    registerSubtree(fresh, objByUid);
    stampSceneSignatures(fresh);
    out.added.push(node);
    if (node.panel) out.panels.push(node);
    return fresh;
  }
  if (obj.userData.__sig !== sig) {
    const fresh = rebuildNodeInPlace(node, objByUid);
    if (!fresh) return null;
    stampSceneSignatures(fresh);
    out.rebuilt.push(node);
    if (node.panel) out.panels.push(node);
    return fresh;
  }
  // Узел тот же по данным — важен лишь актуальный объект модели.
  obj.userData.node = node;
  syncChildren(node, obj, objByUid, out);
  return obj;
}

/**
 * Точечно привести сцену к дереву модели.
 * @returns {{group: object|null, added: object[], rebuilt: object[], removed: string[], panels: object[]}}
 */
export function syncSceneTree(root, group, objByUid) {
  const out = { group, ok: false, added: [], rebuilt: [], removed: [], panels: [] };
  if (!root || !group) return out;
  const rk = keyOf(root);
  if (rk === null) return out;
  // `group` — контейнер сцены (bazis-model), а узел корня — его ребёнок.
  // Иногда корнем могут отдать сам объект узла — поддерживаем оба случая.
  const rootObj = keyOf(group.userData && group.userData.node) === rk
    ? group
    : (group.children || []).find(o => keyOf(o.userData && o.userData.node) === rk);
  if (!rootObj) return out;
  const parent = rootObj === group ? (group.parent || null) : group;
  const fresh = syncNode(root, parent, objByUid, out);
  if (fresh) out.ok = true;
  out.removed = [...new Set(out.removed)];
  return out;
}
