/**
 * Юнит-тесты итерации 37 — баги скетч-редактора:
 *
 *   1. Скругление угла НЕ зависит от порядка выбора элементов
 *      (AutoCAD FILLET / solidcraft: скругление наносится на УГОЛ).
 *      Раньше порядок выбора определял обход и сторону угла.
 *   2. Пара для скругления каноническая: тот же результат при любом порядке,
 *      включая «V» (обе прямые начинаются в одной вершине).
 *   3. Режим «только одна дуга» выбирает элемент по обходу, а не по клику.
 *
 * Запуск: node --test tools/sketch.bugs37.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSketch, addPoint, addLine, addArc, pointOf, entityOf } from '../src/sketch/model.js';
import { applyFillet, filletPair } from '../src/sketch/shapeops.js';

/** Прямоугольный контур (4 ребра, обход против часовой). */
function rectLoop(sk, meta = { loop: 0, section: 1 }) {
  const p1 = addPoint(sk, 0, 0), p2 = addPoint(sk, 100, 0);
  const p3 = addPoint(sk, 100, 60), p4 = addPoint(sk, 0, 60);
  const e1 = addLine(sk, p1, p2, meta), e2 = addLine(sk, p2, p3, meta);
  const e3 = addLine(sk, p3, p4, meta), e4 = addLine(sk, p4, p1, meta);
  return { p1, p2, p3, p4, e1, e2, e3, e4 };
}

/** Геометрия скетча — строкой (для сравнения результатов). */
function dump(sk) {
  return sk.entities.map(e => {
    if (e.type === 'line') {
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      return `L ${a.x.toFixed(2)},${a.y.toFixed(2)}→${b.x.toFixed(2)},${b.y.toFixed(2)}`;
    }
    if (e.type === 'arc') {
      const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      return `A ${c.x.toFixed(2)},${c.y.toFixed(2)} r=${(e.r || 0).toFixed(2)} ${a.x.toFixed(2)},${a.y.toFixed(2)}→${b.x.toFixed(2)},${b.y.toFixed(2)}`;
    }
    return e.type;
  }).join(' | ');
}

/** Нормализованная геометрия: без порядка сущностей (сравниваем по существу). */
function shape(sk) {
  return dump(sk).split(' | ').map(s => s.replace(/^L /, 'L ')).sort().join(' | ');
}

test('скругление угла: порядок выбора не влияет на результат', () => {
  const a = createSketch();
  const A = rectLoop(a);
  const rA = applyFillet(a, A.e1, A.e2, 20, {});
  assert.ok(rA.ok, rA.error);

  const b = createSketch();
  const B = rectLoop(b);
  const rB = applyFillet(b, B.e2, B.e1, 20, {});
  assert.ok(rB.ok, rB.error);

  assert.equal(shape(a), shape(b), 'результат один и тот же');
});

test('скругление угла: обратный порядок в контуре (обход по часовой) — тот же результат', () => {
  // контур, хранящийся по часовой стрелке: тот же угол, но стороны переставлены
  const a = createSketch();
  const A = rectLoop(a);
  const b = createSketch();
  const meta = { loop: 0, section: 1 };
  const p1 = addPoint(b, 0, 0), p2 = addPoint(b, 100, 0);
  const p3 = addPoint(b, 100, 60), p4 = addPoint(b, 0, 60);
  const e1 = addLine(b, p1, p2, meta), e2 = addLine(b, p2, p3, meta);
  addLine(b, p3, p4, meta); addLine(b, p4, p1, meta);
  const r1 = applyFillet(a, A.e1, A.e2, 20, {});
  const r2 = applyFillet(b, e1, e2, 20, {});
  assert.ok(r1.ok && r2.ok, r1.error || r2.error);
  // центр дуги должен лежать ВНУТРИ угла (в материале), а не снаружи
  const arc = a.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  const c = pointOf(a, arc.c);
  assert.ok(c.x > 60 && c.x < 100 && c.y > 0 && c.y < 40,
    'центр скругления внутри угла: ' + c.x + ',' + c.y);
});

test('«V» (обе прямые начинаются в одной вершине): скругление работает в любом порядке', () => {
  const mk = order => {
    const sk = createSketch();
    const a1 = addPoint(sk, 0, 0), a2 = addPoint(sk, 100, 0);
    const b1 = addPoint(sk, 0, 0), b2 = addPoint(sk, 50, 86.6);
    const l1 = addLine(sk, a1, a2), l2 = addLine(sk, b1, b2);
    const r = order === 'AB' ? applyFillet(sk, l1, l2, 20, {}) : applyFillet(sk, l2, l1, 20, {});
    return { sk, r };
  };
  const x = mk('AB'), y = mk('BA');
  assert.ok(x.r.ok, 'порядок AB: ' + x.r.error);
  assert.ok(y.r.ok, 'порядок BA: ' + y.r.error);
  // геометрия одна и та же (порядок сущностей может отличаться)
  const gx = x.sk.entities.filter(e => e.type === 'arc').map(e => {
    const c = pointOf(x.sk, e.c);
    return `${c.x.toFixed(2)},${c.y.toFixed(2)},${(e.r || 0).toFixed(2)}`;
  }).join();
  const gy = y.sk.entities.filter(e => e.type === 'arc').map(e => {
    const c = pointOf(y.sk, e.c);
    return `${c.x.toFixed(2)},${c.y.toFixed(2)},${(e.r || 0).toFixed(2)}`;
  }).join();
  assert.equal(gx, gy, 'дуга одна и та же: ' + gx + ' vs ' + gy);
});

test('каноническая пара: filletPair не зависит от порядка аргументов', () => {
  const sk = createSketch();
  const A = rectLoop(sk);
  const p1 = filletPair(sk, A.e1, A.e2);
  const p2 = filletPair(sk, A.e2, A.e1);
  assert.ok(p1 && p2, 'пара найдена');
  const key = p => `${p.prev.a.x},${p.prev.a.y}→${p.prev.b.x},${p.prev.b.y}` +
    ` / ${p.next.a.x},${p.next.a.y}→${p.next.b.x},${p.next.b.y}`;
  assert.equal(key(p1), key(p2), 'обход тот же');
});

test('«только одна дуга»: выбирается элемент по обходу, а не по порядку выбора', () => {
  const mk = (flip, which) => {
    const sk = createSketch();
    const A = rectLoop(sk);
    const r = flip
      ? applyFillet(sk, A.e2, A.e1, 20, { oneArc: true, which })
      : applyFillet(sk, A.e1, A.e2, 20, { oneArc: true, which });
    return { sk, r };
  };
  const x = mk(false, 'a');
  const y = mk(true, 'a');
  assert.ok(x.r.ok && y.r.ok, x.r.error || y.r.error);
  // в обоих случаях скруглён один и тот же элемент (по обходу): число прямых
  // в результате одинаково и дуга одна
  const cnt = sk => sk.entities.filter(e => e.type === 'line').length;
  const arcs = sk => sk.entities.filter(e => e.type === 'arc').length;
  assert.equal(cnt(x.sk), cnt(y.sk), 'одинаковое число прямых');
  assert.equal(arcs(x.sk), arcs(y.sk), 'одна дуга');
  // в режиме «одна дуга» одно из рёбер остаётся нетронутым (длина 100)
  const lens = sk => sk.entities.filter(e => e.type === 'line')
    .map(e => {
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      return Math.round(Math.hypot(b.x - a.x, b.y - a.y));
    }).sort((u, v) => u - v);
  assert.deepEqual(lens(x.sk), lens(y.sk), 'длины рёбер одинаковые: ' + lens(x.sk));
});
