import * as M from '../model.js';

/**
 * Глифы ограничений — маленькие знаки у места приложения, как в rcad.
 * Рисуются в экранных координатах (масштаб фиксированный, независимо от зума).
 *
 * Цвета читаются из токенов темы в момент рисования (canvas не понимает
 * CSS-переменные); литеральные фолбэки — только до первой загрузки CSS,
 * как в src/sketch/ui/overlays.js → OVERLAY_COLORS.
 */

function tok(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

const R = 4.2;          // базовый размер глифа, px
const S = R / 4.2;      // масштаб под геометрию глифа

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function circ(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

function dot(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function poly(ctx, pts, close = false) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
  ctx.stroke();
}

/** Знаки ограничений. Каждый рисуется в точке (x, y) — экранные координаты. */
export const GLYPH = {
  coincident(ctx, x, y) {
    circ(ctx, x, y, R);
    dot(ctx, x, y, 1.1);
  },
  horizontal(ctx, x, y) {
    line(ctx, x - R, y, x + R, y);
    line(ctx, x - R, y - R * 0.6, x - R, y + R * 0.6);
    line(ctx, x + R, y - R * 0.6, x + R, y + R * 0.6);
  },
  vertical(ctx, x, y) {
    line(ctx, x, y - R, x, y + R);
    line(ctx, x - R * 0.6, y - R, x + R * 0.6, y - R);
    line(ctx, x - R * 0.6, y + R, x + R * 0.6, y + R);
  },
  parallel(ctx, x, y) {
    line(ctx, x - R, y + R, x - R * 0.2, y - R);
    line(ctx, x + R * 0.2, y + R, x + R, y - R);
  },
  perpendicular(ctx, x, y) {
    line(ctx, x - R, y + R * 0.4, x + R, y + R * 0.4);
    line(ctx, x - R * 0.4, y - R, x - R * 0.4, y + R);
  },
  tangent(ctx, x, y) {
    ctx.beginPath();
    ctx.arc(x + R * 0.5, y, R * 0.9, Math.PI * 0.55, Math.PI * 1.45);
    ctx.stroke();
    line(ctx, x - R, y - R * 0.9, x - R, y + R * 0.9);
  },
  concentric(ctx, x, y) {
    circ(ctx, x, y, R);
    circ(ctx, x, y, R * 0.45);
  },
  equal(ctx, x, y) {
    line(ctx, x - R, y - R * 0.4, x + R, y - R * 0.4);
    line(ctx, x - R, y + R * 0.4, x + R, y + R * 0.4);
  },
  equalRadius(ctx, x, y) {
    line(ctx, x - R * 0.3, y - R * 0.4, x + R, y - R * 0.4);
    line(ctx, x - R * 0.3, y + R * 0.4, x + R, y + R * 0.4);
    circ(ctx, x - R * 0.8, y, R * 0.5);
  },
  midpoint(ctx, x, y) {
    line(ctx, x - R, y + R * 0.6, x + R, y + R * 0.6);
    poly(ctx, [[x, y - R * 0.6], [x + R * 0.6, y + R * 0.2], [x - R * 0.6, y + R * 0.2]], true);
  },
  symmetric(ctx, x, y) {
    ctx.save();
    ctx.setLineDash([2, 2]);
    line(ctx, x, y - R, x, y + R);
    ctx.restore();
    poly(ctx, [[x - R, y], [x - R * 0.3, y - R * 0.5], [x - R * 0.3, y + R * 0.5]], true);
    poly(ctx, [[x + R, y], [x + R * 0.3, y - R * 0.5], [x + R * 0.3, y + R * 0.5]], true);
  },
  collinear(ctx, x, y) {
    ctx.save();
    ctx.setLineDash([2, 2]);
    line(ctx, x - R, y, x + R, y);
    ctx.restore();
    dot(ctx, x, y, 1.1);
  },
  fixPoint(ctx, x, y) {
    poly(ctx, [[x, y - R], [x + R, y], [x, y + R], [x - R, y]], true);
  },
  pointOnLine(ctx, x, y) {
    circ(ctx, x, y, R * 0.8);
    dot(ctx, x, y, 1.1);
  },
  pointOnCircle(ctx, x, y) {
    circ(ctx, x, y, R * 0.8);
    dot(ctx, x, y, 1.1);
  }
};

/** Глиф по типу ограничения; неизвестный тип — точка. */
export function glyphFor(type) {
  return GLYPH[type] || ((ctx, x, y) => dot(ctx, x, y, 1.4));
}

/**
 * Якорь глифа в координатах скетча: куда «привязан» знак.
 */
export function constraintAnchor(sk, c) {
  const refs = c.refs || [];
  const pts = [];
  const ents = [];
  for (const r of refs) {
    const pid = M.refPointId(r);
    if (pid != null) {
      const p = M.pointOf(sk, pid);
      if (p) pts.push(p);
      continue;
    }
    const eid = M.refEntityId(r);
    const e = eid != null ? M.entityOf(sk, eid) : null;
    if (e) ents.push(e);
  }
  if (pts.length >= 2) return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
  for (const e of ents) {
    const ends = M.entityEnds(sk, e);
    if (ends) return ends.mid;
  }
  return null;
}

/**
 * Рисует глифы ограничений на холсте.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} sk модель скетча
 * @param {(p:{x:number,y:number}) => {x:number,y:number}} project
 * @param {{conflicts?: string[], show?: (c:object) => boolean, selected?: Set<number>, ink?: string, conflictInk?: string, sub?: string, selectedInk?: string}} [opts]
 */
export function drawConstraintGlyphs(ctx, sk, project, opts = {}) {
  const {
    conflicts = [],
    show = () => true,
    selected = new Set(),
    ink = tok('--rcad-ink-2', '#9aa3b0'),
    conflictInk = tok('--bv-danger', '#ff6b6b'),
    sub = tok('--rcad-ink-3', '#858e9d'),
    selectedInk = tok('--bv-accent', '#4a90d9')
  } = opts;

  const conflictSet = new Set(conflicts.map(String));

  ctx.save();
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const c of sk.constraints || []) {
    if (!show(c)) continue;
    const a = constraintAnchor(sk, c);
    if (!a) continue;
    const s = project(a);
    const isConflict = conflictSet.has(String(c.id));
    const isSel = selected.has(c.id);
    const draw = glyphFor(c.type);

    ctx.save();
    ctx.translate(s.x, s.y);
    // подложка, чтобы глиф читался поверх линий чертежа (нейтральный серый — не зависит от темы)
    ctx.beginPath();
    ctx.arc(0, 0, R + 2.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(124, 128, 136, 0.32)';
    ctx.fill();
    ctx.strokeStyle = isConflict ? conflictInk : (isSel ? selectedInk : ink);
    ctx.fillStyle = isConflict ? conflictInk : (isSel ? selectedInk : ink);
    draw(ctx, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
