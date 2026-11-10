/**
 * Юнит-тесты: пересчёт кромок при редактировании контура (src/sketch/edgeband.js).
 *
 * Правила (спека §33):
 *  1. ребро сохранилось → кромка остаётся, длина пересчитывается;
 *  2. ребро укорочено → кромка остаётся на укороченном;
 *  3. ребро удалено → кромка удаляется;
 *  4. ребро расщеплено → по БАЗИС (§22.5.5) кромка остаётся на одном новом
 *     сегменте; наше расширение (inherit) — наследуется всем частям;
 *  5. новые рёбра выреза → без кромки.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { remapButts, remapButtsBySource, assignButt, removeButt, buttAt, relateEdge, edgeLen } =
  await import('../src/sketch/edgeband.js');

const L = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const rect = () => ({ ccw: true, elems: [L(0, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] });
const withButts = (contour) => {
  const p = { contour, butts: [] };
  contour.elems.forEach((e, i) => {
    p.butts.push({
      mat: 'Кромка 1×19', matArt: 'K19', sign: 'K19', thick: 1, width: 19,
      allow: 1, clip: true, over: 0, elem: i, cutIndex: -1, len: edgeLen(e)
    });
  });
  return p;
};

test('remapButts: контур не изменён — кромки на месте, длины те же', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const r = remapButts(p, rect(), oldC);
  assert.equal(p.butts.length, 4);
  assert.equal(r.dropped, 0);
  assert.equal(r.changed, 0);
  assert.deepEqual(p.butts.map(b => b.elem).sort((a, b) => a - b), [0, 1, 2, 3]);
});

test('remapButts: ребро укорочено — кромка остаётся, длина пересчитана', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = { ccw: true, elems: [L(0, 0, 80, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] };
  const r = remapButts(p, newC, oldC);
  assert.equal(p.butts.length, 4, 'кромки не потеряны');
  const b0 = p.butts.find(b => b.elem === 0);
  assert.equal(b0.len, 80, 'длина ленты пересчитана');
  assert.ok(r.changed >= 1);
});

test('remapButts: ребро удалено — кромка удаляется', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = { ccw: true, elems: [L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] };
  const r = remapButts(p, newC, oldC);
  assert.equal(p.butts.length, 3);
  assert.equal(r.dropped, 1);
});

test('remapButts: сторона расщеплена вершиной — по БАЗИС кромка на одном сегменте', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = {
    ccw: true,
    elems: [L(0, 0, 50, 0), L(50, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)]
  };
  remapButts(p, newC, oldC, { inherit: false });
  assert.equal(p.butts.length, 4, 'кромка на одном из двух новых сегментов');
  const onBottom = p.butts.filter(b => b.elem === 0 || b.elem === 1);
  assert.equal(onBottom.length, 1);
});

test('remapButts: сторона расщеплена — наше расширение наследует кромку всем частям', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = {
    ccw: true,
    elems: [L(0, 0, 50, 0), L(50, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)]
  };
  remapButts(p, newC, oldC, { inherit: true });
  assert.equal(p.butts.length, 5, 'кромка на обоих новых сегментах');
  assert.ok(p.butts.some(b => b.elem === 0) && p.butts.some(b => b.elem === 1));
});

test('remapButts: вырез в стороне — части стороны с кромкой, рёбра выреза без кромки', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = {
    ccw: true,
    elems: [
      L(0, 0, 30, 0), L(30, 0, 30, -20), L(30, -20, 70, -20), L(70, -20, 70, 0), L(70, 0, 100, 0),
      L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)
    ]
  };
  remapButts(p, newC, oldC, { inherit: true });
  assert.ok(p.butts.some(b => b.elem === 0), 'первая часть стороны с кромкой');
  assert.ok(p.butts.some(b => b.elem === 4), 'вторая часть стороны с кромкой');
  assert.ok(!p.butts.some(b => b.elem === 1 || b.elem === 2 || b.elem === 3), 'рёбра выреза без кромки');
});

test('assignButt / removeButt / buttAt: кромка на конкретном ребре', () => {
  const c = rect();
  const p = { contour: c, butts: [] };
  const b = assignButt(p, c.elems, 1, { mat: 'Кромка 2×19', thick: 2, width: 19 });
  assert.ok(b, 'кромка назначена');
  assert.equal(b.elem, 1);
  assert.equal(b.cutIndex, -1);
  assert.equal(b.len, 50);
  assert.equal(p.butts.length, 1);
  assert.ok(buttAt(p, 1), 'кромка видна на ребре');
  assert.equal(removeButt(p, 1), true);
  assert.equal(p.butts.length, 0);
  assert.equal(removeButt(p, 1), false);
});

test('relateEdge: тип связи старого и нового ребра', () => {
  const oldE = L(0, 0, 100, 0);
  assert.equal(relateEdge(oldE, L(0, 0, 100, 0)), 'same');
  assert.equal(relateEdge(oldE, L(0, 0, 80, 0)), 'part');
  assert.equal(relateEdge(oldE, L(20, 0, 60, 0)), 'part');
  assert.equal(relateEdge(oldE, L(0, 40, 100, 40)), null);
});

/* ---------- привязка к ребру по источнику (id сущности скетча) ---------- */

test('remapButtsBySource: сторона растянута — кромка остаётся на своём ребре', () => {
  const oldC = rect();
  const p = withButts(oldC);
  // нижняя сторона растянута: концы сместились — по геометрии это «другое» ребро
  const newC = { ccw: true, elems: [L(0, 0, 140, 0), L(140, 0, 140, 50), L(140, 50, 0, 50), L(0, 50, 0, 0)] };
  const r = remapButtsBySource(p, newC, oldC, {
    inherit: true,
    src: ['e1', 'e2', 'e3', 'e4'],
    oldSrc: ['e1', 'e2', 'e3', 'e4'],
    newSrc: ['e1', 'e2', 'e3', 'e4']
  });
  assert.equal(p.butts.length, 4, 'кромки не потеряны');
  const b0 = p.butts.find(b => b.elem === 0);
  assert.equal(b0.len, 140, 'длина ленты пересчитана по новому ребру');
  assert.equal(r.dropped, 0);
});

test('remapButtsBySource: без источника — работает геометрия (ребро сохранилось)', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const r = remapButtsBySource(p, rect(), oldC, { inherit: true });
  assert.equal(p.butts.length, 4);
  assert.equal(r.dropped, 0);
});

test('remapButtsBySource: ребро удалено (источника нет) — кромка снимается', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = { ccw: true, elems: [L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] };
  const r = remapButtsBySource(p, newC, oldC, { inherit: true });
  assert.equal(p.butts.length, 3);
  assert.equal(r.dropped, 1);
});

test('remapButtsBySource: сторона расщеплена — кромка наследуется частям', () => {
  const oldC = rect();
  const p = withButts(oldC);
  const newC = {
    ccw: true,
    elems: [L(0, 0, 50, 0), L(50, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)]
  };
  remapButtsBySource(p, newC, oldC, { inherit: true });
  assert.equal(p.butts.length, 5, 'кромка на обоих новых сегментах');
  assert.ok(p.butts.some(b => b.elem === 0) && p.butts.some(b => b.elem === 1));
});

test('remapButtsBySource: скругление вершины — новое ребро без кромки, остальные едут', () => {
  const oldC = rect();
  const p = withButts(oldC);
  // вершина скруглена: две стороны заменены одной дугой (новый элемент)
  const newC = {
    ccw: true,
    elems: [
      { t: 'arc', c: { x: 90, y: 10 }, p1: { x: 100, y: 0 }, p2: { x: 90, y: 10 }, r: 10, dir: true },
      L(90, 10, 90, 50), L(90, 50, 0, 50), L(0, 50, 0, 0)
    ]
  };
  const r = remapButtsBySource(p, newC, oldC, { inherit: true });
  assert.equal(r.dropped, 2, 'кромки двух заменённых сторон сняты');
  assert.equal(p.butts.length, 2);
});

