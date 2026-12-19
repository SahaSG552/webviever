// tools/positions.test.mjs — расстановка/проверка позиций (Basis-параметры).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPositions, arrangePositions, fixPositionConflicts, arrangeHierarchical, selectConflictUids } from '../src/positions.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const rect = (w, h) => [line(0, 0, w, 0), line(w, 0, w, h), line(w, h, 0, h), line(0, h, 0, 0)];
const panel = (uid, w, h, mat, artPos = '') => ({
  type: 'panel', uid, name: 'Д' + uid, artPos, desig: '', pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1],
  panel: { thickness: 16, tex: 0, mat, contour: { ccw: '1', elems: rect(w, h) }, holes: [], cuts: [], butts: [] },
  children: [],
});
const fastener = (uid, name, artPos = '') => ({
  type: 'fastener', uid, name, artPos, pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1],
  fast: { mat: name, drill: [] }, children: [],
});
const model = (kids) => ({ root: { type: 'model', uid: 100, children: kids }, article: {}, file: 't.b3d' });

test('arrange: одинаковые детали — один номер, шаг и старт', () => {
  const m = model([panel(1, 600, 400, 'Дуб'), panel(2, 600, 400, 'Дуб'), panel(3, 300, 200, 'Дуб')]);
  const a = arrangePositions(m, { start: 10, step: 2, groupSame: true, fasteners: false });
  assert.equal(a.get('1'), '10');
  assert.equal(a.get('2'), '10', 'одинаковая деталь — та же позиция');
  assert.equal(a.get('3'), '12');
});

test('arrange: без группировки каждая панель — свой номер', () => {
  const m = model([panel(1, 600, 400, 'Дуб'), panel(2, 600, 400, 'Дуб')]);
  const a = arrangePositions(m, { start: 1, step: 1, groupSame: false, fasteners: false });
  assert.equal(a.get('1'), '1');
  assert.equal(a.get('2'), '2');
});

test('arrange: промежуток между группами панелей и фурнитуры', () => {
  const m = model([panel(1, 600, 400, 'Дуб'), fastener(9, 'Конфирмат'), fastener(10, 'Конфирмат')]);
  const a = arrangePositions(m, { start: 1, step: 1, gap: 100, groupSame: true });
  assert.equal(a.get('1'), '1');
  assert.equal(a.get('9'), '102', 'фурнитура после промежутка');
  assert.equal(a.get('10'), '102', 'одинаковый крепёж — один номер');
});

test('arrange: onlyNew не трогает проставленные; onlyUids — только выделенные', () => {
  const m = model([panel(1, 600, 400, 'Дуб', '7'), panel(2, 300, 200, 'Дуб'), panel(3, 300, 200, 'Бук')]);
  const a = arrangePositions(m, { onlyNew: true, fasteners: false });
  assert.ok(!a.has('1') && a.has('2') && a.has('3'));
  assert.equal(a.get('2'), '1');
  const b = arrangePositions(m, { fasteners: false, onlyUids: new Set(['3']) });
  assert.deepEqual([...b.keys()], ['3']);
});

test('fix: только конфликты — скопированная деталь получает новый номер, оригинал не тронут', () => {
  const m = model([
    panel(1, 600, 400, 'Дуб', '25'),
    panel(2, 600, 400, 'Дуб', '25'),   // копия оригинала (та же деталь) — ок
    panel(3, 300, 200, 'Бук', '25'),   // изменённая копия: другой габарит/материал, тот же номер — конфликт
    panel(4, 100, 100, 'Бук'),          // без позиции
  ]);
  const a = fixPositionConflicts(m, { start: 1, step: 1 });
  assert.ok(!a.has('1') && !a.has('2'), 'корректные номера не меняем');
  assert.equal(a.get('3'), '26', 'конфликтующий дубликат перенумерован после максимального');
  assert.equal(a.get('4'), '27', 'деталь без позиции получила следующий свободный');
});

test('fix: одинаковая деталь с разными номерами приводится к первому', () => {
  const m = model([panel(1, 600, 400, 'Дуб', '25'), panel(2, 600, 400, 'Дуб', '9')]);
  const a = fixPositionConflicts(m, {});
  assert.equal(a.get('2'), '25');
  assert.ok(!a.has('1'));
});

test('fix: нет конфликтов — пустой результат', () => {
  const m = model([panel(1, 600, 400, 'Дуб', '1'), panel(2, 300, 200, 'Бук', '2')]);
  assert.equal(fixPositionConflicts(m, {}).size, 0);
});

test('selectConflictUids: участники дублей', () => {
  const m = model([panel(1, 600, 400, 'Дуб', '5'), panel(2, 300, 200, 'Дуб', '5')]);
  assert.deepEqual(selectConflictUids(checkPositions(m)).sort(), ['1', '2']);
});

test('hierarchical: сборки получают номера, панели внутри — «сборка.n»', () => {
  const block = (uid, kids) => ({ type: 'block', uid, name: 'Блок' + uid, artPos: '', pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1], children: kids });
  const m = model([
    block(50, [panel(1, 600, 400, 'Дуб'), panel(2, 600, 400, 'Дуб'), panel(3, 300, 200, 'Бук')]),
    panel(4, 100, 100, 'Бук'),
  ]);
  const { assign, desig } = arrangeHierarchical(m, { start: 1, step: 1, gap: 10, groupSame: true });
  assert.equal(assign.get('50'), '1', 'сборка — первый номер');
  assert.equal(assign.get('1'), '1.1');
  assert.equal(assign.get('2'), '1.1', 'одинаковые внутри сборки — один номер');
  assert.equal(assign.get('3'), '1.2');
  assert.equal(desig.get('1'), '1.1', 'обозначение потомка сборки — иерархическое');
  assert.equal(assign.get('4'), '12', 'панель вне сборки — после сборки с промежутком');
});

test('check: дубли номеров и одинаковые детали с разными позициями', () => {
  const m = model([
    panel(1, 600, 400, 'Дуб', '5'),
    panel(2, 300, 200, 'Дуб', '5'),   // тот же номер, другая деталь
    panel(3, 600, 400, 'Дуб', '9'),   // та же деталь, что 1, но номер другой
    panel(4, 100, 100, 'Бук'),        // без позиции
  ]);
  const c = checkPositions(m);
  assert.equal(c.total, 4);
  assert.deepEqual(c.missing, ['4']);
  assert.ok(c.dup.some((d) => d.num === 5), 'дубль номера 5');
  assert.ok(c.same.some((s) => s.nums.includes('5') && s.nums.includes('9')), 'одинаковая деталь: 5 и 9');
});
