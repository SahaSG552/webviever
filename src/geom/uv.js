// src/geom/uv.js — планарная UV-развёртка BREP-панели (в миллиметрах).
// Чистый модуль без three.js: на входе — аксессор позиций неиндексированной
// геометрии (у каждого треугольника свои 3 вершины), на выходе — Float32Array.

/**
 * UV в мм: пласти (нормаль ±Z) — планарная проекция (x, y) в ЛСК панели;
 * торцы и стенки вырезов — (x + y, z), полоса вдоль ребра. Материал панели
 * несёт текстуру с repeat = 1/размер полотна, поэтому UV — в миллиметрах,
 * как у ExtrudeGeometry. Без атрибута uv текстура не сэмплировалась вовсе:
 * вся панель закрашивалась одним текселем.
 *
 * @param {{count:number, getX:(i:number)=>number, getY:(i:number)=>number, getZ:(i:number)=>number}} pos
 * @returns {Float32Array} 2 × count
 */
export function planarUv(pos) {
  const n = pos.count;
  const uv = new Float32Array(n * 2);
  for (let t = 0; t + 2 < n; t += 3) {
    const ax = pos.getX(t), ay = pos.getY(t), az = pos.getZ(t);
    const ux = pos.getX(t + 1) - ax, uy = pos.getY(t + 1) - ay, uz = pos.getZ(t + 1) - az;
    const vx = pos.getX(t + 2) - ax, vy = pos.getY(t + 2) - ay, vz = pos.getZ(t + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    const face = len > 0 && Math.abs(nz) / len > 0.9;
    for (let k = t; k < t + 3; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      if (face) { uv[k * 2] = x; uv[k * 2 + 1] = y; }
      else { uv[k * 2] = x + y; uv[k * 2 + 1] = z; }
    }
  }
  return uv;
}
