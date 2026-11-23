import test from 'node:test';
import assert from 'node:assert/strict';
import { schemeTargets, isFastenerScheme, schemeInfo, layoutScheme } from '../src/furn/scheme.js';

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
