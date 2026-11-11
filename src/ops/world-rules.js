// src/ops/world-rules.js — ПРАВИЛА МИРОВ сущностей скетча (слой L2).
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
// Модуль работает только с ДАННЫМИ скетча (точки, сущности) — отсюда он и
// вынесен: раньше правила миров жили в sketch/worlds.js, который импортировал
// sketch/model.js, а model.js — правила миров ⇒ цикл импортов.
//
// Словарь видов операций — общий модуль src/ops/kinds.js (владелец — 3D-сторона):
// здесь только ПРИМЕНЕНИЕ словаря к скетчу 2D. Новых видов здесь не заводим.

import { entityPoints } from './entity-geom.js';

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

const isOp = (k) => k.startsWith('cut:') || k.startsWith('hole:');
const isLoop = (k) => k.startsWith('contour:');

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
    for (const pid of entityPoints(e)) {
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
  if (Array.isArray(e.pts)) e.pts = e.pts.map((id) => (id === oldId ? newId : id));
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
    for (const pid of entityPoints(e)) {
      if (pid == null) continue;
      const prev = out.get(pid);
      if (prev == null) { out.set(pid, w); continue; }
      if (w.startsWith('cut:') || w.startsWith('hole:')) out.set(pid, w);
    }
  }
  return out;
}
