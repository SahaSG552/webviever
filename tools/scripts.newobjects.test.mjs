// tools/scripts.newobjects.test.mjs — свободные глобалы `AddPanel` и
// `DeleteNewObjects` (в d.ts их нет — это функции Базиса верхнего уровня).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `AddPanel(w, h)` — «Выделение прямоугольных панелей с вырезами внутри.js»:2
//     (`Temp = AddPanel(10, 10)` — временная панель для проверки габаритов),
//     «Панели по списку.js»:39 (`Pan = AddPanel(+Px, +Py)`);
//   * `DeleteNewObjects()` — 6 скриптов («Полки.js»:33, «Труба.js»:92,
//     «Установка ножек.js»:62, «Выделение прямоугольных панелей…»:30,
//     «Панели по списку.js»:38) — удалить объекты, созданные скриптом.
//
// Смысл в Базисе: `AddPanel` кладёт панель во «временную область модели»
// (как `objects3d.NewPanel` без владельца), `DeleteNewObjects` — очищает
// созданное (панели, крепёж, блоки) перед новым расчётом.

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
        children: [],
      },
      file: 'E:/m/model.b3d', article: null, selected: [],
    }),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

/** Панели в сцене движка (базовая модель + созданное скриптом). */
const panelsInScene = (rt) => rt.writing.sceneTree().children.filter((n) => n.type === 'panel');

test('AddPanel: создаёт панель нужного размера во временной области', () => {
  const rt = makeRuntime({
    'p.js': [
      "var Pan = AddPanel(600, 700);",
      "system.log('W=' + Pan.ContourWidth);",
      "system.log('H=' + Pan.ContourHeight);",
    ].join('\n'),
  });
  const res = rt.run('p.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.includes('W=600'), logs.join(' | '));
  assert.ok(logs.includes('H=700'), logs.join(' | '));
  assert.equal(panelsInScene(rt).length, 1, 'панель появилась в сцене');
});

test('DeleteNewObjects: удаляет объекты, созданные скриптом', () => {
  const rt = makeRuntime({
    'p.js': "var Pan = AddPanel(600, 700); system.log('создана');",
    'd.js': 'DeleteNewObjects(); system.log("удалено");',
  });
  assert.equal(rt.run('p.js').ok, true);
  assert.equal(panelsInScene(rt).length, 1, 'панель создана');

  const res = rt.run('d.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.equal(panelsInScene(rt).length, 0, 'панели больше нет');
});

test('DeleteNewObjects: не трогает панели исходной модели', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'panel', name: 'Исходная', uid: 2,
          pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: [],
    }),
  });
  rt.addScriptFile('d.js', 'DeleteNewObjects(); system.log("удалено");', 'E:/scripts/Sudden');
  assert.equal(rt.run('d.js').ok, true);
  const names = panelsInScene(rt).map((n) => n.name);
  assert.deepEqual(names, ['Исходная'], 'панель модели на месте');
});
