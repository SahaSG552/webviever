/**
 * Регрессионные тесты сессионного контракта dim (P1-1/P1-2 аудита
 * 2D-инструментов, docs/agents/2d-tool-audit.md): подсказки на каждом шаге,
 * ghost preview результата шага (мост session.preview* → state.preview*,
 * P0-1) и коммит через createDim (hist.sync внутри createDim — undo/redo).
 *
 * Контракт: startSketchSession('dim', variant, ctx) возвращает сессию для
 * ВСЕХ типов размера — dimlinear/dimaligned (две вершины → положение
 * размерной линии), dimradius/dimdiameter (окружность/дуга → положение),
 * dimangle (два отрезка → положение). Chain mode остаётся на легаси-пути
 * (inline dim-блок downInner) — startSketchSession для него возвращает null.
 *
 * Без миграции (buildDef не знает 'dim') все тесты сессии падают: сессия null.
 *
 * Запуск: node --test tools/sketch.dim-session.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSketchSession } from '../src/sketch/ui/sessions.js';
import { syncSessionPreview } from '../src/sketch/session.js';

/** Мок ctx хоста (ui.js sketchSessionCtx): вершины резолвятся по координатам.
 *  sk — мок скетча для ghost preview object-шагов (okружность + два отрезка
 *  с вершиной в (0,0)). */
function makeCtx(over = {}) {
  const calls = { cmdSet: [], cmdParams: [], fail: [], createDim: [], toast: [] };
  const state = {
    tool: 'dim', variant: 'dimlinear', session: null,
    dimAxis: 'x', dimChainMode: 'single',
    ...(over.state || {}),
  };
  const verts = over.verts || new Map([['0,0', 11], ['100,0', 12], ['100,100', 13]]);
  const sk = over.sk || {
    points: [
      { id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 },   // отрезок A: (0,0)→(100,0)
      { id: 3, x: 0, y: 0 }, { id: 4, x: 0, y: 100 },   // отрезок B: (0,0)→(0,100)
      { id: 5, x: 50, y: 50 },                           // центр окружности
    ],
    entities: [
      { id: 7, type: 'circle', c: 5, r: 20 },            // окружность R20 в (50,50)
      { id: 8, type: 'line', p1: 1, p2: 2 },             // отрезок A
      { id: 9, type: 'line', p1: 3, p2: 4 },             // отрезок B
      { id: 10, type: 'arc', c: 5, p1: 1, p2: 2, r: 20 },// дуга (принимается radius/diameter)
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
      calls.createDim.push({ type, picks: [...D.picks], at });
      return { ok: true, dim: { text: '100' } };
    },
    ...(over.ctx || {}),
  };
  return { ctx, state, calls, sk };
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

test('D3: все типы размера — сессии; chain mode — null (легаси-путь)', () => {
  for (const v of ['dimlinear', 'dimaligned', 'dimradius', 'dimdiameter', 'dimangle']) {
    const { ctx } = makeCtx();
    assert.ok(startSketchSession('dim', v, ctx), v + ' migrated на сессию');
  }
  for (const v of ['dimlinear', 'dimaligned', 'dimradius', 'dimdiameter', 'dimangle']) {
    const { ctx } = makeCtx({ state: { dimChainMode: 'chain' } });
    assert.equal(startSketchSession('dim', v, ctx), null, v + ': chain mode не migrated');
  }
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

/* --- P1-2: radius/diameter/angle на сессионном контракте --- */

test('R1: dimradius — промпты по шагам (окружность/дуга → положение размера)', () => {
  const { ctx, state, calls } = makeCtx({ state: { variant: 'dimradius' } });
  const s = startSketchSession('dim', 'dimradius', ctx);
  assert.ok(s, 'сессия для dimradius существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите окружность или дугу');
  assert.deepEqual(calls.cmdSet.at(-1), [0, 'Укажите окружность или дугу']);

  s.object({ id: 7, type: 'circle' });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Укажите положение размера (размерная линия)');
  assert.deepEqual(calls.cmdSet.at(-1), [1, 'Укажите положение размера (размерная линия)']);
});

test('R2: dimradius — отклонение filter даёт fail, шаг не advancing', () => {
  const { ctx, calls } = makeCtx({ state: { variant: 'dimradius' } });
  const s = startSketchSession('dim', 'dimradius', ctx);
  assert.equal(s.object({ id: 8, type: 'line' }), false, 'отрезок не принимается');
  assert.equal(s.idx, 0, 'шаг не сдвинут');
  assert.equal(s.results.e, undefined);
  assert.equal(calls.fail.length, 1);
  assert.equal(calls.fail[0], 'Укажите окружность или дугу');
});

test('R3: dimradius — ghost выносной линии от окружности к курсору (мост в state)', () => {
  const { ctx, state } = makeCtx({ state: { variant: 'dimradius' } });
  const s = startSketchSession('dim', 'dimradius', ctx);
  state.session = s;
  s.object({ id: 7, type: 'circle' });          // окружность R20 в (50,50)
  assert.equal(s.preview, null, 'до движения курсора фантома нет');
  s.cursor({ x: 90, y: 50 });                    // курсор вправо от центра
  // точка окружности в сторону курсора: (50+20, 50) = (70, 50)
  assert.deepEqual(s.preview, [{ x: 70, y: 50 }, { x: 90, y: 50 }]);
  syncSessionPreview(state);
  assert.deepEqual(state.preview, s.preview, 'мост: state.preview получает ghost');
});

test('R4: dimradius — коммит createDim(radius, {picks:[ent]}, at); сессия перезапущена', () => {
  const { ctx, state, calls } = makeCtx({ state: { variant: 'dimradius' } });
  const s = startSketchSession('dim', 'dimradius', ctx);
  state.session = s;
  s.object({ id: 7, type: 'circle' });
  s.point({ x: 90, y: 50 });
  assert.equal(calls.createDim.length, 1);
  assert.equal(calls.createDim[0].type, 'radius');
  assert.deepEqual(calls.createDim[0].picks, [7], 'id окружности');
  assert.deepEqual(calls.createDim[0].at, { x: 90, y: 50 });
  assert.equal(calls.fail.length, 0);
  assert.ok(state.session && state.session !== s, 'сессия перезапущена');
  assert.equal(state.session.idx, 0);
});

test('R5: dimdiameter — дуга принимается, коммит с типом diameter', () => {
  const { ctx, calls } = makeCtx({ state: { variant: 'dimdiameter' } });
  const s = startSketchSession('dim', 'dimdiameter', ctx);
  s.object({ id: 10, type: 'arc' });
  assert.equal(s.idx, 1, 'дуга принята');
  s.point({ x: 90, y: 50 });
  assert.equal(calls.createDim.length, 1);
  assert.equal(calls.createDim[0].type, 'diameter');
  assert.deepEqual(calls.createDim[0].picks, [10]);
});

test('A1: dimangle — промпты по шагам (два отрезка → положение размера)', () => {
  const { ctx, state, calls } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  assert.ok(s, 'сессия для dimangle существует');
  state.session = s;
  assert.equal(s.prompt(), 'Укажите первый отрезок');
  assert.deepEqual(calls.cmdSet.at(-1), [0, 'Укажите первый отрезок']);

  s.object({ id: 8, type: 'line' });
  assert.equal(s.idx, 1);
  assert.equal(s.prompt(), 'Укажите второй отрезок');
  assert.deepEqual(calls.cmdSet.at(-1), [1, 'Укажите второй отрезок']);

  s.object({ id: 9, type: 'line' });
  assert.equal(s.idx, 2);
  assert.equal(s.prompt(), 'Укажите положение размера (размерная линия)');
  assert.deepEqual(calls.cmdSet.at(-1), [2, 'Укажите положение размера (размерная линия)']);
});

test('A2: dimangle — отклонение filter даёт fail с сообщением шага', () => {
  const { ctx, calls } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  assert.equal(s.object({ id: 7, type: 'circle' }), false, 'окружность не принимается');
  assert.equal(calls.fail.at(-1), 'Укажите отрезок');
  s.object({ id: 8, type: 'line' });             // первый отрезок принят
  assert.equal(s.object({ id: 7, type: 'circle' }), false, 'окружность не принимается');
  assert.equal(calls.fail.at(-1), 'Укажите второй отрезок');
  assert.equal(s.idx, 1, 'шаг не сдвинут');
});

test('A3: dimangle — ghost дуги угла у вершины на сторону курсора', () => {
  const { ctx, state } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  state.session = s;
  s.object({ id: 8, type: 'line' });             // (0,0)→(100,0)
  s.object({ id: 9, type: 'line' });             // (0,0)→(0,100), вершина (0,0)
  s.cursor({ x: 30, y: 30 });
  const pts = s.preview;
  assert.ok(pts && pts.length === 17, 'дуга из 17 точек');
  const rho = Math.hypot(30, 30);
  for (const p of pts) {
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - rho) < 1e-6,
      'все точки дуги на расстоянии rho от вершины: ' + JSON.stringify(p));
  }
  const mid = pts[8];
  assert.ok(Math.abs(mid.x - 30) < 1e-6 && Math.abs(mid.y - 30) < 1e-6,
    'середина дуги — в сторону курсора: ' + JSON.stringify(mid));
  syncSessionPreview(state);
  assert.deepEqual(state.preview, pts, 'мост: state.preview получает ghost');
});

test('A4: dimangle — ghost на противоположной стороне вершины', () => {
  const { ctx } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  s.object({ id: 8, type: 'line' });
  s.object({ id: 9, type: 'line' });
  s.cursor({ x: -30, y: -30 });
  const pts = s.preview;
  assert.ok(pts && pts.length === 17);
  const mid = pts[8];
  assert.ok(Math.abs(mid.x + 30) < 1e-6 && Math.abs(mid.y + 30) < 1e-6,
    'середина дуги — в сторону курсора: ' + JSON.stringify(mid));
});

test('A5: dimangle — параллельные отрезки: вершины нет, ghost отсутствует', () => {
  const { ctx } = makeCtx({
    state: { variant: 'dimangle' },
    sk: {
      points: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 }, { id: 3, x: 0, y: 10 }, { id: 4, x: 100, y: 10 }],
      entities: [
        { id: 8, type: 'line', p1: 1, p2: 2 },
        { id: 9, type: 'line', p1: 3, p2: 4 },
      ],
    },
  });
  const s = startSketchSession('dim', 'dimangle', ctx);
  s.object({ id: 8, type: 'line' });
  s.object({ id: 9, type: 'line' });
  s.cursor({ x: 30, y: 30 });
  assert.equal(s.preview, null, 'параллельные — нет вершины угла, нет ghost');
});

test('A6: dimangle — коммит createDim(angle, {picks:[e1,e2]}, at)', () => {
  const { ctx, state, calls } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  state.session = s;
  s.object({ id: 8, type: 'line' });
  s.object({ id: 9, type: 'line' });
  s.point({ x: 30, y: 30 });
  assert.equal(calls.createDim.length, 1);
  assert.equal(calls.createDim[0].type, 'angle');
  assert.deepEqual(calls.createDim[0].picks, [8, 9], 'id обоих отрезков');
  assert.deepEqual(calls.createDim[0].at, { x: 30, y: 30 });
  assert.ok(state.session && state.session !== s, 'сессия перезапущена');
});

test('A7: dimangle — undo шага (back) по object-шагам', () => {
  const { ctx } = makeCtx({ state: { variant: 'dimangle' } });
  const s = startSketchSession('dim', 'dimangle', ctx);
  s.object({ id: 8, type: 'line' });
  s.object({ id: 9, type: 'line' });
  assert.equal(s.idx, 2);
  assert.ok(s.back(), 'шаг назад с шага 2');
  assert.equal(s.idx, 1);
  assert.equal(s.results.e2, undefined, 'второй отрезок снят');
  assert.equal(s.prompt(), 'Укажите второй отрезок');
  assert.ok(s.back(), 'шаг назад с шага 1');
  assert.equal(s.idx, 0);
  assert.equal(s.results.e1, undefined);
  assert.equal(s.prompt(), 'Укажите первый отрезок');
});
