/**
 * Семейства-инструменты solidcraft — варианты построения.
 *
 * Эталон (crates/engine/src/cmd/sketch_create.rs, crates/ui-egui/src/sketch_families.rs):
 *  • rectangle: two_point | three_point | center | rounded
 *  • circle:    center | two_point | three_point | two_tangent | three_tangent
 *  • arc:       three_point | center_point | tangent
 *  • slot:      center_to_center | overall | center_point | arc_three_point | arc_center
 *  • polygon:   inscribed | circumscribed | edge
 *  • spline:    fit_point | control_point | control_point_5
 *
 * Все функции — ЧИСТАЯ ГЕОМЕТРИЯ: возвращают точки и элементы, модель скетча
 * трогает вызывающий код (ui.js). Так геометрию можно проверять в node-тестах.
 *
 * Соглашения: углы — в градусах, обход против часовой (как в solidcraft),
 * в миллиметрах.
 */

import { arcThrough3 as arc3Through3 } from '../geom/arc3.js';

/* ------------------------------------------------------------------ */
/* прямоугольник                                                       */
/* ------------------------------------------------------------------ */

/**
 * Прямоугольник по трём точкам (solidcraft rectangle.three_point):
 * p0 — угол, p1 — второй угол (первая сторона), p2 — точка на противоположной
 * стороне. Четвёртая вершина — p0 + (p2 − p1) (solidcraft: «p2: point on the
 * opposite edge»), при этом сторона p1→p2 приводится к перпендикуляру p0→p1
 * (AutoCAD RECTANG 3P) — иначе «прямоугольник» был бы параллелограммом.
 * @returns {{pts: Array<{x,y}>, w:number, h:number}|null}
 */
export function rectThreePoint(p0, p1, p2) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const ux = dx / L, uy = dy / L;
  const nx = -uy, ny = ux;                       // единичная нормаль
  const h = (p2.x - p1.x) * nx + (p2.y - p1.y) * ny;  // высота со знаком
  if (Math.abs(h) < 1e-9) return null;
  const p3 = { x: p1.x + nx * h, y: p1.y + ny * h };   // третий угол (по нормали)
  const p4 = { x: p0.x + nx * h, y: p0.y + ny * h };   // четвёртый угол
  return { pts: [p0, p1, p3, p4], w: L, h: Math.abs(h) };
}

/**
 * Скруглённый прямоугольник (solidcraft rectangle.rounded): p0, p1 — противоположные
 * углы (прямоугольник осевой, как «2-point rectangle» в solidcraft), r — радиус
 * скругления (меньше половины меньшей стороны).
 * @returns {{sides:Array<{a,b}>, arcs:Array<{c,a,b,r,dir}>, w:number, h:number}|null}
 */
export function rectRounded(p0, p1, r) {
  const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x);
  const y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
  const w = x1 - x0, h = y1 - y0;
  if (w < 1e-6 || h < 1e-6) return null;
  const rr = Math.min(r, Math.min(w, h) / 2 - 1e-6);
  if (!(rr > 1e-6)) return null;
  const P = (x, y) => ({ x, y });
  // прямые (по часовой от нижней): низ, право, верх, лево
  const sides = [
    { a: P(x0 + rr, y0), b: P(x1 - rr, y0) },
    { a: P(x1, y0 + rr), b: P(x1, y1 - rr) },
    { a: P(x1 - rr, y1), b: P(x0 + rr, y1) },
    { a: P(x0, y1 - rr), b: P(x0, y0 + rr) }
  ];
  // дуги скруглений: центр — угол, втянутый внутрь на r
  const arcs = [
    { c: P(x0 + rr, y0 + rr), a: P(x0, y0 + rr), b: P(x0 + rr, y0), r: rr, dir: false },
    { c: P(x1 - rr, y0 + rr), a: P(x1 - rr, y0), b: P(x1, y0 + rr), r: rr, dir: true },
    { c: P(x1 - rr, y1 - rr), a: P(x1, y1 - rr), b: P(x1 - rr, y1), r: rr, dir: false },
    { c: P(x0 + rr, y1 - rr), a: P(x0 + rr, y1), b: P(x0, y1 - rr), r: rr, dir: true }
  ];
  return { sides, arcs, w, h, r: rr };
}

/* ------------------------------------------------------------------ */
/* многоугольник                                                       */
/* ------------------------------------------------------------------ */

/**
 * Многоугольник (solidcraft sketch.polygon.*).
 *  • inscribed    — вершины лежат на окружности радиуса r (центр c);
 *  • circumscribed — стороны касаются окружности радиуса r (радиус описанной
 *    окружности r / cos(π/n));
 *  • edge         — p0, p1 — одна сторона правильного n-угольника.
 * @returns {Array<{x,y}>|null} вершины по порядку (против часовой)
 */
export function polygonPoints(kind, args) {
  const n = Math.max(3, Math.round(args.sides || 6));
  if (kind === 'edge') {
    const { p0, p1 } = args;
    const dx = p1.x - p0.x, dy = p1.y - p0.y;
    const L = Math.hypot(dx, dy);
    if (L < 1e-9) return null;
    const ux = dx / L, uy = dy / L;
    const nx = -uy, ny = ux;             // нормаль (внутрь — по знаку)
    // апофема правильного n-угольника со стороной L: a = L / (2 tan(π/n))
    const a = L / (2 * Math.tan(Math.PI / n));
    // центр лежит на расстоянии a от стороны, в сторону нормали
    const cx = (p0.x + p1.x) / 2 + nx * a, cy = (p0.y + p1.y) / 2 + ny * a;
    const R = L / (2 * Math.sin(Math.PI / n));
    const base = Math.atan2(p0.y - cy, p0.x - cx);
    const out = [];
    for (let i = 0; i < n; i++) {
      const a2 = base - (2 * Math.PI * i) / n;   // по часовой, чтобы p0 был первой
      out.push({ x: cx + R * Math.cos(a2), y: cy + R * Math.sin(a2) });
    }
    return out;
  }
  const { center, radius } = args;
  if (!(radius > 1e-6)) return null;
  const R = kind === 'circumscribed' ? radius / Math.cos(Math.PI / n) : radius;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push({ x: center.x + R * Math.cos(a), y: center.y + R * Math.sin(a) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* слот                                                                */
/* ------------------------------------------------------------------ */

/**
 * Слот (solidcraft sketch.slot.*) — «стадион»: две прямые и две полуокружности.
 * @param {{x,y}} a центр первой дуги (или конец «общего размера»)
 * @param {{x,y}} b центр второй дуги (или второй конец «общего размера»)
 * @param {number} w ширина (диаметр полуокружностей)
 * @returns {{lines:Array<{a,b}>, arcs:Array<{c,a,b,r,dir}>, r:number}|null}
 */
export function slotStadium(a, b, w) {
  const r = w / 2;
  if (!(r > 1e-6)) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const ux = dx / L, uy = dy / L;
  const nx = -uy, ny = ux;
  const p1 = { x: a.x + nx * r, y: a.y + ny * r };
  const p2 = { x: b.x + nx * r, y: b.y + ny * r };
  const p3 = { x: b.x - nx * r, y: b.y - ny * r };
  const p4 = { x: a.x - nx * r, y: a.y - ny * r };
  const lines = [{ a: p1, b: p2 }, { a: p3, b: p4 }];
  // дуги: полуокружности вокруг центров a и b
  const arcA = {
    c: { x: a.x, y: a.y }, a: p1, b: p4, r,
    dir: true      // от p1 к p4 через внешнюю сторону (−n)
  };
  const arcB = {
    c: { x: b.x, y: b.y }, a: p2, b: p3, r,
    dir: false     // от p2 к p3 через внешнюю сторону (+n)
  };
  return { lines, arcs: [arcA, arcB], r, len: L };
}

/**
 * Слот по «общему размеру» (solidcraft slot.overall): p0, p1 — концы общей
 * длины (включая полуокружности), w — ширина. Центры дуг отступают на w/2.
 */
export function slotOverall(p0, p1, w) {
  const r = w / 2;
  if (!(r > 1e-6)) return null;
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9 || L <= 2 * r + 1e-6) return null;
  const ux = dx / L, uy = dy / L;
  return slotStadium(
    { x: p0.x + ux * r, y: p0.y + uy * r },
    { x: p1.x - ux * r, y: p1.y - uy * r },
    w
  );
}

/**
 * Слот «центр + точка» (solidcraft slot.center_point): центр слота и центр
 * одной из дуг.
 */
export function slotCenterPoint(center, end, w) {
  const dx = end.x - center.x, dy = end.y - center.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const ux = dx / L, uy = dy / L;
  return slotStadium(
    { x: center.x - ux * L / 2, y: center.y - uy * L / 2 },
    { x: center.x + ux * L / 2, y: center.y + uy * L / 2 },
    w
  );
}

/* ------------------------------------------------------------------ */
/* касательные окружности и дуги                                       */
/* ------------------------------------------------------------------ */
/**
 * Окружность, касательная к двум прямым (solidcraft circle.two_tangent).
 * Центр — на биссектрисе угла прямых, на расстоянии r от каждой.
 * @param {Array<{a:{x,y}, b:{x,y}}>} lines две прямые
 * @param {number} r радиус
 * @param {{x,y}} near курсор — какое из решений выбрать
 * @returns {{x,y,r}|null}
 */
export function circleTangentTwo(lines, r, near) {
  if (!lines || lines.length < 2 || !(r > 1e-6)) return null;
  const [l1, l2] = lines;
  const n1 = lineNormal(l1), n2 = lineNormal(l2);
  if (!n1 || !n2) return null;
  /* Центр равноудалён от прямых на r: C = P + t·d, где d — биссектриса.
     Знаки выбираются по курсору: перебираем 4 комбинации и берём ближайшую. */
  const base = lineIntersect(l1, l2);
  if (!base) return null;
  let best = null, bd = Infinity;
  for (const s1 of [1, -1]) {
    for (const s2 of [1, -1]) {
      // биссектриса: точка на расстоянии r от l1 и l2
      const dir = { x: n1.x * s1 + n2.x * s2, y: n1.y * s1 + n2.y * s2 };
      const L = Math.hypot(dir.x, dir.y);
      if (L < 1e-9) continue;
      const ux = dir.x / L, uy = dir.y / L;
      // расстояние от точки P = base + t·u до прямой l1 = |(P−A)·n1| = r
      const A = l1.a;
      const num = Math.abs((base.x - A.x) * n1.x + (base.y - A.y) * n1.y);
      const dot = ux * n1.x + uy * n1.y;
      if (Math.abs(dot) < 1e-9) continue;
      const t = (num - r * Math.sign(dot)) / dot;
      const c = { x: base.x + ux * t, y: base.y + uy * t };
      // проверяем вторую прямую
      const d2 = Math.abs((c.x - l2.a.x) * n2.x + (c.y - l2.a.y) * n2.y);
      if (Math.abs(d2 - r) > 1e-3) continue;
      const dd = near ? Math.hypot(c.x - near.x, c.y - near.y) : 0;
      if (dd < bd) { bd = dd; best = c; }
    }
  }
  return best ? { x: best.x, y: best.y, r } : null;
}

/** Единичная нормаль прямой (со стороны, куда смотрит «левая» сторона). */
function lineNormal(l) {
  const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  return { x: -dy / L, y: dx / L };
}

/**
 * Решение системы 3×3 по правилу Крамера: M·x = b.
 * @param {Array<number[]>} m три строки [a, b, c, rhs]
 * @returns {number[]|null}
 */
function solve3(m) {
  const det = (a, b, c) =>
    a[0] * (b[1] * c[2] - b[2] * c[1]) -
    a[1] * (b[0] * c[2] - b[2] * c[0]) +
    a[2] * (b[0] * c[1] - b[1] * c[0]);
  const D = det(m[0], m[1], m[2]);
  if (Math.abs(D) < 1e-9) return null;
  const rep = col => {
    const mm = m.map(row => row.slice());
    for (let i = 0; i < 3; i++) mm[i][col] = mm[i][3];
    return det(mm[0], mm[1], mm[2]) / D;
  };
  return [rep(0), rep(1), rep(2)];
}

/**
 * Окружность, касательная к трём прямым (solidcraft circle.three_tangent).
 *
 * Решений до четырёх: вписанная и три вневписанные (центр равноудалён от
 * трёх прямых, но с разными знаками сторон). Какое из них построить —
 * выбирает курсор (solidcraft: `near`).
 *
 * Центр C и радиус r удовлетворяют системе по каждой прямой:
 *   n_i·C − s_i·r = n_i·A_i,   s_i ∈ {+1, −1} — сторона касания.
 *
 * @param {Array<{a:{x,y}, b:{x,y}}>} lines три прямые
 * @param {{x,y}} [near] курсор — какое из решений выбрать
 * @returns {{x,y,r}|null}
 */
export function circleTangentThree(lines, near) {
  if (!lines || lines.length < 3) return null;
  const L = lines.slice(0, 3);
  const n = L.map(lineNormal);
  if (n.some(x => !x)) return null;
  const rhs = [0, 1, 2].map(i => L[i].a.x * n[i].x + L[i].a.y * n[i].y);
  const cands = [];
  for (const s1 of [1, -1]) {
    for (const s2 of [1, -1]) {
      for (const s3 of [1, -1]) {
        const sol = solve3([
          [n[0].x, n[0].y, -s1, rhs[0]],
          [n[1].x, n[1].y, -s2, rhs[1]],
          [n[2].x, n[2].y, -s3, rhs[2]]
        ]);
        if (!sol) continue;
        if (!(sol[2] > 1e-6)) continue;      // радиус положителен — иначе дубль
        cands.push({ x: sol[0], y: sol[1], r: sol[2] });
      }
    }
  }
  if (!cands.length) return null;
  let best = null, bd = Infinity;
  for (const c of cands) {
    const d = near ? Math.hypot(c.x - near.x, c.y - near.y) : 0;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** Пересечение двух прямых. */
function lineIntersect(l1, l2) {
  const d1x = l1.b.x - l1.a.x, d1y = l1.b.y - l1.a.y;
  const d2x = l2.b.x - l2.a.x, d2y = l2.b.y - l2.a.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((l2.a.x - l1.a.x) * d2y - (l2.a.y - l1.a.y) * d2x) / den;
  return { x: l1.a.x + d1x * t, y: l1.a.y + d1y * t };
}

/**
 * Дуга, касательная к прямой в её конец (solidcraft arc.tangent):
 * начало — конец прямой (точка касания), конец — заданная точка.
 * @param {{a:{x,y}, b:{x,y}}} line прямая, к которой касается дуга
 * @param {{x,y}} end конец дуги
 * @returns {{c:{x,y}, a:{x,y}, b:{x,y}, r:number, dir:boolean}|null}
 */
export function arcTangentToLine(line, end) {
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const ux = dx / L, uy = dy / L;             // направление прямой
  const start = { x: line.b.x, y: line.b.y }; // точка касания
  // центр — на перпендикуляре к прямой в точке касания
  const nx = -uy, ny = ux;
  // |C − start| = |C − end| → C на серединном перпендикуляре к start−end
  const mx = (start.x + end.x) / 2, my = (start.y + end.y) / 2;
  const ex = end.x - start.x, ey = end.y - start.y;
  const el = Math.hypot(ex, ey);
  if (el < 1e-9) return null;
  // C = start + t·n, при этом |C−start| = |C−end|:
  // t² = (start + t·n − end)²  →  2t(n·(start−end)) = |start−end|² − 2t²... решаем:
  // t² = |start−end|² − 2t(n·(start−end)) + t²  →  t = |start−end|² / (2 n·(start−end))
  const dot = nx * (-ex) + ny * (-ey);
  if (Math.abs(dot) < 1e-9) return null;
  const t = (el * el) / (2 * dot);
  const c = { x: start.x + nx * t, y: start.y + ny * t };
  const r = Math.hypot(c.x - start.x, c.y - start.y);
  if (!(r > 1e-6)) return null;
  // направление обхода: от start к end по дуге, касательной к прямой
  const a1 = Math.atan2(start.y - c.y, start.x - c.x);
  const a2 = Math.atan2(end.y - c.y, end.x - c.x);
  const cross = Math.sin(a2 - a1);
  const dir = cross * t >= 0;   // совпадает с направлением нормали
  return { c, a: start, b: end, r, dir };
}

/**
 * Слот по дуге (solidcraft slot.arc_three_point / slot.arc_center): центральная
 * дуга задана центром, радиусом и углами концов; слот — две дуги
 * (радиусы r ± w/2) и две радиальные прямые по концам центральной дуги.
 * @param {{x,y}} centre центр центральной дуги
 * @param {number} r радиус центральной дуги
 * @param {number} a1 начальный угол, рад
 * @param {number} a2 конечный угол, рад
 * @param {number} w ширина слота
 * @param {boolean} dir обход против часовой
 */
export function slotArc(centre, r, a1, a2, w, dir = true) {
  const half = w / 2;
  if (!(r > half + 1e-6) || !(half > 1e-6)) return null;
  const at = (ang, rad) => ({ x: centre.x + Math.cos(ang) * rad, y: centre.y + Math.sin(ang) * rad });
  // дуги: внешняя (r + half) и внутренняя (r − half)
  const outer = { c: { x: centre.x, y: centre.y }, a: at(a1, r + half), b: at(a2, r + half), r: r + half, dir };
  const inner = { c: { x: centre.x, y: centre.y }, a: at(a2, r - half), b: at(a1, r - half), r: r - half, dir: !dir };
  // прямые — по концам, радиально
  const lines = [
    { a: at(a1, r + half), b: at(a1, r - half) },
    { a: at(a2, r - half), b: at(a2, r + half) }
  ];
  return { lines, arcs: [outer, inner], r, width: w };
}

/**
 * Центральная дуга по трём точкам (solidcraft slot.arc_three_point):
 * start, through, end — точки на центральной дуге.
 * Геометрия — общая (arc3.js → arcThrough3, итерация 46); здесь добавляются
 * углы a1/a2 — слоту нужна развёртка дуги.
 * @returns {{centre:{x,y}, r:number, a1:number, a2:number, dir:boolean}|null}
 */
export function arcThrough3(start, through, end) {
  const g = arc3Through3(start, through, end);
  if (!g) return null;
  const a1 = Math.atan2(start.y - g.c.y, start.x - g.c.x);
  const a2 = Math.atan2(end.y - g.c.y, end.x - g.c.x);
  return { centre: g.c, r: g.r, a1, a2, dir: g.dir };
}
