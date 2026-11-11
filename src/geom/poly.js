/**
 * Проверяет, находится ли точка внутри многоугольника методом чередования лучей.
 * Для контура менее чем из трёх точек возвращает false.
 *
 * @param {{x: number, y: number}[]} pts Вершины многоугольника.
 * @param {number} x Координата X точки.
 * @param {number} y Координата Y точки.
 * @returns {boolean}
 */
export function pointInPolygon(pts, x, y) {
  if (!pts || pts.length < 3) return false;

  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
