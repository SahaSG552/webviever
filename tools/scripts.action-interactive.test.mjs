// tools/scripts.action-interactive.test.mjs — интерактивный Action.
//
// Контракт корпуса: `Action.Pos3`, `Action.Get3DObject()`, `Action.OnMove`,
// `Action.OnClick`, `Action.ShowPoints/ShowEdges` (37 скриптов с OnMove).
// Движок должен обновлять точку/объект и звать обработчики в realm, не
// сбрасывая открытую операцию.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
function rect(w, h) {
  return { ccw: true, elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ] };
}
function fixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Полка', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: { thickness: 16, mat: 'ЛДСП', matArt: '', contour: rect(300, 200), holes: [], cuts: [], butts: [], plastics: [] },
    children: [],
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [panel] };
  return { root, panel };
}

function makeRuntime(fx) {
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() {},
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts', onScriptHistory: () => {} });
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [11] });
  return rt;
}

function run(code, fx = fixture()) {
  const rt = makeRuntime(fx);
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter(l => l.kind === 'log').map(l => l.text);
  return { rt, res, logs, fx };
}

test('Action: Continue оставляет операцию, Pos3/Get3DObject/OnMove видят курсор', () => {
  const { rt, res, logs, fx } = run(`
    Action.Continue();
    Action.ShowPoints = true;
    Action.ShowEdges = true;
    Action.Hint = 'укажите точку';
    Action.OnMove = function () {
      var o = Action.Get3DObject();
      system.log('MOVE|' + Action.Pos3.x + '|' + Action.Pos3.y + '|' + Action.Pos3.z + '|' + (o ? o.Name : '-'));
    };
  `);
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(res.propertiesOpen, true, 'Continue открыл операцию');

  const st0 = rt.actionState();
  assert.equal(st0.open, true);
  assert.equal(st0.showPoints, true);
  assert.equal(st0.showEdges, true);
  const st = rt.actionPointer({ point: { x: 12.5, y: -3, z: 7 }, node: fx.panel });
  assert.equal(st.open, true);
  assert.deepEqual(st.point, { x: 12.5, y: -3, z: 7 });
  const lines = rt.lines().filter(l => l.kind === 'log').map(l => l.text);
  assert.equal(lines.find(t => t.startsWith('MOVE|')), 'MOVE|12.5|-3|7|Полка');
});

test('Action.OnClick: consumes и Finish закрывает операцию', () => {
  const { rt, res, logs, fx } = run(`
    Action.Continue();
    Action.OnClick = function () {
      system.log('CLICK|' + Action.Pos3.x + '|' + Action.Get3DObject().Name);
      Action.OnMove = undefined;
      Action.ShowPoints = false;
      Action.Finish();
    };
  `);
  assert.equal(res.ok, true, res.error && res.error.message);
  const r = rt.actionClick({ point: { x: 5, y: 6, z: 7 }, node: fx.panel });
  assert.equal(r.consumed, true);
  assert.equal(r.state.open, false, 'Finish закрыл операцию');
  const lines = rt.lines().filter(l => l.kind === 'log').map(l => l.text);
  assert.equal(lines.find(t => t.startsWith('CLICK|')), 'CLICK|5|Полка');
  assert.equal(rt.actionState().open, false);
});

test('Action: без открытой операции клик не перехватывается', () => {
  const { rt, res } = run(`
    Action.OnClick = function () { system.log('BAD'); };
  `);
  assert.equal(res.ok, true, res.error && res.error.message);
  const r = rt.actionClick({ point: { x: 1, y: 2, z: 3 }, node: null });
  assert.equal(r.consumed, false);
});
