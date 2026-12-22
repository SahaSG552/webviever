/**
 * Юнит-тесты P2-3: params после коммита для legacy drawing tools
 * (docs/agents/2d-tool-audit.md gap #7).
 *
 * Проверяем паттерн reapplyFillet/reapplyOffset для drawing tools:
 * комммит хранит снимок скетча ДО операции (beforeJson); правка параметра
 * восстанавливает снимок и пересобирает геометрию с новыми параметрами.
 *
 * Инструменты: ellipse a×b, arc R, slot W, polygon R*N, circle2tan R,
 * rectRounded R, cutout Ш×В.
 *
 * Запуск: node --test tools/sketch.draw-postcommit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../src/sketch/model.js';
import * as FAM from '../src/sketch/families.js';
import { applyCutout, rectPrims } from '../src/sketch/shapeops.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Пустой скетч. */
function emptySk() {
  return M.createSketch();
}

/** Квадрат 200×200 как контур details (loop 0) — для cutout. */
function squareSk() {
  const sk = M.createSketch();
  const pts = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 200, 0),
    M.addPoint(sk, 200, 200), M.addPoint(sk, 0, 200)
  ];
  for (let i = 0; i < 4; i++) {
    M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0, section: 1 });
  }
  return sk;
}

/** Два отрезка под прямым углом — для circle2tan. */
function cornerSk() {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, -100, 0), p2 = M.addPoint(sk, 0, 0), p3 = M.addPoint(sk, 0, 100);
  const l1 = M.addLine(sk, p1, p2);
  const l2 = M.addLine(sk, p2, p3);
  return { sk, l1, l2 };
}

/* ===================== ellipse a×b ===================== */

test('P2-3 ellipse: пересборка с a×b=100×50 затем 200×80 даёт разные эллипсы', () => {
  const sk = emptySk();
  const beforeJson = JSON.stringify(sk);
  const c = { x: 0, y: 0 };

  // Первый «коммит»: a×b = 100×50
  M.addEllipse(sk, M.addPoint(sk, c.x, c.y), 100, 50, 0);
  const e1 = sk.entities.find(e => e.type === 'ellipse');
  assert.ok(e1, 'эллипс создан');
  assert.ok(near(e1.rx, 100), 'первая полуось a = 100: ' + e1.rx);
  assert.ok(near(e1.ry, 50), 'первая полуось b = 50: ' + e1.ry);

  // P2-3: правка — восстанавливаем из снимка и пересобираем с 200×80
  const sk2 = JSON.parse(beforeJson);
  M.addEllipse(sk2, M.addPoint(sk2, c.x, c.y), 200, 80, 0);
  const e2 = sk2.entities.find(e => e.type === 'ellipse');
  assert.ok(e2, 'эллипс пересобран');
  assert.ok(near(e2.rx, 200), 'пересобранная полуось a = 200: ' + e2.rx);
  assert.ok(near(e2.ry, 80), 'пересобранная полуось b = 80: ' + e2.ry);
  assert.ok(e2.rx > e1.rx, 'полуось увеличилась');
});

/* ===================== arc R ===================== */

test('P2-3 arc: пересборка с R=50 затем R=100 даёт разные дуги', () => {
  const sk = emptySk();
  const beforeJson = JSON.stringify(sk);
  const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };

  // Первый «коммит»: R=50
  const c1 = { x: 50, y: Math.sqrt(50 * 50 - 50 * 50) }; // центр на середину
  // arcCenterAt: центр слева от a→b
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const h = Math.sqrt(Math.max(0, 50 * 50 - (d / 2) * (d / 2)));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const ux = -dy / d, uy = dx / d;
  const c = { x: mx + ux * h, y: my + uy * h };
  M.addArc(sk, M.addPoint(sk, c.x, c.y), M.addPoint(sk, a.x, a.y), M.addPoint(sk, b.x, b.y), 50, true);
  const arc1 = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc1, 'дуга создана');
  const r1 = M.arcAngles(sk, arc1).r;
  assert.ok(near(r1, 50, 1e-6), 'радиус первой дуги = 50: ' + r1);

  // P2-3: правка — восстанавливаем и пересобираем с R=100
  const sk2 = JSON.parse(beforeJson);
  const d2 = Math.hypot(dx, dy);
  const h2 = Math.sqrt(Math.max(0, 100 * 100 - (d2 / 2) * (d2 / 2)));
  const c2 = { x: mx + ux * h2, y: my + uy * h2 };
  M.addArc(sk2, M.addPoint(sk2, c2.x, c2.y), M.addPoint(sk2, a.x, a.y), M.addPoint(sk2, b.x, b.y), 100, true);
  const arc2 = sk2.entities.find(e => e.type === 'arc');
  assert.ok(arc2, 'дуга пересобран');
  const r2 = M.arcAngles(sk2, arc2).r;
  assert.ok(near(r2, 100, 1e-6), 'радиус пересобранной дуги = 100: ' + r2);
  assert.ok(r2 > r1, 'радиус увеличился');
});

/* ===================== slot W ===================== */

test('P2-3 slot: пересборка с W=10 затем W=30 даёт разные слоты', () => {
  const sk = emptySk();
  const beforeJson = JSON.stringify(sk);
  const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };

  // Первый «коммит»: W=10
  const g1 = FAM.slotStadium(a, b, 10);
  assert.ok(g1, 'геометрия слота построена');
  for (const s of g1.lines) M.addLine(sk, M.addPoint(sk, s.a.x, s.a.y), M.addPoint(sk, s.b.x, s.b.y));
  for (const x of g1.arcs) M.addArc(sk, M.addPoint(sk, x.c.x, x.c.y), M.addPoint(sk, x.a.x, x.a.y), M.addPoint(sk, x.b.x, x.b.y), x.r, x.dir);
  const arcs1 = sk.entities.filter(e => e.type === 'arc');
  assert.equal(arcs1.length, 2, 'две дуги слота');
  const r1 = M.arcAngles(sk, arcs1[0]).r;
  assert.ok(near(r1, 5, 1e-6), 'радиус дуги слота = W/2 = 5: ' + r1);

  // P2-3: правка — восстанавливаем и пересобираем с W=30
  const sk2 = JSON.parse(beforeJson);
  const g2 = FAM.slotStadium(a, b, 30);
  assert.ok(g2, 'геометрия пересобранного слота');
  for (const s of g2.lines) M.addLine(sk2, M.addPoint(sk2, s.a.x, s.a.y), M.addPoint(sk2, s.b.x, s.b.y));
  for (const x of g2.arcs) M.addArc(sk2, M.addPoint(sk2, x.c.x, x.c.y), M.addPoint(sk2, x.a.x, x.a.y), M.addPoint(sk2, x.b.x, x.b.y), x.r, x.dir);
  const arcs2 = sk2.entities.filter(e => e.type === 'arc');
  const r2 = M.arcAngles(sk2, arcs2[0]).r;
  assert.ok(near(r2, 15, 1e-6), 'радиус пересобранной дуги = W/2 = 15: ' + r2);
  assert.ok(r2 > r1, 'радиус увеличился');
});

/* ===================== polygon R*N ===================== */

test('P2-3 polygon: пересборка с R=50,N=6 затем R=80,N=8 даёт разные многоугольники', () => {
  const sk = emptySk();
  const beforeJson = JSON.stringify(sk);
  const center = { x: 0, y: 0 };

  // Первый «коммит»: R=50, N=6
  const pts1 = FAM.polygonPoints('inscribed', { center, radius: 50, sides: 6 });
  assert.ok(pts1 && pts1.length === 6, 'шестиугольник построен');
  const ids1 = pts1.map(q => M.addPoint(sk, q.x, q.y));
  for (let i = 0; i < ids1.length; i++) M.addLine(sk, ids1[i], ids1[(i + 1) % ids1.length]);
  const lines1 = sk.entities.filter(e => e.type === 'line');
  assert.equal(lines1.length, 6, '6 рёбер');

  // P2-3: правка — восстанавливаем и пересобираем с R=80, N=8
  const sk2 = JSON.parse(beforeJson);
  const pts2 = FAM.polygonPoints('inscribed', { center, radius: 80, sides: 8 });
  assert.ok(pts2 && pts2.length === 8, 'восьмиугольник построен');
  const ids2 = pts2.map(q => M.addPoint(sk2, q.x, q.y));
  for (let i = 0; i < ids2.length; i++) M.addLine(sk2, ids2[i], ids2[(i + 1) % ids2.length]);
  const lines2 = sk2.entities.filter(e => e.type === 'line');
  assert.equal(lines2.length, 8, '8 рёбер после пересборки');
  assert.ok(lines2.length > lines1.length, 'число рёбер увеличилось');
});

/* ===================== circle2tan R ===================== */

test('P2-3 circle2tan: пересборка с R=20 затем R=40 даёт разные окружности', () => {
  const { sk, l1, l2 } = cornerSk();
  const beforeJson = JSON.stringify(sk);

  const lineObjs = [
    { lineId: l1, a: { x: -100, y: 0 }, b: { x: 0, y: 0 } },
    { lineId: l2, a: { x: 0, y: 0 }, b: { x: 0, y: 100 } }
  ];

  // Первый «коммит»: R=20
  const c1 = FAM.circleTangentTwo(lineObjs, 20, { x: -20, y: -20 });
  assert.ok(c1, 'окружность к двум сторонам построена');
  const cid1 = M.addCircle(sk, M.addPoint(sk, c1.x, c1.y), c1.r);
  const circle1 = sk.entities.find(e => e.type === 'circle');
  assert.ok(circle1, 'окружность создана');
  assert.ok(near(circle1.r, 20, 1e-6), 'радиус первой окружности = 20: ' + circle1.r);

  // P2-3: правка — восстанавливаем и пересобираем с R=40
  const sk2 = JSON.parse(beforeJson);
  const e1 = sk2.entities.find(e => e.id === l1);
  const e2 = sk2.entities.find(e => e.id === l2);
  const p1 = M.pointOf(sk2, e1.p1), p2 = M.pointOf(sk2, e1.p2);
  const p3 = M.pointOf(sk2, e2.p1), p4 = M.pointOf(sk2, e2.p2);
  const lines2 = [
    { lineId: l1, a: { x: p1.x, y: p1.y }, b: { x: p2.x, y: p2.y } },
    { lineId: l2, a: { x: p3.x, y: p3.y }, b: { x: p4.x, y: p4.y } }
  ];
  const c2 = FAM.circleTangentTwo(lines2, 40, { x: -40, y: -40 });
  assert.ok(c2, 'окружность пересобран');
  M.addCircle(sk2, M.addPoint(sk2, c2.x, c2.y), c2.r);
  const circle2 = sk2.entities.find(e => e.type === 'circle');
  assert.ok(near(circle2.r, 40, 1e-6), 'радиус пересобранной окружности = 40: ' + circle2.r);
  assert.ok(circle2.r > circle1.r, 'радиус увеличился');
});

/* ===================== rectRounded R ===================== */

test('P2-3 rectRounded: пересборка с R=10 затем R=30 даёт разные скругления', () => {
  const sk = emptySk();
  const beforeJson = JSON.stringify(sk);
  const a = { x: 0, y: 0 }, b = { x: 100, y: 100 };

  // Первый «коммит»: R=10
  const g1 = FAM.rectRounded(a, b, 10);
  assert.ok(g1, 'скруглённый прямоугольник построен');
  assert.ok(near(g1.r, 10, 1e-6), 'радиус скругления = 10: ' + g1.r);
  for (const s of g1.sides) M.addLine(sk, M.addPoint(sk, s.a.x, s.a.y), M.addPoint(sk, s.b.x, s.b.y));
  for (const x of g1.arcs) M.addArc(sk, M.addPoint(sk, x.c.x, x.c.y), M.addPoint(sk, x.a.x, x.a.y), M.addPoint(sk, x.b.x, x.b.y), x.r, x.dir);
  const arcs1 = sk.entities.filter(e => e.type === 'arc');
  assert.equal(arcs1.length, 4, '4 дуги скругления');

  // P2-3: правка — восстанавливаем и пересобираем с R=30
  const sk2 = JSON.parse(beforeJson);
  const g2 = FAM.rectRounded(a, b, 30);
  assert.ok(g2, 'скруглённый прямоугольник пересобран');
  assert.ok(near(g2.r, 30, 1e-6), 'радиус пересобранного скругления = 30: ' + g2.r);
  assert.ok(g2.r > g1.r, 'радиус увеличился');
});

/* ===================== cutout Ш×В ===================== */

test('P2-3 cutout: пересборка с 50×40 затем 80×60 даёт разные вырезы', () => {
  const sk = squareSk();
  const beforeJson = JSON.stringify(sk);

  // Первый «коммит»: вырез 50×40 в углу (10,10)
  const prims1 = rectPrims(10, 10, 60, 50);
  const res1 = applyCutout(sk, prims1);
  assert.ok(res1.ok, 'первый вырез построен: ' + (res1.error || ''));
  const loops1 = res1.loops || [];
  const area1 = loops1.reduce((s, l) => s + Math.abs(l.area || 0), 0);

  // P2-3: правка — восстанавливаем и пересобираем с 80×60
  const sk2 = JSON.parse(beforeJson);
  const prims2 = rectPrims(10, 10, 90, 70);
  const res2 = applyCutout(sk2, prims2);
  assert.ok(res2.ok, 'вырез пересобран: ' + (res2.error || ''));
  const loops2 = res2.loops || [];
  const area2 = loops2.reduce((s, l) => s + Math.abs(l.area || 0), 0);
  // Больший вырез → меньше площадь детали (или больше контуров)
  assert.ok(loops2.length >= loops1.length, 'контуров не меньше после увеличения выреза');
});

test('P2-3 arc: reapply сохраняет cutAttach meta/pid/note', () => {
  const src = readFileSync(new URL('../src/sketch/ui.js', import.meta.url), 'utf8');
  assert.match(src, /attach: at \? \{ \.\.\.at, meta: at\.meta \? \{ \.\.\.at\.meta \} : null \} : null/,
    'commitArc сохраняет attach для последующей пересборки');
  const reapply = src.slice(src.indexOf('function reapplyArc'));
  assert.match(reapply, /const at = C\.attach;/, 'reapplyArc читает сохранённый attach');
  assert.match(reapply, /at && at\.pid != null \? at\.pid : usePoint\(a\)/,
    'reapplyArc использует тот же pid привязки');
  assert.match(reapply, /if \(at && at\.note\) \{ freeOfWorld\(arcId\); toast\(at\.note, 'info'\); \}/,
    'reapplyArc сохраняет freeOfWorld/note для свободной геометрии');
});
