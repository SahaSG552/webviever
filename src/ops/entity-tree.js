// src/ops/entity-tree.js — ДЕРЕВО ОПЕРАЦИЙ ДЕТАЛИ (2D) (слой L2).
//
// Структура повторяет дерево 3D-стороны (src/ops/features.js →
// featureCategories): те же id ('cut:i' / 'hole:i'), те же группы и категории.
//
//   Деталь → Контур детали → Вырезы
//                    → Пазы / Сверление / Выборки / Фрезеровка
//                      → вид операции (категория) → элементы
//
// Вынесено из src/sketch/worlds.js: правило стороны (./side.js) и словарь
// видов операций (./kinds.js) — оба в L2, циклов нет.

import { opSide, sideState } from './side.js';
import {
  ENTITY_GROUPS, ENTITY_KINDS, DRILL_TYPES,
  kindTitle, categoryOfCut, categoryOfHole
} from './kinds.js';

/**
 * Имя отверстия — как в 3D-дереве (features/model.js → holeName):
 * по диаметру и глубине, как в списке операций Базиса.
 */
export function holeName(h, i) {
  // Имя фурнитуры (записывает движок сверления: adapter/adopt-drill) —
  // осмысленное, как в Базисе («35x13»); uid крепежа — фолбэк.
  if (h && h.name) return h.name;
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
 * Дерево сущностей детали — по общему словарю (src/ops/kinds.js).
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
    let c = g.categories.find((x) => x.key === cat.key);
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
