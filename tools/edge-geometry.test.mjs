// tools/edge-geometry.test.mjs — E2: полосы кромок по торцам панели.

import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeRibbon, edgeRibbons, edgeBandZ, unEdgeRibbons, classifyEdgeTriangles, nearestOnEdgeElem } from '../src/ops/edge-geometry.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const contour = {
  ccw: true,
  elems: [
    line(0, 0, 100, 0),
    line(100, 0, 100, 50),
    line(100, 50, 0, 50),
    line(0, 50, 0, 0),
    { t: 'arc', c: { x: 50, y: 25 }, p1: { x: 60, y: 25 }, p2: { x: 50, y: 35 }, r: 10, dir: true },
  ],
};

test('E2: прямая кромка — полоса по толщине, 4 вершины / 2 треугольника', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 0, cutIndex: -1, mat: 'E', thick: 1, width: 19 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.ok(r);
  assert.equal(r.key, '0/-1');
  assert.equal(r.length, 100);
  assert.equal(r.positions.length, 2 * 2 * 3, 'две точки × низ/верх');
  assert.deepEqual(r.indices, [0, 1, 2, 1, 3, 2]);
  const zs = [];
  for (let i = 2; i < r.positions.length; i += 3) zs.push(r.positions[i]);
  assert.deepEqual([...new Set(zs)].sort((a, b) => a - b), [0, 16]);
});

test('E6: UV полосы — u по длине в метрах, v по зоне ленты', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 0, cutIndex: -1, mat: 'E', thick: 1, width: 19 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.equal(r.uvs.length, (r.positions.length / 3) * 2, 'uv на каждую вершину');
  // прямая 100 мм: u {0 .. 0.1}, v — z0/1000 и z1/1000
  const us = r.uvs.filter((_, i) => i % 2 === 0);
  assert.deepEqual([...new Set(us)].sort((a, b) => a - b), [0, 0.1]);
  const vs = [...new Set(r.uvs.filter((_, i) => i % 2 === 1))].sort((a, b) => a - b);
  assert.deepEqual(vs, [0, 0.016]);
});

test('E2: дуга дробится на хорды ≤ 2 мм', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 4, cutIndex: 0 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.ok(r);
  assert.equal(r.key, '4/0');
  assert.ok(r.positions.length / 6 > 4, 'дуга не из одной хорды');
  assert.ok(r.indices.length % 6 === 0);
});

test('E2: за пределами контура и без толщины — не падает', () => {
  const p = { contour, thickness: 0, butts: [{ elem: 99, cutIndex: -1 }, { elem: 1, cutIndex: -1 }] };
  const rs = edgeRibbons(p);
  assert.equal(rs.length, 1, 'битый elem отброшен');
  assert.deepEqual([rs[0].z0, rs[0].z1], [0, 1], 'толщина 0 → 1 мм');
});

test('E2: отрицательная толщина и свес — полоса в −Z', () => {
  const p = { contour, thickness: -16, butts: [{ elem: 0, cutIndex: -1, over: 2 }] };
  const r = edgeRibbon(p, p.butts[0]);
  assert.deepEqual([r.z0, r.z1], [-18, 2]);
  assert.deepEqual(edgeBandZ(-10, 0), { z0: -10, z1: 0 });
});

// ── K3: индикация торцов без кромки (красные маркеры) ────────────────────────

test('K3: unEdgeRibbons — нелицованные элементы контура, кроме кромлённых', () => {
  const p = { contour, thickness: 16, butts: [{ elem: 0, cutIndex: -1 }] };
  const rs = unEdgeRibbons(p);
  assert.deepEqual(rs.map(r => r.elem).sort((a, b) => a - b), [1, 2, 3, 4]);
  assert.ok(rs.every(r => r.missing === true), 'маркер missing');
  assert.ok(rs.every(r => r.cutIndex === -1), 'индикация не зависит от грани');
});

test('K3: без кромок вовсе — весь контур красный; с полным облицованием — пусто', () => {
  const none = unEdgeRibbons({ contour, thickness: 16, butts: [] });
  assert.equal(none.length, 5);
  const all = unEdgeRibbons({
    contour, thickness: 16,
    butts: [0, 1, 2, 3, 4].map(elem => ({ elem, cutIndex: -1 })),
  });
  assert.equal(all.length, 0, 'все торцы кромлённые');
  // битый elem отбрасывается тем же edgeRibbon
  const weird = unEdgeRibbons({ contour: { elems: [line(0, 0, 10, 0)] }, thickness: 16, butts: [] });
  assert.equal(weird.length, 1);
});

test('E-face: классификация торцов по контуру (line/arc/circle)', () => {
  // квадрат 100x50: рисуем 4 торцевых треугольника (по 2 вершины z=0/16),
  // один треугольник крышки (z=16) и стенку отверстия вдали от контура
  const contour = { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
    { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 50 } },
    { t: 'line', p1: { x: 100, y: 50 }, p2: { x: 0, y: 50 } },
    { t: 'line', p1: { x: 0, y: 50 }, p2: { x: 0, y: 0 } },
  ] };
  // 4 торца (по 1 треугольнику) + крышка + внутренняя стенка
  const pos = new Float32Array([
    // elem 0 (y=0)
    0, 0, 0, 100, 0, 0, 100, 0, 16,
    // elem 1 (x=100)
    100, 0, 0, 100, 50, 0, 100, 50, 16,
    // elem 2 (y=50)
    100, 50, 0, 0, 50, 0, 0, 50, 16,
    // elem 3 (x=0)
    0, 50, 0, 0, 0, 0, 0, 0, 16,
    // крышка z=16
    0, 0, 16, 100, 0, 16, 100, 50, 16,
    // внутренняя стенка (отверстие) — не контур
    40, 20, 0, 60, 20, 0, 60, 20, 16,
  ]);
  const { triEdge, along } = classifyEdgeTriangles(pos, contour.elems, { tol: 0.4 });
  assert.deepEqual(Array.from(triEdge), [0, 1, 2, 3, -1, -1]);
  assert.ok(along[1] > 0 && along[1] <= 100);
  assert.equal(nearestOnEdgeElem({ t: 'circle', c: { x: 0, y: 0 }, r: 10 }, 10, 0).dist < 1e-6, true);
  assert.equal(nearestOnEdgeElem({ t: 'circle', c: { x: 0, y: 0 }, r: 10 }, 0, 10).along > 15, true);
});
