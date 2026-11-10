// Тесты решателя ограничений.
//
// ВНИМАНИЕ: файл перезаписан в итерации 13 (при правке перетаскивания узлов
// прежний экземпляр был заменён целиком). Прежнее покрытие (жёсткие ограничения,
// DOF, конфликты, согласованность дуги) восстановлено ниже и дополнено
// проверками нового режима перетаскивания: drag / stay / holdRadius / fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { solve } from '../src/sketch/solver.js';

const P = M.P, E = M.E;
const pt = (sk, id) => M.pointOf(sk, id);
const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;

/* ------------------------- жёсткие ограничения ------------------------- */

test('решатель: горизонтальность выравнивает концы отрезка', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 30);
  const l = M.addLine(sk, a, b, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'horizontal', refs: [E(l)] }];
  const r = solve(sk);
  assert.ok(r.ok, 'решение найдено');
  assert.ok(near(pt(r.sketch, a).y, pt(r.sketch, b).y), 'концы на одной высоте');
});

test('решатель: вертикальность выравнивает концы отрезка', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 30, 100);
  const l = M.addLine(sk, a, b, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'vertical', refs: [E(l)] }];
  const r = solve(sk);
  assert.ok(r.ok);
  assert.ok(near(pt(r.sketch, a).x, pt(r.sketch, b).x), 'конты на одной вертикали');
});

test('решатель: совпадение точек', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 25, 17);
  sk.constraints = [{ id: 1, type: 'coincident', refs: [P(a), P(b)] }];
  const r = solve(sk);
  assert.ok(r.ok);
  assert.ok(near(pt(r.sketch, a).x, pt(r.sketch, b).x) && near(pt(r.sketch, a).y, pt(r.sketch, b).y));
});

test('решатель: расстояние между точками', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0);
  sk.constraints = [{ id: 1, type: 'distancePP', refs: [P(a), P(b)], value: 50 }];
  const r = solve(sk);
  assert.ok(r.ok);
  const A = pt(r.sketch, a), B = pt(r.sketch, b);
  assert.ok(near(Math.hypot(A.x - B.x, A.y - B.y), 50, 1e-3), 'расстояние 50');
});

test('решатель: длина отрезка', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0);
  const l = M.addLine(sk, a, b, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'length', refs: [E(l)], value: 77 }];
  const r = solve(sk);
  assert.ok(r.ok);
  const A = pt(r.sketch, a), B = pt(r.sketch, b);
  assert.ok(near(Math.hypot(A.x - B.x, A.y - B.y), 77, 1e-3));
});

test('решатель: радиус окружности и число степеней свободы', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const circle = M.addCircle(sk, c, 10, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'radius', refs: [E(circle)], value: 25 }];
  const r = solve(sk);
  assert.ok(r.ok);
  assert.ok(near(M.entityOf(r.sketch, circle).r, 25, 1e-3), 'радиус 25');
  assert.equal(typeof r.dof, 'number', 'DOF считается');
});

test('решатель: точка на прямой', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, a, b, { loop: 0 });
  const p = M.addPoint(sk, 20, 40);
  sk.constraints = [{ id: 1, type: 'pointOnLine', refs: [P(p), E(l)] }];
  const r = solve(sk);
  assert.ok(r.ok);
  // точка легла на прямую (сама прямая при этом могла сдвинуться)
  const A = pt(r.sketch, a), B = pt(r.sketch, b), Pn = pt(r.sketch, p);
  const cross = Math.abs((B.x - A.x) * (Pn.y - A.y) - (B.y - A.y) * (Pn.x - A.x));
  assert.ok(cross < 1e-3, 'точка на прямой, расстояние ' + cross);
});

test('решатель: перпендикулярность', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const c = M.addPoint(sk, 50, 0), d = M.addPoint(sk, 90, 20);
  const l1 = M.addLine(sk, a, b, { loop: 0 });
  const l2 = M.addLine(sk, c, d, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'perpendicular', refs: [E(l1), E(l2)] }];
  const r = solve(sk);
  assert.ok(r.ok);
  const A = pt(r.sketch, a), B = pt(r.sketch, b), C = pt(r.sketch, c), D = pt(r.sketch, d);
  const v1 = { x: B.x - A.x, y: B.y - A.y }, v2 = { x: D.x - C.x, y: D.y - C.y };
  assert.ok(near(v1.x * v2.x + v1.y * v2.y, 0, 1e-2), 'отрезки перпендикулярны');
});

test('решатель: конфликт ограничений не теряется молча', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0);
  sk.constraints = [
    { id: 1, type: 'distancePP', refs: [P(a), P(b)], value: 50 },
    { id: 2, type: 'distancePP', refs: [P(a), P(b)], value: 20 }
  ];
  const r = solve(sk);
  assert.ok(!r.ok, 'конфликт зафиксирован');
  assert.ok(r.conflicts.length > 0, 'указаны конфликтующие ограничения');
});

test('решатель: радиус дуги согласован с её концами', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0), p2 = M.addPoint(sk, 0, 50);
  const arc = M.addArc(sk, c, p1, p2, 50, true, { loop: 0 });
  const r = solve(sk);
  assert.ok(r.ok);
  const e = M.entityOf(r.sketch, arc);
  const C = pt(r.sketch, c), A = pt(r.sketch, p1), B = pt(r.sketch, p2);
  assert.ok(near(Math.hypot(A.x - C.x, A.y - C.y), e.r, 1e-3), '|p1-c| = r');
  assert.ok(near(Math.hypot(B.x - C.x, B.y - C.y), e.r, 1e-3), '|p2-c| = r');
});

/* --------------------- перетаскивание (итерация 13) --------------------- */

test('перетаскивание точки тянет только её', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const c = M.addPoint(sk, 100, 100);
  M.addLine(sk, a, b, { loop: 0 });
  M.addLine(sk, b, c, { loop: 0 });
  const r = solve(sk, { drag: [{ id: a, x: 40, y: 25 }] });
  assert.ok(r.ok, 'решение без конфликтов');
  const A = pt(r.sketch, a), B = pt(r.sketch, b), C = pt(r.sketch, c);
  assert.ok(Math.hypot(A.x - 40, A.y - 25) < 1e-3, 'точка дошла до цели: ' + A.x + ',' + A.y);
  assert.equal(B.x, 100); assert.equal(B.y, 0);
  assert.equal(C.x, 100); assert.equal(C.y, 100);
});

test('«остаться на месте»: другие точки не уезжают', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const c = M.addPoint(sk, 100, 100);
  M.addLine(sk, a, b, { loop: 0 });
  M.addLine(sk, b, c, { loop: 0 });
  const stay = {};
  for (const p of sk.points) if (p.id !== a) stay[p.id] = { x: p.x, y: p.y };
  const r = solve(sk, { stay, drag: [{ id: a, x: 10, y: 10 }], holdRadius: new Set() });
  const A = pt(r.sketch, a), B = pt(r.sketch, b);
  assert.ok(Math.hypot(A.x - 10, A.y - 10) < 1e-3, 'точка на цели');
  assert.ok(Math.hypot(B.x - 100, B.y) < 1e-6, 'соседняя точка на месте');
});

test('жёсткая фиксация: точку решатель не двигает', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  const r = solve(sk, { fixed: { [a]: { x: 33, y: 44 } } });
  const A = pt(r.sketch, a);
  assert.equal(A.x, 33); assert.equal(A.y, 44);
});

test('перенос конца дуги: конец тянется за курсором, оба конца на одной окружности (solidcraft)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0), p2 = M.addPoint(sk, 0, 50);
  const arc = M.addArc(sk, c, p1, p2, 50, true, { loop: 0 });
  const r = solve(sk, {
    drag: [{ id: p1, x: 70, y: 10 }],
    stay: { [c]: { x: 0, y: 0 }, [p2]: { x: 0, y: 50 } }
  });
  assert.ok(r.ok, 'решение найдено');
  const ent = M.entityOf(r.sketch, arc);
  const A = pt(r.sketch, p1), B = pt(r.sketch, p2), C = pt(r.sketch, c);
  const r1 = Math.hypot(A.x - C.x, A.y - C.y);
  const r2 = Math.hypot(B.x - C.x, B.y - C.y);
  // solidcraft: у дуги своего радиуса нет — оба конца на одной окружности
  assert.ok(near(r1, r2, 1e-4), 'оба конца на одной окружности: ' + r1 + ' / ' + r2);
  // конец дошёл до курсора (раньше радиус «запирал» конец на окружности)
  assert.ok(Math.hypot(A.x - 70, A.y - 10) < 0.05, 'конец под курсором');
  // радиус выводится из точек
  assert.ok(near(ent.r, r1, 1e-6), 'радиус = |c − p1|');
});

test('дуга с касанием: перенос конца не ломает касание (solidcraft)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 30, 0), p2 = M.addPoint(sk, 0, 30);
  const arc = M.addArc(sk, c, p1, p2, 30, true, { loop: 0 });
  const a = M.addPoint(sk, -50, 30), b = M.addPoint(sk, 50, 30);
  const line = M.addLine(sk, a, b, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'tangentLineCircle', refs: [E(line), E(arc)] }];
  const r = solve(sk, {
    drag: [{ id: a, x: -70, y: 55 }],
    stay: { [b]: { x: 50, y: 30 } }
  });
  assert.ok(r.ok, 'решение найдено: ' + r.conflicts.join(','));
  const A = pt(r.sketch, a), B = pt(r.sketch, b);
  const d = Math.hypot(B.x - A.x, B.y - A.y);
  // касание: расстояние от центра дуги до прямой = радиусу
  const cen = pt(r.sketch, c);
  const dist = Math.abs((B.x - A.x) * (cen.y - A.y) - (B.y - A.y) * (cen.x - A.x)) / d;
  const rad = Math.hypot(pt(r.sketch, p1).x - cen.x, pt(r.sketch, p1).y - cen.y);
  assert.ok(near(dist, rad, 1e-3), 'касание держится: ' + dist + ' / ' + rad);
});

test('линия, касательная к окружности: перенос конца не ломает окружность', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const circle = M.addCircle(sk, c, 30, { loop: 0 });
  // касательная по верхней точке окружности (y = 30)
  const a = M.addPoint(sk, -50, 30), b = M.addPoint(sk, 50, 30);
  const line = M.addLine(sk, a, b, { loop: 0 });
  sk.constraints = [{ id: 1, type: 'tangentLineCircle', refs: [E(line), E(circle)] }];
  const r0 = M.entityOf(sk, circle).r;
  const r = solve(sk, {
    holdRadius: new Set([circle]),
    drag: [{ id: a, x: -70, y: 55 }],
    stay: { [b]: { x: 50, y: 30 }, [c]: { x: 0, y: 0 } }
  });
  assert.ok(r.ok, 'решение найдено, остаток ' + r.residual);
  const ent = M.entityOf(r.sketch, circle);
  assert.ok(near(ent.r, r0, 1e-3), 'радиус окружности не изменился: ' + ent.r);
  // касательность держится: расстояние от центра до прямой = радиусу
  const A = pt(r.sketch, a), B = pt(r.sketch, b), C = pt(r.sketch, c);
  const dx = B.x - A.x, dy = B.y - A.y;
  const dist = Math.abs(dx * (C.y - A.y) - dy * (C.x - A.x)) / Math.hypot(dx, dy);
  assert.ok(near(dist, ent.r, 1e-2), 'касательность держится: расстояние ' + dist + ', r=' + ent.r);
});
