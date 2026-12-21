/**
 * Регрессионные тесты сессионного контракта dim linear/aligned (P1-1 аудита
 * 2D-инструментов, docs/agents/2d-tool-audit.md): подсказки на каждом шаге,
 * ghost preview результата шага (мост session.preview* → state.preview*,
 * P0-1) и коммит через createDim (hist.sync внутри createDim — undo/redo).
 *
 * Контракт: startSketchSession('dim', 'dimlinear'|'dimaligned', ctx) возвращает
 * сессию с очередью из 3 POINT-шагов (две вершины → положение размерной линии);
 * radius/diameter/angle и chain mode остаются на легаси-пути (dimtools.js) —
 *startSketchSession для них возвращает null.
 *
 * Без миграции (buildDef не знает 'dim') все тесты сессии падают: сессия null.
 *
 * Запуск: node --test tools/sketch.dim-session.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSketchSession } from '../src/sketch/ui/sessions.js';
import { syncSessionPreview } from '../src/sketch/session.js';

/** Мок ctx хоста (ui.js sketchSessionCtx): вершины резолвятся по координатам. */
function makeCtx(over = {}) {
  const calls = { cmdSet: [], cmdParams: [], fail: [], createDim: [], toast: [] };
  const state = {
    tool: 'dim', variant: 'dimlinear', session: null,
    dimAxis: 'x', dimChainMode: 'single',
    ...(over.state || {}),
  };
  const verts = over.verts || new Map([['0,0', 11], ['100,0', 12], ['100,100', 13]]);
  const ctx = {
    state,
    cmd: {
      set: (...a) => calls.cmdSet.push(a),
      setParams: l => calls.cmdParams.push(l),
    },
    fail: m => calls.fail.push(m),
    toast: (...a) => calls.toast.push(a),
    nearestPointId: pt => (pt ? verts.get(pt.x + ',' + pt.y) ?? null : null),
    createDim: (type, D, at) => {
      calls.createDim.push({ type, picks: [...D.picks], at });
      return { ok: true, dim: { text: '100' } };
    },
    ...(over.ctx || {}),
  };
  return { ctx, state, calls };
}

/** Три клика размерной сессии: две вершины + положение размерной линии. */
function clickDim(s, at = { x: 50, y: 30 }) {
  s.point({ x: 0, y: 0 });
  s.point({ x: 100, y: 0 });
  s.point(at);
}

test('D1: dimlinear — сессия запущена, последовательность подсказок по шагам', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimlinear', ctx);
  assert.ok(s, 'сессия для dimlinear существует (без миграции — null)');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите первую точку (вершину детали)');
  assert.deepEqual(calls.cmdSet.at(-1), [0, 'Укажите первую точку (вершину детали)']);

  s.point({ x: 0, y: 0 });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Укажите вторую точку (вершину детали)');
  assert.deepEqual(calls.cmdSet.at(-1), [1, 'Укажите вторую точку (вершину детали)']);

  s.point({ x: 100, y: 0 });
  assert.equal(s.idx, 2);
  assert.equal(s.prompt(), 'Укажите положение размера (размерная линия)');
  assert.deepEqual(calls.cmdSet.at(-1), [2, 'Укажите положение размера (размерная линия)']);
});

test('D2: dimaligned — тот же контракт шагов, коммит с типом aligned', () => {
  const { ctx, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimaligned', ctx);
  assert.ok(s, 'сессия для dimaligned существует');
  clickDim(s);
  assert.equal(calls.createDim.length, 1);
  assert.equal(calls.createDim[0].type, 'aligned');
  assert.deepEqual(calls.createDim[0].picks, [11, 12]);
});

test('D3: легаси-типы размера (radius/diameter/angle) и chain mode — null (легаси-путь)', () => {
  for (const v of ['dimradius', 'dimdiameter', 'dimangle']) {
    const { ctx } = makeCtx();
    assert.equal(startSketchSession('dim', v, ctx), null, v + ' остаётся на легаси-пути');
  }
  const { ctx } = makeCtx({ state: { dimChainMode: 'chain' } });
  assert.equal(startSketchSession('dim', 'dimlinear', ctx), null, 'chain mode не migrated');
});

test('D4: preview после первой точки — резиновая полоса [p1, курсор] в state.preview (мост)', () => {
  const { ctx, state } = makeCtx();
  const s = startSketchSession('dim', 'dimlinear', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });                       // шаг 0 принят
  assert.equal(s.preview, null, 'до движения курсора фантома нет');
  s.cursor({ x: 50, y: 30 });
  assert.deepEqual(s.preview, [{ x: 0, y: 0 }, { x: 50, y: 30 }]);
  syncSessionPreview(state);                     // P0-1 мост
  assert.deepEqual(state.preview, [{ x: 0, y: 0 }, { x: 50, y: 30 }],
    'ghost попадает в state.preview — draw() его отрисует');
});

test('D5: preview после двух точек — ghost размерной линии (выносные + линия), axis x', () => {
  const { ctx, state } = makeCtx();
  const s = startSketchSession('dim', 'dimlinear', ctx);
  state.session = s;
  s.point({ x: 0, y: 0 });
  s.point({ x: 100, y: 0 });
  s.cursor({ x: 50, y: 30 });                    // размерная линия на y=30
  assert.equal(s.preview, null, 'previewPolys имеет приоритет');
  assert.deepEqual(s.previewPolys, [
    [{ x: 0, y: 0 }, { x: 0, y: 30 }],           // выносная из p1
    [{ x: 100, y: 0 }, { x: 100, y: 30 }],       // выносная из p2
    [{ x: 0, y: 30 }, { x: 100, y: 30 }],        // размерная линия
  ]);
  syncSessionPreview(state);
  assert.deepEqual(state.previewPolys, s.previewPolys, 'мост: state.previewPolys получает ghost');
});

test('D6: ghost aligned — размерная линия параллельна отрезку (offset по нормали)', () => {
  const { ctx } = makeCtx();
  const s = startSketchSession('dim', 'dimaligned', ctx);
  s.point({ x: 0, y: 0 });
  s.point({ x: 100, y: 100 });                   // диагональ
  s.cursor({ x: 0, y: 100 });                    // курсор слева-сверху от середины
  const polys = s.previewPolys;
  assert.ok(polys && polys.length === 3, 'ghost из трёх полилиний');
  const [ext1, ext2, dim] = polys;
  // нормаль к (1,1)/√2 — (-1,1)/√2; off = dot(cursor-mid, n) = 50√2
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  assert.ok(near(ext1[1].x, -50) && near(ext1[1].y, 50), 'проекция p1: ' + JSON.stringify(ext1[1]));
  assert.ok(near(ext2[1].x, 50) && near(ext2[1].y, 150), 'проекция p2: ' + JSON.stringify(ext2[1]));
  assert.ok(near(dim[0].x, ext1[1].x) && near(dim[0].y, ext1[1].y));
  assert.ok(near(dim[1].x, ext2[1].x) && near(dim[1].y, ext2[1].y));
  // размерная линия параллельна p1→p2
  const dx = dim[1].x - dim[0].x, dy = dim[1].y - dim[0].y;
  assert.ok(near(dx, dy), 'линия параллельна диагонали');
});

test('D7: коммит — createDim(type, {picks}, at) после третьего клика; сессия перезапущена', () => {
  const { ctx, state, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimlinear', ctx);
  state.session = s;
  clickDim(s, { x: 50, y: 30 });
  assert.equal(calls.createDim.length, 1, 'createDim вызван один раз');
  assert.equal(calls.createDim[0].type, 'linear');
  assert.deepEqual(calls.createDim[0].picks, [11, 12], 'вершины резолвятся по координатам');
  assert.deepEqual(calls.createDim[0].at, { x: 50, y: 30 }, 'положение размерной линии');
  assert.equal(calls.fail.length, 0);
  // команда остаётся активной: новая сессия для следующего размера (как у line)
  assert.ok(state.session && state.session !== s, 'сессия перезапущена');
  assert.equal(state.session.idx, 0);
  assert.deepEqual(state.session.results, {});
});

test('D8: промах по вершине — fail, createDim не вызван', () => {
  const { ctx, calls } = makeCtx({ verts: new Map() });   // ни одной вершины
  const s = startSketchSession('dim', 'dimlinear', ctx);
  clickDim(s);
  assert.equal(calls.createDim.length, 0);
  assert.equal(calls.fail.length, 1);
  assert.match(calls.fail[0], /вершину/);
});

test('D9: undo шага (back) снимает результат и возвращает промпт', () => {
  const { ctx, calls } = makeCtx();
  const s = startSketchSession('dim', 'dimlinear', ctx);
  s.point({ x: 0, y: 0 });
  s.point({ x: 100, y: 0 });
  assert.equal(s.idx, 2);
  assert.ok(s.back(), 'шаг назад с шага 2');
  assert.equal(s.idx, 1);
  assert.equal(s.results.p2, undefined, 'результат шага снят');
  assert.equal(s.prompt(), 'Укажите вторую точку (вершину детали)');
  assert.ok(s.back(), 'шаг назад с шага 1');
  assert.equal(s.idx, 0);
  assert.equal(s.results.p1, undefined);
  assert.equal(s.back(), false, 'на первом шаге back() = false (легаси-очистка)');
  assert.equal(calls.createDim.length, 0, 'коммита не было');
});
