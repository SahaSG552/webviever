// tools/scripts.geometry3d.test.mjs — namespace `geometry3d` (математика над векторами).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл): 24 вызова
// `geometry3d.*` в 3 скриптах («Математические операции над векторами.js»,
// «Определение ориентации панели относительно другой СК.js»,
// «Работа с векторами относительно СК объектов1.js»).
//
// Контракт — bazis-api.d.ts:11412-11439: чистая математика над TVector3d
// (поля x/y/z). Точность сравнения чисел и векторов — 0.001.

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

/** Прогнать код и вернуть последнее значение (скрипт → realm → значение). */
function evalInRuntime(code) {
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  rt.addScriptFile('g.js', code, 'E:/scripts/Sudden');
  const res = rt.run('g.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  return res.value;
}

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('geometry3d: VectorMake создаёт вектор, остальные функции считают по нему', () => {
  const v = evalInRuntime(`
    var a = geometry3d.VectorMake(3, 4, 5);
    var b = geometry3d.VectorMake(1, 2, 3);
    JSON.stringify({
      make: a,
      add: geometry3d.VectorAdd(a, b),
      sub: geometry3d.VectorSub(a, b),
      mul: geometry3d.VectorMul(a, 2),
      dot: geometry3d.VectorDot(a, b),
      cross: geometry3d.VectorCross(a, b),
      len: geometry3d.VectorLength(a),
      norm: geometry3d.VectorNormalize(a),
      inv: geometry3d.VectorInvert(a),
      eq: geometry3d.VectorEqual(a, geometry3d.VectorMake(3, 4, 5)),
      empty: geometry3d.VectorIsEmpty(geometry3d.VectorMake(0, 0, 0)),
      colinear: geometry3d.VectorsAreColinear(a, geometry3d.VectorMake(6, 8, 10)),
      valueEqual: geometry3d.ValueEqual(1.0004, 1.0),
    });
  `);
  const r = JSON.parse(v);
  assert.deepEqual(r.make, { x: 3, y: 4, z: 5 });
  assert.deepEqual(r.add, { x: 4, y: 6, z: 8 });
  assert.deepEqual(r.sub, { x: 2, y: 2, z: 2 });
  assert.deepEqual(r.mul, { x: 6, y: 8, z: 10 });
  assert.equal(r.dot, 3 * 1 + 4 * 2 + 5 * 3);
  assert.deepEqual(r.cross, { x: 4 * 3 - 5 * 2, y: 5 * 1 - 3 * 3, z: 3 * 2 - 4 * 1 });
  assert.ok(near(r.len, Math.sqrt(50)));
  assert.ok(near(r.norm.x, 3 / Math.sqrt(50)) && near(r.norm.z, 5 / Math.sqrt(50)));
  assert.deepEqual(r.inv, { x: -3, y: -4, z: -5 });
  assert.equal(r.eq, true);
  assert.equal(r.empty, true);
  assert.equal(r.colinear, true);
  assert.equal(r.valueEqual, true, 'сравнение чисел с допуском 0.001');
});

test('geometry3d: нулевой вектор, инверт и нормализация не дают NaN', () => {
  const r = JSON.parse(evalInRuntime(`
    var z = geometry3d.VectorMake(0, 0, 0);
    JSON.stringify({
      norm: geometry3d.VectorNormalize(z),
      inv: geometry3d.VectorInvert(z),
      len: geometry3d.VectorLength(z),
      isEmpty: geometry3d.VectorIsEmpty(z),
    });
  `));
  assert.deepEqual(r.norm, { x: 0, y: 0, z: 0 }, 'нормализация нуля = копия');
  assert.deepEqual(r.inv, { x: 0, y: 0, z: 0 });
  assert.equal(r.len, 0);
  assert.equal(r.isEmpty, true);
});

test('geometry3d: коллинеарность различает сонаправленные и противоположные векторы', () => {
  const r = JSON.parse(evalInRuntime(`
    var a = geometry3d.VectorMake(1, 0, 0);
    JSON.stringify({
      same: geometry3d.VectorsAreColinear(a, geometry3d.VectorMake(2, 0, 0)),
      opposite: geometry3d.VectorsAreColinear(a, geometry3d.VectorMake(-2, 0, 0)),
      other: geometry3d.VectorsAreColinear(a, geometry3d.VectorMake(0, 1, 0)),
      eq: geometry3d.VectorEqual(a, geometry3d.VectorMake(1, 0, 0.0005)),
      notEq: geometry3d.VectorEqual(a, geometry3d.VectorMake(1, 0, 1)),
    });
  `));
  assert.equal(r.same, true);
  assert.equal(r.opposite, true, 'коллинеарность не зависит от знака');
  assert.equal(r.other, false);
  assert.equal(r.eq, true, 'допуск 0.001');
  assert.equal(r.notEq, false);
});

test('geometry3d: результат — объект с полями x/y/z, пригодный для Position', () => {
  const v = evalInRuntime("geometry3d.VectorMake(1, 2, 3);");
  assert.equal(typeof v.x, 'number');
  assert.equal(typeof v.y, 'number');
  assert.equal(typeof v.z, 'number');
});
