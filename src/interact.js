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
 * Выбрать uid'ы по рамке.
 * @param {Array<{uid:string, b:{minX,minY,maxX,maxY}}>} entries экранная геометрия узлов
 * @param {{x0,y0,x1,y1,window}} rect рамка (marqueeRect)
 * @param {boolean} additive добавлять к уже выбранному (Ctrl/Shift)
 * @param {Array<string>} current текущий выбор
 * @returns {string[]} новый список uid'ов
 */
export function selectByMarquee(entries, rect, additive, current) {
  const picked = [];
  for (const e of entries) {
    const b = e.b;
    if (!b) continue;
    const inside = b.minX >= rect.x0 && b.maxX <= rect.x1 && b.minY >= rect.y0 && b.maxY <= rect.y1;
    const intersects = b.minX <= rect.x1 && b.maxX >= rect.x0 && b.minY <= rect.y1 && b.maxY >= rect.y0;
    const hit = rect.window ? inside : intersects;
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
