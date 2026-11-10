// Юнит-тесты итерации A: правило стороны операции (src/sketch/side.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sideState, cutSide, holeSide, opSide,
  SIDE_TOP, SIDE_BOTTOM, SIDE_BOTH, SIDE_EDGE
} from '../src/sketch/side.js';
import { visibleOn, opEditable, solidOn } from '../src/sketch/ops.js';
import { applyEditsToPanel } from '../src/sketch/opassign.js';

test('своя сторона: операция видна и правится только на своей грани', () => {
  assert.equal(sideState(SIDE_TOP, 'top').own, true);
  assert.equal(sideState(SIDE_TOP, 'bottom').own, false);
  assert.equal(sideState(SIDE_BOTTOM, 'bottom').own, true);
  assert.equal(sideState(SIDE_BOTTOM, 'top').own, false);
});

test('сквозная операция — своя с обеих сторон', () => {
  assert.equal(sideState(SIDE_BOTH, 'top').own, true);
  assert.equal(sideState(SIDE_BOTH, 'bottom').own, true);
  assert.equal(sideState(SIDE_BOTH, 'top').through, true);
});

test('торцевая операция — проекция, своя на обеих больших гранях', () => {
  assert.equal(sideState(SIDE_EDGE, 'top').own, true);
  assert.equal(sideState(SIDE_EDGE, 'bottom').own, true);
  assert.equal(sideState(SIDE_EDGE, 'top').through, false);
});

test('свободная геометрия и контур — всегда свои', () => {
  assert.equal(sideState(null, 'top').own, true);
  assert.equal(sideState(null, 'bottom').own, true);
});

test('грань не задана — правится всё', () => {
  assert.equal(sideState(SIDE_TOP, null).own, true);
  assert.equal(sideState(SIDE_BOTTOM, null).own, true);
});

test('сторона паза: front=1 — лицевая, front=0 — обратная', () => {
  assert.equal(cutSide({ front: 1 }, 16), SIDE_TOP);
  assert.equal(cutSide({ front: 0 }, 16), SIDE_BOTTOM);
});

test('сторона отверстия: торец / сквозное / по точке входа', () => {
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 0 }, 16), SIDE_BOTTOM);
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 16 }, 16), SIDE_TOP);
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 16, z: 0 }, 16), SIDE_BOTH);
  assert.equal(holeSide({ dx: 1, dy: 0, dz: 0, depth: 10 }, 16), SIDE_EDGE);
});

test('opSide разводит вид записи', () => {
  assert.equal(opSide({ front: 1 }, 16, 'cut'), SIDE_TOP);
  assert.equal(opSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 0 }, 16, 'hole'), SIDE_BOTTOM);
});

test('visibleOn и opEditable не расходятся (итерация A)', () => {
  for (const side of ['top', 'bottom', 'both', 'side', null]) {
    for (const face of ['top', 'bottom', null]) {
      assert.equal(visibleOn(side, face), opEditable(side, face),
        'расхождение для side=' + side + ' face=' + face);
    }
  }
});

test('solidOn: контур и свободная геометрия — свои; операция — по стороне', () => {
  const contour = { meta: { loop: 0 } };
  const free = { meta: {} };
  const other = { meta: { role: 'hole', side: 'bottom' } };
  const own = { meta: { role: 'hole', side: 'top' } };
  assert.equal(solidOn(contour, 'top'), true);
  assert.equal(solidOn(free, 'top'), true);
  assert.equal(solidOn(other, 'top'), false);
  assert.equal(solidOn(other, 'bottom'), true);
  assert.equal(solidOn(own, 'top'), true);
});

test('правка операции чужой стороны не попадает в модель (итерация A)', () => {
  /* отверстие входит снизу (z=0) — на верхней грани оно «чужое» */
  const mk = () => ({ holes: [{ d: 8, r: 4, depth: 12, z: 0, dx: 0, dy: 0, dz: 1 }] });
  const p1 = mk();
  const warns = [];
  applyEditsToPanel(p1, {}, { 0: { param: 'd', value: 99 } }, 16, 'top', m => warns.push(m));
  assert.equal(p1.holes[0].d, 8, 'диаметр чужой стороны не изменился');
  assert.equal(warns.length, 1, 'пользователь предупреждён о пропущенной правке');

  const p2 = mk();
  const warns2 = [];
  applyEditsToPanel(p2, {}, { 0: { param: 'd', value: 99 } }, 16, 'bottom', m => warns2.push(m));
  assert.equal(warns2.length, 0, 'на своей стороне правка применяется');
  assert.equal(p2.holes[0].d, 99, 'на своей стороне диаметр изменился');
});
