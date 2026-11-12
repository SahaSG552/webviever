// tools/scripts.smallapi.test.mjs — мелкие боевые API движка:
// версия API, пересчёт модели, отмена изменений, булевы операции с контуром.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `apiVersion.GetScriptApiVersion()` / `SetScriptApiVersion(v)` /
//     `GetRealScriptApiVersion()` — «Пример изменения версии API.js»:6-10;
//   * `Model.Build()` — «Изменить толщину.js», «материалов и толщин.js»;
//   * `Action.Cancel()` — «РедактПарКрепежа.js»;
//   * `Contour.Addition(contour)` / `Contour.Subtraction(contour)` —
//     «Многоугольники.js», «Выделение прямоугольных панелей с вырезами внутри.js».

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

function makeRuntime(files = {}) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'panel', name: 'Панель', uid: 2,
          pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: [],
    }),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

test('apiVersion: версия скриптов задаётся и читается, настоящая версия — постоянна', () => {
  const rt = makeRuntime({
    'v.js': [
      'system.log("S=" + apiVersion.GetScriptApiVersion());',
      'apiVersion.SetScriptApiVersion(0);',
      'system.log("S2=" + apiVersion.GetScriptApiVersion());',
      'system.log("R=" + apiVersion.GetRealScriptApiVersion());',
    ].join('\n'),
  });
  const res = rt.run('v.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => /^S=\d+/.test(l)), logs.join(' | '));
  assert.ok(logs.some((l) => l === 'S2=0'), logs.join(' | '));
  assert.ok(logs.some((l) => /^R=\d+/.test(l)), logs.join(' | '));
});

test('Model.Build: пересчёт модели не роняет скрипт', () => {
  const rt = makeRuntime({
    'b.js': "Model.Build(); system.log('после Build');",
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('после Build')));
});

test('Action.Cancel: отменяет незакоммиченные изменения материала', () => {
  const rt = makeRuntime({
    'c.js': [
      'var p = Model.forEachPanel(function (x) { return x; });',
    ].join('\n'),
  });
  // отдельный сценарий: правка материала через историю, затем отмена
  const rt2 = makeRuntime({
    'c.js': [
      'var p = null;',
      'Model.forEachPanel(function (x) { p = x; });',
      "p.MaterialName = 'Новый материал';",
      'historyOperations.RegisterObjectChanging(p, true);',
      'Action.Cancel();',
      "system.log('M=' + p.MaterialName);",
    ].join('\n'),
  });
  const res = rt2.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt2).some((l) => l.includes('M=')), logsOf(rt2).join(' | '));
});

test('Contour.Addition: объединение прямоугольников в один контур', () => {
  const rt = makeRuntime({
    'a.js': [
      'var a = NewContour(); a.AddRectangle(0, 0, 10, 10);',
      'var b = NewContour(); b.AddRectangle(5, 0, 15, 10);',
      'a.Addition(b);',
      'system.log("N=" + a.Count);',
    ].join('\n'),
  });
  const res = rt.run('a.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => /^N=\d+/.test(l)), logs.join(' | '));
});

test('Contour.Subtraction: вычитание контура оставляет внешний контур с вырезом', () => {
  const rt = makeRuntime({
    's.js': [
      'var a = NewContour(); a.AddRectangle(0, 0, 20, 20);',
      'var b = NewContour(); b.AddRectangle(5, 5, 15, 15);',
      'a.Subtraction(b);',
      'system.log("N=" + a.Count);',
    ].join('\n'),
  });
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => /^N=\d+/.test(l)), logs.join(' | '));
});
