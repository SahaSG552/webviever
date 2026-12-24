import * as M from './model.js';
import { fitArcs } from '../geom/curves.js';
import { arcXmlAngles, contourArea } from '../contour.js';
import { arcMidPoint } from '../geom/arc3.js';

const CHAIN_TOL = 0.25;
const ELLIPSE_TOL = 0.05;
const SPLINE_TOL = 0.1;
const TAU = 2 * Math.PI;

function catmull(pts, closed) {
  const n = pts.length;
  if (n < 2) return pts.map(p => ({ ...p }));
  const out = [];
  const get = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let k = 0; k < 16; k++) {
      const t = k / 16, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  out.push({ ...(closed ? pts[0] : pts[n - 1]) });
  return out;
}

function entityPolyline(sk, e) {
  if (e.type === 'ellipse') {
    const c = M.pointOf(sk, e.c);
    const cr = Math.cos(e.rot || 0), sr = Math.sin(e.rot || 0);
    const out = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * TAU;
      const x = e.rx * Math.cos(a), y = e.ry * Math.sin(a);
      out.push({ x: c.x + x * cr - y * sr, y: c.y + x * sr + y * cr });
    }
    return out;
  }
  if (e.type === 'spline') return catmull(e.pts.map(id => { const p = M.pointOf(sk, id); return { x: p.x, y: p.y }; }), e.closed);
  return null;
}

// XML-дуги хранят a1/a2 в ГРАДУСАХ, пара всегда CCW-нормализована
function arcElem(sk, e) {
  const c = M.pointOf(sk, e.c), a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
  const { r } = M.arcAngles(sk, e);
  const { a1, a2 } = arcXmlAngles({ c: { x: c.x, y: c.y }, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y }, r, dir: !!e.dir });
  return {
    t: 'arc', c: { x: c.x, y: c.y }, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y },
    dir: !!e.dir, r, a1: a1.toFixed(3), a2: a2.toFixed(3)
  };
}

function arcToElem(pr) {
  const p1 = { x: pr.c.x + pr.r * Math.cos(pr.a1), y: pr.c.y + pr.r * Math.sin(pr.a1) };
  const p2 = { x: pr.c.x + pr.r * Math.cos(pr.a2), y: pr.c.y + pr.r * Math.sin(pr.a2) };
  const { a1, a2 } = arcXmlAngles({ c: pr.c, p1, p2, r: pr.r, dir: pr.dir });
  return { t: 'arc', c: { ...pr.c }, p1, p2, dir: pr.dir, r: pr.r, a1: a1.toFixed(3), a2: a2.toFixed(3) };
}

// знак ориентированной площади контура (½∮(x dy − y dx)) — общий для прямых и дуг
const signArea = contourArea;

/**
 * Группы контура детали: по петлям (meta.loop), с id сущностей-источников.
 * Порядок групп — по номеру петли (0 = наружный периметр).
 */
function contourGroups(sk) {
  const loops = new Map();
  // Профиль панели = сущности с meta.loop (контур из XML/предидущей сессии).
  // Нарисованная пользователем вспомогательная геометрия (линия под размер,
  // ключевая линия) в контур НЕ входит — иначе «Применить» ломает панель.
  // Если профиля в скетче нет (скетч с нуля) — контуром становится вся геометрия.
  const isProfile = e => !!(e.meta && e.meta.loop != null);
  const isOp = e => !!(e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut' || e.meta.role === 'profile'));
  // вспомогательные построения (прямые, биссектрисы) в контур НЕ входят
  const isAux = e => !!(e.meta && e.meta.aux);
  const hasProfile = (sk.entities || []).some(e => isProfile(e) && !isOp(e));
  for (const e of sk.entities) {
    if (isOp(e) || isAux(e)) continue;
    if (hasProfile && !isProfile(e)) continue;
    const key = isProfile(e) ? e.meta.loop : 'L0';
    if (!loops.has(key)) loops.set(key, []);
    loops.get(key).push(e);
  }
  // порядок контуров — по номеру (0 = наружный, он же первый в XML);
  // порядок сущностей в скетче после правок может быть другим
  const sorted = [...loops.entries()].sort((a, b) => {
    const na = typeof a[0] === 'number' ? a[0] : 1e9;
    const nb = typeof b[0] === 'number' ? b[0] : 1e9;
    return na - nb;
  });
  const groups = [];
  for (const [, ents] of sorted) {
    const elems = [], ids = [];
    let lastId = null;
    const push = el => { elems.push(el); ids.push(lastId); };
    for (const e of ents) {
      lastId = e.id;
      const poly = entityPolyline(sk, e);
      if (poly) {
        const tol = e.type === 'ellipse' ? ELLIPSE_TOL : SPLINE_TOL;
        for (const pr of fitArcs(poly, e.type === 'ellipse' ? true : !!e.closed, tol)) push(pr.type === 'line' ? { t: 'line', p1: pr.a, p2: pr.b } : arcToElem(pr));
        continue;
      }
      if (e.type === 'line') {
        const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
        push({ t: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
      } else if (e.type === 'arc') push(arcElem(sk, e));
      else if (e.type === 'circle') {
        const c = M.pointOf(sk, e.c);
        push({ t: 'circle', c: { x: c.x, y: c.y }, r: e.r });
      }
    }
    if (!elems.length) continue;
    groups.push({ ccw: signArea(elems) >= 0, elems, ids });
  }
  return groups;
}

export function sketchToContour(sk) {
  const groups = contourGroups(sk);
  if (!groups.length) return null;
  const out = [];
  groups.forEach((g, i) => {
    const contour = { ccw: g.ccw, elems: g.elems };
    if (i === 0) out.push(contour);
    else out.push({ t: 'list', contour });
  });
  if (out[0].t === 'list') return { ccw: true, elems: out };
  const head = out[0];
  head.elems.push(...out.slice(1));
  return head;
}

/**
 * ПЛОСКИЙ контур детали (как в БАЗИС: наружный периметр, затем вырезы)
 * + id сущностей-источников каждого ребра.
 *
 * ids[i] — id сущности скетча, из которой получен элемент i. Это УСТОЙЧИВЫЙ
 * идентификатор ребра: кромка следует за своим ребром даже когда сторона
 * растянута (концы сместились) — по геометрии такое ребро уже не «то же».
 *
 * @returns {{ccw:boolean, elems:Array, ids:Array}}
 */
export function sketchToContourFlat(sk) {
  const groups = contourGroups(sk);
  if (!groups.length) return null;
  const elems = [], ids = [];
  for (const g of groups) {
    g.elems.forEach((e, i) => { elems.push(e); ids.push(g.ids[i]); });
  }
  return { ccw: groups[0].ccw, elems, ids };
}

/**
 * Точка с координатами p — совпадение ищется ТОЛЬКО среди scope (свой мир):
 * точки разных контуров не делят узлы, иначе правка выреза тянет контур детали.
 */
function addPointDedup(sk, p, tol, scope) {
  for (const pid of scope || []) {
    const q = M.pointOf(sk, pid);
    if (q && Math.hypot(q.x - p.x, q.y - p.y) <= tol) return q.id;
  }
  return M.addPoint(sk, p.x, p.y);
}

/**
 * Контур → сущности скетча. scope — узлы ЭТОГО контура: точки ищутся и
 * склеиваются только внутри контура, поэтому вырез (вложенный контур) не
 * делит узлы с контуром детали.
 */
function contourToSketch(contour, sk, loop, scope) {
  if (!contour || !contour.elems) return;
  const own = scope || [];
  for (const e of contour.elems) {
    if (e.t === 'line') {
      const a = addPointDedup(sk, e.p1, CHAIN_TOL, own), b = addPointDedup(sk, e.p2, CHAIN_TOL, own);
      own.push(a); own.push(b);
      M.addLine(sk, a, b, { loop });
    } else if (e.t === 'arc') {
      const c = addPointDedup(sk, e.c, CHAIN_TOL, own), p1 = addPointDedup(sk, e.p1, CHAIN_TOL, own), p2 = addPointDedup(sk, e.p2, CHAIN_TOL, own);
      /* ВЕРШИНА ДУГИ (итерация 46): дуга задана ТРЕМЯ точками — начало, вершина,
         конец; центр/радиус/направление — производные. Вершина = середина дуги,
         точка скетча в scope контура: её можно схватить и перетащить — дуга
         пересчитается по трём точкам (при переходе вершины через хорду дуга
         становится противоположной четвертью). На геометрию детали в 3D не
         влияет: вершина — узел, а не элемент контура. */
      const mid = arcMidPoint({ x: e.c.x, y: e.c.y }, e.p1, e.p2, !!e.dir);
      /* Вершина дуги — НЕЗАВИСИМАЯ точка: она не узел контура (общий узел
         при перетаскивании тянул бы за собой соседний элемент контура —
         обещание «концы дуги на месте» перестало бы выполняться).
         Поэтому вершина НЕ ищется среди узлов контура (addPointDedup) и
         НЕ попадает в scope: в contourGroups попадают только СУЩНОСТИ,
         вершина в выгрузку контура не идёт (элементов столько же). */
      const apex = mid ? M.addPoint(sk, mid.x, mid.y) : null;
      own.push(c); own.push(p1); own.push(p2);
      M.addArc(sk, c, p1, p2, e.r, !!e.dir, apex != null ? { loop, apex } : { loop });
    } else if (e.t === 'circle') {
      const c = addPointDedup(sk, e.c, CHAIN_TOL, own);
      own.push(c);
      M.addCircle(sk, c, e.r, { loop });
    } else if (e.t === 'list') {
      contourToSketch(e.contour, sk, loop + 1, []);   // вырез — СВОЙ мир
    }
  }
}

export function contourToSketchModel(contour) {
  const sk = M.createSketch();
  contourToSketch(contour, sk, 0, []);
  return sk;
}

// Скетч панели БЕЗ операций. Операции живут в cuts/holes; если сохранить их ещё и в
// скетче, 2-я сессия 2D-режима добавит их повторно → операции размножаются (2→4, 4→8).
// Точки, общие с контуром, сохраняем; ограничения/размеры на удалённые сущности — вон.
/**
 * Пересчитать кромки после правки контура: длина кромки берётся из нового
 * элемента контура, кромки за пределами контура удаляются.
 * Без этого «обрезал контур кругом — кромка осталась на месте».
 *
 * Кромка ссылается на элемент контура по индексу, а правка контура меняет
 * порядок элементов — поэтому кромка ищет свой элемент заново: по общим концам
 * со старым элементом (обрезали/скруглили — конец остался), иначе по индексу.
 *
 * @param {object} panel панель детали (копия)
 * @param {object} contour новый контур
 * @param {object} [oldContour] контур до правки (для сопоставления кромок)
 * @returns {{changed:number, dropped:number, moved:number}}
 */
export function refreshButts(panel, contour, oldContour) {
  const elems = (contour && contour.elems) || [];
  const old = (oldContour && oldContour.elems) || (panel.contour && panel.contour.elems) || [];
  const lenOf = e => {
    if (e.t === 'line') return Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
    if (e.t === 'arc') {
      const c = e.c, r = Math.hypot(e.p1.x - c.x, e.p1.y - c.y);
      const a1 = Math.atan2(e.p1.y - c.y, e.p1.x - c.x);
      const a2 = Math.atan2(e.p2.y - c.y, e.p2.x - c.x);
      let sw = Math.abs(a2 - a1);
      if (sw > Math.PI) sw = TAU - sw;
      return r * sw;
    }
    return 0;
  };
  const near = (a, b, tol = 0.6) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  /** Расстояние от точки до отрезка. */
  const distToSeg = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) return dist(p, a);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  /** Лежит ли точка на элементе контура (прямая/дуга). */
  const onElem = (p, o, tol = 0.8) => {
    if (!p || !o) return false;
    if (o.t === 'line') return distToSeg(p, o.p1, o.p2) <= tol;
    if (o.t === 'arc') {
      const c = o.c;
      const r = o.r || dist(c, o.p1);
      if (Math.abs(dist(c, p) - r) > tol) return false;
      const a1 = Math.atan2(o.p1.y - c.y, o.p1.x - c.x);
      const a2 = Math.atan2(o.p2.y - c.y, o.p2.x - c.x);
      const ap = Math.atan2(p.y - c.y, p.x - c.x);
      const norm = a => ((a % TAU) + TAU) % TAU;
      let s = norm(a2 - a1), q = norm(ap - a1);
      if (o.dir === false) { s = TAU - s; q = TAU - q; }
      return q <= s + 1e-9;
    }
    return false;
  };
  const sameEnds = (e, o) => (near(e.p1, o.p1) || near(e.p1, o.p2)) && (near(e.p2, o.p1) || near(e.p2, o.p2));
  /**
   * Новый элемент, соответствующий старому: тот же — сначала; иначе укороченный
   * (общий конец + второй конец лежит на старом элементе). Если стороны нет —
   * кромка с этой стороны снята (её обрезали).
   */
  const matchBy = o => {
    if (!o) return -1;
    for (let i = 0; i < elems.length; i++) if (sameEnds(elems[i], o)) return i;
    for (let i = 0; i < elems.length; i++) {
      const e = elems[i];
      const pairs = [['p1', 'p1', 'p2', 'p2'], ['p1', 'p2', 'p2', 'p1'], ['p2', 'p1', 'p1', 'p2'], ['p2', 'p2', 'p1', 'p1']];
      for (const [na, nb, oa, ob] of pairs) {
        if (!near(e[na], o[nb])) continue;
        if (onElem(e[oa], o)) return i;          // укороченный элемент
      }
    }
    return -1;
  };
  const hasOld = old.length > 0;
  let changed = 0, dropped = 0, moved = 0;
  const keep = [];
  const used = new Set();
  for (const b of (panel.butts || [])) {
    const was = Number(b.elem);
    let idx = was;
    if (hasOld) {
      const o = old[was];
      if (o) {
        idx = matchBy(o);
        if (idx < 0) { dropped++; continue; }   // сторону обрезали — кромка снята
        if (idx !== was) { b.elem = idx; moved++; }
      }
    }
    const e = elems[idx];
    if (!e) { dropped++; continue; }
    used.add(idx);
    const L = lenOf(e);
    if (L > 0 && Math.abs((b.len || 0) - L) > 0.5) { b.len = +L.toFixed(2); changed++; }
    keep.push(b);
  }
  panel.butts = keep;
  return { changed, dropped, moved };
}

export function sketchWithoutOps(sk) {
  const isOp = e => e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut' || e.meta.role === 'profile');
  const dropEnts = new Set(), dropPts = new Set();
  for (const e of sk.entities || []) {
    if (!isOp(e)) continue;
    dropEnts.add(e.id);
    for (const id of M.entityPoints(e)) dropPts.add(id);
  }
  const out = { ...sk, points: [], entities: [], constraints: [], dims: [] };
  out.entities = (sk.entities || []).filter(e => !dropEnts.has(e.id)).map(e => ({ ...e }));
  const used = new Set();
  for (const e of out.entities) for (const id of M.entityPoints(e)) used.add(id);
  out.points = (sk.points || []).filter(p => !dropPts.has(p.id) || used.has(p.id)).map(p => ({ ...p }));
  const refDrop = c => (c.refs || []).some(r => {
    const s = String(r);
    const n = +s.slice(1);
    return s[0] === 'e' ? dropEnts.has(n) : s[0] === 'p' ? dropPts.has(n) : false;
  });
  const kept = [];
  (sk.constraints || []).forEach((c, i) => { if (!refDrop(c)) kept.push(i); });
  out.constraints = kept.map(i => ({ ...(sk.constraints || [])[i] }));
  // новый (1-based) индекс каждого старого ограничения — размеры ссылаются
  // на ограничения и по ссылке, и по индексу
  const newIndex = new Map();
  kept.forEach((old, k) => newIndex.set(old, k + 1));
  const oldIndexOf = d => (typeof d.constraint === 'number'
    ? d.constraint - 1
    : (sk.constraints || []).indexOf(d.constraint));
  out.dims = (sk.dims || [])
    .filter(d => {
      if (d.constraint == null) return true;
      const old = oldIndexOf(d);
      return old >= 0 && newIndex.has(old);
    })
    .map(d => {
      const c = { ...d };
      if (c.constraint != null) c.constraint = newIndex.get(oldIndexOf(c)) ?? null;
      return c;
    });
  return out;
}
