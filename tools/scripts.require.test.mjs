// tools/scripts.require.test.mjs — `system.require`: загрузка локального модуля.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * «Пазы из БазисМебельщика2.js»:1-2 —
//     `system.require('CutEdgeBazis._js'); myCutEdgeBazis = new CutEdgeBazis.Obj();`
//     (файл лежит рядом со скриптом; расширение `.js` у Базиса переименовано
//     в `._js`, чтобы не запускался двойным кликом);
//   * сам модуль: `system.require('xmlw3cdom._js'); system.require('xmlsax._js');`
//     и объявляет конструктор `CutEdgeBazis.Obj`.
//
// Контракт: модуль исполняется в общей области скрипта (как `system.include`),
// а `system.require` возвращает объект с его экспортами (новые глобалы).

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

test('system.require: модуль исполняется, экспорты доступны', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
  });
  rt.addScriptFile('lib/CutEdgeBazis._js', [
    "if (typeof(CutEdgeBazis) == 'undefined') CutEdgeBazis = function () {};",
    'CutEdgeBazis.Obj = function () { return this; };',
    "CutEdgeBazis.Obj.prototype.hello = function () { return 'привет'; };",
  ].join('\n'), 'E:/scripts/Sudden');
  rt.addScriptFile('main.js', [
    "var mod = system.require('lib/CutEdgeBazis._js');",
    'var obj = new mod.CutEdgeBazis.Obj();',
    "system.log('H=' + obj.hello() + ';N=' + (mod.CutEdgeBazis ? 'да' : 'нет'));",
  ].join('\n'), 'E:/scripts/Sudden');

  const res = rt.run('main.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().some((l) => l.text.includes('H=привет;N=да')), rt.lines().map((l) => l.text).join(' | '));
});

test('system.require: имя с `._js` находит и обычный `.js`', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
  });
  rt.addScriptFile('helper.js', "var Helper = { ok: 1 };", 'E:/scripts/Sudden');
  rt.addScriptFile('main.js', [
    "var mod = system.require('helper._js');",
    "system.log('OK=' + mod.Helper.ok);",
  ].join('\n'), 'E:/scripts/Sudden');

  const res = rt.run('main.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().some((l) => l.text.includes('OK=1')), rt.lines().map((l) => l.text).join(' | '));
});

test('system.require: отсутствующий модуль — ошибка с понятным текстом', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
  });
  rt.addScriptFile('main.js', "system.require('нет-такого._js');", 'E:/scripts/Sudden');
  const res = rt.run('main.js');
  assert.equal(res.ok, false);
  assert.ok(/require/.test(res.error.message), res.error.message);
});
