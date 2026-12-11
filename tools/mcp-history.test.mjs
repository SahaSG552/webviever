// tools/mcp-history.test.mjs - MCP history tool: undo/redo/status.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createMcpApi } from '../src/app/mcp-api.js';
import { dispatch } from '../src/mcpbridge.js';

function fakeHist() {
  const calls = [];
  return {
    calls,
    idx: 2,
    length: 5,
    undo() { calls.push('undo'); this.idx = 1; },
    redo() { calls.push('redo'); this.idx = 2; },
    isDirty() { return this.idx !== 0; },
  };
}

test('history: undo and redo reach the document history', async () => {
  const hist = fakeHist();
  const api = createMcpApi({ getModel: () => null, hist });
  const u = await dispatch('history', { action: 'undo' }, api);
  assert.deepEqual(hist.calls, ['undo']);
  assert.deepEqual(u, { ok: true, idx: 1, length: 5, dirty: true });
  const r = await dispatch('history', { action: 'redo' }, api);
  assert.deepEqual(hist.calls, ['undo', 'redo']);
  assert.equal(r.idx, 2);
});

test('history: status does not change anything', async () => {
  const hist = fakeHist();
  const api = createMcpApi({ getModel: () => null, hist });
  const s = await dispatch('history', {}, api);
  assert.deepEqual(hist.calls, []);
  assert.equal(s.dirty, true);
});

test('history: honest error when the host has no history', async () => {
  const api = createMcpApi({ getModel: () => null });
  await assert.rejects(() => dispatch('history', { action: 'undo' }, api), /истори/);
});
