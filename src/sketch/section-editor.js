// src/sketch/section-editor.js — РЕДАКТОР СЕЧЕНИЯ (профиля) паза.
//
// Свой чертёж в собственной системе координат:
//   X — поперёк траектории (0 — линия траектории, вправо — положительно);
//   Y — глубина от грани (0 — грань, вглубь материала; НА ЭКРАНЕ Y ВНИЗ).
// Полоса материала 0…thk — фон; точки вне полосы разрешены (символика).
//
// МОДЕЛЬНАЯ СК сечения (src/brep-worker.js:218): X — поперёк траектории,
// Y — координата толщины (0 — LowZ, thk — HighZ). Перевод между СК —
// отражение Y → thk − Y (mirrorProfileY): оно инволюция, поэтому один и тот же
// вызов обслуживает оба направления.
//
// ЗНАК ОБХОДА (ccw) — математическая ориентация контура в ЧИСЛОВЫХ координатах
// (как в model.xml). Перевёрнутая ось Y — только вид: на экране глубина идёт
// вниз, поэтому «контр-часовой на экране» контур в модели численно имеет
// положительную ориентированную площадь. Знак берётся из contourArea.
//
// Модуль состоит из двух частей:
//   1) чистая геометрия (перевод СК, контур, габарит, смещение) — её проверяют
//      юниты без DOM;
//   2) интерактивный редактор (createSectionEditor) — свой холст, своя
//      проекция, свои инструменты. Работает и в node: без DOM берётся
//      заглушка (юниты проверяют геометрию, а не картинку).

import { mirrorProfileY, profileNormalize } from '../ops/profiles.js';
import { sectionBounds } from './profilelib.js';
import { chainElems, contourArea, near } from '../contour.js';
import {
  createSketch, addPoint, pointOf, setPoint, setArcApex, syncArcDerived,
} from './model.js';
import * as M from './model.js';
import * as DIM from './dims.js';
import * as SEL from './select.js';
import * as SNAP from './snap.js';
import * as SOLVER from './solver.js';
import * as MOD from './modify.js';
import * as FAM from './families.js';
import {
  intersectSnapEntities, trimByBoundary, extendEntity,
} from './interactions.js';
import {
  splitBetween, circleArcs as splitCircleArcs, circleToArc, pointOn, paramOf,
} from './split.js';
import {
  loopsOf, applyBoolean, applyFillet, applyFilletBetween,
  applyChamferBetween, applyConnect, joinEntities, applyOffset,
  primsOf, filletPair,
} from './shapeops.js';
import { offsetLoop, translatePrims, pointInPrims, primPolyline } from './geom2d.js';
import {
  addXLine, parallelLines, normalLine, bisectors, lineOf as constructionLineOf,
  xLinePoints,
} from './construct.js';
import { arcThrough3 } from '../geom/arc3.js';
import { fitArcs } from '../geom/curves.js';
import { rubberLinear, rubberLinearPreview } from './rubber.js';
import { slotStadium, polygonPoints } from './families.js';
import { TOOL_INFO } from './tools.js';

const elemsOf = prof => (prof && Array.isArray(prof.elems) ? prof.elems : []);

/** Цвет токена в момент рисования: canvas не понимает var(). */
function tok(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

/**
 * Отражение сечения по грани операции: Y → thk − Y.
 *
 * Для нижней грани (front=0) сечение в модели уже лежит каноном
 * (грань при Y=0, глубина в +Y) — отражение не нужно. Для верхней (front=1)
 * модель хранит сечение зеркально (эталон Базиса: front="1" → prof ccw="0",
 * Y[thk−d…thk]), поэтому отражение обязательно.
 *
 * @param {object} prof сечение {ccw, elems}
 * @param {number} front 1 — верхняя грань, 0 — нижняя
 * @param {number} thk толщина
 * @returns {object|null}
 */
export function mirrorForFace(prof, front, thk) {
  if (!elemsOf(prof).length) return null;
  return front ? mirrorProfileY(prof, thk) : prof;
}

/** Модель → редактор (канон: грань при Y=0, глубина в +Y). */
export function sectionToEditor(prof, front, thk) {
  return mirrorForFace(prof, front, thk);
}

/** Редактор → модель (та же операция — отражение инволюция). */
export function sectionFromEditor(prof, front, thk) {
  return mirrorForFace(prof, front, thk);
}

function linesFromPoints(points, closed = true) {
  if (!points || points.length < 2) return [];
  const out = [];
  const n = points.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    out.push({ t: 'line', p1: points[i], p2: points[(i + 1) % n] });
  }
  return out;
}

function ellipsePoints(c, rx, ry, rot = 0, n = 64) {
  const out = [];
  const co = Math.cos(rot || 0), si = Math.sin(rot || 0);
  for (let i = 0; i < n; i++) {
    const a = i * Math.PI * 2 / n;
    const x = rx * Math.cos(a), y = ry * Math.sin(a);
    out.push({ x: c.x + x * co - y * si, y: c.y + x * si + y * co });
  }
  return out;
}

function splinePoints(sk, e) {
  const pts = (e.pts || []).map(id => pointOf(sk, id)).filter(Boolean).map(p => ({ x: p.x, y: p.y }));
  if (pts.length < 2) return pts;
  const closed = !!e.closed, n = pts.length;
  const get = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
  const out = [];
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let j = 0; j < 12; j++) {
      const t = j / 12, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  if (!closed) out.push({ ...pts[n - 1] });
  return out;
}

function circleArcs(c, r) {
  // Четыре дуги вместо одиночной circle: формат prof и ops.js работают с
  // line/arc, а замкнутая окружность остаётся замкнутым контуром.
  const pts = [0, 1, 2, 3].map(i => ({
    x: c.x + r * Math.cos(i * Math.PI / 2),
    y: c.y + r * Math.sin(i * Math.PI / 2),
  }));
  return pts.map((p1, i) => ({
    t: 'arc', c: { x: c.x, y: c.y }, p1, p2: pts[(i + 1) % 4], r, dir: true,
  }));
}

/** Склеиваем концы, которые пользователь попал в одну экранную точку, но
 *  немного разошлись в model координатах. Глобальный CHAIN_JOIN_TOL для
 *  корпусных файлов остаётся строгим; это локальный допуск редактора. */
function weldEndpoints(elems, tol) {
  const unique = [];
  const snap = q => {
    if (!q) return q;
    for (const p of unique) {
      if (Math.abs(p.x - q.x) < tol && Math.abs(p.y - q.y) < tol) return p;
    }
    const copy = { x: q.x, y: q.y };
    unique.push(copy);
    return copy;
  };
  return elems.map(e => {
    const out = { ...e };
    if (out.p1) out.p1 = snap(out.p1);
    if (out.p2) out.p2 = snap(out.p2);
    return out;
  });
}

/**
 * Элементы скетча → элементы контура Базиса.
 * @param {object} sk модель скетча
 * @param {Array} ents сущности
 */
function entsToContourElems(sk, ents) {
  const out = [];
  for (const e of ents || []) {
    if (!e || (e.meta && e.meta.aux)) continue;
    if (e.type === 'line') {
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!a || !b) continue;
      out.push({ t: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
    } else if (e.type === 'arc') {
      const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!c || !a || !b) continue;
      out.push({
        t: 'arc', c: { x: c.x, y: c.y },
        p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y },
        r: e.r, dir: e.dir
      });
    } else if (e.type === 'circle') {
      const c = pointOf(sk, e.c);
      if (c && e.r > 0) out.push(...circleArcs(c, e.r));
    } else if (e.type === 'ellipse') {
      const c = pointOf(sk, e.c);
      if (c && e.rx > 0 && e.ry > 0) {
        out.push(...linesFromPoints(ellipsePoints(c, e.rx, e.ry, e.rot), true));
      }
    } else if (e.type === 'spline') {
      const pts = splinePoints(sk, e);
      out.push(...linesFromPoints(pts, !!e.closed));
    }
  }
  return out;
}

/**
 * Контур из нарисованного в редакторе: элементы скетча → контур Базиса.
 *
 * Сборка — через chainElems (src/contour.js): он переставляет элементы в цепочку
 * и разворачивает их (revElem) там, где иначе цепь разорвалась бы. Это важно
 * для слота и многоугольника: их элементы создаются не в цепочном порядке.
 *
 * Дуги получают a1/a2 (profileNormalize) — без них выгрузка в model.xml пишет
 * «undefined» и Базис дугу не восстановит.
 *
 * @param {object} sk модель скетча
 * @param {Array} ents выбранные сущности
 * @returns {{ccw:boolean, elems:Array, closed:boolean}|null}
 */
export function contourFromSketch(sk, ents, joinTol = 0.05) {
  if (!sk || !ents || !ents.length) return null;
  const elems = weldEndpoints(entsToContourElems(sk, ents), joinTol);
  if (!elems.length) return null;
  const chains = chainElems(elems, joinTol);
  let best = null, bestClosed = false;
  for (const ch of chains) {
    if (ch.circle) continue;
    const closed = !!near(ch.elems[ch.elems.length - 1].p2, ch.elems[0].p1, joinTol);
    if (!best || (closed && !bestClosed) || (closed === bestClosed && ch.elems.length > best.elems.length)) {
      best = ch; bestClosed = closed;
    }
  }
  if (!best || best.elems.length < 1) return null;
  const el = best.elems;
  const closed = bestClosed;
  const area = closed ? contourArea(el) : 0;
  const norm = profileNormalize({ ccw: area ? area >= 0 : true, elems: el });
  if (!norm) return null;
  return { ccw: norm.ccw !== false, elems: norm.elems, closed };
}

/** Габарит сечения по фактическому обходу дуг (sectionBounds, profilelib.js). */
export function sectionBoundsOf(prof) {
  return sectionBounds(prof);
}

/**
 * Сдвиг сечения по X — смещение от линии траектории.
 * Позиция уходит в prof вместе с геометрией: поле off 3D-сторона не читает.
 */
export function offsetContourX(prof, dx) {
  const elems = elemsOf(prof);
  if (!elems.length) return prof;
  const d = Number(dx) || 0;
  if (!d) return prof;
  const moved = elems.map(e => {
    const o = { ...e };
    for (const k of ['p1', 'p2', 'c']) {
      if (o[k]) o[k] = { x: o[k].x + d, y: o[k].y };
    }
    return o;
  });
  return { ccw: prof.ccw !== false, elems: moved };
}

/* ─────────────────────────── интерактивный редактор ─────────────────────────── */

const PAD = 8;
const PICK_PX = 8;

/** Инструменты редактора сечения — те же, что в палитре чертежа. */
export const SECTION_TOOLS = [
  'select', 'line', 'polyline', 'rect', 'circle', 'arc', 'slot', 'polygon',
  'ellipse', 'spline', 'point', 'text', 'hatch',
  'trim', 'extend', 'split2', 'loop', 'offset', 'offsetMultiple', 'fillet',
  'chamfer', 'connect', 'join', 'explode', 'convert', 'union', 'subtract',
  'intersect', 'move', 'rotate', 'mirror', 'copy', 'scale', 'pattern',
  'align', 'distribute', 'setpt', 'xline', 'auxParallel', 'auxNormal',
  'bisector', 'rubber', 'dim', 'distance', 'area', 'length', 'boundingbox',
  'areacentroid',
];
const TRANSFORM_TOOLS = new Set(['move', 'rotate', 'copy', 'scale', 'mirror']);
const DRAW_TOOLS = new Set(['line', 'polyline', 'rect', 'circle', 'arc', 'slot', 'polygon', 'ellipse', 'spline']);
const AUX_TOOLS = new Set(['xline', 'auxParallel', 'auxNormal', 'bisector']);
const ANALYSIS_TOOLS = new Set(['distance', 'area', 'length', 'boundingbox', 'areacentroid']);

/**
 * Подсказки инструментов сечения. В TOOL_INFO (общий справочник 2D-режима)
 * слота и многоугольника нет — они описаны здесь.
 */
const SECTION_TOOL_INFO = {
  select: { name: 'Выбор', steps: ['Укажите объект — он выделится'] },
  slot: { name: 'Слот', steps: ['Укажите центр первой дуги', 'Укажите центр второй дуги'] },
  polygon: { name: 'Многоугольник', steps: ['Укажите центр', 'Укажите вершину (радиус)'] },
};

/** Подсказка по шагу инструмента (пусто — если инструмент не описан). */
function toolLabel(id, step) {
  const t = SECTION_TOOL_INFO[id] || TOOL_INFO[id];
  if (!t) return '';
  const steps = t.steps || [];
  if (!steps.length) return t.name || '';
  return steps[Math.min(step || 0, steps.length - 1)] || t.name || '';
}

/**
 * Заглушка DOM для node: юниты проверяют геометрию, а не картинку.
 * Настоящий браузер использует document.createElement.
 */
function stubDom() {
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
    clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc() {}, ellipse() {}, stroke() {}, fill() {}, fillText() {},
    setLineDash() {}, setTransform() {}, closePath() {},
  };
  const cv = {
    className: '', width: 320, height: 220,
    getContext: () => ctx,
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 220 }),
    setPointerCapture() {}, releasePointerCapture() {},
  };
  const root = {
    className: '',
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    appendChild() {}, remove() {},
  };
  return { root, cv, ctx };
}

/**
 * Редактор сечения: свой чертёж, своя проекция, свой рендер.
 *
 * @param {object} opts
 * @param {() => number} opts.getThk толщина панели
 * @param {() => string} opts.getFront 'top' | 'bottom' — грань операции
 * @param {(msg:string) => void} [opts.onStatus] подсказка в статус
 * @param {() => void} [opts.onChange] сигнал «геометрия изменилась»
 * @param {(prof:object) => boolean} [opts.onApply] применить к операции
 * @param {() => void} [opts.onClear] очистить
 * @param {() => void} [opts.onSave] сохранить в библиотеку
 * @param {() => void} [opts.onPickLibrary] выбрать из библиотеки
 * @param {() => void} [opts.onFocus] цель перешла в «Сечение»
 */
export function createSectionEditor(opts) {
  const o = opts || {};
  const st = {
    sk: createSketch(),
    tool: 'select',
    sel: new Set(),
    tmp: [],
    params: { r: 10, w: 10, h: 10, sides: 6 },
    offsetX: 0,
    front: 'bottom',
    thk: 16,
    idx: null,
    own: true,
    dirty: false,
    enabled: false,
    activeDim: null,
    dimVariant: 'dimlinear',
    dimPts: [],
    dimEnt: null,
    transform: null,
    snap: null,
    variant: null,
    toolState: {},
    tempPoints: [],
    previewShape: null,
    previewPolys: null,
    dimChainMode: 'single',
  };
  let view = { w: 1, h: 1, scale: 1, ox: 0, oy: 0, auto: true };
  let drag = null;
  let preview = null;
  /* Локальная история редактора сечения. Главная история ui.js хранит скетч
     детали, а не этот отдельный холст, поэтому Ctrl+Z здесь должен работать
     именно с sectionDraft. snapshot — только геометрия;(view/offset) не входят. */
  const history = { past: [], future: [] };
  let pending = null;
  const snapshot = () => JSON.stringify(st.sk);
  const sameSnapshot = (a, b) => a === b;
  function beginAction() { if (!pending) pending = snapshot(); }
  function commitAction() {
    if (!pending) return;
    const before = pending;
    pending = null;
    if (sameSnapshot(before, snapshot())) return;
    history.past.push(before);
    if (history.past.length > 100) history.past.shift();
    history.future.length = 0;
  }
  function restoreSnapshot(raw) {
    st.sk = JSON.parse(raw);
    st.sel.clear();
    st.tmp = [];
    st.dimPts = [];
    st.dimEnt = null;
    st.transform = null;
    preview = null;
    drag = null;
    pending = null;
    st.dirty = true;
    render();
    if (o.onChange) o.onChange();
  }
  function undo() {
    if (pending) { const raw = pending; pending = null; restoreSnapshot(raw); return true; }
    if (!history.past.length) return false;
    history.future.push(snapshot());
    restoreSnapshot(history.past.pop());
    return true;
  }
  function redo() {
    if (pending) pending = null;
    if (!history.future.length) return false;
    history.past.push(snapshot());
    restoreSnapshot(history.future.pop());
    return true;
  }

  /* ---------- DOM ---------- */
  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  let root, cv, ctx;
  if (hasDom) {
    root = document.createElement('div');
    root.className = 'rcad-sk-section';
    cv = document.createElement('canvas');
    cv.className = 'rcad-sk-section-canvas';
    root.appendChild(cv);
    ctx = cv.getContext('2d');
  } else {
    ({ root, cv, ctx } = stubDom());
  }

  /* ---------- модель ---------- */
  const reset = () => {
    st.sk = createSketch();
    st.sel.clear();
    st.tmp = [];
    st.dimPts = [];
    st.dimEnt = null;
    st.transform = null;
    st.activeDim = null;
    st.snap = null;
    st.variant = null;
    st.toolState = {};
    st.tempPoints = [];
    st.previewShape = null;
    st.previewPolys = null;
    preview = null;
  };

  const selectedEntities = () => st.sk.entities.filter(e => st.sel.has(e.id));
  const selectedPointIds = () => {
    const ids = new Set();
    for (const e of selectedEntities()) for (const id of pointIdsOf(e)) ids.add(id);
    return [...ids];
  };

  /** Точка с существующим id или новая вершина в локальном скетче сечения. */
  function pointIdAt(p) {
    for (const q of st.sk.points) {
      if (Math.hypot(q.x - p.x, q.y - p.y) <= 1e-6) return q.id;
    }
    return addPoint(st.sk, p.x, p.y);
  }

  /** Привязки такого же типа, что и на основном канвасе: узлы, середины,
   *  центры, четверти и пересечения линий/дуг/окружностей. */
  function snapPoint(p) {
    if (!p) return p;
    try {
      const candidates = SNAP.snapCandidates(st.sk, st.sk.entities, {
        intersect: intersectSnapEntities,
        cursor: p,
        tolerance: 12 / Math.max(view.scale, 1e-6),
      });
      for (const e of st.sk.entities) {
        if (e.type === 'point') candidates.push({ x: e.x, y: e.y, kind: 'point' });
      }
      for (const q of st.tempPoints || []) candidates.push({ x: q.x, y: q.y, kind: 'temp' });
      const hit = SNAP.pickSnap(candidates, p, toScreen, PICK_PX, {});
      return hit ? { x: hit.x, y: hit.y, id: hit.id, kind: hit.kind } : p;
    } catch {
      return p;
    }
  }

  const contentBounds = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    };
    const used = new Set();
    for (const e of st.sk.entities) {
      for (const id of pointIdsOf(e)) used.add(id);
      if (e.type === 'point' || e.type === 'text') take(e.x, e.y);
      if (e.type === 'circle') {
        const c = pointOf(st.sk, e.c);
        if (c) { take(c.x - e.r, c.y - e.r); take(c.x + e.r, c.y + e.r); }
      } else if (e.type === 'ellipse') {
        const c = pointOf(st.sk, e.c);
        if (c) {
          const r = Math.max(e.rx || 0, e.ry || 0);
          take(c.x - r, c.y - r); take(c.x + r, c.y + r);
        }
      }
    }
    for (const d of st.sk.dims || []) {
      if (d.p1 != null) used.add(d.p1);
      if (d.p2 != null) used.add(d.p2);
    }
    for (const p of st.sk.points) {
      /* Высокие id-сироты не должны растягивать кадр: берём только узлы
         геометрии/размеров. Пустой скетч может иметь точки построения. */
      if (used.has(p.id) || !st.sk.entities.length) take(p.x, p.y);
    }
    if (!isFinite(x0)) return null;
    return { x0, y0, x1, y1 };
  };

  /* ---------- проекция ---------- */
  function layout() {
    const r = cv.getBoundingClientRect();
    const w = Math.max(120, r.width || 320);
    const h = Math.max(80, r.height || 220);
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bb = contentBounds();
    const t = st.thk;
    if (view.auto === false) {
      // Пользовательская панорама/зум не должны сбрасываться при каждой
      // перерисовке (в том числе после onChange → refreshPanel).
      view.w = w; view.h = h;
      return;
    }
    const x0 = Math.min(bb ? bb.x0 : 0, 0) - 4;
    const x1 = Math.max(bb ? bb.x1 : 20, 20) + 4;
    const y0 = Math.min(bb ? bb.y0 : 0, 0) - 4;
    const y1 = Math.max(bb ? bb.y1 : t, t) + 4;
    const scale = Math.min((w - 2 * PAD) / Math.max(1e-6, x1 - x0), (h - 2 * PAD) / Math.max(1e-6, y1 - y0));
    view = {
      w, h, scale,
      ox: PAD + (w - 2 * PAD - (x1 - x0) * scale) / 2 - x0 * scale,
      oy: PAD + (h - 2 * PAD - (y1 - y0) * scale) / 2 - y0 * scale,
      auto: true,
    };
  }
  /** Y — вниз: в редакторе глубина вглубь материала. */
  const toScreen = p => ({ x: view.ox + p.x * view.scale, y: view.oy + p.y * view.scale });
  const toModel = (x, y) => ({ x: (x - view.ox) / view.scale, y: (y - view.oy) / view.scale });

  /* ---------- рисование ---------- */
  function arcPts(e, n = 24) {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const ccw = e.dir === true || e.dir === 1 || e.dir === '1';
    if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + (a2 - a1) * (i / n);
      out.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
    }
    return out;
  }

  /** Рисование геометрии в МОДЕЛЬНЫХ координатах (t: line|arc|circle|ellipse|poly). */
  function strokeGeom(g, color, width) {
    if (!g) return;
    ctx.beginPath();
    if (g.t === 'line') {
      const a = toScreen(g.p1), b = toScreen(g.p2);
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    } else if (g.t === 'poly') {
      g.pts.forEach((q, i) => { const s = toScreen(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    } else if (g.t === 'arc') {
      arcPts(g).forEach((q, i) => { const s = toScreen(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    } else if (g.t === 'circle') {
      const c = toScreen(g.c);
      ctx.moveTo(c.x + g.r * view.scale, c.y);
      ctx.arc(c.x, c.y, g.r * view.scale, 0, Math.PI * 2);
    } else if (g.t === 'ellipse') {
      const c = toScreen(g.c);
      ctx.ellipse(c.x, c.y, g.rx * view.scale, g.ry * view.scale, 0, 0, Math.PI * 2);
    } else if (g.t === 'point') {
      const c = toScreen(g.c);
      ctx.moveTo(c.x + 3, c.y);
      ctx.arc(c.x, c.y, 3, 0, Math.PI * 2);
    } else if (g.t === 'text') {
      const c = toScreen(g.c);
      ctx.font = `${Math.max(8, (g.height || 5) * view.scale)}px system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(g.text || '', c.x, c.y);
      return;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Сущность скетча → геометрия для рисования. */
  function geomOfEntity(e) {
    if (e.type === 'line') {
      const a = pointOf(st.sk, e.p1), b = pointOf(st.sk, e.p2);
      return a && b ? { t: 'line', p1: a, p2: b } : null;
    }
    if (e.type === 'arc') {
      const c = pointOf(st.sk, e.c), a = pointOf(st.sk, e.p1), b = pointOf(st.sk, e.p2);
      return c && a && b ? { t: 'arc', c, p1: a, p2: b, r: e.r, dir: e.dir } : null;
    }
    if (e.type === 'circle') {
      const c = pointOf(st.sk, e.c);
      return c ? { t: 'circle', c, r: e.r } : null;
    }
    if (e.type === 'ellipse') {
      const c = pointOf(st.sk, e.c);
      return c ? { t: 'ellipse', c, rx: e.rx, ry: e.ry } : null;
    }
    if (e.type === 'spline') {
      const pts = (e.pts || []).map(id => pointOf(st.sk, id)).filter(Boolean);
      return pts.length ? { t: 'poly', pts } : null;
    }
    if (e.type === 'xline') {
      const a = toModel(0, 0), b = toModel(view.w, view.h);
      const box = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
      const pts = xLinePoints(st.sk, e, box);
      return pts.length === 2 ? { t: 'line', p1: pts[0], p2: pts[1] } : null;
    }
    if (e.type === 'point') return { t: 'point', c: { x: e.x, y: e.y } };
    if (e.type === 'text') return { t: 'text', c: { x: e.x, y: e.y }, text: e.text, height: e.height, angle: e.angle };
    return null;
  }

  /** Размеры — те же данные DIM, что и на основном канвасе. */
  function drawDimensions() {
    const accent = tok('--bv-accent', '#4a90d9');
    const ink = tok('--rcad-ink-2', '#aab2bd');
    for (const d of st.sk.dims || []) {
      const at = d.at || d.label;
      if (!at) continue;
      const kind = DIM.dimKind(d);
      const active = st.activeDim === d.id;
      ctx.strokeStyle = active ? accent : ink;
      ctx.fillStyle = active ? accent : ink;
      ctx.lineWidth = active ? 1.4 : 1;
      ctx.setLineDash([]);
      const textAt = toScreen(at);
      if (kind === 'linear' || kind === 'aligned') {
        const a = pointOf(st.sk, d.p1), b = pointOf(st.sk, d.p2);
        if (!a || !b) continue;
        let a1, a2;
        if (d.axis === 'x') {
          a1 = { x: a.x, y: at.y }; a2 = { x: b.x, y: at.y };
        } else if (d.axis === 'y') {
          a1 = { x: at.x, y: a.y }; a2 = { x: at.x, y: b.y };
        } else {
          const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len, ny = dx / len;
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const off = (at.x - mid.x) * nx + (at.y - mid.y) * ny;
          a1 = { x: a.x + nx * off, y: a.y + ny * off };
          a2 = { x: b.x + nx * off, y: b.y + ny * off };
        }
        const sa = toScreen(a), sb = toScreen(b), s1 = toScreen(a1), s2 = toScreen(a2);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y); ctx.lineTo(s1.x, s1.y);
        ctx.moveTo(sb.x, sb.y); ctx.lineTo(s2.x, s2.y);
        ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        const tick = (s, q) => {
          const dx = s2.x - s1.x, dy = s2.y - s1.y, len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len * 4, ny = dx / len * 4;
          ctx.beginPath(); ctx.moveTo(s.x - nx, s.y - ny); ctx.lineTo(s.x + nx, s.y + ny); ctx.stroke();
        };
        tick(s1); tick(s2);
      } else if (kind === 'ordinate' || kind === 'leader') {
        const a = pointOf(st.sk, d.p1);
        if (!a) continue;
        const sa = toScreen(a);
        ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(textAt.x, textAt.y); ctx.stroke();
        if (kind === 'ordinate') {
          const axisPoint = d.axis === 'y' ? { x: a.x, y: at.y } : { x: at.x, y: a.y };
          const sp = toScreen(axisPoint);
          ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sp.x, sp.y); ctx.stroke();
        }
      } else if (kind === 'radius' || kind === 'diameter') {
        const e = M.entityOf(st.sk, d.ent);
        const c = e ? pointOf(st.sk, e.c) : null;
        if (!c) continue;
        const sc = toScreen(c);
        ctx.beginPath(); ctx.moveTo(sc.x, sc.y); ctx.lineTo(textAt.x, textAt.y); ctx.stroke();
      }
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(d.text || String(d.value || ''), textAt.x + 4, textAt.y - 4);
      ctx.beginPath(); ctx.arc(textAt.x, textAt.y, 2, 0, Math.PI * 2); ctx.fill();
    }
  }

  function render() {
    layout();
    const { w, h } = view;
    const ink = tok('--rcad-ink', '#dfe3e8');
    const ink3 = tok('--rcad-ink-3', '#858e9d');
    const accent = tok('--bv-accent', '#4a90d9');
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = tok('--rcad-canvas', '#10141a');
    ctx.fillRect(0, 0, w, h);

    /* полоса материала: Y 0…thk (грань сверху) */
    const g0 = toScreen({ x: 0, y: 0 });
    const g1 = toScreen({ x: 0, y: st.thk });
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = ink3;
    ctx.fillRect(0, Math.min(g0.y, g1.y), w, Math.abs(g1.y - g0.y));
    ctx.globalAlpha = 1;
    /* линия траектории (X = 0) */
    ctx.strokeStyle = ink3;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(g0.x, 0); ctx.lineTo(g0.x, h);
    ctx.stroke();
    ctx.setLineDash([]);
    /* грань (Y = 0) — сплошная, низ полосы — тонкая */
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(0, g0.y); ctx.lineTo(w, g0.y);
    ctx.stroke();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = ink3;
    ctx.beginPath();
    ctx.moveTo(0, g1.y); ctx.lineTo(w, g1.y);
    ctx.stroke();
    ctx.globalAlpha = 1;

    /* геометрия */
    for (const e of st.sk.entities) {
      const sel = st.sel.has(e.id);
      if (e.type === 'hatch') {
        for (const id of e.entityIds || []) {
          const source = M.entityOf(st.sk, id);
          if (source) strokeGeom(geomOfEntity(source), ink3, 1);
        }
        continue;
      }
      strokeGeom(geomOfEntity(e), sel ? accent : ink, sel ? 2 : 1.6);
    }
    /* узлы выбранного */
    ctx.fillStyle = accent;
    for (const e of st.sk.entities) {
      if (!st.sel.has(e.id)) continue;
      for (const pid of pointIdsOf(e)) {
        const p = pointOf(st.sk, pid);
        if (!p) continue;
        const s = toScreen(p);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawDimensions();
    /* предпросмотр текущего инструмента */
    if (preview) {
      ctx.globalAlpha = 0.55; strokeGeom(preview, accent, 1.2); ctx.globalAlpha = 1;
    }
    if (st.tmp.length) {
      ctx.globalAlpha = 0.9; ctx.fillStyle = accent;
      for (const p of st.tmp) {
        const s = toScreen(p);
        ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (drag && drag.box) {
      const a = drag.start, b = drag.current || drag.start;
      ctx.strokeStyle = accent;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.setLineDash([]);
    }
    if (st.snap) {
      const s = toScreen(st.snap);
      ctx.strokeStyle = accent;
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s.x - 7, s.y); ctx.lineTo(s.x + 7, s.y);
      ctx.moveTo(s.x, s.y - 7); ctx.lineTo(s.x, s.y + 7); ctx.stroke();
    }
    if (!st.sk.entities.length) {
      ctx.fillStyle = ink3;
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText('нет сечения — рисуйте инструментом', 10, h - 10);
    }
  }

  function pointIdsOf(e) {
    if (e.type === 'line') return [e.p1, e.p2];
    if (e.type === 'arc') return [e.c, e.p1, e.p2];
    if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
    if (e.type === 'spline') return [...e.pts];
    if (e.type === 'xline') return [e.p1];
    return [];
  }

  /* ---------- инструменты ---------- */
  function addPointAt(p) { return addPoint(st.sk, p.x, p.y); }

  const status = msg => { if (o.onStatus && msg) o.onStatus(msg); };
  const fail = msg => status(msg);
  const notify = (msg, kind = 'info') => {
    if (o.onToast) o.onToast(msg, kind);
    else status(msg);
  };

  function parseRadius(value) {
    const raw = String(value == null ? '' : value).trim().replace(',', '.');
    const m = /^[^0-9]*([0-9]+(?:\.[0-9]+)?)$/.exec(raw);
    if (!m) return null;
    const n = Number(m[1]);
    if (!isFinite(n) || n <= 0) return null;
    return /^(d|⌀|diam)/i.test(raw) ? n / 2 : n;
  }

  function parseWH(value) {
    const m = /^([0-9]+(?:\.[0-9]+)?)\s*[x*×х]\s*([0-9]+(?:\.[0-9]+)?)$/i
      .exec(String(value == null ? '' : value).trim().replace(',', '.'));
    if (!m) return null;
    const w = Number(m[1]), h = Number(m[2]);
    return w > 0 && h > 0 ? { w, h } : null;
  }

  function nearestPointId(p, maxDistance = Infinity) {
    let best = null, bd = maxDistance;
    for (const q of st.sk.points) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bd) { bd = d; best = q.id; }
    }
    return best;
  }

  function entityAtModel(p) {
    const s = toScreen(p);
    return entityAt(s.x, s.y);
  }

  function lineOfEntity(e) {
    if (!e) return null;
    if (e.type === 'line') {
      const a = pointOf(st.sk, e.p1), b = pointOf(st.sk, e.p2);
      return a && b ? { lineId: e.id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
    }
    if (e.type === 'xline') {
      const p = pointOf(st.sk, e.p1);
      return p ? { lineId: e.id, a: { x: p.x, y: p.y }, b: { x: p.x + (e.x || 0), y: p.y + (e.y || 0) } } : null;
    }
    return null;
  }

  function sharedVertex(idA, idB) {
    const a = M.entityOf(st.sk, idA), b = M.entityOf(st.sk, idB);
    if (!a || !b) return null;
    const pts = e => (e.type === 'line' || e.type === 'arc')
      ? [pointOf(st.sk, e.p1), pointOf(st.sk, e.p2)].filter(Boolean) : [];
    const aa = pts(a), bb = pts(b);
    for (const p of aa) for (const q of bb) {
      if (Math.hypot(p.x - q.x, p.y - q.y) < 1e-4) return p;
    }
    return null;
  }

  function nearestEnd(e, p) {
    const a = e && e.p1 != null ? pointOf(st.sk, e.p1) : null;
    const b = e && e.p2 != null ? pointOf(st.sk, e.p2) : null;
    if (!a) return 1;
    if (!b) return 0;
    return Math.hypot(p.x - a.x, p.y - a.y) <= Math.hypot(p.x - b.x, p.y - b.y) ? 0 : 1;
  }

  /**
   * Перестроить meta.loop по геометрическим компонентам. В редакторе сечения
   * несколько замкнутых фигур — обычная CAD-ситуация (булева операция,
   * offset/join), поэтому нельзя навсегда помечать всё loop:0. Вспомогательная
   * геометрия помечена aux и в контуры не входит.
   */
  function refreshLoopMeta() {
    const sk = st.sk;
    const candidates = sk.entities.filter(e => e && !(e.meta && e.meta.aux)
      && !['point', 'text', 'hatch', 'xline'].includes(e.type));
    const parent = new Map(candidates.map(e => [e.id, e.id]));
    const find = id => {
      let root = id;
      while (parent.get(root) !== root) root = parent.get(root);
      while (parent.get(id) !== id) {
        const next = parent.get(id);
        parent.set(id, root);
        id = next;
      }
      return root;
    };
    const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(y, x); };
    const endpointKey = p => p ? `${Math.round(p.x * 10000)}:${Math.round(p.y * 10000)}` : null;
    const endpoints = new Map();
    for (const e of candidates) {
      const ps = e.type === 'line' || e.type === 'arc'
        ? [pointOf(sk, e.p1), pointOf(sk, e.p2)].filter(Boolean) : [];
      endpoints.set(e.id, ps);
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        if (endpointKey(ps[i]) === endpointKey(ps[j])) union(e.id, e.id);
      }
    }
    for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
      const a = endpoints.get(candidates[i].id) || [], b = endpoints.get(candidates[j].id) || [];
      if (a.some(p => b.some(q => endpointKey(p) === endpointKey(q)))) union(candidates[i].id, candidates[j].id);
    }
    const groups = new Map();
    for (const e of candidates) {
      const root = find(e.id);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(e);
    }
    const info = [...groups.values()].map(ents => {
      let closed = true;
      const degree = new Map();
      for (const e of ents) {
        if (e.type === 'circle' || e.type === 'ellipse' || (e.type === 'spline' && e.closed)) continue;
        if (e.type !== 'line' && e.type !== 'arc') { closed = false; continue; }
        for (const p of endpoints.get(e.id) || []) {
          const k = endpointKey(p);
          degree.set(k, (degree.get(k) || 0) + 1);
        }
      }
      for (const n of degree.values()) if (n !== 2) closed = false;
      let area = 0;
      if (closed) {
        const prof = contourFromSketch(sk, ents, 0.0002);
        if (prof && prof.closed) area = Math.abs(contourArea(prof.elems));
      }
      return { ents, closed, area };
    });
    const closed = info.filter(x => x.closed).sort((a, b) => b.area - a.area);
    closed.forEach((x, i) => {
      for (const e of x.ents) e.meta = { ...(e.meta || {}), loop: i, section: 1 };
    });
    for (const x of info) if (!x.closed) {
      for (const e of x.ents) {
        if (!e.meta) continue;
        const m = { ...e.meta };
        delete m.loop;
        e.meta = Object.keys(m).length ? m : undefined;
      }
    }
  }

  /** Сборка сущности по инструменту/варианту и накопленным точкам (без id). */
  function buildEntity(tool, pts, params, variant) {
    const P = params || st.params;
    const V = variant || ({ rect: 'rect2pt', circle: 'circleCR', arc: 'arc3pt',
      slot: 'slotC2C', polygon: 'polyInscribed', spline: 'splineFit' }[tool] || null);
    const line = (a, b) => ({ type: 'line', p1: addPointAt(a), p2: addPointAt(b) });
    const arc = (c, a, b, r, dir) => ({
      type: 'arc', c: addPointAt(c), p1: addPointAt(a), p2: addPointAt(b), r, dir: !!dir,
    });
    const polygon = vs => {
      if (!vs || vs.length < 3) return null;
      const ids = vs.map(v => addPointAt(v));
      return ids.map((id, i) => ({ type: 'line', p1: id, p2: ids[(i + 1) % ids.length] }));
    };
    const slot = s => {
      if (!s) return null;
      const out = s.lines.map(l => line(l.a, l.b));
      for (const a of s.arcs) out.push(arc(a.c, a.a, a.b, a.r, a.dir));
      return out;
    };

    if (tool === 'line' && pts.length === 2) return [line(pts[0], pts[1])];
    if (tool === 'polyline' && pts.length >= 2) {
      const ids = pts.map(p => addPointAt(p));
      return ids.slice(1).map((id, i) => ({ type: 'line', p1: ids[i], p2: id }));
    }
    if (tool === 'rect') {
      if (V === 'rect3pt' && pts.length === 3) {
        const g = FAM.rectThreePoint(pts[0], pts[1], pts[2]);
        return g ? polygon(g.pts) : null;
      }
      if (V === 'rectC' && pts.length === 2) {
        const c = pts[0], q = pts[1];
        return polygon([
          { x: 2 * c.x - q.x, y: 2 * c.y - q.y }, { x: q.x, y: 2 * c.y - q.y },
          { x: q.x, y: q.y }, { x: 2 * c.x - q.x, y: q.y },
        ]);
      }
      if (pts.length !== 2) return null;
      if (V === 'rectRounded') {
        const g = FAM.rectRounded(pts[0], pts[1], Math.max(0.1, Number(P.r) || 2));
        if (!g) return null;
        return [
          ...g.sides.map(s => line(s.a, s.b)),
          ...g.arcs.map(a => arc(a.c, a.a, a.b, a.r, a.dir)),
        ];
      }
      const p0 = pts[0], p1 = pts[1];
      const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x);
      const y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
      return polygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    }
    if (tool === 'circle') {
      if (V === 'circle2pt' && pts.length === 2) {
        const c = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const r = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) / 2;
        return r > 1e-6 ? [{ type: 'circle', c: addPointAt(c), r }] : null;
      }
      if (V === 'circle3pt' && pts.length === 3) {
        const g = arcThrough3(pts[0], pts[1], pts[2]);
        return g ? [{ type: 'circle', c: addPointAt(g.c), r: g.r }] : null;
      }
      if (pts.length !== 2) return null;
      const c = addPointAt(pts[0]);
      const r = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      return r > 1e-6 ? [{ type: 'circle', c, r }] : null;
    }
    if (tool === 'arc') {
      if (V === 'arcC' && pts.length === 3) {
        const c = pts[0], a = pts[1], b = pts[2];
        const r = Math.hypot(a.x - c.x, a.y - c.y);
        return r > 1e-6 ? [arc(c, a, b, r, true)] : null;
      }
      if (V === 'arc2pt' && pts.length === 2) {
        const a = pts[0], b = pts[1];
        const r = Math.max(0.05, Number(P.r) || Math.hypot(b.x - a.x, b.y - a.y));
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < 1e-9 || d > 2 * r) return null;
        const h = Math.sqrt(Math.max(0, r * r - (d / 2) * (d / 2)));
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const c = { x: mx - dy / d * h, y: my + dx / d * h };
        const dir = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0;
        return [arc(c, a, b, r, dir)];
      }
      if (pts.length !== 3) return null;
      const g = arcThrough3(pts[0], pts[1], pts[2]);
      return g ? [arc(g.c, pts[0], pts[2], g.r, g.dir)] : null;
    }
    if (tool === 'slot') {
      const w = Math.max(0.1, Number(P.w) || 10);
      if (V === 'slotArc3pt' && pts.length === 3) {
        const a = FAM.arcThrough3(pts[0], pts[1], pts[2]);
        return a ? slot(FAM.slotArc(a.centre, a.r, a.a1, a.a2, w, a.dir)) : null;
      }
      if (V === 'slotArcCenter' && pts.length === 2) {
        const c = pts[0], p = pts[1];
        const r = Math.hypot(p.x - c.x, p.y - c.y);
        if (!(r > w / 2)) return null;
        const a1 = Math.atan2(p.y - c.y, p.x - c.x);
        return slot(FAM.slotArc(c, r, a1, a1 + Math.PI / 2, w, true));
      }
      if (pts.length !== 2) return null;
      if (V === 'slotOverall') return slot(FAM.slotOverall(pts[0], pts[1], w));
      if (V === 'slotCenterPoint') return slot(FAM.slotCenterPoint(pts[0], pts[1], w));
      return slot(FAM.slotStadium(pts[0], pts[1], w));
    }
    if (tool === 'polygon') {
      const sides = Math.max(3, Math.round(Number(P.sides) || 6));
      if (V === 'polyEdge' && pts.length === 2) {
        return polygon(FAM.polygonPoints('edge', { p0: pts[0], p1: pts[1], sides }));
      }
      if (pts.length !== 2) return null;
      const c = pts[0];
      const r = Math.max(0.1, Number(P.r) || Math.hypot(pts[1].x - c.x, pts[1].y - c.y));
      return polygon(FAM.polygonPoints(V === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
        { center: c, radius: r, sides }));
    }
    if (tool === 'ellipse' && pts.length === 2) {
      const c = addPointAt(pts[0]);
      const rx = Math.abs(pts[1].x - pts[0].x), ry = Math.abs(pts[1].y - pts[0].y);
      return rx > 1e-6 && ry > 1e-6 ? [{ type: 'ellipse', c, rx, ry, rot: 0 }] : null;
    }
    if (tool === 'spline' && pts.length >= 2) {
      const ids = pts.map(p => addPointAt(p));
      return [{ type: 'spline', pts: ids, closed: false }];
    }
    return null;
  }

  function addEntity(e, meta) {
    if (!e) return;
    const list = Array.isArray(e) ? e : [e];
    const made = [];
    for (const x of list) {
      if (!x) continue;
      x.id = st.sk.entities.reduce((max, e) => Math.max(max, e.id || 0), 0) + 1;
      if (!x.meta) x.meta = meta ? { ...meta } : { loop: 0, section: 1 };
      st.sk.entities.push(x);
      made.push(x.id);
      if (x.type === 'arc') {
        // вершина дуги — для пересчёта по трём точкам (model.js → syncArcDerived)
        setArcApex(st.sk, x);
      }
    }
    if (made.length) st.sel = new Set(made);
    refreshLoopMeta();
    st.dirty = true;
    render();
    if (o.onChange) o.onChange();
  }

  /** Промежуточная геометрия инструмента — для «резиновой нити». */
  function previewGeom(tool, pts, cur) {
    if (!cur || !pts.length) return null;
    const p = [...pts, cur];
    if (tool === 'line' && p.length >= 2) return { t: 'line', p1: p[0], p2: p[1] };
    if (tool === 'rect' && p.length >= 2) {
      const x0 = Math.min(p[0].x, p[1].x), x1 = Math.max(p[0].x, p[1].x);
      const y0 = Math.min(p[0].y, p[1].y), y1 = Math.max(p[0].y, p[1].y);
      return { t: 'poly', pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }] };
    }
    if (tool === 'circle' && p.length >= 2) {
      const r = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      return r > 1e-6 ? { t: 'circle', c: p[0], r } : null;
    }
    if (tool === 'ellipse' && p.length >= 2) {
      const rx = Math.abs(p[1].x - p[0].x), ry = Math.abs(p[1].y - p[0].y);
      return (rx > 1e-6 && ry > 1e-6) ? { t: 'ellipse', c: p[0], rx, ry } : null;
    }
    if (tool === 'slot' && p.length >= 2) {
      const s = slotStadium(p[0], p[1], Math.max(0.1, Number(st.params.w) || 10));
      if (!s) return null;
      return { t: 'poly', pts: slotOutline(s) };
    }
    if (tool === 'polygon' && p.length >= 2) {
      const r = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      const sides = Math.max(3, Math.round(Number(st.params.sides) || 6));
      const vs = polygonPoints('inscribed', { center: p[0], radius: r, sides });
      return vs ? { t: 'poly', pts: [...vs, vs[0]] } : null;
    }
    if ((tool === 'polyline' || tool === 'spline' || tool === 'arc') && p.length >= 2) {
      return { t: 'poly', pts: p };
    }
    return null;
  }

  /** Контур слота (для предпросмотра): прямые + дуги. */
  function slotOutline(s) {
    const out = [];
    for (const l of s.lines) out.push(l.a, l.b);
    for (const a of s.arcs) {
      const r = a.r;
      const a0 = Math.atan2(a.a.y - a.c.y, a.a.x - a.c.x);
      const a1 = Math.atan2(a.b.y - a.c.y, a.b.x - a.c.x);
      let d = a1 - a0;
      if (a.dir) { while (d <= 0) d += Math.PI * 2; }
      else { while (d >= 0) d -= Math.PI * 2; }
      for (let i = 0; i <= 8; i++) {
        const ang = a0 + d * (i / 8);
        out.push({ x: a.c.x + r * Math.cos(ang), y: a.c.y + r * Math.sin(ang) });
      }
    }
    return out;
  }

  /** Завершить мутацию: решатель, живые размеры, история и перерисовка. */
  function finishMutation() {
    /* Снимок ДО мутации берём из pending, а не из уже изменённого ст.sk.
       Иначе при неудачном решении откат восстанавливал бы ошибочную геометрию. */
    const before = pending || snapshot();
    try {
      refreshLoopMeta();
      const solved = SOLVER.solve(st.sk);
      if (!solved.ok) {
        restoreSnapshot(before);
        if (o.onStatus) o.onStatus('Не удалось пересчитать сечение: ограничения конфликтуют');
        return false;
      }
      st.sk = solved.sketch;
      const valid = new Set(st.sk.entities.map(e => e.id));
      st.sel = new Set([...st.sel].filter(id => valid.has(id)));
      if (st.activeDim != null && !(st.sk.dims || []).some(d => d.id === st.activeDim)) st.activeDim = null;
      DIM.rebuildDims(st.sk, { follow: true });
      M.syncArcDeriveds(st.sk, null);
      st.dirty = true;
      commitAction();
      render();
      if (o.onChange) o.onChange();
      return true;
    } catch (err) {
      restoreSnapshot(before);
      if (o.onStatus) o.onStatus(err && err.message ? err.message : 'Не удалось пересчитать сечение');
      return false;
    }
  }

  /** Линейный/радиусный/угловой размер в локальной СК сечения. */
  function addDimAt(p) {
    const variant = st.dimVariant || 'dimlinear';
    if (variant === 'dimordinate' || variant === 'leader') {
      if (!st.dimPts.length) {
        beginAction();
        const id = pointIdAt(p);
        st.dimPts = [id];
        status(variant === 'dimordinate' ? 'Укажите положение ординатного размера' : 'Укажите положение текста выноски');
        return;
      }
      beginAction();
      const id = st.dimPts[0], point = pointOf(st.sk, id);
      st.dimPts = [];
      if (!point) { fail('Точка размера не найдена'); return; }
      const axis = variant === 'dimordinate' ? (st.params.axis === 'y' ? 'y' : 'x') : null;
      const value = axis ? Math.abs(point[axis]) : Math.hypot(p.x - point.x, p.y - point.y);
      const dim = {
        id: DIM.nextDimId(st.sk), type: variant === 'leader' ? 'leader' : 'ordinate',
        p1: id, axis, at: { x: p.x, y: p.y }, value,
        text: variant === 'leader' ? '' : String(+value.toFixed(2)),
      };
      st.sk.dims.push(dim);
      st.activeDim = dim.id;
      finishMutation();
      return;
    }
    if (variant === 'dimradius' || variant === 'dimdiameter') {
      if (st.dimEnt == null) {
        const screen = toScreen(p);
        const e = entityAt(screen.x, screen.y);
        if (!e || (e.type !== 'circle' && e.type !== 'arc')) {
          if (o.onStatus) o.onStatus('Укажите окружность или дугу');
          return;
        }
        st.dimEnt = e.id;
        beginAction();
        if (o.onStatus) o.onStatus('Укажите положение размера');
        return;
      }
      beginAction();
      const r = DIM.makeRadiusDim(st.sk, st.dimEnt, {
        kind: variant === 'dimdiameter' ? 'diameter' : 'radius', at: p,
      });
      st.dimEnt = null;
      if (r.ok) {
        st.activeDim = r.dim.id;
        finishMutation();
      } else if (o.onStatus) o.onStatus(r.error || 'Размер не построен');
      return;
    }
    if (variant === 'dimangle') {
      if (st.dimEnt == null) st.dimEnt = [];
      const screen = toScreen(p);
      const e = entityAt(screen.x, screen.y);
      if (!e || e.type !== 'line' || st.dimEnt.includes(e.id)) {
        if (o.onStatus) o.onStatus('Укажите два отрезка для угла');
        return;
      }
      st.dimEnt.push(e.id);
      if (st.dimEnt.length < 2) {
        beginAction();
        if (o.onStatus) o.onStatus('Укажите второй отрезок');
        return;
      }
      beginAction();
      const r = DIM.makeAngleDim(st.sk, st.dimEnt[0], st.dimEnt[1], { at: p });
      st.dimEnt = null;
      if (r.ok) {
        st.activeDim = r.dim.id;
        finishMutation();
      } else if (o.onStatus) o.onStatus(r.error || 'Угловой размер не построен');
      return;
    }
    /* Линейный размер: две вершины, затем положение размерной линии. */
    if (st.dimPts.length < 2) {
      beginAction();
      const id = pointIdAt(p);
      if (!st.dimPts.includes(id)) st.dimPts.push(id);
      if (o.onStatus) o.onStatus(st.dimPts.length === 1
        ? 'Укажите вторую вершину'
        : 'Укажите положение размерной линии');
      return;
    }
    beginAction();
    const axis = variant === 'dimaligned' ? 'aligned' : 'x';
    const r = DIM.makeLinearDim(st.sk, st.dimPts[0], st.dimPts[1], { axis, at: p });
    st.dimPts = [];
    if (r.ok) {
      st.activeDim = r.dim.id;
      finishMutation();
    } else if (o.onStatus) o.onStatus(r.error || 'Размер не построен');
  }

  /** Трансформации по схеме Rhino: объекты → база → вектор/коэффициент. */
  function addTransformAt(p) {
    const tool = st.tool;
    const tr = st.transform || (st.transform = { phase: 0, ids: [...st.sel] });
    if (tr.phase === 0) {
      if (!tr.ids.length) {
        if (o.onStatus) o.onStatus('Сначала выберите объекты');
        return;
      }
      tr.base = p;
      tr.phase = tool === 'rotate' || tool === 'scale' || tool === 'mirror' ? 1 : 2;
      if (o.onStatus) o.onStatus(tool === 'rotate' ? 'Укажите опорный вектор'
        : tool === 'scale' ? 'Укажите начальный вектор масштаба'
          : tool === 'mirror' ? 'Укажите вторую точку оси' : 'Укажите конечную точку');
      return;
    }
    if (tool === 'rotate' && tr.phase === 1) {
      tr.reference = p;
      tr.phase = 2;
      if (o.onStatus) o.onStatus('Укажите угол поворота');
      return;
    }
    if (tool === 'scale' && tr.phase === 1) {
      tr.reference = p;
      tr.phase = 2;
      if (o.onStatus) o.onStatus('Укажите новый вектор масштаба');
      return;
    }
    if (tool === 'mirror' && tr.phase === 1) {
      tr.reference = p;
      const before = JSON.stringify(st.sk);
      beginAction();
      try {
        MOD.mirrorInPlace(st.sk, tr.ids, { a: tr.base, b: tr.reference });
        tr.phase = 0;
        st.transform = null;
        if (!finishMutation()) restoreSnapshot(before);
      } catch (err) {
        restoreSnapshot(before);
        if (o.onStatus) o.onStatus(err.message);
      }
      return;
    }
    /* Финальная точка: move/copy — вектор, rotate — угол, scale — новый вектор. */
    beginAction();
    const before = JSON.stringify(st.sk);
    try {
      if (tool === 'move' || tool === 'copy') {
        const dx = p.x - tr.base.x, dy = p.y - tr.base.y;
        if (tool === 'move') MOD.transformInPlace(st.sk, tr.ids, MOD.translation(dx, dy));
        else {
          const copied = MOD.copyEntities(st.sk, tr.ids, dx, dy);
          if (copied.ids && copied.ids.length) st.sel = new Set(copied.ids);
        }
      } else if (tool === 'rotate') {
        const deg = MOD.rotationDeltaDeg(tr.base, tr.reference, p);
        MOD.transformInPlace(st.sk, tr.ids, MOD.rotation(tr.base, deg));
      } else if (tool === 'scale') {
        const d0 = Math.hypot(tr.reference.x - tr.base.x, tr.reference.y - tr.base.y);
        const d1 = Math.hypot(p.x - tr.base.x, p.y - tr.base.y);
        if (!(d0 > 1e-9) || !(d1 > 1e-9)) throw new Error('Вектор масштаба не задан');
        MOD.transformInPlace(st.sk, tr.ids, MOD.scaling(tr.base, d1 / d0));
      }
      tr.phase = 0;
      st.transform = null;
      if (!finishMutation()) restoreSnapshot(before);
    } catch (err) {
      restoreSnapshot(before);
      if (o.onStatus) o.onStatus(err.message || 'Преобразование не выполнено');
    }
  }

  /**
   * Точка в мм (для юнитов и для вызовов из кода).
   *
   * Новое построение не стирает загруженный профиль: в редакторе можно
   * выполнять join/boolean/offset и править несколько контуров. Выбранный
   * замкнутый контур или собранный контур холста используется при применении;
   * явная замена профиля делается кнопкой «Очистить».
   */
  function addAt(p, ev) {
    if (!p) return;
    if (st.tool === 'select') return;
    if (st.tool === 'dim') { addDimAt(p); return; }
    if (TRANSFORM_TOOLS.has(st.tool)) { addTransformAt(p); return; }
    if (ANALYSIS_TOOLS.has(st.tool)) { addAnalysisAt(p); return; }
    if (AUX_TOOLS.has(st.tool)) { addAuxAt(p); return; }
    if (['trim', 'extend', 'split2', 'loop', 'offset', 'offsetMultiple', 'fillet',
      'chamfer', 'connect', 'join', 'explode', 'convert', 'union', 'subtract',
      'intersect', 'pattern', 'align', 'distribute', 'setpt', 'rubber'].includes(st.tool)) {
      addEditAt(p, ev);
      return;
    }
    if (st.tool === 'point' || st.tool === 'text' || st.tool === 'hatch') {
      addAnnotationAt(p);
      return;
    }
    if (DRAW_TOOLS.has(st.tool)) { addDrawAt(p); return; }
    fail('Инструмент в редакторе сечения пока не поддерживается');
  }

  function addTangentAt(p) {
    const tool = st.tool, V = st.variant;
    const S = st.toolState || (st.toolState = {});
    if (tool === 'arc' && V === 'arcTan') {
      if (!S.line) {
        const e = entityAtModel(p), line = lineOfEntity(e);
        if (!line) { fail('Укажите прямую сторону'); return; }
        S.line = line;
        status('Укажите конец дуги');
        return;
      }
      const line = S.line;
      const g = FAM.arcTangentToLine(line, p);
      S.line = null;
      if (!g) { fail('Дуга не строится'); return; }
      mutate(sk => {
        const id = M.addArc(sk, M.addPoint(sk, g.c.x, g.c.y), M.addPoint(sk, g.a.x, g.a.y),
          M.addPoint(sk, g.b.x, g.b.y), g.r, g.dir, { loop: 0, section: 1 });
        const ent = id != null ? M.entityOf(sk, id) : null;
        if (ent) M.setArcApex(sk, ent, null);
        M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(line.lineId), M.E(id)] });
        return id != null;
      }, 'Дуга построена');
      return;
    }
    const need = V === 'circle3tan' ? 3 : 2;
    const lines = S.lines || (S.lines = []);
    const e = entityAtModel(p), line = lineOfEntity(e);
    if (!line) { fail('Укажите прямую сторону'); return; }
    if (!lines.some(x => x.lineId === line.lineId)) lines.push(line);
    if (lines.length < need) { status(`Укажите сторону ${lines.length + 1}`); return; }
    if (V === 'circle2tan') {
      const r = Number(S.r || st.params.r) || 10;
      const g = FAM.circleTangentTwo(lines, r, p);
      S.lines = null;
      if (!g) { fail('Нет окружности, касательной к обеим сторонам'); return; }
      mutate(sk => {
        const id = M.addCircle(sk, M.addPoint(sk, g.x, g.y), g.r, { loop: 0, section: 1 });
        for (const l of lines) M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(id)] });
        return id != null;
      }, `Окружность построена: R=${g.r}`);
    } else {
      const g = FAM.circleTangentThree(lines, p);
      S.lines = null;
      if (!g) { fail('Нет окружности, касательной к трём сторонам'); return; }
      mutate(sk => {
        const id = M.addCircle(sk, M.addPoint(sk, g.x, g.y), g.r, { loop: 0, section: 1 });
        for (const l of lines) M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l.lineId), M.E(id)] });
        return id != null;
      }, `Окружность построена: R=${g.r}`);
    }
  }

  function addDrawAt(p) {
    if ((st.tool === 'circle' && (st.variant === 'circle2tan' || st.variant === 'circle3tan'))
      || (st.tool === 'arc' && st.variant === 'arcTan')) {
      addTangentAt(p);
      return;
    }
    beginAction();
    /* Как на основном канвасе: новое построение не стирает существующие
       элементы. Для нового профиля есть явная кнопка «Очистить»; несколько
       контуров нужны для JOIN/boolean/offset. */
    st.tmp.push({ x: p.x, y: p.y });
    const need = stepsOf(st.tool);
    if (st.tmp.length >= need) {
      const built = buildEntity(st.tool, st.tmp, st.params, st.variant);
      st.tmp = [];
      preview = null;
      addEntity(built);
      commitAction();
      status(toolLabel(st.tool, 0));
    } else {
      status(toolLabel(st.tool, st.tmp.length));
      render();
    }
  }

  /** Одна атомарная правка с общей историей и пересчётом. */
  function mutate(fn, message) {
    beginAction();
    const before = pending || snapshot();
    try {
      const result = fn(st.sk);
      if (result && result.sketch) st.sk = result.sketch;
      if (result === false) { restoreSnapshot(before); return false; }
      refreshLoopMeta();
      if (!finishMutation()) return false;
      if (message) notify(message, 'ok');
      return true;
    } catch (err) {
      restoreSnapshot(before);
      fail(err && err.message ? err.message : 'Операция не выполнена');
      return false;
    }
  }

  function addAnnotationAt(p) {
    if (st.tool === 'point') {
      mutate(sk => M.addPointEntity(sk, p, { aux: true }), 'Точка создана');
      return;
    }
    if (st.tool === 'text') {
      const text = st.toolState.text || (typeof window !== 'undefined' && window.prompt
        ? window.prompt('Введите текст:', '') : 'Текст');
      if (!text || !String(text).trim()) { fail('Введите текст'); return; }
      mutate(sk => M.addText(sk, p, String(text).trim(), {}, { aux: true }), 'Текст добавлен');
      return;
    }
    if (st.tool === 'hatch') {
      let ids = [...st.sel];
      if (!ids.length) {
        const e = entityAtModel(p);
        if (e) { st.sel = new Set([e.id]); ids = [e.id]; }
      }
      if (!ids.length) {
        ids = st.sk.entities.filter(e => !(e.meta && e.meta.aux) && e.type !== 'point' && e.type !== 'text').map(e => e.id);
      }
      if (!ids.length) { fail('Выберите контур для штриховки'); return; }
      mutate(sk => M.addHatch(sk, ids, { pattern: 'solid' }, { aux: true }), 'Штриховка создана');
    }
  }

  function loopMetrics(loop) {
    const pts = loop && loop.pts && loop.pts.length ? loop.pts : [];
    let area = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const f = a.x * b.y - b.x * a.y;
      area += f; cx += (a.x + b.x) * f; cy += (a.y + b.y) * f;
    }
    area /= 2;
    if (Math.abs(area) < 1e-9) return { area: 0, centroid: null };
    return { area: Math.abs(area), centroid: { x: cx / (6 * area), y: cy / (6 * area) } };
  }

  function addAnalysisAt(p) {
    const tool = st.tool;
    if (tool === 'distance') {
      st.tmp.push({ x: p.x, y: p.y });
      if (st.tmp.length < 2) { status('Укажите вторую точку'); render(); return; }
      const [a, b] = st.tmp;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      st.tmp = [];
      notify(`Расстояние: ${d.toFixed(2)} мм (ΔX=${Math.abs(b.x - a.x).toFixed(2)}, ΔY=${Math.abs(b.y - a.y).toFixed(2)}, ∠=${ang.toFixed(1)}°)`, 'ok');
      render();
      return;
    }
    const e = entityAtModel(p) || selectedEntities()[0];
    if (!e) { fail('Укажите элемент'); return; }
    if (tool === 'length') {
      let len = 0;
      if (e.type === 'line') {
        const a = pointOf(st.sk, e.p1), b = pointOf(st.sk, e.p2);
        if (a && b) len = Math.hypot(b.x - a.x, b.y - a.y);
      } else if (e.type === 'circle') len = 2 * Math.PI * e.r;
      else if (e.type === 'arc') {
        const a = M.arcAngles(st.sk, e); len = Math.abs(a.a2 - a.a1) * a.r;
      } else if (e.type === 'spline') {
        const ps = (e.pts || []).map(id => pointOf(st.sk, id)).filter(Boolean);
        for (let i = 1; i < ps.length; i++) len += Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y);
      }
      notify(`Длина: ${len.toFixed(2)} мм`, 'ok');
      return;
    }
    if (tool === 'boundingbox') {
      const ents = st.sel.size ? selectedEntities() : [e];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const ent of ents) {
        const b = SEL.entityBounds(st.sk, ent);
        if (!b) continue;
        x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0);
        x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
      }
      if (!isFinite(x0)) { fail('Габарит: нет геометрии'); return; }
      notify(`Габарит: ${(x1 - x0).toFixed(2)} × ${(y1 - y0).toFixed(2)} мм (X: ${x0.toFixed(2)}…${x1.toFixed(2)}, Y: ${y0.toFixed(2)}…${y1.toFixed(2)})`, 'ok');
      return;
    }
    refreshLoopMeta();
    const loops = loopsOf(st.sk);
    const loop = loops.find(l => l.entities.some(x => x.id === e.id))
      || (st.sel.size ? loops.find(l => l.entities.some(x => st.sel.has(x.id))) : null);
    if (!loop) { fail('Укажите замкнутый контур'); return; }
    const m = loopMetrics(loop);
    if (tool === 'area') notify(`Площадь: ${m.area.toFixed(2)} мм²`, 'ok');
    else if (m.centroid) notify(`Центроид: X=${m.centroid.x.toFixed(2)}, Y=${m.centroid.y.toFixed(2)}`, 'ok');
    else fail('Центроид: контур вырожден');
  }

  function addAuxAt(p) {
    const tool = st.tool;
    if (tool === 'xline') {
      st.tmp.push({ x: p.x, y: p.y });
      if (st.tmp.length < 2) { status('Укажите вторую точку'); render(); return; }
      const [a, b] = st.tmp;
      st.tmp = [];
      mutate(sk => addXLine(sk, a, b.x - a.x, b.y - a.y, { aux: true }), 'Бесконечная прямая построена');
      return;
    }
    if (tool === 'auxParallel' || tool === 'auxNormal') {
      if (!st.toolState.entityId) {
        const e = entityAtModel(p);
        if (!e) { fail('Выберите элемент'); return; }
        st.toolState.entityId = e.id;
        status(tool === 'auxParallel' ? 'Укажите точку, через которую провести параллельную прямую' : 'Укажите точку перпендикуляра');
        return;
      }
      const e = M.entityOf(st.sk, st.toolState.entityId);
      if (!pending) pending = snapshot();
      const ids = tool === 'auxParallel'
        ? parallelLines(st.sk, e, p, st.toolState.dist == null ? null : st.toolState.dist)
        : normalLine(st.sk, e, p);
      st.toolState = {};
      if (!ids.length) { fail('Построение невозможно'); return; }
      mutate(() => true, tool === 'auxParallel' ? 'Параллельная прямая построена' : 'Перпендикуляр построен');
      return;
    }
    if (tool === 'bisector') {
      const e = entityAtModel(p);
      if (!e) { fail('Выберите элемент'); return; }
      const ids = st.toolState.ids || (st.toolState.ids = []);
      if (!ids.includes(e.id)) ids.push(e.id);
      if (ids.length < 2) { status('Укажите второй элемент'); return; }
      if (!pending) pending = snapshot();
      const made = bisectors(st.sk, M.entityOf(st.sk, ids[0]), M.entityOf(st.sk, ids[1]));
      st.toolState = {};
      if (!made.length) { fail('Биссектриса не построена'); return; }
      mutate(() => true, 'Биссектрисы построены');
    }
  }

  function loopAtEntity(e) {
    if (!e) return null;
    refreshLoopMeta();
    return loopsOf(st.sk).find(l => l.entities.some(x => x.id === e.id)) || null;
  }

  function addEditAt(p, ev) {
    const tool = st.tool;
    const S = st.toolState || (st.toolState = {});
    /* Часть операций мутирует скетч до вызова mutate(): снимок берём заранее. */
    if (!pending) pending = snapshot();
    const picked = () => entityAtModel(p);

    if (tool === 'loop') {
      const e = picked();
      const loop = loopAtEntity(e);
      if (!loop) { fail('Кликните по ребру замкнутого контура'); return; }
      st.sel = new Set(loop.entities.map(x => x.id));
      pending = null;
      status(`Контур выбран: рёбер ${loop.entities.length}`);
      render();
      return;
    }

    if (tool === 'join') {
      const e = picked();
      if (!e) { fail('Укажите элемент для соединения'); return; }
      const ids = S.ids || (S.ids = []);
      if (ev && ev.shiftKey && ids.includes(e.id)) ids.splice(ids.indexOf(e.id), 1);
      else if (!ids.includes(e.id)) ids.push(e.id);
      st.sel = new Set(ids);
      pending = null;
      status(`Элементов для соединения: ${ids.length} (Enter — завершить)`);
      render();
      return;
    }

    if (tool === 'explode') {
      const e = picked();
      const loop = loopAtEntity(e);
      if (!loop) { fail('Это не замкнутый контур'); return; }
      mutate(sk => {
        for (const x of loop.entities) {
          const m = { ...(x.meta || {}) };
          delete m.loop; delete m.section;
          x.meta = Object.keys(m).length ? m : undefined;
        }
        return true;
      }, `Контур разорван: ${loop.entities.length} элементов`);
      return;
    }

    if (tool === 'trim' || tool === 'extend') {
      const e = picked();
      if (!e) { fail('Укажите элемент'); return; }
      if (tool === 'trim') {
        if (!S.boundaryId) {
          const loop = loopAtEntity(e);
          S.boundaryId = e.id;
          S.boundaryIds = loop ? loop.entities.map(x => x.id) : [e.id];
          status('Граница задана — укажите часть, которая должна остаться');
          return;
        }
        if (e.id === S.boundaryId) { fail('Это граница — укажите обрезаемый объект'); return; }
        if (ev && ev.shiftKey) {
          const end = nearestEnd(e, p);
          const out = extendEntity(st.sk, e.id, end, S.boundaryId)
            || extendEntity(st.sk, e.id, end ? 0 : 1, S.boundaryId);
          if (!out) { fail('Продление невозможно'); return; }
          S.boundaryId = null; S.boundaryIds = null;
          mutate(sk => { st.sk = out; return true; }, 'Продлено до границы');
          return;
        }
        const out = trimByBoundary(st.sk, e.id, S.boundaryIds && S.boundaryIds.length ? S.boundaryIds : S.boundaryId, p);
        if (!out) { fail('Обрезка невозможна: объект не пересекает границу'); return; }
        S.boundaryId = null; S.boundaryIds = null;
        mutate(sk => { st.sk = out; return true; }, 'Обрезано по границе');
        return;
      }
      if (!S.entityId) {
        S.entityId = e.id;
        S.end = nearestEnd(e, p);
        status('Укажите границу, до которой продлить');
        return;
      }
      const first = M.entityOf(st.sk, S.entityId);
      const out = extendEntity(st.sk, first.id, S.end, e.id)
        || extendEntity(st.sk, first.id, S.end ? 0 : 1, e.id);
      S.entityId = null;
      if (!out) { fail('Продление невозможно: нет пересечения'); return; }
      mutate(sk => { st.sk = out; return true; }, 'Элемент продлён');
      return;
    }

    if (tool === 'split2') {
      if (!S.entityId) {
        const e = picked();
        if (!e || !['line', 'arc', 'circle'].includes(e.type)) { fail('Укажите отрезок, дугу или окружность'); return; }
        S.entityId = e.id; S.points = [];
        status('Укажите первую точку разбиения');
        return;
      }
      const e = M.entityOf(st.sk, S.entityId);
      if (!e) { S.entityId = null; fail('Элемент не найден'); return; }
      const q = pointOn(st.sk, e, p, false);
      if (!q) { fail('Точка разбиения не определена'); return; }
      S.points.push(q);
      if (S.points.length < 2) { status('Укажите вторую точку разбиения'); return; }
      const [a, b] = S.points;
      if (e.type === 'circle') {
        const arcs = splitCircleArcs(st.sk, e, a, b);
        const arc = arcs.sort((x, y) => {
          const d = q => Math.min(...q.pts.map(pt => Math.hypot(pt.x - p.x, pt.y - p.y)));
          return d(x) - d(y);
        })[0];
        const id = circleToArc(st.sk, e, arc);
        S.entityId = null; S.points = [];
        if (!id) { fail('Не удалось заменить окружность дугой'); return; }
        mutate(() => true, 'Окружность заменена дугой');
      } else {
        const result = splitBetween(st.sk, e, a, b);
        S.entityId = null; S.points = [];
        if (!result.ok) { fail(result.error || 'Разбиение не удалось'); return; }
        mutate(() => true, result.removed ? 'Элемент удалён' : 'Элемент разбит');
      }
      return;
    }

    if (tool === 'fillet' || tool === 'chamfer' || tool === 'connect') {
      const e = picked();
      if (!e) { fail('Укажите элемент'); return; }
      const ids = S.ids || (S.ids = []);
      if (!ids.includes(e.id)) ids.push(e.id);
      if (ids.length < 2) { status(tool === 'connect' ? 'Укажите второй элемент' : 'Укажите второй элемент для операции'); return; }
      const [a, b] = ids;
      if (tool === 'connect') {
        const res = applyConnect(st.sk, a, b);
        S.ids = [];
        if (!res.ok) { fail('Соединение: ' + res.error); return; }
        mutate(() => true, 'Элементы соединены');
      } else if (tool === 'chamfer') {
        const d = Number(S.d || st.params.d) || 5;
        const res = applyChamferBetween(st.sk, a, b, d);
        S.ids = [];
        if (!res.ok) { fail('Фаска: ' + res.error); return; }
        mutate(() => true, `Фаска построена: D=${d}`);
      } else {
        const r = Number(S.r || st.params.r) || 10;
        const res = sharedVertex(a, b)
          ? applyFillet(st.sk, a, b, r, { side: S.side || 'in' })
          : applyFilletBetween(st.sk, a, b, r, { side: S.side || 'in' });
        S.ids = [];
        if (!res.ok) { fail('Скругление: ' + res.error); return; }
        mutate(() => true, `Скругление построено: R=${r}`);
      }
      return;
    }

    if (tool === 'union' || tool === 'subtract' || tool === 'intersect') {
      const e = picked();
      const loop = loopAtEntity(e);
      if (!loop) { fail('Выберите замкнутый контур'); return; }
      const loops = loopsOf(st.sk);
      const idx = loops.findIndex(l => l.loop === loop.loop);
      if (S.firstLoop == null) { S.firstLoop = idx; status('Укажите второй контур'); return; }
      if (S.firstLoop === idx) { fail('Нужны два разных контура'); return; }
      const op = tool === 'union' ? 'union' : tool === 'subtract' ? 'difference' : 'intersection';
      const res = applyBoolean(st.sk, S.firstLoop, idx, op);
      S.firstLoop = null;
      if (!res.ok) { fail('Операция не удалась: ' + res.error); return; }
      mutate(() => true, 'Булева операция применена');
      return;
    }

    if (tool === 'offset' || tool === 'offsetMultiple') {
      const e = S.entityLoop == null ? picked() : null;
      const loop = S.entityLoop == null ? loopAtEntity(e) : null;
      if (S.entityLoop == null && !loop) { fail('Выберите контур'); return; }
      const loops = loopsOf(st.sk);
      const idx = loop ? loops.findIndex(l => l.loop === loop.loop) : S.entityLoop;
      if (S.entityLoop == null) {
        S.entityLoop = idx;
        status(tool === 'offset' ? 'Укажите сторону смещения' : 'Укажите точку для построения эквидистант');
        return;
      }
      const L = loopsOf(st.sk)[S.entityLoop];
      if (!L) { S.entityLoop = null; fail('Контур не найден'); return; }
      const dist = Math.abs(Number(S.dist || st.params.dl || st.params.d || 10)) || 10;
      const d = pointInPrims(L.prims, p) ? dist : -dist;
      if (tool === 'offset') {
        const res = applyOffset(st.sk, S.entityLoop, d, false, { mode: S.mode || 'free', corners: S.corners || 'round' });
        S.entityLoop = null;
        if (!res.ok) { fail('Смещение: ' + res.error); return; }
        mutate(() => true, `Смещение построено: ${Math.abs(d).toFixed(2)} мм`);
      } else {
        const n = Math.max(1, Math.round(Number(S.n || st.params.n) || 2));
        for (let i = 1; i <= n; i++) {
          const res = applyOffset(st.sk, S.entityLoop, d * i, true, { mode: S.mode || 'free', corners: S.corners || 'round' });
          if (!res.ok) { fail('Эквидистанта: ' + res.error); S.entityLoop = null; return; }
        }
        S.entityLoop = null;
        mutate(() => true, `Эквидистанта построена: слоёв ${n}`);
      }
      return;
    }

    if (tool === 'pattern') {
      const ids = [...st.sel];
      if (ids.length < 1) { fail('Сначала выберите объекты'); return; }
      if (!S.base) { S.base = p; status('Укажите вторую точку направления массива'); return; }
      const dir = { x: p.x - S.base.x, y: p.y - S.base.y };
      const len = Math.hypot(dir.x, dir.y);
      if (len < 1e-9) { fail('Направление массива не задано'); return; }
      const count = Math.max(1, Math.round(Number(S.n || st.params.n) || 3));
      const spacing = Number(S.d || st.params.d) || len;
      const res = st.variant === 'patternCirc'
        ? MOD.patternCircular(st.sk, ids, { count, angle: Number(S.fi || st.params.fi) || 360, center: S.base, associative: true })
        : MOD.patternRect(st.sk, ids, {
          count, count2: Math.max(1, Math.round(Number(S.n2 || st.params.n2) || 1)),
          spacing, spacing2: Number(S.d2 || st.params.d2) || spacing,
          dir: { x: dir.x / len, y: dir.y / len }, associative: true,
        });
      S.base = null;
      if (!res.ok) { fail('Массив: ' + res.error); return; }
      mutate(() => true, `Массив построен: копий ${res.count}`);
      return;
    }

    if (tool === 'align' || tool === 'distribute' || tool === 'setpt') {
      const ids = [...st.sel];
      if (!ids.length) { fail('Сначала выберите объекты'); return; }
      const axis = S.axis || st.params.axis || 'x';
      const res = tool === 'align'
        ? MOD.alignEntities(st.sk, ids, axis, S.mode || st.params.mode || 'min')
        : tool === 'distribute' ? MOD.distributeEntities(st.sk, ids, axis)
          : MOD.setPointAxis(st.sk, ids, axis, Number(S.value || st.params.value) || 0);
      if (!res.ok) { fail((tool === 'align' ? 'Выравнивание' : tool === 'distribute' ? 'Распределение' : 'Задать координату') + ': ' + res.error); return; }
      mutate(() => true, 'Геометрия пересчитана');
      return;
    }

    if (tool === 'convert') {
      const ids = st.sel.size ? [...st.sel] : (picked() ? [picked().id] : []);
      if (!ids.length) { fail('Выберите эллипс или сплайн'); return; }
      mutate(sk => {
        for (const id of ids) {
          const e = M.entityOf(sk, id);
          if (!e || (e.type !== 'ellipse' && e.type !== 'spline')) continue;
          const poly = e.type === 'ellipse'
            ? ellipsePoints(pointOf(sk, e.c), e.rx, e.ry, e.rot || 0, 64)
            : (e.pts || []).map(pid => pointOf(sk, pid)).filter(Boolean);
          const prims = fitArcs(poly, e.type === 'ellipse' || !!e.closed, e.type === 'ellipse' ? 0.05 : 0.1);
          for (const pr of prims) {
            if (pr.type === 'line') M.addLine(sk, M.addPoint(sk, pr.a.x, pr.a.y), M.addPoint(sk, pr.b.x, pr.b.y), e.meta);
            else {
              const p1 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a1), pr.c.y + pr.r * Math.sin(pr.a1));
              const p2 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a2), pr.c.y + pr.r * Math.sin(pr.a2));
              const aid = M.addArc(sk, M.addPoint(sk, pr.c.x, pr.c.y), p1, p2, pr.r, pr.dir, e.meta);
              const ae = aid != null ? M.entityOf(sk, aid) : null;
              if (ae) M.setArcApex(sk, ae, null);
            }
          }
          M.removeEntity(sk, id);
        }
        return true;
      }, 'Кривые преобразованы в примитивы');
      return;
    }

    if (tool === 'rubber') {
      if (S.phase == null) { S.phase = 0; S.corner = p; S.phase = 1; status('Укажите второй угол окна'); return; }
      if (S.phase === 1) {
        S.box = { x0: Math.min(S.corner.x, p.x), y0: Math.min(S.corner.y, p.y), x1: Math.max(S.corner.x, p.x), y1: Math.max(S.corner.y, p.y) };
        S.phase = 2; status('Укажите базовую точку смещения'); return;
      }
      if (S.phase === 2) { S.base = p; S.phase = 3; status('Укажите конечную точку смещения'); return; }
      const vec = { x: p.x - S.base.x, y: p.y - S.base.y };
      mutate(sk => {
        const res = rubberLinear(sk, S.box, vec, sk.entities.filter(e => e.meta && e.meta.loop != null));
        return res.ok && res.changed ? true : false;
      }, 'Резиновая нить применена');
      S.phase = 0;
    }
  }

  function stepsOf(tool) {
    const V = st.variant;
    if (tool === 'polyline' || tool === 'spline') return Infinity;
    if (tool === 'point' || tool === 'text') return 1;
    if (tool === 'arc') return V === 'arc2pt' ? 2 : 3;
    if (tool === 'circle') return V === 'circle3pt' ? 3 : 2;
    if (tool === 'rect') return V === 'rect3pt' ? 3 : 2;
    if (tool === 'slot') return V === 'slotArc3pt' ? 3 : 2;
    return 2;
  }

  /** Завершить ломаную/сплайн по Enter или double-click. */
  function finish() {
    if (st.tool === 'join') {
      const ids = (st.toolState && st.toolState.ids) || [...st.sel];
      if (ids.length < 2) return false;
      beginAction();
      const res = joinEntities(st.sk, ids);
      if (!res.ok) { fail('Соединение: ' + res.error); return false; }
      st.toolState = {};
      st.sel.clear();
      return mutate(() => true, `Соединено в контур: ${res.edges} рёбер`);
    }
    if ((st.tool !== 'polyline' && st.tool !== 'spline') || st.tmp.length < 2) return false;
    beginAction();
    const built = buildEntity(st.tool, st.tmp, st.params, st.variant);
    st.tmp = [];
    preview = null;
    addEntity(built);
    commitAction();
    status(toolLabel(st.tool, 0));
    return true;
  }

  /** Отменить текущий шаг: если первая точка уже очистила старый контур,
   *  возвращаем снимок до начала действия. */
  function cancel() {
    if (pending) {
      const raw = pending;
      pending = null;
      restoreSnapshot(raw);
      st.toolState = {};
      st.transform = null;
      return true;
    }
    if (st.tmp.length || preview || st.toolState && Object.keys(st.toolState).length) {
      st.tmp = [];
      st.toolState = {};
      st.transform = null;
      preview = null;
      st.previewShape = null;
      st.previewPolys = null;
      render();
      return true;
    }
    return false;
  }

  /** Delete в цели «Сечение» удаляет выбранные элементы и размеры этого холста. */
  function deleteSelection() {
    if (st.activeDim != null) {
      const d = (st.sk.dims || []).find(x => x.id === st.activeDim);
      if (!d) { st.activeDim = null; return false; }
      beginAction();
      st.sk.dims = st.sk.dims.filter(x => x.id !== d.id);
      if (d.constraint && d.constraint.id != null) M.removeConstraint(st.sk, d.constraint.id);
      st.activeDim = null;
      st.dirty = true;
      commitAction();
      render();
      if (o.onChange) o.onChange();
      return true;
    }
    if (!st.sel.size) return false;
    beginAction();
    const ids = new Set(st.sel);
    const pointIds = new Set();
    for (const e of st.sk.entities) {
      if (!ids.has(e.id)) continue;
      for (const pid of pointIdsOf(e)) pointIds.add(pid);
    }
    st.sk.entities = st.sk.entities.filter(e => !ids.has(e.id));
    const used = new Set();
    for (const e of st.sk.entities) for (const pid of pointIdsOf(e)) used.add(pid);
    st.sk.points = st.sk.points.filter(p => used.has(p.id) || !pointIds.has(p.id));
    const refs = new Set([...[...ids].map(id => 'e' + id), ...[...pointIds].map(id => 'p' + id)]);
    M.removeConstraints(st.sk, c => (c.refs || []).some(r => refs.has(r)));
    st.sk.dims = (st.sk.dims || []).filter(d => {
      const kind = DIM.dimKind(d);
      if (kind === 'linear' || kind === 'aligned') return !pointIds.has(d.p1) && !pointIds.has(d.p2);
      if (kind === 'radius' || kind === 'diameter') return !ids.has(d.ent);
      if (kind === 'angle') return !ids.has(d.e1) && !ids.has(d.e2);
      if (kind === 'ordinate' || kind === 'leader') return !pointIds.has(d.p1);
      return true;
    });
    st.sel.clear();
    st.activeDim = null;
    st.dirty = true;
    commitAction();
    render();
    if (o.onChange) o.onChange();
    return true;
  }

  /** Клавиши принадлежат цели «Сечение», а не истории детали. */
  function key(ev) {
    if (!ev) return false;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      const hk = String(ev.key || '').toLowerCase();
      const code = String(ev.code || '');
      const is = (letter, physical) => hk === letter || code === physical;
      if (is('z', 'KeyZ')) {
        if (ev.shiftKey) redo(); else undo();
        return true;
      }
      if (is('y', 'KeyY')) { redo(); return true; }
      if (is('a', 'KeyA') && !ev.shiftKey) { selectAll(); return true; }
      return false;
    }
    if (ev.key === 'Enter' || ev.key === ' ' || ev.code === 'Space') {
      finish();
      return true;
    }
    if (ev.key === 'Escape') {
      if (cancel()) return true;
      if (st.tool !== 'select') { setTool('select'); return true; }
      if (st.sel.size) { st.sel.clear(); st.activeDim = null; render(); return true; }
      return false;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') return deleteSelection();
    return false;
  }

  /* ---------- выбор и перетаскивание ---------- */
  function pickPoint(px, py) {
    let best = null, bd = PICK_PX;
    const used = new Set();
    for (const e of st.sk.entities) for (const id of pointIdsOf(e)) used.add(id);
    for (const d of st.sk.dims || []) { if (d.p1 != null) used.add(d.p1); if (d.p2 != null) used.add(d.p2); }
    for (const p of st.sk.points) {
      if (st.sk.entities.length && !used.has(p.id)) continue;
      const s = toScreen(p);
      const d = Math.hypot(s.x - px, s.y - py);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0;
    return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
  }

  function entityAt(px, py) {
    let best = null, bd = PICK_PX;
    for (const e of st.sk.entities) {
      const g = geomOfEntity(e);
      if (e.type === 'point' || e.type === 'text') {
        const c = toScreen({ x: e.x, y: e.y });
        const d = Math.hypot(c.x - px, c.y - py);
        if (d < bd + (e.type === 'text' ? 10 : 0)) { bd = d; best = e; }
        continue;
      }
      if (e.type === 'hatch') {
        for (const id of e.entityIds || []) {
          const source = M.entityOf(st.sk, id);
          const sg = source ? geomOfEntity(source) : null;
          if (!sg) continue;
          const sp = sg.t === 'line' ? [sg.p1, sg.p2] : sg.t === 'poly' ? sg.pts : [];
          const screen = sp.map(toScreen);
          for (let i = 1; i < screen.length; i++) {
            const d = distanceToSegment(px, py, screen[i - 1], screen[i]);
            if (d < bd) { bd = d; best = e; }
          }
        }
        continue;
      }
      if (!g) continue;
      let pts = [];
      if (g.t === 'line' || g.t === 'poly') pts = g.t === 'line' ? [g.p1, g.p2] : g.pts;
      else if (g.t === 'arc') pts = arcPts(g, 32);
      else if (g.t === 'circle') pts = ellipsePoints(g.c, g.r, g.r, 0, 64);
      else if (g.t === 'ellipse') pts = ellipsePoints(g.c, g.rx, g.ry, 0, 64);
      pts = pts.map(toScreen);
      for (let i = 0; i + 1 < pts.length; i++) {
        const d = distanceToSegment(px, py, pts[i], pts[i + 1]);
        if (d < bd) { bd = d; best = e; }
      }
      // Закрытые sampling не содержат последнего сегмента: закрываем контур.
      if ((g.t === 'circle' || g.t === 'ellipse') && pts.length > 1) {
        const d = distanceToSegment(px, py, pts[pts.length - 1], pts[0]);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  /* ---------- события канваса ---------- */
  function localPoint(ev) {
    const r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  cv.addEventListener('pointerdown', ev => {
    const lp = localPoint(ev);
    if (o.onFocus) o.onFocus();
    if (!st.enabled) return;
    /* Панорама: средняя/правая кнопка или Alt+ЛКМ, как на основном канвасе. */
    if (ev.button === 1 || ev.button === 2 || (ev.button === 0 && ev.altKey)) {
      drag = { pan: true, x: lp.x, y: lp.y };
      view.auto = false;
      ev.preventDefault();
      try { cv.setPointerCapture(ev.pointerId); } catch { /* pointer capture optional */ }
      return;
    }
    if (ev.button !== 0) return;
    ev.preventDefault();
    const raw = toModel(lp.x, lp.y);
    st.snap = snapPoint(raw);

    if (st.tool === 'select') {
      /* Размер имеет приоритет над вершинами: его можно выбрать и перетащить. */
      const dimGrip = DIM.pickDimGrip(st.sk, lp, toScreen, PICK_PX);
      if (dimGrip) {
        st.activeDim = dimGrip.dimId;
        const target = DIM.dimGripTarget(st.sk, dimGrip);
        if (target && target.mode === 'dimline') {
          const d = (st.sk.dims || []).find(x => x.id === dimGrip.dimId);
          beginAction();
          drag = { dimLine: true, dimId: dimGrip.dimId, start: raw, moved: false,
            origAt: d && d.at ? { ...d.at } : null };
        } else if (target && target.mode === 'point') {
          const p = pointOf(st.sk, target.points[0]);
          if (p) {
            beginAction();
            drag = { point: p, moved: false };
          }
        }
        render();
        try { cv.setPointerCapture(ev.pointerId); } catch { /* optional */ }
        return;
      }
      const p = pickPoint(lp.x, lp.y);
      if (p) {
        beginAction();
        drag = { point: p, moved: false };
        st.sel.clear();
        st.activeDim = null;
        for (const e of st.sk.entities) if (pointIdsOf(e).includes(p.id)) st.sel.add(e.id);
        render();
        try { cv.setPointerCapture(ev.pointerId); } catch { /* optional */ }
        return;
      }
      const e = entityAt(lp.x, lp.y);
      if (e) {
        if (ev.shiftKey) {
          if (st.sel.has(e.id)) st.sel.delete(e.id); else st.sel.add(e.id);
        } else if (ev.ctrlKey) {
          st.sel.delete(e.id);
        } else if (!st.sel.has(e.id)) {
          st.sel.clear(); st.sel.add(e.id);
        }
        st.activeDim = null;
        const ids = selectedPointIds();
        const orig = {};
        for (const id of ids) {
          const q = pointOf(st.sk, id);
          if (q) orig[id] = { x: q.x, y: q.y };
        }
        const entityOrig = {};
        for (const ent of selectedEntities()) {
          if (ent.type === 'point' || ent.type === 'text') entityOrig[ent.id] = { x: ent.x, y: ent.y };
        }
        beginAction();
        drag = { entity: true, ids, orig, entityOrig, start: raw, moved: false };
        render();
        try { cv.setPointerCapture(ev.pointerId); } catch { /* optional */ }
        return;
      }
      /* Пустое место — рамка выделения, как на основном канвасе. */
      drag = { box: true, start: lp, current: lp, shift: ev.shiftKey, ctrl: ev.ctrlKey };
      if (!ev.shiftKey && !ev.ctrlKey) { st.sel.clear(); st.activeDim = null; }
      render();
      try { cv.setPointerCapture(ev.pointerId); } catch { /* optional */ }
      return;
    }

    /* Трансформ сначала принимает объекты, затем точки по схеме Rhino. */
    if (TRANSFORM_TOOLS.has(st.tool)) {
      const e = entityAt(lp.x, lp.y);
      if (e && (!st.transform || st.transform.phase === 0)) {
        if (!st.sel.has(e.id)) { st.sel.clear(); st.sel.add(e.id); }
        st.transform = { phase: 0, ids: [...st.sel] };
        if (o.onStatus) o.onStatus('Укажите базовую точку');
        render();
        return;
      }
    }
    addAt(snapPoint(raw), ev);
    try { cv.setPointerCapture(ev.pointerId); } catch { /* optional */ }
  });

  cv.addEventListener('pointermove', ev => {
    const lp = localPoint(ev);
    if (drag && drag.pan) {
      view.ox += lp.x - drag.x;
      view.oy += lp.y - drag.y;
      drag.x = lp.x; drag.y = lp.y;
      render();
      return;
    }
    if (drag && drag.box) {
      drag.current = lp;
      render();
      return;
    }
    if (drag && drag.dimLine) {
      const d = (st.sk.dims || []).find(x => x.id === drag.dimId);
      if (d) {
        d.at = snapPoint(toModel(lp.x, lp.y));
        drag.moved = true;
        render();
        if (o.onChange) o.onChange();
      }
      return;
    }
    if (drag && drag.point) {
      const m = snapPoint(toModel(lp.x, lp.y));
      drag.moved = true;
      const before = {};
      for (const q of st.sk.points) before[q.id] = { x: q.x, y: q.y };
      setPoint(st.sk, drag.point.id, m.x, m.y);
      M.syncArcDeriveds(st.sk, before);
      st.dirty = true;
      render();
      if (o.onChange) o.onChange();
      return;
    }
    if (drag && drag.entity) {
      const m = snapPoint(toModel(lp.x, lp.y));
      const dx = m.x - drag.start.x, dy = m.y - drag.start.y;
      drag.moved = true;
      const before = {};
      for (const q of st.sk.points) before[q.id] = { x: q.x, y: q.y };
      for (const id of drag.ids) {
        const q = drag.orig[id];
        if (q) setPoint(st.sk, id, q.x + dx, q.y + dy);
      }
      for (const [id, q] of Object.entries(drag.entityOrig || {})) {
        const ent = M.entityOf(st.sk, Number(id));
        if (ent) { ent.x = q.x + dx; ent.y = q.y + dy; }
      }
      M.syncArcDeriveds(st.sk, before);
      st.dirty = true;
      render();
      if (o.onChange) o.onChange();
      return;
    }
    st.snap = snapPoint(toModel(lp.x, lp.y));
    if (st.tool !== 'select' && st.tmp.length) {
      const g = previewGeom(st.tool, st.tmp, toModel(lp.x, lp.y));
      if (g) { preview = g; render(); }
      else render();
    } else {
      render();
    }
  });

  const stop = ev => {
    if (!drag) return;
    if (drag.box) {
      const a = toModel(drag.start.x, drag.start.y);
      const b = toModel((drag.current || drag.start).x, (drag.current || drag.start).y);
      const box = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
      const mode = b.x >= a.x && b.y >= a.y ? 'window' : 'crossing';
      const ids = SEL.selectInBox(st.sk, box, mode);
      if (drag.ctrl) for (const id of ids) st.sel.delete(id);
      else if (drag.shift) for (const id of ids) st.sel.add(id);
      else st.sel = new Set(ids);
      const dimIds = DIM.dimsInBox(st.sk, box, mode);
      if (dimIds.length) st.activeDim = dimIds[0];
      else if (!drag.shift && !drag.ctrl) st.activeDim = null;
      drag = null;
      st.snap = null;
      render();
      try { cv.releasePointerCapture(ev.pointerId); } catch { /* optional */ }
      return;
    }
    if ((drag.point || drag.entity || drag.dimLine) && drag.moved) finishMutation();
    else if (drag.point || drag.entity || drag.dimLine) {
      /* Клик без перетаскивания не является мутацией. Снимаем pending,
         иначе следующий инструмент унаследует снимок этого клика. */
      pending = null;
    }
    drag = null;
    st.snap = null;
    try { cv.releasePointerCapture(ev.pointerId); } catch { /* optional */ }
    render();
  };
  cv.addEventListener('pointerup', stop);
  cv.addEventListener('pointercancel', ev => {
    if (pending) { const raw = pending; pending = null; restoreSnapshot(raw); }
    drag = null;
    st.snap = null;
    render();
  });
  cv.addEventListener('contextmenu', ev => ev.preventDefault());
  cv.addEventListener('wheel', ev => {
    if (!st.enabled) return;
    ev.preventDefault();
    const lp = localPoint(ev);
    const before = toModel(lp.x, lp.y);
    const factor = ev.deltaY > 0 ? 1 / 1.12 : 1.12;
    view.auto = false;
    view.scale = Math.max(0.01, Math.min(1000, view.scale * factor));
    // Точка под курсором остаётся на месте.
    view.ox = lp.x - before.x * view.scale;
    view.oy = lp.y - before.y * view.scale;
    render();
  }, { passive: false });

  cv.addEventListener('dblclick', ev => {
    finish();
  });

  /* ---------- публичный интерфейс ---------- */
  function setContext(ctxIn) {
    const c = ctxIn || {};
    st.front = c.front || st.front;
    st.thk = Math.abs(Number(c.thk) || st.thk || 16);
    st.idx = c.idx == null ? null : c.idx;
    st.own = c.own !== false;
    st.offsetX = 0;
    st.dirty = false;
    st.tool = 'select';
    reset();
    view.auto = true;
    history.past.length = 0;
    history.future.length = 0;
    pending = null;
    /* готовое сечение операции — в редактор (в каноне: грань при Y=0).
       Точки сечения — объекты {x,y}, а модель скетча ждёт id точек: переводим
       через кэш по координате (общие вершины остаются общими — иначе цепь
       разорвётся). */
    const src = c.prof;
    if (src && src.elems && src.elems.length) {
      const canon = mirrorForFace(src, c.front === 'top' || c.front === 1 ? 1 : 0, st.thk);
      if (canon && canon.elems.length) {
        const ids = new Map();
        const pid = (q) => {
          if (!q) return null;
          const key = q.x + ';' + q.y;
          if (ids.has(key)) return ids.get(key);
          const id = addPoint(st.sk, q.x, q.y);
          ids.set(key, id);
          return id;
        };
        let n = 0;
        const profileMeta = () => ({ loop: 0, section: 1 });
        for (const e of canon.elems) {
          n++;
          if (e.t === 'line') {
            st.sk.entities.push({ id: n, type: 'line', p1: pid(e.p1), p2: pid(e.p2), meta: profileMeta() });
          } else if (e.t === 'arc') {
            const ent = {
              id: n, type: 'arc', c: pid(e.c), p1: pid(e.p1), p2: pid(e.p2),
              r: e.r, dir: e.dir, meta: profileMeta()
            };
            st.sk.entities.push(ent);
            setArcApex(st.sk, ent);
          } else if (e.t === 'circle') {
            st.sk.entities.push({ id: n, type: 'circle', c: pid(e.c), r: e.r, meta: profileMeta() });
          }
        }
      }
    }
    refreshLoopMeta();
    render();
  }

  function setTool(t, variant) {
    pending = null;
    st.tool = SECTION_TOOLS.includes(t) ? t : 'select';
    st.variant = variant || null;
    if (st.tool === 'dim') st.dimVariant = variant || st.dimVariant || 'dimlinear';
    st.tmp = [];
    st.dimPts = [];
    st.dimEnt = null;
    st.transform = null;
    st.toolState = {};
    st.snap = null;
    st.previewShape = null;
    st.previewPolys = null;
    preview = null;
    render();
    if (o.onStatus) o.onStatus(toolLabel(st.tool, 0));
  }

  function contour() {
    const ents = st.sk.entities;
    if (!ents.length) return null;
    // Ручные клики дают погрешность несколько пикселей; не теряем из-за неё
    // сегменты замкнутого профиля. Глобальный допуск корпуса не меняем.
    const joinTol = Math.max(0.002, Math.min(0.25, 3 / Math.max(view.scale, 1e-6)));
    const selected = ents.filter(e => st.sel.has(e.id));
    let prof = selected.length ? contourFromSketch(st.sk, selected, joinTol) : null;
    if (!prof || !prof.closed) prof = contourFromSketch(st.sk, ents, joinTol);
    if (!prof) return null;
    return offsetContourX(prof, st.offsetX);
  }

  function apply() {
    const prof = contour();
    if (!prof) return false;
    if (!prof.closed) {
      if (o.onStatus) o.onStatus('Сечение должно быть одним замкнутым контуром');
      return false;
    }
    if (o.onApply) return !!o.onApply(prof);
    return false;
  }

  function setSelection(ids) {
    const valid = new Set((st.sk.entities || []).map(e => e.id));
    st.sel = new Set((ids || []).filter(id => valid.has(id)));
    st.activeDim = null;
    render();
    return st.sel.size;
  }

  function selectAll() {
    st.sel = new Set(st.sk.entities.map(e => e.id));
    st.activeDim = null;
    render();
    return st.sel.size;
  }

  /** Ограничения по выделению — тот же контракт, что у основного редактора. */
  function applyConstraint(type, n) {
    const ents = selectedEntities();
    const pts = selectedPointIds();
    const before = JSON.stringify(st.sk);
    beginAction();
    const added = [];
    if (type === 'fixPoint' || type === 'coincident') {
      const refs = pts.slice(0, n || (type === 'fixPoint' ? 1 : 2)).map(M.P);
      if (refs.length < (n || (type === 'fixPoint' ? 1 : 2))) {
        if (o.onStatus) o.onStatus('Выберите нужное количество точек');
        restoreSnapshot(before);
        return 0;
      }
      const c = { type, refs };
      if (type === 'fixPoint') {
        const q = pointOf(st.sk, pts[0]);
        c.at = q ? { x: q.x, y: q.y } : { x: 0, y: 0 };
      }
      added.push(M.addConstraint(st.sk, c));
    } else if (type === 'horizontal' || type === 'vertical') {
      const lines = ents.filter(e => e.type === 'line');
      if (!lines.length) {
        if (o.onStatus) o.onStatus('Выберите отрезок');
        restoreSnapshot(before);
        return 0;
      }
      for (const line of lines) added.push(M.addConstraint(st.sk, { type, refs: [M.E(line.id)] }));
    } else if (type === 'tangent') {
      const lines = ents.filter(e => e.type === 'line');
      const circles = ents.filter(e => e.type === 'circle' || e.type === 'arc');
      if (lines.length && circles.length) {
        for (const line of lines) for (const circle of circles) {
          added.push(M.addConstraint(st.sk, { type: 'tangentLineCircle', refs: [M.E(line.id), M.E(circle.id)] }));
        }
      } else if (circles.length >= 2) {
        for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) {
          added.push(M.addConstraint(st.sk, { type: 'tangentCircleCircle', refs: [M.E(circles[i].id), M.E(circles[j].id)] }));
        }
      } else {
        if (o.onStatus) o.onStatus('Выберите прямую и окружность или две окружности');
        restoreSnapshot(before);
        return 0;
      }
    } else if (type === 'equalRadius') {
      const circles = ents.filter(e => e.type === 'circle' || e.type === 'arc');
      if (circles.length < 2) {
        if (o.onStatus) o.onStatus('Выберите две окружности');
        restoreSnapshot(before);
        return 0;
      }
      for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) {
        added.push(M.addConstraint(st.sk, { type, refs: [M.E(circles[i].id), M.E(circles[j].id)] }));
      }
    } else {
      const lines = ents.filter(e => e.type === 'line');
      if (lines.length < 2) {
        if (o.onStatus) o.onStatus('Выберите две прямые');
        restoreSnapshot(before);
        return 0;
      }
      for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
        added.push(M.addConstraint(st.sk, { type, refs: [M.E(lines[i].id), M.E(lines[j].id)] }));
      }
    }
    if (!finishMutation()) restoreSnapshot(before);
    return added.length;
  }

  function removeConstraintsOnSelection() {
    const refs = new Set([
      ...selectedEntities().map(e => M.E(e.id)),
      ...selectedPointIds().map(id => M.P(id)),
    ]);
    if (!refs.size) return 0;
    const before = JSON.stringify(st.sk);
    beginAction();
    const count = M.removeConstraints(st.sk, c => (c.refs || []).some(r => refs.has(r)));
    if (count) finishMutation(); else restoreSnapshot(before);
    return count;
  }

  function setParam(key, value) {
    if (!key) return false;
    const numeric = ['r', 'w', 'h', 'd', 'dl', 'n', 'n2', 'd2', 'fi', 'value', 'sides', 'L'];
    st.params[key] = numeric.includes(key) ? Number(value) : value;
    if (st.toolState && typeof st.toolState === 'object') st.toolState[key] = st.params[key];
    if (key === 'text') st.toolState.text = value;
    render();
    return true;
  }

  function setDimValue(id, value) {
    const before = JSON.stringify(st.sk);
    beginAction();
    const annotation = (st.sk.dims || []).find(d => d.id === id && (d.type === 'ordinate' || d.type === 'leader'));
    if (annotation) {
      const n = Number(value);
      if (!isFinite(n)) { restoreSnapshot(before); return false; }
      annotation.value = n;
      if (annotation.type === 'ordinate') annotation.text = String(+n.toFixed(2));
      st.activeDim = id;
      return finishMutation();
    }
    const r = DIM.setDimValue(st.sk, id, Number(value));
    if (!r.ok) { restoreSnapshot(before); if (o.onStatus) o.onStatus(r.error); return false; }
    st.activeDim = id;
    return finishMutation();
  }

  const onTheme = () => { try { render(); } catch { /* ещё не смонтирован */ } };
  if (typeof window !== 'undefined') window.addEventListener('bv-theme', onTheme);

  function clear() {
    beginAction();
    reset();
    view.auto = true;
    st.dirty = false;
    commitAction();
    render();
    if (o.onClear) o.onClear();
  }

  return {
    element: root,
    setContext,
    setTool,
    tool: () => st.tool,
    contour,
    offsetX: () => st.offsetX,
    setOffsetX(dx) { st.offsetX = Number(dx) || 0; render(); if (o.onChange) o.onChange(); },
    clear,
    apply,
    finish,
    cancel,
    key,
    deleteSelection,
    setSelection,
    selectAll,
    applyConstraint,
    removeConstraints: removeConstraintsOnSelection,
    setDimValue,
    setParam,
    params: () => ({ ...st.params }),
    undo,
    redo,
    canUndo: () => history.past.length > 0 || !!pending,
    canRedo: () => history.future.length > 0,
    view: () => ({ ...view }),
    model: () => JSON.parse(JSON.stringify(st.sk)),
    render,
    addAt,
    project: p => toScreen(p),
    toModel,
    state: () => ({
      tool: st.tool, dirty: st.dirty, offsetX: st.offsetX, front: st.front,
      thk: st.thk, idx: st.idx, own: st.own, count: st.sk.entities.length,
      enabled: st.enabled, selection: [...st.sel], activeDim: st.activeDim,
      dims: (st.sk.dims || []).length, constraints: (st.sk.constraints || []).length,
      dimVariant: st.dimVariant, variant: st.variant, params: { ...st.params },
    }),
    setEnabled(on) { st.enabled = !!on; root.classList.toggle('is-disabled', !on); },
    destroy() { if (typeof window !== 'undefined') window.removeEventListener('bv-theme', onTheme); root.remove(); },
  };
}
