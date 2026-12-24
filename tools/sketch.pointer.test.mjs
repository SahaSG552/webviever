/**
 * Юнит-тесты src/sketch/ui/pointer.js (Ф1 декомпозиция ui.js):
 * createPointerHandlers(deps) — явный интерфейс для up(ev) (pointerup)
 * и move(ev) (pointermove).
 *
 * Проверяем:
 *  P1–P3 — панорама/ПКМ: контекстное меню только по ПКМ-клику без перетаскивания
 *          (< 4 px), state.pan всегда снимается;
 *  P4 — нет pan/drag — мгновенный return, ни один dep не вызван;
 *  P5–P6 — рамка нулевого размера: клик по пустому месту снимает выделение
 *          (только без shift/ctrl), refreshSelectionInfo вызывается всегда;
 *  P7–P8 — рамка в режиме узлов: gripsInBox получает ЖИВОЙ sk через getter,
 *         Selection узлов — clear/add/delete по ctrl/shift;
 *  P9–P11 — рамка по единицам: boxSelectUnits/selectInBoxLocal, режимы
 *          applyBoxSelection ('replace'/'remove'/'add'), selGranular,
 *          mode 'window'/'crossing' по проекции;
 *  P12–P18 — перетаскивание: weldPoints с живым sk и Set(dragIds) (ids или
 *          point), финальный solveNow + syncArcDeriveds, тосты (склейка,
 *          сложившийся угол, конфликт ограничений); sk читается getter'ом
 *          на КАЖДЫЙ вызов up.
 *  M1–M7 (move) — приоритет панорамы (view3d.pan с getter'ами rw/rh),
 *          ранний return при localOf=null, сессия команды (OnDynamicDraw),
 *          рамка selBox, rubber-band preview + paramValue расстояния,
 *          solveDrag по смещению + syncArcDeriveds с живым sk (getter на
 *          каждый вызов move), pickGrip с живым sk и GRIP_PX.
 *  K1–K18 (key) — document keydown: гейт editable, цифровой ввод в поле
 *          параметра, гейт поля ввода, Tab-опции, Ctrl+Z/Y/A/S, каскад Esc
 *          (шаг → узлы → команда → выделение → закрытие), Space со сменой
 *          стороны через getter face(), Enter (join/split2/mod), навигация
 *          (Home/±/стрелки с getter'ами area/rw/rh), Del (узлы/выделение с
 *          живым sk), Shift+H, хоткей-реестр (entryForHotkey → runRegistryEntry).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import * as SketchModel from '../src/sketch/model.js';

function makeHarness(overrides = {}) {
  const calls = [];
  const state = {
    pan: null, drag: null, selBox: null, snapExclude: null,
    nodeEdit: null, sel: new Set([1, 2]), selGranular: false,
  };
  const target = { _sk: { id: 'sk-A' } };
  const deps = {
    sk: () => target._sk,
    state,
    hist: { sync: () => calls.push('hist.sync') },
    M: {
      weldPoints: (sk, tol, only) => {
        calls.push(['M.weldPoints', sk, tol, [...only]]);
        return { merged: overrides.merged ?? 0 };
      },
      syncArcDeriveds: (sk, before) => calls.push(['M.syncArcDeriveds', sk, before]),
    },
    project: p => { calls.push(['project', p]); return { x: p.x, y: p.y }; },
    selectInBoxLocal: (b, mode) => { calls.push(['selectInBoxLocal', b, mode]); return [10, 11]; },
    openCtxMenuAt: (x, y) => calls.push(['openCtxMenuAt', x, y]),
    snapPoints: () => { calls.push('snapPoints'); return { 1: { x: 5, y: 5 } }; },
    solveNow: (extra, opts) => { calls.push(['solveNow', extra, opts]); return overrides.solveResult ?? { ok: true }; },
    conflictNames: ids => { calls.push(['conflictNames', ids]); return 'Касание (c3)'; },
    refreshSelectionInfo: () => calls.push('refreshSelectionInfo'),
    toast: (msg, kind) => calls.push(['toast', msg, kind]),
    draw: () => calls.push('draw'),
    gripsInBox: (sk, ids, b) => { calls.push(['gripsInBox', sk, ids, b]); return overrides.grips ?? ['g1', 'g2']; },
    gripId: g => 'id-' + g,
    boxSelectUnits: (sk, b, mode) => { calls.push(['boxSelectUnits', sk, b, mode]); return [{ id: 7 }, { id: 8 }]; },
    isSolid: e => e.id !== 8,
    applyBoxSelection: (sel, ids, mode) => { calls.push(['applyBoxSelection', [...sel], ids, mode]); return new Set(ids); },
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, target, deps, up: handlers.up };
}

const ev = (x = 100, y = 100) => ({ clientX: x, clientY: y });

test('P1: ПКМ-клик без перетаскивания (<4px) — контекстное меню, pan снят', () => {
  const h = makeHarness();
  h.state.pan = { btn: 2, x: 100, y: 100 };
  h.up(ev(102, 103));
  assert.equal(h.state.pan, null);
  assert.deepEqual(h.calls, [['openCtxMenuAt', 102, 103]]);
});

test('P2: ПКМ-перетаскивание (≥4px) — панорама, меню НЕ открывается', () => {
  const h = makeHarness();
  h.state.pan = { btn: 2, x: 100, y: 100 };
  h.up(ev(110, 100));
  assert.equal(h.state.pan, null);
  assert.deepEqual(h.calls, []);
});

test('P3: панорама левой кнопкой — меню не открывается', () => {
  const h = makeHarness();
  h.state.pan = { btn: 0, x: 100, y: 100 };
  h.up(ev(100, 100));
  assert.equal(h.state.pan, null);
  assert.deepEqual(h.calls, []);
});

test('P4: нет pan и drag — мгновенный return, ни один dep не вызван', () => {
  const h = makeHarness();
  h.up(ev());
  assert.deepEqual(h.calls, []);
});

test('P5: рамка нулевого размера, клик по пустому — выделение снято', () => {
  const h = makeHarness();
  h.state.drag = { box: true };
  h.state.selBox = { x0: 10, y0: 10, x1: 10, y1: 10 };
  h.state.snapExclude = { x: 1 };
  h.up(ev());
  assert.equal(h.state.drag, null);
  assert.equal(h.state.selBox, null);
  assert.equal(h.state.snapExclude, null);
  assert.equal(h.state.sel.size, 0);
  assert.equal(h.state.selGranular, false);
  assert.deepEqual(h.calls, ['refreshSelectionInfo', 'hist.sync', 'draw']);
});

test('P6: рамка нулевого размера со shift — выделение сохранено', () => {
  const h = makeHarness();
  h.state.drag = { box: true, shift: true };
  h.state.selBox = { x0: 10, y0: 10, x1: 10, y1: 10 };
  h.up(ev());
  assert.equal(h.state.sel.size, 2);
  assert.deepEqual(h.calls, ['refreshSelectionInfo', 'hist.sync', 'draw']);
});

test('P7: рамка узлов без модификаторов — выбор перезаписывается', () => {
  const h = makeHarness();
  h.state.drag = { box: true, grips: true };
  h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
  h.state.nodeEdit = { ids: [1, 2], sel: new Set(['old']) };
  h.up(ev());
  const g = h.calls.find(c => Array.isArray(c) && c[0] === 'gripsInBox');
  assert.equal(g[1], h.target._sk, 'gripsInBox получил живой sk');
  assert.deepEqual(g[2], [1, 2]);
  assert.deepEqual([...h.state.nodeEdit.sel].sort(), ['id-g1', 'id-g2']);
  assert.deepEqual(h.calls.slice(-2), ['hist.sync', 'draw']);
});

test('P8: рамка узлов с ctrl — узлы снимаются с выделения', () => {
  const h = makeHarness();
  h.state.drag = { box: true, grips: true, ctrl: true };
  h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
  h.state.nodeEdit = { ids: [1], sel: new Set(['id-g1', 'id-g2', 'keep']) };
  h.up(ev());
  assert.deepEqual([...h.state.nodeEdit.sel], ['keep']);
});

test('P9: рамка по единицам — boxSelectUnits с живым sk, режим replace', () => {
  const h = makeHarness();
  h.state.drag = { box: true };
  h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
  h.up(ev());
  const b = h.calls.find(c => Array.isArray(c) && c[0] === 'boxSelectUnits');
  assert.equal(b[1], h.target._sk, 'boxSelectUnits получил живой sk');
  assert.equal(b[3], 'window');
  const a = h.calls.find(c => Array.isArray(c) && c[0] === 'applyBoxSelection');
  assert.deepEqual(a[2], [7], 'isSolid отфильтровал id=8');
  assert.equal(a[3], 'replace');
  assert.deepEqual([...h.state.sel], [7]);
  assert.equal(h.state.selGranular, false);
});

test('P10: рамка Ctrl+Shift — посегментно (selectInBoxLocal), selGranular', () => {
  const h = makeHarness();
  h.state.drag = { box: true, ctrl: true, shift: true };
  h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
  h.up(ev());
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'selectInBoxLocal'));
  assert.ok(!h.calls.some(c => Array.isArray(c) && c[0] === 'boxSelectUnits'));
  assert.equal(h.state.selGranular, true);
  const a = h.calls.find(c => Array.isArray(c) && c[0] === 'applyBoxSelection');
  assert.deepEqual(a[2], [10, 11]);
  assert.equal(a[3], 'replace');
});

test('P11: рамка с ctrl — режим remove; со shift — add', () => {
  for (const [mods, mode] of [[{ ctrl: true }, 'remove'], [{ shift: true }, 'add']]) {
    const h = makeHarness();
    h.state.drag = { box: true, ...mods };
    h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
    h.up(ev());
    const a = h.calls.find(c => Array.isArray(c) && c[0] === 'applyBoxSelection');
    assert.equal(a[3], mode);
  }
});

test('P11b: mode crossing — проекция инвертирована по X', () => {
  const h = makeHarness();
  h.deps.project = p => ({ x: -p.x, y: p.y });
  const up2 = createPointerHandlers(h.deps).up;
  h.state.drag = { box: true };
  h.state.selBox = { x0: 0, y0: 0, x1: 50, y1: 50 };
  up2(ev());
  const b = h.calls.find(c => Array.isArray(c) && c[0] === 'boxSelectUnits');
  assert.equal(b[3], 'crossing');
});

test('P12: перетаскивание с ids — weldPoints с живым sk, финальный расчёт', () => {
  const h = makeHarness();
  h.state.drag = { moved: true, ids: [3, 4] };
  h.up(ev());
  assert.equal(h.state.drag, null);
  const w = h.calls.find(c => Array.isArray(c) && c[0] === 'M.weldPoints');
  assert.equal(w[1], h.target._sk);
  assert.equal(w[2], undefined);
  assert.deepEqual(w[3], [3, 4]);
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'solveNow'
    && c[1].length === 0 && c[2].silent === true));
  const s = h.calls.find(c => Array.isArray(c) && c[0] === 'M.syncArcDeriveds');
  assert.equal(s[1], h.target._sk);
  assert.deepEqual(s[2], { 1: { x: 5, y: 5 } });
  assert.deepEqual(h.calls.slice(-2), ['hist.sync', 'draw']);
});

test('P13: склейка — тост ok', () => {
  const h = makeHarness({ merged: 2 });
  h.state.drag = { moved: true, ids: [3] };
  h.up(ev());
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'toast'
    && c[1] === 'Склеено совпавших точек: 2' && c[2] === 'ok'));
});

test('P14: сложившийся угол — тост err (важнее склейки)', () => {
  const h = makeHarness({ merged: 1 });
  h.state.drag = { moved: true, ids: [3], folded: ['c3'] };
  h.up(ev());
  const toasts = h.calls.filter(c => Array.isArray(c) && c[0] === 'toast');
  assert.equal(toasts.length, 2);
  assert.equal(toasts[0][1], 'Склеено совпавших точек: 1');
  assert.equal(toasts[1][1], 'Угол сложился — перемещение отменено: Касание (c3)');
  assert.equal(toasts[1][2], 'err');
});

test('P15: конфликт ограничений — тост info', () => {
  const h = makeHarness({ solveResult: { ok: false, conflicts: ['c1'] } });
  h.state.drag = { moved: true, ids: [3] };
  h.up(ev());
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'toast'
    && c[1] === 'Ограничения конфликтуют — узел перемещён частично: Касание (c3)'
    && c[2] === 'info'));
});

test("P16: sk читается getter'ом на каждый вызов up", () => {
  const h = makeHarness();
  h.state.drag = { moved: true, ids: [3] };
  h.up(ev());
  h.target._sk = { id: 'sk-B' };
  h.state.drag = { moved: true, ids: [3] };
  h.up(ev());
  const welds = h.calls.filter(c => Array.isArray(c) && c[0] === 'M.weldPoints');
  assert.equal(welds[0][1].id, 'sk-A');
  assert.equal(welds[1][1].id, 'sk-B');
});

test('P17: drag.point без ids — weldPoints по Set([point])', () => {
  const h = makeHarness();
  h.state.drag = { moved: true, point: 9 };
  h.up(ev());
  const w = h.calls.find(c => Array.isArray(c) && c[0] === 'M.weldPoints');
  assert.deepEqual(w[3], [9]);
});

test('P18: без перемещения — weldPoints не вызывается, расчёт всё равно идёт', () => {
  const h = makeHarness();
  h.state.drag = { moved: false, ids: [3] };
  h.up(ev());
  assert.ok(!h.calls.some(c => Array.isArray(c) && c[0] === 'M.weldPoints'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'solveNow'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'M.syncArcDeriveds'));
  assert.deepEqual(h.calls.slice(-2), ['hist.sync', 'draw']);
});

/* --- move(ev) (Ф1, второй инкремент): те же проверки по deps-паттерну --- */

function makeMoveHarness(overrides = {}) {
  const calls = [];
  const state = {
    pan: null, drag: null, selBox: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
    sel: new Set(), nodeEdit: null,
  };
  const target = { _sk: { id: 'sk-A' } };
  const deps = {
    sk: () => target._sk,
    rw: () => 800, rh: () => 600,
    state,
    view3d: { pan: (dx, dy, w, h) => calls.push(['view3d.pan', dx, dy, w, h]) },
    draw: () => calls.push('draw'),
    localOf: ev => { calls.push('localOf'); return 'raw' in overrides ? overrides.raw : { x: 5, y: 5 }; },
    isManipulating: () => overrides.manipulating ?? false,
    snapPoint: p => { calls.push(['snapPoint', p]); return { x: 5, y: 5 }; },
    screenOf: p => { calls.push(['screenOf', p]); return { x: p.x * 2, y: p.y * 2 }; },
    cmdBar: {
      setCursor: (x, y) => calls.push(['cmdBar.setCursor', x, y]),
      hasParams: () => false,
      focusParamByAlias: () => false,
    },
    cmd: { paramValue: (v, k) => calls.push(['cmd.paramValue', v, k]) },
    pickGrip: (sk, sel, sp, project, px) => { calls.push(['pickGrip', sk, px]); return null; },
    screenPos: ev => ({ x: ev.clientX, y: ev.clientY }),
    project: p => p,
    GRIP_PX: 10,
    MOD_TOOLS: new Set(['mirror', 'copy', 'scale', 'pattern']),
    M: { syncArcDeriveds: (sk, before) => calls.push(['M.syncArcDeriveds', sk, before]) },
    solveDrag: (targets, stay0) => { calls.push(['solveDrag', targets, stay0]); return null; },
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    ...(overrides.deps || {}),
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, target, deps, move: handlers.move };
}

test('M1: панорама имеет приоритет — view3d.pan с getter\'ами rw/rh, ранний return', () => {
  const h = makeMoveHarness();
  h.state.pan = { x: 100, y: 100 };
  h.move(ev(110, 105));
  assert.equal(h.state.pan.x, 110);
  assert.equal(h.state.pan.y, 105);
  assert.deepEqual(h.calls, [
    ['view3d.pan', 10, 5, 800, 600],
    'draw',
  ]);
  assert.ok(!h.calls.includes('localOf'), 'localOf не вызывается при панораме');
});

test('M2: localOf вернул null — мгновенный return, ни один dep не вызван', () => {
  const h = makeMoveHarness({ raw: null });
  h.move(ev());
  assert.deepEqual(h.calls, ['localOf']);
});

test('M3: активная сессия команды — курсор, OnDynamicDraw, draw, return', () => {
  const h = makeMoveHarness();
  h.state.session = { done: false, cursor: s => h.calls.push(['session.cursor', s]) };
  h.move(ev());
  assert.deepEqual(h.state.cursor, { x: 5, y: 5 });
  assert.equal(h.state.snap, null, 'на простое движение привязка не считается');
  assert.deepEqual(h.calls, [
    'localOf',
    ['screenOf', { x: 5, y: 5 }],
    ['cmdBar.setCursor', 10, 10],
    ['session.cursor', null],
    'draw',
  ]);
});

test('M4: рамка выделения — selBox обновляется от start до raw, draw, return', () => {
  const h = makeMoveHarness();
  h.state.drag = { box: true, start: { x: 0, y: 0 } };
  h.move(ev());
  assert.deepEqual(h.state.selBox, { x0: 0, y0: 0, x1: 5, y1: 5 });
  assert.equal(h.calls.at(-1), 'draw');
  assert.ok(!h.calls.some(c => Array.isArray(c) && c[0] === 'pickGrip'),
    'при drag узловая подсветка не считается');
});

test('M5: rubber-band для line — preview до курсора, paramValue расстояния', () => {
  const h = makeMoveHarness({ manipulating: true });
  h.state.tool = 'line';
  h.state.tmp = [{ x: 1, y: 1 }];
  h.move(ev());
  assert.deepEqual(h.state.preview, [{ x: 1, y: 1 }, { x: 5, y: 5 }]);
  const pv = h.calls.find(c => Array.isArray(c) && c[0] === 'cmd.paramValue');
  assert.equal(pv[1], Math.hypot(4, 4).toFixed(2));
  assert.equal(h.calls.at(-1), 'draw');
});

test('M6: перетаскивание узла — solveDrag по смещению, syncArcDeriveds с живым sk', () => {
  const h = makeMoveHarness({ manipulating: true });
  const drag = () => ({ start: { x: 0, y: 0 }, ids: [3], orig: [{ x: 1, y: 1 }], stay0: { a: 1 } });
  h.state.drag = drag();
  h.move(ev());
  h.target._sk = { id: 'sk-B' };
  h.state.drag = drag();
  h.move(ev());
  const sd = h.calls.filter(c => Array.isArray(c) && c[0] === 'solveDrag');
  assert.deepEqual(sd[0][1], [{ id: 3, x: 6, y: 6 }], 'смещение от orig + (s - start)');
  assert.deepEqual(sd[0][2], { a: 1 }, 'stay0 проброшен');
  const syncs = h.calls.filter(c => Array.isArray(c) && c[0] === 'M.syncArcDeriveds');
  assert.equal(syncs[0][1].id, 'sk-A');
  assert.equal(syncs[1][1].id, 'sk-B', 'sk читается getter\'ом на каждый вызов move');
  assert.equal(h.state.drag.moved, true);
});

test('M7: подсветка узла под курсором — pickGrip с живым sk через getter', () => {
  const h = makeMoveHarness();
  h.move(ev());
  h.target._sk = { id: 'sk-B' };
  h.move(ev());
  const picks = h.calls.filter(c => Array.isArray(c) && c[0] === 'pickGrip');
  assert.equal(picks.length, 2);
  assert.equal(picks[0][1].id, 'sk-A');
  assert.equal(picks[1][1].id, 'sk-B');
  assert.equal(picks[0][2], 10, 'GRIP_PX проброшен');
});

/* --- key(ev) (Ф1, третий инкремент): document keydown, те же deps-паттерны --- */

function makeKeyHarness(overrides = {}) {
  const calls = [];
  const state = {
    tmp: [], pick: null, rubber: null, drag: null, session: null,
    moveState: null, mod: null, nodeEdit: null, tool: 'select',
    sel: new Set(), selGranular: false, split2: null, showConstr: false,
  };
  const target = { _sk: { id: 'sk-A' }, _face: 'top', _area: { x: 0, y: 0, w: 800, h: 600 } };
  const kev = (key, opts = {}) => ({
    key, target: null, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
    code: '', stopPropagation: () => calls.push(['stopPropagation', key]),
    preventDefault: () => calls.push(['preventDefault', key]),
    ...opts,
  });
  const deps = {
    sk: () => target._sk,
    rw: () => 800, rh: () => 600,
    area: () => target._area,
    face: () => target._face,
    editable: overrides.editable ?? true,
    state,
    hist: {
      undo: () => calls.push('hist.undo'),
      redo: () => calls.push('hist.redo'),
      sync: () => calls.push('hist.sync'),
    },
    M: {
      entityOf: (sk, id) => { calls.push(['M.entityOf', sk, id]); return overrides.entity ?? { id }; },
      removeEntity: (sk, id) => calls.push(['M.removeEntity', sk, id]),
    },
    cmdBar: {
      insertParam: k => { calls.push(['cmdBar.insertParam', k]); return overrides.insertParam ?? false; },
      cycleParams: d => calls.push(['cmdBar.cycleParams', d]),
      hasParams: () => overrides.hasParams ?? false,
      focusParamByAlias: a => { calls.push(['cmdBar.focusParamByAlias', a]); return overrides.focusParamByAlias ?? false; },
    },
    cmd: { set: (i, v) => calls.push(['cmd.set', i, v]) },
    view3d: {
      zoomAt: (x, y, f, w, h) => calls.push(['view3d.zoomAt', x, y, f, w, h]),
      pan: (dx, dy, w, h) => calls.push(['view3d.pan', dx, dy, w, h]),
    },
    toast: (msg, kind) => calls.push(['toast', msg, kind]),
    draw: () => calls.push('draw'),
    refreshSelectionInfo: () => calls.push('refreshSelectionInfo'),
    fail: msg => calls.push(['fail', msg]),
    solveNow: () => { calls.push('solveNow'); return { ok: true }; },
    MOD_TOOLS: new Set(['mirror', 'pattern']),
    entryForHotkey: hk => { calls.push(['entryForHotkey', hk]); return { kind: 'tool', id: hk }; },
    setTool: id => calls.push(['setTool', id]),
    applyConstraint: (id, arity) => calls.push(['applyConstraint', id, arity]),
    openSketchPanel: id => calls.push(['openSketchPanel', id]),
    applyTangency: () => calls.push('applyTangency'),
    removeConstraintsOnSelection: () => calls.push('removeConstraintsOnSelection'),
    placeAutoDims: () => { calls.push('placeAutoDims'); return 3; },
    togglePanel: id => calls.push(['togglePanel', id]),
    selectAll: () => calls.push('selectAll'),
    saveModel: () => calls.push('saveModel'),
    cancelStep: () => calls.push('cancelStep'),
    exitNodeEdit: () => calls.push('exitNodeEdit'),
    cancelCommand: () => calls.push('cancelCommand'),
    setActiveEntity: id => calls.push(['setActiveEntity', id]),
    cancel: () => calls.push('cancel'),
    setFace: f => calls.push(['setFace', f]),
    applyJoin: () => calls.push('applyJoin'),
    circleToArc: (sk, e, arc) => { calls.push(['circleToArc', sk, e, arc]); return 42; },
    resetSplit2: () => calls.push('resetSplit2'),
    clearNonDriving: () => calls.push('clearNonDriving'),
    refreshPanel: () => calls.push('refreshPanel'),
    modPrompt: () => 'prompt',
    setupPatternParams: () => calls.push('setupPatternParams'),
    buildDimChain: () => calls.push('buildDimChain'),
    commitCutout: pts => calls.push(['commitCutout', pts]),
    fitAll: () => calls.push('fitAll'),
    removeSelectedNodes: () => calls.push('removeSelectedNodes'),
    finishChain: () => calls.push('finishChain'),
    ...(overrides.deps || {}),
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, target, deps, key: handlers.key, kev };
}

test('K1: editable=false — ключ игнорируется, ни один dep не вызван', () => {
  const h = makeKeyHarness({ editable: false });
  h.key(h.kev('Escape'));
  assert.deepEqual(h.calls, []);
});

test('K2: цифра при активном параметре уходит в поле (insertParam=true)', () => {
  const h = makeKeyHarness({ insertParam: true });
  h.key(h.kev('5'));
  assert.deepEqual(h.calls, [
    ['cmdBar.insertParam', '5'],
    ['stopPropagation', '5'],
    ['preventDefault', '5'],
  ]);
});

test('K3: цифра, insertParam=false — проваливается в хоткей-реестр молча', () => {
  const h = makeKeyHarness({ insertParam: false });
  h.key(h.kev('5'));
  assert.deepEqual(h.calls, [['cmdBar.insertParam', '5']]);
});

test('K4: фокус в INPUT — клавиши не перехватываются (гейт поля)', () => {
  const h = makeKeyHarness({ insertParam: true });
  h.key(h.kev('5', { target: { tagName: 'INPUT' } }));
  h.key(h.kev('Escape', { target: { tagName: 'TEXTAREA' } }));
  assert.deepEqual(h.calls, [], 'ни insertParam, ни Esc не сработали в поле');
});

test('K5: Tab / Shift+Tab — цикл опций команды', () => {
  const h = makeKeyHarness();
  h.key(h.kev('Tab'));
  h.key(h.kev('Tab', { shiftKey: true }));
  assert.deepEqual(h.calls, [
    ['stopPropagation', 'Tab'], ['preventDefault', 'Tab'], ['cmdBar.cycleParams', 1],
    ['stopPropagation', 'Tab'], ['preventDefault', 'Tab'], ['cmdBar.cycleParams', -1],
  ]);
});

test('K6: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y — undo/redo истории', () => {
  const h = makeKeyHarness();
  h.key(h.kev('z', { ctrlKey: true }));
  h.key(h.kev('Z', { ctrlKey: true, shiftKey: true }));
  h.key(h.kev('y', { metaKey: true }));
  assert.deepEqual(h.calls.filter(c => typeof c === 'string'),
    ['hist.undo', 'hist.redo', 'hist.redo']);
});

test('K6b: Ctrl+Z/Y работают по физическим кодам в русской раскладке', () => {
  const h = makeKeyHarness();
  h.key(h.kev('я', { code: 'KeyZ', ctrlKey: true }));
  h.key(h.kev('н', { code: 'KeyY', ctrlKey: true }));
  assert.deepEqual(h.calls.filter(c => typeof c === 'string'),
    ['hist.undo', 'hist.redo']);
});

test('K6c: в цели «Сечение» Ctrl+Z/Y идут в локальную историю редактора', () => {
  const sectionCalls = [];
  const h = makeKeyHarness({
    deps: {
      sectionHistory: () => ({
        undo: () => sectionCalls.push('undo'),
        redo: () => sectionCalls.push('redo'),
      }),
    },
  });
  h.state.target = 'section';
  h.key(h.kev('я', { code: 'KeyZ', ctrlKey: true }));
  h.key(h.kev('н', { code: 'KeyY', ctrlKey: true }));
  assert.deepEqual(sectionCalls, ['undo', 'redo']);
  assert.ok(!h.calls.includes('hist.undo'));
  assert.ok(!h.calls.includes('hist.redo'));
});

test('K7: Ctrl+A — selectAll; Ctrl+S — saveModel (правки к детали, файл не пишется)', () => {
  const h = makeKeyHarness();
  h.key(h.kev('a', { ctrlKey: true }));
  h.key(h.kev('s', { ctrlKey: true }));
  assert.ok(h.calls.includes('selectAll'));
  assert.ok(h.calls.includes('saveModel'));
});

test('K8: Esc каскад — шаг команды имеет приоритет', () => {
  const h = makeKeyHarness();
  h.state.tmp = [{ x: 1, y: 1 }];
  h.key(h.kev('Escape'));
  assert.deepEqual(h.calls, [
    ['stopPropagation', 'Escape'], ['preventDefault', 'Escape'],
    'cancelStep', ['toast', 'Шаг отменён', undefined],
  ]);
});

test('K9: Esc каскад — режим узлов → команда → выделение → закрытие', () => {
  // узлы
  let h = makeKeyHarness();
  h.state.nodeEdit = { sel: new Set() };
  h.key(h.kev('Escape'));
  assert.ok(h.calls.includes('exitNodeEdit'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'toast' && c[1] === 'Режим узлов выключен'));
  // команда (не select)
  h = makeKeyHarness();
  h.state.tool = 'line';
  h.key(h.kev('Escape'));
  assert.ok(h.calls.includes('cancelCommand'));
  // выделение
  h = makeKeyHarness();
  h.state.sel = new Set([7]);
  h.state.selGranular = true;
  h.key(h.kev('Escape'));
  assert.equal(h.state.sel.size, 0);
  assert.equal(h.state.selGranular, false);
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'setActiveEntity' && c[1] === 'contour:0'));
  assert.ok(h.calls.includes('refreshSelectionInfo'));
  // пусто — закрытие редактора
  h = makeKeyHarness();
  h.key(h.kev('Escape'));
  assert.deepEqual(h.calls.at(-1), 'cancel');
});

test('K10: Space — смена стороны через getter face() (top↔bottom)', () => {
  const h = makeKeyHarness();
  h.key(h.kev(' '));
  assert.deepEqual(h.calls.find(c => Array.isArray(c) && c[0] === 'setFace'), ['setFace', 'bottom']);
  h.target._face = 'bottom';
  h.key(h.kev(' ', { code: 'Space' }));
  const faces = h.calls.filter(c => Array.isArray(c) && c[0] === 'setFace');
  assert.deepEqual(faces[1], ['setFace', 'top'], 'face читается getter\'ом на каждый вызов');
});

test('K11: Enter — join завершается applyJoin', () => {
  const h = makeKeyHarness();
  h.state.tool = 'join';
  h.key(h.kev('Enter'));
  assert.ok(h.calls.includes('applyJoin'));
});

test('K12: Enter split2 phase=3 — окружность заменяется дугой (circleToArc с живым sk)', () => {
  const h = makeKeyHarness();
  h.state.tool = 'split2';
  h.state.split2 = { ent: 5, phase: 3, arcs: { list: [{ id: 'arc1' }], hot: 0 } };
  h.key(h.kev('Enter'));
  const e = h.calls.find(c => Array.isArray(c) && c[0] === 'M.entityOf');
  assert.equal(e[1].id, 'sk-A', 'M.entityOf получил живой sk');
  const ca = h.calls.find(c => Array.isArray(c) && c[0] === 'circleToArc');
  assert.equal(ca[1].id, 'sk-A');
  assert.deepEqual(ca[2], { id: 5 });
  assert.deepEqual(ca[3], { id: 'arc1' });
  for (const step of ['resetSplit2', 'clearNonDriving', 'solveNow', 'hist.sync', 'draw', 'refreshPanel']) {
    assert.ok(h.calls.includes(step), step + ' вызван');
  }
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'toast' && c[2] === 'ok'));
});

test('K13: Enter — сессия команды, цепочка polyline, mod-фазы', () => {
  // сессия
  let h = makeKeyHarness();
  h.state.session = { enter: () => { h.calls.push('session.enter'); return true; } };
  h.key(h.kev('Enter'));
  assert.ok(h.calls.includes('session.enter'));
  // цепочка
  h = makeKeyHarness();
  h.state.tool = 'polyline';
  h.state.tmp = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  h.key(h.kev('Enter'));
  assert.ok(h.calls.includes('finishChain'));
  // mod phase 0: ids из выделения, phase → 1, промпт
  h = makeKeyHarness();
  h.state.tool = 'pattern';
  h.state.mod = { phase: 0 };
  h.state.sel = new Set([3, 4]);
  h.key(h.kev('Enter'));
  assert.equal(h.state.mod.phase, 1);
  assert.deepEqual(h.state.mod.ids, [3, 4]);
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'cmd.set' && c[1] === 1 && c[2] === 'prompt'));
  // mod phase 0 без выделения — fail
  h = makeKeyHarness();
  h.state.tool = 'pattern';
  h.state.mod = { phase: 0 };
  h.key(h.kev('Enter'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'fail' && c[1] === 'Сначала выберите объекты'));
  // mod phase 1 + pattern (не patternCirc) → p2, phase 3, setupPatternParams
  h = makeKeyHarness();
  h.state.tool = 'pattern';
  h.state.variant = 'patternGrid';
  h.state.mod = { phase: 1, base: { x: 10, y: 20 } };
  h.key(h.kev('Enter'));
  assert.equal(h.state.mod.phase, 3);
  assert.deepEqual(h.state.mod.p2, { x: 11, y: 20 });
  assert.ok(h.calls.includes('setupPatternParams'));
});

test('K14: навигация — Home, +/− (zoomAt с getter area/rw/rh), стрелки (pan)', () => {
  const h = makeKeyHarness();
  h.key(h.kev('Home'));
  assert.ok(h.calls.includes('fitAll'));
  h.key(h.kev('+'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'view3d.zoomAt'
    && c[1] === 400 && c[2] === 300 && c[3] === 0.8 && c[4] === 800 && c[5] === 600));
  h.key(h.kev('-'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'view3d.zoomAt' && c[3] === 1.25));
  h.key(h.kev('ArrowLeft'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'view3d.pan'
    && c[1] === 40 && c[2] === 0 && c[3] === 800 && c[4] === 600));
  h.key(h.kev('ArrowUp', { shiftKey: true }));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'view3d.pan'
    && c[1] === 0 && c[2] === 120), 'shift — шаг 120');
  // area — getter: меняем зону чертежа
  h.target._area = { x: 10, y: 20, w: 400, h: 200 };
  h.key(h.kev('+'));
  const zooms = h.calls.filter(c => Array.isArray(c) && c[0] === 'view3d.zoomAt');
  assert.deepEqual(zooms.at(-1).slice(1, 3), [210, 120], 'area читается getter\'ом');
});

test('K15: Del — узлы режима nodeEdit → removeSelectedNodes', () => {
  const h = makeKeyHarness();
  h.state.nodeEdit = { sel: new Set(['n1']) };
  h.key(h.kev('Delete'));
  assert.ok(h.calls.includes('removeSelectedNodes'));
  assert.ok(!h.calls.some(c => Array.isArray(c) && c[0] === 'M.removeEntity'));
});

test('K16: Del — выделение сущностей: removeEntity по каждому id с живым sk', () => {
  const h = makeKeyHarness();
  h.state.sel = new Set([3, 4]);
  h.key(h.kev('Delete'));
  const rm = h.calls.filter(c => Array.isArray(c) && c[0] === 'M.removeEntity');
  assert.equal(rm.length, 2);
  assert.equal(rm[0][1].id, 'sk-A');
  assert.deepEqual(rm.map(c => c[2]), [3, 4]);
  assert.equal(h.state.sel.size, 0);
  assert.ok(h.calls.includes('solveNow'));
  // P0-4: Delete фиксирует снимок истории (hist.sync) после solveNow, до draw
  const syncIdx = h.calls.indexOf('hist.sync');
  const solveIdx = h.calls.indexOf('solveNow');
  const drawIdx = h.calls.lastIndexOf('draw');
  assert.ok(syncIdx > -1, 'hist.sync должен быть вызван после Delete');
  assert.ok(syncIdx > solveIdx, 'hist.sync должен быть после solveNow');
  assert.ok(syncIdx < drawIdx, 'hist.sync должен быть до draw');
  assert.equal(h.calls.at(-1), 'draw');
  // getter liveness: новый sk на следующий вызов
  h.target._sk = { id: 'sk-B' };
  h.state.sel = new Set([5]);
  h.key(h.kev('Backspace'));
  const rm2 = h.calls.filter(c => Array.isArray(c) && c[0] === 'M.removeEntity');
  assert.equal(rm2.at(-1)[1].id, 'sk-B', 'sk читается getter\'ом на каждый вызов key');
  // второй Delete (Backspace) также фиксирует историю
  const syncCount = h.calls.filter(c => c === 'hist.sync').length;
  assert.equal(syncCount, 2, 'каждый Delete/Backspace вызывает hist.sync');
});

test('K17: Shift+H — глифы ограничений (учёт русской раскладки)', () => {
  const h = makeKeyHarness();
  h.key(h.kev('h', { shiftKey: true }));
  assert.equal(h.state.showConstr, true);
  // кириллица «р» — аналог латинской h
  h.key(h.kev('р', { shiftKey: true }));
  assert.equal(h.state.showConstr, false);
});

test('K18: хоткей-реестр — hotkeyOf → entryForHotkey → runRegistryEntry (tool/constraint/panel/action)', () => {
  // tool
  let h = makeKeyHarness();
  h.key(h.kev('l'));
  assert.deepEqual(h.calls, [
    ['entryForHotkey', 'l'], ['setTool', 'l'], ['stopPropagation', 'l'],
  ]);
  // constraint + panel + action 'dims' через переопределённый entryForHotkey
  h = makeKeyHarness({ deps: {
    entryForHotkey: hk => ({
      kind: hk === 'c' ? 'constraint' : hk === 'p' ? 'panel' : 'action',
      id: hk === 'd' ? 'dims' : hk, arity: 2,
    }),
  } });
  h.key(h.kev('c'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'applyConstraint' && c[1] === 'c' && c[2] === 2));
  h.key(h.kev('p'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'openSketchPanel' && c[1] === 'p'));
  h.key(h.kev('d'));
  assert.ok(h.calls.includes('placeAutoDims'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'toast' && c[1] === 'Размеров поставлено: 3'));
  assert.ok(h.calls.some(c => Array.isArray(c) && c[0] === 'togglePanel' && c[1] === 'dims'));
});

test('M8: rubber phase 3 — ghost деформации на клоне, без mutations sk', () => {
  const sk = SketchModel.createSketch();
  const pts = [[0, 0], [100, 0], [100, 100], [0, 100]]
    .map(([x, y]) => SketchModel.addPoint(sk, x, y));
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(SketchModel.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0 }));
  const h = makeMoveHarness({ manipulating: true });
  h.target._sk = sk;
  h.state.tool = 'rubber';
  h.state.rubber = { phase: 3, box: { x0: -10, y0: 30, x1: 5, y1: 70 }, base: { x: 0, y: 50 } };
  const before = JSON.stringify(sk);
  h.move(ev());
  assert.ok(h.state.previewPolys && h.state.previewPolys.length >= 3);
  assert.deepEqual(h.state.preview, [{ x: 0, y: 50 }, { x: 5, y: 5 }]);
  assert.equal(JSON.stringify(sk), before, 'pointer preview не меняет исходный скетч');
});
