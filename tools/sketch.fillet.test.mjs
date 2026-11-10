/**
 * Юнит-тесты итерации 33: сопряжение — выбор стороны (внутрь/наружу) и режим
 * «только одна дуга» (БАЗИС §13.3.12).
 *
 * Сторона трактуется как развёртка дуги: «внутрь» — короткая (≤ 180°),
 * «наружу» — длинная (> 180°): у угла это внешнее (рефлексное) скругление
 * с центром СНАРУЖИ угла (AutoCAD FILLET в режиме Extend), у сопряжения двух
 * элементов — длинная дуга (AutoCAD «major arc»).
 *
 * Запуск: node --test tools/sketch.fillet.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSketch, addPoint, addLine, addCircle, entityOf, pointOf, arcAngles } from '../src/sketch/model.js';
import { filletCorner, filletBetweenPrims } from '../src/sketch/geom2d.js';
import { applyFillet, applyFilletBetween } from '../src/sketch/shapeops.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const DEG = Math.PI / 180;

/** Угол 90° с поворотом влево: вход (−100;0)→(0;0), выход (0;0)→(0;100). */
function cornerPrims() {
  return [
    { type: 'line', a: { x: -100, y: 0 }, b: { x: 0, y: 0 } },
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 0, y: 100 } }
  ];
}

/** Сцена из двух прямых с общей вершиной (в скетче). */
function cornerScene() {
  const sk = createSketch();
  const p1 = addPoint(sk, -100, 0), p2 = addPoint(sk, 0, 0), p3 = addPoint(sk, 0, 100);
  const l1 = addLine(sk, p1, p2);
  const l2 = addLine(sk, p2, p3);
  return { sk, l1, l2 };
}

test('сопряжение угла «внутрь»: короткая дуга, касание на самих элементах', () => {
  const [prev, next] = cornerPrims();
  const f = filletCorner(prev, next, 5, { side: 'in' });
  assert.ok(f, 'скругление построено');
  assert.ok(Math.abs(f.sweep) <= Math.PI + 1e-9,
    'развёртка короткая (≤180°): ' + (f.sweep / DEG).toFixed(1) + '°');
  assert.ok(near(f.r, 5, 1e-9), 'радиус = 5');
  // центр — внутри угла (слева сверху от вершины)
  assert.ok(f.c.x < 0 && f.c.y > 0, 'центр внутри угла: ' + JSON.stringify(f.c));
  // касание лежит НА отрезках: t1 — на входе (x ≤ 0), t2 — на выходе (y ≥ 0)
  assert.ok(f.t1.x <= 0 && near(f.t1.y, 0, 1e-6), 't1 на входном отрезке: ' + JSON.stringify(f.t1));
  assert.ok(f.t2.y >= 0 && near(f.t2.x, 0, 1e-6), 't2 на выходном отрезке: ' + JSON.stringify(f.t2));
});

test('сопряжение угла «наружу»: длинная дуга, центр СНАРУЖИ угла', () => {
  const [prev, next] = cornerPrims();
  const f = filletCorner(prev, next, 5, { side: 'out' });
  assert.ok(f, 'скругление построено');
  assert.ok(Math.abs(f.sweep) > Math.PI - 1e-9,
    'развёртка длинная (>180°): ' + (f.sweep / DEG).toFixed(1) + '°');
  assert.ok(near(Math.abs(f.sweep), 270 * DEG, 1e-6),
    'внешнее скругление угла 90° = 270°: ' + (f.sweep / DEG).toFixed(1) + '°');
  // центр — снаружи угла (справа снизу от вершины)
  assert.ok(f.c.x > 0 && f.c.y < 0, 'центр снаружи угла: ' + JSON.stringify(f.c));
  // касание — ЗА вершиной: элементы продлеваются до точки касания
  assert.ok(f.t1.x > 0, 't1 за вершиной (вход продлён): ' + JSON.stringify(f.t1));
  assert.ok(f.t2.y < 0, 't2 за вершиной (выход продлён): ' + JSON.stringify(f.t2));
});

test('сопряжение двух элементов: сторона «наружу» даёт длинную дугу', () => {
  const pa = { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };
  const pb = { type: 'circle', c: { x: 50, y: 40 }, r: 30 };
  const inn = filletBetweenPrims(pa, pb, 10, { side: 'in' });
  const out = filletBetweenPrims(pa, pb, 10, { side: 'out' });
  assert.ok(inn && out, 'оба решения построены');
  assert.ok(Math.abs(inn.sweep) <= Math.PI + 1e-9,
    '«внутрь» — короткая дуга: ' + (inn.sweep / DEG).toFixed(1) + '°');
  assert.ok(Math.abs(out.sweep) > Math.PI - 1e-9,
    '«наружу» — длинная дуга: ' + (out.sweep / DEG).toFixed(1) + '°');
  // та же окружность и те же точки касания — отличается только обход
  assert.ok(near(out.c.x, inn.c.x, 1e-9) && near(out.c.y, inn.c.y, 1e-9), 'центр тот же');
  assert.ok(near(out.t1.x, inn.t1.x, 1e-9) && near(out.t2.y, inn.t2.y, 1e-9), 'касание то же');
});

test('applyFillet: обычный режим — подрезаются оба элемента', () => {
  const { sk, l1, l2 } = cornerScene();
  const res = applyFillet(sk, l1, l2, 5, { side: 'in' });
  assert.ok(res.ok, 'сопряжение построено: ' + (res.error || ''));
  assert.equal(sk.entities.length, 3, 'два отрезка + дуга: ' + sk.entities.length);
  assert.equal(entityOf(sk, l1), undefined, 'исходный первый отрезок удалён');
  assert.equal(entityOf(sk, l2), undefined, 'исходный второй отрезок удалён');
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
});

test('applyFillet: «только одна дуга» — второй элемент не подрезается', () => {
  const { sk, l1, l2 } = cornerScene();
  const res = applyFillet(sk, l1, l2, 5, { side: 'in', oneArc: true, which: 'a' });
  assert.ok(res.ok, 'сопряжение построено: ' + (res.error || ''));
  assert.equal(entityOf(sk, l1), undefined, 'выбранный (первый) элемент удалён');
  const keep = entityOf(sk, l2);
  assert.ok(keep, 'второй элемент остался на месте');
  const a = pointOf(sk, keep.p1), b = pointOf(sk, keep.p2);
  assert.ok(near(a.x, 0, 1e-6) && near(a.y, 0, 1e-6) && near(b.y, 100, 1e-6),
    'второй элемент НЕ подрезан: ' + JSON.stringify([a, b]));
  assert.equal(sk.entities.length, 3, 'подрезанный отрезок + дуга + исходный второй: ' + sk.entities.length);
});

test('applyFillet: «только одна дуга» — можно сопрячь второй элемент', () => {
  const { sk, l1, l2 } = cornerScene();
  const res = applyFillet(sk, l1, l2, 5, { side: 'in', oneArc: true, which: 'b' });
  assert.ok(res.ok, 'сопряжение построено: ' + (res.error || ''));
  assert.equal(entityOf(sk, l2), undefined, 'выбранный (второй) элемент удалён');
  const keep = entityOf(sk, l1);
  assert.ok(keep, 'первый элемент остался на месте');
  const a = pointOf(sk, keep.p1), b = pointOf(sk, keep.p2);
  assert.ok(near(a.x, -100, 1e-6) && near(b.x, 0, 1e-6) && near(b.y, 0, 1e-6),
    'первый элемент НЕ подрезан: ' + JSON.stringify([a, b]));
});

test('applyFillet «наружу»: в модели — дуга с развёрткой 270°', () => {
  const { sk, l1, l2 } = cornerScene();
  const res = applyFillet(sk, l1, l2, 5, { side: 'out' });
  assert.ok(res.ok, 'сопряжение построено: ' + (res.error || ''));
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  const ang = arcAngles(sk, arc);
  const sweep = ang.a2 - ang.a1;
  assert.ok(Math.abs(Math.abs(sweep) - 270 * DEG) < 1e-6,
    'развёртка 270°: ' + (sweep / DEG).toFixed(1) + '°');
  // элементы продлены до точки касания: первый отрезок кончается за вершиной
  const lines = sk.entities.filter(e => e.type === 'line');
  const ends = lines.map(e => pointOf(sk, e.p2)).filter(Boolean);
  assert.ok(ends.some(p => p.x > 0), 'входной элемент продлён за вершину');
});

test('applyFilletBetween: сторона «наружу» — длинная дуга', () => {
  const sk = createSketch();
  const a1 = addPoint(sk, 0, 0), a2 = addPoint(sk, 100, 0);
  const l1 = addLine(sk, a1, a2);
  const c = addPoint(sk, 50, 40);
  const circ = addCircle(sk, c, 30);
  const res = applyFilletBetween(sk, l1, circ, 10, { side: 'out' });
  assert.ok(res.ok, 'сопряжение построено: ' + (res.error || ''));
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  const ang = arcAngles(sk, arc);
  assert.ok(Math.abs(ang.a2 - ang.a1) > Math.PI - 1e-9,
    'развёртка длинная: ' + ((ang.a2 - ang.a1) / DEG).toFixed(1) + '°');
});
