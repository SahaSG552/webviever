// src/b3d/elastic.js — ЭЛАСТИЧНЫЙ БЛОК: секущие плоскости и ресайз.
//
// Источник данных (замерено на корпусе, docs/agents/elastic.md):
//   блок (класс 1005) → Drawing:t0 → Document:t0 → Elastic:t0 → ArtPos:t0 × N
//   ArtPos = { Elem:int (ось 0..2; 0 = X НЕ сериализуется), Cuts:float (положение), Recurse:float }
//
// Положение плоскости (`Cuts`) — в системе координат КОРНЕВОГО блока (мировые
// координаты модели), а не в локальной системе блока (замерено: у блока
// «верх полик царги» мировой габарит X 16..584, а его плоскость X@567).
//
// ПРАВИЛО РЕСАЙЗА (выведено из пары LMZHF673D1 / LMZHF673D1-2; 13 панелей,
// 28 блоков, 48 крепежей — совпадение по измеренным величинам):
//   1. Все секущие плоскости ОСИ сдвигаются на Δ (включая вложенные блоки).
//   2. Содержимое делится плоскостями: часть ЗА плоскостью (в сторону
//      растущего края) сдвигается на Δ; часть ПЕРЕД плоскостью не меняется.
//   3. Элемент, ПЕРЕСЕКАЮЩИЙ плоскость, РАСТЯГИВАЕТСЯ: его край у плоскости
//      уезжает на Δ, противоположный край остаётся на месте.
//   4. Объекты целиком за плоскостью (крепёж, блоки) сдвигаются на Δ.
//
// Привязка элемента к плоскости: ближайшая плоскость оси, не превышающая
// дальний край элемента (сначала — плоскости его собственного блока, затем
// предков; выбирается максимальная по положению).

import { classCodeOf, objectType, uidOf, posKid, posComponents, quatOf, childListKid, contourBlobOf, limitsDims } from './roles.js';
import { quatMul, quatRot, quatArr, quatConj } from './xform.js';

export const AXIS_NAME = ['X', 'Y', 'Z'];

const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10);

/**
 * Под-объект параметров эластичности (Drawing → Document → Elastic).
 * @deprecated оставлен для совместимости: реальные плоскости ищет
 *   elasticPlanesOf (обобщённое правило по собственным свойствам узла).
 */
export function elasticKid(rec) {
  const dig = (k, depth) => {
    if (!k || k.type !== 0) return null;
    if (k.name === 'Elastic') return k;
    if (depth <= 0) return null;
    for (const k2 of k.kids || []) {
      const hit = dig(k2, depth - 1);
      if (hit) return hit;
    }
    return null;
  };
  for (const k of (rec && rec.kids) || []) {
    const hit = dig(k, 3);
    if (hit) return hit;
  }
  return null;
}

// ─────────────────── ОБОБЩЁННОЕ ПРАВИЛО СЕКУЩИХ ПЛОСКОСТЕЙ ───────────────────
//
// Замерено по корпусу (44 файла .b3d, сверка с эталоном model.xml):
// плоскости лежат в СОБСТВЕННЫХ свойствах узла (не в его детях) и записываются
// ЗАПИСЬЮ-ЛИСТКОМ со СТАБИЛЬНОЙ ФОРМОЙ, но произвольными именами полей:
//
//   [ось]  позиция  [флаг]
//   (2 числовых поля)  ⇒ позиция, флаг;  ось = 0 (X)
//   (3 числовых поля)  ⇒ ось (u8/int), позиция (f64), флаг (f64)
//
// Имена полей ПЛЯШУТ от файла к файлу (замерено):
//   LMZHF673D1: ArtPos{Elem, Cuts, Recurse}      (axis, pos, flag)
//   LERCOM1055:  width{Code, Elem, ParData}      (pos, axis, flag)
//   LERCOM1058:  width{Code, Elem, Measure}      (pos, axis, flag)
//   LERCOM1059:  width{Cuts, Hole, Measure}      (pos, axis, flag)
//   LERCOM1065:  Author{DirZ, DateTime}          (pos, flag)
//
// Контейнеры тоже пляшут (Elastic/ArtPos, Drawing/width, AreaStep/Contour/…)
// ⇒ ищем ПО ФОРМЕ записи, а не по именам.
//
// Проверка по корпусу: 2103 из 2103 блоков с <elastic> в эталоне model.xml
// восстановлены ПОЛНОСТЬЮ (ось, позиция, порядок) — 100 %.
//
// СИСТЕМА КООРДИНАТ: позиция — в ЛОКАЛЬНОЙ системе блока-владельца, вдоль его
// локальной оси (совпадает с API Базиса: ElasticPlane.position — «значение на
// оси», ElasticParameters грузятся в ЛСК объекта, см. bazis-api.d.ts).

const isF64 = (k) => k && typeof k.v === 'number' && (k.type === 5 || k.type === 10);
const isIntKind = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4);

/**
 * Плоскости узла: [{axis, pos, recurse, art, cutsKid}] (axis: 0=X, 1=Y, 2=Z).
 *
 * Обход ТОЛЬКО собственных свойств узла: вложенные объекты (записи с кодом
 * класса) и поле-список детей пропускаются — у них свои плоскости.
 *
 * @param {object} rec запись узла
 * @returns {Array} плоскости в порядке сериализации
 */
export function elasticPlanesOf(rec) {
  if (!rec) return [];
  const listKid = childListKid(rec);
  const out = [];
  const walk = (r, depth) => {
    if (depth > 5) return;
    for (const k of r.kids || []) {
      if (k.type !== 0) continue;
      if (k === listKid) continue;                       // поле-список детей
      if (classCodeOf(k) !== null) continue;             // вложенный объект
      const kids = k.kids || [];
      const nums = kids.filter(isNum);
      const leaf = kids.every((x) => x.type !== 0);
      if (leaf && nums.length === 2 && isF64(nums[0]) && isF64(nums[1])) {
        // 2 числа ⇒ [позиция, флаг]; ось НЕ сериализуется (всегда X).
        out.push({ axis: 0, pos: nums[0].v, recurse: nums[1].v, art: k, cutsKid: nums[0], flagKid: nums[1], axisKid: null });
      } else if (leaf && nums.length === 3 && isIntKind(nums[0]) && isF64(nums[1]) && isF64(nums[2])) {
        // 3 числа ⇒ [ось (int), позиция, флаг].
        const v = nums[0].v | 0;
        out.push({
          axis: v === 1 ? 1 : (v === 2 ? 2 : 0),
          pos: nums[1].v, recurse: nums[2].v, art: k, cutsKid: nums[1],
          flagKid: nums[2], axisKid: nums[0],
        });
      }
      walk(k, depth + 1);
    }
  };
  walk(rec, 0);
  return out;
}

// ─────────────────────────── ЗАПИСЬ ПЛОСКОСТЕЙ В .b3d ───────────────────────────
//
// Плоскости лежат в СОБСТВЕННЫХ свойствах записи блока «листками» устойчивой
// формы (2 числа ⇒ позиция+флаг, ось X; 3 числа ⇒ ось+позиция+флаг).
// Имена полей и контейнеров ПЛЯШУТ от файла к файлу ⇒ при записи мы НЕ
// синтезируем имена, а работаем с существующими листками:
//   • правка позиции/оси/флага — прямо в листке;
//   • новая плоскость — КОПИЯ существующего листка (форма и имена из файла);
//   • удаление — листок вынимается из контейнера.
//
// Ограничение формата: если в записи блока НЕТ ни одного листка-плоскости,
// плоскость записать НЕЛЬЗЯ (неизвестны имена полей) ⇒ unserializable.

/** Родитель узла в дереве записей (первый, у кого target — ребёнок). */
export function parentOf(root, target) {
  if (!root || !target) return null;
  const stack = [root];
  while (stack.length) {
    const r = stack.pop();
    for (const k of r.kids || []) {
      if (k === target) return r;
      if (k && k.kids && k.kids.length) stack.push(k);
    }
  }
  return null;
}

/** Глубокая копия узла записи (контейнера плоскости). */
function cloneNode(node) {
  if (!node) return node;
  return {
    name: node.name,
    idx: node.idx,
    nameIndex: node.nameIndex,
    type: node.type,
    v: node.v,
    raw: node.raw,
    kids: (node.kids || []).map(cloneNode),
  };
}

/** Числовые поля листка плоскости — в том же порядке, что и при чтении. */
function planeNums(art) {
  return ((art && art.kids) || []).filter(isNum);
}

/**
 * Записать секущие плоскости блока в запись .b3d.
 *
 * @param {object} rec запись блока
 * @param {Array} want [{axis:0|1|2, pos:мм, recurse}] — в локальной СК владельца
 * @returns {{changed:boolean, added:number, removed:number, unserializable:number}}
 */
export function patchElasticPlanes(rec, want) {
  const res = { changed: false, added: 0, removed: 0, unserializable: 0 };
  if (!rec) return res;
  const cur = elasticPlanesOf(rec);
  const list = (want || []).filter((p) => p && Number.isFinite(Number(p.pos)));
  if (!cur.length && !list.length) return res;

  // 1. Попарное сопоставление ПО ПОРЯДКУ: порядок плоскостей в модели
  //    совпадает с порядком листков в записи (adapter читает их по порядку).
  //    Плоскость i модели пишется в i-й листок; лишние листки удаляются,
  //    лишние плоскости добавляются копией существующего листка.
  const n = Math.min(cur.length, list.length);
  for (let i = 0; i < n; i++) {
    const c = cur[i];
    const w = list[i];
    const ax = w.axis | 0;
    const pos = Math.round(Number(w.pos) * 1000) / 1000;
    const setFlag = () => {
      if (!c.flagKid || w.recurse == null) return;
      const rf = Number(w.recurse);
      if (Number.isFinite(rf) && Math.abs(Number(c.flagKid.v) - rf) > 1e-9) {
        c.flagKid.v = rf; res.changed = true;
      }
    };
    if (c.axisKid) {
      // трёхчисловой листок: [ось, позиция, флаг]
      if (Number(c.axisKid.v) !== ax) { c.axisKid.v = ax; res.changed = true; }
      if (Math.abs(Number(c.cutsKid.v) - pos) > 6e-4) { c.cutsKid.v = pos; res.changed = true; }
      setFlag();
      continue;
    }
    // двуxчисловой листок: [позиция, флаг] — ось не сериализуется (только X)
    if (ax === 0) {
      if (Math.abs(Number(c.cutsKid.v) - pos) > 6e-4) { c.cutsKid.v = pos; res.changed = true; }
      setFlag();
      continue;
    }
    // нужна другая ось ⇒ листок заменяем копией трёхчислового
    const tpl = cur.find((x) => x.axisKid && x !== c);
    const parent = parentOf(rec, c.art);
    const at = parent ? (parent.kids || []).indexOf(c.art) : -1;
    if (!tpl || !parent || at < 0) { res.unserializable++; continue; }
    const copy = cloneNode(tpl.art);
    const nums = planeNums(copy);
    if (nums.length !== 3) { res.unserializable++; continue; }
    nums[0].v = ax;
    nums[1].v = pos;
    if (w.recurse != null) nums[2].v = Number(w.recurse);
    parent.kids[at] = copy;
    res.changed = true;
  }

  // 2. Добавление лишних плоскостей — копией существующего листка.
  for (let i = n; i < list.length; i++) {
    const w = list[i];
    const ax = w.axis | 0;
    // Шаблон: листок с ОСЬЮ (3 числа) — в него можно положить любую ось;
    // иначе — любой листок (тогда ось только X).
    const tpl = cur.find((c) => c.axisKid) || cur[0] || null;
    if (!tpl) { res.unserializable++; continue; }
    if (!tpl.axisKid && ax !== 0) { res.unserializable++; continue; }
    const parent = parentOf(rec, tpl.art);
    if (!parent) { res.unserializable++; continue; }
    const copy = cloneNode(tpl.art);
    const nums = planeNums(copy);
    const pos = Math.round(Number(w.pos) * 1000) / 1000;
    if (nums.length === 3) {
      nums[0].v = ax;
      nums[1].v = pos;
      if (w.recurse != null) nums[2].v = Number(w.recurse);
    } else if (nums.length === 2) {
      nums[0].v = pos;
      if (w.recurse != null) nums[1].v = Number(w.recurse);
    } else {
      res.unserializable++;
      continue;
    }
    parent.kids.push(copy);
    res.added++;
    res.changed = true;
  }

  // 3. Удаление лишних листков.
  for (let i = n; i < cur.length; i++) {
    const parent = parentOf(rec, cur[i].art);
    const at = parent ? (parent.kids || []).indexOf(cur[i].art) : -1;
    if (!parent || at < 0) { res.unserializable++; continue; }
    parent.kids.splice(at, 1);
    res.removed++;
    res.changed = true;
  }
  return res;
}

/** Все блоки с плоскостями в дереве модели: [{uid, rec, name, planes}]. */
export function elasticBlocks(roots, opts = {}) {
  const out = [];
  const branch = modelBranch(roots, opts);
  const walk = (rec) => {
    if (classCodeOf(rec) === 1005) {
      const planes = elasticPlanesOf(rec);
      if (planes.length) out.push({ uid: uidOf(rec), rec, name: nameOfRec(rec), planes });
    }
    for (const ch of kidsOf(rec)) walk(ch);
  };
  // верхний уровень модели — дети ветки модели (не поле-список!): см. adapter.js
  for (const ch of (branch && branch.kids) || []) walk(ch);
  return out;
}

function nameOfRec(rec) {
  const s = (rec && rec.kids || []).find((x) => x.type === 6);
  return s ? String(s.v).replace(/\r/g, ' ').trim() : '';
}

/** Ветка модели (ребёнок корня № 4) — её дети — верхний уровень модели. */
export function modelBranch(roots, opts = {}) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const idx = opts.modelRoot !== undefined ? opts.modelRoot : 4;
  return kids[idx] || null;
}

/** Дети объекта (поле-список). */
function kidsOf(rec) {
  const lk = childListKid(rec);
  return (lk && lk.kids) || [];
}

// ─────────────────────────── СБОР ДЕРЕВА С МИРОВЫМИ РАМКАМИ ───────────────────────────

/** Обход поддерева блока: node = {rec, uid, type, wp, wq, wquatInv, parent, chain, ownPlanes, bbox}. */
export function collectElasticTree(roots, blockUid, opts = {}) {
  const branch = modelBranch(roots, opts);
  let start = null;
  const find = (rec) => {
    if (String(uidOf(rec)) === String(blockUid)) { start = rec; return true; }
    for (const ch of kidsOf(rec)) if (find(ch)) return true;
    return false;
  };
  if (!branch) return null;
  for (const ch of (branch.kids || [])) if (find(ch)) break;
  if (!start) return null;

  const nodes = [];
  const walk = (rec, parent, wp, wq, chain) => {
    const qq = quatArr(quatOf(rec));
    const pk = posKid(rec);
    const pc = pk ? posComponents(pk) : null;
    const lp = pc ? [pc.x, pc.y, pc.z] : [0, 0, 0];
    const rp = quatRot(wq, lp);
    const world = [wp[0] + rp[0], wp[1] + rp[1], wp[2] + rp[2]];
    const wqn = quatMul(wq, qq);
    const own = classCodeOf(rec) === 1005 ? worldPlanes(elasticPlanesOf(rec), world, wqn) : [];
    const node = {
      rec, uid: uidOf(rec), type: objectType(rec) || 'object',
      wp: world, wq: wqn, wquatInv: quatConj(wqn),
      parent, chain: chain.slice(), ownPlanes: own,
      path: (parent ? parent.path : []).concat([`${nameOfRec(rec)}#${uidOf(rec)}`]),
    };
    nodes.push(node);
    for (const ch of kidsOf(rec)) walk(ch, node, world, wqn, chain.concat(own));
  };
  walk(start, null, [0, 0, 0], [0, 0, 0, 1], []);
  for (let i = nodes.length - 1; i >= 0; i--) nodes[i].bbox = nodeBBox(nodes[i], nodes);
  return { start, nodes, byUid: new Map(nodes.map((n) => [String(n.uid), n])) };
}

/**
 * Плоскости блока в МИРОВОЙ системе.
 *
 * Позиция плоскости в .b3d — ЛОКАЛЬНАЯ (в системе владельца, вдоль его
 * локальной оси). Здесь она переводится в мир по рамке владельца:
 *   worldAxis — ведущая мировая ось (повороты кратны 90°);
 *   worldPos  — мировая позиция плоскости;
 *   sign      — знак локальной оси относительно мировой.
 */
function worldPlanes(planes, wp, wq) {
  return (planes || []).map((p) => {
    const e = [0, 0, 0];
    e[p.axis] = 1;
    const dir = quatRot(wq, e);
    let wa = 0;
    for (let i = 1; i < 3; i++) if (Math.abs(dir[i]) > Math.abs(dir[wa])) wa = i;
    const sign = dir[wa] >= 0 ? 1 : -1;
    return { ...p, worldAxis: wa, worldPos: wp[wa] + p.pos * sign, sign };
  });
}

/** Габарит узла в мировых координатах: {min:[x,y,z], max:[x,y,z]} или null. */
function nodeBBox(node, all) {
  if (node.type === 'panel') {
    const prims = contourBlobOf(node.rec);
    if (!prims || !prims.length) return null;
    const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const push = (x, y) => {
      const r = quatRot(node.wq, [x, y, 0]);
      const p = [node.wp[0] + r[0], node.wp[1] + r[1], node.wp[2] + r[2]];
      for (let i = 0; i < 3; i++) { if (p[i] < bb.min[i]) bb.min[i] = p[i]; if (p[i] > bb.max[i]) bb.max[i] = p[i]; }
    };
    for (const p of prims) {
      if (p.t === 'line') { push(p.x1, p.y1); push(p.x2, p.y2); }
      else if (p.t === 'circle') { for (let i = 0; i < 16; i++) push(p.cx + p.r * Math.cos(i * Math.PI / 8), p.cy + p.r * Math.sin(i * Math.PI / 8)); }
      else if (p.t === 'arc') {
        push(p.cx, p.cy); push(p.x1, p.y1); push(p.x2, p.y2);
        for (let i = 0; i < 8; i++) {
          const a = Math.atan2(p.y1 - p.cy, p.x1 - p.cx) + (i * Math.PI) / 4;
          push(p.cx + p.r * Math.cos(a), p.cy + p.r * Math.sin(a));
        }
      }
    }
    return bb;
  }
  if (node.type === 'limits') {
    const d = limitsDims(node.rec);
    if (!d) return null;
    const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const X of [0, d.w]) for (const Y of [0, d.h]) for (const Z of [0, d.d]) {
      const r = quatRot(node.wq, [X, Y, Z]);
      const p = [node.wp[0] + r[0], node.wp[1] + r[1], node.wp[2] + r[2]];
      for (let i = 0; i < 3; i++) { if (p[i] < bb.min[i]) bb.min[i] = p[i]; if (p[i] > bb.max[i]) bb.max[i] = p[i]; }
    }
    return bb;
  }
  const kids = all.filter((n) => n.parent === node);
  let bb = null;
  for (const k of kids) {
    if (!k.bbox) continue;
    if (!bb) bb = { min: k.bbox.min.slice(), max: k.bbox.max.slice() };
    else for (let i = 0; i < 3; i++) {
      if (k.bbox.min[i] < bb.min[i]) bb.min[i] = k.bbox.min[i];
      if (k.bbox.max[i] > bb.max[i]) bb.max[i] = k.bbox.max[i];
    }
  }
  if (bb) return bb;
  return { min: node.wp.slice(), max: node.wp.slice() };
}

// ─────────────────────────── ПЛАН РЕСАЙЗА ───────────────────────────

/**
 * План ресайза блока по оси на Δ.
 *
 * СЕМАНТИКА — как в Базисе (замер по эталону LMZHF673D1 → LMZHF673D1-2):
 * секущая плоскость — РАЗРЕЗ, в который вставляется длина; материал перед
 * плоскостью неподвижен, материал за ней сдвинут на долю плоскости.
 * Вложенный эластичный блок «перехватывает» ресайз: внутри него действует его
 * собственная (ближайшая по дереву) плоскость.
 *
 * @returns {null|{axis, delta, planes, shift, grow, scale, tree}}
 *   planes — [{art, cutsKid, pos, newPos}]  (сдвиг плоскостей в записях)
 *   shift  — Map(uid → [dx,dy,dz]) ЛОКАЛЬНЫЙ сдвиг узла
 *   grow   — Map(uid → {dim, delta, origin:[dx,dy,dz]}) для limits-узлов
 *   scale  — Map(uid → {u, sign, steps, originShift}) растяжение контура панели
 */
export function planElasticResize(roots, opts = {}) {
  const axis = opts.axis | 0;
  const delta = Number(opts.delta || 0);
  if (!delta) return null;
  const tree = collectElasticTree(roots, opts.blockUid, opts);
  if (!tree) return null;

  const eAxis = [0, 0, 0];
  eAxis[axis] = 1;

  // ── НАБОРЫ ПЛОСКОСТЕЙ ПО БЛОКАМ (как в elastic-model.js): у каждого блока —
  //    свои плоскости на ресайзимой оси; узел без своих наследует набор
  //    ближайшего предка-блока (его плоскость «перехватывает» ресайз).
  //    Позиции плоскостей — МИРОВЫЕ (локальные переведены по рамке владельца).
  const sets = new Map();
  for (const n of tree.nodes) {
    const own = (n.ownPlanes || []).filter((p) => p.worldAxis === axis);
    if (own.length) {
      const list = own.slice().sort((a, b) => a.worldPos - b.worldPos);
      // вес в .b3d не сериализуется ⇒ 1 у каждой плоскости
      let cum = 0;
      const ps = list.map((p) => {
        const d = delta / list.length;
        cum += d;
        return { ...p, d, cum };
      });
      sets.set(n, {
        owner: n,
        planes: ps,
        // карта деформации: материал за плоскостью сдвинут на её долю
        map: (W) => {
          let s = 0;
          for (const p of ps) if (p.worldPos <= W) s += p.d;
          return W + s;
        },
      });
    } else {
      sets.set(n, (n.parent ? sets.get(n.parent) : null) || null);
    }
  }

  // плоскости для патча записей (локальные позиции) — считаются ПОСЛЕ обхода:
  // если владелец сам сдвинулся, его смещение вычитается (иначе начало и
  // плоскость сдвинулись бы вдвое).
  const planes = [];

  const shift = new Map();
  const grow = new Map();
  const scale = new Map();
  const disp = new Map();          // мировое смещение НАЧАЛА узла

  // Обход сверху вниз: смещение узла = величина, на которую «уехал» его
  // материал (карта деформации управляющего набора). ЛОКАЛЬНЫЙ сдвиг =
  // разность смещений узла и его родителя (в системе родителя).
  for (const n of tree.nodes) {
    const bbox = n.bbox;
    const set = sets.get(n);
    const W0 = n.wp[axis];
    const s0 = set ? set.map(W0) - W0 : 0;
    const d = (n.parent && set) ? s0 : 0;      // сам ресайзимый блок не едет
    disp.set(String(n.uid), d);
    const parentDisp = n.parent ? (disp.get(String(n.parent.uid)) || 0) : 0;
    const local = d - parentDisp;
    if (local) shift.set(String(n.uid), localShift(n, eAxis, local));
    // растяжение: панель растягивается по плоскостям набора (карта сама
    // оставляет нетронутым материал, не пересекающий разрез)
    if (set && set.planes.length) {
      if (n.type === 'panel') scale.set(String(n.uid), panelScale(n, axis, set, delta));
      else if (n.type === 'limits') grow.set(String(n.uid), limitsGrow(n, axis, delta, eAxis));
    }
  }
  // локальные новые позиции плоскостей (в записях) — с учётом сдвига владельца
  for (const n of tree.nodes) {
    const set = sets.get(n);
    if (!set || set.owner !== n) continue;
    const ownerDisp = disp.get(String(n.uid)) || 0;
    for (const p of set.planes) {
      planes.push({
        node: n, art: p.art, cutsKid: p.cutsKid, pos: p.pos,
        newPos: p.pos + (p.cum - ownerDisp) * p.sign,
      });
    }
  }
  return { axis, delta, planes, shift, grow, scale, tree, disp };
}

/** Локальный (в системе родителя) сдвиг узла на delta вдоль мировой оси. */
function localShift(node, eAxis, delta) {
  const parent = node.parent;
  if (!parent) return [0, 0, 0];
  return quatRot(parent.wquatInv, [eAxis[0] * delta, eAxis[1] * delta, eAxis[2] * delta]);
}

/**
 * Растяжение контура панели: вставка длины в разрезы (по плоскостям набора).
 *
 * sc = {u:'x'|'y', sign, steps:[{planeU, du, sign}], originShift}
 *   planeU   — локальная координата плоскости;
 *   du       — сдвиг материала за плоскостью в локальных единицах;
 *   sign     — знак локальной оси относительно мировой (по нему выбирается
 *              сторона: при sign>0 материал ЗА плоскостью — это u > planeU).
 */
function panelScale(node, axis, set, delta) {
  const e = [0, 0, 0];
  e[axis] = 1;
  const a = quatRot(node.wquatInv, e);      // мировая ось в локальной системе панели
  const useU = Math.abs(a[0]) >= Math.abs(a[1]);
  const sign = useU ? (a[0] >= 0 ? 1 : -1) : (a[1] >= 0 ? 1 : -1);
  const au = useU ? a[0] : a[1];
  const av = useU ? a[1] : a[0];
  const lb = localBBox(contourBlobOf(node.rec) || []);
  const u0 = useU ? lb.x0 : lb.y0;
  const u1 = useU ? lb.x1 : lb.y1;
  // локальная координата плоскости: world[axis] = wp[axis] + u·au + v·av
  const steps = set.planes.map((p) => ({
    planeU: (p.worldPos - node.wp[axis] - 0 * av) / (au || 1),
    du: p.d / (au || 1),
    sign,
  }));
  // начало панели само едет, если оно за плоскостью (тогда его сдвиг вычитаем
  // из карты контура — иначе край уедет дважды)
  const originShift = set.map(node.wp[axis]) - node.wp[axis];
  return { u: useU ? 'x' : 'y', sign, steps, delta, u0, u1, originShift };
}

/** Габарит контура в локальных координатах панели. */
export function localBBox(prims) {
  const bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const push = (x, y) => {
    if (x < bb.x0) bb.x0 = x; if (x > bb.x1) bb.x1 = x;
    if (y < bb.y0) bb.y0 = y; if (y > bb.y1) bb.y1 = y;
  };
  for (const p of prims || []) {
    if (p.t === 'line') { push(p.x1, p.y1); push(p.x2, p.y2); }
    else if (p.t === 'circle') { for (let i = 0; i < 16; i++) push(p.cx + p.r * Math.cos(i * Math.PI / 8), p.cy + p.r * Math.sin(i * Math.PI / 8)); }
    else if (p.t === 'arc') { push(p.cx, p.cy); push(p.x1, p.y1); push(p.x2, p.y2); }
  }
  if (!isFinite(bb.x0)) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  return bb;
}

/** Рост габарита limits-узла на delta вдоль мировой оси. */
function limitsGrow(node, axis, delta, eAxis) {
  const a = quatRot(node.wquatInv, eAxis);   // мировая ось в локальной системе узла
  let li = 0;
  if (Math.abs(a[1]) > Math.abs(a[0]) && Math.abs(a[1]) >= Math.abs(a[2])) li = 1;
  else if (Math.abs(a[2]) > Math.abs(a[0]) && Math.abs(a[2]) > Math.abs(a[1])) li = 2;
  const sign = a[li] >= 0 ? 1 : -1;
  const dim = ['w', 'h', 'd'][li];
  // Базис двигает начало рамки только если знак локальной оси противоположен
  // мировой (замерено на LMZHF673D1-2: начало рамки остаётся на месте).
  const origin = [0, 0, 0];
  return { dim, delta, origin, localAxis: li, sign };
}

/**
 * Растяжение контура панели по правилу «вставка в разрез»: материал ЗА
 * плоскостью сдвигается на её долю.
 * sc = {u:'x'|'y', sign, steps:[{planeU, du, sign}], delta, originShift}
 */
export function applyPanelScale(prims, sc) {
  if (!prims || !sc) return prims;
  const off = sc.originShift || 0;
  const steps = sc.steps || [{
    planeU: sc.planeU,
    du: (sc.delta || 0) * (sc.sign > 0 ? 1 : -1),
    sign: sc.sign,
  }];
  const map = (u) => {
    let v = u;
    for (const s of steps) {
      if (s.sign > 0 ? (u > s.planeU) : (u < s.planeU)) v += s.du;
    }
    return v - off * sc.sign;
  };
  const isU = sc.u === 'x';
  const out = [];
  for (const p of prims) {
    if (p.t === 'line') {
      const q = { ...p };
      if (isU) { q.x1 = map(p.x1); q.x2 = map(p.x2); } else { q.y1 = map(p.y1); q.y2 = map(p.y2); }
      out.push(q);
    } else if (p.t === 'circle') {
      const q = { ...p };
      if (isU) q.cx = map(p.cx); else q.cy = map(p.cy);
      out.push(q);
    } else if (p.t === 'arc') {
      const q = { ...p };
      if (isU) { q.cx = map(p.cx); q.x1 = map(p.x1); q.x2 = map(p.x2); }
      else { q.cy = map(p.cy); q.y1 = map(p.y1); q.y2 = map(p.y2); }
      out.push(q);
    } else out.push(p);
  }
  return out;
}
