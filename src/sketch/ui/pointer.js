// pointer.js — обработчики ввод-событий 2D-редактора (ввод-машина per-tool).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция: up(ev), move(ev), key(ev) → модуль).
//
// createPointerHandlers(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает объект обработчиков. Поведение не меняется:
// тела up(ev), move(ev) и key(ev) идентичны inline-версиям, регистрация событий
// и порядок вызовов сохранены хостом. Живой скетч (let sk в ui.js) читается
// через getter deps.sk() в КАЖДОМ месте использования — как в inline-версии,
// где каждый reference читал живое значение (solveNow может переassign sk).
// Размер области чертежа (let rw/rh в ui.js, меняются на resize) читается
// через getter'ы deps.rw()/deps.rh(); зона чертежа (let area) — deps.area();
// сторона детали (let face) — deps.face(). Остальные deps — функции и константы
// хоста, переданные по ссылке (function declarations хоста hoisted, поэтому
// их можно передавать в createPointerHandlers-вызов до их текстового объявления).

import { syncSessionPreview } from '../session.js';
import { rubberLinearPreview } from '../rubber.js';
import { entityToolGhost } from './entitypreview.js';
import { loopsOf } from '../shapeops.js';
import { booleanPrims, primsToPoints } from '../geom2d.js';
import { rotationDeltaDeg } from '../modify.js';

/** ALL entries of state.tmp are sketch points (finite numeric x/y).
 *  В state.tmp могут лежать НЕ точки: сущности (auxParallel/auxNormal/bisector —
 *  pickEntity, geomtools.js), стороны {lineId,a,b} (circle2tan/circle3tan —
 *  lineOf, drawtools.js), [point, entity] (extend), id вершины (dim chain).
 *  Generic preview ниже проецирует каждую запись (draw → project в ui.js) —
 *  у не-точки x/y undefined → NaN на холсте. Поэтому ghost строится только
 *  когда tmp целиком из точек; иначе preview остаётся запрещённым (null). */
function tmpAllPoints(tmp) {
  return tmp.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

/**
 * Ghost-полилинии для одного сегмента dim chain (аналог dimGhostPolys в
 * sessions.js, но для цепочки). Строит выносные линии из вершин a/b к
 * размерной линии на offset от базы и саму размерную линию.
 *
 * @param {object} a первая вершина {x,y}
 * @param {object} b вторая вершина {x,y}
 * @param {object} cursor текущая позиция курсора (для aligned — направление offset)
 * @param {string} axis 'x'|'y'|'aligned'
 * @param {number} offset расстояние размерной линии от вершин (мм)
 * @param {number} side знак offset (+1/-1)
 * @param {object|null} basePoint базовая точка для chain mode (первая вершина цепочки);
 *   для axis 'x'/'y' размерная линия строится на одном уровне от basePoint
 * @returns {Array<Array<{x,y}>>|null} полилинии [выносная a, выносная b, размерная] или null
 */
function dimChainSegGhost(a, b, cursor, axis, offset, side, basePoint) {
  if (!a || !b) return null;
  let a1, a2;
  if (axis === 'x') {
    const yLevel = basePoint ? basePoint.y + side * offset : (a.y + b.y) / 2 + side * offset;
    a1 = { x: a.x, y: yLevel };
    a2 = { x: b.x, y: yLevel };
  } else if (axis === 'y') {
    const xLevel = basePoint ? basePoint.x - side * offset : (a.x + b.x) / 2 - side * offset;
    a1 = { x: xLevel, y: a.y };
    a2 = { x: xLevel, y: b.y };
  } else {
    /* aligned: offset перпендикулярно отрезку a→b, направление от курсора */
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return null;
    const nx = -dy / len, ny = dx / len;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const off = (cursor.x - mid.x) * nx + (cursor.y - mid.y) * ny;
    const sign = off >= 0 ? 1 : -1;
    a1 = { x: a.x + nx * offset * sign, y: a.y + ny * offset * sign };
    a2 = { x: b.x + nx * offset * sign, y: b.y + ny * offset * sign };
  }
  return [[a, a1], [b, a2], [a1, a2]];
}

/**
 * Создать обработчики pointer-событий 2D-редактора.
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {() => object} deps.sk живой скетч (let в ui.js) — читается getter'ом
 * @param {() => number} deps.rw ширина области чертежа (let в ui.js) — getter
 * @param {() => number} deps.rh высота области чертежа (let в ui.js) — getter
 * @param {object} deps.state общее состояние 2D-редактора (const)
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
 * @param {object} deps.view3d 3D-view (pan на pointermove)
 * @param {object} deps.cmdBar строка динамического ввода (setCursor)
 * @param {object} deps.cmd панель параметров (paramValue)
 * @param {Function} deps.localOf экранные координаты → точка скетча (raw)
 * @param {Function} deps.screenOf точка скетча → экранные координаты
 * @param {Function} deps.screenPos PointerEvent → экранные координаты
 * @param {Function} deps.isManipulating признак активной манипуляции
 * @param {Function} deps.snapPoint привязка точки (snap)
 * @param {Function} deps.pickEdgeAt ребро под курсором
 * @param {Function} deps.livePanel живая панель (контур)
 * @param {Function} deps.pickGrip узел под курсором
 * @param {number} deps.GRIP_PX радиус захвата узла, px
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.arcThrough3 дуга через три точки
 * @param {Function} deps.circumcircle3 окружность через три точки
 * @param {Function} deps.arcCenterAt центр дуги по концу, вершине и радиусу
 * @param {object} deps.FAM факторные функции геометрии (slot/rect/polygon)
 * @param {Function} deps.slotPreviewPolys полигоны предпросмотра паза
 * @param {Function} deps.usDist расстояние между точками
 * @param {Function} deps.solveDrag решатель перетаскивания узлов
 * @param {Function} deps.setArcRadius радиус дуги по id
 * @param {Function} deps.setCircleRadius радиус окружности по id
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.updateOffsetPreview предпросмотр offset
 * @param {Function} deps.updateFilletPreview предпросмотр fillet
 * @param {Function} deps.previewMove живой предпросмотр move
 * @param {Function} deps.previewRotate живой предпросмотр rotate
 * @param {Function} deps.updateModPreview предпросмотр modify-операций
 * @param {Function} deps.updateSplitPreview предпросмотр split2
 * @param {Function} deps.filletCornerPoint точка угла для fillet
 * @param {Function} deps.filletPreviewArc дуга предпросмотра fillet
 * @param {Function} deps.removedPartByBoundary удаляемая часть при trim
 * @param {Function} deps.extendPreview фантом продления
 * @param {Set} deps.MOD_TOOLS набор modify-инструментов
 * @param {boolean} deps.editable режим редактирования включён (const хоста)
 * @param {() => object} deps.area зона чертежа {x,y,w,h} (let в ui.js) — getter
 * @param {() => string} deps.face живая сторона детали 'top'/'bottom' (let) — getter
 * @param {Function} deps.entryForHotkey нормализованный хоткей → запись реестра
 * @param {Function} deps.setTool выбор инструмента (runRegistryEntry)
 * @param {Function} deps.applyConstraint наложение ограничения (runRegistryEntry)
 * @param {Function} deps.openSketchPanel открытие панели скетча (runRegistryEntry)
 * @param {Function} deps.applyTangency действие «касательность» (runRegistryEntry)
 * @param {Function} deps.removeConstraintsOnSelection действие «снять ограничения»
 * @param {Function} deps.placeAutoDims действие «авتورазмеры» (runRegistryEntry)
 * @param {Function} deps.togglePanel переключение панели (runRegistryEntry)
 * @param {Function} deps.selectAll выделить всё (Ctrl+A)
 * @param {Function} deps.saveModel применение правок к детали (Ctrl+S в 2D)
 * @param {Function} deps.cancelStep отмена текущего шага команды (Esc)
 * @param {Function} deps.exitNodeEdit выход из режима узлов (Esc)
 * @param {Function} deps.cancelCommand отмена команды (Esc)
 * @param {Function} deps.setActiveEntity активная сущность (снятие выделения)
 * @param {Function} deps.cancel закрытие редактора (Esc)
 * @param {Function} deps.setFace переключение стороны детали (Space)
 * @param {Function} deps.applyJoin завершение join (Enter)
 * @param {Function} deps.circleToArc замена окружности дугой (Enter split2)
 * @param {Function} deps.resetSplit2 сброс состояния split2
 * @param {Function} deps.clearNonDriving снятие ведущих ограничений
 * @param {Function} deps.refreshPanel обновление панели параметров
 * @param {Function} deps.modPrompt текст промпта modify-операции
 * @param {Function} deps.setupPatternParams params прямоугольного массива
 * @param {Function} deps.buildDimChain построение цепочки размеров
 * @param {Function} deps.commitCutout подтверждение выреза
 * @param {Function} deps.fitAll вписать всё в вид (Home)
 * @param {Function} deps.removeSelectedNodes удаление выбранных узлов (Del)
 * @param {Function} deps.finishChain завершение цепочки polyline/spline (Enter)
 * @returns {{ up: (ev: PointerEvent) => void, move: (ev: PointerEvent) => void,
 *          key: (ev: KeyboardEvent) => void }}
 *         обработчики (up — pointerup, move — pointermove, key — document keydown)
 */
export function createPointerHandlers(deps) {
  const {
    state, hist, M, sectionHistory, project, selectInBoxLocal, openCtxMenuAt,
    snapPoints, solveNow, conflictNames, refreshSelectionInfo, toast, draw,
    gripsInBox, gripId, boxSelectUnits, isSolid, applyBoxSelection,
    view3d, cmdBar, cmd, localOf, screenOf, screenPos, isManipulating, snapPoint, clearTempPoints,
    pickEdgeAt, livePanel, pickGrip, GRIP_PX, pickEntity,
    arcThrough3, circumcircle3, arcCenterAt, FAM, slotPreviewPolys, usDist,
    solveDrag, setArcRadius, setCircleRadius, fail,
    updateOffsetPreview, updateFilletPreview, previewMove, previewRotate,
    updateModPreview, updateSplitPreview, filletCornerPoint, filletPreviewArc,
    removedPartByBoundary, extendPreview, MOD_TOOLS,
    // key(ev) deps (Ф1 продолжение): константа + host-функции keyboard handling
    editable, entryForHotkey, setTool, applyConstraint, openSketchPanel,
    applyTangency, removeConstraintsOnSelection, placeAutoDims, togglePanel,
    selectAll, saveModel, cancelStep, exitNodeEdit, cancelCommand,
    setActiveEntity, cancel, setFace, applyJoin, circleToArc, resetSplit2,
    clearNonDriving, refreshPanel, modPrompt, setupPatternParams,
    buildDimChain, commitCutout, fitAll, removeSelectedNodes, finishChain,
    moveDimLineTo, confirmCommand, dimsInBox,
  } = deps;

  function up(ev) {
    if (state.pan) {
      // ПКМ: перетаскивание — панорама; клик без движения:
      //   - при активной команде — подтверждение (Rhino: ПКМ = Enter)
      //   - в select-режиме — контекстное меню
      const p = state.pan;
      state.pan = null;
      if (p.btn === 2 && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) {
        const hasCommand = (state.session && !state.session.done)
          || (state.tool === 'assign' && state.assign)
          || (state.tool === 'polyline' || state.tool === 'spline') && state.tmp.length > 1
          || state.tool === 'join' && state.join && state.join.ids && state.join.ids.length >= 2;
        if (hasCommand && confirmCommand) {
          confirmCommand();
        } else {
          openCtxMenuAt(ev.clientX, ev.clientY);
        }
      }
      return;
    }
    if (!state.drag) return;
    // Перетаскивание/рамка — законченный жест. Временные опоры не должны
    // переживать его и оставаться доступными привязкам в покое.
    if (clearTempPoints) clearTempPoints();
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
          if (!d.shift && !d.ctrl) { state.sel.clear(); state.selGranular = false; state.activeDim = null; }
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
          /* РАМКА ПО РАЗМЕРАМ: находим размеры в рамке и выбираем первый.
             (Полноценное multi-select размеров — отдельная задача.) */
          if (dimsInBox) {
            const dimIds = dimsInBox(deps.sk(), b, mode);
            if (dimIds.length) {
              state.activeDim = dimIds[0];
              if (dimIds.length > 1) {
                toast(`В рамке ${dimIds.length} размеров — выбран первый`, 'info');
              }
            } else if (!d.shift && !d.ctrl) {
              state.activeDim = null;
            }
          }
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
    // Сохраняем info о перетаскивании размера до очистки state.drag:
    // клик без движения по ручке размера — это ВЫДЕЛЕНИЕ размера.
    const wasDimGrip = state.drag.dimGrip || null;
    const wasDimId = state.drag.dimId != null ? state.drag.dimId : null;
    state.drag = null;
    state.snapExclude = null;
    // Клик по ручке размера без перетаскивания — выбираем размер.
    if (wasDimGrip && wasDimId != null && !moved) {
      state.activeDim = wasDimId;
      draw();
      if (refreshSelectionInfo) refreshSelectionInfo();
    }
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

  function move(ev) {
    // панорамирование держим приоритет над курсором/привязкой
    if (state.pan) {
      const dx = ev.clientX - state.pan.x, dy = ev.clientY - state.pan.y;
      state.pan.x = ev.clientX; state.pan.y = ev.clientY;
      if (dx || dy) {
        view3d.pan(dx, dy, deps.rw(), deps.rh());
        draw();
      }
      return;
    }
    const raw = localOf(ev);
    if (!raw) return;
    state.cursorRaw = raw;
    /* Привязки — только при МАНИПУЛЯЦИИ (Rhino/БАЗИС): активная команда
       (сессия), перетаскивание или выбранный инструмент построения/правки.
       На простое движение курсора привязка не считается и не рисуется —
       иначе маркеры точек, пунктирные направляющие выравнивания и пилюля
       координат преследуют курсор по холсту без всякого жеста. */
    const s = isManipulating() ? snapPoint(raw) : null;
    state.snap = s;
    // блок подсказки и параметров идёт за курсором (AutoCAD «динамический ввод»)
    {
      const sp = screenOf(raw);
      cmdBar.setCursor(sp.x, sp.y);
    }
    /* Сессия команды (Ф5а): динамический предпросмотр шага (OnDynamicDraw). */
    if (state.session && !state.session.done) {
      state.cursor = raw;
      state.session.cursor(s);
      syncSessionPreview(state);   // P0-1: ghost сессии → state.preview* для draw()
      draw();
      return;
    }
    /* Выносные линии кромок: подпись под курсором подсвечивается. */
    if (state.leaderLabels && state.leaderLabels.length && !state.drag) {
      const sp = screenPos(ev);
      let hl = null;
      for (const lbl of state.leaderLabels) {
        if (sp.x >= lbl.x && sp.x <= lbl.x + lbl.w && sp.y >= lbl.y && sp.y <= lbl.y + lbl.h) {
          hl = lbl.buttIndex;
          break;
        }
      }
      if (hl !== state.hoverLeader) { state.hoverLeader = hl; draw(); }
    }
    /* Кромка (Ф6): ребро под курсором подсвечивается до клика. */
    if (state.tool === 'edge') {
      const he = pickEdgeAt(livePanel().contour.elems, raw, 14);
      const h = he >= 0 ? he : null;
      if (h !== state.hoverEdge) { state.hoverEdge = h; draw(); }
    }
    // узловая точка под курсором — подсветка (узел приоритетнее тела элемента)
    state.hoverGrip = (state.tool === 'select' && !state.drag)
      ? pickGrip(deps.sk(), state.sel, screenPos(ev), project, GRIP_PX)
      : null;
    if (state.drag) {
      if (state.drag.box) {
        state.selBox = { x0: state.drag.start.x, y0: state.drag.start.y, x1: raw.x, y1: raw.y };
        draw();
        return;
      }
      if (state.drag.gripTarget && state.drag.gripTarget.mode === 'arcApex') {
        /* РУЧКА ВЕРШИНЫ ДУГИ (итерация 46): тянем вершину — концы дуги на
           месте, дуга пересчитывается по трём точкам (начало, вершина,
           конец). Вершина перешла хорду — обход перевернулся, дуга стала
           противоположной четвертью (инверсия). */
        const t = state.drag.gripTarget;

        const e = M.entityOf(deps.sk(), t.entityId);
        const ap = t.apexId != null ? M.pointOf(deps.sk(), t.apexId) : null;
        const p1 = e ? M.pointOf(deps.sk(), e.p1) : null;
        const p2 = e ? M.pointOf(deps.sk(), e.p2) : null;
        if (e && ap && p1 && p2) {
          /* Привязка может держать вершину на месте: квадрантная привязка
             дуги (её собственные точки 0/90/180/270°) совпадает с вершиной,
             когда вершина стоит в квадранте. Тогда ведём вершину за курсором —
             иначе перетаскивание невозможно (привязка тянет обратно). */
          const stuck = Math.hypot(s.x - ap.x, s.y - ap.y) < 0.01;
          const at = stuck ? raw : s;
          /* СНАЧАЛА геометрия — потом движение вершины (F2): arcThrough3
             возвращает null, когда вершина на хорде (arc3.js:49). Раньше
             точка двигалась безусловно: вершина оказывалась вне дуги, а
             c/r/dir оставались прежними — инвариант «вершина на дуге»
             ломался, и следующее перетаскивание строило другую окружность. */
          const g = arcThrough3(p1, { x: at.x, y: at.y }, p2);
          if (g) {
            ap.x = at.x; ap.y = at.y;
            const c = M.pointOf(deps.sk(), e.c);
            if (c) { c.x = g.c.x; c.y = g.c.y; }
            e.r = g.r;
            e.dir = g.dir;
            solveNow();
            /* Решатель про вершину не знает: после расчёта пересчитываем
               ПРОИЗВОДНЫЕ величины дуг, у которых сдвинулись параметры
               (центр/радиус/направление выводятся из трёх точек). Старый
               syncArcApexes() пересчитывал вершину из c/r/dir — по старой
               модели, и это ломало инверсию при переходе через хорду. */
            M.syncArcDeriveds(deps.sk(), state.drag.stay0);
            state.drag.moved = true;
          } else if (!state.drag.arcApexWarned) {
            /* Вершина на хорде — дуга не определена: точку НЕ двигаем (иначе
               арка «уедет» без обратной связи) и сообщаем ОДИН раз за
               перетаскивание (иначе сообщение сыпалось бы на каждом
               mousemove). */
            state.drag.arcApexWarned = true;
            fail('Вершина на хорде — дуга не определена');
          }
        }
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'arcRadius') {
        /* Ручка «середина дуги» — радиус по курсору (solidcraft: концы дуги
           скользят по своим лучам от центра, углы сохраняются). */
        const t = state.drag.gripTarget;
        const c = M.pointOf(deps.sk(), t.centerId);
        if (c) {
          const r = Math.hypot(raw.x - c.x, raw.y - c.y);
          if (r > 0.05 && setArcRadius(t.entityId, r)) {
            solveNow();
            /* Радиус дуги с вершиной — производный: после расчёта приводим
               центр/радиус/направление к трём опорным точкам. */
            M.syncArcDeriveds(deps.sk(), state.drag.stay0);
            state.drag.moved = true;
          }
        }
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'radius') {
        // радиальная ручка окружности — меняем радиус
        const t = state.drag.gripTarget;
        const c = M.pointOf(deps.sk(), t.centerId);
        if (c) {
          const r = Math.hypot(raw.x - c.x, raw.y - c.y);
          if (r > 0.05 && setCircleRadius(t.entityId, r)) {
            solveNow();
            state.drag.moved = true;
          }
        }
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'ellipseAxis') {
        /* Осевая ручка эллипса — меняем rx или ry, центр на месте.
           Курсор проектируем на ось эллипса (с учётом поворота rot). */
        const t = state.drag.gripTarget;
        const e = M.entityOf(deps.sk(), t.entityId);
        const c = e ? M.pointOf(deps.sk(), e.c) : null;
        if (e && c) {
          const rot = e.rot || 0;
          const cr = Math.cos(rot), sr = Math.sin(rot);
          // направляющий вектор оси в мировых координатах
          const ux = t.axis === 'rx' ? cr : -sr;
          const uy = t.axis === 'rx' ? sr : cr;
          // проекция курсора на ось от центра (по модулю — полуось всегда положительна)
          const proj = (raw.x - c.x) * ux + (raw.y - c.y) * uy;
          const val = Math.abs(proj);
          if (val > 0.05) {
            if (t.axis === 'rx') e.rx = val; else e.ry = val;
            solveNow();
            state.drag.moved = true;
          }
        }
      } else if (state.drag.dimGripTarget && state.drag.dimGripTarget.mode === 'dimline') {
        /* Ручка РАЗМЕРНОЙ ЛИНИИ: перетаскивание меняет положение линии,
           ЗНАЧЕНИЕ РАЗМЕРА НЕ МЕНЯЕТСЯ (ассоциативность сохраняется). */
        if (moveDimLineTo) {
          const r = moveDimLineTo(deps.sk(), state.drag.dimId, raw);
          if (r.ok) {
            state.drag.moved = true;
            draw();
          }
        }
        return;
      } else {
        /* узел тянется за курсором и МАГНИТИТСЯ к ближайшему узлу/точке:
           движение считаем по привязанной позиции курсора (s), а не по сырой (raw).
           Смещение отсчитываем от ИСХОДНОЙ позиции схваченного узла — иначе узел
           отставал от курсора на величину захвата. */
        const go = state.drag.grabOrig;
        const dx = go ? s.x - go.x : s.x - state.drag.start.x;
        const dy = go ? s.y - go.y : s.y - state.drag.start.y;
        const ids = state.drag.point != null ? [state.drag.point] : state.drag.ids;
        const grabbed = state.drag.grabIds || [];
        const targets = ids.map((pid, k) => {
          const o = state.drag.orig[k];
          const at = grabbed.includes(pid)
            ? { x: s.x, y: s.y }                                   // схваченный узел — точно в привязку
            : { x: (o ? o.x : s.x) + dx, y: (o ? o.y : s.y) + dy };  // остальные — на то же смещение
          return { id: pid, x: at.x, y: at.y };
        });
        const dr = solveDrag(targets, state.drag.stay0);
        if (dr && dr.folded && dr.folded.length) state.drag.folded = dr.folded;
        /* Параметры дуги сдвинулись — пересчитываем производные величины
           (центр/радиус/направление) из трёх точек. */
        M.syncArcDeriveds(deps.sk(), state.drag.stay0);
        state.drag.moved = true;
      }
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР (БАЗИС «фантом»): смещение и сопряжение показывают
       результат до подтверждения. */
    if (state.tool === 'offset' && state.offset) {
      state.cursor = raw;
      updateOffsetPreview(raw);
      draw();
      return;
    }
    if (state.tool === 'fillet' && state.fillet && state.fillet.ids.length === 2) {
      state.cursor = raw;
      updateFilletPreview(state.fillet, raw);
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР булевых операций (union/subtract/intersect):
       после выбора первого контура (state.pick) курсор над вторым контуром
       показывает реальный результат булевой операции пунктиром. */
    if ((state.tool === 'union' || state.tool === 'subtract' || state.tool === 'intersect')
        && state.pick != null) {
      state.cursor = raw;
      const sk = deps.sk();
      const e = pickEntity(raw);
      const loops = loopsOf(sk);
      const idx = e ? loops.findIndex(l => l.entities.some(x => x.id === e.id)) : -1;
      state.previewPolys = null;
      state.preview = null;
      state.previewShape = null;
      if (idx >= 0 && idx !== state.pick) {
        const A = loops[state.pick], B = loops[idx];
        if (A && B) {
          const op = state.tool === 'union' ? 'union'
            : state.tool === 'subtract' ? 'difference' : 'intersection';
          const res = booleanPrims(A.prims, B.prims, op);
          if (res && res.loops && res.loops.length) {
            state.previewPolys = res.loops
              .map(l => primsToPoints(l.prims, 0.05))
              .filter(pts => pts.length >= 3);
          }
        }
      }
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР join: после выбора элементов курсор над ещё не
       выбранным элементом подсвечивает его как кандидата на соединение.
       Само соединение (сварка точек + назначение loop) вычисляется только
       при коммите через joinEntities — предпросмотр показывает элементы,
       которые будут объединены. */
    if (state.tool === 'join' && state.join && state.join.ids.length > 0) {
      state.cursor = raw;
      const sk = deps.sk();
      const e = pickEntity(raw);
      state.previewPolys = null;
      state.preview = null;
      state.previewShape = null;
      if (e && !state.join.ids.includes(e.id) && (e.type === 'line' || e.type === 'arc')) {
        const ent = M.entityOf(sk, e.id);
        if (ent) {
          if (ent.type === 'line') {
            const p1 = M.pointOf(sk, ent.p1), p2 = M.pointOf(sk, ent.p2);
            if (p1 && p2) state.previewPolys = [[p1, p2]];
          } else if (ent.type === 'arc') {
            const c = M.pointOf(sk, ent.c);
            const p1 = M.pointOf(sk, ent.p1), p2 = M.pointOf(sk, ent.p2);
            if (c && p1 && p2) {
              const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
              const a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
              let da = a2 - a1;
              if (ent.dir) { while (da <= 0) da += Math.PI * 2; }
              else { while (da >= 0) da -= Math.PI * 2; }
              const steps = 16;
              const pts = [];
              for (let i = 0; i <= steps; i++) {
                const a = a1 + da * i / steps;
                pts.push({ x: c.x + ent.r * Math.cos(a), y: c.y + ent.r * Math.sin(a) });
              }
              state.previewPolys = [pts];
            }
          }
        }
      }
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР dim chain: после выбора вершин курсор показывает
       цепочку размеров, которая будет построена по Enter (buildDimChain).
       state.tmp хранит ID вершин (не точки), поэтому tmpAllPoints=false —
       нужна отдельная ветка. Фантом использует ту же геометрию offset,
       что и dimChain (src/sketch/dims.js): выносные линии из вершин к
       размерной линии на offset=20 мм, размерная линия между проекциями. */
    if (state.tool === 'dim' && state.dimChainMode && state.dimChainMode !== 'single'
        && state.tmp.length > 0) {
      state.cursor = raw;
      const sk = deps.sk();
      state.preview = null;
      state.previewShape = null;
      state.previewPolys = null;
      /* Resolve vertex IDs to points */
      const pts = [];
      for (const id of state.tmp) {
        const p = M.pointOf(sk, id);
        if (p) pts.push({ x: p.x, y: p.y });
      }
      if (pts.length > 0 && s) {
        const cur = { x: s.x, y: s.y };
        const axis = state.dimType === 'aligned' ? 'aligned' : (state.dimAxis || 'x');
        const mode = state.dimChainMode === 'base' ? 'base' : 'chain';
        const offset = 20, side = 1;
        /* Chain polyline: picked points + cursor (prospective next point) */
        const chainPts = pts.concat([cur]);
        state.preview = chainPts;
        /* Dimension ghost lines for each segment */
        const polys = [];
        if (mode === 'chain') {
          for (let i = 0; i < chainPts.length - 1; i++) {
            const gp = dimChainSegGhost(chainPts[i], chainPts[i + 1], cur, axis, offset, side, i === 0 ? pts[0] : null);
            if (gp) polys.push(...gp);
          }
        } else {
          /* base mode: from first point to each subsequent */
          const base = pts[0];
          for (let i = 1; i < chainPts.length; i++) {
            const gp = dimChainSegGhost(base, chainPts[i], cur, axis, offset, side, base);
            if (gp) polys.push(...gp);
          }
        }
        if (polys.length) state.previewPolys = polys;
      }
      draw();
      return;
    }
    /* Курсор выбирает одно из решений (вписанная/вневписанные) для окружности,
       касательной к трём сторонам (solidcraft circle.three_tangent, near). */
    if (state.tool === 'circle' && state.variant === 'circle3tan'
        && state.tan3 && state.tan3.lines.length === 3) {
      state.cursor = raw;
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР перемещения: после базовой точки объект едет за
       курсором (AutoCAD MOVE: base point → объект следует за курсором → клик
       фиксирует). Числовой ввод в панели параметров — параллельно. */
    if (state.tool === 'move' && state.moveState && state.moveState.phase === 1) {
      const MV = state.moveState;
      const dx = s.x - MV.base.x, dy = s.y - MV.base.y;
      previewMove(MV, dx, dy);
      cmd.paramValue(`${dx.toFixed(2)} ${dy.toFixed(2)}`);
      draw();
      return;
    }
    /* Rhino ROTATE: base point → опорный вектор → угол. Пока выбирается
       опорный вектор, объект НЕ вращается: показываем только луч от базы к
       курсору. После вектора Fi — дельта относительно этого вектора. */
    if (state.tool === 'rotate' && state.moveState && state.moveState.phase > 0) {
      const MV = state.moveState;
      state.cursor = raw;
      state.previewShape = null;
      state.previewPolys = null;
      if (MV.phase === 1) {
        state.preview = MV.base && s ? [MV.base, s] : null;
        draw();
        return;
      }
      if (MV.reference && MV.base && s) {
        state.preview = null;
        const a = rotationDeltaDeg(MV.base, MV.reference, s);
        if (a != null) {
          previewRotate(MV, a);
          cmd.paramValue(a.toFixed(2));
        }
      }
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР modify-операций (solidcraft: новые кривые рисуются
       сплошной линией 2.5 px цветом preview_sketch — preview.rs:875-899). */
    if (MOD_TOOLS.has(state.tool) && state.mod) {
      state.cursor = raw;
      updateModPreview(s);
      draw();
      return;
    }
    if (state.tool === 'split2' && state.split2 && state.split2.ent) {
      updateSplitPreview(raw);
      draw();
      return;
    }
    if (state.tool === 'fillet' && state.fillet && state.fillet.ids.length >= 2) {
      // предпросмотр дуги сопряжения: радиус — расстояние от угла до курсора
      const c0 = filletCornerPoint(state.fillet.ids);
      const r = c0 ? Math.max(0.5, Math.hypot(s.x - c0.x, s.y - c0.y)) : 0;
      state.previewShape = filletPreviewArc(state.fillet.ids, r);
      cmd.paramValue(r ? r.toFixed(2) : '', 'R');
    } else if (state.tool === 'rubber' && state.rubber) {
      const R = state.rubber;
      if (R.phase === 1) {
        R.live = {
          x0: Math.min(R.corner.x, s.x), y0: Math.min(R.corner.y, s.y),
          x1: Math.max(R.corner.x, s.x), y1: Math.max(R.corner.y, s.y)
        };
        state.preview = null;
        state.previewPolys = null;
      } else if (R.phase === 3) {
        // Курсор имеет приоритет над числовым draft: ghost показывает
        // реальную деформацию на клоне, а не только вектор смещения.
        R.vec = null;
        const cur = { x: s.x, y: s.y };
        const vec = { x: cur.x - R.base.x, y: cur.y - R.base.y };
        const sk = deps.sk();
        const ghost = rubberLinearPreview(sk, R.box, vec,
          sk.entities.filter(e => e.meta && e.meta.loop != null));
        state.previewPolys = ghost.polys.length ? ghost.polys : null;
        state.preview = [R.base, cur];
      } else {
        state.preview = null;
        state.previewPolys = null;
      }
    } else if (state.tool === 'cutout' && state.cutState && state.cutState.pts.length >= 1) {
      // предпросмотр выреза: ломаная до курсора + замыкание
      const c = state.cutState.pts;
      const poly = c.concat([{ x: s.x, y: s.y }]);
      state.preview = poly.concat([poly[0]]);
    } else if (state.tool === 'trim' && state.trim && state.trim.boundary != null) {
      // в режиме обрезки подсвечиваем элемент под курсором (что останется)
      const e = pickEntity(raw);
      state.hoverTrim = (e && e.id !== state.trim.boundary) ? e.id : null;
      /* КРАСНАЯ подсветка удаляемой части (solidcraft/FluidCAD: удаляемое
         показывают красным до подтверждения). Остаётся та часть, по которой
         кликнули (БАЗИС §9.2.14). */
      state.trimGhost = (e && e.id !== state.trim.boundary)
        ? removedPartByBoundary(deps.sk(), e.id,
          (state.trim.boundaryIds && state.trim.boundaryIds.length) ? state.trim.boundaryIds : state.trim.boundary,
          raw, { keep: state.trim.keep })
        : null;
    } else if (state.tool === 'extend' && state.tmp.length === 2) {
      /* Фантом продления: показываем, куда растянется конец элемента
         (solidcraft preview). Пробуем оба конца — берём тот, что тянется. */
      const e = pickEntity(raw);
      const first = state.tmp[1];
      const end = state.extendEnd == null ? 1 : state.extendEnd;
      state.extendGhost = (e && first && e.id !== first.id)
        ? (extendPreview(deps.sk(), first.id, end, e.id) || extendPreview(deps.sk(), first.id, end ? 0 : 1, e.id))
        : null;
    } else if (state.tmp.length && tmpAllPoints(state.tmp)) {
      const a = state.tmp[state.tmp.length - 1];
      const cur = { x: s.x, y: s.y };
      const T = state.tool, V = state.variant || '';
      state.preview = [a, cur];
      state.previewShape = null;
      state.previewPolys = null;

      /* --- ghost-превью до клика: видно будущий результат, а не только линию --- */
      if (T === 'circle' && V === 'circle3pt') {
        if (state.tmp.length >= 2) {
          const cc = circumcircle3(state.tmp[0], state.tmp[1], cur);
          if (cc) { state.previewShape = { kind: 'circle', c: { x: cc.x, y: cc.y }, r: cc.r }; state.preview = null; }
          else state.preview = [state.tmp[0], state.tmp[1], cur];
        }
      } else if (T === 'circle' && V === 'circle2pt') {
        const c = { x: (state.tmp[0].x + cur.x) / 2, y: (state.tmp[0].y + cur.y) / 2 };
        const r = Math.hypot(cur.x - state.tmp[0].x, cur.y - state.tmp[0].y) / 2;
        if (r > 0.05) { state.previewShape = { kind: 'circle', c, r }; state.preview = null; }
      } else if (T === 'arc' && V === 'arc3pt') {
        if (state.tmp.length >= 2) {
          const g = arcThrough3(state.tmp[0], state.tmp[1], cur);
          if (g) {
            state.previewShape = {
              kind: 'arc', c: { x: g.c.x, y: g.c.y }, r: g.r,
              a1: state.tmp[0], a2: cur, ccw: g.dir
            };
            state.preview = null;
          } else state.preview = [state.tmp[0], state.tmp[1], cur];
        } else state.preview = [state.tmp[0], cur];
      } else if (T === 'rect' && V === 'rect3pt') {
        if (state.tmp.length >= 2) {
          const g = FAM.rectThreePoint(state.tmp[0], state.tmp[1], cur);
          if (g) state.preview = g.pts.concat([g.pts[0]]);
          else state.preview = [state.tmp[0], state.tmp[1], cur];
        } else state.preview = [state.tmp[0], cur];
      } else if (T === 'rect' && (state.tmp.length === 1 || (V === 'rectRounded' && state.tmp.length >= 2))) {
        const b = state.tmp.length >= 2 ? state.tmp[1] : cur;
        state.preview = [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }, { x: a.x, y: a.y }];
      } else if (T === 'slot') {
        if (V === 'slotArc3pt') {
          if (state.tmp.length >= 3 && state.arcSlot) {
            const g = state.arcSlot;
            state.previewPolys = slotPreviewPolys(FAM.slotArc(g.centre, g.r, g.a1, g.a2, 10, g.dir));
            state.preview = null;
          } else if (state.tmp.length >= 2) {
            const g = FAM.arcThrough3(state.tmp[0], state.tmp[1], cur);
            if (g) {
              state.previewShape = { kind: 'arc', c: { x: g.centre.x, y: g.centre.y }, r: g.r, a1: state.tmp[0], a2: cur, ccw: g.dir };
              state.preview = null;
            } else state.preview = [state.tmp[0], state.tmp[1], cur];
          }
        } else if (V === 'slotArcCenter') {
          if (state.tmp.length >= 2) {
            const c = state.tmp[0], st = state.tmp[1];
            const r = Math.hypot(st.x - c.x, st.y - c.y);
            const a1 = Math.atan2(st.y - c.y, st.x - c.x);
            state.previewPolys = slotPreviewPolys(FAM.slotArc(c, r, a1, a1 + Math.PI / 2, 10, true));
            state.preview = null;
          }
        } else {
          const g = V === 'slotOverall' ? FAM.slotOverall(state.tmp[0], cur, 10)
            : V === 'slotCenterPoint' ? FAM.slotCenterPoint(state.tmp[0], cur, 10)
              : FAM.slotStadium(state.tmp[0], cur, 10);
          if (g) { state.previewPolys = slotPreviewPolys(g); state.preview = null; }
        }
      } else if (T === 'polygon') {
        const PV = state.variant || 'polyInscribed';
        if (PV === 'polyEdge' && state.tmp.length >= 2) {
          const pts = FAM.polygonPoints('edge', { p0: state.tmp[0], p1: state.tmp[1], sides: 6 });
          if (pts) state.preview = pts.concat([pts[0]]);
        } else if (PV !== 'polyEdge') {
          const rr = Math.hypot(cur.x - state.tmp[0].x, cur.y - state.tmp[0].y);
          const pts = FAM.polygonPoints(PV === 'polyCircumscribed' ? 'circumscribed' : 'inscribed',
            { center: state.tmp[0], radius: rr, sides: 6 });
          if (pts) { state.preview = pts.concat([pts[0]]); state.previewShape = null; }
        }
      } else if (T === 'polyline' || T === 'spline') {
        state.preview = state.tmp.concat([cur]);
      }

      // предпросмотр фигуры: окружность / эллипс / дуга
      if (T === 'circle' && V !== 'circle2pt' && V !== 'circle3pt' && state.tmp.length === 1) {
        const r = Math.hypot(s.x - a.x, s.y - a.y);
        state.previewShape = r > 0.05 ? { kind: 'circle', c: { x: a.x, y: a.y }, r } : null;
        cmd.paramValue(r > 0.05 ? r.toFixed(2) : '');
      } else if (T === 'ellipse' && state.tmp.length === 1) {
        const rx = Math.abs(s.x - a.x), ry = Math.abs(s.y - a.y);
        state.previewShape = (rx > 0.5 && ry > 0.5) ? { kind: 'ellipse', c: { x: a.x, y: a.y }, rx, ry } : null;
        cmd.paramValue(rx > 0.5 && ry > 0.5 ? `${rx.toFixed(1)}×${ry.toFixed(1)}` : '');
      } else if (T === 'arc' && V !== 'arc3pt' && state.tmp.length === 1) {
        const r = state.arcRadius || Math.hypot(s.x - a.x, s.y - a.y);
        const c = arcCenterAt(a, { x: s.x, y: s.y }, r);
        state.previewShape = c
          ? { kind: 'arc', c: { x: c.x, y: c.y }, r, a1: { x: a.x, y: a.y }, a2: { x: s.x, y: s.y }, ccw: true }
          : null;
        cmd.paramValue(r > 0.05 ? r.toFixed(2) : '');
      } else if (T === 'line' && state.tmp.length === 1) {
        cmd.paramValue(usDist(a, { x: s.x, y: s.y }).toFixed(2));
      }
    } else if (state.tmp.length) {
      /* Entity-ghost (gap 2D-аудита P0-3 #4): в state.tmp лежат сущности/стороны,
         а не точки — generic preview запрещён (tmpAllPoints). Строим фантом
         результата самого инструмента (auxParallel/auxNormal/bisector/circle2tan);
         click/commit не меняются — фантом использует те же чистые функции геометрии. */
      state.preview = null; state.previewShape = null; state.previewPolys = null;
      const T = state.tool, V = state.variant || '';
      const entityTool = T === 'auxParallel' || T === 'auxNormal' || T === 'bisector'
        || (T === 'circle' && V === 'circle2tan');
      if (entityTool && s) {
        if (T === 'circle') state.cursor = raw;   // near для commitCircle2tan (как circle3tan)
        // параметры из панели: R — circle2tan, L (расстояние) — auxParallel (geomtools.js)
        let radius = null, dist = null;
        if (T === 'circle') {
          const rv = parseFloat(cmd.paramValueOf());
          radius = Number.isFinite(rv) ? rv : null;
        } else if (T === 'auxParallel') {
          const lv = parseFloat(cmd.paramValueOf('L'));
          dist = Number.isFinite(lv) && Math.abs(lv) > 1e-9 ? lv : null;   // NaN guard
        }
        const g = entityToolGhost({
          sk: deps.sk(), tool: T, variant: V, tmp: state.tmp, cursor: s,
          secondEntity: T === 'bisector' ? pickEntity(raw) : null,
          radius, dist,
        });
        if (g) { state.previewPolys = g.polys; state.previewShape = g.shape; }
      }
    } else { state.preview = null; state.previewShape = null; state.previewPolys = null; }
    draw();
  }

  /* --- keyboard handling (вынесено из ui.js, Ф1 продолжение) --- */

  /* Символы, которыми вводят ЧИСЛО в поле параметра (цифры и десятичный
     разделитель — «,» в русской раскладке). */
  const NUM_KEY = /^[0-9.,]$/;
  const CYR = {
    a: 'ф', b: 'и', c: 'с', d: 'в', e: 'у', f: 'а', g: 'п', h: 'р', i: 'ш', j: 'о',
    k: 'л', l: 'д', m: 'ь', n: 'т', o: 'щ', p: 'з', q: 'й', r: 'к', s: 'ы', t: 'е',
    u: 'г', v: 'м', w: 'ц', x: 'ч', y: 'н', z: 'я'
  };
  /** Клавиша совпадает с латинской буквой или с её аналогом в русской раскладке. */
  const keyIs = (ev, letter) => {
    const k = String(ev.key || '').toLowerCase();
    return k === letter || k === CYR[letter];
  };
  /** Латинская буква нажатой клавиши (учёт русской раскладки) или null. */
  const letterOf = ev => {
    for (const letter of Object.keys(CYR)) if (keyIs(ev, letter)) return letter;
    return null;
  };
  /** Нормализованный хоткей события: 'x' / 'shift+x' ( commands.js: entryForHotkey ). */
  const hotkeyOf = ev => {
    const letter = letterOf(ev);
    if (!letter) return null;
    return ev.shiftKey ? 'shift+' + letter : letter;
  };

  /**
   * Диспетчер по реестру: инструмент / ограничение / действие / панель.
   * @returns {boolean} событие обработано
   */
  function runRegistryEntry(e) {
    if (!e) return false;
    if (e.kind === 'tool') { setTool(e.tool || e.id); return true; }
    if (e.kind === 'constraint') { applyConstraint(e.id, e.arity); return true; }
    if (e.kind === 'panel') { openSketchPanel(e.id); return true; }
    if (e.kind === 'action') {
      if (e.id === 'tangent') applyTangency();
      else if (e.id === 'unconstrain') removeConstraintsOnSelection();
      else if (e.id === 'dims') {
        const n = placeAutoDims();
        toast(n ? 'Размеров поставлено: ' + n : 'Размеры не поставлены', n ? 'ok' : 'info');
        togglePanel('dims');
      }
      return true;
    }
    return false;
  }

  function key(ev) {
    if (!editable) return;
    // поля ввода перехватывают клавиши первыми — иначе Esc закрыл бы весь режим
    const tg = ev.target;
    const isField = !!(tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable));
    /* Цифровой ввод при активном параметре уходит В ПОЛЕ параметра, а не в
       командную строку и не в палитру команд 3D (AutoCAD: цифра задаёт текущий
       параметр). Без этого «10» превращалось в команду и значение ввести было
       невозможно. */
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && NUM_KEY.test(ev.key || '')) {
      const inCmdLine = !!(tg && tg.classList && tg.classList.contains('rcad-cmd-line'));
      if (!isField || inCmdLine) {
        if (cmdBar.insertParam(ev.key)) {
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      }
    }
    if (isField) return;

    /* Набор команды (Rhino): вне активной команды и вне текстового поля
       печать символа фокусирует командную строку и вставляет символ.
       Автодополнение появляется сразу; Enter выбирает лучший вариант,
       стрелки — навигация по списку, Esc — отмена. */
    const noActiveCommand = !(state.session && !state.session.done)
      && (!state.tool || state.tool === 'select');
    if (noActiveCommand && cmdBar && cmdBar.focusCommandWithText
      && !ev.ctrlKey && !ev.metaKey && !ev.altKey
      && ev.key && ev.key.length === 1 && /[\p{L}\p{N}]/u.test(ev.key)) {
      cmdBar.focusCommandWithText(ev.key);
      ev.stopPropagation();
      ev.preventDefault();
      return;
    }

    /* Алиасы параметров команды (Rhino: _Radius, _Diameter, _Distance).
       При активной команде и фокусе вне текстового поля нажатие алиаса
       фокусирует соответствующее поле параметров в нижней полосе. */
    if (cmdBar && cmdBar.hasParams() && cmdBar.focusParamByAlias
      && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key && ev.key.length === 1) {
      if (cmdBar.focusParamByAlias(ev.key)) {
        ev.stopPropagation();
        ev.preventDefault();
        return;
      }
    }

    if (state.target === 'section' && sectionHistory) {
      const section = sectionHistory();
      if (section && section.key && section.key(ev)) {
        ev.stopPropagation(); ev.preventDefault(); return;
      }
      if (section && ev.key === 'Enter' && section.finish && section.finish()) {
        ev.stopPropagation(); ev.preventDefault(); return;
      }
      if (section && ev.key === 'Escape' && section.cancel && section.cancel()) {
        ev.stopPropagation(); ev.preventDefault(); return;
      }
      if (section && ev.key === 'Delete' && section.deleteSelection && section.deleteSelection()) {
        ev.stopPropagation(); ev.preventDefault(); return;
      }
    }
    /* В цели «Сечение» история принадлежит отдельному редактору, а не скетчу
       детали. Маршрутизируем физические Ctrl+Z/Y (в том числе в русской
       раскладке), чтобы не отменять чужую геометрию. */
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && state.target === 'section' && sectionHistory) {
      const hk = String(ev.key || '').toLowerCase();
      const code = String(ev.code || '');
      const isSectionHistory = (letter, physical) => hk === letter || code === physical;
      const section = sectionHistory();
      if (section && (isSectionHistory('z', 'KeyZ') || isSectionHistory('y', 'KeyY'))) {
        ev.stopPropagation(); ev.preventDefault();
        if (isSectionHistory('z', 'KeyZ')) {
          if (ev.shiftKey) section.redo(); else section.undo();
        } else section.redo();
        return;
      }
    }
    /* TAB / SHIFT+TAB — переход по ОПЦИЯМ КОМАНДЫ (AutoCAD: опции команды
       перебираются клавишей Tab; Shift+Tab — обратно). Работает, когда фокус
       на холсте: поля параметров (R, сторона, режим, …) подхватывают фокус по
       очереди. */
    if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      ev.stopPropagation(); ev.preventDefault();
      cmdBar.cycleParams(ev.shiftKey ? -1 : 1);
      return;
    }
    // история: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z)
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      const hk = String(ev.key || '').toLowerCase();
      const code = String(ev.code || '');
      // Раскладка не должна ломать хоткеи: в русской раскладке физическая
      // клавиша Z приходит как «я», Y — как «н». code — стабильный идентификатор.
      const isHotkey = (letter, physical) => hk === letter || code === physical;
      if (isHotkey('z', 'KeyZ')) { ev.stopPropagation(); ev.preventDefault(); if (ev.shiftKey) hist.redo(); else hist.undo(); return; }
      if (isHotkey('y', 'KeyY')) { ev.stopPropagation(); ev.preventDefault(); hist.redo(); return; }
      // Ctrl+A — «выделить всё» (БАЗИС §5.9)
      if (isHotkey('a', 'KeyA') && !ev.shiftKey) { ev.stopPropagation(); ev.preventDefault(); selectAll(); return; }
      // Ctrl+S в 2D-режиме: ПРАВКИ ПРИМЕНЯЮТСЯ к детали, редактор закрывается.
      // ФАЙЛ НЕ ПИШЕТСЯ — выгрузка model.xml это отдельное действие в 3D-режиме
      // (Ctrl+S / «Сохранить в файл»). Раньше кнопка/хоткей чертежа выбрасывали
      // файл без спроса (жалоба пользователя).
      if (isHotkey('s', 'KeyS') && !ev.shiftKey) {
        ev.stopPropagation(); ev.preventDefault();
        saveModel();
        return;
      }
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    if (ev.key === 'Escape') {
      ev.stopPropagation(); ev.preventDefault();
      // Esc: сначала отменяем текущий шаг команды, потом — инструмент,
      // потом — выделение, и только затем закрываем редактор.
      if (state.tmp.length || state.pick != null || state.rubber || state.drag
        || (state.session && state.session.idx > 0)
        || (state.moveState && state.moveState.phase > 0)
        || (state.mod && state.mod.phase > 0)) {
        cancelStep();
        toast('Шаг отменён');
        return;
      }
      if (state.nodeEdit) {
        exitNodeEdit();
        toast('Режим узлов выключен', 'ok');
        return;
      }
      if (state.tool !== 'select') {
        cancelCommand();
        toast('Команда отменена', 'ok');
        return;
      }
      if (state.sel.size) {
        state.sel.clear();
        state.selGranular = false;
        setActiveEntity('contour:0');   // снятие выделения — возврат к контуру детали
        draw(); refreshSelectionInfo(); toast('Выделение снято', 'ok'); return;
      }
      cancel();
      return;
    }
    // SPACE — подтверждение активной команды (Rhino: Space = Enter).
    // Если команды нет — переключение стороны (лицевая ↔ обратная).
    if (ev.key === ' ' || ev.code === 'Space') {
      ev.stopPropagation(); ev.preventDefault();
      const hasCommand = (state.session && !state.session.done)
        || (state.tool === 'assign' && state.assign)
        || ((state.tool === 'polyline' || state.tool === 'spline') && state.tmp.length > 1)
        || (state.tool === 'join' && state.join && state.join.ids && state.join.ids.length >= 2);
      if (hasCommand && confirmCommand) {
        confirmCommand();
      } else {
        setFace(deps.face() === 'top' ? 'bottom' : 'top');
      }
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'assign' && state.assign && state.target !== 'section') {
      ev.stopPropagation(); ev.preventDefault();
      if (confirmCommand) confirmCommand();
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'join') {
      ev.stopPropagation();
      applyJoin();
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'split2' && state.split2 && state.split2.phase === 3) {
      ev.stopPropagation();
      const S = state.split2;
      const e = M.entityOf(deps.sk(), S.ent);
      const arc = S.arcs ? S.arcs.list[S.arcs.hot] : null;
      if (!e || !arc) { fail('Укажите дугу окружности'); return; }
      const nid = circleToArc(deps.sk(), e, arc);
      resetSplit2();
      clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
      toast(nid ? 'Окружность заменена дугой' : 'Не удалось заменить окружность дугой', nid ? 'ok' : 'err');
      return;
    }
    /* Enter — завершить многошаговый ввод сессии (ломаная/сплайн). */
    if (ev.key === 'Enter' && state.session && state.session.enter()) {
      ev.stopPropagation();
      syncSessionPreview(state);   // P0-1: сбросить ghost после перехода шага
      draw();
      return;
    }
    if (ev.key === 'Enter' && (state.tool === 'polyline' || state.tool === 'spline') && state.tmp.length > 1) {
      ev.stopPropagation();
      finishChain();
      draw();
      return;
    }
    /* Enter в modify-операции: конец выбора объектов; для прямоугольного
       массива — направление по умолчанию (ось X скетча). */
    if (ev.key === 'Enter' && MOD_TOOLS.has(state.tool) && state.mod) {
      const MS = state.mod;
      if (MS.phase === 0) {
        MS.ids = [...state.sel];
        if (!MS.ids.length) { fail('Сначала выберите объекты'); return; }
        MS.phase = 1;
        MS.ghostSk = JSON.parse(JSON.stringify(deps.sk()));
        cmd.set(1, modPrompt(MS));
        draw(); return;
      }
      if (MS.phase === 1 && state.tool === 'pattern' && state.variant !== 'patternCirc') {
        MS.p2 = { x: MS.base.x + 1, y: MS.base.y };
        MS.phase = 3;
        setupPatternParams(MS);
        draw(); return;
      }
    }
    if (ev.key === 'Enter' && state.tool === 'dim' && state.dimChainMode && state.dimChainMode !== 'single' && state.tmp.length > 1) {
      ev.stopPropagation();
      buildDimChain();
      draw();
      return;
    }
    if (ev.key === 'Enter' && state.tool === 'cutout' && state.cutState && state.cutState.pts.length >= 3) {
      ev.stopPropagation();
      commitCutout(state.cutState.pts);
      draw();
      return;
    }
    // --- навигация вида ---
    if (ev.key === 'Home') { ev.stopPropagation(); fitAll(); return; }
    if (ev.key === '+' || ev.key === '=' || ev.code === 'NumpadAdd') {
      ev.stopPropagation();
      const area = deps.area();
      view3d.zoomAt(area.x + area.w / 2, area.y + area.h / 2, 1 / 1.25, deps.rw(), deps.rh());
      draw();
      return;
    }
    if (ev.key === '-' || ev.code === 'NumpadSubtract') {
      ev.stopPropagation();
      const area = deps.area();
      view3d.zoomAt(area.x + area.w / 2, area.y + area.h / 2, 1.25, deps.rw(), deps.rh());
      draw();
      return;
    }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.stopPropagation();
      const step = ev.shiftKey ? 120 : 40;
      const dx = ev.key === 'ArrowLeft' ? step : ev.key === 'ArrowRight' ? -step : 0;
      const dy = ev.key === 'ArrowUp' ? step : ev.key === 'ArrowDown' ? -step : 0;
      view3d.pan(dx, dy, deps.rw(), deps.rh());
      draw();
      return;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.nodeEdit && state.nodeEdit.sel.size) {
      ev.stopPropagation();
      removeSelectedNodes();
      return;
    }
    /* Размер выбран (state.activeDim) — Delete удаляет его. */
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.activeDim != null) {
      ev.stopPropagation();
      const dimId = state.activeDim;
      const d = (deps.sk().dims || []).find(x => x && x.id === dimId);
      if (d) {
        deps.sk().dims = deps.sk().dims.filter(x => x.id !== dimId);
        state.activeDim = null;
        if (solveNow) solveNow();
        if (hist) hist.sync();
        if (draw) draw();
        if (refreshSelectionInfo) refreshSelectionInfo();
        if (toast) toast('Размер удалён', 'ok');
      }
      return;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.sel.size) {
      ev.stopPropagation();
      for (const id of state.sel) M.removeEntity(deps.sk(), id);
      state.sel.clear();
      state.selGranular = false;
      refreshSelectionInfo();
      solveNow();
      hist.sync();
      draw();
      return;
    }
    // Shift+H — показывать глифы ограничений всегда
    if (ev.shiftKey && keyIs(ev, 'h')) {
      ev.stopPropagation();
      state.showConstr = !state.showConstr;
      draw();
      return;
    }
    /* Хоткеи — из единого реестра (commands.js): инструменты, ограничения,
       действия, панели. Один индекс для Shift- и без-Shift веток. */
    const hk = hotkeyOf(ev);
    if (hk && runRegistryEntry(entryForHotkey(hk))) {
      ev.stopPropagation();
      return;
    }
  }

  return { up, move, key };
}
