// tools/scripts.execution.test.mjs — namespace `execution` (управление выполнением).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `execution.CancelExecution()` — 4 вызова («СhangeTrajectoryBodyMaterial20.js»:
//     17, 23, 47, 61) — «прервать выполнение скрипта и отменить несохранённые
//     изменения» (d.ts:11273-11278);
//   * `execution.FinishExecution()` — «прервать выполнение и сохранить изменения»;
//   * `execution.ContinueExecution()` — «продолжить выполнение после основного тела»;
//   * `execution.Finish()` — «Довести выполнение до конца» (TSize3DResizer20.js:22);
//   * `MinimizeApp`/`RestoreApp`/`QuitApp` — управление окном приложения.
//
// Ключевое отличие от Базиса: движок синхронный, «отменить несохранённые
// изменения» ⇒ откатить модель к снимку ДО прогона (как при откате после
// выбора ребра). Вьюверу дерево возвращается через `onModelRestored`.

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

function rootWithPanel(name = 'Панель') {
  return {
    type: 'model', name: 'Model', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [{
      type: 'panel', name, uid: 2,
      pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
      panel: { thickness: 16, mat: 'ЛДСП', contour: { elems: [] } },
    }],
  };
}

/** Движок с моделью и перехватом восстановления дерева. */
function makeRuntime(script, opts = {}) {
  const restored = [];
  const root = opts.root || rootWithPanel();
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({ root, file: 'E:/m/model.b3d', article: null, selected: [] }),
    onModelRestored: (r) => restored.push(r),
    onScriptHistory: opts.onScriptHistory,
  });
  rt.addScriptFile('e.js', script, 'E:/scripts/Sudden');
  return { rt, root, restored };
}

test('script history: завершённый скрипт отдаёт один снимок до/после', () => {
  const events = [];
  const { rt } = makeRuntime(
    "var p = objects3d.NewPanel(100, 100, objects3d.PanelOrientation.front); p.Name = 'Скриптовая'; p.Build();",
    { onScriptHistory: (e) => events.push(e) },
  );
  const res = rt.run('e.js');
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(events.length, 1, 'одна запись истории на прогон');
  assert.equal(events[0].name, 'e.js', 'имя скрипта передано');
  assert.equal(events[0].before.children.length, 1, 'снимок «до»');
  assert.ok(events[0].after.children.length >= 2, 'снимок «после» содержит созданную панель');
});

test('execution: CancelExecution отменяет выполнение и откатывает модель к снимку', () => {
  const history = [];
  const { rt, root, restored } = makeRuntime([
    "system.log('ДО отмены');",
    'execution.CancelExecution();',
    "system.log('ПОСЛЕ отмены');",
  ].join('\n'), { onScriptHistory: (e) => history.push(e) });

  const res = rt.run('e.js');
  assert.equal(history.length, 0, 'отменённый прогон не попадает в историю');
  assert.equal(res.ok, true, 'отмена — не ошибка');
  assert.ok(rt.lines().some((l) => l.text.includes('ДО отмены')));
  assert.ok(!rt.lines().some((l) => l.text.includes('ПОСЛЕ отмены')), 'код после отмены не выполняется');
  assert.equal(restored.length, 1, 'модель откатилась (вьюверу сообщили)');
  assert.equal(restored[0].children.length, 1, 'дерево вернулось к исходному');
});

test('execution: FinishExecution завершает скрипт, но изменения сохраняются', () => {
  const { rt, restored } = makeRuntime([
    "system.writeTextFile('E:/out/result.txt', 'ГОТОВО');",
    'execution.FinishExecution();',
    "system.log('ПОСЛЕ');",
  ].join('\n'));

  const res = rt.run('e.js');
  assert.equal(res.ok, true, 'завершение — не ошибка');
  assert.ok(!rt.lines().some((l) => l.text.includes('ПОСЛЕ')));
  assert.equal(rt.fs.existsSync('E:/out/result.txt'), true, 'файл записан');
  assert.equal(restored.length, 0, 'отката модели нет — изменения сохранены');
});

test('execution: Finish завершает скрипт без отката', () => {
  const { rt, restored } = makeRuntime([
    'execution.Finish();',
    "system.log('ПОСЛЕ');",
  ].join('\n'));

  const res = rt.run('e.js');
  assert.equal(res.ok, true);
  assert.ok(!rt.lines().some((l) => l.text.includes('ПОСЛЕ')));
  assert.equal(restored.length, 0);
});

test('execution: ContinueExecution продолжает основное тело скрипта', () => {
  const { rt } = makeRuntime([
    'execution.ContinueExecution();',
    "system.log('ПОСЛЕ продолжения');",
  ].join('\n'));

  const res = rt.run('e.js');
  assert.equal(res.ok, true);
  assert.ok(rt.lines().some((l) => l.text.includes('ПОСЛЕ продолжения')), 'скрипт продолжил работу');
});

test('execution: управление окном приложения не роняет скрипт', () => {
  const { rt } = makeRuntime([
    'execution.MinimizeApp();',
    'execution.RestoreApp();',
    "system.log('ЖИВ');",
  ].join('\n'));

  const res = rt.run('e.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().some((l) => l.text.includes('ЖИВ')));
});

test('внешняя отмена: флаг, запрошенный на первой записи журнала, прерывает прогон', () => {
  const { rt, restored } = makeRuntime([
    "system.log('первая строка');",
    "system.log('вторая строка');",
    "system.log('третья строка');",
  ].join('\n'), { onScriptHistory: () => {} });
  // Отмену запрашивает подписка на журнал — как внешний наблюдатель (движок
  // синхронный, кнопку в панели во время прогона нажать нельзя).
  let asked = false;
  rt.on((ev) => { if (!asked && ev.kind === 'log') { asked = true; rt.cancel(); } });

  const res = rt.run('e.js');
  assert.equal(res.ok, true, 'внешняя отмена — мягкое прерывание, не ошибка');
  assert.equal(res.cancelled, true);
  assert.ok(!rt.lines().some((l) => l.text.includes('третья строка')), 'код после отмены не выполняется');
  assert.equal(restored.length, 1, 'модель откатилась к снимку ДО прогона');
});

test('внешняя отмена: бесконечный цикл со sleep() прерывается', () => {
  const { rt } = makeRuntime([
    'var n = 0;',
    'while (!system.fileExists("E:/нет/файла.txt")) { system.sleep(100); n++; }',
  ].join('\n'));
  let asked = false;
  rt.on(() => { if (!asked) { asked = true; rt.cancel(); } });

  const res = rt.run('e.js');
  assert.equal(res.cancelled, true, 'цикл ожидания прерван, а не висит вечно');
});

// Тяжёлые штатные циклы (НЕ while(true){} без API) обязаны прерываться по
// rt.cancel() из хоста на границах API: Model[i]/objectOf, Holes[i]/at(),
// элементы контура по индексу. Отмена эмулируется подпиской на журнал.

function rootWithPanels(n) {
  const root = rootWithPanel();
  root.children = Array.from({ length: n }, (_, i) => ({
    type: 'panel', name: 'Панель ' + i, uid: 100 + i,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    panel: { thickness: 16, mat: 'ЛДСП', contour: { elems: [] } },
  }));
  return root;
}

function rootWithHoles(n) {
  const root = rootWithPanel();
  root.children[0].panel.holes = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 10 }));
  return root;
}

function cancelOnLog(rt, marker) {
  let asked = false;
  rt.on((ev) => { if (!asked && ev.kind === 'log' && String(ev.text).includes(marker)) { asked = true; rt.cancel(); } });
}

test('внешняя отмена: цикл по панелям Model[i] прерывается и откатывает модель', () => {
  const { rt, restored } = makeRuntime([
    'var n = 0;',
    'for (var i = 0; i < Model.Count; i++) { var p = Model[i]; n++; if (i === 3) system.log("стоп-панели"); }',
    "system.log('ЦИКЛ ПРОЙДЕН ' + n);",
  ].join('\n'), { root: rootWithPanels(300), onScriptHistory: () => {} });
  cancelOnLog(rt, 'стоп-панели');

  const res = rt.run('e.js');
  assert.equal(res.cancelled, true, 'цикл по панелям прерван');
  assert.ok(!rt.lines().some((l) => l.text.includes('ЦИКЛ ПРОЙДЕН')), 'цикл не дошёл до конца');
  assert.equal(restored.length, 1, 'модель откатилась к снимку ДО прогона');
});

test('внешняя отмена: цикл по отверстиям панели Holes[i] прерывается', () => {
  const { rt } = makeRuntime([
    'var p = Model[0];',
    'var s = 0;',
    'for (var i = 0; i < p.Holes.Count; i++) { s += p.Holes[i].Diameter; if (i === 3) system.log("стоп-отверстия"); }',
    "system.log('ОТВЕРСТИЯ ПРОЙДЕНЫ ' + s);",
  ].join('\n'), { root: rootWithHoles(300), onScriptHistory: () => {} });
  cancelOnLog(rt, 'стоп-отверстия');

  const res = rt.run('e.js');
  assert.equal(res.cancelled, true, 'цикл по отверстиям прерван');
  assert.ok(!rt.lines().some((l) => l.text.includes('ОТВЕРСТИЯ ПРОЙДЕНЫ')), 'цикл не дошёл до конца');
});

test('внешняя отмена: цикл по элементам контура c[i] прерывается', () => {
  const { rt } = makeRuntime([
    'var c = NewContour();',
    'for (var i = 0; i < 300; i++) c.AddLine(i, 0, i + 1, 1);',
    'var s = 0;',
    'for (var j = 0; j < c.Count; j++) { s += c[j].ElType; if (j === 3) system.log("стоп-контур"); }',
    "system.log('КОНТУР ПРОЙДЕН ' + s);",
  ].join('\n'), { onScriptHistory: () => {} });
  cancelOnLog(rt, 'стоп-контур');

  const res = rt.run('e.js');
  assert.equal(res.cancelled, true, 'цикл по элементам контура прерван');
  assert.ok(!rt.lines().some((l) => l.text.includes('КОНТУР ПРОЙДЕН')), 'цикл не дошёл до конца');
});
