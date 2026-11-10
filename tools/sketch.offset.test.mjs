/**
 * Юнит-тесты итерации 32: смещение — режимы стыка в ОТКАТЕ (SMLib отказался)
 * и знак радиуса дуги.
 *
 * Откат вызывается, когда SMLib не смог построить смещение (например, в
 * контуре есть окружность или нужны булевы операции). Раньше он игнорировал
 * режим стыка: «Угловая» молча превращалась в скругление.
 *
 * Запуск: node --test tools/sketch.offset.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { offsetLoopFallback } from '../src/sketch/geom2d.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Квадрат 100×60, обход против часовой стрелки. */
function square() {
  return [
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
    { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 60 } },
    { type: 'line', a: { x: 100, y: 60 }, b: { x: 0, y: 60 } },
    { type: 'line', a: { x: 0, y: 60 }, b: { x: 0, y: 0 } }
  ];
}

test('откат смещения: «Сглаженная» — скругления стыков', () => {
  const out = offsetLoopFallback(square(), 10, 'round');
  assert.ok(out, 'смещение построено');
  const arcs = out.filter(p => p.type === 'arc');
  assert.equal(arcs.length, 4, 'четыре скругления: ' + arcs.length);
  for (const a of arcs) assert.ok(near(a.r, 10, 1e-6), 'радиус скругления = Dl');
});

test('откат смещения: «Угловая» — мит, а НЕ скругление', () => {
  const out = offsetLoopFallback(square(), 10, 'sharp');
  assert.ok(out, 'смещение построено');
  assert.equal(out.filter(p => p.type === 'arc').length, 0, 'дуг нет — это мит');
  assert.equal(out.length, 4, 'четыре отрезка: ' + out.length);
  // мит на углу (100;0): смещённые прямые y=10 и x=90 → мит (90;10)
  const corner = out.find(p => near(p.a.x, 90, 1e-6) || near(p.b.x, 90, 1e-6));
  assert.ok(corner, 'есть отрезок до митовой точки (90;10)');
});

test('откат смещения: «Фаска» — угол срезан', () => {
  const out = offsetLoopFallback(square(), 10, 'chamfer');
  assert.ok(out, 'смещение построено');
  assert.equal(out.filter(p => p.type === 'arc').length, 0, 'дуг нет');
  // срез: концы отрезков отступают назад по каждой стороне на |Dl|
  const pts = out.flatMap(p => [p.a, p.b]);
  const hasCut = pts.some(q => near(q.x, 90, 1e-6) || near(q.y, 50, 1e-6)
    || near(q.x, 10, 1e-6) || near(q.y, 10, 1e-6));
  assert.ok(hasCut, 'есть срезанные концы');
});

test('откат смещения: радиус дуги — по знаку обхода', () => {
  /* Четверть круга R50 (обход против часовой стрелки) + две прямые.
     Смещение внутрь (Dl>0, нормаль влево) уменьшает радиус дуги. */
  const prims = [
    { type: 'arc', c: { x: 0, y: 0 }, r: 50, a1: 0, a2: Math.PI / 2, dir: true },
    { type: 'line', a: { x: 0, y: 50 }, b: { x: 0, y: 0 } },
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 50, y: 0 } }
  ];
  const out = offsetLoopFallback(prims, 10, 'round');
  assert.ok(out, 'смещение построено');
  const arc = out.find(p => p.type === 'arc');
  assert.ok(arc, 'дуга на месте');
  assert.ok(near(arc.r, 40, 1e-6), 'радиус уменьшился (50−10), а не вырос: ' + arc.r);
});

test('откат смещения: наружу (Dl<0) радиус дуги растёт', () => {
  const prims = [
    { type: 'arc', c: { x: 0, y: 0 }, r: 50, a1: 0, a2: Math.PI / 2, dir: true },
    { type: 'line', a: { x: 0, y: 50 }, b: { x: 0, y: 0 } },
    { type: 'line', a: { x: 0, y: 0 }, b: { x: 50, y: 0 } }
  ];
  const out = offsetLoopFallback(prims, -10, 'round');
  assert.ok(out, 'смещение построено');
  const arc = out.find(p => p.type === 'arc');
  assert.ok(arc && near(arc.r, 60, 1e-6), 'радиус вырос (50+10): ' + (arc && arc.r));
});
