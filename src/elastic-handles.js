// src/elastic-handles.js — МАНИПУЛЯТОР узла (gumball) и секущих плоскостей.
//
// Для выделенного узла показываем:
//   • ГАБАРИТНУЮ РАМКУ (рёбра bbox) — видно всегда, при перетаскивании —
//     «живая»: показывает, куда придёт новый габарит блока;
//   • 3 ОСИ (X/Y/Z) — тянуть ⇒ переместить узел. Оси идут из ОПОРНОЙ ТОЧКИ
//     (якоря) вдоль ЛОКАЛЬНЫХ осей объекта (его ЛСК) ⇒ манипулятор вращается
//     вместе с объектом;
//   • 3 КОЛЬЦА ПОВОРОТА — по одному на локальную ось, радиус — в габаритах
//     стрелки (не «летают» далеко за объект); кольцо хранит ТЕКУЩИЙ угол
//     поворота объекта, при перетаскивании показывает величину, клик — ввод;
//   • для БЛОКА дополнительно:
//       – 6 ГРАНЕЙ bbox — тянуть грань по её нормали ⇒ изменить размер блока
//         по этой оси (ровно то, что делает секущая плоскость);
//       – 8 УГЛОВ bbox — тянуть ⇒ изменить размер сразу по двум-трём осям;
//       • СЕКУЩИЕ ПЛОСКОСТИ блока — манипуляторы ЗОН растяжения: плоскость —
//         место «разрыва», в котором идёт растяжение (документация Базиса).
//         Перетаскивание плоскости меняет ЕЁ ПОЛОЖЕНИЕ (параметр), а не
//         геометрию модели: геометрия меняется при изменении РАЗМЕРА блока.
//
// ОПОРНАЯ ТОЧКА (якорь) — от неё идут стрелки и вокруг неё вращаются кольца;
// выбирается в настройках манипулятора: центр объекта / угол / центр грани
// (в ЛСК объекта).
//
// Правила взаимодействия:
//   • перетаскивание ограничено осью (drag-плоскость содержит ось и не
//     параллельна лучу указателя); угол тянется свободно — в плоскости взгляда;
//   • во время перетаскивания модель НЕ трогаем — правится только манипулятор
//     и рамка габарита (предпросмотр нового габарита), иначе пересборка сцены
//     рвёт перетаскивание;
//   • клик по манипулятору грани (без перетаскивания) — ввод значения:
//     СМЕЩЕНИЕ ГРАНИ наружу (+/− мм) ИЛИ ИТОГОВЫЙ РАЗМЕР по этой оси (переключатель);
//   • клик по секущей плоскости — ввод её ПОЛОЖЕНИЯ (мм);
//   • клик по кольцу поворота — ввод УГЛА (°, абсолютный);
//   • по отпусканию вызывается onResize(node, [{axis, delta, side}]) или
//     onMove(node, deltaWorld) или onPlaneMove(node, {axis, index, newPos}) или
//     onRotate(node, {axis, angle}) — модель меняется уже там.
//
// Соглашение по знакам (единое для граней, углов и плоскостей):
//   delta — знаковое смещение ВДОЛЬ МИРОВОЙ оси, мм;
//   side  — 1: «дальняя» грань (max, блок растёт/сжимается наружу);
//           0: «ближняя» грань (min, блок растёт/сжимается внутрь).

import { icon } from './ui/design/icons.js';
import * as THREE from 'three';
import { quatRot } from './b3d/xform.js';
import {
  nearestSnap, trackCursor, orthoLockScreen, snapAxisPoint,
} from './snap.js';

// Порог магнита к снап-точкам/направляющим, px (§render3d-plan R5)
const SNAP_TOL_PX = 12;
// радиус сбора «активных» точек smart track (направляющие строятся от них), px
const TRACK_COLLECT_PX = 40;

const AXES = [
  { i: 0, dir: new THREE.Vector3(1, 0, 0), color: 0xff5f56, name: 'X' },
  { i: 1, dir: new THREE.Vector3(0, 1, 0), color: 0x5fd35f, name: 'Y' },
  { i: 2, dir: new THREE.Vector3(0, 0, 1), color: 0x5f8cff, name: 'Z' },
];

// Rhino Gumball: размер манипулятора НЕ зависит от объекта и зума —
// постоянные ЭКРАННЫЕ пиксели (k = мм/пиксель на глубине якоря, см. show()).
// Стрелки 62px, кольца R40px, ручки 3–10px, толщина стержня/кольца ~1.6px.
const AXIS_LEN_PX = 62;    // длина стрелки оси, px
const AXIS_MOVE_LEN_PX = 56; // длина стрелок манипулятора операции, px
const RING_R_PX = 40;      // радиус кольца поворота, px
const RING_TUBE_PX = 0.8;  // толщина видимого кольца, px (тонко, как в Rhino)
const RING_GRAB_PX = 5;    // «хват» кольца (невидимая зона захвата), px

/**
 * Вектор направления из любой формы: THREE.Vector3 / массив [x,y,z] / {x,y,z}.
 * Нужно потому, что Vector3 не поддерживает индексацию: чтение dir[0] у
 * Vector3 давало undefined ⇒ вектор обнулялся (см. makeRing).
 */
function dirToVec3(d) {
  if (!d) return null;
  if (d.isVector3) return d.clone();
  if (Array.isArray(d)) return new THREE.Vector3(d[0] || 0, d[1] || 0, d[2] || 0);
  if (typeof d.x === 'number') return new THREE.Vector3(d.x, d.y || 0, d.z || 0);
  return null;
}

/**
 * Локальный габарит объекта: углы МИРОВОГО bbox'а, переведённые в ЛСК узла.
 * Ось ЛСК — мировая ось X (как в model.xml), начало — центр мирового bbox'а.
 */
function localBoxOf(min, max, q) {
  const lmin = [Infinity, Infinity, Infinity];
  const lmax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = [
      (i & 1 ? max[0] : min[0]) - (min[0] + max[0]) / 2,
      (i & 2 ? max[1] : min[1]) - (min[1] + max[1]) / 2,
      (i & 4 ? max[2] : min[2]) - (min[2] + max[2]) / 2,
    ];
    const r = quatRot(q, p);
    for (let a = 0; a < 3; a++) {
      if (r[a] < lmin[a]) lmin[a] = r[a];
      if (r[a] > lmax[a]) lmax[a] = r[a];
    }
  }
  return { min: lmin, max: lmax };
}

/**
 * Опорная точка в ЛСК: центр / угол (8 вариантов) / центр грани (6 вариантов).
 * anchor = {kind:'center'|'corner'|'face', idx?, axis?, side?}
 */
function anchorLocal(anchor, lb) {
  const mid = [(lb.min[0] + lb.max[0]) / 2, (lb.min[1] + lb.max[1]) / 2, (lb.min[2] + lb.max[2]) / 2];
  const a = anchor || { kind: 'center' };
  if (a.kind === 'corner') {
    const i = a.idx | 0;
    return [
      (i & 1 ? lb.max[0] : lb.min[0]),
      (i & 2 ? lb.max[1] : lb.min[1]),
      (i & 4 ? lb.max[2] : lb.min[2]),
    ];
  }
  if (a.kind === 'face') {
    const ax = a.axis | 0;
    const p = mid.slice();
    p[ax] = a.side ? lb.max[ax] : lb.min[ax];
    return p;
  }
  return mid;
}

/** Индекс мировой оси, наиболее совпадающей с направлением (для движка ресайза). */
function dominantAxisOf(v) {
  const a = Math.abs(v[0]), b = Math.abs(v[1]), c = Math.abs(v[2]);
  return a >= b && a >= c ? 0 : (b >= c ? 1 : 2);
}

function mat(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity, side: THREE.DoubleSide });
}
function lineMat(color, opacity = 0.9) {
  return new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity });
}

export class ElasticHandles {
  /**
   * @param {THREE.Scene} scene
   * @param {object} opts {
   *   getCamera(): THREE.Camera,
   *   onResize(node, axes): void,     // axes: [{axis, delta, side}]
   *   onMove(node, deltaWorld): void, // сдвиг узла в мировой системе
   * }
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.opts = opts || {};
    this.group = new THREE.Group();
    this.group.name = 'elastic-handles';
    this.group.visible = false;
    this.group.renderOrder = 999;
    scene.add(this.group);
    this.ray = new THREE.Raycaster();
    this.items = [];        // интерактивные манипуляторы
    this.planeItems = [];   // секущие плоскости блока (манипуляторы положения)
    this.node = null;
    this.info = null;
    this.blockSelect = false;
    this.frame = null;      // рамка габарита (предпросмотр)
    this.handleScale = 1;   // масштаб рычагов/ручек под размер объекта
    this.ghost = null;      // полупрозрачный фантом при перемещении/повороте
    this.cornerMeshes = [];
    this.faceHandles = [];
    this.baseBox = null;    // исходный габарит (для предпросмотра)
    // ── привязки/smart track (§R5) ──
    this.snapPts = null;      // точки сцены на время драга (из opts.getSnapPoints)
    this.trackActive = [];    // «активные» точки — от них строятся направляющие
    this.snapMarker = null;   // маркер снап-точки
    this.snapGuideLines = null; // направляющие smart track
    this.snapFeedbackNode = null;
    this._onDown = this.onPointerDown.bind(this);
    this._onMove = this.onPointerMove.bind(this);
    this._onUp = this.onPointerUp.bind(this);
    this._onKey = (e) => {
      if (e.key !== 'Escape') return;
      // Esc во время перетаскивания — отмена: модель ещё не менялась
      // (правка пишется в onPointerUp), поэтому достаточно сбросить превью.
      if (this.drag) this.cancelDrag(); else this.closeInput();
    };
  }

  /**
   * Миллиметров на экранный пиксель на глубине мировой точки (камера → точка):
   * ручки манипулятора масштабируем по ЭКРАНУ (как Rhino/TransformControls),
   * а не по габариту объекта — иначе у мелкой детали на отдалении ручки
   * невидимы, а вблизи превращаются в большие кубы.
   */
  _worldPerPx(cam, worldPoint) {
    if (!cam) return 0;
    const r = this.dom ? this.dom.getBoundingClientRect() : null;
    const hPx = Math.max(1, r ? r.height : 1);
    if (cam.isOrthographicCamera) return (cam.top - cam.bottom) / (cam.zoom || 1) / hPx;
    const dist = worldPoint ? cam.position.distanceTo(worldPoint) : 0;
    if (!(dist > 0)) return 0;
    return 2 * dist * Math.tan(((cam.fov || 50) * Math.PI / 180) / 2) / hPx;
  }

  attach(dom) {
    this.dom = dom;
    dom.addEventListener('pointerdown', this._onDown, true);
    addEventListener('pointermove', this._onMove);
    addEventListener('pointerup', this._onUp);
    addEventListener('keydown', this._onKey);
  }

  dispose() {
    if (this.dom) {
      this.dom.removeEventListener('pointerdown', this._onDown, true);
      removeEventListener('pointermove', this._onMove);
      removeEventListener('pointerup', this._onUp);
      removeEventListener('keydown', this._onKey);
    }
    this.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
  }

  /**
   * Полная очистка манипулятора.
   * Удаляем ВСЕ объекты группы: и «учтённые» ручки, и рамку габарита, и
   * полупрозрачные грани/плоскости — иначе при каждом перестроении (после
   * правки, смены выделения, смены проекта) они наслаивались друг на друга.
   */
  clear() {
    this.hideValue();
    for (const child of this.group.children.slice()) {
      this.group.remove(child);
      child.traverse((o) => {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        const m = o.material;
        if (!m) return;
        if (Array.isArray(m)) m.forEach(x => x.dispose && x.dispose());
        else if (m.dispose) m.dispose();
      });
    }
    this.items = [];
    this.planeItems = [];
    this.frame = null;
    this.cornerMeshes = [];
    this.faceHandles = [];
    this.baseBox = null;
    this._ghostEnd();
  }

  hide() {
    this.closeInput();
    this.clear();
    this.group.visible = false;
    this.node = null;
    this.info = null;
    this.drag = null;
    this.anchor = null;
    this.localAxes = null;
  }

  /**
   * Живой рескейл при зуме (Rhino Gumball): размер манипулятора на экране
   * ПОСТОЯНЕН — при изменении мм/пиксель больше чем на ~25% перестраиваем
   * его с новым handleScale. Во время драга/ввода не трогаем.
   * @returns {boolean} перестроили ли
   */
  maybeRescale() {
    if (!this.group.visible || !this.node || !this.info || !this.anchor) return false;
    if (this.drag || this.input) return false;
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return false;
    const u = this._worldPerPx(cam, new THREE.Vector3(this.anchor[0], this.anchor[1], this.anchor[2]));
    const k0 = this.handleScale || 0;
    if (!(u > 0) || !(k0 > 0)) return false;
    // Порог ~0.8% (≈0.5px на стрелке 62px): перестроение почти каждый кадр
    // зума незаметно по шагу размера (раньше 25% давало рывки).
    const r = u / k0;
    if (r > 0.992 && r < 1.008) return false;
    this.show(this.node, this.info);
    return true;
  }

  // ─────────────────────────── построение манипулятора ───────────────────────────

  /**
   * Локальная ось узла, соответствующая МИРОВОЙ оси: {localAxis, sign}.
   * Нужна, чтобы мировые позиции (секущие плоскости, стороны граней) перевести
   * в ЛСК объекта: манипулятор строится в ЛСК и вращается вместе с объектом.
   */
  localAxisForWorld(aw) {
    let best = 0, bestVal = -Infinity;
    for (let la = 0; la < 3; la++) {
      const d = this.localAxes[la];
      const v = Math.abs(d.getComponent(aw));
      if (v > bestVal) { bestVal = v; best = la; }
    }
    const sign = this.localAxes[best].getComponent(aw) >= 0 ? 1 : -1;
    return { localAxis: best, sign };
  }

  /** Мировая точка локальной точки группы (манипулятор живёт в ЛСК объекта). */
  toWorld(v) {
    const p = new THREE.Vector3(v[0] || 0, v[1] || 0, v[2] || 0);
    this.group.updateMatrixWorld(true);
    return this.group.localToWorld(p);
  }

  /**
   * @param {object} node узел модели
   * @param {object} info {
   *   planes:[{axis,pos}], bbox:{min:[x,y,z],max:[x,y,z]},
   *   localBox:{min,max} — ОРИЕНТИРОВАННЫЙ габарит в ЛСК узла (если задан,
   *                     манипулятор строится в ЛСК и вращается вместе с объектом);
   *   origin:[x,y,z] — мировое начало ЛСК узла;
   *   quat:[x,y,z,w] — МИРОВОЙ кватернион узла (оси манипулятора = его ЛСК),
   *   anchor:{kind:'center'|'corner'|'face', idx?, axis?, side?} — опорная точка,
   *   rot:{0:рад,1:рад,2:рад} — текущий поворот по мировым осям (для ввода),
   *   snap:0|15|45|90 — шаг привязки поворота, °
   * }
   */
  show(node, info) {
    this.clear();
    this.closeInput();
    this.node = node;
    this.info = info;
    if (!node || !info || (!info.bbox && !info.localBox)) { this.group.visible = false; return; }

    // ── ЛОКАЛЬНАЯ РАМКА: манипулятор живёт в ЛСК узла, поэтому рамка, углы,
    //    грани и секущие плоскости ВРАЩАЮТСЯ ВМЕСТЕ С ОБЪЕКТОМ.
    const q = info.quat || [0, 0, 0, 1];
    const localBox = info.localBox || null;
    const origin = info.origin || null;
    this.localFrame = !!(localBox && origin);
    this.origin = origin ? origin.slice() : null;
    if (this.localFrame) {
      this.group.position.set(origin[0], origin[1], origin[2]);
      this.group.quaternion.set(q[0], q[1], q[2], q[3]);
    } else {
      this.group.position.set(0, 0, 0);
      this.group.quaternion.set(0, 0, 0, 1);
    }
    this.group.updateMatrixWorld(true);

    const box = this.localFrame
      ? { min: localBox.min.slice(), max: localBox.max.slice() }
      : { min: info.bbox.min.slice(), max: info.bbox.max.slice() };
    const { min, max } = box;
    // Панель: локальный габарит из subtreeBBoxLocal идёт только по контуру
    // (z вырожден в 0) — толщину добавляем здесь, иначе ручки висят в
    // средней плоскости z=0 и не выходят на front-плоскость панели.
    if (node.panel && this.localFrame) {
      const t = Number(node.panel.thickness) || 0;
      min[2] = Math.min(min[2], Math.min(0, t));
      max[2] = Math.max(max[2], Math.max(0, t));
    }
    this.baseBox = { min: min.slice(), max: max.slice() };
    const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const diag = Math.hypot(size[0], size[1], size[2]);
    // Рычаги и ручки масштабируем ВМЕСТЕ с габаритом: у мелкой фурнитуры
    // gumball не должен быть крупнее самого объекта и закрывать его.
    let k = this.handleScale = Math.max(0.28, Math.min(1, diag / 320));
    const isBlock = node.type === 'block';
    const isPanel = !!node.panel;
    const resizable = isBlock || isPanel;
    // Панель масштабируется ТОЛЬКО в своей плоскости: ось толщины — наименьшая.
    // У блока оси можно ограничить извне через info.resizeAxes.
    let resizeAxes = [0, 1, 2];
    if (isPanel) {
      // Контур панели всегда в локальных X/Y; Z — толщина.
      resizeAxes = [0, 1];
    }
    if (Array.isArray(info.resizeAxes)) {
      // пустой массив — узел НЕ растягивается (комплект фурнитуры): граней нет
      resizeAxes = info.resizeAxes.filter(a => a >= 0 && a < 3);
    }

    // ── ЛСК ОБЪЕКТА: оси манипулятора = локальные оси узла (в мире).
    this.localAxes = AXES.map((a) => {
      const r = quatRot(q, [a.dir.x, a.dir.y, a.dir.z]);
      return new THREE.Vector3(r[0], r[1], r[2]).normalize();
    });
    this.rotSnap = Number(info.snap) || 0;
    this.rotCurrent = info.rot || {};

    // ── ОПОРНАЯ ТОЧКА (якорь): центр / угол / центр грани — в ЛСК узла.
    const lb = this.localFrame ? { min, max } : localBoxOf(min, max, q);
    const la = anchorLocal(info.anchor, lb);
    const aw = quatRot(q, la);
    // ОПОРНАЯ ТОЧКА: в локальной рамке — локальная (её рисует группа с
    // поворотом объекта), в мировой — мировая. this.anchor всегда МИРОВОЙ —
    // он идёт точкой опоры при повороте.
    const anchor = this.localFrame ? la.slice() : [c[0] + aw[0], c[1] + aw[1], c[2] + aw[2]];
    this.anchor = this.localFrame
      ? this.toWorld(anchor).toArray()
      : anchor.slice();
    this.anchorLocal = anchor.slice();
    // Экранный масштаб ручек: 1k = 1 пиксель на глубине якоря. БЕЗ cap'ов:
    // cap 12 мм/px ломал постоянство на дальних планах (ручки мельчали), а
    // объектные длины стрелок (0.18·bbox) раздували gumball на всю деталь.
    // maybeRescale() перестраивает манипулятор при зуме — размер на экране
    // постоянен всегда (как Rhino Gumball).
    {
      const cam = this.opts.getCamera ? this.opts.getCamera() : null;
      const u = cam ? this._worldPerPx(cam, new THREE.Vector3(this.anchor[0], this.anchor[1], this.anchor[2])) : 0;
      if (u > 0 && Number.isFinite(u)) k = this.handleScale = Math.max(0.02, u);
    }

    // НАПРАВЛЕНИЯ ДЛЯ ПОСТРОЕНИЯ ГЕОМЕТРИИ: в локальной рамке — локальные оси
    // объекта (поворот даёт группа), иначе — их направления в мире.
    this.axisDirs = this.localFrame
      ? AXES.map((a) => new THREE.Vector3(a.dir.x, a.dir.y, a.dir.z))
      : this.localAxes;

    // ── МАНИПУЛЯТОР ОПЕРАЦИИ (отверстия): только три оси переноса в ЛСК
    //    панели из точки операции. Рамка/кольца/грани/углы не имеют смысла
    //    (тянутся только стрелки — точный перенос точки входа по x/y/z).
    if (info.moveOnly) {
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < 3; i++) {
        const a = AXES[i];
        const dir = this.axisDirs[i];
        const len = AXIS_MOVE_LEN_PX * k;
        const tipOff = 6 * k;
        const qq = new THREE.Quaternion().setFromUnitVectors(up, dir);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.8 * k, 0.8 * k, len, 10), mat(a.color));
        m.renderOrder = 999;
        m.quaternion.copy(qq);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(2.5 * k, 10 * k, 12), mat(a.color));
        tip.renderOrder = 999;
        tip.quaternion.copy(qq);
        const start = new THREE.Vector3(anchor[0], anchor[1], anchor[2]);
        const mid = start.clone().addScaledVector(dir, len / 2);
        const end = start.clone().addScaledVector(dir, len);
        m.position.copy(mid);
        tip.position.copy(end.clone().addScaledVector(dir, tipOff));
        const hit = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(6 * k, 3 * k), Math.max(6 * k, 3 * k), len, 8), mat(a.color, 0));
        hit.renderOrder = 999;
        hit.quaternion.copy(qq);
        hit.position.copy(mid);
        this.group.add(m); this.group.add(tip); this.group.add(hit);
        const it = {
          kind: 'axis', mesh: m, hitMesh: hit, axis: i, base: start.toArray(),
          dir: dir.toArray(),                        // направление в системе группы
          worldDir: this.localAxes[i].toArray(),     // направление в МИРЕ (перетаскивание)
          len, tipOff, localAxis: i,
        };
        this.items.push(it);
        this.items.push({ ...it, mesh: tip, tip: true });
      }
      this.group.visible = true;
      return;
    }

    // 1. Рамка габарита (рёбра) — при перетаскивании показывает новый габарит
    this.frame = new THREE.LineSegments(this.frameGeometry(min, max), lineMat(0x4a90d9, 0.95));
    this.frame.renderOrder = 998;
    this.group.add(this.frame);

    // 2. Оси перемещения: из ОПОРНОЙ ТОЧКИ вдоль ЛОКАЛЬНЫХ осей объекта.
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 3; i++) {
      const a = AXES[i];
      const dir = this.axisDirs[i];
      const len = AXIS_LEN_PX * k;
      const tipOff = 6 * k;
      const qq = new THREE.Quaternion().setFromUnitVectors(up, dir);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.8 * k, 0.8 * k, len, 10), mat(a.color));
      m.renderOrder = 999;
      m.quaternion.copy(qq);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(2.5 * k, 10 * k, 12), mat(a.color));
      tip.renderOrder = 999;
      tip.quaternion.copy(qq);
      const start = new THREE.Vector3(anchor[0], anchor[1], anchor[2]);
      const mid = start.clone().addScaledVector(dir, len / 2);
      const end = start.clone().addScaledVector(dir, len);
      m.position.copy(mid);
      tip.position.copy(end.clone().addScaledVector(dir, tipOff));
      // Невидимая зона захвата толще видимого стержня: у мелких объектов
      // тонкую ось иначе невозможно поймать мышью, не утолщая сам gumball.
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(6 * k, 3 * k), Math.max(6 * k, 3 * k), len, 8), mat(a.color, 0));
      hit.renderOrder = 999;
      hit.quaternion.copy(qq);
      hit.position.copy(mid);
      this.group.add(m); this.group.add(tip); this.group.add(hit);
      const it = {
        kind: 'axis', mesh: m, hitMesh: hit, axis: i, base: start.toArray(),
        dir: dir.toArray(),                       // направление в системе группы
        worldDir: this.localAxes[i].toArray(),    // направление в МИРЕ (перетаскивание)
        len, tipOff, localAxis: i,
      };
      this.items.push(it);
      this.items.push({ ...it, mesh: tip, tip: true });
    }

    // 2a. ЦЕНТР (origin-ball): свободный перенос в плоскости взгляда — как
    //     Rhino Gumball / SolidCraft §1.1. Плоскость — через якорь, нормаль —
    //     на камеру; магнит к точкам сцены и smart track работают как у угла.
    //     Рисуется ПОСЛЕ стрелок: шар перекрывает их начало, а не наоборот.
    {
      const ballR = 6 * k;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(ballR, 16, 12), mat(0xe8eef7, 0.95));
      ball.renderOrder = 1001;
      const grab = new THREE.Mesh(new THREE.SphereGeometry(Math.max(10 * k, ballR), 12, 10), mat(0xffffff, 0));
      grab.renderOrder = 1001;
      ball.position.set(anchor[0], anchor[1], anchor[2]);
      grab.position.copy(ball.position);
      this.group.add(ball); this.group.add(grab);
      this.items.push({ kind: 'origin', mesh: ball, hitMesh: grab, center: anchor.slice() });
    }

    // 2b. Кольца поворота — по одному на локальную ось; радиус — в габаритах
    //     СТРЕЛКИ (раньше кольцо улетало далеко за объект). Центр — якорь.
    //     Длины осей — ПО СВОЕЙ ОСИ: в items лежат и стержни, и конусы
    //     (копии тех же осей), поэтому берём только стержни (tip не задан).
    for (let i = 0; i < 3; i++) {
      // радиус кольца — фиксированные экранные px (Rhino), не от габарита
      const R = RING_R_PX * k;
      const ring = this.makeRing(i, anchor, R, this.axisDirs[i]);
      this.group.add(ring.visible);
      this.group.add(ring.grab);
      this.items.push({
        kind: 'rotate', mesh: ring.grab, vis: ring.visible,
        axis: i, center: anchor.slice(), radius: R,
        dir: this.localAxes[i].toArray(),          // нормаль кольца в МИРЕ
        worldAxis: dominantAxisOf(this.localAxes[i].toArray()),
        curAngle: Number(this.rotCurrent[i] || 0),
      });
    }

    if (!resizable) { this.group.visible = true; return; }

    // 3. Грани bbox: полупрозрачная плоскость + манипулятор (квадрат) в центре
    //    Грань лежит в ЛСК узла ⇒ тянем её вдоль ЛОКАЛЬНОЙ оси (в мире — вдоль
    //    её направления), а движок ресайза получает МИРОВУЮ ось и знак.
    for (const ax of resizeAxes) {
      for (const side of [0, 1]) {
        const pos = [c[0], c[1], c[2]];
        pos[ax] = side ? max[ax] : min[ax];
        const face = this.makeFace(ax, pos, size, 0x9fb4d8, 0.07, side);
        this.group.add(face.mesh);
        this.group.add(face.handle);      // ручка обязана быть в сцене — иначе её не видно
        if (face.hit) this.group.add(face.hit);
        this.faceHandles.push({ mesh: face.handle, hit: face.hit || null, axis: ax, side });
        const dir = this.localAxes[ax];
        const wAxis = dominantAxisOf(dir.toArray());
        const wSign = dir.getComponent(wAxis) >= 0 ? 1 : -1;
        this.items.push({
          kind: 'face', mesh: face.handle, hitMesh: face.hit || null, quad: face.mesh,
          axis: ax, side, base: pos[ax], pos: pos.slice(),
          localAxis: ax, worldAxis: wAxis, sign: wSign,
        });
      }
    }

    // 4. Угловые точки (нет осей ресайза — нет углов: у комплектов фурнитуры
    //    остаётся только перенос/поворот, тянуть не за что)
    const cornerCount = resizeAxes.length ? 8 : 0;
    // угловые ручки — маленькие кубики на ВСЕХ 8 углах габарита (у панели
    // раньше были только 4 в средней плоскости толщины — «один угол»);
    // depthTest off, чтобы дальние углы не прятались за телом объекта
    const cornerMat = new THREE.MeshBasicMaterial({ color: 0xffc857, depthTest: false, transparent: true });
    for (let i = 0; i < cornerCount; i++) {
      const p = [0, 1, 2].map((ax) => ((i >> ax) & 1) ? max[ax] : min[ax]);
      const m = new THREE.Mesh(new THREE.BoxGeometry(4 * k, 4 * k, 4 * k), cornerMat);
      m.position.set(p[0], p[1], p[2]);
      m.renderOrder = 1002;
      this.group.add(m);
      this.cornerMeshes.push({ mesh: m, corner: p });
      this.items.push({ kind: 'corner', mesh: m, corner: p, axes: resizeAxes.slice(), sides: [
        p[0] === max[0] ? 1 : 0, p[1] === max[1] ? 1 : 0, p[2] === max[2] ? 1 : 0,
      ] });
    }

    // 4b. Рёберные ручки (§render3d-plan R6): 12 рёбер габарита (в плоскостном
    //     режиме — 4). Ребро параллельно оси t, тянет ДВЕ оси ресайза a,b —
    //     реализовано как corner-ручка с axes=[a,b]: свободный драг и commit
    //     ресайза (newVals по it.axes + sides) работают без изменений; движение
    //     вдоль t в commit не участвует. Толщину панели планарный режим не даёт
    //     (t = запрещённая ось — ребро вдоль неё не ресайзит).
    if (resizeAxes.length >= 2) {
      const pairs = [];
      for (let i = 0; i < resizeAxes.length; i++)
        for (let j = i + 1; j < resizeAxes.length; j++) pairs.push([resizeAxes[i], resizeAxes[j]]);
      const barMat = mat(0x8ecbff);
      for (const [a, b] of pairs) {
        const t = [0, 1, 2].find(x => x !== a && x !== b);
        const lenT = 18 * k; // единая экранная длина рёберной ручки, не 55% ребра
        for (const sa of [0, 1]) for (const sb of [0, 1]) {
          const p = [c[0], c[1], c[2]];
          p[a] = sa ? max[a] : min[a];
          p[b] = sb ? max[b] : min[b];
          const dims = [2 * k, 2 * k, 2 * k];
          dims[t] = lenT;
          const m = new THREE.Mesh(new THREE.BoxGeometry(dims[0], dims[1], dims[2]), barMat);
          m.position.set(p[0], p[1], p[2]);
          m.renderOrder = 999;
          this.group.add(m);
          this.cornerMeshes.push({ mesh: m, corner: p });
          this.items.push({ kind: 'corner', edge: true, mesh: m, corner: p, axes: [a, b], sides: [
            p[0] === max[0] ? 1 : 0, p[1] === max[1] ? 1 : 0, p[2] === max[2] ? 1 : 0,
          ] });
        }
      }
    }

    // 5. Секущие плоскости блока — МАНИПУЛЯТОРЫ ЗОН РАСТЯЖЕНИЯ.
    //    Плоскость = место «разрыва», в котором идёт растяжение; перетаскивание
    //    меняет её ПОЛОЖЕНИЕ (параметр), а не геометрию модели.
    //    Позиции плоскостей приходят в МИРОВОЙ системе ⇒ переводим их в ЛСК
    //    объекта, чтобы манипулятор вращался вместе с блоком.
    this.planeItems = [];
    for (const pl of (info.planes || [])) {
      const wAxis = pl.axis | 0;
      const m = this.localAxisForWorld(wAxis);
      const la = this.localFrame ? m.localAxis : wAxis;
      const sign = this.localFrame ? m.sign : 1;
      let posLocal = Number(pl.pos) || 0;
      if (this.localFrame) {
        const org = this.origin || [0, 0, 0];
        posLocal = (pl.pos - org[wAxis]) / (sign || 1);
      }
      const center = [c[0], c[1], c[2]];
      center[la] = posLocal;
      const g = this.makePlane(la, center, size, posLocal);
      this.group.add(g.quad);
      this.group.add(g.marker);
      this.group.add(g.grab);
      const item = {
        kind: 'plane', mesh: g.marker, planeQuad: g.quad, planeGrab: g.grab,
        axis: la, base: posLocal, ownIdx: pl.ownIdx === undefined ? -1 : pl.ownIdx,
        center: c.slice(), size: size.slice(), offset: g.offset,
        localAxis: la, worldAxis: wAxis, sign,
      };
      this.planeItems.push(item);
      this.items.push(item);
    }

    this.group.visible = true;
  }

  /** Геометрия рёбер габарита. */
  frameGeometry(min, max) {
    const V = (i, j, k) => [i ? max[0] : min[0], j ? max[1] : min[1], k ? max[2] : min[2]];
    const pairs = [
      [V(0, 0, 0), V(1, 0, 0)], [V(0, 1, 0), V(1, 1, 0)],
      [V(0, 0, 1), V(1, 0, 1)], [V(0, 1, 1), V(1, 1, 1)],
      [V(0, 0, 0), V(0, 1, 0)], [V(1, 0, 0), V(1, 1, 0)],
      [V(0, 0, 1), V(0, 1, 1)], [V(1, 0, 1), V(1, 1, 1)],
      [V(0, 0, 0), V(0, 0, 1)], [V(0, 1, 0), V(0, 1, 1)],
      [V(1, 0, 0), V(1, 0, 1)], [V(1, 1, 0), V(1, 1, 1)],
    ];
    const arr = [];
    for (const [a, b] of pairs) arr.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return g;
  }

  /**
   * Плоскость грани (прозрачная) + манипулятор в её центре.
   * Геометрия строится ОТНОСИТЕЛЬНО центра грани (mesh.position = центр) —
   * иначе позиция ручки недоступна для перетаскивания и проверок.
   */
  makeFace(axis, pos, size, color = 0x9fb4d8, opacity = 0.07, side = 1) {
    // квад и ручка — В СВОЕЙ плоскости грани, в её центре; квад не выходит
    // за края грани (половина ≤ половины размера грани)
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const cap = 28 * (this.handleScale || 1);
    const hu = Math.min(size[u] * 0.5, cap), hv2 = Math.min(size[v] * 0.5, cap);
    const local = [
      [-hu, -hv2], [hu, -hv2],
      [hu, hv2], [-hu, hv2],
    ];
    const verts = [];
    for (const q of [local[0], local[1], local[2], local[0], local[2], local[3]]) {
      const p = [0, 0, 0];
      p[u] = q[0]; p[v] = q[1];
      verts.push(p[0], p[1], p[2]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const mesh = new THREE.Mesh(g, mat(color, opacity));
    mesh.renderOrder = 997;
    mesh.position.set(pos[0], pos[1], pos[2]);
    // манипулятор грани: маленькая сфера точно в центре плоскости грани
    // (видна с любого ракурса, в отличие от плоского квада ребром),
    // размер — экранные px; невидимая сфера больше — зона захвата.
    const k = this.handleScale || 1;
    const handle = new THREE.Mesh(
      new THREE.SphereGeometry(3.2 * k, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    handle.renderOrder = 1000;
    handle.position.set(pos[0], pos[1], pos[2]);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(9 * k, 10, 8), mat(0xffffff, 0));
    hit.renderOrder = 1000;
    hit.position.set(pos[0], pos[1], pos[2]);
    return { mesh, handle, hit };
  }

  /**
   * Секущая плоскость блока: прозрачный квад сечения + маркер (манипулятор).
   * Диагональных линий нет — плоскость это плоскость (замечание пользователя).
   * Маркер смещён от центра габарита — иначе он спорил бы с осями перемещения.
   *
   * @param {number} axis 0=X|1=Y|2=Z
   * @param {number[]} center мировая точка плоскости (центр сечения)
   * @param {number[]} size габарит блока
   */
  makePlane(axis, center, size) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    // прозрачный квад плоскости: компактный экранный (не от габарита блока)
    const cap = 28 * (this.handleScale || 1);
    const hu = Math.min(size[u] * 0.12, cap), hv2 = Math.min(size[v] * 0.12, cap);
    const local = [
      [-hu, -hv2], [hu, -hv2],
      [hu, hv2], [-hu, hv2],
    ];
    const verts = [];
    for (const q of [local[0], local[1], local[2], local[0], local[2], local[3]]) {
      const p = [0, 0, 0];
      p[u] = q[0]; p[v] = q[1];
      verts.push(p[0], p[1], p[2]);
    }
    const gq = new THREE.BufferGeometry();
    gq.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const quad = new THREE.Mesh(gq, mat(0xd08cff, 0.16));
    quad.renderOrder = 997;
    quad.position.set(center[0], center[1], center[2]);

    // маркер — манипулятор плоскости. Ставим его НА самой плоскости (в углу
    // её квадрата сечения): раньше маркер был смещён от плоскости внутрь блока
    // («символ перемещения смещён от плоскости» — жалоба пользователя).
    const offset = [0, 0, 0];
    offset[u] = hu;      // угол квада сечения
    offset[v] = hv2;     // угол квада — вне оси перемещения
    const s = 6 * (this.handleScale || 1);
    const hv = [];
    const corners = [[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]]; // последняя = первая (замыкание для Line)
    for (const q of corners) {
      const p = [0, 0, 0];
      p[u] = q[0]; p[v] = q[1];
      hv.push(p[0], p[1], p[2]);
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(hv, 3));
    // THREE.js r180+: LineLoop удалён — Line с явно замкнутым контуром (см. corners выше).
    const marker = new THREE.Line(hg, lineMat(0xd08cff, 1));
    marker.renderOrder = 1000;
    marker.position.set(center[0] + offset[0], center[1] + offset[1], center[2] + offset[2]);

    // ЗОНА ЗАХВАТА: маркер — контур квадратика, луч в его центр по нему не
    // попадает (порог линии — 1 мм) ⇒ цеплялся прозрачный квад ГРАНИ, и
    // плоскость было невозможно перетащить мышью. Невидимый квад 2s×2s даёт
    // маркеру свою зону захвата (как у кольца поворота).
    const grab = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s * 2), mat(0xd08cff, 0));
    grab.renderOrder = 1000;
    grab.position.copy(marker.position);
    // ориентация зоны захвата — как у сечения: нормаль = ось плоскости
    const eu = [0, 0, 0], ev = [0, 0, 0], ea = [0, 0, 0];
    eu[u] = 1; ev[v] = 1; ea[axis] = 1;
    grab.setRotationFromMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(eu[0], eu[1], eu[2]),
      new THREE.Vector3(ev[0], ev[1], ev[2]),
      new THREE.Vector3(ea[0], ea[1], ea[2]),
    ));

    return { quad, marker, grab, offset };
  }

  /**
   * Переместить секущую плоскость вдоль её оси (живое перетаскивание):
   * двигаются квад сечения и маркер. Геометрия модели НЕ меняется —
   * меняется только положение плоскости (её параметр).
   */
  movePlane(item, newPos) {
    if (!item) return;
    const ax = item.axis;
    const c = item.center.slice();
    c[ax] = newPos;
    if (item.planeQuad) item.planeQuad.position.set(c[0], c[1], c[2]);
    if (item.mesh) item.mesh.position.set(c[0] + item.offset[0], c[1] + item.offset[1], c[2] + item.offset[2]);
    if (item.planeGrab) item.planeGrab.position.set(c[0] + item.offset[0], c[1] + item.offset[1], c[2] + item.offset[2]);
  }

  /**
   * Кольцо поворота вокруг мировой оси: видимое тонкое кольцо + невидимая
   * зона захвата (по ней цепляется курсор — кольцо тонкое, а цеплять надо
   * уверенно). Плоскость кольца перпендикулярна своей оси.
   */
  makeRing(axis, center, R, dir) {
    const color = AXES[axis].color;
    const k = this.handleScale || 1;
    const vis = new THREE.Mesh(new THREE.TorusGeometry(R, RING_TUBE_PX * k, 6, 72), mat(color, 0.6));
    vis.renderOrder = 999;
    const grab = new THREE.Mesh(new THREE.TorusGeometry(R, RING_GRAB_PX * k, 4, 32), mat(color, 0));
    grab.renderOrder = 999;
    // Кольцо по умолчанию лежит в плоскости XY (ось Z) — поворачиваем под нужную ось.
    // ВАЖНО: dir может прийти как THREE.Vector3, а не как массив: Vector3 не
    // поддерживает индексацию, и dir[0] был undefined ⇒ вектор (0,0,0) ⇒
    // setFromUnitVectors давал ОДНУ И ТУ ЖЕ четверть для всех осей ⇒ все три
    // кольца лежали в одной плоскости («манипуляторы поворота в одной плоскости»).
    const d = dirToVec3(dir);
    if (d) {
      d.normalize();
      const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
      vis.quaternion.copy(qq);
      grab.quaternion.copy(qq);
    } else if (axis === 0) { vis.rotation.y = Math.PI / 2; grab.rotation.y = Math.PI / 2; }
    else if (axis === 1) { vis.rotation.x = Math.PI / 2; grab.rotation.x = Math.PI / 2; }
    vis.position.set(center[0], center[1], center[2]);
    grab.position.set(center[0], center[1], center[2]);
    return { visible: vis, grab };
  }

  // ─────────────────────────── предпросмотр габарита ───────────────────────────

  /**
   * Показать предполагаемый новый габарит блока (при перетаскивании грани
   * или угла) — пользователь видит, куда придёт блок, ещё до отпускания.
   */
  setPreviewBBox(box) {
    if (!this.frame || !box) return;
    const { min, max } = box;
    const g = this.frameGeometry(min, max);
    const old = this.frame.geometry;
    this.frame.geometry = g;
    if (old && old.dispose) old.dispose();
    // углы — на новые позиции
    for (const cm of this.cornerMeshes) {
      const p = [
        cm.corner[0] === this.baseBox.max[0] ? max[0] : min[0],
        cm.corner[1] === this.baseBox.max[1] ? max[1] : min[1],
        cm.corner[2] === this.baseBox.max[2] ? max[2] : min[2],
      ];
      cm.mesh.position.set(p[0], p[1], p[2]);
    }
    // ручки граней — на новые центры своих плоскостей
    for (const fh of this.faceHandles) {
      const p = [
        (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2,
      ];
      p[fh.axis] = fh.side ? max[fh.axis] : min[fh.axis];
      fh.mesh.position.set(p[0], p[1], p[2]);
      if (fh.hit) fh.hit.position.set(p[0], p[1], p[2]);
    }
  }

  /** Восстановить исходный габарит (отмена предпросмотра). */
  resetPreview() {
    if (this.baseBox) this.setPreviewBBox(this.baseBox);
  }

  // ─────────────────────────── фантом перемещения/поворота ───────────────────

  /**
   * Полупрозрачная копия выделенного объекта в мировых координатах.
   * Нужна, чтобы при перетаскивании оси/кольца видеть, КУДА придёт объект,
   * пока сама модель ещё стоит на месте (как в БАЗИС).
   */
  _ghostBegin(pivot) {
    if (this.ghost || !pivot) return;
    const getObject = this.opts.getObject;
    if (!getObject) return;
    const node = this.node;
    const uids = (node && Array.isArray(node.uids)) ? node.uids : (node && node.uid != null ? [node.uid] : []);
    const sources = uids.map((u) => getObject(u)).filter(Boolean);
    if (!sources.length) return;

    const fill = new THREE.MeshBasicMaterial({
      color: 0x4a90d9, transparent: true, opacity: 0.28,
      depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    });
    const edge = new THREE.LineBasicMaterial({
      color: 0x9fd0ff, transparent: true, opacity: 0.75, depthTest: false,
    });
    const g = new THREE.Group();
    g.name = 'gumball-ghost';
    g.renderOrder = 1001;
    const p = new THREE.Vector3(pivot[0], pivot[1], pivot[2]);
    const inv = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
    for (const src of sources) {
      src.updateWorldMatrix(true, true);
      const c = src.clone(true);
      // фантом не должен тащить служебные overlay-операции/ошибки выделения
      const drop = [];
      c.traverse((o) => {
        if (o.userData && (o.userData.op || o.userData.issue || o.userData.panelSel || o.userData.furnitureEdge || o.userData.fastenerAnchor)) drop.push(o);
        if (o.isMesh) o.material = fill;
        else if (o.isLine || o.isLineSegments || o.isLineLoop) o.material = edge;
      });
      for (const o of drop) if (o.parent) o.parent.remove(o);
      c.matrixAutoUpdate = false;
      c.matrix.copy(src.matrixWorld).premultiply(inv);
      c.matrixWorldNeedsUpdate = true;
      g.add(c);
    }
    g.position.copy(p);
    this.ghost = g;
    this.ghostBase = p.clone();
    this.ghostMats = [fill, edge];
    this.scene.add(g);
  }

  _ghostTranslate(delta) {
    if (!this.ghost) return;
    this.ghost.position.copy(this.ghostBase || this.ghost.position).add(delta);
  }

  _ghostRotate(pivot, axis, angle) {
    if (!this.ghost) return;
    this.ghost.position.set(pivot[0], pivot[1], pivot[2]);
    this.ghost.quaternion.setFromAxisAngle(axis, angle);
  }

  _ghostEnd() {
    if (!this.ghost) return;
    if (this.ghost.parent) this.ghost.parent.remove(this.ghost);
    for (const m of this.ghostMats || []) if (m && m.dispose) m.dispose();
    this.ghost = null;
    this.ghostMats = null;
    this.ghostBase = null;
  }

  // ─────────────────────────── выбор манипулятора ───────────────────────────

  pick(e) {
    if (!this.group.visible) return null;
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return null;
    const rect = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.ray.setFromCamera(ndc, cam);
    const hits = this.ray.intersectObjects(this.group.children, false);
    const mapped = [];
    for (const h of hits) {
      // грань выбирается и по прозрачному кваду плоскости, и по белой ручке:
      // иначе луч, прошедший через квад, цеплял ось в центре блока.
      // маркер плоскости ловится по своей зоне захвата (planeGrab).
      const it = this.items.find(x => x.mesh === h.object || x.hitMesh === h.object || x.quad === h.object || x.planeGrab === h.object);
      if (it) mapped.push({ it, quad: it.quad === h.object, visible: it.mesh === h.object });
    }
    // ПРИОРИТЕТ ПИКА.
    // 1) СПЛОШНЫЕ ручки (угол, ось-стрелка, секущая плоскость) — важнее кольца
    //    поворота: кольцо лежит ВНУТРИ объёма блока (радиус ≤ длины стрелки),
    //    и в изометрии луч к углу пересекает кольцо ⇒ без этого правила угол
    //    невозможно «поймать» мышью (и ресайз за углом не работал).
    // 2) Кольцо поворота — важнее полупрозрачного квада грани: кольцо внутри
    //    силуэта блока, и луч к нему проходит сквозь квад грани ⇒ без этого
    //    правила кольцо было невозможно поймать (поворот не работал).
    // 3) Грань — последняя (её квад большой и всегда позади).
    if (mapped.length) {
      // СНАЧАЛА ВИДИМЫЕ РУЧКИ. Невидимые «зоны захвата» осей/граней толще
      // видимых и пересекаются у якоря: при клике по красной стрелке луч мог
      // первым попасть в невидимую зону другой оси ⇒ «оси перепутаны».
      // Шар центра считаем «сплошным» всегда: его невидимая зона захвата
      // шире видимого шара и лежит в самом начале стрелок.
      const solid = mapped.filter(m => m.visible || m.it.kind === 'origin');
      const pool = solid.length ? solid : mapped;
      // 0) ШАР ЦЕНТРА — первым: он в точке якоря, где стрелки только начинаются.
      for (const m of pool) if (m.it.kind === 'origin') return m.it;
      for (const m of pool) {
        const k = m.it.kind;
        if (k === 'corner' || k === 'axis' || k === 'plane') return m.it;
      }
      for (const m of pool) if (m.it.kind === 'rotate') return m.it;
      return pool[0].it;
    }
    let best = null, bestD = Infinity;
    const tmp = new THREE.Vector3();
    for (const it of this.items) {
      // у кольца поворота mesh.position — это ЦЕНТР кольца, а не точка захвата:
      // «хват» по расстоянию до центра сработал бы в самом центре блока.
      if (it.kind === 'rotate') continue;
      // манипулятор живёт в ЛСК объекта ⇒ расстояние считаем в мире;
      // порог — в ЭКРАННЫХ пикселях на глубине ручки (мировые мм при отдалении
      // превращались в субпиксельные цели)
      it.mesh.getWorldPosition(tmp);
      const d = this.ray.ray.distanceToPoint(tmp);
      const lim = (it.kind === 'face' ? 12 : 9) * Math.max(0.001, this._worldPerPx(cam, tmp));
      if (d < lim && d < bestD) { best = it; bestD = d; }
    }
    return best;
  }

  /** Drag-плоскость: содержит ось (нормаль ⊥ оси) и не параллельна лучу. */
  planeFor(point, axis, cam) {
    // axis — мировая ось (0/1/2) ИЛИ направление (Vector3) — для ЛСК объекта
    const a = (axis && axis.isVector3)
      ? axis.clone()
      : new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    if (a.lengthSq() < 1e-12) a.set(0, 1, 0);
    a.normalize();
    const d = new THREE.Vector3();
    cam.getWorldDirection(d);
    let n = d.clone().sub(a.clone().multiplyScalar(d.dot(a)));
    if (n.lengthSq() < 1e-8) {
      n = new THREE.Vector3().crossVectors(a, new THREE.Vector3(0, 1, 0));
      if (n.lengthSq() < 1e-8) n = new THREE.Vector3().crossVectors(a, new THREE.Vector3(1, 0, 0));
    }
    n.normalize();
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n, point);
  }

  hitPlane(plane, e) {
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return null;
    const rect = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.ray.setFromCamera(ndc, cam);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(plane, p)) return null;
    return p;
  }

  // ── привязки и smart track (§render3d-plan R5) ─────────────────────────

  /** Точки сцены для магнита (кэш на драг; свой узел исключается). */
  snapPoints() {
    if (!this.snapPts && this.opts.getSnapPoints) {
      const all = this.opts.getSnapPoints() || [];
      const uid = this.node && this.node.uid !== undefined ? String(this.node.uid) : null;
      this.snapPts = uid ? all.filter(s => s.uid !== uid) : all;
    }
    return this.snapPts || [];
  }

  /** Вьюпорт для экранных расчётов снапа. */
  snapViewport() {
    const r = this.dom.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  /**
   * Применить smart track/магнит к свободной точке курсора (corner-драг).
   * Возвращает { point: Vector3|null, label: string|null }.
   */
  applySnapCursor(curWorld, plane, e) {
    if (!this.opts.getSnapPoints) return { point: null, label: null };
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return { point: null, label: null };
    const { w, h } = this.snapViewport();
    const pts = this.snapPoints();
    if (!pts.length) return { point: null, label: null };
    const cur = [curWorld.x, curWorld.y, curWorld.z];
    // 1) магнит к точке
    const near = nearestSnap(cur, pts, cam, w, h, SNAP_TOL_PX, THREE);
    if (near) {
      this._collectTrackPoint(near.pt);
      this.setSnapFeedback(near.pt.p, []);
      const kLabel = { midpoint: 'середина', center: 'центр', vertex: 'угол', corner: 'угол' }[near.pt.kind] || 'точка';
      return { point: new THREE.Vector3(...near.pt.p), label: kLabel };
    }
    // 2) smart track: направляющие от активных точек
    const tr = trackCursor(cur, pts, cam, w, h, SNAP_TOL_PX, plane, THREE, this.trackActive);
    this.setSnapFeedback(null, tr.guides);
    if (tr.point) return { point: new THREE.Vector3(...tr.point), label: 'по треку' };
    return { point: null, label: null };
  }

  /** Точка рядом с курсором становится «активной» для направляющих. */
  _collectTrackPoint(pt) {
    if (this.trackActive.some(s => s === pt)) return;
    this.trackActive.push(pt);
    if (this.trackActive.length > 8) this.trackActive.shift();
  }

  /** Магнит вдоль оси переноса: возвращает { dist, label } | null. */
  applySnapAxis(p, dist) {
    if (!this.opts.getSnapPoints) return null;
    const pts = this.snapPoints();
    if (!pts.length) return null;
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return null;
    const { w, h } = this.snapViewport();
    const uid = this.node && this.node.uid !== undefined ? String(this.node.uid) : null;
    const r = snapAxisPoint(
      [p.start.x, p.start.y, p.start.z],
      [p.dir.x, p.dir.y, p.dir.z],
      dist, pts, cam, w, h, SNAP_TOL_PX, THREE, uid);
    if (!r) return null;
    const pt = [p.start.x + p.dir.x * r.t, p.start.y + p.dir.y * r.t, p.start.z + p.dir.z * r.t];
    this.setSnapFeedback(pt, []);
    const fmt = v => Math.round(v * 10) / 10;
    return { dist: r.t, label: 'точка ' + pt.map(fmt).join(', ') };
  }

  /** Маркер снап-точки + направляющие smart track (один меш/LineSegments). */
  setSnapFeedback(marker, guides) {
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    // маркер
    if (marker && cam) {
      if (!this.snapMarker) {
        this.snapMarker = new THREE.Mesh(
          new THREE.SphereGeometry(1, 12, 8),
          new THREE.MeshBasicMaterial({ color: 0x62d996, depthTest: false, transparent: true, opacity: 0.95 }));
        this.snapMarker.renderOrder = 1000;
        this.scene.add(this.snapMarker);
      }
      this.snapMarker.visible = true;
      // размер — под масштаб ручек
      const s = 6 * this.handleScale;
      const dist = cam.position.distanceTo(new THREE.Vector3(...marker));
      const k = dist * 0.012;
      this.snapMarker.scale.setScalar(Math.max(s, k));
      this.snapMarker.position.set(marker[0], marker[1], marker[2]);
    } else if (this.snapMarker) this.snapMarker.visible = false;
    // направляющие
    if (guides && guides.length && cam) {
      const pos = [];
      for (const g of guides) pos.push(...g.a, ...g.b);
      if (!this.snapGuideLines) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 8), 3));
        this.snapGuideLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
          color: 0x62d996, transparent: true, opacity: 0.7, depthTest: false }));
        this.snapGuideLines.renderOrder = 1000;
        this.scene.add(this.snapGuideLines);
      }
      const attr = this.snapGuideLines.geometry.getAttribute('position');
      const arr = attr.array;
      arr.fill(0);
      for (let i = 0; i < pos.length && i < arr.length; i++) arr[i] = pos[i];
      this.snapGuideLines.geometry.setDrawRange(0, pos.length / 3);
      attr.needsUpdate = true;
      this.snapGuideLines.visible = true;
    } else if (this.snapGuideLines) this.snapGuideLines.visible = false;
  }

  clearSnapFeedback() {
    this.snapPts = null;
    this.trackActive = [];
    if (this.snapMarker) this.snapMarker.visible = false;
    if (this.snapGuideLines) this.snapGuideLines.visible = false;
  }

  // ─────────────────────────── перетаскивание ───────────────────────────

  onPointerDown(e) {
    if (e.button !== 0) return;
    const it = this.pick(e);
    if (!it) return;
    e.stopPropagation();
    e.preventDefault();
    this.blockSelect = true;
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return;

    const parts = [];
    if (it.kind === 'corner') {
      // УГОЛ: свободное перетаскивание в плоскости взгляда — угол идёт за
      // курсором по всем направлениям, и по каждой своей оси тянет границу
      // габарита (ресайз блока). Манипулятор в ЛСК ⇒ точка — в мире.
      const origin = this.toWorld(it.mesh.position.toArray());
      const view = new THREE.Vector3();
      cam.getWorldDirection(view);
      // Плоскость угла: у панели — её собственная плоскость (локальные X/Y),
      // у плоскостного блока — плоскость двух разрешённых осей. Иначе курсор
      // уходит по нормали, и угол «не следует» за мышью.
      let normal = view;
      if (this.localFrame) {
        const axes = this.info && Array.isArray(this.info.resizeAxes) ? this.info.resizeAxes : null;
        if (this.node && this.node.panel) normal = this.localAxes[2].clone();
        else if (axes && axes.length === 2) {
          const miss = [0, 1, 2].find(a => !axes.includes(a));
          if (miss != null) normal = this.localAxes[miss].clone();
        }
      }
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
      const p0 = this.hitPlane(pl, e);
      if (!p0) return;
      parts.push({ kind: 'corner', axis: -1, plane: pl, start: p0, base: it.corner.slice() });
    } else if (it.kind === 'rotate') {
      // КОЛЬЦО ПОВОРОТА: плоскость кольца (нормаль = ЛОКАЛЬНАЯ ось объекта),
      // угол — между радиус-векторами от центра кольца.
      const n = new THREE.Vector3(it.dir ? it.dir[0] : (it.axis === 0 ? 1 : 0),
        it.dir ? it.dir[1] : (it.axis === 1 ? 1 : 0),
        it.dir ? it.dir[2] : (it.axis === 2 ? 1 : 0));
      const c = this.toWorld(it.center);
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
      const p0 = this.hitPlane(pl, e);
      if (!p0) return;
      parts.push({
        kind: 'rotate', axis: it.axis, plane: pl, start: p0,
        dir: n, base: it.center.slice(), last: p0.clone(),
      });
    } else if (it.kind === 'origin') {
      // СВОБОДНЫЙ ПЕРЕНОС: плоскость через якорь, нормаль — направление камеры
      // (view-plane drag). Стартовая точка — курсор на этой плоскости.
      const c = this.toWorld(it.center);
      const n = new THREE.Vector3();
      cam.getWorldDirection(n);
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
      const p0 = this.hitPlane(pl, e);
      if (!p0) return;
      parts.push({ kind: 'origin', axis: -1, plane: pl, start: p0, base: c.toArray() });
    } else {
      const ax = it.axis;
      // манипулятор построен в ЛСК объекта ⇒ точку привязки переводим в МИР
      const origin = it.kind === 'axis'
        ? this.toWorld(it.base)
        : this.toWorld(it.mesh.position.toArray());
      // ось перемещения — ЛОКАЛЬНАЯ ось объекта (dir), ресайз — вдоль
      // ЛОКАЛЬНОЙ оси грани/угла (в мире — её направление)
      const av = it.kind === 'axis' && it.worldDir
        ? new THREE.Vector3(it.worldDir[0], it.worldDir[1], it.worldDir[2])
        : (this.localAxes[it.localAxis !== undefined ? it.localAxis : ax]
          || new THREE.Vector3(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0)).clone();
      const pl = this.planeFor(new THREE.Vector3(origin.x, origin.y, origin.z), av, cam);
      const p0 = this.hitPlane(pl, e);
      if (!p0) return;
      const proj = av.clone().projectOnPlane(pl.normal).normalize();
      const base = it.kind === 'axis' ? 0 : it.base;
      parts.push({ kind: 'axis', axis: ax, plane: pl, start: p0, dir: proj, base, av });
    }
    if (!parts.length) return;
    const pivot = it.kind === 'rotate'
      ? this.toWorld(it.center).toArray()
      : (this.anchor ? this.anchor.slice() : this.toWorld(it.mesh.position.toArray()).toArray());
    this.drag = { item: it, parts, moved: false, ghostPivot: pivot,
      // Копирование при драге (Rhino: Alt во время drag = копия; Ctrl — тоже):
      // стрелка переносит КОПИЮ узла (opts.onCopy / onRotate {copy:true}),
      // оригинал остаётся на месте. Мультивыбор — Ctrl/Shift-клик (Alt свободен).
      copyMode: !!(e.altKey || e.ctrlKey || e.metaKey) };
    // привязки: точки сцены собираются заново на каждый драг (§R5)
    this.snapPts = null;
    this.trackActive = [];
  }

  onPointerMove(e) {
    if (!this.drag) {
      const it = this.pick(e);
      this.dom.style.cursor = !it ? ''
        : (it.kind === 'axis' || it.kind === 'origin') ? 'move'
          : it.kind === 'rotate' ? 'grab' : 'ns-resize';
      return;
    }
    const d = this.drag;
    // Alt/Ctrl можно нажать/отпустить ПРЯМО во время драга (как в Rhino)
    if (d.item.kind === 'axis' || d.item.kind === 'rotate' || d.item.kind === 'origin') {
      d.copyMode = !!(e.altKey || e.ctrlKey || e.metaKey);
    }
    let any = false;
    for (const p of d.parts) {
      const cur = this.hitPlane(p.plane, e);
      if (!cur) continue;
      if (p.kind === 'origin') {
        // СВОБОДНЫЙ ПЕРЕНОС в плоскости вида: якорь идёт за курсором.
        // Shift — орто-ограничение по экранным осям (X или Y), без Shift —
        // магнит к точкам сцены и smart track.
        const base = new THREE.Vector3(p.base[0], p.base[1], p.base[2]);
        let target = base.clone().add(cur).sub(p.start);
        let label = null;
        const camS = this.opts.getCamera ? this.opts.getCamera() : null;
        if (e.shiftKey && camS) {
          const vp = this.snapViewport();
          const locked = orthoLockScreen(
            p.base, [target.x, target.y, target.z],
            p.plane, camS, vp.w, vp.h, THREE);
          target = new THREE.Vector3(locked[0], locked[1], locked[2]);
          label = 'орто';
        } else {
          const sn = this.applySnapCursor(target, p.plane, e);
          if (sn.point) { target = sn.point; label = sn.label; }
        }
        const delta = target.clone().sub(base);
        if (delta.lengthSq() < 1e-4) continue;
        any = true;
        d.delta = delta;
        this._ghostBegin(d.ghostPivot);
        if (this.ghost) {
          if (this.ghostBase === null) this.ghostBase = new THREE.Vector3(...d.ghostPivot);
          this._ghostTranslate(delta);
        }
        this.showValue(
          this.dragLabel(d) + (label ? '  ·  ' + label : '') + (d.copyMode ? '  ·  копия' : ''),
          target.toArray());
        continue;
      }
      if (p.kind === 'rotate') {
        // ПОВОРОТ: угол между радиус-векторами (было → стало), знак — по
        // правилу правой руки относительно оси кольца. Точки — в МИРЕ.
        const c = this.toWorld(p.base);
        const a = p.last.clone().sub(c);
        const b = cur.clone().sub(c);
        p.last = cur.clone();
        if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) continue;
        const cross = new THREE.Vector3().crossVectors(a, b);
        let ang = Math.atan2(cross.dot(p.dir), a.dot(b));
        if (!isFinite(ang) || Math.abs(ang) < 1e-6) continue;
        any = true;
        // НАКОПЛЕНИЕ НЕОКРУГЛЁННОГО угла: snap применяется только к итоговому
        // значению, иначе округление затирает остаток накопления (угол
        // «залипал» на нуле и поворот не вызывался).
        d.angleRaw = (d.angleRaw || 0) + ang;
        let acc = d.angleRaw;
        // ШАГ ПРИВЯЗКИ (snap): угол кратен шагу (15/45/90°)
        if (this.rotSnap) {
          const step = this.rotSnap * Math.PI / 180;
          acc = Math.round(acc / step) * step;
        }
        d.angle = acc;
        d.item.newAngle = d.angle;
        this._ghostBegin(d.ghostPivot);
        if (this.ghost) {
          const ax = new THREE.Vector3(p.dir[0], p.dir[1], p.dir[2]).normalize();
          if (this.ghostBase === null) this.ghostBase = new THREE.Vector3(...d.ghostPivot);
          this._ghostRotate(d.ghostPivot, ax, d.angle);
        }
        this.showValue(this.rotLabel(d), c.toArray());
        continue;
      }
      if (p.axis === -1) {
        // свободный угол: новая позиция целиком (в ЛСК объекта).
        // Shift — орто-ограничение доминирующей осью экрана; smart track —
        // магнит к точкам и направляющим выравнивания (§R5).
        let curW = cur;
        const camS = this.opts.getCamera ? this.opts.getCamera() : null;
        if (e.shiftKey && camS) {
          const vp = this.snapViewport();
          const locked = orthoLockScreen(
            [p.start.x, p.start.y, p.start.z], [cur.x, cur.y, cur.z],
            p.plane, camS, vp.w, vp.h, THREE);
          curW = new THREE.Vector3(locked[0], locked[1], locked[2]);
        }
        const sn = this.applySnapCursor(curW, p.plane, e);
        if (sn.point) curW = sn.point;
        const v = this.localFrame ? this.group.worldToLocal(curW.clone()) : curW.clone();
        if (v.distanceTo(d.item.mesh.position) < 0.01) continue;
        any = true;
        d.item.mesh.position.copy(v);
        d.item.newVals = d.item.newVals || {};
        for (let ax = 0; ax < 3; ax++) d.item.newVals[ax] = v.getComponent(ax);
        this.showValue(this.dragLabel(d) + (sn.label ? '  ·  ' + sn.label : ''), this.toWorld(v.toArray()).toArray());
        continue;
      }
      let dist = cur.clone().sub(p.start).dot(p.dir);
      if (Math.abs(dist) < 0.01) continue;
      any = true;
      // СТЫКОВКА: вдоль оси перемещения магнит к точкам сцены (§R5), затем
      // магнит к граням других панелей/блоков. Дуги/кольца не трогаем —
      // только перенос; ресайз грани тоже.
      let snapInfo = null;
      if (d.item.kind === 'axis' && this.opts.getSnapPoints) {
        const ps = this.applySnapAxis(p, dist);
        if (ps) {
          dist = ps.dist;
          snapInfo = ps.label;
        }
      }
      if (!snapInfo && d.item.kind === 'axis' && this.opts.snapMove) {
        const r = this.opts.snapMove(this.node, d.item.axis, dist, p.av ? p.av.toArray() : d.item.worldDir);
        if (r && Number.isFinite(r.dist)) { dist = r.dist; snapInfo = r.snap ? 'стык ' + r.snap : null; }
      }
      // ШАГ ПЕРЕНОСА (§render3d-plan R6): Shift = 32 мм, Shift+Alt = 1 мм.
      // Alt ОДИН — больше не шаг 8 мм: это copy-drag (Rhino). Шаг перекрывает магниты.
      if ((d.item.kind === 'axis' || d.item.kind === 'face') && e.shiftKey) {
        const step = e.altKey ? 1 : 32;
        dist = Math.round(dist / step) * step;
        snapInfo = 'шаг ' + step + ' мм';
      }
      const newVal = p.base + dist;
      if (d.item.kind === 'plane') {
        // секущая плоскость: двигается САМА плоскость (её параметр), геометрия модели не трогается
        this.movePlane(d.item, newVal);
      } else if (d.item.kind === 'axis') {
        // стрелка тянется вдоль ЛОКАЛЬНОЙ оси объекта
        const dirv = new THREE.Vector3().fromArray(d.item.dir);
        const b = new THREE.Vector3().fromArray(d.item.base);
        const off = d.item.tip ? (d.item.len || 0) + (d.item.tipOff || 7) : (d.item.len || 0) / 2;
        d.item.mesh.position.copy(b).addScaledVector(dirv, off + dist);
      } else {
        d.item.mesh.position.setComponent(p.axis, newVal);
      }
      d.item.newVals = d.item.newVals || {};
      d.item.newVals[p.axis] = newVal;
      // фантом перемещения: объект-призрак едет за стрелкой/гранью
      if (d.item.kind === 'axis') {
        this._ghostBegin(d.ghostPivot);
        if (this.ghost) {
          if (this.ghostBase === null) this.ghostBase = new THREE.Vector3(...d.ghostPivot);
          this._ghostTranslate(p.dir.clone().multiplyScalar(dist));
        }
      }
      const lab = this.dragLabel(d) + (snapInfo ? '  ·  ' + snapInfo : '')
        + (d.copyMode ? '  ·  копия' : '');
      this.showValue(lab, this.toWorld(d.item.mesh.position.toArray()).toArray());
    }
    if (!any) return;
    d.moved = true;
    this.dom.style.cursor = 'grabbing';
    this.previewFor(d);
  }

  /** Подпись величины при перетаскивании (смещение мм / угол °). */
  dragLabel(d) {
    const it = d.item;
    const r1 = v => Math.round(v * 10) / 10;
    if (it.kind === 'axis') {
      const v = (it.newVals && it.newVals[it.axis] != null) ? it.newVals[it.axis] : 0;
      return 'XYZ'[it.axis] + ': ' + (v >= 0 ? '+' : '') + r1(v) + ' мм';
    }
    if (it.kind === 'origin') {
      // Свободный перенос: смещение по мировым осям (3 числа — как в модели)
      const v = d.delta || new THREE.Vector3();
      const f = x => (x >= 0 ? '+' : '') + r1(x);
      return 'X ' + f(v.x) + '  Y ' + f(v.y) + '  Z ' + f(v.z) + ' мм';
    }
    if (it.kind === 'corner') {
      const parts = [];
      for (const ax of (it.axes || [0, 1, 2])) {
        const v = (it.newVals && it.newVals[ax] != null) ? it.newVals[ax] : it.corner[ax];
        parts.push('XYZ'[ax] + (v - it.corner[ax] >= 0 ? '+' : '') + r1(v - it.corner[ax]));
      }
      return parts.join('  ') + ' мм';
    }
    if (it.kind === 'face') {
      const p = d.parts[0];
      const v = (it.newVals && it.newVals[p.axis] != null) ? it.newVals[p.axis] : p.base;
      return (v - p.base >= 0 ? '+' : '') + r1(v - p.base) + ' мм';
    }
    return '';
  }

  /** Подпись угла поворота (абсолютный угол: текущий + накопленный). */
  rotLabel(d) {
    const it = d.item;
    const abs = (Number(it.curAngle) || 0) + (d.angle || 0);
    return 'Поворот ' + 'XYZ'[it.axis] + ': ' + Math.round(abs * 180 / Math.PI * 10) / 10 + '°' + (d.copyMode ? '  ·  копия' : '');
  }

  /**
   * Подпись величины у манипулятора (DOM-элемент поверх сцены).
   * Показывает смещение в мм при перетаскивании стрелки/грани и угол в °
   * при повороте кольца.
   */
  showValue(text, worldPos) {
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam || !this.dom || !text) return;
    if (!this.valueEl) {
      const el = document.createElement('div');
      el.className = 'bv-gumball-value';
      el.style.cssText = 'position:fixed;z-index:401;pointer-events:none;'
        + 'background:var(--bv-bg-raised);border:1px solid var(--bv-accent);border-radius:var(--bv-r-sm);padding:1px 6px;'
        + 'color:var(--bv-ink);font:12px var(--bv-font-mono);white-space:nowrap;'
        + 'box-shadow:var(--bv-shadow-2)';
      document.body.appendChild(el);
      this.valueEl = el;
    }
    const p = new THREE.Vector3(worldPos[0], worldPos[1], worldPos[2]).project(cam);
    const rect = this.dom.getBoundingClientRect();
    const x = rect.left + (p.x + 1) / 2 * rect.width;
    const y = rect.top + (1 - p.y) / 2 * rect.height;
    this.valueEl.textContent = text;
    this.valueEl.style.left = Math.round(x + 14) + 'px';
    this.valueEl.style.top = Math.round(y - 26) + 'px';
    this.valueEl.style.display = 'block';
  }

  hideValue() {
    if (this.valueEl) this.valueEl.style.display = 'none';
  }

  /** Предпросмотр нового габарита по текущему состоянию перетаскивания. */
  previewFor(d) {
    if (!this.baseBox) return;
    const it = d.item;
    const box = { min: this.baseBox.min.slice(), max: this.baseBox.max.slice() };
    if (it.kind === 'corner') {
      for (const ax of (it.axes || [0, 1, 2])) {
        const v = (it.newVals && it.newVals[ax] != null) ? it.newVals[ax] : it.corner[ax];
        if (it.sides && it.sides[ax] === 1) box.max[ax] = v; else box.min[ax] = v;
      }
    } else if (it.kind === 'face') {
      const p = d.parts[0];
      const v = (it.newVals && it.newVals[p.axis] != null) ? it.newVals[p.axis] : p.base;
      if (it.side === 1) box.max[p.axis] = v; else box.min[p.axis] = v;
    }
    this.setPreviewBBox(box);
  }

  /**
   * Отмена перетаскивания (Esc): снимаем превью, фантом и подсветку снапа.
   * Модель не трогаем — правка пишется только в onPointerUp, поэтому отменять
   * нечего, кроме визуального состояния.
   */
  cancelDrag() {
    if (!this.drag) return;
    this.drag = null;
    this._ghostEnd();
    this.clearSnapFeedback();
    this.resetPreview();
    this.hideValue();
    this.dom.style.cursor = '';
    this.blockSelect = false;
  }

  onPointerUp() {
    if (!this.drag) { this.blockSelect = false; return; }
    const d = this.drag;
    this.drag = null;
    this._ghostEnd();
    this.clearSnapFeedback();
    this.dom.style.cursor = '';
    this.hideValue();
    setTimeout(() => { this.blockSelect = false; }, 0);
    const it = d.item;
    if (!d.moved) {
      // клик без перетаскивания → ввод значения
      // (грань — смещение грани или итоговый размер, ось — смещение узла вдоль
      //  оси, секущая плоскость — её положение, кольцо — угол поворота)
      if (it.kind === 'face' || it.kind === 'axis' || it.kind === 'plane' || it.kind === 'rotate') {
        this.openInput(it);
      }
      this.resetPreview();
      return;
    }
    if (it.kind === 'rotate') {
      // ПОВОРОТ: накопленный угол (рад) вокруг локальной оси кольца
      const angle = d.angle || 0;
      this.resetPreview();
      if (Math.abs(angle) > 1e-4 && this.opts.onRotate) {
        this.opts.onRotate(this.node, {
          copy: !!d.copyMode,
          axis: it.worldAxis === undefined ? it.axis : it.worldAxis,
          angle,
          // ось = НОРМАЛЬ кольца в мире (у повёрнутого объекта она не совпадает
          // с мировой осью X/Y/Z), опора = якорь манипулятора (МИРОВОЙ)
          axisDir: it.dir ? [it.dir[0], it.dir[1], it.dir[2]] : null,
          pivot: this.anchor ? this.anchor.slice() : null,
        });
      }
      return;
    }
    if (it.kind === 'plane') {
      // СЕКУЩАЯ ПЛОСКОСТЬ: изменяется только её ПОЛОЖЕНИЕ (параметр) —
      // геометрия модели не трогается. Позиция — МИРОВАЯ (в модели плоскость
      // хранится локально, пересчёт делает вызывающий код).
      const newLocal = (d.item.newVals && d.item.newVals[it.axis] != null)
        ? d.item.newVals[it.axis] : it.base;
      const newPos = this.localFrame
        ? this.origin[it.worldAxis] + newLocal * (it.sign || 1)
        : newLocal;
      this.resetPreview();
      if (this.opts.onPlaneMove) {
        this.opts.onPlaneMove(this.node, {
          axis: it.worldAxis === undefined ? it.axis : it.worldAxis,
          index: it.ownIdx,
          newPos,
        });
      }
      return;
    }
    if (it.kind === 'origin') {
      // Свободный перенос: вектор смещения в мире (тот же путь, что стрелка,
      // но без проекции на одну ось). Alt/Ctrl — копия.
      const delta = d.delta ? d.delta.clone() : null;
      this.resetPreview();
      if (delta && delta.lengthSq() > 1e-6) {
        if (d.copyMode && this.opts.onCopy) this.opts.onCopy(this.node, delta);
        else if (this.opts.onMove) this.opts.onMove(this.node, delta);
      }
      return;
    }
    if (!this.opts.onResize && !this.opts.onMove) { this.resetPreview(); return; }
    if (it.kind === 'axis') {
      // смещение узла вдоль ЛОКАЛЬНОЙ оси объекта (знак — по стрелке);
      // вектор смещения — в МИРОВОЙ системе. Ctrl-драг — КОПИЯ узла
      // со сдвигом (§render3d-plan R6), оригинал не двигается.
      const v = (it.newVals && it.newVals[it.axis] != null) ? it.newVals[it.axis] : 0;
      const dirw = it.worldDir || it.dir || [1, 0, 0];
      const delta = new THREE.Vector3().fromArray(dirw).multiplyScalar(v);
      this.resetPreview();
      if (Math.abs(v) > 1e-4) {
        if (d.copyMode && this.opts.onCopy) this.opts.onCopy(this.node, delta);
        else if (this.opts.onMove) this.opts.onMove(this.node, delta);
      }
      return;
    }
    // ресайз: знаковое смещение по затронутым осям + сторона грани.
    // Манипулятор живёт в ЛСК объекта ⇒ движок ресайза (он работает в МИРОВОЙ
    // системе) получает мировую ось, знак и правильную сторону грани.
    const axes = [];
    const sideWorld = (localAxis, side) => {
      if (!this.localFrame) return { axis: localAxis, mul: 1, side };
      const d = this.localAxes[localAxis];
      const w = dominantAxisOf(d.toArray());
      const sign = d.getComponent(w) >= 0 ? 1 : -1;
      return { axis: w, mul: sign, side: sign > 0 ? side : 1 - side };
    };
    if (it.kind === 'corner') {
      // угол тянет свои оси: дельта = сдвиг границы габарита
      for (const ax of (it.axes || [0, 1, 2])) {
        const v = (it.newVals && it.newVals[ax] != null) ? it.newVals[ax] : it.corner[ax];
        const w = sideWorld(ax, it.sides ? it.sides[ax] : 1);
        axes.push({ axis: w.axis, delta: (v - it.corner[ax]) * w.mul, side: w.side });
      }
    } else {
      for (const p of d.parts) {
        const v = (it.newVals && it.newVals[p.axis] != null) ? it.newVals[p.axis] : p.base;
        const side = (it.side === undefined ? 1 : it.side);
        const w = sideWorld(p.axis, side);
        axes.push({ axis: w.axis, delta: (v - p.base) * w.mul, side: w.side });
      }
    }
    this.resetPreview();
    if (this.opts.onResize) this.opts.onResize(this.node, axes);
  }

  // ─────────────────────────── ввод значения ───────────────────────────

  /**
   * Поле ввода рядом с манипулятором.
   *
   * Для ГРАНИ — два режима (переключатель):
   *   • «Смещение» — СМЕЩЕНИЕ ГРАНИ НАРУЖУ (мм), знак «наружу»:
   *     правая (max) грань: +10 ⇒ блок растёт на 10 мм вправо;
   *     левая (min) грань:  +10 ⇒ блок растёт на 10 мм влево;
   *   • «Размер» — ИТОГОВЫЙ РАЗМЕР блока по этой оси (мм): вводим 600 ⇒
   *     блок станет 600 мм по этой оси (от текущего, например 550).
   *
   * Для ОСИ — СМЕЩЕНИЕ УЗЛА вдоль локальной оси (мм); «+» — по стрелке.
   *
   * Для СЕКУЩЕЙ ПЛОСКОСТИ — её ПОЛОЖЕНИЕ по оси (мм, абсолютное).
   *
   * Для КОЛЬЦА ПОВОРОТА — УГОЛ (°, абсолютный: текущий угол + введённый).
   */
  openInput(item) {
    this.closeInput();
    const cam = this.opts.getCamera ? this.opts.getCamera() : null;
    if (!cam) return;
    const isAxis = item.kind === 'axis';
    const isPlane = item.kind === 'plane';
    const isRot = item.kind === 'rotate';
    const isFace = item.kind === 'face';
    const anchor = (isAxis || isRot)
      ? new THREE.Vector3(...(isRot ? item.center : item.base))
      : item.mesh.position.clone();
    const p = this.toWorld(anchor.toArray()).project(cam);
    const rect = this.dom.getBoundingClientRect();
    const x = (p.x + 1) / 2 * rect.width + rect.left;
    const y = (1 - p.y) / 2 * rect.height + rect.top;
    const axis = item.axis;                       // ЛОКАЛЬНАЯ ось узла
    const wAxis = item.worldAxis === undefined ? axis : item.worldAxis;
    const bb = this.localFrame
      ? { min: this.baseBox.min, max: this.baseBox.max }
      : (this.info && this.info.bbox);
    const size = bb ? Math.abs(bb.max[axis] - bb.min[axis]) : 0;
    const box = document.createElement('div');
    box.className = 'bv-gumball-input';
    const seg = isFace
      ? '<span class="bv-seg"><button data-m="shift" class="on">Смещение</button><button data-m="size">Размер</button></span>'
      : '';
    box.innerHTML = '<span style="color:var(--bv-ink-2)"></span>' + seg
      + '<input type="number" step="1" value="0"/> <span class="unit">мм</span>'
      + '<button class="bv-apply" title="Применить" aria-label="Применить">' + icon('check', { size: 14 }) + '</button>'
      + '<button class="bv-cancel" title="Отмена" aria-label="Отмена">' + icon('close', { size: 14 }) + '</button>';
    box.style.cssText = 'position:fixed;z-index:400;display:flex;gap:4px;align-items:center;'
      + 'background:var(--bv-bg-raised);border:1px solid var(--bv-accent);border-radius:var(--bv-r-sm);padding:3px 6px;'
      + 'font:var(--bv-fs) var(--bv-font-ui);color:var(--bv-ink);box-shadow:var(--bv-shadow-2)';
    box.style.left = Math.round(x + 12) + 'px';
    box.style.top = Math.round(y - 12) + 'px';
    document.body.appendChild(box);
    const side = item.side === 0 ? 0 : 1;
    const outward = side === 1 ? '→' : '←';
    const label = box.querySelector('span');
    const unit = box.querySelector('.unit');
    const inp = box.querySelector('input');
    let mode = 'shift';               // для грани: смещение или итоговый размер
    const setLabel = () => {
      label.textContent = isAxis
        ? 'Смещение по ' + 'XYZ'[wAxis] + ' (по стрелке)'
        : isPlane
          ? 'Положение секущей плоскости ' + 'XYZ'[wAxis]
          : isRot
            ? 'Поворот ' + 'XYZ'[axis] + ' (абсолютный)'
            : (mode === 'size' ? 'Итоговый размер по ' : 'Смещение грани ') + 'XYZ'[wAxis] + ' '
              + outward + ' (размер ' + Math.round(size * 100) / 100 + ' мм)';
      unit.textContent = isRot ? '°' : 'мм';
    };
    setLabel();
    if (isPlane) inp.value = String(Math.round((item.base || 0) * 1000) / 1000);
    if (isRot) inp.value = String(Math.round((Number(item.curAngle) || 0) * 180 / Math.PI * 10) / 10);
    inp.style.cssText = 'width:74px;background:var(--bv-bg-sunken);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);color:var(--bv-ink);padding:2px 5px';
    inp.focus(); inp.select();
    // переключатель «Смещение / Размер»
    box.querySelectorAll('.bv-seg button').forEach(btn => {
      btn.style.cssText = 'background:var(--bv-bg-control);border:1px solid var(--bv-line-input);color:var(--bv-ink-2);border-radius:var(--bv-r-sm);padding:1px 6px;cursor:pointer';
      btn.addEventListener('click', e2 => {
        e2.stopPropagation();
        mode = btn.dataset.m;
        box.querySelectorAll('.bv-seg button').forEach(b2 => {
          const on = b2.dataset.m === mode;
          b2.classList.toggle('on', on);
          b2.style.background = on ? 'var(--bv-accent)' : 'var(--bv-bg-control)';
          b2.style.color = on ? 'var(--bv-accent-ink)' : 'var(--bv-ink-2)';
        });
        setLabel();
        inp.focus();
      });
    });
    const apply = () => {
      const v = Number(inp.value);
      this.closeInput();
      if (!isFinite(v)) return;
      if (isAxis) {
        // смещение узла вдоль ЛОКАЛЬНОЙ оси; «+» — по стрелке (вектор — в мире)
        const dirw = item.worldDir || item.dir || [1, 0, 0];
        const delta = new THREE.Vector3().fromArray(dirw).multiplyScalar(v);
        if (this.opts.onMove) this.opts.onMove(this.node, delta);
        return;
      }
      if (isPlane) {
        // положение секущей плоскости (мм, абсолютное по МИРОВОЙ оси);
        // в локальной рамке введённое значение — локальное ⇒ переводим в мир
        let newPos = v;
        if (this.localFrame) {
          const mul = this.localAxes[axis].getComponent(wAxis) >= 0 ? 1 : -1;
          newPos = this.origin[wAxis] + v * mul;
        }
        if (this.opts.onPlaneMove) {
          this.opts.onPlaneMove(this.node, { axis: wAxis, index: item.ownIdx, newPos });
        }
        return;
      }
      if (isRot) {
        // УГОЛ (абсолютный): разница с текущим углом — это поворот.
        // ТОЧКА ОПОРЫ = ЯКОРЬ манипулятора (МИРОВОЙ) — та же, что и при
        // перетаскивании кольца. Без неё поворот шёл от центра ГАБАРИТА,
        // который после поворота смещается ⇒ «повернул на 90°, вернул в 0° —
        // объект сместился».
        const cur = Number(item.curAngle) || 0;
        const ang = (v - cur * 180 / Math.PI) * Math.PI / 180;
        if (Math.abs(ang) > 1e-6 && this.opts.onRotate) {
          this.opts.onRotate(this.node, {
            axis: item.worldAxis === undefined ? axis : item.worldAxis,
            angle: ang,
            axisDir: item.dir ? [item.dir[0], item.dir[1], item.dir[2]] : null,
            pivot: this.anchor ? this.anchor.slice() : null,
          });
        }
        return;
      }
      // грань: смещение наружу ИЛИ итоговый размер (значение — в ЛСК узла)
      const localDelta = mode === 'size'
        ? (v - size) * (side === 1 ? 1 : -1)
        : (side === 1 ? v : -v);
      if (!localDelta) return;
      // переводим в МИРОВУЮ ось/знак/сторону (движок ресайза работает в мире)
      let rAxis = axis, mul = 1, rSide = side;
      if (this.localFrame) {
        const dir = this.localAxes[axis];
        rAxis = dominantAxisOf(dir.toArray());
        mul = dir.getComponent(rAxis) >= 0 ? 1 : -1;
        rSide = mul > 0 ? side : 1 - side;
      }
      if (this.opts.onResize) {
        this.opts.onResize(this.node, [{ axis: rAxis, delta: localDelta * mul, side: rSide }]);
      }
    };
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') apply();
      else if (e.key === 'Escape') this.closeInput();
    });
    // КНОПКИ ПО ПРОИМЕНИ/ОТМЕНЕ — по классу, а не по индексу: у грани в поле
    // есть ещё переключатель «Смещение | Размер», и по индексу кнопка
    // «Смещение» попадала под «Применить», а «Размер» — под «Отмена»
    // (переключатель закрывал поле ввода — жалоба пользователя).
    const applyBtn = box.querySelector('.bv-apply');
    const cancelBtn = box.querySelector('.bv-cancel');
    if (applyBtn) applyBtn.addEventListener('click', apply);
    if (cancelBtn) cancelBtn.addEventListener('click', () => this.closeInput());
    this.input = box;
  }

  closeInput() {
    if (this.input) { this.input.remove(); this.input = null; }
  }
}
