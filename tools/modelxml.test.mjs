// tools/modelxml.test.mjs — сериализация model.xml: атрибут fast у отверстий,
// параметры паза (pr.*) в <cut>, видимость узлов.

import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeModel } from '../src/modelxml.js';

/** Минимальная модель: корень + панель. */
const modelOf = (panel) => ({
  file: 'test.b3d',
  root: {
    type: 'model', uid: 1, name: 'Model', visible: '1',
    children: [{
      type: 'panel', uid: 2, name: 'Панель', visible: '1',
      panel, children: [],
    }],
  },
});

/** Минимальная панель: контур, без пазов и отверстий. */
const panelOf = (extra = {}) => ({
  thickness: 16,
  contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
  cuts: [],
  holes: [],
  ...extra,
});

const attrsOf = (s) => {
  const o = {};
  for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2];
  return o;
};

test('отверстие сохраняет fast (UID крепежа)', () => {
  // fast — НЕ производный ключ узла (в DERIVED 'fast' значит объект <fast>),
  // поэтому атрибут пишется явно, а не через passthrough.
  const xml = serializeModel(modelOf(panelOf({
    holes: [{ src: 'engine', x: 8, y: 86.5, z: 16, dx: 0, dy: 0, dz: -1, d: 8, depth: 16, r: 4, mode: 1, fast: 4003 }],
  })));
  const h = /<h\b([^>]*)\/>/.exec(xml);
  assert.ok(h, 'отверстие сериализовано');
  const a = attrsOf(h[1]);
  assert.equal(a.fast, '4003', 'fast выписан числом');
  assert.equal(a.d, '8', 'остальные признаки отверстия сохранены');
  assert.equal(a.mode, '1', 'режим сверления сохранён');
});

test('отверстие без fast не получает пустой атрибут', () => {
  const xml = serializeModel(modelOf(panelOf({
    holes: [{ src: 'engine', x: 8, y: 86.5, z: 16, d: 8, depth: 16 }],
  })));
  const h = /<h\b([^>]*)\/>/.exec(xml);
  assert.ok(h, 'отверстие сериализовано');
  assert.equal(attrsOf(h[1]).fast, undefined, 'fast не выдумывается');
});

test('параметры паза попадают в <cut>', () => {
  const xml = serializeModel(modelOf(panelOf({
    cuts: [{
      name: 'ПП', sign: 'ПП -2_4х8', w: 4, d: 8, type: '0', thick: 0, front: 1,
      ptype: '2', ang: 0, r: 0, off: -2, off2: 0,
      pname: 'ПП', psign: 'ПП -2_4х8', signformula: 'ПП %DX_%Hх%G',
    }],
  })));
  const c = /<cut\b([^>]*)>/.exec(xml);
  assert.ok(c, 'паз сериализован');
  const a = attrsOf(c[1]);
  assert.equal(a.ptype, '2', 'ptype');
  assert.equal(a.w, '4', 'w');
  assert.equal(a.d, '8', 'd');
  assert.equal(a.off, '-2', 'off');
  assert.equal(a.off2, '0', 'off2');
  assert.equal(a.ang, '0', 'ang');
  assert.equal(a.r, '0', 'r');
  assert.equal(a.pname, 'ПП', 'pname');
  assert.equal(a.psign, 'ПП -2_4х8', 'psign');
  assert.equal(a.signformula, 'ПП %DX_%Hх%G', 'signformula');
});

test('видимость узла попадает в атрибут visible', () => {
  const xml = serializeModel(modelOf(panelOf()));
  const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map((m) => attrsOf(m[1]));
  assert.equal(nodes.length, 2, 'узлов: корень и панель');
  assert.equal(nodes[0].type, 'model', 'первый узел — корень');
  assert.equal(nodes[0].visible, '1', 'visible у корня');
  assert.equal(nodes[1].type, 'panel', 'второй узел — панель');
  assert.equal(nodes[1].visible, '1', 'visible у панели');
});
