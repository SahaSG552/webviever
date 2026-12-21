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
  // sanity-гейт: count=0 и абсурдный count (§L16: кап поднят с 64 — в корпусе
  // пакеты до 157+ суб-мешей; строгая посадка off===L защищает от мусора)
  const b9 = synthTriData();
  b9[0] = 0;
  assert.equal(parseTriData(b9), null);
  const bBig = synthTriData();
  const dvb = new DataView(bBig.buffer);
  dvb.setUint32(0, 0x7fffffff, true);
  assert.equal(parseTriData(bBig), null);
});

test('tridata: count не сходится, но тело — валидный одиночный меш → фолбэк single-scan', () => {
  // count=100 при теле одного меша: строгий разбор не сел, скан нашёл меш —
  // геометрию не теряем (§L16)
  const b100 = synthTriData();
  b100[0] = 100;
  const m = parseTriData(b100);
  assert.ok(m, 'фолбэк на одиночный меш');
  assert.equal(m.nTri, 2);
  assert.equal(m.innerName, 'Серый');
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

// ---- Edges (§L10 unknown-log): чёткие рёбра importmesh ----

import { parseTriEdges, edgeSegments } from '../src/b3d/tridata.js';
import { nativeToViewerModelAsync } from '../src/b3d/native-doc.js';
import { listCorpusB3d, corpusFullScanEnabled, CORPUS_ROOT } from './corpus-files.mjs';
import fs from 'node:fs';
import path from 'node:path';

/** Синтетический Edges: линия + кривая (по формату FUN_012acd50 LibKernel3D). */
function synthEdges() {
  const parts = [];
  const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); parts.push(b); };
  const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); parts.push(b); };
  const pt = (x, y, z) => { f64(x); f64(y); f64(z); };
  u32(2);                       // N = 2 края
  u32(1); u32(2); pt(0, 0, 0); pt(10, 0, 0);            // линия
  u32(3); pt(1, 2, 3); pt(0, 0, 1); u32(3);              // кривая: A, B, 3 точки
  pt(1, 2, 3); pt(4, 5, 6); pt(7, 8, 9);
  const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
  let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

test('edges: синтетический блоб разбирается ровно', () => {
  const blob = synthEdges();
  const e = parseTriEdges(blob);
  assert.ok(e, 'разбор');
  assert.equal(e.edges.length, 2);
  assert.equal(e.edges[0].t, 1);
  assert.equal(e.edges[0].pts.length, 2);
  assert.deepEqual(e.edges[0].pts[1], [10, 0, 0]);
  assert.equal(e.edges[1].t, 3);
  assert.equal(e.edges[1].pts.length, 3);
  assert.deepEqual(e.edges[1].pts[2], [7, 8, 9]);
  const segs = edgeSegments(e.edges);
  assert.equal(segs.length, (1 + 2) * 6);   // линия 1 сегмент + кривая 2 сегмента
  assert.equal(segs[3], 10);
});

test('edges: битые блобы → null', () => {
  assert.equal(parseTriEdges(null), null);
  assert.equal(parseTriEdges(new Uint8Array(3)), null);
  const b = synthEdges();
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 999999, true);            // абсурдный N
  assert.equal(parseTriEdges(b), null);
  const b2 = synthEdges();
  const dv2 = new DataView(b2.buffer);
  dv2.setUint32(4 + 4 + 4 + 48, 3000, true); // n кривой > 2000
  assert.equal(parseTriEdges(b2), null);
});

test('edges: importmesh с Edges переживает round-trip байт-в-байт', () => {
  const blob = synthTriData();
  const edgesBlob = synthEdges();
  const mesh = parseTriData(blob);
  const meshNode = {
    type: 'importmesh', name: 'Комплект, Оцинков.\r20K1501', uid: 7,
    pos: { x: 100, y: 50, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { mat: 'Серый', matArt: '', tris: mesh.tris, norms: mesh.norms, blobRaw: blob, nTri: 2, edgesRaw: edgesBlob, edgesSeg: edgeSegments(parseTriEdges(edgesBlob).edges) },
    gmin: { x: 0, y: 0, z: 0 }, gsize: { x: 10, y: 20, z: 0 },
    visible: 1, children: [],
  };
  const root = { type: 'root', name: 'Тест', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [meshNode], visible: 1 };
  const w = writeNativeB3d({ root, file: 'E:/out/test.b3d', article: { name: 'Тест' } });
  const { model } = nativeToViewerModel(w.bytes);
  let found = null;
  const walk = (n) => { if (n.type === 'importmesh') found = n; for (const c of n.children || []) walk(c); };
  walk(model.root);
  assert.ok(found, 'importmesh прочитан');
  assert.ok(found.body.edgesRaw, 'Edges прочитан');
  assert.equal(found.body.edgesRaw.length, edgesBlob.length);
  for (let i = 0; i < edgesBlob.length; i++) assert.equal(found.body.edgesRaw[i], edgesBlob[i], `байт ${i}`);
  assert.ok(found.body.edgesSeg, 'сегменты для рендера');
  assert.equal(found.body.edgesSeg.length, (1 + 2) * 6);
});

// Полный строгий скан всего дерева корпуса — OPT-IN (env CORPUS_FULL=1,
// tools/corpus-files.mjs): в default unit suite он НЕ читает всё дерево
// (~5 мин на скан и известные parser gaps в src), тест skip'ится с причиной;
// synthetic-тесты Edges выше работают всегда. При opt-in скан читает ВСЕ
// .b3d из индекса корпуса и НЕ скрывает parser gaps: каждое нарушение
// (блоб не сел ровно, нет габарита меша, точки краёв вне bbox ±2 мм, файл
// не читается) собирается в отчёт; при наличии проблем тест падает с полным
// списком файлов — проблемы src видны открыто, не тихим skip'ом.
// Чтение — через nativeToViewerModelAsync: DecompressionStream + WebCrypto
// SHA-512 хвоста (pure-JS sha512 в readNativeB3d делает скан слишком
// медленным); хвост при этом всё равно сверяется.
test('edges: корпус — блобы разбираются ровно, точки в габарите меша', async (t) => {
  if (!corpusFullScanEnabled()) return t.skip('полный скан корпуса — opt-in: CORPUS_FULL=1 node --test tools/tridata.test.mjs');
  const files = listCorpusB3d();
  if (!files.length) return t.skip('корпус .b3d не найден в дереве ' + CORPUS_ROOT);
  const problems = [];
  let blobs = 0, ptIn = 0, ptAll = 0;
  for (const f of files) {
    let model;
    try {
      ({ model } = await nativeToViewerModelAsync(new Uint8Array(fs.readFileSync(f))));
    } catch (e) { problems.push(`${f}: файл не прочитан — ${e.message}`); continue; }
    (function walkNode2(n) {
      if (!n) return;
      if (n.type === 'importmesh' && n.body) {
        const eb = n.body.edgesRaw;
        const tb = n.body.blobRaw;
        if (eb && eb.length > 4) {
          const e = parseTriEdges(eb);
          if (!e) {
            const N = new DataView(eb.buffer, eb.byteOffset, 4).getUint32(0, true);
            problems.push(`${f}: Edges-блоб не сел ровно (N=${N})`);
          } else {
            blobs++;
            let bb = null;
            if (tb && tb.length > 155) {
              const m = parseTriData(tb);
              if (m) {
                bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
                for (let j = 0; j < m.tris.length; j += 3) for (let ax = 0; ax < 3; ax++) {
                  const v = m.tris[j + ax];
                  if (v < bb[ax]) bb[ax] = v;
                  if (v > bb[3 + ax]) bb[3 + ax] = v;
                }
              }
            }
            if (!bb) problems.push(`${f}: Edges-блоб без габарита меша (TriData не разобран)`);
            else {
              let out = 0;
              for (const ed of e.edges) for (const p of ed.pts) {
                ptAll++;
                let hit = 0;
                for (let ax = 0; ax < 3; ax++) if (p[ax] >= bb[ax] - 2 && p[ax] <= bb[3 + ax] + 2) hit++;
                if (hit === 3) ptIn++; else out++;
              }
              if (out) problems.push(`${f}: ${out} точек краёв вне габарита меша (±2 мм)`);
            }
          }
        }
      }
      for (const c of n.children || []) walkNode2(c);
    })(model.root);
  }
  if (problems.length) {
    console.log(`edges full scan: ${problems.length} проблем(ы) в корпусе (открытые проблемы src):\n  ` + problems.join('\n  '));
    assert.fail(`edges: ${problems.length} проблем(ы) парсера/геометрии в корпусе — см. список выше`);
  }
  if (blobs === 0) return t.skip(`в найденных файлах корпуса Edges-блобов нет (${files.length} файлов)`);
  console.log(`edges full scan: ${files.length} файлов, ${blobs} Edges-блобов, точек в bbox ${ptIn}/${ptAll}`);
});

// --- §L16 unknown-log: гейт count > 64 резал реальные пакеты (157 суб-мешей),
//     гейт nTri < 1 резал пустые суб-меши «Noname» (фиксаторы Quadro) ---

/** Синтетический блоб из N суб-мешей (последний может быть пустым). */
function synthMulti(nMesh, { lastEmpty = false } = {}) {
  const parts = [];
  const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); parts.push(b); };
  const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); parts.push(b); };
  const f64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); parts.push(b); };
  const wname = (name) => {
    u32(name.length);
    const nb = new Uint8Array(name.length * 2);
    for (let i = 0; i < name.length; i++) new DataView(nb.buffer).setUint16(i * 2, name.charCodeAt(i), true);
    parts.push(nb);
  };
  const rec = (p) => {
    for (let v = 0; v < 3; v++) { f32(p[v][0]); f32(p[v][1]); f32(p[v][2]); }
    for (let v = 0; v < 4; v++) { f32(0); f32(0); f32(1); }
    for (let i = 0; i < 6; i++) f32(0);
    u32(4);
  };
  u32(nMesh);
  for (let m = 0; m < nMesh; m++) {
    wname(m === nMesh - 1 && lastEmpty ? 'Noname\r' : 'Серый');
    for (const v of [0.001, 0, 0, 0, 0, -0.001, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) f64(v);
    parts.push(new Uint8Array([0]));                       // u8 bool
    const nTri = (m === nMesh - 1 && lastEmpty) ? 0 : 2;
    u32(nTri);
    for (let t = 0; t < nTri; t++) {
      rec([[0, 0, 0], [10, 0, 0], [0, 20, 0]]);
    }
  }
  const len = parts.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(len);
  let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

test('tridata: пакет из 157 суб-мешей (бывший гейт count>64) разбирается', () => {
  const m = parseTriData(synthMulti(157));
  assert.ok(m, 'разбор');
  assert.equal(m.ver, 157);
  assert.equal(m.parts.length, 157);
  assert.equal(m.nTri, 314);
});

test('tridata: пустой суб-меш nTri=0 («Noname», фиксаторы Quadro) — не отказ', () => {
  const m = parseTriData(synthMulti(2, { lastEmpty: true }));
  assert.ok(m, 'разбор');
  assert.equal(m.ver, 2);
  assert.equal(m.parts.length, 2);
  assert.equal(m.parts[1].name, 'Noname\r');
  assert.equal(m.parts[1].nTri, 0);
  assert.equal(m.nTri, 2);
  assert.equal(m.tris.length, 18);
});

test('tridata: мусорный count всё ещё отбрасывается', () => {
  const b = synthMulti(2);
  b[0] = 0xff; b[1] = 0xff; b[2] = 0xff; b[3] = 0x7f;   // count = 0x7fffffff
  assert.equal(parseTriData(b), null);
});
