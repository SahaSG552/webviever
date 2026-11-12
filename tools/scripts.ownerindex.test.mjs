// tools/scripts.ownerindex.test.mjs — `OwnerIndex` и индексированный доступ к
// детям структурного объекта.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * «_Сортировка эл-тов в модели.js»:82-85 —
//     `const item = arr[i]; item.OwnerIndex = counter; item.Build();`
//   * там же :9-13 — `const elem = list[i];` (блок в Базисе — СПИСОК объектов,
//     поэтому у него есть и `Count`, и индексированный доступ);
//   * d.ts:723 — `OwnerIndex: number` («Индекс объекта внутри структурного объекта»).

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
          type: 'block', name: 'Блок', uid: 2,
          pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          children: [
            {
              type: 'panel', name: 'П1', uid: 3,
              pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
              panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
            },
            {
              type: 'panel', name: 'П2', uid: 4,
              pos: { x: 10, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
              panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
            },
          ],
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: [],
    }),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

test('структурный объект: список детей — Count и индексированный доступ', () => {
  const rt = makeRuntime({
    'b.js': [
      'var block = null;',
      'Model.forEach(function (o) { if (o.Type === "structObject") block = o; });',
      'var names = "";',
      'for (var i = 0; i < block.Count; i++) names += block[i].Name + ",";',
      "system.log('C=' + block.Count + ';N=' + names);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('C=2;N=П1,П2,')), logsOf(rt).join(' | '));
});

test('OwnerIndex: индекс объекта внутри структурного объекта (записывается скриптом)', () => {
  const rt = makeRuntime({
    'o.js': [
      'var block = null;',
      'Model.forEach(function (o) { if (o.Type === "structObject") block = o; });',
      'block[1].OwnerIndex = 7;',
      "system.log('I=' + block[1].OwnerIndex + ';N=' + block[1].Name);",
    ].join('\n'),
  });
  const res = rt.run('o.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('I=7;N=П2')), logsOf(rt).join(' | '));
});
