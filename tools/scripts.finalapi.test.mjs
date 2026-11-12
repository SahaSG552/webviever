// tools/scripts.finalapi.test.mjs — последние боевые API движка.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `TranslateLCS(V)` — перемещение объекта по вектору в ЛСК (d.ts:849 и др.);
//     «Определение ориентации панели относительно другой СК.js»;
//   * `Contour.AddEquidistant(trajectory, offset, …)` — эквидистантный контур
//     (смещение траектории): «CNC DXF.js»:612
//     (`c.AddEquidistant(trajectory, offset, false, false)`);
//   * `fastenerOperations.ChooseFurnitureInfo(...)` — выбор фурнитуры из базы
//     (диалог) — d.ts:11297;
//   * `GetPoint(hint)` — запрос точки у пользователя: «Панель по 3 точкам
//     в цикле.js»:2.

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
          pos: { x: 10, y: 20, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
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

test('TranslateLCS: объект смещается по вектору в локальной СК', () => {
  const rt = makeRuntime({
    't.js': [
      'var p = null;',
      'Model.forEach(function (o) { p = o; });',
      'var before = p.PositionX;',
      'p.TranslateLCS({ x: 5, y: 7, z: 0 });',
      "system.log('X=' + p.PositionX + ';Y=' + p.PositionY + ';B=' + before);",
    ].join('\n'),
  });
  const res = rt.run('t.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('X=15')), logsOf(rt).join(' | '));
  assert.ok(logsOf(rt).some((l) => l.includes('Y=27')), logsOf(rt).join(' | '));
});

test('Contour.AddEquidistant: эквидистантное смещение траектории', () => {
  const rt = makeRuntime({
    'e.js': [
      'var t = NewContour(); t.AddRectangle(0, 0, 100, 100);',
      'var c = NewContour();',
      'c.AddEquidistant(t, 5, false, false);',
      "system.log('N=' + c.Count);",
    ].join('\n'),
  });
  const res = rt.run('e.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => /^N=\d+/.test(l)), logsOf(rt).join(' | '));
});

test('fastenerOperations.ChooseFurnitureInfo: без диалога — «не выбрано», скрипт жив', () => {
  const rt = makeRuntime({
    'f.js': [
      "var ok = fastenerOperations.ChooseFurnitureInfo({ FileName: 'x' }, null, null);",
      "system.log('OK=' + ok);",
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('OK=false')), logsOf(rt).join(' | '));
});

test('GetPoint: без выбранной точки — null и запись в журнал', () => {
  const rt = makeRuntime({
    'g.js': [
      "var p = GetPoint('Укажите точку');",
      "system.log('P=' + (p ? 'да' : 'null'));",
    ].join('\n'),
  });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('P=null')), logsOf(rt).join(' | '));
});
