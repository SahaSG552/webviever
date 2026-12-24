/**
 * Привязки (снаппер) 2D-редактора — набор БАЗИС + объектные привязки Rhino.
 *
 * БАЗИС (Drawings.pdf, гл. «Настройка чертежей»): вершина, конец элемента,
 * середина элемента, пересечение элементов, центр дуги/окружности, ближайшая
 * точка элемента, сетка (ЛСК), орто (режим Орто) и полярное отслеживание.
 * Из Rhino (Osnap, Modeling Aids) добавлены: Perp (перпендикуляр),
 * Tan (касательная) и Parallel (параллельное отслеживание); выравнивание —
 * solidcraft. Полный риновский список покрывается так: End/Mid/Cen/Int/Quad/
 * Near/Point — есть; Perp/Tan/Parallel — добавлены; Knot — узлы сплайна
 * уже дают кандидаты «вершина»; Vertex/Focus — 3D/SubD-специфичные, в
 * плоском скетче не применимы. Все режимы — тумблерами в меню «Состав
 * активных привязок» (SNAP_MODES → чекбоксы).
 *
 * Здесь привязки описаны как кандидаты с типом (kind) и подписью (label) —
 * по типу строится «пилюля» у курсора, как в БАЗИС.
 */

export const SNAP_MODES = [
  { id: 'point', name: 'Вершина', hint: 'вершина (точка) элемента' },
  { id: 'endpoint', name: 'Конец элемента', hint: 'конец отрезка или дуги' },
  { id: 'midpoint', name: 'Середина элемента', hint: 'середина отрезка или дуги' },
  { id: 'center', name: 'Центр', hint: 'центр дуги или окружности' },
  { id: 'quadrant', name: 'Квадрант', hint: 'точка на окружности под углом 0/90/180/270°' },
  { id: 'intersect', name: 'Пересечение', hint: 'пересечение двух элементов' },
  { id: 'perp', name: 'Перпендикуляр', hint: 'точка на элементе, где отрезок от базовой точки падает на него под прямым углом (Rhino Perp)' },
  { id: 'tangent', name: 'Касательная', hint: 'точка касания на окружности/дуге луча из базовой точки (Rhino Tan)' },
  { id: 'nearest', name: 'Ближайшая точка', hint: 'ближайшая точка на элементе' },
  { id: 'align', name: 'Выравнивание', hint: 'уровень или отступ по другой точке (solidcraft)' },
  { id: 'grid', name: 'Сетка', hint: 'узел сетки' },
  { id: 'ortho', name: 'Орто', hint: 'горизонталь/вертикаль от базовой точки' },
  { id: 'polar', name: 'Полярная', hint: 'отслеживание под заданным углом' },
  { id: 'parallel', name: 'Параллельно', hint: 'луч от базовой точки параллельно ближайшему отрезку (Rhino Parallel)' }
];

/** Привязки включены по умолчанию (как в БАЗИС: большинство — включены). */
export const DEFAULT_SNAPS = {
  point: true, endpoint: true, midpoint: true,
  center: true, quadrant: true, intersect: true, perp: true, tangent: true, nearest: true, align: true,
  grid: false, ortho: true, polar: false, parallel: false
};

export const SNAP_LABEL = {
  point: 'вершина', endpoint: 'конец', midpoint: 'середина', center: 'центр',
  quadrant: 'квадрант', intersect: 'пересечение', perp: 'перпендикуляр',
  tangent: 'касательная', nearest: 'ближайшая',
  align: 'выравнивание',
  grid: 'сетка', ortho: 'орто', polar: 'полярная', parallel: 'параллель',
  track: 'отслеживание', free: 'свободно', reference: 'опорная точка',
  referenceLine: 'опорная линия', referenceMid: 'середина опорной'
};

/**
 * Шаг полярного отслеживания, ° (AutoCAD POLARANG).
 *
 * В AutoCAD по умолчанию 90°; у нас 15° — для мебельного контура мелкий шаг
 * полезнее (скосы, фаски, наклонные боковины).
 */
export const POLAR_STEP = 15;

/**
 * Дополнительные отслеживаемые углы, ° (AutoCAD POLARADDANG).
 *
 * У AutoCAD список по умолчанию **пуст** (POLARADDANG = ""), и углы задаются
 * **абсолютно** — то есть не кратны шагу. При шаге 15° набор 30/45/60/90
 * ничего бы не добавил (все четыре кратны 15), поэтому список пуст, а сам
 * механизм (opts.extra) оставлен для некратных углов.
 */
export const POLAR_EXTRA = [];

/**
 * Зона ортогональности, ° — БАЗИС «Зона ортогональности» (Setup.pdf §3.2):
 * курсор не строго ортогонален, а приводится к оси, если угол между базовой
 * точкой и курсором не больше этого значения. FluidCAD — тот же приём
 * («auto-ortho quadrant», 5°).
 */
export const ORTHO_ZONE_DEG = 5;

/**
 * «Горячие» привязки по клавишам — БАЗИС (Приложение I «Клавиши привязок»):
 * Alt — ближайшая точка элемента, Ctrl — начальная и конечные точки, центр
 * дуги/окружности и пересечение элементов, F8 — середина. Клавиша ограничивает
 * набор привязок; если её нет — действуют включённые в настройках.
 * @param {Set<string>} keys нажатые клавиши
 * @returns {object|null} карта «вид привязки → разрешена» или null
 */
export function snapHotkeyKinds(keys) {
  if (!keys || !keys.size) return null;
  if (keys.has('F8')) return { midpoint: true };
  if (keys.has('Alt')) return { nearest: true };
  if (keys.has('Control') || keys.has('Meta')) return { endpoint: true, center: true, intersect: true };
  return null;
}

/** Грубый bbox сущности для локального отбора пар пересечений. */
function snapEntityBounds(sk, e) {
  if (e.type === 'xline') return null;       // бесконечная прямая — всегда рядом
  const point = id => sk.points.find(p => p.id === id);
  if (e.type === 'line') {
    const a = point(e.p1), b = point(e.p2);
    if (!a || !b) return null;
    return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y),
      x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  }
  if (e.type === 'circle' || e.type === 'arc') {
    const c = point(e.c);
    if (!c) return null;
    const r = e.r || 0;                     // консервативно: полная окружность
    return { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r };
  }
  if (e.type === 'ellipse') {
    const c = point(e.c);
    if (!c) return null;
    const rx = e.rx || e.a || 0, ry = e.ry || e.b || 0;
    return { x0: c.x - rx, y0: c.y - ry, x1: c.x + rx, y1: c.y + ry };
  }
  const ids = entityPointIds(e);
  const ps = ids.map(point).filter(Boolean);
  if (!ps.length) return null;
  return {
    x0: Math.min(...ps.map(p => p.x)), y0: Math.min(...ps.map(p => p.y)),
    x1: Math.max(...ps.map(p => p.x)), y1: Math.max(...ps.map(p => p.y))
  };
}

/**
 * Кандидаты привязки для точки p (мировые координаты скетча).
 * @param {object} sk
 * @param {Array} entities сущности, по которым ищем (обычно «сплошные»)
 * @param {object} opts { intersect, cursor?, tolerance? } — cursor/tolerance
 *   включают локальный отбор пар пересечений по bbox (world units).
 * @returns {Array<{x:number,y:number,kind:string,id?:number}>}
 */
export function snapCandidates(sk, entities, opts = {}) {
  const out = [];
  const push = (x, y, kind, id) => out.push({ x, y, kind, id });

  for (const e of entities) {
    if (e.type === 'line') {
      const a = sk.points.find(q => q.id === e.p1);
      const b = sk.points.find(q => q.id === e.p2);
      if (!a || !b) continue;
      push(a.x, a.y, 'endpoint', a.id);
      push(b.x, b.y, 'endpoint', b.id);
      push((a.x + b.x) / 2, (a.y + b.y) / 2, 'midpoint');
    } else if (e.type === 'arc' || e.type === 'circle') {
      const c = sk.points.find(q => q.id === e.c);
      if (!c) continue;
      const r = e.r || 0;
      push(c.x, c.y, 'center', c.id);
      if (e.type === 'circle') {
        push(c.x + r, c.y, 'quadrant');
        push(c.x, c.y + r, 'quadrant');
        push(c.x - r, c.y, 'quadrant');
        push(c.x, c.y - r, 'quadrant');
      } else {
        const a = sk.points.find(q => q.id === e.p1);
        const b = sk.points.find(q => q.id === e.p2);
        if (a) push(a.x, a.y, 'endpoint', a.id);
        if (b) push(b.x, b.y, 'endpoint', b.id);
        push(c.x + r, c.y, 'quadrant');
        push(c.x, c.y + r, 'quadrant');
        push(c.x - r, c.y, 'quadrant');
        push(c.x, c.y - r, 'quadrant');
        // середина дуги — по углу
        const ang = arcAnglesLocal(sk, e);
        if (ang) {
          const am = (ang.a1 + ang.a2) / 2;
          push(c.x + r * Math.cos(am), c.y + r * Math.sin(am), 'midpoint');
        }
      }
    } else if (e.type === 'xline') {
      const p = sk.points.find(q => q.id === e.p1);
      if (p) push(p.x, p.y, 'point', e.p1);
    }
  }
  // вершины — только те, что принадлежат видимым элементам
  for (const e of entities) {
    for (const id of entityPointIds(e)) {
      const q = sk.points.find(p => p.id === id);
      if (q) push(q.x, q.y, 'point', q.id);
    }
  }
  // пересечения пар. Раньше был жёсткий slice(0, 60): новая aux/xline
  // после боевого контура просто не участвовала в snap. В UI передаём
  // cursor+tolerance — оставляем только сущности, чьи bbox касаются окрестности
  // курсора (xline — всегда), и считаем все такие пары без искусственного лимита.
  const inter = opts.intersect;
  if (inter) {
    let ents = entities;
    if (opts.cursor) {
      const c = opts.cursor;
      const tol = Math.max(0, Number.isFinite(opts.tolerance) ? opts.tolerance : 0);
      ents = entities.filter(e => {
        if (e.type === 'xline') return true;
        const b = snapEntityBounds(sk, e);
        if (!b) return true;                 // неизвестная геометрия — консервативно
        return c.x >= b.x0 - tol && c.x <= b.x1 + tol
          && c.y >= b.y0 - tol && c.y <= b.y1 + tol;
      });
    }
    for (let i = 0; i < ents.length; i++) {
      for (let j = i + 1; j < ents.length; j++) {
        if (ents[i].type === 'ellipse' || ents[i].type === 'spline') continue;
        if (ents[j].type === 'ellipse' || ents[j].type === 'spline') continue;
        let qs = [];
        try { qs = inter(sk, ents[i].id, ents[j].id) || []; } catch (e) { qs = []; }
        for (const q of qs) push(q.x, q.y, 'intersect');
      }
    }
  }
  return out;
}

function entityPointIds(e) {
  if (e.type === 'line') return [e.p1, e.p2];
  if (e.type === 'arc') return [e.c, e.p1, e.p2,
    ...(e.meta && e.meta.apex != null ? [e.meta.apex] : [])];
  if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
  if (e.type === 'xline') return [e.p1];
  if (e.type === 'spline') return [...e.pts];
  return [];
}

/** Углы дуги (копия arcAngles без зависимости от model.js). */
function arcAnglesLocal(sk, e) {
  const c = sk.points.find(q => q.id === e.c);
  const a = sk.points.find(q => q.id === e.p1);
  const b = sk.points.find(q => q.id === e.p2);
  if (!c || !a || !b) return null;
  const r = e.r > 0 ? e.r : Math.hypot(a.x - c.x, a.y - c.y);
  let a1 = Math.atan2(a.y - c.y, a.x - c.x);
  let a2 = Math.atan2(b.y - c.y, b.x - c.x);
  if (e.dir) { while (a2 <= a1 + 1e-12) a2 += 2 * Math.PI; }
  else { while (a2 >= a1 - 1e-12) a2 -= 2 * Math.PI; }
  return { a1, a2, r };
}

/**
 * Выбрать привязку: ближайший кандидат в радиусе radiusPx (экранных пикселей).
 * @param {Array} cands
 * @param {object} p мировая точка
 * @param {Function} project мировая → экран
 * @param {number} radiusPx
 * @param {object} on включённые привязки (map kind → bool)
 */
export function pickSnap(cands, p, project, radiusPx, on = {}) {
  const pp = project(p);
  let best = null, bd = radiusPx;
  for (const q of cands) {
    if (on[q.kind] === false) continue;
    const s = project(q);
    const d = Math.hypot(s.x - pp.x, s.y - pp.y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/**
 * Орто: привести точку к горизонтали/вертикали от базовой точки.
 * @returns {{x:number,y:number}|null}
 */
export function orthoPoint(base, p, project, tolPx = 6, zoneDeg = ORTHO_ZONE_DEG) {
  if (!base) return null;
  const dx = p.x - base.x, dy = p.y - base.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const a = Math.atan2(dy, dx);
  const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);   // ближайшая ось
  const off = Math.abs(a - q) * 180 / Math.PI;
  if (off > zoneDeg) return null;
  return { x: base.x + L * Math.cos(q), y: base.y + L * Math.sin(q) };
}

/**
 * Полярное отслеживание (AutoCAD POLAR): точка притягивается к лучу от
 * базовой точки — длина остаётся свободной, угол становится отслеживаемым.
 *
 * Отслеживаемые углы: шаг (POLARANG) и дополнительные абсолютные углы
 * (POLARADDANG). Побеждает ближайший к курсору.
 *
 * @param {{x:number,y:number}} base базовая точка
 * @param {{x:number,y:number}} p положение курсора
 * @param {number} stepDeg шаг угла, °
 * @param {{rel?:number, extra?:number[]}} opts `rel` — «продолжение хода»:
 *   направление предыдущего отрезка цепочки (рад) — **наше расширение**
 *   (в AutoCAD углы всегда от базового направления чертежа); `extra` —
 *   дополнительные углы (°, абсолютные)
 * @returns {{x:number,y:number,ang:number}|null} точка и отслеживаемый угол
 */
export function polarPoint(base, p, stepDeg = POLAR_STEP, opts = {}) {
  if (!base) return null;
  const dx = p.x - base.x, dy = p.y - base.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const step = stepDeg * Math.PI / 180;
  const a = Math.atan2(dy, dx);
  let best = Math.round(a / step) * step, bestD = Infinity;
  const consider = ang => {
    let d = ang - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = ang; }
  };
  consider(best);
  for (const deg of (opts.extra || POLAR_EXTRA)) consider(deg * Math.PI / 180);
  if (opts.rel != null) consider(opts.rel);
  return { x: base.x + len * Math.cos(best), y: base.y + len * Math.sin(best), ang: best };
}

/**
 * Угловая зона параллельного отслеживания, °: курсор приводится к лучу,
 * параллельному отрезку, только если угол до луча не больше зоны (как
 * «Зона ортогональности» у орто) — иначе параллель перехватывал бы
 * свободное рисование.
 */
export const PARALLEL_ZONE_DEG = 5;

/**
 * Перпендикуляр (Rhino Perp): точки на элементах, где отрезок от базовой
 * точки падает на элемент под прямым углом.
 *   отрезок — основание перпендикуляра (проекция base на прямую, только
 *   внутри сегмента); окружность/дуга — точки на луче center→base (там
 *   отрезок base—P коллинеарен радиусу, а касательная кривой ему
 *   перпендикулярна); у дуги точка должна лежать на её диапазоне.
 * Кандидаты, попавшие в зону курсора (tolPx экранных), сортируются по
 * удалённости от курсора.
 * @returns {Array<{x:number,y:number,kind:'perp'}>}
 */
export function perpCandidates(sk, base, p, entities, project, tolPx = 8) {
  const out = [];
  if (!base) return out;
  const pp = project(p);
  const near = f => {
    const fs = project(f);
    return Math.hypot(fs.x - pp.x, fs.y - pp.y) <= tolPx;
  };
  for (const e of entities) {
    if (e.type === 'line') {
      const a = sk.points.find(q => q.id === e.p1);
      const b = sk.points.find(q => q.id === e.p2);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const L2 = dx * dx + dy * dy;
      if (L2 < 1e-12) continue;
      const t = ((base.x - a.x) * dx + (base.y - a.y) * dy) / L2;
      if (t < 0 || t > 1) continue;          // основание вне отрезка — не предлагаем
      const f = { x: a.x + dx * t, y: a.y + dy * t };
      if (near(f)) out.push({ x: f.x, y: f.y, kind: 'perp' });
    } else if (e.type === 'circle' || e.type === 'arc') {
      const c = sk.points.find(q => q.id === e.c);
      if (!c) continue;
      const r = e.r || 0;
      const ang = Math.atan2(base.y - c.y, base.x - c.x);
      if (e.type === 'arc') {
        const aa = arcAnglesLocal(sk, e);
        if (!aa) continue;
        let dd = ang - aa.a1;
        while (dd < 0) dd += 2 * Math.PI;
        if (dd > aa.a2 - aa.a1) continue;    // точка вне диапазона дуги
      }
      for (const rr of [r, -r]) {
        const f = { x: c.x + rr * Math.cos(ang), y: c.y + rr * Math.sin(ang) };
        if (near(f)) out.push({ x: f.x, y: f.y, kind: 'perp' });
      }
    }
  }
  out.sort((q1, q2) => {
    const s1 = project(q1), s2 = project(q2);
    return Math.hypot(s1.x - pp.x, s1.y - pp.y) - Math.hypot(s2.x - pp.x, s2.y - pp.y);
  });
  return out;
}

/**
 * Касательная (Rhino Tan): точки касания на окружности/дуге для лучей из
 * базовой точки — пересечение окружности (c, r) с окружностью диаметром
 * base—c: вдоль оси c→base на расстоянии r²/dc, по перпендикуляру ±h.
 * Базовая точка внутри окружности — касательных нет. К отрезкам не
 * применяется: любой луч из базы в точку отрезка «касателен» ему.
 * @returns {Array<{x:number,y:number,kind:'tangent'}>}
 */
export function tangentCandidates(sk, base, p, entities, project, tolPx = 8) {
  const out = [];
  if (!base) return out;
  const pp = project(p);
  for (const e of entities) {
    if (e.type !== 'circle' && e.type !== 'arc') continue;
    const c = sk.points.find(q => q.id === e.c);
    if (!c) continue;
    const r = e.r || 0;
    if (r <= 1e-9) continue;
    const dx = base.x - c.x, dy = base.y - c.y;
    const dc = Math.hypot(dx, dy);
    if (dc <= r + 1e-9) continue;            // база внутри — касательных нет
    const a = r * r / dc;                    // вдоль оси от центра к базе
    const h2 = r * r - a * a;
    if (h2 < 0) continue;
    const h = Math.sqrt(h2);
    const ux = dx / dc, uy = dy / dc;
    for (const s of [1, -1]) {
      const f = { x: c.x + a * ux - s * h * uy, y: c.y + a * uy + s * h * ux };
      if (e.type === 'arc') {
        const aa = arcAnglesLocal(sk, e);
        if (!aa) continue;
        let dd = Math.atan2(f.y - c.y, f.x - c.x) - aa.a1;
        while (dd < 0) dd += 2 * Math.PI;
        if (dd > aa.a2 - aa.a1) continue;
      }
      const fs = project(f);
      if (Math.hypot(fs.x - pp.x, fs.y - pp.y) <= tolPx) out.push({ x: f.x, y: f.y, kind: 'tangent' });
    }
  }
  out.sort((q1, q2) => {
    const s1 = project(q1), s2 = project(q2);
    return Math.hypot(s1.x - pp.x, s1.y - pp.y) - Math.hypot(s2.x - pp.x, s2.y - pp.y);
  });
  return out;
}

/**
 * Параллельное отслеживание (Rhino Parallel): луч от базовой точки,
 * параллельный направлению ближайшего отрезка; длина свободна. Срабатывает
 * только в угловой зоне (PARALLEL_ZONE_DEG) — иначе перехватывал бы
 * свободное рисование. Оба направления отрезка (+180°) отслеживаются.
 * @returns {{x:number,y:number,ang:number}|null} точка на луче и его угол
 */
export function parallelPoint(sk, base, p, entities, project, zoneDeg = PARALLEL_ZONE_DEG) {
  if (!base) return null;
  const dx = p.x - base.x, dy = p.y - base.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  const a = Math.atan2(dy, dx);
  let best = null, bestAbs = zoneDeg * Math.PI / 180;
  for (const e of entities) {
    if (e.type !== 'line') continue;
    const A = sk.points.find(q => q.id === e.p1);
    const B = sk.points.find(q => q.id === e.p2);
    if (!A || !B) continue;
    const la = Math.atan2(B.y - A.y, B.x - A.x);
    for (const cand of [la, la + Math.PI]) {
      let d = cand - a;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) < bestAbs) { bestAbs = Math.abs(d); best = cand; }
    }
  }
  if (best == null) return null;
  return { x: base.x + len * Math.cos(best), y: base.y + len * Math.sin(best), ang: best };
}

/**
 * Ближайшая точка на элементе (линия/дуга) — привязка «ближайшая точка».
 */
export function nearestOnEntity(sk, e, p) {
  if (e.type === 'xline') {
    const a = sk.points.find(q => q.id === e.p1);
    if (!a) return null;
    const dx = e.x || 0, dy = e.y || 0;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-18) return null;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    return { x: a.x + dx * t, y: a.y + dy * t };
  }
  if (e.type === 'line') {
    const a = sk.points.find(q => q.id === e.p1);
    const b = sk.points.find(q => q.id === e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return { x: a.x + dx * t, y: a.y + dy * t };
  }
  if (e.type === 'circle' || e.type === 'arc') {
    const c = sk.points.find(q => q.id === e.c);
    if (!c) return null;
    const r = e.r || 0;
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    if (e.type === 'circle') return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    const ang = arcAnglesLocal(sk, e);
    if (!ang) return null;
    // точка на дуге: ближайшая по углу, с учётом направления
    let a1 = ang.a1, a2 = ang.a2;
    let d = a - a1;
    while (d < 0) d += 2 * Math.PI;
    const span = a2 - a1;
    if (d > span) {
      // ближайший край дуги
      const d1 = Math.abs(((a - a1 + Math.PI) % (2 * Math.PI)) - Math.PI);
      const d2 = Math.abs(((a - a2 + Math.PI) % (2 * Math.PI)) - Math.PI);
      const useA = d1 <= d2;
      const ang2 = useA ? a1 : a2;
      return { x: c.x + r * Math.cos(ang2), y: c.y + r * Math.sin(ang2) };
    }
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  }
  return null;
}
