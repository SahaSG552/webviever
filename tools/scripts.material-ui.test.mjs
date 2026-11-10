// tools/scripts.material-ui.test.mjs — `UI.dialogs` и разбор полного имени
// материала (найдены прогоном боевых скриптов, папка `Bazis8\Скрипты`).
//
// Замер-основание (кто и как зовёт):
//
// * `UI.dialogs.MessageBox` — 156 обращений в 40+ скриптах («AnimationAxisEditor20.js»:58,
//   «CleanModelForProduction20.js»:245, «Работа с объектом для сверления отверстий.js»:18);
//   `UI.dialogs.ErrorBox` — 50 обращений («AnimationAxisEditor20.js»:10,
//   «AutoTest20.js»:19). Оба — void: скрипт ждёт окно, а не значение.
// * `materialData.ExtractMaterialName/Code` — разбор полного имени материала
//   «Наименование\rАртикул» (bazis-api.d.ts:11507-11509; формат подтверждён
//   «Excel_to_Bazis.js»:280 и нашим `Article.NameWithCode()`).
// * `materialData.FormatMaterialName` — d.ts:11510: «<Наименование> (Артикул <Артикул>)».
// * глобалы `ExtractMatName` / `ExtractMatCode` — свободные глобалы Базиса:
//   Lite_Check:16961,16968 («Изменение параметров материала.js»:23). Правило
//   разбора — как в боевом скрипте «FastenerMaterialUpdater20.js»:16-25:
//   делить по /\r\n|\n|\r/, брать parts[0]/parts[1], trim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makeFixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина Л', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: { thickness: 16, holes: [], cuts: [], butts: [] },
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [panel] };
  return { root, panel };
}

function run(code, fx = makeFixture()) {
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
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const all = rt.lines();
  const logs = all.filter((l) => l.kind === 'log').map((l) => l.text);
  const warns = all.filter((l) => l.kind === 'warn').map((l) => l.text);
  return { rt, res, logs, warns };
}

const val = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : row.slice(key.length + 1);
};

test('UI.dialogs.MessageBox — сообщение попадает в журнал, скрипт не падает', () => {
  const { res, logs } = run(`
    var r = UI.dialogs.MessageBox('Готово');
    system.log('R|' + (r === undefined ? 'undefined' : String(r)));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'undefined');
  assert.ok(logs.some((t) => t.includes('Готово')), `в журнале нет сообщения: ${JSON.stringify(logs)}`);
});

test('UI.dialogs.ErrorBox — ошибка попадает в журнал, скрипт не падает', () => {
  const { res, warns } = run(`
    UI.dialogs.ErrorBox('Не удалось сохранить');
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.ok(warns.some((t) => t.includes('Не удалось сохранить')), `в журнале нет ошибки: ${JSON.stringify(warns)}`);
});

test('materialData.ExtractMaterialName — наименование до \\r', () => {
  const { res, logs } = run(`
    system.log('N|' + materialData.ExtractMaterialName('ЛДСП 16 мм\\r12345'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'N'), 'ЛДСП 16 мм');
});

test('materialData.ExtractMaterialCode — артикул после \\r', () => {
  const { res, logs } = run(`
    system.log('C|' + materialData.ExtractMaterialCode('ЛДСП 16 мм\\r12345'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'C'), '12345');
});

test('materialData.ExtractMaterialCode — перенос строки \\r\\n и пробелы', () => {
  const { res, logs } = run(`
    system.log('C1|' + materialData.ExtractMaterialCode('ЛДСП 16 мм\\r\\n 12345'));
    system.log('C2|' + materialData.ExtractMaterialCode('ЛДСП 16 мм'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'C1'), '12345');
  assert.equal(val(logs, 'C2'), '');
});

test('materialData.FormatMaterialName — «Имя (Артикул Код)»', () => {
  const { res, logs } = run(`
    system.log('F|' + materialData.FormatMaterialName('ЛДСП 16 мм\\r12345'));
    system.log('F2|' + materialData.FormatMaterialName('ЛДСП 16 мм'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'F'), 'ЛДСП 16 мм (Артикул 12345)');
  assert.equal(val(logs, 'F2'), 'ЛДСП 16 мм');
});

test('глобал ExtractMatName — наименование до \\r', () => {
  const { res, logs } = run(`
    system.log('N|' + ExtractMatName('ЛДСП 16 мм\\r12345'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'N'), 'ЛДСП 16 мм');
});

test('глобал ExtractMatCode — артикул после \\r', () => {
  const { res, logs } = run(`
    system.log('C|' + ExtractMatCode('ЛДСП 16 мм\\r12345'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'C'), '12345');
});

test('глобал ExtractMatCode — перенос строки \\r\\n, без артикула — пусто', () => {
  const { res, logs } = run(`
    system.log('C1|' + ExtractMatCode('ЛДСП 16 мм\\r\\n 12345'));
    system.log('C2|' + ExtractMatCode('ЛДСП 16 мм'));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'C1'), '12345');
  assert.equal(val(logs, 'C2'), '');
});
