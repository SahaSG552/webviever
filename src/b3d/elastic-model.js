// src/b3d/elastic-model.js — РЕСАЙЗ ЭЛАСТИЧНОГО БЛОКА НА УРОВНЕ МОДЕЛИ ВЬЮВЕРА.
//
// Движок работает с ДЕРЕВОМ УЗЛОВ МОДЕЛИ — тем же, что строят src/b3d/adapter.js
// (.b3d) и src/parse.js (.model.xml):
//   узел = { uid, type, name, pos:{x,y,z}, quat:{x,y,z,w}, children:[],
//            panel?:{contour,thickness,…}, body?:{w,h,d,…}, gsize?, gmin?, elastic?:{planes} }
//
// Чем отличается от src/b3d/elastic.js (движок на уровне ЗАПИСЕЙ .b3d):
//   * ресайз применяется к УЖЕ ЗАГРУЖЕННОЙ модели ⇒ ручные правки и история не теряются;
//   * работает одинаково для .b3d и .model.xml (формат узлов общий);
//   * для XML-блоков без плоскостей плоскости создаются автоматически — по габариту.
//
// Правила ресайза — те же, что в elastic.js (замерено на паре LMZHF673D1/-2):
//   1. секущие плоскости ОСИ — места «разрыва», в которых идёт растяжение
//      (документация Базиса: sapr.ru/article/24789, /25754); их может быть
//      сколько угодно, они задают ЗОНЫ растяжения/заморозки;
//   2. изменение размера Δ делится между плоскостями оси ПО ВЕСАМ:
//      Δ_i = Δ·w_i/Σw (вес = доля деформации; по умолчанию 1);
//   3. содержимое ЗА плоскостью едет на её долю (и на доли плоскостей перед ней);
//      ПЕРЕД плоскостью — не меняется;
//   4. элемент, ПЕРЕСЕКАЮЩИЙ плоскость, РАСТЯГИВАЕТСЯ;
//   5. привязка элемента — к плоскостям СОБСТВЕННОГО блока, иначе — ближайшего
//      блока-предка.
//
// ПЛОСКОСТИ:
//   • .b3d — явные (node.elastic.planes, мировая система модели; веса в .b3d
//     не сериализуются ⇒ вес 1);
//   • .model.xml — вес есть (атрибут w), позиции — мировые;
//   • .model.xml без плоскостей ⇒ плоскости создаются автоматически: по каждой
//     оси с содержимым плоскость = дальняя грань габарита поддерева блока.
//     Авто-плоскость — это ГРАНИЦА содержимого, а не «секущий разрез» (как в
//     .b3d) ⇒ блок-владелец от неё не едет, а его содержимое у этой грани — едет.
//   Режим: resolveAutoPlanes() — если в модели есть явные плоскости (.b3d), авто-плоскости
//   не создаются (в Базисе эластичны только блоки с данными Elastic); иначе — создаются.
//   Переопределяется opts.autoPlanes (true/false).
//
// ОТЛИЧИЯ ОТ elastic.js (движок на записях) — два уточнения, найденные на XML-дереве:
//   • сам ресайзимый блок не двигается ⇒ его мировое смещение в цепочке компенсаций = 0;
//   • блок-владелец АВТО-плоскости не едет (у явной плоскости .b3d — едет: это разрез).
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { quatMul, quatRot, quatConj, quatArr } from './xform.js';
import { elasticPlanesOf, modelBranch } from './elastic.js';
import { uidOf, classCodeOf } from './roles.js';
import { edgeLen } from '../sketch/edgeband.js';
import { chainElems, chainArea } from '../contour.js';
import { sampleChain, sweep, sweepExtent } from './sweep.js';

export const AXIS_NAME = ['X', 'Y', 'Z'];

/** Зазор авто-плоскости от дальней грани габарита, мм (визуально невидим). */
export const AUTO_PLANE_GAP = 0.001;

/** Допуск «элемент пересекает плоскость», мм. */
const CROSS_TOL = 1e-6;

const round3 = (v) => Math.round(v * 1000) / 1000;

/** Номер оси: 0=X, 1=Y, 2=Z (принимает число, строку '0'/'1'/'X'/'Y'…). */
export function axisIndex(a) {
  if (typeof a === 'number') return a === 1 ? 1 : a === 2 ? 2 : 0;
  const s = String(a == null ? '' : a).trim().toUpperCase();
  if (s === '1' || s === 'Y') return 1;
  if (s === '2' || s === 'Z') return 2;
  return 0;
}

/** Корень дерева модели (принимает и сам узел, и обёртку {root, extras}). */
function modelRootOf(x) {
  if (!x) return null;
  if (x.root && Array.isArray(x.root.children)) return x.root;
  return x;
}

// ─────────────────────────── ГЕОМЕТРИЯ КОНТУРА (формат model.xml) ───────────────────────────

/**
 * Точки контура в локальной СК (для габарита).
 * Формат элемента — как в model.xml: {t:'line',p1,p2}, {t:'arc',c,p1,p2,r},
 * {t:'circle',c,r}, {t:'list',contour}. p1/p2/c — точки {x,y}.
 * sampleArc —true ⇒ дуга опрашивается (мировой габарит), иначе берутся
 * центр и концы (как в elastic.js → localBBox).
 */
export function contourPoints(contour, sampleArc) {
  const pts = [];
  const push = (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y });
  };
  for (const e of (contour && contour.elems) || []) {
    if (!e) continue;
    if (e.t === 'line') {
      push(e.p1 && e.p1.x, e.p1 && e.p1.y);
      push(e.p2 && e.p2.x, e.p2 && e.p2.y);
    } else if (e.t === 'arc') {
      const c = e.c || { x: 0, y: 0 };
      const p1 = e.p1 || { x: 0, y: 0 };
      const p2 = e.p2 || { x: 0, y: 0 };
      const r = e.r > 0 ? e.r : Math.hypot(p1.x - c.x, p1.y - c.y);
      push(c.x, c.y);
      push(p1.x, p1.y);
      push(p2.x, p2.y);
      if (sampleArc) {
        const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
        for (let i = 0; i < 8; i++) {
          const a = a1 + (i * Math.PI) / 4;
          push(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
        }
      }
    } else if (e.t === 'circle') {
      const c = e.c || { x: 0, y: 0 };
      const r = e.r || 0;
      push(c.x, c.y);
      for (let i = 0; i < 16; i++) {
        push(c.x + r * Math.cos((i * Math.PI) / 8), c.y + r * Math.sin((i * Math.PI) / 8));
      }
    } else if (e.t === 'list' && e.contour) {
      for (const p of contourPoints(e.contour, sampleArc)) pts.push(p);
    }
  }
  return pts;
}

/** Габарит контура в локальной СК: {x0,y0,x1,y1}. */
export function contourBBox(contour) {
  const bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of contourPoints(contour, false)) {
    if (p.x < bb.x0) bb.x0 = p.x;
    if (p.x > bb.x1) bb.x1 = p.x;
    if (p.y < bb.y0) bb.y0 = p.y;
    if (p.y > bb.y1) bb.y1 = p.y;
  }
  if (!isFinite(bb.x0)) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  return bb;
}

/**
 * Растяжение контура по правилу «за плоскостью — +delta» (формат model.xml).
 *
 * sc.mode:
 *   'shift' (по умолчанию) — едет часть ЗА плоскостью (в сторону +оси);
 *   'scale'                — масштабирование относительно НАЧАЛА узла
 *                            (u' = u·k); начало узла при этом само едет
 *                            (см. applyElasticPlanModel → shift).
 *
 * sc.steps — ступени растяжения (по одной на каждую секущую плоскость):
 *   [{planeU, d}] — материал за плоскостью (planeU) едет на d. Для ОДНОЙ
 *   плоскости steps = [{planeU, delta·sign}] — это прежнее поведение.
 *
 * Компенсация начала: если начало панели само смещается (originShift), то
 * координаты точек уменьшаются на originShift·sign — тогда мировое положение
 * точек «не едущей» стороны не меняется. Для осевых панелей (au = ±1) формула
 * точна; при av ≠ 0 — приближённая (как и раньше).
 */
export function scaleModelContour(contour, sc) {
  if (!contour || !sc) return contour;
  const off = sc.originShift || 0;
  // ступени растяжения: по одной на каждую секущую плоскость набора
  const steps = sc.steps || [{ planeU: sc.planeU, d: (sc.delta || 0) * (sc.sign > 0 ? 1 : -1) }];
  const map = (u) => {
    // СЕКЦИОННАЯ КАРТА: готовая функция деформации оси (локальная координата
    // панели → новая). Задаётся планом ресайза (см. buildAxisSections).
    if (sc.mapU) return sc.mapU(u);
    if (sc.mode === 'scale') return u * sc.k;
    let v = u;
    for (const s of steps) {
      if (sc.sign > 0 ? (u > s.planeU) : (u < s.planeU)) v += s.d;
    }
    return v - off * sc.sign;
  };
  const isU = sc.u === 'x';
  const elems = (contour.elems || []).map((e) => {
    if (!e) return e;
    if (e.t === 'line') {
      return {
        ...e,
        p1: { ...e.p1, [isU ? 'x' : 'y']: map(isU ? e.p1.x : e.p1.y) },
        p2: { ...e.p2, [isU ? 'x' : 'y']: map(isU ? e.p2.x : e.p2.y) },
      };
    }
    if (e.t === 'arc') {
      return {
        ...e,
        c: { ...e.c, [isU ? 'x' : 'y']: map(isU ? e.c.x : e.c.y) },
        p1: { ...e.p1, [isU ? 'x' : 'y']: map(isU ? e.p1.x : e.p1.y) },
        p2: { ...e.p2, [isU ? 'x' : 'y']: map(isU ? e.p2.x : e.p2.y) },
      };
    }
    if (e.t === 'circle') {
      return { ...e, c: { ...e.c, [isU ? 'x' : 'y']: map(isU ? e.c.x : e.c.y) } };
    }
    if (e.t === 'list' && e.contour) {
      return { ...e, contour: scaleModelContour(e.contour, sc) };
    }
    return e;
  });
  return { ...contour, elems };
}

// ─────────────────────────── ДЕРЕВО С МИРОВЫМИ РАМКАМИ ───────────────────────────

/** Поиск узла по uid с накопленной мировой рамкой. */
function locate(root, uid) {
  const want = String(uid);
  const stack = [{ node: root, wp: [0, 0, 0], wq: [0, 0, 0, 1] }];
  while (stack.length) {
    const cur = stack.pop();
    const node = cur.node;
    if (!node) continue;
    if (node.uid !== undefined && node.uid !== null && String(node.uid) === want) {
      return { node, wp: cur.wp, wq: cur.wq };
    }
    const q = quatMul(cur.wq, quatArr(node.quat));
    const p = node.pos || { x: 0, y: 0, z: 0 };
    const rp = quatRot(cur.wq, [p.x || 0, p.y || 0, p.z || 0]);
    const wp = [cur.wp[0] + rp[0], cur.wp[1] + rp[1], cur.wp[2] + rp[2]];
    const kids = node.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], wp, wq: q });
  }
  return null;
}

/** Обход поддерева: узлы с мировыми рамками (pre-order). */
function collectSubtree(node, wp, wq) {
  const nodes = [];
  const walk = (nd, parent, p, q, chain) => {
    const qq = quatMul(q, quatArr(nd.quat));
    const lp = nd.pos || { x: 0, y: 0, z: 0 };
    const rp = quatRot(q, [lp.x || 0, lp.y || 0, lp.z || 0]);
    const world = [p[0] + rp[0], p[1] + rp[1], p[2] + rp[2]];
    const item = {
      node: nd,
      uid: nd.uid,
      type: nd.type || 'object',
      wp: world,
      wq: qq,
      wquatInv: quatConj(qq),
      parent,
      chain: chain.slice(),
      ownPlanes: [],
      bbox: null,
      path: (parent ? parent.path : []).concat([`${nd.name || ''}#${nd.uid}`]),
    };
    nodes.push(item);
    for (const ch of nd.children || []) walk(ch, item, world, qq, chain);
  };
  walk(node, null, wp, wq, []);
  return nodes;
}

/** Габарит узла в мировых координатах: {min:[x,y,z], max:[x,y,z]} или null. */
function nodeBBox(item, all) {
  const nd = item.node;
  if (isPanelNode(item)) {
    const pts = contourPoints(nd.panel && nd.panel.contour, true);
    if (!pts.length) return null;
    const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const push = (x, y) => {
      const r = quatRot(item.wq, [x, y, 0]);
      const p = [item.wp[0] + r[0], item.wp[1] + r[1], item.wp[2] + r[2]];
      for (let i = 0; i < 3; i++) {
        if (p[i] < bb.min[i]) bb.min[i] = p[i];
        if (p[i] > bb.max[i]) bb.max[i] = p[i];
      }
    };
    for (const p of pts) push(p.x, p.y);
    return bb;
  }
  if (isLimitsNode(item)) {
    const d = limitsDimsOf(nd);
    if (!d) return null;
    const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const X of [0, d.w]) for (const Y of [0, d.h]) for (const Z of [0, d.d]) {
      const r = quatRot(item.wq, [X, Y, Z]);
      const p = [item.wp[0] + r[0], item.wp[1] + r[1], item.wp[2] + r[2]];
      for (let i = 0; i < 3; i++) {
        if (p[i] < bb.min[i]) bb.min[i] = p[i];
        if (p[i] > bb.max[i]) bb.max[i] = p[i];
      }
    }
    return bb;
  }
  let bb = null;
  const own = ownBodyBBoxLocal(nd);
  if (own) {
    bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const X of [own.min[0], own.max[0]])
      for (const Y of [own.min[1], own.max[1]])
        for (const Z of [own.min[2], own.max[2]]) {
          const r = quatRot(item.wq, [X, Y, Z]);
          const p = [item.wp[0] + r[0], item.wp[1] + r[1], item.wp[2] + r[2]];
          for (let i = 0; i < 3; i++) {
            if (p[i] < bb.min[i]) bb.min[i] = p[i];
            if (p[i] > bb.max[i]) bb.max[i] = p[i];
          }
        }
  }
  const kids = all.filter((n) => n.parent === item);
  for (const k of kids) {
    if (!k.bbox) continue;
    if (!bb) bb = { min: k.bbox.min.slice(), max: k.bbox.max.slice() };
    else for (let i = 0; i < 3; i++) {
      if (k.bbox.min[i] < bb.min[i]) bb.min[i] = k.bbox.min[i];
      if (k.bbox.max[i] > bb.max[i]) bb.max[i] = k.bbox.max[i];
    }
  }
  if (bb) return bb;
  return { min: item.wp.slice(), max: item.wp.slice() };
}

/** Собственный габарит тела узла в его ЛСК (тела не рисуют детей — рамка
 *  должна учитывать сам меш, иначе манипулятор/якорь уезжают к началу узла). */
function ownBodyBBoxLocal(nd) {
  const b = nd && nd.body;
  if (!b) return null;
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  const push = (x, y, z) => {
    if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x;
    if (y < mn[1]) mn[1] = y; if (y > mx[1]) mx[1] = y;
    if (z < mn[2]) mn[2] = z; if (z > mx[2]) mx[2] = z;
  };
  if (nd.type === 'extrusion' && b.contour) {
    const pts = contourPoints(b.contour, true);
    if (!pts.length) return null;
    const th = Number(b.thick) || 0;
    const z0 = Math.min(0, th), z1 = Math.max(0, th);
    for (const p of pts) { push(p.x, p.y, z0); push(p.x, p.y, z1); }
  } else if ((nd.type === 'trajbody' || nd.type === 'groove') && b.prof && b.traj) {
    const pick = (elems, byArea) => {
      const chains = chainElems(elems || []);
      if (!chains.length) return elems || [];
      let best = chains[0];
      for (const ch of chains) {
        const better = byArea
          ? Math.abs(chainArea(ch.elems)) > Math.abs(chainArea(best.elems))
          : ch.elems.length > best.elems.length;
        if (better) best = ch;
      }
      return best.elems;
    };
    const profPts = sampleChain(pick(b.prof.elems, true), { closed: true });
    const trajPts = sampleChain(pick(b.traj.elems, false), { closed: false });
    const ext = sweepExtent(sweep(profPts, trajPts));
    if (!ext) return null;
    push(ext.gmin.x, ext.gmin.y, ext.gmin.z);
    push(ext.gmax.x, ext.gmax.y, ext.gmax.z);
  } else if (nd.type === 'rotbody' && b.contour) {
    const pts = contourPoints(b.contour, true);
    if (!pts.length) return null;
    for (const p of pts) {
      const r = Math.abs(p.x);
      push(-r, p.y, 0); push(r, p.y, 0);
      push(0, p.y, -r); push(0, p.y, r);
    }
  } else if (nd.gmin && nd.gsize) {
    push(nd.gmin.x, nd.gmin.y, nd.gmin.z);
    push(nd.gmin.x + (nd.gsize.x || 0), nd.gmin.y + (nd.gsize.y || 0), nd.gmin.z + (nd.gsize.z || 0));
  } else {
    return null;
  }
  if (!isFinite(mn[0])) return null;
  return { min: mn, max: mx };
}

/**
 * Плоскости узла в МИРОВОЙ системе.
 *
 * ВАЖНО (фундаментальное): позиция секущей плоскости в .b3d — ЛОКАЛЬНАЯ:
 * она задана в системе блока-владельца, вдоль ЕГО ЛОКАЛЬНОЙ оси.
 * Раньше движок сравнивал её с МИРОВЫМИ координатами узлов — для вложенных
 * блоков сравнение бессмысленно: содержимое оказывалось «за плоскостью»,
 * блок не растягивался, а СДВИГАЛСЯ целиком (жалоба: «ресайз по X+ смещает
 * блок вместо увеличения»).
 *
 * Здесь позиция переводится в мировую систему (поворот блока + его смещение);
 * исходные локальные значения сохраняются (localAxis/localPos) — по ним
 * плоскость пишется обратно в модель.
 *
 * @param {object} item узел дерева (с wp/wq)
 * @param {boolean} autoPlanes создавать авто-плоскости (граница содержимого)
 * @returns {Array} плоскости в мировой системе: {axis (мировая), pos (мировой),
 *   localAxis, localPos, ownIdx, auto, weight}
 */
function ownPlanesOf(item, autoPlanes) {
  const raw = (item.node.elastic && item.node.elastic.planes) || [];
  const out = [];
  if (raw.length) {
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i];
      out.push(planeLocalToWorld(item, axisIndex(p.axis), Number(p.pos) || 0, i, false,
        p.weight != null ? p.weight : p.w));
    }
    return out;
  }
  if (item.type !== 'block') return [];
  if (autoPlanes === false) return [];
  // АВТО-плоскость = ДАЛЬНЯЯ ГРАНЬ содержимого блока (в его ЛОКАЛЬНОЙ
  // системе). По секционной модели это граница последней секции: блок
  // растягивается целиком, а плоскость остаётся на дальней грани.
  const lb = subtreeBBoxLocal(item.node);
  for (let a = 0; a < 3; a++) {
    if (!(lb.max[a] - lb.min[a] > 1e-9)) continue;      // по этой оси нет содержимого
    out.push(planeLocalToWorld(item, a, lb.max[a], -1, true, 1));
  }
  return out;
}

/**
 * Перевод плоскости из локальной системы блока-владельца в мировую.
 * @returns {object} {axis — мировая ось реза, pos — мировая позиция,
 *   localAxis, localPos, ownIdx, auto, weight, sign}
 */
function planeLocalToWorld(item, localAxis, localPos, ownIdx, auto, weight) {
  const e = [0, 0, 0];
  e[localAxis] = 1;
  const dir = quatRot(item.wq, e);          // мировое направление локальной оси блока
  const aw = dominantAxisIndex(dir);        // ведущая мировая ось (повороты кратны 90°)
  const sign = dir[aw] >= 0 ? 1 : -1;
  return {
    axis: aw,
    pos: item.wp[aw] + localPos * sign,
    localAxis, localPos, ownIdx, auto,
    weight: planeWeight(weight),
    sign,
  };
}
/**
 * Габарит узла в ЕГО СОБСТВЕННОЙ системе (ЛСК): начало — в начале координат
 * узла (его собственный pos НЕ прибавляется), оси — его собственные оси
 * (те, что получаются ПОСЛЕ поворота узла).
 *
 * Именно так трактует Базис содержимое узла: в model.xml атрибуты gmin/gmax —
 * габарит содержимого в ЛСК узла (проверено по корпусу: gmin = gabmin −
 * начало узла, 0 расхождений на 4120 плоскостях).
 *
 * ВАЖНО (пункт 3 партии 2026-10-30): позиции детей УЖЕ выражены в осях
 * родителя (после его поворота) — см. конвенцию, проверенную по эталону
 * model.xml (4913 узлов: мировой габарит содержимого сходится с gabmin/gabmax).
 * Поэтому кватернион узла к позициям детей НЕ применяется: иначе рамка
 * манипулятора повёрнутого блока получалась бы «перевёрнутой» (лишний
 * поворот узла) и стояла бы не там.
 */
export function subtreeBBoxLocal(node) {
  const nodes = [];
  // ЛСК узла: оси — собственные оси узла ⇒ в этой системе поворот ТОЖДЕСТВЕННЫЙ
  const IDENT = [0, 0, 0, 1];
  const rootItem = {
    node,
    uid: node.uid,
    type: node.type || 'object',
    wp: [0, 0, 0],
    wq: IDENT,
    wquatInv: IDENT,
    parent: null,
  };
  nodes.push(rootItem);
  const walk = (nd, parent, p, q) => {
    const qq = quatMul(q, quatArr(nd.quat));
    const lp = nd.pos || { x: 0, y: 0, z: 0 };
    const rp = quatRot(q, [lp.x || 0, lp.y || 0, lp.z || 0]);
    const world = [p[0] + rp[0], p[1] + rp[1], p[2] + rp[2]];
    const item = {
      node: nd,
      uid: nd.uid,
      type: nd.type || 'object',
      wp: world,
      wq: qq,
      wquatInv: quatConj(qq),
      parent,
    };
    nodes.push(item);
    for (const ch of nd.children || []) walk(ch, item, world, qq);
  };
  // содержимое узла — в его собственной системе: дети позиционируются
  // относительно начала узла, без поворота кватернионом узла.
  for (const ch of node.children || []) walk(ch, rootItem, [0, 0, 0], IDENT);
  for (let i = nodes.length - 1; i >= 0; i--) nodes[i].bbox = nodeBBox(nodes[i], nodes);
  const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const n of nodes) {
    if (!n.bbox) continue;
    for (let i = 0; i < 3; i++) {
      if (n.bbox.min[i] < bb.min[i]) bb.min[i] = n.bbox.min[i];
      if (n.bbox.max[i] > bb.max[i]) bb.max[i] = n.bbox.max[i];
    }
  }
  if (!isFinite(bb.min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return bb;
}

// ─────────────────────────── ПЛОСКОСТИ ───────────────────────────

const isPanelNode = (item) => item.type === 'panel'
  || (item.type === undefined && !!(item.node.panel && item.node.panel.contour));
const isLimitsNode = (item) => item.type === 'limits'
  || (item.type === undefined && !!limitsDimsOf(item.node));

/** Габарит рамки limits: {w,h,d} (body — как в .b3d и .model.xml; запасной — gsize). */
export function limitsDimsOf(node) {
  const b = node && node.body;
  if (b && (b.w !== undefined || b.h !== undefined || b.d !== undefined)) {
    return { w: b.w || 0, h: b.h || 0, d: b.d || 0 };
  }
  const g = node && node.gsize;
  if (g && (g.x !== undefined || g.y !== undefined || g.z !== undefined)) {
    return { w: g.x || 0, h: g.y || 0, d: g.z || 0 };
  }
  return null;
}

/**
 * Плоскости узла-блока в МИРОВОЙ системе: [{axis, pos, localAxis, localPos, sign, …}].
 *
 * В .b3d и в model.xml позиция секущей плоскости ЛОКАЛЬНАЯ: она задана вдоль
 * ЛОКАЛЬНОЙ оси узла-владельца, от его начала (см. измерения по корпусу:
 * 98.8 % попаданий в gmin/gmax узла при 0 % попаданий в СК родителя).
 * Здесь позиция переводится в мировую систему по рамке узла (ctx.frame).
 *
 * ctx: { frame:{wp, wq} — мировая рамка узла; bbox — мировой габарит (для
 *        авто-плоскостей); autoPlanes:false — авто-плоскости не создавать }
 */
export function elasticPlanesOfNode(node, ctx = {}) {
  if (!node) return [];
  const raw = node.elastic && node.elastic.planes;
  if (raw && raw.length) {
    const frame = ctx.frame || null;
    return raw.map((p, i) => {
      const localAxis = axisIndex(p.axis);
      const localPos = Number(p.pos) || 0;
      let axis = localAxis;
      let pos = localPos;
      let sign = 1;
      if (frame) {
        const e = [0, 0, 0];
        e[localAxis] = 1;
        const dir = quatRot(frame.wq, e);
        axis = dominantAxisIndex(dir);
        sign = dir[axis] >= 0 ? 1 : -1;
        pos = frame.wp[axis] + localPos * sign;
      }
      return {
        axis,
        pos,
        localAxis,
        localPos,
        sign,
        recurse: p.recurse,
        ownIdx: i,
        auto: !!p.auto,
        weight: planeWeight(p.weight != null ? p.weight : p.w),
      };
    });
  }
  if (node.type !== 'block') return [];
  if (ctx.autoPlanes === false) return [];
  const bbox = ctx.bbox || subtreeBBoxLocal(node);
  const out = [];
  for (let a = 0; a < 3; a++) {
    if (!(bbox.max[a] - bbox.min[a] > 1e-9)) continue;      // по этой оси нет содержимого
    out.push({ axis: a, pos: bbox.max[a] - AUTO_PLANE_GAP, auto: true, ownIdx: -1, weight: 1 });
  }
  return out;
}

/** Вес секущей плоскости: доля деформации, приходящаяся на неё (Базис: 1 = обычная). */
export function planeWeight(w) {
  const v = Number(w);
  return (isFinite(v) && v > 0) ? v : 1;
}

/**
 * НАБОР ПЛОСКОСТЕЙ ОСИ с долями Δ (распределение по весам).
 *
 * Смысл (документация Базиса, sapr.ru/article/24789 и /25754):
 *   • секущая плоскость — место «разрыва», в котором идёт растяжение/сжатие;
 *   • плоскостей на ось может быть сколько угодно, их можно добавлять и удалять;
 *   • вес плоскости = доля изменения размера, приходящаяся на неё:
 *     Δ_i = Δ · w_i / Σw.  Пример из документации: вес 12 у одной плоскости и 1
 *     у четырёх ⇒ секция получает 0,75·L, а четыре остальные — по 0,0625·L
 *     (в сумме 0,25·L).
 *
 * Набор строится из плоскостей ОДНОГО блока (в порядке возрастания позиции):
 *   • plane.d   — доля Δ этой плоскости;
 *   • plane.cum — накопленное смещение плоскости (она едет со своим материалом);
 *   • plane.auto — авто-плоскость (граница содержимого, а не разрез).
 */
export function makePlaneSet(planes, delta) {
  const list = (planes || []).slice().sort((a, b) => a.pos - b.pos);
  const ws = list.map((p) => planeWeight(p.weight));
  let sum = ws.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) sum = list.length || 1;
  const out = list.map((p, i) => ({ ...p, d: (delta * ws[i]) / sum }));
  let cum = 0;
  for (const p of out) { cum += p.d; p.cum = cum; }
  return {
    planes: out,
    total: cum,
    auto: list.length === 1 && !!list[0].auto,
  };
}

/**
 * Смещение мира в точке x по набору плоскостей: всё, что ЗА плоскостью,
 * сдвигается на её долю (и на доли всех плоскостей перед ней).
 */
export function shiftAt(set, x) {
  if (!set || !set.planes) return 0;
  let s = 0;
  for (const p of set.planes) if (p.pos < x) s += p.d;
  return s;
}

/** Есть ли в модели явные плоскости (node.elastic.planes)? */
export function modelHasExplicitPlanes(root) {
  const r = modelRootOf(root);
  let found = false;
  (function walk(n) {
    if (found || !n) return;
    const p = n.elastic && n.elastic.planes;
    if (p && p.length) { found = true; return; }
    for (const c of n.children || []) walk(c);
  })(r);
  return found;
}

/**
 * Режим авто-плоскостей: true — создавать, false — не создавать,
 * 'target' — создавать только у САМОГО ресайзимого блока (у блоков с
 * явными плоскостями .b3d явные всегда выигрывают),
 * undefined — по модели: если в модели есть явные плоскости (.b3d), авто-плоскости
 * НЕ создаются (в Базисе эластичны только блоки с данными Elastic);
 * если явных плоскостей нет (.model.xml) — создаются.
 */
export function resolveAutoPlanes(root, mode) {
  if (mode === true || mode === false) return mode;
  return !modelHasExplicitPlanes(root);
}

// ─────────────────────────── СБОР ДЕРЕВА ───────────────────────────

/**
 * Обход поддерева блока с мировыми рамками.
 * @param {object} root модель вьювера
 * @param {number|string} blockUid блок
 * @param {object} [opts] {autoPlanes} — режим авто-плоскостей
 * @returns {null|{start, nodes, byUid}} узел: {node, uid, type, wp, wq, wquatInv,
 *   parent, chain, ownPlanes, bbox, path}
 */
export function collectElasticModelTree(root, blockUid, opts = {}) {
  const r = modelRootOf(root);
  if (!r) return null;
  const loc = locate(r, blockUid);
  if (!loc) return null;
  const mode = opts.autoPlanes;
  const autoPlanes = mode === 'target' ? false : resolveAutoPlanes(r, mode);
  const nodes = collectSubtree(loc.node, loc.wp, loc.wq);
  for (let i = nodes.length - 1; i >= 0; i--) nodes[i].bbox = nodeBBox(nodes[i], nodes);
  // цепочка плоскостей предков: chain(child) = chain(parent) + плоскости(parent)
  for (const n of nodes) {
    // режим 'target': авто-плоскости — только у самого ресайзимого блока
    const isTarget = mode === 'target' && n === nodes[0];
    n.ownPlanes = ownPlanesOf(n, autoPlanes || isTarget);
    n.chain = n.parent ? n.parent.chain.concat(n.parent.ownPlanes) : [];
  }
  return {
    start: loc.node,
    nodes,
    byUid: new Map(nodes.map((n) => [String(n.uid), n])),
    autoPlanes,
  };
}

// ─────────────────────────── ПЛАН РЕСАЙЗА ───────────────────────────

/**
 * Мировой габарит узла модели (с учётом рамок предков): {min:[x,y,z], max:[x,y,z]}.
 * @param {object} root модель вьювера
 * @param {number|string} uid узел
 */
export function modelWorldBBox(root, uid) {
  const r = modelRootOf(root);
  if (!r) return null;
  const loc = locate(r, uid);
  if (!loc) return null;
  const items = collectSubtree(loc.node, loc.wp, loc.wq);
  for (let i = items.length - 1; i >= 0; i--) items[i].bbox = nodeBBox(items[i], items);
  const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const n of items) {
    if (!n.bbox) continue;
    for (let i = 0; i < 3; i++) {
      if (n.bbox.min[i] < bb.min[i]) bb.min[i] = n.bbox.min[i];
      if (n.bbox.max[i] > bb.max[i]) bb.max[i] = n.bbox.max[i];
    }
  }
  if (!isFinite(bb.min[0])) return null;
  return bb;
}

/**
 * Плоскости узла в МИРОВОЙ системе модели — для 3D-ручек ресайза.
 * У .b3d плоскости и так мировые; у XML-блоков авто-плоскости считаются
 * по МИРОВОМУ габариту поддерева (иначе ручки встали бы не туда).
 *
 * @param {object} root модель вьювера
 * @param {number|string} uid узел-блок
 * @param {object} [opts] {autoPlanes}
 * @returns [{axis, pos, recurse?, auto?, ownIdx?}]
 */
export function modelElasticPlanes(root, uid, opts = {}) {
  const r = modelRootOf(root);
  if (!r) return [];
  const loc = locate(r, uid);
  if (!loc) return [];
  const items = collectSubtree(loc.node, loc.wp, loc.wq);
  for (let i = items.length - 1; i >= 0; i--) items[i].bbox = nodeBBox(items[i], items);
  const autoPlanes = resolveAutoPlanes(r, opts.autoPlanes);
  // Рамка — СОБСТВЕННАЯ (начало в начале координат блока): позиция плоскости
  // задана в ЛСК владельца. Рамка родителя (loc.wp) сдвинула бы плоскости
  // вложенных блоков на позицию их родителя.
  const frame = { wp: items[0].wp, wq: items[0].wq };
  return elasticPlanesOfNode(loc.node, {
    bbox: items[0].bbox,
    autoPlanes,
    frame,
  });
}

// ─────────────────────────── СЕКЦИИ (модель Базиса) ───────────────────────────

/**
 * СЕКЦИОННАЯ МОДЕЛЬ ЭЛАСТИЧНОСТИ — так устроена эластичность в Базисе.
 *
 * Секущая плоскость — ГРАНИЦА СЕКЦИИ: блок по оси разбит плоскостями на
 * секции. ЗАМЕР по эталону Базиса (LMZHF673D1 → LMZHF673D1-2, ресайз блока
 * 290 по X на Δ=+100):
 *
 *   • блок НЕ растягивается пропорционально: материал ПЕРЕД плоскостью
 *     остаётся на месте (узлы при x=45.97 не сдвинулись ни на миллиметр),
 *     а материал ЗА плоскостью сдвигается ЦЕЛИКОМ на Δ (узлы за плоскостью
 *     сдвинулись ровно на +100);
 *   • значит плоскость — это РАЗРЕЗ, в который ВСТАВЛЯЕТСЯ длина: разрез
 *     раскрывается на долю плоскости, материал за ним едет вместе с ним;
 *   • долю изменения размера задаёт ВЕС плоскости: d_i = Δ · w_i / Σw;
 *   • новое положение плоскости: p_i' = p_i + cum_i, cum_i = Σ_{j≤i} d_j —
 *     плоскость едет вместе с материалом ЗА ней;
 *   • суммарное изменение размера блока = Σ d_i = Δ — ровно на введённую величину;
 *   • вложенные эластичные блоки «перехватывают» ресайз: внутри них действует
 *     ИХ плоскость (ближайшая по дереву), а плоскости предков там не вставляют
 *     (замерено: узел при x=491 внутри вложенного блока с плоскостью 473.7
 *     сдвинулся на +100, хотя плоскость предка на 526.3 — правее него).
 *
 * Плоскости задаются в МИРОВОЙ системе (переведены из ЛСК владельца при
 * разборе .b3d — см. planeLocalToWorld).
 *
 * @param {Array} planes [{pos, weight, ownIdx, auto}]
 * @param {number} near ближняя граница содержимого блока (мировая, вдоль оси)
 * @param {number} far дальняя граница содержимого блока (мировая, вдоль оси)
 * @param {number} delta изменение размера (Δ)
 */
export function buildAxisSections(planes, near, far, delta) {
  const EPS = 1e-6;
  // 1. нормализация: плоскости внутрь [near, far]; совпавшие — сливаются
  const ps = [];
  for (const p of (planes || []).slice().sort((a, b) => a.pos - b.pos)) {
    const pos = Math.min(far, Math.max(near, Number(p.pos) || 0));
    const w = planeWeight(p.weight);
    if (ps.length && pos <= ps[ps.length - 1].pos + EPS) {
      ps[ps.length - 1].w += w;
      ps[ps.length - 1].ownIdx.push(p.ownIdx);
      continue;
    }
    ps.push({ pos, w, auto: !!p.auto, ownIdx: [p.ownIdx] });
  }
  // 2. длины секций (секцию заканчивает плоскость с тем же индексом)
  const lens = ps.map((p, i) => Math.max(0, p.pos - (i === 0 ? near : ps[i - 1].pos)));
  // 3. доли изменения размера: d_i = Δ·w_i/Σw
  let ws = ps.map((p) => p.w);
  let sum = ws.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) { ws = ps.map(() => 1); sum = ps.length || 1; }
  const d = ws.map((w) => (delta * w) / sum);
  // 3a. сжатие: секция не может схлопнуться (не более 95 % её длины)
  if (delta < 0) {
    for (let it = 0; it < 4; it++) {
      let over = 0;
      for (let i = 0; i < d.length; i++) {
        const cap = -0.95 * lens[i];
        if (d[i] < cap) { over += cap - d[i]; d[i] = cap; }
      }
      if (Math.abs(over) < 1e-9) break;
      let wsum = 0;
      for (let i = 0; i < d.length; i++) if (d[i] > -0.95 * lens[i] - 1e-9) wsum += ws[i];
      if (!(wsum > 0)) break;
      for (let i = 0; i < d.length; i++) {
        if (d[i] > -0.95 * lens[i] - 1e-9) d[i] += (over * ws[i]) / wsum;
      }
    }
  }
  // 4. накопленные доли и новые положения плоскостей
  let cum = 0;
  const out = ps.map((p, i) => {
    cum += d[i];
    return { ...p, d: d[i], cum, newPos: p.pos + cum };
  });
  // 5. секции: каждая заканчивается своей плоскостью; вставка — В КОНЦЕ секции
  const sections = [];
  for (let i = 0; i < out.length; i++) {
    const start = i === 0 ? near : out[i - 1].pos;
    const newStart = i === 0 ? near : out[i - 1].newPos;
    sections.push({
      start, end: out[i].pos, len: lens[i], grow: out[i].d,
      newStart, newEnd: out[i].newPos, planeIdx: i,
    });
  }
  const tailCum = out.length ? out[out.length - 1].cum : 0;
  const tailStart = out.length ? out[out.length - 1].pos : near;
  const tailNew = out.length ? out[out.length - 1].newPos : near;
  /**
   * Карта деформации оси: новое положение мировой точки W.
   *
   * ВСТАВКА В РАЗРЕЗ (замер по эталону Базиса): материал перед плоскостью
   * неподвижен, материал за плоскостью сдвинут на её долю. То есть карта —
   * СТУПЕНЧАТАЯ: излом ровно в секущих плоскостях; длина секций не меняется,
   * разрыв раскрывается в плоскости.
   *
   * Материал ровно на плоскости принадлежит стороне ЗА ней (плоскость едет
   * вместе с ним — см. newPos).
   */
  const insertMap = (W) => {
    if (!isFinite(W)) return W;
    let s = 0;
    for (const p of out) if (p.pos <= W) s += p.d;
    return W + s;
  };
  /**
   * РАСТЯЖЕНИЕ СЕКЦИИ — для АВТО-плоскости (виртуальной границы содержимого
   * блока, когда явных плоскостей нет): блок тянется пропорционально, край
   * остаётся на месте. Явные плоскости — это РАЗРЕЗЫ, там вставка (insertMap).
   */
  const stretchMap = (W) => {
    if (!isFinite(W)) return W;
    if (W < near) return W;                       // до содержимого блока
    for (const s of sections) {
      if (W < s.end) {
        if (s.len <= EPS) return s.newStart;      // вырожденная секция
        return s.newStart + (W - s.start) * ((s.len + s.grow) / s.len);
      }
    }
    // хвостовая секция (за последней плоскостью) — жёсткая, едет целиком
    return W + tailCum;
  };
  const onlyAuto = out.length > 0 && out.every((p) => p.auto);
  const map = onlyAuto ? stretchMap : insertMap;
  return {
    planes: out, sections, near, far, delta, total: cum, map,
    tailStart, tailNew, mode: onlyAuto ? 'stretch' : 'insert',
  };
}

/**
 * Деформация поддерева по картам деформации осей.
 *
 * Обход сверху вниз: узел сдвигается на величину, на которую «уехал» его
 * материал (карта деформации оси). ЛОКАЛЬНЫЙ сдвиг = разность смещений
 * узла и его родителя (в системе родителя).
 *
 * @param {object} tree дерево (collectElasticModelTree)
 * @param {Map} sets наборы плоскостей по узлам (node → set с функцией map)
 * @param {number} axis мировая ось деформации
 * @param {object} [opts] {edgeFix} — поправлять грани рамок limits (см. ниже)
 * @returns {{shift, grow, scale, disp}}
 */
function deformSubtree(tree, sets, axis, opts = {}) {
  const eAxis = [0, 0, 0];
  eAxis[axis] = 1;
  const shift = new Map();
  const grow = new Map();
  const scale = new Map();
  const disp = new Map();

  for (const n of tree.nodes) {
    if (n.uid === undefined || n.uid === null) continue;
    const key = String(n.uid);
    const set = sets.get(n) || null;
    const W0 = n.wp[axis];
    // САМ блок (корень эластичного дерева) не двигается: его локальный сдвиг
    // нулевой (у него нет родителя в дереве ресайза).
    const s0 = set ? set.map(W0) - W0 : 0;
    const d = (n.parent && set) ? s0 : 0;
    disp.set(key, d);
    const parentDisp = n.parent ? (disp.get(String(n.parent.uid)) || 0) : 0;
    const local = d - parentDisp;
    if (local) shift.set(key, localShift(n, eAxis, local));
    if (!set) continue;
    // растяжение: панель тянется по секциям, рамка limits растёт на
    // разницу смещений её граней
    if (isPanelNode(n)) {
      const sc = panelScaleMap(n, axis, set, s0);
      if (sc) scale.set(key, sc);
    } else if (isLimitsNode(n) && n.bbox) {
      const sMax = set.map(n.bbox.max[axis]) - n.bbox.max[axis];
      const sMin = set.map(n.bbox.min[axis]) - n.bbox.min[axis];
      const dd = sMax - sMin;
      if (Math.abs(dd) > 1e-9) {
        const g = limitsGrow(n, axis, dd, eAxis);
        // Поправка граней рамки: её начало (node.pos) едет вместе с материалом,
        // поэтому грани в СК узла надо сдвинуть на разницу смещений.
        // edgeFix — только для переноса плоскости (там карта не является
        // чистым переносом ⇒ край рамки может уехать).
        if (opts.edgeFix) {
          const m0 = set.map(W0);
          g.minRel = (set.map(n.bbox.min[axis]) - m0) - (n.bbox.min[axis] - W0);
          g.maxRel = (set.map(n.bbox.max[axis]) - m0) - (n.bbox.max[axis] - W0);
        }
        grow.set(key, g);
      }
    }
  }
  return { shift, grow, scale, disp };
}

/**
 * План ресайза блока по оси на Δ (на уровне модели вьювера).
 *
 * @param {object} root модель вьювера: {root:{children}} либо сам узел-корень
 * @param {object} opts {blockUid, axis:0|1|2, delta}
 * @returns {null|{axis, delta, planes, shift, grow, scale, disp, tree}}
 *   planes — [{uid, axis, pos, newPos, newLocalPos, auto}] (плоскости блоков)
 *   shift  — Map(uid → [dx,dy,dz]) ЛОКАЛЬНЫЙ сдвиг узла (в системе родителя)
 *   grow   — Map(uid → {dim, gsizeDim, delta, origin, localAxis, sign}) для limits
 *   scale  — Map(uid → {u, sign, mapU}) растяжение контура панели по секциям
 *   disp   — Map(uid → число) мировое смещение начала узла
 */
export function planElasticResizeModel(root, opts = {}) {
  const cfg = Object.assign({}, opts, opts.opts || {});
  const axis = axisIndex(cfg.axis);
  const requested = Number(cfg.delta || 0);
  if (!requested) return null;
  const tree = collectElasticModelTree(root, cfg.blockUid, { autoPlanes: cfg.autoPlanes });
  if (!tree) return null;

  // ГРАНИЦЫ И ШАГ РАЗМЕРА (sizeMin/sizeMax/sizeStep) — есть только у
  // model.xml-источника (в .b3d не сериализуются). Кламп по границам и
  // квантование по шагу — как ограничения инструмента Базиса.
  const startItem = tree.nodes[0];
  const lim = elasticAxisLimits(startItem.node, axis, startItem.wq);
  const cl = clampElasticChange(lim, requested);
  const delta = cl.change;
  if (!delta) return null;

  const eAxis = [0, 0, 0];
  eAxis[axis] = 1;

  // ── НАБОРЫ СЕКЦИЙ (проход сверху вниз).
  //    У каждого блока — СВОИ плоскости; узел без своих плоскостей наследует
  //    набор ближайшего предка-блока. Границы секций — габарит содержимого
  //    ВЛАДЕЛЬЦА набора (у блока — его собственные ближняя/дальняя грани).
  const sets = buildAxisSets(tree, axis, delta);

  const shift = new Map();
  const grow = new Map();
  const scale = new Map();
  const disp = new Map();

  // Обход сверху вниз: узел сдвигается на величину, на которую «уехал» его
  // материал (карта деформации оси). ЛОКАЛЬНЫЙ сдвиг = разность смещений
  // узла и его родителя (в системе родителя).
  const def = deformSubtree(tree, sets, axis);
  for (const [k, v] of def.shift) shift.set(k, v);
  for (const [k, v] of def.grow) grow.set(k, v);
  for (const [k, v] of def.scale) scale.set(k, v);
  for (const [k, v] of def.disp) disp.set(k, v);

  // ── ПОЛОЖЕНИЯ ПЛОСКОСТЕЙ ПОСЛЕ ДЕФОРМАЦИИ.
  //    Плоскость едет вместе с материалом ЗА ней: p' = p + cum.
  //    В модель пишется ЛОКАЛЬНАЯ позиция (в системе владельца) — так плоскости
  //    хранятся в .b3d и в model.xml. Если сам владелец сдвинулся по этой оси,
  //    его смещение вычитается (иначе начало и плоскость сдвинулись бы вдвое).
  const planes = [];
  for (const n of tree.nodes) {
    const set = sets.get(n);
    if (!set || set.owner !== n) continue;
    const ownerDisp = disp.get(String(n.uid)) || 0;
    for (const sp of set.planes) {
      for (const ownIdx of sp.ownIdx) {
        const p = (n.ownPlanes || []).find((x) => x.ownIdx === ownIdx && x.axis === axis);
        const newPos = sp.newPos;
        const worldShift = newPos - (p ? p.pos : sp.pos) - ownerDisp;
        planes.push({
          uid: n.uid,
          axis,
          pos: p ? p.pos : sp.pos,
          newPos,
          // ЛОКАЛЬНЫЕ координаты плоскости (в системе владельца): по ним
          // плоскость ищется в списке модели и по ним пишется обратно.
          localPos: p && p.localPos != null ? p.localPos : null,
          localAxis: p && p.localAxis != null ? p.localAxis : null,
          newLocalPos: p && p.localPos != null
            ? p.localPos + worldShift * (p.sign || 1)
            : newPos,
          auto: !!sp.auto,
          ownIdx,
          weight: planeWeight(sp.w),
          d: sp.d,
        });
      }
    }
  }

  return {
    axis, delta, planes, shift, grow, scale, disp, sets, tree,
    blockUid: tree.start.uid,
    requestedDelta: requested,
    limited: cl.limited,
    limitReason: cl.reason,
    limits: lim,
  };
}

// ─────────────────────────── ГРАНИЦЫ И ШАГ РАЗМЕРА ───────────────────────────

/**
 * Ограничения размера блока по мировой оси (sizeMin/sizeMax/sizeStep).
 *
 * В API Базиса это «ElasticParameters» (LoadElasticParameters): sizeMin/sizeMax/
 * sizeStep заданы в ЛОКАЛЬНОЙ системе объекта ⇒ переводим мировую ось в
 * локальную ось блока и берём текущий ЛОКАЛЬНЫЙ размер.
 *
 * @param {object} node узел-блок
 * @param {number} worldAxis мировая ось ресайза (0|1|2)
 * @param {Array} wq мировая рамка блока (кватернион)
 * @returns {null|{localAxis, min, max, step, size}}
 */
export function elasticAxisLimits(node, worldAxis, wq) {
  const el = node && node.elastic;
  if (!el) return null;
  const e = [0, 0, 0];
  e[worldAxis] = 1;
  const a = quatRot(wq || [0, 0, 0, 1], e);
  const la = dominantAxisIndex(a);
  const key = ['x', 'y', 'z'][la];
  const min = el.min ? Number(el.min[key]) || 0 : 0;
  const max = el.max ? Number(el.max[key]) || 0 : 0;
  const step = el.step ? Number(el.step[key]) || 0 : 0;
  if (!min && !max && !step) return null;
  const lb = subtreeBBoxLocal(node);
  const size = (lb.max[la] - lb.min[la]) || 0;
  return { localAxis: la, min, max, step, size };
}

/**
 * Ограничить изменение размера: кламп по [min, max] и квантование по шагу.
 * @param {null|object} lim результат elasticAxisLimits
 * @param {number} change изменение размера (положительное — рост)
 * @returns {{change:number, limited:boolean, reason:string|null}}
 */
export function clampElasticChange(lim, change) {
  if (!lim) return { change, limited: false, reason: null };
  const { min, max, step, size } = lim;
  let d = Number(change) || 0;
  let reason = null;
  if (min > 0 && d < min - size) { d = min - size; reason = 'min'; }
  if (max > 0 && d > max - size) { d = max - size; reason = 'max'; }
  if (step > 0) {
    const q = Math.round(d / step) * step;
    if (Math.abs(q - d) > 1e-9) { d = q; reason = reason || 'step'; }
  }
  // после квантования — снова в границы
  if (min > 0 && d < min - size) d = min - size;
  if (max > 0 && d > max - size) d = max - size;
  return { change: d, limited: Math.abs(d - Number(change) || 0) > 1e-9, reason };
}

/**
 * НАБОРЫ СЕКЦИЙ по оси для дерева ресайза.
 *
 * У каждого блока — свои плоскости; узел без своих плоскостей наследует набор
 * ближайшего предка-блока. Границы секций — габарит содержимого ВЛАДЕЛЬЦА
 * набора (у блока — его собственные ближняя/дальняя грани).
 *
 * @param {object} tree дерево (collectElasticModelTree)
 * @param {number} axis мировая ось деформации
 * @param {number} delta изменение размера (Δ)
 * @returns {Map} узел дерева → набор секций (с функцией map)
 */
function buildAxisSets(tree, axis, delta) {
  const sets = new Map();
  for (const n of tree.nodes) {
    const own = (n.ownPlanes || []).filter((p) => p.axis === axis);
    if (own.length) {
      const bb = n.bbox;
      const near = bb ? bb.min[axis] : 0;
      const far = bb ? bb.max[axis] : 0;
      const sec = buildAxisSections(own, near, far, delta);
      sets.set(n, { ...sec, owner: n });
    } else {
      sets.set(n, (n.parent ? sets.get(n.parent) : null) || null);
    }
  }
  return sets;
}

/**
 * План ресайза по БЛИЖНЕЙ грани блока (side='min') — ПРОПОРЦИОНАЛЬНЫМ
 * масштабированием содержимого относительно ДАЛЬНЕЙ грани.
 *
 * Секущая плоскость в .b3d умеет только одно: «содержимое ЗА плоскостью едет»
 * — то есть работает с ДАЛЬНЕЙ границей. С ближней стороны Базис сжимать не
 * умеет, а манипулятору нужно и это (угол bbox тянем — блок должен стать
 * меньше с этой стороны).
 *
 * Правила:
 *   • дальняя грань поддерева — неподвижна; ближняя уходит внутрь на delta
 *     (delta > 0 — сжатие, delta < 0 — расширение);
 *   • содержимое масштабируется относительно дальней грани: коэффициент
 *     k = (size − delta)/size, мировая точка w → Pmax + (w − Pmax)·k;
 *   • панели: контур масштабируется относительно НАЧАЛА панели (u' = u·k),
 *     начало само едет на (wp − Pmax)·(k − 1) — вместе они дают нужную
 *     мировую картину;
 *   • рамки limits: размеры умножаются на k;
 *   • сам блок (корень дерева ресайза) не едет.
 *
 * @param {object} root модель вьювера
 * @param {object} opts {blockUid, axis:0|1|2, delta}
 * @returns {null|{axis, delta, edge:'min', planePos, planes, shift, grow, scale, disp, tree}}
 */
export function planElasticMinResizeModel(root, opts = {}) {
  const axis = axisIndex(opts.axis);
  const requested = Number(opts.delta || 0);   // > 0 — ближняя грань уходит внутрь
  if (!requested) return null;
  const tree = collectElasticModelTree(root, opts.blockUid, { autoPlanes: false });
  if (!tree) return null;
  // ГРАНИЦЫ РАЗМЕРА: тут изменение размера = −delta (сжатие).
  const startItem = tree.nodes[0];
  const lim = elasticAxisLimits(startItem.node, axis, startItem.wq);
  const cl = clampElasticChange(lim, -requested);
  const delta = -cl.change;
  if (!delta) return null;
  const eAxis = [0, 0, 0];
  eAxis[axis] = 1;

  // дальняя и ближняя грани поддерева блока
  let Pmax = -Infinity, Pmin = Infinity;
  for (const n of tree.nodes) {
    if (!n.bbox) continue;
    if (n.bbox.max[axis] > Pmax) Pmax = n.bbox.max[axis];
    if (n.bbox.min[axis] < Pmin) Pmin = n.bbox.min[axis];
  }
  if (!isFinite(Pmax) || !isFinite(Pmin)) return null;
  const size = Pmax - Pmin;
  if (!(size > 1e-6)) return null;
  const k = (size - delta) / size;
  if (!(k > 1e-6)) return null;          // блок не схлопывается в ноль

  const shift = new Map();
  const grow = new Map();
  const scale = new Map();
  const disp = new Map();

  for (const n of tree.nodes) {
    if (n.uid === undefined || n.uid === null) continue;
    const key = String(n.uid);
    const isRoot = n === tree.nodes[0];
    // мировое смещение начала узла при масштабировании относительно Pmax
    const d = isRoot ? 0 : (n.wp[axis] - Pmax) * (k - 1);
    disp.set(key, d);
    const parentDisp = n.parent ? (disp.get(String(n.parent.uid)) || 0) : 0;
    const local = d - parentDisp;
    if (local) shift.set(key, localShift(n, eAxis, local));
    if (isRoot || !n.bbox) continue;
    if (isPanelNode(n)) {
      const sc = panelScaleAbout(n, axis, k);
      if (sc) scale.set(key, sc);
    } else if (isLimitsNode(n)) grow.set(key, limitsScale(n, axis, k, eAxis));
  }
  return {
    axis, delta, edge: 'min', planePos: Pmax, k,
    planes: [], shift, grow, scale, disp, tree,
    // карта деформации для всего поддерева: масштабирование относительно
    // дальней грани (нужна, чтобы пересчитать размеры внутри блока)
    mapAll: (W) => Pmax + (W - Pmax) * k,
    blockUid: tree.start.uid,
    requestedDelta: requested,
    limited: cl.limited,
    limitReason: cl.reason,
    limits: lim,
  };
}

/**
 * План ресайза ОДИНОЧНОЙ ПАНЕЛИ за грань (side 0=min, 1=max).
 * Панель не блок: секущих плоскостей у неё нет, поэтому контур
 * масштабируется относительно неподвижной грани.
 */
export function planPanelResizeModel(root, opts = {}) {
  const axis = axisIndex(opts.axis);
  const delta = Number(opts.delta || 0);
  const side = opts.side === 0 ? 0 : 1;
  if (!delta && !opts.center) return null;
  const tree = collectElasticModelTree(root, opts.uid, { autoPlanes: false });
  const item = tree && tree.nodes.find(n => String(n.uid) === String(opts.uid));
  if (!item || !isPanelNode(item) || !item.bbox) return null;
  const size = item.bbox.max[axis] - item.bbox.min[axis];
  if (!(size > 1e-6)) return null;
  // k — по ЛОКАЛЬНОЙ длине контура: неподвижная грань не «плывёт».
  const panel = item.node && item.node.panel;
  if (!panel || !panel.contour) return null;
  const cb = contourBBox(panel.contour);
  const e = [0, 0, 0]; e[axis] = 1;
  const a = quatRot(item.wquatInv, e);
  const li = dominantAxisIndex(a);
  if (li === 2) return null;
  const localLen = li === 0 ? cb.x1 - cb.x0 : cb.y1 - cb.y0;
  if (!(localLen > 1e-6)) return null;
  // Режим «от центра» (правки из свойств при привязке манипулятора в центр):
  // length — целевая локальная длина, контур растёт симметрично от середины.
  if (opts.center) {
    const target = Number(opts.length);
    if (!(target > 1e-6)) return null;
    const sc = panelScaleAboutCenter(item, axis, target / localLen);
    if (!sc) return null;
    return {
      axis, delta, side, planes: [],
      scale: new Map([[String(item.uid), sc]]),
      shift: new Map(),
      grow: new Map(), disp: new Map(), tree: { ...tree, nodes: [item] },
      panel: true, uid: item.uid,
    };
  }
  // side от манипулятора — МИРОВАЯ сторона; контуру нужна ЛОКАЛЬНАЯ.
  const axisSign = a[li] >= 0 ? 1 : -1;
  const localSide = axisSign > 0 ? side : 1 - side;
  // delta тоже задана в МИРОВОМ направлении. Переводим знак в локальную СК;
  // без этого при повороте на ±90° сторона уже верна, но рост становится сжатием.
  const localDelta = delta * axisSign;
  const k = localSide === 1
    ? (localLen + localDelta) / localLen
    : (localLen - localDelta) / localLen;
  if (!(k > 1e-6)) return null;
  const sc = panelScaleAboutEdge(item, axis, k, localSide);
  if (!sc) return null;             // ось = толщина: панель не растягивается
  return {
    axis, delta, side, planes: [],
    scale: new Map([[String(item.uid), sc]]),
    shift: new Map(),
    grow: new Map(), disp: new Map(), tree: { ...tree, nodes: [item] },
    panel: true, uid: item.uid,
  };
}

// ─────────────────────────── УПРАВЛЯЮЩИЙ РАЗМЕР ───────────────────────────

/**
 * Отрезок, который меряет узел размера (size3d).
 *
 * Размер в Базисе — это ЛИНИЯ от начала (node.pos) вдоль собственной локальной
 * X на длину body.size. Оба конца — точки материала: начало едет вместе с
 * узлом, конец — вместе с содержимым блока.
 *
 * @param {object} item узел дерева (collectElasticModelTree): {node, wp, wq}
 * @returns {null|{A:[x,y,z], dir:[x,y,z], B:[x,y,z], size:number}}
 */
export function dimensionSegment(item) {
  if (!item || !item.node) return null;
  const body = item.node.body || {};
  const size = Number(body.size !== undefined ? body.size : body.val);
  if (!isFinite(size)) return null;
  const A = (item.wp || [0, 0, 0]).slice();
  const dir = quatRot(item.wq || [0, 0, 0, 1], [1, 0, 0]);
  const B = [A[0] + dir[0] * size, A[1] + dir[1] * size, A[2] + dir[2] * size];
  return { A, dir, B, size };
}

/**
 * Карта деформации оси для узла дерева: у ресайза по дальней грани — своя
 * (набор секций), у ресайза по ближней — общая (масштабирование).
 */
function mapForItem(plan, item) {
  if (!plan) return null;
  if (plan.sets) {
    const s = plan.sets.get(item);
    if (s && typeof s.map === 'function') return s.map;
  }
  if (typeof plan.mapAll === 'function') return plan.mapAll;
  return null;
}

/**
 * Длина меряемого отрезка ПОСЛЕ деформации.
 *
 * Начало отрезка едет на смещение своего материала, конец — на смещение своего.
 * Смещение материала вдоль оси деформации = map(W) − W (карта секций).
 *
 * @param {object} plan план ресайза {axis, sets|mapAll}
 * @param {object} item узел размера в дереве
 * @param {number} [sizeOverride] длина отрезка до деформации
 * @returns {null|number} новая длина отрезка (мм)
 */
export function dimensionLengthAfter(plan, item, sizeOverride) {
  const seg = dimensionSegment(item);
  if (!seg || !plan) return null;
  const size = sizeOverride != null ? sizeOverride : seg.size;
  const map = mapForItem(plan, item);
  if (!map) return null;
  const axis = plan.axis;
  const A = seg.A;
  const B = [A[0] + seg.dir[0] * size, A[1] + seg.dir[1] * size, A[2] + seg.dir[2] * size];
  const e = [0, 0, 0];
  e[axis] = 1;
  const sA = map(A[axis]) - A[axis];
  const sB = map(B[axis]) - B[axis];
  const dx = (B[0] - A[0]) + e[0] * (sB - sA);
  const dy = (B[1] - A[1]) + e[1] * (sB - sA);
  const dz = (B[2] - A[2]) + e[2] * (sB - sA);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * ПЕРЕСЧЁТ РАЗМЕРОВ внутри ресайзнутых блоков.
 *
 * После деформации фактическая длина меряемого отрезка меняется ⇒ значение
 * размера (body.val) и длина базовой линии (body.size) приводятся к факту.
 * Это и есть «управляющий размер» в обе стороны: ресайз блока отражается в
 * размере, а правка значения — в размере блока.
 *
 * @param {object} root модель вьювера
 * @param {object} plan план ресайза (с tree и sets/mapAll)
 * @returns {Array<{uid, node, size, val}>} обновлённые размеры
 */
export function updateDrivingDimensions(root, plan) {
  const out = [];
  if (!plan || !plan.tree || !plan.tree.nodes) return out;
  for (const item of plan.tree.nodes) {
    const node = item.node;
    if (!node || node.type !== 'size3d' || !node.body) continue;
    const L = dimensionLengthAfter(plan, item);
    if (L == null || !isFinite(L)) continue;
    const v = round3(L);
    node.body.size = v;
    node.body.val = v;
    out.push({ uid: node.uid, node, size: v, val: v });
  }
  return out;
}

/**
 * Решение Δ по ЗАМЕРЕННОЙ длине: найти изменение размера блока, при котором
 * меряемый отрезок размера станет нужной длиной.
 *
 * Длина — монотонная функция Δ ⇒ бисекция. Если цель недостижима (отрезок
 * лежит в жёстком хвосте за последней плоскостью) — возвращается null.
 *
 * @param {(delta:number)=>number|null} lenAt длина отрезка при данном Δ
 * @param {number} cur текущая длина отрезка
 * @param {number} target требуемая длина
 */
function solveMeasuredDelta(lenAt, cur, target) {
  const f = (d) => {
    const L = lenAt(d);
    if (L == null || !isFinite(L)) return null;
    return L - target;
  };
  const f0 = f(0);
  if (f0 == null) return null;
  if (Math.abs(f0) < 1e-7) return 0;
  let lo = -1, hi = 1;
  let flo = null, fhi = null;
  for (let i = 0; i < 40; i++) {
    flo = f(lo);
    if (flo == null) return null;
    if (flo <= 0) break;
    lo *= 2;
  }
  for (let i = 0; i < 40; i++) {
    fhi = f(hi);
    if (fhi == null) return null;
    if (fhi >= 0) break;
    hi *= 2;
  }
  if (flo == null || fhi == null || flo > 0 || fhi < 0) return null;   // цель недостижима
  let mid = (lo + hi) / 2;
  for (let i = 0; i < 80; i++) {
    mid = (lo + hi) / 2;
    const fm = f(mid);
    if (fm == null) return null;
    if (Math.abs(fm) < 1e-9) break;
    if (fm < 0) lo = mid; else hi = mid;
  }
  // округление до 1 нм: убирает шум бисекции (Δ = 50.0000000002 → 50)
  return Math.round(mid * 1e6) / 1e6;
}

/** Локальный (в системе родителя) сдвиг узла на delta вдоль мировой оси. */
function localShift(item, eAxis, delta) {
  const parent = item.parent;
  if (!parent) return [0, 0, 0];
  return quatRot(parent.wquatInv, [eAxis[0] * delta, eAxis[1] * delta, eAxis[2] * delta]);
}

/**
 * Индекс локальной оси, в которую «смотрит» мировая ось (0 = x, 1 = y, 2 = z).
 * 2 — это НОРМАЛЬ панели (её толщина): по ней контур не растягивается.
 */
function dominantAxisIndex(a) {
  let li = 0;
  if (Math.abs(a[1]) > Math.abs(a[0])) li = 1;
  if (Math.abs(a[2]) > Math.abs(a[0]) && Math.abs(a[2]) > Math.abs(a[1])) li = 2;
  return li;
}

/**
 * Растяжение контура панели по СЕКЦИЯМ (карта деформации оси).
 *
 * Локальная координата u панели связана с мировой осью: W = wp[axis] + u·au
 * (au — компонента мировой оси в локальной системе панели). Материал в точке W
 * после деформации окажется в map(W); значит локальная координата меняется на
 *   u' = u + (map(W) − W − s0) / au,
 * где s0 = смещение начала самой панели (её node.pos едет на s0 — это
 * вычитание убирает двойной счёт).
 *
 * sc = {u:'x'|'y', sign, mode:'sections', mapU:(u)=>u'}
 */
function panelScaleMap(item, axis, set, s0) {
  const e = [0, 0, 0];
  e[axis] = 1;
  const a = quatRot(item.wquatInv, e);      // мировая ось в локальной системе панели
  const li = dominantAxisIndex(a);
  // ось ресайза = нормаль панели ⇒ растягивать нечего (это её толщина)
  if (li === 2) return null;
  const useU = li === 0 ? 'x' : 'y';
  const au = a[li] || 1;
  const W0 = item.wp[axis];
  return {
    u: useU,
    sign: au >= 0 ? 1 : -1,
    mode: 'sections',
    mapU: (u) => {
      const W = W0 + u * au;
      const Wp = set.map(W);
      return u + (Wp - W - s0) / au;
    },
  };
}

/** Рост габарита limits-узла на delta вдоль мировой оси. */
function limitsGrow(item, axis, delta, eAxis) {
  const a = quatRot(item.wquatInv, eAxis);   // мировая ось в локальной системе узла
  const li = dominantAxisIndex(a);
  const sign = a[li] >= 0 ? 1 : -1;
  return {
    dim: ['w', 'h', 'd'][li],
    gsizeDim: ['x', 'y', 'z'][li],
    delta,
    origin: [0, 0, 0],
    localAxis: li,
    sign,
    side: 'max',
  };
}

/** Масштабирование панели относительно её начала (u' = u·k). */
function panelScaleAbout(item, axis, k) {
  const e = [0, 0, 0];
  e[axis] = 1;
  const a = quatRot(item.wquatInv, e);
  const li = dominantAxisIndex(a);
  // ось ресайза = нормаль панели ⇒ контур не трогаем (иначе панель «сжимается»
  // по толщине и габарит блока меняется по другой оси — «двигая одну плоскость,
  // меняются два габарита»)
  if (li === 2) return null;
  const useU = li === 0 ? 'x' : 'y';
  const sign = a[li] >= 0 ? 1 : -1;
  return { u: useU, sign, k, delta: 0, originShift: 0, mode: 'scale' };
}

/**
 * Масштабирование панели относительно НЕПОДВИЖНОЙ грани контура.
 * side=1 — неподвижна min-грань (двигаем max); side=0 — неподвижна max.
 * Возвращает mapU в локальных координатах контура, без сдвига узла.
 */
function panelScaleAboutEdge(item, axis, k, side) {
  const e = [0, 0, 0]; e[axis] = 1;
  const a = quatRot(item.wquatInv, e);
  const li = dominantAxisIndex(a);
  if (li === 2) return null;
  const panel = item.node && item.node.panel;
  if (!panel || !panel.contour) return null;
  const bb = contourBBox(panel.contour);
  const u0 = li === 0 ? bb.x0 : bb.y0;
  const u1 = li === 0 ? bb.x1 : bb.y1;
  const useU = li === 0 ? 'x' : 'y';
  const sign = a[li] >= 0 ? 1 : -1;
  const mapU = side === 1
    ? (u) => u0 + (u - u0) * k          // min fixed, max moves
    : (u) => u1 - (u1 - u) * k;         // max fixed, min moves
  return { u: useU, sign, mode: 'scale', mapU, delta: 0, originShift: 0 };
}

/** Масштабирование панели относительно центра контура (обе грани едут). */
function panelScaleAboutCenter(item, axis, k) {
  const e = [0, 0, 0]; e[axis] = 1;
  const a = quatRot(item.wquatInv, e);
  const li = dominantAxisIndex(a);
  if (li === 2) return null;
  const panel = item.node && item.node.panel;
  if (!panel || !panel.contour) return null;
  const bb = contourBBox(panel.contour);
  const u0 = li === 0 ? bb.x0 : bb.y0;
  const u1 = li === 0 ? bb.x1 : bb.y1;
  const c = (u0 + u1) / 2;
  return {
    u: li === 0 ? 'x' : 'y',
    sign: a[li] >= 0 ? 1 : -1,
    mode: 'scale',
    mapU: (u) => c + (u - c) * k,
    delta: 0, originShift: 0,
  };
}

/** Масштабирование габарита limits по ближней грани: размеры × k. */
function limitsScale(item, axis, k, eAxis) {
  const a = quatRot(item.wquatInv, eAxis);
  const li = dominantAxisIndex(a);
  const sign = a[li] >= 0 ? 1 : -1;
  return {
    dim: ['w', 'h', 'd'][li],
    gsizeDim: ['x', 'y', 'z'][li],
    scaleK: k,
    origin: [0, 0, 0],
    localAxis: li,
    sign,
    side: 'scale',
  };
}

// ─────────────────────────── ПОВОРОТ УЗЛА ───────────────────────────

/** Кватернион поворота вокруг мировой оси на угол (рад). */
export function quatAxisAngle(axis, angle) {
  const a = [0, 0, 0];
  a[axisIndex(axis)] = 1;
  const h = angle / 2;
  const s = Math.sin(h);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(h)];
}

/**
 * Кватернион поворота вокруг ПРОИЗВОЛЬНОГО направления на угол (рад).
 * dir — направление оси в мире (не обязательно ось X/Y/Z): у кольца
 * поворота нормаль = локальная ось объекта, а у повёрнутого объекта она
 * не совпадает с мировой осью.
 */
export function quatAxisAngleVec(dir, angle) {
  const l = Math.hypot(dir[0] || 0, dir[1] || 0, dir[2] || 0) || 1;
  const x = (dir[0] || 0) / l, y = (dir[1] || 0) / l, z = (dir[2] || 0) / l;
  const h = angle / 2;
  const s = Math.sin(h);
  return [x * s, y * s, z * s, Math.cos(h)];
}

/**
 * План поворота узла вокруг МИРОВОЙ оси на угол (рад).
 *
 * Ось поворота — мировая (как у манипулятора-гumball); точка опоры `pivot` —
 * мировая точка, вокруг которой поворачивается узел (по умолчанию — сам узел,
 * тогда узел только меняет ориентацию). Дети поворачиваются вместе с узлом
 * (иерархия), их данные не трогаются.
 *
 * @param {object} root модель вьювера
 * @param {object} opts {uid, axis, angle (рад), pivot:[x,y,z], axisDir:[x,y,z]}
 * @returns {null|{node, pos:{x,y,z}, quat:{x,y,z,w}, pivot, axis, angle}}
 */
export function planNodeRotate(root, opts = {}) {
  const axis = axisIndex(opts.axis);
  const angle = Number(opts.angle);
  if (!angle || !isFinite(angle)) return null;
  const loc = locateWithChain(root, opts.uid);
  if (!loc) return null;
  const node = loc.node;
  const nodeQ = quatArr(node.quat);
  const parentW = quatMul(loc.wq, quatConj(nodeQ));      // мировая рамка родителя
  const parentInv = quatConj(parentW);
  const p = node.pos || { x: 0, y: 0, z: 0 };
  const rp = quatRot(parentW, [p.x || 0, p.y || 0, p.z || 0]);
  const parentOrigin = [loc.wp[0] - rp[0], loc.wp[1] - rp[1], loc.wp[2] - rp[2]];
  const pivot = (opts.pivot && opts.pivot.length === 3)
    ? opts.pivot.slice()
    : loc.wp.slice();
  // ось поворота: заданное направление (нормаль кольца) либо мировая ось
  const qW = (opts.axisDir && opts.axisDir.length === 3)
    ? quatAxisAngleVec(opts.axisDir, angle)
    : quatAxisAngle(axis, angle);
  // начало узла после поворота вокруг опоры
  const rel = [loc.wp[0] - pivot[0], loc.wp[1] - pivot[1], loc.wp[2] - pivot[2]];
  const rot = quatRot(qW, rel);
  const newWp = [pivot[0] + rot[0], pivot[1] + rot[1], pivot[2] + rot[2]];
  const lp = quatRot(parentInv, [
    newWp[0] - parentOrigin[0], newWp[1] - parentOrigin[1], newWp[2] - parentOrigin[2],
  ]);
  // ориентация: поворот выражен в системе родителя
  const deltaLocal = quatMul(parentInv, quatMul(qW, parentW));
  const nq = quatMul(deltaLocal, nodeQ);
  return {
    node, axis, angle, pivot,
    pos: { x: round3(lp[0]), y: round3(lp[1]), z: round3(lp[2]) },
    quat: { x: round3(nq[0]), y: round3(nq[1]), z: round3(nq[2]), w: round3(nq[3]) },
  };
}

// ─────────────────────────── ПРИМЕНЕНИЕ ПЛАНА ───────────────────────────

/** Рост габаритов limits-узла: body.w/h/d, gsize и gmin/gmax. */
function applyGrow(node, g) {
  // масштабирование рамки (ресайз по ближней грани): размеры × k
  if (g.scaleK) {
    const k = g.scaleK;
    if (node.body && typeof node.body[g.dim] === 'number') {
      node.body[g.dim] = round3(node.body[g.dim] * k);
    }
    if (node.gsize && typeof node.gsize[g.gsizeDim] === 'number') {
      node.gsize[g.gsizeDim] = round3(node.gsize[g.gsizeDim] * k);
    }
    if (node.gmin && node.gmax) {
      const kk = g.gsizeDim;
      // БЛИЖНИЙ угол рамки на месте, дальний — по новому размеру. Масштабировать
      // абсолютные координаты нельзя: рамка уехала бы к нулю (и «поехали» бы
      // габариты по другой оси).
      if (typeof node.gmin[kk] === 'number' && typeof node.gmax[kk] === 'number') {
        const size = (node.gmax[kk] - node.gmin[kk]) * k;
        node.gmax[kk] = round3(node.gmin[kk] + size);
      }
    }
    return;
  }
  if (node.body && typeof node.body[g.dim] === 'number') {
    node.body[g.dim] = round3(node.body[g.dim] + g.delta);
  }
  if (node.gsize && typeof node.gsize[g.gsizeDim] === 'number') {
    node.gsize[g.gsizeDim] = round3(node.gsize[g.gsizeDim] + g.delta);
  }
  if (node.gmin && node.gmax) {
    const k = g.gsizeDim;
    if (g.minRel !== undefined) {
      // обе грани едут вместе с материалом (перенос плоскости): поправки
      // посчитаны по карте деформации (см. deformSubtree → edgeFix)
      if (typeof node.gmin[k] === 'number') node.gmin[k] = round3(node.gmin[k] + g.minRel);
      if (typeof node.gmax[k] === 'number') node.gmax[k] = round3(node.gmax[k] + g.maxRel);
    } else if (g.sign > 0) {
      if (typeof node.gmax[k] === 'number') node.gmax[k] = round3(node.gmax[k] + g.delta);
    } else if (typeof node.gmin[k] === 'number') {
      node.gmin[k] = round3(node.gmin[k] - g.delta);
    }
  }
  if (g.origin && (g.origin[0] || g.origin[1] || g.origin[2]) && node.pos) {
    node.pos = {
      x: round3(node.pos.x + g.origin[0]),
      y: round3(node.pos.y + g.origin[1]),
      z: round3(node.pos.z + g.origin[2]),
    };
  }
}

/**
 * Запись дерева .b3d по uid.
 * Ищем ТОЛЬКО в ветке модели (ребёнок корня № 4): в остальных ветках (Front,
 * Holes, MoveX) лежат КОПИИ панелей с теми же uid — обновление попало бы не туда.
 */
function findRecordByUid(roots, uid) {
  const want = String(uid);
  const rootsArr = Array.isArray(roots) ? roots : [roots];
  const branch = modelBranch(rootsArr);
  const stack = branch ? [branch] : rootsArr.slice();
  while (stack.length) {
    const rec = stack.pop();
    if (!rec || !rec.kids) continue;
    if (classCodeOf(rec) !== null) {
      const u = uidOf(rec);
      if (u !== undefined && u !== null && String(u) === want) return rec;
    }
    for (const k of rec.kids) stack.push(k);
  }
  return null;
}

/**
 * Пересчёт габарита содержимого узла (gmin/gmax) — как в адаптере (.b3d):
 * по позициям и размерам потомков в СК узла.
 */
function refreshContentBox(node) {
  if (!node) return;
  let gmin = { x: Infinity, y: Infinity, z: Infinity };
  let gmax = { x: -Infinity, y: -Infinity, z: -Infinity };
  const visit = (n) => {
    if (n.gsize) {
      const p = n.pos || { x: 0, y: 0, z: 0 };
      const g = n.gsize || { x: 0, y: 0, z: 0 };
      gmin = {
        x: Math.min(gmin.x, p.x), y: Math.min(gmin.y, p.y), z: Math.min(gmin.z, p.z),
      };
      gmax = {
        x: Math.max(gmax.x, p.x + g.x), y: Math.max(gmax.y, p.y + g.y), z: Math.max(gmax.z, p.z + g.z),
      };
    }
    for (const c of n.children || []) visit(c);
  };
  for (const n of (node.children || [])) visit(n);
  if (!isFinite(gmin.x)) return;
  node.gmin = gmin;
  node.gmax = gmax;
}

/**
 * Пересчёт присадки и пазов панели при растяжении контура.
 *
 * Отверстия и траектории пазов заданы в тех же ЛОКАЛЬНЫХ координатах панели,
 * что и контур ⇒ при растяжении контура они обязаны ехать вместе с ним,
 * иначе присадка «отваливается» от детали (замер: до 100 мм — панель uid 5757,
 * блок 5755 «Корпус», ось Y, Δ = +100).
 *
 * sc.u — локальная ось растяжения ('x'|'y'), sc.mapU — карта деформации по ней.
 */
export function scalePanelFeatures(panel, sc) {
  if (!panel || !sc) return;
  const mapU = sc.mapU;
  if (typeof mapU !== 'function') return;
  const isU = sc.u === 'x';
  for (const h of (panel.holes || [])) {
    if (!h) continue;
    // Отверстия крепежа (h.fast) живут в СК крепежа, а не панели: при ресайзе
    // их пересчитывает redrillFastener. Масштабировать их — значит на время
    // развести отверстие с владельцем (при следующем redrill оно «прыгало»
    // обратно к крепежу).
    if (h.fast != null) continue;
    if (isU) h.x = round3(mapU(h.x || 0));
    else h.y = round3(mapU(h.y || 0));
  }
  for (const c of (panel.cuts || [])) {
    if (!c) continue;
    if (c.traj) c.traj = scaleModelContour(c.traj, sc);
    if (c.prof) c.prof = scaleModelContour(c.prof, sc);
  }
}

/**
 * Применение плана ресайза к модели.
 *
 *  • локальный сдвиг узлов (в системе РОДИТЕЛЯ — node.pos);
 *  • растяжение контуров панелей (applyPanelScale-подобное правило);
 *  • рост габаритов limits (body.w/h/d, gsize, gmin/gmax);
 *  • обновление node.elastic.planes (у .b3d — и значение в записях, если передан opts.records).
 *
 * @param {object} root модель вьювера
 * @param {object} plan план planElasticResizeModel
 * @param {object} [opts] {records} — корни записей .b3d (для обновления Cuts)
 */
export function applyElasticPlanModel(root, plan, opts = {}) {
  if (!plan) return null;
  const r = modelRootOf(root);
  if (!r) return null;
  const tree = plan.tree || collectElasticModelTree(r, plan.blockUid);
  if (!tree) return null;

  const applied = { shift: 0, scale: 0, grow: 0, planes: 0 };

  // 1. ЛОКАЛЬНЫЕ СДВИГИ (в системе родителя — как node.pos).
  for (const n of tree.nodes) {
    const sh = plan.shift.get(String(n.uid));
    if (!sh) continue;
    const p = n.node.pos || { x: 0, y: 0, z: 0 };
    n.node.pos = {
      x: round3(p.x + sh[0]),
      y: round3(p.y + sh[1]),
      z: round3(p.z + sh[2]),
    };
    applied.shift++;
  }

  // 2. РАСТЯЖЕНИЕ КОНТУРОВ ПАНЕЛЕЙ.
  for (const n of tree.nodes) {
    const sc = plan.scale.get(String(n.uid));
    if (!sc) continue;
    const panel = n.node.panel;
    if (!panel || !panel.contour) continue;
    panel.contour = scaleModelContour(panel.contour, sc);
    // присадка и пазы едут вместе с контуром (иначе отверстия отваливаются)
    scalePanelFeatures(panel, sc);
    // Кромки: растяжение сохраняет порядок и число элементов контура, поэтому
    // кромка остаётся на том же элементе — меняется только длина. Без этого
    // таблица кромок и «Кромка, длина» в спецификации оставались старыми.
    // (remapButtsBySource из 2D-редактора здесь не годится: он ищет совпадение
    // концов и растянутую кромку счёл бы потерянной.)
    if (panel.butts && panel.butts.length) {
      const elems = panel.contour.elems || [];
      for (const b of panel.butts) {
        const e = elems[Number(b.elem)];
        if (e) b.len = +edgeLen(e).toFixed(2);
      }
    }
    const bb = contourBBox(panel.contour);
    panel.contourBB = { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 };
    if (n.node.gsize) {
      n.node.gsize = {
        x: round3(bb.x1 - bb.x0),
        y: round3(bb.y1 - bb.y0),
        z: n.node.gsize.z,
      };
    }
    applied.scale++;
  }

  // 3. РОСТ ГАБАРИТОВ limits.
  for (const n of tree.nodes) {
    const g = plan.grow.get(String(n.uid));
    if (!g) continue;
    applyGrow(n.node, g);
    applied.grow++;
  }

  // 4. ПЛОСКОСТИ: позиции в модели (+ в записях .b3d, если передан opts.records).
  //    Позиция плоскости хранится в ЛОКАЛЬНОЙ системе владельца (как в .b3d
  //    и в model.xml) ⇒ пишем newLocalPos, а не мировое newPos.
  //    АВТО-плоскости (граница содержимого) в модель НЕ пишем: они виртуальные
  //    и вычисляются заново при каждом ресайзе.
  for (const pl of plan.planes || []) {
    if (pl.auto) continue;
    const n = tree.byUid.get(String(pl.uid));
    if (!n) continue;
    const node = n.node;
    const list = node.elastic && node.elastic.planes;
    const newPos = pl.newLocalPos != null ? pl.newLocalPos : pl.newPos;
    if (pl.explicit) {
      // авто-плоскость (граница содержимого) стала ЯВНОЙ — добавляем запись
      const list2 = (list && list.length)
        ? list
        : ((node.elastic = { ...(node.elastic || {}), planes: [] }).planes);
      list2.push({ axis: pl.axis, pos: round3(newPos), weight: planeWeight(pl.weight) });
    } else if (list && list.length) {
      let hit = null;
      // Плоскость в списке модели — ЛОКАЛЬНАЯ (в системе владельца), а в плане
      // есть и локальные координаты. Сопоставляем по индексу и локальной оси;
      // сравнивать мировую позицию с локальной нельзя (у вложенных и повёрнутых
      // блоков это разные числа ⇒ плоскость не нашлась бы и добавилась лишняя).
      if (pl.ownIdx >= 0 && pl.ownIdx < list.length
        && (pl.localAxis == null || axisIndex(list[pl.ownIdx].axis) === pl.localAxis)) {
        hit = list[pl.ownIdx];
      }
      if (!hit && pl.localPos != null) {
        hit = list.find((p) => axisIndex(p.axis) === pl.localAxis
          && Math.abs((Number(p.pos) || 0) - pl.localPos) < 1e-3);
      }
      if (hit) {
        hit.pos = round3(newPos);
      } else {
        list.push({ axis: pl.axis, pos: round3(newPos), weight: 1 });
      }
    } else {
      node.elastic = { ...(node.elastic || {}), planes: [{ axis: pl.axis, pos: round3(newPos), weight: 1 }] };
    }
    applied.planes++;

    if (opts.records) {
      const rec = findRecordByUid(opts.records, pl.uid);
      if (!rec) continue;
      const rp = elasticPlanesOf(rec);
      // В записи позиция плоскости тоже ЛОКАЛЬНАЯ (в системе владельца).
      let raw = (pl.ownIdx >= 0 && rp[pl.ownIdx]
        && (pl.localAxis == null || rp[pl.ownIdx].axis === pl.localAxis)) ? rp[pl.ownIdx] : null;
      if (!raw && pl.localPos != null) {
        raw = rp.find((x) => x.axis === pl.localAxis && Math.abs(x.pos - pl.localPos) < 1e-3);
      }
      if (!raw && pl.ownIdx >= 0 && rp[pl.ownIdx]) raw = rp[pl.ownIdx];
      if (raw && raw.cutsKid) raw.cutsKid.v = round3(newPos);
    }
  }

  // 5. ГАБАРИТ СОДЕРЖИМОГО модели (gmin/gmax корня) — после деформации он
  //    изменился ⇒ пересчитываем (как в адаптере .b3d).
  refreshContentBox(modelRootOf(root));

  // 6. РАЗМЕРЫ внутри ресайзнутого блока: значение = ФАКТИЧЕСКАЯ длина
  //    меряемого отрезка после деформации (управляющий размер — в обе стороны).
  const dims = updateDrivingDimensions(root, plan);
  plan.dims = dims;
  applied.dims = dims;

  return applied;
}

/**
 * Узел с цепочкой предков и мировой рамкой (нужно, чтобы найти блок-владельца
 * узла размера и его мировую ориентацию).
 */
function locateWithChain(root, uid) {
  const r = modelRootOf(root);
  if (!r) return null;
  const want = String(uid);
  let found = null;
  const walk = (n, chain, wp, wq) => {
    if (found) return;
    const q = quatMul(wq, quatArr(n.quat));
    const p = n.pos || { x: 0, y: 0, z: 0 };
    const rp = quatRot(wq, [p.x || 0, p.y || 0, p.z || 0]);
    const world = [wp[0] + rp[0], wp[1] + rp[1], wp[2] + rp[2]];
    if (n.uid !== undefined && n.uid !== null && String(n.uid) === want) {
      found = { node: n, chain, wp: world, wq: q };
      return;
    }
    for (const c of n.children || []) walk(c, chain.concat([n]), world, q);
  };
  walk(r, [], [0, 0, 0], [0, 0, 0, 1]);
  return found;
}

/**
 * Мировая рамка узла: позиция (wp) и накопленный кватернион (wq) — нужны
 * манипулятору (оси gumball = ЛСК объекта) и ресайзу.
 *
 * @param {object} root модель вьювера
 * @param {number|string} uid узел
 * @returns {null|{pos:[x,y,z], quat:[x,y,z,w]}}
 */
export function modelWorldFrame(root, uid) {
  const loc = locateWithChain(root, uid);
  if (!loc) return null;
  return { pos: loc.wp.slice(), quat: loc.wq.slice() };
}

/**
 * Владелец управляющего размера: ближайший блок-предок узла размера и ось
 * размера в мире. null — размер не внутри блока (тогда он «просто размер»).
 *
 * @param {object} root модель вьювера
 * @param {number|string} uid узел размера
 * @returns {null|{blockUid, blockName, axis, axisName}}
 */
export function drivingDimensionOwner(root, uid) {
  const loc = locateWithChain(root, uid);
  if (!loc) return null;
  let block = null;
  for (let i = loc.chain.length - 1; i >= 0; i--) {
    if (loc.chain[i].type === 'block') { block = loc.chain[i]; break; }
  }
  if (!block) return null;
  const dir = quatRot(loc.wq, [1, 0, 0]);
  let axis = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(dir[i]) > Math.abs(dir[axis])) axis = i;
  return { blockUid: block.uid, blockName: block.name || '', axis, axisName: AXIS_NAME[axis] };
}

/**
 * УПРАВЛЯЮЩИЙ РАЗМЕР: размер (класс 9000) внутри эластичного блока задаёт
 * размер этого блока.
 *
 * Как это устроено:
 *   • размер лежит ВНУТРИ блока ⇒ ближайший предок-блок = его владелец;
 *   • ось размера = локальная X размера в мире → доминирующая мировая ось;
 *   • размер меряет ОТРЕЗОК материала: начало = узел размера, конец — точка
 *     материала на расстоянии body.size вдоль локальной X;
 *   • новое значение V ⇒ ищем Δ, при котором ЭТОТ ОТРЕЗОК станет длиной V
 *     (длина — монотонная функция Δ ⇒ бисекция), и ресайзим блок на Δ.
 *
 * Если отрезок лежит в жёсткой части блока (за последней плоскостью) — цель
 * недостижима, Δ берётся «в лоб» (V − текущая длина): блок изменится, а
 * фактическое значение размера пересчитается по деформации.
 *
 * @param {object} root модель вьювера
 * @param {object} opts {dimUid, value}
 * @returns {null|{axis, delta, blockUid, blockName, plan, cur, value}}
 */
export function planDrivingDimensionResize(root, opts = {}) {
  const value = Number(opts.value);
  if (!isFinite(value)) return null;
  const loc = locateWithChain(root, opts.dimUid);
  if (!loc) return null;
  const dim = loc.node;
  const body = dim.body || {};
  const cur = Number(body.size !== undefined ? body.size : body.val);
  if (!isFinite(cur) || !(cur > 0)) return null;
  const owner = drivingDimensionOwner(root, opts.dimUid);
  if (!owner) return null;
  const axis = owner.axis;
  const tree = collectElasticModelTree(root, owner.blockUid, { autoPlanes: 'target' });
  if (!tree) return null;
  const item = tree.byUid.get(String(dim.uid));
  if (!item) return null;
  // длина меряемого отрезка при заданном Δ
  const lenAt = (delta) => {
    const sets = buildAxisSets(tree, axis, delta);
    return dimensionLengthAfter({ axis, sets }, item, cur);
  };
  let delta = solveMeasuredDelta(lenAt, cur, value);
  if (delta === null) delta = value - cur;      // запасной вариант
  if (!delta || !isFinite(delta)) return null;
  const plan = planElasticResizeModel(root, {
    blockUid: owner.blockUid, axis, delta, autoPlanes: 'target',
  });
  if (!plan) return null;
  return {
    axis, delta,
    blockUid: owner.blockUid, blockName: owner.blockName,
    plan, cur, value, dimUid: dim.uid,
  };
}

/**
 * Ресайз эластичного блока «в одно действие»: план + применение.
 * @returns {null|{plan, applied}} — null, если блок не найден.
 */
export function resizeElasticBlockModel(root, opts = {}) {
  const plan = planElasticResizeModel(root, opts);
  if (!plan) return null;
  const applied = applyElasticPlanModel(root, plan, opts);
  return { plan, applied };
}
