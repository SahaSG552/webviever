// Кромки (облицовка) панели — как в БАЗИС (Drawings.pdf §2.3.8–2.3.10).
//
// В выгрузке БАЗИС кромка — элемент <butt>:
//   elem   — индекс элемента контура, к которому примыкает кромка;
//   mat    — материал кромки;  thick — толщина кромки (0.4 / 1 / 2 мм);
//   width  — ширина полосы (19 мм для 1×19);  len — длина кромки;
//   allow  — допуск, clip — подрезка, over — нахлёст.
//
// На чертеже кромка видна как облицованная грань (свой тип линии), а по кромкам
// печатается таблица облицовки.

import { isCcw } from '../contour.js';
import { facesOfPanel, loopTitle } from './contours.js';

/** Длина элемента контура (прямая / дуга). */
export function elemLength(el) {
  if (!el) return 0;
  if (el.t === 'line') return Math.hypot(el.p2.x - el.p1.x, el.p2.y - el.p1.y);
  if (el.t === 'arc') {
    const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
    let a1 = Math.atan2(el.p1.y - el.c.y, el.p1.x - el.c.x);
    let a2 = Math.atan2(el.p2.y - el.c.y, el.p2.x - el.c.x);
    if (isCcw(el)) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    return Math.abs(a2 - a1) * r;
  }
  if (el.t === 'circle') return 2 * Math.PI * (el.r || 0);
  return 0;
}

/** Строки таблицы кромок.
 *
 * Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и ребру этой
 * грани: в БАЗИС это пара (elem — индекс ребра в плоском списке <contour>,
 * cutIndex — номер грани). Поэтому строка таблицы знает свою грань.
 */
export function edgeRows(panel) {
  const butts = (panel && panel.butts) || [];
  const contour = (panel && panel.contour && panel.contour.elems) || [];
  const faces = facesOfPanel(panel);
  const byGlobal = new Map();
  faces.forEach(f => f.idx.forEach((g, local) => byGlobal.set(g, { loop: f.loop, local, face: f })));
  return butts.map((b, i) => {
    const elem = Number(b.elem);
    const el = contour[elem];
    const hit = byGlobal.get(elem);
    return {
      i,
      uid: Number(b.uid) || (i + 1),
      elem,
      mat: b.mat || b.sign || '',
      matArt: b.matArt || '',
      sign: b.sign || '',
      thick: Number(b.thick) || 0,
      width: Number(b.width) || 0,
      len: Number(b.len) || elemLength(el),
      allow: Number(b.allow) || 0,
      clip: b.clip === '1' || b.clip === 1 || b.clip === true,
      over: Number(b.over) || 0,
      kind: el ? el.t : null,
      // грань (контур), к которому относится кромка
      loop: hit ? hit.loop : 0,
      local: hit ? hit.local : -1,
      cutIndex: b.cutIndex != null ? Number(b.cutIndex) : -1,
      face: hit ? loopTitle(hit.loop) : '—'
    };
  });
}

/** Грани детали с их кромками (для панели «Кромки»). */
export function edgeFaces(panel) {
  const faces = facesOfPanel(panel);
  const rows = edgeRows(panel);
  return faces.map(f => ({
    loop: f.loop,
    cutIndex: f.cutIndex,
    title: loopTitle(f.loop),
    elems: (f.elems || []).length,
    idx: (f.idx || []).slice(),
    rows: rows.filter(r => r.loop === f.loop)
  }));
}

/**
 * Геометрия облицованных граней для отрисовки на чертеже.
 * Формат — как у элементов контура ({t, p1, p2, c, r, dir}).
 * @returns {Array<{t:'line'|'arc', p1, p2, c?, r?, dir?}>}
 */
export function edgeGeometry(panel) {
  const contour = (panel && panel.contour && panel.contour.elems) || [];
  const out = [];
  for (const b of (panel && panel.butts) || []) {
    const el = contour[Number(b.elem)];
    if (!el) continue;
    const meta = { mat: b.mat || '', matArt: b.matArt || '', sign: b.sign || '', elem: Number(b.elem) };
    if (el.t === 'line') out.push({ t: 'line', p1: el.p1, p2: el.p2, ...meta });
    else if (el.t === 'arc') out.push({ t: 'arc', c: el.c, p1: el.p1, p2: el.p2, r: el.r, dir: el.dir, ...meta });
  }
  return out;
}

/** Точки элемента контура (для отрисовки кромки). */
export function elemPoints(el, n = 24) {
  if (!el) return [];
  if (el.t === 'line') return [el.p1, el.p2];
  if (el.t === 'arc') {
    const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
    let a1 = Math.atan2(el.p1.y - el.c.y, el.p1.x - el.c.x);
    let a2 = Math.atan2(el.p2.y - el.c.y, el.p2.x - el.c.x);
    if (isCcw(el)) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + (a2 - a1) * (i / n);
      out.push({ x: el.c.x + r * Math.cos(a), y: el.c.y + r * Math.sin(a) });
    }
    return out;
  }
  if (el.t === 'circle') {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push({ x: el.c.x + el.r * Math.cos(a), y: el.c.y + el.r * Math.sin(a) });
    }
    return out;
  }
  return [];
}

/** Итоговая строка таблицы: сумма длин и материалов. */
export function edgeSummary(rows) {
  const len = rows.reduce((s, r) => s + (r.len || 0), 0);
  const mats = [...new Set(rows.map(r => r.mat).filter(Boolean))];
  return { len, mats, count: rows.length };
}
