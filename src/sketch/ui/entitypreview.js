// entitypreview.js — ghost-превью («фантом») для entity-инструментов 2D-редактора,
// у которых state.tmp хранит НЕ точки, а сущности или стороны:
//   auxParallel/auxNormal/bisector — state.tmp = [entity] из pickEntity (geomtools.js);
//   circle2tan — state.tmp = [{lineId,a,b}, …] из lineOf (drawtools.js).
//
// Generic preview (pointer.js move) строится только когда ВСЕ записи state.tmp —
// точки (tmpAllPoints); иначе фантом запрещён (null) — оставшийся gap 2D-аудита
// (P0-3 «Главные gap'ы» #4). Эта ветка закрывает его полноценным фантомом
// результата ДО клика. Чистая функция: ничего в sk не пишет, click/commit
// не меняются — фантом использует те же чистые геометрические функции,
// что и commit (construct.js auxThrough/bisectorLines, families.js circleTangentTwo),
// поэтому показывает ровно то, что будет построено.
//
// circle3tan имеет собственный оверлей (state.tan3 → overlays.js) — здесь не дублируется.

import * as M from '../model.js';
import { lineOf, auxThrough, bisectorLines, parallelGeom } from '../construct.js';
import { circleTangentTwo } from '../families.js';

/** Полу-длина ghost-отрезка бесконечной прямой — по габариту скетча (как xline в ui.js draw). */
function ghostSpan(sk) {
  const bb = M.sketchBounds(sk);
  const w = bb.x1 - bb.x0, h = bb.y1 - bb.y0;
  const pad = Math.max(w, h, 100) * 2 + 1000;
  return Math.hypot(w + 2 * pad, h + 2 * pad);
}

/** Отрезок через p вдоль единичного d с полу-длиной span (запись для state.previewPolys). */
function linePoly(p, d, span) {
  return [
    { x: p.x - d.x * span, y: p.y - d.y * span },
    { x: p.x + d.x * span, y: p.y + d.y * span }
  ];
}

/**
 * Ghost-превью entity-инструмента по текущему state.tmp и курсору.
 *
 * @param {object} args
 * @param {object} args.sk живой скетч
 * @param {string} args.tool state.tool
 * @param {string} args.variant state.variant (|| '')
 * @param {Array} args.tmp state.tmp — сущности или стороны {lineId,a,b}, НЕ точки
 * @param {{x,y}} args.cursor курсор (привязанный, sketch coords)
 * @param {object} [args.secondEntity] сущность под курсором (bisector — второй элемент)
 * @param {number} [args.radius] радиус из панели параметров (circle2tan, поле R)
 * @param {number} [args.dist] расстояние L из панели параметров (auxParallel, поле L);
 *   та же чистая геометрия parallelGeom, что и commit (construct.parallelLines)
 * @returns {{polys: Array<Array<{x,y}>>|null, shape: object|null}|null}
 *   polys — для state.previewPolys, shape — для state.previewShape;
 *   null — фантома нет (недостаточно данных / инструмент не entity-based).
 */
export function entityToolGhost({ sk, tool, variant, tmp, cursor, secondEntity = null, radius = null, dist = null }) {
  if (!sk || !cursor || !tmp || !tmp.length) return null;

  if (tool === 'auxParallel' || tool === 'auxNormal') {
    if (tmp.length !== 1) return null;
    const l = lineOf(sk, tmp[0]);
    if (tool === 'auxParallel' && dist != null && Math.abs(dist) > 1e-9) {
      // расстояние L из поля панели — фантом показывает ровно commit parallelLines(sk, e, cursor, L)
      const geoms = parallelGeom(l, cursor, dist);
      if (!geoms.length) return null;
      const span = ghostSpan(sk);
      return { polys: geoms.map(g => linePoly(g.p, g.d, span)), shape: null };
    }
    const g = auxThrough(l, cursor, tool === 'auxNormal');
    if (!g) return null;
    return { polys: [linePoly(g.p, g.d, ghostSpan(sk))], shape: null };
  }

  if (tool === 'bisector') {
    // второй элемент выбирается КЛИКОМ по сущности — фантом показываем,
    // когда курсор наведен на него (pickEntity в pointer.js)
    if (tmp.length !== 1 || !secondEntity || secondEntity.id === tmp[0].id) return null;
    const lines = bisectorLines(lineOf(sk, tmp[0]), lineOf(sk, secondEntity));
    if (!lines.length) return null;
    const span = ghostSpan(sk);
    return { polys: lines.map(g => linePoly(g.p, g.d, span)), shape: null };
  }

  if (tool === 'circle' && variant === 'circle2tan') {
    // две стороны выбраны, радиус — из поля R панели параметров;
    // курсор выбирает решение (near), как в commitCircle2tan
    if (tmp.length !== 2 || !(radius > 1e-6)) return null;
    const c = circleTangentTwo(tmp, radius, cursor);
    if (!c) return null;
    return { polys: null, shape: { kind: 'circle', c: { x: c.x, y: c.y }, r: c.r } };
  }

  return null;   // circle3tan — свой оверлей (state.tan3); extend/dim — не entity ghost
}
