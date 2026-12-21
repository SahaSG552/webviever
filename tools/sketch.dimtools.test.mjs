/**
 * Тесты ui/dimtools.js — input flow dim-веток downInner (Ф1 декомпозиция):
 * linear/aligned (вершины) и radius/diameter/angle (выбор сущности),
 * chain mode passthrough, сообщения cmd/fail.
 *
 * Запуск: node --test tools/sketch.dimtools.test.mjs
 */
import { createDimToolsHandler } from '../src/sketch/ui/dimtools.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + ' :: ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'условие не выполнено'); }
function eq(a, b, msg) {
  if (a !== b) throw new Error((msg || 'не равно') + `: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}

/** Мок deps хоста: записывает вызовы cmd.set/fail/createDim. */
function makeDeps(over = {}) {
  const calls = { cmd: [], fail: [], createDim: [], draw: 0 };
  const state = {
    tool: 'dim',
    dimType: 'linear',
    dimState: { picks: [] },
    dimChainMode: 'single',
    ...over.state,
  };
  const deps = {
    state,
    cmd: { set: (...a) => calls.cmd.push(a) },
    nearestPointId: over.nearestPointId || (() => 11),
    pickEntity: over.pickEntity || (() => null),
    createDim: (type, D, p) => calls.createDim.push({ type, picks: [...D.picks], p }),
    fail: m => calls.fail.push(m),
    draw: () => { calls.draw++; },
  };
  return { deps, state, calls };
}

const ev = { button: 0 };
const raw = { x: 10, y: 20 };
const p = { x: 10, y: 20 };

test('dimtools: не dim-инструмент — false', () => {
  const { deps } = makeDeps({ state: { tool: 'line' } });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), false);
});

test('dimtools: chain mode — false (inline downInner)', () => {
  const { deps } = makeDeps({ state: { dimChainMode: 'chain' } });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), false);
});

test('dimtools: linear — две вершины → createDim', () => {
  const { deps, state, calls } = makeDeps();
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true, 'первый клик отработан');
  eq(state.dimState.picks.length, 1, 'первая вершина');
  eq(calls.cmd.at(-1)[0], 1, 'шаг 1');
  eq(h(ev, raw, p), true, 'второй клик отработан');
  eq(state.dimState.picks.length, 2, 'вторая вершина');
  eq(calls.cmd.at(-1)[0], 2, 'шаг 2');
  eq(h(ev, raw, p), true, 'третий клик отработан');
  eq(calls.createDim.length, 1, 'createDim вызван');
  eq(calls.createDim[0].type, 'linear');
  eq(calls.createDim[0].picks.length, 2, 'picks переданы');
});

test('dimtools: aligned — как linear', () => {
  const { deps, calls } = makeDeps({ state: { dimType: 'aligned' } });
  const h = createDimToolsHandler(deps);
  h(ev, raw, p); h(ev, raw, p); h(ev, raw, p);
  eq(calls.createDim.length, 1);
  eq(calls.createDim[0].type, 'aligned');
});

test('dimtools: linear — промах по вершине даёт fail', () => {
  const { deps, calls } = makeDeps({ nearestPointId: () => null });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  eq(calls.fail.length, 1, 'fail вызван');
  eq(calls.createDim.length, 0, 'createDim не вызван');
});

test('dimtools: radius — выбор окружности/дуги → createDim', () => {
  const { deps, state, calls } = makeDeps({
    state: { dimType: 'radius' },
    pickEntity: () => ({ id: 7, type: 'circle' }),
  });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  eq(state.dimState.picks[0], 7, 'id окружности');
  eq(calls.cmd.at(-1)[0], 1, 'шаг 1');
  eq(h(ev, raw, p), true);
  eq(calls.createDim.length, 1, 'createDim после положения');
  eq(calls.createDim[0].type, 'radius');
});

test('dimtools: diameter — выбор дуги принимается', () => {
  const { deps, calls } = makeDeps({
    state: { dimType: 'diameter' },
    pickEntity: () => ({ id: 8, type: 'arc' }),
  });
  const h = createDimToolsHandler(deps);
  h(ev, raw, p); h(ev, raw, p);
  eq(calls.createDim.length, 1);
  eq(calls.createDim[0].type, 'diameter');
});

test('dimtools: radius — не окружность/дуга даёт fail', () => {
  const { deps, calls } = makeDeps({
    state: { dimType: 'radius' },
    pickEntity: () => ({ id: 9, type: 'line' }),
  });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  eq(calls.fail.length, 1, 'fail вызван');
  eq(calls.createDim.length, 0);
});

test('dimtools: angle — два отрезка → createDim', () => {
  const { deps, state, calls } = makeDeps({
    state: { dimType: 'angle' },
    pickEntity: () => ({ id: 5, type: 'line' }),
  });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  eq(state.dimState.picks.length, 1, 'первый отрезок');
  eq(calls.cmd.at(-1)[1], 'Укажите второй отрезок');
  eq(h(ev, raw, p), true);
  eq(state.dimState.picks.length, 2, 'второй отрезок');
  eq(calls.cmd.at(-1)[0], 2, 'шаг 2');
  eq(h(ev, raw, p), true);
  eq(calls.createDim.length, 1, 'createDim после положения');
  eq(calls.createDim[0].type, 'angle');
  eq(calls.createDim[0].picks.length, 2);
});

test('dimtools: angle — не отрезок даёт fail', () => {
  const { deps, calls } = makeDeps({
    state: { dimType: 'angle' },
    pickEntity: () => ({ id: 5, type: 'circle' }),
  });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  eq(calls.fail.length, 1, 'fail вызван');
  eq(calls.createDim.length, 0);
});

test('dimtools: dimState создаётся, если отсутствует', () => {
  const { deps, state } = makeDeps({ state: { dimState: null } });
  const h = createDimToolsHandler(deps);
  eq(h(ev, raw, p), true);
  assert(state.dimState && state.dimState.picks.length === 1, 'dimState инициализирован');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
