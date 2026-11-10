// tools/solidcraft.test.mjs — порт инструментария solidcraft (транш ⑤).
//
// Проверяем две части переноса:
//   • реестр команд на CommandSpec (src/solidcraft/commands.js) — как в
//     solidcraft crates/engine/src/cmd/mod.rs:129;
//   • снаппинг Point/Mid/On/Align (src/solidcraft/snap.js) — порт
//     crates/ui-egui/src/drag_snap.rs: пороги 8/6/6 px, приоритет
//     точка → середина → кривая → выравнивание.

import test from 'node:test';
import assert from 'node:assert/strict';
import { commandSpec, createCommandRegistry } from '../src/solidcraft/commands.js';
import { findSnap, releaseConstraint, snapLabel, SNAP_PX } from '../src/solidcraft/snap.js';

// ─────────────────────────── реестр команд ───────────────────────────

test('CommandSpec: нормализация полей', () => {
  const s = commandSpec({ id: 'sketch.constraint.coincident', label: 'Совпадение', tab: 'СКИЕТЧ', panel: 'ОГРАНИЧЕНИЯ' });
  assert.equal(s.id, 'sketch.constraint.coincident');
  assert.equal(s.label, 'Совпадение');
  assert.equal(s.tab, 'СКИЕТЧ');
  assert.equal(s.panel, 'ОГРАНИЧЕНИЯ');
  assert.equal(s.undoable, true, 'по умолчанию команда попадает в историю');
  assert.equal(s.enabled({}), true);
  s.run({});
});

test('реестр: поиск по имени, алиасу и префиксу', () => {
  const reg = createCommandRegistry([
    { id: 'line', label: 'Отрезок', aliases: ['l', 'ln'], tab: 'СКИЕТЧ', panel: 'СОЗДАТЬ' },
    { id: 'circle', label: 'Окружность', aliases: ['c'], tab: 'СКИЕТЧ', panel: 'СОЗДАТЬ' },
  ]);
  assert.equal(reg.size, 2);
  assert.equal(reg.find('line').id, 'line');
  assert.equal(reg.find('L').id, 'line', 'поиск без учёта регистра');
  assert.equal(reg.find(' circ ').id, 'circle');
  assert.equal(reg.find('li').id, 'line', 'префиксное совпадение');
  assert.equal(reg.find('нету'), null);
});

test('реестр: фильтр палитры по названию, группе и параметрам', () => {
  const reg = createCommandRegistry([
    { id: 'a', label: 'Скрыть', tab: 'МОДЕЛЬ', panel: 'Видимость', params: 'Скрывает узлы' },
    { id: 'b', label: 'Показать', tab: 'МОДЕЛЬ', panel: 'Видимость', params: 'Показывает узлы' },
    { id: 'c', label: 'Экспорт STEP', tab: 'ФАЙЛ', panel: 'Экспорт', params: 'Геометрия STEP' },
  ]);
  assert.equal(reg.match('').length, 3);
  assert.equal(reg.match('видимость').length, 2, 'по группе');
  assert.equal(reg.match('step').length, 1, 'по названию');
  assert.equal(reg.match('геометрия').length, 1, 'по документации параметров');
  assert.equal(reg.byTab().get('МОДЕЛЬ').length, 2);
  assert.equal(reg.byPanel().get('МОДЕЛЬ / Видимость').length, 2);
});

test('реестр: горячие клавиши и выполнение', () => {
  let ran = null;
  const reg = createCommandRegistry([
    { id: 'save', label: 'Сохранить', shortcut: 'Ctrl+S', run: (ctx, p) => { ran = p; } },
    { id: 'off', label: 'Недоступно', enabled: () => false, run: () => { ran = 'нельзя'; } },
  ]);
  assert.equal(reg.shortcuts().get('ctrl+s').id, 'save');
  reg.run('save', {}, { a: 1 });
  assert.deepEqual(ran, { a: 1 });
  ran = null;
  reg.run('off', {});
  assert.equal(ran, null, 'недоступная команда не выполняется');
});

// ─────────────────────────── снаппинг ───────────────────────────

/** Эскиз: отрезок (0,0)–(10,0) и отрезок (20,5)–(30,15). */
function sketch() {
  return {
    points: [
      { id: 'p1', pos: [0, 0] },
      { id: 'p2', pos: [10, 0] },
      { id: 'p3', pos: [20, 5] },
      { id: 'p4', pos: [30, 15] },
    ],
    lines: [
      { id: 'l1', a: 'p1', b: 'p2' },
      { id: 'l2', a: 'p3', b: 'p4' },
    ],
    curves: [],
  };
}

test('снаппинг: точка (порог 8 px)', () => {
  const s = sketch();
  const snap = findSnap(s, [{ id: 'drag', pos: [10.3, 0.4] }], new Set(), 0.1);
  assert.ok(snap, 'захват найден');
  assert.equal(snap.kind, 'point');
  assert.equal(snap.target, 'p2');
  assert.deepEqual(snap.at, [10, 0]);
  assert.equal(snap.label, 'Pt');
  assert.deepEqual(releaseConstraint(snap), { cmd: 'coincident', params: { a: 'drag', b: 'p2' } });
});

test('снаппинг: середина отрезка', () => {
  const s = sketch();
  const snap = findSnap(s, [{ id: 'drag', pos: [5.2, 0.3] }], new Set(), 0.1);
  assert.ok(snap);
  assert.equal(snap.kind, 'mid');
  assert.equal(snap.target, 'l1');
  assert.deepEqual(snap.at, [5, 0]);
  assert.equal(snap.label, 'Mid');
  assert.deepEqual(releaseConstraint(snap), { cmd: 'midpoint', params: { point: 'drag', line: 'l1' } });
});

test('снаппинг: проекция на кривую (порог 6 px)', () => {
  const s = sketch();
  s.curves = [{
    id: 'c1',
    dist: (p) => Math.abs(p[1]),
    project: (p) => [p[0], 0],
  }];
  const snap = findSnap(s, [{ id: 'drag', pos: [7.5, 0.3] }], new Set(), 0.1);
  assert.ok(snap);
  assert.equal(snap.kind, 'on');
  assert.equal(snap.target, 'c1');
  assert.deepEqual(snap.at, [7.5, 0]);
  assert.equal(snap.label, 'On');
});

test('снаппинг: выравнивание по горизонтали (направляющая, без ограничения)', () => {
  const s = sketch();
  const snap = findSnap(s, [{ id: 'drag', pos: [40, 0.35] }], new Set(), 0.1);
  assert.ok(snap, 'выравнивание найдено');
  assert.equal(snap.kind, 'align');
  assert.equal(snap.target, null);
  assert.equal(snap.at[1], 0, 'точка выровнена по Y');
  assert.equal(snap.guides.length, 1, 'одна направляющая');
  assert.equal(snap.label, '', 'у выравнивания нет подписи');
  assert.equal(releaseConstraint(snap), null, 'выравнивание ограничения не ставит');
});

test('снаппинг: приоритет точка → середина → кривая → выравнивание', () => {
  const s = sketch();
  s.curves = [{ id: 'c1', dist: (p) => Math.abs(p[1]), project: (p) => [p[0], 0] }];
  // точка рядом с p2 и рядом с кривой ⇒ побеждает точка
  let snap = findSnap(s, [{ id: 'drag', pos: [10.2, 0.2] }], new Set(), 0.1);
  assert.equal(snap.kind, 'point');
  // рядом только с серединой l1 ⇒ середина
  snap = findSnap(s, [{ id: 'drag', pos: [5.2, 0.3] }], new Set(), 0.1);
  assert.equal(snap.kind, 'mid');
  // рядом только с кривой ⇒ кривая
  snap = findSnap(s, [{ id: 'drag', pos: [7.5, 0.3] }], new Set(), 0.1);
  assert.equal(snap.kind, 'on');
});

test('снаппинг: пороги в пикселях (8 / 6)', () => {
  const s = sketch();
  // 0.7 мм при 0.1 мм/px = 7 px ⇒ точка (порог 8 px) — захват есть
  assert.equal(findSnap(s, [{ id: 'd', pos: [10.7, 0] }], new Set(), 0.1).kind, 'point');
  // 0.9 мм = 9 px ⇒ точка вне порога (и не выровнена ни с одной точкой)
  assert.equal(findSnap(s, [{ id: 'd', pos: [10.9, 3.7] }], new Set(), 0.1), null);
  assert.equal(SNAP_PX.point, 8);
  assert.equal(SNAP_PX.curve, 6);
  assert.equal(SNAP_PX.align, 6);
});

test('снаппинг: переносимые точки не являются целью', () => {
  const s = sketch();
  const snap = findSnap(s, [{ id: 'p2', pos: [10.2, 0.2] }], new Set(['p2']), 0.1);
  assert.ok(!snap || snap.kind !== 'point', 'точка, которая едет сама, целью не является');
});

test('снаппинг: подавление (mmPx некорректен) — захвата нет', () => {
  const s = sketch();
  assert.equal(findSnap(s, [{ id: 'd', pos: [10.2, 0.2] }], new Set(), 0), null);
  assert.equal(findSnap(s, [], new Set(), 0.1), null);
});
