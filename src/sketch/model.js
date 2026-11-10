import { CHAIN_TOL } from '../contour.js';
import { worldKeyOf, worldsCompatible, worldMapOfPoints } from './worlds.js';
import { arcMidPoint, arcThrough3 } from './arc3.js';

export function createSketch() {
  return { v: 1, points: [], entities: [], constraints: [], dims: [] };
}

function nextId(list) {
  let m = 0;
  for (const x of list) if (x.id > m) m = x.id;
  return m + 1;
}

export function addPoint(sk, x, y, { fixed } = {}) {
  const id = nextId(sk.points);
  sk.points.push(fixed ? { id, x, y, fixed: true } : { id, x, y });
  return id;
}

export function pointOf(sk, id) {
  return sk.points.find(p => p.id === id);
}

export function setPoint(sk, id, x, y) {
  const p = pointOf(sk, id);
  if (p) { p.x = x; p.y = y; }
  return p;
}

export function entityOf(sk, id) {
  return sk.entities.find(e => e.id === id);
}

/**
 * Владелец новой геометрии — мир активной сущности (контур детали, вырез
 * или операция). Проставляется в meta сущности, поэтому переживает
 * сохранение скетча. Контур (loop), операция (role) и вспомогательные
 * построения (aux) имеют собственный мир — их не переопределяем.
 */
function ownerOf(sk) {
  return sk && sk.owner && sk.owner !== 'free' ? sk.owner : null;
}

function pushEntity(sk, e, meta) {
  const id = nextId(sk.entities);
  const own = ownerOf(sk);
  let m = meta;
  if (own) {
    m = { ...(meta || {}) };
    if (m.entityId == null && m.loop == null && !m.role && !m.aux) m.entityId = own;
  }
  sk.entities.push(m ? { id, ...e, meta: m } : { id, ...e });
  return id;
}

export function addLine(sk, p1, p2, meta) {
  const a = pointOf(sk, p1), b = pointOf(sk, p2);
  if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < CHAIN_TOL) return null;
  return pushEntity(sk, { type: 'line', p1, p2 }, meta);
}

export function addArc(sk, c, p1, p2, r, dir, meta) {
  const cc = pointOf(sk, c), a = pointOf(sk, p1), b = pointOf(sk, p2);
  if (!cc || !a || !b || !(r > 0)) return null;
  return pushEntity(sk, { type: 'arc', c, p1, p2, r, dir: !!dir }, meta);
}

export function addCircle(sk, c, r, meta) {
  if (!pointOf(sk, c) || !(r > 0)) return null;
  return pushEntity(sk, { type: 'circle', c, r }, meta);
}

/**
 * Бесконечная прямая (вспомогательное построение).
 * p1 — точка на прямой, (x, y) — направляющий вектор (единичный).
 */
export function addXLine(sk, p1, x, y, meta) {
  if (!pointOf(sk, p1)) return null;
  const l = Math.hypot(x, y);
  if (!(l > 1e-9)) return null;
  return pushEntity(sk, { type: 'xline', p1, x: x / l, y: y / l }, meta);
}

export function addEllipse(sk, c, rx, ry, rot, meta) {
  if (!pointOf(sk, c) || !(rx > 0) || !(ry > 0)) return null;
  return pushEntity(sk, { type: 'ellipse', c, rx, ry, rot: rot || 0 }, meta);
}

export function addSpline(sk, pts, closed, meta) {
  if (!pts || pts.length < 2 || pts.some(id => !pointOf(sk, id))) return null;
  return pushEntity(sk, { type: 'spline', pts: [...pts], closed: !!closed }, meta);
}

export function entityPoints(e) {
  if (!e) return [];
  if (e.type === 'line') return [e.p1, e.p2];
  if (e.type === 'arc') {
    /* Вершина дуги (итерация 46) — ТОЖЕ зависимая точка дуги: дуга задана
       тремя точками (начало, вершина, конец), а центр/радиус — производные. */
    const out = [e.c, e.p1, e.p2];
    if (e.meta && e.meta.apex != null) out.push(e.meta.apex);
    return out;
  }
  if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
  if (e.type === 'xline') return [e.p1];
  if (e.type === 'spline') return [...e.pts];
  return [];
}

export function arcAngles(sk, e) {
  const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
  /* Радиус дуги ВЫВОДИТСЯ из ведущего конца (solidcraft: CurveKind::Arc { c, a, b },
     r = |c − a|). Хранимое e.r — только для XML; рисование и выгрузка берут
     фактический радиус, поэтому дуга никогда не «разъезжается» с точками. */
  const derived = Math.hypot(a.x - c.x, a.y - c.y);
  const r = derived > 1e-9 ? derived : (e.r > 0 ? e.r : 0);
  let a1 = Math.atan2(a.y - c.y, a.x - c.x);
  let a2 = Math.atan2(b.y - c.y, b.x - c.x);
  if (e.dir) { while (a2 <= a1 + 1e-12) a2 += 2 * Math.PI; }
  else { while (a2 >= a1 - 1e-12) a2 -= 2 * Math.PI; }
  return { a1, a2, r };
}

export function entityEnds(sk, e) {
  if (!e) return null;
  if (e.type === 'line') {
    const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
    return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  if (e.type === 'arc') {
    const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2), c = pointOf(sk, e.c);
    const { a1, a2, r } = arcAngles(sk, e), am = (a1 + a2) / 2;
    return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, mid: { x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) } };
  }
  if (e.type === 'spline') {
    const a = pointOf(sk, e.pts[0]), b = pointOf(sk, e.pts[e.pts.length - 1]);
    const m = pointOf(sk, e.pts[Math.floor(e.pts.length / 2)]);
    return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, mid: { x: m.x, y: m.y } };
  }
  return null;
}

export function sketchBounds(sk) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x, y) => {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  };
  for (const p of sk.points) take(p.x, p.y);
  for (const e of sk.entities) {
    if (e.type === 'circle') {
      const c = pointOf(sk, e.c);
      take(c.x - e.r, c.y - e.r); take(c.x + e.r, c.y + e.r);
    } else if (e.type === 'ellipse') {
      const c = pointOf(sk, e.c), t = (e.rot || 0) * Math.PI / 180;
      const w = Math.hypot(e.rx * Math.cos(t), e.ry * Math.sin(t));
      const h = Math.hypot(e.rx * Math.sin(t), e.ry * Math.cos(t));
      take(c.x - w, c.y - h); take(c.x + w, c.y + h);
    }
  }
  if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  return { x0, y0, x1, y1 };
}

export const P = id => "p" + id;
export const E = id => "e" + id;
export function refPointId(ref) { return typeof ref === "string" && ref[0] === "p" ? +ref.slice(1) : null; }
export function refEntityId(ref) { return typeof ref === "string" && ref[0] === "e" ? +ref.slice(1) : null; }

/**
 * Допуск совпадения точек, мм.
 * FluidCAD, `lib/sketch-solver/solve.ts`: `GLUE_TOL_MM = 1e-6`
 * («Points closer than this (both axes, in mm) coincide by value»).
 */
export const WELD_TOL = 1e-6;

/**
 * Кластеры СОВПАДАЮЩИХ по значению точек (FluidCAD §4.14): точки, совпавшие по
 * обеим осям в пределах tol, — это одна и та же точка. Решатель обязан вести
 * их как одно («неконстрейнтная цепочка тянется как одно»), иначе ребро между
 * ними остаётся «швом» и тянет геометрию в две стороны.
 *
 * Проверка совпадения — ПО КОРОБКЕ (|dx| ≤ tol и |dy| ≤ tol), как в FluidCAD
 * (сортировка по x, затем сравнение по y), а не по расстоянию.
 *
 * @param {Array} points [{id,x,y}]
 * @param {number} tol допуск совпадения, мм
 * @returns {Map<number,number>} id точки → id представителя кластера
 *   (для одиночных точек записи нет)
 */
export function pointClusters(points, tol = WELD_TOL) {
  const alias = new Map();
  if (!points || points.length < 2) return alias;
  const parent = new Map();
  for (const p of points) parent.set(p.id, p.id);
  const find = id => {
    while (parent.get(id) !== id) {
      parent.set(id, parent.get(parent.get(id)));
      id = parent.get(id);
    }
    return id;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  // сетка по ячейкам tol: совпасть могут только точки в соседних ячейках
  const cell = Math.max(tol, 1e-9);
  const grid = new Map();
  for (const p of points) {
    const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get((gx + dx) + ':' + (gy + dy));
        if (!bucket) continue;
        for (const q of bucket) {
          if (Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol) union(p.id, q.id);
        }
      }
    }
    const k = gx + ':' + gy;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  const groups = new Map();
  for (const p of points) {
    const r = find(p.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(p);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const rep = g[0];
    for (const q of g.slice(1)) alias.set(q.id, rep.id);
  }
  return alias;
}

/**
 * Точка-вершина дуги (итерация 46): вершина = середина дуги — её можно
 * схватить и перетащить, дуга пересчитается по трём точкам.
 *
 * Если точка-вершина задана — она ПЕРЕНОСИТСЯ на новое место (геометрия дуги
 * изменилась: разбили, обрезали); если нет — создаётся новая точка.
 *
 * @param {object} sk скетч
 * @param {object} e дуга
 * @param {number|null} [apexId] id точки-вершины (null — создать новую)
 * @returns {number|null} id точки-вершины
 */
export function setArcApex(sk, e, apexId) {
  if (!e || e.type !== 'arc') return null;
  const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
  if (!c || !a || !b) return null;
  const mid = arcMidPoint(c, a, b, e.dir);
  if (!mid) return null;
  let id = apexId;
  const p = id != null ? pointOf(sk, id) : null;
  if (p) { p.x = mid.x; p.y = mid.y; }
  else id = addPoint(sk, mid.x, mid.y);
  e.meta = { ...(e.meta || {}), apex: id };
  return id;
}

/**
 * Мета дуги: тип линии (`curveMeta`) + точка-вершина (`apex`).
 *
 * Это НЕ зависимые свойства: дуга может быть «вспомогательной» и при этом
 * иметь вершину. Тип линии задаёт инструмент (ui.js → curveMeta), вершина —
 * геометрия дуги. Собрано в одну чистую функцию, чтобы правило проверялось
 * юнитом без UI.
 *
 * @param {object|null} curveMeta мета типа линии (может быть null)
 * @param {number|null} apex id точки-вершины (null — вершины нет)
 * @returns {object} мета дуги
 */
export function arcMeta(curveMeta, apex) {
  const meta = { ...(curveMeta || {}) };
  if (apex != null) meta.apex = apex;
  return meta;
}

/**
 * Точка используется ещё кем-то, кроме сущности `e`? (общий узел контура)
 *
 * Вершина дуги после склейки может стать общим узлом контура. Тогда она уже
 * НЕ параметр этой дуги: пересчитывать её нельзя — контур деформируется.
 *
 * @param {object} sk скетч
 * @param {object} e сущность-владелец точки
 * @param {number|null} pointId id точки
 * @returns {boolean} точка используется другими сущностями
 */
export function isSharedPoint(sk, e, pointId) {
  if (!e || pointId == null) return false;
  return (sk.entities || []).some(o => o !== e && entityPoints(o).includes(pointId));
}

/**
 * Пересчитать вершину дуги по ФАКТИЧЕСКИМ c/r/dir (F3).
 *
 * Решатель про вершину не знает: если он сдвинул дугу (касательные
 * ограничения), вершина сойдёт с дуги. Пересчитываем её — но ТОЛЬКО если
 * решатель действительно сдвинул дугу: иначе вершина, которую рисует
 * пользователь, схлопнулась бы в середине дуги при каждом движении мыши.
 *
 * И НЕ трогаем вершину, ставшую общим узлом (склейка с узлом контура):
 * это узел контура, а не параметр дуги.
 *
 * @param {object} sk скетч
 * @param {object} e дуга
 * @param {object|null} before снимок c/r/dir ДО расчёта (null — пересчитать)
 * @returns {boolean} пересчитали ли
 */
export function syncArcApex(sk, e, before) {
  if (!e || e.type !== 'arc' || !e.meta || e.meta.apex == null) return false;
  const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
  const ap = pointOf(sk, e.meta.apex);
  if (!c || !a || !b || !ap) return false;
  /* Вершина, ставшая общим узлом (склейка с узлом контура), — не параметр
     этой дуги: пересчитывать её нельзя, иначе контур деформируется. */
  if (isSharedPoint(sk, e, ap.id)) return false;
  if (before) {
    const moved = Math.abs(c.x - before.cx) > 1e-9 || Math.abs(c.y - before.cy) > 1e-9
      || Math.abs(e.r - before.r) > 1e-9 || e.dir !== before.dir;
    if (!moved) return false;
  }
  const mid = arcMidPoint({ x: c.x, y: c.y }, a, b, e.dir);
  if (!mid) return false;
  ap.x = mid.x; ap.y = mid.y;
  return true;
}

/**
 * Пересчитать ПРОИЗВОДНЫЕ величины дуги по трём точкам (начало, вершина, конец).
 *
 * Дуга с вершиной задана этими тремя точками (итерация 49): центр, радиус и
 * направление обхода — ПРОИЗВОДНЫЕ. Решатель держит их связанными остатками
 * (все три точки на одной окружности), но сам их не выводит — пересчёт делаем
 * мы, после расчёта. Иначе «вершина лежит на дуге» перестаёт выполняться.
 *
 * Общий центр (точка, которую использует ещё одна сущность — например, две
 * дуги одной окружности) двигать нельзя: растянется чужое ребро. Тогда дуга
 * получает СВОЙ центр: её геометрия остаётся верной, чужая сущность не
 * страдает. Если производный центр совпал с текущим — общий узел оставляем
 * (пара дуг одной окружности остаётся соосной).
 *
 * @param {object} sk скетч
 * @param {object} e дуга
 * @returns {boolean} пересчитано ли
 */
export function syncArcDerived(sk, e) {
  if (!e || e.type !== 'arc' || !e.meta || e.meta.apex == null) return false;
  const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
  const ap = pointOf(sk, e.meta.apex);
  if (!c || !a || !b || !ap) return false;
  const g = arcThrough3(a, { x: ap.x, y: ap.y }, b);
  if (!g) return false;                     // вершина на хорде — дуга не определена
  if (isSharedPoint(sk, e, e.c)) {
    if (Math.hypot(g.c.x - c.x, g.c.y - c.y) > 1e-9) e.c = addPoint(sk, g.c.x, g.c.y);
  } else {
    c.x = g.c.x; c.y = g.c.y;
  }
  e.r = g.r;
  e.dir = g.dir;
  return true;
}

/**
 * Пересчитать производные величины дуг, у которых сдвинулись ПАРАМЕТРЫ.
 *
 * Пересчитываются и те дуги, у которых решатель сдвинул ЦЕНТР: центр — тоже
 * производная величина, он обязан совпадать с окружностью через три точки.
 *
 * @param {object} sk скетч
 * @param {object|null} before снимок позиций точек ДО изменения (объект
 *        id → {x,y}, как отдаёт snapPoints() в ui.js); null — пересчитать все
 * @returns {number} сколько дуг пересчитано
 */
export function syncArcDeriveds(sk, before) {
  let n = 0;
  for (const e of sk.entities || []) {
    if (e.type !== 'arc' || !e.meta || e.meta.apex == null) continue;
    if (before) {
      const moved = [e.p1, e.meta.apex, e.p2, e.c].some(pid => {
        const p = pointOf(sk, pid), o = before[pid];
        return !!(p && o && (Math.abs(p.x - o.x) > 1e-9 || Math.abs(p.y - o.y) > 1e-9));
      });
      if (!moved) continue;
    }
    if (syncArcDerived(sk, e)) n++;
  }
  return n;
}

/** Элемент вырожден (нулевая длина / вырожденный радиус). */
function isDegenerate(e) {
  if (!e) return false;
  if (e.type === 'line') return e.p1 === e.p2;
  if (e.type === 'arc') return e.p1 === e.p2 || !(e.r > 0);
  if (e.type === 'spline') return (e.pts || []).length < 2;
  return false;
}

/**
 * Склейка совпадающих точек (FluidCAD §4.14): совпавшие точки становятся
 * ОДНОЙ точкой — ссылки перенаправляются, лишние точки удаляются, а
 * выродившиеся элементы (нулевое ребро) убираются.
 *
 * Без этого контур, который пользователь замкнул переносом узла, остаётся
 * с «шовом»: ребро нулевой длины и две разные точки на одном месте.
 *
 * @param {object} sk скетч
 * @param {number} tol допуск совпадения, мм
 * @param {Set<number>|Array<number>|null} only склеивать только кластеры,
 *   которых касается одна из этих точек (перенесённые узлы). Без фильтра
 *   склеиваются все совпавшие точки скетча.
 * @returns {{merged:number, alias:Map<number,number>}} сколько точек слито
 */
export function weldPoints(sk, tol = WELD_TOL, only = null) {
  const pts = sk.points || [];
  const all = pointClusters(pts, tol);
  if (!all.size) return { merged: 0, alias: all };
  /* Склеиваются только точки СОВМЕСТИМЫХ миров: контур детали и операция —
     разные миры, их узлы не должны слипаться («у пазов свои фигуры»). */
  const wmap = worldMapOfPoints(sk);
  const wp = id => wmap.get(id) || 'free';
  let alias = new Map();
  for (const [mid, rep] of all) if (worldsCompatible(wp(mid), wp(rep))) alias.set(mid, rep);
  if (!alias.size) return { merged: 0, alias };
  // фильтр: склеиваем только кластеры, которых касается перенесённый узел —
  // иначе склеились бы и случайно совпавшие точки в других местах скетча
  if (only && only.size) {
    const touched = new Set();
    for (const [mid, rep] of alias) if (only.has(mid) || only.has(rep)) touched.add(rep);
    const filtered = new Map();
    for (const [mid, rep] of alias) if (touched.has(rep)) filtered.set(mid, rep);
    alias = filtered;
    if (!alias.size) return { merged: 0, alias };
  }
  const rp = id => (alias.has(id) ? alias.get(id) : id);
  // представитель класса наследует «закреплённость» любого из members
  for (const [id, repId] of alias) {
    const p = pointOf(sk, id), rep = pointOf(sk, repId);
    if (p && rep && p.fixed && !rep.fixed) rep.fixed = true;
  }
  // вырожденные ДО склейки — их не трогаем (убираем только ставшие вырожденными)
  const degenBefore = new Set();
  for (const e of sk.entities) if (isDegenerate(e)) degenBefore.add(e.id);
  for (const e of sk.entities) {
    if (e.type === 'line') { e.p1 = rp(e.p1); e.p2 = rp(e.p2); }
    else if (e.type === 'arc') {
      e.c = rp(e.c); e.p1 = rp(e.p1); e.p2 = rp(e.p2);
      // вершина дуги — тоже точка скетча: переносим её вместе с кластером
      if (e.meta && e.meta.apex != null) e.meta.apex = rp(e.meta.apex);
    }
    else if (e.type === 'circle' || e.type === 'ellipse') e.c = rp(e.c);
    else if (e.type === 'xline') e.p1 = rp(e.p1);
    else if (e.type === 'spline') e.pts = (e.pts || []).map(rp);
  }
  for (const c of sk.constraints || []) {
    if (!c.refs) continue;
    c.refs = c.refs.map(r => {
      const pid = refPointId(r);
      return pid != null ? P(rp(pid)) : r;
    });
  }
  // размеры ссылаются на точки напрямую (dim.p1/dim.p2) — их тоже переносим
  for (const d of sk.dims || []) {
    if (d.p1 != null) d.p1 = rp(d.p1);
    if (d.p2 != null) d.p2 = rp(d.p2);
  }
  sk.points = pts.filter(p => !alias.has(p.id));
  // выродившиеся элементы: ребро нулевой длины — убираем (иначе контур с швом)
  for (const e of sk.entities.slice()) {
    if (!degenBefore.has(e.id) && isDegenerate(e)) removeEntity(sk, e.id);
  }
  return { merged: alias.size, alias };
}

/**
 * Ограничение, которым размер управляет геометрией.
 * У параметричных размеров constraint — ссылка на объект ограничения,
 * у старых (авторазмеры, именованные размеры) — 1-based индекс в constraints.
 * @returns {object|null}
 */
export function dimConstraint(sk, d) {
  if (!d || d.constraint == null) return null;
  const cons = sk && sk.constraints ? sk.constraints : [];
  if (typeof d.constraint === "number") return cons[d.constraint - 1] || null;
  return cons.find(c => c === d.constraint) || null;
}

function entityPointIds(sk) {
  const used = new Set();
  for (const e of sk.entities) for (const id of entityPoints(e)) used.add(id);
  return used;
}

/**
 * Добавить ограничение с устойчивым id.
 * id нужен глифам ограничений: конфликтующие ограничения подсвечиваются
 * красным по совпадению id (без id подсветка не работала никогда).
 */
export function addConstraint(sk, c) {
  if (c.id == null) {
    const used = new Set((sk.constraints || []).map(x => x.id));
    let n = 1;
    while (used.has('c' + n)) n++;
    c.id = 'c' + n;
  }
  /* Ограничение по умолчанию ВЕДУЩЕЕ: оно реально держит скетч (solidcraft:
     constraints hold the sketch). Раньше флаг не проставлялся, и
     clearNonDriving() считал любое ограничение «вспомогательным» и сносил
     после ЛЮБОЙ операции (смещение, скругление, булевы, перенос) — линия,
     помеченная «горизонтально», переставала быть горизонтальной.
     Явно ВСПОМОГАТЕЛЬНЫЕ ограничения (выравнивание точек размера) помечаются
     driving: false — их снимает clearNonDriving. */
  if (c.driving == null) c.driving = true;
  sk.constraints.push(c);
  return c;
}

/**
 * Сбросить ВСПОМОГАТЕЛЬНЫЕ ограничения, сохранив ведущие:
 * параметричные размеры (driving) переживают правку геометрии — иначе
 * «изменил размер — ничего не двигается».
 *
 * Раньше фильтр был инвертирован (управляющие размеры сносились, а
 * вспомогательные оставались) — и индексы ограничений в sk.dims (1-based)
 * сдвигались, из-за чего размеры указывали на чужие ограничения.
 *
 * Вспомогательное ограничение, нужное самому размеру (выравнивание пары точек
 * по оси для линейного размера), помечено `auxOf` = id ограничения-размера и
 * переживает сброс вместе с ним — иначе «горизонтальный размер» после
 * правки геометрии превращался в косой.
 *
 * Ссылки на ограничения у размеров бывают двух видов: на объект
 * (актуально) и на 1-based индекс (legacy) — пересчитываем индексы.
 */
export function clearNonDriving(sk) {
  const cons = sk.constraints || [];
  const owners = new Set();
  for (const c of cons) if (c.driving) owners.add(String(c.id));
  const keep = [], remap = new Map();
  cons.forEach((c, i) => {
    const auxOfSize = c.auxOf != null && owners.has(String(c.auxOf));
    if (!c.driving && !auxOfSize) return;         // вспомогательное — снимаем
    remap.set(i, keep.length);
    keep.push(c);
  });
  sk.constraints = keep;
  for (const d of (sk.dims || [])) {
    if (typeof d.constraint !== 'number') continue;
    const ni = remap.get(d.constraint - 1);
    d.constraint = ni != null ? ni + 1 : null;
  }
  return sk;
}

/**
 * Снять ограничения по предикату (итерация 45: «снять константу»).
 *
 * Ссылки на ограничения у размеров бывают двух видов: на объект (актуально) и на
 * 1-based индекс (legacy) — индексы пересчитываются, иначе размер начнёт указывать
 * на чужое ограничение (та же ошибка, что чинилась в clearNonDriving).
 *
 * @param {object} sk скетч
 * @param {(c:object)=>boolean} hit предикат «снять это ограничение»
 * @returns {number} сколько ограничений снято
 */
export function removeConstraints(sk, hit) {
  const cons = sk.constraints || [];
  const keep = [], remap = new Map();
  let removed = 0;
  cons.forEach((c, i) => {
    if (c && hit(c)) { removed++; return; }
    remap.set(i, keep.length);
    keep.push(c);
  });
  if (!removed) return 0;
  sk.constraints = keep;
  for (const d of (sk.dims || [])) {
    if (typeof d.constraint !== 'number') continue;
    const ni = remap.get(d.constraint - 1);
    d.constraint = ni != null ? ni + 1 : null;
  }
  return removed;
}

/** Снять ограничение по id. */
export function removeConstraint(sk, id) {
  return removeConstraints(sk, c => String(c.id) === String(id));
}

export function removeEntity(sk, id) {
  const i = sk.entities.findIndex(e => e.id === id);
  if (i < 0) return false;
  const dead = sk.entities[i];
  sk.entities.splice(i, 1);
  // Удалённая сущность уносит и размеры, привязанные к её точкам (CAD-поведение:
  // стерли ребро — его размер исчез), и управляющие ограничения на этих точках.
  const deadPts = new Set(entityPoints(dead));
  sk.constraints = sk.constraints.filter(c => {
    if ((c.refs || []).includes(E(id))) return false;
    if (!c.driving) return true;
    const refsPts = (c.refs || []).map(refPointId).filter(x => x != null);
    return !refsPts.some(pid => deadPts.has(pid));
  });
  const used = entityPointIds(sk);
  for (const c of sk.constraints) for (const r of (c.refs || [])) {
    const pid = refPointId(r);
    if (pid != null) used.add(pid);
  }
  const gone = new Set();
  for (const p of sk.points) if (!used.has(p.id)) gone.add(p.id);
  sk.points = sk.points.filter(p => !gone.has(p.id));
  if (gone.size) sk.constraints = sk.constraints.filter(c => !(c.refs || []).some(r => gone.has(refPointId(r))));
  // Вспомогательное ограничение размера (auxOf) живёт, пока жив его размер.
  const aliveOwners = new Set(sk.constraints.filter(c => c.driving).map(c => String(c.id)));
  sk.constraints = sk.constraints.filter(c => c.auxOf == null || aliveOwners.has(String(c.auxOf)));
  // dim.constraint: у параметричных размеров — ссылка на объект ограничения,
  // у старых (авторазмеры/константы) — 1-based индекс в sk.constraints.
  // Размер живёт, пока живо его ограничение.
  sk.dims = sk.dims.filter(d => {
    if (d.constraint == null) return true;
    if (typeof d.constraint === 'number') return (sk.constraints || [])[d.constraint - 1] != null;
    return (sk.constraints || []).includes(d.constraint);
  });
  return true;
}

export function replaceEntity(sk, id, prims) {
  const old = entityOf(sk, id);
  if (!old) return [];
  /* Мета копируется БЕЗ вершины: meta.apex указывает на точку УДАЛЁННОЙ
     сущности — новая дуга получила бы висячую ссылку (ручка вершины исчезла
     бы, в entityPoints остался бы мёртвый id). Свою вершину новая дуга
     получает ниже. */
  const meta = old.meta ? { ...old.meta } : undefined;
  if (meta) delete meta.apex;
  removeEntity(sk, id);
  const ids = [];
  for (const p of prims) {
    const pts = [];
    for (const key of ['c', 'p1', 'p2']) if (p[key]) pts.push([key, p[key]]);
    const map = {};
    for (const [key, q] of pts) map[key] = addPoint(sk, q.x, q.y);
    let nid = null;
    if (p.type === 'line') nid = addLine(sk, map.p1, map.p2, meta);
    else if (p.type === 'arc') {
      nid = addArc(sk, map.c, map.p1, map.p2, p.r, p.dir, meta);
      /* Новая дуга — со СВОЕЙ вершиной (как клон в modify.js). */
      if (nid != null) { const ne = entityOf(sk, nid); if (ne) setArcApex(sk, ne, null); }
    }
    else if (p.type === 'circle') nid = addCircle(sk, map.c, p.r, meta);
    if (nid != null) ids.push(nid);
  }
  return ids;
}

export function cloneSketch(sk) {
  return structuredClone(sk);
}
