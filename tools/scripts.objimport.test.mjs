// tools/scripts.objimport.test.mjs — `modelIOOperations.ImportModelMeshFormat`
// (Wavefront OBJ → узел importmesh) и минимальный экспорт прямоугольной
// панели. Замер: боевой пример БазисЦентра «Сторонние форматы.js» —
// экспорт `NewPanel(1000,1000)` в OBJ и импорт обратно, затем
// `importedObjects.PositionX += 1500; importedObjects.Objects[0].Name = …`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { parseObj, objFromMesh } from '../src/geom/objmesh.js';
import { parseTriData, encodeTriData } from '../src/b3d/tridata.js';
import { readB3dSync } from '../src/b3d/readb3d.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';

test('parseObj: треугольник без нормалей — нормаль грани cross', () => {
  const m = parseObj('v 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n');
  assert.ok(m && m.nTri === 1);
  assert.deepEqual([...m.tris], [0, 0, 0, 10, 0, 0, 0, 10, 0]);
  assert.deepEqual([...m.norms], [0, 0, 1, 0, 0, 1, 0, 0, 1]);
});

test('parseObj: полигон веером, vn используются, отрицательные индексы', () => {
  const m = parseObj([
    'v 0 0 0', 'v 10 0 0', 'v 10 10 0', 'v 0 10 0',
    'vn 0 0 -2',
    'f 1//1 2//1 3//1 4//1',
  ].join('\n'));
  assert.equal(m.nTri, 2, 'квадрат — веер из двух треугольников');
  assert.deepEqual([...m.norms.slice(0, 3)], [0, 0, -1], 'vn нормализована');

  const neg = parseObj('v 0 0 0\nv 5 0 0\nv 0 5 0\nf -3 -2 -1\n');
  assert.equal(neg.nTri, 1);
  assert.deepEqual([...neg.tris], [0, 0, 0, 5, 0, 0, 0, 5, 0]);
});

test('parseObj: scale множит позиции; мусор — null', () => {
  const m = parseObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n', 1000);
  assert.equal(m.tris[3], 1000);
  assert.equal(parseObj('hello\n'), null);
  assert.equal(parseObj(''), null);
});

test('objFromMesh → parseObj: круг Экспорт→Импорт сохраняет меш', () => {
  const tris = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
  const norms = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const m = parseObj(objFromMesh(tris, norms));
  assert.ok(m && m.nTri === 1);
  assert.deepEqual([...m.tris], [...tris]);
});

test('encodeTriData → parseTriData: треугольники и нормали переживают запись', () => {
  const tris = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0, 10, 0, 5, 10, 10, 0]);
  const norms = new Float32Array(18).fill(0);
  norms[8] = 1; norms[17] = 1;
  const blob = encodeTriData(tris, norms, 'Серый');
  const parsed = parseTriData(blob);
  assert.ok(parsed && parsed.nTri === 2, 'один суб-меш, два треугольника');
  assert.equal(parsed.innerName, 'Серый');
  assert.deepEqual([...parsed.tris], [...tris]);
  assert.deepEqual([...parsed.norms], [...norms]);
});

/* ---------------- движок: экспорт/импорт в ВФС ---------------- */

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

function makeRuntime(files) {
  const root = {
    type: 'model', name: 'Model', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [],
  };
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({ root, file: '', article: null, selected: [] }),
  });
  for (const [name, data] of Object.entries(files)) rt.addFile('E:/scripts/' + name, data);
  return { rt, root };
}

test('«Сторонние форматы» в миниатюре: Export панели → Import → Objects[0]', () => {
  const { rt } = makeRuntime({});
  rt.addScriptFile('s.js', [
    "var panel = objects3d.NewPanel(1000, 1000);",
    "panel.Name = 'Исходная панель';",
    "panel.Build();",
    "var ok = modelIOOperations.ExportModelMeshFormat(panel, 'Экспорт.obj');",
    "system.log('exported=' + ok);",
    "var importedObjects = modelIOOperations.ImportModelMeshFormat('Экспорт.obj');",
    "importedObjects.PositionX += 1500;",
    "importedObjects.Objects[0].Name = 'Импортированная панель';",
    "system.log('name=' + importedObjects.Objects[0].Name);",
    "system.log('posX=' + importedObjects.PositionX);",
    "system.log('isMesh=' + objectTypeChecker.ObjectIsImportedMesh(importedObjects.Objects[0]));",
    "system.log('isAsm=' + objectTypeChecker.ObjectIsFurnAsm(importedObjects));",
  ].join('\n'), 'E:/scripts');
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.includes('exported=true'), logs.join(' | '));
  assert.ok(logs.includes('name=Импортированная панель'), logs.join(' | '));
  assert.ok(logs.includes('posX=1500'), logs.join(' | '));
  assert.ok(logs.includes('isMesh=true'), logs.join(' | '));
  assert.ok(logs.includes('isAsm=true'), logs.join(' | '));

  const asm = rt.writing.sceneTree().children.find((n) => n.type === 'asm');
  assert.ok(asm && asm.children[0].type === 'importmesh', 'сборка с мешем в сцене');
  assert.equal(asm.children[0].body.tris.length, 12 * 9, 'бокс панели — 12 треугольников');
  assert.equal(asm.children[0].body.norms.length, 12 * 9);
});

test('ImportModelMeshFormat: нет файла / пустой OBJ — undefined + warn, не падение', () => {
  const { rt } = makeRuntime({ 'empty.obj': 'v 0 0 0\n' });
  rt.addScriptFile('s.js', [
    "var a = modelIOOperations.ImportModelMeshFormat('missing.obj');",
    "var b = modelIOOperations.ImportModelMeshFormat('empty.obj');",
    "system.log('both=' + (a === undefined && b === undefined));",
  ].join('\n'), 'E:/scripts');
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().map((l) => l.text).includes('both=true'));
});

test('импортированный меш сохраняется в .b3d и читается обратно с треугольниками', () => {
  const objText = [
    'v 0 0 0', 'v 100 0 0', 'v 100 100 0', 'v 0 100 0',
    'v 0 0 16', 'v 100 0 16', 'v 100 100 16', 'v 0 100 16',
    'f 1 3 2', 'f 1 4 3',       // низ
    'f 5 6 7', 'f 5 7 8',       // верх
    'f 1 2 6', 'f 1 6 5',
    'f 2 3 7', 'f 2 7 6',
    'f 3 4 8', 'f 3 8 7',
    'f 4 1 5', 'f 4 5 8',
  ].join('\n');
  const { rt } = makeRuntime({ 'box.obj': objText });
  rt.addScriptFile('s.js', [
    "var imp = modelIOOperations.ImportModelMeshFormat('box.obj');",
    "imp.Objects[0].Name = 'Бокс';",
    "system.log('saved=' + modelIOOperations.SaveModelToFile('E:/scripts/out.b3d'));",
  ].join('\n'), 'E:/scripts');
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().map((l) => l.text).includes('saved=true'), rt.lines().map((l) => l.text).join(' | '));

  const out = rt.outputs().find((f) => String(f.path).includes('out.b3d'));
  assert.ok(out, 'файл модели в выгрузке');
  const { model } = readB3dSync(new Uint8Array(out.bytes));
  const found = [];
  const walk = (n) => {
    if (n.type === 'importmesh') found.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  assert.equal(found.length, 1, 'importmesh пережил save→read');
  assert.equal(found[0].body.tris.length, 12 * 9, 'треугольники на месте');
  assert.equal(found[0].name, 'Бокс');
});
