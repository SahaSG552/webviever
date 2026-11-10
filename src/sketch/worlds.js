// src/sketch/worlds.js — МИРЫ сущностей скетча и дерево операций детали.
//
// Мир — это «владение» геометрией: контур детали, каждый вырез, каждая
// операция (паз/выборка/сверление) и свободные построения. Точки склеиваются
// ТОЛЬКО внутри совместимых миров: иначе контур детали и паз «делят» узел, и
// правка одного тянет другой (жалоба пользователя: «у пазов свои фигуры,
// у контуров свои»).
//
// Правило совместимости:
//   • операция (cut:i / hole:i) изолирована: склеивается только сама с собой;
//   • разные контуры (contour:0 / contour:1) не склеиваются;
//   • свободные построения (free) склеиваются с контурами, но не с операциями.
//
// Словарь видов операций — общий модуль src/entities.js (владелец — 3D-сторона):
// здесь только ПРИМЕНЕНИЕ словаря к скетчу 2D. Новых видов здесь не заводим.

import * as M from './model.js';
import { opSide, sideState } from './side.js';
import {
  ENTITY_GROUPS, ENTITY_KINDS, DRILL_TYPES,
  kindTitle, categoryOfCut, categoryOfHole
} from '../entities.js';

export const WORLD_FREE = 'free';

/** Мир сущности по её метаданным. Порядок ВАЖЕН: сначала владелец (entityId),
 *  потом роль (операция), потом контур (loop), потом свободное построение. */
export function worldOf(e) {
  const m = e && e.meta;
  if (!m) return { kind: WORLD_FREE, id: WORLD_FREE };
  // entityId — мир, заданный пользователем (активная сущность); он совпадает
  // с миром контура/операции, поэтому склейка с ним работает как обычно.
  if (m.entityId) return { kind: 'owner', id: String(m.entityId) };
  if (m.role === 'cut') return { kind: 'cut', id: 'cut:' + (m.idx != null ? m.idx : 0) };
  if (m.role === 'hole') return { kind: 'hole', id: 'hole:' + (m.idx != null ? m.idx : 0) };
  // Сечение паза — СВОЙ мир: оно лежит на грани панели ровно там же, где
  // начинается траектория, и в общем мире «cut:idx» склеилось бы с её вершинами.
  // Приставка «cut:» обязательна: изоляция миров и «самый строгий мир»
  // (worldsCompatible, worldMapOfPoints) смотрят именно на префиксы cut:/hole:.
  if (m.role === 'profile') return { kind: 'cut', id: 'cut:' + (m.idx != null ? m.idx : 0) + ':prof' };
  if (m.loop != null) return { kind: 'contour', id: 'contour:' + m.loop };
  return { kind: WORLD_FREE, id: WORLD_FREE };
}

/** Ключ мира сущности. */
export function worldKeyOf(e) {
  return worldOf(e).id;
}

const isOp = k => k.startsWith('cut:') || k.startsWith('hole:');
const isLoop = k => k.startsWith('contour:');

/** Совместимы ли миры для склейки точек. */
export function worldsCompatible(a, b) {
  if (a === b) return true;
  if (isOp(a) || isOp(b)) return false;      // операции изолированы
  if (isLoop(a) && isLoop(b)) return false;  // разные контуры — разные миры
  return true;                               // free ↔ контур — можно
}

/** Миры всех точек скетча: id точки → множество миров-владельцев. */
export function pointWorlds(sk) {
  const out = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of M.entityPoints(e)) {
      if (pid == null) continue;
      if (!out.has(pid)) out.set(pid, new Set());
      out.get(pid).add(w);
    }
  }
  return out;
}

/** Заменить ссылку на точку в сущности. */
export function replacePointRef(e, oldId, newId) {
  if (e.p1 === oldId) e.p1 = newId;
  if (e.p2 === oldId) e.p2 = newId;
  if (e.c === oldId) e.c = newId;
  if (Array.isArray(e.pts)) e.pts = e.pts.map(id => (id === oldId ? newId : id));
  /* Вершина дуги (итерация 46) — тоже ссылка на точку: перенаправляем её,
     иначе после склейки ссылка укажет на удалённую точку. */
  if (e.meta && e.meta.apex === oldId) e.meta.apex = newId;
}

/**
 * Мир каждой точки скетча — по сущностям, которые её используют.
 * Точка, принадлежащая нескольким мирам, получает «самый строгий» мир
 * (операцию): иначе контур и паз снова окажутся в одном мире.
 *
 * @returns {Map<number, string>} id точки → id мира
 */
export function worldMapOfPoints(sk) {
  const out = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of M.entityPoints(e)) {
      if (pid == null) continue;
      const prev = out.get(pid);
      if (prev == null) { out.set(pid, w); continue; }
      if (w.startsWith('cut:') || w.startsWith('hole:')) out.set(pid, w);
    }
  }
  return out;
}

/**
 * Разделить точки, которыми пользуются сущности РАЗНЫХ миров: первый мир
 * оставляет исходный узел, остальные получают копию. Нужно для моделей, где
 * скетч сохранён и в нём точки уже слиплись.
 *
 * @returns {number} сколько точек разделено
 */
export function splitSharedPoints(sk) {
  const wmap = pointWorlds(sk);      // id точки → множество миров-владельцев
  const uses = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of M.entityPoints(e)) {
      if (pid == null) continue;
      if (!uses.has(pid)) uses.set(pid, []);
      uses.get(pid).push({ e, w });
    }
  }
  let split = 0;
  for (const [pid, list] of uses) {
    const worlds = [...(wmap.get(pid) || new Set())];
    if (worlds.length < 2) continue;
    const p = M.pointOf(sk, pid);
    if (!p) continue;
    for (const w of worlds.slice(1)) {
      const np = M.addPoint(sk, p.x, p.y);
      for (const x of list) if (x.w === w) replacePointRef(x.e, pid, np);
      split++;
    }
  }
  return split;
}

/* ─────────────────────────── дерево сущностей ─────────────────────────── */

/**
 * Имя отверстия — как в 3D-дереве (features/model.js → holeName):
 * по диаметру и глубине, как в списке операций Базиса.
 */
export function holeName(h, i) {
  if (h && h.fast != null && h.fast !== '') return 'Крепёж ' + h.fast;
  const d = Number(h && h.d) || 0;
  const dp = Math.abs(Number(h && h.depth) || 0);
  if (d) return 'Ø' + d + (dp ? '×' + dp : '');
  return 'Отверстие ' + (i + 1);
}

/** Порядок категории внутри группы (как в 3D: features/model.js). */
function categoryOrder(c) {
  if (c.kind === 'drill') return 100 + ((DRILL_TYPES[c.type] || {}).order || 99);
  return (ENTITY_KINDS[c.kind] || {}).order || 99;
}

/**
 * Дерево сущностей детали — по общему словарю (src/entities.js):
 *   Деталь → Контур детали → Вырезы
 *                    → Пазы / Сверление / Выборки / Фрезеровка
 *                      → вид операции (категория) → элементы
 *
 * Структура повторяет дерево 3D-стороны (features/model.js →
 * featureCategories): те же id ('cut:i' / 'hole:i'), те же группы и категории.
 *
 * @param {object} node узел (нужны node.panel.cuts/holes/sketch)
 * @param {number} thk толщина панели
 * @param {object} [sk] рабочий скетч (для вырезов); по умолчанию panel.sketch
 * @param {string|null} [face] текущая грань ('top'|'bottom') — правило стороны
 * @returns {{contour:{id,title}, cutouts:Array, groups:Array}}
 */
export function entityTree(node, thk, sk, face) {
  const panel = (node && node.panel) || {};
  const cuts = panel.cuts || [];
  const holes = panel.holes || [];
  const t = Math.abs(Number(thk) || 16);

  // вырезы — вложенные контуры (loop > 0); операции (role) в контур не входят
  const cutouts = [];
  const sketch = sk || panel.sketch;
  const loops = new Set();
  if (sketch && sketch.entities) {
    for (const e of sketch.entities) {
      const m = e && e.meta;
      if (!m || m.role) continue;
      if (m.loop != null && m.loop > 0) loops.add(m.loop);
    }
  }
  let n = 1;
  for (const loop of [...loops].sort((a, b) => a - b)) {
    cutouts.push({ id: 'contour:' + loop, title: 'Вырез ' + (n++) });
  }

  // операции — по общему словарю: группа → категория (вид) → элементы
  const byGroup = new Map();
  const push = (cat, item) => {
    let g = byGroup.get(cat.group);
    if (!g) {
      const gm = ENTITY_GROUPS[cat.group] || {};
      g = { key: cat.group, title: gm.title || 'Операции', order: gm.order || 99, categories: [] };
      byGroup.set(cat.group, g);
    }
    let c = g.categories.find(x => x.key === cat.key);
    if (!c) {
      c = { key: cat.key, title: cat.title, kind: cat.kind, type: cat.type, group: cat.group, items: [] };
      g.categories.push(c);
    }
    c.items.push(item);
  };
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    const cat = categoryOfCut(c);
    /* ПРАВИЛО СТОРОНЫ (итерация A): сторона операции и «своя» для текущей грани. */
    const side = opSide(c, t, 'cut');
    push(cat, { id: 'cut:' + i, title: c.name || c.sign || kindTitle(cat.kind), kind: cat.kind, side, own: sideState(side, face).own });
  }
  for (let i = 0; i < holes.length; i++) {
    const cat = categoryOfHole(holes[i], t);
    const side = opSide(holes[i], t, 'hole');
    push(cat, { id: 'hole:' + i, title: holeName(holes[i], i), kind: 'drill', type: cat.type, side, own: sideState(side, face).own });
  }

  const groups = [...byGroup.values()].sort((a, b) => a.order - b.order);
  for (const g of groups) g.categories.sort((a, b) => categoryOrder(a) - categoryOrder(b));
  return { contour: { id: 'contour:0', title: 'Контур детали' }, cutouts, groups };
}
