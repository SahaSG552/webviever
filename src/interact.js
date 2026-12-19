/**
 * interact.js — чистая логика интерактива канваса (§render3d-plan R2).
 *
 * Здесь только решения, без DOM/three-сцены: рамка выбора (окно/пересечение),
 * порог драга, политика hover. three.js нужен только для проекции габарита
 * узла на экран (projectNodeToScreen) — работает и в node-тестах.
 *
 * Конвенция рамки (как в CAD):
 *   • слева-направо — «окно»: выбираются узлы, ЦЕЛИКОМ попавшие в рамку;
 *   • справа-налево — «пересечение»: достаточно пересечь рамку.
 */

// ─────────────────────────── рамка выбора ───────────────────────────

/**
 * Нормализованная рамка + режим по направлению драга.
 * @returns {{x0:number,y0:number,x1:number,y1:number,window:boolean}}
 */
export function marqueeRect(x0, y0, x1, y1) {
  return {
    x0: Math.min(x0, x1), y0: Math.min(y0, y1),
    x1: Math.max(x0, x1), y1: Math.max(y0, y1),
    window: x1 >= x0, // слева-направо — окно
  };
}

// ─────────────────────────── проекция габарита ───────────────────────────

// three-классы подключаются один раз из main.js (setMathClasses), чтобы модуль
// оставался тестируемым без three-сцены.
let _Box3 = null, _Vector3 = null;
export function setMathClasses(Box3, Vector3) { _Box3 = Box3; _Vector3 = Vector3; }

/**
 * Спроецировать габарит узла на экран (8 углов AABB).
 */
export function projectNodeBounds(obj, camera, w, h) {
  if (!obj || !_Box3 || !_Vector3) return null;
  const box = new _Box3();
  try { box.expandByObject(obj); } catch { return null; }
  if (box.isEmpty()) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const v = new _Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    v.project(camera);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Выпуклая оболочка 2D-точек (монотонная цепь) — проекция бокса на экран
 * выпукла, поэтому оболочки достаточно для точного теста «рамка ∩ фигура».
 */
export function convexHull2D(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const p of pts) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  const hi = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}

/** Пересечение выпуклого многоугольника и AABB-рамки (SAT). */
export function polyIntersectsRect(poly, rect) {
  if (!poly || poly.length < 3) return false;
  const rectPts = [[rect.x0, rect.y0], [rect.x1, rect.y0], [rect.x1, rect.y1], [rect.x0, rect.y1]];
  const axes = [[1, 0], [0, 1]];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const nx = b[1] - a[1], ny = a[0] - b[0];
    const len = Math.hypot(nx, ny);
    if (len > 1e-9) axes.push([nx / len, ny / len]);
  }
  for (const [ax, ay] of axes) {
    let pMin = Infinity, pMax = -Infinity, rMin = Infinity, rMax = -Infinity;
    for (const [x, y] of poly) { const v = x * ax + y * ay; if (v < pMin) pMin = v; if (v > pMax) pMax = v; }
    for (const [x, y] of rectPts) { const v = x * ax + y * ay; if (v < rMin) rMin = v; if (v > rMax) rMax = v; }
    if (pMax < rMin || rMax < pMin) return false;
  }
  return true;
}

/** Все точки многоугольника внутри рамки (режим «окно»). */
function polyInsideRect(poly, rect) {
  for (const [x, y] of poly) {
    if (x < rect.x0 || x > rect.x1 || y < rect.y0 || y > rect.y1) return false;
  }
  return true;
}

/**
 * Экранная проекция узла ЦЕЛИКОМ В 3D: для каждого меша/линии узла берём
 * углы его ЛОКАЛЬНОГО boundingBox, переводим в мир (matrixWorld) и на экран,
 * строим выпуклую оболочку. Раньше брался мировой AABB всего поддерева:
 * у повёрнутой/тонкой панели и у группы он давал огромный экранный
 * прямоугольник ⇒ рамка «пересечение» ловила объекты в пустоте.
 * @param {Array|Object} objs объект или массив объектов three с geometry
 * @returns {Array<Array<[number,number]>>} многоугольники в CSS-пикселях
 */
export function projectObjectsPolys(objs, camera, w, h) {
  if (!_Vector3) return [];
  const list = Array.isArray(objs) ? objs : [objs];
  const v = new _Vector3();
  const polys = [];
  for (const o of list) {
    if (!o || !o.geometry) continue;
    const g = o.geometry;
    if (!g.boundingBox && typeof g.computeBoundingBox === 'function') g.computeBoundingBox();
    const bb = g.boundingBox;
    if (!bb || bb.isEmpty()) continue;
    if (typeof o.updateWorldMatrix === 'function') o.updateWorldMatrix(true, false);
    const pts = [];
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z);
      v.applyMatrix4(o.matrixWorld);
      v.project(camera);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
      pts.push([(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h]);
    }
    if (pts.length >= 3) polys.push(convexHull2D(pts));
  }
  return polys;
}

/**
 * Выбрать uid'ы по рамке.
 * @param {Array<{uid:string, b?:{minX,minY,maxX,maxY}, polys?:number[][][]}>} entries
 * @param {{x0,y0,x1,y1,window}} rect рамка (marqueeRect)
 * @param {boolean} additive добавлять к уже выбранному (Ctrl/Shift)
 * @param {Array<string>} current текущий выбор
 * @returns {string[]} новый список uid'ов
 */
export function selectByMarquee(entries, rect, additive, current) {
  const picked = [];
  for (const e of entries) {
    let hit = false;
    if (Array.isArray(e.polys) && e.polys.length) {
      hit = rect.window
        ? e.polys.every((p) => polyInsideRect(p, rect))
        : e.polys.some((p) => polyIntersectsRect(p, rect));
    } else {
      const b = e.b;
      if (!b) continue;
      const inside = b.minX >= rect.x0 && b.maxX <= rect.x1 && b.minY >= rect.y0 && b.maxY <= rect.y1;
      const intersects = b.minX <= rect.x1 && b.maxX >= rect.x0 && b.minY <= rect.y1 && b.maxY >= rect.y0;
      hit = rect.window ? inside : intersects;
    }
    if (hit) picked.push(e.uid);
  }
  if (!additive) return picked;
  const out = [...new Set([...(current || []).map(String), ...picked])];
  return out;
}

// ─────────────────────────── hover-политика ───────────────────────────

/**
 * Можно ли показывать prehighlight в текущем состоянии ввода.
 * @param {object} s флаги состояния ({ sketchMode, edgeBrush, edgePickerActive,
 *   furnPlacerActive, buttons, marquee, elasticBlockSelect, actionOpen })
 */
/**
 * Ключ кэша hover-пикинга (perf3d(b)): пиксель + подпись камеры + версия сцены.
 * Пока ключ не изменился — повторный пик не нужен (рейкаст/GPU-проход дорог
 * на сценах в тысячи мешей, а курсор и сцена при этом стоят).
 */
export function hoverPickKey(x, y, camSig, sceneVer) {
  return `${x | 0},${y | 0}|${camSig || ''}|${sceneVer | 0}`;
}

/** Нужен ли новый пик при данном ключе (vs прошлый). */
export function hoverPickNeeded(lastKey, key) {
  return lastKey !== key;
}

export function hoverAllowed(s) {
  if (!s) return false;
  if (s.sketchMode || s.edgeBrush || s.edgePickerActive || s.furnPlacerActive) return false;
  if (s.marquee || s.elasticBlockSelect) return false;
  if (s.actionOpen) return false; // интерактивный Action — маркер скрипта, не hover
  if (s.buttons) return false; // зажатая кнопка — драг/орбита
  return true;
}
