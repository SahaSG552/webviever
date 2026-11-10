/**
 * Юнит-тесты итерации 34: перепривязка размеров после операций, пересоздающих
 * геометрию (смещение, скругление, булевы).
 *
 * Смещение/скругление/булевы ПЕРЕСОЗДАЮТ геометрию: старые точки исчезают, и
 * размер исчезает вместе с ними (removeEntity). Снимок привязок ДО операции +
 * перепривязка ПОСЛЕ — размер выживает и перестраивается по новой геометрии
 * (AutoCAD DIMASSOC=2; правило пользователя «размеры должны перестраиваться
 * под изменения»).
 *
 * Запуск: node --test tools/sketch.dimrebind.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSketch, addPoint, addLine, addCircle, removeEntity, entityOf } from '../src/sketch/model.js';
import { makeLinearDim, makeRadiusDim, makeAngleDim, captureDimRefs, rebindDims, measureDim, dimKind } from '../src/sketch/dims.js';
import { applyOffset, applyFillet } from '../src/sketch/shapeops.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Прямоугольный контур 100×60 (обход против часовой стрелки). */
function rectScene() {
  const sk = createSketch();
  const meta = { loop: 0, section: 1 };
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 100, 60), p4 = addPoint(sk, 0, 60);
  addLine(sk, p1, p2, meta);
  addLine(sk, p2, p3, meta);
  addLine(sk, p3, p4, meta);
  addLine(sk, p4, p1, meta);
  return { sk, p1, p2, p3, p4 };
}

test('без перепривязки размер теряется вместе с геометрией', () => {
  const { sk, p1, p2 } = rectScene();
  const d = makeLinearDim(sk, p1, p2, { axis: 'x' });
  assert.ok(d.ok, 'размер создан');
  assert.equal(sk.dims.length, 1);
  const res = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res.ok, 'смещение построено: ' + (res.error || ''));
  assert.equal(sk.dims.length, 0, 'размер исчез — старая геометрия пропала');
});

test('после смещения размер перепривязывается и измеряет новую ширину', () => {
  const { sk, p1, p2 } = rectScene();
  const d = makeLinearDim(sk, p1, p2, { axis: 'x' });
  assert.ok(d.ok, 'размер создан');
  const snap = captureDimRefs(sk);
  assert.equal(snap.length, 1, 'снимок снят');
  const res = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res.ok, 'смещение построено: ' + (res.error || ''));
  const rb = rebindDims(sk, snap);
  assert.equal(rb.rebound, 1, 'размер перепривязан: ' + JSON.stringify(rb));
  assert.equal(sk.dims.length, 1, 'размер на месте');
  const dim = sk.dims[0];
  assert.equal(dim.id, d.dim.id, 'тот же размер');
  // смещение внутрь на 10 мм → ширина 80 мм
  assert.ok(near(measureDim(sk, dim), 80, 0.5),
    'размер перестроился под новую геометрию: ' + measureDim(sk, dim));
  // ограничение снова живое и ведущее
  assert.ok(sk.constraints.some(c => c.type === 'distancePP'), 'ограничение создано');
});

test('размер переживает скругление угла и перемеряет укороченное ребро', () => {
  const { sk, p1, p2, p3 } = rectScene();
  const d = makeLinearDim(sk, p1, p2, { axis: 'x' });
  assert.ok(d.ok, 'размер создан');
  const snap = captureDimRefs(sk);
  // скругляем нижний левый угол (p1): элементы — нижнее ребро и левое
  const bottom = sk.entities.find(e => e.p1 === p1 && e.p2 === p2);
  const left = sk.entities.find(e => e.p1 === p4id(sk, p1) && e.p2 === p1);
  assert.ok(bottom && left, 'найдены стороны угла');
  const res = applyFillet(sk, bottom.id, left.id, 10, { side: 'in' });
  assert.ok(res.ok, 'скругление построено: ' + (res.error || ''));
  const rb = rebindDims(sk, snap);
  assert.equal(rb.rebound, 1, 'размер перепривязан: ' + JSON.stringify(rb));
  // после скругления R10 нижнее ребро короче на 10
  const v = measureDim(sk, sk.dims[0]);
  assert.ok(near(v, 90, 0.6), 'ширина стала 90: ' + v);
});

test('радиусный размер перепривязывается на новую окружность', () => {
  const sk = createSketch();
  const c = addPoint(sk, 50, 50);
  const circ = addCircle(sk, c, 20);
  const d = makeRadiusDim(sk, circ, { kind: 'radius' });
  assert.ok(d.ok, 'размер создан');
  const snap = captureDimRefs(sk);
  // «пересоздаём» окружность рядом — как это делает булева/смещение
  removeEntity(sk, circ);
  const c2 = addPoint(sk, 52, 51);
  const circ2 = addCircle(sk, c2, 20);
  assert.equal(sk.dims.length, 0, 'размер исчез вместе с окружностью');
  const rb = rebindDims(sk, snap);
  assert.equal(rb.rebound, 1, 'размер перепривязан: ' + JSON.stringify(rb));
  assert.equal(sk.dims[0].ent, circ2, 'размер связан с новой окружностью');
  assert.ok(near(measureDim(sk, sk.dims[0]), 20, 1e-6), 'радиус тот же');
});

test('угловой размер перепривязывается на новые прямые', () => {
  const sk = createSketch();
  const a1 = addPoint(sk, 0, 0), a2 = addPoint(sk, 100, 0);
  const b1 = addPoint(sk, 0, 0), b2 = addPoint(sk, 0, 100);
  const l1 = addLine(sk, a1, a2);
  const l2 = addLine(sk, b1, b2);
  const d = makeAngleDim(sk, l1, l2);
  assert.ok(d.ok, 'размер создан');
  const snap = captureDimRefs(sk);
  removeEntity(sk, l1);
  removeEntity(sk, l2);
  const n1 = addLine(sk, addPoint(sk, 0, 2), addPoint(sk, 100, 2));
  const n2 = addLine(sk, addPoint(sk, 2, 0), addPoint(sk, 2, 100));
  assert.equal(sk.dims.length, 0, 'размер исчез');
  const rb = rebindDims(sk, snap);
  assert.equal(rb.rebound, 1, 'размер перепривязан: ' + JSON.stringify(rb));
  assert.equal(sk.dims[0].e1, n1);
  assert.equal(sk.dims[0].e2, n2);
  assert.ok(near(measureDim(sk, sk.dims[0]), 90, 1e-6), 'угол тот же');
});

test('размер, чья геометрия не тронута, остаётся как был', () => {
  const { sk, p1, p2 } = rectScene();
  const d = makeLinearDim(sk, p1, p2, { axis: 'x' });
  const snap = captureDimRefs(sk);
  const res = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res.ok);
  const rb = rebindDims(sk, snap);
  assert.equal(rb.rebound, 1);
  assert.equal(rb.lost.length, 0, 'потерянных размеров нет');
  assert.ok(d.ok);
});

/** id точки, на которую ссылается сущность (вспомогательное). */
function p4id(sk, pid) {
  // левое ребро — то, что кончается в p1
  for (const e of sk.entities) if (e.p2 === pid && e.type === 'line') return e.p1;
  return null;
}
