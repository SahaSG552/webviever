/**
 * Юнит-тест итерации 22: «паз следует за гранью» (БАЗИС: паз задан
 * относительно грани детали).
 *
 * Проверяются правила:
 *  · якорь: траектория паза, лежащая на ребре контура, привязывается к нему;
 *  · правка грани тянет за собой траекторию паза (сдвиг, поворот, укорачивание);
 *  · траекторию, которую правили руками, не перепривязываем;
 *  · паз, не лежащий на грани (выборка внутри панели), не трогаем;
 *  · исчезновение грани не удаляет паз (неразрушающе), а сообщает об отвязке.
 *
 * Данные — реальная деталь MEBCOM1245 (uid 577): контур-прямоугольник и паз
 * «Четверть 4х10», траектория которого совпадает с левым ребром.
 *
 * Запуск:  node --test tools/sketch.groove.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorCuts, remapGrooves, edgeTransform } from '../src/sketch/grooveanchor.js';

const L = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

/** Контур детали 577 (левое ребро — индекс 3). */
const contour = () => ({
  ccw: false,
  elems: [
    L(0, 2, 582, 2),
    L(582, 2, 582, 2608),
    L(582, 2608, 0, 2608),
    L(0, 2608, 0, 2)
  ]
});

/** Паз «Четверть 4х10»: траектория = левое ребро, сечение — локальное. */
const cuts = () => ([{
  name: 'Четверть 4х10', sign: 'Ч4х12', w: 4, d: 12, type: 0, front: 1,
  traj: { ccw: true, elems: [L(0, 2608, 0, 2)] },
  prof: { ccw: false, elems: [L(0, 16, 4, 16), L(4, 16, 4, 4), L(4, 4, 0, 4), L(0, 4, 0, 16)] }
}]);

const near = (a, b, tol = 0.01) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

/** Расстояние от точки до отрезка (для проверки «лежит на ребре»). */
function distToSeg(p, e) {
  const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p.x - e.p1.x) * dx + (p.y - e.p1.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (e.p1.x + t * dx), p.y - (e.p1.y + t * dy));
}

test('якорь: траектория паза привязывается к ребру контура', () => {
  const c = contour();
  const a = anchorCuts(cuts(), c, ['e1', 'e2', 'e3', 'e4']);
  assert.ok(a.has(0), 'якорь найден');
  const seg = a.get(0)[0];
  assert.ok(seg, 'якорь сегмента найден');
  assert.equal(seg.ei, 3, 'это левое ребро (индекс 3)');
  assert.equal(seg.eid, 'e4', 'id источника ребра сохранён');
  assert.ok(Math.abs(seg.ta) < 1e-9 && Math.abs(seg.tb - 1) < 1e-9,
    'параметры вдоль ребра: ' + seg.ta + '..' + seg.tb);
});

test('якорь: паз внутри панели (выборка) не привязывается к грани', () => {
  const c = contour();
  const cs = [{ name: 'Выборка', traj: { ccw: true, elems: [L(100, 100, 400, 100)] }, prof: { ccw: true, elems: [] } }];
  const a = anchorCuts(cs, c, []);
  assert.equal(a.size, 0, 'якоря нет');
});

test('перепривязка: сдвиг грани тянет за собой траекторию паза', () => {
  const oldC = contour();
  const cs = cuts();
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  // левое ребро уехало на +30 мм по X
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(30, 2608, 30, 2);
  const panel = { cuts: JSON.parse(JSON.stringify(cs)) };
  const r = remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e4'], cs);
  assert.equal(r.moved, 1, 'паз перепривязан');
  const t = panel.cuts[0].traj.elems[0];
  assert.ok(near(t.p1, { x: 30, y: 2608 }) && near(t.p2, { x: 30, y: 2 }),
    'траектория паза на новом ребре: ' + JSON.stringify(t));
});

test('перепривязка: поворот грани поворачивает траекторию паза', () => {
  const oldC = contour();
  const cs = cuts();
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  // левое ребро стало наклонным: верхний конец уехал на +30 по X
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(30, 2608, 0, 2);
  const panel = { cuts: JSON.parse(JSON.stringify(cs)) };
  remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e4'], cs);
  const t = panel.cuts[0].traj.elems[0];
  assert.ok(distToSeg(t.p1, newC.elems[3]) < 0.01, 'начало паза на новом ребре');
  assert.ok(distToSeg(t.p2, newC.elems[3]) < 0.01, 'конец паза на новом ребре');
});

test('перепривязка: укороченная грань укорачивает и паз', () => {
  const oldC = contour();
  const cs = cuts();
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  // низ ребра отрезан: (0;2500) вместо (0;2608)
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(0, 2500, 0, 2);
  const panel = { cuts: JSON.parse(JSON.stringify(cs)) };
  remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e4'], cs);
  const t = panel.cuts[0].traj.elems[0];
  assert.ok(near(t.p1, { x: 0, y: 2500 }, 0.5), 'начало паза — на новом конце ребра: ' + JSON.stringify(t.p1));
  assert.ok(near(t.p2, { x: 0, y: 2 }, 0.5), 'конец паза на месте');
});

test('перепривязка: паз на части ребра едет вместе с гранью', () => {
  const oldC = contour();
  const cs = [{
    name: 'Четверть 4х10',
    traj: { ccw: true, elems: [L(0, 2000, 0, 600)] },
    prof: { ccw: true, elems: [] }
  }];
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  assert.ok(a.get(0)[0], 'якорь частичного паза найден');
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(30, 2608, 30, 2);
  const panel = { cuts: JSON.parse(JSON.stringify(cs)) };
  const r = remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e4'], cs);
  assert.equal(r.moved, 1, 'паз перепривязан');
  const t = panel.cuts[0].traj.elems[0];
  assert.ok(distToSeg(t.p1, newC.elems[3]) < 0.01, 'начало паза на новом ребре');
  assert.ok(distToSeg(t.p2, newC.elems[3]) < 0.01, 'конец паза на новом ребре');
  assert.ok(Math.abs((t.p1.y - t.p2.y) - 1400) < 1, 'длина паза сохранилась');
});

test('перепривязка: траекторию, правленную руками, не трогаем', () => {
  const oldC = contour();
  const cs = cuts();
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(30, 2608, 30, 2);
  // пользователь увёл паз в сторону — траектория не совпадает со старой
  const moved = JSON.parse(JSON.stringify(cs));
  moved[0].traj.elems[0] = L(10, 2608, 10, 2);
  const panel = { cuts: JSON.parse(JSON.stringify(moved)) };
  const r = remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e4'], cs);
  assert.equal(r.moved, 0, 'паз не перепривязан');
  assert.ok(near(panel.cuts[0].traj.elems[0].p1, { x: 10, y: 2608 }), 'паз остался там, куда его поставили');
});

test('перепривязка: исчезновение грани не удаляет паз (сообщаем об отвязке)', () => {
  const oldC = contour();
  const cs = cuts();
  const a = anchorCuts(cs, oldC, ['e1', 'e2', 'e3', 'e4']);
  // новое ребро — другое (грань переделали): у него другой id источника
  const newC = { ccw: false, elems: oldC.elems.map(e => ({ ...e })) };
  newC.elems[3] = L(100, 100, 100, 200);
  const panel = { cuts: JSON.parse(JSON.stringify(cs)) };
  const r = remapGrooves(panel, a, newC, ['e1', 'e2', 'e3', 'e5'], cs);
  assert.equal(r.moved, 0, 'паз не перепривязан');
  assert.equal(panel.cuts.length, 1, 'паз на месте');
  assert.ok(near(panel.cuts[0].traj.elems[0].p1, { x: 0, y: 2608 }), 'траектория не поехала');
});

test('подобие ребра: прямая → прямая (сдвиг + поворот + масштаб)', () => {
  const T = edgeTransform(L(0, 0, 100, 0), L(10, 5, 10, 205));
  assert.ok(T, 'преобразование построено');
  const p = T({ x: 100, y: 0 });
  assert.ok(near(p, { x: 10, y: 205 }, 1e-6), 'конец старого ребра → конец нового: ' + JSON.stringify(p));
});
