/**
 * Юнит-тесты временных опорных точек и виртуальных референсных линий:
 * - src/sketch/temp-points.js (чистая геометрия)
 * - src/sketch/session.js: back() для GET.POINTS на idx=0
 * - src/sketch/osnap.js: KIND_BIT/OSNAP_LABEL для referenceLine/referenceMid
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tempReferenceLine, projectOnTempReferenceLine, distToTempReferenceLine,
  tempReferenceSnapCandidates, nearestTempPoint
} from '../src/sketch/temp-points.js';
import { GET, createSession } from '../src/sketch/session.js';
import { OSNAP, KIND_BIT, OSNAP_LABEL } from '../src/sketch/osnap.js';

/* ---------- temp-points.js ---------- */

test('tempReferenceLine: две точки → отрезок с серединой', () => {
  const ref = tempReferenceLine({ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 });
  assert.ok(ref);
  assert.deepEqual(ref.a, { x: 0, y: 0 });
  assert.deepEqual(ref.b, { x: 100, y: 0 });
  assert.deepEqual(ref.mid, { x: 50, y: 0 });
});

test('tempReferenceLine: совпадающие точки → null', () => {
  assert.equal(tempReferenceLine({ id: 1, x: 50, y: 50 }, { id: 2, x: 50, y: 50 }), null);
});

test('projectOnTempReferenceLine: проекция внутри отрезка', () => {
  const ref = tempReferenceLine({ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 });
  const q = projectOnTempReferenceLine(ref, { x: 30, y: 40 });
  assert.ok(q);
  assert.equal(q.x, 30);
  assert.equal(q.y, 0);
  assert.equal(q.t, 0.3);
});

test('projectOnTempReferenceLine: вне отрезка → null', () => {
  const ref = tempReferenceLine({ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 });
  assert.equal(projectOnTempReferenceLine(ref, { x: -10, y: 0 }), null);
  assert.equal(projectOnTempReferenceLine(ref, { x: 110, y: 0 }), null);
});

test('distToTempReferenceLine: внутри отрезка', () => {
  const ref = tempReferenceLine({ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 });
  assert.equal(distToTempReferenceLine(ref, { x: 30, y: 40 }), 40);
});

test('distToTempReferenceLine: вне отрезка — до ближайшего конца', () => {
  const ref = tempReferenceLine({ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 });
  assert.equal(distToTempReferenceLine(ref, { x: -30, y: 40 }), 50); // до (0,0)
  assert.equal(distToTempReferenceLine(ref, { x: 130, y: 40 }), 50); // до (100,0)
});

test('tempReferenceSnapCandidates: все пары, курсор близко', () => {
  const pts = [
    { id: 1, x: 0, y: 0 },
    { id: 2, x: 100, y: 0 },
    { id: 3, x: 50, y: 100 }
  ];
  // Курсор близко к линии 1-2 (y=0)
  const cands = tempReferenceSnapCandidates(pts, { x: 50, y: 10 }, { maxDist: 20 });
  const kinds = cands.map(c => c.kind);
  assert.ok(kinds.includes('referenceMid'));
  assert.ok(kinds.includes('referenceLine'));
  // Должны быть кандидаты только для пары 1-2 (курсор далеко от 1-3 и 2-3)
  const midCandidates = cands.filter(c => c.kind === 'referenceMid');
  assert.equal(midCandidates.length, 1);
  assert.deepEqual({ x: midCandidates[0].x, y: midCandidates[0].y }, { x: 50, y: 0 });
});

test('tempReferenceSnapCandidates: курсор далеко — нет кандидатов', () => {
  const pts = [
    { id: 1, x: 0, y: 0 },
    { id: 2, x: 100, y: 0 }
  ];
  const cands = tempReferenceSnapCandidates(pts, { x: 50, y: 500 }, { maxDist: 20 });
  assert.deepEqual(cands, []);
});

test('tempReferenceSnapCandidates: меньше двух точек → пусто', () => {
  const cands = tempReferenceSnapCandidates([{ id: 1, x: 0, y: 0 }], { x: 30, y: 40 });
  assert.deepEqual(cands, []);
});

test('nearestTempPoint: ближайшая точка', () => {
  const pts = [
    { id: 1, x: 0, y: 0 },
    { id: 2, x: 100, y: 0 },
    { id: 3, x: 50, y: 100 }
  ];
  const near = nearestTempPoint(pts, { x: 55, y: 95 });
  assert.deepEqual(near, { x: 50, y: 100 });
});

test('nearestTempPoint: с maxDist', () => {
  const pts = [{ id: 1, x: 0, y: 0 }];
  assert.equal(nearestTempPoint(pts, { x: 100, y: 100 }, 50), null);
  assert.deepEqual(nearestTempPoint(pts, { x: 10, y: 10 }, 50), { x: 0, y: 0 });
});

/* ---------- session.back() для GET.POINTS на idx=0 ---------- */

test('back: GET.POINTS на idx=0 удаляет последнюю точку, сессия живая', () => {
  const s = createSession({
    steps: [{ get: GET.POINTS, key: 'pts', min: 2 }],
    onDone: () => {}
  });
  s.point({ x: 0, y: 0 });
  s.point({ x: 100, y: 0 });
  s.point({ x: 100, y: 100 });
  assert.equal(s.results.pts.length, 3);
  assert.equal(s.idx, 0);
  const ok = s.back();
  assert.equal(ok, true);
  assert.equal(s.results.pts.length, 2);
  assert.equal(s.done, false);
});

test('back: GET.POINTS на idx=0 без точек → false', () => {
  const s = createSession({
    steps: [{ get: GET.POINTS, key: 'pts', min: 2 }],
    onDone: () => {}
  });
  assert.equal(s.back(), false);
});

/* ---------- osnap: referenceLine/referenceMid ---------- */

test('osnap: KIND_BIT содержит referenceLine/referenceMid', () => {
  assert.equal(KIND_BIT.referenceLine, OSNAP.REFERENCE_LINE);
  assert.equal(KIND_BIT.referenceMid, OSNAP.REFERENCE_MID);
});

test('osnap: OSNAP_LABEL содержит referenceLine/referenceMid', () => {
  assert.ok(OSNAP_LABEL[OSNAP.REFERENCE_LINE]);
  assert.ok(OSNAP_LABEL[OSNAP.REFERENCE_MID]);
});

test('osnap: REFERENCE_LINE и REFERENCE_MID — уникальные биты', () => {
  assert.notEqual(OSNAP.REFERENCE_LINE, OSNAP.REFERENCE_MID);
  const all = Object.values(OSNAP).filter(v => v !== 0);
  const seen = new Set();
  for (const v of all) {
    assert.ok(!seen.has(v), `дубль бита: ${v}`);
    seen.add(v);
  }
});
