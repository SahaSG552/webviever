/**
 * Юнит-тесты объектных привязок с базовой точкой (Rhino Perp/Tan/Parallel).
 *
 *   node --test tools/sketch.snapextra.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAP_MODES, DEFAULT_SNAPS, SNAP_LABEL,
  perpCandidates, tangentCandidates, parallelPoint, PARALLEL_ZONE_DEG
} from '../src/sketch/snap.js';

const project = q => ({ x: q.x, y: q.y });          // экран = мир (1:1)
const sk = (points, entities) => ({ points, entities });
const pt = (id, x, y) => ({ id, x, y });
const line = (id, p1, p2) => ({ id, type: 'line', p1, p2 });
const circle = (id, c, r) => ({ id, type: 'circle', c, r });

test('perp: основание перпендикуляра на отрезке', () => {
  const s = sk([pt(1, 0, 0), pt(2, 100, 0)], [line(10, 1, 2)]);
  const cands = perpCandidates(s, { x: 50, y: 50 }, { x: 50, y: 2 }, s.entities, project, 8);
  assert.equal(cands.length, 1);
  assert.equal(cands[0].x, 50);
  assert.equal(cands[0].y, 0);
  assert.equal(cands[0].kind, 'perp');
});

test('perp: основание вне отрезка — кандидата нет', () => {
  const s = sk([pt(1, 0, 0), pt(2, 100, 0)], [line(10, 1, 2)]);
  const cands = perpCandidates(s, { x: 150, y: 50 }, { x: 100, y: 0 }, s.entities, project, 8);
  assert.equal(cands.length, 0);
});

test('perp: окружность — точки на луче center→base (обе стороны)', () => {
  const s = sk([pt(1, 0, 0)], [circle(10, 1, 50)]);
  const at = q => perpCandidates(s, { x: 100, y: 0 }, q, s.entities, project, 8);
  const right = at({ x: 50, y: 0 }), left = at({ x: -50, y: 0 });
  assert.equal(right.length, 1);
  assert.equal(left.length, 1);
  assert.deepEqual([right[0].x, left[0].x].sort((a, b) => a - b), [-50, 50]);
  assert.ok(right[0].kind === 'perp' && left[0].kind === 'perp');
});

test('tangent: точки касания лучей из внешней базы (2.5; ±4.330)', () => {
  const s = sk([pt(1, 0, 0)], [circle(10, 1, 5)]);
  const cands = [
    ...tangentCandidates(s, { x: 10, y: 0 }, { x: 2.5, y: 4.33 }, s.entities, project, 8),
    ...tangentCandidates(s, { x: 10, y: 0 }, { x: 2.5, y: -4.33 }, s.entities, project, 8),
  ];
  assert.equal(cands.length, 2);
  for (const c of cands) {
    assert.ok(Math.abs(c.x - 2.5) < 1e-9, 'x=2.5, получено ' + c.x);
    assert.ok(Math.abs(Math.abs(c.y) - 4.330127018922193) < 1e-9, '|y|=4.330, получено ' + c.y);
    assert.equal(c.kind, 'tangent');
  }
});

test('tangent: база внутри окружности — касательных нет', () => {
  const s = sk([pt(1, 0, 0)], [circle(10, 1, 5)]);
  const cands = tangentCandidates(s, { x: 3, y: 0 }, { x: 5, y: 0 }, s.entities, project, 8);
  assert.equal(cands.length, 0);
});

test('parallel: курсор в зоне — точка на параллельном луче, длина свободна', () => {
  const s = sk([pt(1, 0, 0), pt(2, 100, 100 * Math.tan(Math.PI / 6))], [line(10, 1, 2)]);
  const base = { x: 0, y: 0 };
  const p = { x: 120 * Math.cos(Math.PI / 6 + 0.02), y: 120 * Math.sin(Math.PI / 6 + 0.02) };
  const o = parallelPoint(s, base, p, s.entities, project);
  assert.ok(o, 'привязка сработала');
  assert.ok(Math.abs(o.ang - Math.PI / 6) < 1e-9, 'угол 30°');
  assert.ok(Math.abs(Math.hypot(o.x - base.x, o.y - base.y) - 120) < 1e-9, 'длина не изменена');
  // обратное направление отрезка (210°) — тоже отслеживается
  const p2 = { x: 120 * Math.cos(-Math.PI + Math.PI / 6 - 0.02), y: 120 * Math.sin(-Math.PI + Math.PI / 6 - 0.02) };
  const o2 = parallelPoint(s, base, p2, s.entities, project);
  assert.ok(o2 && Math.abs(((o2.ang + Math.PI) % Math.PI) - Math.PI / 6) < 1e-9, 'обратный луч');
});

test('parallel: вне угловой зоны — привязки нет', () => {
  const s = sk([pt(1, 0, 0), pt(2, 100, 0)], [line(10, 1, 2)]);   // горизонталь
  const a = (PARALLEL_ZONE_DEG + 3) * Math.PI / 180;              // 8° > зоны 5°
  const p = { x: 100 * Math.cos(a), y: 100 * Math.sin(a) };
  const o = parallelPoint(s, { x: 0, y: 0 }, p, s.entities, project);
  assert.equal(o, null);
});

test('конвенция: у каждого режима SNAP_MODES есть тумблер и подпись', () => {
  for (const m of SNAP_MODES) {
    assert.ok(m.id in DEFAULT_SNAPS, 'DEFAULT_SNAPS.' + m.id);
    assert.ok(m.id in SNAP_LABEL, 'SNAP_LABEL.' + m.id);
  }
  const ids = SNAP_MODES.map(m => m.id);
  for (const need of ['perp', 'tangent', 'parallel', 'ortho', 'polar', 'endpoint', 'intersect']) {
    assert.ok(ids.includes(need), 'режим ' + need + ' в SNAP_MODES');
  }
  assert.equal(DEFAULT_SNAPS.perp, true);
  assert.equal(DEFAULT_SNAPS.tangent, true);
  assert.equal(DEFAULT_SNAPS.parallel, false);   // агрессивное отслеживание — выкл. по умолчанию
});
