// tools/scripts.materialname.test.mjs — `panel.MaterialName` = полное имя материала
// «Имя\rАртикул» (контракт Базиса) и его запись в .b3d.
//
// Замер-основание (кто и как зовёт):
//
// * d.ts:852-853 — `TFurnPanel.MaterialName: string`, «Наименование материала
//   (с артикулом)»; формат полного имени — «Наименование\rАртикул»
//   (bazis-api.d.ts:11507-11509; «Excel_to_Bazis.js»:280; наш
//   `Article.NameWithCode()`). Разбор — делить по /\r\n|\n|\r/, брать
//   parts[0]/parts[1], trim (боевой «FastenerMaterialUpdater20.js»:16-25).
// * 159 обращений `.MaterialName` к объектам в боевых скриптах. Читают его
//   через `ExtractMatName`/`ExtractMatCode` («Lite_Check…»:128/141,
//   «Выделение по маске.js»:79/84/167/198) ⇒ геттер обязан отдавать ПОЛНОЕ
//   имя, иначе артикул теряется.
// * Сеттер получает и полное имя («Изменение параметров материала.js»:130 —
//   `PanelMaterialName.Value + "\r" + PanelMaterialArt.Value`;
//   «Переименовать материал панелей v.2.js»:54,73), и только наименование
//   («Изменить материал v.9.js»:139-141, «Двери купе*.js»).
// * `panel.Material.Name` (DXF_to_CNC.js:3220) — наименование БЕЗ артикула;
//   `panel.Material.MaterialName` — по d.ts `TMaterial` (:8473-8486) и
//   fallback Lite_Check (:1212-1217) — полное имя.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makeFixture(mat = 'ЛДСП 16 мм', art = '12345') {
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина Л',
    pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat, matArt: art,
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

/** Значение из журнала: скрипт логит JSON-строку, чтобы \r не рвал строку. */
const jval = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : JSON.parse(row.slice(key.length + 1));
};

test('panel.MaterialName — панель с артикулом: полное имя «Имя\\rАртикул»', () => {
  const { res, logs } = run(`
    var p = Model.Selected;
    system.log('M|' + JSON.stringify(p.MaterialName));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'ЛДСП 16 мм\r12345');
});

test('panel.MaterialName — панель без артикула: только наименование', () => {
  const { res, logs } = run(`
    var p = Model.Selected;
    system.log('M|' + JSON.stringify(p.MaterialName));
  `, makeFixture('ЛДСП 16 мм', ''));
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'ЛДСП 16 мм');
});

test('panel.MaterialName — сеттер полного имени: имя и артикул в записи панели', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var p = Model.Selected;
    p.MaterialName = 'Новый материал\\rАРТ-77';
    system.log('M|' + JSON.stringify(p.MaterialName));
    system.log('N|' + JSON.stringify(p.Material.Name));
    system.log('A|' + JSON.stringify(p.Material.Article));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'Новый материал\rАРТ-77');
  assert.equal(jval(logs, 'N'), 'Новый материал');
  assert.equal(jval(logs, 'A'), 'АРТ-77');
  assert.equal(fx.panel.panel.mat, 'Новый материал');
  assert.equal(fx.panel.panel.matArt, 'АРТ-77');
});

test('panel.MaterialName — сеттер только наименования: артикул очищается', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var p = Model.Selected;
    p.MaterialName = 'Только наименование';
    system.log('M|' + JSON.stringify(p.MaterialName));
    system.log('A|' + JSON.stringify(p.Material.Article));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'Только наименование');
  assert.equal(jval(logs, 'A'), '');
  assert.equal(fx.panel.panel.matArt, '');
});

test('panel.Material.Name — наименование без артикула (DXF_to_CNC.js:3220)', () => {
  const { res, logs } = run(`
    var p = Model.Selected;
    system.log('N|' + JSON.stringify(p.Material.Name));
    system.log('T|' + JSON.stringify(p.Material.Thickness));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'N'), 'ЛДСП 16 мм');
  assert.equal(jval(logs, 'T'), 16);
});

test('panel.Material.MaterialName — полное имя (d.ts TMaterial, Lite_Check:1214)', () => {
  const { res, logs } = run(`
    var p = Model.Selected;
    system.log('M|' + JSON.stringify(p.Material.MaterialName));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'ЛДСП 16 мм\r12345');
});

test('panel.MaterialName — model.xml с полным именем в `mat`: имя не дублируется', () => {
  // Файл, сохранённый ДО появления раздельных `mat`/`matArt`: атрибут `mat`
  // уже содержит «Имя\rАртикул» (model.xml пишется как есть — passthrough).
  const { res, logs } = run(`
    var p = Model.Selected;
    system.log('M|' + JSON.stringify(p.MaterialName));
    system.log('N|' + JSON.stringify(p.Material.Name));
  `, makeFixture('ЛДСП 16 мм\r12345', ''));
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'ЛДСП 16 мм\r12345');
  assert.equal(jval(logs, 'N'), 'ЛДСП 16 мм', 'наименование — без артикула');
});

test('materialData.SetupObjectMaterial — полное имя из CreateMaterialData разбирается на имя и артикул', () => {
  // Боевой вызов: «Excel_to_Bazis.js»:319-320 —
  //   materialData.SetupObjectMaterial(p, materialData.CreateMaterialData(full_i, it.t)),
  // где full_i = «Имя\rАртикул» (dbFullName:281-286).
  const fx = makeFixture();
  const { res, logs } = run(`
    var p = Model.Selected;
    var mat = materialData.CreateMaterialData('ЛДСП 16 мм\\r12345', 16);
    materialData.SetupObjectMaterial(p, mat);
    system.log('M|' + JSON.stringify(p.MaterialName));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'ЛДСП 16 мм\r12345');
  assert.equal(fx.panel.panel.mat, 'ЛДСП 16 мм');
  assert.equal(fx.panel.panel.matArt, '12345');
});

test('materialData.SetupObjectMaterial — материал без артикула очищает прежний', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var p = Model.Selected;
    materialData.SetupObjectMaterial(p, 'Дуб без артикула');
    system.log('M|' + JSON.stringify(p.MaterialName));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(jval(logs, 'M'), 'Дуб без артикула');
  assert.equal(fx.panel.panel.matArt, '', 'прежний артикул остался в записи панели');
});

test('.b3d round-trip: полное имя материала панели переживает запись и чтение', async () => {
  const fx = makeFixture();
  const rt = makeRuntime(fx);
  rt.addScriptFile('scene.js', `
    var p = Model.Selected;
    p.MaterialName = 'ЛДСП 16 мм\\r12345';
    modelIOOperations.SaveModelToFile('E:/out/mat.b3d');
  `, 'E:/scripts');
  const res = rt.run('scene.js');
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const bytes = rt.vfs.bytes('E:/out/mat.b3d');
  assert.ok(bytes, 'файл не записан');
  const c = parseContainer(bytes);
  const payload = await inflatePayload(bytes, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(payload);
  const model = toViewerModel(roots);
  const panels = model.root.children.filter((n) => n.type === 'panel');
  assert.equal(panels.length, 1, 'после чтения должна остаться одна панель');
  assert.equal(panels[0].panel.mat, 'ЛДСП 16 мм');
  assert.equal(panels[0].panel.matArt, '12345');
});
