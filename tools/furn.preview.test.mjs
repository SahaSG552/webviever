import test from 'node:test';
import assert from 'node:assert/strict';
import { previewModel, previewSource } from '../src/furn/preview.js';

const fastener = {
  key: 'k1', name: 'Эксцентрик', class: 2, type: null, role: 'minifix',
  params: { Thick1: 16, Thick2: 18 },
  planes: [
    { plane: 'Plane1', class: 2, fasteners: [{ d: 15, h: 12, x: 24, y: 0 }] },
    { plane: 'Plane2', class: 2, fasteners: [{ d: 5, h: 10, x: 30, y: 0 }] },
  ],
  furniture: [],
};

test('previewModel: формы сверления и толщины из Param/Plane', () => {
  const src = previewSource(fastener, { Thick1: 18, Thick2: 16 }, [], null);
  const m = previewModel(src, { length: 400 });
  assert.equal(m.length, 400);
  assert.equal(m.t1, 18);
  assert.equal(m.t2, 16);
  assert.equal(m.panel1.length, 1);
  assert.equal(m.panel1[0].d, 15);
  assert.equal(m.panel1[0].depth, 12);
  assert.equal(m.panel1[0].x, 24);
  assert.equal(m.panel2[0].d, 5);
});

test('previewModel: правка формы сверления сразу меняет модель', () => {
  const src = previewSource(fastener, {}, [], {
    panel1: [{ d: 8, depth: 4, x: 10, y: 0 }],
    panel2: [],
  });
  const m = previewModel(src, { length: 250 });
  assert.equal(m.panel1[0].d, 8);
  assert.equal(m.panel1[0].depth, 4);
  assert.equal(m.panel1[0].x, 10);
  assert.equal(m.panel2.length, 0);
});

test('previewModel: без формы показывает панели с нулём отверстий', () => {
  const m = previewModel({ name: 'Ручка', class: 10, params: {}, planes: [] }, { length: 120 });
  assert.equal(m.panel1.length, 0);
  assert.equal(m.panel2.length, 0);
  assert.equal(m.name, 'Ручка');
});
