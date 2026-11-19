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
import { arcThrough3 } from '../geom/arc3.js';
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

/**
 * Элементы скетча → элементы контура Базиса.
 * @param {object} sk модель скетча
 * @param {Array} ents сущности
 */
function entsToContourElems(sk, ents) {
  const out = [];
  for (const e of ents || []) {
    if (!e) continue;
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
      if (!c) continue;
      out.push({ t: 'circle', c: { x: c.x, y: c.y }, r: e.r });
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
export function contourFromSketch(sk, ents) {
  if (!sk || !ents || !ents.length) return null;
  const elems = entsToContourElems(sk, ents);
  if (!elems.length) return null;
  const chains = chainElems(elems);
  let best = null;
  for (const ch of chains) {
    if (ch.circle) continue;
    if (!best || ch.elems.length > best.elems.length) best = ch;
  }
  if (!best || best.elems.length < 2) return null;
  const el = best.elems;
  const closed = !!near(el[el.length - 1].p2, el[0].p1);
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
export const SECTION_TOOLS = ['select', 'line', 'polyline', 'rect', 'circle',
  'arc', 'slot', 'polygon', 'ellipse', 'spline'];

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
  };
  let view = { w: 1, h: 1, scale: 1, ox: 0, oy: 0 };
  let drag = null;
  let preview = null;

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
  const reset = () => { st.sk = createSketch(); st.sel.clear(); st.tmp = []; preview = null; };

  const contentBounds = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of st.sk.points) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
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
    const x0 = Math.min(bb ? bb.x0 : 0, 0) - 4;
    const x1 = Math.max(bb ? bb.x1 : 20, 20) + 4;
    const y0 = Math.min(bb ? bb.y0 : 0, 0) - 4;
    const y1 = Math.max(bb ? bb.y1 : t, t) + 4;
    const scale = Math.min((w - 2 * PAD) / Math.max(1e-6, x1 - x0), (h - 2 * PAD) / Math.max(1e-6, y1 - y0));
    view = {
      w, h, scale,
      ox: PAD + (w - 2 * PAD - (x1 - x0) * scale) / 2 - x0 * scale,
      oy: PAD + (h - 2 * PAD - (y1 - y0) * scale) / 2 - y0 * scale,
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
    return null;
  }

  function render() {
    layout();
    const { w, h } = view;
    const ink = tok('--rcad-ink', '#e8eef6');
    const ink3 = tok('--rcad-ink-3', '#73849a');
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
    return [];
  }

  /* ---------- инструменты ---------- */
  function addPointAt(p) { return addPoint(st.sk, p.x, p.y); }

  /** Сборка сущности по инструменту и накопленным точкам (без id). */
  function buildEntity(tool, pts, params) {
    if (tool === 'line' && pts.length === 2) {
      const a = addPointAt(pts[0]), b = addPointAt(pts[1]);
      return [{ type: 'line', p1: a, p2: b }];
    }
    if (tool === 'polyline' && pts.length >= 2) {
      const out = [];
      const ids = pts.map(p => addPointAt(p));
      for (let i = 0; i + 1 < ids.length; i++) out.push({ type: 'line', p1: ids[i], p2: ids[i + 1] });
      return out;
    }
    if (tool === 'rect' && pts.length === 2) {
      const p0 = pts[0], p1 = pts[1];
      const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x);
      const y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
      const ids = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => addPointAt({ x, y }));
      const out = [];
      for (let i = 0; i < 4; i++) out.push({ type: 'line', p1: ids[i], p2: ids[(i + 1) % 4] });
      return out;
    }
    if (tool === 'circle' && pts.length === 2) {
      const c = addPointAt(pts[0]);
      const r = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (!(r > 1e-6)) return null;
      return [{ type: 'circle', c, r }];
    }
    if (tool === 'arc' && pts.length === 3) {
      const g = arcThrough3(pts[0], pts[1], pts[2]);
      if (!g) return null;
      const c = addPointAt(g.c), a = addPointAt(pts[0]), b = addPointAt(pts[2]);
      return [{ type: 'arc', c, p1: a, p2: b, r: g.r, dir: g.dir, meta: {} }];
    }
    if (tool === 'slot' && pts.length === 2) {
      const w = Math.max(0.1, Number(params.w) || 10);
      const s = slotStadium(pts[0], pts[1], w);
      if (!s) return null;
      const out = [];
      for (const l of s.lines) out.push({ type: 'line', p1: addPointAt(l.a), p2: addPointAt(l.b) });
      for (const a of s.arcs) {
        out.push({
          type: 'arc', c: addPointAt(a.c), p1: addPointAt(a.a), p2: addPointAt(a.b), r: a.r, dir: a.dir, meta: {}
        });
      }
      return out;
    }
    if (tool === 'polygon' && pts.length === 2) {
      const c = pts[0];
      const r = Math.hypot(pts[1].x - c.x, pts[1].y - c.y);
      const sides = Math.max(3, Math.round(Number(params.sides) || 6));
      const vs = polygonPoints('inscribed', { center: c, radius: r, sides });
      if (!vs) return null;
      const ids = vs.map(v => addPointAt(v));
      const out = [];
      for (let i = 0; i < ids.length; i++) out.push({ type: 'line', p1: ids[i], p2: ids[(i + 1) % ids.length] });
      return out;
    }
    if (tool === 'ellipse' && pts.length === 2) {
      const c = addPointAt(pts[0]);
      const rx = Math.abs(pts[1].x - pts[0].x), ry = Math.abs(pts[1].y - pts[0].y);
      if (!(rx > 1e-6) || !(ry > 1e-6)) return null;
      return [{ type: 'ellipse', c, rx, ry, rot: 0 }];
    }
    if (tool === 'spline' && pts.length >= 2) {
      const ids = pts.map(p => addPointAt(p));
      return [{ type: 'spline', pts: ids, closed: false }];
    }
    return null;
  }

  function addEntity(e) {
    if (!e) return;
    const list = Array.isArray(e) ? e : [e];
    for (const x of list) {
      if (!x) continue;
      x.id = st.sk.entities.length + 1;
      st.sk.entities.push(x);
      if (x.type === 'arc') {
        // вершина дуги — для пересчёта по трём точкам (model.js → syncArcDerived)
        setArcApex(st.sk, x);
      }
    }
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

  /**
   * Точка в мм (для юнитов и для вызовов из кода).
   *
   * НОВОЕ ПОСТРОЕНИЕ = НОВЫЙ КОНТУР. Сечение — один замкнутый контур, поэтому
   * рисование поверх загруженного профиля операции смешало бы две фигуры
   * (в модель ушёл бы мусор из двух цепей, а «габарит» считался бы по обеим).
   * Первая точка нового построения очищает холст сечения.
   */
  function addAt(p) {
    if (st.tool !== 'select' && !st.tmp.length && st.sk.entities.length) {
      reset();
      if (o.onChange) o.onChange();
    }
    st.tmp.push({ x: p.x, y: p.y });
    if (st.tool === 'select') return;
    const need = stepsOf(st.tool);
    if (st.tmp.length >= need) {
      const built = buildEntity(st.tool, st.tmp, st.params);
      st.tmp = [];
      preview = null;
      addEntity(built);
    }
  }

  function stepsOf(tool) {
    if (tool === 'arc') return 3;
    return 2;
  }

  /* ---------- выбор и перетаскивание ---------- */
  function pickPoint(px, py) {
    let best = null, bd = PICK_PX;
    for (const p of st.sk.points) {
      const s = toScreen(p);
      const d = Math.hypot(s.x - px, s.y - py);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function entityAt(px, py) {
    let best = null, bd = PICK_PX;
    for (const e of st.sk.entities) {
      for (const pid of pointIdsOf(e)) {
        const p = pointOf(st.sk, pid);
        if (!p) continue;
        const s = toScreen(p);
        const d = Math.hypot(s.x - px, s.y - py);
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
    /* Сначала цель: клик по холсту сечения переводит цель в «Сечение» (спека
       §4.4) — редактор включает себя СИНХРОННО, поэтому проверка «включён ли»
       идёт ПОСЛЕ onFocus, иначе первый клик ничего не делал бы. */
    if (o.onFocus) o.onFocus();
    if (!st.enabled) return;
    if (st.tool === 'select') {
      const p = pickPoint(lp.x, lp.y);
      if (p) {
        drag = { point: p };
        st.sel.clear();
        for (const e of st.sk.entities) if (pointIdsOf(e).includes(p.id)) st.sel.add(e.id);
        render();
        try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* указатель отпущен */ }
        return;
      }
      const e = entityAt(lp.x, lp.y);
      if (e) {
        if (!st.sel.has(e.id)) { st.sel.clear(); st.sel.add(e.id); }
        render();
        return;
      }
      st.sel.clear();
      render();
      return;
    }
    const m = toModel(lp.x, lp.y);
    addAt(m);
    try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* указатель отпущен */ }
  });

  cv.addEventListener('pointermove', ev => {
    if (drag) {
      const lp = localPoint(ev);
      const m = toModel(lp.x, lp.y);
      const before = {};
      for (const e of st.sk.entities) {
        for (const pid of pointIdsOf(e)) {
          const p = pointOf(st.sk, pid);
          if (p) before[pid] = { x: p.x, y: p.y };
        }
      }
      setPoint(st.sk, drag.point.id, m.x, m.y);
      for (const e of st.sk.entities) syncArcDerived(st.sk, e, before);
      st.dirty = true;
      render();
      if (o.onChange) o.onChange();
      return;
    }
    /* «резиновая нить» инструмента: показываем, что будет построено */
    if (st.tool !== 'select' && st.tmp.length) {
      const lp = localPoint(ev);
      const g = previewGeom(st.tool, st.tmp, toModel(lp.x, lp.y));
      if (g) { preview = g; render(); }
    }
  });

  const stop = ev => {
    if (!drag) return;
    drag = null;
    try { cv.releasePointerCapture(ev.pointerId); } catch (e) { /* уже отпущен */ }
    render();
  };
  cv.addEventListener('pointerup', stop);
  cv.addEventListener('pointercancel', stop);

  cv.addEventListener('dblclick', ev => {
    if (st.tool === 'polyline' || st.tool === 'spline') {
      const built = buildEntity(st.tool, st.tmp, st.params);
      st.tmp = [];
      preview = null;
      addEntity(built);
    }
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
    reset();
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
        for (const e of canon.elems) {
          n++;
          if (e.t === 'line') {
            st.sk.entities.push({ id: n, type: 'line', p1: pid(e.p1), p2: pid(e.p2) });
          } else if (e.t === 'arc') {
            const ent = {
              id: n, type: 'arc', c: pid(e.c), p1: pid(e.p1), p2: pid(e.p2),
              r: e.r, dir: e.dir, meta: {}
            };
            st.sk.entities.push(ent);
            setArcApex(st.sk, ent);
          } else if (e.t === 'circle') {
            st.sk.entities.push({ id: n, type: 'circle', c: pid(e.c), r: e.r });
          }
        }
      }
    }
    render();
  }

  function setTool(t) {
    st.tool = SECTION_TOOLS.includes(t) ? t : 'select';
    st.tmp = [];
    preview = null;
    render();
    if (o.onStatus) o.onStatus(toolLabel(st.tool, 0));
  }

  function contour() {
    const ents = st.sk.entities;
    if (!ents.length) return null;
    const prof = contourFromSketch(st.sk, ents);
    if (!prof) return null;
    return offsetContourX(prof, st.offsetX);
  }

  function apply() {
    const prof = contour();
    if (!prof) return false;
    if (o.onApply) return !!o.onApply(prof);
    return false;
  }

  const onTheme = () => { try { render(); } catch { /* ещё не смонтирован */ } };
  if (typeof window !== 'undefined') window.addEventListener('bv-theme', onTheme);

  function clear() {
    reset();
    st.dirty = false;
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
    render,
    addAt,
    project: p => toScreen(p),
    toModel,
    state: () => ({
      tool: st.tool, dirty: st.dirty, offsetX: st.offsetX, front: st.front,
      thk: st.thk, idx: st.idx, own: st.own, count: st.sk.entities.length,
      enabled: st.enabled,
    }),
    setEnabled(on) { st.enabled = !!on; root.classList.toggle('is-disabled', !on); },
    destroy() { if (typeof window !== 'undefined') window.removeEventListener('bv-theme', onTheme); root.remove(); },
  };
}
