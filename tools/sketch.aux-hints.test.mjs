/**
 * Unit-тесты закрытия hint/param gap для aux-инструментов и boolean (P2):
 *  • ui/geomtools.js — xline, auxParallel/auxNormal, bisector: подсказки шагов
 *    идут через cmd.set (TOOL_INFO tools.js), а не toast; auxParallel имеет
 *    editable-поле L (расстояние) с Enter-коммитом (две прямые ±L);
 *  • ui/optools.js — union/subtract/intersect: подсказка второго контура cmd.set;
 *  • ui/entitypreview.js + ui/pointer.js — ghost auxParallel с расстоянием L
 *    из поля панели, согласованный с commit (construct.parallelGeom — общий
 *    источник для ghost и parallelLines).
 *
 * Сохранение: click/commit behavior и NaN guard (bad/empty L → параллель через
 * точку, как без поля); ошибки и подтверждения остаются в toast.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  addXLine, parallelLines, normalLine, bisectors, lineOf, parallelGeom,
} from '../src/sketch/construct.js';
import { toolStep } from '../src/sketch/tools.js';
import { entityToolGhost } from '../src/sketch/ui/entitypreview.js';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import { createGeomToolsHandler } from '../src/sketch/ui/geomtools.js';
import { createOpToolsHandler } from '../src/sketch/ui/optools.js';
import { circumcircle3 } from '../src/geom/arc3.js';

/* ===================== помощники ===================== */

/** Скетч с двумя перпендикулярными прямыми: l1 по оси X (0,0)-(100,0), l2 по оси Y. */
function skWithCross() {
  const sk = M.createSketch();
  const p = (x, y) => M.addPoint(sk, x, y);
  const l1 = M.addLine(sk, p(0, 0), p(100, 0), { loop: 0 });
  const l2 = M.addLine(sk, p(0, 0), p(0, 100), { loop: 0 });
  return { sk, l1: M.entityOf(sk, l1), l2: M.entityOf(sk, l2) };
}

const xlinesOf = sk => (sk.entities || []).filter(e => e.type === 'xline');

/** Точка на bесконечной прямой xline entity. */
function xlinePoint(sk, e) {
  return M.pointOf(sk, e.p1);
}

/** Fake cmd (панель параметров): записи вызовов + поля с живыми значениями. */
function fakeCmd(tool) {
  const fields = new Map();
  const calls = { set: [], param: [], paramNull: 0 };
  return {
    calls,
    tool,
    set(step, prompt) { calls.set.push([step, prompt]); },
    param(p) {
      if (!p) { calls.paramNull++; fields.clear(); return; }
      calls.param.push(p);
      fields.set(p.key || p.label, { ...p, _value: p.value != null ? String(p.value) : '' });
    },
    paramValueOf(key) {
      const f = key ? fields.get(key) : fields.values().next().value;
      return f ? f._value : null;
    },
    /** Тест-хелперы: «напечатать» в поле / нажать Enter. */
    type(key, v) { const f = fields.get(key); if (f) f._value = v; },
    enter(key, v) { const f = fields.get(key); if (f) { f._value = v; if (f.onEnter) f.onEnter(v); } },
    hasField(key) { return fields.has(key); },
  };
}

/** Harness createGeomToolsHandler: реальные construct-функции + живой скетч. */
function makeGeomHarness(tool, pickResults = []) {
  const { sk, l1, l2 } = skWithCross();
  const state = { tool, tmp: [], pick: null, sel: new Set(), moveState: null, cutState: null };
  const cmd = fakeCmd(tool);
  const toasts = [], fails = [];
  let pickIdx = 0;
  const deps = {
    state, cmd,
    getSk: () => sk,
    pickEntity: () => pickResults[pickIdx++] || null,
    fail: m => fails.push(m),
    draw: () => {},
    toast: (m, k) => toasts.push([m, k]),
    refreshPanel: () => {},
    solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  };
  const handler = createGeomToolsHandler(deps);
  return { sk, l1, l2, state, cmd, handler, toasts, fails };
}

const ev = () => ({});
const isPoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/* ===================== TOOL_INFO: тексты подсказок ===================== */

test('TOOL_INFO: шаги aux/boolean инструментов содержат подсказки каждого шага', () => {
  assert.equal(toolStep('xline', 0), 'Укажите первую точку прямой');
  assert.equal(toolStep('xline', 1), 'Укажите вторую точку');
  assert.equal(toolStep('auxParallel', 0), 'Укажите элемент');
  assert.match(toolStep('auxParallel', 1), /задайте L/, 'auxParallel шаг 2 упоминает параметр L');
  assert.equal(toolStep('auxNormal', 1), 'Укажите точку, через которую провести перпендикуляр');
  assert.equal(toolStep('bisector', 1), 'Укажите второй элемент');
  assert.equal(toolStep('union', 1), 'Укажите второй контур');
  assert.equal(toolStep('subtract', 1), 'Укажите контур, который вычитается');
  assert.equal(toolStep('intersect', 1), 'Укажите второй контур');
});

/* ===================== construct.parallelGeom / parallelLines ===================== */

test('parallelGeom: без dist — параллель через точку; с dist на объекте — две прямые ±L', () => {
  const { sk, l1 } = skWithCross();
  const l = lineOf(sk, l1);   // d=(1,0), n=(0,1)
  const plain = parallelGeom(l, { x: 50, y: 30 });
  assert.equal(plain.length, 1);
  assert.deepEqual(plain[0].p, { x: 50, y: 30 });
  // точка НА объекте (y=0) + L=10 → две прямые y=+10 и y=-10
  const onObj = parallelGeom(l, { x: 50, y: 0 }, 10);
  assert.equal(onObj.length, 2);
  const ys = onObj.map(g => g.p.y).sort((a, b) => a - b);
  assert.ok(Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1] - 10) < 1e-9, '±L по обе стороны');
  for (const g of onObj) assert.ok(Math.abs(g.d.x - 1) < 1e-9 && Math.abs(g.d.y) < 1e-9, 'направление исходной прямой');
  // точка вне объекта + L=10 → одна прямая со сдвигом n·L (y=30+10=40)
  const offObj = parallelGeom(l, { x: 50, y: 30 }, 10);
  assert.equal(offObj.length, 1);
  assert.ok(Math.abs(offObj[0].p.y - 40) < 1e-9, 'сдвиг по нормали на L');
  // NaN/нулевое dist — как без dist (guard)
  assert.equal(parallelGeom(l, { x: 50, y: 30 }, NaN).length, 1);
  assert.deepEqual(parallelGeom(l, { x: 50, y: 30 }, 0)[0].p, { x: 50, y: 30 });
  assert.deepEqual(parallelGeom(null, { x: 0, y: 0 }), []);
});

test('parallelLines (commit) ↔ parallelGeom согласованы: те же прямые', () => {
  const { sk, l1 } = skWithCross();
  const l = lineOf(sk, l1);
  for (const [through, dist] of [[{ x: 50, y: 30 }, null], [{ x: 50, y: 0 }, 10], [{ x: 50, y: 30 }, 10]]) {
    const before = xlinesOf(sk).length;
    const ids = parallelLines(sk, l1, through, dist);
    const geoms = parallelGeom(l, through, dist);
    assert.equal(ids.length, geoms.length, `count через=${JSON.stringify(through)} dist=${dist}`);
    const added = xlinesOf(sk).slice(before);
    for (let i = 0; i < ids.length; i++) {
      const e = M.entityOf(sk, ids[i]);
      const pt = xlinePoint(sk, e);
      assert.ok(Math.abs(pt.x - geoms[i].p.x) < 1e-9 && Math.abs(pt.y - geoms[i].p.y) < 1e-9,
        'точка commit = parallelGeom');
      assert.ok(Math.abs(e.x * geoms[i].d.y - e.y * geoms[i].d.x) < 1e-9, 'направление commit = parallelGeom');
    }
    assert.equal(added.length, ids.length);
  }
});

/* ===================== ui/geomtools.js: xline ===================== */

test('geomtools xline: подсказка шага 2 — cmd.set(1), не toast; коммит — cmd.set(0)', () => {
  const h = makeGeomHarness('xline');
  assert.equal(h.handler(ev(), { x: 0, y: 0 }, { x: 10, y: 10 }), true);
  assert.deepEqual(h.state.tmp, [{ x: 10, y: 10 }]);
  assert.ok(h.cmd.calls.set.some(c => c[0] === 1), 'cmd.set(1) — подсказка второго шага');
  assert.equal(h.toasts.length, 0, 'шаговая подсказка НЕ через toast');
  // вторая точка — коммит
  h.handler(ev(), { x: 0, y: 0 }, { x: 60, y: 10 });
  assert.equal(xlinesOf(h.sk).length, 1, 'xline построена');
  assert.ok(h.cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0) — сброс подсказки');
  assert.ok(h.toasts.some(([m]) => m === 'Прямая построена (вспомогательная)'), 'подтверждение в toast');
  assert.deepEqual(h.state.tmp, [], 'tmp сброшен');
});

test('geomtools xline: две одинаковые точки — ошибка в toast + cmd.set(0), NaN guard сохранён', () => {
  const h = makeGeomHarness('xline');
  h.handler(ev(), { x: 0, y: 0 }, { x: 10, y: 10 });
  h.handler(ev(), { x: 0, y: 0 }, { x: 10, y: 10 });   // та же точка
  assert.equal(xlinesOf(h.sk).length, 0, 'прямая не построена');
  assert.ok(h.toasts.some(([m]) => m === 'Нужны две разные точки'));
  assert.ok(h.cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0): tmp пуст — следующий клик первый');
});

/* ===================== ui/geomtools.js: auxParallel / auxNormal ===================== */

test('geomtools auxParallel: выбор элемента — cmd.param(L) + cmd.set(1), без toast', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxParallel', tmp: [], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxParallel');
  const toasts = [];
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.deepEqual(state.tmp, [l1], 'entity в tmp');
  assert.ok(cmd.calls.param.some(p => p.key === 'L'), 'поле L создано');
  assert.ok(cmd.calls.set.some(c => c[0] === 1), 'cmd.set(1) — подсказка точки');
  assert.equal(toasts.length, 0, 'подсказка шага НЕ через toast');
});

test('geomtools auxParallel: клик с L в поле — commit с dist (сдвиг по нормали)', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxParallel', tmp: [l1], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxParallel');
  cmd.param({ key: 'L', label: 'L', unit: 'мм', value: '', onEnter: () => {} });
  cmd.type('L', '10');
  const toasts = [];
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => null, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 50, y: 30 });   // click вне объекта, L=10 → y=40
  const xs = xlinesOf(sk);
  assert.equal(xs.length, 1);
  const pt = xlinePoint(sk, xs[0]);
  assert.ok(Math.abs(pt.x - 50) < 1e-9 && Math.abs(pt.y - 40) < 1e-9, 'прямая y=40 (30 + L·n)');
  assert.equal(cmd.calls.paramNull, 1, 'поле L снято после коммита');
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0)');
  assert.deepEqual(state.tmp, []);
});

test('geomtools auxParallel: клик НА объекте с L — две прямые ±L', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxParallel', tmp: [l1], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxParallel');
  cmd.param({ key: 'L', label: 'L', unit: 'мм', value: '', onEnter: () => {} });
  cmd.type('L', '10');
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => null, fail: () => {}, draw: () => {}, toast: () => {},
    refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 50, y: 0 });   // click на самой l1
  const xs = xlinesOf(sk);
  assert.equal(xs.length, 2, 'две прямые по обе стороны');
  const ys = xs.map(e => xlinePoint(sk, e).y).sort((a, b) => a - b);
  assert.ok(Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1] - 10) < 1e-9, 'y=±10');
});

test('geomtools auxParallel: NaN guard — bad/empty L в поле даёт параллель через точку', () => {
  for (const bad of ['abc', '', '0']) {
    const { sk, l1 } = skWithCross();
    const state = { tool: 'auxParallel', tmp: [l1], pick: null, sel: new Set() };
    const cmd = fakeCmd('auxParallel');
    cmd.param({ key: 'L', label: 'L', unit: 'мм', value: '', onEnter: () => {} });
    cmd.type('L', bad);
    const handler = createGeomToolsHandler({
      state, cmd, getSk: () => sk,
      pickEntity: () => null, fail: () => {}, draw: () => {}, toast: () => {},
      refreshPanel: () => {}, solveNow: () => {},
      newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
      previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
      parseWH: () => null, commitCutout: () => {},
      addXLine, parallelLines, normalLine, bisectors,
    });
    handler(ev(), { x: 0, y: 0 }, { x: 50, y: 30 });
    const xs = xlinesOf(sk);
    assert.equal(xs.length, 1, `L="${bad}": одна прямая`);
    const pt = xlinePoint(sk, xs[0]);
    assert.ok(Math.abs(pt.x - 50) < 1e-9 && Math.abs(pt.y - 30) < 1e-9,
      `L="${bad}": параллель ЧЕРЕЗ точку (50,30), не со сдвигом`);
  }
});

test('geomtools auxParallel: Enter в поле L — коммит двух прямых ±L по элементу', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxParallel', tmp: [l1], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxParallel');
  const toasts = [], fails = [];
  // наEnter как в geomtools.js: создаём через первый клик (выбор элемента)
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: m => fails.push(m), draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  state.tmp = [];   // имитируем начало: выбор элемента первым кликом
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.ok(cmd.hasField('L'), 'поле L есть после выбора элемента');
  cmd.enter('L', '10');   // пользователь напечатал 10 и нажал Enter
  const xs = xlinesOf(sk);
  assert.equal(xs.length, 2, 'две прямые ±L построены Enter-коммитом');
  const ys = xs.map(e => xlinePoint(sk, e).y).sort((a, b) => a - b);
  assert.ok(Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1] - 10) < 1e-9, 'y=±10 от l1 (y=0)');
  assert.deepEqual(state.tmp, [], 'tmp сброшен');
  assert.equal(cmd.calls.paramNull, 1, 'поле L снято');
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0)');
  assert.ok(toasts.some(([m]) => /Параллельные построены/.test(m)), 'подтверждение в toast');
});

test('geomtools auxParallel: Enter с bad L — fail, ничего не построено, состояние сохранено', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxParallel', tmp: [], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxParallel');
  const fails = [];
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: m => fails.push(m), draw: () => {}, toast: () => {},
    refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // выбор элемента
  cmd.enter('L', 'abc');
  assert.equal(xlinesOf(sk).length, 0, 'никаких прямых');
  assert.equal(fails.length, 1, 'fail показан');
  assert.deepEqual(state.tmp, [l1], 'выбор элемента сохранён — можно ввести L заново');
});

test('geomtools auxNormal: подсказки cmd.set, поле L НЕ создаётся, коммит нормали', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'auxNormal', tmp: [], pick: null, sel: new Set() };
  const cmd = fakeCmd('auxNormal');
  const toasts = [];
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // выбор элемента
  assert.ok(cmd.calls.set.some(c => c[0] === 1), 'cmd.set(1)');
  assert.equal(cmd.calls.param.length, 0, 'поля параметров для auxNormal нет');
  assert.equal(toasts.length, 0, 'подсказка шага не через toast');
  handler(ev(), { x: 0, y: 0 }, { x: 50, y: 30 });   // клик — нормаль через точку
  const xs = xlinesOf(sk);
  assert.equal(xs.length, 1);
  const e = xs[0];
  assert.ok(Math.abs(e.x) < 1e-9 && Math.abs(Math.abs(e.y) - 1) < 1e-9, 'направление перпендикулярно l1 (вертикаль)');
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0) после коммита');
});

/* ===================== ui/geomtools.js: bisector ===================== */

test('geomtools bisector: подсказка второго элемента — cmd.set(1), коммит — cmd.set(0)', () => {
  const { sk, l1, l2 } = skWithCross();
  const state = { tool: 'bisector', tmp: [], pick: null, sel: new Set() };
  const cmd = fakeCmd('bisector');
  const toasts = [];
  const picks = [l1, l2];
  let i = 0;
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => picks[i++], fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // первый элемент
  assert.ok(cmd.calls.set.some(c => c[0] === 1), 'cmd.set(1) — выберите второй элемент');
  assert.equal(toasts.length, 0, 'подсказка шага не через toast');
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // второй элемент
  assert.equal(xlinesOf(sk).length, 2, 'две биссектрисы');
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0)');
  assert.ok(toasts.some(([m]) => m === 'Биссектрисы построены'));
});

test('geomtools bisector: тот же элемент дважды — ошибка toast + cmd.set(0)', () => {
  const { sk, l1 } = skWithCross();
  const state = { tool: 'bisector', tmp: [], pick: null, sel: new Set() };
  const cmd = fakeCmd('bisector');
  const toasts = [];
  const handler = createGeomToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, solveNow: () => {},
    newMoveState: () => ({}), captureMovePoints: () => [], setupMoveParam: () => {},
    previewMove: () => {}, previewRotate: () => {}, commitMove: () => {},
    parseWH: () => null, commitCutout: () => {},
    addXLine, parallelLines, normalLine, bisectors,
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.equal(xlinesOf(sk).length, 0);
  assert.ok(toasts.some(([m]) => m === 'Нужны два разных элемента'));
  assert.ok(cmd.calls.set.some(c => c[0] === 0));
});

/* ===================== ui/optools.js: boolean ===================== */

test('optools union: второй контур — cmd.set(1), не toast; коммит — cmd.set(0)', () => {
  const { sk, l1, l2 } = skWithCross();
  const loops = [{ entities: [{ id: l1.id }] }, { entities: [{ id: l2.id }] }];
  const state = { tool: 'union', pick: null, tmp: [], sel: new Set() };
  const cmd = fakeCmd('union');
  const toasts = [], boolCalls = [];
  const picks = [l1, l2];
  let i = 0;
  const handler = createOpToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => picks[i++], fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, clearNonDriving: () => {}, solveNow: () => {},
    livePanel: () => ({ contour: { elems: [] }, butts: [] }), commitButts: () => {},
    pickEdgeAt: () => -1, facesOfPanel: () => [], buttAt: () => null,
    removeButt: () => {}, assignButt: () => null,
    loopsOf: () => loops,
    applyBoolean: (s, a, b, op) => { boolCalls.push([a, b, op]); return { res: { ok: true }, rb: { rebound: 0 } }; },
    setupOffsetParams: () => {}, updateOffsetPreview: () => {}, commitOffset: () => {},
    withDimRebind: fn => fn(),
    filletCandidates: () => [], filletCornerPoint: () => null,
    setupFilletParams: () => {}, commitFillet: () => {}, filletOpts: () => ({}),
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // первый контур
  assert.equal(state.pick, 0, 'первый контур запомнен');
  assert.ok(cmd.calls.set.some(c => c[0] === 1), 'cmd.set(1) — подсказка второго контура');
  assert.ok(!toasts.some(([m]) => m === 'Выберите второй контур'), 'подсказка НЕ через toast');
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // второй контур
  assert.deepEqual(boolCalls, [[0, 1, 'union']], 'applyBoolean(0, 1, union)');
  assert.equal(state.pick, null, 'pick сброшен');
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0) — следующий клик снова первый контур');
});

test('optools subtract/intersect: подсказка второго шага через cmd.set(1) (TOOL_INFO-тексты разные)', () => {
  for (const [tool, op] of [['subtract', 'difference'], ['intersect', 'intersection']]) {
    const { sk, l1, l2 } = skWithCross();
    const loops = [{ entities: [{ id: l1.id }] }, { entities: [{ id: l2.id }] }];
    const state = { tool, pick: null, tmp: [], sel: new Set() };
    const cmd = fakeCmd(tool);
    const picks = [l1, l2];
    let i = 0;
    const boolCalls = [];
    const handler = createOpToolsHandler({
      state, cmd, getSk: () => sk,
      pickEntity: () => picks[i++], fail: () => {}, draw: () => {}, toast: () => {},
      refreshPanel: () => {}, clearNonDriving: () => {}, solveNow: () => {},
      livePanel: () => ({ contour: { elems: [] }, butts: [] }), commitButts: () => {},
      pickEdgeAt: () => -1, facesOfPanel: () => [], buttAt: () => null,
      removeButt: () => {}, assignButt: () => null,
      loopsOf: () => loops,
      applyBoolean: (s, a, b, o) => { boolCalls.push([a, b, o]); return { res: { ok: true }, rb: { rebound: 0 } }; },
      setupOffsetParams: () => {}, updateOffsetPreview: () => {}, commitOffset: () => {},
      withDimRebind: fn => fn(),
      filletCandidates: () => [], filletCornerPoint: () => null,
      setupFilletParams: () => {}, commitFillet: () => {}, filletOpts: () => ({}),
    });
    handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
    assert.ok(cmd.calls.set.some(c => c[0] === 1), `${tool}: cmd.set(1)`);
    handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
    assert.deepEqual(boolCalls, [[0, 1, op]], `${tool}: applyBoolean с op=${op}`);
  }
});

test('optools boolean: один и тот же контур дважды — ошибка + cmd.set(0); неудача applyBoolean — cmd.set(0)', () => {
  const { sk, l1 } = skWithCross();
  const loops = [{ entities: [{ id: l1.id }] }];
  const state = { tool: 'union', pick: null, tmp: [], sel: new Set() };
  const cmd = fakeCmd('union');
  const toasts = [];
  const handler = createOpToolsHandler({
    state, cmd, getSk: () => sk,
    pickEntity: () => l1, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts.push([m, k]), refreshPanel: () => {}, clearNonDriving: () => {}, solveNow: () => {},
    livePanel: () => ({ contour: { elems: [] }, butts: [] }), commitButts: () => {},
    pickEdgeAt: () => -1, facesOfPanel: () => [], buttAt: () => null,
    removeButt: () => {}, assignButt: () => null,
    loopsOf: () => loops,
    applyBoolean: () => ({ res: { ok: false, error: 'boom' }, rb: { rebound: 0 } }),
    setupOffsetParams: () => {}, updateOffsetPreview: () => {}, commitOffset: () => {},
    withDimRebind: fn => fn(),
    filletCandidates: () => [], filletCornerPoint: () => null,
    setupFilletParams: () => {}, commitFillet: () => {}, filletOpts: () => ({}),
  });
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // первый контур
  handler(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });   // тот же контур снова
  assert.ok(toasts.some(([m]) => m === 'Нужны два разных контура'));
  assert.ok(cmd.calls.set.some(c => c[0] === 0), 'cmd.set(0) после ошибки');
  // теперь два разных, но applyBoolean падает
  const state2 = { tool: 'union', pick: 0, tmp: [], sel: new Set() };
  const cmd2 = fakeCmd('union');
  const toasts2 = [];
  const l2 = M.entityOf(sk, M.addLine(sk, M.addPoint(sk, 0, 50), M.addPoint(sk, 100, 50), { loop: 1 }));
  loops.push({ entities: [{ id: l2.id }] });
  const handler2 = createOpToolsHandler({
    state: state2, cmd: cmd2, getSk: () => sk,
    pickEntity: () => l2, fail: () => {}, draw: () => {},
    toast: (m, k) => toasts2.push([m, k]), refreshPanel: () => {}, clearNonDriving: () => {}, solveNow: () => {},
    livePanel: () => ({ contour: { elems: [] }, butts: [] }), commitButts: () => {},
    pickEdgeAt: () => -1, facesOfPanel: () => [], buttAt: () => null,
    removeButt: () => {}, assignButt: () => null,
    loopsOf: () => loops,
    applyBoolean: () => ({ res: { ok: false, error: 'boom' }, rb: { rebound: 0 } }),
    setupOffsetParams: () => {}, updateOffsetPreview: () => {}, commitOffset: () => {},
    withDimRebind: fn => fn(),
    filletCandidates: () => [], filletCornerPoint: () => null,
    setupFilletParams: () => {}, commitFillet: () => {}, filletOpts: () => ({}),
  });
  handler2(ev(), { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.ok(toasts2.some(([m]) => /Операция не удалась: boom/.test(m)));
  assert.ok(cmd2.calls.set.some(c => c[0] === 0), 'cmd.set(0) после неудачи applyBoolean');
});

/* ===================== ui/entitypreview.js: ghost с dist ===================== */

test('entityToolGhost auxParallel + dist: фантом совпадает с commit (parallelGeom)', () => {
  const { sk, l1 } = skWithCross();
  const cursor = { x: 50, y: 30 };   // вне объекта
  const g = entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1], cursor, dist: 10 });
  assert.ok(g && g.polys && g.polys.length === 1, 'одна прямая со сдвигом');
  const [a, b] = g.polys[0];
  assert.ok(Math.abs(a.y - 40) < 1e-9 && Math.abs(b.y - 40) < 1e-9, 'ghost на y=40 (30 + L)');
  for (const p of [a, b]) assert.ok(isPoint(p), 'без NaN');
  // курсор НА объекте → две прямые ±L
  const g2 = entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1], cursor: { x: 50, y: 0 }, dist: 10 });
  assert.ok(g2 && g2.polys && g2.polys.length === 2, 'две прямые ±L');
  const ys = g2.polys.map(([p]) => p.y).sort((x, y) => x - y);
  assert.ok(Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1] - 10) < 1e-9, 'y=±10');
  // ghost ↔ commit: направления совпадают с построенными xline
  const ids = parallelLines(sk, l1, { x: 50, y: 0 }, 10);
  assert.equal(ids.length, g2.polys.length);
  for (const id of ids) {
    const e = M.entityOf(sk, id);
    const hit = g2.polys.some(([p, q]) => {
      const dx = q.x - p.x, dy = q.y - p.y;
      const len = Math.hypot(dx, dy);
      return Math.abs((e.x / len) * dy - (e.y / len) * dx) < 1e-6 || Math.abs(dx * e.y - dy * e.x) < 1e-6 * len;
    });
    assert.ok(hit, 'каждая committed прямая есть среди ghost-направлений');
  }
});

test('entityToolGhost auxParallel: dist null/NaN/0 — фантом через курсор (сохранение)', () => {
  const { sk, l1 } = skWithCross();
  const cursor = { x: 50, y: 30 };
  for (const dist of [null, NaN, 0]) {
    const g = entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1], cursor, dist });
    assert.ok(g && g.polys && g.polys.length === 1, `dist=${dist}: одна прямая`);
    const [a, b] = g.polys[0];
    assert.ok(Math.abs(a.y - 30) < 1e-9 && Math.abs(b.y - 30) < 1e-9, `dist=${dist}: через курсор (y=30)`);
  }
  // auxNormal dist игнорируется
  const gn = entityToolGhost({ sk, tool: 'auxNormal', variant: '', tmp: [l1], cursor, dist: 10 });
  const [a, b] = gn.polys[0];
  assert.ok(Math.abs(a.x - 50) < 1e-9 && Math.abs(b.x - 50) < 1e-9, 'auxNormal — вертикаль через курсор');
});

/* ===================== ui/pointer.js move(): ghost с полем L ===================== */

function makeMoveHarness({ pickEntityResult = null, paramValue = '10', dist = null } = {}) {
  const { sk, l1, l2 } = skWithCross();
  const state = {
    pan: null, drag: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
    sel: new Set(), rubber: null, cutState: null, trim: null,
    moveState: null, mod: null, split2: null, fillet: null, offset: null,
  };
  const deps = {
    sk: () => sk,
    state,
    localOf: () => ({ x: 30, y: 30 }),
    isManipulating: () => true,
    snapPoint: p => p,
    screenOf: p => ({ x: p.x, y: p.y }),
    cmdBar: { setCursor: () => {} },
    cmd: { paramValue: () => {}, paramValueOf: key => (key === 'L' ? (dist == null ? '' : String(dist)) : paramValue) },
    draw: () => {},
    MOD_TOOLS: new Set(),
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    pickEntity: () => pickEntityResult,
    circumcircle3,
    project: p => ({ x: p.x, y: p.y }),
  };
  const handlers = createPointerHandlers(deps);
  return { state, deps, sk, l1, l2, move: handlers.move };
}

test('pointer move: auxParallel с L в поле — ghost со сдвигом (согласован с commit)', () => {
  const h = makeMoveHarness({ dist: '10' });
  h.state.tool = 'auxParallel';
  h.state.tmp = [h.l1];
  h.move(ev());
  assert.ok(h.state.previewPolys && h.state.previewPolys.length === 1, 'ghost построен');
  const [a, b] = h.state.previewPolys[0];
  // курсор (30,30), l1 по X → n=(0,1), сдвиг +10 → y=40
  assert.ok(Math.abs(a.y - 40) < 1e-9 && Math.abs(b.y - 40) < 1e-9, 'ghost на y=40, не через курсор');
  for (const p of [a, b]) assert.ok(isPoint(p), 'без NaN');
});

test('pointer move: auxParallel с bad L в поле — ghost через курсор, без NaN', () => {
  for (const dist of ['abc', '', '0']) {
    const h = makeMoveHarness({ dist });
    h.state.tool = 'auxParallel';
    h.state.tmp = [h.l1];
    h.move(ev());
    assert.ok(h.state.previewPolys && h.state.previewPolys.length === 1, `dist="${dist}": ghost есть`);
    const [a, b] = h.state.previewPolys[0];
    assert.ok(Math.abs(a.y - 30) < 1e-9 && Math.abs(b.y - 30) < 1e-9, `dist="${dist}": через курсор (y=30)`);
  }
});
