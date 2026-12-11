// tools/mcp-tree.test.mjs - get_tree must reach panels inside blocks (depth),
// get_node must list child uids.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createMcpApi } from '../src/app/mcp-api.js';
import { dispatch } from '../src/mcpbridge.js';

const model = {
  file: 'm.b3d',
  stats: { panels: 2 },
  root: {
    type: 'root', uid: '1', name: 'Model',
    children: [{
      type: 'block', uid: '10', name: 'Case',
      children: [
        { type: 'panel', uid: '11', name: 'Side', children: [] },
        { type: 'panel', uid: '12', name: 'Bottom', children: [] },
      ],
    }],
  },
};

const api = createMcpApi({ getModel: () => model });

test('get_tree: default depth 2 reaches panels inside blocks', () => {
  const t = api.treeCompact();
  assert.equal(t.kids.length, 1);
  assert.equal(t.kids[0].kids, 2);
  assert.equal(t.kids[0].children.length, 2);
  assert.equal(t.kids[0].children[0].uid, '11');
  assert.equal(t.kids[0].children[0].type, 'panel');
  assert.equal(t.total, 3);
  assert.equal(t.truncated, false);
});

test('get_tree: depth 1 stays on the top level, dispatch passes depth', async () => {
  const t = await dispatch('get_tree', { depth: 1 }, api);
  assert.equal(t.kids[0].children, undefined);
  assert.equal(t.depth, 1);
});

test('get_node: child uids are listed', () => {
  const n = api.nodeJson(model.root.children[0]);
  assert.deepEqual(n.children, ['11', '12']);
});
