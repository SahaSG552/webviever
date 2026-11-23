import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isHinge, hingeSpec, hingeDrilling, applyHingeDims,
} from '../src/furn/hinge.js';
import { buildInfo } from '../src/furn/info.js';
import { previewModel } from '../src/furn/preview.js';

const hinge = {
  key: 'h1',
  name: 'Петля Sensys 8645i',
  class: 4,
  params: {},
  dims: {
    D: 35, H: 13, Y: 22,
    D2: 5, H2: 13, X2: 37, Y1: 6,
    D1: 3, H1: 1,
    A1: 0, A2: 32,
  },
  planes: [],
  furniture: [],
};

test('hinge: распознаётся по классу и роли, не-петля — нет', () => {
  assert.equal(isHinge(hinge), true);
  assert.equal(isHinge({ role: 'hinge', class: 1 }), true);
  assert.equal(isHinge({ class: 1, role: 'screw' }), false);
  assert.equal(hingeSpec(hinge).cup.d, 35);
});

test('hinge: формы сверления — чашка в фасад, два отверстия планки в боковину', () => {
  const d = hingeDrilling(hingeSpec(hinge));
  assert.equal(d.panel1.length, 1);
  assert.equal(d.panel1[0].kind, 'cup');
  assert.equal(d.panel1[0].d, 35);
  assert.equal(d.panel1[0].depth, 13);
  assert.equal(d.panel1[0].y, 22);
  assert.equal(d.panel2.length, 2);
  assert.deepEqual(d.panel2.map(f => f.x), [-18.5, 18.5]);
  assert.ok(d.panel2.every(f => f.d === 5 && f.depth === 13));
});

test('hinge: info берёт формы из dims, если Param/Plane пусты', () => {
  const info = buildInfo(hinge, { groupName: 'Петли Hettich' });
  assert.equal(info.role, 'hinge');
  assert.equal(info.drilling.source, 'dims (hinge)');
  assert.equal(info.drilling.panel1[0].d, 35);
  assert.equal(info.drilling.panel2.length, 2);
  assert.deepEqual(info.hinge.cup, { d: 35, depth: 13, edge: 22 });
});

test('hinge: правки редактора пишутся в dims и меняют формы', () => {
  const src = { ...hinge, dims: { ...hinge.dims } };
  const spec = hingeSpec(src);
  spec.cup.d = 26;
  spec.cup.depth = 11;
  spec.plate.spacing = 45;
  spec.plate.edge = 9;
  applyHingeDims(src, spec);
  assert.equal(src.dims.D, 26);
  assert.equal(src.dims.H, 11);
  assert.equal(src.dims.X2, 45);
  assert.equal(src.dims.Y1, 9);
  const d = hingeDrilling(hingeSpec(src));
  assert.equal(d.panel1[0].d, 26);
  assert.deepEqual(d.panel2.map(f => f.x), [-22.5, 22.5]);
  assert.equal(d.panel2[0].y, 9);
});

test('hinge: previewModel отдаёт петлю и перпендикулярные панели', () => {
  const m = previewModel(hinge, { length: 300 });
  assert.equal(m.role, 'hinge');
  assert.ok(m.hinge);
  assert.equal(m.t1, 18);
  assert.equal(m.t2, 18);
  assert.equal(m.panel1.length, 1);
  assert.equal(m.panel2.length, 2);
  assert.equal(m.panel1[0].d, 35);
});
