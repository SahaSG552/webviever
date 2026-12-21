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

test('native: параметры изделия (Article Name/Code/ShortSign/OrderName/FileType) — round-trip', () => {
  const model = testModel();
  model.article = {
    name: 'Шкаф навесной ШВГ', code: 'ШВГ-600-1200', shortSign: 'ШВГ',
    order: 'Кухня Иванова', fileType: '1',
  };
  const res = saveB3dBytes(model, { name: 'Шкаф ШВГ.b3d', dirty: true, template: null });
  const { model: back } = nativeToViewerModel(res.bytes);
  assert.equal(back.article.name, 'Шкаф навесной ШВГ', 'наименование — из article, не из имени файла');
  assert.equal(back.article.code, 'ШВГ-600-1200', 'артикул (Code)');
  assert.equal(back.article.shortSign, 'ШВГ', 'ShortSign');
  assert.equal(back.article.order, 'Кухня Иванова', 'заказ (OrderName)');
  assert.equal(back.article.fileType, '1');
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, 'verify: ' + (check.errors || []).join('; '));

  // заказ = имени ПИШЕТСЯ полем OrderName (Фасады_мастер ставит Заказ =
  // Наименование; без поля Базис показывает пустой заказ)
  const m2 = testModel();
  m2.article = { name: 'Полка', order: 'Полка', fileType: '1' };
  const doc2 = buildNativeDocument(m2, { name: 'Полка.b3d' });
  const artKid = doc2.header.kids.find((k) => k.key === 'Article');
  assert.equal(artKid.kids.find((k) => k.key === 'OrderName')?.v, 'Полка', 'OrderName записан даже при order===name');
  const r2 = saveB3dBytes(m2, { name: 'Полка.b3d', dirty: true, template: null });
  const { model: b2 } = nativeToViewerModel(r2.bytes);
  assert.equal(b2.article.name, 'Полка');
  assert.equal(b2.article.order, 'Полка');

  // заказ задан алиасом orderNumber (скрипты пишут OrderNumber/Order) — пишется в OrderName
  const m4 = testModel();
  m4.article = { name: 'Стол', orderNumber: 'Заказ-5', fileType: '1' };
  const r4 = saveB3dBytes(m4, { name: 'Стол.b3d', dirty: true, template: null });
  const { model: b4 } = nativeToViewerModel(r4.bytes);
  assert.equal(b4.article.order, 'Заказ-5', 'алиас orderNumber разрешён в OrderName');
  assert.equal(verifyB3dRoundTrip(m4, r4.bytes).ok, true, 'verify с алиасом заказа');

  // без article — имя файла без расширения (раньше в Name попадало «model.b3d»)
  const m3 = testModel();
  delete m3.article;
  const r3 = saveB3dBytes(m3, { name: 'model.b3d', dirty: true, template: null });
  const { model: b3 } = nativeToViewerModel(r3.bytes);
  assert.equal(b3.article.name, 'model', 'расширение .b3d срезано');
});

test('native: мета вьюера (suppressed/эскиз/elastic/scheme/visible/matColor) — round-trip по новым ID', () => {
  const model = testModel();
  // структура fixture: root → block → panel + fastener
  const blk = model.root.children.find((c) => c.type === 'block');
  const panel = blk.children.find((c) => c.type === 'panel');
  panel.features = { suppressed: ['3', '7'] };
  panel.panel.matColor = '#cc8844';
  blk.elastic = { planes: [{ axis: 2, pos: 300, recurse: 1, weight: 1 }] };
  blk.scheme = { kind: 'linear', axis: 0, offsetStart: 37, offsetEnd: 37, step: 32, stepMode: 'grid32', count: 4 };
  blk.visible = 0;
  const res = saveB3dBytes(model, { name: 'М.b3d', dirty: true, template: null });
  assert.equal(res.reused, false);
  const { model: back } = nativeToViewerModel(res.bytes);
  const rblk = back.root.children.find((c) => c.type === 'block');
  const rpanel = rblk.children.find((c) => c.type === 'panel');
  // мета легла на НОВЫЕ ID writer'а и восстановилась по ним же
  assert.deepStrictEqual(rpanel.features.suppressed, ['3', '7'], 'suppressed');
  assert.equal(rpanel.panel.matColor, '#cc8844', 'matColor');
  assert.deepStrictEqual(rblk.elastic.planes, [{ axis: 2, pos: 300, recurse: 1, weight: 1 }], 'elastic');
  assert.equal(rblk.scheme.stepMode, 'grid32');
  assert.equal(rblk.scheme.step, 32);
  assert.equal(rblk.scheme.offsetStart, 37);
  assert.equal(rblk.scheme.count, 4);
  assert.equal(rblk.visible, 0, 'visible');
  // без меты группа ViewerMeta в документ не пишется (эталон байт-в-байт)
  const clean = buildNativeDocument(testModel(), { name: 'Ч' });
  const keys = [];
  {
    const stream = encodeStream(clean.document);
    const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
    let off = 0;
    const n = dv.getUint32(off, true); off += 4;
    for (let k = 0; k < n; k++) { const L = dv.getUint32(off, true); off += 4; keys.push(String.fromCharCode(...stream.slice(off, off + L))); off += L; }
  }
  assert.equal(keys.includes('ViewerMeta'), false, 'ViewerMeta не должен быть в словаре файла без меты');
  // verifyB3dRoundTrip зелёный с метой
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, 'verify: ' + (check.errors || []).join('; '));
});

test('native: tex (TexDir) — round-trip 1/2, отсутствие = None(0), Базис None не пишет', () => {  for (const tex of [1, 2, 0, undefined]) {
    const model = testModel();
    if (tex === undefined) delete model.root.children[0].children[0].panel.tex;
    else model.root.children[0].children[0].panel.tex = tex;
    const { document } = buildNativeDocument(model, { name: 'Т' });
    const stream = encodeStream(document);
    // словарь потока содержит TexDir только при ненулевой ориентации
    const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
    let off = 0;
    const n = dv.getUint32(off, true); off += 4;
    const keys = [];
    for (let k = 0; k < n; k++) { const L = dv.getUint32(off, true); off += 4; keys.push(String.fromCharCode(...stream.slice(off, off + L))); off += L; }
    const inDict = keys.includes('TexDir');
    if (tex === 1 || tex === 2) assert.equal(inDict, true, `tex=${tex}: TexDir должен быть в словаре`);
    else assert.equal(inDict, false, `tex=${tex}: None не пишется (как у Базиса)`);
    const { model: back } = nativeToViewerModel(writeNativeB3d(model, { name: 'Т' }).bytes);
    const p = back.root.children.find((c) => c.type === 'block').children.find((c) => c.type === 'panel');
    assert.equal(p.panel.tex, tex === undefined ? 0 : tex, `tex=${tex} round-trip`);
  }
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
      thick: 800, mat: 'Штанга хром', matArt: 'FRM7051', matWidth: 25,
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
  assert.equal(e.body.matWidth, 25, 'MtWidth (ширина материала) должен пережить round-trip');
  assert.equal(e.body.contour.elems[0].t, 'circle');
  assert.equal(e.body.contour.elems[0].r, 12.5);
  const t = bodies.find((n) => n.type === 'trajbody');
  assert.equal(t.name, 'ручка');
  assert.equal(t.body.prof.elems.length, 4);
  assert.equal(t.body.traj.elems[0].t, 'line');
  assert.equal(t.body.traj.elems[0].p2.x, 128);
  assert.equal(t.body.mat, 'Металл');
  assert.equal(t.body.matWidth, undefined, 'у trajbody поля MtWidth нет — свойство не должно появиться');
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
  // габарит узла — ПАРОЙ gmin+gmax из bbox вершин TriData (запись Obj/10000
  // полей Min/Max не несёт): localBox в src/scripts/api/model.js использует
  // их только при `node.gmin && node.gmax`, иначе откат к «0;0;0..0;0;16».
  // Блоб теста: одна вершина (1.5;0;0), остальные (0;0;0).
  assert.deepEqual(im.gmin, { x: 0, y: 0, z: 0 });
  assert.deepEqual(im.gsize, { x: 1.5, y: 0, z: 0 });
  assert.deepEqual(im.gmax, { x: 1.5, y: 0, z: 0 });
  const union = byType('csg').find((n) => n.name === 'Объединение тел1');
  const sub = byType('csg').find((n) => n.name === 'Вычитание тел1');
  assert.equal(union.csgType, 1);
  assert.equal(sub.csgType, 0);
  assert.equal(union.children.length, 1);
  assert.equal(union.children[0].type, 'csg');
});

test('native: Anim (анимация дверей) у Obj 1005/4001/10001 — round-trip с сохранением наличия Limit/Shift', () => {
  // сырая группа Anim, как её отдаёт decodeStream (теги: 0 — группа, 3 — u8, 5 — f64)
  const axis = (key, x, y, z) => ({ key, tag: 0, v: null, kids: [
    { key: 'x', tag: 5, v: x, kids: [] },
    { key: 'y', tag: 5, v: y, kids: [] },
    { key: 'z', tag: 5, v: z, kids: [] },
  ] });
  // с Limit+Shift (door/shift из поля записи)
  const animFull = { key: 'Anim', tag: 0, v: null, kids: [
    { key: 'AnimType', tag: 3, v: 2, kids: [] },
    axis('AxisStart', 590, 90, -250),
    axis('AxisEnd', 590, 90, 0),
    { key: 'Limit', tag: 5, v: 90, kids: [] },
    { key: 'Shift', tag: 5, v: 24, kids: [] },
  ] };
  // без Limit/Shift — умолчания API Базиса door=75/shift=18 должны остаться умолчаниями
  const animBare = { key: 'Anim', tag: 0, v: null, kids: [
    { key: 'AnimType', tag: 3, v: 1, kids: [] },
    axis('AxisStart', 0, 0, 0),
    axis('AxisEnd', 0, 995, 0),
  ] };
  const blk = {
    type: 'block', name: 'Фасад с TIP-ON', uid: 6101,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    animRaw: animFull,
    anim: { type: 2, axisStart: { x: 590, y: 90, z: -250 }, axisEnd: { x: 590, y: 90, z: 0 }, limit: 90, shift: 24 },
    visible: 1, children: [],
  };
  const asm = {
    type: 'asm', name: 'Сборка без полей', uid: 6102,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    animRaw: animBare,
    anim: { type: 1, axisStart: { x: 0, y: 0, z: 0 }, axisEnd: { x: 0, y: 995, z: 0 }, limit: undefined, shift: undefined },
    visible: 1, children: [],
  };
  const paramasm = {
    type: 'paramasm', name: 'Направляющая', uid: 6103,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    animRaw: animBare,
    anim: { type: 1, axisStart: { x: 0, y: 0, z: 0 }, axisEnd: { x: 0, y: 995, z: 0 }, limit: undefined, shift: undefined },
    visible: 1, children: [],
  };
  const model = { root: { type: 'root', name: 'ТЕСТ-ANIM', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [blk, asm, paramasm] }, article: 'ТЕСТ-ANIM' };
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ-ANIM' });
  const { model: back } = nativeToViewerModel(bytes);
  const byName = {};
  const walk = (n) => { if (n.name) byName[n.name] = n; for (const c of n.children || []) walk(c); };
  walk(back.root);
  const full = byName['Фасад с TIP-ON'];
  assert.ok(full && full.anim, 'блок: группа Anim не прочиталась');
  assert.equal(full.anim.type, 2);
  assert.deepEqual(full.anim.axisStart, { x: 590, y: 90, z: -250 });
  assert.deepEqual(full.anim.axisEnd, { x: 590, y: 90, z: 0 });
  assert.equal(full.anim.limit, 90);
  assert.equal(full.anim.shift, 24);
  assert.ok(full.animRaw, 'блок: сырое поддерево Anim потеряно');
  for (const nm of ['Сборка без полей', 'Направляющая']) {
    const n = byName[nm];
    assert.ok(n && n.anim, nm + ': группа Anim не прочиталась');
    assert.equal(n.anim.type, 1);
    assert.deepEqual(n.anim.axisEnd, { x: 0, y: 995, z: 0 });
    // наличие полейLimit/Shift сохраняется: их НЕТ ⇒ undefined (умолчание 75/18)
    assert.equal(n.anim.limit, undefined, nm + ': Limit появился там, где его не было');
    assert.equal(n.anim.shift, undefined, nm + ': Shift появился там, где его не было');
    assert.ok(n.animRaw, nm + ': сырое поддерево Anim потеряно');
    assert.equal(n.animRaw.kids.length, 3, nm + ': в сырой группе появились лишние поля');
  }
});

test('native: чертёжные и служебные тела (9000/8100/6000/8001/999/1002/2002/3000/8002/4006) — round-trip', () => {
  const size3d = {
    type: 'size3d', name: 'Размер', uid: 7001,
    pos: { x: 18.5, y: 2898.5, z: 20 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    color: 16711680,
    body: { size: 1482, len: 92.06, val: 1482, textOffset: 0, signOffset: 1 },
    draft: 'size3d', children: [],
  };
  const line3d = {
    type: 'line3d', name: 'Отрезок1', uid: 7002,
    pos: { x: 0, y: 144.5, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    color: 48751,
    body: { line: { p1: { x: 0, y: 244.5, z: 0 }, p2: { x: 451, y: 50, z: 0 } } },
    draft: 'line3d', children: [],
  };
  const contour3d = {
    type: 'contour3d', name: 'Текст', uid: 7003,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] } },
    draft: 'contour3d', children: [],
  };
  const auxline = {
    type: 'auxline', name: 'Параллельная линия', uid: 7004,
    pos: { x: 1100, y: 1201, z: 0 }, quat: { x: -0.7071, y: 0, z: 0, w: 0.7071 },
    color: 65280, children: [],
  };
  const gnut = {
    type: 'extrusion', name: 'Гнутая', uid: 7005, typeCode: 999,
    pos: { x: 34, y: -20.3, z: 544 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: {
      contour: { ccw: true, elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
        { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 17 } },
        { t: 'line', p1: { x: 600, y: 17 }, p2: { x: 0, y: 17 } },
        { t: 'line', p1: { x: 0, y: 17 }, p2: { x: 0, y: 0 } },
      ] },
      thick: 17, mat: 'Хром', matThick: 5, clipPlanes: true,
    },
    children: [],
  };
  const rotbody = {
    type: 'rotbody', name: 'Вращение', uid: 7006, typeCode: 2002,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 5, y: 10 } }] }, mat: 'Пластмасса черная', mtWidth: 1 },
    children: [],
  };
  const hole = {
    type: 'hole', name: 'Отверстие', uid: 7007,
    pos: { x: 10, y: -19, z: 0 }, quat: { x: 0, y: 1, z: 0, w: 0 },
    body: { x: 0, y: 0, z: 0, dir: [0, 0, 1], r: 5, depth: 4, mat: 'Noname' },
    draft: 'hole', children: [],
  };
  const holedes = {
    type: 'holedes', name: 'Обозначение отверстия', uid: 7008,
    pos: { x: 802.6, y: -5.5, z: -7.4 }, quat: { x: 0, y: 0.7071, z: 0, w: 0.7071 },
    color: 8388608,
    body: { r: 2 }, draft: 'holedes', children: [],
  };
  const groove4006 = {
    type: 'trajbody', name: 'паз_двп', uid: 7009, typeCode: 4006,
    pos: { x: 281.98, y: 21.51, z: 19 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: {
      prof: { ccw: true, elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 3.5, y: 0 } },
        { t: 'line', p1: { x: 3.5, y: 0 }, p2: { x: 3.5, y: 10.5 } },
        { t: 'line', p1: { x: 3.5, y: 10.5 }, p2: { x: 0, y: 10.5 } },
        { t: 'line', p1: { x: 0, y: 10.5 }, p2: { x: 0, y: 0 } },
      ] },
      traj: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0, z: 0 }, p2: { x: 114, y: 0, z: 0 } }] },
      mat: 'Вырез',
    },
    children: [],
  };
  const layer = {
    type: 'layer', name: 'Низ левый', uid: 7010,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [{ ...size3d, name: 'Размер слоя', uid: 7011 }],
  };
  const model = { root: { type: 'root', name: 'ТЕСТ-ЧЕРТ', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [size3d, line3d, contour3d, auxline, gnut, rotbody, hole, holedes, groove4006, layer] }, article: 'ТЕСТ-ЧЕРТ' };
  const { bytes, warnings } = writeNativeB3d(model, { name: 'ТЕСТ-ЧЕРТ' });
  const dropped = warnings.filter((w) => /нативным .b3d не записываются/.test(w));
  assert.equal(dropped.length, 0, 'узлы потеряны: ' + dropped.join('; '));
  const { model: back } = nativeToViewerModel(bytes);
  const found = [];
  const walk = (n) => { found.push(n); for (const c of n.children || []) walk(c); };
  walk(back.root);
  const byType = (t) => found.filter((n) => n.type === t);
  assert.equal(byType('size3d').length, 2, 'size3d (верхний + внутри слоя)');
  const s = byType('size3d').find((n) => n.name === 'Размер');
  assert.equal(s.body.size, 1482);
  assert.equal(s.body.val, 1482);
  assert.equal(s.body.signOffset, 1);
  const l = byType('line3d')[0];
  assert.equal(l.body.line.p2.x, 451);
  assert.equal(l.body.line.p1.y, 244.5);
  assert.equal(byType('contour3d').length, 1);
  assert.equal(byType('contour3d')[0].body.contour.elems[0].p2.x, 100);
  assert.equal(byType('auxline').length, 1);
  const g = byType('extrusion').find((n) => n.name === 'Гнутая');
  assert.equal(g.body.thick, 17);
  assert.equal(g.body.mat, 'Хром');
  assert.equal(g.body.matThick, 5);
  assert.equal(g.body.clipPlanes, true);
  const r = byType('rotbody')[0];
  assert.equal(r.body.mat, 'Пластмасса черная');
  assert.equal(r.body.mtWidth, 1);
  assert.equal(r.body.contour.elems[0].p2.y, 10);
  const h = byType('hole')[0];
  assert.equal(h.body.r, 5);
  assert.equal(h.body.depth, 4);
  const hd = byType('holedes')[0];
  assert.equal(hd.body.r, 2);
  const gr = byType('trajbody').find((n) => n.name === 'паз_двп');
  assert.equal(gr.body.prof.elems.length, 4);
  assert.equal(gr.body.traj.elems[0].p2.x, 114);
  // слой-контейнер: тип переживает round-trip (1002)
  const ly = byType('layer')[0];
  assert.equal(ly.name, 'Низ левый');
  assert.equal(ly.children.length, 1);
  assert.equal(ly.children[0].type, 'size3d');
  assert.equal(ly.children[0].name, 'Размер слоя');
});

// --- хвост контейнера: 64 байта / 128 байт (мета+хеш) / отсутствует -------
// Измерено по корпусу «В РАБОТУ» (19.12.2026): 48 файлов с хвостом-64,
// 8 с хвостом-128, 3 вообще без хвоста (LCHKH1077, LRAYF924, MEBCOM1035Б2).
// Раньше хвост считался обязательным ⇒ эти файлы падали с «хвост SHA-512 не сошёлся».
import { readNativeB3d } from '../src/b3d/native-doc.js';
import { readB3d } from '../src/b3d/readb3d.js';
import { sha512 } from '../src/b3d/writer.js';

const SALT85 = [0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe];

test('native: хвост 64 — читается и сверяется', () => {
  const { bytes } = writeNativeB3d(testModel(), { name: 'ТЕСТ-ХВОСТ' });
  const { document } = readNativeB3d(bytes);
  assert.ok(document, 'документ прочитан');
});

test('native: файл без хвоста (поток до EOF) — читается, это не ошибка', () => {
  const { bytes } = writeNativeB3d(testModel(), { name: 'ТЕСТ-БЕЗ-ХВОСТА' });
  const noTail = bytes.subarray(0, bytes.length - 64);
  const { document } = readNativeB3d(noTail);
  assert.ok(document, 'документ прочитан без хвоста');
});

test('native: хвост 128 (64 мета + 64 хеш от body+мета) — читается', () => {
  const { bytes } = writeNativeB3d(testModel(), { name: 'ТЕСТ-ХВОСТ-128' });
  const prefix = bytes.subarray(0, bytes.length - 64);
  const meta = new Uint8Array(64).fill(0xab);
  const withMeta = new Uint8Array(prefix.length + meta.length);
  withMeta.set(prefix, 0);
  withMeta.set(meta, prefix.length);
  const salted = new Uint8Array(withMeta.length + SALT85.length);
  salted.set(withMeta, 0);
  salted.set(new Uint8Array(SALT85), withMeta.length);
  const hash = sha512(salted);
  const out = new Uint8Array(withMeta.length + 64);
  out.set(withMeta, 0);
  out.set(hash, withMeta.length);
  const { document } = readNativeB3d(out);
  assert.ok(document, 'документ прочитан с хвостом-128');
});

test('native: испорченный хвост (хеш не сходится) — честная ошибка', () => {
  const { bytes } = writeNativeB3d(testModel(), { name: 'ТЕСТ-ХВОСТ-БИТЫЙ' });
  const bad = new Uint8Array(bytes);
  bad[bad.length - 1] ^= 0xff;
  assert.throws(() => readNativeB3d(bad), /хвост SHA-512/);
});

test('native: асинхронное чтение (WebCrypto) — битый хвост тоже ошибка', async () => {
  const { bytes } = writeNativeB3d(testModel(), { name: 'ТЕСТ-ХВОСТ-БИТЫЙ-ASYNC' });
  const bad = new Uint8Array(bytes);
  bad[bad.length - 1] ^= 0xff;
  // Асинхронный путь (readB3d) проверяет хвост через WebCrypto — ошибка обязана
  // дойти до вызывающего, а не уйти в «файл не нативный».
  await assert.rejects(() => readB3d(bad), /хвост SHA-512/);
  const ok = await readB3d(bytes);
  assert.ok(ok.model && ok.model.root, 'целый файл читается асинхронно');
});
