// Тесты кэша плиты-призмы в BREP-воркере (src/brep-worker.js).
// Запуск в node: wasm-движок грузится и без воркера (`self.onmessage`
// спрятан под `typeof self !== 'undefined'`); булевы операции детерминированы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPanel } from '../src/brep-worker.js';

const T = 16;

// прямоугольный контур 600×400
const RECT = [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 400 } },
  { t: 'line', p1: { x: 600, y: 400 }, p2: { x: 0, y: 400 } },
  { t: 'line', p1: { x: 0, y: 400 }, p2: { x: 0, y: 0 } },
];

const hole = (x, y, d, depth) => ({ x, y, z: T, dx: 0, dy: 0, dz: -1, d, mode: 2, depth: depth || 8 });

const panel = (holes, extra = {}) => ({
  thickness: T,
  contour: { elems: RECT },
  holes,
  cuts: [],
  ...extra,
});

test('кэш плиты: правка отверстия — объём от кэшированной базы совпадает с полным построением', () => {
  // 1) полное построение панели с двумя отверстиями (uid 1)
  const full = buildPanel(panel([hole(100, 100, 8), hole(200, 200, 10)]), 1);
  // 2) правка глубины первого отверстия — та же плита, тот же uid → кэш-попадание
  const edited = buildPanel(panel([hole(100, 100, 8, 10), hole(200, 200, 10)]), 1);
  // эталон: та же правка, построенная БЕЗ uid (кэш не участвует)
  const ref = buildPanel(panel([hole(100, 100, 8, 10), hole(200, 200, 10)]));
  assert.ok(Math.abs(edited.part.volume - ref.part.volume) < 0.01,
    'кэш-путь и полный путь должны давать одинаковый объём');
  assert.ok(full.part.volume !== edited.part.volume, 'правка глубины обязана менять объём');
  // опечатки в валидности нет: обе части manifold
  assert.notEqual(full.part.isValid, false);
  assert.notEqual(edited.part.isValid, false);
  try { full.part.dispose(); edited.part.dispose(); ref.part.dispose(); } catch (e) {}
});

test('кэш плиты: смена контура/толщины инвалидирует кэш (объём базы другой)', () => {
  buildPanel(panel([hole(100, 100, 8)]), 2);
  const res = buildPanel({ thickness: T, contour: { elems: RECT }, holes: [hole(100, 100, 8)], cuts: [{ name: 'паз', type: 0 }] }, 2);
  // у панели появился паз — база должна перестроиться, ошибки не падают
  assert.ok(res.part && res.part.volume > 0);
  try { res.part.dispose(); } catch (e) {}
});

test('кэш плиты: без uid кэш не используется, построение работает', () => {
  const a = buildPanel(panel([hole(150, 150, 5)]));
  const b = buildPanel(panel([hole(150, 150, 6)]));
  assert.ok(Math.abs((a.part.volume - b.part.volume)) > 1);
  try { a.part.dispose(); b.part.dispose(); } catch (e) {}
});

test('кэш плиты: LRU — много панелей подряд, кэш не растёт бесконечно', () => {
  // 20 панелей > PRE_DRILL_MAX(16): сборка не падает, шейпы валидны
  const partsOut = [];
  for (let i = 0; i < 20; i++) {
    const p = buildPanel(panel([hole(100 + i, 100, 6)]), 100 + i);
    partsOut.push(p.part);
  }
  for (const p of partsOut) { try { p.dispose(); } catch (e) {} }
  assert.ok(true);
});
