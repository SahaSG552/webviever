// tools/b3d.elastic-plane.test.mjs — ПЕРЕНОС секущей плоскости = ЯКОРЬ РЕСАЙЗА.
//
// Семантика (§28.2, уточнение 2026-11-25 по замеру эталона Базиса
// LMZHF673D1 → LMZHF673D1-2): секущая плоскость — РАЗРЕЗ, в который при
// ресайзе ВСТАВЛЯЕТСЯ длина; материал перед плоскостью остаётся на месте,
// материал за ней едет на долю плоскости. Перенос плоскости меняет ТОЛЬКО
// параметр (node.elastic.planes[i].pos) — геометрия блока не трогается.
//
// Проверяем:
//   • перенос плоскости = только параметр (панели/рамки/габарит прежние);
//   • после переноса ресайз вставляет Δ в разрез: до плоскости — на месте,
//     хвост за плоскостью едет целиком;
//   • плоскость едет вместе с материалом за ней (p' = p + cum).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planElasticResizeModel,
  applyElasticPlanModel,
  contourBBox,
} from '../src/b3d/elastic-model.js';

const q0 = { x: 0, y: 0, z: 0, w: 1 };

function rect(x0, y0, x1, y1) {
  return {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
      { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
      { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
      { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } },
    ],
  };
}

const node = (o) => ({
  type: 'object', name: '', pos: { x: 0, y: 0, z: 0 }, quat: q0, children: [], ...o,
});

const panel = (uid, name, pos, contour, extra = {}) => node({
  type: 'panel', uid, name, pos,
  gsize: { x: contour.elems[0].p2.x - contour.elems[0].p1.x, y: 40, z: 16 },
  panel: { thickness: 16, contour, ...extra },
});

/**
 * Блок 0..250 по X: панель «Низ» 0..100, панель «Хвост» 200..250 (за
 * плоскостью), рамка limits 250. Плоскость — в 100.
 */
function model() {
  return node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Корпус', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          panel(11, 'Низ', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
          panel(12, 'Хвост', { x: 200, y: 0, z: 0 }, rect(0, 0, 50, 40)),
          node({
            type: 'limits', uid: 13, name: 'Рамка', pos: { x: 0, y: 0, z: 0 },
            body: { w: 250, h: 400, d: 16 },
          }),
        ],
      }),
    ],
  });
}

/** Перенос плоскости так, как это делает интерфейс: меняется ТОЛЬКО параметр. */
function movePlane(root, uid, axis, ownIdx, newPos) {
  const block = root.children[0];
  const list = block.elastic.planes;
  list[ownIdx] = { ...list[ownIdx], axis, pos: newPos };
  return block;
}

const bbOf = (p) => contourBBox(p.panel.contour);

test('перенос плоскости меняет ТОЛЬКО параметр — размер блока прежний', () => {
  const root = model();
  const before = {
    low: bbOf(root.children[0].children[0]),
    tail: bbOf(root.children[0].children[1]),
    lim: root.children[0].children[2].body.w,
  };
  movePlane(root, 10, 0, 0, 150);
  const block = root.children[0];
  assert.equal(block.elastic.planes[0].pos, 150, 'позиция плоскости обновилась');
  // геометрия — прежняя: ни одна панель не растянулась, рамка не выросла
  assert.equal(bbOf(block.children[0]).x1 - bbOf(block.children[0]).x0, 100, 'панель «Низ» не изменилась');
  assert.equal(bbOf(block.children[1]).x1 - bbOf(block.children[1]).x0, 50, 'панель «Хвост» не изменилась');
  assert.equal(block.children[2].body.w, before.lim, 'габаритная рамка не изменилась');
  assert.deepEqual(block.children[0].pos, { x: 0, y: 0, z: 0 }, 'панели не сдвинулись');
  assert.deepEqual(block.children[1].pos, { x: 200, y: 0, z: 0 }, 'панель «Хвост» не сдвинулась');
  assert.equal(before.low.x1, 100);
});

test('после переноса ресайз вставляет длину В РАЗРЕЗ: до плоскости — на месте, хвост едет', () => {
  const root = model();
  movePlane(root, 10, 0, 0, 150);
  const plan = planElasticResizeModel(root, { blockUid: 10, axis: 0, delta: 50, autoPlanes: 'target' });
  assert.ok(plan, 'план ресайза должен строиться');
  assert.equal(plan.planes.length, 1);
  assert.equal(plan.planes[0].pos, 150, 'плоскость стоит в 150');
  assert.equal(plan.planes[0].newPos, 200, 'плоскость едет с материалом за ней (+50)');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  const low = block.children[0];       // 0..100 — до плоскости ⇒ на месте
  const tail = block.children[1];      // 200..250 — за плоскостью (едет целиком)

  // СЕМАНТИКА БАЗИСА (замер по эталону LMZHF673D1/-2): плоскость — разрез,
  // в который ВСТАВЛЯЕТСЯ длина. Материал ПЕРЕД плоскостью неподвижен.
  const lowBB = bbOf(low);
  assert.equal(lowBB.x1 - lowBB.x0, 100, 'панель «Низ» до разреза не тянется');
  assert.equal(low.pos.x, 0, 'панель «Низ» не сдвинулась');

  // хвост за плоскостью — ЖЁСТКИЙ: длина та же, начало уехало на +50
  const tailBB = bbOf(tail);
  assert.equal(tailBB.x1 - tailBB.x0, 50, 'хвост не растянут');
  assert.equal(tail.pos.x, 250, 'хвост уехал на +50 (едет с материалом)');

  // рамка limits пересекает разрез ⇒ выросла на 50
  assert.equal(block.children[2].body.w, 300, 'рамка выросла на Δ');

  // дальняя граница блока выросла ровно на 50
  assert.equal(tail.pos.x + (tailBB.x1 - tailBB.x0), 300, 'дальняя граница 250 → 300');
});

test('перенос плоскости не трогает содержимое других блоков', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Корпус', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [panel(11, 'Выше', { x: 100, y: 0, z: 0 }, rect(0, 0, 150, 40))],
      }),
      node({
        type: 'block', uid: 20, name: 'Другой',
        children: [panel(21, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40))],
      }),
    ],
  });
  movePlane(root, 10, 0, 0, 150);
  const plan = planElasticResizeModel(root, { blockUid: 10, axis: 0, delta: 50, autoPlanes: 'target' });
  applyElasticPlanModel(root, plan);
  const other = root.children[1].children[0];
  assert.deepEqual(other.pos, { x: 0, y: 0, z: 0 }, 'соседний блок не сдвинут');
  assert.equal(bbOf(other).x1 - bbOf(other).x0, 100, 'соседний блок не растянут');
});

test('перенос плоскости назад (в исходное место) — размер блока не меняется', () => {
  const root = model();
  movePlane(root, 10, 0, 0, 150);
  movePlane(root, 10, 0, 0, 100);
  const block = root.children[0];
  assert.equal(block.elastic.planes[0].pos, 100);
  assert.equal(bbOf(block.children[0]).x1 - bbOf(block.children[0]).x0, 100, 'панели прежние');
  assert.equal(block.children[2].body.w, 250, 'рамка прежняя');
});
