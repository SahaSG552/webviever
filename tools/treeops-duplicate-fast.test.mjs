// tools/treeops-duplicate-fast.test.mjs - copying a subtree rebinds holes to
// the cloned fasteners, so a copy never owns (or drags) the original hardware.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateNode } from '../src/treeops.js';

const q = { x: 0, y: 0, z: 0, w: 1 };

function caseModel() {
  return {
    uid: 1, type: 'root', children: [{
      uid: 2, type: 'block', name: 'Case', pos: { x: 0, y: 0, z: 0 }, quat: q,
      children: [
        {
          uid: 7, type: 'panel', name: 'Side', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
          panel: { thickness: 16, holes: [{ d: 8, fast: 5 }, { d: 5, fast: 5 }, { d: 4, fast: null }] },
        },
        { uid: 5, type: 'fastener', name: 'Minifix', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [] },
        { uid: 6, type: 'fastener', name: 'Dowel', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [], _schemeMain: 5 },
      ],
    }],
  };
}

test('duplicateNode: holes are rebound to the cloned fastener inside the copy', () => {
  const root = caseModel();
  const op = duplicateNode(root, root.children[0]);
  op.apply();
  const copy = op.node;
  const panel = copy.children.find((c) => c.type === 'panel');
  const fast = copy.children.find((c) => c.type === 'fastener' && c.name === 'Minifix');
  assert.notEqual(fast.uid, 5, 'fastener got a new uid');
  assert.equal(panel.panel.holes[0].fast, fast.uid, 'hole follows the cloned fastener');
  assert.equal(panel.panel.holes[1].fast, fast.uid);
  assert.equal(panel.panel.holes[2].fast, null, 'free hole stays free');
  // the original is untouched
  const src = root.children[0];
  assert.equal(src.children[0].panel.holes[0].fast, 5);
  assert.equal(src.children[1].uid, 5);
});

test('duplicateNode: _schemeMain follows the cloned main fastener', () => {
  const root = caseModel();
  const op = duplicateNode(root, root.children[0]);
  op.apply();
  const main = op.node.children.find((c) => c.name === 'Minifix');
  const aux = op.node.children.find((c) => c.name === 'Dowel');
  assert.equal(aux._schemeMain, main.uid);
  assert.equal(root.children[0].children[2]._schemeMain, 5, 'original untouched');
});

test('duplicateNode: holes owned by a fastener outside the copy become free', () => {
  const root = caseModel();
  const srcPanel = root.children[0].children[0];   // its holes belong to uid 5 (outside the panel)
  const op = duplicateNode(root, srcPanel);
  op.apply();
  assert.equal(op.node.panel.holes[0].fast, null);
  assert.equal(op.node.panel.holes[1].fast, null);
  assert.equal(srcPanel.panel.holes[0].fast, 5, 'original keeps its owner');
});
