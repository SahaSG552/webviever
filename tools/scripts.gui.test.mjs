// tools/scripts.gui.test.mjs — GUI-слой скриптов (фаза Ф3).
//
// Ф3 по плану: «дашборд DXF открывается, клики работают». Проверяем три слоя:
//   1. модель контролов (без DOM) — фабрики, константы, все режимы записи
//      в StringGrid, VCL-свойства;
//   2. DOM — окно рисуется, раскладка абсолютная, значения попадают в элементы;
//   3. мост в realm — клик по кнопке вызывает функцию СКРИПТА (в его области),
//      ошибка обработчика уходит в журнал, а не роняет вьювер.
//
// realm — `node:vm` (как в scripts.test.mjs), DOM — linkedom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

import { createScriptRuntime } from '../src/scripts/runtime.js';

function createVmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ },
  };
}

function makeDom() {
  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  return { document, window };
}

function makeRuntime(files = {}, opts = {}) {
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: opts.scriptDir || 'E:/scripts/Sudden',
    document: opts.document || null,
    getModelState: opts.getModelState,
    onModelChanged: opts.onModelChanged,
    onScriptHistory: opts.onScriptHistory,
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, rt.scriptDir);
  return rt;
}

const logsOf = (rt, kind) => rt.lines().filter((l) => !kind || l.kind === kind).map((l) => l.text);

// ─────────────────────────────────────────────────── фабрики и константы

test('UI.components: десять фабрик из продакшн-скриптов', () => {
  const rt = makeRuntime();
  const UI = rt.realm.get('UI');
  for (const name of ['NewForm', 'NewLabel', 'NewButton', 'NewCheckBox', 'NewTextEdit',
    'NewGroupBox', 'NewScrollBox', 'NewListBox', 'NewComboBox', 'NewStringGrid']) {
    assert.equal(typeof UI.components[name], 'function', name);
  }
});

test('UI.components.NewPanel + Colors/Properties.Alignment контролов (бой: маска v20)', () => {
  const rt = makeRuntime({
    'p.js': [
      'var f = UI.components.NewForm(); f.Show();',
      'var pn = UI.components.NewPanel(f, f); pn.Left = 328; pn.Width = 202;',
      'var btn = UI.components.NewButton(f, pn);',
      'btn.Colors.AssignedColors = new Set([]);',
      'var lab = UI.components.NewLabel(f, pn); lab.Properties.Alignment.Horz = 2;',
      "system.log('P=' + pn.Width + ' H=' + lab.Properties.Alignment.Horz + ' C=' + (btn.Colors.AssignedColors instanceof Set));",
    ].join('\n'),
  });
  const res = rt.run('p.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().some((l) => l.text.includes('P=202 H=2 C=true')), rt.lines().map((l) => l.text).join(' | '));
});

test('UI.constants: значения (а не функции-заглушки), путь в две ступени', () => {
  const rt = makeRuntime();
  const C = rt.realm.get('UI').constants;
  assert.equal(C.formPosition.screenCenter, 'screenCenter');
  assert.equal(C.formBorderStyle.sizeable, 'sizeable');
  assert.equal(C.fontStyle.bold, 'bold');
  assert.equal(C.scrollStyle.vertical, 'vertical');
  assert.equal(C.gridOption.rowSelect, 'rowSelect');
  assert.equal(C.gridOption.horzLine, 'horzLine');
  assert.equal(C.mouseButton.left, 'left');
  assert.equal(C.cxEditBorderStyle.border3D, 'border3D');
  assert.equal(C.cxEditBorderStyle.borderNone, 'borderNone');
});

test('UI.dialogs: перечисления и RunMessageDialog/RunYesNoDialog', () => {
  const rt = makeRuntime({
    'd.js': `
      var D = UI.dialogs;
      system.log('T|' + D.DialogMessageType.confirmation + '/' + D.DialogMessageType.info);
      system.log('B|' + D.DialogMessageButton.yes + '/' + D.DialogMessageButton.no + '/' + D.DialogMessageResult.yes);
      system.log('OK|' + D.RunMessageDialog('готово', D.DialogMessageType.info, new Set([D.DialogMessageButton.ok])));
      system.log('YN|' + D.RunYesNoDialog('выполнить?', D.DialogMessageType.confirmation));
    `,
  });
  const res = rt.run('d.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(logsOf(rt).find(t => t.startsWith('T|')), 'T|confirmation/info');
  assert.equal(logsOf(rt).find(t => t.startsWith('B|')), 'B|yes/no/yes');
  assert.equal(logsOf(rt).find(t => t.startsWith('OK|')), 'OK|ok');
  assert.equal(logsOf(rt).find(t => t.startsWith('YN|')), 'YN|false');
});

// ─────────────────────────────────────────────────────────────── модель

test('StringGrid: все семь способов записи ячейки работают', () => {
  const rt = makeRuntime({
    'g.js': `
      var g = UI.components.NewStringGrid(null, null);
      g.ColCount = 3; g.RowCount = 3;
      g.Rows[0].Strings[0] = 'a';
      g.Rows[0].Items[1] = 'b';
      g.Rows[0][2] = 'c';
      g.Cols[0].Strings[1] = 'd';
      g.Cols[1].Items[1] = 'e';
      g.Cols[2][1] = 'f';
      g.Cells[0][2] = 'g';
      var row0 = g.Rows[0].ToStringArray();
      var row1 = g.Rows[1].ToStringArray();
      var row2 = g.Rows[2].ToStringArray();
    `,
  });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.deepEqual(rt.realm.get('row0'), ['a', 'b', 'c']);
  assert.deepEqual(rt.realm.get('row1'), ['d', 'e', 'f']);
  assert.deepEqual(rt.realm.get('row2'), ['g', '', '']);
});

test('ComboBox: элементы лежат в Properties.Items, как в Базисе', () => {
  const rt = makeRuntime({
    'c.js': `
      var cb = UI.components.NewComboBox(null, null);
      cb.Properties.Items.Add('DXF (R12)');
      cb.Properties.Items.Add('IGES');
      cb.ItemIndex = 1;
      var count = cb.Properties.Items.Count;
      var first = cb.Properties.Items[0];
      var picked = cb.ItemIndex;
    `,
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('count'), 2);
  assert.equal(rt.realm.get('first'), 'DXF (R12)');
  assert.equal(rt.realm.get('picked'), 1);
});

test('ListBox: Clear/Add/ItemIndex, sender.ItemIndex в обработчике', () => {
  const rt = makeRuntime({
    'l.js': `
      var lb = UI.components.NewListBox(null, null);
      lb.Items.Clear();
      lb.Items.Add('A'); lb.Items.Add('B');
      var picked = -1;
      lb.OnClick = function (sender) { picked = sender.ItemIndex; };
      lb.ItemIndex = 1;
      var before = picked;
    `,
  });
  const res = rt.run('l.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('before'), -1, 'обработчик сам по себе не зовётся');
  const lb = rt.realm.get('lb');
  assert.equal(lb.Items.Count, 2);
  assert.equal(lb.ItemIndex, 1);
});

test('шрифт: Style.Font и Font — один объект', () => {
  const rt = makeRuntime({
    'f.js': `
      var lab = UI.components.NewLabel(null, null);
      lab.Style.Font.Size = 14;
      var size = lab.Font.Size;
      lab.Font.Style = new Set([UI.constants.fontStyle.bold]);
      var bold = lab.Font.Style.has('bold');
    `,
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('size'), 14);
  assert.equal(rt.realm.get('bold'), true);
});

// ──────────────────────────────────────────────────────────────────── DOM

test('форма: Show() рисует окно в оверлее, дети — внутри тела формы', () => {
  const { document } = makeDom();
  const rt = makeRuntime({
    'f.js': `
      var f = UI.components.NewForm();
      f.Caption = 'Панель';
      f.Width = 320; f.Height = 180;
      f.Position = UI.constants.formPosition.screenCenter;
      var lab = UI.components.NewLabel(f, f);
      lab.Left = 8; lab.Top = 8; lab.Caption = 'Привет';
      var b = UI.components.NewButton(f, f);
      b.Left = 8; b.Top = 40; b.Width = 120; b.Height = 24; b.Caption = 'Пуск';
      f.Show();
    `,
  }, { document });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const overlay = document.querySelector('.bv-ui-overlay');
  assert.ok(overlay, 'оверлей скриптов создан');
  const form = document.querySelector('[data-bv-ui="form"]');
  assert.ok(form, 'окно отрисовано');
  assert.equal(form.querySelector('.bv-ui-form-cap').textContent, 'Панель');

  const label = form.querySelector('[data-bv-ui="label"]');
  assert.equal(label.textContent, 'Привет');
  assert.equal(label.style.left, '8px', 'раскладка абсолютная, как в VCL');
  assert.equal(label.style.top, '8px');

  const button = form.querySelector('[data-bv-ui="button"]');
  assert.equal(button.textContent, 'Пуск');
  assert.equal(button.parentNode.className, 'bv-ui-form-body', 'кнопка — внутри тела формы');
});

test('форма: Visible=false прячет окно, Show() — не модальное (скрипт идёт дальше)', () => {
  const { document } = makeDom();
  const rt = makeRuntime({
    'f.js': `
      var f = UI.components.NewForm();
      f.Caption = 'X';
      f.Show();
      var shown = f.shown;
      f.Visible = false;
      var after = 1 + 1;
    `,
  }, { document });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('shown'), true);
  assert.equal(rt.realm.get('after'), 2, 'Show() не блокирует — скрипт продолжился');
  rt.ui.syncNow();
  const form = document.querySelector('[data-bv-ui="form"]');
  assert.equal(form.style.display, 'none');
});

// ─────────────────────────────────────────────────────── мост событий в realm

test('клик по кнопке зовёт обработчик СКРИПТА (в его области)', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'f.js': `
      var clicks = 0;
      var lastCaption = '';
      var f = UI.components.NewForm();
      var b = UI.components.NewButton(f, f);
      b.Caption = 'Go';
      b.OnClick = function (sender) { clicks++; lastCaption = sender.Caption; };
      f.Show();
    `,
  }, { document });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const button = document.querySelector('[data-bv-ui="button"]');
  button.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(rt.realm.get('clicks'), 1, 'обработчик вызван один раз');
  assert.equal(rt.realm.get('lastCaption'), 'Go', 'sender — сам контрол');
});

test('ошибка в обработчике уходит в журнал и не роняет движок', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'f.js': `
      var f = UI.components.NewForm();
      var b = UI.components.NewButton(f, f);
      b.Caption = 'Boom';
      b.OnClick = function () { throw new Error('бум'); };
      f.Show();
    `,
  }, { document });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const button = document.querySelector('[data-bv-ui="button"]');
  assert.doesNotThrow(() => button.dispatchEvent(new window.Event('click', { bubbles: true })));
  assert.ok(logsOf(rt, 'warn').some((l) => l.includes('бум')), 'ошибка в журнале');
});

test('клик по ячейке сетки: sender.Row/sender.Col и значения в DOM', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'g.js': `
      var g = UI.components.NewStringGrid(null, null);
      g.ColCount = 2; g.RowCount = 2;
      g.Rows[0].Strings[0] = 'Шапка';
      g.Rows[1].Strings[1] = 'Хвост';
      var lastRow = -1, lastCol = -1;
      g.OnClick = function (sender) { lastRow = sender.Row; lastCol = sender.Col; };
      var f = UI.components.NewForm();
      f.Width = 300; f.Height = 200;
      UI.components.NewLabel(f, f);
      var host = UI.components.NewGroupBox(f, f);
      host.Left = 0; host.Top = 0; host.Width = 280; host.Height = 160;
      host.addChild(g);
      f.Show();
    `,
  }, { document });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const cell = document.querySelector('td[data-r="1"][data-c="1"]');
  assert.ok(cell, 'ячейка (1;1) отрисована');
  assert.equal(cell.textContent, 'Хвост');
  assert.equal(document.querySelector('td[data-r="0"][data-c="0"]').textContent, 'Шапка');

  cell.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(rt.realm.get('lastRow'), 1);
  assert.equal(rt.realm.get('lastCol'), 1);
});

test('ComboBox: смена значения зовёт Properties.OnEditValueChanged', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'c.js': `
      var cb = UI.components.NewComboBox(null, null);
      cb.Properties.Items.Add('DXF (R12)');
      cb.Properties.Items.Add('IGES');
      var picked = -1;
      cb.Properties.OnEditValueChanged = function (sender) { picked = sender.ItemIndex; };
      var f = UI.components.NewForm();
      f.Width = 200; f.Height = 120;
      f.addChild(cb);
      f.Show();
    `,
  }, { document });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const select = document.querySelector('[data-bv-ui="combobox"]');
  assert.equal(select.children.length, 2, 'элементы списка в DOM');
  select.selectedIndex = 1;
  select.dispatchEvent(new window.Event('change'));
  assert.equal(rt.realm.get('picked'), 1);
});

// ────────────────────────────────────────────────── глобалы и interaction

test('alert/confirm — глобалы realm; alert пишет в журнал', () => {
  const rt = makeRuntime({
    'a.js': `
      var kinds = typeof alert + ',' + typeof confirm;
      alert('привет');
    `,
  });
  const res = rt.run('a.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('kinds'), 'function,function');
  assert.ok(logsOf(rt, 'log').some((l) => l.includes('привет')));
});

test('interaction: обработчики мыши регистрируются и зовутся', () => {
  const rt = makeRuntime({
    'i.js': `
      var moves = 0, downs = 0;
      interaction.events.SetMouseMoveHandler(function (e) { moves++; });
      interaction.events.SetMouseDownHandler(function (e) { downs++; });
    `,
  });
  const res = rt.run('i.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.emitMouseMove(10, 20, 0);
  rt.ui.emitMouseDown(10, 20, 0);
  assert.equal(rt.realm.get('moves'), 1);
  assert.equal(rt.realm.get('downs'), 1);
});

test('interaction.windowData.GetPoint3D — точка от провайдера вьювера', () => {
  const rt = makeRuntime({
    'i.js': `var p = interaction.windowData.GetPoint3D();`,
  });
  rt.ui.setInteractionProvider({ getPoint3D: () => ({ x: 1, y: 2, z: 3 }) });
  const res = rt.run('i.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.deepEqual(rt.realm.get('p'), { x: 1, y: 2, z: 3 });
});


test('история: GUI-кнопка после run() обновляет after той же записи', () => {
  const { document, window } = makeDom();
  const root = {
    type: 'model', name: 'Model', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [],
  };
  const events = [];
  const rt = makeRuntime({
    'gui.js': `
      var f = UI.components.NewForm();
      var b = UI.components.NewButton(f, f);
      b.Caption = 'Построить';
      b.OnClick = function () {
        var p = objects3d.NewPanel(120, 80, objects3d.PanelOrientation.front);
        p.Name = 'GUI-панель';
        p.Build();
      };
      f.Show();
    `,
  }, {
    document,
    getModelState: () => ({ root, file: 'E:/m/model.b3d', article: null, selected: [] }),
    onModelChanged: () => {},
    onScriptHistory: (e) => events.push(e),
  });
  const res = rt.run('gui.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(events.length, 1, 'запись создана после run()');
  assert.equal(events[0].update, false);
  assert.equal(events[0].after.children.length, 0, 'в run() панелей ещё нет');

  rt.ui.syncNow();
  const button = document.querySelector('[data-bv-ui="button"]');
  button.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(events.length, 2, 'клик GUI обновил запись, а не создал вторую');
  assert.equal(events[1].update, true);
  assert.equal(events[1].after.children.length, 1, 'after содержит построенную панель');
});
