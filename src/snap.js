/**
 * snap.js — привязки и smart track (§render3d-plan R5).
 *
 * Чистая логика, three.js передаётся параметрами (камера/векторы) — работает
 * в node-тестах и в браузере. Точки — массивы [x,y,z] в мировых координатах.
 *
 * Возможности:
 *   • collectSnapPoints — ключевые точки сцены: вершины контуров панелей,
 *     углы/центр габаритов прочих тел;
 *   • nearestSnap — магнит к точке в экранных пикселях;
 *   • trackCursor — smart track: выравнивание по вертикали/горизонтали экрана
 *     относительно пройденных точек (как в Rhino), с проекцией на плоскость
 *     драга;
 *   • orthoLockScreen — Shift-ограничение свободного драга доминирующей осью
 *     экрана;
 *   • snapAxisPoint — магнит точки, движущейся по оси, к проекциям снап-точек.
 */

/**
 * Вершины контура панели {ccw, elems} в локальной СК: концы элементов
 * (line/arc — p1/p2), у окружности — центр. Дубли соседних элементов
 * (общая вершина) схлопываются.
 */
export function contourVertices(contour) {
  const seen = new Set();
  const out = [];
  const put = (x, y, circle) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const key = Math.round(x * 1000) + ',' + Math.round(y * 1000) + (circle ? ',c' : '');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(circle ? { x, y, circle: true } : { x, y });
  };
  for (const e of (contour && contour.elems) || []) {
    if (!e) continue;
    if (e.t === 'circle') { if (e.c) put(e.c.x, e.c.y, true); continue; }
    if (e.p1) put(e.p1.x, e.p1.y);
    if (e.p2) put(e.p2.x, e.p2.y);
  }
  return out;
}

/** Ключевые точки узла сцены в мире. Возвращает массив { p:[x,y,z], kind }. */
export function collectSnapPoints(obj, THREE, opts = {}) {
  const out = [];
  const maxPts = opts.maxPoints || 6000;
  if (!obj || !THREE) return out;
  obj.traverse(o => {
    if (out.length >= maxPts) return;
    const n = o.userData && o.userData.node;
    if (!n || n.uid === undefined || n.uid === null) return;
    if (o.userData.op || o.userData.issue || o.userData.edge) return;
    const mesh = o.isMesh ? o : (o.children || []).find(c => c.isMesh);
    if (!mesh || !mesh.geometry) return;
    // вершины контура панели — самые полезные точки (передняя грань).
    // Контур в модели — {ccw, elems} (adapter/parse), НЕ массив точек:
    // раньше проверялся Array.isArray(contour) — ветка была мертва, и снап
    // шёл только по углам габарита.
    if (n.panel && n.panel.contour && Array.isArray(n.panel.contour.elems) && n.panel.contour.elems.length) {
      const verts = contourVertices(n.panel.contour);
      if (verts.length) {
        const thk = Math.abs(n.panel.thickness || 16);
        for (const c of verts) {
          for (const z of [0, thk]) {
            const w = o.localToWorld(new THREE.Vector3(c.x, c.y, z));
            out.push({ p: [w.x, w.y, w.z], kind: c.circle ? 'center' : 'vertex', uid: String(n.uid) });
          }
        }
        // середины сторон контура (последняя → первая замыкает контур)
        for (let i = 0; i < verts.length; i++) {
          const a = verts[i], b = verts[(i + 1) % verts.length];
          if (a.circle || b.circle) continue;
          for (const z of [0, thk]) {
            const w = o.localToWorld(new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, z));
            out.push({ p: [w.x, w.y, w.z], kind: 'midpoint', uid: String(n.uid) });
          }
        }
        return;
      }
    }
    // прочие тела: углы + центр габарита
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    if (!bb) return;
    const cn = String(n.uid);
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Vector3(
        (i & 1) ? bb.max.x : bb.min.x,
        (i & 2) ? bb.max.y : bb.min.y,
        (i & 4) ? bb.max.z : bb.min.z);
      o.localToWorld(c);
      out.push({ p: [c.x, c.y, c.z], kind: 'corner', uid: cn });
    }
    const cc = o.localToWorld(new THREE.Vector3().addVectors(bb.min, bb.max).multiplyScalar(0.5));
    out.push({ p: [cc.x, cc.y, cc.z], kind: 'center', uid: cn });
    // середины 12 рёбер + центры 6 граней габарита
    const pt = (x, y, z) => { const v = o.localToWorld(new THREE.Vector3(x, y, z)); return [v.x, v.y, v.z]; };
    const X = [bb.min.x, bb.max.x], Y = [bb.min.y, bb.max.y], Z = [bb.min.z, bb.max.z];
    const xm = (X[0] + X[1]) / 2, ym = (Y[0] + Y[1]) / 2, zm = (Z[0] + Z[1]) / 2;
    for (const y of Y) for (const z of Z) out.push({ p: pt(xm, y, z), kind: 'midpoint', uid: cn });
    for (const x of X) for (const z of Z) out.push({ p: pt(x, ym, z), kind: 'midpoint', uid: cn });
    for (const x of X) for (const y of Y) out.push({ p: pt(x, y, zm), kind: 'midpoint', uid: cn });
    for (const x of X) out.push({ p: pt(x, ym, zm), kind: 'center', uid: cn });
    for (const y of Y) out.push({ p: pt(xm, y, zm), kind: 'center', uid: cn });
    for (const z of Z) out.push({ p: pt(xm, ym, z), kind: 'center', uid: cn });
  });
  return out;
}

/** Мировая точка → экранные пиксели { x, y, depth } (вне экрана — null). */
export function worldToScreen(p, camera, w, h, THREE) {
  const v = new THREE.Vector3(p[0], p[1], p[2]).project(camera);
  if (v.z < -1 || v.z > 1) return null;
  return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, depth: v.z };
}

/** Ближайшая снап-точка к курсору (порог в пикселях). */
export function nearestSnap(worldPoint, pts, camera, w, h, tolPx, THREE) {
  const c = worldToScreen(worldPoint, camera, w, h, THREE);
  if (!c) return null;
  let best = null;
  for (const s of pts) {
    const sp = worldToScreen(s.p, camera, w, h, THREE);
    if (!sp) continue;
    const d = Math.hypot(sp.x - c.x, sp.y - c.y);
    if (d <= tolPx && (!best || d < best.distPx)) best = { pt: s, distPx: d };
  }
  return best;
}

/**
 * Smart track: направляющие через активные точки (вертикаль/горизонталь экрана).
 * Возвращает { guides: [{ a:[3], b:[3], from:[3], dir:'v'|'h' }], point|null } —
 * point: курсор, притянутый к ближайшей направляющей (проекция луча экранной
 * координаты на плоскость dragPlane), либо null — направляющих рядом нет.
 */
export function trackCursor(worldPoint, pts, camera, w, h, tolPx, dragPlane, THREE, active = []) {
  const c = worldToScreen(worldPoint, camera, w, h, THREE);
  if (!c) return { guides: [], point: null };
  const guides = [];
  let best = null;
  const consider = (sp, s) => {
    const dv = Math.abs(sp.x - c.x), dh = Math.abs(sp.y - c.y);
    if (dv > tolPx && dh > tolPx) return;
    const dir = dv <= dh ? 'v' : 'h';
    const d = Math.min(dv, dh);
    if (!best || d < best.d) best = { d, dir, s };
    // линия-направляющая: 20% экрана в обе стороны
    const len = Math.max(w, h) * 0.35;
    const a = dir === 'v'
      ? planePointAt(sp.x, sp.y - len, camera, w, h, dragPlane, THREE)
      : planePointAt(sp.x - len, sp.y, camera, w, h, dragPlane, THREE);
    const b = dir === 'v'
      ? planePointAt(sp.x, sp.y + len, camera, w, h, dragPlane, THREE)
      : planePointAt(sp.x + len, sp.y, camera, w, h, dragPlane, THREE);
    if (a && b) guides.push({ a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], from: s.p, dir });
  };
  for (const s of active.length ? active : pts) {
    const sp = worldToScreen(s.p, camera, w, h, THREE);
    if (sp) consider(sp, s);
  }
  if (!best) return { guides, point: null };
  // притянуть курсор к направляющей
  const sp = worldToScreen(best.s.p, camera, w, h, THREE);
  const fixed = best.dir === 'v' ? { x: sp.x, y: c.y } : { x: c.x, y: sp.y };
  const pt = planePointAt(fixed.x, fixed.y, camera, w, h, dragPlane, THREE);
  return { guides, point: pt ? [pt.x, pt.y, pt.z] : null, dir: best.dir };
}

/** Мировая точка экрана (px) на плоскости plane. */
export function planePointAt(sx, sy, camera, w, h, plane, THREE) {
  const ndc = new THREE.Vector2((sx / w) * 2 - 1, -(sy / h) * 2 + 1);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, camera);
  const out = new THREE.Vector3();
  return rc.ray.intersectPlane(plane, out) ? out : null;
}

/**
 * Shift-ограничение свободного драга: оставляем доминирующую ось ЭКРАНА
 * (горизонталь/вертикаль), возвращая точку на плоскости plane.
 */
export function orthoLockScreen(startWorld, curWorld, plane, camera, w, h, THREE) {
  const a = worldToScreen(startWorld, camera, w, h, THREE);
  const b = worldToScreen(curWorld, camera, w, h, THREE);
  if (!a || !b) return curWorld;
  const dx = b.x - a.x, dy = b.y - a.y;
  const locked = Math.abs(dx) >= Math.abs(dy) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  const pt = planePointAt(locked.x, locked.y, camera, w, h, plane, THREE);
  return pt ? [pt.x, pt.y, pt.z] : curWorld;
}

/**
 * Магнит вдоль оси: точка движется origin + dir*t; если проекция какой-то
 * снап-точки на ось попадает в пиксельный порог у курсора — вернуть t, дающий
 * совпадение. excludeUid — узел, который тащат (свои точки не магнитятся).
 */
export function snapAxisPoint(origin, dir, tMax, pts, camera, w, h, tolPx, THREE, excludeUid) {
  const cursorScreen = worldToScreen(
    [origin[0] + dir[0] * tMax, origin[1] + dir[1] * tMax, origin[2] + dir[2] * tMax],
    camera, w, h, THREE);
  if (!cursorScreen) return null;
  let best = null;
  for (const s of pts) {
    if (excludeUid && s.uid === excludeUid) continue;
    // проекция точки на ось (параметр t) — в сторону драга
    const vx = s.p[0] - origin[0], vy = s.p[1] - origin[1], vz = s.p[2] - origin[2];
    const t = vx * dir[0] + vy * dir[1] + vz * dir[2];
    if (tMax === 0 || Math.sign(t) !== Math.sign(tMax) || Math.abs(t) > Math.abs(tMax) * 3) continue;
    const proj = worldToScreen(
      [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t],
      camera, w, h, THREE);
    if (!proj) continue;
    // порог в пикселях от КУРСОРА к проекции точки на ось
    const d = Math.hypot(proj.x - cursorScreen.x, proj.y - cursorScreen.y);
    if (d <= tolPx && (!best || d < best.d)) best = { d, t };
  }
  return best ? { t: best.t } : null;
}

/** Сетка: округление компонент вектора к шагу. */
export function snapGridVec(p, step) {
  if (!step || step <= 0) return p;
  return p.map(v => Math.round(v / step) * step);
}
