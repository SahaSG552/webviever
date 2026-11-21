// tools/edge.e1.test.mjs — E1: целостность кромки (clip/cutIndex/matArt).

import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';

globalThis.DOMParser = DOMParser;
const { parseBazisXml } = await import('../src/parse.js');
const { assignButtsTo, replaceButts } = await import('../src/sketch/edgeops.js');

function panelWithButts(butts) {
  const xml = `<bazis><node name="Модель" uid="1"><panel name="Панель" uid="2" thickness="16">
    <contour>
      <line x1="0" y1="0" x2="100" y2="0"/>
      <line x1="100" y1="0" x2="100" y2="100"/>
      <line x1="100" y1="100" x2="0" y2="100"/>
      <line x1="0" y1="100" x2="0" y2="0"/>
    </contour>
    <butts>${butts}</butts>
  </panel></node></bazis>`;
  const model = parseBazisXml(xml);
  return model.root.panel;
}

test('E1: clip="true" и clip="1" читаются как boolean', () => {
  const p = panelWithButts(`
    <butt elem="0" mat="E" matArt="A" thick="1" width="19" sign="A" allow="1" clip="true" over="0" cutIndex="0" len="100"/>
    <butt elem="1" mat="E" matArt="A" thick="1" width="19" sign="A" allow="1" clip="1" over="0" cutIndex="-1" len="100"/>
  `);
  assert.equal(p.butts.length, 2);
  assert.equal(p.butts[0].clip, true);
  assert.equal(p.butts[1].clip, true);
  assert.equal(p.butts[0].cutIndex, 0);
  assert.equal(p.butts[1].cutIndex, -1);
});

test('E1: assignButtsTo сохраняет matArt и sign из каталога', () => {
  const p = { contour: { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] }, butts: [] };
  assignButtsTo(p, [{ elem: 0, cutIndex: 0 }], { mat: 'Кромка', matArt: 'ART-1', sign: 'ART-1', thick: 2, width: 23 });
  assert.equal(p.butts[0].mat, 'Кромка');
  assert.equal(p.butts[0].matArt, 'ART-1');
  assert.equal(p.butts[0].sign, 'ART-1');
  assert.equal(p.butts[0].thick, 2);
  assert.equal(p.butts[0].width, 23);
});

test('E1: replaceButts не теряет артикул', () => {
  const p = { butts: [{ mat: 'Старая', matArt: 'OLD', sign: 'OLD', thick: 1, width: 19, elem: 0, cutIndex: -1 }] };
  replaceButts(p, { mat: 'Новая', matArt: 'NEW', sign: 'NEW', thick: 2, width: 23 });
  assert.equal(p.butts[0].mat, 'Новая');
  assert.equal(p.butts[0].matArt, 'NEW');
  assert.equal(p.butts[0].sign, 'NEW');
});
