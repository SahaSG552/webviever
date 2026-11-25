// tools/b3d.elastic-limits.test.mjs — ГРАНИЦЫ И ШАГ РАЗМЕРА эластичного блока.
//
// sizeMin/sizeMax/sizeStep приходят только из model.xml (в .b3d не
// сериализуются). Движок ресайза должен:
//   • ограничивать изменение размера границами [min, max];
//   • квантовать изменение шагом;
//   • не ограничивать, если ограничений нет.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planElasticResizeModel,
  planElasticMinResizeModel,
  clampElasticChange,
  elasticAxisLimits,
} from '../src/b3d/elastic-model.js';

const q0 = { x: 0, y: 0, z: 0, w: 1 };

/** Дерево модели: блок с панелью 600×400 и явной плоскостью X@300. */
function makeModel(elastic) {
  return {
    root: {
      type: 'model',
      uid: 0,
      pos: q0,
      quat: q0,
      children: [{
        type: 'block',
        uid: 10,
        name: 'Блок',
        pos: { x: 0, y: 0, z: 0 },
        quat: q0,
        elastic,
        children: [{
          type: 'panel',
          uid: 11,
          name: 'Панель',
          pos: { x: 0, y: 0, z: 0 },
          quat: q0,
          gsize: { x: 600, y: 400, z: 16 },
          panel: {
            thickness: 16,
            contour: {
              ccw: true,
              elems: [
                { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
                { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 400 } },
                { t: 'line', p1: { x: 600, y: 400 }, p2: { x: 0, y: 400 } },
                { t: 'line', p1: { x: 0, y: 400 }, p2: { x: 0, y: 0 } },
              ],
            },
            holes: [],
            cuts: [],
          },
          children: [],
        }],
      }],
    },
  };
}

test('clampElasticChange: без ограничений Δ не меняется', () => {
  const r = clampElasticChange(null, 37.5);
  assert.equal(r.change, 37.5);
  assert.equal(r.limited, false);
});

test('clampElasticChange: Δ ограничивается максимумом', () => {
  const r = clampElasticChange({ min: 0, max: 700, step: 0, size: 600 }, 200);
  assert.equal(r.change, 100, 'до размера 700');
  assert.equal(r.limited, true);
  assert.equal(r.reason, 'max');
});

test('clampElasticChange: Δ ограничивается минимумом', () => {
  const r = clampElasticChange({ min: 500, max: 0, step: 0, size: 600 }, -300);
  assert.equal(r.change, -100, 'до размера 500');
  assert.equal(r.limited, true);
  assert.equal(r.reason, 'min');
});

test('clampElasticChange: Δ квантуется по шагу', () => {
  const r = clampElasticChange({ min: 0, max: 0, step: 10, size: 600 }, 37);
  assert.equal(r.change, 40);
  assert.equal(r.limited, true);
  assert.equal(r.reason, 'step');
});

test('elasticAxisLimits: границы берутся по локальной оси блока', () => {
  const m = makeModel({ min: { x: 100, y: 200, z: 0 }, max: { x: 900, y: 0, z: 0 }, step: { x: 5, y: 0, z: 0 }, planes: [] });
  const lim = elasticAxisLimits(m.root.children[0], 0, [0, 0, 0, 1]);
  assert.equal(lim.localAxis, 0);
  assert.equal(lim.min, 100);
  assert.equal(lim.max, 900);
  assert.equal(lim.step, 5);
  assert.equal(lim.size, 600, 'текущий размер блока по X');
});

test('EL2: ресайз блока ограничен максимальным размером', () => {
  const m = makeModel({ min: { x: 0, y: 0, z: 0 }, max: { x: 700, y: 0, z: 0 }, step: { x: 0, y: 0, z: 0 }, planes: [{ axis: 0, pos: 300, weight: 1 }] });
  const plan = planElasticResizeModel(m, { blockUid: 10, axis: 0, delta: 200, autoPlanes: false });
  assert.ok(plan, 'план построен');
  assert.equal(plan.delta, 100, 'Δ ограничен границей');
  assert.equal(plan.requestedDelta, 200, 'запрошенное Δ сохранено');
  assert.equal(plan.limited, true);
  assert.equal(plan.limitReason, 'max');
});

test('EL2: ресайз блока квантуется по шагу', () => {
  const m = makeModel({ min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, step: { x: 25, y: 0, z: 0 }, planes: [{ axis: 0, pos: 300, weight: 1 }] });
  const plan = planElasticResizeModel(m, { blockUid: 10, axis: 0, delta: 37, autoPlanes: false });
  assert.ok(plan);
  assert.equal(plan.delta, 25, 'Δ округлено по шагу 25');
  assert.equal(plan.limited, true);
});

test('EL2: без ограничений ресайз идёт как раньше', () => {
  const m = makeModel({ planes: [{ axis: 0, pos: 300, weight: 1 }] });
  const plan = planElasticResizeModel(m, { blockUid: 10, axis: 0, delta: 37, autoPlanes: false });
  assert.ok(plan);
  assert.equal(plan.delta, 37);
  assert.equal(plan.limited, false);
});

test('EL2: ресайз по ближней грани тоже ограничен', () => {
  const m = makeModel({ min: { x: 500, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, step: { x: 0, y: 0, z: 0 }, planes: [{ axis: 0, pos: 300, weight: 1 }] });
  const plan = planElasticMinResizeModel(m, { blockUid: 10, axis: 0, delta: 300 });
  assert.ok(plan);
  assert.equal(plan.delta, 100, 'сжатие ограничено минимумом 500');
  assert.equal(plan.limited, true);
  assert.equal(plan.limitReason, 'min');
});
