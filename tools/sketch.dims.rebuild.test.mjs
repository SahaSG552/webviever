/**
 * Итерация 28 — «размеры перестраиваются под изменения».
 *
 * Проверяем главное правило пользователя: правка ГЕОМЕТРИИ тянет размер за
 * собой (значение, подпись, положение размерной линии), а правка САМОГО
 * размера по-прежнему ведёт геометрию (параметричность не сломана).
 */
import { createSketch, addPoint, addLine, addCircle, addArc, pointOf, entityOf, dimConstraint } from '../src/sketch/model.js';
import { makeLinearDim, makeRadiusDim, makeAngleDim, setDimValue, measureDim, rebuildDims, dimConstraintIds } from '../src/sketch/dims.js';
import { solve } from '../src/sketch/solver.js';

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

/* ---------- размер перестраивается под геометрию ---------- */

test('размер: перенос узла тянет значение и подпись за собой', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  assert(r.ok, 'размер построен');
  // узел увеличили
  pointOf(sk, b).x = 150;
  rebuildDims(sk, { follow: true });
  eq(r.dim.value, 150, 'значение пересчитано');
  eq(r.dim.text, '150', 'подпись пересчитана');
  eq(r.dim.measured, 150, 'измерение');
  const c = dimConstraint(sk, r.dim);
  eq(c.value, 150, 'ограничение размера пересчитано');
});

test('размер: размерная линия сохраняет отступ и следует за геометрией', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'aligned', at: { x: 50, y: 20 } });
  // отрезок повернули вертикально: b -> (0,100)
  pointOf(sk, b).x = 0; pointOf(sk, b).y = 100;
  rebuildDims(sk, { follow: true });
  const at = r.dim.at;
  // середина отрезка (0,50), нормаль (-1,0), отступ 20 => линия на x = -20
  near(at.x, -20, 1e-6, 'размерная линия параллельна отрезку на том же отступе');
  near(at.y, 50, 1e-6, 'размерная линия по середине');
});

test('размер: отступ линейного размера по оси сохраняется', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x', at: { x: 50, y: -20 } });
  pointOf(sk, b).x = 150;
  rebuildDims(sk, { follow: true });
  near(r.dim.at.y, -20, 1e-6, 'высота размерной линии не изменилась');
  near(r.dim.at.x, 75, 1e-6, 'размерная линия по середине измеренного');
});

/* ---------- размер не мешает правке геометрии ---------- */

test('размер: ограничение размера снимается на время правки геометрии', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  makeLinearDim(sk, a, b, { axis: 'x' });
  pointOf(sk, b).x = 150;
  const res = solve(sk, { exclude: dimConstraintIds(sk) });
  assert(res.ok, 'расчёт без ограничения размера');
  near(pointOf(res.sketch, b).x, 150, 1e-6, 'точка осталась там, куда её перенесли');
  // без исключения размер держит РАССТОЯНИЕ (пару точек решатель двигает по
  // манifold — как в реальном редакторе, где «stay» держит остальные точки)
  const res2 = solve(sk);
  const pa = pointOf(res2.sketch, a), pb = pointOf(res2.sketch, b);
  near(Math.hypot(pb.x - pa.x, pb.y - pa.y), 100, 1e-3, 'без исключения размер держит размер');
});

test('размер: перенос узла в редакторе больше не блокируется размером', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  makeLinearDim(sk, a, b, { axis: 'x' });
  pointOf(sk, b).x = 150;
  const res = solve(sk, { exclude: dimConstraintIds(sk) });
  assert(res.ok && res.residual < 1e-6, 'конфликта нет: ' + res.residual);
});

/* ---------- правка размера по-прежнему ведёт геометрию ---------- */

test('размер: правка значения размера двигает геометрию (параметричность)', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  setDimValue(sk, r.dim.id, 250);
  // «stay» — как в редакторе: остальные точки остаются на месте
  const res = solve(sk, { exclude: null, stay: { [a]: { x: 0, y: 0 } } });
  assert(res.ok, 'расчёт');
  const pa = pointOf(res.sketch, a), pb = pointOf(res.sketch, b);
  near(Math.hypot(pb.x - pa.x, pb.y - pa.y), 250, 1e-3, 'расстояние подстроилось под размер');
  near(pa.x, 0, 1e-3, 'первая точка осталась на месте');
  rebuildDims(res.sketch, { follow: false });
  eq(res.sketch.dims[0].value, 250, 'заданное значение сохранено');
});

/* ---------- радиус, диаметр, угол ---------- */

test('размер: радиус дуги измеряется по точкам (solidcraft)', () => {
  const sk = createSketch();
  const c = addPoint(sk, 0, 0), p1 = addPoint(sk, 30, 0), p2 = addPoint(sk, 0, 30);
  const e = addArc(sk, c, p1, p2, 30, true);
  const r = makeRadiusDim(sk, e, { kind: 'radius' });
  assert(r.ok, 'радиусный размер построен');
  near(measureDim(sk, r.dim), 30, 1e-6, 'радиус дуги = |c − p1|');
  rebuildDims(sk, { follow: true });
  eq(r.dim.text, 'R30', 'подпись радиуса');
});

test('размер: угловой перестраивается (градусы в подписи, радианы в ограничении)', () => {
  const sk = createSketch();
  const a1 = addPoint(sk, 0, 0), a2 = addPoint(sk, 100, 0);
  const b1 = addPoint(sk, 0, 0), b2 = addPoint(sk, 0, 100);
  const e1 = addLine(sk, a1, a2), e2 = addLine(sk, b1, b2);
  const r = makeAngleDim(sk, e1, e2);
  assert(r.ok, 'угловой размер построен');
  eq(r.dim.value, 90, 'угол 90°');
  // второй отрезок наклонён на 45°
  pointOf(sk, b2).x = 50; pointOf(sk, b2).y = 50;
  rebuildDims(sk, { follow: true });
  near(r.dim.value, 45, 1e-6, 'угол пересчитан');
  eq(r.dim.text, '45°', 'подпись угла');
  const c = dimConstraint(sk, r.dim);
  near(c.value, Math.PI / 4, 1e-9, 'ограничение в радианах');
});

test('размер: диаметр перестраивается', () => {
  const sk = createSketch();
  const c = addPoint(sk, 0, 0);
  const e = addCircle(sk, c, 12);
  const r = makeRadiusDim(sk, e, { kind: 'diameter' });
  entityOf(sk, e).r = 20;
  rebuildDims(sk, { follow: true });
  eq(r.dim.value, 40, 'диаметр пересчитан');
  assert(/^[Ø⌀]40$/.test(r.dim.text), 'надпись диаметра: ' + r.dim.text);
});

/* ---------- выражения ---------- */

test('размер: выражение — источник истины, перестройка его не трогает', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  r.dim.expr = 'Ширина';
  pointOf(sk, b).x = 150;
  rebuildDims(sk, { follow: true });
  eq(r.dim.value, 100, 'значение размера по выражению не перезаписано');
  eq(r.dim.measured, 150, 'измерение всё равно посчитано');
});

/* ---------- битые ссылки ---------- */

test('размер: исчезнувшая геометрия не роняет перестройку', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  addLine(sk, a, b);
  const r = makeLinearDim(sk, a, b, { axis: 'x' });
  sk.points = sk.points.filter(p => p.id !== b);   // точка исчезла
  const out = rebuildDims(sk, { follow: true });
  eq(out.broken.length, 1, 'размер помечен битым');
  eq(out.changed, 0, 'битый размер не перестроен');
});

console.log('\nsketch.dims.rebuild: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
