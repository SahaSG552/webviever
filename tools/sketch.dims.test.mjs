/**
 * Тесты параметричных размеров, тангенциального сопряжения, обрезки по границе
 * и пересчёта кромок (итерация 6 — CAD-ядро 2D-редактора).
 */
import { createSketch, addPoint, addLine, addCircle, addArc, entityOf, pointOf, removeEntity } from '../src/sketch/model.js';
import { makeLinearDim, makeRadiusDim, makeAngleDim, dimChain, setDimValue, DIM_TYPES } from '../src/sketch/dims.js';
import { filletBetweenLines } from '../src/sketch/geom2d.js';
import { applyFilletBetween } from '../src/sketch/shapeops.js';
import { trimByBoundary } from '../src/sketch/interactions.js';
import { refreshButts, sketchWithoutOps } from '../src/sketch/bazis.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + ' :: ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'условие не выполнено'); }
function eq(a, b, msg) {
  if (a !== b) throw new Error((msg || 'не равно') + `: ${a} != ${b}`);
}
function near(a, b, tol, msg) {
  if (Math.abs(a - b) > tol) throw new Error((msg || 'не близко') + `: ${a} != ${b}`);
}

/* ---------------- размеры ---------------- */

test('размер: линейный по оси X — управляющее ограничение', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  assert(r.ok, 'размер построен');
  eq(r.dim.value, 100, 'значение');
  eq(sk.constraints.length, 2, 'выравнивание + расстояние');
  eq(sk.constraints[1].type, 'distancePP', 'управляющее ограничение');
  eq(sk.constraints[1].value, 100, 'значение ограничения');
  eq(sk.dims.length, 1, 'размер в списке');
});

test('размер: смена значения меняет ограничение (параметричность)', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  const res = setDimValue(sk, r.dim.id, 250);
  assert(res.ok, 'значение задано');
  eq(sk.constraints[1].value, 250, 'ограничение обновлено');
  eq(r.dim.value, 250, 'значение размера обновлено');
  eq(r.dim.text, '250', 'надпись');
});

test('размер: радиус и диаметр', () => {
  const sk = createSketch();
  const c = addPoint(sk, 0, 0);
  const e = addCircle(sk, c, 12);
  const r1 = makeRadiusDim(sk, e, { kind: 'radius' });
  assert(r1.ok, 'радиус построен');
  eq(r1.dim.text, 'R12', 'надпись радиуса');
  eq(sk.constraints[0].type, 'radius', 'ограничение радиуса');
  const r2 = makeRadiusDim(sk, e, { kind: 'diameter', value: 30 });
  assert(r2.ok, 'диаметр построен');
  // знак диаметра: в проекте встречаются оба написания (Ø / ⌀) — принимаем любой
  assert(/^[Ø⌀]30$/.test(r2.dim.text), 'надпись диаметра: ' + r2.dim.text);
  eq(sk.constraints[1].type, 'diameter', 'ограничение диаметра');
  eq(sk.constraints[1].value, 30, 'значение диаметра');
});

test('размер: угловой', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 0, 0), p4 = addPoint(sk, 0, 100);
  const e1 = addLine(sk, p1, p2), e2 = addLine(sk, p3, p4);
  const r = makeAngleDim(sk, e1, e2, {});
  assert(r.ok, 'угол построен');
  near(r.dim.value, 90, 0.01, 'угол 90°');
  eq(r.dim.text, '90°', 'надпись');
  eq(sk.constraints[0].type, 'angle', 'ограничение угла');
});

test('размер: цепочка последовательная и от базы', () => {
  const sk = createSketch();
  const p = [0, 1, 2, 3].map(i => addPoint(sk, i * 100, 0));
  const r = dimChain(sk, p, { mode: 'chain', axis: 'x', offset: 20 });
  assert(r.ok, 'цепочка построена');
  eq(r.dims.length, 3, 'звеньев в последовательной цепочке');
  const r2 = dimChain(sk, p, { mode: 'base', axis: 'x', offset: 20 });
  assert(r2.ok, 'цепочка от базы построена');
  // 3 звена + размеры от базы (до 2-й и 3-й точки)
  eq(r2.dims.length, 3 + 2, 'звенья + размеры от базы');
  eq(r2.dims[3].p1, p[0], 'размер от базы начинается в базе');
});

test('размер: список типов содержит пять видов', () => {
  eq(Object.keys(DIM_TYPES).length, 5, 'видов размеров');
  assert(DIM_TYPES.linear && DIM_TYPES.radius && DIM_TYPES.diameter && DIM_TYPES.angle, 'состав');
});

test('размер: параметричный размер переживает удаление посторонней геометрии', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const c = addPoint(sk, 200, 0), d = addPoint(sk, 300, 0);
  const other = addLine(sk, c, d);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  assert(r.ok, 'размер построен');
  removeEntity(sk, other);                       // правка геометрии рядом
  eq(sk.dims.length, 1, 'размер уцелел');
  const res = setDimValue(sk, r.dim.id, 180);
  assert(res.ok, 'значение меняется');
  eq(sk.constraints.find(c => c.type === 'distancePP').value, 180, 'ограничение обновлено');
});

test('размер: параметричный размер исчезает, если его геометрия удалена', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  const e = addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  assert(r.ok, 'размер построен');
  removeEntity(sk, e);
  eq(sk.dims.length, 0, 'размер без геометрии удалён');
});

test('размер: sketchWithoutOps сохраняет параметричный размер и его ограничение', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  assert(r.ok, 'размер построен');
  const out = sketchWithoutOps(sk);
  eq(out.dims.length, 1, 'размер сохранён');
  const res = setDimValue(out, r.dim.id, 321);
  assert(res.ok, 'значение меняется после сборки');
  eq(out.constraints.find(c => c.type === 'distancePP').value, 321, 'ограничение обновлено');
});

/* ---------------- тангенциальное сопряжение ---------------- */

test('сопряжение двух отрезков: дуга касается обоих', () => {
  const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };
  const c = { x: 100, y: 100 }, d = { x: 100, y: 0 };
  const f = filletBetweenLines({ type: 'line', a, b }, { type: 'line', a: c, b: d }, 10);
  assert(f, 'сопряжение построено');
  near(f.r, 10, 1e-9, 'радиус');
  // центр на расстоянии r от обеих прямых
  near(Math.abs(f.c.y), 10, 1e-6, 'расстояние до горизонтали');
  near(Math.abs(f.c.x - 100), 10, 1e-6, 'расстояние до вертикали');
  // точка касания на первой прямой
  near(f.t1.y, 0, 1e-6, 'касание на первой прямой');
});

test('сопряжение: параллельные отрезки не сопрягаются', () => {
  const f = filletBetweenLines(
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 0, y: 50 }, b: { x: 100, y: 50 } }, 10);
  assert(!f, 'параллельные — отказ');
});

test('сопряжение двух элементов в скетче: отрезки заменены дугой', () => {
  const sk = createSketch();
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 100, 0), p4 = addPoint(sk, 100, 100);
  const e1 = addLine(sk, p1, p2), e2 = addLine(sk, p3, p4);
  const res = applyFilletBetween(sk, e1, e2, 10);
  assert(res.ok, 'сопряжение применено: ' + (res.error || ''));
  const arcs = sk.entities.filter(e => e.type === 'arc');
  eq(arcs.length, 1, 'появилась дуга');
  eq(sk.entities.filter(e => e.type === 'line').length, 2, 'осталось два отрезка');
  const arc = arcs[0];
  const c = pointOf(sk, arc.c);
  near(Math.abs(c.x - 100), 10, 1e-6, 'центр на расстоянии r от вертикали');
  near(Math.abs(c.y), 10, 1e-6, 'центр на расстоянии r от горизонтали');
});

/* ---------------- обрезка по границе ---------------- */

test('обрезка по границе: остаётся часть, содержащая указанную точку', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  const c = addPoint(sk, 50, -50), d = addPoint(sk, 50, 50);
  const e1 = addLine(sk, a, b);      // пересекаемая (y=0)
  const e2 = addLine(sk, c, d);      // граница (вертикаль x=50)
  const out = trimByBoundary(sk, e1, e2, { x: 20, y: 0 });
  assert(out, 'обрезка выполнена');
  const lines = out.entities.filter(e => e.type === 'line');
  eq(lines.length, 2, 'осталось два отрезка (граница + укороченный)');
  const xs = lines.flatMap(l => [pointOf(out, l.p1).x, pointOf(out, l.p2).x]);
  const kept = Math.max(...xs.filter(x => x < 60));
  near(kept, 50, 1e-6, 'обрезка по границе x=50');
});

/* ---------------- кромки ---------------- */

test('кромки: длина уточняется по новому контуру, лишние удаляются', () => {
  const panel = {
    butts: [
      { elem: 0, len: 582, mat: 'A' },
      { elem: 1, len: 2606, mat: 'B' },
      { elem: 5, len: 100, mat: 'C' }        // элемента 5 уже нет
    ]
  };
  const contour = {
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
      { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 600 } }
    ]
  };
  const r = refreshButts(panel, contour);
  eq(r.changed, 2, 'уточнено кромок');
  eq(r.dropped, 1, 'удалено кромок');
  eq(panel.butts.length, 2, 'осталось кромок');
  eq(panel.butts[0].len, 400, 'длина кромки по новому контуру');
});

test('кромки: после правки контура кромка перепривязывается на новый элемент', () => {
  // старый контур: три стороны; кромка на третьей стороне (elem 2)
  const oldContour = {
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 200, y: 0 } },
      { t: 'line', p1: { x: 200, y: 0 }, p2: { x: 400, y: 0 } },
      { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 600 } }
    ]
  };
  const panel = {
    contour: oldContour,
    butts: [{ elem: 2, len: 600, mat: 'A' }, { elem: 0, len: 200, mat: 'B' }]
  };
  // обрезали первую сторону — элементов стало 2, третья сторона теперь elem 1
  const contour = {
    elems: [
      { t: 'line', p1: { x: 200, y: 0 }, p2: { x: 400, y: 0 } },
      { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 600 } }
    ]
  };
  const r = refreshButts(panel, contour, oldContour);
  eq(r.dropped, 1, 'кромка с удалённой стороной снята');
  eq(panel.butts.length, 1, 'осталась одна кромка');
  eq(panel.butts[0].elem, 1, 'кромка перепривязана на новый индекс элемента');
  eq(panel.butts[0].len, 600, 'длина кромки — по новому элементу');
});

console.log('\n' + (failed ? 'FAIL' : 'ok') + ': ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
