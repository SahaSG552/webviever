// optools.js — operation-tool ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, четвёртый инкремент):
// edge, offset, union/subtract/intersect, fillet, loop.
//
// createOpToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleOpTool(ev, raw, p, s) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// Поведение не меняется: state.offset/pick/fillet/buttEid/edgeMat/edgeThick/
// edgeWidth/edgeAllow/edgeClip/edgeOver, выбор boolean operation,
// edge-параметры, offset-параметры, fillet-параметры, loop-выбор,
// cmd.param callbacks, solveNow/hist/draw/refreshPanel/toast/fail и правило
// стороны сохранены. `return` из downInner заменён на `return true`
// (ветка отработала).
//
// sk — let хоста, читается через deps.getSk() в месте использования
// (offset/boolean/loop читают loopsOf(sk), boolean — applyBoolean(sk, …)
// внутри withDimRebind) — избегаем staleness и TDZ-проблем.
// state/cmd — const хоста, передаются по ссылке.
// Host-функции (pickEntity, fail, draw, toast, refreshPanel, clearNonDriving,
// solveNow, livePanel, commitButts, setupOffsetParams, updateOffsetPreview,
// commitOffset, withDimRebind, filletCandidates, filletCornerPoint,
// setupFilletParams, commitFillet, filletOpts) — function declarations хоста
// (hoisted) или const, объявленные до вызова фабрики; передаются по ссылке.
// Импорты хоста (pickEdgeAt, facesOfPanel, buttAt, removeButt, assignButt —
// edgeband/contours; loopsOf, applyBoolean — geomarea) передаются по ссылке.
// `s` (сnapPoint результата downInner) нужен fillet-ветке: filletCandidates(s, raw).

/**
 * Создать обработчик operation-tool веток downInner
 * (edge/offset/union/subtract/intersect/fillet/loop).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd панель параметров (set, paramValue)
 * @param {Function} deps.getSk getter текущего скетча (sk — let хоста)
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.toast всплывающее сообщение
 * @param {Function} deps.refreshPanel обновить панель
 * @param {Function} deps.clearNonDriving сброс ведущих constrain
 * @param {Function} deps.solveNow пересчёт решателя
 * @param {Function} deps.livePanel живая панель (kontur + butts)
 * @param {Function} deps.commitButts фиксация кромок вместе с источниками рёбер
 * @param {Function} deps.pickEdgeAt ребро контура под курсором (edgeband)
 * @param {Function} deps.facesOfPanel грани панели (contours)
 * @param {Function} deps.buttAt кромка на ребре (edgeband)
 * @param {Function} deps.removeButt снятие кромки (edgeband)
 * @param {Function} deps.assignButt назначение кромки (edgeband)
 * @param {Function} deps.loopsOf контуры скетча (geomarea)
 * @param {Function} deps.applyBoolean булева операция над контурами (geomarea)
 * @param {Function} deps.setupOffsetParams панель параметров offset
 * @param {Function} deps.updateOffsetPreview предпросмотр offset
 * @param {Function} deps.commitOffset фиксация offset
 * @param {Function} deps.withDimRebind обёртка с перепривязкой размеров
 * @param {Function} deps.filletCandidates кандидаты сопряжения (отрезок/вершина)
 * @param {Function} deps.filletCornerPoint точка угла по паре элементов
 * @param {Function} deps.setupFilletParams панель параметров fillet
 * @param {Function} deps.commitFillet фиксация сопряжения
 * @param {Function} deps.filletOpts опции fillet из состояния
 * @returns {(ev: object, raw: object, p: object, s: object) => boolean} handleOpTool(ev, raw, p, s)
 */
export function createOpToolsHandler(deps) {
  const {
    state, cmd,
    getSk,
    pickEntity, fail, draw, toast, refreshPanel, clearNonDriving, solveNow,
    livePanel, commitButts,
    pickEdgeAt, facesOfPanel, buttAt, removeButt, assignButt,
    loopsOf, applyBoolean,
    setupOffsetParams, updateOffsetPreview, commitOffset,
    withDimRebind,
    filletCandidates, filletCornerPoint, setupFilletParams, commitFillet, filletOpts,
  } = deps;

  return function handleOpTool(ev, raw, p, s) {
    /* КРОМКА (облицовка): назначение и снятие на ребре контура детали.
       Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и ребру
       этой грани — см. §33. Клик по ребру без кромки — назначить; клик по
       ребру с кромкой — снять.
       GHOST-PREVIEW: уже реализован — hoverEdge подсвечивает ребро под
       курсором в pointer.js (move handler, state.tool === 'edge'). */
    if (state.tool === 'edge') {
      const lp = livePanel();
      const elems = lp.contour.elems;
      const idx = pickEdgeAt(elems, raw, 14);
      if (idx < 0) { toast('Укажите ребро контура для кромки'); draw(); return true; }
      // грань, к которой относится ребро
      let cutIndex = -1;
      for (const f of facesOfPanel(lp)) {
        if (f.idx.indexOf(idx) >= 0) { cutIndex = f.cutIndex; break; }
      }
      const has = buttAt(lp, idx, cutIndex);
      const prevButts = (lp.butts || []).map(x => ({ ...x }));
      const prevSrc = (state.buttEid || []).slice();
      if (has) {
        removeButt(lp, idx, cutIndex);
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка снята с ребра', 'ok');
      } else {
        const mat = state.edgeMat || 'Кромка 1×19';
        const nb = assignButt(lp, elems, idx, {
          mat,
          sign: state.edgeSign || mat,
          matArt: state.edgeMatArt || mat,
          thick: state.edgeThick || 1, width: state.edgeWidth || 19,
          allow: state.edgeAllow != null ? state.edgeAllow : 1,
          clip: state.edgeClip !== false,
          over: state.edgeOver != null ? state.edgeOver : 0
        }, cutIndex);
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка назначена: ' + (nb ? nb.len + ' мм' : ''), 'ok');
      }
      draw();
      return true;
    }

    /* «Эквидистанта» (БАЗИС §12.4): выбираем контур, задаём расстояние (Dl),
       сторону — курсором, строим кликом. Направление: «Свободное» —
       перпендикулярно контуру (БАЗИС/FluidCAD), «По X»/«По Y» — сдвиг вдоль
       координаты (наше расширение; в БАЗИС это «Сдвиг» с полями Dx/Dy). */
    if (state.tool === 'offset') {
      const O = state.offset || (state.offset = { idx: -1, dist: 10, mode: 'free', corners: 'round' });
      if (O.idx < 0) {
        /* P2-2: клик по холсту начинает НОВОЕ смещение — сбрасываем
           комммитнутое, чтобы панель вернулась в режим нового построения. */
        state.offsetCommitted = null;
        const e = pickEntity(raw);
        const loops = loopsOf(getSk());
        const idx = e ? loops.findIndex(l => l.entities.some(x => x.id === e.id)) : -1;
        if (idx < 0) { toast('Смещение: выберите контур'); draw(); return true; }
        O.idx = idx;
        setupOffsetParams();
        cmd.set(1, 'Ведите мышь — сторона смещения; клик — построить');
        updateOffsetPreview(raw);
        draw(); return true;
      }
      commitOffset();
      return true;
    }

    /* --- булевы операции над контурами: клик по первому, клик по второму ---
       Подсказки шагов — cmd.set (тексты из TOOL_INFO tools.js: у subtract
       второй шаг свой — 'Укажите контур, который вычитается'); toast — только
       ошибки и подтверждения. */
    if (state.tool === 'union' || state.tool === 'subtract' || state.tool === 'intersect') {
      const e = pickEntity(raw);
      const loops = loopsOf(getSk());
      const idx = e ? loops.findIndex(l => l.entities.some(x => x.id === e.id)) : -1;
      if (idx < 0) { toast('Выберите контур (клик по его линии)'); draw(); return true; }
      if (state.pick == null) {
        state.pick = idx;
        cmd.set(1);   // второй контур (TOOL_INFO, шаг 1)
        draw();
        return true;
      }
      const a = state.pick, b = idx;
      state.pick = null;
      if (a === b) { cmd.set(0); toast('Нужны два разных контура'); draw(); return true; }
      const op = state.tool === 'union' ? 'union' : state.tool === 'subtract' ? 'difference' : 'intersection';
      const { res, rb } = withDimRebind(() => applyBoolean(getSk(), a, b, op));
      if (!res.ok) { cmd.set(0); toast('Операция не удалась: ' + res.error); draw(); return true; }
      clearNonDriving();
      solveNow(); draw(); refreshPanel();
      cmd.set(0);   // state.pick сброшен — следующий клик снова первый контур
      if (rb.rebound) toast('Размеры перепривязаны: ' + rb.rebound, 'ok');
      return true;
    }

    /* --- скругление угла: клик по вершине контура --- */
    if (state.tool === 'fillet') {
      /* Сопряжение (БАЗИС §9.2.13): выбираются ДВА элемента — можно указать
         вершину угла (тогда берутся два смежных отрезка контура) или сами
         отрезки; далее задаётся радиус — курсором (предпросмотр дуги) или
         числом в панели параметров. */
      const F = state.fillet || (state.fillet = { ids: [], side: 'in', mode: 'both', which: 'a' });
      if (F.ids.length < 2) {
        /* P2-2: клик по холсту начинает НОВОЕ скругление — сбрасываем
           комммитнутое, чтобы панель вернулась в режим нового построения. */
        state.filletCommitted = null;
        const cand = filletCandidates(s, raw);
        if (!cand.length) {
          fail('Укажите отрезок или вершину угла контура');
          draw(); return true;
        }
        // вершина угла сразу даёт оба элемента; иначе копим по одному
        if (cand.length === 2) F.ids = cand;
        else F.ids.push(cand[0]);
        if (F.ids.length === 1) {
          cmd.set(1, 'Укажите второй элемент для сопряжения');
        } else {
          setupFilletParams();
          cmd.set(2, 'Задайте радиус (R): ведите мышь или введите значение и Enter');
        }
        draw(); return true;
      }
      // радиус курсором (от угла до курсора) — предпросмотр и подтверждение
      const c0 = filletCornerPoint(F.ids);
      const r = c0 ? Math.max(0.5, Math.hypot(p.x - c0.x, p.y - c0.y)) : 0;
      if (r < 0.5) { draw(); return true; }
      cmd.paramValue(r.toFixed(2), 'R');
      commitFillet(F.ids, r, filletOpts());
      return true;
    }

    /* --- выбор контура целиком (solidcraft: entity list)
       Контур детали переносится/копируется/отражается ГРУППОЙ: сначала
       выбираем контур целиком, потом — операция над выборкой. Размеры контура
       переезжают вместе с ним (см. rebuildDims).
       GHOST-PREVIEW: не требуется. LOOP — операция ВЫБОРА, а не создания:
       клик выделяет контур, результат виден через существующую подсветку
       выделения (state.sel). Ghost результата «создания» не имеет смысла. */
    if (state.tool === 'loop') {
      const e = pickEntity(raw);
      const loops = loopsOf(getSk());
      const L = e ? loops.find(l => l.entities.some(x => x.id === e.id)) : null;
      if (!L) { toast('Кликните по ребру контура'); draw(); return true; }
      const ids = L.entities.map(x => x.id);
      if (!ev.shiftKey) state.sel = new Set(ids);
      else for (const id of ids) state.sel.add(id);
      state.selGranular = false;
      cmd.set(0, 'Контур выбран: рёбер ' + ids.length + ' — «Перемещение», «Зеркало», «Копия»');
      toast('Контур выбран: ' + ids.length + ' рёбер', 'ok');
      draw(); refreshPanel();
      return true;
    }

    return false;
  };
}
