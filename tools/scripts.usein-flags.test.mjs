// tools/scripts.usein-flags.test.mjs — флаги использования UseInEstimate/
// UseInCutting/UseInDocs/UseInCNC читаются из битовой маски `BazisFlags`
// нативной записи Obj (src/b3d/native-doc.js → node.bazisFlags), а не из
// прокси «потомок CSG».
//
// Правило (REA, весь корпус 59 .b3d, 488 узлов TP / 0 FP / 0 FN):
//   бит 1 (значение 2)  ⇔ estimate=0
//   бит 2 (значение 4)  ⇔ cutting=0
//   бит 3 (значение 8)  ⇔ cnc=0
//   бит 4 (значение 16) ⇔ docs=0
// Узел БЕЗ bazisFlags (поля нет в записи — напр. операнды CSG в LERCOM1059)
// ⇒ флаги true (дефолт Базиса). Явный node.useInX === false сохраняется.
//
// Прокси inCsgAncestor удалён из src/scripts/api/model.js: он давал 0 там,
// где в эталоне флаги 1 (LERCOM1059: узлы CSG/операндов без BazisFlags).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { readNativeB3d, writeNativeB3d } from '../src/b3d/native-doc.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function makePanel(uid, name, over = {}) {
  return {
    uid, type: 'panel', name,
    pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat: 'ЛДСП 16', matArt: '123',
      holes: [], cuts: [], butts: [], plastics: [],
      contour: { ccw: true, elems: [] },
    },
    children: [],
    ...over,
  };
}

function makeFixture() {
  const root = {
    uid: 1, type: 'model', name: 'Модель',
    pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    children: [
      makePanel(11, 'биты 2|4', { bazisFlags: 6 }),          // estimate=0, cutting=0
      makePanel(12, 'биты все', { bazisFlags: 30 }),         // все четыре = 0
      makePanel(13, 'без флагов'),                            // все = 1 (дефолт)
      makePanel(14, 'бит 8 + явный docs', { bazisFlags: 8, useInDocs: false }), // cnc=0, docs=0
    ],
  };
  return { root };
}

function makeRuntime(fx) {
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, v) => { ctx[name] = v; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { },
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts' });
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [] });
  return rt;
}

function run(code, fx = makeFixture()) {
  const rt = makeRuntime(fx);
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  return { rt, res, logs };
}

const jval = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : JSON.parse(row.slice(key.length + 1));
};

test('UseIn* — битовая маска BazisFlags (2=estimate, 4=cutting, 8=cnc, 16=docs)', () => {
  const { res, logs } = run(`
    var out = [];
    Model.forEachPanel(function (p) {
      out.push([p.Name, p.UseInEstimate, p.UseInCutting, p.UseInDocs, p.UseInCNC]);
    });
    system.log('F|' + JSON.stringify(out));
  `);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.deepEqual(jval(logs, 'F'), [
    ['биты 2|4', false, false, true, true],
    ['биты все', false, false, false, false],
    ['без флагов', true, true, true, true],
    ['бит 8 + явный docs', true, true, false, false],
  ]);
});

test('writer пишет BazisFlags из node.bazisFlags (round-trip не теряет флаги)', () => {
  const fx = makeFixture();
  const { bytes } = writeNativeB3d({ root: fx.root }, { name: 'model' });
  const { document } = readNativeB3d(bytes);
  const flags = [];
  const walk = (nd) => {
    if (nd.key === 'Obj') {
      const t = (nd.kids || []).find((k) => k.key === 'Type');
      const bf = (nd.kids || []).find((k) => k.key === 'BazisFlags');
      if (t && Number(t.v) === 4002) flags.push(bf ? Number(bf.v) : null);
    }
    for (const k of nd.kids || []) if (k.kids) walk(k);
  };
  walk(document);
  // панели с прочитанным полем пишут его обратно; без поля — поле не появляется
  assert.deepEqual(flags.sort((a, b) => (a === null ? 1 : b === null ? -1 : a - b)), [6, 8, 30, null]);
});
