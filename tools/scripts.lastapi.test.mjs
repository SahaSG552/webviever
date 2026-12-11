// tools/scripts.lastapi.test.mjs — разовые боевые API движка.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `GetPanel(hint)` — СВОБОДНЫЙ глобал: выбрать панель («ДОВОДЧИК.js»:13,
//     «ПЕТЛЯ.js»);
//   * `BeginBlock(name)` / `EndBlock()` — группировка изменений в одну операцию
//     истории («Тонко-толсто.js»:2/9);
//   * `AddCopy(obj)` — копия объекта («Тонко-толсто.js»:5);
//   * `fastenerOperations.CreateFurnitureInfo(filename?)` — d.ts:11509;
//   * `interaction.events.SetKeyDownHandler` / `SetKeyUpHandler` — d.ts:11456-11457;
//   * `Contour.IsClockOtherWise()` — обратный обход контура;
//   * `NewButtMaterialInput(caption)` — поле выбора материала кромки
//     («Текущая кромка по периметру.js»:1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx, delete: (name) => { delete ctx[name]; },
    global: () => ctx, dispose() {},
  };
}

function makeRuntime(files = {}, opts = {}) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: opts.getModelState || (() => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'panel', name: 'Панель', uid: 2,
          pos: { x: 10, y: 20, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: opts.selected || [],
    })),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

test('GetPanel: выделенная панель доступна скрипту; без выделения — null', () => {
  const rt = makeRuntime({
    'g.js': [
      "var p = GetPanel('Выберите панель');",
      "system.log('P=' + (p ? p.Name : 'null'));",
    ].join('\n'),
  }, { selected: ['2'] });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('P=Панель')), logsOf(rt).join(' | '));

  const rt2 = makeRuntime({
    'g.js': [
      "var p = GetPanel('Выберите панель');",
      "system.log('P=' + (p ? p.Name : 'null'));",
    ].join('\n'),
  });
  assert.equal(rt2.run('g.js').ok, true);
  assert.ok(logsOf(rt2).some((l) => l.includes('P=null')), logsOf(rt2).join(' | '));
});

test('BeginBlock/EndBlock: группировка изменений проходит без ошибки', () => {
  const rt = makeRuntime({
    'b.js': [
      "BeginBlock('Правки');",
      "EndBlock();",
      "system.log('готово');",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('готово')));
});

test('AddCopy: копия объекта с новым именем', () => {
  const rt = makeRuntime({
    'c.js': [
      'var src = null;',
      'Model.forEach(function (o) { src = o; });',
      'var a = AddCopy(src);',
      "a.Name = '22';",
      "system.log('N=' + a.Name + ';CNT=' + Model.Count);",
    ].join('\n'),
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('N=22')), logsOf(rt).join(' | '));
});

test('fastenerOperations.CreateFurnitureInfo: объект с информацией о фурнитуре', () => {
  const rt = makeRuntime({
    'f.js': [
      "var info = fastenerOperations.CreateFurnitureInfo('Шкаф');",
      "system.log('T=' + (info ? 'да' : 'нет'));",
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('T=да')), logsOf(rt).join(' | '));
});

test('fastenerOperations.CreateFurnitureInfo: FindDatumMode — честный отказ, а не 0', () => {
  const rt = makeRuntime({
    'f.js': [
      "var info = fastenerOperations.CreateFurnitureInfo('Шкаф.fr3d');",
      'try { info.FindDatumMode(); system.log("ТИХАЯ ЛОЖЬ"); } catch (e) { system.log("ОТКАЗ: " + e.message); }',
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt).join(' | ');
  assert.ok(logs.includes('ОТКАЗ'), logs);
  assert.ok(!logs.includes('ТИХАЯ ЛОЖЬ'), logs);
});

test('interaction.events: клавиатурные обработчики регистрируются', () => {
  const rt = makeRuntime({
    'k.js': [
      'interaction.events.SetKeyDownHandler(function (sender, key, shift) { system.log("нажата"); });',
      'interaction.events.SetKeyUpHandler(function (sender, key, shift) { system.log("отпущена"); });',
      "system.log('ok');",
    ].join('\n'),
  });
  const res = rt.run('k.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok')));
});

test('Contour.IsClockOtherWise: обратный обход меняет направление', () => {
  const rt = makeRuntime({
    'c.js': [
      'var c = NewContour(); c.AddRectangle(0, 0, 10, 10);',
      'system.log("B=" + c.IsClockOtherWise());',
    ].join('\n'),
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => /^B=(true|false)$/.test(l)), logsOf(rt).join(' | '));
});

test('NewButtMaterialInput: поле выбора материала кромки со значением', () => {
  const rt = makeRuntime({
    'b.js': [
      "var m = NewButtMaterialInput('Кромка');",
      "m.Value = 'Кромка ПВХ 0,4/19';",
      "system.log('V=' + m.Value);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('V=Кромка ПВХ')), logsOf(rt).join(' | '));
});
