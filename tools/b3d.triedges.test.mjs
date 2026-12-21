import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTriEdges, edgeSegments } from '../src/b3d/tridata.js';

// Синтетические Edges-блобы по формату §src/b3d/tridata.js.
function u32(parts, v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); parts.push(b); }
function f64(parts, v) { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); parts.push(b); }
function f32(parts, v) { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); parts.push(b); }
function pt(parts, x, y, z) { f64(parts, x); f64(parts, y); f64(parts, z); }
function join(parts) {
  const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
  let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

/** N линий (type 1, n=2) — формат реальных больших блобов «Шкаф сушка». */
function synthLines(N) {
  const parts = [];
  u32(parts, N);
  for (let i = 0; i < N; i++) {
    u32(parts, 1); u32(parts, 2);
    pt(parts, i, 0, 0); pt(parts, i, 10, 0);
  }
  return join(parts);
}

/** Вариант t=0 из MEBCOM1005/DID1048-3: [u32 N][N × 32 байт: 0,1,1,f64 x,f64 y,f32 z]. */
function synthT0Variant(N = 4) {
  const parts = [];
  u32(parts, N);
  for (let i = 0; i < N; i++) {
    u32(parts, 0); u32(parts, 1); u32(parts, 1);
    f64(parts, -12.2 + i); f64(parts, -3.5); f32(parts, 0);
  }
  return join(parts);
}

test('edges: большой N>100000 («Шкаф сушка») парсится ровно, cap по длине а не константа', () => {
  const blob = synthLines(100001);
  const e = parseTriEdges(blob);
  assert.ok(e, 'разбор');
  assert.equal(e.edges.length, 100001);
  assert.equal(e.edges[0].t, 1);
  assert.equal(e.edges[0].pts.length, 2);
  assert.deepEqual(e.edges[100000].pts[1], [100000, 10, 0]);
  const segs = edgeSegments(e.edges);
  assert.equal(segs.length, 100001 * 6);
});

test('edges: абсурдный N отсекается bound по длине блоба', () => {
  const blob = synthLines(2);
  const dv = new DataView(blob.buffer);
  dv.setUint32(0, 0x7fffffff, true);
  assert.equal(parseTriEdges(blob), null);
  dv.setUint32(0, 999999, true);
  assert.equal(parseTriEdges(blob), null);
});

test('edges: обрезанный большой блоб → null (посадка off===L строгая)', () => {
  const blob = synthLines(100001);
  const truncated = blob.subarray(0, blob.length - 1);
  assert.equal(parseTriEdges(truncated), null);
});

test('edges: degenerate-края (n<2 точек) не эмитируются, остальные сохраняются', () => {
  const parts = [];
  u32(parts, 4);
  u32(parts, 1); u32(parts, 2); pt(parts, 0, 0, 0); pt(parts, 10, 0, 0);   // линия — эмитируется
  u32(parts, 0); u32(parts, 1); pt(parts, 5, 5, 5);                        // ломаная n=1 — degenerate
  u32(parts, 3); pt(parts, 1, 2, 3); pt(parts, 0, 0, 1); u32(parts, 1); pt(parts, 7, 8, 9); // кривая n=1 — degenerate
  u32(parts, 4); u32(parts, 0);                                           // тип 4 n=0 — degenerate
  const blob = join(parts);
  const e = parseTriEdges(blob);
  assert.ok(e, 'разбор');
  assert.equal(e.edges.length, 1, 'только линия с ≥2 точками');
  assert.equal(e.edges[0].t, 1);
  const segs = edgeSegments(e.edges);
  assert.equal(segs.length, 6);
});

test('edges: блоб только из degenerate-краёв парсится ровно с пустым списком краёв', () => {
  const parts = [];
  u32(parts, 2);
  u32(parts, 0); u32(parts, 1); pt(parts, 1, 2, 3);   // t=0 n=1
  u32(parts, 4); u32(parts, 0);                        // t=4 n=0
  const e = parseTriEdges(join(parts));
  assert.ok(e, 'разбор (не null)');
  assert.equal(e.edges.length, 0);
  assert.equal(edgeSegments(e.edges), null);
});

test('edges: вариант t=0 (MEBCOM1005/DID1048-3, записи 32 байта [0][1][1][f64][f64][f32]) — ровная посадка, degenerate-края не эмитируются', () => {
  const blob = synthT0Variant(4);
  assert.equal(blob.length, 4 + 4 * 32);
  const e = parseTriEdges(blob);
  assert.ok(e, 'разбор');
  assert.equal(e.edges.length, 0, 'все записи n=1 — degenerate');
});
