// tools/scripts.fastener-mount.test.mjs — F4: монтаж фурнитуры через движок.
//
// Контракт: `fastenerOperations.MountFurniture(info, params)` (d.ts:11289)
// и `NewFurniture.Value.Mount/Mount1` (см. /Скрипты/Установка ножек.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makeFixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat: 'ЛДСП', matArt: '',
      holes: [], cuts: [], butts: [], plastics: [],
      contour: { ccw: true, elems: [] },
    },
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [panel] };
  return { root, panel };
}

function makeRuntime(fx) {
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() {},
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts' });
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [11] });
  return rt;
}

function run(code, fx = makeFixture()) {
  const rt = makeRuntime(fx);
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  return { rt, res, logs, fx };
}

const jval = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : JSON.parse(row.slice(key.length + 1));
};

test('MountFurniture: создаёт узел и применяет форму info', () => {
  const { res, logs } = run(`
    var panel = null;
    Model.forEach(function (o) { if (o.Type === 'panel') panel = o; });
    var info = { name: 'Конфирмат', key: 'k1', article: 'A', drilling: { panel1: [{ d: 8, depth: 50 }], panel2: [] } };
    var f = fastenerOperations.MountFurniture(info, { panel1: panel, position: { x: 0, y: 0, z: 8 } });
    system.log('OK|' + JSON.stringify(!!f));
    system.log('N|' + JSON.stringify(f && f.Name));
    system.log('CNT|' + JSON.stringify(Model.Count));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'OK'), true);
  assert.equal(jval(logs, 'N'), 'Конфирмат');
  assert.equal(jval(logs, 'CNT'), 1, 'Model.Count — дети базовой модели до adoptCreated');
});

test('MountFurniture: без drilling — узел всё равно создаётся (без выдуманных форм)', () => {
  const { res, logs } = run(`
    var info = { name: 'Заглушка' };
    var f = fastenerOperations.MountFurniture(info, { position: { x: 1, y: 2, z: 3 } });
    system.log('OK|' + JSON.stringify(!!f));
    system.log('N|' + JSON.stringify(f && f.Name));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'OK'), true);
  assert.equal(jval(logs, 'N'), 'Заглушка');
});

test('NewFurniture.Value.Mount1 — идёт в MountFurniture, а не в журнал', () => {
  const { res, logs } = run(`
    var p = Action.Properties;
    var f = p.NewFurniture('Ножка');
    f.Value = { Name: 'Ножка', info: { name: 'Ножка', drilling: { panel1: [{ d: 5, depth: 10 }], panel2: [] } } };
    Action.Continue();
    var panel = null;
    Model.forEach(function (o) { if (o.Type === 'panel') panel = o; });
    var mounted = f.Value.Mount1(panel, 10, 20, 5, 0);
    system.log('OK|' + JSON.stringify(!!mounted));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'OK'), true);
});

function rectContour(w, h) {
  return { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ] };
}

function makeCornerFixture() {
  const A = {
    uid: 11, type: 'panel', name: 'Дно', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: { thickness: 16, mat: 'ЛДСП', matArt: '', holes: [], cuts: [], butts: [], plastics: [], contour: rectContour(300, 200) },
  };
  const B = {
    uid: 12, type: 'panel', name: 'Боковина', pos: { x: 0, y: 0, z: 0 },
    quat: { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 },
    panel: { thickness: 16, mat: 'ЛДСП', matArt: '', holes: [], cuts: [], butts: [], plastics: [], contour: rectContour(200, 300) },
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [A, B] };
  return { root, panel: A };
}

test('MountFurniture: схема на стыке раскладывает несколько узлов', () => {
  const { rt, res, logs } = run(`
    var A = null, B = null;
    Model.forEach(function (o) {
      if (o.Type === 'panel') { if (!A) A = o; else B = o; }
    });
    var info = {
      name: 'Схема стыка', role: 'scheme', mount: { fastType: 'scheme' },
      params: { Thick1: 16, Thick2: 16, StartIndent: 50, EndIndent: 50, PrimStep: 32, AdditStep: 32, MinWidth: 0, MinLength: 0 },
      table: [{ length: 200, furnCount: 3 }],
      furniture: [{ name: 'Конфирмат', class: 1 }],
      positions: [{ name: 'Конфирмат', position: '1', class: 1 }],
      drilling: { panel1: [{ d: 8, depth: 16 }], panel2: [] }
    };
    var r = fastenerOperations.MountFurniture(info, { panel1: A, panel2: B });
    system.log('OK|' + JSON.stringify(!!r));
  `, makeCornerFixture());
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'OK'), true);
  // Крепёж схемы — ВНУТРИ блока-схемы (как в .b3d): по нему вьюер видит
  // схему как единое целое и размечает линейность.
  const block = rt.writing.sceneTree().children.find(n => n.type === 'block');
  assert.ok(block, 'схема смонтирована блоком');
  const fasteners = block.children.filter(n => n.type === 'fastener');
  assert.equal(fasteners.length, 3, 'три узла схемы на стыке 200 мм');
  assert.deepEqual(fasteners.map(n => Math.round(n.pos.y + block.pos.y)).sort((a, b) => a - b), [50, 100, 150]);
  assert.equal(block.scheme.kind, 'linear', 'схема размечена как линейная');
});

test('ReplaceFurniture: меняет позицию, снимает старые отверстия и сверлит новые', () => {
  const { res, logs } = run(`
    var A = null;
    Model.forEach(function (o) { if (o.Type === 'panel' && !A) A = o; });
    var info1 = { name: 'Старый шкант', key: 'old', drilling: { panel1: [{ d: 8, depth: 6 }], panel2: [] } };
    var f = fastenerOperations.MountFurniture(info1, { panel1: A, position: { x: 50, y: 50, z: 0 } });
    var before = A.Holes.Count;
    var info2 = { name: 'Новый шкант', key: 'new', drilling: { panel1: [{ d: 5, depth: 10 }], panel2: [] } };
    var ok = fastenerOperations.ReplaceFurniture(f.UID, info2);
    var after = A.Holes.Count;
    system.log('BEFORE|' + before);
    system.log('AFTER|' + after);
    system.log('OK|' + (!!ok));
    system.log('NAME|' + (ok ? ok.Name : ''));
    system.log('R|' + (A.Holes.Count ? Number(A.Holes[0].Diameter) : 0));
  `, makeCornerFixture());
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'OK'), true);
  assert.equal(logs.find(t => t.startsWith('NAME|')).slice(5), 'Новый шкант');
  assert.ok(jval(logs, 'BEFORE') >= 1, 'старое отверстие было');
  assert.equal(jval(logs, 'AFTER'), 1, 'осталось одно отверстие нового крепежа, без дубля старого');
  assert.equal(jval(logs, 'R'), 5, 'диаметр из нового паспорта');
});
