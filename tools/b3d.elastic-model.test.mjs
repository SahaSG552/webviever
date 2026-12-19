// tools/b3d.elastic-model.test.mjs — движок ресайза эластичного блока НА УРОВНЕ МОДЕЛИ.
//
// Проверяем на синтетических деревьях модели вьювера (тот же формат узлов,
// что у .b3d через adapter.js и у .model.xml через parse.js):
//   • план ресайза: сдвиг за плоскостью, растяжение пересекающего;
//   • XML-дерево без плоскостей ⇒ плоскости создаются по габариту блока;
//   • три уровня вложенности ⇒ локальные сдвиги в системе родителя.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planElasticResizeModel,
  planElasticMinResizeModel,
  applyElasticPlanModel,
  elasticPlanesOfNode,
  contourBBox,
  resolveAutoPlanes,
  modelWorldBBox,
  modelElasticPlanes,
  planDrivingDimensionResize,
  planPanelResizeModel,
  drivingDimensionOwner,
  planNodeRotate,
  quatAxisAngle,
  makePlaneSet,
  shiftAt,
  planeWeight,
} from '../src/b3d/elastic-model.js';

const q0 = { x: 0, y: 0, z: 0, w: 1 };
const qZm90 = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 };   // −90° вокруг Z

/** Прямоугольный контур в локальной СК (формат model.xml: p1/p2). */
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

/** Сравнение векторов с допуском (значения — вычисления с поворотами). */
function assertVec(actual, expected, eps = 1e-9, msg = '') {
  assert.ok(Array.isArray(actual), `${msg}: вектор не получен (${JSON.stringify(actual)})`);
  assert.equal(actual.length, expected.length, msg);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= eps,
      `${msg}: [${i}] ${actual[i]} ≠ ${expected[i]} (допуск ${eps})`);
  }
}

const panel = (uid, name, pos, contour, extra = {}) => node({
  type: 'panel', uid, name, pos, panel: { thickness: 16, contour, ...extra },
});

test('план ресайза: секция тянется, материал за плоскостью едет', () => {
  // СЕКЦИОННАЯ МОДЕЛЬ (как в Базисе): секущая плоскость — ГРАНИЦА СЕКЦИИ.
  // Секцию, которую плоскость ЗАКАНЧИВАЕТ, тянет её вес: d = Δ·w/Σw.
  // Секция тянется ПРОПОРЦИОНАЛЬНО; хвост за последней плоскостью жёсткий
  // и едет целиком.
  // Блок 50..250, плоскость X@100, Δ = +100 ⇒ секция [50;100] (50 мм) растёт
  // на 100 (коэффициент 3), плоскость уезжает на 100, хвост [100;250] едет
  // на 100 как есть.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Блок', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          panel(11, 'За плоскостью', { x: 200, y: 0, z: 0 }, rect(0, 0, 50, 40)),
          panel(12, 'Пересекающая', { x: 50, y: 0, z: 0 }, rect(0, 0, 100, 40)),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 10, axis: 0, delta: 100 });
  assert.ok(plan, 'план должен строиться');
  assert.equal(plan.planes.length, 1);
  assert.equal(plan.planes[0].pos, 100);
  assert.equal(plan.planes[0].newPos, 200, 'плоскость едет вместе с материалом ЗА ней');

  // панель ЗА плоскостью — в жёстком хвосте ⇒ её начало едет на Δ
  assertVec(plan.shift.get('11'), [100, 0, 0], 1e-9, 'сдвиг панели за плоскостью');
  // пересекающая плоскость — не сдвигается, а растягивается
  assert.equal(plan.shift.has('12'), false);
  assert.ok(plan.scale.has('12'), 'пересекающая панель должна растянуться');
  // сам блок не двигается (ресайзим его содержимое)
  assert.equal(plan.shift.has('10'), false);

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  assert.equal(block.elastic.planes[0].pos, 200, 'плоскость блока сдвинулась');
  assert.equal(block.children[0].pos.x, 300, 'панель за плоскостью уехала на Δ');
  assert.equal(block.children[0].pos.y, 0);

  // растянутый контур: часть до плоскости (50..100) растянулась втрое,
  // часть за плоскостью (100..150) уехала вместе с хвостом
  const bb = contourBBox(block.children[1].panel.contour);
  assert.equal(bb.x0, 0, 'ближний край остался на месте');
  assert.ok(Math.abs((bb.x1 - bb.x0) - 200) < 1e-6, `дальний край: ${bb.x1 - bb.x0}`);
  assert.equal(bb.y1 - bb.y0, 40, 'по другой оси ничего не изменилось');
  // блок вырос РОВНО на Δ
  const wb = modelWorldBBox(root, 10);
  assert.ok(Math.abs((wb.max[0] - wb.min[0]) - 300) < 1e-6, 'размер блока = 200 + Δ');
});

test('XML-дерево без плоскостей: плоскости создаются по габариту блока', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 20, name: 'Блок XML', children: [
          panel(21, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 60)),
        ],
      }),
    ],
  });

  // в модели нет явных плоскостей ⇒ режим «создавать авто-плоскости»
  assert.equal(resolveAutoPlanes(root), true);
  const planes = elasticPlanesOfNode(root.children[0]);
  assert.equal(planes.length, 2, 'плоскости по осям с содержимым (X и Y; по Z — пусто)');
  const px = planes.find((p) => p.axis === 0);
  const py = planes.find((p) => p.axis === 1);
  assert.equal(px.auto, true);
  assert.ok(Math.abs(px.pos - 100) < 0.01, `плоскость X = дальняя грань габарита (${px.pos})`);
  assert.ok(Math.abs(py.pos - 60) < 0.01, `плоскость Y = дальняя грань габарита (${py.pos})`);

  const plan = planElasticResizeModel(root, { blockUid: 20, axis: 0, delta: 50 });
  assert.ok(plan);
  assert.equal(plan.planes.length, 1);
  assert.ok(plan.scale.has('21'), 'панель у дальней грани должна растянуться');
  assert.equal(plan.shift.size, 0, 'содержимое блока не сдвигается — блок растёт');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  const bb = contourBBox(block.children[0].panel.contour);
  assert.equal(bb.x1 - bb.x0, 150, 'блок вырос на Δ по X');
  assert.equal(bb.y1 - bb.y0, 60, 'по Y ничего не изменилось');
  // авто-плоскость ВИРТУАЛЬНАЯ: в модель не пишется — она вычисляется заново
  // при каждом ресайзе (по дальней грани содержимого блока)
  assert.ok(!block.elastic || !block.elastic.planes || block.elastic.planes.length === 0,
    'виртуальная авто-плоскость в модель не пишется');
  // повторный ресайз работает: авто-плоскость взята с новой дальней грани
  const plan2 = planElasticResizeModel(root, { blockUid: 20, axis: 0, delta: 50 });
  applyElasticPlanModel(root, plan2);
  const bb2 = contourBBox(block.children[0].panel.contour);
  assert.equal(bb2.x1 - bb2.x0, 200, 'повторный ресайз: 150 + 50');
});

test('три уровня вложенности: локальные сдвиги — в системе родителя', () => {
  // Плоскость A (X@100) стоит ПЕРЕД содержимым (150..250) ⇒ секция пустая,
  // весь материал — в жёстком хвосте и едет на Δ целиком.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 30, name: 'A', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'block', uid: 31, name: 'B', pos: { x: 150, y: 0, z: 0 }, quat: qZm90,
            children: [
              node({
                type: 'block', uid: 32, name: 'C', elastic: { planes: [{ axis: 0, pos: 500 }] },
                children: [
                  // контур по локальной Y ⇒ в мире (поворот B на −90° вокруг Z) это X
                  panel(33, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 0, 100)),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 30, axis: 0, delta: 100 });
  assert.ok(plan);
  // B — в хвосте A ⇒ едет на Δ в системе A
  assertVec(plan.shift.get('31'), [100, 0, 0], 1e-9, 'сдвиг блока B');
  // C и панель едут ВМЕСТЕ с B ⇒ в системе родителя их локальный сдвиг нулевой
  assert.equal(plan.shift.has('32'), false, 'C едет вместе с родителем — локального сдвига нет');
  assert.equal(plan.shift.has('33'), false, 'панель едет вместе с родителем');

  applyElasticPlanModel(root, plan);
  const a = root.children[0];
  const b = a.children[0];
  const c = b.children[0];
  assert.equal(b.pos.x, 250, 'B уехал на Δ');
  assert.equal(c.pos.x, 0, 'C не сдвинулся локально — он едет вместе с B');
  // мировое начало C сдвинулось вместе с содержимым (было 150 ⇒ стало 250)
  const bb = modelWorldBBox(root, 32);
  assert.ok(bb, 'мировой габарит C должен считаться');
  assert.ok(Math.abs(bb.min[0] - 250) < 0.01, `мировое начало C = ${bb.min[0]}`);
  assert.ok(Math.abs(bb.max[0] - 350) < 0.01, `мировой конец C = ${bb.max[0]}`);
});

test('рамка limits растёт по своей оси (body, gsize, gmin/gmax)', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 40, name: 'Блок', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'limits', uid: 41, name: 'Рамка', pos: { x: 0, y: 0, z: 0 },
            body: { w: 200, h: 100, d: 50 },
            gsize: { x: 200, y: 100, z: 50 },
            gmin: { x: 0, y: 0, z: 0 },
            gmax: { x: 200, y: 100, z: 50 },
          }),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 40, axis: 0, delta: 100 });
  assert.ok(plan);
  assert.ok(plan.grow.has('41'), 'рамка пересекает плоскость — должна вырасти');
  assert.equal(plan.grow.get('41').dim, 'w');

  applyElasticPlanModel(root, plan);
  const lim = root.children[0].children[0];
  assert.equal(lim.body.w, 300);
  assert.equal(lim.gsize.x, 300);
  assert.equal(lim.gmax.x, 300);
  assert.equal(lim.gmin.x, 0);
  assert.equal(lim.body.h, 100, 'по другим осям рамка не меняется');
});

test('авто-плоскость — граница содержимого: блок-владелец не едет, содержимое у грани едет', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 50, name: 'A', children: [
          node({
            type: 'block', uid: 51, name: 'B', children: [
              panel(52, 'Панель B', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
            ],
          }),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 50, axis: 0, delta: 30 });
  assert.ok(plan);
  // B — владелец авто-плоскости ⇒ сам не сдвигается (это граница, а не разрез)
  assert.equal(plan.shift.has('51'), false, 'блок-владелец авто-плоскости не двигается');
  assert.equal(plan.shift.has('50'), false, 'ресайзимый блок не двигается');
  // панель у дальней грани — растягивается
  assert.ok(plan.scale.has('52'), 'панель у дальней грани должна растянуться');

  applyElasticPlanModel(root, plan);
  const bb = contourBBox(root.children[0].children[0].children[0].panel.contour);
  assert.equal(bb.x1 - bb.x0, 130, 'панель выросла на Δ (100 → 130)');
});

test('модель с явными плоскостями (.b3d): авто-плоскости не создаются', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 60, name: 'A', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'block', uid: 61, name: 'B', children: [
              panel(62, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 50, 40)),
            ],
          }),
        ],
      }),
    ],
  });

  assert.equal(resolveAutoPlanes(root), false, 'в модели есть явные плоскости ⇒ авто-плоскости выключены');
  const plan = planElasticResizeModel(root, { blockUid: 60, axis: 0, delta: 30 });
  assert.ok(plan);
  assert.equal(plan.planes.length, 1, 'только явная плоскость блока A');
  // вложенный блок без плоскостей — обычный узел: его содержимое привязано к плоскости A
  assert.equal(plan.shift.has('61'), false);
  assert.ok(plan.scale.has('62'), 'содержимое тянется секцией');
  // плоскость A (X@100) ЗА пределами содержимого (0..50) ⇒ прижимается к дальней
  // грани (50) и едет вместе с ней: 50 + Δ
  assert.equal(plan.planes[0].newPos, 80);
});

test('ресайз по БЛИЖНЕЙ грани: блок сжимается, дальняя грань стоит', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 70, name: 'Блок', children: [
          panel(71, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
        ],
      }),
    ],
  });

  const before = modelWorldBBox(root, 70);
  assert.equal(before.min[0], 0);
  assert.equal(before.max[0], 100);

  const plan = planElasticMinResizeModel(root, { blockUid: 70, axis: 0, delta: 20 });
  assert.ok(plan, 'план должен строиться');
  assert.equal(plan.edge, 'min');
  assert.ok(Math.abs(plan.k - 0.8) < 1e-9, `коэффициент масштаба = ${plan.k}`);
  assert.ok(plan.scale.has('71'), 'панель должна масштабироваться');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  const bb = contourBBox(block.children[0].panel.contour);
  // начало панели уехало внутрь на 20, контур сжался до 80 ⇒ блок [20; 100]
  assert.equal(block.children[0].pos.x, 20, 'начало панели уехало внутрь');
  assert.equal(bb.x1 - bb.x0, 80, 'контур сжался пропорционально');
  const after = modelWorldBBox(root, 70);
  assert.ok(Math.abs(after.min[0] - 20) < 1e-6, `ближняя грань = ${after.min[0]}`);
  assert.ok(Math.abs(after.max[0] - 100) < 1e-6, `дальняя грань на месте = ${after.max[0]}`);
  assert.ok(Math.abs((after.max[0] - after.min[0]) - 80) < 1e-6, 'размер блока уменьшился на 20');
});

test('ресайз по ближней грани: рамка limits масштабируется вместе с блоком', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 80, name: 'Блок', children: [
          node({
            type: 'limits', uid: 81, name: 'Рамка', pos: { x: 0, y: 0, z: 0 },
            body: { w: 100, h: 40, d: 16 },
            gsize: { x: 100, y: 40, z: 16 },
            gmin: { x: 0, y: 0, z: 0 },
            gmax: { x: 100, y: 40, z: 16 },
          }),
          panel(82, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
        ],
      }),
    ],
  });

  const plan = planElasticMinResizeModel(root, { blockUid: 80, axis: 0, delta: 25 });
  assert.ok(plan);
  assert.ok(plan.grow.has('81'), 'рамка должна масштабироваться');
  assert.equal(plan.grow.get('81').dim, 'w');

  applyElasticPlanModel(root, plan);
  const lim = root.children[0].children[0];
  assert.equal(lim.body.w, 75, 'рамка стала уже на 25 %');
  assert.equal(lim.gsize.x, 75);
  assert.equal(lim.gmax.x, 75);
  assert.equal(lim.body.h, 40, 'по другим осям рамка не меняется');
});

test('режим autoPlanes=target: авто-плоскость только у ресайзимого блока', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 90, name: 'A', elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'block', uid: 91, name: 'B', children: [
              panel(92, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 50, 40)),
            ],
          }),
        ],
      }),
    ],
  });

  // глобальный режим: в модели есть явные плоскости ⇒ авто-плоскостей нет ни у кого
  const planA = planElasticResizeModel(root, { blockUid: 90, axis: 0, delta: 30 });
  assert.equal(planA.planes.length, 1, 'у A своя явная плоскость');

  // target: ресайзим B — у него нет своих плоскостей ⇒ получает авто-плоскость
  const planB = planElasticResizeModel(root, { blockUid: 91, axis: 0, delta: 30, autoPlanes: 'target' });
  assert.ok(planB, 'план для B должен строиться');
  assert.equal(planB.planes.length, 1, 'у B появилась авто-плоскость');
  assert.equal(planB.planes[0].auto, true);
  assert.ok(planB.scale.has('92'), 'панель у дальней грани B растягивается');

  applyElasticPlanModel(root, planB);
  const bb = contourBBox(root.children[0].children[0].children[0].panel.contour);
  assert.equal(bb.x1 - bb.x0, 80, 'блок B вырос на Δ (50 → 80)');
});

test('управляющий размер: размер внутри блока задаёт размер блока', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 100, name: 'Корпус', elastic: { planes: [{ axis: 0, pos: 50 }] },
        children: [
          panel(101, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
          node({
            type: 'size3d', uid: 102, name: 'Размер', pos: { x: 0, y: 0, z: 0 },
            body: { size: 100, len: 20, val: 100 },
          }),
        ],
      }),
    ],
  });

  const owner = drivingDimensionOwner(root, 102);
  assert.ok(owner, 'владелец размера должен определяться');
  assert.equal(owner.blockUid, 100);
  assert.equal(owner.axis, 0, 'локальная X размера → мировая ось X');

  const plan = planDrivingDimensionResize(root, { dimUid: 102, value: 150 });
  assert.ok(plan, 'план ресайза по управляющему размеру должен строиться');
  assert.equal(plan.delta, 50);
  assert.equal(plan.axis, 0);
  assert.equal(plan.blockUid, 100);

  applyElasticPlanModel(root, plan.plan);
  const bb = contourBBox(root.children[0].children[0].panel.contour);
  assert.equal(bb.x1 - bb.x0, 150, 'блок вырос до значения размера (100 → 150)');

  // размер сам обновился: значение = фактическая длина меряемого отрезка
  const dim = root.children[0].children[1];
  assert.equal(dim.body.val, 150, 'значение управляющего размера обновилось');
  assert.equal(dim.body.size, 150, 'длина базовой линии обновилась');
  assert.equal(plan.plan.dims.length, 1, 'движок сообщил обновлённый размер');
  assert.equal(plan.plan.dims[0].uid, 102);

  // то же значение — без изменений
  const noop = planDrivingDimensionResize(root, { dimUid: 102, value: 150 });
  assert.equal(noop, null, 'то же значение не даёт плана');
});

test('управляющий размер: ресайз блока обновляет значение размера (обратная связь)', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 100, name: 'Корпус', elastic: { planes: [{ axis: 0, pos: 50 }] },
        children: [
          panel(101, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
          node({
            type: 'size3d', uid: 102, name: 'Размер', pos: { x: 0, y: 0, z: 0 },
            body: { size: 100, len: 20, val: 100 },
          }),
        ],
      }),
    ],
  });
  // обычный ресайз блока (как гумбалл или «Размер по X»)
  const plan = planElasticResizeModel(root, { blockUid: 100, axis: 0, delta: 30, autoPlanes: 'target' });
  applyElasticPlanModel(root, plan);
  const dim = root.children[0].children[1];
  assert.equal(dim.body.val, 130, 'значение размера отражает фактический размер блока');
  assert.equal(dim.body.size, 130, 'длина базовой линии размера обновилась');
});

test('управляющий размер: размер меряет отрезок ⇒ Δ подбирается по ЗАМЕРЕННОЙ длине', () => {
  // блок 0..618 (размер 618), а размер меряет 0..600 ⇒ чтобы размер стал 700,
  // блок должен вырасти на 618·(700/600 − 1) = 103 (а не на 100)
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 100, name: 'Корпус',
        children: [
          panel(101, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 600, 40)),
          panel(102, 'Кромка', { x: 600, y: 0, z: 0 }, rect(0, 0, 18, 40)),
          node({
            type: 'size3d', uid: 103, name: 'Размер', pos: { x: 0, y: 0, z: 0 },
            body: { size: 600, len: 20, val: 600 },
          }),
        ],
      }),
    ],
  });
  const plan = planDrivingDimensionResize(root, { dimUid: 103, value: 700 });
  assert.ok(plan, 'план должен строиться');
  assert.ok(Math.abs(plan.delta - 103) < 0.5, `Δ ≈ 103 (получено ${plan.delta})`);
  applyElasticPlanModel(root, plan.plan);
  const dim = root.children[0].children[2];
  assert.ok(Math.abs(dim.body.val - 700) < 0.5, `значение размера стало 700 (получено ${dim.body.val})`);
});

test('ресайз по БЛИЖНЕЙ грани: панель, у которой ось ресайза — её НОРМАЛЬ, не растягивается', () => {
  // Горизонтальная панель (нормаль = мировая Z, контур по X/Y) и вертикальная
  // (нормаль = мировая X ⇒ её «ширина» = мировая Y, «высота» = мировая Z).
  // Ресайз блока по X не должен трогать контур вертикальной панели: иначе её
  // высота по Y/Z сожмётся, и «двигая одну плоскость, меняются два габарита».
  const qY90 = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };   // +90° вокруг Y
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 90, name: 'Блок', children: [
          panel(91, 'Горизонт', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
          node({
            type: 'panel', uid: 92, name: 'Вертикаль',
            pos: { x: 10, y: 0, z: 200 }, quat: qY90,
            panel: { thickness: 16, contour: rect(0, 0, 200, 40) },
          }),
        ],
      }),
    ],
  });

  const before = modelWorldBBox(root, 90);
  assert.ok(before, 'габарит блока должен считаться');
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);
  near(before.min[0], 0, 'X min');
  near(before.max[0], 100, 'X max');
  near(before.min[1], 0, 'Y min');
  near(before.max[1], 40, 'Y max');
  near(before.min[2], 0, 'Z min');
  near(before.max[2], 200, 'Z max');

  const plan = planElasticMinResizeModel(root, { blockUid: 90, axis: 0, delta: 20 });
  assert.ok(plan, 'план должен строиться');
  assert.ok(plan.scale.has('91'), 'горизонтальная панель тянется по X');
  assert.equal(plan.scale.has('92'), false, 'вертикальная панель не растягивается (X — её нормаль)');

  applyElasticPlanModel(root, plan);
  const after = modelWorldBBox(root, 90);
  assert.ok(Math.abs(after.min[0] - 20) < 1e-6, `ближняя грань X = ${after.min[0]}`);
  assert.ok(Math.abs(after.max[0] - 100) < 1e-6, `дальняя грань X = ${after.max[0]}`);
  assert.ok(Math.abs(after.min[1] - before.min[1]) < 1e-6, 'Y не должен измениться');
  assert.ok(Math.abs(after.max[1] - before.max[1]) < 1e-6, 'Y не должен измениться');
  assert.ok(Math.abs(after.min[2] - before.min[2]) < 1e-6, 'Z не должен измениться');
  assert.ok(Math.abs(after.max[2] - before.max[2]) < 1e-6, 'Z не должен измениться');

  const vert = root.children[0].children[1];
  const bbv = contourBBox(vert.panel.contour);
  assert.equal(bbv.x1 - bbv.x0, 200, 'контур вертикальной панели не сжат');
  assert.equal(bbv.y1 - bbv.y0, 40, 'контур вертикальной панели не сжат');
});

test('поворот узла вокруг мировой оси: начало на месте, ориентация меняется', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Блок', pos: { x: 100, y: 0, z: 0 }, children: [
          node({
            type: 'panel', uid: 11, name: 'Панель', pos: { x: 0, y: 0, z: 0 },
            panel: { thickness: 16, contour: rect(0, 0, 100, 50) },
          }),
        ],
      }),
    ],
  });

  const plan = planNodeRotate(root, { uid: 10, axis: 2, angle: Math.PI / 2 });
  assert.ok(plan, 'план поворота должен строиться');
  // опора = сам узел ⇒ начало неподвижно
  assert.ok(Math.abs(plan.pos.x - 100) < 1e-6, 'X не должен сдвинуться');
  assert.ok(Math.abs(plan.pos.y) < 1e-6, 'Y не должен сдвинуться');
  assert.ok(Math.abs(plan.pos.z) < 1e-6, 'Z не должен сдвинуться');
  // ориентация: +90° вокруг Z (кватернион округляется до 3 знаков — как в модели)
  assert.ok(Math.abs(plan.quat.z - Math.SQRT1_2) < 2e-3, 'qz = ' + plan.quat.z);
  assert.ok(Math.abs(plan.quat.w - Math.SQRT1_2) < 2e-3, 'qw = ' + plan.quat.w);
  assert.ok(Math.abs(plan.quat.x) < 1e-6 && Math.abs(plan.quat.y) < 1e-6, 'лишних компонент нет');
});

test('поворот узла с точкой опоры: начало обходит опору, дети едут вместе', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Блок', pos: { x: 200, y: 0, z: 0 }, children: [
          node({
            type: 'panel', uid: 11, name: 'Панель', pos: { x: 0, y: 0, z: 0 },
            panel: { thickness: 16, contour: rect(0, 0, 100, 50) },
          }),
        ],
      }),
    ],
  });

  // опора = центр габарита блока (панель 0..100 по X ⇒ центр 200+50 = 250)
  const plan = planNodeRotate(root, { uid: 10, axis: 2, angle: Math.PI / 2, pivot: [250, 0, 0] });
  assert.ok(plan, 'план поворота должен строиться');
  // поворот на 90° вокруг Z: точка (200,0) относительно опоры (250,0) → (0,−50) ⇒ (250,−50)
  assert.ok(Math.abs(plan.pos.x - 250) < 1e-6, 'px = ' + plan.pos.x);
  assert.ok(Math.abs(plan.pos.y + 50) < 1e-6, 'py = ' + plan.pos.y);
  assert.ok(Math.abs(plan.pos.z) < 1e-6, 'pz = ' + plan.pos.z);
});

test('поворот на 0° и на неизвестный узел — без плана', () => {
  const root = node({ type: 'model', uid: 1, children: [] });
  assert.equal(planNodeRotate(root, { uid: 1, axis: 0, angle: 0 }), null);
  assert.equal(planNodeRotate(root, { uid: 999, axis: 0, angle: 1 }), null);
});

test('поворот туда-обратно от якоря возвращает узел на место', () => {
  // якорь манипулятора = центр габарита блока (панель 0..100 ⇒ мир 100..200,
  // центр 150). Поворот на 90° и обратно на 90° ⇒ узел на прежнем месте.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Блок', pos: { x: 100, y: 0, z: 0 }, children: [
          node({
            type: 'panel', uid: 11, name: 'Панель', pos: { x: 0, y: 0, z: 0 },
            panel: { thickness: 16, contour: rect(0, 0, 100, 50) },
          }),
        ],
      }),
    ],
  });
  const pivot = [150, 0, 0];
  const p1 = planNodeRotate(root, { uid: 10, axis: 2, angle: Math.PI / 2, pivot });
  assert.ok(p1, 'первый план');
  assert.ok(Math.abs(p1.pos.x - 150) < 1e-6 && Math.abs(p1.pos.y + 50) < 1e-6,
    'после +90° узел обходит якорь: ' + JSON.stringify(p1.pos));
  // применяем поворот (как делает модель) и крутим обратно
  root.children[0].pos = { ...p1.pos };
  root.children[0].quat = { ...p1.quat };
  const p2 = planNodeRotate(root, { uid: 10, axis: 2, angle: -Math.PI / 2, pivot });
  assert.ok(p2, 'второй план');
  assert.ok(Math.abs(p2.pos.x - 100) < 1e-6 && Math.abs(p2.pos.y) < 1e-6 && Math.abs(p2.pos.z) < 1e-6,
    'после обратного поворота узел вернулся: ' + JSON.stringify(p2.pos));
  assert.ok(Math.abs(p2.quat.w - 1) < 5e-3 && Math.abs(p2.quat.z) < 5e-3, 'ориентация вернулась');
});

test('поворот вокруг произвольного направления (ось манипулятора не мировая)', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 10, name: 'Блок', pos: { x: 0, y: 0, z: 0 }, children: [
          node({
            type: 'panel', uid: 11, name: 'Панель', pos: { x: 0, y: 0, z: 0 },
            panel: { thickness: 16, contour: rect(0, 0, 100, 50) },
          }),
        ],
      }),
    ],
  });
  // ось (1,1,0)/√2 на 90°: узел в начале координат (опора = он сам) — поворачиваем
  // только ориентацию, а нормаль оси (0,0,1) уходит в сторону
  const dir = [Math.SQRT1_2, Math.SQRT1_2, 0];
  const plan = planNodeRotate(root, { uid: 10, axis: 0, angle: Math.PI / 2, pivot: [0, 0, 0], axisDir: dir });
  assert.ok(plan, 'план поворота вокруг произвольной оси');
  const len = Math.hypot(plan.quat.x, plan.quat.y, plan.quat.z, plan.quat.w);
  assert.ok(Math.abs(len - 1) < 1e-3, 'кватернион единичный');
  // ось поворота (1,1,0) ⇒ qz = 0 (вращение НЕ вокруг Z)
  assert.ok(Math.abs(plan.quat.z) < 1e-6, 'поворота вокруг Z нет: qz = ' + plan.quat.z);
  assert.ok(Math.abs(plan.quat.x - 0.5) < 2e-3, 'qx = ' + plan.quat.x);
  assert.ok(Math.abs(plan.quat.y - 0.5) < 2e-3, 'qy = ' + plan.quat.y);
  assert.ok(Math.abs(plan.quat.w - Math.SQRT1_2) < 2e-3, 'qw = ' + plan.quat.w);
});

test('управляющий размер вне блока — не управляет ничем', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'size3d', uid: 110, name: 'Размер', pos: { x: 0, y: 0, z: 0 },
        body: { size: 100, len: 20, val: 100 },
      }),
    ],
  });
  assert.equal(drivingDimensionOwner(root, 110), null);
  assert.equal(planDrivingDimensionResize(root, { dimUid: 110, value: 150 }), null);
});

// ─────────────────────── НЕСКОЛЬКО СЕКУЩИХ ПЛОСКОСТЕЙ НА ОСЬ ───────────────────────
// Смысл (документация Базиса, sapr.ru/article/24789 и /25754):
//   • секущая плоскость — место «разрыва», в котором идёт растяжение/сжатие;
//   • плоскостей на ось может быть сколько угодно — они задают ЗОНЫ растяжения
//     и заморозки; их можно добавлять и удалять;
//   • вес плоскости = доля изменения размера: Δ_i = Δ·w_i/Σw.

test('набор плоскостей: Δ делится по весам, накопление смещения', () => {
  const set = makePlaneSet([{ pos: 150, weight: 1 }, { pos: 350, weight: 1 }], 100);
  assert.equal(set.planes.length, 2);
  assert.ok(Math.abs(set.planes[0].d - 50) < 1e-9, 'доля первой плоскости');
  assert.ok(Math.abs(set.planes[1].d - 50) < 1e-9, 'доля второй плоскости');
  assert.ok(Math.abs(set.planes[0].cum - 50) < 1e-9, 'накопленное смещение первой');
  assert.ok(Math.abs(set.planes[1].cum - 100) < 1e-9, 'накопленное смещение второй');
  assert.equal(shiftAt(set, 100), 0, 'до первой плоскости содержимое не двигается');
  assert.equal(shiftAt(set, 200), 50, 'между плоскостями — половина Δ');
  assert.equal(shiftAt(set, 400), 100, 'за обеими плоскостями — полное Δ');
  assert.equal(planeWeight(undefined), 1, 'вес по умолчанию — 1');
  assert.equal(planeWeight(0), 1, 'нулевой/битый вес ⇒ 1');
  assert.equal(planeWeight(3), 3);
});

test('две секущие плоскости: разрез раскрывается в плоскости, хвост едет как есть', () => {
  // Блок 0..500, плоскости X@150 и X@350 (вес 1 и 1) ⇒ Δ = +100 делится 50/50.
  // СЕМАНТИКА БАЗИСА (замер по эталону LMZHF673D1/-2): плоскость — РАЗРЕЗ,
  // в который ВСТАВЛЯЕТСЯ длина. Материал ПЕРЕД плоскостью неподвижен,
  // материал ЗА ней сдвинут на долю плоскости:
  //   [0;150) — на месте, [150;350) — на 50, [350;500] (хвост) — на 100.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 200, name: 'Блок',
        elastic: { planes: [{ axis: 0, pos: 150 }, { axis: 0, pos: 350 }] },
        children: [
          panel(201, 'Слева', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),      // 0..100
          panel(202, 'В середине', { x: 100, y: 0, z: 0 }, rect(0, 0, 200, 40)), // 100..300
          panel(203, 'Справа', { x: 400, y: 0, z: 0 }, rect(0, 0, 100, 40)),    // 400..500
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 200, axis: 0, delta: 100 });
  assert.ok(plan, 'план должен строиться');
  assert.equal(plan.planes.length, 2, 'обе плоскости в плане');
  // плоскость едет вместе с материалом за ней: первая — на свою долю, вторая — накопленную
  assert.equal(plan.planes[0].newPos, 200, 'плоскость 150 → 200');
  assert.equal(plan.planes[1].newPos, 450, 'плоскость 350 → 450');
  assert.ok(Math.abs(plan.planes[0].d - 50) < 1e-9, 'доля первой плоскости');
  assert.ok(Math.abs(plan.planes[1].d - 50) < 1e-9, 'доля второй плоскости');

  // хвост за обеими плоскостями: панель едет на полное Δ, контур не меняется
  assertVec(plan.shift.get('203'), [100, 0, 0], 1e-9, 'панель справа едет на Δ');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  assert.equal(block.elastic.planes[0].pos, 200);
  assert.equal(block.elastic.planes[1].pos, 450);
  // панель слева — целиком ПЕРЕД плоскостью ⇒ не тянется и не едет
  const left = contourBBox(block.children[0].panel.contour);
  assert.equal(left.x0, 0, 'ближний край на месте');
  assert.equal(left.x1, 100, 'панель перед плоскостью не тянется');
  // панель в середине пересекает первую плоскость ⇒ её дальняя часть едет на 50
  const mid = contourBBox(block.children[1].panel.contour);
  assert.ok(Math.abs(mid.x0) < 1e-6, 'ближний край на месте');
  assert.ok(Math.abs(mid.x1 - 250) < 1e-4, `средняя панель: ${mid.x1}`);
  assert.ok(Math.abs(block.children[1].pos.x - 100) < 1e-3,
    `начало средней панели перед плоскостью — не едет: ${block.children[1].pos.x}`);
  // панель справа уехала на Δ, её контур не изменился
  assert.equal(block.children[2].pos.x, 500, 'панель справа уехала на Δ');
  const right = contourBBox(block.children[2].panel.contour);
  assert.equal(right.x1 - right.x0, 100, 'жёсткий хвост: контур не тянется');
  // блок вырос ровно на Δ
  const bb = modelWorldBBox(root, 200);
  assert.ok(Math.abs(bb.min[0] - 0) < 1e-6, `X min = ${bb.min[0]}`);
  assert.ok(Math.abs(bb.max[0] - 600) < 1e-6, `X max = ${bb.max[0]}`);
});

test('веса плоскостей: 3 и 1 ⇒ доли 0,75 и 0,25 (пример из документации Базиса)', () => {
  // Документация Базиса: вес 12 у одной плоскости и 1 у четырёх ⇒ секция получает
  // 0,75·L, четыре остальные — по 0,0625·L. Здесь тот же механизм на двух плоскостях.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 210, name: 'Блок',
        elastic: { planes: [{ axis: 0, pos: 100, weight: 3 }, { axis: 0, pos: 300, weight: 1 }] },
        children: [
          panel(211, 'Пересекает первую', { x: 50, y: 0, z: 0 }, rect(0, 0, 100, 40)),   // 50..150
          panel(212, 'Пересекает вторую', { x: 200, y: 0, z: 0 }, rect(0, 0, 150, 40)), // 200..350
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 210, axis: 0, delta: 100 });
  assert.ok(plan);
  assert.ok(Math.abs(plan.planes[0].d - 75) < 1e-9, 'доля 3/4 · Δ');
  assert.ok(Math.abs(plan.planes[1].d - 25) < 1e-9, 'доля 1/4 · Δ');
  assert.equal(plan.planes[0].newPos, 175, 'плоскость едет на свою долю');
  assert.equal(plan.planes[1].newPos, 400, 'вторая — на накопленную (0,75 + 0,25)·Δ');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  // панель 211 пересекает первую плоскость (100): часть до 100 — на месте,
  // часть за ней — на долю плоскости (0,75·Δ = 75)
  const a = contourBBox(block.children[0].panel.contour);
  assert.equal(a.x0, 0, 'ближний край на месте');
  assert.ok(Math.abs(a.x1 - 175) < 1e-4, `панель у первой плоскости: ${a.x1}`);
  // панель 212 — её начало (200) уже за первой плоскостью ⇒ едет на 75;
  // часть за второй плоскостью (300) — ещё на 25
  const b = contourBBox(block.children[1].panel.contour);
  assert.ok(Math.abs(b.x0) < 1e-6, 'локальный контур не сдвинут (начало уехало)');
  assert.ok(Math.abs(b.x1 - 175) < 1e-4, `панель у второй плоскости: ${b.x1}`);
  assert.ok(Math.abs(block.children[1].pos.x - 275) < 1e-4,
    `начало панели уехало на долю первой плоскости: ${block.children[1].pos.x}`);
  // блок вырос ровно на Δ (содержимое было 50..350 ⇒ стало 50..450)
  const bb = modelWorldBBox(root, 210);
  assert.ok(Math.abs((bb.max[0] - bb.min[0]) - 400) < 1e-6, `размер блока = ${bb.max[0] - bb.min[0]}`);
});

test('вложенный блок со своими плоскостями делит Δ по своим весам', () => {
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 220, name: 'Внешний',
        elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'block', uid: 221, name: 'Вложенный',
            elastic: { planes: [{ axis: 0, pos: 50, weight: 1 }, { axis: 0, pos: 80, weight: 3 }] },
            children: [
              panel(222, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
            ],
          }),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 220, axis: 0, delta: 100 });
  assert.ok(plan);
  // внешний блок: одна плоскость ⇒ вся Δ
  assert.ok(Math.abs(plan.planes.find((p) => p.uid === 220).d - 100) < 1e-9);
  // вложенный: свои веса ⇒ доли 25 и 75
  const inner = plan.planes.filter((p) => p.uid === 221);
  assert.equal(inner.length, 2);
  assert.ok(Math.abs(inner[0].d - 25) < 1e-9, 'доля 1/4 · Δ');
  assert.ok(Math.abs(inner[1].d - 75) < 1e-9, 'доля 3/4 · Δ');
  // панель вложенного блока привязана к ЕГО плоскостям: пересекает обе (50 и 80)
  assert.ok(plan.scale.has('222'), 'панель растягивается по своим плоскостям');
});

test('вложенный блок ПЕРЕХВАТЫВАЕТ ресайз: плоскость предка внутри него не вставляет', () => {
  // Замер по эталону Базиса (LMZHF673D1/-2): узел при x=491 внутри вложенного
  // блока с плоскостью 473.7 сдвинулся на +100, хотя плоскость ПРЕДКА на 526.3
  // — правее него. Значит управляет ближайшая по дереву плоскость.
  //
  // Внешний блок: плоскость X@100. Вложенный блок (своя плоскость X@50).
  // Узел вложенного блока стоит на x=75 — он ЗА плоскостью предка (100),
  // но ПЕРЕД плоскостью вложенного (50) ⇒ не едет.
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 230, name: 'Внешний',
        elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          panel(231, 'Снаружи', { x: 150, y: 0, z: 0 }, rect(0, 0, 50, 40)),   // 150..200
          node({
            type: 'block', uid: 232, name: 'Вложенный',
            elastic: { planes: [{ axis: 0, pos: 50 }] },
            children: [
              panel(233, 'До плоскости', { x: 25, y: 0, z: 0 }, rect(0, 0, 50, 40)), // 25..75
              panel(234, 'За плоскостью', { x: 75, y: 0, z: 0 }, rect(0, 0, 50, 40)), // 75..125
            ],
          }),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 230, axis: 0, delta: 100 });
  assert.ok(plan);
  // узел снаружи (за плоскостью предка, своей плоскости нет) — едет на Δ
  assertVec(plan.shift.get('231'), [100, 0, 0], 1e-9, 'узел вне вложенного блока едет на Δ');
  // узел вложенного блока ПЕРЕД его плоскостью (50) ⇒ не едет, хотя плоскость
  // предка (100) — левее него
  assert.equal(plan.shift.has('233'), false, 'узел перед плоскостью вложенного блока не едет');
  // узел вложенного блока ЗА его плоскостью ⇒ едет на Δ (своя плоскость governs)
  assertVec(plan.shift.get('234'), [100, 0, 0], 1e-9, 'узел за плоскостью вложенного блока едет на Δ');
  // плоскость вложенного блока едет вместе со своим материалом
  const inner = plan.planes.find((p) => p.uid === 232);
  assert.equal(inner.newPos, 150, 'плоскость вложенного блока: 50 → 150');
});

test('мировые позиции плоскостей вложенного блока: рамка — СОБСТВЕННАЯ (баг рамки родителя)', () => {
  // Позиция плоскости задана в ЛСК ВЛАДЕЛЬЦА. Для вложенного блока его
  // собственная рамка начинается в его pos: мировая позиция плоскости =
  // pos владельца + локальная позиция. Раньше рамка бралась у РОДИТЕЛЯ —
  // плоскости вложенных блоков уезжали на позицию родителя (LMZHF673D1:
  // плоскость блока 292 читалась как 592 вместо 608).
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 240, name: 'Внешний',
        pos: { x: 0, y: 0, z: 0 },
        elastic: { planes: [{ axis: 0, pos: 100 }] },
        children: [
          node({
            type: 'block', uid: 241, name: 'Вложенный',
            pos: { x: 16, y: 760, z: 0 },
            elastic: { planes: [{ axis: 0, pos: 50 }] },
            children: [
              panel(242, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
            ],
          }),
        ],
      }),
    ],
  });

  const outer = modelElasticPlanes(root, 240);
  assert.equal(outer.length, 1);
  assert.equal(outer[0].axis, 0);
  assert.ok(Math.abs(outer[0].pos - 100) < 1e-9, `плоскость внешнего блока: ${outer[0].pos}`);

  const inner = modelElasticPlanes(root, 241);
  assert.equal(inner.length, 1);
  assert.equal(inner[0].axis, 0);
  assert.ok(Math.abs(inner[0].pos - 66) < 1e-9, `плоскость вложенного блока: ${inner[0].pos} (ждали 66)`);
  assert.equal(inner[0].localPos, 50, 'локальная позиция сохранена');
});

test('повёрнутый блок: плоскость обновляется НА МЕСТЕ (локальная ось ≠ мировая)', () => {
  // У повёрнутого блока локальная ось плоскости не совпадает с мировой ⇒
  // сопоставление «мировая позиция плана ↔ позиция в модели» не срабатывало:
  // плоскость не обновлялась, а в модель ДОБАВЛЯЛАСЬ лишняя (SU1586AR,
  // блок 326: плоскость Z@376.922 ⇒ +25 в локальной Z, без дублей).
  const qY90 = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };   // +90° вокруг Y
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 250, name: 'Повёрнутый',
        pos: { x: 100, y: 0, z: 0 },
        quat: qY90,
        elastic: { planes: [{ axis: 2, pos: 300 }] },   // локальная Z → мировая X
        children: [
          panel(251, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
          panel(252, 'Панель2', { x: 0, y: 0, z: 300 }, rect(0, 0, 100, 40)),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 250, axis: 0, delta: 25 });
  assert.ok(plan);
  assert.equal(plan.planes.length, 1);
  assert.equal(plan.planes[0].localAxis, 2, 'локальная ось плоскости — Z');
  applyElasticPlanModel(root, plan);

  const planes = root.children[0].elastic.planes;
  assert.equal(planes.length, 1, `плоскостей не добавилось: ${JSON.stringify(planes)}`);
  assert.ok(Math.abs(planes[0].pos - 325) < 1e-6, `локальная позиция плоскости: ${planes[0].pos}`);
});

test('СЖАТИЕ: плоскости остаются внутри блока и сохраняют порядок', () => {
  // блок 0..400 (панели 0..150 и 200..400), плоскости X@150 и X@350, Δ = −200
  // ⇒ доли −100 и −100
  // секции: [0;150] → 50 мм (коэф. 1/3), [150;350] → 100 мм (коэф. 0,5),
  // хвост [350;400] едет как есть на −200 ⇒ [150;200]
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 300, name: 'Блок',
        elastic: { planes: [{ axis: 0, pos: 150 }, { axis: 0, pos: 350 }] },
        children: [
          panel(301, 'Слева', { x: 0, y: 0, z: 0 }, rect(0, 0, 150, 40)),    // 0..150
          panel(302, 'В середине', { x: 200, y: 0, z: 0 }, rect(0, 0, 200, 40)), // 200..400
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 300, axis: 0, delta: -200 });
  assert.ok(plan);
  assert.equal(plan.planes[0].newPos, 50, 'первая плоскость: 150 − 100');
  assert.equal(plan.planes[1].newPos, 150, 'вторая плоскость: 350 − 200');
  assert.ok(plan.planes[0].newPos < plan.planes[1].newPos, 'порядок плоскостей сохранён');

  applyElasticPlanModel(root, plan);
  const block = root.children[0];
  const bb = modelWorldBBox(root, 300);
  assert.ok(Math.abs((bb.max[0] - bb.min[0]) - 200) < 1e-6,
    `размер блока после сжатия = ${bb.max[0] - bb.min[0]} (было 400, Δ = −200)`);
  // плоскости — внутри блока
  assert.ok(block.elastic.planes[0].pos >= bb.min[0] - 1e-6
    && block.elastic.planes[0].pos <= bb.max[0] + 1e-6, 'плоскость не вышла за блок');
  assert.ok(block.elastic.planes[1].pos >= block.elastic.planes[0].pos, 'порядок сохранён');
  // содержимое не «схлопнулось»: панель слева осталась ненулевой
  const left = contourBBox(block.children[0].panel.contour);
  assert.ok(left.x1 - left.x0 > 0, 'панель не схлопнулась');
});

test('СЖАТИЕ СИЛЬНЕЕ СЕКЦИИ: доля ограничена, блок не схлопывается', () => {
  // блок 0..100, плоскость X@10 (секция 10 мм) ⇒ сжатие на −95 ограничено
  // 95 % длины секции: секция ⇒ 0,5 мм, блок ��теряет только 9,5 мм
  const root = node({
    type: 'model', uid: 1, children: [
      node({
        type: 'block', uid: 310, name: 'Блок',
        elastic: { planes: [{ axis: 0, pos: 10 }] },
        children: [
          panel(311, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40)),
        ],
      }),
    ],
  });

  const plan = planElasticResizeModel(root, { blockUid: 310, axis: 0, delta: -95 });
  assert.ok(plan);
  assert.ok(plan.planes[0].d >= -9.5 - 1e-6, `доля ограничена: ${plan.planes[0].d}`);
  assert.ok(plan.planes[0].newPos >= 0, 'плоскость не ушла за ближнюю грань блока');

  applyElasticPlanModel(root, plan);
  const bb = modelWorldBBox(root, 310);
  assert.ok(bb.max[0] - bb.min[0] > 0, 'блок не схлопнулся');
  assert.ok(bb.max[0] - bb.min[0] >= 90 - 1e-6,
    `блок почти не сжался из-за короткой секции: ${bb.max[0] - bb.min[0]}`);
});


test('РЕСАЙЗ ПАНЕЛИ ПРИ ±90°: мировые сторона и delta переводятся в локальную СК', () => {
  // Контур живёт в локальных X/Y, а манипулятор передаёт мировые axis/side/delta.
  const check = ({ quat, axis, side, delta, expected0, expected1, label }) => {
    const p = panel(1, 'Повернутая', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40));
    p.quat = quat;
    const root = node({ type: 'model', uid: 100, children: [p] });
    const plan = planPanelResizeModel(root, { uid: 1, axis, delta, side });
    assert.ok(plan, `${label}: план построен`);
    applyElasticPlanModel(root, plan);
    const bb = contourBBox(root.children[0].panel.contour);
    assert.ok(Math.abs(bb.x0 - expected0) < 1e-6, `${label}: min=${bb.x0}`);
    assert.ok(Math.abs(bb.x1 - expected1) < 1e-6, `${label}: max=${bb.x1}`);
  };

  // −90° Z: local X → world −Y; local Y → world +X.
  check({ quat: qZm90, axis: 1, side: 0, delta: -50, expected0: 0, expected1: 150, label: '−90° max наружу' });
  check({ quat: qZm90, axis: 1, side: 1, delta: 50, expected0: -50, expected1: 100, label: '−90° min наружу' });
  check({ quat: qZm90, axis: 1, side: 0, delta: 50, expected0: 0, expected1: 50, label: '−90° max внутрь' });
  check({ quat: qZm90, axis: 1, side: 1, delta: -50, expected0: 50, expected1: 100, label: '−90° min внутрь' });
  // +90° Z: local X → world +Y — знак delta уже не инвертируется.
  check({ quat: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, axis: 1, side: 1, delta: 50, expected0: 0, expected1: 150, label: '+90° max наружу' });
});

test('РЕСАЙЗ ПАНЕЛИ ОТ ЦЕНТРА: обе грани едут симметрично (length = целевой габарит)', () => {
  const p = panel(1, 'Панель', { x: 0, y: 0, z: 0 }, rect(0, 0, 100, 40));
  const root = node({ type: 'model', uid: 100, children: [p] });
  const plan = planPanelResizeModel(root, { uid: 1, axis: 0, center: true, length: 150 });
  assert.ok(plan, 'план от центра построен');
  applyElasticPlanModel(root, plan);
  const bb = contourBBox(root.children[0].panel.contour);
  assert.ok(Math.abs(bb.x0 - -25) < 1e-6, `min=${bb.x0} (центр 50 сохранён)`);
  assert.ok(Math.abs(bb.x1 - 125) < 1e-6, `max=${bb.x1}`);
  assert.ok(Math.abs(bb.y0 - 0) < 1e-6 && Math.abs(bb.y1 - 40) < 1e-6, 'другая ось не тронута');
});
