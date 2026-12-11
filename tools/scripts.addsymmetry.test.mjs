// tools/scripts.addsymmetry.test.mjs — глобал `AddSymmetry(obj, point, axis)`:
// зеркальная копия объекта относительно плоскости (точка + нормаль).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`):
//   * «Шкаф кухонный нижний.js.js»:125 —
//     `PravBok = AddSymmetry(LevBok, NewVector(Dl.Value / 2, 0, 0), AxisX)`
//     (левая стенка → правая, плоскость x = Dl/2);
//   * «Aventos HF.js»:540,562,698 — полки/рамки, у части ось `Axis_X` (−X).
//
// В модели узла только pos+quat (без scale=−1): отражение панели выражается
// собственным вращением R' = M·R·S и зеркалом её контура в своей ЛСК —
// кватернион остаётся единичным. Прочие типы — честный отказ с фазой.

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

function makeRuntime(files) {
  const root = {
    type: 'model', name: 'Model', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [],
  };
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({ root, file: '', article: null, selected: [] }),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts');
  return { rt, root };
}

const panels = (rt) => rt.writing.sceneTree().children.filter((n) => n.type === 'panel');

/** Числа из строки журнала вида «gab=200,300» (допуск на шум f64 кватернионов). */
function logNums(rt, prefix) {
  const line = rt.lines().map((l) => l.text).find((t) => t.startsWith(prefix));
  assert.ok(line, `нет строки ${prefix}: ${rt.lines().map((l) => l.text).join(' | ')}`);
  return line.slice(prefix.length).split(',').map(Number);
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('AddSymmetry: панель зеркалится через плоскость x=150 (как стенка корпуса)', () => {
  const { rt } = makeRuntime({
    's.js': [
      "var Lev = AddFrontPanel(0, 0, 100, 50, 16);",
      "Lev.Name = 'Лев';",
      "var Mir = AddSymmetry(Lev, NewVector(150, 0, 0), AxisX);",
      "Mir.Name = 'Прав';",
      "system.log('gab=' + Mir.GabMin.x + ',' + Mir.GabMax.x);",
    ].join('\n'),
  });
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const [gx0, gx1] = logNums(rt, 'gab=');
  assert.ok(near(gx0, 200) && near(gx1, 300), `gab=${gx0},${gx1}`);

  const all = panels(rt);
  assert.equal(all.length, 2, 'зеркальная панель — в сцене рядом с исходной');
  const mir = all.find((n) => n.name === 'Прав');
  assert.ok(mir);
  // Инвариант: quat единичный (scale=−1 в модели нет и не нужен)
  const q = mir.quat;
  assert.ok(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < 1e-9, JSON.stringify(q));
  // Контур зеркала в своей ЛСК: x → −x (исходная 0..100 ⇒ −100..0), порядок обращён
  const xs = mir.panel.contour.elems.flatMap((e) => [e.p1.x, e.p2.x]);
  assert.ok(Math.abs(Math.min(...xs) + 100) < 1e-9 && Math.abs(Math.max(...xs)) < 1e-9, xs.join(','));
  const first = mir.panel.contour.elems[0];
  assert.equal(mir.panel.contour.elems.length, 4);
  // первый элемент — бывший последний rectElems ((0,h)→(0,0)), зеркален и развёрнут: (0,0)→(0,h)
  assert.ok(Math.abs(first.p1.x) < 1e-9 && Math.abs(first.p2.x) < 1e-9 && Math.abs(first.p2.y - 50) < 1e-9,
    JSON.stringify(first));
});

test('AddSymmetry: Axis_X даёт ту же плоскость, что AxisX', () => {
  const { rt } = makeRuntime({
    's.js': [
      "var Lev = AddFrontPanel(0, 0, 100, 50, 16);",
      "var A = AddSymmetry(Lev, NewVector(150, 0, 0), AxisX);",
      "var B = AddSymmetry(Lev, NewVector(150, 0, 0), Axis_X);",
      "system.log('same=' + (A.GabMin.x === B.GabMin.x && A.GabMax.x === B.GabMax.x));",
    ].join('\n'),
  });
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().map((l) => l.text).includes('same=true'), rt.lines().map((l) => l.text).join(' | '));
});

test('AddSymmetry: вертикальная панель (AddVertPanel) зеркалится в мир', () => {
  // Как «Шкаф кухонный нижний»: стенка стоит в плоскости ZY (нормаль +X),
  // зеркало — плоскость x = Dl/2; ширина корпуса Dl = 600.
  const { rt } = makeRuntime({
    's.js': [
      "var LevBok = AddVertPanel(0, 0, 600, 700, 18);",
      "var PravBok = AddSymmetry(LevBok, NewVector(300, 0, 0), AxisX);",
      "system.log('x=' + PravBok.GabMin.x + ',' + PravBok.GabMax.x);",
      "system.log('y=' + PravBok.GabMin.y + ',' + PravBok.GabMax.y);",
    ].join('\n'),
  });
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  // Исходная стенка: x≈18 (толщина 16 по +X от pos.x=18 ⇒ 18..34);
  // зеркало через x=300: 566..582.
  const [x0, x1] = logNums(rt, 'x=');
  assert.ok(near(x0, 566) && near(x1, 582), `x=${x0},${x1}`);
  const [y0, y1] = logNums(rt, 'y=');
  assert.ok(near(y0, 0) && near(y1, 700), `y=${y0},${y1}`);
});

test('AddSymmetry: не-панель — честный отказ с фазой, не тихий ноль', () => {
  const { rt } = makeRuntime({
    's.js': [
      "var f = objects3d.NewFastener('Винт');",
      "AddSymmetry(f, NewVector(0, 0, 0), AxisX);",
    ].join('\n'),
  });
  const res = rt.run('s.js');
  assert.equal(res.ok, false);
  assert.match(res.error.message, /AddSymmetry.*фаза Ф6/);
});
