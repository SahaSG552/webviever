// tools/furn.holebody.test.mjs - drill bodies are shown by edges only:
// faces 100% transparent, and hideable independently via fast.showHoles.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildFastenerFrame } from '../src/furn/view.js';
import { buildNode } from '../src/build.js';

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

test('perf3d(a): drill geometries shared by (r,depth); dispose of one frame does not break neighbour', () => {
  const a = partsOf(buildFastenerFrame(fastener()));
  const b = partsOf(buildFastenerFrame(fastener()));
  assert.equal(a[0].mesh.geometry, b[0].mesh.geometry, 'cylinder shared across fasteners');
  assert.equal(a[0].mesh.geometry, a[1].mesh.geometry, 'cylinder shared within frame');
  assert.equal(a[0].edges.geometry, b[0].edges.geometry, 'edges shared too');
  // rebuild-пути ходят traverse+geometry.dispose() по старому поддереву:
  const posCount = b[0].mesh.geometry.attributes.position.count;
  a[0].mesh.geometry.dispose();
  a[0].edges.geometry.dispose();
  assert.equal(b[0].mesh.geometry.attributes.position.count, posCount, 'neighbour attributes intact after dispose');
  const other = partsOf(buildFastenerFrame({
    uid: 6, type: 'fastener', name: 'X',
    fast: { drill: [{ x: 0, y: 0, z: 0, r: 5, depth: 12, axis: 2, sign: 1 }] }, children: [],
  }));
  assert.notEqual(other[0].mesh.geometry, a[0].mesh.geometry, 'different r — different geometry');
});

test('perf3d(a): no-drill marker boxes shared', () => {
  const mk = (uid) => ({ uid, type: 'fastener', name: 'Cap', fast: { drill: [] }, children: [] });
  const p1 = partsOf(buildFastenerFrame(mk(1)));
  const p2 = partsOf(buildFastenerFrame(mk(2)));
  assert.equal(p1[0].mesh.geometry, p2[0].mesh.geometry);
  assert.equal(p1[0].edges.geometry, p2[0].edges.geometry);
});

test('no drills: marker is a body, not a hole', () => {
  const frame = buildFastenerFrame({
    uid: 9, type: 'fastener', name: 'Cap',
    fast: { mat: 'Cap', drill: [] }, children: [],
  });
  const parts = partsOf(frame);
  assert.equal(parts.length, 1);
  // Часть-группа: невидимая зона выбора (holeBody) + видимый крестик-маркер.
  // Сам крепёж НЕ отверстие: его нельзя красить как holeBody.
  assert.equal(parts[0].hole, false, 'marker is not a hole body');
  assert.equal(parts[0].visible, true);
  // Видимость обеспечивает крестик (LineSegments), а не куб-зона выбора.
  assert.ok(parts[0].edges, 'cross marker present');
  assert.ok(parts[0].mesh, 'invisible pick box present');
  assert.equal(parts[0].mesh.material.opacity, 0, 'pick box stays invisible');
  assert.notEqual(parts[0].edges.material.opacity, 0, 'cross marker stays visible');
});

test('merged drill proxy: identical fasteners share geometry, one mesh + one line', () => {
  const mk = (uid) => ({ ...fastener(), uid });
  const g1 = new THREE.Group();
  const g2 = new THREE.Group();
  buildNode(mk(101), g1);
  buildNode(mk(102), g2);
  const f1 = g1.children[0].children[0];
  const f2 = g2.children[0].children[0];
  const proxy1 = f1.children.find((c) => c.isMesh && c.userData.holeBody);
  const proxy2 = f2.children.find((c) => c.isMesh && c.userData.holeBody);
  const lines1 = f1.children.find((c) => c.isLineSegments && c.userData.furnitureEdge);
  const lines2 = f2.children.find((c) => c.isLineSegments && c.userData.furnitureEdge);
  assert.ok(proxy1 && proxy2, 'merged hit proxy exists');
  assert.ok(lines1 && lines2, 'merged edges exist');
  assert.equal(proxy1.geometry, proxy2.geometry, 'identical drill config shares proxy geometry');
  assert.equal(lines1.geometry, lines2.geometry, 'identical drill config shares edge geometry');
  assert.equal(proxy1.userData.node.uid, 101, 'proxy keeps node for picking');
  assert.ok(proxy1.geometry.attributes.position.count > 0, 'merged cylinder positions present');
});
