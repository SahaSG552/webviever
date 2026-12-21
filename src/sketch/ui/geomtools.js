// geomtools.js — geometry-tool ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, пятый инкремент):
// move/rotate, cutout, xline, auxParallel/auxNormal, bisector.
//
// createGeomToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleGeomTool(ev, raw, p) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// Поведение не меняется: state.moveState phases для move/rotate,
// cutout-параметры (cmd.param с parseWH), xline/aux/bisector геометрию,
// cmd.param callbacks, solveNow/hist/draw/refreshPanel/toast/fail и правило
// стороны сохранены. `return` из downInner заменён на `return true`
// (ветка отработала).
//
// sk — let хоста, читается через deps.getSk() в месте использования
// (move — snapshot, xline/aux/bisector — геометрические функции) —
// избегаем staleness и TDZ-проблем.
// state/cmd — const хоста, передаются по ссылке.
// Host-функции (pickEntity, fail, draw, toast, refreshPanel, solveNow,
// newMoveState, captureMovePoints, setupMoveParam, previewMove, previewRotate,
// commitMove, parseWH, commitCutout) — function declarations хоста (hoisted)
// или const, объявленные до вызова фабрики; передаются по ссылке.
// Геометрические функции (addXLine, parallelLines, normalLine, bisectors) —
// импорты хоста из ui/geomarea.js, передаются по ссылке.

/**
 * Создать обработчик geometry-tool веток downInner
 * (move/rotate/cutout/xline/auxParallel/auxNormal/bisector).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd панель параметров (set, param)
 * @param {Function} deps.getSk getter текущего скетча (sk — let хоста)
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.toast всплывающее сообщение
 * @param {Function} deps.refreshPanel обновить панель
 * @param {Function} deps.solveNow пересчёт решателя
 * @param {Function} deps.newMoveState фабрика состояния move/rotate
 * @param {Function} deps.captureMovePoints снимок точек для предпросмотра
 * @param {Function} deps.setupMoveParam панель параметров Dx,Dy / Fi
 * @param {Function} deps.previewMove живой предпросмотр перемещения
 * @param {Function} deps.previewRotate живой предпросмотр поворота
 * @param {Function} deps.commitMove фиксация перемещения/поворота
 * @param {Function} deps.parseWH разбор «Ш*В» для cutout
 * @param {Function} deps.commitCutout фиксация выреза
 * @param {Function} deps.addXLine построение бесконечной прямой
 * @param {Function} deps.parallelLines построение параллельной
 * @param {Function} deps.normalLine построение перпендикуляра
 * @param {Function} deps.bisectors построение биссектрис
 * @returns {(ev: object, raw: object, p: object) => boolean} handleGeomTool(ev, raw, p)
 */
export function createGeomToolsHandler(deps) {
  const {
    state, cmd,
    getSk,
    pickEntity, fail, draw, toast, refreshPanel, solveNow,
    newMoveState, captureMovePoints, setupMoveParam,
    previewMove, previewRotate, commitMove,
    parseWH, commitCutout,
    addXLine, parallelLines, normalLine, bisectors,
  } = deps;

  return function handleGeomTool(ev, raw, p) {
    const sk = getSk();

    /* --- перемещение и поворот (БАЗИС §12.3 «Сдвиг и поворот», §12.2) --- */
    if (state.tool === 'move' || state.tool === 'rotate') {
      /* Поток — как в AutoCAD/БАЗИС: объекты → базовая точка → конечная точка.
         После базовой точки объект ЖИВЫМ ПРЕДПРОСМОТРОМ следует за курсором
         (FluidCAD: pointermove → dragSolve → перестроение геометрии); клик
         фиксирует результат — одна запись истории на весь жест. */
      const MV = state.moveState || (state.moveState = newMoveState());
      if (MV.phase === 0) {
        if (MV.picking) {
          // шаг выбора объектов: берём элемент (остальные — предустановленная выборка)
          const e = pickEntity(raw);
          if (!e) { fail('Укажите объект для перемещения'); draw(); return true; }
          if (!ev.shiftKey) state.sel.clear();
          state.sel.add(e.id);
          state.selGranular = false;
          MV.ids = [...state.sel];
          MV.picking = false;
          cmd.set(1, 'Укажите базовую точку');
          draw(); return true;
        }
        // базовая точка — дальше объект едет за курсором
        MV.base = p;
        MV.phase = 1;
        MV.pts = captureMovePoints(MV.ids);
        MV.snapshot = JSON.stringify(sk);
        cmd.set(2, state.tool === 'move'
          ? 'Укажите конечную точку (или введите Dx, Dy и Enter)'
          : 'Укажите конечную точку (или введите угол Fi и Enter)');
        setupMoveParam(MV);
        draw(); return true;
      }
      // шаг конечной точки — подтверждение
      if (state.tool === 'move') {
        const dx = p.x - MV.base.x, dy = p.y - MV.base.y;
        if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) { fail('Смещение нулевое'); draw(); return true; }
        previewMove(MV, dx, dy);
        commitMove(MV, `Перемещено: Dx ${dx.toFixed(1)}, Dy ${dy.toFixed(1)}`);
      } else {
        if (Math.hypot(p.x - MV.base.x, p.y - MV.base.y) < 1e-6) { fail('Нужен угол поворота'); draw(); return true; }
        const a = Math.atan2(p.y - MV.base.y, p.x - MV.base.x) * 180 / Math.PI;
        previewRotate(MV, a);
        commitMove(MV, `Поворот: ${a.toFixed(1)}°`);
      }
      return true;
    }

    /* --- вырез: прямоугольник. Внутри детали — внутренний контур (вырез в теле),
           пересекающий край — частичный вырез в торце (выемка в контуре) --- */
    if (state.tool === 'cutout') {
      /* Вырез (БАЗИС): прямоугольный — с размерами в панели параметров,
         либо произвольный контур — последовательностью вершин (Enter — замкнуть). */
      const C = state.cutState || (state.cutState = { pts: [] });
      if (!C.pts.length) {
        C.pts = [p];
        cmd.set(1, 'Задайте размеры выреза (Ш*В) или укажите вершины контура (Enter — замкнуть)');
        cmd.param({ label: 'Ш×В', unit: 'мм', value: '', onEnter: v => {
          const wh = parseWH(v);
          if (!wh) { fail('Нужно два числа: Ш*В (например 100*60)'); return; }
          const a = C.pts[0];
          commitCutout([a, { x: a.x + wh.w, y: a.y + wh.h }]);
        } });
        draw(); return true;
      }
      C.pts.push(p);
      cmd.set(C.pts.length, 'Укажите следующую вершину выреза (Enter — замкнуть)');
      draw();
      return true;
    }

    /* --- вспомогательные построения (БАЗИС §9.2.4) --- */
    if (state.tool === 'xline') {
      // бесконечная прямая через две точки
      if (!state.tmp.length) { state.tmp = [p]; draw(); return true; }
      const a = state.tmp[0];
      state.tmp = [];
      const dx = p.x - a.x, dy = p.y - a.y;
      if (Math.hypot(dx, dy) < 1e-6) { toast('Нужны две разные точки'); draw(); return true; }
      if (!addXLine(sk, a, dx, dy)) { toast('Не удалось построить прямую'); draw(); return true; }
      // вспомогательная геометрия профиль не трогает — ограничения сохраняются
      solveNow(); draw(); refreshPanel();
      toast('Прямая построена (вспомогательная)');
      return true;
    }
    if (state.tool === 'auxParallel' || state.tool === 'auxNormal') {
      // параллельная / нормаль к элементу — через указанную точку
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите элемент'); draw(); return true; }
        state.tmp = [e];
        toast(state.tool === 'auxParallel' ? 'Укажите точку для параллельной' : 'Укажите точку для перпендикуляра');
        draw();
        return true;
      }
      const e = state.tmp[0];
      state.tmp = [];
      const ids = state.tool === 'auxParallel' ? parallelLines(sk, e, p) : normalLine(sk, e, p);
      if (!ids.length) { toast('Построение невозможно'); draw(); return true; }
      solveNow(); draw(); refreshPanel();
      toast(state.tool === 'auxParallel' ? 'Параллельная построена' : 'Перпендикуляр построен');
      return true;
    }
    if (state.tool === 'bisector') {
      // биссектриса угла: два элемента → две биссектрисы
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите первый элемент'); draw(); return true; }
        state.tmp = [e];
        toast('Выберите второй элемент');
        draw();
        return true;
      }
      const e1 = state.tmp[0];
      state.tmp = [];
      const e2 = pickEntity(raw);
      if (!e2 || e2.id === e1.id) { toast('Нужны два разных элемента'); draw(); return true; }
      const ids = bisectors(sk, e1, e2);
      if (!ids.length) { toast('Биссектриса не строится (элементы параллельны)'); draw(); return true; }
      solveNow(); draw(); refreshPanel();
      toast('Биссектрисы построены');
      return true;
    }

    return false;
  };
}
