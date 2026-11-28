// tools/scripts.savenative.test.mjs — `SaveModelToFile` БЕЗ шаблона (пустая
// модель + скрипт) обязан писать НАТИВНЫЙ .b3d (writeNativeB3d), а не seed.
//
// Основание: «Фасады_мастер»+«Фасады_сохранить» гоняют на пустой модели —
// шаблона нет. Раньше SaveModelToFile уходил в writeModelB3d (seed-схема):
// формы сверления — только из библиотеки доноров («в Базисе сверления
// только у 5x13, остальной крепёж нулевой»), пазы — старой сигнатурой.
// Контракт нативного def — DatumMode=1, holes в СК datum, у КАЖДОГО
// крепежа (§architecture, diag-native5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { readNativeB3d, isNativeContainer } from '../src/b3d/native-doc.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makeRuntime() {
  const panel = {
    uid: 11, type: 'panel', name: 'Фасад',
    pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat: 'ЛДСП 16', matArt: '123',
      holes: [], cuts: [], butts: [], plastics: [],
      contour: { ccw: true, elems: [] },
    },
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [panel] };
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ },
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts' });
  rt.setModel({ root, file: '', selected: [11] });
  return rt;
}

test('SaveModelToFile без шаблона — нативный контейнер, holes у всех крепежей, DatumMode=1', () => {
  const rt = makeRuntime();
  rt.addScriptFile('scene.js', `
    var panel = Model.Selected;
    // два крепежа БЕЗ доноров формы в библиотеке (имена синтетические)
    var f1 = objects3d.NewFastener('ТЕСТ-КРЕП-А', null);
    f1.PositionX = 100; f1.PositionY = 50; f1.PositionZ = 16;
    var h1 = f1.Holes.Items[0];
    h1.Diameter = 7; h1.Depth = 12; h1.Position = {x: 0, y: 0, z: 0};
    h1.Direction = {x: 0, y: 0, z: -1}; h1.DrillMode = 'blind';
    var f2 = objects3d.NewFastener('ТЕСТ-КРЕП-Б', null);
    f2.PositionX = 200; f2.PositionY = 50; f2.PositionZ = 16;
    var h2 = f2.Holes.Items[0];
    h2.Diameter = 5; h2.Depth = 9; h2.Position = {x: 0, y: 0, z: 0};
    h2.Direction = {x: 0, y: 0, z: -1}; h2.DrillMode = 'blind';
    modelIOOperations.SaveModelToFile('E:/out/native.b3d');
  `, 'E:/scripts');
  const res = rt.run('scene.js');
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);

  const bytes = rt.vfs.bytes('E:/out/native.b3d');
  assert.ok(bytes, 'файл не записан');
  assert.ok(isNativeContainer(bytes), 'SaveModelToFile без шаблона должен писать нативный контейнер (BZ85), не seed');

  const { document } = readNativeB3d(bytes);
  const furn = document.kids.find((c) => c.key === 'FurnList');
  const defs = furn.kids.map((def) => ({
    name: (def.kids.find((c) => c.key === 'Name') || {}).v,
    datumMode: (def.kids.find((c) => c.key === 'DatumMode') || {}).v,
    holes: ((def.kids.find((c) => c.key === 'Holes') || {}).kids || []).map((h) => ({
      r: (h.kids.find((c) => c.key === 'Radius') || {}).v,
      depth: (h.kids.find((c) => c.key === 'Depth') || {}).v,
    })),
  }));
  const byName = Object.fromEntries(defs.map((d) => [d.name, d]));
  for (const nm of ['ТЕСТ-КРЕП-А', 'ТЕСТ-КРЕП-Б']) {
    const d = byName[nm];
    assert.ok(d, `def «${nm}» отсутствует в FurnList`);
    assert.equal(d.datumMode, 1, `def «${nm}»: DatumMode должен быть 1 (СК datum)`);
    assert.equal(d.holes.length, 1, `def «${nm}»: отверстие крепежа потеряно`);
  }
  assert.equal(byName['ТЕСТ-КРЕП-А'].holes[0].r, 3.5, 'радиус отверстия А');
  assert.equal(byName['ТЕСТ-КРЕП-А'].holes[0].depth, 12, 'глубина отверстия А');
  assert.equal(byName['ТЕСТ-КРЕП-Б'].holes[0].depth, 9, 'глубина отверстия Б');

  // без синтетического блока «Корпус»: панель и крепёж — напрямую под Model
  const model = document.kids.find((c) => c.key === 'Model');
  const types = model.kids.map((o) => (o.kids.find((c) => c.key === 'Type') || {}).v);
  assert.ok(!types.includes(1005), 'синтетический блок «Корпус» не должен появляться');
  assert.equal(types.filter((t) => t === 4002).length, 1, 'панель напрямую под Model');
  assert.equal(types.filter((t) => t === 3001).length, 2, 'оба крепежа напрямую под Model');
});
