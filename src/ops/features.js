// src/features/model.js — ОБРАБОТКИ (features) детали: единая модель «фич»
// с подавлением, как в solidcraft (Feature { kind, params, suppressed }).
//
// Словарь видов операций (kind) и видов сверления (through/front/back/end) —
// в ОБЩЕМ модуле src/entities.js: его используют и 3D-структура, и 2D-редактор.
//
// ЧТО ТАКОЕ ОБРАБОТКА В БАЗИСЕ (измерено по эталону model.xml и .b3d):
//   • пазы/выборки/скосы/скругления — node.panel.cuts[]:
//       { name, sign, type, front, thick, ptype, w, d, ang, r, off, off2,
//         traj (контур траектории), prof (контур профиля) }
//       ptype: 1/2 — паз (groove), 3 — прямой паз (slot), 4 — угловой (corner),
//             5/6 — скос (chamfer), 7 — скругление (fillet),
//             8 — контурная фреза, 10 — фрезеровка (mill);
//       type '2' без traj — выборка (pocket);
//   • отверстия — node.panel.holes[]:
//       { x, y, z, dx, dy, dz, d, depth, r, mode, src, fast }
//       (mode 1 — сквозное, 2 — глухое); отверстия фурнитуры — node.fast.holes.
//
// ПОДАВЛЕНИЕ (suppressed): операция остаётся в модели и в дереве, но не
// участвует в построении геометрии (BREP), не сверлится и не попадает на
// чертежи. Хранится в node.features.suppressed — список id вида 'cut:3'.
// (У операций в Базисе нет собственного uid — идентификатор синтетический,
// по виду и индексу в массиве; при удалении операции индексы сдвигаются —
// это ограничение текущего этапа, см. docs/agents/import.md.)

import {
  ENTITY_KINDS, ENTITY_GROUPS, DRILL_TYPES,
  kindOfCut, kindOfHole, drillTypeOf, holeAxisOf, sideOfDrillType, hasCustomProfile,
  categoryOfCut, categoryOfHole, kindTitle, groupTitle, drillTypeTitle,
  paramsOfKind,
} from '../ops/kinds.js';
// общий словарь профилей паза (2D ↔ 3D): имя профиля и его параметры
import { cutProfileName, cutProfileText, profileMatches } from './profiles.js';

/** Виды обработок: название для интерфейса (общий словарь src/entities.js). */
export const FEATURE_KINDS = ENTITY_KINDS;

/** Виды сверления (сквозные/лицевые/обратные/торцевые). */
export const HOLE_TYPES = DRILL_TYPES;

/** Тип обработки по ptype/типу паза Базиса (общий словарь). */
export const cutFeatureKind = kindOfCut;

/** Вид сверления отверстия (общий словарь). */
export const holeTypeOf = drillTypeOf;

export { holeAxisOf, kindOfHole, kindTitle, groupTitle, drillTypeTitle, sideOfDrillType, hasCustomProfile };

/** Число поля (в .b3d значения приходят строками). */
function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

/**
 * Обработки узла: [{ id, kind, name, source, index, params, suppressed }].
 * source: 'cut' | 'hole' — откуда взята (паз в panel.cuts / отверстие в panel.holes).
 * kind — вид операции из общего словаря (groove/slot/corner/pocket/chamfer/
 * fillet/mill/drill).
 */
export function featuresOfNode(node) {
  if (!node) return [];
  const out = [];
  const sup = suppressedSet(node);
  const thk = Math.abs(num(node && node.panel && node.panel.thickness) || 16);
  const cuts = (node.panel && node.panel.cuts) || [];
  cuts.forEach((c, i) => {
    const id = 'cut:' + i;
    const kind = kindOfCut(c);
    out.push({
      id,
      kind,
      name: c.name || c.sign || kindTitle(kind) || 'Обработка',
      source: 'cut',
      index: i,
      raw: c,
      params: {
        ...paramsOfKind(kind, c, thk),
        w: num(c.w), d: num(c.d), thick: num(c.thick), front: num(c.front),
        ang: num(c.ang), r: num(c.r), off: num(c.off), off2: num(c.off2),
        sign: c.sign || null, ptype: c.ptype == null ? null : num(c.ptype),
        // профиль паза: имя (pname/sign) и текст параметров (общий src/profiles.js)
        profileName: cutProfileName(c),
        profileText: cutProfileText(c),
        // нестандартное сечение, опознанное по библиотеке профилей
        profileLib: c.prof ? ((profileMatches(c.prof, null, thk) || {}).title || null) : null,
      },
      suppressed: sup.has(id),
    });
  });
  const holes = (node.panel && node.panel.holes) || [];
  holes.forEach((h, i) => {
    const id = 'hole:' + i;
    out.push({
      id,
      kind: 'drill',
      name: holeName(h, i),
      source: 'hole',
      index: i,
      raw: h,
      params: {
        ...paramsOfKind('drill', h, thk),
        x: num(h.x), y: num(h.y), z: num(h.z),
        d: num(h.d), r: num(h.r),
        mode: num(h.mode), src: h.src || null,
      },
      suppressed: sup.has(id),
    });
  });
  out.sort((a, b) => {
    const ga = groupOrder(a), gb = groupOrder(b);
    if (ga !== gb) return ga - gb;
    const ka = kindOrder(a, thk), kb = kindOrder(b, thk);
    if (ka !== kb) return ka - kb;
    return a.index - b.index;
  });
  return out;
}

/** Порядок группы операции (пазы → сверление → выборки → фрезеровка). */
function groupOrder(f) {
  if (f.source === 'hole') return (ENTITY_GROUPS.drills || {}).order || 99;
  return (ENTITY_GROUPS[(ENTITY_KINDS[f.kind] || {}).group] || {}).order || 99;
}

/** Порядок вида операции внутри группы. */
function kindOrder(f, thk) {
  if (f.source === 'hole') {
    const t = drillTypeOf(f.raw, thk);
    return (DRILL_TYPES[t] || {}).order || 99;
  }
  return (ENTITY_KINDS[f.kind] || {}).order || 99;
}

/** Имя отверстия — ПО ПАРАМЕТРАМ (диаметр × глубина), как в Базисе.
 *  Имя из модели (h.name) показывается только если диаметра нет; из-за этого
 *  правка Ø/глубины всегда меняет и имя (35x13 → 35x12). */
export function holeName(h, i) {
  const d = num(h && h.d) || (num(h && h.r) ? num(h.r) * 2 : 0);
  if (!d) return (h && h.name) || 'Отверстие ' + (i + 1);
  const label = 'Ø' + d;
  // сквозное (mode 1) в Базисе показывается только диаметром
  if (num(h && h.mode) === 1) return label;
  const dp = Math.abs(num(h && h.depth));
  return dp ? label + '×' + dp : label;
}

/**
 * Множество подавленных id узла.
 */
export function suppressedSet(node) {
  const list = node && node.features && node.features.suppressed;
  return new Set(Array.isArray(list) ? list.map(String) : []);
}

/**
 * Перенести состояние подавления при изменении состава операций.
 *
 * Подавленные id привязаны к ИНДЕКСУ в массиве ('cut:3'), поэтому при
 * удалении/переносе индексы сдвигаются. Здесь подавление переносится на те
 * же операции (по их «сырым» данным), а не на те же индексы.
 *
 * @param {object} node узел-владелец
 * @param {string} source 'cut' | 'hole' — какой массив изменился
 * @param {Array} oldRaw операции источника ДО изменения
 * @param {Array} newRaw операции источника ПОСЛЕ изменения
 */
export function carrySuppressed(node, source, oldRaw, newRaw) {
  if (!node) return;
  const sup = suppressedSet(node);
  const wasSup = new Set();
  (oldRaw || []).forEach((r, i) => { if (sup.has(source + ':' + i)) wasSup.add(r); });
  const keep = [...sup].filter(id => !String(id).startsWith(source + ':'));
  (newRaw || []).forEach((r, i) => { if (wasSup.has(r)) keep.push(source + ':' + i); });
  if (!node.features) node.features = {};
  node.features.suppressed = keep;
}

/** Подавлена ли обработка. */
export function isSuppressed(node, id) {
  return suppressedSet(node).has(String(id));
}

/**
 * Включить/выключить подавление обработки.
 * Возвращает true, если состояние изменилось.
 */
export function setSuppressed(node, id, on) {
  if (!node) return false;
  const key = String(id);
  if (!node.features) node.features = {};
  if (!Array.isArray(node.features.suppressed)) node.features.suppressed = [];
  const list = node.features.suppressed;
  const has = list.map(String).includes(key);
  const want = !!on;
  if (has === want) return false;
  if (want) list.push(key);
  else node.features.suppressed = list.filter(x => String(x) !== key);
  return true;
}

/** Список отверстий узла без подавлённых (для построения геометрии). */
export function activeHoles(node) {
  const holes = (node.panel && node.panel.holes) || [];
  const sup = suppressedSet(node);
  return holes.filter((h, i) => !sup.has('hole:' + i));
}

/** Список пазов узла без подавлённых (для построения геометрии). */
export function activeCuts(node) {
  const cuts = (node.panel && node.panel.cuts) || [];
  const sup = suppressedSet(node);
  return cuts.filter((c, i) => !sup.has('cut:' + i));
}

/**
 * Панель для построения геометрии (BREP): без подавлённых отверстий и пазов.
 * Подавленная обработка не сверлится и не вырезается.
 */
export function panelForBuild(node) {
  if (!node || !node.panel) return null;
  const p = node.panel;
  return {
    ...p,
    holes: activeHoles(node),
    cuts: activeCuts(node),
  };
}

/**
 * КАТЕГОРИИ ОБРАБОТОК узла — для дерева структуры (3D).
 *
 * Обработки — вложенные в деталь сущности (как features у solidcraft), и
 * разбиты по категориям:
 *   • пазы — по виду операции (ENTITY_KINDS): прямой паз, угловой паз,
 *     выборка, скос, скругление, фрезеровка — каждый вид в своей категории;
 *   • отверстия — по виду сверления (DRILL_TYPES): сквозные, лицевые,
 *     обратные, торцевые — как в 2D-редакторе.
 *
 * Словарь и правила — общие с 2D-редактором (src/entities.js).
 *
 * @returns {Array<{key,source,title,items,order,kind?,type?}>}
 */
export function featureCategories(node) {
  const list = featuresOfNode(node);
  if (!list.length) return [];
  const thk = Math.abs(num(node && node.panel && node.panel.thickness) || 16);
  const map = new Map();
  for (const f of list) {
    const cat = f.source === 'hole'
      ? categoryOfHole(f.raw, thk)
      : categoryOfCut(f.raw);
    let c = map.get(cat.key);
    if (!c) {
      c = { ...cat, source: f.source, items: [], order: 0 };
      map.set(cat.key, c);
    }
    c.items.push(f);
  }
  const out = [...map.values()];
  for (const c of out) {
    if (c.source === 'hole') {
      c.order = 100 + ((DRILL_TYPES[c.type] || {}).order || 99);
    } else {
      c.order = (ENTITY_GROUPS[c.group] || {}).order || 99;
    }
  }
  out.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  return out;
}
