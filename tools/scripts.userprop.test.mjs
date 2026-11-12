// tools/scripts.userprop.test.mjs — `ArtPos` как строка и пользовательские свойства.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `panel.ArtPos` — СТРОКА (d.ts:714 «ArtPos: string»), хотя в .b3d она
//     лежит числом («НОВ/Позиции по иерархии2.js»:2 — `panel.ArtPos.indexOf('(')`);
//   * `obj.UserProperty['Имя'] = значение` — пользовательские свойства
//     (d.ts:753-757: `UserProperty`, `UserPropertyName`, `HasUserProperty`);
//     «НОВ/Пользовательское св-во (Присадка шт.).js»:10, «(S).js»:8.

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

function makeRuntime(files = {}, artPos) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'panel', name: 'Панель', uid: 2,
          artPos,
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

test('ArtPos: отдаётся строкой (в .b3d лежит числом) — скрипт зовёт indexOf', () => {
  const rt = makeRuntime({
    'a.js': [
      'var p = null;',
      'Model.forEachPanel(function (o) { p = o; });',
      "system.log('T=' + typeof p.ArtPos + ';I=' + p.ArtPos.indexOf('('));",
    ].join('\n'),
  }, 12345);
  const res = rt.run('a.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('T=string;I=-1')), logsOf(rt).join(' | '));
});

test('UserProperty: пользовательское свойство пишется и читается по имени', () => {
  const rt = makeRuntime({
    'u.js': [
      'var p = null;',
      'Model.forEachPanel(function (o) { p = o; });',
      "p.UserProperty['Присадка шт.'] = 5;",
      "system.log('V=' + p.UserProperty['Присадка шт.'] + ';H=' + p.HasUserProperty('Присадка шт.'));",
      "system.log('N=' + p.UserPropertyName[0] + ';N0=' + p.UserProperty[0]);",
    ].join('\n'),
  });
  const res = rt.run('u.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => l.includes('V=5;H=true')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('N=Присадка шт.;N0=5')), logs.join(' | '));
});
