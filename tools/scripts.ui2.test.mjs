// tools/scripts.ui2.test.mjs — свободные глобалы UI и класс `Vector`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `NewForm()` — СВОБОДНЫЙ глобал (в `UI.components` есть, но скрипты зовут
//     без namespace): «!Изменить чекбоксы объектов.js»:2
//     (`Window1 = { Form : NewForm() }`), «Снять_добавить_учёт…v4_0.js»:2;
//   * `NewFloatInput(caption)` — свободный глобал: «ПЕТЛЯ.js»:1
//     (`Х = NewFloatInput("Размер"); Х.Value = 110;`);
//   * `NewPoint(x, y)` — точка `T2DPoint` (d.ts:10970-10977): «Многоугольники.js»:6,
//     «в раскрой.js»:130;
//   * `new Vector(x, y, z)` — вектор с методами: «leica disto.js»:7-22
//     (`v1 = p1.subtract(p2); normal = v1.cross(v2);`),
//     «Панель по 3 точкам в цикле.js»:5-10.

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
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

test('NewForm: свободный глобал создаёт форму с подписью и размером', () => {
  const rt = makeRuntime({
    'f.js': [
      'var f = NewForm();',
      "f.Caption = 'Форма';",
      'f.Width = 300;',
      'f.Height = 200;',
      "system.log('C=' + f.Caption + ';W=' + f.Width + ';H=' + f.Height);",
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('C=Форма;W=300;H=200')), logsOf(rt).join(' | '));
});

test('NewFloatInput: свободный глобал — числовое поле со значением Value', () => {
  const rt = makeRuntime({
    'i.js': [
      "var inp = NewFloatInput('Размер');",
      'inp.Value = 110;',
      "system.log('V=' + inp.Value + ';C=' + inp.Caption);",
    ].join('\n'),
  });
  const res = rt.run('i.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => l.includes('V=110')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('C=Размер')), logs.join(' | '));
});

test('NewPoint: точка с полями x/y', () => {
  const rt = makeRuntime({
    'p.js': [
      'var p = NewPoint(-500, 0);',
      "system.log('X=' + p.x + ';Y=' + p.y);",
    ].join('\n'),
  });
  const res = rt.run('p.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('X=-500;Y=0')), logsOf(rt).join(' | '));
});

test('Vector: конструктор и векторные методы subtract/cross/add/dot', () => {
  const rt = makeRuntime({
    'v.js': [
      'var p1 = new Vector(1, 2, 3);',
      'var p2 = new Vector(0, 1, 0);',
      'var d = p1.subtract(p2);',
      'var c = p1.cross(p2);',
      'var a = p1.add(p2);',
      "system.log('D=' + d.x + ',' + d.y + ',' + d.z);",
      "system.log('C=' + c.x + ',' + c.y + ',' + c.z);",
      "system.log('A=' + a.x + ',' + a.y + ',' + a.z);",
      "system.log('DOT=' + p1.dot(p2) + ';LEN=' + p1.length());",
    ].join('\n'),
  });
  const res = rt.run('v.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt);
  assert.ok(logs.some((l) => l.includes('D=1,1,3')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('C=-3,0,1')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('A=1,3,3')), logs.join(' | '));
  assert.ok(logs.some((l) => l.includes('DOT=2')), logs.join(' | '));
  assert.ok(logs.some((l) => /LEN=3\.7416/.test(l)), logs.join(' | '));   // |(1,2,3)| = √14
});

test('Vector: результат векторных операций — тоже Vector (можно цепочкой)', () => {
  const rt = makeRuntime({
    'v.js': [
      'var v = new Vector(1, 0, 0).cross(new Vector(0, 1, 0));',
      "system.log('Z=' + v.z + ';X=' + v.x);",
    ].join('\n'),
  });
  const res = rt.run('v.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('Z=1;X=0')), logsOf(rt).join(' | '));
});
