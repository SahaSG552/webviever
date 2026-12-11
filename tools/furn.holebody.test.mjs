// tools/furn.holebody.test.mjs - drill bodies are shown by edges only:
// faces 100% transparent, and hideable independently via fast.showHoles.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFastenerFrame } from '../src/furn/view.js';

function fastener(extra = {}) {
  return {
    uid: 5, type: 'fastener', name: 'Minifix',
    fast: {
      mat: 'Minifix', drill: [
        { x: 0, y: 0, z: 0, r: 2.5, depth: 12, axis: 2, sign: -1, mode: 2 },
        { x: 34, y: 0, z: 0, r: 2.5, depth: 12, axis: 2, sign: -1, mode: 2 },
      ],
      ...extra,
    },
    children: [],
  };
}

function partsOf(frame) {
  return frame.children.map((part) => ({
    hole: !!part.userData.holeBody,
    visible: part.visible !== false,
    mesh: part.children.find((c) => c.isMesh) || null,
    edges: part.children.find((c) => c.isLineSegments) || null,
  }));
}

test('drill bodies: faces fully transparent, edges present', () => {
  const frame = buildFastenerFrame(fastener());
  assert.ok(frame, 'frame built');
  const parts = partsOf(frame);
  assert.equal(parts.length, 2);
  for (const p of parts) {
    assert.equal(p.hole, true, 'part is a hole (drill) body');
    assert.ok(p.mesh, 'mesh exists (picking/selection)');
    assert.equal(p.mesh.material.transparent, true);
    assert.equal(p.mesh.material.opacity, 0, 'faces 100% transparent');
    assert.equal(p.mesh.material.depthWrite, false);
    assert.ok(p.edges, 'edges are drawn');
    assert.equal(p.visible, true);
  }
});

test('showHoles=false hides drill bodies but keeps the frame', () => {
  const frame = buildFastenerFrame(fastener({ showHoles: false }));
  const parts = partsOf(frame);
  assert.equal(parts.length, 2, 'parts still built (toggle back without rebuild of data)');
  assert.ok(parts.every((p) => p.visible === false), 'hole bodies hidden');
});

test('no drills: marker is a body, not a hole', () => {
  const frame = buildFastenerFrame({
    uid: 9, type: 'fastener', name: 'Cap',
    fast: { mat: 'Cap', drill: [] }, children: [],
  });
  const parts = partsOf(frame);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].hole, false, 'marker is not a hole body');
  assert.equal(parts[0].visible, true);
  assert.notEqual(parts[0].mesh.material.opacity, 0, 'marker body stays visible');
});
