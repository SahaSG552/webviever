// Операции над контурами скетча: булевы, скругление, смещение, вырезы.
//
// Модель контуров скетча (как в БАЗИС):
//   meta.loop = 0 — НАРУЖНЫЙ контур детали;
//   meta.loop = 1, 2, … — ВЫРЕЗЫ (внутренние контуры, отверстия в теле).
// Внутренние контуры рисуются с противоположным направлением обхода.

import * as M from './model.js';
import {
  booleanPrims, filletCorner, filletBetweenLines, filletBetweenPrims, offsetLoop, primsToPoints, primEnds, arcPointAt,
  reversePrims, primsArea, translatePrims, chamferBetweenLines
} from './geom2d.js';

/**
 * Дуга с точкой-вершиной (итерация 46): вершина = середина дуги, её можно
 * схватить и перетащить — дуга пересчитается по трём точкам (инверсия
 * четверти). Мета элемента (loop/role/…) при этом сохраняется.
 */
function addArcWithApex(sk, c, p1, p2, r, dir, meta) {
  const id = M.addArc(sk, c, p1, p2, r, dir, meta);
  const e = id != null ? M.entityOf(sk, id) : null;
  if (e) M.setArcApex(sk, e, null);
  return id;
}

const CHAIN_EPS = 1e-6;
const TAU = Math.PI * 2;

/** Примитивы по сущностям скетча (сплайны и эллипсы раскладываются). */
export function primsOf(sk, entities) {
  const out = [];
  for (const e of entities) {
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      if (!a || !b) continue;
      out.push({ type: 'line', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
    } else if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c);
      if (!c) continue;
      const ang = M.arcAngles(sk, e);
      out.push({ type: 'arc', c: { x: c.x, y: c.y }, r: ang.r, a1: ang.a1, a2: ang.a2, dir: !!e.dir });
    } else if (e.type === 'circle') {
      const c = M.pointOf(sk, e.c);
      if (!c) continue;
      out.push({ type: 'circle', c: { x: c.x, y: c.y }, r: e.r });
    } else if (e.type === 'ellipse' || e.type === 'spline') {
      const pts = flattenEntity(sk, e);
      if (pts.length < 3) continue;
      out.push(...polylineToPrims(pts, e.meta && e.meta.loop != null));
    }
  }
  return out;
}

/** Раскладка эллипса/сплайна в точки. */
function flattenEntity(sk, e) {
  const pts = [];
  if (e.type === 'ellipse') {
    const c = M.pointOf(sk, e.c);
    const t = (e.rot || 0) * Math.PI / 180;
    const N = 64;
    for (let i = 0; i < N; i++) {
      const a = 2 * Math.PI * i / N;
      const ex = e.rx * Math.cos(a), ey = e.ry * Math.sin(a);
      pts.push({ x: c.x + ex * Math.cos(t) - ey * Math.sin(t), y: c.y + ex * Math.sin(t) + ey * Math.cos(t) });
    }
  } else {
    const idl = e.pts || [];
    for (let i = 0; i + 1 < idl.length; i++) {
      const a = M.pointOf(sk, idl[i]), b = M.pointOf(sk, idl[i + 1]);
      if (!a || !b) continue;
      const N = 8;
      for (let k = 0; k < N; k++) {
        const t = k / N;
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    const last = M.pointOf(sk, idl[idl.length - 1]);
    if (last) pts.push({ x: last.x, y: last.y });
    if (e.closed) pts.push({ ...pts[0] });
  }
  return pts;
}

/** Точки → примитивы (ломаная). */
function polylineToPrims(pts, closed) {
  const out = [];
  const n = pts.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-7) continue;
    out.push({ type: 'line', a, b });
  }
  return out;
}

/** Начало и конец сущности в координатах. */
export function entityEndsXY(sk, e) {
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  }
  if (e.type === 'arc') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  }
  return null;
}

function samePoint(a, b) {
  return Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4;
}

/**
 * Упорядочивает сущности в связную цепочку (обход контура).
 * Возвращает массив сущностей в порядке обхода.
 */
export function chainOrder(sk, entities) {
  if (!entities.length) return [];
  if (entities.length === 1) return entities;
  const ends = new Map();
  for (const e of entities) {
    const en = entityEndsXY(sk, e);
    if (en) ends.set(e.id, en);
  }
  const used = new Set();
  const chain = [];
  // старт: сущность, начало которой не является концом другой
  let start = entities.find(e => {
    const en = ends.get(e.id);
    if (!en) return false;
    return !entities.some(o => {
      if (o.id === e.id) return false;
      const oe = ends.get(o.id);
      return oe && samePoint(oe.b, en.a);
    });
  }) || entities[0];
  let cur = start;
  for (let guard = 0; guard < entities.length + 2; guard++) {
    if (!cur || used.has(cur.id)) break;
    chain.push(cur);
    used.add(cur.id);
    const en = ends.get(cur.id);
    if (!en) break;
    const nxt = entities.find(o => {
      if (used.has(o.id)) return false;
      const oe = ends.get(o.id);
      return oe && samePoint(oe.a, en.b);
    });
    cur = nxt;
  }
  // всё, что не попало в цепочку, — добавляем в конец (разорванный контур)
  for (const e of entities) if (!used.has(e.id)) chain.push(e);
  return chain;
}

/**
 * Контуры (кольца) профиля скетча.
 * Порядок — по номеру контура: 0 — НАРУЖНЫЙ, 1, 2, … — вырезы.
 * @returns {Array<{loop:number, entities:Array, prims:Array, pts:Array, area:number, hole:boolean}>}
 */
export function loopsOf(sk) {
  const byLoop = new Map();
  for (const e of sk.entities) {
    const m = e.meta;
    if (!m || m.loop == null) continue;
    if (m.role === 'hole' || m.role === 'cut') continue;
    const key = m.loop;
    if (!byLoop.has(key)) byLoop.set(key, []);
    byLoop.get(key).push(e);
  }
  const out = [];
  for (const [loop, ents] of byLoop) {
    const ordered = chainOrder(sk, ents);
    let prims = primsOf(sk, ordered);
    const pts = primsToPoints(prims, 0.05);
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      area += a.x * b.y - b.x * a.y;
    }
    out.push({ loop, entities: ordered, prims, pts, area: area / 2, hole: loop !== 0 });
  }
  // порядок — по номеру контура (0 = наружный); площадь как признак роли не годится:
  // вырез может оказаться больше наружного контура после смещения.
  out.sort((a, b) => a.loop - b.loop);
  // нормализуем обход: наружный контур — против часовой, вырезы — по часовой.
  // Тогда «смещение влево от обхода» = внутрь детали для обоих (знак однозначен).
  out.forEach((l, i) => {
    const wantCCW = i === 0;
    if ((l.area > 0) !== wantCCW) {
      l.prims = reversePrims(l.prims);
      l.pts = primsToPoints(l.prims, 0.05);
      l.area = -l.area;
    }
  });
  return out;
}

/**
 * Перенумеровать контуры без пропусков: порядок сохраняется (0 — наружный),
 * номера сжимаются до 0..N−1.
 */
export function renumberLoops(sk) {
  const loops = loopsOf(sk);
  loops.forEach((l, i) => {
    for (const e of l.entities) if (e.meta) e.meta.loop = i;
  });
  return loopsOf(sk);
}

/** Номера контуров, занятые в скетче. */
function usedLoopNos(sk) {
  const s = new Set();
  for (const e of sk.entities) {
    const l = e.meta && e.meta.loop;
    if (l != null) s.add(l);
  }
  return s;
}

/**
 * Привести примитивы к направлению обхода: наружный контур — против часовой,
 * вырезы — по часовой (как в БАЗИС: внутренний контур обратный наружному).
 */
function orientPrims(prims, wantCCW) {
  const isCCW = primsArea(prims) > 0;
  if (isCCW === wantCCW) return prims;
  return reversePrims(prims);
}

/** Свободные номера контуров (начиная с 1 — 0 занят наружным). */
function freeLoopNos(used, count) {
  const out = [];
  for (let n = 1; out.length < count && n < 100000; n++) if (!used.has(n)) out.push(n);
  return out;
}

/** Максимальный номер контура в скетче. */
function maxLoopNo(sk) {
  return sk.entities.reduce((m, e) => {
    const l = e.meta && e.meta.loop;
    return l != null && l > m ? l : m;
  }, 0);
}


/** Пересоздать сущности скетча из примитивов с заданными метаданными. */
export function entitiesFromPrims(sk, prims, meta) {
  const ids = [];
  for (const p of prims) {
    if (p.type === 'line') {
      const a = M.addPoint(sk, p.a.x, p.a.y), b = M.addPoint(sk, p.b.x, p.b.y);
      const id = M.addLine(sk, a, b, meta);
      if (id) ids.push(id);
    } else if (p.type === 'arc') {
      const c = M.addPoint(sk, p.c.x, p.c.y);
      const a1 = arcPointAt(p, p.a1), a2 = arcPointAt(p, p.a2);
      const pa = M.addPoint(sk, a1.x, a1.y), pb = M.addPoint(sk, a2.x, a2.y);
      const id = addArcWithApex(sk, c, pa, pb, p.r, p.dir, meta);
      if (id) ids.push(id);
    } else if (p.type === 'circle') {
      const c = M.addPoint(sk, p.c.x, p.c.y);
      const id = M.addCircle(sk, c, p.r, meta);
      if (id) ids.push(id);
    }
  }
  return ids;
}

/** Удалить сущности и осиротевшие точки. */
export function dropEntities(sk, ids) {
  for (const id of ids) M.removeEntity(sk, id);
}

/**
 * Булева операция над двумя контурами.
 * @param {object} sk
 * @param {number} ia индекс контура-источника в loopsOf(sk)
 * @param {number} ib индекс контура-вычитаемого/присоединяемого
 * @param {'union'|'difference'|'intersection'} op
 */
export function applyBoolean(sk, ia, ib, op) {
  const loops = loopsOf(sk);
  const A = loops[ia], B = loops[ib];
  if (!A || !B || A.loop === B.loop) return { ok: false, error: 'нужны два разных контура' };
  // вычесть наружный контур из выреза бессмысленно — деталь без границы не получится
  if (op === 'difference' && B.loop === 0 && A.loop !== 0) {
    return { ok: false, error: 'наружный контур нельзя вычесть из выреза' };
  }
  const res = booleanPrims(A.prims, B.prims, op);
  if (!res) return { ok: false, error: 'операция не удалась' };
  if (!res.loops.length) return { ok: false, error: 'результат пуст' };

  dropEntities(sk, A.entities.map(e => e.id).concat(B.entities.map(e => e.id)));

  // Роль результата: объединение и вычитание ведут себя по источнику (A),
  // пересечение — по внутреннему контуру (результат лежит внутри обоих).
  const base = op === 'union' ? Math.min(A.loop, B.loop)
    : op === 'intersection' ? Math.max(A.loop, B.loop)
      : A.loop;
  const used = usedLoopNos(sk);
  used.add(base);
  const holeNos = freeLoopNos(used, res.loops.length - 1);
  res.loops.forEach((l, i) => {
    const no = i === 0 ? base : holeNos[i - 1];
    entitiesFromPrims(sk, orientPrims(l.prims, base === 0), { loop: no, section: 1 });
  });
  return { ok: true, loops: loopsOf(sk) };
}

/**
 * Каноническая пара элементов для скругления УГЛА.
 *
 * Результат НЕ зависит от порядка выбора (жалоба пользователя: «если сначала
 * беру левую линию, а потом правую — один результат, а если наоборот — другой»).
 * Правило — как в AutoCAD FILLET и solidcraft: скругление наносится на УГОЛ
 * (вершину), а не на пару отрезков; стороны угла задаёт топология.
 *
 *  * элементы одного контура — направление обхода контура (chainOrder):
 *    «внутрь» угла = сторона материала (наружный контур обходится против
 *    часовой, вырезы — по часовой, см. loopsOf);
 *  * свободные элементы — «входящий» (общая вершина — его конец) и «исходящий»;
 *    если оба конца совпадают (V-образная пара), берётся обход с меньшим
 *    углом — результат тот же, что и при обратном выборе.
 *
 * @returns {{prev:object,next:object,ePrev:object,eNext:object,shared:object}|null}
 */
export function filletPair(sk, idA, idB) {
  const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
  if (!eA || !eB || idA === idB) return null;
  const pA = primsOf(sk, [eA])[0], pB = primsOf(sk, [eB])[0];
  if (!pA || !pB) return null;
  const ea = primEnds(pA), eb = primEnds(pB);
  if (!ea || !eb) return null;
  const near = (u, v) => u && v && Math.hypot(u.x - v.x, u.y - v.y) < 1e-4;
  /* примитив с обратным направлением обхода (та же геометрия) */
  const rev = p => (p.type === 'line'
    ? { type: 'line', a: p.b, b: p.a }
    : { ...p, a1: p.a2, a2: p.a1, dir: !p.dir });

  let prev = null, next = null, ePrev = null, eNext = null, shared = null;
  if (near(ea.b, eb.a)) { prev = pA; next = pB; ePrev = eA; eNext = eB; shared = ea.b; }
  else if (near(eb.b, ea.a)) { prev = pB; next = pA; ePrev = eB; eNext = eA; shared = eb.b; }
  else if (near(ea.a, eb.a)) { prev = rev(pA); next = pB; ePrev = eA; eNext = eB; shared = ea.a; }
  else if (near(ea.b, eb.b)) { prev = pA; next = rev(pB); ePrev = eA; eNext = eB; shared = ea.b; }
  else return null;

  /* Контур: направление обхода задаёт сторону угла. */
  const la = eA.meta && eA.meta.loop, lb = eB.meta && eB.meta.loop;
  if (la != null && la === lb) {
    const loop = loopsOf(sk).find(l => l.loop === la);
    const ents = loop ? loop.entities : [];
    const iA = ents.findIndex(e => e.id === idA), iB = ents.findIndex(e => e.id === idB);
    if (iA >= 0 && iB >= 0) {
      /* обход контура в порядке chainOrder: наружный — против часовой,
         вырезы — по часовой (loopsOf). Если хранится наоборот — меняем пару. */
      const chainP = primsOf(sk, ents);
      const chainPts = primsToPoints(chainP, 0.05);
      let area = 0;
      for (let i = 0; i < chainPts.length; i++) {
        const a = chainPts[i], b = chainPts[(i + 1) % chainPts.length];
        area += a.x * b.y - b.x * a.y;
      }
      const wantCCW = (la === 0);
      if ((area > 0) !== wantCCW) {
        const t = prev; prev = rev(next); next = rev(t);
        const te = ePrev; ePrev = eNext; eNext = te;
      }
    }
  }
  return { prev, next, ePrev, eNext, shared };
}

/**
 * Скругление угла между двумя сущностями (они должны иметь общую вершину).
 * Порядок сегментов определяется сам: тот, что кончается в вершине, — предыдущий.
 *
 * @param {object} [opts]
 * @param {'in'|'out'} [opts.side='in'] сторона сопряжения (БАЗИС §13.3.12)
 * @param {boolean} [opts.oneArc=false] «только одна дуга»: сопрягается ОДИН
 *   элемент из двух, второй не подрезается и не удаляется.
 * @param {'a'|'b'} [opts.which='a'] какой из выбранных скругляется в режиме
 *   «одна дуга»
 */
export function applyFillet(sk, idA, idB, radius, opts = {}) {
  const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
  if (!eA || !eB) return { ok: false, error: 'сегменты не найдены' };
  if (idA === idB) return { ok: false, error: 'нужны два разных сегмента' };
  // Скругление работает по ЛЮБОЙ паре элементов (БАЗИС §9.2.13) — не только по
  // контуру детали: сопрягать можно и вспомогательные построения, и линии
  // отдельного контура. Ограничение одно: элементы должны принадлежать одному
  // «миру» (оба в контуре детали или оба свободные) — иначе скругление разорвёт
  // контур.
  const la = eA.meta && eA.meta.loop, lb = eB.meta && eB.meta.loop;
  if ((la == null) !== (lb == null)) return { ok: false, error: 'элементы из разных контуров' };
  if (la != null && la !== lb) return { ok: false, error: 'элементы из разных контуров' };

  const pA = primsOf(sk, [eA])[0], pB = primsOf(sk, [eB])[0];
  if (!pA || !pB) return { ok: false, error: 'сегменты не поддерживаются' };
  /* Порядок обхода — по топологии, а не по порядку выбора (filletPair):
     результат один и тот же, что бы пользователь ни выбрал первым
     (жалоба: «сначала левая, потом правая — один результат, наоборот — другой»). */
  const pair = filletPair(sk, idA, idB);
  if (!pair) return { ok: false, error: 'у сегментов нет общей вершины' };
  const { prev, next, ePrev, eNext } = pair;

  const fil = filletCorner(prev, next, radius, { side: opts.side });
  if (!fil) return { ok: false, error: 'скругление невозможно' };

  /* Режим «только одна дуга»: скругляется ОДИН элемент — второй остаётся
     как был (не подрезается, не удаляется). Выбор — по КАНОНИЧЕСКОЙ паре
     (filletPair), а не по порядку выбора: иначе результат зависел бы от того,
     что пользователь нажал первым. */
  const oneArc = !!opts.oneArc;
  const chosen = (opts.which === 'b') ? eNext : ePrev;
  const roundPrev = !oneArc || chosen === ePrev;
  const roundNext = !oneArc || chosen === eNext;

  const meta = ePrev.meta && ePrev.meta.loop != null ? { loop: ePrev.meta.loop, section: ePrev.meta.section } : undefined;
  const newEnts = [];

  // обрезанный предыдущий отрезок
  if (roundPrev) {
    if (prev.type === 'line') {
      const a = M.addPoint(sk, prev.a.x, prev.a.y), b = M.addPoint(sk, fil.t1.x, fil.t1.y);
      const id = M.addLine(sk, a, b, meta);
      if (id) newEnts.push(id);
    } else if (prev.type === 'arc') {
      const c = M.addPoint(sk, prev.c.x, prev.c.y);
      const pe = primEnds(prev);
      const pa = M.addPoint(sk, pe.a.x, pe.a.y);
      const pb = M.addPoint(sk, fil.t1.x, fil.t1.y);
      const id = addArcWithApex(sk, c, pa, pb, prev.r, prev.dir, meta);
      if (id) newEnts.push(id);
    }
  }
  // дуга-скругление
  const fc = M.addPoint(sk, fil.c.x, fil.c.y);
  const f1 = M.addPoint(sk, fil.t1.x, fil.t1.y), f2 = M.addPoint(sk, fil.t2.x, fil.t2.y);
  const fid = addArcWithApex(sk, fc, f1, f2, fil.r, fil.dir, meta);
  if (fid) newEnts.push(fid);
  // обрезанный следующий отрезок
  if (roundNext) {
    const ne = primEnds(next);
    if (next.type === 'line') {
      const a = M.addPoint(sk, fil.t2.x, fil.t2.y), b = M.addPoint(sk, ne.b.x, ne.b.y);
      const id = M.addLine(sk, a, b, meta);
      if (id) newEnts.push(id);
    } else if (next.type === 'arc') {
      const c = M.addPoint(sk, next.c.x, next.c.y);
      const pa = M.addPoint(sk, fil.t2.x, fil.t2.y);
      const pb = M.addPoint(sk, ne.b.x, ne.b.y);
      const id = addArcWithApex(sk, c, pa, pb, next.r, next.dir, meta);
      if (id) newEnts.push(id);
    }
  }

  /* Удаляем только те элементы, что были подрезаны: в режиме «одна дуга»
     второй элемент остаётся на месте (и его исходная запись не трогается —
     иначе удалялся бы не тот элемент, если выбор шёл по порядку клика). */
  const drop = oneArc ? [chosen.id] : [idA, idB];
  dropEntities(sk, drop);
  return { ok: true, ids: newEnts };
}

/**
 * Тангенциальное сопряжение двух элементов (БАЗИС §9.2.13): выбираются два
 * элемента (любого типа — отрезок, дуга, окружность), строится дуга радиуса r,
 * касательная к обоим; элементы при необходимости подрезаются/продлеваются.
 *
 * @param {object} sk скетч
 * @param {number} idA id первого элемента
 * @param {number} idB id второго элемента
 * @param {number} radius радиус
 * @returns {{ok:boolean, error?:string, ids?:number[], arc?:object}}
 */
export function applyFilletBetween(sk, idA, idB, radius, opts = {}) {
  const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
  if (!eA || !eB) return { ok: false, error: 'элементы не найдены' };
  if (idA === idB) return { ok: false, error: 'нужны два разных элемента' };
  // элементы должны принадлежать одному «миру» (оба в контуре или оба свободные)
  const la = eA.meta && eA.meta.loop, lb = eB.meta && eB.meta.loop;
  if ((la == null) !== (lb == null)) return { ok: false, error: 'элементы из разных контуров' };
  if (la != null && la !== lb) return { ok: false, error: 'элементы из разных контуров' };
  const pa = primsOf(sk, [eA])[0], pb = primsOf(sk, [eB])[0];
  if (!pa || !pb) return { ok: false, error: 'элементы не поддерживаются' };
  const fil = filletBetweenPrims(pa, pb, radius, { side: opts.side });
  if (!fil) return { ok: false, error: 'сопряжение невозможно' };

  const meta = la != null ? { loop: la, section: eA.meta.section } : undefined;
  const ids = [];

  // какой конец элемента остаётся — дальний от второго элемента
  const keepA = farEnd(pa, fil.t2);
  const keepB = farEnd(pb, fil.t1);

  /* Режим «только одна дуга»: подрезается только выбранный элемент. */
  const oneArc = !!opts.oneArc;
  const whichA = opts.which !== 'b';

  if (!oneArc || whichA) {
    const first = rebuildToTangent(sk, pa, fil.t1, keepA, meta);
    if (first) ids.push(first);
  }
  // дуга сопряжения
  const fc = M.addPoint(sk, fil.c.x, fil.c.y);
  const f1 = M.addPoint(sk, fil.t1.x, fil.t1.y);
  const f2 = M.addPoint(sk, fil.t2.x, fil.t2.y);
  const fid = addArcWithApex(sk, fc, f1, f2, fil.r, fil.dir, meta);
  if (fid) ids.push(fid);
  if (!oneArc || !whichA) {
    const second = rebuildToTangent(sk, pb, fil.t2, keepB, meta);
    if (second) ids.push(second);
  }

  const drop = oneArc ? [(whichA ? idA : idB)] : [idA, idB];
  dropEntities(sk, drop);
  return { ok: true, ids, arc: fil };
}

/**
 * Фаска двух элементов (Rhino CHAMFER): между отрезками ставится прямой
 * сегмент на dist1/dist2 от угла. Только отрезки (как в Rhino для дуг
 * фаска не определена — там скругление).
 * @param {number} dist отступ по первому элементу
 * @param {object} opts { dist2 } — отступ по второму (по умолчанию = dist)
 */
export function applyChamferBetween(sk, idA, idB, dist, opts = {}) {
  const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
  if (!eA || !eB) return { ok: false, error: 'элементы не найдены' };
  if (idA === idB) return { ok: false, error: 'нужны два разных элемента' };
  const la = eA.meta && eA.meta.loop, lb = eB.meta && eB.meta.loop;
  if ((la == null) !== (lb == null)) return { ok: false, error: 'элементы из разных контуров' };
  if (la != null && la !== lb) return { ok: false, error: 'элементы из разных контуров' };
  const pa = primsOf(sk, [eA])[0], pb = primsOf(sk, [eB])[0];
  if (!pa || !pb) return { ok: false, error: 'элементы не поддерживаются' };
  if (pa.type !== 'line' || pb.type !== 'line') {
    return { ok: false, error: 'фаска — только между отрезками (для дуг — скругление)' };
  }
  const ch = chamferBetweenLines(pa, pb, dist, opts.dist2);
  if (!ch) return { ok: false, error: 'фаска невозможна: отрезки параллельны' };

  const meta = la != null ? { loop: la, section: eA.meta.section } : undefined;
  const ids = [];
  const keepA = farEnd(pa, ch.t2);
  const keepB = farEnd(pb, ch.t1);
  const first = rebuildToTangent(sk, pa, ch.t1, keepA, meta);
  if (first) ids.push(first);
  const second = rebuildToTangent(sk, pb, ch.t2, keepB, meta);
  if (second) ids.push(second);
  // сегмент фаски — прямая между точками отступа
  const fid = M.addLine(sk, M.addPoint(sk, ch.t1.x, ch.t1.y), M.addPoint(sk, ch.t2.x, ch.t2.y), meta);
  if (fid) ids.push(fid);
  dropEntities(sk, [idA, idB]);
  return { ok: true, ids };
}

/**
 * Соединить два элемента (Rhino CONNECT): оба продлеваются/подрезаются до
 * точки пересечения их носителей — угол без дуги и без фаски. Пока только
 * отрезки (пересечение дуг — через полный решатель, Ф5в).
 */
export function applyConnect(sk, idA, idB) {
  const eA = M.entityOf(sk, idA), eB = M.entityOf(sk, idB);
  if (!eA || !eB) return { ok: false, error: 'элементы не найдены' };
  if (idA === idB) return { ok: false, error: 'нужны два разных элемента' };
  const la = eA.meta && eA.meta.loop, lb = eB.meta && eB.meta.loop;
  if ((la == null) !== (lb == null)) return { ok: false, error: 'элементы из разных контуров' };
  if (la != null && la !== lb) return { ok: false, error: 'элементы из разных контуров' };
  const pa = primsOf(sk, [eA])[0], pb = primsOf(sk, [eB])[0];
  if (!pa || !pb) return { ok: false, error: 'элементы не поддерживаются' };
  if (pa.type !== 'line' || pb.type !== 'line') {
    return { ok: false, error: 'соединение — пока только между отрезками' };
  }
  /* точка угла: пересечение носителей (нормированные направления) */
  const d1 = { x: pa.b.x - pa.a.x, y: pa.b.y - pa.a.y };
  const d2 = { x: pb.b.x - pb.a.x, y: pb.b.y - pb.a.y };
  const L1 = Math.hypot(d1.x, d1.y), L2 = Math.hypot(d2.x, d2.y);
  if (L1 < 1e-9 || L2 < 1e-9) return { ok: false, error: 'вырожденный отрезок' };
  const n1 = { x: d1.x / L1, y: d1.y / L1 }, n2 = { x: d2.x / L2, y: d2.y / L2 };
  const det = n1.x * (-n2.y) - (-n2.x) * n1.y;
  if (Math.abs(det) < 1e-9) return { ok: false, error: 'отрезки параллельны — соединять нечего' };
  const rx = pb.a.x - pa.a.x, ry = pb.a.y - pa.a.y;
  const s = (rx * (-n2.y) - (-n2.x) * ry) / det;
  const X = { x: pa.a.x + n1.x * s, y: pa.a.y + n1.y * s };
  const meta = la != null ? { loop: la, section: eA.meta.section } : undefined;
  const ids = [];
  const first = rebuildToTangent(sk, pa, X, farEnd(pa, pb.a), meta);
  if (first) ids.push(first);
  const second = rebuildToTangent(sk, pb, X, farEnd(pb, pa.a), meta);
  if (second) ids.push(second);
  dropEntities(sk, [idA, idB]);
  // P2: ассоциативные паттерны — обновляем sourceIds на новые сущности
  M.remapPatternSources(sk, [idA, idB], ids.filter(x => x != null));
  return { ok: true, ids };
}

/** Конец примитива, удалённый от точки (какой конец элемента остаётся). */
function farEnd(prim, other) {
  const e = primEnds(prim);
  if (!e) return 'a';
  const da = Math.hypot(e.a.x - other.x, e.a.y - other.y);
  const db = Math.hypot(e.b.x - other.x, e.b.y - other.y);
  return db > da ? 'b' : 'a';
}

/**
 * Пересоздать элемент до точки касания: отрезок — от дальнего конца до точки
 * (продление — если точка касания дальше конца), дуга — от выбранного конца
 * до точки касания по её направлению.
 */
function rebuildToTangent(sk, prim, t, keep, meta) {
  if (prim.type === 'line') {
    const from = keep === 'a' ? prim.a : prim.b;
    if (Math.hypot(t.x - from.x, t.y - from.y) < 1e-9) return null;
    return M.addLine(sk, M.addPoint(sk, from.x, from.y), M.addPoint(sk, t.x, t.y), meta);
  }
  if (prim.type === 'circle') {
    // окружность касательной дугой не подрезается — переносим как есть
    return M.addCircle(sk, M.addPoint(sk, prim.c.x, prim.c.y), prim.r, meta);
  }
  if (prim.type === 'arc') {
    const at = Math.atan2(t.y - prim.c.y, t.x - prim.c.x);
    const mod = v => ((v % TAU) + TAU) % TAU;
    let a1 = prim.a1, a2 = prim.a2;
    if (keep === 'a') {
      const sw = prim.dir ? mod(at - prim.a1) : -mod(prim.a1 - at);
      a2 = prim.a1 + sw;
    } else {
      const sw = prim.dir ? mod(prim.a2 - at) : -mod(at - prim.a2);
      a1 = at;
      a2 = at + sw;
    }
    if (Math.abs(a2 - a1) < 1e-9) return null;
    const p1 = arcPointAt(prim, a1), p2 = arcPointAt(prim, a2);
    return addArcWithApex(sk, M.addPoint(sk, prim.c.x, prim.c.y),
      M.addPoint(sk, p1.x, p1.y), M.addPoint(sk, p2.x, p2.y), prim.r, prim.dir, meta);
  }
  return null;
}

/**
 * Смещение контура («эквидистанта» — термин БАЗИС, Drawings.pdf §12.4).
 *
 * Режимы:
 *   'free' — перпендикулярно контуру: расстояние числом (поле Dl), сторону
 *            задаёт курсор (БАЗИС §12.4; FluidCAD — «Offset» с расстоянием);
 *   'x'/'y' — сдвиг контура вдоль координаты на заданное число (наше
 *            расширение; в БАЗИС такого нет — там сдвиг по координате делает
 *            инструмент «Сдвиг» с полями Dx/Dy).
 *
 * @param {number} idx индекс контура в loopsOf(sk)
 * @param {number} dist смещение (в мм): + — влево от обхода (внутрь детали)
 * @param {boolean} keep true — исходный контур сохраняется, результат — новый контур
 * @param {object} opts { mode: 'free'|'x'|'y', corners: 'round'|'sharp'|'chamfer' }
 */
export function applyOffset(sk, idx, dist, keep, opts = {}) {
  const loops = loopsOf(sk);
  const L = loops[idx];
  if (!L) return { ok: false, error: 'контур не найден' };
  if (L.prims.length < 2) return { ok: false, error: 'контур из одной окружности — смещение не поддерживается' };
  const mode = opts.mode || 'free';
  const res = mode === 'x' ? translatePrims(L.prims, dist, 0)
    : mode === 'y' ? translatePrims(L.prims, 0, dist)
      : offsetLoop(L.prims, dist, opts.corners || 'round');
  if (!res || !res.length) return { ok: false, error: 'контур схлопнулся' };
  let no = L.loop;
  if (keep) {
    const used = usedLoopNos(sk);
    used.delete(L.loop);
    no = freeLoopNos(used, 1)[0];
  }
  const meta = keep
    ? { loop: no, section: 1 }
    : { loop: L.loop, section: L.loop === 0 ? 1 : undefined };
  if (!keep) dropEntities(sk, L.entities.map(e => e.id));
  entitiesFromPrims(sk, res, meta);
  return { ok: true, loops: loopsOf(sk) };
}

/**
 * Добавить новый контур (вырез) из примитивов.
 * Если в скетче уже есть наружный контур — новый становится вырезом (обход по часовой).
 */
export function addLoop(sk, prims) {
  const hasOuter = loopsOf(sk).some(l => l.loop === 0);
  const maxLoop = maxLoopNo(sk);
  entitiesFromPrims(sk, orientPrims(prims, !hasOuter), { loop: maxLoop + 1, section: 1 });
  return loopsOf(sk);
}

/**
 * Вырез: прямоугольник/контур внутри детали.
 * Если контур пересекает край наружного контура — это частичный вырез в торце:
 * он вычитается из детали (в контуре появляется выемка).
 * Если внутри целиком — добавляется внутренним контуром (вырез в теле).
 * @returns {{ok:boolean, mode?:'hole'|'notch', error?:string, loops?:Array}}
 */
export function applyCutout(sk, prims) {
  if (!prims || !prims.length) return { ok: false, error: 'нет геометрии выреза' };
  const loops = loopsOf(sk);
  const outer = loops.find(l => l.loop === 0);
  if (!outer) {
    addLoop(sk, prims);
    return { ok: true, mode: 'hole', loops: loopsOf(sk) };
  }
  const areaBefore = Math.abs(primsArea(outer.prims));
  // пересекает ли вырез ТЕЛО детали
  const inter = booleanPrims(outer.prims, prims, 'intersection');
  const areaInter = inter && inter.loops.length
    ? inter.loops.reduce((s, l) => s + Math.abs(primsArea(l.prims)), 0)
    : 0;
  if (areaInter < 1e-6) return { ok: false, error: 'вырез не попадает на деталь' };

  // вычитание: если наружное кольцо осталось прежним (а вырез ушёл во внутренний
  // контур) — вырез целиком внутри детали; если кольцо изменилось — вырез
  // пересекает край (частичный вырез в торце)
  const res = booleanPrims(outer.prims, prims, 'difference');
  if (!res || !res.loops.length) return { ok: false, error: 'вырез перекрывает деталь целиком' };
  const outerAfter = Math.abs(primsArea(res.loops[0].prims));
  if (res.loops.length > 1 && Math.abs(outerAfter - areaBefore) < 1e-6) {
    addLoop(sk, prims);
    return { ok: true, mode: 'hole', loops: loopsOf(sk) };
  }
  // пересекает край → вычитание из наружного контура
  dropEntities(sk, outer.entities.map(e => e.id));
  const used = usedLoopNos(sk);
  used.add(0);
  const holeNos = freeLoopNos(used, res.loops.length - 1);
  res.loops.forEach((l, i) => {
    const no = i === 0 ? 0 : holeNos[i - 1];
    entitiesFromPrims(sk, orientPrims(l.prims, i === 0), { loop: no, section: 1 });
  });
  return { ok: true, mode: 'notch', loops: loopsOf(sk) };
}

/** Удалить контур (вырез). Наружный контур удалить нельзя. */
export function deleteLoop(sk, idx) {
  const loops = loopsOf(sk);
  const L = loops[idx];
  if (!L) return { ok: false, error: 'контур не найден' };
  if (L.loop === 0) return { ok: false, error: 'наружный контур удалить нельзя' };
  dropEntities(sk, L.entities.map(e => e.id));
  renumberLoops(sk);
  return { ok: true, loops: loopsOf(sk) };
}

/**
 * Сделать вырез наружным контуром (и наоборот — прежний наружный станет вырезом).
 * Геометрически прежний контур должен лежать внутри нового.
 */
export function setOuterLoop(sk, idx) {
  const loops = loopsOf(sk);
  const L = loops[idx];
  if (!L) return { ok: false, error: 'контур не найден' };
  if (L.loop === 0) return { ok: false, error: 'это уже наружный контур' };
  const outer = loops.find(l => l.loop === 0);
  if (!outer) return { ok: false, error: 'нет наружного контура' };
  for (const e of L.entities) if (e.meta) e.meta.loop = 0;
  for (const e of outer.entities) if (e.meta) e.meta.loop = L.loop;
  return { ok: true, loops: loopsOf(sk) };
}

/** Прямоугольник как примитивы (для инструмента «вырез»). */
export function rectPrims(x0, y0, x1, y1) {
  return [
    { type: 'line', a: { x: x0, y: y0 }, b: { x: x1, y: y0 } },
    { type: 'line', a: { x: x1, y: y0 }, b: { x: x1, y: y1 } },
    { type: 'line', a: { x: x1, y: y1 }, b: { x: x0, y: y1 } },
    { type: 'line', a: { x: x0, y: y1 }, b: { x: x0, y: y0 } }
  ];
}

/** Площадь контура (знаковая — для внешнего контура положительна). */
export function loopArea(sk, idx) {
  const L = loopsOf(sk)[idx];
  return L ? L.area : 0;
}

/**
 * Соединить (JOIN) — сшить выбранные элементы в ОДИН замкнутый контур
 * (AutoCAD JOIN; ClassCAD/Buerligons: элементы контура объединяются в один;
 *  жалоба пользователя: «нужен инструмент join, чтобы сшивать разрозненные
 *  контуры»).
 *
 *  * общие концы свариваются (точки совмещаются, допуск opts.tol);
 *  * если цепь после сварки замкнута (каждая точка — общая ровно у двух
 *    элементов) — элементы получают общий номер контура;
 *  * если выбраны рёбра одного существующего контура — восстанавливается его
 *    номер (контур «сшивается» заново);
 *  * иначе создаётся НОВЫЙ контур — по правилам модели это вырез в детали
 *    (внутренний контур, обход по часовой).
 *
 * @param {object} sk скетч
 * @param {number[]} ids выбранные элементы
 * @param {{tol?:number}} [opts] допуск сварки концов, мм (по умолчанию 0.05)
 * @returns {{ok:boolean, error?:string, loop?:number, welded?:number, edges?:number}}
 */
export function joinEntities(sk, ids, opts = {}) {
  const ents = [];
  for (const id of ids) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    if (e.type !== 'line' && e.type !== 'arc') return { ok: false, error: 'соединять можно отрезки и дуги' };
    ents.push(e);
  }
  if (ents.length < 2) return { ok: false, error: 'нужно минимум два элемента' };

  /* 1. сварка общих концов — только у выбранных элементов (чужие точки
        в скетче не трогаем) */
  const ends = new Set();
  for (const e of ents) {
    ends.add(e.p1);
    if (e.type === 'arc') ends.add(e.p2);
  }
  const welded = M.weldPoints(sk, opts.tol != null ? opts.tol : 0.05, ends).merged;

  /* 2. после сварки — проверка замкнутости: каждая точка должна быть общей
        ровно у двух элементов */
  const live = ents.map(e => M.entityOf(sk, e.id)).filter(Boolean);
  const cnt = new Map();
  for (const e of live) {
    for (const pid of [e.p1, e.p2]) {
      if (pid == null) continue;
      cnt.set(pid, (cnt.get(pid) || 0) + 1);
    }
  }
  const open = [...cnt.values()].filter(n => n !== 2);
  if (open.length) return { ok: false, error: 'цепочка не замкнута: концы не сошлись' };

  /* 3. номер контура: рёбра одного контура → его номер; иначе — новый */
  const loops = new Set(live.map(e => (e.meta && e.meta.loop != null) ? e.meta.loop : null));
  let no;
  if (loops.size === 1 && !loops.has(null)) {
    no = [...loops][0];
  } else {
    const used = usedLoopNos(sk);
    no = freeLoopNos(used, 1)[0];
    if (no == null) return { ok: false, error: 'нет свободного номера контура' };
  }
  for (const e of live) {
    e.meta = { ...(e.meta || {}), loop: no, section: e.meta && e.meta.section != null ? e.meta.section : 1 };
  }
  return { ok: true, loop: no, welded, edges: live.length };
}

/**
 * Разорвать (EXPLODE) — разбить контур на отдельные элементы
 * (AutoCAD EXPLODE: полилиния → её сегменты; жалоба пользователя:
 * «нужен инструмент explode, чтобы взрывать на отдельные элементы»).
 *
 * Контур ДЕТАЛИ (loop 0) разорвать нельзя — это профиль детали.
 * @returns {{ok:boolean, error?:string, edges?:number}}
 */
export function explodeLoop(sk, loopNo) {
  const loop = loopsOf(sk).find(l => l.loop === loopNo);
  if (!loop) return { ok: false, error: 'контур не найден' };
  if (loopNo === 0) return { ok: false, error: 'контур детали разорвать нельзя — это профиль детали' };
  let n = 0;
  for (const e of loop.entities) {
    const m = { ...(e.meta || {}) };
    delete m.loop;
    delete m.section;
    e.meta = Object.keys(m).length ? m : undefined;
    n++;
  }
  return { ok: true, edges: n };
}

export { primsArea };
