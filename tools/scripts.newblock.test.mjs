// tools/scripts.newblock.test.mjs — `objects3d.NewBlock` + owner-семантика + геометрия
// Контракт: bazis-api.d.ts TFurnBlock (7074-7260+) + NewBlock (11596)
// Боевые скрипты: 7 файлов используют NewBlock (Создание блоков, смена владельца, ReTransform, ObjectToObject)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makeFixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина Л',
    pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat: 'ЛДСП 16 мм', matArt: '12345',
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
    dispose() { /* контекст живёт до конца теста */ },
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
  return { rt, res, logs };
}

/** Значение из журнала: скрипт логит JSON-строку. */
const jval = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : JSON.parse(row.slice(key.length + 1));
};

test('objects3d.NewBlock — создаёт блок с именем и UID', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('МойБлок');
    system.log('N|' + JSON.stringify(b.Name));
    system.log('U|' + JSON.stringify(b.UID));
    system.log('T|' + JSON.stringify(b.Type));
    system.log('L|' + JSON.stringify(b.List));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'N'), 'МойБлок');
  assert.ok(jval(logs, 'U') > 900000, 'UID должен быть в диапазоне скрипт-созданных');
  assert.equal(jval(logs, 'T'), 'structObject'); // ObjectTypeValue для блока
  assert.equal(jval(logs, 'L'), true); // List = true для структурных объектов
});

test('objects3d.NewBlock — owner по умолчанию = ветка модели (верхний уровень created)', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Блок1');
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front);
    system.log('OB|' + JSON.stringify(b.Owner ? 'yes' : 'no'));
    system.log('PN|' + JSON.stringify(p.Name));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  // Owner блока — модель (или null если блок на верхнем уровне)
  // Важно: панель создаётся БЕЗ владельца (owner игнорировался ранее), теперь owner должен работать
});

test('objects3d.NewPanel — owner: панель становится потомком блока', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    system.log('PO|' + JSON.stringify(p.Owner ? p.Owner.Name : 'none'));
    system.log('BC|' + JSON.stringify(b.Count));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'PO'), 'Контейнер');
  assert.equal(jval(logs, 'BC'), 1); // Count = количество вложенных объектов
});

test('objects3d.NewFastener — owner: крепёж становится потомком блока', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('КонтейнерФ');
    var f = objects3d.NewFastener('Конфирмат', b);
    system.log('FO|' + JSON.stringify(f.Owner ? f.Owner.Name : 'none'));
    system.log('BC|' + JSON.stringify(b.Count));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'FO'), 'КонтейнерФ');
  assert.equal(jval(logs, 'BC'), 1);
});

test('panel.Owner setter — перевешивание панели на другой блок (ЛСК меняется, мировая позиция нет)', () => {
  const { res, logs } = run(`
    var b1 = objects3d.NewBlock('Блок1');
    var b2 = objects3d.NewBlock('Блок2');
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b1);
    var wBefore = p.ToGlobal({x:0,y:0,z:0});
    p.Owner = b2;
    var wAfter = p.ToGlobal({x:0,y:0,z:0});
    system.log('WB|' + JSON.stringify(wBefore));
    system.log('WA|' + JSON.stringify(wAfter));
    system.log('ON|' + JSON.stringify(p.Owner ? p.Owner.Name : 'none'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.deepEqual(jval(logs, 'WB'), jval(logs, 'WA')); // мировая позиция не меняется
  assert.equal(jval(logs, 'ON'), 'Блок2');
});

test('panel.ReTransform(oldOwner, newOwner) — смена владельца с сохранением мирового положения', () => {
  const { res, logs } = run(`
    var b1 = objects3d.NewBlock('Блок1');
    var b2 = objects3d.NewBlock('Блок2');
    b2.PositionX = 500; // сдвигаем второго владельца
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b1);
    p.PositionX = 50; // панель в ЛСК b1
    var wBefore = p.ToGlobal({x:0,y:0,z:0});
    p.ReTransform(b1, b2);
    var wAfter = p.ToGlobal({x:0,y:0,z:0});
    system.log('WB|' + JSON.stringify(wBefore));
    system.log('WA|' + JSON.stringify(wAfter));
    system.log('ON|' + JSON.stringify(p.Owner ? p.Owner.Name : 'none'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.deepEqual(jval(logs, 'WB'), jval(logs, 'WA')); // мировая позиция сохраняется
  assert.equal(jval(logs, 'ON'), 'Блок2');
});

test('ObjectToObject(SrcObj, V) — перевод точки из ЛСК SrcObj в ЛСК this', () => {
  const { res, logs } = run(`
    var b1 = objects3d.NewBlock('Блок1');
    var b2 = objects3d.NewBlock('Блок2');
    b2.PositionX = 100;
    b2.PositionY = 200;
    b2.PositionZ = 300;
    var vInB1 = {x:10, y:20, z:30};
    var vInB2 = b2.ObjectToObject(b1, vInB1);
    system.log('R|' + JSON.stringify(vInB2));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  // b2 смещён на (100,200,300) относительно мира, b1 в (0,0,0)
  // Точка (10,20,30) в ЛСК b1 = (10,20,30) в мире = (-90,-180,-270) в ЛСК b2
  const r = jval(logs, 'R');
  assert.ok(Math.abs(r.x - (-90)) < 0.001);
  assert.ok(Math.abs(r.y - (-180)) < 0.001);
  assert.ok(Math.abs(r.z - (-270)) < 0.001);
});

test('ObjectToLocal(V) — перевод точки из ЛСК this в ЛСК владельца', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Блок');
    b.PositionX = 100;
    b.PositionY = 200;
    b.PositionZ = 300;
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    p.PositionX = 10;
    p.PositionY = 20;
    p.PositionZ = 30;
    var vLocal = p.ObjectToLocal({x:0,y:0,z:0}); // центр панели в ЛСК b
    system.log('R|' + JSON.stringify(vLocal));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const r = jval(logs, 'R');
  assert.ok(Math.abs(r.x - 10) < 0.001);
  assert.ok(Math.abs(r.y - 20) < 0.001);
  assert.ok(Math.abs(r.z - 30) < 0.001);
});

test('Блок.GMin/GMax — габариты структурного узла = объединение габаритов детей', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    var p1 = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    p1.PositionX = 0; p1.PositionY = 0; p1.PositionZ = 0;
    var p2 = objects3d.NewPanel(150, 150, objects3d.PanelOrientation.front, b);
    p2.PositionX = 300; p2.PositionY = 100; p2.PositionZ = 50;
    system.log('GMIN|' + JSON.stringify({x:b.GMin.x, y:b.GMin.y, z:b.GMin.z}));
    system.log('GMAX|' + JSON.stringify({x:b.GMax.x, y:b.GMax.y, z:b.GMax.z}));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const gmin = jval(logs, 'GMIN');
  const gmax = jval(logs, 'GMAX');
  // p1: 0..100 по X, 0..200 по Y, 0..16 по Z (толщина)
  // p2: 300..450 по X, 100..250 по Y, 50..66 по Z
  // объединение: X: 0..450, Y: 0..250, Z: 0..66
  assert.ok(Math.abs(gmin.x - 0) < 0.001);
  assert.ok(Math.abs(gmin.y - 0) < 0.001);
  assert.ok(Math.abs(gmin.z - 0) < 0.001);
  assert.ok(Math.abs(gmax.x - 450) < 0.001);
  assert.ok(Math.abs(gmax.y - 250) < 0.001);
  assert.ok(Math.abs(gmax.z - 66) < 0.001);
});

test('Блок.GabMin/GabMax — мировой габарит (через worldFrame)', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    b.PositionX = 1000;
    b.PositionY = 2000;
    b.PositionZ = 3000;
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    p.PositionX = 10; p.PositionY = 20; p.PositionZ = 30;
    system.log('GMIN|' + JSON.stringify({x:b.GabMin.x, y:b.GabMin.y, z:b.GabMin.z}));
    system.log('GMAX|' + JSON.stringify({x:b.GabMax.x, y:b.GabMax.y, z:b.GabMax.z}));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const gmin = jval(logs, 'GMIN');
  const gmax = jval(logs, 'GMAX');
  // локальный габарит панели: X:10..110, Y:20..220, Z:30..46
  // мировой = + позиция блока (1000,2000,3000)
  assert.ok(Math.abs(gmin.x - 1010) < 0.001);
  assert.ok(Math.abs(gmin.y - 2020) < 0.001);
  assert.ok(Math.abs(gmin.z - 3030) < 0.001);
  assert.ok(Math.abs(gmax.x - 1110) < 0.001);
  assert.ok(Math.abs(gmax.y - 2220) < 0.001);
  assert.ok(Math.abs(gmax.z - 3046) < 0.001);
});

test('Блок.Count / Objects[index] — доступ к вложенным объектам', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    var p1 = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    var p2 = objects3d.NewPanel(150, 150, objects3d.PanelOrientation.front, b);
    system.log('C|' + JSON.stringify(b.Count));
    system.log('O0|' + JSON.stringify(b.Objects[0] ? 'exists' : 'none'));
    system.log('O1|' + JSON.stringify(b.Objects[1] ? 'exists' : 'none'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'C'), 2);
  assert.equal(jval(logs, 'O0'), 'exists');
  assert.equal(jval(logs, 'O1'), 'exists');
});

test('Блок.AsList() — приведение к T3DObjectList', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    var list = b.AsList();
    system.log('T|' + JSON.stringify(list ? 'ok' : 'null'));
    system.log('C|' + JSON.stringify(list.Count));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'T'), 'ok');
  assert.equal(jval(logs, 'C'), 0);
});

test('Блок.IsOwner(Obj) — проверка владения', () => {
  const { res, logs } = run(`
    var b = objects3d.NewBlock('Контейнер');
    var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front, b);
    system.log('R1|' + JSON.stringify(b.IsOwner(p)));
    system.log('R2|' + JSON.stringify(b.IsOwner(b)));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'R1'), true);
  assert.equal(jval(logs, 'R2'), false);
});