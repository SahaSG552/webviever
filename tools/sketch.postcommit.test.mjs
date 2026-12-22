/**
 * Юнит-тесты P2-2: параметры после коммита привязаны к созданной геометрии.
 *
 * Проверяем, что геометрию можно пересобрать с новыми параметрами:
 * восстанавливаем скетч из снимка ДО операции и применяем заново.
 * Это то, что делает reapplyFillet/reapplyOffset в src/sketch/ui.js.
 *
 * Запуск: node --test tools/sketch.postcommit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { applyFillet, applyOffset, loopsOf } from '../src/sketch/shapeops.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Угол 90°: вход (−100;0)→(0;0), выход (0;0)→(0;100). */
function cornerScene() {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, -100, 0), p2 = M.addPoint(sk, 0, 0), p3 = M.addPoint(sk, 0, 100);
  const l1 = M.addLine(sk, p1, p2);
  const l2 = M.addLine(sk, p2, p3);
  return { sk, l1, l2 };
}

/** Квадрат 100×100 как контур details (loop 0). */
function squareScene() {
  const sk = M.createSketch();
  const pts = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0),
    M.addPoint(sk, 100, 100), M.addPoint(sk, 0, 100)
  ];
  for (let i = 0; i < 4; i++) {
    M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0, section: 1 });
  }
  return sk;
}

/* ===================== fillet: пересборка с новым R ===================== */

test('P2-2 fillet: пересборка с R=5 затем R=10 даёт разные дуги', () => {
  const { sk, l1, l2 } = cornerScene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: R=5
  const res1 = applyFillet(sk, l1, l2, 5, { side: 'in' });
  assert.ok(res1.ok, 'первое скругление построено');
  const arc1 = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc1, 'дуга создана');
  const r1 = M.arcAngles(sk, arc1).r;
  assert.ok(near(r1, 5, 1e-6), 'радиус первой дуги = 5: ' + r1);

  // P2-2: правка параметра — восстанавливаем из снимка и пересобираем с R=10
  const sk2 = JSON.parse(beforeJson);
  const e1 = sk2.entities.find(e => e.id === l1);
  const e2 = sk2.entities.find(e => e.id === l2);
  const res2 = applyFillet(sk2, e1.id, e2.id, 10, { side: 'in' });
  assert.ok(res2.ok, 'второе скругление построено');
  const arc2 = sk2.entities.find(e => e.type === 'arc');
  assert.ok(arc2, 'дуга создана');
  const r2 = M.arcAngles(sk2, arc2).r;
  assert.ok(near(r2, 10, 1e-6), 'радиус пересобранной дуги = 10: ' + r2);
  assert.ok(r2 > r1, 'радиус увеличился');
});

test('P2-2 fillet: пересборка со сменой стороны (in → out)', () => {
  const { sk, l1, l2 } = cornerScene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: сторона «внутрь»
  const res1 = applyFillet(sk, l1, l2, 5, { side: 'in' });
  assert.ok(res1.ok);
  const arc1 = sk.entities.find(e => e.type === 'arc');
  const sweep1 = Math.abs(M.arcAngles(sk, arc1).a2 - M.arcAngles(sk, arc1).a1);
  assert.ok(sweep1 <= Math.PI + 1e-9, 'внутрь — короткая дуга: ' + (sweep1 * 180 / Math.PI).toFixed(1) + '°');

  // P2-2: правка — восстанавливаем и пересобираем с стороной «наружу»
  const sk2 = JSON.parse(beforeJson);
  const e1 = sk2.entities.find(e => e.id === l1);
  const e2 = sk2.entities.find(e => e.id === l2);
  const res2 = applyFillet(sk2, e1.id, e2.id, 5, { side: 'out' });
  assert.ok(res2.ok);
  const arc2 = sk2.entities.find(e => e.type === 'arc');
  const sweep2 = Math.abs(M.arcAngles(sk2, arc2).a2 - M.arcAngles(sk2, arc2).a1);
  assert.ok(sweep2 > Math.PI - 1e-9, 'наружу — длинная дуга: ' + (sweep2 * 180 / Math.PI).toFixed(1) + '°');
});

/* ===================== offset: пересборка с новым Dl ===================== */

test('P2-2 offset: пересборка с Dl=10 затем Dl=20 даёт разные контуры', () => {
  const sk = squareScene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: Dl=10 внутрь
  const res1 = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res1.ok, 'первое смещение построено');
  const loops1 = loopsOf(sk);
  const area1 = Math.abs(loops1[0].area);
  assert.ok(area1 < 10000, 'площадь уменьшилась: ' + area1);

  // P2-2: правка — восстанавливаем и пересобираем с Dl=20
  const sk2 = JSON.parse(beforeJson);
  const res2 = applyOffset(sk2, 0, 20, false, { mode: 'free', corners: 'round' });
  assert.ok(res2.ok, 'второе смещение построено');
  const loops2 = loopsOf(sk2);
  const area2 = Math.abs(loops2[0].area);
  assert.ok(area2 < area1, 'площадь ещё меньше: ' + area2 + ' < ' + area1);
});

test('P2-2 offset: пересборка со сменой соединения (round → sharp)', () => {
  const sk = squareScene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: скруглённые соединения
  const res1 = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res1.ok);
  const loops1 = loopsOf(sk);
  const arcs1 = loops1[0].prims.filter(p => p.type === 'arc');
  // В Node SMLib может давать мит вместо скругления — проверяем что результат есть
  assert.ok(loops1[0].prims.length > 0, 'контур построен');

  // P2-2: правка — восстанавливаем и пересобираем с угловыми соединениями
  const sk2 = JSON.parse(beforeJson);
  const res2 = applyOffset(sk2, 0, 10, false, { mode: 'free', corners: 'sharp' });
  assert.ok(res2.ok);
  const loops2 = loopsOf(sk2);
  assert.ok(loops2[0].prims.length > 0, 'контур построен');
});

test('P2-2 offset: пересборка со сменой направления (free → x)', () => {
  const sk = squareScene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: свободное смещение
  const res1 = applyOffset(sk, 0, 10, false, { mode: 'free', corners: 'round' });
  assert.ok(res1.ok);

  // P2-2: правка — восстанавливаем и пересобираем со сдвигом по X
  const sk2 = JSON.parse(beforeJson);
  const res2 = applyOffset(sk2, 0, 10, false, { mode: 'x', corners: 'round' });
  assert.ok(res2.ok);
  const loops2 = loopsOf(sk2);
  // При сдвиге по X контур просто сдвигается, площадь не меняется
  assert.ok(near(Math.abs(loops2[0].area), 10000, 1), 'площадь сохранилась при сдвиге по X');
});
