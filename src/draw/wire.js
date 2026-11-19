// wire.js — ВЕКТОРНЫЙ КАРКАСНЫЙ ВИД изделия для титульного листа.
//
// Собирает мировую геометрию модели (контуры панелей и профилей), проецирует её
// перспективной камерой на лист и делает УДАЛЕНИЕ СКРЫТЫХ ЛИНИЙ: грани
// растеризуются в буфер «ближайшая грань», а каждое ребро проверяется ТОЧНЫМ
// тестом «луч–плоскость» (без пиксельного допуска — иначе ребра дрожат).
// Видимые рёбра — чёрные сплошные, невидимые — светло-серые сплошные (БАЗИС).
//
// Модуль без DOM: считается и в браузере, и в node (CLI/тесты).

import { Matrix4, Vector3, Quaternion, PerspectiveCamera, OrthographicCamera } from 'three';
import { line } from './scene.js';
import { grooveGeom, grooveOutline } from './groove.js';

const EPS = 1e-4;

/**
 * Каркас на листе: видимые рёбра — чёрные сплошные (толще), невидимые —
 * светло-серые сплошные (RGB 192, как в эталонных чертежах БАЗИС).
 */
export function drawWireSegments(scene, segments, format, opts = {}) {
  const showHidden = opts.hidden !== false;
  for (const s of segments) {
    if (s.hidden) {
      if (!showHidden) continue;
      scene.push(line(s.a.x, s.a.y, s.b.x, s.b.y, {
        w: format.line.thin * 0.65, s: '#c0c0c0'
      }));
    } else {
      scene.push(line(s.a.x, s.a.y, s.b.x, s.b.y, { w: format.line.thin * 1.4, s: '#111' }));
    }
  }
}

/**
 * Операции на перспективном виде: окружности отверстий и контуры пазов.
 * Рисуются поверх каркаса (как в рентген-режиме 3D-окна) — цветом операций.
 */
export function drawWireOps(scene, opPolys, format) {
  for (const op of opPolys || []) {
    const w = op.kind === 'groove' ? format.line.thin * 1.6 : format.line.thin * 1.2;
    for (let i = 0; i < op.pts.length; i++) {
      const a = op.pts[i], b = op.pts[(i + 1) % op.pts.length];
      scene.push(line(a.x, a.y, b.x, b.y, { w, s: '#1a6fb5' }));
    }
  }
}

/**
 * Размеры 3D на перспективе: база, выносные линии, размерная линия и
 * подпись значения (как в БАЗИС — размеры стоят внутри 3D-вида).
 */
export function drawWireDims(scene, dimPolys, format) {
  const size = format.text.table * 1.15;
  for (const d of dimPolys || []) {
    const w = format.line.dim;
    scene.push(line(d.a.x, d.a.y, d.b.x, d.b.y, { w, s: '#333' }));
    scene.push(line(d.a.x, d.a.y, d.c.x, d.c.y, { w, s: '#333' }));
    scene.push(line(d.b.x, d.b.y, d.d.x, d.d.y, { w, s: '#333' }));
    scene.push(line(d.c.x, d.c.y, d.d.x, d.d.y, { w, s: '#333' }));
    // подпись: вертикальный размер — повёрнутая (читается снизу вверх),
    // горизонтальный — прямая, как в БАЗИС
    const vertical = Math.abs(d.d.y - d.c.y) >= Math.abs(d.d.x - d.c.x);
    const mx = (d.c.x + d.d.x) / 2, my = (d.c.y + d.d.y) / 2;
    scene.push({
      t: 'text', x: mx, y: my, s: String(Math.round(d.val * 1000) / 1000),
      size, anchor: 'middle', rot: vertical ? -90 : 0, bold: false, italic: false,
      color: '#111', dim: null, tag: null
    });
  }
}

/* ------------------------------------------------------------------ *
 *  Контур → цепочки точек (полигоны контура в локальных XY)
 * ------------------------------------------------------------------ */

function near(a, b) {
  return Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
}

/** Точки дуги (аппроксимация отрезками). */
function arcPoints(e, step = 6) {
  const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
  let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
  if (ccw) { while (a2 <= a1 + 1e-9) a2 += Math.PI * 2; }
  else { while (a2 >= a1 - 1e-9) a2 -= Math.PI * 2; }
  const n = Math.max(2, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 180) * step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = a1 + (a2 - a1) * (i / n);
    out.push({ x: e.c.x + r * Math.cos(t), y: e.c.y + r * Math.sin(t) });
  }
  return out;
}

function circlePoints(e, step = 6) {
  const out = [];
  const n = Math.max(8, Math.ceil(360 / step * 2));
  for (let i = 0; i < n; i++) {
    const t = i / n * Math.PI * 2;
    out.push({ x: e.c.x + e.r * Math.cos(t), y: e.c.y + e.r * Math.sin(t) });
  }
  return out;
}

/**
 * Контур → массив цепочек: {elems:[исходные элементы], pts:[точки полигона], closed, hole}.
 * Вложенные контуры (elems типа list) — отдельные цепочки (дырки).
 */
export function contourChains(contour) {
  const out = [];
  const walk = (c, depth) => {
    const elems = (c && c.elems) || [];
    const rest = [];
    for (const e of elems) {
      if (e.t === 'list') { walk(e.contour, depth + 1); continue; }
      rest.push(e);
    }
    let guard = 0;
    while (rest.length && guard++ < 100000) {
      const e0 = rest.shift();
      if (e0.t === 'circle') {
        out.push({ elems: [e0], pts: circlePoints(e0), closed: true, hole: depth > 0 });
        continue;
      }
      const chainElems = [e0];
      const pts = [{ x: e0.p1.x, y: e0.p1.y }];
      const addPts = (e, rev) => {
        if (e.t === 'arc') {
          const ap = arcPoints(e);
          const seq = rev ? ap.slice().reverse() : ap;
          for (let i = 1; i < seq.length; i++) pts.push(seq[i]);
          return seq[seq.length - 1];
        }
        const next = rev ? e.p1 : e.p2;
        pts.push({ x: next.x, y: next.y });
        return next;
      };
      let cur = addPts(e0, false);
      let closed = false;
      for (;;) {
        let idx = -1, rev = false;
        for (let i = 0; i < rest.length; i++) {
          const e = rest[i];
          if (!e.p1 || !e.p2) continue;
          if (near(e.p1, cur)) { idx = i; rev = false; break; }
          if (near(e.p2, cur)) { idx = i; rev = true; break; }
        }
        if (idx < 0) break;
        const e = rest.splice(idx, 1)[0];
        chainElems.push(e);
        cur = addPts(e, rev);
        if (pts.length > 1 && near(pts[0], cur)) { closed = true; break; }
      }
      out.push({ elems: chainElems, pts, closed, hole: depth > 0 });
    }
  };
  walk(contour, 0);
  return out;
}

/* ------------------------------------------------------------------ *
 *  Мировая геометрия
 * ------------------------------------------------------------------ */

/**
 * Сбор мировой геометрии модели.
 * @returns {{faces: Array, edges: Array, parts: Array}} грани, рёбра, детали
 */
export function collectWorld(model, only, brepMeshes = null) {
  const faces = [];     // полигоны (мировые координаты)
  const edges = [];     // отрезки (мировые)
  const parts = [];     // детали для выносок: {pos, desig, pts:[world], center}
  const ops = [];       // операции в 3D: {kind, pts:[world]} — отверстия и пазы
  const dims = [];      // размеры 3D (size3d): {a, b, val} — мировые концы линии

  // Поддерево: обход по глубине. Внутри поддерева — узлы глубже `baseDepth`;
  // как только встретился узел не глубже базового (вышли из поддерева) —
  // сборка прекращается. Без этого флага «выход» из поддерева никогда не
  // срабатывал и на листе блока рисовался весь корпус.
  let inside = !only;
  let baseDepth = -1;

  walkWorld(model, (node, world, depth) => {
    if (only) {
      if (node === only) { inside = true; baseDepth = depth; }
      else if (inside && depth <= baseDepth) { inside = false; return; }
    }
    if (!inside) return;
    if (node.panel && node.panel.contour) {
      const thk = Math.abs(node.panel.thickness || 0);
      const mesh = brepMeshes && (brepMeshes.get?.(String(node.uid)) || brepMeshes[String(node.uid)]);
      if (mesh && mesh.verts && mesh.tris) addBrepMesh(mesh, world, faces, edges);
      else {
        addSolid(node.panel.contour, thk, world, faces, edges);
        addPanelOps(node, thk, world, ops);
      }
      const chains = contourChains(node.panel.contour);
      const pts = [];
      for (const ch of chains) for (const p of ch.pts) pts.push(new Vector3(p.x, p.y, 0).applyMatrix4(world));
      if (pts.length) {
        const c = new Vector3();
        for (const p of pts) c.add(p);
        c.multiplyScalar(1 / pts.length);
        parts.push({ node, center: c, pts });
      }
    } else if (node.body && node.body.contour && node.type === 'extrusion') {
      // экструзия: контур — сечение профиля, body.thick — ДЛИНА вдоль локальной Z
      // (знак важен: профиль может идти в обратную сторону)
      addSolid(node.body.contour, node.body.thick || 0, world, faces, edges);
    } else if (node.type === 'size3d' && node.body) {
      // РАЗМЕР 3D (класс 9000): база вдоль локальной X длиной body.size,
      // размерная линия — на отводе body.len по локальной Y. Рисуем на
      // перспективе, как в БАЗИС (размеры внутри 3D-вида).
      const b = node.body;
      const L = Number(b.size) || 0;
      const off = Number(b.len) || 0;
      if (L > 0) {
        const A = new Vector3(0, 0, 0).applyMatrix4(world);
        const B = new Vector3(L, 0, 0).applyMatrix4(world);
        const C = new Vector3(0, off, 0).applyMatrix4(world);
        const D = new Vector3(L, off, 0).applyMatrix4(world);
        dims.push({ a: A, b: B, c: C, d: D, val: Number(b.val) || L });
      }
    }
  });
  return { faces, edges, parts, ops, dims };
}

/**
 * Операции панели в мировых координатах: отверстия (окружность на грани
 * входа) и пазы (контур выемки). Рисуются поверх каркаса — как операции
 * в рентген-режиме 3D-окна.
 */
function addPanelOps(node, thk, world, ops) {
  const panel = node.panel || {};
  const P = (x, y, z) => new Vector3(x, y, z).applyMatrix4(world);
  // отверстия: окружность на грани входа (z — точка входа по толщине)
  for (const h of panel.holes || []) {
    const d = Number(h.d) || 0;
    if (!(d > 0)) continue;
    const r = d / 2;
    const z = h.z != null ? h.z : 0;
    const pts = [];
    const n = Math.max(8, Math.min(28, Math.round(d * 2)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push(P(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r, z));
    }
    ops.push({ kind: 'hole', pts, dia: d });
  }
  // пазы: контур выемки на грани, с которой паз режет материал
  for (const c of panel.cuts || []) {
    const prof = c && c.prof && c.prof.elems ? c.prof.elems : null;
    const traj = c && c.traj && c.traj.elems ? c.traj.elems : null;
    if (!prof || !traj || !traj.length) continue;
    const g = grooveGeom(c, thk);
    const loops = grooveOutline(g);
    for (const loop of loops) {
      if (!loop || loop.length < 2) continue;
      const z = g.face === 'bottom' ? 0 : thk;
      ops.push({ kind: 'groove', pts: loop.map(p => P(p.x, p.y, z)) });
    }
  }
}

/**
 * Обход дерева с накопленной мировой матрицей.
 * @param {object} model модель вьювера
 * @param {function} fn (node, worldMatrix, depth) — вызывается для каждого узла
 */
export function walkWorld(model, fn) {
  const walk = (node, parent, depth) => {
    const m = new Matrix4();
    if (node.pos) m.makeTranslation(node.pos.x, node.pos.y, node.pos.z);
    if (node.quat) m.multiply(new Matrix4().makeRotationFromQuaternion(
      new Quaternion(node.quat.x, node.quat.y, node.quat.z, node.quat.w)));
    const world = parent ? parent.clone().multiply(m) : m;
    fn(node, world, depth);
    for (const c of node.children || []) walk(c, world, depth + 1);
  };
  if (model && model.root) walk(model.root, null, 0);
}

/**
 * Габарит поддерева в мировых координатах (по панелям и профилям).
 * @returns {{min, max, w, h, d}|null}
 */
export function subtreeBox(model, node) {
  const bmin = new Vector3(Infinity, Infinity, Infinity);
  const bmax = new Vector3(-Infinity, -Infinity, -Infinity);
  let inside = !node;
  let baseDepth = -1;
  walkWorld(model, (n, world, depth) => {
    if (node) {
      if (n === node) { inside = true; baseDepth = depth; }
      else if (inside && depth <= baseDepth) { inside = false; return; }
    }
    if (!inside) return;
    const isPanel = n.panel && n.panel.contour;
    const isExt = n.body && n.body.contour && n.type === 'extrusion';
    if (!isPanel && !isExt) return;
    const contour = isPanel ? n.panel.contour : n.body.contour;
    const z0 = 0;
    const z1 = isPanel ? Math.abs(n.panel.thickness || 0) : (n.body.thick || 0);
    for (const ch of contourChains(contour)) {
      for (const p of ch.pts) {
        const a = new Vector3(p.x, p.y, z0).applyMatrix4(world);
        const b = new Vector3(p.x, p.y, z1).applyMatrix4(world);
        bmin.min(a); bmax.max(a);
        bmin.min(b); bmax.max(b);
      }
    }
  });
  if (!isFinite(bmin.x)) return null;
  return {
    min: bmin, max: bmax,
    w: bmax.x - bmin.x, h: bmax.y - bmin.y, d: bmax.z - bmin.z
  };
}

/**
 * Добавить тело (контур, вытянутый на толщину по Z) в грани и рёбра.
 * Грани: торцы (внешний контур) + боковые стенки — они тоже перекрывают.
 */
function addSolid(contour, thick, world, faces, edges) {
  const chains = contourChains(contour);
  const z0 = 0, z1 = thick;
  for (const ch of chains) {
    if (ch.pts.length < 2) continue;
    const P = (x, y, z) => new Vector3(x, y, z).applyMatrix4(world);
    // Рёбра строим по ИСХОДНЫМ элементам цепи (ch.elems), а не по мелкой
    // ломане ch.pts: у дуги pts — это dozens точек, и рёбер получалось
    // на порядок больше, чем нужно. Направление обхода элемента при этом
    // может быть ОБРАТНЫМ (элемент включён в цепь задом наперёд) —
    // учитываем это, иначе теряются угловые рёбра на стыках.
    const elems = ch.elems || [];
    // стартовая точка цепи и «текущая» после каждого элемента
    let cur = { x: elems[0] && elems[0].p1 ? elems[0].p1.x : ch.pts[0].x, y: elems[0] && elems[0].p1 ? elems[0].p1.y : ch.pts[0].y };
    const joints = [];               // стыки элементов (углы контура)
    for (const e of elems) {
      if (e.t === 'circle') {
        const cp = circlePoints(e, 15);
        for (let i = 0; i < cp.length; i++) {
          const a = P(cp[i].x, cp[i].y, z0), b = P(cp[(i + 1) % cp.length].x, cp[(i + 1) % cp.length].y, z0);
          edges.push({ a, b });
          edges.push({ a: P(cp[i].x, cp[i].y, z1), b: P(cp[(i + 1) % cp.length].x, cp[(i + 1) % cp.length].y, z1) });
        }
        cur = null;
        continue;
      }
      if (e.t === 'arc') {
        const ap = arcPoints(e, 15);
        // направление обхода: от cur к следующей точке цепи
        const forward = near(ap[0], cur) ? ap : ap.slice().reverse();
        for (let i = 0; i < forward.length - 1; i++) {
          edges.push({ a: P(forward[i].x, forward[i].y, z0), b: P(forward[i + 1].x, forward[i + 1].y, z0) });
          edges.push({ a: P(forward[i].x, forward[i].y, z1), b: P(forward[i + 1].x, forward[i + 1].y, z1) });
        }
        cur = forward[forward.length - 1];
        joints.push(cur);
        continue;
      }
      // прямая: направление по цепи
      const forward = near(e.p1, cur) ? { p1: e.p1, p2: e.p2 } : { p1: e.p2, p2: e.p1 };
      edges.push({ a: P(forward.p1.x, forward.p1.y, z0), b: P(forward.p2.x, forward.p2.y, z0) });
      edges.push({ a: P(forward.p1.x, forward.p1.y, z1), b: P(forward.p2.x, forward.p2.y, z1) });
      cur = forward.p2;
      joints.push(cur);
    }
    // Вертикальные рёбра — на стыках элементов (углы контура). Точка стыка
    // берётся из ФАКТИЧЕСКОГО обхода цепи: элемент может входить в цепь
    // задом наперёд, и тогда его исходный p2 — не конец обхода.
    for (let i = 0; i < joints.length; i++) {
      const p = joints[i];
      edges.push({ a: P(p.x, p.y, z0), b: P(p.x, p.y, z1) });
    }
    // Грани: торцы (только внешний контур) + боковые стенки.
    // Стенки есть и у ВНУТРЕННИХ контуров (вырезы в панели): иначе вырез
    // не закрывает материал, и дальние детали просвечивали сквозь него.
    if (!ch.hole && ch.closed && ch.pts.length > 2) {
      faces.push({ pts: ch.pts.map(p => P(p.x, p.y, z0)) });
      faces.push({ pts: ch.pts.map(p => P(p.x, p.y, z1)) });
    }
    if (ch.closed && ch.pts.length > 2) {
      // стенки: между соседними точками контура
      const n = ch.pts.length - 1;          // последняя точка совпадает с первой
      for (let i = 0; i < n; i++) {
        const a = ch.pts[i], b = ch.pts[i + 1];
        faces.push({
          pts: [P(a.x, a.y, z0), P(b.x, b.y, z0), P(b.x, b.y, z1), P(a.x, a.y, z1)]
        });
      }
    }
  }
}

/** Тесселлированный результат BREP → мировой каркас и грани для скрытия рёбер. */
function addBrepMesh(mesh, world, faces, edges) {
  const verts = mesh.verts, tris = mesh.tris;
  const p = i => new Vector3(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]).applyMatrix4(world);
  const key = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const unique = new Map();
  const creaseCos = Math.cos(20 * Math.PI / 180);
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const ids = [tris[i], tris[i + 1], tris[i + 2]];
    const pts = ids.map(p);
    if (!pts.every(v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z))) continue;
    faces.push({ pts });
    const n = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
    for (let e = 0; e < 3; e++) {
      const a = ids[e], b = ids[(e + 1) % 3];
      const k = key(a, b), prev = unique.get(k);
      if (!prev) unique.set(k, { a: p(a), b: p(b), n, crease: false, count: 1 });
      else {
        prev.count++;
        if (prev.n.dot(n) < creaseCos) prev.crease = true;
      }
    }
  }
  for (const edge of unique.values()) if (edge.count === 1 || edge.crease) edges.push({ a: edge.a, b: edge.b });
}

/* ------------------------------------------------------------------ *
 *  Проекция и удаление скрытых линий
 * ------------------------------------------------------------------ */

/**
 * Камера для заданного направления взгляда.
 * @param {Vector3} center центр габарита
 * @param {number} size диагональ габарита
 * @param {object} area область листа {w,h}
 * @param {number} az азимут, рад
 * @param {number} el угол места, рад
 * @param {number} fov угол обзора, град
 */
function makeCamera(center, size, area, az, el, fov, projection = 'perspective') {
  const dir = new Vector3(
    Math.cos(el) * Math.sin(az),      // вправо
    Math.sin(el),                     // вверх
    Math.cos(el) * Math.cos(az)       // вперёд (по Z)
  ).normalize();
  const aspect = area.w / area.h;
  // расстояние подобрано так, чтобы перспектива была «длиннофокусной»:
  // модель не «раздувается» и не сжимается по краям
  const dist = (size * 0.5) / Math.tan(fov * Math.PI / 360) * 1.35 + size * 0.5;
  const cam = projection === 'axonometric'
    ? new OrthographicCamera(-size * aspect / 2, size * aspect / 2, size / 2, -size / 2, Math.max(1, size * 0.01), size * 20)
    : new PerspectiveCamera(fov, aspect, Math.max(1, size * 0.01), size * 20);
  cam.position.copy(center).addScaledVector(dir, dist);
  cam.lookAt(center);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  // матрицу вида считаем сами: без рендерера three не обновляет matrixWorldInverse
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  return { cam, dir, dist };
}

/**
 * Подбор направления взгляда.
 *
 * Главный критерий — **совпадение пропорций**: проекция изделия должна иметь
 * ту же пропорцию сторон, что и область листа, иначе модель «сжимается» по
 * одной из осей (вытянутая полка, «зажатая» в узкую полосу). Второй критерий —
 * размер проекции; третий — небольшой штраф за отклонение от базового угла,
 * чтобы вид оставался узнаваемым «трёхчетвертным».
 */
function pickView(center, size, area, pts, opts) {
  const fov = opts.fov || 26;
  const az0 = (opts.azimuth != null ? opts.azimuth : 26) * Math.PI / 180;
  const el0 = (opts.elevation != null ? opts.elevation : 30) * Math.PI / 180;
  const margin = opts.margin != null ? opts.margin : 3;
  const aw = area.w - margin * 2, ah = area.h - margin * 2;
  const areaAspect = aw / ah;
  const tmp = new Vector3();
  let best = null;
  for (const daz of [-24, -12, 0, 12, 24]) {
    for (const del of [-16, -8, 0, 8, 16]) {
      const az = az0 + daz * Math.PI / 180;
      const el = Math.max(6 * Math.PI / 180, Math.min(70 * Math.PI / 180, el0 + del * Math.PI / 180));
      const { cam } = makeCamera(center, size, area, az, el, fov, opts.projection);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const v of pts) {
        tmp.copy(v).project(cam);
        if (tmp.x < minX) minX = tmp.x; if (tmp.x > maxX) maxX = tmp.x;
        if (tmp.y < minY) minY = tmp.y; if (tmp.y > maxY) maxY = tmp.y;
      }
      const dx = Math.max(1e-6, (maxX - minX) * area.w / area.h), dy = Math.max(1e-6, maxY - minY);
      const sc = Math.min(aw / dx, ah / dy);
      const coverage = (dx * sc * dy * sc) / (aw * ah);
      const aspectProj = dx / dy;
      const mismatch = Math.abs(Math.log(aspectProj / areaAspect));
      // базовый угол сохраняется, если он не даёт явного перекоса по пропорциям
      const score = -mismatch + 0.35 * Math.log(Math.max(1e-6, coverage))
        - 0.02 * (Math.abs(daz) + Math.abs(del));
      if (!best || score > best.score) best = { score, az, el };
    }
  }
  return best || { az: az0, el: el0 };
}

/**
 * Каркасный вид: проекция + скрытые линии + точки для выносок.
 *
 * @param {object} model модель вьювера
 * @param {object} area область листа (мм): {x,y,w,h}
 * @param {object} opts {azimuth, elevation, margin, cell, subtree, autoView}
 */
export function wireView(model, area, opts = {}) {
  const world = collectWorld(model, opts.subtree, opts.brepMeshes);
  if (!world.edges.length) return { segments: [], labels: [], parts: [] };

  // габарит (важно: min/max по двум точкам раздельно, иначе max(min(a,b),b) ≡ b)
  const bmin = new Vector3(Infinity, Infinity, Infinity);
  const bmax = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const e of world.edges) {
    bmin.min(e.a); bmin.min(e.b);
    bmax.max(e.a); bmax.max(e.b);
  }
  const center = bmin.clone().add(bmax).multiplyScalar(0.5);
  const size = bmax.clone().sub(bmin).length();

  // камера: в БАЗИС модель — X (ширина), Y (высота), Z (глубина); смотрим спереди-сбоку-сверху
  const fov = opts.fov || 26;
  const orientation = ['front', 'back', 'left', 'right'].includes(opts.orientation) ? opts.orientation : '';
  const orthoAngles = { front: [0, 0], back: [180, 0], left: [-90, 0], right: [90, 0] };
  let az = (opts.azimuth != null ? opts.azimuth : 26) * Math.PI / 180;
  let el = (opts.elevation != null ? opts.elevation : 30) * Math.PI / 180;
  if (orientation) {
    const [oaz, oel] = orthoAngles[orientation];
    az = oaz * Math.PI / 180;
    el = oel * Math.PI / 180;
  } else if (opts.autoView !== false) {
    // подбор направления по выборке точек (быстро)
    const step = Math.max(1, Math.floor(world.edges.length / 1500));
    const pts = [];
    for (let i = 0; i < world.edges.length; i += step) {
      pts.push(world.edges[i].a, world.edges[i].b);
    }
    const v = pickView(center, size, area, pts, opts);
    az = v.az; el = v.el;
  }
  const projection = orientation ? 'axonometric' : (opts.projection || 'perspective');
  const { cam, dir, dist } = makeCamera(center, size, area, az, el, fov, projection);
  const inv = cam.matrixWorldInverse;
  const aspect = area.w / area.h;

  // проекция в мм листа
  const margin = opts.margin != null ? opts.margin : 3;
  const tmp = new Vector3();
  const camTmp = new Vector3();
  const ortho = projection === 'axonometric';
  const proj = v => {
    tmp.copy(v).project(cam);
    camTmp.copy(v).applyMatrix4(inv);
    const d = ortho ? Math.max(1e-6, -camTmp.z) : (camTmp.length() || 1e-6);
    // Convert camera NDC to an aspect-correct plane before fitting. Scaling
    // raw NDC X and Y equally stretches the projected model on non-square areas.
    return { x: tmp.x * aspect * (opts.stretch || 1), y: tmp.y, ndcX: tmp.x, ndcY: tmp.y, d, cx: camTmp.x, cy: camTmp.y, cz: camTmp.z };
  };
  // подгонка: сначала NDC, потом масштаб по габариту проекции
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const e of world.edges) {
    for (const v of [e.a, e.b]) {
      const p = proj(v);
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
  }
  const aw = area.w - margin * 2, ah = area.h - margin * 2;
  const sx = aw / Math.max(1e-6, (maxX - minX));
  const sy = ah / Math.max(1e-6, (maxY - minY));
  const sc = opts.fitMode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const ox = area.x + area.w / 2, oy = area.y + area.h / 2;
  const toSheet = v => {
    const p = proj(v);
    return { x: ox + (p.x - cx) * sc, y: oy - (p.y - cy) * sc, d: p.d, cx: p.cx, cy: p.cy, cz: p.cz };
  };
  const rayAtSheet = (px, py) => {
    const ndcX = (((px - ox) / sc + cx) / (aspect * (opts.stretch || 1)));
    const ndcY = cy - (py - oy) / sc;
    if (ortho) return {
      origin: new Vector3(ndcX * (cam.right - cam.left) / 2, ndcY * (cam.top - cam.bottom) / 2, 0),
      dir: new Vector3(0, 0, -1)
    };
    return { origin: new Vector3(), dir: new Vector3(ndcX * tanHalf * aspect, ndcY * tanHalf, -1).normalize() };
  };

  // буфер «ближайшая грань»: сетка ~0.4 мм по области
  const cell = opts.cell || 0.4;
  const gw = Math.max(1, Math.round(area.w / cell));
  const gh = Math.max(1, Math.round(area.h / cell));
  const depth = new Float32Array(gw * gh).fill(Infinity);
  const fidx = new Int32Array(gw * gh).fill(-1);
  // плоскости граней в видовых координатах: n·x = d
  const fN = new Float32Array(world.faces.length * 3);
  const fD = new Float32Array(world.faces.length);

  // растеризация граней в буфер
  const tanHalf = Math.tan(fov * Math.PI / 360);
  for (let fi = 0; fi < world.faces.length; fi++) {
    const f = world.faces[fi];
    const camPts = f.pts.map(p => p.clone().applyMatrix4(inv));
    const scr = f.pts.map(p => toSheet(p));
    if (camPts.length < 3) continue;
    // НОРМАЛЬ ПО НЬЮЭЛЛУ (по всем вершинам): нормаль по первым трём точкам
    // даёт вырожденный вектор, если первые три точки коллинеарны — тогда грань
    // выпадала из буфера и НЕ ЗАКРЫВАЛА собою дальние детали (детали
    // «просвечивали» насквозь).
    const n = new Vector3();
    for (let i = 0; i < camPts.length; i++) {
      const p = camPts[i], q = camPts[(i + 1) % camPts.length];
      n.x += (p.y - q.y) * (p.z + q.z);
      n.y += (p.z - q.z) * (p.x + q.x);
      n.z += (p.x - q.x) * (p.y + q.y);
    }
    if (n.lengthSq() < 1e-9) continue;
    n.normalize();
    fN[fi * 3] = n.x; fN[fi * 3 + 1] = n.y; fN[fi * 3 + 2] = n.z;
    fD[fi] = n.dot(camPts[0]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of scr) {
      if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
    }
    const i0 = Math.max(0, Math.floor((x0 - area.x) / cell)), i1 = Math.min(gw - 1, Math.ceil((x1 - area.x) / cell));
    const j0 = Math.max(0, Math.floor((y0 - area.y) / cell)), j1 = Math.min(gh - 1, Math.ceil((y1 - area.y) / cell));
    for (let iy = j0; iy <= j1; iy++) {
      for (let ix = i0; ix <= i1; ix++) {
        const px = area.x + (ix + 0.5) * cell, py = area.y + (iy + 0.5) * cell;
        if (!pointInPoly(px, py, scr)) continue;
        // Тот же луч, что и для проекции: у ортографической камеры он
        // параллелен направлению взгляда, у перспективной выходит из центра.
        const ray = rayAtSheet(px, py);
        const denom = n.dot(ray.dir);
        if (Math.abs(denom) < 1e-9) continue;
        const t = (fD[fi] - n.dot(ray.origin)) / denom;
        if (t <= 0) continue;
        const i = iy * gw + ix;
        if (t < depth[i]) { depth[i] = t; fidx[i] = fi; }
      }
    }
  }

  // рёбра: сэмплирование и ТОЧНАЯ проверка видимости (луч–плоскость)
  let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
  const segments = [];
  const depthEps = 0.4;          // мм, допуск «ребро лежит на грани»
  for (const e of world.edges) {
    const len = e.a.distanceTo(e.b);
    const steps = Math.max(1, Math.min(160, Math.ceil(len / 4)));
    let run = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = e.a.clone().lerp(e.b, t);
      const s = toSheet(p);
      if (s.x < rx0) rx0 = s.x; if (s.x > rx1) rx1 = s.x;
      if (s.y < ry0) ry0 = s.y; if (s.y > ry1) ry1 = s.y;
      const ix = Math.round((s.x - area.x) / cell), iy = Math.round((s.y - area.y) / cell);
      let hidden = false;
      if (ix >= 0 && iy >= 0 && ix < gw && iy < gh) {
        const fi = fidx[iy * gw + ix];
        if (fi >= 0) {
          const ray = rayAtSheet(s.x, s.y);
          const n = new Vector3(fN[fi * 3], fN[fi * 3 + 1], fN[fi * 3 + 2]);
          const denom = n.dot(ray.dir);
          if (Math.abs(denom) > 1e-9) {
            const tf = (fD[fi] - n.dot(ray.origin)) / denom;
            if (tf > 0 && tf < s.d - depthEps) hidden = true;
          }
        }
      }
      if (!run || run.hidden !== hidden) {
        if (run) { run.b = s; segments.push(run); }
        run = { hidden, a: s, b: s };
      } else {
        run.b = s;
      }
    }
    if (run) segments.push(run);
  }

  // точки для выносок: центр, проекционный габарит и точки силуэта детали
  const labels = [];
  for (const p of world.parts) {
    const s = toSheet(p.center);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const pts = [];
    for (const v of p.pts) {
      const q = toSheet(v);
      pts.push({ x: q.x, y: q.y });
      if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
      if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    }
    labels.push({ center: s, node: p.node, box: { x0, y0, x1, y1 }, pts });
  }
  // Операции (отверстия, пазы) и размеры 3D — проецируем на лист.
  const opPolys = [];
  for (const op of world.ops) {
    const pts = op.pts.map(v => toSheet(v));
    if (pts.length >= 2) opPolys.push({ kind: op.kind, pts, dia: op.dia });
  }
  const dimPolys = [];
  for (const d of world.dims) {
    const a = toSheet(d.a), b = toSheet(d.b), c = toSheet(d.c), e = toSheet(d.d);
    dimPolys.push({ a, b, c, d: e, val: d.val });
  }
  return {
    segments, labels, opPolys, dimPolys,
    rect: { x0: rx0, y0: ry0, x1: rx1, y1: ry1 },
    box: { minX, maxX, minY, maxY }, scale: sc,
    // мировая точка → координаты листа (для габаритов блоков)
    project: v => toSheet(v),
    // диагностика камеры (используется инструментами замера)
    cam: {
      pos: cam.position.toArray(), center: center.toArray(), size, dist,
      fov, aspect, near: cam.near, far: cam.far, projection,
      dir: dir.toArray(), azimuth: az * 180 / Math.PI, elevation: el * 180 / Math.PI
    }
  };
}

/* ------------------------------------------------------------------ *
 *  Раскладка выносок с номерами позиций
 * ------------------------------------------------------------------ */

/** Периметр прямоугольника (как метрика вдоль границы). */
function ringPerimeter(g) {
  return 2 * ((g.x1 - g.x0) + (g.y1 - g.y0));
}

/** Точка периметра прямоугольника по параметру s (от левого верхнего угла по часовой). */
function ringPoint(g, s) {
  const w = g.x1 - g.x0, h = g.y1 - g.y0;
  const P = 2 * (w + h);
  let t = ((s % P) + P) % P;
  if (t < w) return { x: g.x0 + t, y: g.y0 };
  t -= w;
  if (t < h) return { x: g.x1, y: g.y0 + t };
  t -= h;
  if (t < w) return { x: g.x1 - t, y: g.y1 };
  t -= w;
  return { x: g.x0, y: g.y1 - t };
}

/** Параметр s точки на периметре (по стороне). */
function ringParam(g, p) {
  const w = g.x1 - g.x0, h = g.y1 - g.y0;
  switch (p.side) {
    case 'top': return p.x - g.x0;
    case 'right': return w + (p.y - g.y0);
    case 'bottom': return w + h + (g.x1 - p.x);
    default: return 2 * w + h + (g.y1 - p.y);
  }
}

/** Пересечение луча (из точки внутри) с границей прямоугольника. */
function rayRing(g, cx, cy, dx, dy) {
  const w = g.x1 - g.x0, h = g.y1 - g.y0;
  let t = Infinity, side = 'top';
  if (dx > 1e-9) { const tt = (g.x1 - cx) / dx; if (tt < t) { t = tt; side = 'right'; } }
  else if (dx < -1e-9) { const tt = (g.x0 - cx) / dx; if (tt < t) { t = tt; side = 'left'; } }
  if (dy > 1e-9) { const tt = (g.y1 - cy) / dy; if (tt < t) { t = tt; side = 'bottom'; } }
  else if (dy < -1e-9) { const tt = (g.y0 - cy) / dy; if (tt < t) { t = tt; side = 'top'; } }
  if (!isFinite(t)) t = 0;
  return { x: cx + dx * t, y: cy + dy * t, side };
}

/** Ближайшая точка прямоугольника (габарита детали) к заданной точке. */
function nearestOnBox(b, p) {
  if (!b) return null;
  return {
    x: Math.max(b.x0, Math.min(b.x1, p.x)),
    y: Math.max(b.y0, Math.min(b.y1, p.y))
  };
}

/** Ближайшая точка к заданной точке из набора (реальный силуэт детали). */
function nearestOnPoints(pts, p) {
  if (!pts || !pts.length) return null;
  let best = null, bd = Infinity;
  for (const q of pts) {
    const d = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/**
 * Точка входа луча в прямоугольник (габарит детали) — «силуэт» детали
 * в радиальном направлении. Если центр проекции внутри прямоугольника —
 * берём точку выхода.
 */
function rayBox(b, ox, oy, dx, dy) {
  if (!b) return null;
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (ox < b.x0 || ox > b.x1) return null;
  } else {
    let t1 = (b.x0 - ox) / dx, t2 = (b.x1 - ox) / dx;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < b.y0 || oy > b.y1) return null;
  } else {
    let t1 = (b.y0 - oy) / dy, t2 = (b.y1 - oy) / dy;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
  }
  if (tmax < tmin || tmax < 0) return null;
  const t = tmin >= 0 ? tmin : tmax;
  return { x: ox + dx * t, y: oy + dy * t };
}

/**
 * Раскладка выносок — ЛОКАЛЬНАЯ: номер ставится рядом с деталью (на её
 * силуэте, со стороны наруши), короткая выноска от номера к детали.
 * Так номера не пересекаются: выноски короткие и расходятся веером.
 *
 * @param {Array} items [{pos, center:{x,y}, box:{x0,y0,x1,y1}}]
 * @param {object} rect проекционный габарит модели {x0,y0,x1,y1}
 * @param {object} area область листа {x,y,w,h}
 * @param {object} opts {r (радиус кружка), gap, step}
 */
export function layoutCalloutsLocal(items, rect, area, opts = {}) {
  if (!items.length || !rect) return [];
  const r = opts.r != null ? opts.r : 2.0;
  const gap = opts.gap != null ? opts.gap : 0.6;
  const diam = 2 * r + gap;
  const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;

  const boxArea = b => b ? Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0) : 0;
  const inside = p => p.x > area.x + r && p.x < area.x + area.w - r &&
    p.y > area.y + r && p.y < area.y + area.h - r;

  // крупные детали получают места первыми
  const order = items.slice().sort((a, b) => boxArea(b.box) - boxArea(a.box));
  const placed = [];
  const leaders = [];          // уже проведённые выноски — их не пересекаем
  const out = [];

  for (const it of order) {
    let ux = 0, uy = -1, anchor = null;
    if (it.anchor) {
      // заранее выбранная точка привязки (для блоков — «эксклюзивная» зона силуэта)
      anchor = it.anchor;
      const ax = anchor.x - cx, ay = anchor.y - cy;
      const L = Math.hypot(ax, ay);
      if (L > 1e-6) { ux = ax / L; uy = ay / L; }
    } else {
      const dx = it.center.x - cx, dy = it.center.y - cy;
      const L = Math.hypot(dx, dy);
      ux = L > 1e-6 ? dx / L : 0; uy = L > 1e-6 ? dy / L : -1;
      // если центр проекции внутри габарита детали — «наружу» от него
      const b = it.box;
      if (b && cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1) { ux = -ux; uy = -uy; }
      // силуэт детали в направлении «наружу»: реальная точка контура, а не угол габарита
      if (it.pts && it.pts.length) {
        let best = -Infinity;
        for (const p of it.pts) {
          const s = p.x * ux + p.y * uy;
          if (s > best) { best = s; anchor = p; }
        }
      }
      if (!anchor) anchor = rayBox(it.box, cx, cy, ux, uy) || it.center;
    }
    const baseAng = Math.atan2(uy, ux);

    let best = null;
    let fallback = null;      // «наименее плохой» вариант, если места нет
    for (let ring = 0; ring < 20 && !best; ring++) {
      const rad = diam * (0.75 + ring * 0.85);
      for (let k = 0; k < 24; k++) {
        const a = baseAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
        const p = { x: anchor.x + Math.cos(a) * rad, y: anchor.y + Math.sin(a) * rad };
        if (!inside(p)) continue;
        // не наезжаем на уже поставленные номера
        let hits = 0;
        for (const q of placed) {
          if ((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y) < diam * diam) { hits++; }
        }
        // выноска не должна пересекать уже проведённые
        let cross = 0;
        for (const l of leaders) {
          if (segmentsIntersect(anchor, p, l.a, l.b)) cross++;
        }
        if (hits === 0 && cross === 0) { best = p; break; }
        // пересечение выносок важнее наложения кружков
        const score = cross * 100 + hits;
        if (!fallback || score < fallback.score) fallback = { p, score };
      }
    }
    if (!best) {
      // места нет — берём «наименее плохой» вариант, иначе — по наружному лучу
      if (fallback) best = fallback.p;
      else {
        const rad = diam * 6;
        best = { x: anchor.x + ux * rad, y: anchor.y + uy * rad };
        if (!inside(best)) best = { x: it.center.x, y: it.center.y };
      }
    }
    placed.push(best);
    leaders.push({ a: anchor, b: best });
    out.push({ pos: it.pos, x: best.x, y: best.y, center: anchor, partCenter: it.center, r, fs: r * 0.78 });
  }
  return out;
}

/** Пересекаются ли отрезки AB и CD. */
export function segmentsIntersect(a, b, c, d) {
  const cross = (ox, oy, ax, ay, bx, by) => (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  const d1 = cross(c.x, c.y, a.x, a.y, b.x, b.y);
  const d2 = cross(d.x, d.y, a.x, a.y, b.x, b.y);
  const d3 = cross(a.x, a.y, c.x, c.y, d.x, d.y);
  const d4 = cross(b.x, b.y, c.x, c.y, d.x, d.y);
  const eps = 1e-9;
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
  return false;
}

/**
 * Раскладка выносок по кольцу вокруг вида.
 *
 * Принцип: номер стоит на кольце (рамке вокруг проекции) в том же угловом
 * порядке, что и деталь, — выносок получается РАДИАЛЬНОЙ, они не пересекаются.
 * Если места не хватает, номера раздвигаются вдоль кольца минимальным шагом
 * (порядок при этом сохраняется — значит, пересечений не появляется).
 *
 * @param {Array} items [{pos, center:{x,y}, box:{x0,y0,x1,y1}}]
 * @param {object} rect проекционный габарит модели {x0,y0,x1,y1}
 * @param {object} area область листа {x,y,w,h}
 * @param {object} opts {pad, step}
 * @returns {Array} [{pos, x, y, center(точка привязки), r, fs}]
 */
export function layoutCallouts(items, rect, area, opts = {}) {
  if (!items.length || !rect) return [];
  const pad = opts.pad != null ? opts.pad : 4;
  const step0 = opts.step != null ? opts.step : 4.6;

  // кольцо вокруг проекции (номера стоят на нём)
  const g = {
    x0: Math.max(rect.x0 - pad, area.x + 1),
    y0: Math.max(rect.y0 - pad, area.y + 1),
    x1: Math.min(rect.x1 + pad, area.x + area.w - 1),
    y1: Math.min(rect.y1 + pad, area.y + area.h - 1)
  };
  const w = g.x1 - g.x0, h = g.y1 - g.y0;
  if (w < 6 || h < 6) return [];
  const P = ringPerimeter(g);
  const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;

  // 1. угловой порядок деталей (по центру проекции)
  const list = items.map(it => {
    const dx = it.center.x - cx, dy = it.center.y - cy;
    return { it, ang: Math.atan2(dy, dx), dx, dy };
  }).sort((a, b) => a.ang - b.ang);

  // 2. идеальное место номера: луч из центра через деталь до кольца.
  //    Точка привязки выбирается позже — по фактическому месту номера.
  const N = list.length;
  const ideal = [];
  for (const rec of list) {
    const L = Math.hypot(rec.dx, rec.dy);
    const ux = L > 1e-6 ? rec.dx / L : 1, uy = L > 1e-6 ? rec.dy / L : 0;
    const p = rayRing(g, cx, cy, ux, uy);
    ideal.push(ringParam(g, p));
  }

  // 3. развести номера по кольцу минимальным шагом, сохранив порядок
  const minStep = Math.min(step0, P / N);
  const slots = spreadRing(ideal, P, minStep);

  // 4. точки привязки — край силуэта детали со стороны номера
  const out = [];
  const fs = Math.min(2.4, minStep * 0.52);
  const r = Math.min(2.2, minStep * 0.44);
  list.forEach((rec, i) => {
    const pt = ringPoint(g, slots[i]);
    const anchor = nearestOnPoints(rec.it.pts, pt) || nearestOnBox(rec.it.box, pt) || rec.it.center;
    out.push({
      pos: rec.it.pos,
      x: pt.x, y: pt.y,
      center: anchor, partCenter: rec.it.center,
      r, fs
    });
  });
  return out;
}

/**
 * Развести точки по кольцу: сохранить угловой порядок и обеспечить
 * минимальный шаг между соседями (круговая укладка).
 */
function spreadRing(ideal, P, step) {
  const N = ideal.length;
  if (!N) return [];
  let st = Math.max(0.5, Math.min(step, P / N));
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = spreadOnce(ideal, P, st);
    if (res.span <= P - st + 1e-6) return res.slots;
    st = Math.max(0.5, st * 0.92);
  }
  return spreadOnce(ideal, P, st).slots;
}

function spreadOnce(ideal, P, step) {
  const N = ideal.length;
  const S = ideal.concat(ideal.map(v => v + P));
  for (let i = 1; i < S.length; i++) if (S[i] < S[i - 1] + step) S[i] = S[i - 1] + step;
  let bestK = 0, bestSpan = Infinity;
  for (let k = 0; k < N; k++) {
    const span = S[k + N - 1] - S[k];
    if (span < bestSpan) { bestSpan = span; bestK = k; }
  }
  const base = S[bestK];
  const slots = [];
  for (let i = 0; i < N; i++) {
    let v = S[bestK + i] - base;
    v = ((v % P) + P) % P;
    slots.push(v);
  }
  return { slots, span: bestSpan };
}

/** Точка внутри полигона (лучевой метод). */
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi) inside = !inside;
  }
  return inside;
}
