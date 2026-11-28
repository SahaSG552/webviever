// tools/native-doc.test.mjs — сверка JS-порта нативного документа с эталоном.
//
// Эталон: реконструкция writer.py/bz85.py (InsightBazis) на Python —
// C:\Users\User\AppData\Local\Temp\ib-writer\{bz85w,native_doc,gen_native1}.py,
// файл проверен живым Базисом 2026.9.11 (diag-native1.b3d: панель+кромка+
// паз Type0+карман Type2+присадка со сверлениями — «всё на месте»).
// Здесь: та же модель собирается нативным writer'ом вьюера и несжатые потоки
// header/document сравниваются ПОБАЙТНО с эталонными (tools/native-ref/*.bin).
// Плюс: round-trip write→read и отказ на чужом контейнере.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { buildNativeDocument, encodeStream, writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';
import { saveB3dBytes, verifyB3dRoundTrip } from '../src/b3d/save.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const refDir = path.join(here, 'native-ref');

import { testModel } from './native-fixture.mjs';

test('native: потоки header/document совпадают с эталоном python-реконструкции', () => {
  const { header, document } = buildNativeDocument(testModel(), { name: 'ТЕСТ-NATIVE' });
  const h = encodeStream(header);
  const d = encodeStream(document);
  const refH = new Uint8Array(readFileSync(path.join(refDir, 'header.bin')));
  const refD = new Uint8Array(readFileSync(path.join(refDir, 'document.bin')));
  if (h.length !== refH.length || d.length !== refD.length) {
    assert.fail(`размеры потоков: header ${h.length} vs ${refH.length}, document ${d.length} vs ${refD.length}`);
  }
  const diff = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i; return -1; };
  const dh = diff(h, refH);
  const dd = diff(d, refD);
  assert.equal(dh, -1, 'header-поток расходится с эталоном с байта ' + dh);
  assert.equal(dd, -1, 'document-поток расходится с эталоном с байта ' + dd);
});

test('native: write→read round-trip (панели/пазы/кромки/крепёж/отверстия)', () => {
  const model = testModel();
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ-NATIVE' });
  const { model: back } = nativeToViewerModel(bytes);
  const root = back.root;
  // writer добавляет синтетическую габаритную рамку (Obj/1001) — теперь она
  // и читается обратно узлом limits
  const lims = root.children.filter((c) => c.type === 'limits');
  assert.equal(lims.length, 1);
  const blk = root.children.find((c) => c.type === 'block');
  assert.equal(blk.type, 'block');
  assert.equal(blk.name, 'ТЕСТ-NATIVE корпус');
  const panels = blk.children.filter((c) => c.type === 'panel');
  const fasts = blk.children.filter((c) => c.type === 'fastener');
  assert.equal(panels.length, 1);
  assert.equal(fasts.length, 1);
  const p = panels[0];
  assert.equal(p.panel.thickness, 16);
  assert.equal(p.panel.mat, 'ЛДСП 16');
  assert.equal(p.panel.matArt, 'Арт.Тест16');
  assert.equal(p.panel.contour.elems.length, 4);
  assert.equal(p.panel.butts.length, 1);
  assert.equal(p.panel.butts[0].mat, 'Кромка ПВХ 2 мм');
  assert.equal(p.panel.butts[0].elem, 0);
  assert.equal(p.panel.cuts.length, 2);
  const groove = p.panel.cuts[0];
  assert.equal(groove.type, '0');
  assert.equal(groove.traj.elems.length, 1);
  assert.equal(groove.traj.elems[0].p1.x, 100);
  assert.equal(groove.traj.elems[0].p2.x, 500);
  const pocket = p.panel.cuts[1];
  assert.equal(pocket.type, '2');
  assert.equal(pocket.prof.elems[0].t, 'circle');
  assert.equal(pocket.prof.elems[0].r, 10);
  // отверстия разложены по панели
  assert.equal(p.panel.holes.length, 2);
  assert.equal(p.panel.holes[0].fast, fasts[0].uid);
  assert.equal(Math.round(p.panel.holes[0].z * 1000), 16000 - 0); // вход на верхней грани
  // fast.drill крепежа — в его СК
  const f = fasts[0];
  assert.equal(f.fast.drill.length, 2);
  assert.equal(f.fast.drill[0].axis, 2);
  assert.equal(f.fast.drill[0].sign, -1);
  assert.equal(f.fast.drill[1].mode, 1);
});

test('native: чужой контейнер отбраковывается честной ошибкой', () => {
  assert.throws(() => nativeToViewerModel(new Uint8Array([1, 2, 3, 4])), /BZ85/);
});

test('native: saveB3dBytes(dirty) → нативный контейнер, verifyB3dRoundTrip = ok', () => {
  const model = testModel();
  const res = saveB3dBytes(model, { name: 'ТЕСТ-NATIVE.b3d', dirty: true, template: null });
  assert.equal(res.reused, false);
  // чтение через общий readB3dSync — нативная ветка включается по магии
  const { verifyB3dRoundTrip: verify } = { verifyB3dRoundTrip };
  const check = verify(model, res.bytes);
  assert.equal(check.ok, true, 'verify: ' + (check.errors || []).join('; '));
  assert.equal(check.panels, 1);
  assert.equal(check.fasteners, 1);
  // и readB3dSync открывает сохранённое (детект нативного контейнера)
  return import('../src/b3d/readb3d.js').then(({ readB3dSync }) => {
    const { model: back, stats } = readB3dSync(res.bytes);
    assert.equal(stats.panels, 1);
    assert.equal(stats.fasteners, 1);
    assert.equal(stats.holes, 2);
    assert.equal(stats.cuts, 2);
    const blk = back.root.children.find((c) => c.type === 'block');
    assert.equal(blk.type, 'block');
  });
});

test('native: профили (2004) и тела по траектории (2001) — round-trip', () => {
  const extr = {
    type: 'extrusion', name: 'штанга 25', uid: 5001,
    pos: { x: 10, y: 20, z: 30 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: {
      contour: { ccw: true, elems: [{ t: 'circle', c: { x: 0, y: 0 }, r: 12.5 }] },
      thick: 800, mat: 'Штанга хром', matArt: 'FRM7051',
    },
    children: [],
  };
  const tb = {
    type: 'trajbody', name: 'ручка', uid: 5002,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: {
      prof: { ccw: true, elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 8, y: 0 } },
        { t: 'line', p1: { x: 8, y: 0 }, p2: { x: 8, y: 20 } },
        { t: 'line', p1: { x: 8, y: 20 }, p2: { x: 0, y: 20 } },
        { t: 'line', p1: { x: 0, y: 20 }, p2: { x: 0, y: 0 } },
      ] },
      traj: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0, z: 0 }, p2: { x: 128, y: 0, z: 0 } }] },
      mat: 'Металл', matArt: 'М-1',
    },
    children: [],
  };
  const model = { root: { type: 'root', name: 'ТЕСТ-ТЕЛА', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [extr, tb] }, article: 'ТЕСТ-ТЕЛА' };
  const { bytes, warnings } = writeNativeB3d(model, { name: 'ТЕСТ-ТЕЛА' });
  const noDrop = warnings.filter((w) => /экструзия|trajbody|профил/i.test(w));
  assert.equal(noDrop.length, 0, 'лишние предупреждения: ' + noDrop.join('; '));
  const { model: back } = nativeToViewerModel(bytes);
  const bodies = back.root.children.filter((c) => c.type === 'extrusion' || c.type === 'trajbody');
  assert.equal(bodies.length, 2);
  const e = bodies.find((n) => n.type === 'extrusion');
  assert.equal(e.name, 'штанга 25');
  assert.equal(e.body.thick, 800);
  assert.equal(e.body.mat, 'Штанга хром');
  assert.equal(e.body.matArt, 'FRM7051');
  assert.equal(e.body.contour.elems[0].t, 'circle');
  assert.equal(e.body.contour.elems[0].r, 12.5);
  const t = bodies.find((n) => n.type === 'trajbody');
  assert.equal(t.name, 'ручка');
  assert.equal(t.body.prof.elems.length, 4);
  assert.equal(t.body.traj.elems[0].t, 'line');
  assert.equal(t.body.traj.elems[0].p2.x, 128);
  assert.equal(t.body.mat, 'Металл');
});

test('native: importmesh (10000) + paramasm (10001) + csg (1004) — round-trip', () => {
  // валидный синтетический TriData (252 байта): ver=1, имя 0, матрица нули,
  // nTri=1, запись 112 байт — reader парсит, writer пишет сырым
  const blob = new Uint8Array(4 + 4 + 128 + 4 + 112);
  const bdv = new DataView(blob.buffer);
  bdv.setUint32(0, 1, true);              // ver
  bdv.setUint32(4, 0, true);              // имя: 0 символов
  bdv.setUint32(136, 1, true);            // nTri (точное попадание 136+4+112=252)
  bdv.setFloat32(140, 1.5, true);         // первая позиция, X
  const mesh = {
    type: 'importmesh', name: 'Комплект, Оцинков.\r20K1501', uid: 6001,
    pos: { x: 5, y: 6, z: 7 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { mat: 'Серый', matArt: '', tris: new Float32Array(18), norms: new Float32Array(18), blobRaw: blob, nTri: 2 },
    gmin: { x: 0, y: 0, z: 0 }, gsize: { x: 10, y: 20, z: 0 },
    visible: 1, children: [],
  };
  const asm = {
    type: 'paramasm', name: 'HK-XS TIP-ON', uid: 6002,
    pos: { x: 1, y: 2, z: 3 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    animRaw: null, visible: 1, children: [mesh],
  };
  const csgSub = {
    type: 'csg', name: 'Вычитание тел1', uid: 6003,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    csgType: 0, paramsRaw: null, visible: 1,
    children: [{
      type: 'extrusion', name: 'Профиль3', uid: 6004,
      pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
      body: { contour: { ccw: true, elems: [{ t: 'circle', c: { x: 0, y: 0 }, r: 5 }] }, thick: 100, mat: 'М' },
      visible: 1, children: [],
    }],
  };
  const csg = {
    type: 'csg', name: 'Объединение тел1', uid: 6005,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    csgType: 1, paramsRaw: null, visible: 1, children: [csgSub],
  };
  const model = { root: { type: 'root', name: 'ТЕСТ-CSG', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [asm, csg] }, article: 'ТЕСТ-CSG' };
  const { bytes, warnings } = writeNativeB3d(model, { name: 'ТЕСТ-CSG' });
  const dropped = warnings.filter((w) => /нативным .b3d не записываются/.test(w));
  assert.equal(dropped.length, 0, 'узлы потеряны: ' + dropped.join('; '));
  const { model: back } = nativeToViewerModel(bytes);
  const found = [];
  const walk = (n) => { if (['importmesh', 'paramasm', 'csg', 'extrusion'].includes(n.type)) found.push(n); for (const c of n.children || []) walk(c); };
  walk(back.root);
  const byType = (t) => found.filter((n) => n.type === t);
  assert.equal(byType('paramasm').length, 1);
  assert.equal(byType('importmesh').length, 1);
  assert.equal(byType('csg').length, 2);
  assert.equal(byType('extrusion').length, 1);
  const im = byType('importmesh')[0];
  assert.equal(im.body.blobRaw.length, blob.length);
  for (let i = 0; i < blob.length; i++) assert.equal(im.body.blobRaw[i], blob[i]);
  const union = byType('csg').find((n) => n.name === 'Объединение тел1');
  const sub = byType('csg').find((n) => n.name === 'Вычитание тел1');
  assert.equal(union.csgType, 1);
  assert.equal(sub.csgType, 0);
  assert.equal(union.children.length, 1);
  assert.equal(union.children[0].type, 'csg');
});
