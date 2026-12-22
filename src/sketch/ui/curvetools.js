// curvetools.js — curve-tool ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, третий инкремент):
// join, explode, trim, extend, split2.
//
// createCurveToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleCurveTool(ev, raw, p) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// Поведение не меняется: state.join/trim/extend/split2, выбор элементов
// (в т.ч. Shift add/remove), trimGhost/extendGhost preview, solveNow/hist/
// draw/refreshPanel/toast/fail и правило стороны сохранены.
// `return` из downInner заменён на `return true` (ветка отработала).
//
// sk — let хоста, читается через deps.getSk() и записывается через deps.setSk()
// (trim/extend переприсваивают sk) — избегаем staleness и TDZ-проблем.
// state/cmd/hist/M — const/importe хоста, передаются по ссылке.
// Host-функции (pickEntity, draw, toast, fail, clearNonDriving, solveNow,
// refreshPanel, boundaryIdsOf, nearestEnd, resetSplit2, splitCursorPoint,
// splitParams, commitSplitPoint) — function declarations хоста (hoisted)
// или const, объявленные до вызова фабрики; передаются по ссылке.
// Геометрические функции (explodeLoop, circleToArc, trimByBoundary,
// extendEntity) — импорты хоста, передаются по ссылке.

/**
 * Создать обработчик curve-tool веток downInner (join/explode/trim/extend/split2).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd панель параметров (set)
 * @param {object} deps.hist история (sync)
 * @param {object} deps.M модель (entityOf)
 * @param {Function} deps.getSk getter текущего скетча (sk — let хоста)
 * @param {Function} deps.setSk сеттер скетча (trim/extend переприсваивают sk)
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.toast всплывающее сообщение
 * @param {Function} deps.clearNonDriving сброс ведущих constrain
 * @param {Function} deps.solveNow пересчёт решателя
 * @param {Function} deps.refreshPanel обновить панель
 * @param {Function} deps.boundaryIdsOf id рёбер контура (для границы trim)
 * @param {Function} deps.nearestEnd ближайший конец элемента к точке
 * @param {Function} deps.resetSplit2 сброс состояния split2
 * @param {Function} deps.splitCursorPoint точка разбиения под курсором
 * @param {Function} deps.splitParams панель параметров split2
 * @param {Function} deps.commitSplitPoint фиксация точки разбиения
 * @param {Function} deps.explodeLoop разрыв контура на элементы
 * @param {Function} deps.circleToArc замена окружности дугой
 * @param {Function} deps.trimByBoundary обрезка по границе
 * @param {Function} deps.extendEntity продление элемента до границы
 * @returns {(ev: object, raw: object, p: object) => boolean} handleCurveTool(ev, raw, p)
 */
export function createCurveToolsHandler(deps) {
  const {
    state, cmd, hist, M,
    getSk, setSk,
    pickEntity, fail, draw, toast,
    clearNonDriving, solveNow, refreshPanel,
    boundaryIdsOf, nearestEnd,
    resetSplit2, splitCursorPoint, splitParams, commitSplitPoint,
    explodeLoop, circleToArc, trimByBoundary, extendEntity,
  } = deps;

  return function handleCurveTool(ev, raw, p) {
    const sk = getSk();

    /* Соединить (JOIN): выбрать элементы → Enter → они сшиваются в контур. */
    if (state.tool === 'join') {
      const J = state.join || (state.join = { ids: [] });
      const e = pickEntity(raw);
      if (!e) { fail('Укажите элементы для соединения'); draw(); return true; }
      if (ev.shiftKey) {
        const i = J.ids.indexOf(e.id);
        if (i >= 0) J.ids.splice(i, 1); else J.ids.push(e.id);
      } else {
        J.ids = [e.id];
      }
      state.sel = new Set(J.ids);
      state.selGranular = false;
      cmd.set(1, 'Укажите элементы для соединения (Shift — добавить/снять), Enter — соединить');
      draw(); return true;
    }

    /* Разорвать (EXPLODE): клик по ребру контура — контур распадается на
       отдельные элементы.
       GHOST-PREVIEW: не требуется. EXPLODE — одношаговая операция:
       клик сразу разрывает контур, промежуточного состояния нет.
       Предпросмотр «что будет разорвано» избыточен — контур и так виден
       на холсте, а результат (элементы без loop) identичен исходной
       геометрии. Зафиксировано в тесте tools/sketch.operation-ghost.test.mjs. */
    if (state.tool === 'explode') {
      const e = pickEntity(raw);
      if (!e) { fail('Укажите контур для разрыва на отдельные элементы'); draw(); return true; }
      const lp = e.meta && e.meta.loop != null ? e.meta.loop : null;
      if (lp == null) { fail('Это не контур — разрывать нечего'); draw(); return true; }
      const r = explodeLoop(sk, lp);
      if (!r.ok) { fail(r.error); draw(); return true; }
      clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
      toast('Контур разорван на отдельные элементы: ' + r.edges, 'ok');
      return true;
    }

    if (state.tool === 'trim') {
      /* БАЗИС §9.2.14: сначала объект, задающий границу, затем — части,
         которые должны остаться. */
      const T = state.trim || (state.trim = { boundary: null, boundaryIds: null, keep: 'under' });
      const e = pickEntity(raw);
      if (!e) { fail('Укажите объект: сначала границу, затем оставляемую часть'); draw(); return true; }
      if (!T.boundary) {
        T.boundary = e.id;
        /* КОНТУР — замкнутый объект: клик по ребру контура задаёт границей
           весь контур (а не одно ребро). */
        T.boundaryIds = boundaryIdsOf(e);
        cmd.set(1, 'Укажите части, которые должны остаться');
        toast(T.boundaryIds.length > 1
          ? 'Граница задана — контур, ' + T.boundaryIds.length + ' рёбер'
          : 'Граница задана — укажите часть, которая должна остаться');
        draw(); return true;
      }
      if (e.id === T.boundary) { fail('Это граница — укажите обрезаемый объект'); draw(); return true; }
      /* Shift — продлить до границы вместо обрезки (Rhino TRIM: Shift
         инвертирует операцию; конец — ближайший к точке клика). */
      if (ev.shiftKey) {
        const end = nearestEnd(e, p);
        const ext = extendEntity(sk, e.id, end, T.boundary)
          || extendEntity(sk, e.id, end ? 0 : 1, T.boundary);
        if (!ext) { fail('Продление невозможно: нет пересечения с границей'); draw(); return true; }
        setSk(ext);
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        toast('Продлено до границы (Shift)', 'ok');
        return true;
      }
      const out = trimByBoundary(sk, e.id, T.boundaryIds && T.boundaryIds.length ? T.boundaryIds : T.boundary, p, { keep: T.keep });
      if (!out) { fail('Обрезка невозможна: объект не пересекает границу'); draw(); return true; }
      setSk(out);
      clearNonDriving();
      solveNow(); hist.sync(); draw(); refreshPanel();
      toast('Обрезано по границе', 'ok');
      return true;
    }

    if (state.tool === 'extend') {
      if (!state.tmp.length) {
        const e0 = pickEntity(raw);
        if (!e0) { fail('Укажите элемент, который продлеваем'); draw(); return true; }
        state.tmp = [p, e0];
        /* Какой конец тянем — ближайший к точке клика (AutoCAD EXTEND:
           указывается сторона элемента). */
        state.extendEnd = nearestEnd(e0, p);
        cmd.set(1, 'Укажите границу (до неё продлить)');
        draw();
        return true;
      }
      const e = pickEntity(raw), first = state.tmp[1];
      if (e && first) {
        const end = state.extendEnd;
        const out = extendEntity(sk, first.id, end, e.id)
          || extendEntity(sk, first.id, end ? 0 : 1, e.id);
        if (out) setSk(out); else toast('Продление: нет пересечения');
      }
      state.tmp = [];
      state.extendEnd = 1;
      solveNow();
      draw();
      return true;
    }

    if (state.tool === 'split2') {
      /* БАЗИС §9.3.7 «Разбить элемент двумя точками с удалением»: сначала
         указывается элемент, затем две точки; часть между точками удаляется,
         а элемент разбивается на два. */
      const S = state.split2 || (state.split2 = { ent: null, pts: [], phase: 0, arcs: null, preview: null });
      if (!S.ent) {
        const e = pickEntity(raw);
        if (!e || (e.type !== 'line' && e.type !== 'arc' && e.type !== 'circle')) {
          fail('Укажите отрезок, дугу или окружность');
          draw(); return true;
        }
        S.ent = e.id; S.pts = []; S.phase = 1;
        cmd.set(1, 'Укажите первую точку разбиения');
        splitParams(null);
        draw(); return true;
      }
      const e = M.entityOf(sk, S.ent);
      if (!e) { resetSplit2(); fail('Элемент не найден'); draw(); return true; }
      if (S.phase === 3) {
        // окружность: выбираем нужную дугу (курсором; Enter — ближайшая)
        const arc = S.arcs ? S.arcs.list[S.arcs.hot] : null;
        if (!arc) { fail('Укажите дугу окружности'); draw(); return true; }
        const nid = circleToArc(sk, e, arc);
        resetSplit2();
        clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
        toast(nid ? 'Окружность заменена дугой' : 'Не удалось заменить окружность дугой', nid ? 'ok' : 'err');
        return true;
      }
      const pt = splitCursorPoint(e, raw);
      if (!pt) { fail('Точка разбиения не определена'); draw(); return true; }
      commitSplitPoint(pt);
      draw();
      return true;
    }

    return false;
  };
}
