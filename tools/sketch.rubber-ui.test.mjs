/** P1-4b: rubber — prompts, Dx/Dy, ghost на клоне и hist.sync при коммите. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { rubberLinearPreview } from '../src/sketch/rubber.js';
import { createMiscToolsHandler } from '../src/sketch/ui/misc-tools.js';

function rectSketch() {
  const sk = M.createSketch();
  const pts = [[0, 0], [100, 0], [100, 100], [0, 100]].map(([x, y]) => M.addPoint(sk, x, y));
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0 }));
  return { sk, ids };
}

const box = { x0: -10, y0: 30, x1: 5, y1: 70 };

test('P1-4b.1: rubberLinearPreview — ghost на клоне, исходный sk не меняется', () => {
  const { sk, ids } = rectSketch();
  const before = JSON.stringify(sk);
  const ghost = rubberLinearPreview(sk, box, { x: 20, y: 0 }, ids);
  assert.equal(ghost.ok, true);
  assert.equal(ghost.changed, 1);
  assert.ok(ghost.polys.length >= 3, 'мoved fragment + соединительные отрезки');
  assert.ok(ghost.polys.some(poly => poly.some(p => Math.abs(p.x - 20) < 1e-6
    && Math.abs(p.y - 30) < 1e-6)), 'в ghost есть смещённый фрагмент даже при переиспользовании id');
  assert.equal(JSON.stringify(sk), before);
});

function harness() {
  const { sk, ids } = rectSketch();
  const calls = { set: [], params: [], draw: 0, sync: 0, toast: [] };
  const state = { tool: 'rubber', rubber: null, preview: null, previewPolys: null };
  const deps = {
    state,
    cmd: {
      set: (...a) => calls.set.push(a),
      setParams: fields => calls.params.push(fields),
    },
    hist: { sync: () => { calls.sync += 1; } },
    getSk: () => sk,
    pickEntity: () => null,
    ellipsePts: () => [],
    catmull: () => [],
    clearNonDriving() {},
    solveNow() {},
    draw: () => { calls.draw += 1; },
    refreshPanel() {},
    toast: (...a) => calls.toast.push(a),
  };
  const handler = createMiscToolsHandler(deps);
  return { sk, ids, state, calls, handler };
}

test('P1-4b.2: phases показывают подсказки и поля Dx/Dy', () => {
  const h = harness();
  assert.equal(h.handler({}, {}, { x: -10, y: 30 }), true);
  assert.equal(h.state.rubber.phase, 1);
  assert.deepEqual(h.calls.set.at(-1), [1, 'Укажите второй угол окна']);

  h.handler({}, {}, { x: 5, y: 70 });
  assert.equal(h.state.rubber.phase, 2);
  assert.deepEqual(h.calls.set.at(-1), [2, 'Укажите базовую точку смещения']);

  h.handler({}, {}, { x: 0, y: 50 });
  assert.equal(h.state.rubber.phase, 3);
  assert.deepEqual(h.calls.set.at(-1), [3, 'Укажите конечную точку смещения (или введите Dx и Dy)']);
  const fields = h.calls.params.at(-1);
  assert.deepEqual(fields.map(f => f.key), ['dx', 'dy']);
});

test('P1-4b.3: Dx/Dy live ghost и Enter коммитят с hist.sync', () => {
  const h = harness();
  h.handler({}, {}, { x: -10, y: 30 });
  h.handler({}, {}, { x: 5, y: 70 });
  h.handler({}, {}, { x: 0, y: 50 });
  const fields = h.calls.params.at(-1);
  const dx = fields.find(f => f.key === 'dx');
  const dy = fields.find(f => f.key === 'dy');

  dx.onChange('20');
  dy.onChange('0');
  assert.deepEqual(h.state.rubber.vec, { x: 20, y: 0 });
  assert.ok(h.state.previewPolys && h.state.previewPolys.length >= 3,
    'числовой ввод показывает деформацию, а не только вектор');
  assert.equal(h.calls.sync, 0, 'пока ввод не коммита — истории нет');

  dy.onEnter('0');
  assert.equal(h.calls.sync, 1, 'коммит записывает snapshot в undo');
  assert.equal(h.state.rubber.phase, 0);
  assert.equal(h.state.previewPolys, null);
  assert.ok(h.sk.entities.length > 4, 'результат применён к реальному скетчу');
});

test('P1-4b.4: Enter без второго компонента не коммитит', () => {
  const h = harness();
  h.handler({}, {}, { x: -10, y: 30 });
  h.handler({}, {}, { x: 5, y: 70 });
  h.handler({}, {}, { x: 0, y: 50 });
  const dx = h.calls.params.at(-1).find(f => f.key === 'dx');
  dx.onChange('20');
  dx.onEnter('20');
  assert.equal(h.calls.sync, 0);
  assert.equal(h.state.rubber.phase, 3);
  assert.ok(h.calls.toast.some(a => /Dx и Dy/.test(a[0])));
});
