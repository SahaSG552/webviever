const TAU = 2 * Math.PI;
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function dedupe(points) {
  const out = [];
  for (const p of points) {
    const q = { x: p.x, y: p.y };
    if (!out.length || d2(out[out.length - 1], q) > 1e-9) out.push(q);
  }
  return out;
}

function circle3(a, b, c) {
  const ax = a.x, ay = a.y, bx = b.x, by = b.y, cx = c.x, cy = c.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const cen = { x: ux, y: uy };
  return { c: cen, r: d2(cen, a) };
}

function arcThrough(a, b, cir) {
  const a1 = Math.atan2(a.y - cir.c.y, a.x - cir.c.x);
  let a2 = Math.atan2(b.y - cir.c.y, b.x - cir.c.x);
  let dir = true;
  const cross = (b.x - a.x) * (a.y - cir.c.y) - (b.y - a.y) * (a.x - cir.c.x);
  dir = cross >= 0;
  if (dir) while (a2 <= a1 + 1e-12) a2 += TAU;
  else while (a2 >= a1 - 1e-12) a2 -= TAU;
  return { type: 'arc', c: { ...cir.c }, r: cir.r, a1, a2, dir };
}

export function fitArcs(points, closed = false, tol = 0.1) {
  const pts = dedupe(points || []);
  if (pts.length < 2) return [];
  if (closed && pts.length > 2 && d2(pts[0], pts[pts.length - 1]) > 1e-9) pts.push({ ...pts[0] });
  const out = [];
  let i = 0;
  while (i < pts.length - 1) {
    if (i + 2 >= pts.length) {
      out.push({ type: 'line', a: { ...pts[i] }, b: { ...pts[i + 1] } });
      i++;
      continue;
    }
    const cir = circle3(pts[i], pts[i + 1], pts[i + 2]);
    if (!cir || !isFinite(cir.r)) {
      out.push({ type: 'line', a: { ...pts[i] }, b: { ...pts[i + 1] } });
      i++;
      continue;
    }
    let j = i + 2;
    while (j + 1 < pts.length && Math.abs(d2(pts[j + 1], cir.c) - cir.r) <= tol) j++;
    out.push(arcThrough(pts[i], pts[j], cir));
    i = j;
  }
  return out;
}
