// tools/scripts.rollback.test.mjs - uncaught script error must not leave a
// half-built model behind (viewer host): the tree goes back to the snapshot
// taken before the run, and no history record is written.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx, delete: (name) => { delete ctx[name]; },
    global: () => ctx, dispose() {},
  };
}

function rootWithPanel() {
  return {
    type: 'model', name: 'Model', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [{
      type: 'panel', name: 'Base', uid: 2,
      pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
      panel: { thickness: 16, mat: 'DSP', contour: { elems: [] } },
    }],
  };
}

/** Host like the viewer: takes the restored root as the new model tree. */
function makeRuntime(script, { withHistory = true } = {}) {
  let root = rootWithPanel();
  const restored = [];
  const history = [];
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({ root, file: 'E:/m/model.b3d', article: null, selected: [] }),
    onModelRestored: (r) => { root = r; restored.push(r); },
    onScriptHistory: withHistory ? (e) => history.push(e) : undefined,
  });
  rt.addScriptFile('e.js', script, 'E:/scripts');
  return { rt, getRoot: () => root, restored, history };
}

test('uncaught error: model rolled back to the pre-run snapshot, no history record', () => {
  const { rt, getRoot, restored, history } = makeRuntime("AddPanel(600, 800); throw new Error('boom');");
  const res = rt.run('e.js');
  assert.equal(res.ok, false, 'script failed');
  assert.equal(getRoot().children.length, 1, 'created panel is not in the tree');
  assert.equal(restored.length, 1, 'host was told to restore the model');
  assert.equal(history.length, 0, 'rolled back run is not recorded in history');
});

test('uncaught error: the next run does not adopt stale objects', () => {
  const { rt, getRoot } = makeRuntime("AddPanel(600, 800); throw new Error('boom');");
  assert.equal(rt.run('e.js').ok, false);
  rt.addScriptFile('ok.js', 'AddPanel(100, 100);', 'E:/scripts');
  const res = rt.run('ok.js');
  assert.equal(res.ok, true, `second script failed: ${res.error && res.error.message}`);
  assert.equal(getRoot().children.length, 2, 'exactly one new panel');
});

test('host without history: no snapshot to roll back to, changes are kept', () => {
  const { rt, getRoot } = makeRuntime("AddPanel(600, 800); throw new Error('boom');", { withHistory: false });
  const res = rt.run('e.js');
  assert.equal(res.ok, false);
  assert.equal(getRoot().children.length, 2, 'created panel stays (legacy host behaviour)');
});
