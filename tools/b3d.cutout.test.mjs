// tools/b3d.cutout.test.mjs — вырез 4006 (node type="groove"):
//   • профиль-призмовый паз внутри толщины (не «фреза снаружи»);
//   • габарит блока с телами по траектории/вырезом (рамка не уезжает);
//   • разбор XML/native, round-trip и «Применить вырез» → panel.cuts[].
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';

globalThis.DOMParser = DOMParser;

const { profileIsCutter, profBBox } = await import('../src/opgeom.js');
const { cutMetrics } = await import('../src/ops/edit.js');
const { voidBands } = await import('../src/b3d/adapter.js');
const { modelWorldBBox } = await import('../src/b3d/elastic-model.js');
const { findCutoutPanel, cutoutToCut } = await import('../src/ops/cutout.js');
const { writeNativeB3d, nativeToViewerModel } = await import('../src/b3d/native-doc.js');
const { readB3dSync } = await import('../src/b3d/readb3d.js');
const { serializeModel } = await import('../src/modelxml.js');
const { parseBazisXml } = await import('../src/parse.js');

const B3D = 'E:/Работа/YandexDisk/Спецификации и фасады_базис/4001-4500/4025_ЛЧХ1076  Cleaf/LCHKH1076-test.b3d';
const XML = 'E:/Работа/YandexDisk/Спецификации и фасады_базис/4001-4500/4025_ЛЧХ1076  Cleaf/LCHKH1076-test.model.xml';
const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const near = (a, b, eps = 0.01, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≈ ${b}`);

function findUid(root, uid) {
  let out = null;
  const walk = (n) => {
    if (!n || out) return;
    if (String(n.uid) === String(uid)) { out = n; return; }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

function rect(x0, y0, x1, y1, ccw = true) {
  return {
    ccw,
    elems: [
      { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
      { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
      { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
      { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } },
    ],
  };
}

test('паз 211 «Ручка С1»: профиль −2..14.7 при толщине 18 — призмовый паз, не фреза', () => {
  const bb = { x0: -5, x1: 5, y0: -2, y1: 14.7 };
  assert.equal(profileIsCutter(bb, 18), false);
  assert.equal(profileIsCutter({ x0: -5, x1: 5, y0: 18, y1: 28 }, 18), true, 'фреза вне толщины');
  const cut = {
    name: 'Ручка С1', sign: 'РУЧКА С1', type: '0', front: 0, w: 10, d: 16.7,
    traj: { ccw: true, elems: [{ t: 'line', p1: { x: 596, y: 683 }, p2: { x: 0, y: 683 } }] },
    prof: rect(-5, -2, 5, 14.7, false),
  };
  assert.equal(cutMetrics(cut, 18).face, 'low');
  const [band] = voidBands([cut], 18);
  assert.ok(band, 'выемка в толщине панели есть');
  assert.equal(band.z0, 0, 'низ — от z=0, не в отрицательную область');
  near(band.z1, 14.7);
  near(band.zoff, 0);
});

test('вырез 4006: XML <body><groove><prof/><traj/></groove> разбирается и пишется обратно', () => {
  const node = {
    type: 'groove', uid: 10, name: 'Вырез Ручка С1',
    pos: { x: 404.92, y: -40, z: -79.29 }, quat: { x: 0, y: -0.7071, z: 0.7071, w: 0 },
    body: {
      mat: 'Вырез',
      groove: { gname: 'Ручка С1', gsign: 'РУЧКА С1', inside: '0' },
      prof: rect(-3, -10, 13.7, 0, false),
      traj: { ccw: false, elems: [{ t: 'line', p1: { x: 404.92, y: -62.59 }, p2: { x: -191.08, y: -62.59 } }] },
    },
    children: [],
  };
  const model = { file: 'x.b3d', root: { type: 'root', uid: 1, name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [node] } };
  const xml = serializeModel(model);
  assert.ok(xml.includes('<groove gname="Ручка С1" gsign="РУЧКА С1" inside="0">'), 'вложенный <groove> с атрибутами');
  assert.equal((xml.match(/<prof /g) || []).length, 1, 'prof только внутри groove');
  const back = parseBazisXml(xml);
  const n = back.root.children[0];
  assert.equal(n.type, 'groove');
  assert.deepEqual(n.body.groove, { gname: 'Ручка С1', gsign: 'РУЧКА С1', inside: '0' });
  assert.equal(n.body.prof.elems.length, 4);
  assert.equal(n.body.traj.elems.length, 1);
  // без inside по умолчанию '0'
  delete node.body.groove.inside;
  const xml2 = serializeModel(model);
  assert.ok(xml2.includes('<groove gname="Ручка С1" gsign="РУЧКА С1" inside="0">'));
});

test('вырез 4006: нативный round-trip сохраняет GrooveName/GrooveSign и тип groove', () => {
  const node = {
    type: 'groove', name: 'Вырез Ручка С1', uid: 616, typeCode: 4006,
    pos: { x: 404.92, y: -40, z: -79.29 }, quat: { x: 0, y: -0.70710678, z: 0.70710678, w: 0 },
    body: {
      mat: 'Вырез',
      groove: { gname: 'Ручка С1', gsign: 'РУЧКА С1' },
      prof: rect(-3, -10, 13.7, 0, false),
      traj: { ccw: false, elems: [{ t: 'line', p1: { x: 404.92, y: -62.59 }, p2: { x: -191.08, y: -62.59 } }] },
    },
    children: [],
  };
  const model = {
    root: {
      type: 'root', name: 'ТЕСТ', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
      children: [{ type: 'block', name: 'Блок', uid: 2, pos: { x: 1906, y: 683, z: 3.3 }, quat: IDENT, children: [node] }],
    },
    article: 'ТЕСТ',
  };
  const { bytes, warnings } = writeNativeB3d(model, { name: 'ТЕСТ' });
  assert.ok(!warnings.some((w) => /groove.*не записываются/.test(w)), 'вырез не отброшен');
  const back = nativeToViewerModel(bytes).model;
  const found = [];
  (function w(n) { found.push(n); for (const c of n.children || []) w(c); })(back.root);
  const g = found.find((n) => n.name === 'Вырез Ручка С1');
  assert.equal(g.type, 'groove');
  assert.equal(g.typeCode, 4006);
  assert.deepEqual(g.body.groove, { gname: 'Ручка С1', gsign: 'РУЧКА С1' });
  assert.equal(g.body.prof.elems.length, 4);
  assert.equal(g.body.traj.elems.length, 1);
});

test('LCHKH1076: рамка блока 613 и «Применить вырез» 616 → паз панели 405', { skip: !existsSync(B3D) }, () => {
  const model = readB3dSync(readFileSync(B3D)).model;
  const root = model.root;
  const box = modelWorldBBox(root, 613);
  assert.ok(box);
  near(box.min[0], 1906); near(box.min[1], 633); near(box.min[2], -16.4);
  near(box.max[0], 2502); near(box.max[1], 683); near(box.max[2], 3.6);

  const cutout = findUid(root, 616);
  assert.equal(cutout.type, 'groove');
  assert.equal(cutout.typeCode, 4006);
  assert.deepEqual(cutout.body.groove, { gname: 'Ручка С1', gsign: 'РУЧКА С1' });

  const panel = findCutoutPanel(cutout, root);
  assert.equal(panel && panel.uid, 405);
  const res = cutoutToCut(cutout, panel, root);
  assert.ok(res.cut, res.error);
  const cut = res.cut;
  assert.equal(cut.name, 'Ручка С1');
  assert.equal(cut.sign, 'РУЧКА С1');
  assert.equal(cut.type, '0');
  assert.equal(cut.w, 10);
  assert.equal(cut.d, 16.7);
  const t = cut.traj.elems[0];
  near(t.p1.x, 0); near(t.p1.y, 648);
  near(t.p2.x, 596); near(t.p2.y, 648);
  const pb = profBBox(cut.prof.elems);
  near(pb.x0, 0); near(pb.x1, 10);
  near(pb.y0, -1.7); near(pb.y1, 15);
  assert.equal(profileIsCutter(pb, 18), false);
  assert.equal(cutMetrics(cut, 18).face, 'low');
});

test('LCHKH1076: XML-эталон — узел 616 groove с gname/gsign и вложенным body/groove', { skip: !existsSync(XML) }, () => {
  const xml = new TextDecoder('windows-1251').decode(readFileSync(XML));
  const model = parseBazisXml(xml);
  const n = findUid(model.root, 616);
  assert.equal(n.type, 'groove');
  assert.equal(n.body.groove.gname, 'Ручка С1');
  assert.equal(n.body.groove.gsign, 'РУЧКА С1');
  assert.equal(n.body.groove.inside, '0');
  assert.equal(n.body.prof.elems.length, 4);
  assert.equal(n.body.traj.elems.length, 1);
  const back = parseBazisXml(serializeModel(model));
  const b = findUid(back.root, 616);
  assert.equal(b.type, 'groove');
  assert.deepEqual(b.body.groove, n.body.groove);
  assert.equal(b.body.prof.elems.length, 4);
});
