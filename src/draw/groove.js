// groove.js — ГЕОМЕТРИЯ ПАЗОВ для чертежа листа детали.
//
// ГЕОМЕТРИЯ ПАЗА В БАЗИС (по коду репозитория — src/sketch/grooves.js,
// src/panelops.js → cutMetrics, src/brep-worker.js → cutSolid):
//
//   • prof — СЕЧЕНИЕ паза в собственной СК:
//       X — поперёк паза (смещение от траектории, со знаком);
//       Y — по толщине пласти (0 — LowZ/низ, толщина — HighZ/верх);
//   • traj — траектория (путь паза по пласти) в СК панели.
//
// ПРАВИЛО РАЗМЕЩЕНИЯ (src/brep-worker.js → profileExtrude / loftStations):
//   локальное X профиля → нормаль N = (−D.y, D.x) от направления траектории D
//   (D — единичный вектор p1→p2), начало профиля — в точке траектории;
//   локальное Y профиля → Z панели (0 — низ пласти, толщина — верх).
//
// ⇒ СЛЕД ПАЗА НА ГРАНИ = полоса между смещениями траектории на Xmin и Xmax
//   профиля. Для прямолинейного паза это ПРЯМОУГОЛЬНИК шириной W, отстоящий
//   от края панели на геометрически заданное расстояние.
//
// ПРОВЕРКА НА КОРПУСЕ (8 образцов, 211 пазов — dev/scratch/_groovesurvey.mjs):
//   MEBCOM1221 «Бок»: траектория x=18 (вверх), профиль X −2..2 ⇒ след x 16..20
//     при крае панели x=0 — ровно «паз W=4 с отступом от края 16 мм» (заказчик);
//   MEBCOM1217 «Бок»: траектория x=482 (вверх), профиль X 40..55 ⇒ след
//     x 427..442 — профиль прижат к краю, как в 3D-модели;
//   MEBCOM1169 «Бок П»: траектория x=0 (вниз), профиль X 0..10 ⇒ след x 0..10 —
//     знак N зависит от НАПРАВЛЕНИЯ траектории, а не от её положения.
//
// ОСОБЫЕ СЛУЧАИ:
//   • type=2 («выборка») — профиля-области нет траектории: prof лежит в СК ПАНЕЛИ
//     (абсолютные XY), глубина = |thick| (см. brep-worker → cutSolid);
//   • «фреза из файла» (ptype=10) — prof — профиль ИНСТРУМЕНТА, его Y выходит за
//     толщину пласти; след на грани считается по той же полосе смещений.
//
// Модуль — чистый ESM без node:-API и без DOM.

import { line, poly, rect, text } from './scene.js';
import { chainElems, chainArea } from '../contour.js';
import { pointOf } from '../sketch/model.js';

const ARC_STEP = Math.PI / 90;      // шаг выборки дуги ~2°

/** Разворачивает <list> в плоский список элементов. */
export function flatElems(contour) {
  const out = [];
  const walk = c => {
    for (const e of (c && c.elems) || []) {
      if (e.t === 'list') walk(e.contour);
      else out.push(e);
    }
  };
  walk(contour);
  return out;
}

/** Габарит элементов (по крайним точкам; дуги — по концам). */
export function elemsBox(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = p => {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  };
  for (const e of elems || []) {
    if (e.t === 'circle') { take({ x: e.c.x - e.r, y: e.c.y - e.r }); take({ x: e.c.x + e.r, y: e.c.y + e.r }); continue; }
    take(e.p1); take(e.p2); take(e.c);
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Дуга: радиус и развёрнутые углы (радианы) от p1 к p2 по направлению dir. */
function arcAngles(e) {
  const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
  let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
  if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
  else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
  return { r, a1, a2 };
}

/** Дуга → точки (равномерный шаг по углу). */
function arcPoints(e) {
  const { r, a1, a2 } = arcAngles(e);
  const n = Math.max(1, Math.ceil(Math.abs(a2 - a1) / ARC_STEP));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a1 + (a2 - a1) * i / n;
    out.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
  }
  return out;
}

/** Элементы контура → ломаная (дуги — по точкам, порядок элементов сохраняется). */
export function elemsToPolyline(elems) {
  const pts = [];
  for (const e of elems || []) {
    if (e.t === 'line') {
      pts.push({ x: e.p1.x, y: e.p1.y });
      pts.push({ x: e.p2.x, y: e.p2.y });
    } else if (e.t === 'arc') {
      for (const p of arcPoints(e)) pts.push(p);
    }
  }
  return pts;
}

/**
 * Станции траектории: точки пути с единичным направлением движения.
 * Дуги разбиваются на мелкие сегменты (шаг ~2°), чтобы смещение считалось точно.
 */
export function trajStations(elems) {
  const st = [];
  const push = (p, d) => {
    const len = Math.hypot(d.x, d.y);
    if (len < 1e-9) return;
    const next = { x: d.x / len, y: d.y / len };
    const prev = st[st.length - 1];
    if (prev && Math.hypot(prev.p.x - p.x, prev.p.y - p.y) < 1e-6) {
      // Станция стыка хранит направление ВЫХОДЯЩЕГО сегмента. offsetPath
      // пересечёт смещённую входящую прямую (предыдущая станция) с исходящей.
      prev.d = next;
      return;
    }
    st.push({ p: { x: p.x, y: p.y }, d: next });
  };
  for (const e of elems || []) {
    if (e.t === 'line') {
      const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      const d = { x: dx / len, y: dy / len };
      push(e.p1, d);
      push(e.p2, d);
    } else if (e.t === 'arc') {
      const { r, a1, a2 } = arcAngles(e);
      const n = Math.max(1, Math.ceil(Math.abs(a2 - a1) / ARC_STEP));
      const sgn = a2 >= a1 ? 1 : -1;
      for (let i = 0; i <= n; i++) {
        const a = a1 + (a2 - a1) * i / n;
        const p = { x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) };
        const d = { x: -Math.sin(a) * sgn, y: Math.cos(a) * sgn };
        push(p, d);
      }
    }
  }
  return st;
}

/**
 * Смещение ломаной на dx вдоль нормали N = (−D.y, D.x) каждой станции.
 * Стыки — митерные (пересечение двух смещённых прямых), с ограничением длины.
 */
export function offsetPath(stations, dx) {
  const out = [];
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const n = { x: -s.d.y, y: s.d.x };
    if (i === 0 || i === stations.length - 1) {
      out.push({ x: s.p.x + n.x * dx, y: s.p.y + n.y * dx });
      continue;
    }
    const p = s.p;
    const n0 = { x: -stations[i - 1].d.y, y: stations[i - 1].d.x };
    const n1 = { x: -s.d.y, y: s.d.x };
    let mx = n0.x + n1.x, my = n0.y + n1.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) { out.push({ x: p.x + n1.x * dx, y: p.y + n1.y * dx }); continue; }
    mx /= ml; my /= ml;
    let cosHalf = mx * n0.x + my * n0.y;
    if (Math.abs(cosHalf) < 0.2) cosHalf = cosHalf < 0 ? -0.2 : 0.2;   // без острого митера
    const k = dx / cosHalf;
    out.push({ x: p.x + mx * k, y: p.y + my * k });
  }
  return out;
}

/** Прямая траектория (одна прямая) — для расчёта отступа от края. */
function straightDir(stations) {
  if (!stations || stations.length < 2) return null;
  const a = stations[0].p, b = stations[stations.length - 1].p;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  return { p0: a, dir: { x: dx / len, y: dy / len } };
}

/** Наибольшая по площади цепочка контура (элементы могут лежать не по обходу). */
export function mainChain(elems) {
  const chains = chainElems(elems || []);
  if (!chains.length) return { elems: elems || [], closed: false };
  let best = chains[0];
  for (const ch of chains) if (Math.abs(chainArea(ch.elems)) > Math.abs(chainArea(best.elems))) best = ch;
  const e = best.elems;
  const first = e[0], last = e[e.length - 1];
  const closed = !!(first && last && first.t !== 'circle' && last.t !== 'circle' &&
    Math.hypot(last.p2.x - first.p1.x, last.p2.y - first.p1.y) < 0.25);
  return { elems: e, closed };
}

/**
 * Сводка по пазу: геометрия сечения и траектории + параметры для чертежа.
 * @param {object} cut запись паза (panel.cuts[i])
 * @param {number} thk толщина панели
 */
export function grooveGeom(cut, thk) {
  const t = Math.abs(thk || 16);
  const prof = flatElems(cut && cut.prof);
  const traj = flatElems(cut && cut.traj);
  const pb = elemsBox(prof);
  const tb = elemsBox(traj);
  const pocket = String(cut && cut.type) === '2';
  const kind = pocket ? 'pocket' : (traj.length ? 'sweep' : (prof.length ? 'profile' : 'none'));

  const x0 = pb ? pb.x0 : 0;
  const x1 = pb ? pb.x1 : 0;
  const y0 = pb ? pb.y0 : 0;
  const y1 = pb ? pb.y1 : 0;

  // какие грани пласти срезает паз (по сечению)
  const touchesTop = !pocket && y1 >= t - 0.5;
  const touchesBottom = !pocket && y0 <= 0.5;
  const face = pocket ? null
    : (touchesTop && touchesBottom ? 'both' : touchesTop ? 'top' : touchesBottom ? 'bottom' : 'none');

  // ширина (по X профиля) и глубина (по Y, в пределах толщины пласти)
  let w = pb ? x1 - x0 : 0;
  let depth = 0;
  if (pocket) {
    depth = Math.abs((cut && cut.thick) || (cut && cut.d) || 0);
  } else if (!pb) {
    w = (cut && cut.w) || 0;
    depth = (cut && cut.d) || 0;
  } else {
    depth = face === 'both' ? t
      : touchesTop ? Math.max(0, t - Math.max(y0, 0))
      : touchesBottom ? Math.max(0, Math.min(y1, t))
      : Math.max(0, y1 - y0);
  }
  if (!w && cut && cut.w) w = cut.w;
  if (!depth && cut && cut.d) depth = cut.d;

  // сторона паза: сначала геометрия сечения, затем флаг front (он в БАЗИС «врёт»)
  const front = cut && cut.front;
  const frontSide = front === 1 || front === '1' ? 'top' : (front === 0 || front === '0' ? 'bottom' : null);
  const side = pocket ? (frontSide || 'both')
    : face === 'both' ? 'both'
    : face === 'top' ? 'top'
    : face === 'bottom' ? 'bottom'
    : (frontSide || 'both');

  const stations = kind === 'sweep' ? trajStations(traj) : [];
  const straight = kind === 'sweep' ? straightDir(stations) : null;

  return {
    cut, thk: t, kind, pocket,
    prof, traj, profBox: pb, trajBox: tb,
    x0, x1, y0, y1,
    w, depth,
    face, side, frontSide,
    stations,
    straight,             // {p0, dir} — траектория-прямая (для отступа от края)
    closed: kind === 'sweep' && stations.length > 2 &&
      Math.hypot(stations[0].p.x - stations[stations.length - 1].p.x,
        stations[0].p.y - stations[stations.length - 1].p.y) < 1e-6
  };
}

/**
 * КОНТУР СЛЕДА ПАЗА на грани (в СК панели): полоса между смещениями траектории
 * на Xmin и Xmax профиля. Для «выборки» (type=2) — сам контур области.
 * @returns {Array<Array<{x,y}>>} контуры (замкнутые ломаные)
 */
export function grooveOutline(g) {
  if (!g) return [];
  if (g.kind === 'pocket') {
    // профиль-область лежит в СК панели — порядок элементов берём по цепочке
    const ch = mainChain(g.prof);
    const pts = elemsToPolyline(ch.elems);
    return pts.length > 2 ? [pts] : [];
  }
  if (g.kind !== 'sweep' || !g.stations || g.stations.length < 2) return [];
  const a = offsetPath(g.stations, g.x0);
  const b = offsetPath(g.stations, g.x1);
  if (g.closed) return [a, b];
  // открытая траектория: полоса = сторона A + торцевая крышка + сторона B (обратно)
  const loop = a.concat([b[b.length - 1]], b.slice(0, -1).reverse());
  return [loop];
}

/**
 * ОТСТУП ПАЗА ОТ КРАЯ ПАНЕЛИ — расстояние от ближайшей стороны полосы паза
 * до края, параллельного пазу (по нормали к траектории).
 *
 * Считается ТОЛЬКО для прямолинейной траектории: «край» здесь — сторона
 * детали, параллельная пазу (в примере заказчика паз идёт вдоль левого торца,
 * отступ 16 мм — до него). Края, не параллельные пазу, не учитываются.
 * @returns {number|null} расстояние в мм или null (не вычислить)
 */
export function grooveEdgeOffset(g, contour) {
  if (!g || g.kind !== 'sweep' || !g.straight) return null;
  const D = g.straight.dir;
  const N = { x: -D.y, y: D.x };
  const p0 = g.straight.p0;
  let best = null;
  for (const e of flatElems(contour)) {
    if (e.t !== 'line') continue;
    const ex = e.p2.x - e.p1.x, ey = e.p2.y - e.p1.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-9) continue;
    const ux = ex / len, uy = ey / len;
    // край должен быть параллелен траектории
    if (Math.abs(ux * D.x + uy * D.y) < 0.98) continue;
    // расстояние по нормали от края до каждой стороны полосы
    const s = (e.p1.x - p0.x) * N.x + (e.p1.y - p0.y) * N.y;
    for (const x of [g.x0, g.x1]) {
      const d = Math.abs(s - x);
      if (best == null || d < best) best = d;
    }
  }
  return best;
}

/** Виден ли паз на грани (по геометрии сечения). */
export function grooveVisibleOn(g, face) {
  if (!g || g.kind === 'none') return false;
  if (g.kind === 'pocket') return g.side === 'both' || g.side === face;
  if (g.face === 'both') return true;
  if (g.face === 'top') return face === 'top';
  if (g.face === 'bottom') return face === 'bottom';
  // сечение внутри толщины — решение по флагу front (паз не виден ни с одной грани)
  return g.side === 'both' || g.side === face;
}

/* ------------------------------------------------------------------ *
 * ОТСЕЧЕНИЕ СЛЕДА ПАЗА ГРАНИЦАМИ ДЕТАЛИ
 * ------------------------------------------------------------------ */

/**
 * Контур детали из скетча панели → многоугольник (внешний контур, дуги — по точкам).
 * Нужен, чтобы отсечь след паза границами детали: путь инструмента может
 * выходить за материал (тогда в 3D выемка обрезается краем детали).
 */
export function panelPolygon(sk) {
  if (!sk || !sk.entities) return null;
  const pts = [];
  for (const e of sk.entities) {
    const m = e.meta || {};
    if (m.loop !== 0) continue;            // только внешний контур детали
    if (e.type === 'line') {
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (a && b) { pts.push({ x: a.x, y: a.y }); pts.push({ x: b.x, y: b.y }); }
    } else if (e.type === 'arc') {
      const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!c || !a || !b) continue;
      for (const p of arcPoints({ c, p1: a, p2: b, r: e.r, dir: e.dir })) pts.push(p);
    }
  }
  return pts.length >= 3 ? pts : null;
}

/** Точка внутри многоугольника (лучевой метод). */
export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y)) {
      const t = (p.y - a.y) / ((b.y - a.y) || 1e-12);
      if (p.x < a.x + t * (b.x - a.x)) inside = !inside;
    }
  }
  return inside;
}

/** Отрезок → части, лежащие внутри многоугольника. */
function clipSegment(p0, p1, poly) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return [];
  const ts = [0, 1];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;          // параллельны
    const t = ((a.x - p0.x) * ey - (a.y - p0.y) * ex) / den;
    const u = ((a.x - p0.x) * dy - (a.y - p0.y) * dx) / den;
    if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < ts.length - 1; i++) {
    const ta = ts[i], tb = ts[i + 1];
    if (tb - ta < 1e-9) continue;
    const tm = (ta + tb) / 2;
    const mid = { x: p0.x + dx * tm, y: p0.y + dy * tm };
    if (!pointInPolygon(mid, poly)) continue;
    out.push({
      a: { x: p0.x + dx * ta, y: p0.y + dy * ta },
      b: { x: p0.x + dx * tb, y: p0.y + dy * tb }
    });
  }
  return out;
}

/**
 * Контур следа паза, отсечённый границами детали.
 * @returns {Array<Array<{x,y}>>} ломаные (куски контура внутри детали)
 */
export function clipLoopToPolygon(loop, poly) {
  if (!loop || loop.length < 2) return [];
  if (!poly || poly.length < 3) return [loop];
  const out = [];
  let cur = null;
  for (let i = 0; i < loop.length; i++) {
    const p0 = loop[i], p1 = loop[(i + 1) % loop.length];
    const segs = clipSegment(p0, p1, poly);
    if (!segs.length) { cur = null; continue; }
    for (const s of segs) {
      const last = cur && cur[cur.length - 1];
      if (last && Math.hypot(last.x - s.a.x, last.y - s.a.y) < 1e-6) cur.push(s.b);
      else { cur = [s.a, s.b]; out.push(cur); }
    }
  }
  return out;
}

/** Подпись стороны паза: «лиц.» / «обр.» / «обе». */
export function grooveSideText(g) {
  if (!g) return '';
  if (g.side === 'top') return 'лиц.';
  if (g.side === 'bottom') return 'обр.';
  return 'обе';
}

/* ------------------------------------------------------------------ *
 * МИНИ-ВИД СЕЧЕНИЯ ПАЗА (рядом с таблицей пазов)
 * ------------------------------------------------------------------ */

export const SECTION_VIEW = { w: 15, h: 13, pad: 1.1, dim: 3.2, label: 1.9, head: 2.7 };

/**
 * Схематичное сечение паза: контур профиля в пластине + размеры W и D + сторона.
 * @param {Array} scene сцена листа
 * @param {object} g сводка grooveGeom
 * @param {number} x левый верхний угол мини-вида (мм листа)
 * @param {number} y верхний край мини-вида (мм листа)
 * @param {object} format формат листа
 * @param {number} n номер паза (для подписи)
 */
export function drawGrooveSection(scene, g, x, y, format, n) {
  if (!g || g.kind === 'none') return 0;
  const S = SECTION_VIEW;
  const w = S.w, h = S.h;
  const size = S.label;
  const lw = format.line.thin;

  // рамка мини-вида
  scene.push(rect(x, y, w, h, { lw: lw, s: '#999' }));

  // рабочая область: сверху — шапка (№ и сторона), снизу — размер W, справа — размер D
  const ix = x + S.pad, iy = y + S.head;
  const iw = w - S.pad - S.dim, ih = h - S.head - S.dim;

  let pts;            // контур сечения в локальных координатах мини-вида
  let vx0, vx1;       // диапазон X для отображения
  let span;           // вертикальный диапазон рисунка (локальный Y)
  let depthRange;     // диапазон размера D (глубина в материале)
  let closed = true;

  if (g.kind === 'pocket') {
    // «выборка»: область в СК панели — показываем её габарит, глубину — подписью
    const b = g.profBox;
    if (!b || b.w <= 0 || b.h <= 0) return 0;
    vx0 = 0; vx1 = b.w;
    pts = [{ x: 0, y: 0 }, { x: b.w, y: 0 }, { x: b.w, y: b.h }, { x: 0, y: b.h }];
    span = { y0: 0, y1: b.h };
    depthRange = null;
  } else {
    const ch = mainChain(g.prof);
    if (!ch.elems.length) return 0;
    pts = elemsToPolyline(ch.elems);
    if (pts.length < 2) return 0;
    closed = ch.closed;
    vx0 = g.profBox ? g.profBox.x0 : 0;
    vx1 = g.profBox ? g.profBox.x1 : 0;
    // диапазон рисунка: от грани входа до дальней кромки сечения
    const inTop = g.face === 'top' || g.face === 'both';
    const inBottom = g.face === 'bottom' || g.face === 'both';
    const y0 = inBottom ? 0 : g.y0;
    const y1 = inTop ? g.thk : g.y1;
    span = { y0: Math.min(y0, y1), y1: Math.max(y0, y1) };
    if (span.y1 - span.y0 < 0.5) span.y1 = span.y0 + 0.5;
    depthRange = { y0: Math.max(g.y0, 0), y1: Math.min(g.y1, g.thk) };
    if (depthRange.y1 - depthRange.y0 < 0.5) depthRange = { y0: span.y0, y1: span.y1 };
  }
  if (!pts.length) return 0;

  // масштаб мини-вида
  const bw = Math.max(0.5, vx1 - vx0);
  const s = Math.min(iw / bw, ih / Math.max(0.5, span.y1 - span.y0));
  const cx = (vx0 + vx1) / 2;
  const X = p => ix + iw / 2 + (p.x - cx) * s;
  const Y = p => iy + ih - (p.y - span.y0) * s;

  // «материал» пластины — полоса в рабочей области
  const yTop = Y({ y: span.y1 }), yBot = Y({ y: span.y0 });
  scene.push(rect(ix, yTop, iw, Math.max(0.2, yBot - yTop), { lw: lw * 0.6, s: '#bbb', fill: '#f2f2f2' }));
  // грани пластины (вход и выход)
  if (g.kind !== 'pocket') {
    if (g.face === 'bottom' || g.face === 'both') {
      scene.push(line(ix, Y({ y: 0 }), ix + iw, Y({ y: 0 }), { w: lw, s: '#666' }));
    }
    if (g.face === 'top' || g.face === 'both') {
      scene.push(line(ix, Y({ y: g.thk }), ix + iw, Y({ y: g.thk }), { w: lw, s: '#666' }));
    }
  }
  // контур сечения (выемка)
  scene.push(poly(pts.map(p => ({ x: X(p), y: Y(p) })), {
    close: closed, w: lw * 1.4, s: '#111', fill: closed ? '#fff' : null
  }));

  // размер W (поперёк паза) — под сечением
  const dimY = y + h - S.dim + 0.9;
  const wx0 = X({ x: vx0 }), wx1 = X({ x: vx1 });
  arrowLine(scene, wx0, dimY, wx1, dimY, lw);
  scene.push(text((wx0 + wx1) / 2, dimY + size * 0.75, 'W', { size, anchor: 'middle', color: '#333' }));

  // размер D (глубина) — справа от сечения.
  // Подпись повёрнута на −90°: при этом знак «уходит» влево от точки anchor,
  // поэтому anchor сдвинут вправо, чтобы буква не лежала на размерной линии.
  const dimX = x + w - S.dim + 0.9;
  if (depthRange) {
    const dy0 = Y({ y: depthRange.y0 }), dy1 = Y({ y: depthRange.y1 });
    arrowLine(scene, dimX, dy1, dimX, dy0, lw);
    scene.push(text(dimX + 1.6, (dy0 + dy1) / 2, 'D', { size, anchor: 'middle', color: '#333', rot: -90 }));
  } else {
    // «выборка»: глубина — подписью (размер по толщине не рисовать)
    scene.push(text(dimX + 1.6, iy + ih / 2, 'D', { size, anchor: 'middle', color: '#333', rot: -90 }));
  }

  // шапка мини-вида: номер паза и сторона
  if (n != null) {
    scene.push(text(x + S.pad, y + S.head - 0.6, String(n), { size, color: '#777' }));
  }
  scene.push(text(x + w - S.pad, y + S.head - 0.6, grooveSideText(g), {
    size, anchor: 'end', color: '#777'
  }));
  return h;
}

/** Размерная линия со стрелками. */
function arrowLine(scene, x1, y1, x2, y2, lw) {
  scene.push(line(x1, y1, x2, y2, { w: lw, s: '#333' }));
  for (const [fx, fy, tx, ty] of [[x1, y1, x2, y2], [x2, y2, x1, y1]]) {
    const dx = tx - fx, dy = ty - fy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const A = 0.9;
    scene.push(line(tx, ty, tx - ux * A - uy * A * 0.3, ty - uy * A + ux * A * 0.3, { w: lw, s: '#333' }));
    scene.push(line(tx, ty, tx - ux * A + uy * A * 0.3, ty - uy * A - ux * A * 0.3, { w: lw, s: '#333' }));
  }
}
