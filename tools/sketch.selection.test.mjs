// Юнит-тесты итерации 44: единица выделения (контур / операция / цепочка).
import test from 'node:test';
import assert from 'node:assert/strict';
import { unitKeyOf, unitElements, unitOf, boxSelectUnits, computeUnits, makeUnitsCache } from '../src/sketch/selection.js';
import * as M from '../src/sketch/model.js';

const sk = () => M.createSketch();

test('контур детали — единица', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0), c = M.addPoint(s, 10, 10), d = M.addPoint(s, 0, 10);
  M.addLine(s, a, b, { loop: 0 }); M.addLine(s, b, c, { loop: 0 });
  M.addLine(s, c, d, { loop: 0 }); M.addLine(s, d, a, { loop: 0 });
  const e0 = s.entities[1];
  assert.equal(unitKeyOf(s, e0).kind, 'contour');
  assert.equal(unitKeyOf(s, e0).key, 'contour:0');
  assert.equal(unitElements(s, unitOf(s, e0)).length, 4, 'весь контур — один элемент выбора');
});

test('операция — единица (роль важнее контура)', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  /* профиль выборки приходит с role='cut' + loop:0 (opsToSketch) — роль впереди */
  M.addLine(s, a, b, { role: 'cut', idx: 3, seg: 0, loop: 0 });
  const e0 = s.entities[0];
  assert.equal(unitKeyOf(s, e0).kind, 'cut');
  assert.equal(unitKeyOf(s, e0).key, 'cut:3');
});

test('дорисованный в операцию сегмент — часть операции', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  M.addLine(s, a, b, { role: 'cut', idx: 1, seg: 0 });
  const c = M.addPoint(s, 10, 5);
  M.addLine(s, b, c, { entityId: 'cut:1' });
  const ents = unitElements(s, unitOf(s, s.entities[1]));
  assert.equal(ents.length, 2, 'оба сегмента — одна операция');
});

test('свободная цепочка — единица', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0), c = M.addPoint(s, 10, 10);
  M.addLine(s, a, b); M.addLine(s, b, c);
  const u = unitOf(s, s.entities[0]);
  assert.equal(u.kind, 'chain');
  assert.equal(unitElements(s, u).length, 2, 'клик по звену — вся цепочка');
});

test('рамка по единицам: в окне — целиком, через — пересекает', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0), c = M.addPoint(s, 100, 100), d = M.addPoint(s, 0, 100);
  M.addLine(s, a, b, { loop: 0 }); M.addLine(s, b, c, { loop: 0 });
  M.addLine(s, c, d, { loop: 0 }); M.addLine(s, d, a, { loop: 0 });
  const inside = boxSelectUnits(s, { x0: -10, y0: -10, x1: 200, y1: 200 }, 'window');
  assert.equal(inside.length, 4, 'контур целиком в окне');
  const part = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'crossing');
  assert.equal(part.length, 4, 'через — единица пересекает рамку');
  const none = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'window');
  assert.equal(none.length, 0, 'в окне — единица не помещается');
  /* бесконечная прямая: в окно не помещается никогда, «через» — по пересечению */
  const s2 = sk();
  const p = M.addPoint(s2, 0, 0);
  M.addXLine(s2, p, 1, 0);
  assert.equal(boxSelectUnits(s2, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'crossing').length, 1,
    'прямая пересекает рамку');
  assert.equal(boxSelectUnits(s2, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'window').length, 0,
    'прямая в окно не помещается');
});

test('рамка нормализуется: перевёрнутые углы дают тот же результат', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0);
  M.addLine(s, a, b, { loop: 0 });
  const norm = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'crossing');
  const rev = boxSelectUnits(s, { x0: 60, y0: 10, x1: 50, y1: -10 }, 'crossing');
  assert.equal(norm.length, 1, 'отрезок пересекает рамку');
  assert.equal(rev.length, 1, 'перевёрнутая рамка — тот же результат');
  /* «в окне» — тоже: перевёрнутая рамка вмещает тот же элемент */
  const winNorm = boxSelectUnits(s, { x0: -10, y0: -10, x1: 200, y1: 200 }, 'window');
  const winRev = boxSelectUnits(s, { x0: 200, y0: 200, x1: -10, y1: -10 }, 'window');
  assert.equal(winNorm.length, 1, 'отрезок целиком в окне');
  assert.equal(winRev.length, 1, 'перевёрнутая рамка — тот же результат');
});

test('в окне — по габариту: окружность, торчащая за рамку, не выбрана', () => {
  const s = sk();
  const c = M.addPoint(s, 0, 0);
  M.addCircle(s, c, 50);
  const out = boxSelectUnits(s, { x0: -10, y0: -10, x1: 10, y1: 10 }, 'window');
  assert.equal(out.length, 0, 'окружность Ø100 не помещается в рамку 20×20');
});

test('элемент с миром операции (entityId) — часть операции', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  M.addLine(s, a, b, { entityId: 'cut:2' });
  const u = unitKeyOf(s, s.entities[0]);
  assert.equal(u.kind, 'cut', 'мир-владелец cut:2 даёт операцию');
  assert.equal(u.key, 'cut:2');
});

test('сегмент, нарисованный в контур, выбирается отдельно от контура', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0);
  M.addLine(s, a, b, { loop: 0 });
  /* конец сегмента склеен с вершиной контура (тот же узел) — как в редакторе */
  const d = M.addPoint(s, 100, 50);
  M.addLine(s, b, d, { entityId: 'contour:0' });
  const u = unitOf(s, s.entities[1]);
  assert.equal(u.kind, 'chain');
  assert.equal(unitElements(s, u).length, 1, 'ребро контура в цепочку не входит');
});

/* ── Кэш единиц выделения (итерация 44, задача 7) ─────────────────────────
   computeUnits — O(сущностей): на 10 500 сущностях 63 мс. В цикле
   отрисовки звать его нельзя, поэтому единицы считаются один раз на кадр. */

function contour4() {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0), c = M.addPoint(s, 10, 10), d = M.addPoint(s, 0, 10);
  M.addLine(s, a, b, { loop: 0 }); M.addLine(s, b, c, { loop: 0 });
  M.addLine(s, c, d, { loop: 0 }); M.addLine(s, d, a, { loop: 0 });
  return s;
}

test('computeUnits: выделена вся единица — ключ есть', () => {
  const s = contour4();
  const state = { sel: new Set(s.entities.map(e => e.id)), selGranular: false };
  const units = computeUnits(s, state);
  assert.equal(units.size, 1);
  assert.equal([...units][0], 'contour:0');
});

test('computeUnits: выделена часть единицы — ключа нет', () => {
  const s = contour4();
  const state = { sel: new Set([s.entities[0].id]), selGranular: false };
  assert.equal(computeUnits(s, state).size, 0, 'одно ребро — ещё не контур');
});

test('computeUnits: посегментный режим — единиц нет', () => {
  const s = contour4();
  const state = { sel: new Set(s.entities.map(e => e.id)), selGranular: true };
  assert.equal(computeUnits(s, state).size, 0, 'посегментно выделены элементы, не единицы');
});

test('makeUnitsCache: значение переиспользуется, пока выделение не менялось', () => {
  const s = contour4();
  const state = { sel: new Set(s.entities.map(e => e.id)), selGranular: false };
  const cache = makeUnitsCache(() => s, state);
  const v1 = cache.get();
  const v2 = cache.get();
  assert.equal(v1, v2, 'тот же Set — кэш сработал');
  state.sel = new Set([s.entities[0].id]);
  const v3 = cache.get();
  assert.notEqual(v3, v1, 'выделение изменилось — кэш пересчитан');
  assert.equal(v3.size, 0);
});

test('makeUnitsCache: invalidate() сбрасывает кэш', () => {
  const s = contour4();
  const state = { sel: new Set(s.entities.map(e => e.id)), selGranular: false };
  const cache = makeUnitsCache(() => s, state);
  const v1 = cache.get();
  cache.invalidate();
  const v2 = cache.get();
  assert.notEqual(v2, v1, 'после invalidate() значение пересчитано');
  assert.equal(v2.size, 1, 'но содержимое то же');
});

test('makeUnitsCache: замена скетча пересчитывает кэш (то же число элементов)', () => {
  const s = contour4();
  const state = { sel: new Set(s.entities.map(e => e.id)), selGranular: false };
  const cache = makeUnitsCache(() => s, state);
  const v1 = cache.get();
  assert.equal(v1.size, 1);
  /* отмена/замена скетча — НОВЫЙ объект с тем же числом элементов */
  const s2 = contour4();
  const box = { cur: s };
  const cache2 = makeUnitsCache(() => box.cur, state);
  cache2.get();
  box.cur = s2;
  state.sel = new Set(s2.entities.map(e => e.id));
  const v2 = cache2.get();
  assert.equal(v2.size, 1, 'новый скетч — единицы пересчитаны');
});
