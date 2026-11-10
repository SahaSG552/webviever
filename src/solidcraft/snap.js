// src/solidcraft/snap.js — ПОРТ снаппинга solidcraft.
//
// Оригинал: crates/ui-egui/src/drag_snap.rs.
//
// Смысл: переносимая точка «прилипает» к другим точкам эскиза, к серединам
// отрезков, к кривым, а также ВЫРАВНИВАЕТСЯ (по горизонтали/вертикали) с
// другими точками — с пунктирной направляющей. Пороги — в пикселях экрана:
// точка 8 px, кривая 6 px, выравнивание 6 px.
//
// Приоритет (как в оригинале): точка → середина → кривая → выравнивание.
// При отпускании: точка ⇒ совпадение, середина ⇒ середина, на кривой ⇒
// совпадение с кривой; выравнивание ограничения не ставит.
//
// Модуль НЕ зависит от модели эскиза вьювера: вход — плоский список
// кандидатов, который собирает вызывающий код (так же, как в solidcraft
// движок отдаёт список точек/кривых эскиза).

/** Пороги захвата в пикселях экрана (solidcraft: POINT_PX/CURVE_PX/ALIGN_PX). */
export const SNAP_PX = { point: 8, curve: 6, align: 6 };

/** Подпись захвата (solidcraft: Snap::label). */
export function snapLabel(kind) {
  if (kind === 'point') return 'Pt';
  if (kind === 'mid') return 'Mid';
  if (kind === 'on') return 'On';
  return '';
}

/**
 * Найти лучший захват для переносимых точек.
 *
 * @param {object} sk кандидаты:
 *   points — [{id, pos:[x,y]}]
 *   lines  — [{id, a:id точки, b:id точки}]           (середины отрезков)
 *   curves — [{id, points?:[id точки], dist:(p)=>мм, project:(p)=>[x,y]}]
 * @param {Array} moving [{id, pos:[x,y]}] — переносимые точки (уже с курсором)
 * @param {Set|Array} exclude — точки, которые двигаются вместе с переносом
 *   (сами не являются целью)
 * @param {number} mmPx — миллиметров на пиксель (порог в мм = px·mmPx)
 * @returns {null|{kind, at, offset, target, guides, label, point}}
 */
export function findSnap(sk, moving, exclude, mmPx) {
  if (!sk || !moving || !moving.length) return null;
  if (!(mmPx > 0) || !isFinite(mmPx)) return null;
  const ex = exclude instanceof Set ? exclude : new Set(exclude || []);
  const points = (sk.points || []).filter((p) => !ex.has(p.id));
  const byId = new Map((sk.points || []).map((p) => [p.id, p]));
  const lines = (sk.lines || []).filter((l) => !ex.has(l.a) && !ex.has(l.b));
  const curves = (sk.curves || []).filter((c) => !(c.points || []).some((p) => ex.has(p)));

  let best = null;
  const offer = (d, snap) => { if (!best || d < best.d) best = { d, snap }; };

  // 1. точки
  for (const mv of moving) {
    for (const t of points) {
      const d = dist(mv.pos, t.pos);
      if (d < SNAP_PX.point * mmPx) {
        offer(d, {
          kind: 'point', at: [t.pos[0], t.pos[1]],
          offset: [t.pos[0] - mv.pos[0], t.pos[1] - mv.pos[1]],
          target: t.id, guides: [], point: mv.id,
        });
      }
    }
  }
  if (!best) {
    // 2. середины отрезков
    for (const mv of moving) {
      for (const l of lines) {
        const a = byId.get(l.a), b = byId.get(l.b);
        if (!a || !b) continue;
        const m = [(a.pos[0] + b.pos[0]) / 2, (a.pos[1] + b.pos[1]) / 2];
        const d = dist(mv.pos, m);
        if (d < SNAP_PX.point * mmPx) {
          offer(d, {
            kind: 'mid', at: m,
            offset: [m[0] - mv.pos[0], m[1] - mv.pos[1]],
            target: l.id, guides: [], point: mv.id,
          });
        }
      }
    }
  }
  if (!best) {
    // 3. кривые (проекция на кривую)
    for (const mv of moving) {
      for (const c of curves) {
        if (typeof c.dist !== 'function') continue;
        const d = c.dist(mv.pos);
        if (d < SNAP_PX.curve * mmPx) {
          const q = typeof c.project === 'function' ? c.project(mv.pos) : mv.pos;
          offer(d, {
            kind: 'on', at: [q[0], q[1]],
            offset: [q[0] - mv.pos[0], q[1] - mv.pos[1]],
            target: c.id, guides: [], point: mv.id,
          });
        }
      }
    }
  }
  if (best) return finish(best.snap);

  // 4. выравнивание: ближайшее по горизонтали и ближайшее по вертикали
  return findAlign(sk, moving, exclude, mmPx);
}

/**
 * Только шаг «выравнивание» — вынесен из findSolidcraft, чтобы 2D-редактор
 * мог звать его отдельно: у нас объектные привязки богаче (БАЗИС: вершина,
 * конец, середина, центр, квадрант, пересечение, ближайшая точка, орто,
 * полярная), и выравнивание solidcraft дополняет их последним шагом.
 *
 * @param {object} sk кандидаты (см. findSnap)
 * @param {Array} moving переносимые точки
 * @param {Set|Array} exclude исключённые точки
 * @param {number} mmPx миллиметров на пиксель
 * @returns {null|{kind, at, offset, target, guides, label, point}}
 */
export function findAlign(sk, moving, exclude, mmPx) {
  if (!sk || !moving || !moving.length) return null;
  if (!(mmPx > 0) || !isFinite(mmPx)) return null;
  const ex = exclude instanceof Set ? exclude : new Set(exclude || []);
  const points = (sk.points || []).filter((p) => !ex.has(p.id));
  const tol = SNAP_PX.align * mmPx;
  let hx = null, vy = null;
  for (const mv of moving) {
    for (const t of points) {
      const dy = Math.abs(mv.pos[1] - t.pos[1]);
      const dx = Math.abs(mv.pos[0] - t.pos[0]);
      if (dy < tol && dx > tol && (!hx || dy < hx.d)) hx = { d: dy, mv, t };
      if (dx < tol && dy > tol && (!vy || dx < vy.d)) vy = { d: dx, mv, t };
    }
  }
  const offset = [0, 0];
  const guides = [];
  let point = null;
  if (hx) {
    offset[1] = hx.t.pos[1] - hx.mv.pos[1];
    point = hx.mv.id;
    guides.push([hx.t.pos, [hx.mv.pos[0], hx.t.pos[1]]]);
  }
  if (vy) {
    offset[0] = vy.t.pos[0] - vy.mv.pos[0];
    if (!point) point = vy.mv.id;
    guides.push([vy.t.pos, [vy.t.pos[0], vy.mv.pos[1]]]);
  }
  if (!point) return null;
  const mv = moving.find((m) => m.id === point) || moving[0];
  const at = [mv.pos[0] + offset[0], mv.pos[1] + offset[1]];
  // направляющие заканчиваются в снапнутой точке
  for (const g of guides) {
    if (Math.abs(g[0][1] - g[1][1]) < 1e-12) g[1] = [at[0], g[0][1]];
    else g[1] = [g[0][0], at[1]];
  }
  return finish({
    kind: 'align', at, offset, target: null, guides, point,
  });
}

function finish(snap) {
  snap.label = snapLabel(snap.kind);
  return snap;
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/**
 * Ограничение, которое ставится при отпускании (solidcraft: drag_snap::release).
 * @returns {null|{cmd:string, params:object}}
 */
export function releaseConstraint(snap) {
  if (!snap) return null;
  if (snap.kind === 'point') return { cmd: 'coincident', params: { a: snap.point, b: snap.target } };
  if (snap.kind === 'mid') return { cmd: 'midpoint', params: { point: snap.point, line: snap.target } };
  if (snap.kind === 'on') return { cmd: 'coincident', params: { a: snap.point, b: snap.target } };
  return null;   // выравнивание ограничения не ставит
}
