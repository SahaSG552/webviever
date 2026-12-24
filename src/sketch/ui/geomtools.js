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
// lineOf — прямой импорт из construct.js (как в entitypreview.js): нужен
// onEnter коммита параметра L auxParallel, чтобы взять точку на элементе.
//
// Подсказки шагов aux-инструментов — cmd.set (тексты из TOOL_INFO tools.js),
// toast — только ошибки и подтверждения о построении.

import { lineOf } from '../construct.js';
import { rotationDeltaDeg } from '../modify.js';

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
    unitOf, selectUnit, selectElements, toggleElement, addUnitToSel, removeUnitFromSel,
    parseWH, commitCutout,
    addXLine, parallelLines, normalLine, bisectors,
  } = deps;

  return function handleGeomTool(ev, raw, p) {
    const sk = getSk();

    /* --- перемещение и поворот (БАЗИС §12.3 «Сдвиг и поворот», §12.2) --- */
    if (state.tool === 'move' || state.tool === 'rotate') {
      /* P2: клик по холсту с активным инструментом — начало НОВОГО цикла.
         Если комммит ещё висит на панели (moveCommitted), снимаем его и
         очищаем поля — внутри активного цикла moveCommitted уже null. */
      if (state.moveCommitted) { state.moveCommitted = null; cmd.param(null); }
      /* Поток — как в AutoCAD/БАЗИС: объекты → базовая точка → конечная точка.
         После базовой точки объект ЖИВЫМ ПРЕДПРОСМОТРОМ следует за курсором
         (FluidCAD: pointermove → dragSolve → перестроение геометрии); клик
         фиксирует результат — одна запись истории на весь жест. */
      const MV = state.moveState || (state.moveState = newMoveState());
      if (MV.phase === 0) {
        if (MV.picking) {
          // шаг выбора объектов: та же единица выделения, что у select.
          // Обычный клик по контуру берёт весь контур, Ctrl+Shift — элемент.
          const e = pickEntity(raw);
          if (!e) { fail('Укажите объект для перемещения'); draw(); return true; }
          const granular = !!(ev.ctrlKey && ev.shiftKey);
          const wasGranular = state.selGranular;
          const already = state.sel.has(e.id);
          const unit = unitOf(sk, e);
          state.selGranular = granular;
          if (granular) {
            if (wasGranular) toggleElement(sk, state, e.id);
            else selectElements(sk, state, [e.id]);
          } else if (wasGranular && already) {
            // уже выбранный элемент не сбрасывает посегментную выборку
          } else if (ev.ctrlKey) {
            removeUnitFromSel(sk, unit);
          } else if (ev.shiftKey) {
            addUnitToSel(sk, unit);
          } else {
            selectUnit(sk, state, unit);
          }
          if (!state.sel.size) {
            fail('Сначала выберите объекты');
            draw(); return true;
          }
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
        MV.ghostSk = JSON.parse(MV.snapshot);
        if (state.tool === 'rotate') {
          // Rhino Rotate: объекты → базовая точка → опорный вектор → угол.
          cmd.set(1, 'Укажите опорный вектор поворота (вторую точку)');
          cmd.param(null);
          draw(); return true;
        }
        cmd.set(2, 'Укажите конечную точку (или введите Dx, Dy и Enter)');
        setupMoveParam(MV);
        draw(); return true;
      }
      // Rhino Rotate: после базовой точки — опорный вектор, затем угол.
      if (state.tool === 'rotate' && MV.phase === 1) {
        if (Math.hypot(p.x - MV.base.x, p.y - MV.base.y) < 1e-6) {
          fail('Опорный вектор поворота не может быть нулевым');
          draw(); return true;
        }
        MV.reference = p;
        MV.phase = 2;
        state.preview = null;   // луч опорного вектора больше не нужен
        cmd.set(2, 'Укажите точку поворота относительно опорного вектора (или введите Fi)');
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
        const a = rotationDeltaDeg(MV.base, MV.reference, p);
        if (a == null || Math.abs(a) < 1e-6) { fail('Нужен угол поворота относительно опорного вектора'); draw(); return true; }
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
        /* P2-3: клик начинает НОВУЮ операцию — сбрасываем комммитнутое. */
        state.cutoutCommitted = null;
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

    /* --- вспомогательные построения (БАЗИС §9.2.4) ---
       Подсказки каждого шага — cmd.set (панель параметров; тексты по умолчанию
       из TOOL_INFO tools.js), toast — только ошибки и подтверждения. */
    if (state.tool === 'xline') {
      // бесконечная прямая через две точки
      if (!state.tmp.length) {
        state.tmp = [p];
        cmd.set(1);   // TOOL_INFO xline: 'Укажите вторую точку'
        draw(); return true;
      }
      const a = state.tmp[0];
      state.tmp = [];
      const dx = p.x - a.x, dy = p.y - a.y;
      if (Math.hypot(dx, dy) < 1e-6) { cmd.set(0); toast('Нужны две разные точки'); draw(); return true; }
      if (!addXLine(sk, a, dx, dy)) { cmd.set(0); toast('Не удалось построить прямую'); draw(); return true; }
      // вспомогательная геометрия профиль не трогает — ограничения сохраняются
      solveNow(); draw(); refreshPanel();
      toast('Прямая построена (вспомогательная)');
      cmd.set(0);   // следующий клик — снова первая точка
      return true;
    }
    if (state.tool === 'auxParallel' || state.tool === 'auxNormal') {
      // параллельная / нормаль к элементу — через указанную точку
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите элемент'); draw(); return true; }
        state.tmp = [e];
        if (state.tool === 'auxParallel') {
          /* Расстояние L (БАЗИС §9.2.4 «Параллельные линии») — editable-поле
             панели параметров. Клик строит parallelLines(sk, e, p, L): точка
             на объекте даёт две прямые ±L, вне объекта — одну со сдвигом.
             Enter в поле — две прямые ±L по самому элементу (l.p на объекте).
             Значение читается живьём и ghost-ом (pointer.js → entitypreview.js
             → construct.parallelGeom — тот же источник, что и commit). */
          cmd.param({ key: 'L', label: 'L', unit: 'мм', value: '', onEnter: v => {
            const dist = parseFloat(v);
            if (!Number.isFinite(dist) || Math.abs(dist) < 1e-9) { fail('Нужно ненулевое расстояние L (мм)'); return; }
            const live = getSk();   // живой скетч на момент Enter (не snapshot клика)
            const ent = state.tmp[0];
            const l = ent ? lineOf(live, ent) : null;
            if (!l) { fail('Построение невозможно'); return; }
            const ids = parallelLines(live, ent, l.p, dist);   // l.p на объекте → ±L
            if (!ids.length) { fail('Построение невозможно'); return; }
            state.tmp = [];
            cmd.param(null);
            solveNow(); draw(); refreshPanel();
            toast('Параллельные построены: L=' + dist + ' мм (по обе стороны элемента)');
            cmd.set(0);
          } });
        }
        cmd.set(1);   // TOOL_INFO: auxParallel — '…(или задайте L)', auxNormal — 'Укажите точку…'
        draw();
        return true;
      }
      const e = state.tmp[0];
      state.tmp = [];
      let dist = null;
      if (state.tool === 'auxParallel') {
        const lv = parseFloat(cmd.paramValueOf('L'));
        if (Number.isFinite(lv) && Math.abs(lv) > 1e-9) dist = lv;   // NaN guard: bad/empty L → через точку
        cmd.param(null);   // поле L снимаем — следующий цикл начнёт заново
      }
      const ids = state.tool === 'auxParallel' ? parallelLines(sk, e, p, dist) : normalLine(sk, e, p);
      if (!ids.length) { cmd.set(0); toast('Построение невозможно'); draw(); return true; }
      solveNow(); draw(); refreshPanel();
      toast(state.tool === 'auxParallel' ? 'Параллельная построена' : 'Перпендикуляр построен');
      cmd.set(0);
      return true;
    }
    if (state.tool === 'bisector') {
      // биссектриса угла: два элемента → две биссектрисы
      if (!state.tmp.length) {
        const e = pickEntity(raw);
        if (!e) { toast('Выберите первый элемент'); draw(); return true; }
        state.tmp = [e];
        cmd.set(1);   // TOOL_INFO bisector: 'Укажите второй элемент'
        draw();
        return true;
      }
      const e1 = state.tmp[0];
      state.tmp = [];
      const e2 = pickEntity(raw);
      if (!e2 || e2.id === e1.id) { cmd.set(0); toast('Нужны два разных элемента'); draw(); return true; }
      const ids = bisectors(sk, e1, e2);
      if (!ids.length) { cmd.set(0); toast('Биссектриса не строится (элементы параллельны)'); draw(); return true; }
      solveNow(); draw(); refreshPanel();
      toast('Биссектрисы построены');
      cmd.set(0);
      return true;
    }

    return false;
  };
}
