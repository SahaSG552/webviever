// session-context.js — явный интерфейс сессии 2D для панелей (panelCtx).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция: panelCtx() → модуль).
//
// createPanelCtx(deps) принимает явный deps-интерфейс хоста (src/sketch/ui.js)
// и возвращает функцию panelCtx(), собирающую объект контекста панелей
// (buildStandardPanel, панели ui/panels.js — публичный контракт не меняется).
// Поведение не меняется: те же поля и callback'ы, те же моменты чтения —
// короткие поля (sk/panel/face/thick/ext/cutEdits) — снимок на момент вызова
// panelCtx(); callback'ы читают живые значения сессии через getters
// (sk, face, ext, exprState) и поздно объявленные const хоста
// (cmd, sectionController, autoDimOpts).

/**
 * Создать фабрику контекста панелей 2D-редактора.
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {() => object} deps.sk живой скетч (let в ui.js)
 * @param {object} deps.panel панель модели — panel.cuts/holes/butts (const)
 * @param {() => string} deps.face активная грань ('top' | 'bottom') (let)
 * @param {number} deps.thick толщина панели (const)
 * @param {() => object} deps.ext живой габарит (let)
 * @param {object} deps.cutEdits карта правок пазов (const)
 * @param {object} deps.state общее состояние 2D-редактора (const)
 * @param {object} deps.hist undo-стек (const)
 * @param {object} deps.node узел модели (параметр openSketchMode)
 * @param {object} deps.M модель (namespace import)
 * @param {() => object} deps.exprState живое состояние выражений (let)
 * @param {() => object} deps.cmd командная строка (const, объявлена позже в ui.js)
 * @param {() => object} deps.sectionController контроллер панели «Сечение паза»
 * @param {() => object} deps.autoDimOpts настройки авторазмеров (const)
 * @param {...*} остальные deps — функции и константы хоста, используемые
 *        callback'ами контекста (см. тело panelCtx ниже)
 * @returns {() => object} panelCtx() — сборка контекста панелей
 */
export function createPanelCtx(deps) {
  return function panelCtx() {
    // Снимок на момент вызова — как короткие поля inline panelCtx.
    const sk = deps.sk();
    const panel = deps.panel;
    const face = deps.face();
    const thick = deps.thick;
    const ext = deps.ext();
    const cutEdits = deps.cutEdits;
    const {
      state, hist, node, M, toast, fail, SIDE_NAME, mapX, isSolid, visibleOn,
      draw, dimStyleOf, setDimStyle, elementProps, entityTree, unitsCache,
      buildHoleTable, grooveInfo, edgeRows, edgeSummary, edgeFaces, removeButt,
      facesOfPanel, assignButtsTo, setDimValue, loopsOf, applyOffset, deleteLoop,
      setOuterLoop, deleteAux, loadUser, holeEntity, editHoleOp, applyHoleSize,
      selectHole, getCutEdit, setCutEdit, selectCut, consts, setConst, addConst,
      removeConst, setDimName, setDimExpr, setPanelSize, exprFocus,
      clearNonDriving, livePanel, commitButts, setActiveEntity, activeOpInfo,
      setOpParam, refreshPanel, solveNow, setElementProp, withDimRebind,
      systemConsts, placeAutoDims, clearAutoDims, autoDimCount, setTool,
      removeConstraintsOnSelection, removeConstraintById, constraintsList,
      setOpKind, assignSectionToActiveOp, saveSectionToLibrary,
      renameProfileInLibrary, deleteProfileInLibrary, exportProfileLibrary,
      importProfileLibrary, openCtxMenuAt, openSketchPanel, openEdgeConfig2D,
      addEdgeToAllFaces, clearAllEdges,
    } = deps;
    return {
      sk, panel, face, thick, ext, cutEdits,
      setTool,
      /* ЕДИНИЦЫ ВЫДЕЛЕНИЯ (итерация 44): панель «Сущности» подсвечивает
         строку выделенной единицы (не только активной сущности). */
      selUnits: () => [...unitsCache().get()],
      isSolid, visibleOn, draw,
      // стиль размеров (Ф5г): чтение и запись патчем + перерисовка
      getDimStyle: () => dimStyleOf(deps.sk()),
      setDimStyle: patch => { setDimStyle(deps.sk(), patch); hist.sync(); draw(); },
      sideName: f => SIDE_NAME[f] || f,
      setSelection: ids => { state.sel = new Set(ids); state.selGranular = false; },
      setActiveDim: id => { state.activeDim = id; },
      // свойства выделенного элемента (панель «Скетч»)
      selIds: () => [...state.sel],
      elementProps: id => elementProps(deps.sk(), id),
      setElementProp: (id, key, value) => setElementProp(id, key, value),
      // дерево сущностей и активная сущность (панель «Сущности»)
      node, thickness: thick,
      entityTree: () => entityTree(node, thick, deps.sk(), deps.face()),
      activeEntity: () => state.activeEntity,
      setActiveEntity: id => setActiveEntity(id),
      // параметры активной операции (по общему словарю)
      activeOp: () => activeOpInfo(),
      setOpParam: (key, value) => setOpParam(key, value),
      // профиль операции (итерация 47): сечение из выбранного контура и
      // сохранение его в библиотеку — panel «Сущности» зовёт именно это
      assignSectionToOp: idx => assignSectionToActiveOp(idx),
      saveSectionToLibrary: (idx, name) => saveSectionToLibrary(idx, name),
      /* библиотека профилей (итерация 51): переименование, удаление,
         выгрузка и загрузка — те же функции, что и в публичном API */
      profileLib: {
        list: () => loadUser(),
        rename: (id, name) => renameProfileInLibrary(id, name),
        remove: id => deleteProfileInLibrary(id),
        exportFile: () => exportProfileLibrary(),
        importFile: () => importProfileLibrary(),
      },
      // отверстия
      holeRows: buildHoleTable(panel.holes || [], thick, mapX),
      holeEntity, selectHole, editHole: editHoleOp, applyHoleSize,
      // пазы
      grooveInfo: i => grooveInfo((panel.cuts || [])[i], thick),
      getCutEdit, setCutEdit, selectCut,
      /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): открыть панель сечения для операции */
      openSectionEditor: idx => deps.sectionController().openEditor(idx),
      // кромки
      edgeRows: edgeRows(livePanel()),
      edgeSummary: edgeSummary(edgeRows(livePanel())),
      edgeFaces: edgeFaces(livePanel()),
      showEdges: () => state.showEdges,
      setShowEdges: on => { state.showEdges = !!on; draw(); },
      openEdgeConfig2D, addEdgeToAllFaces, clearAllEdges,
      // параметры новой кромки (те же, что у инструмента «Кромка»)
      edgeParams: () => ({ mat: state.edgeMat, matArt: state.edgeMatArt, sign: state.edgeSign, thick: state.edgeThick, width: state.edgeWidth, allow: state.edgeAllow, clip: state.edgeClip, over: state.edgeOver }),
      setEdgeParams: p => {
        if (p.mat != null) state.edgeMat = p.mat;
        if (p.matArt != null) state.edgeMatArt = p.matArt;
        if (p.sign != null) state.edgeSign = p.sign;
        if (p.thick != null) state.edgeThick = p.thick;
        if (p.width != null) state.edgeWidth = p.width;
        if (p.allow != null) state.edgeAllow = p.allow;
        if (p.clip != null) state.edgeClip = !!p.clip;
        if (p.over != null) state.edgeOver = p.over;
        draw();
        refreshPanel();
      },
      // выбор строки таблицы кромок ↔ подсветка ребра на чертеже (Ф6)
      selEdge: () => state.selEdge,
      selectEdge: i => {
        const b = (livePanel().butts || [])[i];
        state.selEdge = b ? Number(b.elem) : null;
        draw();
      },
      // материал строки из каталога (имя + артикул + толщина/ширина)
      setEdgeMaterial: (i, item) => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b || !item) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        b.mat = item.Name || b.mat;
        b.matArt = item.Article || '';
        b.sign = item.Sign || item.Article || item.Name || b.sign;
        if (item.Thickness > 0) b.thick = Number(item.Thickness);
        if (item.Width > 0) b.width = Number(item.Width);
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // правка кромки в строке таблицы (материал / толщина / ширина)
      setEdgeProp: (i, key, value) => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        if (key === 'mat') { b.mat = value; b.matArt = value; b.sign = value; }
        else b[key] = value;
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // снять кромку с ребра
      removeEdge: i => {
        const lp = livePanel();
        const b = (lp.butts || [])[i];
        if (!b) return;
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        removeButt(lp, Number(b.elem), Number(b.cutIndex == null ? -1 : b.cutIndex));
        commitButts(lp, prevButts, prevSrc);
        draw();
        refreshPanel();
      },
      // назначить кромку на все рёбра грани (наружный периметр или вырез)
      assignFace: loop => {
        const lp = livePanel();
        const f = facesOfPanel(lp).find(x => x.loop === loop);
        if (!f) return;
        const targets = (f.idx || []).map(e => ({ elem: e, cutIndex: f.cutIndex }));
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        assignButtsTo(lp, targets, {
          mat: state.edgeMat || 'Кромка 1×19',
          matArt: state.edgeMatArt || state.edgeMat || '',
          sign: state.edgeSign || state.edgeMatArt || state.edgeMat || '',
          thick: state.edgeThick || 1,
          width: state.edgeWidth || 19
        });
        commitButts(lp, prevButts, prevSrc);
        toast('Кромка назначена на ' + targets.length + ' рёбер грани', 'ok');
        draw();
        refreshPanel();
      },
      // снять кромки со всех рёбер грани
      clearFace: loop => {
        const lp = livePanel();
        const f = facesOfPanel(lp).find(x => x.loop === loop);
        if (!f) return;
        const keys = new Set((f.idx || []).map(e => Number(e) + '/' + Number(f.cutIndex)));
        const prevButts = (lp.butts || []).map(x => ({ ...x }));
        const prevSrc = (state.buttEid || []).slice();
        lp.butts = (lp.butts || []).filter(b =>
          !keys.has(Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex)));
        commitButts(lp, prevButts, prevSrc);
        toast('Кромки грани сняты', 'ok');
        draw();
        refreshPanel();
      },
      // материал детали (правится в 2D, применяется в «Применить»)
      matFields: () => ({
        mat: state.matEdits.mat != null ? state.matEdits.mat : (panel.mat || ''),
        matArt: state.matEdits.matArt != null ? state.matEdits.matArt : (panel.matArt || ''),
        thickness: state.matEdits.thickness != null ? state.matEdits.thickness : (panel.thickness || 16),
        tex: state.matEdits.tex != null ? state.matEdits.tex : (panel.tex || ''),
        front: state.matEdits.front != null ? state.matEdits.front : (panel.front == null ? 1 : panel.front)
      }),
      setMatField: (k, v) => { state.matEdits[k] = v; draw(); },
      // фурнитура детали (список; правка — в 3D-режиме)
      furnRows: () => {
        const out = [];
        const f = node && node.fast;
        if (f) out.push({ title: (f.art || f.name || 'Фурнитура') + (f.mat ? ' · ' + f.mat : '') });
        for (const c of (node && node.children) || []) {
          if (!c) continue;
          if (c.fast || c.type === 'fast') {
            out.push({ title: (c.artPos || c.name || c.type) + (c.fast && c.fast.art ? ' · ' + c.fast.art : '') });
          }
        }
        return out;
      },
      // переключение панелей 2D-режима (панель-хаб «Редактирование детали»)
      openPanel: id => openSketchPanel(id),
      // константы и выражения
      consts, setConst, addConst, removeConst,
      setPanelSize, exprFocus,
      // геометрические ограничения (константы): список и снятие
      constraintsList: () => constraintsList(),
      removeConstraint: id => removeConstraintById(id),
      removeConstraintsOnSelection: () => removeConstraintsOnSelection(),
      // контекстное меню (итерация 45) и смена вида операции
      onEntityContext: (worldId, ev) => {
        ev.preventDefault();
        openCtxMenuAt(ev.clientX, ev.clientY, worldId);
      },
      setOpKind: (idx, kind) => setOpKind(idx, kind),
      setDimName, setDimExpr,
      sysConsts: systemConsts,
      exprValues: () => deps.exprState().values || {},
      exprErrors: () => deps.exprState().errors || [],
      exprWarnings: () => deps.exprState().warnings || [],
      // авторазмеры по БАЗИС
      placeAutoDims, clearAutoDims, autoDimCount, autoDimOpts: deps.autoDimOpts(), toast,
      // параметричные размеры (управляющие)
      paramDims: () => (deps.sk().dims || []).filter(d => d && !d.auto && d.type),
      setParamDimValue: (id, value) => {
        const sk = deps.sk(); // живой скетч (let в ui.js)
        const d = (sk.dims || []).find(x => x && x.id === id);
        const c = d ? M.dimConstraint(sk, d) : null;
        const was = c ? { v: c.value, dv: d.value, text: d.text } : null;
        const res = setDimValue(sk, id, value);
        if (!res.ok) { toast('Размер: ' + res.error, 'err'); return res; }
        const r = solveNow([], { keepDimTargets: true });
        /* Размер перевернул угол (solidcraft §4.18) — изменение отменяем,
           значение возвращаем прежним: иначе размер говорит одно, а
           геометрия другое. */
        if (r && r.folded && r.folded.length && was) {
          c.value = was.v; d.value = was.dv; d.text = was.text;
          solveNow([], { silent: true, keepDimTargets: true });
          hist.sync(); draw(); refreshPanel();
          return { ok: false, error: 'угол переворачивается' };
        }
        hist.sync(); draw(); refreshPanel();
        return res;
      },
      startDimChain: mode => {
        const chainMode = mode === 'base' || mode === 'chain' ? mode : 'single';
        // Передаём режим в setTool ЯВНО: иначе setTool сбрасывает его в
        // 'single' и запускает dimlinear-сессию, которая перехватывает клики
        // легаси-коллектора цепочки.
        setTool('dim', null, { dimChainMode: chainMode });
        // Для hosts с лёгким setTool (и для панельного контекста) режим
        // фиксируем и здесь; в реальном ui.js это то же значение.
        state.dimChainMode = chainMode;
        state.tmp = [];
        state.dimState = { picks: [] };
        if (chainMode !== 'single') {
          deps.cmd().set(0, chainMode === 'base'
            ? 'Укажите точки цепочки «от базы» (Enter — построить)'
            : 'Укажите точки последовательной цепочки (Enter — построить)');
        }
        // для 'single' промпт уже показала запущенная dim-сессия
        draw();
      },
      dimChainMode: () => state.dimChainMode || 'single',
      dimAxis: () => state.dimAxis || 'x',
      setDimAxis: ax => { state.dimAxis = ax; draw(); },
      // контур и вырезы
      contourLoops: () => loopsOf(deps.sk()),
      selectLoop: idx => {
        const L = loopsOf(deps.sk())[idx];
        if (!L) return;
        state.sel = new Set(L.entities.map(e => e.id));
        state.selGranular = false;
        draw();
      },
      contourOffset: (idx, dist) => {
        const res = withDimRebind(() => applyOffset(deps.sk(), idx, dist, false)).res;
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      contourDelete: idx => {
        const res = deleteLoop(deps.sk(), idx);
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      contourMakeOuter: idx => {
        const res = setOuterLoop(deps.sk(), idx);
        if (!res.ok) return res;
        clearNonDriving();
        solveNow(); hist.sync(); draw(); refreshPanel();
        return res;
      },
      // удаление вспомогательных построений (БАЗИС §9.2.4)
      contourDeleteAux: () => {
        const n = deleteAux(deps.sk());
        if (!n) { toast('Вспомогательной геометрии нет'); return 0; }
        hist.sync(); solveNow(); draw(); refreshPanel();
        toast('Удалено вспомогательных построений: ' + n);
        return n;
      },
      refresh: () => refreshPanel()
    };
  };
}
