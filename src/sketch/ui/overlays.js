import { drawConstraintGlyphs } from './glyphs.js';
import { DEFAULT_DIM_STYLE, dimStyleOf, formatDimValue } from '../dims.js';

/**
 * Всё, что рисуется поверх геометрии: размеры, глифы ограничений, индикатор привязки.
 * Цвета берутся из токенов дизайн-системы, чтобы читались в обеих темах.
 */

function tok(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

// Геттеры: цвет читается в момент отрисовки, поэтому смена темы
// (data-theme на <html>) сразу отражается на холсте.
export const OVERLAY_COLORS = {
  get ink() { return tok('--rcad-ink', '#dfe3e8'); },
  get sub() { return tok('--rcad-ink-3', '#858e9d'); },
  get accent() { return tok('--bv-accent', '#4a90d9'); },
  get dim() { return tok('--rcad-dim', '#9aa3b0'); },
  get conflict() { return tok('--bv-danger', '#ff6b6b'); },
  get preview() { return tok('--bv-accent', '#4a90d9'); },
  get fixed() { return tok('--bv-danger', '#ff6b6b'); },
  get free() { return tok('--bv-ok', '#66c97f'); }
};

/** Шрифт размерных надписей — технический, но без жирности и «плашек». */
function monoFont(size = 10, weight = 400) {
  return weight + ' ' + size + 'px ' + tok('--rcad-font-mono', 'ui-monospace, monospace');
}

/** Косая засечка Plotter на конце размерной линии (вместо залитой стрелки). */
function slashTick(ctx, x, y, ux, uy, half = 3.3) {
  const sx = (ux - uy) * Math.SQRT1_2, sy = (ux + uy) * Math.SQRT1_2;
  ctx.beginPath();
  ctx.moveTo(x - sx * half, y - sy * half);
  ctx.lineTo(x + sx * half, y + sy * half);
  ctx.stroke();
}

/** Стрелка (ArrowType 'arrow'): залитый треугольник по направлению ux,uy. */
function arrowHead(ctx, x, y, ux, uy, len = 8) {
  const nx = -uy, ny = ux, w = len * 0.28;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - ux * len + nx * w, y - uy * len + ny * w);
  ctx.lineTo(x - ux * len - nx * w, y - uy * len - ny * w);
  ctx.closePath();
  ctx.fill();
}

/** Точка (ArrowType 'dot'). */
function dotHead(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 1.7, 0, Math.PI * 2);
  ctx.fill();
}

/** Конец размерной линии по ArrowType стиля. */
function dimTick(ctx, kind, x, y, ux, uy) {
  if (kind === 'arrow') arrowHead(ctx, x, y, ux, uy);
  else if (kind === 'dot') dotHead(ctx, x, y);
  else slashTick(ctx, x, y, ux, uy);
}

/** Надпись размера прямо на линии: без подложки, только вторичные чернила. */
function label(ctx, text, x, y, { color, font = monoFont(10) }) {
  ctx.save();
  ctx.font = font;
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Подпись размера на холсте. У размера с выражением показываем ФОРМУЛУ
 * (БАЗИС: «размер по параметру»), иначе — пересчитанное значение.
 */
function dimLabelOf(d, style) {
  if (!d) return '';
  if (d.expr) return String(d.expr);
  if (style) {
    // DimensionStyle: точность/нули/префикс-суффикс применяются к значению;
    // d.text — автоподпись того же значения, стиль её перекрывает
    return formatDimValue(d.measured != null ? d.measured : (d.value || 0), style,
      d.type === 'aligned' ? 'linear' : d.type);
  }
  if (d.text != null) return String(d.text);
  if (d.measured != null) return String(+d.measured.toFixed(2));
  return String(+((d.value || 0).toFixed(2)));
}

/**
 * Размеры на холсте.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} sk модель скетча
 * @param {(p:object) => {x:number,y:number}} project
 */
export function drawDimensions(ctx, sk, project, opts = {}) {
  const { color = OVERLAY_COLORS.dim, selected = new Set(), active = null } = opts;
  const style = dimStyleOf(sk);
  ctx.save();
  ctx.lineWidth = 1;
  for (const d of sk.dims || []) {
    if (d && d.auto) continue; // авторазмеры БАЗИС рисует drawAutoDims
    // параметричные размеры рисует drawParamDims (с выносными линиями)
    if (d && (d.type === 'linear' || d.type === 'aligned' || d.type === 'radius'
      || d.type === 'diameter' || d.type === 'angle')) continue;
    const at = d.label || { x: d.x || 0, y: d.y || 0 };
    const s = project(at);
    if (!isFinite(s.x) || !isFinite(s.y)) continue;
    const isSel = selected.has(d.id);
    const text = dimLabelOf(d, style);
    // тонкая засечка на линии размера — без диагонали, иначе читается как «запрещено»
    ctx.setLineDash([]);
    ctx.strokeStyle = isSel ? OVERLAY_COLORS.accent : color;
    ctx.globalAlpha = isSel ? 0.95 : 0.48;
    ctx.beginPath();
    ctx.moveTo(s.x - 2.4, s.y - 2.4);
    ctx.lineTo(s.x + 2.4, s.y + 2.4);
    ctx.stroke();
    ctx.globalAlpha = 1;
    label(ctx, text, s.x + 5, s.y - 2,
      { color: isSel ? OVERLAY_COLORS.accent : color, font: monoFont(style.textHeight) });
    if (active === d.id) {
      ctx.strokeStyle = OVERLAY_COLORS.accent;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(s.x - 6, s.y - 13, ctx.measureText(text).width + 12, 19);
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/**
 * Авторазмеры по БАЗИС — размерные линии с выносными линиями и стрелками.
 *
 * Размер-аннотация (не ведущий): {a, b, at, axis: 'x'|'y', side, text}.
 *   axis 'x' — размерная линия горизонтальная, на высоте at (мм панели);
 *   axis 'y' — вертикальная, на отступе at по X.
 * Текст вертикальных размеров повёрнут на 90° — как на чертежах БАЗИС.
 */
export function drawAutoDims(ctx, dims, project, opts = {}) {
  const { color = OVERLAY_COLORS.dim, selected = new Set(), style = DEFAULT_DIM_STYLE } = opts;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  for (const d of dims || []) {
    if (!d || !d.auto) continue;
    const a = project(d.a), b = project(d.b);
    if (!isFinite(a.x) || !isFinite(a.y) || !isFinite(b.x) || !isFinite(b.y)) continue;
    const isSel = selected.has(d.id);
    const col = isSel ? OVERLAY_COLORS.accent : color;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    const horiz = d.axis === 'x';
    const gap = d.textGap != null ? d.textGap : 4;

    // точки на размерной линии (в мм панели → экран)
    const pa = horiz ? project({ x: d.a.x, y: d.at }) : project({ x: d.at, y: d.a.y });
    const pb = horiz ? project({ x: d.b.x, y: d.at }) : project({ x: d.at, y: d.b.y });
    if (!isFinite(pa.x) || !isFinite(pb.x)) continue;

    // выносные линии: от измеряемой точки к размерной линии
    ctx.globalAlpha = isSel ? 0.8 : 0.34;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(pa.x, pa.y);
    ctx.moveTo(b.x, b.y); ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // размерная линия
    ctx.globalAlpha = isSel ? 1 : 0.62;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    // концы размерной линии — по ArrowType стиля
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    ctx.lineWidth = 1;
    dimTick(ctx, style.arrow, pa.x, pa.y, ux, uy);
    dimTick(ctx, style.arrow, pb.x, pb.y, -ux, -uy);

    // текст значения
    const text = d.text != null ? String(d.text) : '';
    const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
    ctx.font = monoFont(10);
    const tw = ctx.measureText(text).width;
    ctx.save();
    if (horiz) {
      const ty = d.side === 'bottom' ? my + gap + 10 : my - gap;
      ctx.globalAlpha = isSel ? 1 : 0.78;
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, mx, ty);
    } else {
      // вертикальный размер: текст читается снизу вверх
      const tx = d.side === 'left' ? mx - gap : mx + gap;
      ctx.translate(tx, my);
      ctx.rotate(-Math.PI / 2);
      ctx.globalAlpha = isSel ? 1 : 0.78;
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, 0, 0);
    }
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Параметричные размеры — как на чертеже: выносные линии, размерная линия со
 * стрелками, надпись ПОСТОЯННОГО экранного размера (не зависит от масштаба).
 *
 * Надпись старается уместиться между размерными линиями; если не влезает —
 * разрывает размерную линию и выносит текст над ней. Тексты соседних
 * размеров не накладываются: занятые прямоугольники учитываются.
 */
export function drawParamDims(ctx, sk, project, opts = {}) {
  const { color = OVERLAY_COLORS.dim, selected = new Set(), active = null } = opts;
  const style = dimStyleOf(sk);
  const font = monoFont(style.textHeight);
  const P = id => (sk.points || []).find(p => p.id === id);
  const E = id => (sk.entities || []).find(e => e.id === id);
  const taken = [];
  const overlaps = r => taken.some(t => !(r.x + r.w < t.x || t.x + t.w < r.x || r.y + r.h < t.y || t.y + t.h < r.y));

  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = font;
  ctx.setLineDash([]);

  for (const d of sk.dims || []) {
    if (!d || d.auto) continue;
    const isSel = selected.has(d.id);
    const col = isSel ? OVERLAY_COLORS.accent : color;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.globalAlpha = isSel ? 1 : 0.82;

    if (d.type === 'linear' || d.type === 'aligned') {
      const a = P(d.p1), b = P(d.p2);
      if (!a || !b) continue;
      const at = d.at || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let pa, pb, ea, eb;
      if (d.axis === 'x') {
        // ExtensionLineOffset — отступ выносной от точки; Extension — вынос
        // за размерную линию (DimensionStyle, в мм модели)
        const sa = Math.sign(at.y - a.y) || 1, sb = Math.sign(at.y - b.y) || 1;
        ea = project({ x: a.x, y: a.y + sa * style.extOffset });
        eb = project({ x: b.x, y: b.y + sb * style.extOffset });
        pa = project({ x: a.x, y: at.y + sa * style.extExtend });
        pb = project({ x: b.x, y: at.y + sb * style.extExtend });
      } else if (d.axis === 'y') {
        const sa = Math.sign(at.x - a.x) || 1, sb = Math.sign(at.x - b.x) || 1;
        ea = project({ x: a.x + sa * style.extOffset, y: a.y });
        eb = project({ x: b.x + sb * style.extOffset, y: b.y });
        pa = project({ x: at.x + sa * style.extExtend, y: a.y });
        pb = project({ x: at.x + sb * style.extExtend, y: b.y });
      } else {
        // параллельный: размерная линия вдоль отрезка, проходит через `at`
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const nx = -uy, ny = ux;
        const proj = q => ({ x: at.x + ux * ((q.x - at.x) * ux + (q.y - at.y) * uy), y: at.y + uy * ((q.x - at.x) * ux + (q.y - at.y) * uy) });
        pa = project(proj(a)); pb = project(proj(b));
        ea = project(a); eb = project(b);
      }
      // выносные линии
      ctx.globalAlpha = isSel ? 0.85 : 0.34;
      ctx.beginPath();
      ctx.moveTo(ea.x, ea.y); ctx.lineTo(pa.x, pa.y);
      ctx.moveTo(eb.x, eb.y); ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.globalAlpha = isSel ? 1 : 0.62;

      const text = dimLabelOf(d, style);
      const tw = ctx.measureText(text).width;
      const horiz = d.axis !== 'y';
      const gap = horiz ? Math.abs(pb.x - pa.x) : Math.abs(pb.y - pa.y);
      const fits = gap >= tw + 10;

      // размерная линия (с разрывом под текстом, если текст не влезает)
      if (fits) {
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      } else {
        const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
        const ux = pb.x - pa.x, uy = pb.y - pa.y, l = Math.hypot(ux, uy) || 1;
        const sx = ux / l, sy = uy / l;
        const half = tw / 2 + 4;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y); ctx.lineTo(mx - sx * half, my - sy * half);
        ctx.moveTo(mx + sx * half, my + sy * half); ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
      // концы размерной линии — по ArrowType стиля
      const dx = pb.x - pa.x, dy = pb.y - pa.y, l = Math.hypot(dx, dy) || 1;
      const ux = dx / l, uy = dy / l;
      ctx.lineWidth = 1;
      dimTick(ctx, style.arrow, pa.x, pa.y, ux, uy);
      dimTick(ctx, style.arrow, pb.x, pb.y, -ux, -uy);

      // надпись — по центру, при нехватке места выносится над линией
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
      let tx = mx, ty = my - 5;
      if (!fits) ty = my - 13;
      if (!horiz) { tx = mx + 5; ty = my; }
      const rect = { x: tx - tw / 2 - 3, y: ty - 11, w: tw + 6, h: 15 };
      let tries = 0;
      while (overlaps(rect) && tries < 6) { rect.y -= 17; ty -= 17; tries++; }
      taken.push(rect);
      ctx.save();
      if (!horiz) { ctx.translate(tx, ty); ctx.rotate(-Math.PI / 2); ctx.translate(-tx, -ty); }
      ctx.globalAlpha = 0.82;
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, tx, ty);
      ctx.restore();

      if (active === d.id) {
        ctx.strokeStyle = OVERLAY_COLORS.accent;
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(rect.x - 3, rect.y - 2, rect.w + 6, rect.h + 4);
        ctx.setLineDash([]);
      }
      continue;
    }

    if (d.type === 'radius' || d.type === 'diameter') {
      const e = E(d.ent);
      if (!e) continue;
      const c = P(e.c);
      if (!c) continue;
      const cc = project(c);
      const at = d.at || { x: c.x + (e.r || 0), y: c.y };
      const ap = project(at);
      const rr = e.r || 0;
      // линия-вынос от центра (для диаметра — через центр)
      ctx.globalAlpha = isSel ? 0.9 : 0.6;
      ctx.beginPath();
      if (d.type === 'diameter') { ctx.moveTo(cc.x, cc.y); ctx.lineTo(ap.x, ap.y); }
      else {
        const ux = (at.x - c.x) / (Math.hypot(at.x - c.x, at.y - c.y) || 1);
        const uy = (at.y - c.y) / (Math.hypot(at.x - c.x, at.y - c.y) || 1);
        const ep = project({ x: c.x + ux * rr, y: c.y + uy * rr });
        ctx.moveTo(ep.x, ep.y); ctx.lineTo(ap.x, ap.y);
      }
      ctx.stroke();
      const dirx = ap.x - cc.x, diry = ap.y - cc.y;
      const dl = Math.hypot(dirx, diry) || 1;
      ctx.globalAlpha = isSel ? 1 : 0.62;
      dimTick(ctx, style.arrow, ap.x, ap.y, dirx / dl, diry / dl);
      ctx.globalAlpha = isSel ? 1 : 0.85;
      const text = dimLabelOf(d, style);
      const tw = ctx.measureText(text).width;
      const rect = { x: ap.x + 4, y: ap.y - 12, w: tw + 6, h: 15 };
      taken.push(rect);
      ctx.fillStyle = col;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, ap.x + 7, ap.y - 1);
      continue;
    }

    if (d.type === 'angle') {
      const a = E(d.e1), b = E(d.e2);
      if (!a || !b) continue;
      const at = d.at || { x: 0, y: 0 };
      const ap = project(at);
      const text = dimLabelOf(d, style);
      const tw = ctx.measureText(text).width;
      const rect = { x: ap.x - tw / 2 - 3, y: ap.y - 14, w: tw + 6, h: 15 };
      taken.push(rect);
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, ap.x, ap.y - 2);
      continue;
    }
  }
  ctx.restore();
}

/**
 * Линия-подсказка полярного отслеживания: пунктирный луч от базовой точки
 * под отслеживаемым углом (AutoCAD POLAR) и значение угла у его конца.
 */
export function drawPolarGuide(ctx, project, base, ang, len, opts = {}) {
  if (!base || ang == null || !(len > 0)) return;
  const { color = OVERLAY_COLORS.accent, label = '' } = opts;
  const a = project(base);
  const b = project({ x: base.x + Math.cos(ang) * len, y: base.y + Math.sin(ang) * len });
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.52;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (label) {
    ctx.font = monoFont(10);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.78;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, b.x + 8, b.y - 12);
  }
  ctx.restore();
}

/**
 * Предпросмотр «Разбить элемент 2 точками» (БАЗИС §9.3.7): удаляемая часть
 * — красным, точки разбиения — крестиком; для окружности — две дуги, из них
 * ближайшая к курсору розовая (как в БАЗИС).
 */
export function drawSplitPreview(ctx, project, opts = {}) {
  const { deleted = null, marks = [], arcs = [] } = opts;
  ctx.save();
  ctx.setLineDash([]);
  if (deleted && deleted.length > 1) {
    ctx.strokeStyle = OVERLAY_COLORS.conflict;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    const a = project(deleted[0]);
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < deleted.length; i++) { const p = project(deleted[i]); ctx.lineTo(p.x, p.y); }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const arc of arcs) {
    if (!arc.pts || arc.pts.length < 2) continue;
    ctx.strokeStyle = arc.hot ? OVERLAY_COLORS.fixed : OVERLAY_COLORS.sub;
    ctx.lineWidth = arc.hot ? 1.4 : 1;
    ctx.setLineDash(arc.hot ? [] : [5, 4]);
    ctx.beginPath();
    const a = project(arc.pts[0]);
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < arc.pts.length; i++) { const p = project(arc.pts[i]); ctx.lineTo(p.x, p.y); }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const m of marks) {
    if (!m) continue;
    const s = project(m);
    ctx.strokeStyle = OVERLAY_COLORS.accent;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(s.x - 5, s.y - 5); ctx.lineTo(s.x + 5, s.y + 5);
    ctx.moveTo(s.x + 5, s.y - 5); ctx.lineTo(s.x - 5, s.y + 5);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Индикатор активной привязки — рамка у курсора, как у Buerligons.
 */export function drawSnapIndicator(ctx, project, snap, opts = {}) {
  if (!snap) return;
  const { color = OVERLAY_COLORS.accent, label = '' } = opts;
  const s = project(snap);
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.82;
  ctx.beginPath();
  ctx.arc(s.x, s.y, 3.6, 0, Math.PI * 2);
  ctx.stroke();
  if (snap.kind === 'point' || snap.kind === 'isec' || snap.kind === 'intersect' || snap.kind === 'endpoint') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // «пилюля» с типом привязки и координатами — как у БАЗИС
  if (label) {
    const txt = label + (snap.x != null ? '  ' + snap.x.toFixed(1) + ';' + snap.y.toFixed(1) : '');
    ctx.font = monoFont(10);
    ctx.globalAlpha = 0.76;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, s.x + 8, s.y - 8);
  }
  ctx.restore();
}

/**
 * Пунктирные направляющие выравнивания (solidcraft, drag_snap.rs:224-228:
 * штрих 5 px, пробел 4 px, толщина 1; маркер-якорь — кольцо r=4).
 * @param {Array<[number[],number[]]>} guides пары точек в координатах эскиза
 */
export function drawSnapGuides(ctx, project, guides) {
  if (!guides || !guides.length) return;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = OVERLAY_COLORS.sub;
  ctx.globalAlpha = 0.46;
  for (const g of guides) {
    if (!g || !g[0] || !g[1]) continue;
    const a = project({ x: g[0][0], y: g[0][1] });
    const b = project({ x: g[1][0], y: g[1][1] });
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    // маркер якоря — кольцо у выровненной точки
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([5, 4]);
  }
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Глифы ограничений — тонкой обводкой, чтобы не спорить с геометрией.
 * Ограничения-размеры глифа не имеют: их маркер — сама надпись размера.
 */
const DIM_CONSTRAINTS = new Set([
  'length', 'radius', 'diameter', 'angle', 'distancePP', 'distancePL'
]);

export function drawGlyphs(ctx, sk, project, opts = {}) {
  drawConstraintGlyphs(ctx, sk, project, {
    conflicts: opts.conflicts || [],
    show: c => !DIM_CONSTRAINTS.has(c.type) && (opts.show ? opts.show(c) : true),
    selected: opts.selected || new Set(),
    ink: opts.ink || OVERLAY_COLORS.dim,
    conflictInk: opts.conflictInk || OVERLAY_COLORS.conflict,
    sub: opts.sub || OVERLAY_COLORS.sub,
    selectedInk: opts.selectedInk || OVERLAY_COLORS.accent
  });
}

/* =====================================================================
   ПРЕВЬЮ-МАРКЕРЫ SOLIDCRAFT
   ===================================================================== */

/** Радиус в пикселях по мировой точке и радиусу ( мм ). */
function radiusPx(project, c, r) {
  const p0 = project(c);
  const p1 = project({ x: c.x + r, y: c.y });
  return Math.hypot(p1.x - p0.x, p1.y - p0.y);
}

/**
 * Фантом результата modify-операции (solidcraft: crates/ui-egui/src/preview.rs:875-899 —
 * новые кривые сплошной линией 2.5 px цветом preview_sketch, новые точки —
 * залитые кружки r = 3).
 * @param {Array<object>} ghost примитивы из modify.js → ghostEntities
 */
export function drawModGhost(ctx, project, ghost) {
  if (!ghost || !ghost.length) return;
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.1;
  ctx.globalAlpha = 0.62;
  ctx.strokeStyle = OVERLAY_COLORS.preview;
  ctx.fillStyle = OVERLAY_COLORS.preview;
  for (const g of ghost) {
    if (g.type === 'line') {
      const a = project(g.a), b = project(g.b);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (g.type === 'arc') {
      const c = project(g.c);
      const r = Math.max(0.5, radiusPx(project, g.c, g.r));
      let a1 = g.a1, a2 = g.a2;
      if (g.ccw) { while (a2 <= a1) a2 += Math.PI * 2; }
      else { while (a2 >= a1) a2 -= Math.PI * 2; }
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, -a1, -a2, !g.ccw);
      ctx.stroke();
    } else if (g.type === 'circle') {
      const c = project(g.c);
      const r = Math.max(0.5, radiusPx(project, g.c, g.r));
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (g.type === 'poly') {
      const pts = g.pts.map(project);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Красная подсветка УДАЛЯЕМОЙ части при обрезке (solidcraft/FluidCAD:
 * удаляемое показывают красным ДО подтверждения; БАЗИС §9.2.14 — обрезка
 * «по границе», остаётся часть, указанная кликом).
 *
 * @param {Array<Array<{x,y}>>} parts ломаные удаляемых кусков (мировые координаты)
 */
export function drawTrimGhost(ctx, project, parts) {
  if (!parts || !parts.length) return;
  ctx.save();
  ctx.strokeStyle = OVERLAY_COLORS.conflict;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = 0.72;
  ctx.setLineDash([6, 4]);
  for (const pts of parts) {
    if (!pts || pts.length < 2) continue;
    ctx.beginPath();
    const p0 = project(pts[0]);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const p = project(pts[i]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Фантом продления (solidcraft preview): куда растянется конец элемента.
 * @param {{ext:Array<{x,y}>}} ghost
 */
export function drawExtendGhost(ctx, project, ghost) {
  if (!ghost || !ghost.ext || ghost.ext.length < 2) return;
  ctx.save();
  ctx.strokeStyle = OVERLAY_COLORS.accent;
  ctx.lineWidth = 1.1;
  ctx.globalAlpha = 0.62;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  const a = project(ghost.ext[0]), b = project(ghost.ext[1]);
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Маркеры отрезков solidcraft:
 *  • буква H / V в середине осевого отрезка — «отрезок горизонтален/вертикален»
 *    (solidcraft рисует глиф ограничения у линии; здесь — у середины);
 *  • кольцо середины r = 8 px — ручка середины отрезка (solidcraft: ручка
 *    середины есть только у отрезков, viewport.rs:6093-6097).
 * @param {object} sk модель скетча
 * @param {Set<number>} [selected] выделенные сущности
 */
export function drawSegmentMarkers(ctx, project, sk, opts = {}) {
  const selected = opts.selected || new Set();
  const ents = (sk.entities || []).filter(e => e.type === 'line');
  if (!ents.length) return;
  const axisOf = e => {
    const a = opts.pointOf(sk, e.p1), b = opts.pointOf(sk, e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dy) < 1e-6 && Math.abs(dx) > 1e-6) return 'H';
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) > 1e-6) return 'V';
    return null;
  };
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = monoFont(9);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const e of ents) {
    if (opts.onlySelected !== false && !selected.has(e.id)) continue;
    const a = opts.pointOf(sk, e.p1), b = opts.pointOf(sk, e.p2);
    if (!a || !b) continue;
    const m = project({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    if (!isFinite(m.x) || !isFinite(m.y)) continue;
    // кольцо середины (ручка середины отрезка)
    ctx.strokeStyle = selected.has(e.id) ? OVERLAY_COLORS.accent : OVERLAY_COLORS.sub;
    ctx.lineWidth = 1;
    ctx.globalAlpha = selected.has(e.id) ? 0.9 : 0.4;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 5, 0, Math.PI * 2);
    ctx.stroke();
    // буква оси — только у отрезка, который виден целиком (не режем краем)
    const ax = axisOf(e);
    if (ax) {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = selected.has(e.id) ? OVERLAY_COLORS.accent : OVERLAY_COLORS.sub;
      ctx.fillText(ax, m.x, m.y);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/**
 * Бейдж активного инструмента у курсора (solidcraft: crates/ui-egui/src/tool_cursor.rs —
 * значок команды над и справа от курсора; у нас — название инструмента).
 * @param {{x:number,y:number}} at экранная точка курсора
 * @param {string} text название инструмента
 */
export function drawToolBadge(ctx, at, text) {
  if (!at || !text) return;
  ctx.save();
  ctx.font = '500 10px ' + tok('--rcad-font-ui', 'sans-serif');
  const w = ctx.measureText(text).width;
  const x = at.x + 14, y = at.y - 30;
  ctx.globalAlpha = 0.86;
  ctx.fillStyle = tok('--rcad-canvas', '#10141a');
  ctx.strokeStyle = OVERLAY_COLORS.sub;
  ctx.lineWidth = 1;
  const rr = (px, py, w2, h2, r) => {
    ctx.beginPath();
    ctx.moveTo(px + r, py);
    ctx.arcTo(px + w2, py, px + w2, py + h2, r);
    ctx.arcTo(px + w2, py + h2, px, py + h2, r);
    ctx.arcTo(px, py + h2, px, py, r);
    ctx.arcTo(px, py, px + w2, py, r);
    ctx.closePath();
  };
  rr(x, y, w + 12, 18, 4);
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = OVERLAY_COLORS.accent;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + 9);
  ctx.restore();
}

/**
 * Оверлеи скетча целиком: глифы, размеры, привязки, фантомы, маркеры.
 *
 * Вынесено из src/sketch/ui.js (П4 «Фасады»): модуль рисует сам, ui.js передаёт
 * состояние редактора. Порядок отрисовки и условия показа — как были в ui.js.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} o состояние:
 *   sk            — модель скетча;
 *   project       — мировая точка → экран;
 *   state         — состояние редактора (sel, snap, фантомы, курсор, инструмент);
 *   conflicts     — конфликты решения (для глифов);
 *   toolTitle     — название активного инструмента;
 *   snapLabel     — подпись типа привязки;
 *   snapBase      — () => точка привязки или null (для полярной подсказки);
 *   polarLabel    — (угол) => подпись угла;
 *   pointOf       — (id) => точка по id (маркеры отрезков);
 *   tangentCircle — (линии, курсор) => окружность|null (касание к трём сторонам).
 */
export function drawSketchOverlays(ctx, o = {}) {
  const { sk, project, state } = o;
  if (!ctx || !sk || !state) return;

  drawGlyphs(ctx, sk, project, {
    conflicts: o.conflicts || [],
    show: c => state.showConstr || state.sel.size > 0 || c.type === 'fixPoint'
  });

  /* рамка выделения (лево→право — «в окне», право→лево — «через») */
  if (state.selBox) {
    const a = project({ x: state.selBox.x0, y: state.selBox.y0 });
    const b = project({ x: state.selBox.x1, y: state.selBox.y1 });
    const crossing = b.x < a.x;
    const theme = o.theme || {};
    ctx.save();
    ctx.setLineDash(crossing ? [4, 4] : []);
    ctx.strokeStyle = theme.preview || OVERLAY_COLORS.accent;
    ctx.fillStyle = theme.preview || OVERLAY_COLORS.accent;
    ctx.globalAlpha = 0.08;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    ctx.restore();
  }

  /* окно «резиновой нити» — тем же акцентом, что и остальная геометрия */
  if (state.rubber && state.rubber.live) {
    const L = state.rubber.live;
    const a = project({ x: L.x0, y: L.y0 }), b = project({ x: L.x1, y: L.y1 });
    ctx.save();
    const theme = o.theme || {};
    ctx.setLineDash([]);
    ctx.strokeStyle = theme.preview || OVERLAY_COLORS.accent;
    ctx.fillStyle = theme.preview || OVERLAY_COLORS.accent;
    ctx.globalAlpha = 0.1;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    ctx.restore();
  }

  drawDimensions(ctx, sk, project, { active: state.activeDim });
  drawParamDims(ctx, sk, project, { active: state.activeDim, selected: state.sel });
  drawAutoDims(ctx, (sk.dims || []).filter(d => d && d.auto), project, { selected: state.sel, style: dimStyleOf(sk) });
  drawSnapIndicator(ctx, project, state.snap, { label: state.snap ? (o.snapLabel || '') : '' });

  /* Фантом modify-операции (solidcraft preview.rs:875-899). */
  if (state.modGhost) drawModGhost(ctx, project, state.modGhost);
  /* Удаляемая часть при обрезке — красным (solidcraft/FluidCAD). */
  if (state.trimGhost) drawTrimGhost(ctx, project, state.trimGhost);
  /* Фантом продления (solidcraft preview). */
  if (state.extendGhost) drawExtendGhost(ctx, project, state.extendGhost);
  /* Фантом окружности, касательной к трём сторонам: курсор выбирает решение. */
  if (state.tan3 && state.tan3.lines.length === 3 && o.tangentCircle) {
    const c3 = o.tangentCircle(state.tan3.lines, state.cursor);
    if (c3) drawModGhost(ctx, project, [{ type: 'circle', c: { x: c3.x, y: c3.y }, r: c3.r }]);
  }
  /* Маркеры отрезков solidcraft: буква H/V в середине и кольцо середины r = 8. */
  drawSegmentMarkers(ctx, project, sk, { selected: state.sel, pointOf: o.pointOf });
  /* Бейдж активного инструмента у курсора (solidcraft tool_cursor.rs). */
  if (state.tool && state.tool !== 'select' && state.cursor) {
    drawToolBadge(ctx, project(state.cursor), o.toolTitle || state.tool);
  }
  /* Пунктирные направляющие выравнивания (solidcraft: штрих 5/4, толщина 1). */
  drawSnapGuides(ctx, project, state.snap && state.snap.guides);
  /* Луч-подсказка полярного отслеживания: видно, к какому углу тянется курсор. */
  if (state.snap && state.snap.kind === 'polar' && state.snap.ang != null && o.snapBase) {
    const pb = o.snapBase();
    if (pb) {
      const len = Math.hypot(state.snap.x - pb.x, state.snap.y - pb.y);
      drawPolarGuide(ctx, project, pb, state.snap.ang, len, { label: o.polarLabel ? o.polarLabel(state.snap.ang) : '' });
    }
  }
  /* Предпросмотр «Разбить элемент 2 точками»: удаляемая часть, точки. */
  if (state.split2 && state.split2.preview) {
    drawSplitPreview(ctx, project, state.split2.preview);
  }
}
