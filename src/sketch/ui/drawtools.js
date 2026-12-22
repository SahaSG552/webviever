// drawtools.js — drawing-tool ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, первый инкремент):
// circle2tan/circle3tan, ellipse, arcTan/arc (arc2pt/arc3pt/arcC), slot, polygon.
//
// createDrawToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleDrawTool(raw, p) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// Поведение не меняется: тела веток идентичны inline-версиям — state.tmp,
// state.variant, state.tan3/state.arcSlot/state.arcRadius, cmd.param/colbacks,
// FAM geometry, draw/fail и правило стороны сохранены. `return` из downInner
// заменён на `return true` (ветка отработала); fall-through слота/полигона
// (tmp.length ≥ 2) сохранён — ветка не срабатывает, handler возвращает false.
//
// state — const хоста, передаётся по ссылке (mutable-поля читаются напрямую,
// как в inline-версии). raw/p — точки клика, параметры вызова downInner.
//Host-функции (pickEntity, lineOf, commit*, parse*) — function declarations
// хоста (hoisted), передаются по ссылке; TDZ-проблем нет.

/**
 * Создать обработчик drawing-tool веток downInner.
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd панель параметров (set/param/paramValue)
 * @param {object} deps.FAM факторные функции геометрии (circleTangentThree,
 *   arcThrough3, slotArc, slotOverall, slotCenterPoint, slotStadium, polygonPoints)
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.lineOf прямая сторона по id сущности
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.parseRadius разбор радиуса из панели параметров
 * @param {Function} deps.parseWH разбор полуосей «a*b» из панели параметров
 * @param {Function} deps.commitCircle2tan построение окружности к двум сторонам
 * @param {Function} deps.commitCircle3tan построение окружности к трём сторонам
 * @param {Function} deps.commitEllipse построение эллипса
 * @param {Function} deps.commitArcTan дуга, касательная к стороне
 * @param {Function} deps.commitArc3 дуга по трём точкам
 * @param {Function} deps.commitArcC дуга от центра
 * @param {Function} deps.commitArc дуга по началу, концу и радиусу
 * @param {Function} deps.commitSlot построение слота
 * @param {Function} deps.commitPolygon построение многоугольника
 * @returns {(raw: object, p: object) => boolean} handleDrawTool(raw, p)
 */
export function createDrawToolsHandler(deps) {
  const {
    state, cmd, FAM,
    pickEntity, lineOf, fail, draw,
    parseRadius, parseWH,
    commitCircle2tan, commitCircle3tan, commitEllipse, commitArcTan,
    commitArc3, commitArcC, commitArc, commitSlot, commitPolygon,
  } = deps;

  return function handleDrawTool(raw, p) {
    /* ------------------------------------------------------------------
       Геометрия: динамическое построение с параметрами.
       БАЗИС (Drawings.pdf, гл. 9.2.1–9.2.3): при вызове команды на панели
       параметров появляются поля L/H/D/R/Fi, при перемещении курсора значения
       соответствуют текущему положению; ввод + <Enter> фиксирует.
       ------------------------------------------------------------------ */
    /* окружность, касательная к двум сторонам (solidcraft circle.two_tangent) */
    if (state.tool === 'circle' && state.variant === 'circle2tan') {
      /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
      if (!state.tmp.length) state.circle2tanCommitted = null;
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return true; }
      state.tmp.push(ln);
      cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую сторону' : 'Задайте радиус (R) и Enter');
      if (state.tmp.length === 2) {
        cmd.param({ label: 'R', unit: 'мм', value: '10', onEnter: v => {
          const r = parseRadius(v);
          if (r == null || r <= 0) { fail('Нужно число — радиус окружности'); return; }
          commitCircle2tan(state.tmp, r, state.cursor);
        } });
      }
      draw(); return true;
    }
    /* окружность, касательная к трём сторонам (solidcraft circle.three_tangent) */
    if (state.tool === 'circle' && state.variant === 'circle3tan') {
      /* Решений до четырёх (вписанная и три вневписанные) — выбирает курсор,
         как в solidcraft (near). После трёх сторон — клик ставит окружность. */
      if (state.tan3 && state.tan3.lines.length === 3) {
        const c = FAM.circleTangentThree(state.tan3.lines, state.cursor);
        if (!c) { fail('Нет окружности, касательной к трём сторонам'); draw(); return true; }
        commitCircle3tan(state.tan3.lines, c);
        return true;
      }
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return true; }
      state.tmp = state.tmp || [];
      if (state.tmp.length >= 3) state.tmp = [];
      state.tmp.push(ln);
      cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую сторону'
        : 'Укажите третью сторону');
      if (state.tmp.length === 3) {
        state.tan3 = { lines: state.tmp.slice() };
        cmd.set(3, 'Укажите, какую окружность построить (курсором)');
      }
      draw(); return true;
    }

    if (state.tool === 'ellipse') {
      if (!state.tmp.length) {
        /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
        state.ellipseCommitted = null;
        state.tmp = [p];
        cmd.set(1, 'Задайте полуоси: ведите мышь или введите «a*b» и Enter');
        cmd.param({ label: 'a×b', unit: 'мм', value: '', onEnter: v => {
          const wh = parseWH(v);
          if (!wh) { fail('Нужно два числа: a*b (например 120*60)'); return; }
          const c = state.tmp[0];
          commitEllipse(c, wh.w, wh.h);
        } });
        draw(); return true;
      }
      const c = state.tmp[0];
      const rx = Math.abs(p.x - c.x), ry = Math.abs(p.y - c.y);
      if (rx < 0.5 || ry < 0.5) { draw(); return true; }
      cmd.paramValue(`${rx.toFixed(1)}×${ry.toFixed(1)}`);
      commitEllipse(c, rx, ry);
      return true;
    }
    /* дуга, касательная к стороне (solidcraft arc.tangent) */
    if (state.tool === 'arc' && state.variant === 'arcTan') {
      const e = pickEntity(raw);
      const ln = e ? lineOf(e.id) : null;
      if (!ln) { fail('Укажите прямую сторону'); draw(); return true; }
      cmd.set(1, 'Укажите конец дуги');
      commitArcTan(ln, p);
      return true;
    }

    if (state.tool === 'arc') {
      const AV = state.variant || 'arc2pt';
      if (AV === 'arc3pt') {
        // дуга по трём точкам — AutoCAD ARC 3P
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую точку дуги'
          : state.tmp.length === 2 ? 'Укажите третью точку дуги' : '');
        if (state.tmp.length === 3) commitArc3(state.tmp[0], state.tmp[1], state.tmp[2]);
        draw(); return true;
      }
      if (AV === 'arcC') {
        // дуга от центра — AutoCAD ARC ‹C› (центр → начало → конец)
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите начальную точку дуги' : 'Укажите конечную точку дуги');
          draw(); return true;
        }
        commitArcC(state.tmp[0], state.tmp[1], p);
        return true;
      }
      if (!state.tmp.length) {
        /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
        state.arcCommitted = null;
        state.tmp = [p];
        cmd.set(1, 'Задайте радиус (R): ведите мышь или введите значение и Enter');
        cmd.param({ label: 'R', unit: 'мм', value: '', onEnter: v => {
          const r = parseRadius(v);
          if (r == null) { fail('Нужно число — радиус дуги'); return; }
          state.arcRadius = r;
          cmd.paramValue(r.toFixed(2));
          cmd.set(2, 'Укажите конечную точку дуги');
        } });
        draw(); return true;
      }
      const a = state.tmp[0];
      const r = state.arcRadius || Math.hypot(p.x - a.x, p.y - a.y);
      if (r < 0.05) { draw(); return true; }
      cmd.paramValue(r.toFixed(2));
      commitArc(a, p, r);
      return true;
    }
    /* --- семейства solidcraft: слот, многоугольник, касательные --- */
    if (state.tool === 'slot') {
      /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
      if (!state.tmp.length) state.slotCommitted = null;
      const SV = state.variant || 'slotC2C';
      if (SV === 'slotArc3pt') {
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите вторую точку дуги'
          : state.tmp.length === 2 ? 'Укажите третью точку дуги' : 'Задайте ширину (W) и Enter');
        if (state.tmp.length === 3) {
          const arc = FAM.arcThrough3(state.tmp[0], state.tmp[1], state.tmp[2]);
          if (!arc) { fail('Точки лежат на одной прямой'); state.tmp = []; draw(); return true; }
          state.arcSlot = arc;
          cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
            const w = parseRadius(v);
            if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
            commitSlot(FAM.slotArc(arc.centre, arc.r, arc.a1, arc.a2, w, arc.dir),
              { variant: 'slotArc', centre: { ...arc.centre }, r: arc.r, a1: arc.a1, a2: arc.a2, dir: arc.dir, w });
          } });
        }
        draw(); return true;
      }
      if (SV === 'slotArcCenter') {
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите начало дуги' : 'Укажите конец дуги');
          draw(); return true;
        }
        const c = state.tmp[0], s = state.tmp[1];
        const r = Math.hypot(s.x - c.x, s.y - c.y);
        if (r < 0.05) { fail('Начало совпадает с центром'); return true; }
        const a1 = Math.atan2(s.y - c.y, s.x - c.x);
        cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
          const w = parseRadius(v);
          if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
          const sweep = Math.PI / 2;
          commitSlot(FAM.slotArc(c, r, a1, a1 + sweep, w, true),
            { variant: 'slotArc', centre: { x: c.x, y: c.y }, r, a1, a2: a1 + sweep, dir: true, w });
        } });
        draw(); return true;
      }
      /* слоты на прямых: центр–центр, общий размер, центр–точка */
      if (state.tmp.length < 2) {
        state.tmp.push(p);
        cmd.set(state.tmp.length, state.tmp.length === 1
          ? (SV === 'slotOverall' ? 'Укажите второй конец (общий размер)' : 'Укажите вторую точку')
          : 'Задайте ширину (W) и Enter');
        if (state.tmp.length === 2) {
          const a = state.tmp[0], b = state.tmp[1];
          cmd.param({ label: 'W', unit: 'мм', value: '10', onEnter: v => {
            const w = parseRadius(v);
            if (w == null || w <= 0) { fail('Нужно число — ширина слота'); return; }
            let g = null;
            if (SV === 'slotOverall') g = FAM.slotOverall(a, b, w);
            else if (SV === 'slotCenterPoint') g = FAM.slotCenterPoint(a, b, w);
            else g = FAM.slotStadium(a, b, w);
            commitSlot(g, { variant: SV, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, w });
          } });
        }
        draw(); return true;
      }
      // fall-through: slot с tmp.length ≥ 2 и не-arc вариантом — не обрабатываем,
      // как в inline-версии (ветка завершается без return, cascade идёт дальше).
    }
    if (state.tool === 'polygon') {
      /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
      if (!state.tmp.length) state.polygonCommitted = null;
      const PV = state.variant || 'polyInscribed';
      if (PV === 'polyEdge') {
        if (state.tmp.length < 2) {
          state.tmp.push(p);
          cmd.set(state.tmp.length, state.tmp.length === 1 ? 'Укажите второй конец стороны' : 'Задайте число сторон (N) и Enter');
          if (state.tmp.length === 2) {
            cmd.param({ label: 'N', unit: 'шт', value: '6', onEnter: v => {
              const n = parseInt(v, 10);
              if (!(n >= 3)) { fail('Число сторон — от 3'); return; }
              commitPolygon(FAM.polygonPoints('edge', { p0: state.tmp[0], p1: state.tmp[1], sides: n }),
                { kind: 'edge', p0: { ...state.tmp[0] }, p1: { ...state.tmp[1] }, n });
            } });
          }
          draw(); return true;
        }
        // fall-through: polyEdge с tmp.length ≥ 2 — как в inline-версии.
      }
      if (!state.tmp.length) {
        state.tmp = [p];
        cmd.set(1, 'Задайте радиус (R) и число сторон (N) — например «50*6» — и Enter');
        cmd.param({ label: 'R*N', unit: '', value: '50*6', onEnter: v => {
          const m = String(v).match(/(-?[0-9.]+)\s*\*\s*(-?[0-9]+)/);
          if (!m) { fail('Нужно два числа: R*N (например 50*6)'); return; }
          const r = Number(m[1]), n = parseInt(m[2], 10);
          if (!(r > 0) || !(n >= 3)) { fail('Радиус — число, сторон — от 3'); return; }
          commitPolygon(FAM.polygonPoints(PV === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
            { center: state.tmp[0], radius: r, sides: n }),
            { kind: PV === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
              center: { ...state.tmp[0] }, r, n });
        } });
        draw(); return true;
      }
      // fall-through: polygon с tmp.length ≥ 1 — как в inline-версии.
    }
    return false;
  };
}
