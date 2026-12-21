// src/sketch/ui/sectionpreview.js — ПРЕВЬЮ СЕЧЕНИЯ операции (итерация 44).
//
// Сечение (прямоугольник паза, треугольник скоса, четверть-круг скругления)
// задано в локальной СК операции: X поперёк, Y по толщине (0…thk). Рисуем его
// маленьким холстом, чтобы правка параметра (R5 → R10) была видна сразу.
//
// Формат элементов — как в `cut.prof` (см. src/modelxml.js → serContour и
// src/parse.js → parseContour): {t:'line', p1, p2} | {t:'arc', c, p1, p2, r, dir}.
function tok(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}
const BG = '#10141a';   // фолбэк --bv-canvas-2d (тёмная тема)
const INK = '#dfe3e8';  // фолбэк --rcad-ink = --bv-ink
const PLATE = '#3a4150'; // фолбэк --rcad-border-strong = --bv-line-strong

/**
 * Нарисовать сечение операции.
 * @param {HTMLCanvasElement} canvas холст
 * @param {Array|object} elems элементы сечения (массив или контур с .elems)
 * @param {number} thk толщина плиты (для фона и масштаба)
 * @param {object} [opts] {pad}
 */
export function drawSection(canvas, elems, thk, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = opts.dpr || 1;
  const w = canvas.width / dpr, h = canvas.height / dpr;
  const bg = tok('--rcad-canvas', BG), ink = tok('--rcad-ink', INK), plate = tok('--rcad-border-strong', PLATE);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const list = flatten(elems);
  const t = Math.abs(thk || 16);
  const bb = bounds(list);
  /* кадр: профиль + плита (по толщине) */
  const x0 = Math.min(bb.x0, 0), x1 = Math.max(bb.x1, t);
  const y0 = Math.min(bb.y0, 0), y1 = Math.max(bb.y1, t);
  const bw = Math.max(1e-6, x1 - x0), bh = Math.max(1e-6, y1 - y0);
  const pad = opts.pad == null ? 10 : opts.pad;
  const s = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
  const ox = pad + (w - 2 * pad - bw * s) / 2;
  const oy = h - pad;
  const X = x => ox + (x - x0) * s;
  const Y = y => oy - (y - y0) * s;

  /* плита — серым: контекст толщины */
  ctx.fillStyle = plate;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(X(x0), Y(t), (x1 - x0) * s, t * s);
  ctx.globalAlpha = 1;

  /* сечение */
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const e of list) {
    if (e.t === 'line') {
      ctx.moveTo(X(e.p1.x), Y(e.p1.y));
      ctx.lineTo(X(e.p2.x), Y(e.p2.y));
    } else if (e.t === 'arc') {
      const a0 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      const a1 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      /* ось Y перевёрнута (вверх) → углы меняют знак, а обход — наоборот */
      ctx.moveTo(X(e.c.x + e.r * Math.cos(a0)), Y(e.c.y + e.r * Math.sin(a0)));
      ctx.arc(X(e.c.x), Y(e.c.y), e.r * s, -a0, -a1, isCcw(e));
    } else if (e.t === 'circle') {
      ctx.moveTo(X(e.c.x + e.r), Y(e.c.y));
      ctx.arc(X(e.c.x), Y(e.c.y), e.r * s, 0, Math.PI * 2);
    }
  }
  ctx.stroke();
  return { x0, y0, x1, y1, scale: s };
}

/** Развернуть контур в плоский список элементов (принимает и массив, и контур). */
export function flatten(elems) {
  const out = [];
  const push = c => {
    if (!c) return;
    if (Array.isArray(c)) { c.forEach(push); return; }
    if (c.t === 'list') (c.elems || []).forEach(push);
    else if (c.elems) (c.elems || []).forEach(push);
    else out.push(c);
  };
  push(elems);
  return out;
}

/** Габарит списка элементов. */
export function bounds(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = p => {
    if (!p) return;
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  };
  for (const e of list) {
    if (e.t === 'line') { take(e.p1); take(e.p2); }
    else if (e.t === 'arc') { take(e.c); take(e.p1); take(e.p2); }
    else if (e.t === 'circle') { take(e.c); }
  }
  if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 1, y1: 1, w: 1, h: 1 };
  return { x0, y0, x1, y1, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0) };
}

/** Дуга против часовой стрелки (в СК сечения). */
function isCcw(e) {
  const d = e.dir;
  return d === true || d === 1 || d === '1';
}
