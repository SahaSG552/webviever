import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTriData, triExtent } from '../src/b3d/tridata.js';
import { nativeToViewerModel, writeNativeB3d } from '../src/b3d/native-doc.js';

// Синтетический TriData: ver=1, «Серый», матрица 4×4, пэддинг 1 байт,
// 2 треугольника (по формату §src/b3d/tridata.js, эталон LTVDFG659).
function synthTriData({ pad = 1 } = {}) {
  const mk = () => {
    const parts = [];
    const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); parts.push(b); };
    const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); parts.push(b); };
    const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); parts.push(b); };
    const name = 'Серый';
    u32(1); u32(name.length);
    const nameBytes = new Uint8Array(name.length * 2);
    for (let i = 0; i < name.length; i++) new DataView(nameBytes.buffer).setUint16(i * 2, name.charCodeAt(i), true);
    parts.push(nameBytes);
    const M = [0.001, 0, 0, 0, 0, -0.001, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (const v of M) f64(v);
    for (let i = 0; i < pad; i++) parts.push(new Uint8Array([0]));
    u32(2);                                     // nTri
    const rec = (p, n) => {
      for (let v = 0; v < 3; v++) { f32(p[v][0]); f32(p[v][1]); f32(p[v][2]); }
      for (let v = 0; v < 4; v++) { f32(n[v][0]); f32(n[v][1]); f32(n[v][2]); }
      for (let i = 0; i < 6; i++) f32(0);       // uv
      u32(4);                                   // тег
    };
    rec([[0, 0, 0], [10, 0, 0], [0, 20, 0]], [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]]);
    rec([[10, 0, 0], [10, 20, 0], [0, 20, 0]], [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]]);
    const len = parts.reduce((s, b) => s + b.length, 0);
    const out = new Uint8Array(len);
    let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
    return out;
  };
  return mk();
}

test('tridata: синтетический блоб разбирается (с пэддингом и без)', () => {
  for (const pad of [0, 1]) {
    const blob = synthTriData({ pad });
    const m = parseTriData(blob);
    assert.ok(m, `pad=${pad}: разбор`);
    assert.equal(m.ver, 1);
    assert.equal(m.innerName, 'Серый');
    assert.equal(m.nTri, 2);
    assert.equal(m.tris.length, 18);
    assert.equal(m.norms.length, 18);
    assert.equal(m.tris[3], 10);          // вторая вершина первого треугольника, X
    assert.equal(m.tris[5], 0);
    assert.equal(m.tris[7], 20);
    assert.equal(m.matrix[0], 0.001);
    assert.equal(m.matrix[5], -0.001);
  }
});

test('tridata: битые блобы → null', () => {
  assert.equal(parseTriData(null), null);
  assert.equal(parseTriData(new Uint8Array(16)), null);
  const blob = synthTriData();
  blob[0] = 9;                                          // неверный ver
  assert.equal(parseTriData(blob), null);
});

test('tridata: габарит меша', () => {
  const blob = synthTriData();
  const m = parseTriData(blob);
  const ext = triExtent(m.tris);
  assert.deepEqual(ext.gmin, { x: 0, y: 0, z: 0 });
  assert.deepEqual(ext.gsize, { x: 10, y: 20, z: 0 });
});

test('tridata: importmesh переживает writeNativeB3d → nativeToViewerModel (блоб байт-в-байт)', () => {
  const blob = synthTriData();
  const meshNode = {
    type: 'importmesh', name: 'Комплект, Оцинков.\r20K1501', uid: 7,
    pos: { x: 100, y: 50, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { mat: 'Серый', matArt: '', tris: parseTriData(blob).tris, norms: parseTriData(blob).norms, blobRaw: blob, nTri: 2 },
    gmin: { x: 0, y: 0, z: 0 }, gsize: { x: 10, y: 20, z: 0 },
    visible: 1, children: [],
  };
  const asmNode = {
    type: 'paramasm', name: 'HK-XS TIP-ON', uid: 8,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    animRaw: null, visible: 1, children: [meshNode],
  };
  const root = { type: 'root', name: 'Тест', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [asmNode], visible: 1 };
  const w = writeNativeB3d({ root, file: 'E:/out/test.b3d', article: { name: 'Тест' } });
  const { model } = nativeToViewerModel(w.bytes);
  const found = [];
  const walk = (n) => { if (n.type === 'paramasm' || n.type === 'importmesh') found.push(n); for (const c of n.children || []) walk(c); };
  walk(model.root);
  assert.equal(found.length, 2);
  const asm = found.find((n) => n.type === 'paramasm');
  const mesh = found.find((n) => n.type === 'importmesh');
  assert.ok(asm && mesh);
  assert.equal(mesh.name, 'Комплект, Оцинков.\r20K1501');
  assert.equal(mesh.body.nTri, 2);
  assert.equal(mesh.body.blobRaw.length, blob.length);
  for (let i = 0; i < blob.length; i++) assert.equal(mesh.body.blobRaw[i], blob[i], `байт ${i}`);
  assert.equal(mesh.body.tris[3], 10);
  assert.deepEqual(mesh.gsize, { x: 10, y: 20, z: 0 });
});
