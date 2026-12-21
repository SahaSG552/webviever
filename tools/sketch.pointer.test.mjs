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
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';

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
    cmdBar: { setCursor: (x, y) => calls.push(['cmdBar.setCursor', x, y]) },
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
