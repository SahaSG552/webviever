// selecttools.js — assign/select ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, второй инкремент):
// assign (assignPick), select (nodeEdit, grip-логика, box selection).
//
// createSelectToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleSelectTool(ev, raw, p, s) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// Поведение не меняется: state.nodeEdit, ctrl/shift-семантика, box selection,
// вставка вершины, drag, toasts, draw/refreshPanel сохранены.
// `return` из downInner заменён на `return true` (ветка отработала).
//
// sk — let хоста, читается через deps.getSk() (getter) — избегаем staleness
// после переприсваиваний sk (solve, undo, extension и т.д.).
// state — const хоста, передаётся по ссылке (mutable-поля читаются напрямую,
// как в inline-версии). ev/raw/p — параметры вызова downInner.
// Host-функции (pickEntity, pickGrip, draw, toast и т.д.) — function
// declarations хоста (hoisted) или импорты, передаются по ссылке;
// TDZ-проблем нет: фабрика вызывается после объявления всех const deps.

export const NODE_EDIT_PROMPT = 'Режим узлов: выберите узлы, перетащите их или кликните по ребру для вставки вершины';

/** Сброс режима узлов при смене инструмента; выделение сущностей сохраняется. */
export function resetNodeEditState(state) {
  state.nodeEdit = null;
  state.hoverGrip = null;
}

/**
 * Создать обработчик assign/select веток downInner.
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {Function} deps.getSk getter текущего скетча (sk — let хоста)
 * @param {object} deps.M модель (pointOf, entityOf, entityPoints)
 * @param {Function} deps.project проекция мира в пиксели холста
 * @param {Function} deps.screenPos позиция курсора в пикселях холста
 * @param {number} deps.GRip_PX порог захвата grip в пикселях
 * @param {string} deps.WORLD_FREE ключ мира «free»
 * @param {object} deps.hist история (sync)
 * @param {Function} deps.pickGrip захват grip под курсором
 * @param {Function} deps.gripId id grip
 * @param {Function} deps.gripTarget hedef grip
 * @param {Function} deps.splitEntityAt вставка вершины в ребро
 * @param {Function} deps.unitOf единица владельца сущности
 * @param {Function} deps.unitElements элементы единицы
 * @param {Function} deps.selectUnit выделить единицу
 * @param {Function} deps.selectElements выделить элементы
 * @param {Function} deps.toggleElement переключить элемент в выделении
 * @param {Function} deps.isSolid является ли сущность твёдым телом
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.startNodeDrag начало перетаскивания узла
 * @param {Function} deps.clearNonDriving сброс ведущих constrain
 * @param {Function} deps.solveNow пересчёт решателя
 * @param {Function} deps.snapPoints точки привязки
 * @param {Function} deps.arcState0 состояние дуги для отмены drag
 * @param {Function} deps.refreshSelectionInfo обновить панель выделения
 * @param {Function} deps.addUnitToSel добавить единицу в выделение
 * @param {Function} deps.removeUnitFromSel убрать единицу из выделения
 * @param {Function} deps.worldKeyOf ключ мира сущности
 * @param {Function} deps.setActiveEntity установить активную сущность
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.refreshPanel обновить панель
 * @param {Function} deps.toast всплывающее сообщение
 * @param {Function} deps.assignPick выбор геометрии для назначения
 * @returns {(ev: object, raw: object, p: object, s: object) => boolean} handleSelectTool(ev, raw, p, s)
 */
export function createSelectToolsHandler(deps) {
  const {
    state, cmd, getSk, M, project, screenPos, GRIP_PX, WORLD_FREE, hist,
    pickGrip, gripId, gripTarget, splitEntityAt,
    unitOf, unitElements, selectUnit, selectElements, toggleElement,
    isSolid, pickEntity, pickEntityHit, startNodeDrag,
    clearNonDriving, solveNow, snapPoints, arcState0,
    refreshSelectionInfo, addUnitToSel, removeUnitFromSel,
    worldKeyOf, setActiveEntity, openSectionForCut,
    draw, refreshPanel, toast,
    assignPick,
    dimGripsAll, dimGripTarget, moveDimLineTo,
  } = deps;

  return function handleSelectTool(ev, raw, p, s) {
    const sk = getSk();

    if (state.tool === 'assign') {
      /* GHOST-PREVIEW: частично. ASSIGN — двухфазная операция:
         1) клик выбирает геометрию (assignPick) — ghost не нужен, geometria
            и так видна; 2) ввод параметров в панели — результат операции
            (отверстие/паз/выборка) зависит от параметров и не может быть
            предсказан статическим ghost до ввода. Зафиксировано в тесте
            tools/sketch.operation-ghost.test.mjs. */
      assignPick(raw);
      return true;
    }

    if (state.tool === 'select') {
      /* РЕЖИМ РЕДАКТИРОВАНИЯ УЗЛОВ (AutoCAD NODE / SolidWorks «изменить эскиз» /
         FluidCAD Split+Trim): рамка выбирает узлы, клик по ребру вставляет вершину,
         Delete удаляет выбранные узлы, перетаскивание двигает их все. */
      if (state.nodeEdit) {
        if (cmd) cmd.set(0, NODE_EDIT_PROMPT);
        const ne = state.nodeEdit;
        const ngrip = pickGrip(sk, [...ne.ids], screenPos(ev), project, GRIP_PX);
        if (ngrip) {
          const gid = gripId(ngrip);
          if (ev.ctrlKey) ne.sel.delete(gid);
          else if (ev.shiftKey) ne.sel.add(gid);
          else if (!ne.sel.has(gid)) { ne.sel.clear(); ne.sel.add(gid); }
          const nd = startNodeDrag(ngrip, raw);
          if (nd) { state.drag = nd; state.snapExclude = new Set(nd.ids); }
          draw(); return true;
        }
        const ne2 = pickEntity(raw);
        if (ne2 && ne.ids.has(ne2.id)) {
          const r = splitEntityAt(sk, ne2, p);   // клик по ребру — вставить вершину
          if (r) {
            clearNonDriving(); solveNow(); hist.sync(); draw(); refreshPanel();
            toast('Вставлена вершина', 'ok');
          } else {
            toast('Вершину здесь вставить нельзя', 'info');
            draw();
          }
          return true;
        }
        // пустое место — рамка выбирает УЗЛЫ
        state.drag = { box: true, grips: true, start: raw, shift: ev.shiftKey, ctrl: ev.ctrlKey };
        state.selBox = { x0: raw.x, y0: raw.y, x1: raw.x, y1: raw.y };
        draw(); return true;
      }
      /* Узловая точка (grip) выделенного элемента имеет приоритет над телом
         элемента — как в CAD (FluidCAD: «Vertices win outright»). Захват узла
         тянет связанную геометрию: точку скетча двигает решатель. */
      const granularGesture = !!(ev.ctrlKey && ev.shiftKey);
      const entityHit = pickEntityHit ? pickEntityHit(raw) : null;
      const entityUnder = entityHit ? entityHit.entity : pickEntity(raw);
      const grip = granularGesture ? null
        : pickGrip(sk, state.sel, screenPos(ev), project, GRIP_PX);

      const gTarget = grip ? gripTarget(sk, grip) : null;
      /* Ручка «середина» (перенос элемента целиком) уступает переносу ТЕЛА
         ЕДИНИЦЫ: иначе перетаскивание контура или цепочки двигало бы одно
         звено (дальний конец соседнего остался бы на месте). Операции
         (паз/выборка/сверление) исключены — их нельзя перетаскивать.
         Узловые ручки (концы элемента) приоритет сохраняют. */
      const gripUnit = gTarget && gTarget.entityId != null
        ? unitOf(sk, M.entityOf(sk, gTarget.entityId)) : null;
      const bodyYields = !!(gTarget && gTarget.mode === 'body' && gripUnit
        && gripUnit.kind !== 'cut' && gripUnit.kind !== 'hole'
        && unitElements(sk, gripUnit).length > 1);
      if (grip && gTarget && !bodyYields) {
        const orig = gTarget.points.map(pid => {
          const q = M.pointOf(sk, pid);
          return { x: q ? q.x : 0, y: q ? q.y : 0 };
        });
        /* Ручка «середина отрезка» (mode 'body') — перенос элемента ЦЕЛИКОМ:
           оба конца едут на одно смещение, а не в точку курсора (иначе отрезок
           схлопывался в точку). Опора смещения — сама середина. */
        const isBody = gTarget.mode === 'body';
        const isAxis = gTarget.mode === 'ellipseAxis';
        state.drag = {
          grip, gripTarget: gTarget, start: raw,
          ids: (gTarget.mode === 'radius' || isAxis) ? [] : gTarget.points,
          grabIds: (gTarget.mode === 'radius' || isAxis || isBody) ? [] : gTarget.points.slice(),
          orig,
          // исходная позиция схваченного узла — от неё считается смещение
          grabOrig: isBody
            ? { x: grip.x, y: grip.y }
            : (orig.length ? { x: orig[0].x, y: orig[0].y } : null),
          stay0: snapPoints(),
          radius0: gTarget.mode === 'radius'
            ? ((M.entityOf(sk, gTarget.entityId) || {}).r || null)
            : null,
          /* Осевая ручка эллипса: запоминаем rx/ry — их надо вернуть при
             отмене перетаскивания (Esc). */
          ellipse0: isAxis
            ? (() => { const e = M.entityOf(sk, gTarget.entityId); return e ? { rx: e.rx, ry: e.ry } : null; })()
            : null,
          /* Ручка вершины дуги: запоминаем центр/радиус/направление — их
             надо вернуть при отмене перетаскивания (Esc). */
          arc0: arcState0(gTarget),
          /* Вершина на хорде — предупреждение один раз за перетаскивание. */
          arcApexWarned: false
        };
        // захваченная точка исключается из привязки — иначе узел «прилипает» к себе
        state.snapExclude = new Set(gTarget.points);
        draw();
        return true;
      }
      /* УЗЛЫ РАЗМЕРОВ на холсте: ручка размерной линии — всегда доступна;
         ручка измеряемой точки — только у активного размера (иначе она
         конфликтовала бы с узлами концов отрезков). Клик по узлу выбирает
         размер и начинает перетаскивание. */
      if (dimGripsAll) {
        const active = state.activeDim;
        const sp0 = screenPos(ev);
        let dimGrip = null, bd = GRIP_PX;
        for (const g of dimGripsAll(sk)) {
          /* Ручки всех размеров доступны для клика — иначе размер
             невозможно выбрать (ручки dimpoint скрыты для неактивных).
             Активный размер подсвечивается при отрисовке. */
          const sp = project({ x: g.x, y: g.y });
          if (!sp) continue;
          const dd = Math.hypot(sp.x - sp0.x, sp.y - sp0.y);
          if (dd <= bd) { bd = dd; dimGrip = g; }
        }
        /* При сильно уменьшенном кадре размерная линия может почти лечь на
           геометрию. Не отдаём клик сущности ручке, если геометрия ближе:
           точный клик по самой ручке по-прежнему двигает размерную линию. */
        if (dimGrip && dimGrip.kind === 'dimline' && entityUnder) {
          const entityDistance = entityHit && Number.isFinite(entityHit.distance)
            ? entityHit.distance : 0;
          if (entityDistance <= bd) dimGrip = null;
        }
        if (dimGrip) {
          state.activeDim = dimGrip.dimId;
          const dgTarget = dimGripTarget(sk, dimGrip);
          const dd = (sk.dims || []).find(x => x && x.id === dimGrip.dimId);
          if (dgTarget && dgTarget.mode === 'dimline' && dd) {
            state.drag = {
              dimGrip, dimGripTarget: dgTarget, start: raw,
              dimId: dgTarget.dimId, stay0: snapPoints(), moved: false,
              origAt: dd.at ? { x: dd.at.x, y: dd.at.y } : null,
              origOff: dd.off != null && typeof dd.off === 'object' ? { ...dd.off } : dd.off
            };
            state.snapExclude = new Set();
            draw();
            return true;
          }
          if (dgTarget && dgTarget.mode === 'point' && dgTarget.points.length) {
            const pid = dgTarget.points[0];
            const q = M.pointOf(sk, pid);
            if (q) {
              state.drag = {
                grip: dimGrip,
                gripTarget: { mode: 'point', points: [pid], entityId: null, key: dimGrip.key },
                start: raw, ids: [pid], grabIds: [pid],
                orig: [{ x: q.x, y: q.y }], grabOrig: { x: q.x, y: q.y },
                stay0: snapPoints(), radius0: null, ellipse0: null,
                arc0: null, arcApexWarned: false
              };
              state.snapExclude = new Set([pid]);
              draw();
              return true;
            }
          }
          draw();
          return true;
        }
      }
      const e = entityUnder;
      /* ponytail: ВЕРШИНА приоритетнее тела элемента (FluidCAD: «Vertices win
         outright»). Снап отдаёт кандидата «конец» раньше кандидата «вершина»
         (обе точки совпадают, побеждает первый), поэтому вершину ловим и по
         «концу» — иначе клик по вершине контура тянул ВЕСЬ ОТРЕЗОК. */
      const pt = (s.kind === 'point' || s.kind === 'endpoint') ? M.pointOf(sk, s.id) : null;
      if (pt) {
        // вершина может принадлежать нескольким элементам — берём владельца
        const owners = sk.entities.filter(en => isSolid(en) && M.entityPoints(en).includes(pt.id));
        /* ВЫДЕЛЕНИЕ ПО ЕДИНИЦЕ (итерация 44): клик по вершине выделяет
           ЕДИНИЦУ владельца точки (контур/операцию/цепочку), а не отдельные
           элементы; Ctrl+Shift — посегментно, один элемент-владелец. */
        const granular = granularGesture;
        const wasGranular = state.selGranular;   // ПРЕЖНИЙ режим — читаем ДО записи
        state.selGranular = granular;
        const unit = owners.length ? unitOf(sk, owners[0]) : null;
        const ownerId = owners.length ? owners[0].id : null;
        if (granular) {
          /* Ctrl+Shift — клик ПЕРЕКЛЮЧАЕТ элемент (множественный выбор). */
          if (wasGranular) toggleElement(sk, state, ownerId);
          else selectElements(sk, state, ownerId != null ? [ownerId] : []);
        } else if (ev.ctrlKey) {
          removeUnitFromSel(sk, unit);
          refreshSelectionInfo(); draw(); return true;
        } else if (ev.shiftKey) {
          addUnitToSel(sk, unit);
        } else if (unit) {
          /* Граб вершины УЖЕ ВЫБРАННОГО элемента (посегментное выделение) —
             выделение не трогаем: иначе выбор пропадёт ещё до начала переноса. */
          const keep = wasGranular && ownerId != null && state.sel.has(ownerId);
          if (!keep) selectUnit(sk, state, unit);
        } else {
          state.sel.clear();
        }
        if (openSectionForCut && !ev.shiftKey && !ev.ctrlKey && !granular) {
          const cutOwner = owners.find(en => en.meta && en.meta.role === 'cut');
          if (cutOwner) openSectionForCut(cutOwner);
        }
        state.drag = {
          point: pt.id, start: raw, orig: [{ x: pt.x, y: pt.y }],
          grabOrig: { x: pt.x, y: pt.y }, stay0: snapPoints()
        };
        // захваченная точка исключается из привязки — иначе узел «прилипает» к себе
        state.snapExclude = new Set([pt.id]);
      } else if (e) {
        /* ВЫДЕЛЕНИЕ ПО ЕДИНИЦЕ (итерация 44): по умолчанию — вся сущность
           (контур детали / операция / нарисованная цепочка); Ctrl+Shift —
           посегментно, только этот элемент. */
        const granular = granularGesture;
        const wasGranular = state.selGranular;   // ПРЕЖНИЙ режим — читаем ДО записи
        const already = !!(state.sel && state.sel.has(e.id));
        state.selGranular = granular;
        const unit = unitOf(sk, e);
        if (granular) {
          /* Ctrl+Shift — клик ПЕРЕКЛЮЧАЕТ элемент (множественный выбор). */
          if (wasGranular) toggleElement(sk, state, e.id);
          else selectElements(sk, state, [e.id]);
        } else if (wasGranular && already) {
          /* Граб УЖЕ ВЫБРАННОГО элемента: выделение не трогаем — иначе оно
             теряется ещё до начала перетаскивания, и выбранные элементы
             нельзя сдвинуть вместе (итерация 49). */
        } else if (ev.ctrlKey) {
          removeUnitFromSel(sk, unit);
          refreshSelectionInfo(); draw(); return true;
        } else if (ev.shiftKey) {
          addUnitToSel(sk, unit);
        } else {
          selectUnit(sk, state, unit);
        }
        /* выбранный элемент задаёт активную сущность (мир): новые построения
           попадают в неё — контур детали, вырез или операцию.
           СВОБОДНАЯ геометрия активную сущность не перехватывает: нарисованное
           сечение паза лежит в мире «free», и после его выделения контекстное
           меню операции («Изменить сущность: Паз с профилем») стало бы
           недоступно — активной сущностью стал бы мир «free». */
        const wk = worldKeyOf(e);
        if (wk !== WORLD_FREE || !/^(cut|hole):/.test(state.activeEntity)) setActiveEntity(wk);
        /* Одиночный клик по траектории паза открывает его профиль в панели
           «Сечение паза». При добавлении/снятии из выделения не переключаем цель. */
        if (openSectionForCut && !ev.shiftKey && !ev.ctrlKey && !granular) {
          openSectionForCut(e);
        }
        refreshSelectionInfo();
        // отверстия и пазы — операции модели: их нельзя «перетащить» в скетче,
        // они правятся в таблице операций (иначе выделение двигает отверстие
        // в чертеже, но не в модели — выглядит как «случайное» поведение).
        if (e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut')) {
          toast('Отверстие/паз правится в таблице операций', 'info');
          draw();
          return true;
        }
        const cp = (pid) => { const q = M.pointOf(sk, pid); return { x: q.x, y: q.y }; };
        /* ТЕЛО ЕДИНИЦЫ (итерация 44): тянем элемент — едет вся единица
           (контур/операция/цепочка целиком), как в CAD. Посегментно
           (Ctrl+Shift) — тянется только этот элемент. */
        const whole = !granular;
        /* ПЕРЕНОС ВЫБРАННЫХ ЭЛЕМЕНТОВ (итерация 49): выделение посегментное
           и схвачен уже выбранный элемент — двигаем ВЫБРАННЫЕ элементы, а не
           всю единицу («после выделения элементов я хочу их переместить
           курсором»). Точки берём у всех выбранных элементов — иначе едет
           только один из них. */
        const moveSel = !granular && wasGranular && already && state.sel.size > 0;
        const ids = moveSel
          ? [...new Set([...state.sel].flatMap(id => {
              const x = M.entityOf(sk, id);
              return x ? M.entityPoints(x) : [];
            }))]
          : (whole
              ? [...new Set(unitElements(sk, unit).flatMap(x => M.entityPoints(x)))]
              : (e.type === 'line' ? [e.p1, e.p2] : [e.c]));
        state.drag = { id: e.id, start: raw, ids, orig: ids.map(cp), stay0: snapPoints() };
      } else {
        // пустое место → рамка выделения (лево→право — «в окне», право→лево — «через»)
        state.drag = {
          box: true, start: raw, shift: ev.shiftKey, ctrl: ev.ctrlKey,
          base: (ev.shiftKey || ev.ctrlKey) ? new Set(state.sel) : null
        };
        state.selBox = { x0: raw.x, y0: raw.y, x1: raw.x, y1: raw.y };
      }
      draw();
      return true;
    }
    return false;
  };
}
