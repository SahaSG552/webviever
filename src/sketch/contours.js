// contours.js — КОНТУРЫ и ГРАНИ детали; принадлежность кромок (БАЗИС-Мебельщик).
//
// Формат БАЗИС (проверено на реальных файлах model.xml, public/samples):
//   • <contour> содержит ПЛОСКИЙ список элементов <e> всех контуров детали:
//     сначала наружный, затем внутренние (вырезы) — по порядку;
//   • кромка <butt> указывает РЕБРО контура двумя числами:
//       elem     — индекс элемента в плоском списке <contour>;
//       cutIndex — номер ГРАНИ: -1 = наружный периметр, 0 = первый вырез, 1 = второй…
//     (в наших сэмплах: 3040 кромок с cutIndex=-1, 154 с 0, 18 с 1).
//
// Примеры из реальных файлов:
//   MEBCOM1221.01.03 — 10 элементов: 5 наружных + вырез, врезанный в верхнюю
//     сторону; кромки: 0/-1 1/-1 4/-1 3/-1 2/-1 (наружные) и 8/0 9/0 7/0 6/0 5/0
//     (рёбра выреза). Т.е. сторона с кромкой, разрезанная вырезом, дала ДВА
//     ребра с кромкой (эл. 3 и 4), а рёбра самого выреза — свои.
//   MEBCOM1169.16.06 — 16 элементов: 4 наружных + два круглых выреза по 6
//     рёбер (кромки на всех: cutIndex 0 и 1).
//
// Отсюда правило: кромка принадлежит ГРАНИ (контуру детали) и РЕБРУ этой грани.
// Во внутренней модели приложения грани — это контуры скетча (meta.loop) плюс
// врезанные выемки; на выгрузке в БАЗИС они становятся плоским списком <e>
// с cutIndex у каждой кромки.

const DEFAULT_TOL = 0.6;

/* ------------------------------------------------------------------ *
 *  Базовые геометрические проверки
 * ------------------------------------------------------------------ */

/** Знаковая площадь цепочки рёбер (по хордам дуг — для знака достаточно). */
function signedArea(chain) {
  let s = 0;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    const a = e.p1, b = e.p2;
    if (!a || !b) continue;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Площадь цепочки С ЗАМЫКАНИЕМ (разрыв замыкается отрезком). */
function closedArea(chain) {
  if (!chain.length) return 0;
  const a = chain[chain.length - 1].p2, b = chain[0].p1;
  if (!a || !b) return signedArea(chain);
  return signedArea(chain) + (a.x * b.y - b.x * a.y) / 2;
}

/** Точка внутри ломаной (алгоритм «луч вправо»). */
export function pointInPoly(p, pts) {
  if (!p || !pts || pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Совпадают ли точки (короткий помощник). */
export const nearPt = (a, b, tol = DEFAULT_TOL) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;

/** Лежит ли точка на ребре (включая концы). */
export function pointOnElem(p, e, tol = DEFAULT_TOL) {
  if (!p || !e || !e.p1 || !e.p2) return false;
  if (e.t === 'line') {
    const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) return Math.hypot(p.x - e.p1.x, p.y - e.p1.y) <= tol;
    let t = ((p.x - e.p1.x) * dx + (p.y - e.p1.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (e.p1.x + t * dx), p.y - (e.p1.y + t * dy)) <= tol;
  }
  if (e.t === 'arc') {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    if (Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - r) > tol) return false;
    const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const ap = Math.atan2(p.y - e.c.y, p.x - e.c.x);
    const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let s = norm(a2 - a1), q = norm(ap - a1);
    if (e.dir === false) { s = Math.PI * 2 - s; q = Math.PI * 2 - q; }
    return q <= s + 1e-9;
  }
  return false;
}

/** Средняя точка ребра (для дуги — на дуге). */
export function midOfElem(e) {
  if (!e || !e.p1 || !e.p2) return null;
  if (e.t === 'arc' && e.c) {
    const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let sw = norm(a2 - a1);
    if (e.dir === false) sw = sw - Math.PI * 2;
    const am = a1 + sw / 2;
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    return { x: e.c.x + r * Math.cos(am), y: e.c.y + r * Math.sin(am) };
  }
  return { x: (e.p1.x + e.p2.x) / 2, y: (e.p1.y + e.p2.y) / 2 };
}

/* ------------------------------------------------------------------ *
 *  Цепочки рёбер
 * ------------------------------------------------------------------ */

/**
 * Цепочки рёбер по обходу (без разделения на грани).
 * Каждая цепочка — максимальная непрерывная последовательность рёбер,
 * связанных общими концами.
 * @returns {Array<{elems:Array, idx:number[], closed:boolean}>}
 */
export function splitChains(elems, tol = DEFAULT_TOL) {
  const list = elems || [];
  const n = list.length;
  const used = new Array(n).fill(false);
  const chains = [];
  const same = (a, b) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const e0 = list[i];
    if (e0.t === 'circle') {
      used[i] = true;
      chains.push({ elems: [e0], idx: [i], closed: true });
      continue;
    }
    const idx = [i];
    used[i] = true;
    const start = e0.p1;
    let end = e0.p2;
    let closed = false;
    for (let guard = 0; guard < n + 2; guard++) {
      if (same(end, start)) { closed = true; break; }
      let next = -1, flip = false;
      for (let j = 0; j < n; j++) {
        if (used[j]) continue;
        const o = list[j];
        if (o.t === 'circle') continue;
        if (same(o.p1, end)) { next = j; break; }
        if (same(o.p2, end)) { next = j; flip = true; break; }
      }
      if (next < 0) break;
      used[next] = true;
      idx.push(next);
      const o = list[next];
      end = flip ? o.p1 : o.p2;
    }
    chains.push({ elems: idx.map(k => list[k]), idx, closed });
  }
  return chains;
}

/**
 * Разбить замкнутую цепочку обхода на грани: наружный периметр и ВЫЕМКИ
 * (вырезы, врезанные в сторону детали — «U-образные» ленты, обход которых
 * входит в обход периметра и возвращается обратно).
 *
 * Признаки выемки (проверено на MEBCOM1221.01.03, где вырез врезан в верхнюю
 * сторону и занимает элементы 5..9):
 *   • подцепочка не замкнута сама;
 *   • оба её конца лежат на рёбрах ВНЕ подцепочки (вход в выемку и выход);
 *   • промежуточные вершины лежат строго ВНУТРИ детали (у наружного
 *     периметра вершины лежат на границе);
 *   • площадь выемки — меньше половины площади детали.
 *
 * @param {object|Array} chain замкнутая цепочка рёбер ({elems, idx} или массив)
 * @returns {Array<{elems:Array, idx:number[], notch:boolean}>}
 */
/**
 * Вершины обхода цепочки (с учётом «перевёрнутых» рёбер: в выемке БАЗИС
 * рёбра хранятся в своём направлении, а в обход входят в обратном).
 * Возвращает n+1 вершин: начала рёбер + конец последнего.
 */
export function chainVerts(chain) {
  const out = [];
  if (!chain || !chain.length) return out;
  let prevEnd = null;
  for (const e of chain) {
    if (!e || !e.p1 || !e.p2) continue;
    let start = e.p1, end = e.p2;
    if (prevEnd) {
      const d1 = Math.hypot(prevEnd.x - e.p1.x, prevEnd.y - e.p1.y);
      const d2 = Math.hypot(prevEnd.x - e.p2.x, prevEnd.y - e.p2.y);
      if (d1 <= DEFAULT_TOL) { start = e.p1; end = e.p2; }
      else if (d2 <= DEFAULT_TOL) { start = e.p2; end = e.p1; }
    }
    out.push(start);
    prevEnd = end;
  }
  if (out.length && prevEnd) out.push(prevEnd);
  return out;
}

/** Площадь многоугольника по вершинам (замкнутая). */
export function polyAreaOf(verts) {
  let s = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i], b = verts[(i + 1) % verts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * Разбить замкнутую цепочку обхода на грани: наружный периметр и ВЫЕМКИ
 * (вырезы, врезанные в сторону детали — «U-образные» ленты, обход которых
 * входит в обход периметра и возвращается обратно).
 *
 * Признаки выемки (проверено на MEBCOM1221.01.03, где вырез врезан в верхнюю
 * сторону и занимает элементы 5..9):
 *   • подцепочка не замкнута сама;
 *   • оба её конца лежат на рёбрах ВНЕ подцепочки (вход в выемку и выход);
 *   • выемка «ныряет» внутрь детали (её рёбра уходят в глубину);
 *   • площадь остатка = площадь детали − площадь выемки.
 *
 * @param {object|Array} chain замкнутая цепочка рёбер ({elems, idx} или массив)
 * @returns {Array<{elems:Array, idx:number[], notch:boolean}>}
 */
export function splitNotches(chain) {
  const elems = Array.isArray(chain) ? chain : (chain.elems || []);
  const srcIdx = Array.isArray(chain) ? elems.map((_, i) => i) : (chain.idx || elems.map((_, i) => i));
  const n = elems.length;
  if (n < 3) return [{ elems, idx: srcIdx, notch: false }];
  const vertsAll = chainVerts(elems);
  const areaAll = polyAreaOf(vertsAll);
  const cands = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sub = elems.slice(i, j + 1);
      const vSub = chainVerts(sub);
      if (vSub.length < 2) continue;
      const a = vSub[0], b = vSub[vSub.length - 1];
      // сама замкнута — это не выемка, а целый периметр (например, круглый вырез)
      if (Math.hypot(a.x - b.x, a.y - b.y) <= DEFAULT_TOL) continue;
      // оба конца — на рёбрах вне подцепочки (вход в выемку и выход)
      let inA = false, inB = false;
      for (let k = 0; k < n; k++) {
        if (k >= i && k <= j) continue;
        if (!inA && pointOnElem(a, elems[k])) inA = true;
        if (!inB && pointOnElem(b, elems[k])) inB = true;
      }
      if (!inA || !inB) continue;
      const areaSub = Math.abs(polyAreaOf(vSub));
      if (Math.abs(areaAll) > 0 && areaSub > Math.abs(areaAll) * 0.5) continue;
      // остаток цепочки — область детали БЕЗ выемки
      const rest = [];
      for (let k = 0; k < n; k++) if (k < i || k > j) rest.push(elems[k]);
      if (rest.length < 2) continue;
      const polyRest = chainVerts(rest);
      const areaRest = polyAreaOf(polyRest);
      const tolArea = Math.max(Math.abs(areaAll) * 0.05, 200);
      if (Math.abs(areaRest - (areaAll - polyAreaOf(vSub))) > tolArea) continue;
      // выемка «ныряет» внутрь: её рёбра уходят в глубину детали
      if (!pointInPoly(vSub[1], polyRest)) continue;
      if (!pointInPoly(vSub[vSub.length - 2], polyRest)) continue;
      cands.push({ i, j, len: j - i + 1 });
    }
  }
  if (!cands.length) return [{ elems, idx: srcIdx, notch: false }];
  // берём максимальные непересекающиеся выемки
  cands.sort((a, b) => b.len - a.len);
  const taken = new Array(n).fill(false);
  const notches = [];
  for (const c of cands) {
    let ok = true;
    for (let k = c.i; k <= c.j; k++) if (taken[k]) { ok = false; break; }
    if (!ok) continue;
    for (let k = c.i; k <= c.j; k++) taken[k] = true;
    notches.push(c);
  }
  // остаток — наружный периметр
  const rest = [], restIdx = [];
  for (let k = 0; k < n; k++) if (!taken[k]) { rest.push(elems[k]); restIdx.push(srcIdx[k]); }
  const out = [];
  if (rest.length) out.push({ elems: rest, idx: restIdx, notch: false });
  notches.sort((a, b) => a.i - b.i);
  for (const c of notches) {
    out.push({
      elems: elems.slice(c.i, c.j + 1),
      idx: srcIdx.slice(c.i, c.j + 1),
      notch: true
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 *  ГРАНИ детали
 * ------------------------------------------------------------------ */

/** Номер грани БАЗИС: 0 (наружный) → -1, 1 (первый вырез) → 0, … */
export function bazisCutIndex(loop) {
  return loop == null ? -1 : (loop <= 0 ? -1 : loop - 1);
}

/** Обратное преобразование: cutIndex БАЗИС → номер грани. */
export function loopOfCutIndex(cutIndex) {
  const ci = Number(cutIndex);
  if (!Number.isFinite(ci) || ci < 0) return 0;
  return ci + 1;
}

/**
 * ГРАНИ детали (как в БАЗИС): наружный периметр (cutIndex=-1) и периметры
 * вырезов (cutIndex=0,1,…).
 * @param {object} contour контур детали (плоский список БАЗИС или вложенный)
 * @returns {Array<{loop:number, cutIndex:number, ccw:boolean, elems:Array, idx:number[]}>}
 */
export function faceLoops(contour) {
  const chains = splitChains((contour && contour.elems) || []);
  const faces = [];
  for (const ch of chains) {
    if (ch.elems.some(e => e && e.t === 'list')) {          // вложенная структура
      for (const sub of faceLoops({ elems: ch.elems })) faces.push(sub);
      continue;
    }
    const parts = ch.closed ? splitNotches(ch) : [{ elems: ch.elems, idx: ch.idx, notch: false }];
    for (const p of parts) faces.push({ ...p, closed: ch.closed });
  }
  return faces.map((f, i) => ({
    loop: i,
    cutIndex: bazisCutIndex(i),
    ccw: signedArea(f.elems) >= 0,
    elems: f.elems,
    idx: f.idx || []
  }));
}

/**
 * ГРАНИ детали панели — источник правды: cutIndex самих кромок
 * (БАЗИС: -1 = наружный периметр, 0,1,… = вырезы).
 * Элементы без кромок относятся к грани по касанию (общий конец/общая точка);
 * если грань определить не удалось — по геометрии (faceLoops).
 *
 * @param {object} panel панель детали (contour + butts)
 * @returns {Array<{loop:number, cutIndex:number, elems:Array, idx:number[]}>}
 */
export function facesOfPanel(panel) {
  const contour = (panel && panel.contour) || null;
  const elems = (contour && contour.elems) || [];
  const butts = (panel && panel.butts) || [];
  const byCut = new Map();
  for (const b of butts) {
    const g = Number(b.elem);
    if (!Number.isFinite(g)) continue;
    const ci = b.cutIndex != null ? Number(b.cutIndex) : -1;
    if (!byCut.has(ci)) byCut.set(ci, new Set());
    byCut.get(ci).add(g);
  }
  if (!byCut.size) return faceLoops(contour);

  const faces = [];
  const used = new Set();
  const order = [...byCut.keys()].sort((a, b) => a - b);
  for (const ci of order) {
    const idxs = [...byCut.get(ci)].sort((a, b) => a - b);
    idxs.forEach(i => used.add(i));
    faces.push({
      loop: loopOfCutIndex(ci),
      cutIndex: ci,
      elems: idxs.map(i => elems[i]).filter(Boolean),
      idx: idxs
    });
  }
  // элементы без кромок — по геометрии: цепочка, касающаяся грани, входит в неё
  const chains = splitChains(elems);
  let nextCut = Math.max(...order) + 1;
  for (const ch of chains) {
    const rest = ch.idx.filter(i => !used.has(i));
    if (!rest.length) continue;
    // грань-кандидат: есть общий конец с ребром грани
    let best = -1;
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      const touch = f.elems.some(e => rest.some(i => {
        const o = elems[i];
        if (!o || !e) return false;
        return (nearPt(o.p1, e.p1) || nearPt(o.p1, e.p2) || nearPt(o.p2, e.p1) || nearPt(o.p2, e.p2));
      }));
      if (touch) { best = fi; break; }
    }
    if (best >= 0) {
      for (const i of rest) {
        faces[best].idx.push(i);
        faces[best].elems.push(elems[i]);
      }
      rest.forEach(i => used.add(i));
    } else {
      // отдельный контур без кромок — новая грань
      faces.push({
        loop: faces.length,
        cutIndex: nextCut++,
        elems: rest.map(i => elems[i]),
        idx: rest.slice()
      });
      rest.forEach(i => used.add(i));
    }
  }
  faces.forEach((f, i) => { f.loop = i; });
  return faces;
}

/**
 * Привязать кромки панели к ГРАНИ и ребру.
 * Кромка в БАЗИС: elem — индекс ребра в плоском списке <contour>,
 * cutIndex — номер грани (-1 = наружный периметр, 0,1,… = вырезы).
 * @param {object} panel панель детали (contour + butts)
 * @returns {Array<{butt:object, loop:number, local:number, global:number, elem:object}>}
 */
export function bindButts(panel) {
  const faces = facesOfPanel(panel);
  const byGlobal = new Map();
  for (const f of faces) {
    f.idx.forEach((g, local) => byGlobal.set(g, { loop: f.loop, local, face: f }));
  }
  const out = [];
  for (const b of ((panel && panel.butts) || [])) {
    const g = Number(b.elem);
    const hit = byGlobal.get(g);
    const loop = hit ? hit.loop : loopOfCutIndex(b.cutIndex);
    out.push({
      butt: b,
      loop,
      local: hit ? hit.local : -1,
      global: g,
      elem: hit ? hit.face.elems[hit.local] : null,
      mismatch: !hit || (b.cutIndex != null && bazisCutIndex(loop) !== Number(b.cutIndex))
    });
  }
  return out;
}

/** Кромки, сгруппированные по граням (для панели «Кромки»). */
export function buttsByLoop(panel) {
  const groups = [];
  for (const b of bindButts(panel)) {
    let g = groups.find(x => x.loop === b.loop);
    if (!g) { g = { loop: b.loop, items: [] }; groups.push(g); }
    g.items.push(b);
  }
  groups.sort((a, b) => a.loop - b.loop);
  return groups;
}

/** Название грани для интерфейса: «Наружный периметр» / «Вырез 1» / … */
export function loopTitle(loop) {
  if (loop === 0) return 'Наружный периметр';
  return 'Вырез ' + loop;
}

/* ------------------------------------------------------------------ *
 *  Вспомогательное: контуры панели в нашей модели и плоский список
 * ------------------------------------------------------------------ */

/**
 * Контуры панели в едином виде.
 * • вложенная структура (наружный + {t:'list'}) — как в нашей модели;
 * • ПЛОСКИЙ список (как в файле БАЗИС) — делится на замкнутые цепочки.
 * @returns {Array<{loop:number, ccw:boolean, elems:Array, idx?:number[]}>}
 */
export function panelLoops(panel) {
  const c = (panel && panel.contour) || null;
  const elems = (c && c.elems) || [];
  if (elems.some(e => e && e.t === 'list')) {
    const out = [];
    // порядок — как в БАЗИС: сначала НАРУЖНЫЙ периметр, затем вырезы по порядку
    const walk = (cont, nested) => {
      const flat = [];
      const inner = [];
      for (const e of (cont.elems || [])) {
        if (e && e.t === 'list') inner.push(e.contour);
        else flat.push(e);
      }
      if (flat.length) out.push({ ccw: cont.ccw !== false, elems: flat, nested });
      for (const nc of inner) walk(nc, true);
    };
    walk(c, false);
    return out.map((l, i) => ({ ...l, loop: i }));
  }
  return splitChains(elems).map((l, i) => ({ ...l, loop: i }));
}

/**
 * Развернуть контуры в ПЛОСКИЙ список элементов (порядок БАЗИС) и карту индексов.
 * Если у контура есть idx (исходные индексы в плоском файле БАЗИС) — берутся они,
 * иначе индексы назначаются по порядку (выгрузка вложенной структуры).
 * @returns {{elems:Array, map:Array<{loop:number, local:number, global:number}>}}
 */
export function flattenLoops(loops) {
  const elems = [];
  const map = [];
  let counter = 0;
  for (const l of loops || []) {
    l.elems.forEach((e, local) => {
      const global = (l.idx && l.idx.length === l.elems.length) ? l.idx[local] : counter;
      map.push({ loop: l.loop, local, global });
      elems.push(e);
      counter = Math.max(counter + 1, global + 1);
    });
  }
  return { elems, map };
}

