// panelops.js — правки панели: метрики пазов, масштабирование prof, хелперы для inline-редактирования.
// Геометрия паза живёт в prof (сечение: X=поперёк, Y=толщина 0..thk); w/d в XML — декларативные.
// Правка w/d = перестроение prof как прямоугольника с сохранением привязки к грани.
import { contourArea } from '../geom/contour.js';
import { profileIsCutter } from '../opgeom.js';

export function cutMetrics(cut, thk) {
  const pr = cut && cut.prof && cut.prof.elems;
  if (!pr || !pr.length) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of pr) {
    if (e.t === 'circle') { const c = e.c, r = e.r || 0; x0 = Math.min(x0, c.x - r); x1 = Math.max(x1, c.x + r); y0 = Math.min(y0, c.y - r); y1 = Math.max(y1, c.y + r); continue; }
    for (const q of [e.p1, e.p2, e.c]) { if (!q) continue; if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
  }
  if (!(x1 > x0) || !(y1 > y0)) return null;
  const t = Math.abs(thk || 16);
  let face;
  if (profileIsCutter({ x0, x1, y0, y1 }, t)) face = 'mill';
  else if (y0 < 0.5) face = 'low';
  else if (y1 > t - 0.5) face = 'high';
  else face = 'mid';
  return { x0, x1, y0, y1, w: x1 - x0, d: y1 - y0, face, thk: t };
}

function rectContour(x0, y0, x1, y1, ccw = true) {
  const el = ccw
    ? [
      { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
      { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
      { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
      { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } }
    ]
    : [
      { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x1, y: y1 } },
      { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x1, y: y0 } },
      { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x0, y: y0 } },
      { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x0, y: y1 } }
    ];
  return { ccw, elems: el };
}

// знак ориентации контура: >0 — против часовой. 0 — если контур не замкнут из прямых.
export function contourSign(c) {
  const el = (c && c.elems) || [];
  if (!el.length) return 0;
  for (const e of el) if (e.t !== 'line') return 0;
  const a = el[0].p1, b = el[el.length - 1].p2;
  if (Math.abs(a.x - b.x) > 1e-6 || Math.abs(a.y - b.y) > 1e-6) return 0; // не замкнут
  return contourArea(el);
}

// профиль — простой замкнутый прямоугольник из 4 прямых? только такой перестраиваем в rect
function isRectProf(c) {
  const el = (c && c.elems) || [];
  if (el.length !== 4) return false;
  for (const e of el) if (e.t !== 'line') return false;
  const pts = [];
  for (const e of el) { pts.push(e.p1, e.p2); }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (Math.abs(x1 - x0) < 1e-6 || Math.abs(y1 - y0) < 1e-6) return false;
  const corner = (x, y) => pts.some(p => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);
  return corner(x0, y0) && corner(x1, y0) && corner(x1, y1) && corner(x0, y1);
}

// новый размер паза: prof → прямоугольник w×d с прежней привязкой грани; X якорится по xmin.
// mill-профиль (фрезерный, вне толщины) — масштаб Y от ближайшей грани, верх/низ сохраняем.
export function resizeCut(cut, thk, w, d) {
  const m = cutMetrics(cut, thk);
  if (!m) return false;
  if (!(w > 0) || !(d > 0)) return false;
  // ponytail: негеометрический профиль (арки фрезы) не перестраиваем — только обновляем w/d
  if (!isRectProf(cut.prof)) { cut.w = w; cut.d = d; return true; }
  let y0, y1;
  if (m.face === 'low') { y0 = 0; y1 = d; }
  else if (m.face === 'high') { y0 = m.thk - d; y1 = m.thk; }
  else if (m.face === 'mid') { const c = (m.y0 + m.y1) / 2; y0 = c - d / 2; y1 = c + d / 2; }
  else {
    // mill: якорим ту сторону, что была вне толщины
    if (m.y1 > m.thk + 0.5) { y1 = m.y0 + d; y0 = m.y0; }   // сверху — держим низ (кончик фрезы)
    else { y0 = m.y1 - d; y1 = m.y1; }                       // снизу — держим верх
  }
  // ориентацию нового прямоугольника берём из знака ИСХОДНОГО prof, а не из флага:
  // так геометрия не зеркалится, а флаг ccw пересчитывается под новую геометрию.
  const s = contourSign(cut.prof);
  const ccw = s ? s > 0 : (cut.prof && cut.prof.ccw !== undefined ? cut.prof.ccw : true);
  cut.prof = rectContour(m.x0, y0, m.x0 + w, y1, ccw);
  cut.w = w; cut.d = d;
  return true;
}

// метрика отверстия для строки свойств
export function holeMetrics(h, thk) {
  const along = (h.dz || 0) !== 0;
  const t = Math.abs(thk || 16);
  const vertical = along && Math.abs(h.dz || 0) / (Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0) || 1) > 0.9;
  return {
    dia: h.d || (h.r ? h.r * 2 : 0),
    depth: Math.abs(h.depth || 0),
    side: along ? (h.dz > 0 ? 'Z+' : 'Z-') : 'торец',
    // through: режим 1 (сквозное) или глубина ≥ толщины; торцевые всегда слепые
    through: vertical && (String(h.mode) === '1' || Math.abs(h.depth || 0) >= t - 0.5)
  };
}

// правка отверстия: Ø/глубина/позиция; кламп по толщине — только для вертикальных (торцевые — своя ось)
export function editHole(h, thk, { dia, depth, x, y } = {}) {
  if (dia != null && dia > 0) { h.d = dia; h.r = dia / 2; }
  if (depth != null && depth > 0) {
    const sgn = (h.depth || 1) < 0 ? -1 : 1;
    const th = Math.abs(thk || 16);
    const vertical = Math.abs(h.dz || 0) > 0.9;
    h.depth = sgn * (vertical && depth >= th - 0.5 ? th : depth);
    // сквозной режим снят, если глубины меньше толщины — иначе выделение/геометрия
    // остались бы по старой (сквозной) глубине
    if (vertical && depth < th - 0.5 && String(h.mode) === '1') h.mode = '2';
  }
  if (x != null) h.x = x;
  if (y != null) h.y = y;
}

// группы пазов по type/ptype для таблицы свойств (порядок: straight, bevel, round, other, contour)
export function groupCuts(cuts) {
  const buckets = [
    { kind: 'straight', title: 'Прямые', indices: [] },
    { kind: 'bevel', title: 'Скосы', indices: [] },
    { kind: 'round', title: 'Скругления', indices: [] },
    { kind: 'other', title: 'Прочие', indices: [] },
    { kind: 'contour', title: 'Контурные/фигурные', indices: [] }
  ];
  (cuts || []).forEach((c, i) => {
    const t = String(c.type), pt = String(c.ptype);
    let k;
    if (t === '2' || pt === '8') k = 'contour';
    else if (pt === '3') k = 'straight';
    else if (pt === '5' || pt === '6') k = 'bevel';
    else if (pt === '7') k = 'round';
    else k = 'other';
    buckets.find(b => b.kind === k).indices.push(i);
  });
  return buckets.filter(b => b.indices.length);
}

// группы отверстий: вертикальные (вдоль толщины) / торцевые
export function groupHoles(holes) {
  const vert = [], edge = [];
  (holes || []).forEach((h, i) => {
    const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0);
    const along = len > 0 && Math.abs(h.dz || 0) / len > 0.9;
    (along ? vert : edge).push(i);
  });
  const g = [];
  if (vert.length) g.push({ kind: 'vert', title: 'Вертикальные', indices: vert });
  if (edge.length) g.push({ kind: 'edge', title: 'Торцевые', indices: edge });
  return g;
}

// flip стороны 1|2 вертикального отверстия: dz → -dz, z → thk - z (вход на противоположной пласти)
export function flipHoleSide(h, thk) {
  const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0);
  if (len === 0 || Math.abs(h.dz || 0) / len <= 0.9) return false;
  h.dz = -h.dz;
  if (h.z != null) h.z = (thk || 16) - h.z;
  return true;
}

// bbox контура панели (line/arc/circle) или дефолт 400×200
export function contourBBox(contour) {
  const els = contour && contour.elems;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of els || []) {
    if (e.t === 'circle' && e.c) {
      const r = e.r || 0;
      x0 = Math.min(x0, e.c.x - r); x1 = Math.max(x1, e.c.x + r);
      y0 = Math.min(y0, e.c.y - r); y1 = Math.max(y1, e.c.y + r);
      continue;
    }
    for (const q of [e.p1, e.p2, e.c]) {
      if (!q) continue;
      if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
      if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    }
  }
  if (!(x1 > x0) || !(y1 > y0)) return { cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200 };
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, y0, x1, y1 };
}

// Геометрия сверла (единая для BREP и для оверлея выделения):
// вход = h.z (точка на грани), направление = (dx,dy,dz), по умолчанию +Z;
// глубина: сквозное (mode=1 или depth≥толщины) → толщина, иначе h.depth.
// Сверло идёт ОТ входа вглубь на depth — центрировать его в точке входа нельзя.
export function holeCylinder(h, thk) {
  const t = Math.abs(thk || 16);
  let dx = h.dx || 0, dy = h.dy || 0, dz = h.dz || 0;
  let len = Math.hypot(dx, dy, dz);
  if (!(len > 0)) { dx = 0; dy = 0; dz = 1; len = 1; }
  const dir = { x: dx / len, y: dy / len, z: dz / len };
  const vertical = Math.abs(dir.z) > 0.9;
  // режимы по реальным данным БАЗИС: 1 — сквозное, 2 — по глубине (0 не встречается)
  const through = vertical && (String(h.mode) === '1' || Math.abs(h.depth || 0) >= t - 0.5);
  const depth = through ? t : Math.abs(h.depth || t);
  const entry = { x: h.x || 0, y: h.y || 0, z: h.z || 0 };
  return {
    r: h.d ? h.d / 2 : (h.r || 0),
    depth, through, vertical, dir, entry,
    center: { x: entry.x + dir.x * depth / 2, y: entry.y + dir.y * depth / 2, z: entry.z + dir.z * depth / 2 }
  };
}

// новое вертикальное сквозное отверстие Ø10 в центре панели; возвращает индекс.
// z = точка ВХОДА на грани (0 — низ, thk — верх), а не середина плиты: при входе в середину
// сверло уходит наполовину наружу (было: 8 мм в плите и 8 мм снаружи при толщине 19).
export function addHole(panel) {
  panel.holes = panel.holes || [];
  const b = contourBBox(panel.contour);
  const th = Math.abs(panel.thickness || 16);
  const h = {
    x: Math.round(b.cx), y: Math.round(b.cy), z: 0,
    dx: 0, dy: 0, dz: 1,
    d: 10, depth: th, r: 5,
    mode: '1'
  };
  panel.holes.push(h);
  return panel.holes.length - 1;
}

// новый прямой паз 12×8×10 в центре; prof = прямоугольник по центру, на низу толщины; возвращает индекс
export function addCut(panel) {
  panel.cuts = panel.cuts || [];
  const b = contourBBox(panel.contour);
  const th = Math.abs(panel.thickness || 16);
  const w = 12, d = 8, len = 10;
  const cx = Math.round(b.cx), cy = Math.round(b.cy);
  const c = {
    type: '0', ptype: '3',
    name: 'Паз ' + w + '×' + len, sign: 'Паз ' + w + '×' + len,
    w, d, ang: 0, r: 0, off: 0, off2: 0, thick: th, front: 0,
    prof: rectContour(cx - w / 2, 0, cx + w / 2, d),
    traj: rectContour(cx - w / 2, cy - len / 2, cx + w / 2, cy + len / 2)
  };
  panel.cuts.push(c);
  return panel.cuts.length - 1;
}
