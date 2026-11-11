/** Произведение кватернионов в формате [x,y,z,w]. */
export function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** Поворот 3D-вектора кватернионом [x,y,z,w]. */
export function quatRot(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

/** Сопряжённый кватернион (для единичного q — обратный поворот). */
export const quatConj = (q) => [-q[0], -q[1], -q[2], q[3]];

/** Кватернион-объект {x,y,z,w} → массив [x,y,z,w]. */
export const quatArr = (q) => (q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]);
