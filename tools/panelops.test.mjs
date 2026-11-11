// tools/panelops.test.mjs — smoke-тесты чистой логики panelops (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupCuts, groupHoles, flipHoleSide, addHole, addCut, resizeCut, cutMetrics, holeCylinder, holeMetrics, editHole } from '../src/ops/edit.js';

test('groupCuts: типы ptype/type → группы с indices', () => {
  const cuts = [{ ptype: '3' }, { ptype: '5' }, { ptype: '7' }, { type: '2' }, { ptype: '8' }, { ptype: '1' }];
  const g = groupCuts(cuts);
  const byKind = Object.fromEntries(g.map(x => [x.kind, x.indices]));
  assert.deepEqual(byKind.straight, [0]);
  assert.deepEqual(byKind.bevel, [1]);
  assert.deepEqual(byKind.round, [2]);
  assert.deepEqual(byKind.contour, [3, 4]);
  assert.deepEqual(byKind.other, [5]);
  // порядок групп
  assert.deepEqual(g.map(x => x.kind), ['straight', 'bevel', 'round', 'other', 'contour']);
});

test('groupCuts: пустые группы не включаются', () => {
  const g = groupCuts([{ ptype: '3' }]);
  assert.equal(g.length, 1);
  assert.equal(g[0].kind, 'straight');
});

test('groupHoles: вертикальные/торцевые', () => {
  const holes = [{ dx: 0, dy: 0, dz: 1 }, { dx: 1, dy: 0, dz: 0 }, { dx: 0.5, dy: 0, dz: 0.5 }];
  const g = groupHoles(holes);
  assert.equal(g.length, 2);
  const vert = g.find(x => x.kind === 'vert'), edge = g.find(x => x.kind === 'edge');
  assert.deepEqual(vert.indices, [0]);
  assert.deepEqual(edge.indices.sort((a, b) => a - b), [1, 2]);
});

test('flipHoleSide: вертикальное +Z → -Z, z не двигается', () => {
  const h = { x: 10, y: 20, z: 8, dx: 0, dy: 0, dz: 1, depth: 8 };
  const ok = flipHoleSide(h, 16);
  assert.equal(ok, true);
  assert.equal(h.dz, -1);
  assert.equal(h.z, 8);
  assert.ok(h.depth > 0);
});

test('flipHoleSide: обратный flip возвращает +Z', () => {
  const h = { x: 0, y: 0, z: 8, dx: 0, dy: 0, dz: -1, depth: 8 };
  flipHoleSide(h, 16);
  assert.equal(h.dz, 1);
});

test('flipHoleSide: нулевой вектор → false, данные не тронуты', () => {
  const h = { x: 1, y: 2, z: 3, dx: 0, dy: 0, dz: 0, depth: 5 };
  const snap = JSON.stringify(h);
  assert.equal(flipHoleSide(h, 16), false);
  assert.equal(JSON.stringify(h), snap);
});

test('addHole: центр контура, вертикальное, mode=1 (сквозное), Ø10', () => {
  const panel = {
    thickness: 16,
    contour: { ccw: true, elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
      { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 200 } },
      { t: 'line', p1: { x: 400, y: 200 }, p2: { x: 0, y: 200 } },
      { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } }
    ] },
    holes: []
  };
  const i = addHole(panel);
  assert.equal(i, 0);
  assert.equal(panel.holes.length, 1);
  const h = panel.holes[0];
  assert.equal(h.d, 10);
  assert.ok(Math.abs(h.dz) > 0.9);
  assert.equal(String(h.mode), '1');
  assert.ok(Math.abs(h.x - 200) < 1);
  assert.ok(Math.abs(h.y - 100) < 1);
  assert.ok(Math.abs(h.depth - 16) < 1);
});

test('addHole: вход на грани, а не в середине плиты (иначе сверло наполовину снаружи)', () => {
  const panel = {
    thickness: 19,
    contour: { ccw: true, elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
      { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 200 } },
      { t: 'line', p1: { x: 400, y: 200 }, p2: { x: 0, y: 200 } },
      { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } }
    ] },
    holes: []
  };
  const i = addHole(panel);
  const h = panel.holes[i];
  // вход = точка на грани (lowZ=0 / highZ=thk), глубина уходит в материал
  assert.ok(h.z === 0 || h.z === 19, 'вход на грани, не в середине: z=' + h.z);
  assert.equal(h.depth, 19, 'глубина = толщина');
  // центр сверла (как в brep-worker: вход + dir*depth/2) — в середине плиты
  const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0) || 1;
  const center = h.z + (h.dz / len) * h.depth / 2;
  assert.ok(Math.abs(center - 9.5) < 1e-6, 'центр сверла в середине плиты, а не снаружи: ' + center);
});

// Сверло: вход = h.z (точка на грани), глубина В МАТЕРИАЛ. Если центрировать сверло
// в точке входа (как было при dz=0), половина глубины уходит наружу.
test('holeCylinder: вход на грани, сквозное = толщина, без направления → +Z', () => {
  const c = holeCylinder({ x: 10, y: 20, z: 0, dz: 1, depth: 19, d: 10, mode: '0' }, 19);
  assert.equal(c.depth, 19);
  assert.equal(c.through, true);
  assert.ok(Math.abs(c.center.z - 9.5) < 1e-9, 'центр сверла в середине плиты');
  // без направления: сверло от точки входа вверх, а не по центру плиты
  const z0 = holeCylinder({ x: 0, y: 0, z: 0, depth: 16, d: 8, mode: '2' }, 16);
  assert.equal(z0.dir.z, 1);
  assert.ok(Math.abs(z0.center.z - 8) < 1e-9, 'центр = вход + глубина/2');
  assert.ok(z0.center.z - z0.depth / 2 < 0.01, 'сверло начинается на грани');
  // вход с верхней грани и вниз
  const top = holeCylinder({ x: 0, y: 0, z: 19, dz: -1, depth: 13, d: 10, mode: '2' }, 19);
  assert.ok(Math.abs(top.center.z - 12.5) < 1e-9, 'центр = 19 − 13/2');
  assert.ok(Math.abs(top.dir.z + 1) < 1e-9);
});

// Режим отверстия: в реальных данных БАЗИС mode=1 — сквозное, mode=2 — по глубине
// (mode=0 в данных не встречается). При mode=1 глубина игнорируется → отверстие сквозное.
test('holeCylinder: mode=1 — сквозное, mode=2 — по глубине', () => {
  const a = holeCylinder({ x: 0, y: 0, z: 0, dz: 1, depth: 5, d: 10, mode: '1' }, 16);
  assert.equal(a.through, true);
  assert.equal(a.depth, 16, 'сквозное = во всю толщину');
  const b = holeCylinder({ x: 0, y: 0, z: 0, dz: 1, depth: 5, d: 10, mode: '2' }, 16);
  assert.equal(b.through, false);
  assert.equal(b.depth, 5, 'глухое = по глубине');
  // глубина ≥ толщины — сквозное при любом режиме
  const c = holeCylinder({ x: 0, y: 0, z: 0, dz: 1, depth: 16, d: 10, mode: '2' }, 16);
  assert.equal(c.through, true);
  assert.equal(holeMetrics({ x: 0, y: 0, z: 0, dz: 1, depth: 5, d: 10, mode: '1' }, 16).through, true);
  assert.equal(holeMetrics({ x: 0, y: 0, z: 0, dz: 1, depth: 5, d: 10, mode: '2' }, 16).through, false);
});

// Правка глубины сквозного отверстия: режим сквозного снимается, иначе выделение
// (и геометрия) остаются по старой глубине.
test('editHole: глубина меньше толщины снимает сквозной режим', () => {
  const h = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, d: 10, depth: 19, mode: '1' };
  editHole(h, 19, { depth: 5 });
  assert.equal(h.depth, 5);
  assert.equal(h.mode, '2', 'сквозной режим снят');
  const c = holeCylinder(h, 19);
  assert.equal(c.depth, 5, 'выделение/геометрия — по новой глубине');
});

test('addCut: прямой 12×8 с prof-прямоугольником', () => {
  const panel = {
    thickness: 16,
    contour: { ccw: true, elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 300, y: 0 } },
      { t: 'line', p1: { x: 300, y: 0 }, p2: { x: 300, y: 100 } },
      { t: 'line', p1: { x: 300, y: 100 }, p2: { x: 0, y: 100 } },
      { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } }
    ] },
    cuts: []
  };
  const i = addCut(panel);
  assert.equal(i, 0);
  assert.equal(panel.cuts.length, 1);
  const c = panel.cuts[0];
  assert.equal(String(c.ptype), '3');
  assert.ok(c.prof && c.prof.elems.length >= 4);
  assert.equal(c.w, 12);
  assert.equal(c.d, 8);
});

test('resizeCut: негеометрический профиль (арки) не перестраивается', () => {
  const prof = { ccw: false, elems: [
    { t: 'arc', c: { x: -15, y: 19 }, p1: { x: -15.241, y: 16.01 }, p2: { x: -18, y: 19 }, dir: '0', r: 3, a1: '180', a2: '265.397' },
    { t: 'line', p1: { x: -18, y: 19 }, p2: { x: -18, y: 21 } },
    { t: 'arc', c: { x: -15.207, y: 4.01 }, p1: { x: -15.207, y: 16.01 }, p2: { x: -6.083, y: 11.804 }, dir: '0', r: 12, a1: '40.505', a2: '90' },
    { t: 'line', p1: { x: -15.241, y: 16.01 }, p2: { x: -15.207, y: 16.01 } },
    { t: 'arc', c: { x: 0, y: 17 }, p1: { x: 0, y: 9 }, p2: { x: -6.083, y: 11.804 }, dir: '0', r: 8, a1: '220.505', a2: '270' },
    { t: 'arc', c: { x: 15, y: 19 }, p1: { x: 15.241, y: 16.01 }, p2: { x: 18, y: 19 }, dir: '1', r: 3, a1: '274.603', a2: '0' },
    { t: 'line', p1: { x: 18, y: 19 }, p2: { x: 18, y: 21 } },
    { t: 'arc', c: { x: 15.207, y: 4.01 }, p1: { x: 15.207, y: 16.01 }, p2: { x: 6.083, y: 11.804 }, dir: '1', r: 12, a1: '90', a2: '139.495' },
    { t: 'line', p1: { x: 15.241, y: 16.01 }, p2: { x: 15.207, y: 16.01 } },
    { t: 'arc', c: { x: 0, y: 17 }, p1: { x: 0, y: 9 }, p2: { x: 6.083, y: 11.804 }, dir: '1', r: 8, a1: '270', a2: '319.495' },
    { t: 'line', p1: { x: -18, y: 21 }, p2: { x: 18, y: 21 } }
  ] };
  const cut = { w: 0, d: 0, prof };
  const before = JSON.stringify(prof);
  assert.equal(resizeCut(cut, 19, 10, 4), true);
  assert.equal(cut.w, 10);
  assert.equal(cut.d, 4);
  assert.equal(JSON.stringify(cut.prof), before); // геометрия не тронута
});

test('resizeCut: ширина меняется, ориентация prof (ccw) сохраняется', () => {
  // ccw=1 ⇔ сумма (x1*y2−x2*y1) > 0 — как в данных БАЗИС
  const mk = ccw => ({ w: 10, d: 4, prof: { ccw, elems: ccw ? [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 10, y: 4 } },
    { t: 'line', p1: { x: 10, y: 4 }, p2: { x: 0, y: 4 } },
    { t: 'line', p1: { x: 0, y: 4 }, p2: { x: 0, y: 0 } }
  ] : [
    { t: 'line', p1: { x: 0, y: 4 }, p2: { x: 10, y: 4 } },
    { t: 'line', p1: { x: 10, y: 4 }, p2: { x: 10, y: 0 } },
    { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 0, y: 0 } },
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 4 } }
  ] } });
  for (const ccw of [true, false]) {
    const c = mk(ccw);
    assert.equal(resizeCut(c, 16, 14, 4), true);
    assert.equal(c.w, 14);
    assert.equal(c.d, 4);
    assert.equal(c.prof.ccw, ccw);
    // знак площади контура совпадает с флагом
    let s = 0;
    for (const e of c.prof.elems) s += e.p1.x * e.p2.y - e.p2.x * e.p1.y;
    assert.equal(s > 0, ccw);
    // профиль остаётся прямоугольником w×d
    const m = cutMetrics(c, 16);
    assert.equal(Math.round(m.w), 14);
    assert.equal(Math.round(m.d), 4);
  }
});
