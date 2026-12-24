/**
 * Юнит-тесты P2-трансформов: параметры после коммита привязаны к геометрии
 * (docs/agents/2d-tool-audit.md gap #7, часть move/rotate + mirror/copy/
 * scale/pattern — легаси-путь ui.js, НЕ сессионный ui/sessions.js).
 *
 * Проверяем контракт, который реализует ui.js (commitMove/commitModify
 * записывают снимок скетча ДО операции + параметры коммита в state
 * .moveCommitted/.modCommitted; правка поля панели вызывает reapplyMove/
 * reapplyMod — восстановление из снимка и повторное применение):
 * геометрию можно пересобрать с новыми параметрами из снимка ДО операции.
 *
 * Трансформация точек move/rotate — одни и те же pure-хелперы, что в
 * живом предпросмотре (MOD.translatePoints/MOD.rotatePoints), поэтому
 * предпросмотр и пересборка не расходятся.
 *
 * Запуск: node --test tools/sketch.transform-postcommit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import * as MOD from '../src/sketch/modify.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Отрезок (0;0)→(100;0) + окружность в (200;0) r=10. */
function scene() {
  const sk = M.createSketch();
  const l = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0));
  const c = M.addCircle(sk, M.addPoint(sk, 200, 0), 10);
  return { sk, l, c };
}

/** Исходные координаты точек сущностей (снимок для предпросмотра/реapply). */
function capturePts(sk, ids) {
  const out = [];
  const seen = new Set();
  for (const id of ids) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (seen.has(pid)) continue;
      seen.add(pid);
      const p = M.pointOf(sk, pid);
      if (p) out.push({ id: pid, x: p.x, y: p.y });
    }
  }
  return out;
}

/** Координаты точки сущности после всех манипуляций. */
function entPts(sk, id) {
  const e = M.entityOf(sk, id);
  return M.entityPoints(e).map(pid => {
    const p = M.pointOf(sk, pid);
    return { x: p.x, y: p.y };
  });
}

/* ============ move: пересборка с новым Dx,Dy из снимка ДО операции ============ */

test('P2-t1: translatePoints — сдвиг точек + fixPoint-ограничения (код reapplyMove)', () => {
  const { sk, l } = scene();
  const pts = capturePts(sk, [l]);
  const extra = MOD.translatePoints(sk, pts, 30, 40);
  assert.equal(extra.length, 2, 'по одному fixPoint на точку');
  assert.equal(extra[0].type, 'fixPoint');
  assert.deepEqual(extra[0].at, { x: 30, y: 40 });
  assert.deepEqual(entPts(sk, l), [{ x: 30, y: 40 }, { x: 130, y: 40 }]);
});

test('P2-t2: move — пересборка с Dx,Dy=30,40 затем Dx,Dy=-10,5 даёт разные позиции', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);          // снимок ДО операции (commitMove)
  const pts = capturePts(sk, [l]);

  // Первый «коммит»: Dx=30, Dy=40 (previewMove + weld + solveNow в ui.js)
  MOD.translatePoints(sk, pts, 30, 40);
  assert.deepEqual(entPts(sk, l), [{ x: 30, y: 40 }, { x: 130, y: 40 }]);

  // P2: правка параметра — восстанавливаем из снимка и пересобираем с (-10;5)
  const sk2 = JSON.parse(beforeJson);
  const pts2 = capturePts(sk2, [l]);              // те же id после JSON round-trip
  assert.deepEqual(pts2, pts, 'id точек сохранились в снимке');
  MOD.translatePoints(sk2, pts2, -10, 5);
  assert.deepEqual(entPts(sk2, l), [{ x: -10, y: 5 }, { x: 90, y: 5 }]);
});

/* ============ rotate: пересборка с новым Fi из снимка ДО операции ============ */

test('P2-t3: rotatePoints — поворот на 90° вокруг базовой точки', () => {
  const { sk, l } = scene();
  const pts = capturePts(sk, [l]);
  const extra = MOD.rotatePoints(sk, pts, { x: 0, y: 0 }, 90);
  assert.equal(extra.length, 2);
  const [a, b] = entPts(sk, l);
  assert.ok(near(a.x, 0) && near(a.y, 0), 'точка на центре не двигается');
  assert.ok(near(b.x, 0) && near(b.y, 100), 'конец (100;0) → (0;100)');
});

test('P2-t4: rotate — пересборка с Fi=90 затем Fi=180 даёт разные позиции', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);
  const pts = capturePts(sk, [l]);
  const base = { x: 0, y: 0 };

  MOD.rotatePoints(sk, pts, base, 90);            // первый «коммит»: Fi=90
  let [, b] = entPts(sk, l);
  assert.ok(near(b.x, 0) && near(b.y, 100));

  // P2: правка угла — восстанавливаем и пересобираем с Fi=180
  const sk2 = JSON.parse(beforeJson);
  MOD.rotatePoints(sk2, capturePts(sk2, [l]), base, 180);
  [, b] = entPts(sk2, l);
  assert.ok(near(b.x, -100) && near(b.y, 0), 'конец (100;0) → (-100;0)');
});

/* ============ Rhino Rotate: опорный вектор и дельта угла ============ */

test('P2-r1: rotationDeltaDeg считает угол относительно опорного вектора', () => {
  const base = { x: 0, y: 0 };
  assert.equal(MOD.rotationDeltaDeg(base, { x: 100, y: 0 }, { x: 0, y: 100 }), 90);
  assert.equal(MOD.rotationDeltaDeg(base, { x: 0, y: 100 }, { x: 100, y: 0 }), -90);
});

test('P2-r2: rotationDeltaDeg нормализует угол при переходе через ±180°', () => {
  const base = { x: 0, y: 0 };
  const reference = { x: Math.cos(170 * Math.PI / 180), y: Math.sin(170 * Math.PI / 180) };
  const point = { x: Math.cos(-170 * Math.PI / 180), y: Math.sin(-170 * Math.PI / 180) };
  assert.ok(near(MOD.rotationDeltaDeg(base, reference, point), 20, 1e-9));
});

test('P2-r3: rotationDeltaDeg отклоняет нулевые векторы', () => {
  const base = { x: 0, y: 0 };
  assert.equal(MOD.rotationDeltaDeg(base, base, { x: 1, y: 0 }), null);
  assert.equal(MOD.rotationDeltaDeg(base, { x: 1, y: 0 }, base), null);
  assert.equal(MOD.rotationDeltaDeg(base, null, { x: 1, y: 0 }), null);
});

test('P2-r4: дельта от опорного вектора используется тем же rotatePoints, что и коммит', () => {
  const { sk, l } = scene();
  const base = { x: 0, y: 0 };
  const reference = { x: 100, y: 0 };
  const point = { x: 0, y: 100 };
  const delta = MOD.rotationDeltaDeg(base, reference, point);
  MOD.rotatePoints(sk, capturePts(sk, [l]), base, delta);
  const [, b] = entPts(sk, l);
  assert.ok(near(b.x, 0) && near(b.y, 100));
});

/* ============ copy: пересборка с новым Dx,Dy ============ */

test('P2-t5: copy — пересборка с Dx,Dy=50,0 затем Dx,Dy=0,80 даёт копии в разных местах', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: копия со сдвигом (50;0) — как commitModify('copy', 50, 0)
  const r1 = MOD.copyEntities(sk, [l], 50, 0, { associative: true });
  assert.equal(r1.ids.length, 1, 'одна копия');
  const copy1 = M.entityOf(sk, r1.ids[0]);
  const a1 = M.pointOf(sk, copy1.p1);
  assert.ok(near(a1.x, 50) && near(a1.y, 0), 'копия сдвинута на (50;0)');
  assert.ok(sk.patterns.length === 1, 'ассоциативная привязка создана (associative:true)');

  // P2: правка Dx,Dy — восстанавливаем из снимка и пересобираем с (0;80)
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.copyEntities(sk2, [l], 0, 80, { associative: true });
  assert.equal(r2.ids.length, 1);
  const copy2 = M.entityOf(sk2, r2.ids[0]);
  const a2 = M.pointOf(sk2, copy2.p1);
  assert.ok(near(a2.x, 0) && near(a2.y, 80), 'копия сдвинута на (0;80)');
  assert.equal(sk2.patterns.length, 1, 'ассоциативная привязка пересоздана');
  // исходник на месте
  const orig = M.entityOf(sk2, l);
  assert.ok(near(M.pointOf(sk2, orig.p1).x, 0) && near(M.pointOf(sk2, orig.p1).y, 0));
});

/* ============ mirror: пересборка с новой осью ============ */

test('P2-t6: mirror — пересборка с осью X затем осью Y даёт разные копии', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: зеркало относительно оси X (y=0)
  const r1 = MOD.mirrorEntities(sk, [l], { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } });
  assert.equal(r1.ids.length, 1);
  const copy1 = M.entityOf(sk, r1.ids[0]);
  const a1 = M.pointOf(sk, copy1.p1);
  assert.ok(near(a1.x, 0) && near(a1.y, 0), 'отражение по оси X: y=0 не меняется');

  // P2: правка оси — восстанавливаем и пересобираем относительно оси Y (x=0)
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.mirrorEntities(sk2, [l], { a: { x: 0, y: 0 }, b: { x: 0, y: 100 } });
  assert.equal(r2.ids.length, 1);
  const copy2 = M.entityOf(sk2, r2.ids[0]);
  const a2 = M.pointOf(sk2, copy2.p1), b2 = M.pointOf(sk2, copy2.p2);
  const xs = [a2.x, b2.x].sort((p, q) => p - q);
  assert.ok(near(xs[0], -100) && near(xs[1], 0), 'отражение по оси Y: x → -x');
});

/* ============ scale: пересборка с новым K ============ */

test('P2-t7: scale — пересборка с K=2 затем K=0.5 даёт разные габариты', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);
  const base = { x: 0, y: 0 };

  // Первый «коммит»: масштаб K=2 относительно начала координат
  const r1 = MOD.scaleEntities(sk, [l], base, 2);
  assert.ok(r1.ok);
  let [, b] = entPts(sk, l);
  assert.ok(near(b.x, 200) && near(b.y, 0), 'K=2: (100;0) → (200;0)');

  // P2: правка K — восстанавливаем и пересобираем с K=0.5
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.scaleEntities(sk2, [l], base, 0.5);
  assert.ok(r2.ok);
  [, b] = entPts(sk2, l);
  assert.ok(near(b.x, 50) && near(b.y, 0), 'K=0.5: (100;0) → (50;0)');

  // невалидный K не применяется
  const sk3 = JSON.parse(beforeJson);
  const r3 = MOD.scaleEntities(sk3, [l], base, -2);
  assert.equal(r3.ok, false, 'K < 0 — отказ');
});

/* ============ patternRect: пересборка с новыми N/D/N2/D2 ============ */

test('P2-t8: patternRect — пересборка с N=3,D=20 затем N=2,D=50 даёт разные раскладки', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);
  const dir = { x: 1, y: 0 };

  // Первый «коммит»: прямоугольный массив N=3, D=20 (count включает исходник)
  const r1 = MOD.patternRect(sk, [l], { count: 3, spacing: 20, dir, associative: true });
  assert.ok(r1.ok);
  assert.equal(r1.count, 2, 'две копии + исходник = 3');
  assert.equal(sk.patterns.length, 1);

  // P2: правка N/D — восстанавливаем и пересобираем с N=2, D=50
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.patternRect(sk2, [l], { count: 2, spacing: 50, dir, associative: true });
  assert.ok(r2.ok);
  assert.equal(r2.count, 1, 'одна копия + исходник = 2');
  const copy = M.entityOf(sk2, r2.ids[0]);
  const a = M.pointOf(sk2, copy.p1);
  assert.ok(near(a.x, 50) && near(a.y, 0), 'единственная копия со сдвигом D=50');
  assert.equal(sk2.patterns.length, 1, 'ассоциативная привязка пересоздана');
});

test('P2-t9: patternRect — пересборка со сменой направления (dir)', () => {
  const { sk, l } = scene();
  const beforeJson = JSON.stringify(sk);

  MOD.patternRect(sk, [l], { count: 2, spacing: 20, dir: { x: 1, y: 0 } });
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.patternRect(sk2, [l], { count: 2, spacing: 20, dir: { x: 0, y: 1 } });
  assert.ok(r2.ok);
  const copy = M.entityOf(sk2, r2.ids[0]);
  const a = M.pointOf(sk2, copy.p1);
  assert.ok(near(a.x, 0) && near(a.y, 20), 'направление Y: копия Above на 20');
});

/* ============ patternCirc: пересборка с новыми N/Fi ============ */

test('P2-t10: patternCirc — пересборка с N=6,Fi=360 затем N=4,Fi=180 даёт разные копии', () => {
  const { sk, c } = scene();
  const beforeJson = JSON.stringify(sk);
  const center = { x: 200, y: 0 };

  // Первый «коммит»: круговой массив N=6 на полный оборот
  const r1 = MOD.patternCircular(sk, [c], { count: 6, angle: 360, center, associative: true });
  assert.ok(r1.ok);
  assert.equal(r1.count, 5, 'пять копий + исходник = 6');

  // P2: правка N/Fi — восстанавливаем и пересобираем с N=4, Fi=180 (частичная дуга)
  const sk2 = JSON.parse(beforeJson);
  const r2 = MOD.patternCircular(sk2, [c], { count: 4, angle: 180, center, associative: true });
  assert.ok(r2.ok);
  assert.equal(r2.count, 3, 'три копии + исходник = 4');
  // частичная дуга 180° при count=4: шаг = 180/(4-1) = 60°; копии на 60°, 120°, 180°
  const slots = MOD.patternCircularSlots({ count: 4, angle: 180, center });
  assert.deepEqual(slots.map(s => Math.round(s.deg)), [60, 120, 180]);
  assert.equal(sk2.patterns.length, 1, 'ассоциативная привязка пересоздана');
});

/* ============ контракт коммита: снимок и id survive JSON round-trip ============ */

test('P2-t11: снимок ДО операции сохраняет id сущностей и точек для повторного применения', () => {
  const { sk, l, c } = scene();
  const beforeJson = JSON.stringify(sk);
  const ids = [l, c];
  const pts = capturePts(sk, ids);

  // операция меняет скетч
  MOD.copyEntities(sk, [l], 10, 10);
  assert.notEqual(JSON.stringify(sk), beforeJson, 'скетч изменился');

  // восстановление из снимка — как в reapplyMove/reapplyMod
  const sk2 = JSON.parse(beforeJson);
  for (const id of ids) assert.ok(M.entityOf(sk2, id), 'сущность ' + id + ' найдена');
  const pts2 = capturePts(sk2, ids);
  assert.deepEqual(pts2, pts, 'координаты и id точек идентичны');
  // повторное применение работает по id из снимка
  const extra = MOD.translatePoints(sk2, pts2, 5, 5);
  assert.equal(extra.length, pts.length);
});
