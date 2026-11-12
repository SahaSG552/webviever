// tools/scripts.butt.test.mjs — кромки (butt): полный боевой контракт.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `panelOperations.AddButt(panel, elemIndex, materialData?)` — d.ts:11699;
//     пример БазисЦентра «Добавление облицовки кромки на панель.js»:5,
//     «Изменение текущих активных материала объекта и материала кромки.js»:5;
//   * `panel.AddButt(materialData, elemIndex)` — метод панели (в d.ts его нет,
//     это legacy-форма): «Двери купе.js»:430, «Шкаф Даната4.js»:1158,
//     «НОВ/Текущая кромка по периметру.js»:19;
//   * `materialData.CreateButtMaterialData(name, thickness, width, isTape, sign,
//     overhung, clipPanel, allowance)` — d.ts:11503; «Excel_to_Bazis.js»:340;
//   * `SetupActiveMaterial` / `SetupActiveButtMaterial` / `ChooseActiveButtMaterial`
//     / `GetActiveMaterial` / `GetActiveButtMaterial` — d.ts:11507-11521.
//
// Тут же — настоящий дефект: `writing.js` вызывал `plasticObject`/`cutObject`/
// `buttObject`, которые определены в `model.js` ⇒ `ReferenceError` в боевом
// скрипте «Добавление облицовки пласти на панель.js».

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

/** Кромки панели в сцене движка. */
const buttsOf = (rt) => {
  const panel = rt.writing.sceneTree().children.find((n) => n.type === 'panel');
  return panel ? (panel.panel.butts || []) : [];
};

test('panelOperations.AddButt: кромка на элемент контура с материалом', () => {
  const rt = makeRuntime({
    'b.js': [
      "var p = objects3d.NewPanel(100, 100);",
      'var b = panelOperations.AddButt(p, 0);',
      "system.log('M=' + b.Material + ';E=' + b.ElemIndex);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.some((l) => l.includes('E=0')), logs.join(' | '));
  const butts = buttsOf(rt);
  assert.equal(butts.length, 1, 'кромка добавлена');
  assert.equal(butts[0].elem, 0);
});

test('panelOperations.AddButt: материал из ButtMaterialData переносится в кромку', () => {
  const rt = makeRuntime({
    'b.js': [
      "var p = objects3d.NewPanel(100, 100);",
      "var md = materialData.CreateButtMaterialData('Кромка ПВХ', 0.4, 19, false, 'A', 0, true, 0);",
      'var b = panelOperations.AddButt(p, 1, md);',
      "system.log('M=' + b.Material + ';T=' + b.Thickness + ';W=' + b.Width + ';S=' + b.Sign);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.some((l) => l.includes('M=Кромка ПВХ')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('T=0.4')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('W=19')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('S=A')), logs.join(' | '));
});

test('panel.AddButt: метод панели (legacy-форма: материал, индекс элемента)', () => {
  const rt = makeRuntime({
    'b.js': [
      "var p = objects3d.NewPanel(100, 100);",
      "var md = materialData.CreateButtMaterialData('ABS 2мм', 2, 19, false, 'B', 0, true, 0);",
      'p.AddButt(md, 3);',
      "system.log('COUNT=' + p.Butts.Count);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const butts = buttsOf(rt);
  assert.equal(butts.length, 1);
  assert.equal(butts[0].elem, 3);
  assert.equal(butts[0].mat, 'ABS 2мм');
});

test('materialData: активные материалы помещаются и читаются', () => {
  const rt = makeRuntime({
    'm.js': [
      "materialData.SetupActiveMaterial('ДСП бук 16', 16);",
      "materialData.SetupActiveButtMaterial('Кромка ПВХ Бук', 0.4, 19, true, 'Бук', 0, true, 0);",
      // Поля объектов материала — СТРОЧНЫЕ (d.ts:10812-10835, 10880-10888).
      "system.log('F=' + materialData.GetActiveMaterial().name);",
      "system.log('B=' + materialData.GetActiveButtMaterial().name);",
    ].join('\n'),
  });
  const res = rt.run('m.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.some((l) => l.includes('F=ДСП бук 16')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('B=Кромка ПВХ Бук')), logs.join(' | '));
});

test('panelOperations.AddButt: без материала берётся активный материал кромки', () => {
  const rt = makeRuntime({
    'b.js': [
      "materialData.SetupActiveButtMaterial('Кромка ПВХ Бук', 0.4, 19, false, 'Бук', 0, true, 0);",
      'var p = objects3d.NewPanel(100, 100);',
      'var b = panelOperations.AddButt(p, 2);',
      "system.log('M=' + b.Material + ';T=' + b.Thickness);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.some((l) => l.includes('M=Кромка ПВХ Бук')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('T=0.4')), logs.join(' | '));
});

test('panelOperations.AddPlastic: пластина добавляется (дефект ReferenceError plasticObject)', () => {
  const rt = makeRuntime({
    'p.js': [
      'var p = objects3d.NewPanel(100, 100);',
      'var pl = panelOperations.AddPlastic(p, true);',
      "system.log('PL=' + (pl ? 'да' : 'нет') + ';N=' + p.Plastics.Count);",
    ].join('\n'),
  });
  const res = rt.run('p.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.some((l) => l.includes('PL=да')), logs.join(' | '));
});
