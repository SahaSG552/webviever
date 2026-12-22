/** P1-4c: selecttools получает cmd, nodeEdit имеет подсказку и сбрасывается при setTool. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSelectToolsHandler, NODE_EDIT_PROMPT, resetNodeEditState } from '../src/sketch/ui/selecttools.js';

test('P1-4c.1: resetNodeEditState снимает режим узлов, но сохраняет выделение', () => {
  const state = {
    nodeEdit: { ids: new Set([1]), sel: new Set(['g1']) },
    hoverGrip: { id: 'g1' },
    sel: new Set([1]),
  };
  resetNodeEditState(state);
  assert.equal(state.nodeEdit, null);
  assert.equal(state.hoverGrip, null);
  assert.deepEqual([...state.sel], [1]);
});

test('P1-4c.2: nodeEdit handler показывает cmd-подсказку перед рамкой узлов', () => {
  const calls = [];
  const state = {
    tool: 'select',
    nodeEdit: { ids: new Set([1]), sel: new Set() },
    drag: null,
    selBox: null,
  };
  const handler = createSelectToolsHandler({
    state,
    cmd: { set: (...a) => calls.push(a) },
    getSk: () => ({ entities: [] }),
    pickGrip: () => null,
    pickEntity: () => null,
    screenPos: () => ({ x: 0, y: 0 }),
    project: p => p,
    GRIP_PX: 10,
    draw: () => calls.push('draw'),
  });
  const handled = handler(
    { ctrlKey: false, shiftKey: false },
    { x: 10, y: 10 },
    { x: 10, y: 10 },
  );
  assert.equal(handled, true);
  assert.deepEqual(calls[0], [0, NODE_EDIT_PROMPT]);
  assert.equal(state.drag.box, true);
  assert.equal(state.drag.grips, true);
});

test('P1-4d: select handler принимает snapped point и не теряет рамку выделения', () => {
  const state = {
    tool: 'select',
    nodeEdit: null,
    sel: new Set(),
    selGranular: false,
    drag: null,
    selBox: null,
  };
  const handler = createSelectToolsHandler({
    state,
    getSk: () => ({ entities: [] }),
    M: { pointOf: () => null },
    pickGrip: () => null,
    pickEntity: () => null,
    screenPos: () => ({ x: 0, y: 0 }),
    project: p => p,
    GRIP_PX: 10,
    snapPoints: () => ({}),
    draw: () => {},
  });
  const handled = handler(
    { ctrlKey: false, shiftKey: false },
    { x: 10, y: 10 },
    { x: 10, y: 10 },
    { kind: 'none' },
  );
  assert.equal(handled, true);
  assert.equal(state.drag.box, true);
  assert.deepEqual(state.selBox, { x0: 10, y0: 10, x1: 10, y1: 10 });
});
