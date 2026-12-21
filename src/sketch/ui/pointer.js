// pointer.js — обработчики pointer-событий 2D-редактора (ввод-машина per-tool).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция: up(ev) → модуль).
//
// createPointerHandlers(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает объект обработчиков. Поведение не меняется:
// тело up(ev) идентично inline-версии, регистрация событий и порядок вызовов
// сохранены хостом. Живой скетч (let sk в ui.js) читается через getter
// deps.sk() в КАЖДОМ месте использования — как в inline-версии, где каждый
// reference читал живое значение (solveNow может переassign sk).
// Остальные deps — функции и константы хоста, переданные по ссылке.

/**
 * Создать обработчики pointer-событий 2D-редактора.
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {() => object} deps.sk живой скетч (let в ui.js) — читается getter'ом
 * @param {object} deps.state общее состояние 2D-редактора (const): pan, drag,
 *        selBox, snapExclude, nodeEdit, sel, selGranular
 * @param {object} deps.hist undo-стек (const)
 * @param {object} deps.M модель (namespace import)
 * @param {Function} deps.project проекция точки скетча в экранные координаты
 * @param {Function} deps.selectInBoxLocal отбор сущностей рамкой (обёртка хоста)
 * @param {Function} deps.openCtxMenuAt контекстное меню по экранным координатам
 * @param {Function} deps.snapPoints снимок позиций всех точек скетча
 * @param {Function} deps.solveNow запуск решателя
 * @param {Function} deps.conflictNames названия конфликтующих ограничений
 * @param {Function} deps.refreshSelectionInfo обновление информации о выделении
 * @param {Function} deps.toast всплывающее сообщение
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.gripsInBox узлы, попавшие в рамку
 * @param {Function} deps.gripId id узла
 * @param {Function} deps.boxSelectUnits отбор единиц рамкой
 * @param {Function} deps.isSolid признак «твёрдой» сущности
 * @param {Function} deps.applyBoxSelection применение выделения рамкой
 * @returns {{ up: (ev: PointerEvent) => void }} обработчики (up — pointerup)
 */
export function createPointerHandlers(deps) {
  const {
    state, hist, M, project, selectInBoxLocal, openCtxMenuAt,
    snapPoints, solveNow, conflictNames, refreshSelectionInfo, toast, draw,
    gripsInBox, gripId, boxSelectUnits, isSolid, applyBoxSelection,
  } = deps;

  function up(ev) {
    if (state.pan) {
      // ПКМ-клик (без перетаскивания) — контекстное меню (итерация 45);
      // ПКМ-перетаскивание — панорама (как в CAD).
      const p = state.pan;
      state.pan = null;
      if (p.btn === 2 && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) {
        openCtxMenuAt(ev.clientX, ev.clientY);
      }
      return;
    }
    if (!state.drag) return;
    if (state.drag.box) {
      const d = state.drag;
      const b = state.selBox;
      state.drag = null;
      state.snapExclude = null;
      state.selBox = null;
      if (b) {
        const w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
        if (d.grips && state.nodeEdit) {
          // рамка в режиме узлов выбирает УЗЛЫ (узлы — точки: «в окне» и «через» совпадают)
          const gs = gripsInBox(deps.sk(), [...state.nodeEdit.ids], b);
          const ne = state.nodeEdit;
          if (d.ctrl) for (const g of gs) ne.sel.delete(gripId(g));
          else if (d.shift) for (const g of gs) ne.sel.add(gripId(g));
          else { ne.sel.clear(); for (const g of gs) ne.sel.add(gripId(g)); }
        } else if (w < 1e-6 && h < 1e-6) {
          // клик по пустому месту без рамки — снять выделение
          if (!d.shift && !d.ctrl) { state.sel.clear(); state.selGranular = false; }
    refreshSelectionInfo();
        } else {
          const a = project({ x: b.x0, y: b.y0 }), c = project({ x: b.x1, y: b.y1 });
          const mode = c.x >= a.x ? 'window' : 'crossing';
          /* РАМКА ПО ЕДИНИЦАМ (итерация 44): по умолчанию выбирается сущность
             (контур/операция/цепочка) целиком; Ctrl+Shift — посегментно,
             рамка по элементам. */
          const granular = !!(d.ctrl && d.shift);
          state.selGranular = granular;
          const ids = granular
            ? selectInBoxLocal(b, mode)
            : boxSelectUnits(deps.sk(), b, mode).filter(e => isSolid(e)).map(e => e.id);
          state.sel = applyBoxSelection(state.sel, ids,
            d.ctrl && !d.shift ? 'remove' : d.shift && !d.ctrl ? 'add' : 'replace');
        }
      }
      hist.sync();
      draw();
      return;
    }
    const moved = state.drag.moved;
    const folded = state.drag.folded || [];
    const dragIds = state.drag.ids && state.drag.ids.length
      ? state.drag.ids.slice()
      : (state.drag.point != null ? [state.drag.point] : []);
    state.drag = null;
    state.snapExclude = null;
    /* СКЛЕЙКА совпавших точек (FluidCAD §4.14): узел, опущенный на другой узел,
       становится с ним ОДНОЙ точкой — контур без «шва». Склеиваются только
       кластеры, которых касается перенесённый узел. */
    let welded = 0;
    if (moved && dragIds.length) {
      welded = M.weldPoints(deps.sk(), undefined, new Set(dragIds)).merged;
    }
    /* Финальный расчёт после перетаскивания (F3): решатель прогоняется ещё
       раз и может сдвинуть дуги — тогда вершины надо пересчитать, иначе
       они остались бы на старых местах (решатель про вершину не знает). */
    /* Финальный расчёт после перетаскивания: снимок позиций ДО расчёта —
       по нему поймём, у каких дуг сдвинулись параметры. */
    const before = snapPoints();
    const rs = solveNow([], { silent: true });
    M.syncArcDeriveds(deps.sk(), before);
    if (welded) toast('Склеено совпавших точек: ' + welded, 'ok');
    // ограничения не выполнены — говорим об этом, а не теряем правку молча
    // (сообщение о сложении важнее склейки — идёт последним)
    if (moved && folded && folded.length) {
      toast('Угол сложился — перемещение отменено: ' + conflictNames(folded), 'err');
    } else if (moved && rs && !rs.ok) {
      toast('Ограничения конфликтуют — узел перемещён частично: ' + conflictNames(rs.conflicts), 'info');
    }
    hist.sync();
    draw();
  }

  return { up };
}
