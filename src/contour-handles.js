// Контурные ручки панели (§render3d-plan R6): вершины внешнего контура
// передней грани как ручки редактирования. Перетаскивание вершины правит
// panel.contour.elems через editNode (снапшот/undo бесплатно); магнит к
// снап-точкам сцены (R5), Shift — орто вдоль свободной оси.
//
// Контур панели — { elems: [{t:'line'|'arc'|'circle', p1,p2,...}] }, порядок
// в файле не гарантирован — берём ВНЕШНЮЮ цепочку через chainElems (как
// shapeFromContour в build.js). Вершинных ручек нет, если в цепочке есть
// дуги (сдвиг общей вершины ломает радиус) — такие панели редактируются
// угловыми ручками манипулятора. Прямоугольные контуры (4 осевые линии)
// тоже пропускаются — их углы уже ведёт ElasticHandles.
//
// Драг работает на КОПИЯХ элементов: editNode снимает panel ДО mutate,
// живая мутация модели исказила бы undo. До применения показывается ghost.

import * as THREE from 'three';
import { chainElems, chainArea, isCcw } from './geom/contour.js';
import { nearestSnap } from './snap.js';

const SNAP_TOL_PX = 12;
const AXIS_TOL = 0.01; // мм — допуск «ребро параллельно оси» для прямоугольника

/** Внешняя цепочка контура: { elems, lists } | null. Экспорт для тестов. */
export function outerChain(contour) {
  if (!contour || !Array.isArray(contour.elems) || !contour.elems.length) return null;
  const direct = contour.elems.filter(e => e && e.t !== 'list');
  const lists = contour.elems.filter(e => e && e.t === 'list');
  const chains = chainElems(direct);
  if (!chains.length) return null;
  let outer = null, outerA = -1;
  for (const ch of chains) {
    const a = Math.abs(chainArea(ch.elems));
    if (a > outerA) { outerA = a; outer = ch; }
  }
  if (!outer || !outer.elems.length) return null;
  return { elems: outer.elems, lists };
}

/** Прямоугольный контур (4 осевые линии) — вершины ведёт ElasticHandles. */
export function isRectChain(elems) {
  if (!elems || elems.length !== 4) return false;
  for (const e of elems) {
    if (e.t !== 'line') return false;
    if (Math.abs(e.p1.x - e.p2.x) > AXIS_TOL && Math.abs(e.p1.y - e.p2.y) > AXIS_TOL) return false;
  }
  return true;
}

/** Редактируемая цепочка: замкнутая, все элементы — линии. | null */
export function editableChain(contour) {
  const ch = outerChain(contour);
  if (!ch || ch.circle) return null;
  for (const e of ch.elems) if (e.t !== 'line') return null;
  // замкнутость: конец последнего ≈ начало первого
  const a = ch.elems[ch.elems.length - 1].p2, b = ch.elems[0].p1;
  if (Math.hypot(a.x - b.x, a.y - b.y) > 0.5) return null;
  if (isRectChain(ch.elems)) return null;
  return ch;
}

/**
 * Сдвиг вершины j (конец elems[j] = начало elems[j+1]) в (x, y).
 * Чистая функция над массивом элементов (элементы уже клоны). Для тестов.
 */
export function applyVertexMove(elems, j, x, y) {
  const n = elems.length;
  elems[j].p2 = { x, y };
  const k = (j + 1) % n;
  if (elems[k].t !== 'circle') elems[k].p1 = { x, y };
  return elems;
}

/**
 * Локальный z передней грани объекта узла — максимум z по углам габаритов
 * ВСЕХ мешей под ним, пересчитанный в локальную СК самого объекта.
 * Раньше для группы (objByUid регистрирует группу раньше меша) брался
 * МИРОВОЙ z из Box3.setFromObject и подставлялся как локальный в vtxLocal —
 * у любой повёрнутой панели ручки улетали от грани.
 */
export function faceZOf(obj) {
  if (!obj) return 0;
  obj.updateMatrixWorld(true);
  let maxZ = -Infinity;
  const corner = new THREE.Vector3();
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox;
    if (!bb) return;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
      corner.set(x, y, z).applyMatrix4(o.matrixWorld);
      obj.worldToLocal(corner);
      if (corner.z > maxZ) maxZ = corner.z;
    }
  });
  return Number.isFinite(maxZ) ? maxZ : 0;
}

export class ContourHandles {
  constructor(scene, opts) {
    this.scene = scene;
    this.opts = opts || {};
    this.group = new THREE.Group();
    this.group.renderOrder = 999;
    this.group.visible = false;
    scene.add(this.group);

    this.node = null;
    this.obj = null;          // THREE-объект узла (objByUid)
    this.workElems = null;    // клоны элементов внешней цепочки (драг)
    this.faceZ = 0;           // локальный z грани с ручками
    this.handles = [];        // [{ mesh, idx }]
    this.drag = null;
    this.hoverIdx = -1;
    this.blockSelect = false;  // как у ElasticHandles: гасит click-выбор после драга
    this._onDown = this.onPointerDown.bind(this);
    this._onMove = this.onPointerMove.bind(this);
    this._onUp = this.onPointerUp.bind(this);

    this.markerGeo = new THREE.SphereGeometry(1, 12, 8);
    this.markerMat = new THREE.MeshBasicMaterial({ color: 0x62d996, depthTest: false, transparent: true, opacity: 0.95 });
    this.markerMatHover = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 1 });
    this.ghostMat = new THREE.LineBasicMaterial({ color: 0x62d996, depthTest: false, transparent: true, opacity: 0.9 });
  }

  attach(dom) {
    // capture + раньше ElasticHandles (порядок регистрации): picked вершина
    // съедает pointerdown, чтобы угловые ручки не начали свой драг
    dom.addEventListener('pointerdown', this._onDown, true);
    addEventListener('pointermove', this._onMove);
    addEventListener('pointerup', this._onUp);
    this.dom = dom;
  }

  dispose() {
    if (this.dom) this.dom.removeEventListener('pointerdown', this._onDown, true);
    removeEventListener('pointermove', this._onMove);
    removeEventListener('pointerup', this._onUp);
    this.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
  }

  show(node) {
    this.clear();
    if (!node || !node.panel) return;
    const ch = editableChain(node.panel.contour);
    if (!ch) return;
    const obj = this.opts.getObject ? this.opts.getObject(node.uid) : null;
    if (!obj) return;
    this.node = node;
    this.obj = obj;
    // клоны: editNode снимает panel до mutate — модель не трогаем до применения
    this.workElems = ch.elems.map(e => JSON.parse(JSON.stringify(e)));
    this.lists = ch.lists.map(e => JSON.parse(JSON.stringify(e)));
    // грань ручек — внешняя по локальному z (экструзия бывает и в −Z);
    // obj — группа узла: z считаем в её локальной СК (faceZOf)
    this.faceZ = faceZOf(obj);
    for (let j = 0; j < this.workElems.length; j++) {
      const m = new THREE.Mesh(this.markerGeo, this.markerMat);
      m.userData.idx = j;
      m.position.copy(this.vtxWorld(j));
      this.group.add(m);
      this.handles.push({ mesh: m, idx: j });
    }
    // THREE.js r180+: LineLoop удалён — используем Line с замкнутым контуром
    // (первая точка повторяется в конце, см. _updateGhost).
    this.ghost = new THREE.Line(new THREE.BufferGeometry(), this.ghostMat);
    this.group.add(this.ghost);
    this._updateGhost();
    this.group.visible = true;
    this._updateScale();
  }

  clear() {
    for (const h of this.handles) this.group.remove(h.mesh);
    this.handles = [];
    if (this.ghost) { this.group.remove(this.ghost); this.ghost.geometry.dispose(); this.ghost = null; }
    this.group.visible = false;
    this.drag = null;
    this.hoverIdx = -1;
    this.workElems = null;
    this.node = null; this.obj = null;
  }

  hide() { this.clear(); }

  vtxLocal(j) {
    const e = this.workElems[j % this.workElems.length];
    return new THREE.Vector3(e.p2.x, e.p2.y, this.faceZ);
  }
  vtxWorld(j) { return this.obj.localToWorld(this.vtxLocal(j)); }

  _updateScale() {
    if (!this.handles.length || !this.obj) return;
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return;
    const d = cam.position.distanceTo(this.vtxWorld(0));
    const s = Math.max(2, d * 0.012);
    for (const h of this.handles) h.mesh.scale.setScalar(s);
  }

  _updateGhost() {
    const pts = this.workElems.map((_, j) => this.vtxWorld(j));
    // LineLoop больше не поддерживается (THREE r180+) — замыкаем контур вручную:
    // добавляем первую точку в конец, чтобы Line соединил последний с первой.
    if (pts.length > 1) pts.push(pts[0].clone());
    this.ghost.geometry.dispose();
    this.ghost.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }

  _cursorRay(e) {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.opts.getCamera());
    return ray;
  }

  pick(e) {
    if (!this.group.visible) return -1;
    const hits = this._cursorRay(e).intersectObjects(this.handles.map(h => h.mesh), false);
    return hits.length ? hits[0].object.userData.idx : -1;
  }

  onPointerDown(e) {
    if (e.button !== 0 || !this.group.visible) return false;
    const idx = this.pick(e);
    if (idx < 0) return false;
    const cam = this.opts.getCamera();
    if (!cam) return false;
    const nLocal = new THREE.Vector3(0, 0, 1).transformDirection(this.obj.matrixWorld);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nLocal, this.vtxWorld(idx));
    const p0 = new THREE.Vector3();
    if (!this._cursorRay(e).ray.intersectPlane(plane, p0)) return false;
    e.stopImmediatePropagation();
    e.preventDefault();
    this.blockSelect = true;
    this.drag = {
      idx, plane,
      startXY: { x: this.workElems[idx].p2.x, y: this.workElems[idx].p2.y },
      snapPts: null,
      moved: false,
    };
    return true;
  }

  onPointerMove(e) {
    if (!this.group.visible) return false;
    if (this.drag) {
      const p = new THREE.Vector3();
      if (!this._cursorRay(e).ray.intersectPlane(this.drag.plane, p)) return true;
      const local = this.obj.worldToLocal(p.clone());
      let x = local.x, y = local.y;

      // SHIFT — орто: вдоль свободной оси (та, вдоль которой НЕ идут рёбра соседей)
      const n = this.workElems.length;
      const prev = this.workElems[(this.drag.idx - 1 + n) % n];
      const next = this.workElems[(this.drag.idx + 1) % n];
      const prevX = Math.abs(prev.p2.x - prev.p1.x) <= AXIS_TOL, prevY = Math.abs(prev.p2.y - prev.p1.y) <= AXIS_TOL;
      const nextX = Math.abs(next.p2.x - next.p1.x) <= AXIS_TOL, nextY = Math.abs(next.p2.y - next.p1.y) <= AXIS_TOL;
      const freeX = prevY && nextY, freeY = prevX && nextX;
      if (e.shiftKey) {
        if (freeX && !freeY) y = this.drag.startXY.y;
        else if (freeY && !freeX) x = this.drag.startXY.x;
        else if (Math.abs(x - this.drag.startXY.x) < Math.abs(y - this.drag.startXY.y)) x = this.drag.startXY.x;
        else y = this.drag.startXY.y;
      }

      // магнит к снап-точкам сцены (свои точки исключены в провайдере узла)
      if (this.opts.getSnapPoints) {
        if (!this.drag.snapPts) {
          const all = this.opts.getSnapPoints();
          const uid = this.node && this.node.uid !== undefined ? String(this.node.uid) : null;
          this.drag.snapPts = all ? (uid ? all.filter(s => s.uid !== uid) : all) : [];
        }
        if (this.drag.snapPts.length) {
          const cam = this.opts.getCamera();
          const r = this.dom.getBoundingClientRect();
          const cand = this.obj.localToWorld(new THREE.Vector3(x, y, this.faceZ));
          const near = nearestSnap([cand.x, cand.y, cand.z],
            this.drag.snapPts, cam, r.width, r.height, SNAP_TOL_PX, THREE);
          if (near) {
            const sl = this.obj.worldToLocal(new THREE.Vector3(near.pt.p[0], near.pt.p[1], near.pt.p[2]));
            x = sl.x; y = sl.y;
            this.opts.setSnapFeedback && this.opts.setSnapFeedback(near.pt.p, []);
          } else {
            this.opts.clearSnapFeedback && this.opts.clearSnapFeedback();
          }
        }
      }

      applyVertexMove(this.workElems, this.drag.idx, x, y);
      this.drag.moved = true;
      this._updateGhost();
      const hm = this.handles.find(h => h.idx === this.drag.idx);
      if (hm) hm.mesh.position.copy(this.vtxWorld(this.drag.idx));
      this.opts.setStatus && this.opts.setStatus(
        `вершина ${this.drag.idx + 1}: x ${x.toFixed(1)}, y ${y.toFixed(1)} мм${e.shiftKey ? ' · орто' : ''}`);
      return true;
    }
    // hover
    const idx = this.pick(e);
    if (idx !== this.hoverIdx) {
      if (this.hoverIdx >= 0) {
        const old = this.handles.find(h => h.idx === this.hoverIdx);
        if (old) old.mesh.material = this.markerMat;
      }
      this.hoverIdx = idx;
      if (idx >= 0) {
        const h = this.handles.find(h => h.idx === idx);
        if (h) h.mesh.material = this.markerMatHover;
      }
      this.opts.setCursor && this.opts.setCursor(idx >= 0 ? 'grab' : '');
    }
    return false;
  }

  onPointerUp() {
    if (!this.drag) return false;
    const d = this.drag;
    this.drag = null;
    this.opts.clearSnapFeedback && this.opts.clearSnapFeedback();
    // click придёт после pointerup — сбрасываем флаг отложенно (как ElasticHandles)
    setTimeout(() => { this.blockSelect = false; }, 0);
    if (d.moved && this.opts.onEdit && this.node) {
      const elems = this.workElems.map(e => JSON.parse(JSON.stringify(e)));
      const lists = this.lists;
      this.opts.onEdit(this.node, 'Контур панели: вершина ' + (d.idx + 1), nn => {
        nn.panel.contour = Object.assign({}, nn.panel.contour, { elems: [...elems, ...lists] });
      });
    }
    return true;
  }
}
