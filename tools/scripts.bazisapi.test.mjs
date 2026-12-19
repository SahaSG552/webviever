// tools/scripts.bazisapi.test.mjs — глобалы и namespace'ы Базиса, которых не
// было в движке (найдены прогоном боевых скриптов, папка `Bazis8\Скрипты`).
//
// Замер-основание (кто и как зовёт):
//
// * КЛАССЫ для `instanceof` — самый массовый случай:
//   `TFurnBlock` — 17 скриптов, `TFurnPanel` — 13, `TLayer3D` — 10,
//   `TFastener` — 5, `T2DTrajectoryBody`/`TExtrusionBody` — по 3,
//   `TModelLimits` — 2, `ParametricBlock` — 3. Примеры:
//   «_Сортировка эл-тов в модели.js» (`obj instanceof TFurnPanel`),
//   «Выкл_Вкл фурнитуру.js» (`obj instanceof TFastener`).
// * `Undo.Changing(obj)` / `Undo.RecursiveChanging(obj)` — 11 скриптов:
//   «Изменение параметров материала.js»:247, «Фасады_мастер.js»:250,
//   «_Сортировка эл-тов в модели.js»:70,84. Вызывается ОДНИМ аргументом —
//   это «начать изменение с записью в историю», а не обёртка-колбэк.
// * `batchProcessing.ForEachObjectInList(list, func, recursive?, objTypes?)` —
//   5 скриптов («hideAllLimits20.js», «showAllLimits20.js»); полный контракт —
//   bazis-api.d.ts (namespace batchProcessing).
// * `system.readTextFile(path)` — 5 скриптов («Сохранение переменных.js»:6,
//   «Изменить материал v.9.js»:97); `system.askReadTextFile()` — 3,
//   `system.askWriteTextFile(ext, text)` — 2.
// * `UnSelectAll()` — 17 скриптов («Выделение панелей по номерам позиций.js»:1).
// * `prompt(text)` — 6 скриптов («Переименовать материал панелей.js»:28).
// * `NewVector(x, y, z)` — 11 скриптов («Панели по списку.js»:14).
// * `GetObject(hint)` — 6 скриптов («Переименовать материал панели.js»:1,
//   «Угловые полки со скосом.js»:2, «Выделение объекта с блоком родителем.js»:4).
//   Это ИНТЕРАКТИВНЫЙ запрос (выбор объекта пользователем), а не поиск по UID;
//   в синхронном движке он отдаёт выделение вьювера.
// * `AxisX/AxisY/AxisZ` — константы-векторы (bazis-api.d.ts:11169+).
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
  const fast = {
    uid: 77, type: 'fastener', name: 'Конфирмат 4x50', pos: { x: 5, y: 28, z: 16 }, quat: IDENT,
    fast: { mat: 'сталь', art: 'К4x50' },
  };
  const extrusion = {
    uid: 20, type: 'extrusion', name: 'Профиль', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { contour: { ccw: true, elems: [] }, thick: 100 },
  };
  const traj = {
    uid: 21, type: 'trajbody', name: 'Тело по траектории', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { prof: { ccw: true, elems: [] }, traj: { ccw: true, elems: [] }, thick: 50 },
  };
  const limits = {
    uid: 30, type: 'limits', name: 'Габариты', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { w: 100, h: 200, d: 300 }, draft: 'limits',
  };
  const block = {
    uid: 5, type: 'block', name: 'Корпус', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    children: [panel, fast, extrusion, traj, limits],
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [block] };
  return { root, block, panel, fast, extrusion, traj, limits };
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
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [11] });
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

test('классы Базиса: instanceof различает панель, крепёж, тела, рамку', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    function byUid(uid) {
      // Model.Objects — объекты ВЕРХНЕГО уровня (как в Базисе: TModel3D — список
      // объектов модели); вложенные лежат в структурных объектах ⇒ идём вниз.
      function scan(list, n) {
        for (var i = 0; i < n; i++) {
          var o = list[i];
          if (!o) continue;
          if (o.UID == uid) return o;
          if (o.List) { var r = scan(o, o.Count); if (r) return r; }
        }
        return null;
      }
      return scan(Model.Objects, Model.Objects.Count);
    }
    var panel = byUid(11), fast = byUid(77), extr = byUid(20), traj = byUid(21), lim = byUid(30);
    system.log('P|' + (panel instanceof TFurnPanel));
    system.log('P2|' + (fast instanceof TFurnPanel));
    system.log('F|' + (fast instanceof TFastener));
    system.log('E|' + (extr instanceof TExtrusionBody));
    system.log('T|' + (traj instanceof T2DTrajectoryBody));
    system.log('L|' + (lim instanceof TModelLimits));
    system.log('S|' + (panel instanceof T3DObjectList));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'P'), 'true');
  assert.equal(val(logs, 'P2'), 'false');
  assert.equal(val(logs, 'F'), 'true');
  assert.equal(val(logs, 'E'), 'true');
  assert.equal(val(logs, 'T'), 'true');
  assert.equal(val(logs, 'L'), 'true');
  assert.equal(val(logs, 'S'), 'false', 'панель — не структурный объект');
});

test('ReferenceObject — контейнер значения (новый ReferenceObject(v).Value)', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var r = new ReferenceObject("");
    r.Value = "Петля";
    system.log('V|' + r.Value);
    var e = new ReferenceObject();
    system.log('E|' + (e.Value === undefined || e.Value === ''));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'V'), 'Петля');
  assert.equal(val(logs, 'E'), 'true');
});

test('Undo.Changing / Undo.RecursiveChanging — вызов без исключения', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('A|' + (Undo.RecursiveChanging(Model) !== false));
    system.log('B|' + (Undo.Changing(Model) !== false));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'A'), 'true');
  assert.equal(val(logs, 'B'), 'true');
});

test('batchProcessing.ForEachObjectInList — обход объектов списка (рекурсивно)', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var names = [];
    batchProcessing.ForEachObjectInList(Model, function (obj) { names.push(obj.Name); }, true);
    system.log('N|' + names.join(','));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const names = String(val(logs, 'N')).split(',');
  assert.ok(names.includes('Боковина Л'), 'панель обойдена: ' + names.join(','));
  assert.ok(names.includes('Конфирмат 4x50'), 'крепёж обойден');
});

test('batchProcessing.ForEachObjectInList — фильтр типов и нерекурсивный обход', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var flat = [];
    batchProcessing.ForEachObjectInList(Model, function (obj) { flat.push(obj.Name); });
    system.log('F|' + flat.join(','));
    var typed = [];
    batchProcessing.ForEachObjectInList(
      currentFileData.model,
      function (obj) { typed.push(obj.Name); },
      true,
      [objectTypeChecker.ObjectTypeValue.panel]
    );
    system.log('T|' + typed.join(','));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  const flat = String(val(logs, 'F')).split(',');
  assert.ok(flat.includes('Корпус'), 'без рекурсии — прямые дети модели: ' + flat.join(','));
  assert.ok(!flat.includes('Боковина Л'), 'без рекурсии вложенные не обходятся');
  assert.equal(val(logs, 'T'), 'Боковина Л', 'фильтр типов оставляет только панели');
});

test('system.readTextFile — читает файл из ФС; askReadTextFile — не падает', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('T|' + system.readTextFile('data.json'));
    system.log('A|' + (typeof system.askReadTextFile()));
    system.log('W|' + (system.askWriteTextFile('js', 'x') === true));
  `, fx, { files: { 'E:/scripts/data.json': '{"a":1}' } });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'T'), '{"a":1}');
  assert.equal(val(logs, 'A'), 'string');
  assert.equal(val(logs, 'W'), 'false', 'askWriteTextFile без выбора файла — честный false');
});

test('UnSelectAll() — снимает выделение', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('B|' + Model.Selections.Count);
    UnSelectAll();
    system.log('A|' + Model.Selections.Count);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'B'), '1');
  assert.equal(val(logs, 'A'), '0');
});

test('prompt — строка (без диалога — пусто), NewVector и AxisX/Y/Z — векторы', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('P|' + (typeof prompt('Введите материал')));
    var v = NewVector(1, 2, 3);
    system.log('V|' + v.x + ',' + v.y + ',' + v.z);
    system.log('X|' + AxisX.x + ',' + AxisX.y + ',' + AxisX.z);
    system.log('Y|' + AxisY.x + ',' + AxisY.y + ',' + AxisY.z);
    system.log('Z|' + AxisZ.x + ',' + AxisZ.y + ',' + AxisZ.z);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'P'), 'string');
  assert.equal(val(logs, 'V'), '1,2,3');
  assert.equal(val(logs, 'X'), '1,0,0');
  assert.equal(val(logs, 'Y'), '0,1,0');
  assert.equal(val(logs, 'Z'), '0,0,1');
});

test('GetObject — интерактивный запрос: отдаёт выделенный объект', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    var o = GetObject('Укажите объект');
    system.log('N|' + (o ? o.Name : 'нет'));
    system.log('U|' + (o ? o.UID : 'нет'));
    var p = interaction.getRequest.GetObject('Укажите панель', objectTypeChecker.ObjectTypeValue.panel);
    system.log('P|' + (p ? p.Name : 'нет'));
    var f = interaction.getRequest.GetObject('Укажите крепёж', objectTypeChecker.ObjectTypeValue.fastener);
    system.log('F|' + (f ? f.Name : 'нет'));
    UnSelectAll();
    system.log('A|' + (GetObject('Укажите объект') === null));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'N'), 'Боковина Л');
  assert.equal(val(logs, 'U'), '11');
  assert.equal(val(logs, 'P'), 'Боковина Л');
  assert.equal(val(logs, 'F'), 'нет', 'выделена панель, а не крепёж ⇒ null');
  assert.equal(val(logs, 'A'), 'true', 'без выделения запрос отдаёт null');
});
