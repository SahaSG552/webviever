// sweep.js — протяжка сечения по траектории («Тело по траектории», класс 2001).
//
// ГЕОМЕТРИЯ (выведено по эталонным model.xml — LMRF191D1 «Уплотнитель»
// uid=3629 и MEBCOM1246 «Тело по траектории» uid=2054):
//
//   * тело = ПРОФИЛЬ (сечение), протянутый по ТРАЕКТОРИИ;
//   * в .b3d это ДВА blob'а записи: первый — траектория, второй — профиль
//     (различаются по габариту: траектория крупнее — см. roles.js → trajBodyOf);
//   * сечение лежит в плоскости, ПЕРПЕНДИКУЛЯРНОЙ плоскости траектории:
//       профиль.x → «левая» нормаль траектории (касательная, повёрнутая на +90°),
//       профиль.y → высота вдоль нормали к плоскости траектории (z);
//   * сверка габаритов с эталоном: «Уплотнитель» (замкнутый контур 419×409,
//     профиль 4.5×6.1) ⇒ gmin/gmax эталона = габарит траектории по x/y и
//     профиль по z — совпадает до 1e-3 мм.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { arcSweepRad } from '../contour.js';

const ARC_STEP = 2;      // мм на сегмент дуги
const ARC_MIN = 3;       // минимум сегментов на дугу
const EPS = 1e-6;
const SEG_MIN = 1e-4;    // короче — отрезок считаем вырожденным (пропускаем)

/**
 * Элементы контура → ломаная (точки в порядке обхода).
 * closed — замкнуть цепочку (для сечения профиля).
 */
export function sampleChain(elems, { closed = false, step = ARC_STEP } = {}) {
  const pts = [];
  const push = (p) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > EPS) pts.push({ x: p.x, y: p.y });
  };
  for (const e of elems || []) {
    if (e.t === 'line') {
      push(e.p1);
      push(e.p2);
    } else if (e.t === 'arc') {
      const { a1, a2, r } = arcSweepRad(e);
      const n = Math.max(ARC_MIN, Math.ceil(Math.abs(a2 - a1) * r / step));
      const cx = e.c.x;
      const cy = e.c.y;
      for (let i = 0; i <= n; i++) {
        const a = a1 + ((a2 - a1) * i) / n;
        // концы дуги берём ИЗ ХРАНИЛИЩА: они округлены до 0.001 мм, иначе
        // стык «прямая→дуга» даёт вырожденный сегмент (длина ~0.001) —
        // митра на нём раздувает нормаль в 1.3 раза и тело «вылезает» наружу.
        if (i === 0) { push(e.p1); continue; }
        if (i === n) { push(e.p2); continue; }
        push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    }
  }
  if (closed && pts.length > 1) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) > EPS) pts.push({ x: a.x, y: a.y });
  }
  return pts;
}

/**
 * Нормали траектории в узлах — с митровым швом на углах.
 *
 * side  — 'left' (касательная, повёрнутая на +90°) или 'right' (на −90°).
 * mitre — митровое расширение 1/cos(полуугла) на изломах (иначе профиль
 *         «схлопывается» на углах).
 * closed — траектория замкнута: касательные считаются по кругу (в т.ч. на
 *         стыке последнего и первого сегментов).
 *
 * ВАЖНО (замерено по эталонным model.xml): на КОНЦАХ незамкнутой траектории
 * касательная = направление единственного примыкающего отрезка. Раньше там
 * подставлялась произвольная (1;0), из-за чего профиль «уезжал» наружу:
 * у LMRF191D1 ymin получался −9.2 вместо −4.7 (эталон).
 */
export function pathNormals(path, { side = 'left', mitre = true, closed = false } = {}) {
  const s = side === 'right' ? -1 : 1;
  const n = path.length;
  if (n < 2) return [];
  // касательные отрезков (вырожденные — пропускаем: на них митра «взрывается»)
  const seg = [];
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = path[i];
    const b = path[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy);
    seg.push(L > SEG_MIN ? { x: dx / L, y: dy / L } : null);
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? seg[(i - 1 + seg.length) % seg.length] : (i > 0 ? seg[i - 1] : null);
    const next = closed ? seg[i % seg.length] : (i < seg.length ? seg[i] : null);
    const t0 = prev || next;            // в начале — только следующий отрезок
    const t1 = next || prev;            // в конце — только предыдущий
    if (!t0) { out.push({ x: 1, y: 0 }); continue; }
    // нормаль сегмента: касательная, повёрнутая на ±90°
    const n1 = { x: -s * t0.y, y: s * t0.x };
    const n2 = { x: -s * t1.y, y: s * t1.x };
    let mx = n1.x + n2.x;
    let my = n1.y + n2.y;
    const L = Math.hypot(mx, my);
    if (L < EPS) { mx = n2.x; my = n2.y; } else { mx /= L; my /= L; }
    // митровое расширение: 1/cos(полуугла) — иначе на углах профиль сужается
    const cos = mx * n1.x + my * n1.y;
    const scale = mitre && Math.abs(cos) > 0.2 ? 1 / cos : 1;
    out.push({ x: mx * scale, y: my * scale });
  }
  return out;
}

/**
 * Протяжка сечения по траектории.
 *
 * profPts — точки сечения (замкнутая ломаная в 2D: x — смещение по нормали
 *           траектории, y — высота);
 * pathPts — точки траектории (2D).
 *
 * Возвращает { sections, closedPath }: sections — массив сечений (кольцевых
 * ломаных в 3D), closedPath — траектория замкнута (тогда последнее сечение
 * соединяется с первым).
 */
export function sweep(profPts, pathPts, { closedPath = false, normalSide = 'left', mitre = true } = {}) {
  if (!profPts || profPts.length < 2) return null;
  if (!pathPts || pathPts.length < 2) return null;
  // замкнутая траектория: последняя точка совпадает с первой → убираем дубль
  const a = pathPts[0];
  const b = pathPts[pathPts.length - 1];
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-4) {
    pathPts = pathPts.slice(0, pathPts.length - 1);
    closedPath = true;
  }
  if (pathPts.length < 2) return null;
  const normals = pathNormals(pathPts, { side: normalSide, mitre, closed: closedPath });
  const sections = [];
  for (let i = 0; i < pathPts.length; i++) {
    const p = pathPts[i];
    const nrm = normals[i];
    const sec = new Array(profPts.length);
    for (let k = 0; k < profPts.length; k++) {
      const q = profPts[k];
      sec[k] = { x: p.x + nrm.x * q.x, y: p.y + nrm.y * q.x, z: q.y };
    }
    sections.push(sec);
  }
  return { sections, closedPath };
}

/** Габарит протянутого тела (для сверки с gmin/gmax эталона). */
export function sweepExtent(sw) {
  if (!sw) return null;
  const gmin = { x: Infinity, y: Infinity, z: Infinity };
  const gmax = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const sec of sw.sections) {
    for (const p of sec) {
      if (p.x < gmin.x) gmin.x = p.x;
      if (p.y < gmin.y) gmin.y = p.y;
      if (p.z < gmin.z) gmin.z = p.z;
      if (p.x > gmax.x) gmax.x = p.x;
      if (p.y > gmax.y) gmax.y = p.y;
      if (p.z > gmax.z) gmax.z = p.z;
    }
  }
  return { gmin, gmax };
}
