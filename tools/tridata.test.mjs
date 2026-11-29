import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTriData, parseTriDataTail, triExtent } from '../src/b3d/tridata.js';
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
  // sanity-гейт по ver (реальные файлы: ver=1, 4, 22 — гейт только на абсурд)
  const b9 = synthTriData();
  b9[0] = 0;
  assert.equal(parseTriData(b9), null);
  const b100 = synthTriData();
  b100[0] = 100;
  assert.equal(parseTriData(b100), null);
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

test('tridata: чужое тело (ver=4) — parseTriDataTail достаёт хвостовую секцию', () => {
  const mk = () => {
    const parts = [];
    const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); parts.push(b); };
    const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); parts.push(b); };
    const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); parts.push(b); };
    const name = 'МДФ 6мм';
    u32(4); u32(name.length);
    const nameBytes = new Uint8Array(name.length * 2);
    for (let i = 0; i < name.length; i++) new DataView(nameBytes.buffer).setUint16(i * 2, name.charCodeAt(i), true);
    parts.push(nameBytes);
    for (const v of [0.001, 0, 0, 0, 0, -0.001, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) f64(v);
    // непонятое тело (как у ver=4/22 MEBCOM1222 — не count+записи)
    for (let i = 0; i < 37; i++) u32(0x23000000 + i);
    // хвост: [u32 1][запись 112]
    u32(1);
    for (const v of [0, 0, 0, 10, 0, 0, 0, 10, 0]) f32(v);          // 9 позиций
    for (let i = 0; i < 12; i++) f32(i === 8 ? 1 : 0);              // нормали (последняя (0,0,1)?)
    for (let i = 0; i < 6; i++) f32(0);                             // uv
    u32(0);                                                         // флаги
    const n = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
    let o = 0; for (const b of parts) { n.set(b, o); o += b.length; }
    return n;
  };
  const blob = mk();
  assert.equal(parseTriData(blob), null);          // полный парс обязан отказать
  const t = parseTriDataTail(blob);
  assert.ok(t, 'хвост не найден');
  assert.equal(t.ver, 4);
  assert.equal(t.nTri, 1);
  assert.equal(t.partial, true);
  assert.equal(t.tris[3], 10);
  assert.equal(t.innerName, 'МДФ 6мм');
});
