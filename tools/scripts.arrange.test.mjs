// tools/scripts.arrange.test.mjs — namespace `arrangePositions`: расстановка
// позиций и обозначений (bazis-api.d.ts:11195-11222, класс ObjectArranger :10944).
//
// Замер-основание (что и как зовут боевые скрипты):
//
// * `Lite_Check_7.3.6_by_kaban21.js:13395-13434` (`arrangePositionsNow`) —
//   NewArranger() БЕЗ аргументов → `parameters.arrangeMode =
//   arrangePositions.ArrangeMode.allObjects` → `parameters.list = Model` →
//   `parameters.designationPrefix = Article.ShortSign` →
//   `parameters.options.LoadFromSettings()` → `recursivePositions = true` →
//   `assemblyUnitDigitsCount = 2` → `objectDigitsCount = 2` →
//   `selectedOnly = false` → `arranger.ArrangeObjects()`; false ⇒ скрипт падает.
// * Примеры БазисЦентра («Расстановка позиций»): тот же вызов, но `list =
//   currentFileData.model`, префикс — `currentFileData.article.ShortSign`;
//   два других примера — `options.LoadFromJSON('arrangeOptions.json')` и
//   `options.SaveToJSON('arrangeOptions.json')`.
// * Lite_Check проверяет ПОЗИЦИИ как дубликаты (`:14398-14417`): ключ —
//   `Designation`, иначе `ArtPos`, и он СЧИТАЕТСЯ ГЛОБАЛЬНО по модели ⇒
//   обозначения должны быть уникальны на весь объект (в т.ч. между СЕ).
//
// Замер по эталонным экспортам Базиса (public/samples/*.model.xml):
// * формат обозначения — `ПРЕФИКС.NN.PP`: номер СЕ (2 знака) + номер позиции
//   (2 знака), например `MEBCOM1221.01.05`; у корня модели — `ПРЕФИКС.00.00`,
//   у самой СЕ — `ПРЕФИКС.NN.00`;
// * область нумерации — СЕ: панели внутри СЕ нумеруются 1..N В ПРЕДЕЛАХ СЕ
//   (MEBCOM1221: СЕ №1 → 1..23, СЕ №2 → 2..7, СЕ №3 → 3..14);
// * порядок — сначала материал, внутри материала площадь панели по убыванию,
//   одинаковые детали идут подряд;
// * номер позиции уникален для КАЖДОГО объекта (17 групп из 16 «полностью
//   одинаковых» пар панелей в 5 экспортах получили РАЗНЫЕ artPos) ⇒ группировка
//   одинаковых деталей в спецификации — отдельный механизм, не позиция;
// * крепёж/габариты/размеры/сборки позиций не получают (в экспортах у них artPos нет).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function panel(uid, name, mat, w, h, thickness = 16) {
  return {
    uid, type: 'panel', name, pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    gsize: { x: w, y: h, z: thickness },
    panel: { thickness, mat, holes: [], cuts: [], butts: [] },
  };
}

function block(uid, name, children) {
  return { uid, type: 'block', name, pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children };
}

/**
 * Модель-фикстура:
 *   Корпус 1 (СЕ №1): п11 ЛДСП16 600×800, п12 ЛДСП16 400×400, Ящик→п13 ЛДСП16 300×300
 *   Корпус 2 (СЕ №2): п14 МДФ18 500×500, п15 ЛДСП16 200×200, п17 МДФ18 100×100
 *   Корень модели: п16 ЛДСП8 100×100 (вне СЕ)
 *   плюс крепёж и габариты — им позиции не полагаются.
 */
function makeFixture() {
  const p11 = panel(11, 'Боковина', 'ЛДСП 16', 600, 800);
  const p12 = panel(12, 'Полка', 'ЛДСП 16', 400, 400);
  const p13 = panel(13, 'Дно ящика', 'ЛДСП 16', 300, 300);
  const p14 = panel(14, 'Царга', 'МДФ 18', 500, 500, 18);
  const p15 = panel(15, 'Задняя стенка', 'ЛДСП 16', 200, 200);
  const p16 = panel(16, 'Панель модели', 'ЛДСП 8', 100, 100, 8);
  const p17 = panel(17, 'Царга малая', 'МДФ 18', 100, 100, 18);
  const fast = {
    uid: 77, type: 'fastener', name: 'Конфирмат 4x50', pos: { x: 5, y: 28, z: 16 }, quat: IDENT,
    fast: { mat: 'сталь', art: 'К4x50' },
  };
  const limits = {
    uid: 30, type: 'limits', name: 'Габариты', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { w: 100, h: 200, d: 300 }, draft: 'limits',
  };
  const drawer = block(4, 'Ящик', [p13]);
  const unit1 = block(2, 'Корпус 1', [p11, p12, drawer]);
  const unit2 = block(3, 'Корпус 2', [p14, p15, p17]);
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [unit1, unit2, p16] };
  return { root, p11, p12, p13, p14, p15, p16, p17, fast, limits, unit1, unit2 };
}

function run(code, fx, { files = {} } = {}) {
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
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [] });
  for (const [p, text] of Object.entries(files)) rt.addFile(p, text);
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  return { rt, res, logs };
}

const val = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : row.slice(key.length + 1);
};

/** Типовой вызов — как в Lite_Check:13395-13434. */
const ARRANGE = `
  var arranger = arrangePositions.NewArranger();
  arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.allObjects;
  arranger.parameters.list = Model;
  arranger.parameters.designationPrefix = 'AR270-2';
  arranger.parameters.options.LoadFromSettings();
  arranger.parameters.options.recursivePositions = true;
  arranger.parameters.options.assemblyUnitDigitsCount = 2;
  arranger.parameters.options.objectDigitsCount = 2;
  arranger.parameters.selectedOnly = false;
  system.log('R|' + arranger.ArrangeObjects());
`;

test('arrangePositions: перечисления по d.ts и NewArranger', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('F|' + (typeof arrangePositions.NewArranger));
    system.log('M|' + arrangePositions.ArrangeMode.allObjects);
    system.log('M2|' + arrangePositions.ArrangeMode.check);
    system.log('M3|' + arrangePositions.ArrangeMode.clear);
    system.log('M4|' + arrangePositions.ArrangeMode.newObjects);
    system.log('A|' + arrangePositions.ArrangePositionsAlgorithm.byMaterial);
    system.log('A2|' + arrangePositions.ArrangePositionsAlgorithm.byOrder);
    system.log('C|' + arrangePositions.ArrangeAccuarcy.hundredth);
    system.log('D|' + arrangePositions.ArrangeDesignationsAlgorithm.simple);
    system.log('D2|' + arrangePositions.ArrangeDesignationsAlgorithm.strict);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'F'), 'function');
  assert.equal(val(logs, 'M'), 'allObjects');
  assert.equal(val(logs, 'M2'), 'check');
  assert.equal(val(logs, 'M3'), 'clear');
  assert.equal(val(logs, 'M4'), 'newObjects');
  assert.equal(val(logs, 'A'), 'byMaterial');
  assert.equal(val(logs, 'A2'), 'byOrder');
  assert.equal(val(logs, 'C'), 'hundredth');
  assert.equal(val(logs, 'D'), 'simple');
  assert.equal(val(logs, 'D2'), 'strict');
});

test('arrangePositions: NewArranger() даёт параметры, настройки и список ошибок', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var arranger = arrangePositions.NewArranger();
    system.log('P|' + (arranger.parameters ? 'yes' : 'no'));
    system.log('O|' + (arranger.parameters.options ? 'yes' : 'no'));
    system.log('E|' + (Array.isArray(arranger.errors) ? 'yes' : 'no'));
    system.log('L|' + (arranger.parameters.list === Model ? 'model' : 'other'));
    system.log('S|' + (typeof arranger.parameters.options.LoadFromSettings));
    system.log('J|' + (typeof arranger.parameters.options.LoadFromJSON));
    system.log('W|' + (typeof arranger.parameters.options.SaveToJSON));
    system.log('SP|' + arranger.parameters.options.startPos);
    system.log('OD|' + arranger.parameters.options.objectDigitsCount);
    system.log('AD|' + arranger.parameters.options.assemblyUnitDigitsCount);
    system.log('SEP|' + arranger.parameters.options.separator);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'P'), 'yes');
  assert.equal(val(logs, 'O'), 'yes');
  assert.equal(val(logs, 'E'), 'yes');
  assert.equal(val(logs, 'L'), 'model');
  assert.equal(val(logs, 'S'), 'function');
  assert.equal(val(logs, 'J'), 'function');
  assert.equal(val(logs, 'W'), 'function');
  assert.equal(val(logs, 'SP'), '1');
  assert.equal(val(logs, 'OD'), '2');
  assert.equal(val(logs, 'AD'), '2');
  assert.equal(val(logs, 'SEP'), '.');
});

test('arrangePositions: нумерация в пределах СЕ, обозначение ПРЕФИКС.NN.PP', () => {
  const fx = makeFixture();
  const { res, logs } = run(ARRANGE, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true', 'ArrangeObjects() обязан вернуть true');
  // СЕ №1: панели нумеруются 1..N в пределах СЕ
  const u1 = [fx.p11, fx.p12, fx.p13].map((p) => Number(p.artPos)).sort((a, b) => a - b);
  assert.deepEqual(u1, [1, 2, 3], 'позиции СЕ №1 должны быть 1..3');
  // СЕ №2 — своя нумерация
  const u2 = [fx.p14, fx.p15, fx.p17].map((p) => Number(p.artPos)).sort((a, b) => a - b);
  assert.deepEqual(u2, [1, 2, 3], 'позиции СЕ №2 должны быть 1..3');
  // обозначение: префикс + номер СЕ + номер позиции
  assert.equal(fx.p11.desig, 'AR270-2.01.' + String(fx.p11.artPos).padStart(2, '0'));
  assert.equal(fx.p14.desig, 'AR270-2.02.' + String(fx.p14.artPos).padStart(2, '0'));
  // панель вне СЕ — обозначение с нулём в поле СЕ
  assert.equal(fx.p16.desig, 'AR270-2.00.01');
  // обозначения уникальны по всей модели (критерий Lite_Check)
  const desigs = [fx.p11, fx.p12, fx.p13, fx.p14, fx.p15, fx.p16, fx.p17].map((p) => p.desig);
  assert.equal(new Set(desigs).size, desigs.length, 'обозначения должны быть уникальны');
  // крепёж и габариты позиций не получают
  assert.equal(fx.fast.artPos, undefined);
  assert.equal(fx.limits.artPos, undefined);
});

test('arrangePositions: число знаков обозначения задаётся настройками', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var arranger = arrangePositions.NewArranger();
    arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.allObjects;
    arranger.parameters.list = Model;
    arranger.parameters.designationPrefix = 'ШК';
    arranger.parameters.options.recursivePositions = true;
    arranger.parameters.options.assemblyUnitDigitsCount = 3;
    arranger.parameters.options.objectDigitsCount = 3;
    system.log('R|' + arranger.ArrangeObjects());
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true');
  assert.equal(fx.p11.desig, 'ШК.001.001');
});

test('arrangePositions: порядок — материал, внутри материала площадь по убыванию', () => {
  const fx = makeFixture();
  const { res, logs } = run(ARRANGE, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  // СЕ №1: три панели ЛДСП16 — площади 480000, 160000, 90000 ⇒ по убыванию
  assert.deepEqual(
    [fx.p11, fx.p12, fx.p13].map((p) => Number(p.artPos)),
    [1, 2, 3],
    'внутри материала позиции идут по убыванию площади',
  );
  // СЕ №2: две панели МДФ18 не должны разделяться панелью ЛДСП16
  const pos = { p14: Number(fx.p14.artPos), p15: Number(fx.p15.artPos), p17: Number(fx.p17.artPos) };
  assert.equal(Math.abs(pos.p14 - pos.p17), 1, 'панели одного материала идут подряд');
  assert.notEqual(pos.p15, pos.p14);
  assert.notEqual(pos.p15, pos.p17);
  // внутри материала МДФ18 — площадь по убыванию (500×500 = 250000 > 100×100)
  assert.ok(pos.p14 < pos.p17, 'внутри материала площадь по убыванию');
});

test('arrangePositions: режим clear снимает позиции и обозначения', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var arranger = arrangePositions.NewArranger();
    arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.allObjects;
    arranger.parameters.list = Model;
    arranger.parameters.designationPrefix = 'AR270-2';
    arranger.parameters.options.recursivePositions = true;
    arranger.ArrangeObjects();
    arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.clear;
    system.log('R|' + arranger.ArrangeObjects());
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true');
  for (const p of [fx.p11, fx.p12, fx.p13, fx.p14, fx.p15, fx.p16, fx.p17]) {
    assert.ok(p.artPos === '' || p.artPos === undefined, `позиция ${p.uid} не снята`);
    assert.ok(!p.desig, `обозначение ${p.uid} не снято`);
  }
});

test('arrangePositions: режим newObjects не трогает уже расставленные', () => {
  const fx = makeFixture();
  fx.p11.artPos = 7;
  fx.p11.desig = 'СВОЯ.01.07';
  const { res, logs } = run(`
    var arranger = arrangePositions.NewArranger();
    arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.newObjects;
    arranger.parameters.list = Model;
    arranger.parameters.designationPrefix = 'AR270-2';
    arranger.parameters.options.recursivePositions = true;
    system.log('R|' + arranger.ArrangeObjects());
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true');
  assert.equal(fx.p11.artPos, 7, 'у объекта с позицией она не меняется');
  assert.equal(fx.p11.desig, 'СВОЯ.01.07');
  assert.ok(Number(fx.p12.artPos) > 0, 'остальным панелям позиция проставлена');
});

test('arrangePositions: настройки сохраняются в JSON и читаются обратно', () => {
  const fx = makeFixture();
  const { res, logs, rt } = run(`
    var arranger = arrangePositions.NewArranger();
    arranger.parameters.options.startPos = 5;
    arranger.parameters.options.objectDigitsCount = 3;
    arranger.parameters.options.SaveToJSON('arrangeOptions.json');
    arranger.parameters.options.startPos = 1;
    arranger.parameters.options.objectDigitsCount = 2;
    arranger.parameters.options.LoadFromJSON('arrangeOptions.json');
    system.log('SP|' + arranger.parameters.options.startPos);
    system.log('OD|' + arranger.parameters.options.objectDigitsCount);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'SP'), '5', 'startPos не прочитан из JSON');
  assert.equal(val(logs, 'OD'), '3', 'objectDigitsCount не прочитан из JSON');
  const saved = JSON.parse(rt.vfs.fs.readFileSync('E:/scripts/arrangeOptions.json', 'utf-8'));
  assert.equal(saved.startPos, 5);
  assert.equal(saved.objectDigitsCount, 3);
});

test('arrangePositions: сценарий Lite_Check — позиции и обозначения без дублей', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var arranger = arrangePositions.NewArranger();
    arranger.parameters.arrangeMode = arrangePositions.ArrangeMode.allObjects;
    arranger.parameters.list = Model;
    arranger.parameters.designationPrefix = 'AR270-2';
    arranger.parameters.options.LoadFromSettings();
    arranger.parameters.options.recursivePositions = true;
    arranger.parameters.options.assemblyUnitDigitsCount = 2;
    arranger.parameters.options.objectDigitsCount = 2;
    arranger.parameters.selectedOnly = false;
    system.log('R|' + arranger.ArrangeObjects());
    var seen = {}, dup = 0;
    for (var i = 0; i < Model.Objects.Count; i++) {
      var o = Model.Objects[i];
      if (!objectTypeChecker.ObjectIsPanel(o)) continue;
      var key = String(o.Designation || o.ArtPos || '');
      if (!key) continue;
      if (seen[key]) dup++;
      seen[key] = 1;
    }
    system.log('DUP|' + dup);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true');
  assert.equal(val(logs, 'DUP'), '0', 'Lite_Check считает одинаковые позиции ошибкой');
});
