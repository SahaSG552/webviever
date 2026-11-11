// arc3.js — дуга по трём точкам (итерация 46).
//
// Дуга задана ТРЕМЯ точками: начало (p1), вершина на дуге (apex), конец (p2).
// Центр, радиус и направление — ПРОИЗВОДНЫЕ: пересчитываются при каждом
// изменении вершины. Это поведение «арка по 3 точкам» (AutoCAD ARC 3P,
// БАЗИС): тянешь вершину — концы стоят на месте, дуга пересчитывается; когда
// вершина пересекает хорду, дуга переходит в противоположную четверть
// (знак направления меняется) — это и есть «инверсия».
//
// Модуль — чистый ESM без `node:`-API и без DOM: работает и в браузере.

/**
 * Окружность через три точки.
 * @param {object} p1
 * @param {object} p2
 * @param {object} p3
 * @returns {{x:number,y:number,r:number}|null} null — точки коллинеарны
 */
export function circumcircle3(p1, p2, p3) {
  if (!p1 || !p2 || !p3) return null;
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p1.x * p1.x + p1.y * p1.y;
  const s2 = p2.x * p2.x + p2.y * p2.y;
  const s3 = p3.x * p3.x + p3.y * p3.y;
  const x = (s1 * (p2.y - p3.y) + s2 * (p3.y - p1.y) + s3 * (p1.y - p2.y)) / d;
  const y = (s1 * (p3.x - p2.x) + s2 * (p1.x - p3.x) + s3 * (p2.x - p1.x)) / d;
  return { x, y, r: Math.hypot(p1.x - x, p1.y - y) };
}

/**
 * Дуга по трём точкам: центр, радиус и направление обхода.
 *
 * Направление выбирается по знаку ориентации тройки (p1, apex, p2):
 * вершина по одну сторону хорды — обход против часовой, по другую — по
 * часовой. Отсюда же автоматическая инверсия: вершина перешла хорду —
 * направление обхода перевернулось, дуга стала противоположной четвертью.
 *
 * @param {object} p1 начало дуги
 * @param {object} apex вершина на дуге
 * @param {object} p2 конец дуги
 * @returns {{c:{x:number,y:number}, r:number, dir:boolean}|null}
 *   dir — true: обход против часовой; null — точки вырождены
 */
export function arcThrough3(p1, apex, p2) {
  const cc = circumcircle3(p1, apex, p2);
  if (!cc) return null;
  const cross = (apex.x - p1.x) * (p2.y - p1.y) - (apex.y - p1.y) * (p2.x - p1.x);
  if (Math.abs(cross) < 1e-9) return null;   // вершина на хорде — вырождено
  return { c: { x: cc.x, y: cc.y }, r: cc.r, dir: cross > 0 };
}

/**
 * Середина дуги — по направлению обхода (как `model.js → arcAngles`).
 *
 * ВАЖНО: угол сектора берётся ПОЛНЫМ (0..2π), а не «по короткой дуге»:
 * иначе у дуги больше 180° середина считалась бы на ДРУГОЙ половине
 * окружности — вершина дуги тогда не лежала бы на самой дуге.
 *
 * @param {object} c центр
 * @param {object} p1 начало
 * @param {object} p2 конец
 * @param {boolean} dir true — обход против часовой
 * @returns {{x:number,y:number}|null}
 */
export function arcMidPoint(c, p1, p2, dir) {
  if (!c || !p1 || !p2) return null;
  const r = Math.hypot(p1.x - c.x, p1.y - c.y);
  if (!(r > 1e-9)) return null;
  const TAU = Math.PI * 2;
  const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  let a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
  if (dir === false) { while (a2 >= a1 - 1e-12) a2 -= TAU; }
  else { while (a2 <= a1 + 1e-12) a2 += TAU; }
  const am = (a1 + a2) / 2;
  return { x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) };
}
