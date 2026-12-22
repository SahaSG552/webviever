// src/ops/entity-geom.js — ЧИСТЫЕ операции над геометрией скетча (слой L2).
//
// Модуль выделен из src/sketch/model.js, чтобы разорвать цикл
// `model.js ⇄ worlds.js`: правила миров нужны склейке точек (в model.js), но
// сами правила работают только с ДАННЫМИ скетча (точки, сущности) — им не
// нужен ни решатель, ни дуги, ни интерфейс.
//
// Здесь только структура данных: точки, сущности, ссылки между ними.
// Никаких DOM/three/wasm — граница L2 (см. tools/core-layers.test.mjs).

/** Допуск совпадения точек, мм. */
export const WELD_TOL = 1e-6;

/** Идентификатор точки в ссылках ограничений: `p12`. */
export const P = (id) => 'p' + id;

/** Идентификатор сущности в ссылках ограничений: `e7`. */
export const E = (id) => 'e' + id;

/** Ссылка на точку: 'p12' → 12; не ссылка — null. */
export function refPointId(ref) {
  return typeof ref === 'string' && ref[0] === 'p' ? +ref.slice(1) : null;
}

/** Ссылка на сущность: 'e7' → 7; не ссылка — null. */
export function refEntityId(ref) {
  return typeof ref === 'string' && ref[0] === 'e' ? +ref.slice(1) : null;
}

function nextId(list) {
  let m = 0;
  for (const x of list) if (x.id > m) m = x.id;
  return m + 1;
}

/** Добавить точку в скетч; возвращает её id. */
export function addPoint(sk, x, y, { fixed } = {}) {
  const id = nextId(sk.points);
  sk.points.push(fixed ? { id, x, y, fixed: true } : { id, x, y });
  return id;
}

/** Точка скетча по id (или undefined). */
export function pointOf(sk, id) {
  return sk.points.find((p) => p.id === id);
}

/** Переместить точку; возвращает саму точку (или undefined). */
export function setPoint(sk, id, x, y) {
  const p = pointOf(sk, id);
  if (p) { p.x = x; p.y = y; }
  return p;
}

/** Сущность скетча по id (или undefined). */
export function entityOf(sk, id) {
  return sk.entities.find((e) => e.id === id);
}

/**
 * Точки, от которых зависит сущность.
 * У дуги это центр, концы и вершина; у сплайна — все точки; у остальных — как есть.
 */
export function entityPoints(e) {
  if (!e) return [];
  if (e.type === 'line') return [e.p1, e.p2];
  if (e.type === 'arc') {
    // Вершина дуги — ТОЖЕ зависимая точка: дуга задана тремя точками
    // (начало, вершина, конец), а центр/радиус — производные.
    const out = [e.c, e.p1, e.p2];
    if (e.meta && e.meta.apex != null) out.push(e.meta.apex);
    return out;
  }
  if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
  if (e.type === 'xline') return [e.p1];
  if (e.type === 'spline') return [...e.pts];
  return [];
}

/** Элемент вырожден (нулевая длина / вырожденный радиус). */
export function isDegenerate(e) {
  if (!e) return false;
  if (e.type === 'line') return e.p1 === e.p2;
  if (e.type === 'arc') return e.p1 === e.p2 || !(e.r > 0);
  if (e.type === 'spline') return (e.pts || []).length < 2;
  return false;
}

/** Множество id точек, используемых скетчем. */
export function entityPointIds(sk) {
  const used = new Set();
  for (const e of sk.entities) for (const id of entityPoints(e)) used.add(id);
  return used;
}

/**
 * Удалить сущность: уносятся её точки, привязанные размеры и ограничения.
 * Также очищаются ассоциативные паттерны (P2): если удалённая сущность —
 * источник паттерна, паттерн удаляется вместе с копиями; если сущность —
 * копия, её _assoc мета снимается с оставшихся сущностей.
 * @returns {boolean} true — сущность была
 */
export function removeEntity(sk, id) {
  const i = sk.entities.findIndex((e) => e.id === id);
  if (i < 0) return false;
  const dead = sk.entities[i];
  sk.entities.splice(i, 1);
  // Удалённая сущность уносит и размеры, привязанные к её точкам (CAD-поведение:
  // стерли ребро — его размер исчез), и управляющие ограничения на этих точках.
  const deadPts = new Set(entityPoints(dead));
  sk.constraints = sk.constraints.filter((c) => {
    if ((c.refs || []).includes(E(id))) return false;
    if (!c.driving) return true;
    const refsPts = (c.refs || []).map(refPointId).filter((x) => x != null);
    return !refsPts.some((pid) => deadPts.has(pid));
  });
  const used = entityPointIds(sk);
  for (const c of sk.constraints) for (const r of (c.refs || [])) {
    const pid = refPointId(r);
    if (pid != null) used.add(pid);
  }
  const gone = new Set();
  for (const p of sk.points) if (!used.has(p.id)) gone.add(p.id);
  sk.points = sk.points.filter((p) => !gone.has(p.id));
  if (gone.size) sk.constraints = sk.constraints.filter((c) => !(c.refs || []).some((r) => gone.has(refPointId(r))));
  // Вспомогательное ограничение размера (auxOf) живёт, пока жив его размер.
  const aliveOwners = new Set(sk.constraints.filter((c) => c.driving).map((c) => String(c.id)));
  sk.constraints = sk.constraints.filter((c) => c.auxOf == null || aliveOwners.has(String(c.auxOf)));
  // dim.constraint: у параметричных размеров — ссылка на объект ограничения,
  // у старых (авторазмеры/константы) — 1-based индекс в sk.constraints.
  // Размер живёт, пока жив его ограничение.
  sk.dims = sk.dims.filter((d) => {
    if (d.constraint == null) return true;
    if (typeof d.constraint === 'number') return (sk.constraints || [])[d.constraint - 1] != null;
    return (sk.constraints || []).includes(d.constraint);
  });
  // --- P2: очистка ассоциативных паттернов ---
  if (sk.patterns && sk.patterns.length) {
    // Находим паттерны, где удалённая сущность — источник
    const orphanedPatternIds = new Set();
    for (const pat of sk.patterns) {
      if (pat.sourceIds && pat.sourceIds.includes(id)) orphanedPatternIds.add(pat.id);
    }
    if (orphanedPatternIds.size) {
      // Удаляем паттерн и все его копии
      const copiesToRemove = new Set();
      for (const pat of sk.patterns) {
        if (orphanedPatternIds.has(pat.id) && pat.copyIds) {
          for (const cid of pat.copyIds) copiesToRemove.add(cid);
        }
      }
      // Удаляем копии рекурсивно (их точки/ограничения/размеры тоже)
      for (const cid of copiesToRemove) {
        const ci = sk.entities.findIndex((e) => e.id === cid);
        if (ci >= 0) {
          const ce = sk.entities[ci];
          sk.entities.splice(ci, 1);
          const cPts = new Set(entityPoints(ce));
          sk.constraints = sk.constraints.filter((c) => {
            if ((c.refs || []).includes(E(cid))) return false;
            if (!c.driving) return true;
            const refsPts = (c.refs || []).map(refPointId).filter((x) => x != null);
            return !refsPts.some((pid) => cPts.has(pid));
          });
        }
      }
      // Обновляем used points после удаления копий
      const used2 = entityPointIds(sk);
      for (const c of sk.constraints) for (const r of (c.refs || [])) {
        const pid = refPointId(r);
        if (pid != null) used2.add(pid);
      }
      const gone2 = new Set();
      for (const p of sk.points) if (!used2.has(p.id)) gone2.add(p.id);
      sk.points = sk.points.filter((p) => !gone2.has(p.id));
      if (gone2.size) sk.constraints = sk.constraints.filter((c) => !(c.refs || []).some((r) => gone.has(refPointId(r))));
      // Удаляем паттерны
      sk.patterns = sk.patterns.filter((p) => !orphanedPatternIds.has(p.id));
    } else {
      // Удалённая сущность — копия какого-то паттерна: снимаем _assoc с метаданных
      // (сами копии остаются, но больше не привязаны)
      for (const pat of sk.patterns) {
        if (pat.copyIds) pat.copyIds = pat.copyIds.filter((cid) => cid !== id);
      }
    }
  }
  return true;
}
