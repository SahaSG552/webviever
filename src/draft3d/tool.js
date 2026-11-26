// src/draft3d/tool.js — интерактивный инструмент построения в 3D.
//
// Образец поведения — 2D-инструменты Базиса (src/sketch/construct.js, src/sketch/tools.js):
//   • выбор точек кликами по сцене, показ «призрака» (предпросмотра) до завершения;
//   • Esc — отмена шага, затем отмена инструмента; Enter — завершить построение;
//   • параметры (отвод, угол, смещение) — в панели параметров рядом с построением.
//
// РЕЖИМЫ ВСПОМОГАТЕЛЬНЫХ ПОСТРОЕНИЙ (parallel/perp/angle/bisector) — CAD-интерактив:
//   шаг 1 «выбор» — наведение на грань (грань подсвечивается, рисуется ПУНКТИРНАЯ
//     бесконечная прямая, коллинеарная грани) или на узел детали (угловая/
//     центральная точка контура или габарита — тоже подсвечивается);
//   шаг 2 — для узла выбирается ВТОРАЯ точка (при наведении видна линия между
//     точками); для грани — сразу шаг смещения;
//   шаг «смещение» — отступ от грани (или от базовой линии) ВЕДЁТСЯ КУРСОРОМ
//     (живой предпросмотр) ИЛИ вводится числом в панели параметров; отступ
//     перпендикулярен грани, направление — «от грани» согласно текущему виду
//     (в сторону камеры);
//   результат — УСЛОВНО БЕСКОНЕЧНАЯ линия (тип line3d, признак
//     node.line3d.infinite = true): без начальной/конечной точки, длину править
//     нельзя — можно только сместить положение или удалить узел.
//
// Созданные объекты — узлы модели: size3d (размер) и line3d (вспомогательные
// линии). Формат узлов читает src/build.js (см. также src/draft3d/geom.js).
//
// Модуль ESM без node:-API. three.js импортируется — в node-тестах работает
// (проверено: three 0.186 резолвится как ESM), но чистая геометрия вынесена
// в ./geom.js, чтобы тестироваться без сцены.

import * as THREE from 'three';
import { quatRot } from '../b3d/xform.js';
import {
  vadd, vsub, vmul, vnorm, vdist, vcross, vdot,
  sizeFrame, sizeSide, size3dNode,
  panelWorldNodes, normalTowardView, cameraSidePerp, worldFrame, localToWorld,
  cursorOffsetValue, infiniteLineNode, faceEdgePoint, faceInPlaneDir,
  panelLocalEdges, polylineDirAt, edgeOffsetAxis, pointSegDistance,
  INFINITE_LENGTH,
} from './geom.js';

/** Описание инструментов: что показывать на каждом шаге. */
export const TOOL_INFO = {
  size: {
    name: 'Размер 3D',
    need: 2,
    steps: ['Укажите узел, ребро или грань для первой точки размера', 'Укажите узел, ребро или грань для второй точки размера'],
  },
  parallel: {
    name: 'Параллельная линия',
    need: 2,
    steps: [
      'Наведите курсор на грань или узел детали и щёлкните',
      'Укажите вторую точку',
      'Задайте смещение и подтвердите',
    ],
  },
  perp: {
    name: 'Перпендикуляр',
    need: 2,
    steps: [
      'Наведите курсор на грань или узел детали и щёлкните',
      'Укажите вторую точку',
      'Задайте смещение и подтвердите',
    ],
  },
  angle: {
    name: 'Линия под углом',
    need: 2,
    steps: [
      'Наведите курсор на грань или узел детали и щёлкните',
      'Укажите вторую точку',
      'Задайте смещение и подтвердите',
    ],
  },
  bisector: {
    name: 'Биссектриса',
    need: 2,
    steps: [
      'Наведите курсор на грань или узел детали и щёлкните',
      'Укажите вторую точку',
      'Задайте смещение и подтвердите',
    ],
  },
};

/** Имена узлов вспомогательных построений (как в Базисе — по типу построения). */
const AUX_NAME = {
  parallel: 'Параллельная',
  perp: 'Перпендикуляр',
  angle: 'Линия под углом',
  bisector: 'Биссектриса',
};

/**
 * Инструменты умеют строить по грани/узлу элемента (как в Базисе).
 * «Размер 3D» — только по двум точкам.
 *
 * ОТДЕЛЬНО: построение от РЕБРА (параллельная линия в Базисе) — ребро даёт
 * направление линии, отступ отсчитывается перпендикулярно ребру.
 */
const FACE_TOOLS = new Set(['parallel', 'perp', 'angle', 'bisector']);

/** Захват ребра под курсором, px (щель между курсором и ребром). */
const EDGE_PICK_PX = 7;

/**
 * Инструмент построения в 3D.
 *
 * api — см. src/draft3d/index.js (контракт интеграции).
 * Возвращает: start(mode), cancel(), isActive(), mode(), setParams(), getParams(),
 * onChange(fn), deleteNode(node), dispose().
 */
export function createTool(api) {
  const st = {
    mode: null,
    sub: null,                                // null | 'pick' | 'pick2' | 'offset'
    pts: [],                                  // выбранные точки/узлы: [{point, kind, node}]
    faces: [],                                // выбранные грани: [{point, normal, node}]
    edges: [],                                // выбранные РЁБРА: [{point, dir, poly, node, kind}]
    hover: null,                              // что под курсором: {kind, point, normal, node}
    params: { len: 20, angle: 30, length: 0, offset: 0 }, // отвод, угол, длина, смещение
    offsetMode: 'cursor',                     // 'cursor' — ведётся курсором, 'number' — числом
    attached: false,
    downX: 0,
    downY: 0,
  };
  const cbs = [];

  // узлы панели в мире — кеш по узлу (обнуляется при смене модели)
  let panelNodesCache = new WeakMap();
  // рёбра панели в мире — свой кеш
  let panelEdgesCache = new WeakMap();

  /** Сброс кеша узлов (модель могла измениться). */
  function resetNodeCache() {
    panelNodesCache = new WeakMap();
    panelEdgesCache = new WeakMap();
  }

  /* ─────────────────────── предпросмотр (three.js) ─────────────────────── */

  let preview = null;
  const ghostMat = new THREE.LineBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.9, depthTest: false });
  const dashMat = new THREE.LineDashedMaterial({
    color: 0x3aa0ff, dashSize: 12, gapSize: 8,
    transparent: true, opacity: 0.95, depthTest: false,
  });
  const baseMat = new THREE.LineBasicMaterial({ color: 0x9aa3b0, transparent: true, opacity: 0.7, depthTest: false });
  const markMat = new THREE.MeshBasicMaterial({ color: 0xffd23d, depthTest: false });
  const hoverMat = new THREE.MeshBasicMaterial({ color: 0x62d996, depthTest: false });
  const hoverEdgeMat = new THREE.LineBasicMaterial({ color: 0x62d996, transparent: true, opacity: 0.95, depthTest: false });
  const markGeo = new THREE.SphereGeometry(1, 12, 8);

  function ensurePreview() {
    if (preview) return preview;
    preview = new THREE.Group();
    preview.name = 'draft3d-preview';
    preview.renderOrder = 998;
    if (api.scene) api.scene.add(preview);
    return preview;
  }

  function clearPreview() {
    if (!preview) return;
    for (const c of [...preview.children]) {
      preview.remove(c);
      if (c.geometry && c.geometry !== markGeo) c.geometry.dispose();
    }
  }

  function markerRadius() {
    const cam = api.getCamera && api.getCamera();
    const d = cam && cam.position ? cam.position.length() : 1000;
    return Math.max(0.5, d * 0.006);
  }

  function addMarker(p, mat) {
    if (!preview || !p) return;
    const m = new THREE.Mesh(markGeo, mat || markMat);
    const r = markerRadius();
    m.scale.set(r, r, r);
    m.position.set(p.x, p.y, p.z);
    m.renderOrder = 999;
    preview.add(m);
  }

  /**
   * Линии предпросмотра. Отрезок — либо пара точек [p1,p2],
   * либо объект {p1,p2} (как возвращают построения geom.js).
   */
  function addLines(segs, mat) {
    if (!preview || !segs || !segs.length) return;
    const pos = [];
    for (const s of segs) {
      if (!s) continue;
      const a = Array.isArray(s) ? s[0] : s.p1;
      const b = Array.isArray(s) ? s[1] : s.p2;
      if (!a || !b) continue;
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const line = new THREE.LineSegments(geo, mat);
    line.renderOrder = 998;
    preview.add(line);
  }

  /**
   * ПУНКТИРНАЯ бесконечная прямая: СИММЕТРИЧНА относительно опорной точки
   * (опорная точка — середина прямой, как у создаваемой линии).
   * Это предпросмотр построения (наведение на грань/ребро, шаг смещения).
   */
  function addDashLine(anchor, dir, len) {
    if (!preview || !anchor || !dir) return;
    const d = vnorm(dir);
    if (!d) return;
    const L = len == null ? INFINITE_LENGTH : len;
    const h = vmul(d, L / 2);
    const p1 = vsub(anchor, h);
    const p2 = vadd(anchor, h);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(
      [p1.x, p1.y, p1.z, p2.x, p2.y, p2.z], 3));
    const line = new THREE.Line(geo, dashMat);
    line.computeLineDistances();
    line.renderOrder = 998;
    preview.add(line);
  }

  /* ─────────────────────── камера / нормали ─────────────────────── */

  function cameraUp() {
    const cam = api.getCamera && api.getCamera();
    if (!cam || !cam.up) return { x: 0, y: 1, z: 0 };
    const u = new THREE.Vector3(cam.up.x, cam.up.y, cam.up.z);
    if (u.lengthSq() < 1e-12) return { x: 0, y: 1, z: 0 };
    u.normalize();
    return { x: u.x, y: u.y, z: u.z };
  }

  /** Направление взгляда камеры — нормаль плоскости экрана (вглубь сцены). */
  function cameraNormal() {
    const cam = api.getCamera && api.getCamera();
    if (!cam) return null;
    const d = new THREE.Vector3();
    if (cam.getWorldDirection) cam.getWorldDirection(d);
    else d.set(0, 0, -1);
    return { x: d.x, y: d.y, z: d.z };
  }

  /** Направление НА камеру (против взгляда). */
  function towardCamera() {
    const f = cameraNormal();
    return f ? vmul(f, -1) : { x: 0, y: 0, z: 1 };
  }

  /** Направление «вправо экрана» — проекция вида на плоскость грани. */
  function cameraRight() {
    const f = cameraNormal();
    if (!f) return { x: 1, y: 0, z: 0 };
    const r = vnorm(vcross(f, cameraUp()));
    return r || { x: 1, y: 0, z: 0 };
  }

  /** Нормаль рабочей плоскости: грань детали (если попали) иначе плоскость экрана. */
  function workingNormal() {
    for (const p of st.pts) if (p.normal) return p.normal;
    return cameraNormal();
  }

  /* ─────────────────────── выбор точек и узлов ─────────────────────── */

  function toVec(p) {
    if (!p) return null;
    return { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0 };
  }

  /** Нормаль грани из результата выбора (мировая). */
  function faceNormalOf(hit) {
    const f = hit && hit.face;
    if (!f) return null;
    let n = null;
    if (typeof f.x === 'number' && typeof f.y === 'number' && typeof f.z === 'number' && !f.normal) {
      n = { x: f.x, y: f.y, z: f.z };            // уже мировая нормаль
    } else {
      const src = f.normal || f.faceNormal || f.worldNormal;
      if (!src) return null;
      n = { x: src.x, y: src.y, z: src.z };      // нормаль в ЛСК объекта
      const q = hit.node && hit.node.quat;
      if (q) {
        const r = quatRot([q.x || 0, q.y || 0, q.z || 0, q.w == null ? 1 : q.w], [n.x, n.y, n.z]);
        n = { x: r[0], y: r[1], z: r[2] };
      }
    }
    return vnorm(n);
  }

  /** Точка на плоскости экрана (параллельной камере) на глубине опорной точки. */
  function screenPlanePoint(clientX, clientY, ref) {
    const n = cameraNormal();
    if (!n) return null;
    return planePointAt(clientX, clientY, n, ref);
  }

  /**
   * Пересечение луча курсора с плоскостью (нормаль + точка на ней).
   * Нужно, чтобы смещение от грани следовало за курсором.
   */
  function planePointAt(clientX, clientY, normal, point) {
    const cam = api.getCamera && api.getCamera();
    const el = api.domElement;
    if (!cam || !el || !normal || !point) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
    if (cam.updateMatrixWorld) cam.updateMatrixWorld();
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, cam);
    const n = new THREE.Vector3(normal.x, normal.y, normal.z);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(point.x, point.y, point.z));
    const out = new THREE.Vector3();
    if (!rc.ray.intersectPlane(plane, out)) return null;
    return { x: out.x, y: out.y, z: out.z };
  }

  /** Сырой выбор под курсором (то, что отдаёт api.pickPoint). */
  function pickRaw(clientX, clientY) {
    try { return api.pickPoint ? api.pickPoint(clientX, clientY) : null; } catch (e) { return null; }
  }

  /**
   * Точка под курсором: попадание в геометрию, иначе — пересечение луча
   * с плоскостью экрана на глубине первого попадания текущего построения.
   */
  function pickAt(clientX, clientY) {
    const hit = pickRaw(clientX, clientY);
    if (hit && hit.point) {
      const p = toVec(hit.point);
      if (p) {
        const normal = faceNormalOf(hit);
        return {
          point: p,
          normal,
          onFace: !!(hit.face && hit.node && normal),
          node: hit.node || null,
        };
      }
    }
    const ref = st.pts.length ? st.pts[0].point : null;
    if (!ref) return null;
    const p = screenPlanePoint(clientX, clientY, ref);
    return p ? { point: p, normal: null, onFace: false, node: null } : null;
  }

  /**
   * Ближайший узел детали (угловая/центральная точка) к точке под курсором.
   * null — курсор не над узлом.
   */
  function nearestPanelNode(node, p) {
    if (!node || !node.panel || !node.panel.contour) return null;
    const list = panelNodesOf(node);
    if (!list.length) return null;
    let best = null, bestD = Infinity;
    for (const n of list) {
      const d = vdist(n.point, p);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best && bestD <= nodePickTolerance() ? best : null;
  }

  /**
   * Узлы панели в мире — с кешем: при каждом движении курсора считать
   * контур и мировую рамку заново слишком дорого.
   */
  function panelNodesOf(node) {
    if (!node) return [];
    let list = panelNodesCache.get(node);
    if (!list) {
      const root = api.getRoot && api.getRoot();
      list = panelWorldNodes(root, node);
      panelNodesCache.set(node, list);
    }
    return list;
  }

  /** Допуск захвата узла под курсором, мм (≈ размер узла на экране). */
  function nodePickTolerance() {
    const cam = api.getCamera && api.getCamera();
    const d = cam && cam.position ? cam.position.length() : 1000;
    return Math.max(4, d * 0.012);
  }

  /**
   * Рёбра панели в мире — с кешем (как узлы).
   * Каждое ребро: {poly: [мировые точки], kind, dir}.
   */
  function panelEdgesOf(node) {
    if (!node) return [];
    let list = panelEdgesCache.get(node);
    if (!list) {
      const root = api.getRoot && api.getRoot();
      const frame = worldFrame(root, node);
      const local = panelLocalEdges(node);
      list = local.map(e => {
        const poly = e.poly.map(p => localToWorld(frame, p));
        return { poly, kind: e.kind, dir: polylineDirAt(poly, poly[0]) };
      });
      panelEdgesCache.set(node, list);
    }
    return list;
  }

  /** Проекция мировой точки в экранные координаты (px от левого верхнего угла). */
  function projectToScreen(p) {
    const cam = api.getCamera && api.getCamera();
    const el = api.domElement;
    if (!cam || !el || !p) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    if (cam.updateMatrixWorld) cam.updateMatrixWorld();
    const v = new THREE.Vector3(p.x, p.y, p.z).project(cam);
    if (v.z > 1 || v.z < -1) return null;
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }

  /** Расстояние от точки до отрезка на экране, px. */
  function screenSegDistance(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const l2 = abx * abx + aby * aby;
    if (!(l2 > 1e-9)) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
  }

  /**
   * Ближайшее РЕБРО панели под курсором (экранное расстояние до ломаной ребра).
   * null — курсор не над ребром.
   *
   * В Базисе построение ведётся от РЕБРА: ребро задаёт направление линии,
   * отступ отсчитывается перпендикулярно ребру.
   */
  function nearestPanelEdge(node, clientX, clientY) {
    if (!node || !node.panel || !node.panel.contour) return null;
    const edges = panelEdgesOf(node);
    if (!edges.length) return null;
    const cur = { x: clientX, y: clientY };
    let best = null, bestD = Infinity;
    for (const e of edges) {
      const scr = e.poly.map(projectToScreen);
      if (scr.some(s => !s)) continue;
      for (let i = 0; i < scr.length - 1; i++) {
        const d = screenSegDistance(cur, scr[i], scr[i + 1]);
        if (d < bestD) {
          bestD = d;
          // ближайшая точка ребра в мире (в том же сегменте)
          const t = segParam(cur, scr[i], scr[i + 1]);
          const wp = {
            x: e.poly[i].x + (e.poly[i + 1].x - e.poly[i].x) * t,
            y: e.poly[i].y + (e.poly[i + 1].y - e.poly[i].y) * t,
            z: e.poly[i].z + (e.poly[i + 1].z - e.poly[i].z) * t,
          };
          best = { edge: e, point: wp, d };
        }
      }
    }
    if (!best || bestD > EDGE_PICK_PX) return null;
    const dir = polylineDirAt(best.edge.poly, best.point) || best.edge.dir;
    return { edge: best.edge, point: best.point, dir, dist: bestD };
  }

  /** Параметр точки на отрезке (0..1). */
  function segParam(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const l2 = abx * abx + aby * aby;
    if (!(l2 > 1e-9)) return 0;
    const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
    return Math.max(0, Math.min(1, t));
  }

  /**
   * Что под курсором: узел детали (приоритет) → РЕБРО → грань.
   * null — ничего подходящего.
   */
  function hoverAt(clientX, clientY) {
    const hit = pickRaw(clientX, clientY);
    if (!hit || !hit.point) return null;
    const p = toVec(hit.point);
    if (!p) return null;
    const node = hit.node || null;
    const nd = nearestPanelNode(node, p);
    if (nd) return { kind: 'point', point: nd.point, normal: null, node, nodeKind: nd.kind };
    // РЕБРО — основа построения «параллельная линия» в Базисе
    const ed = nearestPanelEdge(node, clientX, clientY);
    if (ed) {
      return { kind: 'edge', point: ed.point, dir: ed.dir, normal: null, node, edge: ed.edge };
    }
    const normal = faceNormalOf(hit);
    if (normal) return { kind: 'face', point: p, normal, node };
    return null;
  }

  /* ─────────────── размер 3D: узлы, рёбра и грани объектов ─────────────── */

  /** Экранный радиус захвата узла детали (px). */
  const NODE_PICK_PX = 8;

  /**
   * Ближайший узел детали (угол/центр) к курсору — по ЭКРАННОМУ расстоянию
   * (как ребро: пиксели, а не миллиметры): «вцепиться за угол детали».
   */
  function nearestPanelNodeScreen(node, clientX, clientY) {
    if (!node) return null;
    const list = panelNodesOf(node);
    let best = null; let bestD = Infinity;
    for (const n of list) {
      const s = projectToScreen(n.point);
      if (!s) continue;
      const d = Math.hypot(s.x - clientX, s.y - clientY);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best && bestD <= NODE_PICK_PX ? best : null;
  }

  /** Мировая нормаль плоскости детали — размерная плоскость для узла/ребра. */
  function panelNormalOf(node) {
    const root = api.getRoot && api.getRoot();
    const frame = worldFrame(root, node);
    if (!frame) return null;
    const r = quatRot(frame.q, [0, 0, 1]);
    return vnorm({ x: r[0], y: r[1], z: r[2] });
  }

  /**
   * Что под курсором для инструмента «Размер 3D»:
   *   узел детали (угол/центр) → ребро → грань → просто точка на поверхности.
   * Ровно ОДИН выбор из пикера на вызов (иначе клик «съедает» две точки).
   */
  function sizeHover(clientX, clientY) {
    const hit = pickRaw(clientX, clientY);
    if (hit && hit.point) {
      const p = toVec(hit.point);
      const node = hit.node || null;
      if (p && node) {
        const nd = nearestPanelNodeScreen(node, clientX, clientY);
        if (nd) {
          return { kind: 'point', point: nd.point, normal: panelNormalOf(node), node, nodeKind: nd.kind };
        }
        const ed = nearestPanelEdge(node, clientX, clientY);
        if (ed) {
          return { kind: 'edge', point: ed.point, dir: ed.dir, normal: panelNormalOf(node), node, edge: ed.edge };
        }
      }
      const normal = faceNormalOf(hit);
      return { kind: 'face', point: p, normal: normal || null, node };
    }
    // ничего не выбрано — точка на плоскости экрана через первую точку
    const ref = st.pts.length ? st.pts[0].point : null;
    if (!ref) return null;
    const q = screenPlanePoint(clientX, clientY, ref);
    return q ? { kind: 'face', point: q, normal: null, node: null } : null;
  }

  /** Сообщить приложению, что под курсором (подсветка грани/узла/ребра). */
  function pushHover() {
    if (!api.setHover) return;
    const h = st.hover;
    api.setHover(h ? {
      kind: h.kind,
      node: h.node || null,
      point: h.point,
      normal: h.normal || null,
      nodeKind: h.nodeKind || null,
      // РЕБРО: его ломаная в мире — приложение подсвечивает ребро.
      dir: h.dir || null,
      edgePoly: h.edge && h.edge.poly ? h.edge.poly : null,
      edgeKind: h.edge && h.edge.kind ? h.edge.kind : null,
    } : null);
  }

  function clearHover() {
    st.hover = null;
    pushHover();
  }

  /* ─────────────────────── построение (чистая часть) ─────────────────────── */

  /**
   * Грани, по которым строится: выбранные + грань под курсором.
   * Для биссектрисы грань под курсором — вторая (первая уже выбрана кликом).
   */
  function currentFaces() {
    const out = st.faces.slice();
    if (st.sub === 'pick' && st.hover && st.hover.kind === 'face') {
      const h = { point: st.hover.point, normal: st.hover.normal, node: st.hover.node };
      if (!out.length) out.push(h);
      else if (out.length === 1 && st.mode === 'bisector') out.push(h);
    }
    return out;
  }

  /**
   * Ребро, по которому строится: выбранное (кликом) или наведённое.
   * null — ребро не выбрано.
   */
  function currentEdge() {
    if (st.edges.length) return st.edges[0];
    if (st.sub === 'pick' && st.hover && st.hover.kind === 'edge') {
      return {
        point: st.hover.point, dir: st.hover.dir, node: st.hover.node,
        poly: st.hover.edge ? st.hover.edge.poly : null, kind: st.hover.edge ? st.hover.edge.kind : null,
      };
    }
    return null;
  }

  /** Вторая точка: выбранная или наведённая (шаг выбора второй точки). */
  function currentSecondPoint() {
    if (st.pts.length >= 2) return st.pts[1].point;
    if (st.sub === 'pick2' && st.hover && st.hover.kind === 'point') return st.hover.point;
    return null;
  }

  /**
   * Итоговое построение: список бесконечных линий {anchor, dir} и оси смещения
   * {anchor, axis} (ось перпендикулярна грани/базовой линии, направлена «от грани»
   * согласно текущему виду — в сторону камеры).
   * driven — можно ли вести смещение курсором: ось почти параллельна взгляду
   * (грань видна анфас) ⇒ курсор не может сдвинуть отступ — только числом.
   */
  function construction() {
    const mode = st.mode;
    const off = Number(st.params.offset) || 0;
    const toCam = towardCamera();
    const lines = [];

    // ── точечный режим: базовая линия P1 → P2 ──
    const P2 = currentSecondPoint();
    if (st.pts.length >= 1 && P2) {
      const P1 = st.pts[0].point;
      const base = vnorm(vsub(P2, P1));
      if (!base) return null;
      let dirs = [base];
      if (mode === 'perp') {
        const e = cameraSidePerp(base, toCam);
        if (!e) return null;
        dirs = [e];
      } else if (mode === 'angle') {
        const e = cameraSidePerp(base, toCam);
        if (!e) return null;
        const a = (Number(st.params.angle) || 0) * Math.PI / 180;
        const s1 = vnorm(vadd(vmul(base, Math.cos(a)), vmul(e, Math.sin(a))));
        const s2 = vnorm(vadd(vmul(base, Math.cos(a)), vmul(e, -Math.sin(a))));
        dirs = (s1 && s2 && Math.abs(a) > 1e-9) ? [s1, s2] : (s1 ? [s1] : []);
      }
      for (const dir of dirs) {
        const axis = cameraSidePerp(dir, toCam);
        if (!axis) continue;
        lines.push({ anchor: vadd(P1, vmul(axis, off)), dir });
      }
      const ax = cameraSidePerp(dirs[0] || base, toCam);
      return { lines, anchor: P1, axis: ax, driven: axisDriven(ax) };
    }

    // ── режим РЕБРА: линия ПАРАЛЛЕЛЬНА ребру, отступ перпендикулярен ребру ──
    // (так в Базисе: «параллельная линия» строится от РЕБРА элемента)
    const E = currentEdge();
    if (E && mode === 'parallel' && E.dir) {
      const dir = vnorm(E.dir);
      const axis = edgeOffsetAxis(dir, cameraNormal(), toCam);
      if (!dir || !axis) return null;
      lines.push({ anchor: vadd(E.point, vmul(axis, off)), dir });
      return { lines, anchor: E.point, axis, driven: true };
    }

    // ── режим грани ──
    const faces = currentFaces();
    if (!faces.length) return null;
    const f1 = faces[0];
    if (mode === 'bisector') {
      if (faces.length < 2) return null;
      const f2 = faces[1];
      const n1 = vnorm(f1.normal), n2 = vnorm(f2.normal);
      if (!n1 || !n2) return null;
      let dir = vnorm(vadd(n1, n2));
      if (!dir) dir = vnorm(vsub(n1, n2));
      if (!dir) return null;
      const c = faceEdgePoint(f1, f2, f2.point) || f1.point;
      const axis = vnorm(vsub(n1, n2)) || cameraSidePerp(dir, toCam);
      lines.push({ anchor: vadd(c, vmul(axis, off)), dir });
      return { lines, anchor: c, axis, driven: axisDriven(axis) };
    }
    const n = vnorm(f1.normal);
    if (!n) return null;
    const u = faceInPlaneDir(n, cameraRight(), cameraUp());
    const dirs = [];
    if (mode === 'parallel') { if (u) dirs.push(u); }
    else if (mode === 'perp') { dirs.push(n); }
    else if (mode === 'angle') {
      const a = (Number(st.params.angle) || 0) * Math.PI / 180;
      if (u) {
        const signs = Math.abs(a) < 1e-9 ? [1] : [1, -1];
        for (const sg of signs) {
          const d = vnorm(vadd(vmul(u, Math.cos(a)), vmul(n, Math.sin(a) * sg)));
          if (d) dirs.push(d);
        }
      }
    }
    const axis = normalTowardView(n, cameraNormal()) || n;
    for (const dir of dirs) lines.push({ anchor: vadd(f1.point, vmul(axis, off)), dir });
    return { lines, anchor: f1.point, axis, driven: axisDriven(axis) };
  }

  /**
   * Смещение ведётся курсором, только если ось смещения не параллельна взгляду:
   * иначе (грань/линия видна анфас) курсор не может сдвинуть отступ.
   */
  function axisDriven(axis) {
    const a = vnorm(axis);
    const f = cameraNormal();
    if (!a || !f) return true;
    return Math.abs(vdot(a, f)) < 0.98;
  }

  /* ─────────────────────── предпросмотр построения ─────────────────────── */

  function sizeGhost(f, p1, p2, off) {
    const segs = [[p1, p2]];
    if (!off) return segs;
    const d = vmul(f.Y, off);
    const a1 = vadd(p1, d);
    const a2 = vadd(p2, d);
    segs.push([p1, a1], [p2, a2], [a1, a2]);
    return segs;
  }

  /**
   * Знак отвода размерной линии: по умолчанию сторона «выше на экране»,
   * отрицательный отвод в панели параметров — сторона наоборот.
   */
  function sizeOffsetSign(f) {
    const auto = sizeSide(f, cameraUp());
    return st.params.len < 0 ? -auto : auto;
  }

  function updatePreview() {
    if (!preview) return;
    clearPreview();
    if (!st.mode) return;

    // ── размер 3D — две точки: узел детали, ребро или грань ──
    if (st.mode === 'size') {
      for (const p of st.pts) addMarker(p.point);
      const list = st.pts.map(p => p.point);
      if (st.hover) list.push(st.hover.point);
      // подсветка узла/ребра под курсором — «вцепиться за угол детали»
      if (st.hover && st.hover.kind === 'point') addMarker(st.hover.point, hoverMat);
      if (st.hover && st.hover.kind === 'edge' && st.hover.edge && st.hover.edge.poly) {
        const poly = st.hover.edge.poly;
        const segs = [];
        for (let i = 0; i < poly.length - 1; i++) segs.push([poly[i], poly[i + 1]]);
        addLines(segs, hoverEdgeMat);
      }
      if (list.length < 2) return;
      const f = sizeFrame(list[0], list[1], workingNormal());
      if (!f) return;
      const off = Math.abs(st.params.len) * sizeOffsetSign(f);
      addLines(sizeGhost(f, list[0], list[1], off), ghostMat);
      return;
    }

    // ── вспомогательные построения ──
    for (const p of st.pts) addMarker(p.point);
    for (const f of st.faces) addMarker(f.point);
    if (st.hover && st.hover.kind === 'point') addMarker(st.hover.point, hoverMat);
    // ПОДСВЕТКА РЕБРА под курсором (ребро — основа построения)
    if (st.hover && st.hover.kind === 'edge' && st.hover.edge && st.hover.edge.poly) {
      const poly = st.hover.edge.poly;
      const segs = [];
      for (let i = 0; i < poly.length - 1; i++) segs.push([poly[i], poly[i + 1]]);
      addLines(segs, hoverEdgeMat);
    }
    // выбранное ребро — тоже подсвечиваем
    if (st.edges.length && st.edges[0].poly) {
      const poly = st.edges[0].poly;
      const segs = [];
      for (let i = 0; i < poly.length - 1; i++) segs.push([poly[i], poly[i + 1]]);
      addLines(segs, hoverEdgeMat);
    }
    // базовая линия между первой и наведённой второй точкой
    if (st.sub === 'pick2' && st.pts.length === 1 && st.hover && st.hover.kind === 'point') {
      addLines([[st.pts[0].point, st.hover.point]], baseMat);
    }
    // пунктирный предпросмотр построения (бесконечная прямая)
    const c = construction();
    if (!c) return;
    for (const l of c.lines) addDashLine(l.anchor, l.dir);
  }

  /* ─────────────────────── создание узлов ─────────────────────── */

  function walk(node, fn) {
    if (!node) return;
    fn(node);
    for (const c of node.children || []) walk(c, fn);
  }

  /**
   * Следующий свободный UID (числовой — если в модели числовые UID, иначе строковый).
   * extra — UID, уже выданные в этой же команде (иначе две линии получат один UID).
   */
  function nextUid(root, extra) {
    let max = -1;
    let numeric = false;
    const used = new Set(extra || []);
    const take = s => {
      const u = Number(s);
      if (String(s).trim() !== '' && Number.isFinite(u)) {
        numeric = true;
        if (u > max) max = u;
      }
    };
    walk(root, n => {
      if (n.uid == null) return;
      used.add(String(n.uid));
      take(String(n.uid));
    });
    for (const e of used) take(e);
    if (numeric && max >= 0) return max + 1;
    let k = 1;
    while (used.has('d3d' + k)) k++;
    return 'd3d' + k;
  }

  function addNodes(nodes, label) {
    const root = api.getRoot && api.getRoot();
    if (!root) { fail('нет модели'); return false; }
    const used = [];
    for (const n of nodes) {
      n.uid = nextUid(root, used);
      used.push(String(n.uid));
      n.children = n.children || [];
      n.draft = n.type;          // как в src/b3d/adapter.js: draft='size3d'/'line3d'
      n.visible = n.visible == null ? 1 : n.visible;
    }
    const apply = () => {
      for (const n of nodes) {
        if (api.addNode) api.addNode(n, root);
        if (!root.children) root.children = [];
        if (root.children.indexOf(n) < 0) root.children.push(n);
      }
      if (api.syncSceneModel) api.syncSceneModel();
      else if (api.rebuildScene) api.rebuildScene();
      if (api.rerenderTree) api.rerenderTree();
      if (api.selectByUids) api.selectByUids(nodes.map(n => String(n.uid)));
      if (api.setDraftVisible) api.setDraftVisible(true);
    };
    const revert = () => {
      for (const n of nodes) {
        if (api.removeNode) api.removeNode(n);
        const i = root.children ? root.children.indexOf(n) : -1;
        if (i >= 0) root.children.splice(i, 1);
      }
      if (api.syncSceneModel) api.syncSceneModel();
      else if (api.rebuildScene) api.rebuildScene();
      if (api.rerenderTree) api.rerenderTree();
    };
    api.histOp(label, apply, revert);
    return true;
  }

  function label() {
    const info = TOOL_INFO[st.mode];
    return (info ? info.name : 'Построение 3D');
  }

  /** Создать узлы по собранным точкам (размер 3D). */
  function buildSizeNode() {
    const pts = st.pts.map(p => p.point);
    const nrm = workingNormal();
    const f = sizeFrame(pts[0], pts[1], nrm);
    if (!f) return null;
    return size3dNode(pts[0], pts[1], {
      normal: nrm,
      len: Math.abs(st.params.len),
      side: sizeOffsetSign(f),
      name: 'Размер',
    });
  }

  /**
   * Создать узлы по выбранной грани/точкам — условно бесконечные линии.
   */
  function buildAuxNodes() {
    const c = construction();
    if (!c || !c.lines.length) return null;
    const nodes = [];
    for (const l of c.lines) {
      const node = infiniteLineNode(l.anchor, l.dir, { name: AUX_NAME[st.mode] });
      if (node) nodes.push(node);
    }
    return nodes.length ? nodes : null;
  }

  /** Подтверждение построения по грани/точкам: создать узлы, сбросить шаг. */
  function commitAux() {
    const nodes = buildAuxNodes();
    if (!nodes) { fail('построить нечего'); return; }
    if (!addNodes(nodes, label())) return;
    resetAux();
  }

  /** Сброс шага построения (инструмент остаётся активным). */
  function resetAux() {
    st.sub = 'pick';
    st.pts = [];
    st.faces = [];
    st.edges = [];
    st.params.offset = 0;
    st.offsetMode = 'cursor';
    clearHover();
    updatePreview();
    updatePrompt();
  }

  /* ─────────────────────── состояние и подсказки ─────────────────────── */

  function currentStep() {
    const info = TOOL_INFO[st.mode];
    if (!info) return '';
    if (st.mode === 'size') {
      const i = Math.min(st.pts.length, info.steps.length - 1);
      return info.steps[i];
    }
    if (st.sub === 'pick2') return 'Укажите вторую точку (узел детали)';
    if (st.sub === 'offset') return 'Смещение — курсором или числом; щёлкните для подтверждения';
    if (st.mode === 'bisector' && st.faces.length === 1) return 'Укажите вторую грань — биссектриса угла между гранями';
    return 'Наведите курсор на грань или узел детали и щёлкните';
  }

  function updatePrompt() {
    if (!api.setStats) return;
    if (!st.mode) { api.setStats(''); notify(); return; }
    api.setStats(TOOL_INFO[st.mode].name + ': ' + currentStep());
    notify();
  }

  function notify() {
    for (const fn of cbs) {
      try { fn(state()); } catch (e) { /* подписчик не должен ломать инструмент */ }
    }
  }

  function state() {
    const c = st.mode && st.mode !== 'size' ? construction() : null;
    return {
      mode: st.mode,
      step: currentStep(),
      need: st.mode ? TOOL_INFO[st.mode].need : 0,
      count: st.pts.length,
      sub: st.sub,                                  // null | 'pick' | 'pick2' | 'offset'
      faces: st.faces.length,                       // выбранные грани
      onFace: !!(st.hover && st.hover.kind === 'face'),
      hoverKind: st.hover ? st.hover.kind : null,   // 'face' | 'point' | 'edge' | null
      hover: st.hover ? {
        kind: st.hover.kind,
        point: st.hover.point || null,
        dir: st.hover.dir || null,
        nodeKind: st.hover.nodeKind || null,
        edgeKind: st.hover.edge ? st.hover.edge.kind : null,
      } : null,
      edges: st.edges.length,                       // выбранные РЁБРА
      edge: st.edges[0] ? { point: st.edges[0].point, dir: st.edges[0].dir, kind: st.edges[0].kind } : null,
      offsetMode: st.offsetMode,
      offset: st.params.offset,
      offsetDriven: c ? c.driven !== false : true,  // смещение ведётся курсором
      params: Object.assign({}, st.params),
    };
  }

  /** Отказ: режим сбрасывается, в статус пишется причина (Базис: «не выбрана точка»). */
  function fail(msg) {
    st.mode = null;
    st.pts = [];
    st.faces = [];
    st.edges = [];
    st.sub = null;
    st.params.offset = 0;
    st.offsetMode = 'cursor';
    clearHover();
    clearPreview();
    detach();
    if (api.setStats) api.setStats('построение 3D: ' + msg);
    notify();
  }

  /* ─────────────────────── события ─────────────────────── */

  function onMove(ev) {
    if (!st.mode) return;
    if (st.mode === 'size') {
      st.hover = sizeHover(ev.clientX, ev.clientY);
      pushHover();
      updatePreview();
      return;
    }
    // шаг смещения: курсор ведёт отступ (живой предпросмотр)
    if (st.sub === 'offset') {
      updateCursorOffset(ev.clientX, ev.clientY);
      updatePreview();
      return;
    }
    st.hover = hoverAt(ev.clientX, ev.clientY);
    pushHover();
    updatePreview();
  }

  /**
   * Отступ от грани, ведомый курсором: экранная точка курсора (на плоскости
   * экрана через опорную точку) — её проекция на ось смещения.
   */
  function updateCursorOffset(clientX, clientY) {
    if (st.offsetMode !== 'cursor') return;
    const c = construction();
    if (!c || !c.axis) return;
    const q = screenPlanePoint(clientX, clientY, c.anchor);
    if (!q) return;
    const val = cursorOffsetValue(c.anchor, c.axis, q);
    st.params.offset = Math.round(val * 100) / 100;
    notify();
  }

  function onDown(ev) {
    st.downX = ev.clientX;
    st.downY = ev.clientY;
  }

  /** Клик по узлу детали (угловая/центральная точка), по РЕБРУ или по грани. */
  function handleAuxClick(h) {
    if (!h) return false;
    if (h.kind === 'point') {
      st.pts.push({ point: h.point, kind: h.nodeKind, node: h.node });
      st.sub = 'pick2';
      updatePreview();
      updatePrompt();
      return true;
    }
    // РЕБРО — опорное построение (параллельная линия)
    if (h.kind === 'edge') {
      st.edges = [{
        point: h.point, dir: h.dir, node: h.node,
        poly: h.edge ? h.edge.poly : null, kind: h.edge ? h.edge.kind : null,
      }];
      st.faces = [];
      st.sub = 'offset';
      updatePreview();
      updatePrompt();
      return true;
    }
    // грань
    const face = { point: h.point, normal: h.normal, node: h.node };
    if (st.mode === 'bisector') {
      st.faces.push(face);
      if (st.faces.length < 2) { updatePreview(); updatePrompt(); return true; }
    } else {
      st.faces = [face];
      st.edges = [];
    }
    st.sub = 'offset';
    updatePreview();
    updatePrompt();
    return true;
  }

  function onUp(ev) {
    if (!st.mode) return;
    if (ev.button !== 0) return;
    const moved = Math.abs(ev.clientX - st.downX) + Math.abs(ev.clientY - st.downY);
    if (moved > 4) return;                    // орбита камеры, а не выбор

    // ── размер 3D — две точки: узел детали, ребро или грань ──
    if (st.mode === 'size') {
      const h = sizeHover(ev.clientX, ev.clientY);
      if (!h) { fail('не выбрана точка'); return; }
      st.pts.push({ point: h.point, normal: h.normal || null, onFace: h.kind === 'face', kind: h.kind, node: h.node || null });
      st.hover = null;
      updatePreview();
      const need = TOOL_INFO[st.mode].need;
      if (st.pts.length >= need) commitSize();
      else updatePrompt();
      return;
    }

    // ── вспомогательные построения ──
    if (st.sub === 'offset') { commitAux(); return; }
    const h = hoverAt(ev.clientX, ev.clientY);
    st.hover = h;
    pushHover();
    if (!h) return;                          // клик мимо — ничего не делаем
    if (st.sub === 'pick2') {
      if (h.kind !== 'point') return;
      st.pts.push({ point: h.point, kind: h.nodeKind, node: h.node });
      st.sub = 'offset';
      updatePreview();
      updatePrompt();
      return;
    }
    handleAuxClick(h);
  }

  /** Создать узел размера по двум точкам. */
  function commitSize() {
    const pts = st.pts.map(p => p.point);
    if (vdist(pts[0], pts[1]) < 1e-6) { fail('точки отрезка совпадают'); return; }
    const node = buildSizeNode();
    if (!node) { fail('построить нечего'); return; }
    if (!addNodes([node], label())) return;
    st.pts = [];
    st.hover = null;
    updatePreview();
    updatePrompt();
  }

  function onKey(ev) {
    if (!st.mode) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;   // ввод параметров — не наш Esc/Enter
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (st.mode !== 'size' && st.sub !== 'pick') {
        // отмена текущего шага (выбор грани/точки/смещения) — назад к выбору
        st.sub = 'pick';
        st.pts = [];
        st.faces = [];
        st.edges = [];
        st.params.offset = 0;
        st.offsetMode = 'cursor';
        clearHover();
        updatePreview();
        updatePrompt();
        return;
      }
      if (st.pts.length) {
        st.pts = [];
        st.hover = null;
        st.faces = [];
        st.edges = [];
        updatePreview();
        updatePrompt();
      } else {
        cancel();
      }
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      if (st.mode === 'size') {
        if (st.pts.length >= TOOL_INFO[st.mode].need) commitSize();
        else cancel();
        return;
      }
      if (st.sub === 'offset') { commitAux(); return; }
      cancel();
    }
  }

  function attach() {
    if (st.attached) return;
    st.attached = true;
    const el = api.domElement;
    if (el) {
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointerup', onUp);
    }
    window.addEventListener('keydown', onKey, true);
  }

  function detach() {
    if (!st.attached) return;
    st.attached = false;
    const el = api.domElement;
    if (el) {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    }
    window.removeEventListener('keydown', onKey, true);
  }

  /* ─────────────────────── публичный интерфейс ─────────────────────── */

  function start(mode) {
    if (!TOOL_INFO[mode]) return false;
    resetNodeCache();
    st.mode = mode;
    st.pts = [];
    st.faces = [];
    st.edges = [];
    st.hover = null;
    st.sub = mode === 'size' ? null : 'pick';
    st.params.offset = 0;
    st.offsetMode = 'cursor';
    ensurePreview();
    attach();
    updatePreview();
    updatePrompt();
    return true;
  }

  function cancel() {
    resetNodeCache();
    st.mode = null;
    st.pts = [];
    st.faces = [];
    st.edges = [];
    st.hover = null;
    st.sub = null;
    st.params.offset = 0;
    st.offsetMode = 'cursor';
    clearHover();
    clearPreview();
    detach();
    updatePrompt();
  }

  function setParams(p) {
    if (!p) return;
    if (p.len != null) st.params.len = +p.len || 0;
    if (p.angle != null) st.params.angle = +p.angle || 0;
    if (p.length != null) st.params.length = +p.length || 0;
    if (p.offset != null) st.params.offset = +p.offset || 0;
    if (p.offsetMode) st.offsetMode = p.offsetMode === 'number' ? 'number' : 'cursor';
    updatePreview();
    notify();
  }

  /** Удалить созданный узел — с записью в историю (отмена/повтор). */
  function deleteNode(node) {
    if (!node) return false;
    const root = api.getRoot && api.getRoot();
    if (!root) return false;
    let parent = null;
    let index = -1;
    walk(root, n => {
      if (parent) return;
      const i = (n.children || []).indexOf(node);
      if (i >= 0) { parent = n; index = i; }
    });
    if (!parent) return false;
    const apply = () => {
      if (api.removeNode) api.removeNode(node);
      const i = (parent.children || []).indexOf(node);
      if (i >= 0) parent.children.splice(i, 1);
      if (api.syncSceneModel) api.syncSceneModel();
      else if (api.rebuildScene) api.rebuildScene();
      if (api.rerenderTree) api.rerenderTree();
    };
    const revert = () => {
      if (!parent.children) parent.children = [];
      if (parent.children.indexOf(node) < 0) {
        const i = Math.min(index, parent.children.length);
        parent.children.splice(i, 0, node);
      }
      if (api.syncSceneModel) api.syncSceneModel();
      else if (api.rebuildScene) api.rebuildScene();
      if (api.rerenderTree) api.rerenderTree();
    };
    api.histOp('Удалить: ' + (node.name || node.uid), apply, revert);
    return true;
  }

  function dispose() {
    cancel();
    if (preview && api.scene) api.scene.remove(preview);
    preview = null;
    markGeo.dispose();
    ghostMat.dispose();
    dashMat.dispose();
    baseMat.dispose();
    markMat.dispose();
    hoverMat.dispose();
    cbs.length = 0;
  }

  return {
    start,
    cancel,
    isActive: () => !!st.mode,
    mode: () => st.mode,
    state,
    setParams,
    getParams: () => Object.assign({}, st.params),
    onChange(fn) { if (typeof fn === 'function') cbs.push(fn); },
    deleteNode,
    dispose,
  };
}
