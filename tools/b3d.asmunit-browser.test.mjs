// tools/b3d.asmunit-browser.test.mjs — проброс флага asmUnit корня
// (model.rootAsmUnit из нативного header'а .b3d) в состояние модели
// браузерного приложения: main.js getModelState → runtime setModel →
// Model.IsAssemblyUnit (src/scripts/api/model.js).
//
// Контекст (bbd7a47): src/b3d/native-doc.js ставит model.rootAsmUnit
// (Article → ExtraInfo → Drawings в header'е — есть только у файлов-проектов),
// tools/b3d-export-xml.mjs пробрасывает флаг в article как _rootAsmUnit —
// экспорт уже корректен. НО браузерный getModelState отдавал article БЕЗ
// флага, поэтому в приложении корневой узел всегда получал asmUnit=1.
// Исправление: stateArticleOf (src/scripts/runtime.js) кладёт флаг ВНУТРЬ
// article как _rootAsmUnit — setModel копирует article целиком, а другие
// ключи состояния отбрасывает.
//
// Запуск: node --test tools/b3d.asmunit-browser.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime, stateArticleOf } from '../src/scripts/runtime.js';
import { writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';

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

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const P = (x, y, z) => ({ x, y, z });

function rootModel() {
  return { type: 'model', name: 'Model', uid: 1, pos: P(0, 0, 0), quat: IDENT, children: [] };
}

const PROBE = [
  'system.log("asmUnit=" + Model.IsAssemblyUnit);',
  'system.log("desig=" + Model.Designation);',
  'system.log("file=" + currentFileData.filename);',
].join('\n');

const logsOf = (rt) => rt.lines().map((l) => l.text);

/** Движок с getModelState ровно как в src/main.js (браузерный путь). */
function browserRuntime(model) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({
      root: model && model.root,
      file: model && model.file,
      article: stateArticleOf(model),
      selected: [],
    }),
  });
  rt.addScriptFile('probe.js', PROBE, 'E:/scripts');
  return rt;
}

function runProbe(rt) {
  const res = rt.run('probe.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  return logsOf(rt);
}

test('stateArticleOf: флаг кладётся внутрь article как _rootAsmUnit', () => {
  const article = { name: 'A', code: 'MEBCOM1217' };
  assert.deepEqual(stateArticleOf({ rootAsmUnit: true, article }),
    { name: 'A', code: 'MEBCOM1217', _rootAsmUnit: true });
  assert.deepEqual(stateArticleOf({ rootAsmUnit: false, article }),
    { name: 'A', code: 'MEBCOM1217', _rootAsmUnit: false });
  // без флага article отдаётся как есть (та же ссылка — XML-модели не трогаем)
  assert.strictEqual(stateArticleOf({ article }), article);
  assert.strictEqual(stateArticleOf({}), null);
  assert.strictEqual(stateArticleOf(null), null);
  // флаг есть, article нет — всё равно отдаём объект с флагом
  assert.deepEqual(stateArticleOf({ rootAsmUnit: false }), { _rootAsmUnit: false });
});

test('браузерный путь: rootAsmUnit=true → корень asmUnit=1', () => {
  const model = { root: rootModel(), file: 'E:/m/project.b3d', rootAsmUnit: true, article: { name: 'A', code: 'MEBCOM1217' } };
  const logs = runProbe(browserRuntime(model));
  assert.ok(logs.includes('asmUnit=true'), logs.join(' | '));
  // остальные ключи article/state не сломаны
  assert.ok(logs.includes('desig=MEBCOM1217.00.00'), logs.join(' | '));
  assert.ok(logs.includes('file=E:/m/project.b3d'), logs.join(' | '));
});

test('браузерный путь: rootAsmUnit=false → корень без asmUnit', () => {
  const model = { root: rootModel(), file: 'E:/m/item.b3d', rootAsmUnit: false, article: { name: 'B' } };
  const logs = runProbe(browserRuntime(model));
  assert.ok(logs.includes('asmUnit=false'), logs.join(' | '));
  assert.ok(logs.includes('desig=B.00.00'), logs.join(' | '));
});

test('браузерный путь: флага нет (модель из XML) — дефолт asmUnit=1 как было', () => {
  const model = { root: rootModel(), file: 'E:/m/model.model.xml', article: { name: 'C' } };
  const logs = runProbe(browserRuntime(model));
  assert.ok(logs.includes('asmUnit=true'), logs.join(' | '));
});

test('setModel: _rootAsmUnit внутри article выживает, посторонние ключи состояния отбрасываются', () => {
  // без getModelState: состояние задаётся напрямую через setModel
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts' });
  rt.addScriptFile('probe.js', PROBE, 'E:/scripts');
  rt.setModel({
    root: rootModel(),
    file: 'E:/m/item.b3d',
    article: stateArticleOf({ rootAsmUnit: false, article: { name: 'B', code: 'NOR518' } }),
    rootAsmUnit: true,   // посторонний ключ верхнего уровня — setModel его отбрасывает
    bogus: 42,
  });
  const logs = runProbe(rt);
  assert.ok(logs.includes('asmUnit=false'), logs.join(' | '));
  assert.ok(logs.includes('desig=NOR518.00.00'), logs.join(' | '));
  assert.ok(logs.includes('file=E:/m/item.b3d'), logs.join(' | '));
});

test('нативный round-trip: файл без Drawings в headerе → rootAsmUnit=false → asmUnit нет', () => {
  // writer не пишет Article → ExtraInfo → Drawings, поэтому любой файл,
  // записанный writeNativeB3d, читается с rootAsmUnit=false
  const { bytes } = writeNativeB3d(
    { root: rootModel(), article: { name: 'ТЕСТ' } },
    { name: 'ТЕСТ' });
  const { model } = nativeToViewerModel(bytes);
  assert.equal(model.rootAsmUnit, false, 'writer не пишет Drawings — флаг false');
  const logs = runProbe(browserRuntime(model));
  assert.ok(logs.includes('asmUnit=false'), logs.join(' | '));
});
