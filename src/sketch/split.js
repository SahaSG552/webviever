/**
 * «Разбить элемент двумя точками с удалением» — БАЗИС-Мебельщик, модуль
 * «Чертежи» (Drawings.pdf §9.3.7).
 *
 * Правила первоисточника:
 *  · сначала указывается элемент, затем две точки на элементе;
 *  · часть элемента между этими точками **удаляется**, а сам элемент
 *    разбивается на два;
 *  · точки разбиения не могут совпадать;
 *  · обе точки разбиения не могут лежать вне указанного элемента — это
 *    допустимо только для одной из точек; если одна из точек лежит вне
 *    элемента, просто удаляется та часть, которая оказалась между
 *    указанными точками;
 *  · окружность разбивается на две дуги — нужную выбирает пользователь
 *    (ближайшая к курсору дуга выделяется, выбор — кликом или Enter).
 *
 * Модуль чистый ESM, без node:-API: работает в браузере и в node-тестах.
 */
import * as M from './model.js';

const TAU = Math.PI * 2;

/** Допуск параметра: ближе этого две точки считаются совпадающими. */
export const SPLIT_EPS = 1e-4;

/** Привести угол к (-π, π]. */
function wrapPi(a) {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
}

/**
 * Параметризация элемента: доля вдоль элемента (0 — начало, 1 — конец).
 *
 * `project` возвращает параметр точки, который может быть **вне** [0, 1] —
 * это случай «точка разбиения вне элемента» (БАЗИС §9.3.7): вне элемента
 * может оказаться только одна из двух точек.
 *
 * @param {object} sk скетч
 * @param {object} e элемент (отрезок, дуга, окружность)
 * @returns {{kind:string, at:(u:number)=>{x:number,y:number},
 *            project:(p:object)=>number}|null}
 */
export function elementParam(sk, e) {
  if (!e) return null;
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) return null;
    return {
      kind: 'line',
      at: u => ({ x: a.x + dx * u, y: a.y + dy * u }),
      project: p => ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2
    };
  }
  if (e.type === 'arc') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const ang = M.arcAngles(sk, e);
    if (!ang) return null;
    const span = Math.abs(ang.a2 - ang.a1);
    if (!(span > 1e-9)) return null;
    const sign = ang.a2 >= ang.a1 ? 1 : -1;
    const r = ang.r;
    return {
      kind: 'arc',
      at: u => {
        const th = ang.a1 + sign * span * u;
        return { x: c.x + r * Math.cos(th), y: c.y + r * Math.sin(th) };
      },
      project: p => {
        const th = Math.atan2(p.y - c.y, p.x - c.x);
        return (sign * wrapPi(th - ang.a1)) / span;
      }
    };
  }
  if (e.type === 'circle') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const r = e.r || 0;
    if (!(r > 0)) return null;
    return {
      kind: 'circle',
      at: u => { const th = u * TAU; return { x: c.x + r * Math.cos(th), y: c.y + r * Math.sin(th) }; },
      project: p => {
        let th = Math.atan2(p.y - c.y, p.x - c.x);
        if (th < 0) th += TAU;
        return th / TAU;
      }
    };
  }
  return null;
}

/** Параметр точки на элементе (без ограничения 0..1). */
export function paramOf(sk, e, p) {
  const sp = elementParam(sk, e);
  return sp ? sp.project(p) : null;
}

/**
 * «Возможная точка» — точка элемента под курсором (БАЗИС: «перемещайте
 * курсор в окрестностях объекта — по нему соответствующим образом
 * перемещается возможная точка»).
 * @param {boolean} clamp true — точка не выходит за пределы элемента
 */
export function pointOn(sk, e, p, clamp = true) {
  const sp = elementParam(sk, e);
  if (!sp || !p) return null;
  const u = sp.project(p);
  return sp.at(clamp ? Math.max(0, Math.min(1, u)) : u);
}

/** Полилиния участка элемента между параметрами u0 и u1. */
export function segmentPoly(sk, e, u0, u1, n = 24) {
  const sp = elementParam(sk, e);
  if (!sp) return [];
  const a = Math.min(u0, u1), b = Math.max(u0, u1);
  const out = [];
  for (let i = 0; i <= n; i++) out.push(sp.at(a + (b - a) * i / n));
  return out;
}

/** Убрать точку, ставшую лишней, вместе с ограничениями и размерами на ней. */
function dropPoint(sk, pid) {
  sk.constraints = sk.constraints.filter(c => !(c.refs || []).some(r => M.refPointId(r) === pid));
  sk.dims = (sk.dims || []).filter(d => d.p1 !== pid && d.p2 !== pid);
  sk.points = sk.points.filter(p => p.id !== pid);
}

/**
 * Убрать конец элемента, если он больше никем не используется.
 * Точка может быть ОБЩИМ узлом контура (соседнее ребро) — её удаление
 * оставляло висячую ссылку, и «Применить» падал с TypeError, заклинивая скетч.
 */
function dropLooseEnd(sk, e, pid) {
  if (pid == null || M.isSharedPoint(sk, e, pid)) return;
  dropPoint(sk, pid);
}

/**
 * Разбить элемент двумя точками с удалением части между ними (БАЗИС §9.3.7).
 *
 * Первый кусок остаётся в исходном элементе, второй — новый элемент
 * (как при вставке вершины в режиме узлов). Если одна из точек лежит вне
 * элемента, элемент обрезается с соответствующего конца.
 *
 * @param {object} sk скетч
 * @param {object} e элемент (отрезок или дуга)
 * @param {object} pa первая точка разбиения (мировые координаты, мм)
 * @param {object} pb вторая точка разбиения
 * @returns {{ok:boolean, error?:string, ids?:number[], removed?:boolean}}
 */
export function splitBetween(sk, e, pa, pb) {
  if (!e || !pa || !pb) return { ok: false, error: 'Нечего разбивать' };
  const sp = elementParam(sk, e);
  if (!sp) return { ok: false, error: 'Этот элемент нельзя разбить' };
  if (sp.kind === 'circle') return { ok: false, error: 'Окружность разбивается на две дуги' };
  const u1 = sp.project(pa), u2 = sp.project(pb);
  if (Math.abs(u1 - u2) < SPLIT_EPS) {
    return { ok: false, error: 'Точки разбиения не могут совпадать' };
  }
  const lo = Math.min(u1, u2), hi = Math.max(u1, u2);
  // удаляемая часть — пересечение «между точками» с самим элементом
  const d0 = Math.max(lo, 0), d1 = Math.min(hi, 1);
  if (d1 - d0 <= SPLIT_EPS) {
    return { ok: false, error: 'Между точками нет части элемента' };
  }
  const keepA = d0 > SPLIT_EPS;        // кусок от начала до первой точки
  const keepB = d1 < 1 - SPLIT_EPS;    // кусок от второй точки до конца
  if (!keepA && !keepB) {
    M.removeEntity(sk, e.id);         // удаляется весь элемент
    // P2: паттерн будет retired recalcPatterns (все исходники missing)
    return { ok: true, removed: true, ids: [] };
  }
  const ids = [e.id];
  /* Вершина дуги (итерация 46) — после разбиения геометрия меняется: у каждой
     половины своя вершина (старая могла остаться вне дуги). */
  const hadApex = !!(e.meta && e.meta.apex != null);
  if (keepA && keepB) {
    const a1 = sp.at(d0), a2 = sp.at(d1);
    const midA = M.addPoint(sk, a1.x, a1.y);
    const midB = M.addPoint(sk, a2.x, a2.y);
    const tail = e.p2;
    e.p2 = midA;
    const nid = e.type === 'line'
      ? M.addLine(sk, midB, tail, e.meta)
      : M.addArc(sk, e.c, midB, tail, e.r, e.dir, e.meta);
    if (nid) ids.push(nid);
    if (nid != null && hadApex) {
      const ne = M.entityOf(sk, nid);
      if (ne) M.setArcApex(sk, ne, null);        // у второй половины — своя
      M.setArcApex(sk, e, e.meta.apex);          // у первой — перенос старой
    }
    // P2: ассоциативные паттерны — добавляем новую часть к sourceIds
    if (nid != null) M.remapPatternSources(sk, [e.id], [e.id, nid]);
  } else if (keepA) {
    // обрезан с конца: хвост элемента исчезает вместе с размерами на нём
    // (исходный ID сохраняется, fingerprint изменится → rebuild автоматически)
    const a1 = sp.at(d0);
    const mid = M.addPoint(sk, a1.x, a1.y);
    const tail = e.p2;
    e.p2 = mid;
    dropLooseEnd(sk, e, tail);
    if (hadApex) M.setArcApex(sk, e, e.meta.apex);
  } else {
    // обрезан с начала: голова элемента исчезает
    // (исходный ID сохраняется, fingerprint изменится → rebuild автоматически)
    const a2 = sp.at(d1);
    const mid = M.addPoint(sk, a2.x, a2.y);
    const head = e.p1;
    e.p1 = mid;
    dropLooseEnd(sk, e, head);
    if (hadApex) M.setArcApex(sk, e, e.meta.apex);
  }
  return { ok: true, ids };
}

/** Точки дуги (для предпросмотра и выбора нужной дуги окружности). */
function arcPoints(c, r, a1, a2, n = 32) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const th = a1 + (a2 - a1) * i / n;
    out.push({ x: c.x + r * Math.cos(th), y: c.y + r * Math.sin(th) });
  }
  return out;
}

/**
 * Две дуги окружности между двумя точками (БАЗИС §9.3.7: окружность
 * разбивается на две дуги, нужную выбирает пользователь).
 * @returns {Array<{a1:number,a2:number,r:number,dir:boolean,p1:object,p2:object,mid:object,pts:Array}>}
 */
export function circleArcs(sk, e, pa, pb) {
  const c = M.pointOf(sk, e.c);
  if (!c || e.type !== 'circle') return [];
  const r = e.r || 0;
  if (!(r > 0)) return [];
  const ang = p => {
    let a = Math.atan2(p.y - c.y, p.x - c.x);
    if (a < 0) a += TAU;
    return a;
  };
  const t1 = ang(pa), t2 = ang(pb);
  const mk = (a, b) => {
    let span = b - a;
    while (span <= 1e-9) span += TAU;
    const mid = a + span / 2;
    return {
      a1: a, a2: a + span, r, dir: true,
      p1: { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) },
      p2: { x: c.x + r * Math.cos(b), y: c.y + r * Math.sin(b) },
      mid: { x: c.x + r * Math.cos(mid), y: c.y + r * Math.sin(mid) },
      pts: arcPoints(c, r, a, a + span)
    };
  };
  return [mk(t1, t2), mk(t2, t1)];
}

/** Расстояние от точки до дуги (по ломаной дуги) — «какая дуга ближе к курсору». */
export function arcDist(arc, p) {
  if (!arc || !arc.pts || !p) return Infinity;
  let d = Infinity;
  for (const q of arc.pts) d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y));
  return d;
}

/**
 * Заменить окружность выбранной дугой (БАЗИС §9.3.7: выбранная дуга
 * прорисовывается тем типом линии, которым была изображена окружность).
 * @returns {number|null} id новой дуги
 */
export function circleToArc(sk, e, arc) {
  if (!e || !arc) return null;
  const p1 = M.addPoint(sk, arc.p1.x, arc.p1.y);
  const p2 = M.addPoint(sk, arc.p2.x, arc.p2.y);
  const nid = M.addArc(sk, e.c, p1, p2, e.r, arc.dir, e.meta);
  const i = sk.entities.findIndex(x => x.id === e.id);
  if (i >= 0) sk.entities.splice(i, 1);
  // ограничения и размеры самой окружности исчезают вместе с ней
  sk.constraints = sk.constraints.filter(c => !(c.refs || []).includes(M.E(e.id)));
  sk.dims = (sk.dims || []).filter(d => d.ent !== e.id);
  return nid;
}
