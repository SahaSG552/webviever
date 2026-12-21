/**
 * Регрессионные тесты моста preview сессии → state (P0-1 аудита 2D-инструментов,
 * docs/agents/2d-tool-audit.md «Главные gap'ы» #1).
 *
 * Контракт: session.js заполняет s.preview/s.previewShape/s.previewPolys в
 * onDynamic (вызывается из s.cursor), а draw() в src/sketch/ui.js читает ТОЛЬКО
 * state.preview/state.previewShape/state.previewPolys. Без моста ghost preview
 * сессионных инструментов (line/circle/rect/polyline…) не доходит до экрана.
 *
 * Тесты идут через createPointerHandlers.move(ev) с РЕАЛЬНОЙ сессией
 * (createSession) — на старом коде падают (state.preview* не обновляются),
 * после моста в pointer.js move() — зелёные.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import { createSession, GET } from '../src/sketch/session.js';

/** Мінимальный harness move(): сессия активна ⇒ isManipulating()=true,
 *  snapPoint — identity (привязка в harness не под тест). */
function makeHarness() {
  const calls = [];
  const state = {
    pan: null, drag: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
  };
  const deps = {
    state,
    localOf: () => ({ x: 5, y: 5 }),
    isManipulating: () => true,
    snapPoint: p => p,
    screenOf: p => ({ x: p.x, y: p.y }),
    cmdBar: { setCursor: (x, y) => calls.push(['cmdBar.setCursor', x, y]) },
    cmd: { paramValue: (v, k) => calls.push(['cmd.paramValue', v, k]) },
    draw: () => calls.push('draw'),
    MOD_TOOLS: new Set(),
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, move: handlers.move };
}

const ev = () => ({ clientX: 100, clientY: 100 });

/** line-сессия (как sessions.js buildDef('line')): onDynamic рисует
 *  фантом [a, курсор] после фиксации начала. */
function lineSession() {
  return createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Укажите начало отрезка' },
      { get: GET.POINT, key: 'b', prompt: 'Укажите конец отрезка' },
    ],
    onDynamic: s => { if (s.results.a) s.preview = [s.results.a, s.cursorPt]; },
  });
}

/** circleCR-сессия (как sessions.js buildDef('circle')): onDynamic рисует
 *  фантом-окружность по центру и радиусу до курсора. */
function circleSession() {
  return createSession({
    steps: [
      { get: GET.POINT, key: 'c', prompt: 'Укажите центр окружности' },
      {
        get: GET.NUMBER, key: 'r', min: 0.05, prompt: 'Задайте радиус',
        fromPoint: (s, p) => Math.hypot(p.x - s.results.c.x, p.y - s.results.c.y),
      },
    ],
    onDynamic: s => {
      if (!s.results.c || !s.cursorPt) return;
      const r = Math.hypot(s.cursorPt.x - s.results.c.x, s.cursorPt.y - s.results.c.y);
      if (r > 0.05) { s.previewShape = { kind: 'circle', c: s.results.c, r }; s.preview = null; }
    },
  });
}

/** Сессия с previewPolys (фантом полигонов, как slot/offset). */
function polysSession() {
  return createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Укажите точку' },
      { get: GET.POINT, key: 'b', prompt: 'Укажите вторую точку' },
    ],
    onDynamic: s => {
      if (s.results.a) s.previewPolys = [[s.results.a, s.cursorPt, { x: 9, y: 9 }]];
    },
  });
}

test('SP1: line — ghost [a, курсор] сессии попадает в state.preview при движении курсора', () => {
  const h = makeHarness();
  const s = lineSession();
  h.state.session = s;
  s.point({ x: 0, y: 0 });          // шаг 0 принят → шаг 1, onDynamic активен
  assert.ok(s.preview == null, 'до движения курсора фантома нет');
  h.move(ev());
  assert.deepEqual(s.preview, [{ x: 0, y: 0 }, { x: 5, y: 5 }], 'сессия заполнила preview');
  assert.deepEqual(h.state.preview, [{ x: 0, y: 0 }, { x: 5, y: 5 }],
    'МОСТ: state.preview получает фантом сессии (draw() его отрисует)');
  assert.equal(h.calls.at(-1), 'draw');
});

test('SP2: circle — ghost-окружность сессии попадает в state.previewShape', () => {
  const h = makeHarness();
  const s = circleSession();
  h.state.session = s;
  s.point({ x: 0, y: 0 });          // центр зафиксирован
  h.move(ev());
  const r = Math.hypot(5, 5);
  assert.deepEqual(s.previewShape, { kind: 'circle', c: { x: 0, y: 0 }, r }, 'сессия заполнила previewShape');
  assert.deepEqual(h.state.previewShape, { kind: 'circle', c: { x: 0, y: 0 }, r },
    'МОСТ: state.previewShape получает фантом сессии');
  assert.equal(h.state.preview, null, 'previewShape имеет приоритет — preview очищен');
});

test('SP3: previewPolys сессии попадает в state.previewPolys', () => {
  const h = makeHarness();
  const s = polysSession();
  h.state.session = s;
  s.point({ x: 1, y: 1 });
  h.move(ev());
  assert.deepEqual(h.state.previewPolys, [[{ x: 1, y: 1 }, { x: 5, y: 5 }, { x: 9, y: 9 }]],
    'МОСТ: state.previewPolys получает фантом сессии');
});

test('SP4: при отсутствии фантома сессия ОЧИЩАЕТ state.preview (стабильный ghost не висит)', () => {
  const h = makeHarness();
  const s = lineSession();
  h.state.session = s;
  h.state.preview = [[{ x: 7, y: 7 }, { x: 8, y: 8 }]];   // устаревший фантом
  h.state.previewShape = { kind: 'circle', c: { x: 0, y: 0 }, r: 1 };
  h.move(ev());                      // шаг 0: results.a ещё нет → onDynamic молчит
  assert.equal(s.preview, null);
  assert.equal(h.state.preview, null, 'МОСТ: state.preview очищен от устаревшего фантома');
  assert.equal(h.state.previewShape, null, 'МОСТ: state.previewShape очищен');
});

test('SP5: done-сессия — move уходит в легаси-путь, мост state.preview не трогает', () => {
  const h = makeHarness();
  const s = lineSession();
  h.state.session = s;
  s.point({ x: 0, y: 0 });
  s.point({ x: 5, y: 5 });          // обе точки → сессия done
  assert.equal(s.done, true);
  // легаси-ветка line: tmp с одной точкой → свой фантом [tmp, курсор]
  h.state.tool = 'line';
  h.state.tmp = [{ x: 1, y: 1 }];
  h.move(ev());
  assert.deepEqual(h.state.preview, [{ x: 1, y: 1 }, { x: 5, y: 5 }],
    'done-сессия не владеет state.preview — легаси-процессинг отработал');
});
