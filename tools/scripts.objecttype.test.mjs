// tools/scripts.objecttype.test.mjs — `objectTypeChecker` и `StartEditing`.
//
// Замер-основание (боевые скрипты + bazis-api.d.ts):
//
// * `objectTypeChecker` — СВОБОДНЫЙ глобал Базиса, namespace из bazis-api.d.ts:
//   11644-11694 (16 функций + константы `ObjectTypeValue`). В корпусе
//   `Bazis8\Скрипты`: `ObjectIsPanel` — 62 обращения, `ObjectTypeValue` — 17,
//   `ObjectIsFastener` — 10, `ObjectIsExtrusionBody` — 8, `ObjectIsTrajectoryBody` — 7.
// * `Lite_Check_7.3.6_by_kaban21.js:1135` — `objectTypeChecker.ObjectIsPanel(obj)`;
//   :17353 — `StartEditing(Model)` (глобал, не метод namespace'а).
//
// Идентификация типа — по узлу вьювера: у панели есть `panel`, у крепежа `fast`,
// тело-экструзия — `type: 'extrusion'`, тело по траектории — `type: 'trajbody'`,
// габаритная рамка — `type: 'limits'`, объект-размер — `type: 'size3d'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

/** Дерево из узлов всех типов, которые различает objectTypeChecker. */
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
  const size = {
    uid: 31, type: 'size3d', name: 'Размер', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { size: 10, len: 20, val: 0 }, draft: 'size3d',
  };
  const block = {
    uid: 5, type: 'block', name: 'Корпус', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    children: [panel, fast, extrusion, traj, limits, size],
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [block] };
  return { root, block, panel, fast, extrusion, traj, limits, size };
}

/** Прогнать кусок скрипта в realm и собрать строки журнала. */
function run(code, fx) {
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
  rt.setModel({ root: fx.root, file: 'E:/model.b3d' });
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  return { rt, res, logs };
}

const val = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : row.slice(key.length + 1);
};

test('objectTypeChecker — глобал; ObjectIsPanel различает панель и крепёж', () => {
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
    var panel = byUid(11).AsPanel;
    var fast = byUid(77);
    system.log('T|' + typeof objectTypeChecker);
    system.log('P|' + objectTypeChecker.ObjectIsPanel(panel));
    system.log('F|' + objectTypeChecker.ObjectIsPanel(fast));
    system.log('K|' + objectTypeChecker.ObjectIsFastener(fast));
    system.log('K2|' + objectTypeChecker.ObjectIsFastener(panel));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'T'), 'object');
  assert.equal(val(logs, 'P'), 'true');
  assert.equal(val(logs, 'F'), 'false');
  assert.equal(val(logs, 'K'), 'true');
  assert.equal(val(logs, 'K2'), 'false');
});

test('objectTypeChecker — тела, рамка и размер по типу узла', () => {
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
    system.log('E|' + objectTypeChecker.ObjectIsExtrusionBody(byUid(20)));
    system.log('T|' + objectTypeChecker.ObjectIsTrajectoryBody(byUid(21)));
    system.log('L|' + objectTypeChecker.ObjectIsLimits(byUid(30)));
    system.log('S|' + objectTypeChecker.ObjectIsSize3D(byUid(31)));
    system.log('B|' + objectTypeChecker.ObjectIsBlock(byUid(11)));
    system.log('ST|' + objectTypeChecker.ObjectIsStructObject(byUid(5)));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'E'), 'true');
  assert.equal(val(logs, 'T'), 'true');
  assert.equal(val(logs, 'L'), 'true');
  assert.equal(val(logs, 'S'), 'true');
  assert.equal(val(logs, 'B'), 'false', 'панель — не блок');
  assert.equal(val(logs, 'ST'), 'true', 'блок — структурный объект');
});

test('objectTypeChecker.ObjectTypeValue — строковые константы; ObjectIsAnyTypeOf по ним', () => {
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
    var panel = byUid(11);
    var fast = byUid(77);
    system.log('P|' + objectTypeChecker.ObjectTypeValue.panel);
    system.log('F|' + objectTypeChecker.ObjectTypeValue.fastener);
    system.log('A|' + objectTypeChecker.ObjectIsAnyTypeOf(panel, [objectTypeChecker.ObjectTypeValue.panel]));
    system.log('B|' + objectTypeChecker.ObjectIsAnyTypeOf(panel, [objectTypeChecker.ObjectTypeValue.fastener, objectTypeChecker.ObjectTypeValue.panel]));
    system.log('C|' + objectTypeChecker.ObjectIsAnyTypeOf(fast, [objectTypeChecker.ObjectTypeValue.panel]));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'P'), 'panel');
  assert.equal(val(logs, 'F'), 'fastener');
  assert.equal(val(logs, 'A'), 'true');
  assert.equal(val(logs, 'B'), 'true');
  assert.equal(val(logs, 'C'), 'false');
});

test('StartEditing — глобал Базиса: вызов проходит, модель после него живая', () => {
  const fx = makeFixture();
  const { res, logs } = run(`
    system.log('R|' + (StartEditing(Model) !== false));
    system.log('N|' + Model.Objects.Count);
    var total = 0;
    (function count(list, n) {
      for (var i = 0; i < n; i++) { var o = list[i]; if (!o) continue; total++; if (o.List) count(o, o.Count); }
    })(Model.Objects, Model.Objects.Count);
    system.log('T|' + total);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'R'), 'true', 'StartEditing(Model) — вызов без исключения');
  assert.equal(val(logs, 'N'), '1', 'Model.Objects — верхний уровень (как в Базисе): один блок');
  assert.equal(val(logs, 'T'), '7', 'всего объектов модели: блок + 6 объектов внутри');
});
