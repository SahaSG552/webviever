import test from 'node:test';
import assert from 'node:assert/strict';
import { schemeTargets, isFastenerScheme, schemeInfo, layoutScheme, markSchemes } from '../src/furn/scheme.js';

function mkFast(uid, z, drill = 1) {
  return { type: 'fastener', uid, name: 'Эксцентрик', pos: { x: 0, y: 0, z }, fast: { drill: Array(drill).fill({ depth: 10 }) } };
}
function mkScheme(len, positions = [-450, -50], offsets = [50, 50], step = 300) {
  const block = {
    type: 'block', uid: 100, name: 'Схема', pos: { x: 0, y: 0, z: 0 },
    children: [
      { type: 'limits', uid: 101, pos: { x: 0, y: 0, z: -len }, body: { w: 0, h: 0, d: len } },
      ...positions.map((z, i) => mkFast(200 + i, z)),
    ],
    scheme: { offsetStart: offsets[0], offsetEnd: offsets[1], step, stepMode: 'equal' },
  };
  return { type: 'root', uid: 1, children: [block] };
}

test('схема: 500 мм при отступах 50/50 и шаге 300 — две точки', () => {
  const root = mkScheme(500, [-450, -50]);
  const info = schemeInfo(root.children[0]);
  assert.equal(info.count, 2);
  assert.deepEqual(schemeTargets(info), [-450, -50]);
});

test('схема: 700 мм — три точки, равные доли', () => {
  const t = schemeTargets({ span: { min: -700, max: 0, length: 700 }, offsetStart: 50, offsetEnd: 50, step: 300, stepMode: 'equal' });
  assert.deepEqual(t, [-650, -350, -50]);
});

test('схема: 700 мм — три точки, кратно 32 мм', () => {
  const t = schemeTargets({ span: { min: -700, max: 0, length: 700 }, offsetStart: 50, offsetEnd: 50, step: 300, stepMode: 'grid32' });
  assert.deepEqual(t, [-650, -362, -74]);
});


test('layoutScheme: явное количество (scheme.count) важнее длины', () => {
  const root = mkScheme(500, [-450, -50], [50, 50], 300);
  const block = root.children[0];
  block.scheme.count = 4;
  const r = layoutScheme(root, block, {});
  assert.equal(r.count, 4);
  assert.deepEqual(block.children.filter(c => c.type === 'fastener').map(f => Math.round(f.pos.z)), [-450, -317, -183, -50]);
});

test('layoutScheme: рост длины добавляет группу с парной деталью', () => {
  const root = mkScheme(500, [-450, -50]);
  const block = root.children[0];
  assert.equal(isFastenerScheme(block), true);
  block.children.push({ ...mkFast(300, -82, 0), _schemeMain: '200' });
  block.children.push({ ...mkFast(301, -18, 0), _schemeMain: '201' });
  const lim = block.children[0];
  lim.pos.z = -700; lim.body.d = 700;
  const r = layoutScheme(root, block, {});
  assert.equal(r.count, 3);
  const main = block.children.filter(c => c.type === 'fastener' && c.fast.drill.length);
  assert.deepEqual(main.map(f => f.pos.z), [-650, -350, -50]);
  const added = block.children.filter(c => String(c.uid) === r.added[0]);
  assert.equal(added.length, 1);
});

test('markSchemes: линейная схема — kind=linear, axis по линии крепежа', () => {
  const root = mkScheme(500, [-450, -50]);
  const block = root.children[0];
  assert.equal(markSchemes(root), 1);
  assert.equal(block.scheme.kind, 'linear');
  assert.equal(block.scheme.axis, 2);
});

test('markSchemes: комплект (петли + ручка) — kind=kit, оси ресайза нет', () => {
  // «фас»: ручка (0,665,480), петли (433,743,480) и (433,110,480)
  const block = {
    type: 'block', uid: 100, name: 'фас', pos: { x: 0, y: 0, z: 0 }, children: [
      { type: 'fastener', uid: 1, name: 'ручка', pos: { x: 0, y: 665, z: 480 }, fast: { drill: [] } },
      { type: 'fastener', uid: 2, name: 'петля', pos: { x: 433, y: 743, z: 480 }, fast: { drill: [{ d: 35 }] } },
      { type: 'fastener', uid: 3, name: 'петля', pos: { x: 433, y: 110, z: 480 }, fast: { drill: [{ d: 35 }] } },
    ],
  };
  const root = { type: 'model', uid: 0, children: [block] };
  assert.equal(markSchemes(root), 1);
  assert.equal(block.scheme.kind, 'kit');
  assert.equal(block.scheme.axis, undefined);
  // комплект не растягивается — layoutScheme его не трогает
  const before = block.children.map(f => ({ ...f.pos }));
  assert.equal(layoutScheme(root, block, {}), null);
  assert.deepEqual(block.children.map(f => f.pos), before);
});

test('markSchemes: поперечник крепежа стыка (16/8 мм) — не мешает линейности', () => {
  // эксцентрик и шкант одного стыка разнесены по толщине панели на 16 мм
  const block = {
    type: 'block', uid: 100, name: 'сх', pos: { x: 0, y: 0, z: 0 }, children: [
      { type: 'fastener', uid: 1, pos: { x: 0, y: 8, z: 39 }, fast: { drill: [{}, {}, {}] } },
      { type: 'fastener', uid: 2, pos: { x: -16, y: 0, z: 135 }, fast: { drill: [{}, {}] } },
    ],
  };
  const root = { type: 'model', uid: 0, children: [block] };
  markSchemes(root);
  assert.equal(block.scheme.kind, 'linear');
  assert.equal(block.scheme.axis, 2);
});

test('schemeInfo: разметочная ось (scheme.axis) важнее габарита limits', () => {
  // «фас»-подобный limits: длиннее поперёк линии крепежа, но ось размечена
  const root = mkScheme(500, [-450, -50]);
  const block = root.children[0];
  markSchemes(root);
  block.scheme.axis = 0;                      // линия крепежа — по X
  const info = schemeInfo(block);
  assert.equal(info.axis, 0);
});
