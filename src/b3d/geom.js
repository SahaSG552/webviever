// src/b3d/geom.js — слой 3: бинарные блобы → примитивы геометрии (контур/профиль).
//
// Формат блоба (проверено на Test.b3d 811/827, MEBCOM1217 5189/6035):
//   u32 count (по смещению 0; длина блоба уже срезана parseRecords при чтении type 7)
//   далее примитивы:
//     0x10 line   : 4×f64 x1,y1,x2,y2                    (33 Б)
//     0x12 arc    : 6×f64 cx,cy,x1,y1,x2,y2 + dir-байт    (50 Б); РАДИУСА В БЛОБЕ НЕТ —
//                   выводится из центра и p1 (primRadius)
//     0x11|0x13|0x14 circle : 3×f64 cx,cy,r              (25 Б)
//   f64 — little-endian (DataView.getFloat64). Неизвестный тег / обрыв / счётчик вне
//   1..200000 → блоб не геометрия (null). Лишние байты после count примитивов — игнор
//   (у части блобов Test.b3d хвост есть; не влияет на примитивы).
//
// Примечание: parseRecords кладёт в raw и тела строк (type 6, UTF-16LE) — интерфейс
// Расширен против исходного плана; decodeBlob такие тела честно отбракует (count/теги не совпадут).
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

const COUNT_MAX = 200000;   // счётчик примитивов больше — данные разъехались
const EPS = 0.01;           // допуск на координаты (мм)

/**
 * Блоб → примитивы или null.
 * Prim: { t:'line', x1,y1,x2,y2 }
 *     | { t:'arc',  cx,cy,x1,y1,x2,y2, dir:boolean, r }
 *     | { t:'circle', cx,cy,r }
 */
export function decodeBlob(raw) {
  if (!raw || raw.length < 4) return null;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = view.getUint32(0, true);
  if (count < 1 || count > COUNT_MAX) return null;
  const prims = [];
  let p = 4;
  for (let i = 0; i < count; i++) {
    if (p >= raw.length) return null;
    const tag = raw[p];
    if (tag === 0x10) {                                    // line
      if (p + 33 > raw.length) return null;
      prims.push({
        t: 'line',
        x1: view.getFloat64(p + 1, true), y1: view.getFloat64(p + 9, true),
        x2: view.getFloat64(p + 17, true), y2: view.getFloat64(p + 25, true),
      });
      p += 33;
    } else if (tag === 0x12) {                             // arc
      if (p + 50 > raw.length) return null;
      const cx = view.getFloat64(p + 1, true), cy = view.getFloat64(p + 9, true);
      const x1 = view.getFloat64(p + 17, true), y1 = view.getFloat64(p + 25, true);
      prims.push({
        t: 'arc', cx, cy, x1, y1,
        x2: view.getFloat64(p + 33, true), y2: view.getFloat64(p + 41, true),
        dir: raw[p + 49] !== 0,
        r: Math.hypot(x1 - cx, y1 - cy),                   // радиус только из центра и p1
      });
      p += 50;
    } else if (tag === 0x11 || tag === 0x13 || tag === 0x14) {  // circle
      if (p + 25 > raw.length) return null;
      prims.push({
        t: 'circle',
        tag,                                                     // направление: 0x14 → ccw=1, 0x11 → ccw=0 (REA 21.12)
        cx: view.getFloat64(p + 1, true), cy: view.getFloat64(p + 9, true),
        r: view.getFloat64(p + 17, true),
      });
      p += 25;
    } else {
      return null;                                         // неизвестный тег — не геометрия
    }
  }
  return prims;
}

/** Начальная точка примитива (у окружности — центр, она замкнута сама на себя). */
function pStart(pr) {
  return pr.t === 'circle' ? { x: pr.cx, y: pr.cy } : { x: pr.x1, y: pr.y1 };
}

/** Конечная точка примитива. */
function pEnd(pr) {
  return pr.t === 'circle' ? { x: pr.cx, y: pr.cy } : { x: pr.x2, y: pr.y2 };
}

/**
 * Габарит последовательности примитивов { x0, y0, x1, y1 }:
 * линии — по концам; дуги — центр и концы (истинный габарит самой дуги может быть
 * больше, это консервативная оценка по брифу); окружности — c±r.
 */
export function primExtent(prims) {
  if (!prims || prims.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = (x, y) => {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (const pr of prims) {
    if (pr.t === 'circle') {
      put(pr.cx - pr.r, pr.cy - pr.r);
      put(pr.cx + pr.r, pr.cy + pr.r);
    } else if (pr.t === 'arc') {
      put(pr.cx, pr.cy); put(pr.x1, pr.y1); put(pr.x2, pr.y2);
    } else {
      put(pr.x1, pr.y1); put(pr.x2, pr.y2);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Последняя точка цепочки = первой (допуск 0.01). Одиночная окружность — замкнута. */
export function primPathClosed(prims) {
  if (!prims || prims.length === 0) return false;
  const a = pStart(prims[0]);
  const b = pEnd(prims[prims.length - 1]);
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
}

/** Допуск стыковки концов (как contour.js → CHAIN_TOL). */
const JOIN_TOL = 0.25;

const nearPt = (a, b) => Math.abs(a.x - b.x) <= JOIN_TOL && Math.abs(a.y - b.y) <= JOIN_TOL;

/**
 * Замкнут ли набор примитивов — ПОРЯДОК В BLOB'Е МОЖЕТ БЫТЬ ПРОИЗВОЛЬНЫМ.
 *
 * Замерено на АР270-2: сечение выемки («Выемка G=8») лежит в blob'е вперемешку
 * (дуга-угол → прямая → …), концы стыкуются только при развороте примитивов.
 * Прежняя проверка (первый конец = последнему) такой контур не признавала
 * замкнутым ⇒ сечение отбрасывалось ⇒ выемка выпадала из «выборки» (viborka).
 *
 * Собираем цепочку по концам (как contour.js → chainElems): при совпадении
 * конца с НАЧАЛОМ другого примитива — разворот не нужен, с КОНЦОМ — примитив
 * разворачивается. Замкнута цепочка, если в неё вошли все примитивы и её
 * последний конец совпал с началом первого.
 */
export function primsClosedLoop(prims) {
  if (!prims || prims.length === 0) return false;
  const items = [];
  for (const pr of prims) {
    if (pr.t === 'circle') return prims.length === 1; // круг замкнут сам; в смеси — не контур
    items.push(pr);
  }
  const used = new Array(items.length).fill(false);
  used[0] = true;
  let cur = pEnd(items[0]);
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 1; i < items.length; i++) {
      if (used[i]) continue;
      const s = pStart(items[i]);
      const t = pEnd(items[i]);
      if (nearPt(cur, s)) { used[i] = true; cur = t; grew = true; }
      else if (nearPt(cur, t)) { used[i] = true; cur = s; grew = true; }
    }
  }
  if (used.some((u) => !u)) return false; // остались несвязанные примитивы
  return nearPt(cur, pStart(items[0]));
}

/** Радиус дуги из центра и p1 (в блобе радиуса нет). */
export function primRadius(arc) {
  return Math.hypot(arc.x1 - arc.cx, arc.y1 - arc.cy);
}
