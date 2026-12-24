/**
 * Юнит-тесты новых вариантов dim (dimordinate, leader) и команд анализа
 * (distance, area, length, boundingbox, areacentroid).
 *
 * Контракт: sessions.js buildDef, commands.js реестр.
 * Запуск: node --test tools/sketch.analysis.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSketchSession } from '../src/sketch/ui/sessions.js';
import { syncSessionPreview } from '../src/sketch/session.js';
import { COMMANDS, findCommand } from '../src/sketch/commands.js';

/** Мок ctx хоста для сессионных тестов. */
function makeCtx(over = {}) {
  const calls = { cmdSet: [], cmdParams: [], fail: [], createDim: [], createLeader: [], toast: [] };
  const state = {
    tool: 'dim', variant: 'dimlinear', session: null,
    dimAxis: 'x', dimChainMode: 'single',
    ...(over.state || {}),
  };
  const verts = over.verts || new Map([['0,0', 11], ['100,0', 12], ['100,100', 13], ['50,50', 14]]);
  const sk = over.sk || {
    points: [
      { id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 },
      { id: 3, x: 0, y: 0 }, { id: 4, x: 0, y: 100 },
      { id: 5, x: 50, y: 50 },
    ],
    entities: [
      { id: 7, type: 'circle', c: 5, r: 20 },
      { id: 8, type: 'line', p1: 1, p2: 2 },
      { id: 9, type: 'line', p1: 3, p2: 4 },
      { id: 10, type: 'arc', c: 5, p1: 1, p2: 2, r: 20 },
    ],
  };
  const ctx = {
    state, sk,
    cmd: {
      set: (...a) => calls.cmdSet.push(a),
      setParams: l => calls.cmdParams.push(l),
    },
    fail: m => calls.fail.push(m),
    toast: (...a) => calls.toast.push(a),
    nearestPointId: pt => (pt ? verts.get(pt.x + ',' + pt.y) ?? null : null),
    createDim: (type, D, at) => {
      calls.createDim.push({ type, picks: [...(D.picks || [])], axis: D.axis, at });
      return { ok: true, dim: { text: '100' } };
    },
    createLeader: (D, at) => {
      calls.createLeader.push({ picks: [...(D.picks || [])], at });
      return { ok: true };
    },
    selIds: () => over.selIds || [],
    loopsOf: () => over.loops || [],
    polygonArea: over.polygonArea,
    polygonCentroid: over.polygonCentroid,
    ...(over.ctx || {}),
  };
  return { ctx, state, calls, sk };
}

/* ---------- Реестр команд ---------- */

test('C1: dimordinate и leader добавлены в варианты dim', () => {
  const dim = COMMANDS.find(c => c.id === 'dim');
  assert.ok(dim, 'команда dim существует');
  const variantIds = (dim.variants || []).map(v => v.id);
  assert.ok(variantIds.includes('dimordinate'), 'dimordinate в вариантах');
  assert.ok(variantIds.includes('leader'), 'leader в вариантах');
});

test('C2: команды анализа добавлены в реестр', () => {
  const ids = COMMANDS.map(c => c.id);
  for (const id of ['distance', 'area', 'length', 'boundingbox', 'areacentroid']) {
    assert.ok(ids.includes(id), id + ' в реестре');
  }
});

test('C3: findCommand находит новые команды по id и alias', () => {
  assert.equal(findCommand('dimordinate').variant.id, 'dimordinate');
  assert.equal(findCommand('dimord').variant.id, 'dimordinate');
  assert.equal(findCommand('leader').variant.id, 'leader');
  assert.equal(findCommand('lead').variant.id, 'leader');
  assert.equal(findCommand('distance').cmd.id, 'distance');
  assert.equal(findCommand('dist').cmd.id, 'distance');
  assert.equal(findCommand('area').cmd.id, 'area');
  assert.equal(findCommand('length').cmd.id, 'length');
  assert.equal(findCommand('boundingbox').cmd.id, 'boundingbox');
  assert.equal(findCommand('areacentroid').cmd.id, 'areacentroid');
});

/* ---------- dimordinate ---------- */

test('O1: dimordinate — сессия запущена, промпты по шагам', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimordinate', ctx);
  assert.ok(s, 'сессия для dimordinate существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите точку (вершину детали)');
  assert.deepEqual(calls.cmdSet.at(-1), [0, 'Укажите точку (вершину детали)']);

  s.point({ x: 0, y: 0 });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Ось ординаты (X или Y)');

  s.choose('x');
  assert.equal(s.idx, 2);
  assert.equal(s.prompt(), 'Укажите положение размера');
});

test('O2: dimordinate — ghost preview после выбора точки', () => {
  const { ctx, state } = makeCtx();
  const s = startSketchSession('dim', 'dimordinate', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.choose('x');
  s.cursor({ x: 50, y: 30 });
  assert.ok(s.preview, 'ghost существует');
  assert.equal(s.preview.length, 3, 'три точки: p, проекция, курсор');
  syncSessionPreview(state);
  assert.deepEqual(state.preview, s.preview);
});

test('O3: dimordinate — коммит createDim(ordinate, {picks, axis}, at)', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimordinate', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.choose('y');
  s.point({ x: 50, y: 30 });
  assert.equal(calls.createDim.length, 1);
  assert.equal(calls.createDim[0].type, 'ordinate');
  assert.deepEqual(calls.createDim[0].picks, [11]);
  assert.equal(calls.createDim[0].axis, 'y');
  assert.deepEqual(calls.createDim[0].at, { x: 50, y: 30 });
  assert.equal(calls.fail.length, 0);
});

test('O4: dimordinate — промах по вершине даёт fail', () => {
  const { ctx, calls } = makeCtx({ verts: new Map() });
  const s = startSketchSession('dim', 'dimordinate', ctx);
  s.point({ x: 999, y: 999 });
  s.choose('x');
  s.point({ x: 50, y: 30 });
  assert.equal(calls.createDim.length, 0);
  assert.equal(calls.fail.length, 1);
  assert.match(calls.fail[0], /вершину/);
});

/* ---------- leader ---------- */

test('L1: leader — сессия запущена, промпты по шагам', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'leader', ctx);
  assert.ok(s, 'сессия для leader существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите точку выноски (на элементе)');
  assert.deepEqual(calls.cmdSet.at(-1), [0, 'Укажите точку выноски (на элементе)']);

  s.point({ x: 0, y: 0 });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Укажите положение текста выноски');
});

test('L2: leader — ghost preview — линия от точки к курсору', () => {
  const { ctx, state } = makeCtx();
  const s = startSketchSession('dim', 'leader', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.cursor({ x: 50, y: 30 });
  assert.deepEqual(s.preview, [{ x: 0, y: 0 }, { x: 50, y: 30 }]);
  syncSessionPreview(state);
  assert.deepEqual(state.preview, s.preview);
});

test('L3: leader — коммит createLeader', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'leader', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.point({ x: 50, y: 30 });
  assert.equal(calls.createLeader.length, 1);
  assert.deepEqual(calls.createLeader[0].picks, [11]);
  assert.deepEqual(calls.createLeader[0].at, { x: 50, y: 30 });
  assert.equal(calls.fail.length, 0);
});

/* ---------- distance ---------- */

test('D1: distance — сессия запущена, два шага точки', () => {
  const { ctx, state } = makeCtx({ state: { tool: 'distance' } });
  const s = startSketchSession('distance', null, ctx);
  assert.ok(s, 'сессия для distance существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите первую точку');
  s.point({ x: 0, y: 0 });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Укажите вторую точку');
});

test('D2: distance — ghost preview — линия между точками', () => {
  const { ctx, state } = makeCtx({ state: { tool: 'distance' } });
  const s = startSketchSession('distance', null, ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.cursor({ x: 50, y: 30 });
  assert.deepEqual(s.preview, [{ x: 0, y: 0 }, { x: 50, y: 30 }]);
});

test('D3: distance — коммит показывает toast с расстоянием', () => {
  const { ctx, state, calls } = makeCtx({ state: { tool: 'distance' } });
  const s = startSketchSession('distance', null, ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.point({ x: 30, y: 40 });
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Расстояние: 50\.00/);
  assert.match(calls.toast[0][0], /ΔX=30\.00/);
  assert.match(calls.toast[0][0], /ΔY=40\.00/);
});

/* ---------- length ---------- */

test('LE1: length — сессия с object-шагом', () => {
  const { ctx, state } = makeCtx({ state: { tool: 'length' } });
  const s = startSketchSession('length', null, ctx);
  assert.ok(s, 'сессия для length существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите элемент или контур');
  s.object({ id: 8, type: 'line' });
  assert.equal(s.idx, 1, 'шаг завершён');
});

test('LE2: length — коммит считает длину отрезка', () => {
  const { ctx, state, calls } = makeCtx({ state: { tool: 'length' } });
  const s = startSketchSession('length', null, ctx);
  state.session = s;
  s.object({ id: 8, type: 'line' });  // (0,0)→(100,0), длина 100
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Длина: 100\.00/);
});

test('LE3: length — коммит считает длину окружности', () => {
  const { ctx, state, calls } = makeCtx({ state: { tool: 'length' } });
  const s = startSketchSession('length', null, ctx);
  state.session = s;
  s.object({ id: 7, type: 'circle' });  // R20, длина = 2πR ≈ 125.66
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Длина: 125\./);
});

/* ---------- boundingbox ---------- */

test('BB1: boundingbox — сессия с object-шагом', () => {
  const { ctx, state } = makeCtx({ state: { tool: 'boundingbox' } });
  const s = startSketchSession('boundingbox', null, ctx);
  assert.ok(s, 'сессия для boundingbox существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите элемент (или выделите несколько)');
});

test('BB2: boundingbox — коммит показывает габарит', () => {
  const { ctx, state, calls } = makeCtx({ state: { tool: 'boundingbox' } });
  const s = startSketchSession('boundingbox', null, ctx);
  state.session = s;
  s.object({ id: 8, type: 'line' });  // (0,0)→(100,0)
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Габарит: 100\.00 × 0\.00/);
});

/* ---------- area ---------- */

test('AR1: area — сессия с object-шагом (фильтр контура)', () => {
  const loops = [{ entities: [{ id: 20, meta: { loop: 0 } }], prims: [] }];
  const { ctx, state } = makeCtx({
    state: { tool: 'area' },
    loops,
  });
  const s = startSketchSession('area', null, ctx);
  assert.ok(s, 'сессия для area существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите замкнутый контур');
  // объект без meta.loop должен быть отклонён
  assert.equal(s.object({ id: 8, type: 'line' }), false);
});

test('AR2: area — коммит показывает площадь', () => {
  const loops = [{ entities: [{ id: 20, meta: { loop: 0 } }], prims: [] }];
  const { ctx, state, calls } = makeCtx({
    state: { tool: 'area' },
    loops,
    polygonArea: () => 5000,
  });
  const s = startSketchSession('area', null, ctx);
  state.session = s;
  s.object({ id: 20, type: 'line', meta: { loop: 0 } });
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Площадь: 5000\.00/);
});

/* ---------- areacentroid ---------- */

test('AC1: areacentroid — сессия с object-шагом (фильтр контура)', () => {
  const loops = [{ entities: [{ id: 20, meta: { loop: 0 } }], prims: [] }];
  const { ctx, state } = makeCtx({
    state: { tool: 'areacentroid' },
    loops,
  });
  const s = startSketchSession('areacentroid', null, ctx);
  assert.ok(s, 'сессия для areacentroid существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите замкнутый контур');
});

test('AC2: areacentroid — коммит показывает центроид', () => {
  const loops = [{ entities: [{ id: 20, meta: { loop: 0 } }], prims: [] }];
  const { ctx, state, calls } = makeCtx({
    state: { tool: 'areacentroid' },
    loops,
    polygonCentroid: () => ({ x: 50, y: 50 }),
  });
  const s = startSketchSession('areacentroid', null, ctx);
  state.session = s;
  s.object({ id: 20, type: 'line', meta: { loop: 0 } });
  assert.equal(calls.toast.length, 1);
  assert.match(calls.toast[0][0], /Центроид: X=50\.00, Y=50\.00/);
});
