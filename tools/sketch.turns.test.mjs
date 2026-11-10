/* ============ §4.18/§4.19. Поворот угла-скругления (solidcraft) ============
 *
 * Перенос из solidcraft (`crates/sketch/src/solver.rs`): `tangent_sense`,
 * `arc_senses`, `turn`, `swap_arc_ends`, `mirror_arc`, `solve_sensed`.
 *
 * Смысл касания: +1 — прямая «ведёт» дугу (как у скругления), −1 — повёрнута
 * назад на дугу (сложение).
 *
 * Что сделал расчёт (solidcraft `Turn`):
 *   Kept  — угол остался своим;
 *   Swap  — обход дуги перескочил, прямые последовали: концы дуги меняются
 *           местами (остаётся короткая дуга угла);
 *   Mirror— угол отразился, а дуга нет: дуга отражается относительно прямой,
 *           которая осталась, и расчёт повторяется;
 *   Over  — обход пошёл в другую сторону или прямая сложилась на дугу:
 *           скругления больше нет — расчёт отклоняется (solidcraft: `folded`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { solve } from '../src/sketch/solver.js';
import * as T from '../src/sketch/turns.js';

/** Дуга с касательной прямой на одном конце (скругление в одну линию). */
function cornerSk() {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 50);       // центр дуги
  const j = M.addPoint(sk, 0, 0);        // стык: конец прямой и конец дуги
  const far = M.addPoint(sk, -100, 0);   // дальний конец прямой
  const a2 = M.addPoint(sk, 50, 50);     // второй конец дуги (свободный)
  const line = M.addLine(sk, far, j);
  const arc = M.addArc(sk, c, j, a2, 50, true);
  const con = M.addConstraint(sk, {
    type: 'tangentLineCircle', refs: [M.E(line), M.E(arc)], driving: true
  });
  return { sk, c, j, far, a2, line, arc, con };
}

/* ---------------- A. смысл касания ---------------- */

test('смысл касания: прямая ведёт дугу (+1) и повёрнута назад (−1)', () => {
  const { sk, arc, line, j, far } = cornerSk();
  const a = M.entityOf(sk, arc);
  assert.equal(T.tangentSense(sk, a, line, j, null), 1, 'прямая слева ведёт дугу');
  // отодвинем дальний конец за стык — прямая «сложилась» на дугу
  const p = M.pointOf(sk, far);
  p.x = 100;
  assert.equal(T.tangentSense(sk, a, line, j, null), -1, 'прямая сложилась на дугу');
});

test('смысл касания: у дуги с двумя касательными оба конца — +1 (скругление угла)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 50);
  const j1 = M.addPoint(sk, 0, 0);
  const j2 = M.addPoint(sk, 50, 50);
  const f1 = M.addPoint(sk, -100, 0);
  const f2 = M.addPoint(sk, 50, 150);
  const l1 = M.addLine(sk, f1, j1);
  const l2 = M.addLine(sk, j2, f2);
  const arc = M.addArc(sk, c, j1, j2, 50, true);
  M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l1), M.E(arc)], driving: true });
  M.addConstraint(sk, { type: 'tangentLineCircle', refs: [M.E(l2), M.E(arc)], driving: true });
  const a = M.entityOf(sk, arc);
  assert.equal(T.tangentSense(sk, a, l1, j1, null), 1, 'первая прямая ведёт дугу');
  assert.equal(T.tangentSense(sk, a, l2, j2, null), 1, 'вторая прямая ведёт дугу');
});

/* ---------------- B. классификация поворота ---------------- */

/** Синтетические «смыслы» дуги для проверки чистой функции turn. */
function sense(sweep, lines) {
  return { arc: 1, sweep, lines: lines.map(([line, p, sense]) => ({ line, p, constraintId: 'c' + line, sense })) };
}

test('поворот: угол не тронут — Kept', () => {
  const t = T.turn(sense(1.0, [[1, 10, 1], [2, 20, 1]]), sense(1.05, [[1, 10, 1], [2, 20, 1]]));
  assert.equal(t.kind, 'Kept');
});

test('поворот: обход перескочил, прямые последовали — Swap', () => {
  // обход ушёл больше чем на π, обе прямые сменили смысл
  const t = T.turn(sense(0.5, [[1, 10, 1], [2, 20, 1]]), sense(4.0, [[1, 10, -1], [2, 20, -1]]));
  assert.equal(t.kind, 'Swap');
});

test('поворот: одна прямая сложилась, вторая осталась — Mirror', () => {
  const t = T.turn(sense(1.0, [[1, 10, 1], [2, 20, 1]]), sense(1.0, [[1, 10, -1], [2, 20, 1]]));
  assert.equal(t.kind, 'Mirror');
  assert.equal(t.p, 10, 'точка стыка повернувшейся прямой');
  assert.equal(t.across, 2, 'прямая, относительно которой отражаем');
});

test('поворот: прямая сложилась на дугу — Over', () => {
  // смысл ясен только у одной прямой — зеркалить нечего, скругления нет
  const t = T.turn(sense(1.0, [[1, 10, 1]]), sense(1.0, [[1, 10, -1]]));
  assert.equal(t.kind, 'Over');
  assert.deepEqual(t.lines, ['c1']);
});

test('поворот: обход ушёл в другую сторону — Over', () => {
  const t = T.turn(sense(0.5, [[1, 10, 1], [2, 20, 1]]), sense(4.0, [[1, 10, 1], [2, 20, 1]]));
  assert.equal(t.kind, 'Over');
});

/* ---------------- C. расчёт: сложенный угол отклоняется ---------------- */

test('расчёт: прямая, сложенная на дугу, отклоняется (folded)', () => {
  const { sk, far, con } = cornerSk();
  const before = sk.points.map(p => ({ id: p.id, x: p.x, y: p.y }));
  const stay = {};
  for (const p of sk.points) stay[p.id] = { x: p.x, y: p.y };
  delete stay[far];
  // тянем дальний конец прямой ЗА стык — прямая складывается на дугу
  const r = solve(sk, { drag: [{ id: far, x: 120, y: 0 }], stay });
  assert.ok(r.folded.length > 0, 'расчёт сообщил о сложении');
  assert.ok(r.folded.includes(con.id), 'названо именно ограничение касания');
  assert.equal(r.ok, false, 'расчёт не признан успешным');
  assert.ok(r.conflicts.includes(con.id), 'ограничение попало в конфликты');
  // геометрия осталась как была
  for (const p of before) {
    const q = M.pointOf(r.sketch, p.id);
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) < 1e-9,
      'точка ' + p.id + ' вернулась на место');
  }
});

test('расчёт: обычное перемещение угла не отклоняется', () => {
  const { sk, far } = cornerSk();
  const stay = {};
  for (const p of sk.points) stay[p.id] = { x: p.x, y: p.y };
  delete stay[far];
  const r = solve(sk, { drag: [{ id: far, x: -140, y: 20 }], stay });
  assert.deepEqual(r.folded, [], 'сложения нет');
  assert.ok(r.ok, 'расчёт успешен');
  const q = M.pointOf(r.sketch, far);
  assert.ok(Math.abs(q.x + 140) < 5 || Math.hypot(q.x + 140, q.y - 20) < 5,
    'прямая уехала за курсором: ' + q.x.toFixed(2) + ',' + q.y.toFixed(2));
});

test('расчёт: без переноса угол остаётся своим (Kept)', () => {
  const { sk } = cornerSk();
  const r = solve(sk, {});
  assert.deepEqual(r.folded, []);
  assert.ok(r.ok);
});

test('смыслы: касание, не выполненное, помечается — сравнивать нечего', () => {
  const { sk, far } = cornerSk();
  // наклоняем прямую — радиус в стыке перестаёт быть перпендикулярным
  const p = M.pointOf(sk, far);
  p.x = -100; p.y = 40;
  const s = T.arcSenses(sk, null);
  assert.equal(s.length, 1);
  assert.equal(s[0].tangentOk, false, 'касание не выполнено');
});

test('смыслы: настоящее скругление помечается как касательное', () => {
  const { sk } = cornerSk();
  const s = T.arcSenses(sk, null);
  assert.equal(s.length, 1);
  assert.equal(s[0].tangentOk, true, 'касание выполнено');
});

/* ---------------- D. отражение угла ---------------- */
test('отражение: центр дуги и точка стыка отражаются относительно прямой', () => {
  const { sk, arc, c, j } = cornerSk();
  // прямая-зеркало: вертикальная x = 100
  const m1 = M.addPoint(sk, 100, -50);
  const m2 = M.addPoint(sk, 100, 150);
  const across = M.addLine(sk, m1, m2);
  const pc = M.pointOf(sk, c), pj = M.pointOf(sk, j);
  const ok = T.mirrorArc(sk, arc, j, across);
  assert.ok(ok, 'отражение выполнено');
  // центр (0;50) → (200;50), стык (0;0) → (200;0)
  assert.ok(Math.abs(pc.x - 200) < 1e-9 && Math.abs(pc.y - 50) < 1e-9,
    'центр отражён: ' + pc.x + ';' + pc.y);
  assert.ok(Math.abs(pj.x - 200) < 1e-9 && Math.abs(pj.y) < 1e-9,
    'стык отражён: ' + pj.x + ';' + pj.y);
});

test('отражение: концы дуги меняются местами (обход в другую сторону)', () => {
  const { sk, arc } = cornerSk();
  const a = M.entityOf(sk, arc);
  assert.equal(a.dir, true);
  T.swapArcEnds(sk, arc);
  assert.equal(M.entityOf(sk, arc).dir, false, 'обход развёрнут');
});
