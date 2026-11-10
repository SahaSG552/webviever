/* ============ §4.13. LM с identity-демпфированием (FluidCAD) ============
 *
 * FluidCAD, `lib/solver-core/lm.ts`:
 *
 *   «Identity damping, deliberately: sketch params are uniformly length units
 *    (planegcs layout — no angle params), so column equilibration buys nothing,
 *    and it inflates directions whose columns collapse at degenerate poses …
 *    into huge rejected trial steps — λI keeps under-constrained directions
 *    min-norm instead.»
 *
 * То есть (JᵀJ + λI)Δx = −Jᵀr вместо (JᵀJ + λ·diag(JᵀJ))Δx = −Jᵀr:
 * в недопределённых направлениях LM берёт минимально-норменный шаг —
 * «остальное едет минимально», без отдельного штрафа за движение.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { solve } from '../src/sketch/solver.js';

/** Недопределённая система: два отрезка, одно ограничение расстояния. */
function underConstrained() {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 100, 0);
  M.addLine(sk, A, B);
  M.addConstraint(sk, { type: 'distancePP', refs: [M.P(A), M.P(B)], value: 120, driving: true });
  const stay = {};
  for (const p of sk.points) stay[p.id] = { x: p.x, y: p.y };
  delete stay[A];
  return { sk, A, B, stay };
}

/** Точка скользит по прямой — недопределённое направление вдоль линии. */
function sliding() {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 100, 0);
  const P = M.addPoint(sk, 50, 20);
  M.addLine(sk, A, B);
  M.addLine(sk, P, M.addPoint(sk, 90, 40));
  M.addConstraint(sk, { type: 'pointOnLine', refs: [M.P(P), M.E(A), M.E(B)], driving: true });
  return sk;
}

test('демпфирование LM: по умолчанию identity (FluidCAD)', () => {
  const { sk, A, stay } = underConstrained();
  const def = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay });
  const ident = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'identity' });
  const marquardt = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'marquardt' });
  assert.equal(def.iterations, ident.iterations, 'по умолчанию — тот же ход, что и identity');
  assert.equal(def.residual, ident.residual, 'и тот же остаток');
  assert.notEqual(def.iterations, marquardt.iterations,
    'identity отличается от Marquardt (иначе проверка ничего не значит)');
});

test('демпфирование LM: identity не хуже Marquardt по числу итераций', () => {
  const { sk, A, stay } = underConstrained();
  const ident = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'identity' });
  const marquardt = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'marquardt' });
  assert.ok(ident.ok && marquardt.ok, 'оба режима решают');
  assert.ok(ident.iterations <= marquardt.iterations,
    'identity: ' + ident.iterations + ' итераций, Marquardt: ' + marquardt.iterations);
});

test('демпфирование LM: identity доходит до меньшего остатка (скольжение по линии)', () => {
  const sk = sliding();
  const ident = solve(sk, { damping: 'identity' });
  const marquardt = solve(sk, { damping: 'marquardt' });
  assert.ok(ident.ok && marquardt.ok, 'оба режима решают');
  assert.ok(ident.residual <= marquardt.residual,
    'identity: остаток ' + ident.residual + ', Marquardt: ' + marquardt.residual);
});

test('демпфирование LM: смена режима не меняет решение (меняется путь, не результат)', () => {
  const { sk, A, stay } = underConstrained();
  const ident = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'identity' });
  const marquardt = solve(sk, { drag: [{ id: A, x: 0, y: 30 }], stay, damping: 'marquardt' });
  for (const p of sk.points) {
    const a = ident.sketch.points.find(q => q.id === p.id);
    const b = marquardt.sketch.points.find(q => q.id === p.id);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-3,
      'точка ' + p.id + ': identity и Marquardt дают одно решение');
  }
});
