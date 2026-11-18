// tools/scripts.combo-empty.test.mjs — e2e расхождения с Базисом: пустое комбо.
//
// В Базисе комбо с заполненным Items, но ItemIndex = -1 показывает ПУСТОЕ
// значение (пользователь обязан выбрать пункт руками). HTML-<select> при
// заполнении опций сам подставляет первый пункт — у дашборда «Фасады_мастер.js»
// из-за этого «Обработанные» сразу показывает заказ, которого скрипт не выбирал.
//
// Проверяем (linkedom — минимальный DOM, как в tools/draft3d.ui.test.mjs):
//  * ItemIndex -1 ⇒ select.selectedIndex = -1 («0 items»), первый пункт НЕ выбран;
//  * выбор пользователем (change) ⇒ ctl.ItemIndex синхронизирован + dispatch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { Form, ComboBox } from '../src/scripts/ui/controls.js';
import { createDomRenderer } from '../src/scripts/ui/dom.js';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;

function mkCtx() {
  let id = 0;
  return {
    nextId() { return ++id; },
    invalidate() {},
  };
}

function renderAll(renderer, forms) {
  renderer.render();
  return renderer;
}

test('комбо: ItemIndex -1 ⇒ в браузере ничего не выбрано (как в Базисе)', () => {
  const ctx = mkCtx();
  const forms = [];
  const renderer = createDomRenderer({
    doc: window.document,
    getForms: () => forms,
    dispatch: () => {},
  });

  const form = new Form(ctx, null, null);
  form.Caption = 'Задания';
  const combo = new ComboBox(ctx, form, form);
  form.addChild(combo);
  combo.Items.Add('3839 - Первый');
  combo.Items.Add('3867 - СРБ209');
  combo.ItemIndex = -1;
  forms.push(form);

  renderer.render();

  const el = renderer.elementOf(combo);
  assert.ok(el, 'элемент комбо создан');
  assert.equal(el.children.length, 2, 'опции Items перенесены в DOM');
  assert.equal(el.selectedIndex, -1, 'первый пункт НЕ подставлен сам — выбор пуст');
  assert.ok(!el.value, 'el.value пуст — gui_list покажет честное «0 items»');
  renderer.dispose();
});

test('комбо: выбор пользователем (change) ⇒ ItemIndex синхронизирован + событие', () => {
  const ctx = mkCtx();
  const forms = [];
  const events = [];
  const renderer = createDomRenderer({
    doc: window.document,
    getForms: () => forms,
    dispatch: (ctl, name) => events.push([ctl.kind, name]),
  });

  const form = new Form(ctx, null, null);
  const combo = new ComboBox(ctx, form, form);
  form.addChild(combo);
  combo.Items.Add('3839 - Первый');
  combo.Items.Add('3867 - СРБ209');
  forms.push(form);

  renderer.render();
  const el = renderer.elementOf(combo);
  // Браузер после лучшего знания: пользователь выбрал второй пункт, change пришёл.
  el.selectedIndex = 1;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));

  assert.equal(combo.itemIndex, 1, 'ctl.ItemIndex обновлён из DOM');
  assert.equal(combo.items[el.selectedIndex], '3867 - СРБ209');
  assert.deepEqual(events, [['combobox', 'OnEditValueChanged']],
    'OnEditValueChanged улетел в dispatch (загрузка задания 3867 → 19 панелей)');
  renderer.dispose();
});
