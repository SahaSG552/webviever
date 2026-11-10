// Кадры граней панели: 2D-координаты режима чертежа в локальных координатах панели (мм).
// Большие грани (top/bottom) — абсолютные X,Y панели: данные скетча общие для обеих сторон,
// «со спины» зеркалит только камера (right = −X). Торцы — от bbox, только просмотр.
export function frames(thk, box) {
  const t = Math.abs(thk) || 16;
  const x0 = box ? box.x0 : 0, y0 = box ? box.y0 : 0;
  const x1 = box ? box.x1 : 0, y1 = box ? box.y1 : 0;
  const V = (x, y, z) => ({ x, y, z });
  const mk = (face, o, u, v, n, editable) => ({ face, o, u, v, n, editable });
  return {
    top: mk('top', V(0, 0, t), V(1, 0, 0), V(0, 1, 0), V(0, 0, 1), true),
    bottom: mk('bottom', V(0, 0, 0), V(1, 0, 0), V(0, 1, 0), V(0, 0, -1), true),
    left: mk('left', V(x0, y0, 0), V(0, 1, 0), V(0, 0, 1), V(-1, 0, 0), false),
    right: mk('right', V(x1, y0, 0), V(0, -1, 0), V(0, 0, 1), V(1, 0, 0), false),
    front: mk('front', V(x0, y0, 0), V(1, 0, 0), V(0, 0, 1), V(0, -1, 0), false),
    back: mk('back', V(x1, y1, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0), false)
  };
}

export function faceOfNormal(n) {
  const ax = Math.abs(n.x || 0), ay = Math.abs(n.y || 0), az = Math.abs(n.z || 0);
  if (az >= ax && az >= ay) return (n.z || 0) >= 0 ? 'top' : 'bottom';
  if (ax >= ay) return (n.x || 0) >= 0 ? 'right' : 'left';
  return (n.y || 0) >= 0 ? 'back' : 'front';
}

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

export function to2d(frame, p) {
  const dx = p.x - frame.o.x, dy = p.y - frame.o.y, dz = p.z - frame.o.z;
  return {
    x: dx * frame.u.x + dy * frame.u.y + dz * frame.u.z,
    y: dx * frame.v.x + dy * frame.v.y + dz * frame.v.z
  };
}

export function to3d(frame, p) {
  return {
    x: frame.o.x + frame.u.x * p.x + frame.v.x * p.y,
    y: frame.o.y + frame.u.y * p.x + frame.v.y * p.y,
    z: frame.o.z + frame.u.z * p.x + frame.v.z * p.y
  };
}

export function frameOf(framesMap, face) {
  return framesMap[face] || framesMap.top;
}
