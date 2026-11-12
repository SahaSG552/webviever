// tools/scripts.transform.test.mjs — преобразования объектов и структурные
// объекты (последний пакет боевых API).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `objectTransformation.RotateObject(obj, axis, angle, isDegAngle?)` —
//     d.ts:11636; «Определение ориентации панели относительно другой СК.js»;
//   * `RotateY(Angle)` — поворот вокруг Y в ЛСК владельца (d.ts:831);
//   * `NObjectToObject(SrcObj, N)` — перевод ВЕКТОРА из ЛСК другого объекта в
//     ЛСК объекта (d.ts:801) — в отличие от `ObjectToObject` (перевод точки);
//   * `objects3d.NewAssembly/NewDraftBlock/NewExtrusionBody/NewTrajectoryBody` —
//     d.ts:11594-11622, «Создание основных структурных объектов.js»;
//   * `system.fileExists(path)` — «РедактПарКрепежа.js».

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
        }, {
          type: 'panel', name: 'Панель2', uid: 3,
          pos: { x: 100, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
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

test('objectTransformation.RotateObject: поворот панели вокруг оси Z', () => {
  const rt = makeRuntime({
    'r.js': [
      'var p = null;',
      'Model.forEach(function (o) { p = o; });',
      'objectTransformation.RotateObject(p, { x: 0, y: 0, z: 1 }, 90, true);',
      "system.log('Q=' + JSON.stringify(p.Orientation || p.Quaternion || null));",
    ].join('\n'),
  });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.startsWith('Q=')), logsOf(rt).join(' | '));
});

test('RotateY: поворот объекта вокруг оси Y', () => {
  const rt = makeRuntime({
    'r.js': [
      'var p = null;',
      'Model.forEach(function (o) { p = o; });',
      'p.RotateY(90);',
      "system.log('ok');",
    ].join('\n'),
  });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok')));
});

test('NObjectToObject: перевод вектора из ЛСК другого объекта в ЛСК объекта', () => {
  const rt = makeRuntime({
    'n.js': [
      'var a = null, b = null;',
      'var i = 0;',
      'Model.forEach(function (o) { if (i === 0) a = o; else if (i === 1) b = o; i++; });',
      'var v = b.NObjectToObject(a, { x: 1, y: 0, z: 0 });',
      "system.log('V=' + v.x + ',' + v.y + ',' + v.z);",
    ].join('\n'),
  });
  const res = rt.run('n.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => /V=-?\d/.test(l)), logsOf(rt).join(' | '));
});

test('objects3d: структурные объекты создаются (asm/draft/extrusion/trajectory)', () => {
  const rt = makeRuntime({
    'o.js': [
      "var a = objects3d.NewAssembly('Сборка');",
      "var d = objects3d.NewDraftBlock('Черновик');",
      'var e = objects3d.NewExtrusionBody(100, 200, 300);',
      'var t = objects3d.NewTrajectoryBody();',
      "system.log('A=' + (a ? 'да' : 'нет') + ';D=' + (d ? 'да' : 'нет') + ';E=' + (e ? 'да' : 'нет') + ';T=' + (t ? 'да' : 'нет'));",
    ].join('\n'),
  });
  const res = rt.run('o.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('A=да;D=да;E=да;T=да')), logsOf(rt).join(' | '));
});

test('system.fileExists: проверка наличия файла в виртуальной ФС', () => {
  const rt = makeRuntime({
    'f.js': [
      "system.writeTextFile('E:/out/data.txt', 'данные');",
      "system.log('A=' + system.fileExists('E:/out/data.txt'));",
      "system.log('B=' + system.fileExists('E:/out/net.txt'));",
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => l.includes('A=true')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('B=false')), logs.join(' | '));
});
