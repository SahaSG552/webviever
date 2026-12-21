/**
 * Юнит-тесты src/sketch/ui/session-context.js (Ф1 декомпозиция ui.js):
 * createPanelCtx(deps) — явный интерфейс сессии для panelCtx().
 *
 * Проверяем:
 *  K1 — публичный контракт панелей сохранён: ровно те же 91 ключ, что давал
 *       inline panelCtx() в ui.js (buildStandardPanel, ui/panels.js);
 *  K2 — изменяемые значения сессии читаются ЖИВЬЁ через getters
 *       (sk/face/ext/exprState), а не снимками; короткие поля — снимок
 *       на момент вызова panelCtx(), как в inline-версии;
 *  K3 — поздно объявленные const хоста (cmd, sectionController,
 *       autoDimOpts) читаются через getters;
 *  K4 — callback'ы делегируют в deps (state, hist, cmd, профильная
 *       библиотека, выделение).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPanelCtx } from '../src/sketch/ui/session-context.js';

// Ключи контекста панелей (contract K1) — сняты с inline panelCtx() до выноса.
const EXPECTED_KEYS = ["activeEntity","activeOp","addConst","applyHoleSize","assignFace","assignSectionToOp","autoDimCount","autoDimOpts","clearAutoDims","clearFace","constraintsList","consts","contourDelete","contourDeleteAux","contourLoops","contourMakeOuter","contourOffset","cutEdits","dimAxis","dimChainMode","draw","edgeFaces","edgeParams","edgeRows","edgeSummary","editHole","elementProps","entityTree","exprErrors","exprFocus","exprValues","exprWarnings","ext","face","furnRows","getCutEdit","getDimStyle","grooveInfo","holeEntity","holeRows","isSolid","matFields","node","onEntityContext","openPanel","openSectionEditor","panel","paramDims","placeAutoDims","profileLib","refresh","removeConst","removeConstraint","removeConstraintsOnSelection","removeEdge","saveSectionToLibrary","selEdge","selIds","selUnits","selectCut","selectEdge","selectHole","selectLoop","setActiveDim","setActiveEntity","setConst","setCutEdit","setDimAxis","setDimExpr","setDimName","setDimStyle","setEdgeMaterial","setEdgeParams","setEdgeProp","setElementProp","setMatField","setOpKind","setOpParam","setPanelSize","setParamDimValue","setSelection","setShowEdges","showEdges","sideName","sk","startDimChain","sysConsts","thick","thickness","toast","visibleOn"];

function makeHarness() {
  const calls = [];
  const noop = () => {};
  const state = {
    sel: new Set([1, 2]), selGranular: false, activeDim: null, activeEntity: null,
    showEdges: false, selEdge: null, matEdits: {}, dimChainMode: null,
  };
  const target = {
    _sk: { dims: [], entities: [] },
    sk: () => target._sk,
    panel: { holes: [], cuts: [], butts: [], mat: 'ДСП', matArt: 'A1', thickness: 16, tex: '', front: 1 },
    _face: 'top',
    face: () => target._face,
    thick: 16,
    _ext: { x0: 0, y0: 0, x1: 100, y1: 50 },
    ext: () => target._ext,
    cutEdits: {},
    state,
    hist: { sync: () => calls.push('hist.sync') },
    node: { fast: null, children: [] },
    M: { dimConstraint: () => null },
    _exprState: { values: { a: 1 }, errors: [], warnings: [] },
    exprState: () => target._exprState,
    _cmd: { set: (...a) => calls.push(['cmd.set', ...a]) },
    cmd: () => target._cmd,
    _sectionController: { openEditor: idx => calls.push(['openEditor', idx]) },
    sectionController: () => target._sectionController,
    _autoDimOpts: { base: true },
    autoDimOpts: () => target._autoDimOpts,
    toast: (msg, kind) => calls.push(['toast', msg, kind]),
    fail: msg => calls.push(['fail', msg]),
    SIDE_NAME: { top: 'Лицевая (Z+)', bottom: 'Обратная (Z−)' },
    mapX: x => x,
    isSolid: () => true,
    visibleOn: () => true,
    draw: () => calls.push('draw'),
    dimStyleOf: sk => { calls.push(['dimStyleOf', sk]); return 'style'; },
    setDimStyle: (sk, patch) => calls.push(['setDimStyle', sk, patch]),
    elementProps: (sk, id) => { calls.push(['elementProps', sk, id]); return {}; },
    entityTree: (...a) => { calls.push(['entityTree', ...a]); return []; },
    unitsCache: () => ({ get: () => new Set([7]) }),
    buildHoleTable: () => { calls.push('buildHoleTable'); return []; },
    grooveInfo: () => ({}),
    edgeRows: () => [], edgeSummary: () => ({}), edgeFaces: () => [],
    livePanel: () => target.panel,
    setTool: (...args) => calls.push(['setTool', ...args]),
    loadUser: () => { calls.push('loadUser'); return ['p1']; },
    renameProfileInLibrary: (...a) => calls.push(['renameProfile', ...a]),
    deleteProfileInLibrary: (...a) => calls.push(['removeProfile', ...a]),
    exportProfileLibrary: () => calls.push('exportProfileLibrary'),
    importProfileLibrary: () => calls.push('importProfileLibrary'),
  };
  // Недостающие deps — заглушки (callback'ы, не вызываемые в тестах).
  const deps = new Proxy(target, { get: (t, k) => (k in t ? t[k] : noop) });
  return { deps, target, calls, state };
}

test('K1: контракт панелей — ровно 91 ключ, как у inline panelCtx()', () => {
  const { deps } = makeHarness();
  const ctx = createPanelCtx(deps)();
  assert.deepEqual(Object.keys(ctx).sort(), [...EXPECTED_KEYS].sort());
});

test('K2: sk — снимок поля на вызов, callback читает живой sk через getter', () => {
  const { deps, target, calls } = makeHarness();
  const panelCtx = createPanelCtx(deps);
  const ctx1 = panelCtx();
  const oldSk = target._sk;
  assert.equal(ctx1.sk, oldSk);
  const sk2 = { dims: [], entities: [], marker: 2 };
  target._sk = sk2;
  const ctx2 = panelCtx();
  assert.equal(ctx2.sk, sk2);
  assert.equal(ctx1.sk, oldSk);          // снимок ctx1 не меняется
  ctx1.getDimStyle();                     // callback ctx1 читает ЖИВОЙ sk
  assert.deepEqual(calls.at(-1), ['dimStyleOf', sk2]);
  ctx1.elementProps('e1');
  assert.deepEqual(calls.at(-1), ['elementProps', sk2, 'e1']);
});

test('K2: face/ext — живые через getter (entityTree)', () => {
  const { deps, target, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  target._face = 'bottom';
  target._ext = { x0: 1, y0: 1, x1: 2, y1: 2 };
  assert.equal(ctx.face, 'top');          // снимок поля
  ctx.entityTree();
  const call = calls.find(c => c[0] === 'entityTree');
  assert.equal(call[4], 'bottom');        // face живой
});

test('K2/K3: exprValues/exprErrors читают живой exprState', () => {
  const { deps, target } = makeHarness();
  const ctx = createPanelCtx(deps)();
  target._exprState = { values: { b: 2 }, errors: ['e'], warnings: ['w'] };
  assert.deepEqual(ctx.exprValues(), { b: 2 });
  assert.deepEqual(ctx.exprErrors(), ['e']);
  assert.deepEqual(ctx.exprWarnings(), ['w']);
});

test('K3: openSectionEditor делегирует в sectionController (getter)', () => {
  const { deps, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  ctx.openSectionEditor(3);
  assert.deepEqual(calls.at(-1), ['openEditor', 3]);
});

test('K3: autoDimOpts — снимок на момент вызова panelCtx()', () => {
  const { deps, target } = makeHarness();
  const panelCtx = createPanelCtx(deps);
  const ctx1 = panelCtx();
  assert.equal(ctx1.autoDimOpts, target._autoDimOpts);
  target._autoDimOpts = { base: false };
  assert.equal(ctx1.autoDimOpts.base, true);   // снимок прежний
  assert.equal(panelCtx().autoDimOpts.base, false);
});

test('K4: setSelection/setActiveDim пишут в state; selUnits — из unitsCache', () => {
  const { deps, state } = makeHarness();
  const ctx = createPanelCtx(deps)();
  ctx.setSelection([5, 6]);
  assert.deepEqual([...state.sel], [5, 6]);
  assert.equal(state.selGranular, false);
  ctx.setActiveDim('d1');
  assert.equal(state.activeDim, 'd1');
  assert.deepEqual(ctx.selUnits(), [7]);
  assert.deepEqual(ctx.selIds(), [5, 6]);
});

test('K4: setDimStyle передаёт живой sk, синк hist и draw', () => {
  const { deps, target, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  const sk2 = { dims: [] };
  target._sk = sk2;
  calls.length = 0;
  ctx.setDimStyle({ lineWidth: 2 });
  assert.deepEqual(calls, [['setDimStyle', sk2, { lineWidth: 2 }], 'hist.sync', 'draw']);
});

test('K3/K4: startDimChain — cmd(getter), setTool, state.dimChainMode', () => {
  const { deps, state, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  calls.length = 0;
  ctx.startDimChain('base');
  assert.equal(state.dimChainMode, 'base');
  const setToolCall = calls.find(c => c[0] === 'setTool');
  assert.deepEqual(setToolCall.slice(0, 2), ['setTool', 'dim']);
  assert.deepEqual(setToolCall[3], { dimChainMode: 'base' },
    'режим передаётся в setTool явно, а не теряется его сбросом');
  const cmdCall = calls.find(c => c[0] === 'cmd.set');
  assert.equal(cmdCall[1], 0);
  assert.match(cmdCall[2], /от базы/);
});

test('K3/K4: startDimChain(single) не перезаписывает промпт запущенной сессии', () => {
  const { deps, state, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  calls.length = 0;
  ctx.startDimChain('single');
  assert.equal(state.dimChainMode, 'single');
  assert.deepEqual(calls.find(c => c[0] === 'setTool')[3], { dimChainMode: 'single' });
  assert.equal(calls.some(c => c[0] === 'cmd.set'), false,
    'для единичного режима промпт принадлежит сессии');
});

test('K4: profileLib делегирует в библиотечные функции хоста', () => {
  const { deps, calls } = makeHarness();
  const ctx = createPanelCtx(deps)();
  calls.length = 0;
  assert.deepEqual(ctx.profileLib.list(), ['p1']);
  ctx.profileLib.rename('p1', 'Новое');
  assert.deepEqual(calls.at(-1), ['renameProfile', 'p1', 'Новое']);
  ctx.profileLib.remove('p1');
  assert.deepEqual(calls.at(-1), ['removeProfile', 'p1']);
  ctx.profileLib.exportFile();
  assert.deepEqual(calls.at(-1), 'exportProfileLibrary');
  ctx.profileLib.importFile();
  assert.deepEqual(calls.at(-1), 'importProfileLibrary');
});

test('K4: sideName — по SIDE_NAME хоста, неизвестная грань проходит как есть', () => {
  const { deps } = makeHarness();
  const ctx = createPanelCtx(deps)();
  assert.equal(ctx.sideName('top'), 'Лицевая (Z+)');
  assert.equal(ctx.sideName('weird'), 'weird');
});
