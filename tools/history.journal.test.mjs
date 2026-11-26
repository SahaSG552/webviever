// tools/history.journal.test.mjs — записи истории и их форма для журнала .b3d.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

import { createHistory } from '../src/history.js';

function mount() {
  const { document } = parseHTML('<!doctype html><html><body><div id="hist"></div></body></html>');
  document.defaultView.Element.prototype.scrollIntoView = () => {};
  globalThis.document = document;
  return createHistory(document.getElementById('hist'));
}

test('history: record не применяет операцию, push применяет', () => {
  const hist = mount();
  let applied = 0;
  hist.record('Скрипт: a.js', () => { applied++; }, () => {}, { kind: 'script' });
  assert.equal(applied, 0, 'record фиксирует уже выполненное изменение');
  hist.push('Правка', () => { applied++; }, () => {});
  assert.equal(applied, 1, 'push применяет операцию');
  assert.deepEqual(hist.journal().map((e) => e.name), ['Скрипт: a.js'],
    'обычные правки дерева не синтезируются в журнал .b3d без payload');
});

test('history: journal отдаёт rw/user/author/at/payload и откат', () => {
  const hist = mount();
  hist.record('Скрипт: a.js', () => {}, () => {}, {
    journalName: 'Выполнение скрипта: a.js',
    rw: 8,
    user: 'tester',
    author: 'unit',
    at: 1700000000000,
    payload: [{ name: 'angle', type: 0, kids: [] }],
  });
  const [entry] = hist.journal();
  assert.equal(entry.name, 'Выполнение скрипта: a.js');
  assert.equal(entry.rw, 8);
  assert.equal(entry.user, 'tester');
  assert.equal(entry.author, 'unit');
  assert.equal(entry.at, 1700000000000);
  assert.equal(entry.payload[0].name, 'angle');

  hist.undo();
  const back = hist.journal();
  assert.equal(back.length, 1, 'отменённая запись не попадает в журнал');
  assert.equal(back[0].name, 'Отмена 1 действий');
  assert.equal(back[0].rw, 10);
  assert.equal(back[0].at, 0);
  assert.equal(back[0].undoCount, 1);
});

test('history: update заменяет doFn уже записанного шага', () => {
  const hist = mount();
  let applied = 0;
  hist.record('Скрипт: a.js', () => {}, () => {});
  assert.equal(hist.update(hist.idx, () => { applied++; }), true);
  hist.undo();
  hist.redo();
  assert.equal(applied, 1, 'redo использует обновлённый снимок формы скрипта');
});

test('history: update не тронет запись в будущем (после undo)', () => {
  const hist = mount();
  hist.push('Правка', () => {}, () => {});
  hist.record('Скрипт: a.js', () => {}, () => {}, { kind: 'script' });
  hist.undo(); // запись скрипта ушла в future — обновить её нельзя
  assert.equal(hist.update(hist.idx + 1, () => {}), false, 'запись в будущем не обновляется');
});

test('history: clear обнуляет журнал', () => {
  const hist = mount();
  hist.record('Скрипт: a.js', () => {}, () => {});
  assert.equal(hist.journal().length, 1);
  hist.clear('Текущее состояние');
  assert.equal(hist.journal().length, 0);
});

test('history: упавшая операция не остаётся в истории', () => {
  const hist = mount();
  hist.record('Скрипт: baseline', () => {}, () => {});
  const before = hist.idx;
  assert.throws(() => hist.push('Плохая правка', () => { throw new Error('boom'); }, () => {}), /boom/);
  assert.equal(hist.idx, before, 'индекс истории не сдвинулся');
  assert.equal(hist.journal().map((e) => e.name).includes('Плохая правка'), false,
    'невыполненная операция не попала в журнал');
});
