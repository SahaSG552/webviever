// pointer.js — обработчики pointer-событий 2D-редактора (ввод-машина per-tool).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция: up(ev), move(ev) → модуль).
//
// createPointerHandlers(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает объект обработчиков. Поведение не меняется:
// тела up(ev) и move(ev) идентичны inline-версиям, регистрация событий и
// порядок вызовов сохранены хостом. Живой скетч (let sk в ui.js) читается
// через getter deps.sk() в КАЖДОМ месте использования — как в inline-версии,
// где каждый reference читал живое значение (solveNow может переassign sk).
// Размер области чертежа (let rw/rh в ui.js, меняются на resize) читается
// через getter'ы deps.rw()/deps.rh(). Остальные deps — функции и константы
// хоста, переданные по ссылке.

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
 * @returns {{ up: (ev: PointerEvent) => void, move: (ev: PointerEvent) => void }}
 *         обработчики (up — pointerup, move — pointermove)
 */
export function createPointerHandlers(deps) {
  const {
    state, hist, M, project, selectInBoxLocal, openCtxMenuAt,
    snapPoints, solveNow, conflictNames, refreshSelectionInfo, toast, draw,
    gripsInBox, gripId, boxSelectUnits, isSolid, applyBoxSelection,
    view3d, cmdBar, cmd, localOf, screenOf, screenPos, isManipulating, snapPoint,
    pickEdgeAt, livePanel, pickGrip, GRIP_PX, pickEntity,
    arcThrough3, circumcircle3, arcCenterAt, FAM, slotPreviewPolys, usDist,
    solveDrag, setArcRadius, setCircleRadius, fail,
    updateOffsetPreview, updateFilletPreview, previewMove, previewRotate,
    updateModPreview, updateSplitPreview, filletCornerPoint, filletPreviewArc,
    removedPartByBoundary, extendPreview, MOD_TOOLS,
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
      draw();
      return;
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
    /* Курсор выбирает одно из решений (вписанная/вневписанные) для окружности,
       касательной к трём сторонам (solidcraft circle.three_tangent, near). */
    if (state.tool === 'circle' && state.variant === 'circle3tan'
        && state.tan3 && state.tan3.lines.length === 3) {
      state.cursor = raw;
      draw();
      return;
    }
    /* ЖИВОЙ ПРЕДПРОСМОТР перемещения/поворота: после базовой точки объект
       едет за курсором (AutoCAD MOVE: base point → объект следует за курсором
       → клик фиксирует). Числовой ввод в панели параметров — параллельно. */
    if ((state.tool === 'move' || state.tool === 'rotate') && state.moveState && state.moveState.phase === 1) {
      const MV = state.moveState;
      if (state.tool === 'move') {
        const dx = s.x - MV.base.x, dy = s.y - MV.base.y;
        previewMove(MV, dx, dy);
        cmd.paramValue(`${dx.toFixed(2)} ${dy.toFixed(2)}`);
      } else {
        const a = Math.atan2(s.y - MV.base.y, s.x - MV.base.x) * 180 / Math.PI;
        previewRotate(MV, a);
        cmd.paramValue(a.toFixed(2));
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
      } else if (R.phase === 3) {
        state.preview = [R.base, { x: s.x, y: s.y }];
      } else state.preview = null;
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
    } else if (state.tmp.length) {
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
    } else { state.preview = null; state.previewShape = null; state.previewPolys = null; }
    draw();
  }

  return { up, move };
}
