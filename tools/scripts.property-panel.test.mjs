// tools/scripts.property-panel.test.mjs — DOM-панель свойств операции (этап 3).
//
// Проверяем, что дерево `Action.Properties` превращается в строки
// label/control, изменение контрола пишет в модель и зовёт обработчик,
// группа сворачивается, а «Готово/Отмена» уходят в runtime.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createPropertiesApi } from '../src/scripts/api/properties.js';
import { createPropertyPanel } from '../src/scripts/ui/property-panel.js';

const LT = String.fromCharCode(60);
const close = (tag) => LT + '/' + tag + '>';

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    const { document, window } = parseHTML(LT + '!doctype html>' + LT + 'html>' + LT + 'head>' + close('head') + LT + 'body>' + close('body') + close('html'));
    return { document, window };
  } catch (e) {
    return null;
  }
}

function props() {
  return createPropertiesApi({
    readTextFile() { throw new Error('ENOENT'); },
    writeTextFile() { return true; },
    absolutePath: () => 'E:/scripts/x',
    warn() {},
  });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('панель свойств: строки label/control, значение и события', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const { document, window } = dom;
  const api = props();
  const g = api.NewGroup('Корпус');
  const n = g.NewNumber('Ширина', 600);
  const s = api.NewString('Имя', 'Бок');
  const c = api.NewCombo('Сторона', 'левая\nправая');
  const b = api.NewBool('Видимая', true);
  const mat = api.NewMaterial('Материал');

  let valueEvents = 0;
  n.OnValueChange = () => { valueEvents++; };
  const container = document.createElement('div');
  document.body.append(container);
  let finished = 0, cancelled = 0;
  const panel = createPropertyPanel({
    document,
    onFinish: () => { finished++; },
    onCancel: () => { cancelled++; },
    onPickMaterial: () => ({ Name: 'ДСП', Article: 'A1', Thickness: 16 }),
  });
  panel.render(container, { root: api, title: 'Параметры скрипта: x.js' });

  assert.equal(container.querySelector('.pv-title').textContent, 'Параметры скрипта: x.js');
  assert.equal(container.querySelectorAll('.pv-groupbody .pv-row').length, 1, 'дочерняя строка группы');
  assert.equal(container.querySelectorAll('.pv-row').length, 6, '5 корневых + дочерняя строка');

  const num = container.querySelectorAll('input[type=number]')[0];
  assert.equal(num.value, '600');
  num.value = '700';
  num.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  assert.equal(n.Value, 700);
  assert.equal(valueEvents, 1);
  assert.equal(container.querySelectorAll('input[type=number]')[0].value, '700', 'перерисовка сохранила значение');

  const combo = container.querySelector('select');
  assert.equal(combo.options.length, 2);
  combo.selectedIndex = 1;
  combo.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  assert.equal(c.Value, 'правая');
  assert.equal(c.ItemIndex, 1);

  const check = container.querySelector('input[type=checkbox]');
  check.checked = false;
  check.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  assert.equal(b.Value, false);

  const pick = container.querySelector('.pv-row .pv-pick');
  pick.dispatchEvent(new window.Event('click', { bubbles: true }));
  await tick();
  assert.equal(mat.Value.Name, 'ДСП');
  assert.equal(mat.Value.Thickness, 16);

  const buttons = [...container.querySelectorAll('button')];
  buttons.find((x) => x.textContent === 'Готово').dispatchEvent(new window.Event('click', { bubbles: true }));
  buttons.find((x) => x.textContent === 'Отмена').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(finished, 1);
  assert.equal(cancelled, 1);
});

test('панель свойств: скрытые/выключенные и сворачивание группы', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const { document, window } = dom;
  const api = props();
  const g = api.NewGroup('Группа');
  g.NewNumber('Скрытое', 1).Visible = false;
  g.NewNumber('Только чтение', 2).ReadOnly = true;
  const container = document.createElement('div');
  document.body.append(container);
  const panel = createPropertyPanel({ document });
  panel.render(container, { root: api, title: 't' });

  assert.equal(container.querySelectorAll('input[type=number]').length, 1);
  assert.equal(container.querySelector('input[type=number]').disabled, true);
  const head = container.querySelector('.pv-grouphead');
  head.dispatchEvent(new window.Event('click', { bubbles: true }));
  await tick();
  assert.equal(container.querySelector('.pv-groupbody'), null, 'группа свёрнута');
});
