// api/elastic.js — namespace `elasticTransformation` (d.ts:11250-11270).
//
// Контракт Базиса (bazis-api.d.ts):
//   ObjectIsElasticBlock(obj)          — признак «это эластичный блок»;
//   LoadElasticParameters(list, create) — {planes:[{axis,position,weight}],
//                                          sizeMin, sizeMax, sizeStep};
//   SaveElasticParameters(list, ep)     — записать параметры обратно;
//   ResizeObject(obj, newSize)          — изменить ЛОКАЛЬНЫЙ размер блока;
//   GetObjectLocalSize(obj)             — локальный размер (габарит рамки);
//   GetObjectMinLocalPoint(obj)         — минимальная точка в ЛСК;
//   ElasticAxis                          — {x:'x', y:'y', z:'z'}.
//
// ЗАМЕР по боевому скрипту «NormalizeSelectedElasticObjectSize20.js»:
//   • `GetObjectLocalSize` возвращает РАЗМЕР (не габарит) в ЛСК;
//   • `ResizeObject(obj, {x,y,z})` задаёт НОВЫЙ размер (не дельту);
//   • скрипт проверяет эластичность оси пробным ресайзом на 1 мм с откатом
//     (`historyOperations.RegisterObjectChanging` + `RevertCurrentChanges`).
//
// Механика ресайза — та же, что у манипулятора вьювера:
//   src/b3d/elastic-model.js → planElasticResizeModel + applyElasticPlanModel.
// Размеры в .b3d приходят из model.xml (в .b3d sizeMin/sizeMax/sizeStep не
// сериализуются ⇒ нули).

import {
  planElasticResizeModel,
  planPanelResizeModel,
  applyElasticPlanModel,
  subtreeBBoxLocal,
  modelWorldFrame,
} from '../../b3d/elastic-model.js';
import { quatRot } from '../../b3d/xform.js';

const AXES = ['x', 'y', 'z'];

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

/** Индекс локальной оси по имени ('x'|'y'|'z'|0|1|2). */
function axisIdx(a) {
  if (typeof a === 'number') return a === 1 ? 1 : a === 2 ? 2 : 0;
  const s = String(a == null ? '' : a).trim().toLowerCase();
  if (s === 'y' || s === '1') return 1;
  if (s === 'z' || s === '2') return 2;
  return 0;
}

const vec3 = (o) => ({
  x: num(o && o.x),
  y: num(o && o.y),
  z: num(o && o.z),
});

/**
 * @param {object} deps {model, host, notify} — notify(root) пересобирает сцену.
 * @returns {object} namespace `elasticTransformation`
 */
export function createElasticApi(deps = {}) {
  const model = deps.model;
  const host = deps.host || {};
  const notify = deps.notify || (() => {});

  const nodeOf = (arg) => (model && model.nodeOfArg ? model.nodeOfArg(arg) : null);
  const root = () => (model && model.rootNode ? model.rootNode() : null);

  /** Локальный размер узла (габарит содержимого в его ЛСК). */
  function localSize(node) {
    const lb = subtreeBBoxLocal(node);
    return { x: lb.max[0] - lb.min[0], y: lb.max[1] - lb.min[1], z: lb.max[2] - lb.min[2] };
  }

  /** Минимальная точка габарита в ЛСК узла. */
  function localMin(node) {
    const lb = subtreeBBoxLocal(node);
    return { x: lb.min[0], y: lb.min[1], z: lb.min[2] };
  }

  /** Узел — эластичный блок? */
  function isElasticBlock(node) {
    if (!node) return false;
    const t = node.type;
    if (t !== 'block' && t !== 'asm' && t !== 'asmkit') return false;
    const el = node.elastic;
    if (!el) return false;
    return !!(el.planes && el.planes.length) || !!(el.min || el.max || el.step);
  }

  /**
   * Изменить ЛОКАЛЬНЫЙ размер объекта по одной оси.
   * @returns {boolean} true — размер применён.
   */
  function resizeLocalAxis(node, localAxis, targetSize) {
    const r = root();
    if (!r || !node) return false;
    const cur = localSize(node)[AXES[localAxis]];
    const d = num(targetSize) - cur;
    if (Math.abs(d) < 1e-6) return false;
    const frame = modelWorldFrame(r, node.uid);
    if (!frame) return false;
    const e = [0, 0, 0];
    e[localAxis] = 1;
    const dir = quatRot(frame.quat, e);
    let worldAxis = 0;
    for (let i = 1; i < 3; i++) if (Math.abs(dir[i]) > Math.abs(dir[worldAxis])) worldAxis = i;
    const sign = dir[worldAxis] >= 0 ? 1 : -1;
    const delta = d * sign;
    const isBlock = node.type === 'block' || node.type === 'asm' || node.type === 'asmkit';
    const plan = isBlock
      ? planElasticResizeModel(r, { blockUid: node.uid, axis: worldAxis, delta, autoPlanes: 'target' })
      : planPanelResizeModel(r, { uid: node.uid, axis: worldAxis, delta, side: 1 });
    if (!plan) return false;
    applyElasticPlanModel(r, plan);
    return true;
  }

  return {
    /** Оси эластичной плоскости (d.ts: ElasticAxis). */
    ElasticAxis: { x: 'x', y: 'y', z: 'z' },

    /** Эластичный ли это блок. */
    ObjectIsElasticBlock(obj) {
      return isElasticBlock(nodeOf(obj));
    },

    /** Локальный размер объекта (габарит рамки в ЛСК). */
    GetObjectLocalSize(obj) {
      const node = nodeOf(obj);
      if (!node) return { x: 0, y: 0, z: 0 };
      return localSize(node);
    },

    /** Минимальная точка габарита в ЛСК объекта. */
    GetObjectMinLocalPoint(obj) {
      const node = nodeOf(obj);
      if (!node) return { x: 0, y: 0, z: 0 };
      return localMin(node);
    },

    /**
     * Параметры эластичности объекта.
     * @param {object} list структурный объект (блок)
     * @param {boolean} [createIfNotExist] создать пустые параметры, если их нет
     * @returns {undefined|{planes:Array, sizeMin:object, sizeMax:object, sizeStep:object}}
     */
    LoadElasticParameters(list, createIfNotExist = false) {
      const node = nodeOf(list);
      if (!node) return undefined;
      const el = node.elastic;
      if (!el && !createIfNotExist) return undefined;
      const src = el || { planes: [] };
      const planes = (src.planes || []).map((p) => ({
        axis: AXES[axisIdx(p.axis)],
        position: num(p.pos),
        weight: num(p.weight != null ? p.weight : p.w, 1) || 1,
      }));
      return {
        planes,
        sizeMin: vec3(src.min),
        sizeMax: vec3(src.max),
        sizeStep: vec3(src.step),
      };
    },

    /** Записать параметры эластичности в объект. */
    SaveElasticParameters(list, ep) {
      const node = nodeOf(list);
      if (!node || !ep) return false;
      const src = ep || {};
      const planes = (src.planes || []).map((p) => ({
        axis: axisIdx(p.axis),
        pos: num(p.position != null ? p.position : p.pos),
        weight: num(p.weight, 1) || 1,
      }));
      node.elastic = {
        ...(node.elastic || {}),
        planes,
        min: vec3(src.sizeMin),
        max: vec3(src.sizeMax),
        step: vec3(src.sizeStep),
      };
      notify(root());
      return true;
    },

    /**
     * Изменить размер структурного объекта (новый ЛОКАЛЬНЫЙ размер).
     * @param {object} obj объект (блок)
     * @param {{x:number,y:number,z:number}} newSize новый размер в ЛСК
     */
    ResizeObject(obj, newSize) {
      const node = nodeOf(obj);
      if (!node || !newSize) return false;
      let ok = false;
      for (let a = 0; a < 3; a++) {
        const v = num(newSize[AXES[a]], NaN);
        if (!Number.isFinite(v)) continue;
        if (resizeLocalAxis(node, a, v)) ok = true;
      }
      if (ok) notify(root());
      return ok;
    },
  };
}
