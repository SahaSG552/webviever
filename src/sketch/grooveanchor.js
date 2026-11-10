// grooveanchor.js — «паз следует за гранью» (БАЗИС: паз задан относительно грани).
//
// Где это в БАЗИС. В model.xml паз хранится двумя независимыми построениями
// (БАЗИС «Чертежи» §2.3.6–§2.3.7):
//   • <prof> — сечение паза в ЛОКАЛЬНОЙ системе (X — поперёк паза, Y — по
//     толщине пласти). Система связана с траекторией, а не с панелью;
//   • <traj> — путь паза на пласти, в координатах панели.
// В реальном файле (MEBCOM1245.model.xml) траектория паза «Четверть 4х10»
// СОВПАДАЕТ с ребром контура детали: панель 577 — ребро `0;2608→0;2` и
// траектория паза `0;2608→0;2`. Значит паз задан ОТНОСИТЕЛЬНО ГРАНИ, а сечение
// привязано к траектории. Отсюда правило: правка грани тянет за собой паз.
//
// Что реализовано здесь (наше расширение: в БАЗИС 2D параметрики нет —
// спека: «БАЗИС 2D непараметричен», §спека 2.4):
//   1. ЯКОРЬ: для каждого сегмента траектории ищем ребро контура, на котором
//      он лежит (допуск ANCHOR_TOL). Запоминаем параметр вдоль ребра.
//   2. ПЕРЕПРИВЯЗКА: ребро сдвинули / повернули / растянули → сегмент
//      траектории едет вместе с ним (подобие старого ребра → новое).
//   3. ИСТОЧНИК РЕБРА: привязка по id сущности скетча — как у кромок
//      (edgeband.js → remapButtsBySource); если id нет — по геометрии
//      (ребро сохранено / укорочено).
//   4. ПРАВИЛО ПРИОРИТЕТА: траекторию, которую правили руками, не трогаем —
//      правка пользователя главнее привязки.

const ANCHOR_TOL = 0.8;   // мм: «траектория лежит на ребре»
const GEOM_TOL = 0.05;    // мм: «сегмент траектории не двигали»

const near = (a, b, tol) => !!a && !!b
  && Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

/* ------------------------------------------------------------------ */
/* Геометрия ребра                                                      */
/* ------------------------------------------------------------------ */

/**
 * Параметры ребра: прямая — начало/направление/длина, дуга — центр/радиус/дуга.
 * @returns {object|null}
 */
function edgeGeom(e) {
  if (!e) return null;
  if (e.t === 'line') {
    const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
    const L = Math.hypot(dx, dy);
    if (!(L > 1e-9)) return null;
    return { kind: 'line', L, ux: dx / L, uy: dy / L, x0: e.p1.x, y0: e.p1.y, a: e.p1, b: e.p2 };
  }
  if (e.t === 'arc') {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    if (!(r > 1e-9)) return null;
    const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
    let sweep = a2 - a1;
    if (ccw) { while (sweep <= 0) sweep += Math.PI * 2; }
    else { while (sweep >= 0) sweep -= Math.PI * 2; }
    return { kind: 'arc', L: Math.abs(sweep) * r, r, cx: e.c.x, cy: e.c.y, a1, sweep, ccw };
  }
  return null;
}

/** Проекция точки на прямую ребра: параметр t (0..1 вдоль p1→p2) и расстояние. */
function projLine(g, p) {
  const dx = p.x - g.x0, dy = p.y - g.y0;
  const t = (dx * g.ux + dy * g.uy) / g.L;
  const d = dx * g.uy - dy * g.ux;   // знак = сторона от ребра
  return { t, d: Math.abs(d), s: d };
}

/* ------------------------------------------------------------------ */
/* Якорь: сегмент траектории → ребро контура                            */
/* ------------------------------------------------------------------ */

/**
 * Найти ребро контура, на котором лежит сегмент траектории.
 * @param {object} seg сегмент траектории (прямая)
 * @param {Array} elems ребра контура
 * @param {number} tol допуск «лежит на ребре», мм
 * @returns {object|null} {ei, ta, tb, off}
 */
function anchorSeg(seg, elems, tol) {
  if (!seg || seg.t !== 'line' || !seg.p1 || !seg.p2) return null;
  let best = null;
  for (let i = 0; i < elems.length; i++) {
    const e = elems[i];
    if (!e || e.t !== 'line') continue;
    const g = edgeGeom(e);
    if (!g) continue;
    const a = projLine(g, seg.p1), b = projLine(g, seg.p2);
    if (a.d > tol || b.d > tol) continue;              // не на ребре
    const t0 = Math.min(a.t, b.t), t1 = Math.max(a.t, b.t);
    if (t0 < -0.02 || t1 > 1.02) continue;              // мимо ребра
    // предпочитаем ребро, на котором лежит больше траектории
    const score = (a.d + b.d) - (t1 - t0) * 10;
    if (!best || score < best.score) {
      best = { score, ei: i, ta: a.t, tb: b.t, off: (a.s + b.s) / 2 };
    }
  }
  if (!best) return null;
  return { ei: best.ei, ta: best.ta, tb: best.tb, off: best.off };
}

/**
 * Якоря всех пазов панели: для каждого сегмента траектории — ребро контура.
 * @param {Array} cuts паузы панели (записи <cut>)
 * @param {object} contour контур панели {elems}
 * @param {Array} ids id сущностей скетча для рёбер контура (по индексу)
 * @param {object} [opts] {tol}
 * @returns {Map<number, Array>} индекс паза → массив якорей сегментов
 */
export function anchorCuts(cuts, contour, ids, opts = {}) {
  const tol = opts.tol != null ? opts.tol : ANCHOR_TOL;
  const elems = (contour && contour.elems) || [];
  const map = new Map();
  (cuts || []).forEach((cut, i) => {
    const traj = cut && cut.traj;
    const segs = (traj && traj.elems) || [];
    if (!segs.length) return;
    const anchors = segs.map(seg => {
      const a = anchorSeg(seg, elems, tol);
      if (!a) return null;
      a.eid = (ids && ids[a.ei] != null) ? ids[a.ei] : null;
      a.e0 = cloneElem(elems[a.ei]);
      return a;
    });
    if (anchors.some(Boolean)) map.set(i, anchors);
  });
  return map;
}

function cloneElem(e) {
  if (!e) return null;
  const c = v => (v ? { x: v.x, y: v.y } : null);
  return { t: e.t, p1: c(e.p1), p2: c(e.p2), c: c(e.c), r: e.r, dir: e.dir };
}

/* ------------------------------------------------------------------ */
/* Перепривязка: старое ребро → новое                                   */
/* ------------------------------------------------------------------ */

/**
 * Подобие старого ребра → новое (поворот + масштаб + сдвиг).
 * @returns {function|null} преобразование точки
 */
export function edgeTransform(e0, e1) {
  const g0 = edgeGeom(e0), g1 = edgeGeom(e1);
  if (!g0 || !g1) return null;
  if (g0.kind === 'line' && g1.kind === 'line') {
    const th = Math.atan2(g1.uy, g1.ux) - Math.atan2(g0.uy, g0.ux);
    const s = g1.L / g0.L;
    const cos = Math.cos(th), sin = Math.sin(th);
    return p => {
      const dx = p.x - g0.x0, dy = p.y - g0.y0;
      return { x: g1.x0 + s * (dx * cos - dy * sin), y: g1.y0 + s * (dx * sin + dy * cos) };
    };
  }
  if (g0.kind === 'arc' && g1.kind === 'arc') {
    const s = g1.r / g0.r;
    const rot = g1.a1 - g0.a1;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    return p => {
      const dx = (p.x - g0.cx) * s, dy = (p.y - g0.cy) * s;
      return { x: g1.cx + dx * cos - dy * sin, y: g1.cy + dx * sin + dy * cos };
    };
  }
  return null;
}

/** Нормаль ребра (единичная, слева от направления p1→p2). */
function edgeNormal(e) {
  const g = edgeGeom(e);
  if (!g || g.kind !== 'line') return null;
  return { x: -g.uy, y: g.ux };
}

/**
 * Перенести сегмент траектории на новое ребро.
 * @param {object} seg сегмент траектории
 * @param {object} a якорь {e0, ta, tb, off}
 * @param {object} e1 новое ребро
 */
function mapSeg(seg, a, e1) {
  const T = edgeTransform(a.e0, e1);
  if (!T) return null;
  const p1 = T(seg.p1), p2 = T(seg.p2);
  const n = edgeNormal(e1);
  if (n && a.off) { p1.x += n.x * a.off; p1.y += n.y * a.off; p2.x += n.x * a.off; p2.y += n.y * a.off; }
  if (seg.t === 'line') return { t: 'line', p1, p2 };
  if (seg.t === 'arc') {
    const c = T(seg.c);
    const r0 = seg.r || Math.hypot(seg.p1.x - seg.c.x, seg.p1.y - seg.c.y);
    const r1 = Math.hypot(p1.x - c.x, p1.y - c.y);
    return { t: 'arc', c, p1, p2, r: r1 > 0 ? r1 : r0, dir: !!seg.dir };
  }
  return null;
}

/** Совпадают ли два сегмента (сегмент не двигали). */
function sameSeg(a, b, tol = GEOM_TOL) {
  if (!a || !b || a.t !== b.t) return false;
  if (a.t === 'line') return near(a.p1, b.p1, tol) && near(a.p2, b.p2, tol);
  if (a.t === 'arc') {
    return near(a.c, b.c, tol) && near(a.p1, b.p1, tol) && near(a.p2, b.p2, tol)
      && Math.abs((a.r || 0) - (b.r || 0)) <= tol;
  }
  return false;
}

/** Найти новое ребро: по источнику (id), иначе по геометрии. */
function findNewEdge(a, newContour, newIds) {
  const elems = (newContour && newContour.elems) || [];
  if (a.eid != null && newIds) {
    const i = newIds.indexOf(a.eid);
    if (i >= 0 && elems[i]) return { i, e: elems[i], by: 'src' };
  }
  // геометрия: ребро сохранено (те же концы) или укорочено (лежит на старом)
  let best = null;
  for (let i = 0; i < elems.length; i++) {
    const e = elems[i];
    if (!e) continue;
    const same = sameSeg(a.e0, e, 0.6);
    const part = e.t === 'line' && a.e0.t === 'line' && onLine(e, a.e0);
    if (!same && !part) continue;
    const score = same ? 0 : 1;
    if (!best || score < best.score) best = { i, e, by: same ? 'same' : 'part', score };
  }
  return best;
}

/** Лежит ли ребро e на старом ребре old (как часть). */
function onLine(e, old) {
  const g = edgeGeom(e), go = edgeGeom(old);
  if (!g || !go) return false;
  const a = projLine(go, e.p1), b = projLine(go, e.p2);
  if (a.d > 0.6 || b.d > 0.6) return false;
  return a.t >= -0.02 && a.t <= 1.02 && b.t >= -0.02 && b.t <= 1.02;
}

/* ------------------------------------------------------------------ */
/* Перепривязка пазов при правке контура                               */
/* ------------------------------------------------------------------ */

/**
 * Перепривязать пазы к новому контуру: паз, траекторию которого не правили
 * руками, едет за своим ребром.
 *
 * @param {object} panel панель детали (её cuts перезаписываются)
 * @param {Map<number,Array>} anchors якоря (anchorCuts)
 * @param {object} newContour новый контур {elems}
 * @param {Array} newIds id сущностей скетча для рёбер нового контура
 * @param {Array} oldCuts исходные пазы (для проверки «траекторию не правили»)
 * @returns {{moved:number, kept:number, lost:number, notes:Array}}
 */
export function remapGrooves(panel, anchors, newContour, newIds, oldCuts) {
  const res = { moved: 0, kept: 0, lost: 0, notes: [] };
  const cuts = (panel && panel.cuts) || [];
  if (!anchors || !anchors.size) return res;

  for (const [i, anchorsOfCut] of anchors) {
    const cut = cuts[i];
    if (!cut || !cut.traj || !cut.traj.elems || !cut.traj.elems.length) continue;
    const old = (oldCuts && oldCuts[i]) || null;
    const oldSegs = (old && old.traj && old.traj.elems) || [];
    const segs = cut.traj.elems;

    const out = [];
    let moved = 0, kept = 0, lost = 0;
    for (const seg of segs) {
      // ищем старый сегмент, совпадающий с текущим (значит, его не двигали)
      let a = null, oi = -1;
      for (let s = 0; s < oldSegs.length; s++) {
        if (sameSeg(oldSegs[s], seg)) { a = anchorsOfCut[s] || null; oi = s; break; }
      }
      if (!a) { out.push(seg); kept++; continue; }      // правили руками — не трогаем
      const found = findNewEdge(a, newContour, newIds);
      if (!found) { out.push(seg); lost++; continue; }   // ребро исчезло — паз остаётся
      const m = mapSeg(seg, a, found.e);
      if (!m) { out.push(seg); kept++; continue; }
      out.push(m); moved++;
    }
    if (!moved) {
      if (lost) res.notes.push('паз ' + (i + 1) + ': ребро удалено — паз остался на месте');
      continue;
    }
    cut.traj = { ...cut.traj, elems: out };
    res.moved++;
    if (lost) res.notes.push('паз ' + (i + 1) + ': часть траектории отвязалась (ребро удалено)');
  }
  res.kept = res.kept;
  return res;
}

export { ANCHOR_TOL, GEOM_TOL, sameSeg };
