import test from 'node:test';
import assert from 'node:assert/strict';
import { frames, faceOfNormal, to2d, to3d } from '../src/sketch/frames.js';

const box = { x0: 10, y0: 20, x1: 410, y1: 220 };

test('six frames: project/unproject round-trip', () => {
  const F = frames(16, box);
  const samples = [{ x: 100, y: 60 }, { x: 0, y: 0 }, { x: 400, y: 200 }];
  for (const f of Object.values(F)) {
    for (const s of samples) {
      const p3 = to3d(f, s);
      const back = to2d(f, p3);
      assert.ok(Math.abs(back.x - s.x) < 1e-9 && Math.abs(back.y - s.y) < 1e-9, f.face);
    }
  }
});

test('top and bottom: absolute panel XY, only z of the face differs', () => {
  const F = frames(16, box);
  const p = { x: 100, y: 60, z: 0 };
  const a = to2d(F.top, p), b = to2d(F.bottom, p);
  assert.ok(Math.abs(a.x - 100) < 1e-9 && Math.abs(a.y - 60) < 1e-9);
  assert.ok(Math.abs(b.x - 100) < 1e-9 && Math.abs(b.y - 60) < 1e-9);
  assert.ok(Math.abs(to3d(F.top, a).z - 16) < 1e-9 && Math.abs(to3d(F.bottom, b).z) < 1e-9);
});

test('big faces share the same 2D data — смена стороны = только камера', () => {
  const F = frames(16, box);
  for (const p of [{ x: 0, y: 0 }, { x: 410, y: 220 }, { x: 123, y: 77 }]) {
    const a = to2d(F.top, { x: p.x, y: p.y, z: 0 });
    const b = to2d(F.bottom, { x: p.x, y: p.y, z: 0 });
    assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
    assert.ok(Math.abs(a.x - p.x) < 1e-9 && Math.abs(a.y - p.y) < 1e-9);
  }
});

test('faceOfNormal maps dominant signed axis', () => {
  assert.equal(faceOfNormal({ x: 0, y: 0, z: 1 }), 'top');
  assert.equal(faceOfNormal({ x: 0, y: 0, z: -1 }), 'bottom');
  assert.equal(faceOfNormal({ x: 1, y: 0, z: 0 }), 'right');
  assert.equal(faceOfNormal({ x: -1, y: 0, z: 0 }), 'left');
  assert.equal(faceOfNormal({ x: 0, y: 1, z: 0 }), 'back');
  assert.equal(faceOfNormal({ x: 0, y: -1, z: 0 }), 'front');
  assert.equal(faceOfNormal({ x: 0.1, y: 0, z: 0.9 }), 'top');
});

test('end frames: left u=+Y, front v=+Z', () => {
  const F = frames(16, box);
  assert.deepEqual(F.left.u, { x: 0, y: 1, z: 0 });
  assert.deepEqual(F.front.v, { x: 0, y: 0, z: 1 });
  assert.equal(F.left.editable, false);
  assert.equal(F.top.editable, true);
});
