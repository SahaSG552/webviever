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
import { buildNode } from './build.js';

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
  return changed;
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
  const key = String(node.uid);
  const old = objByUid.get(key);
  if (!old || !old.parent) return null;
  const parent = old.parent;
  const idx = parent.children.indexOf(old);
  // убрать старое поддерево из карты (uid'ы потомков сменятся)
  for (const u of subtreeUids(old)) objByUid.delete(u);
  parent.remove(old);
  old.traverse(d => { if (d.geometry) d.geometry.dispose(); });
  const fresh = buildNode(node, parent);
  if (!fresh) return null;                 // узел скрыт — объекта нет
  // buildNode добавил объект в конец списка детей — вернуть на прежнее место
  const at = parent.children.indexOf(fresh);
  if (at >= 0) parent.children.splice(at, 1);
  parent.children.splice(Math.max(0, Math.min(idx, parent.children.length)), 0, fresh);
  registerSubtree(fresh, objByUid);
  return fresh;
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
  if (obj.isMesh) return obj;
  let found = null;
  obj.traverse(d => { if (!found && d.isMesh && d.userData && d.userData.node) found = d; });
  return found;
}
