// Юнит-тесты итерации 44: единица выделения (контур / операция / цепочка).
// Итерация 49: множественное посегментное выделение (Ctrl+Shift).
import test from 'node:test';
import assert from 'node:assert/strict';
import { unitKeyOf, unitElements, unitOf, boxSelectUnits, selectElements, toggleElement } from '../src/sketch/selection.js';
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

/* ─────────────── итерация 49: множественное посегментное выделение ─────────────── */

test('toggleElement добавляет элемент к посегментному выбору', () => {
  const s = sk();
  const state = { sel: new Set() };
  toggleElement(s, state, 5);
  assert.deepEqual([...state.sel], [5], 'элемент добавлен');
  toggleElement(s, state, 7);
  assert.deepEqual([...state.sel], [5, 7], 'второй элемент добавлен — выбор множественный');
});

test('toggleElement снимает уже выбранный элемент', () => {
  const s = sk();
  const state = { sel: new Set([5, 7]) };
  toggleElement(s, state, 5);
  assert.deepEqual([...state.sel], [7], 'повторный клик снимает элемент');
});

test('toggleElement не ломает выбор при пустом id', () => {
  const s = sk();
  const state = { sel: new Set([5]) };
  toggleElement(s, state, null);
  assert.deepEqual([...state.sel], [5], 'выбор не тронут');
});

test('selectElements по-прежнему ЗАМЕНЯЕТ выбор (вход в режим элементов)', () => {
  const s = sk();
  const state = { sel: new Set([1, 2, 3]) };
  selectElements(s, state, [9]);
  assert.deepEqual([...state.sel], [9], 'выбор заменён — старый контракт функции не меняем');
});