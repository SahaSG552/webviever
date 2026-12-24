import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { createGeomToolsHandler } from '../src/sketch/ui/geomtools.js';
import {
  unitOf, unitElements, selectUnit, selectElements, toggleElement,
} from '../src/sketch/selection.js';

function contourSketch() {
  const sk = M.createSketch();
  const p = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0),
    M.addPoint(sk, 100, 60), M.addPoint(sk, 0, 60),
  ];
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, p[i], p[(i + 1) % 4], { loop: 0 }));
  return { sk, ids };
}

function harness(granular = false) {
  const { sk, ids } = contourSketch();
  const state = {
    tool: 'rotate', sel: new Set(), selGranular: false, moveCommitted: null,
    moveState: { phase: 0, picking: true, ids: [], base: null, reference: null },
  };
  const addUnitToSel = (sketch, unit) => {
    for (const e of unitElements(sketch, unit)) state.sel.add(e.id);
  };
  const removeUnitFromSel = (sketch, unit) => {
    for (const e of unitElements(sketch, unit)) state.sel.delete(e.id);
  };
  const handler = createGeomToolsHandler({
    state, cmd: { set() {}, param() {}, paramValueOf() {} }, getSk: () => sk,
    pickEntity: () => M.entityOf(sk, ids[0]), fail: msg => { throw new Error(msg); },
    draw() {}, toast() {}, refreshPanel() {}, solveNow() {},
    unitOf, selectUnit, selectElements, toggleElement, addUnitToSel, removeUnitFromSel,
  });
  return { handler, state, ids, granular };
}

test('rotate без pre-select выбирает весь контур, а не один сегмент', () => {
  const { handler, state, ids } = harness();
  handler({ ctrlKey: false, shiftKey: false }, { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.deepEqual([...state.sel].sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  assert.deepEqual([...state.moveState.ids].sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  assert.equal(state.moveState.picking, false);
});

test('Ctrl+Shift в rotate оставляет посегментный выбор', () => {
  const { handler, state, ids } = harness(true);
  handler({ ctrlKey: true, shiftKey: true }, { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.deepEqual([...state.sel], [ids[0]]);
  assert.equal(state.selGranular, true);
  assert.deepEqual([...state.moveState.ids], [ids[0]]);
});
