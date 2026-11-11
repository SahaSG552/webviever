// src/ops/world-mutate.js — РАЗДЕЛЕНИЕ точек по мирам (слой L2).
//
// Модели, сохранённые в Базисе, могут прийти со слипшимися точками: контур
// детали и паз делят узел. Здесь такое разделяется — каждый мир получает
// СВОЮ копию точки.
//
// Модуль работает только с ДАННЫМИ скетча — как и правила миров
// (./world-rules.js), от которых он зависит.

import { addPoint, entityPoints, pointOf } from './entity-geom.js';
import { pointWorlds, replacePointRef, worldKeyOf } from './world-rules.js';

/**
 * Разделить точки, которыми пользуются сущности РАЗНЫХ миров: первый мир
 * оставляет исходный узел, остальные получают копию.
 *
 * @returns {number} сколько точек разделено
 */
export function splitSharedPoints(sk) {
  const wmap = pointWorlds(sk);      // id точки → множество миров-владельцев
  const uses = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of entityPoints(e)) {
      if (pid == null) continue;
      if (!uses.has(pid)) uses.set(pid, []);
      uses.get(pid).push({ e, w });
    }
  }
  let split = 0;
  for (const [pid, list] of uses) {
    const worlds = [...(wmap.get(pid) || new Set())];
    if (worlds.length < 2) continue;
    const p = pointOf(sk, pid);
    if (!p) continue;
    for (const w of worlds.slice(1)) {
      const np = addPoint(sk, p.x, p.y);
      for (const x of list) if (x.w === w) replacePointRef(x.e, pid, np);
      split++;
    }
  }
  return split;
}
