// tools/scripts.getedge.test.mjs — цикл «GetEdge»: свободный глобал + форма
// T3DEdge + выбор ребра кликом по 3D (пауза скрипта → выбор → перезапуск).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `GetEdge('Укажите левую границу', AxisY).First.x` — 44 вызова в 29 файлах;
//     в d.ts только `getRequest.GetEdge(hint, axis?)` (bazis-api.d.ts:11470-11471),
//     но боевые скрипты зовут СВОБОДНЫЙ глобал (`«Двери купе.js»:8-13`);
//   * форма ребра — `T3DEdge` (d.ts:1064-1077): `Count`, `GVertices`
//     (`IndexedProperty<number, TVector3d>`, d.ts:12238-12241), `Length`,
//     `Owner`, `Dir()`. Полей `First/Last/GFirst/GLast` в d.ts нет — это
//     legacy-алиасы, которые читает корпус (`.First.x/.y/.z`, `.GFirst.x/.y`);
//   * `axis` — фильтр параллельности: «ребро, параллельное указанному вектору».
//     Без вектора параллельность не проверяется.
//
// Механика (согласована с пользователем): движок синхронный, поэтому скрипт
// ПРИОСТАНАВЛИВАЕТСЯ на `GetEdge` (движок отдаёт `{suspended, pick}`), вьювер
// ждёт клика по ребру и зовёт `rt.resumePick(edge)`; скрипт перезапускается с
// записанным ответом, а модель откатывается, иначе объекты создавались бы
// дважды. Без провайдера (node-прогон) `GetEdge` даёт ПУСТОЕ ребро и
// предупреждение — скрипт не падает.
//
// realm — `node:vm` (как в scripts.buttoninput.test.mjs), модель — синтетическая.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { createVectorApi } from '../src/scripts/api/vectors.js';

const { AxisX, AxisY, AxisZ } = createVectorApi();

function createVmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ },
  };
}

function makeRuntime(files = {}, opts = {}) {
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: opts.scriptDir || 'E:/scripts/Sudden',
    document: opts.document || null,
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, rt.scriptDir);
  if (opts.root) rt.setModel({ root: opts.root, selected: [] });
  return rt;
}

const logsOf = (rt, kind) => rt.lines().filter((l) => !kind || l.kind === kind).map((l) => l.text);

/** Сообщение об ошибке прогона; `null` Node как `message` не принимает. */
const errMsg = (res) => (res && res.error ? res.error.message : 'без ошибки');

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Фасад 600×400×16 в плоскости XY, сдвинутый в мире на (100;50;0) — чтобы
 * отличать ГСК от ЛСК (мировые координаты рёбер не совпадают с локальными).
 * Рёбра контура: низ (0,0)→(600,0), право (600,0)→(600,400), верх
 * (600,400)→(0,400), лево (0,400)→(0,0) + вертикальные рёбра по Z.
 */
function panelNode({ uid = 11, w = 600, h = 400, th = 16, name = 'Фасад' } = {}) {
  const p = (x, y) => ({ x, y });
  return {
    uid, type: 'panel', name, pos: { x: 100, y: 50, z: 0 }, quat: { ...IDENT },
    panel: {
      thickness: th,
      contour: {
        ccw: true,
        elems: [
          { t: 'line', p1: p(0, 0), p2: p(w, 0) },
          { t: 'line', p1: p(w, 0), p2: p(w, h) },
          { t: 'line', p1: p(w, h), p2: p(0, h) },
          { t: 'line', p1: p(0, h), p2: p(0, 0) },
        ],
      },
      holes: [], cuts: [], butts: [],
    },
    children: [],
  };
}

function modelFixture() {
  const panel = panelNode();
  const root = {
    uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: { ...IDENT },
    children: [panel],
  };
  return { root, panel };
}

/** Панели в дереве сцены (база модели + созданное скриптом). */
function countPanels(tree) {
  let n = 0;
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'panel') n++;
    for (const c of node.children || []) walk(c);
  };
  walk(tree);
  return n;
}

/** Кандидат по геометрии (мировые координаты). */
const at = (pred) => (c) => pred(c.poly[0], c);

// ───────────────────────────────────────────────────────── глобалы и форма

test('GetEdge: свободный глобал realm и член interaction.getRequest', () => {
  const rt = makeRuntime({
    'b.js': `
      var kind = typeof GetEdge;
      var viaNs = typeof interaction.getRequest.GetEdge;
    `,
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, errMsg(res));
  assert.equal(rt.realm.get('kind'), 'function', 'GetEdge — свободный глобал Базиса');
  assert.equal(rt.realm.get('viaNs'), 'function', 'GetEdge есть и в interaction.getRequest');
});

test('GetEdge без провайдера выбора: пустое ребро, предупреждение, скрипт не падает', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
      var count = e.Count;
      var len = e.Length;
      var first = e.First.x + ',' + e.First.y + ',' + e.First.z;
      var gv = e.GVertices.length;
      var dir = e.Dir().x + ',' + e.Dir().y + ',' + e.Dir().z;
      var owner = e.Owner;
      var after = 1 + 1;
    `,
  }, { root });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, errMsg(res));
  assert.equal(rt.realm.get('count'), 0, 'пустое ребро — Count = 0');
  assert.equal(rt.realm.get('len'), 0);
  assert.equal(rt.realm.get('first'), '0,0,0');
  assert.equal(rt.realm.get('gv'), 0);
  assert.equal(rt.realm.get('dir'), '0,0,0');
  assert.equal(rt.realm.get('owner'), null);
  assert.equal(rt.realm.get('after'), 2, 'скрипт продолжился');
  assert.ok(logsOf(rt, 'warn').some((l) => l.includes('GetEdge')), 'предупреждение в журнале');
});

// ──────────────────────────────────────────────── провайдер и фильтр по оси

test('GetEdge: провайдер получает только рёбра, параллельные axis (в ГСК)', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
    `,
  }, { root });
  assert.equal(typeof rt.setEdgeProvider, 'function', 'в движке есть API выбора ребра');
  let req = null;
  rt.setEdgeProvider((r) => { req = r; return null; });

  const res = rt.run('b.js');
  assert.equal(res.suspended, true, 'провайдер просит выбрать ребро — скрипт на паузе');
  assert.ok(req, 'провайдера позвали');
  assert.equal(req.hint, 'Укажите левую границу');
  assert.deepEqual(req.axis, AxisY);
  assert.ok(req.candidates.length >= 2, 'кандидаты есть');
  for (const c of req.candidates) {
    assert.ok(Math.abs(c.dir.y) > 0.999, `кандидат параллелен Y (dir=${JSON.stringify(c.dir)})`);
    assert.equal(Math.abs(c.dir.z) > 0.999, false, 'вертикальные рёбра в выборку не попали');
  }
  // мировые координаты: правое ребро фасада — x = 100 + 600
  assert.ok(req.candidates.some(at((p) => p.x === 700)), 'кандидаты в ГСК (x = 700)');
});

test('GetEdge: без axis параллельность не проверяется — кандидаты всех направлений', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите любое ребро');
    `,
  }, { root });
  let req = null;
  rt.setEdgeProvider((r) => { req = r; return null; });
  const res = rt.run('b.js');
  assert.equal(res.suspended, true);
  assert.ok(req.candidates.some((c) => Math.abs(c.dir.x) > 0.999), 'есть рёбра по X');
  assert.ok(req.candidates.some((c) => Math.abs(c.dir.y) > 0.999), 'есть рёбра по Y');
  assert.ok(req.candidates.some((c) => Math.abs(c.dir.z) > 0.999), 'есть рёбра по Z');
});

test('GetEdge: ответ провайдера отдаёт T3DEdge (Count, GVertices, Length, Owner, Dir)', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите верхнюю границу', AxisX);
      var count = e.Count;
      var len = e.Length;
      var first = e.First.x + ',' + e.First.y + ',' + e.First.z;
      var gfirst = e.GFirst.x + ',' + e.GFirst.y + ',' + e.GFirst.z;
      var last = e.Last.x + ',' + e.Last.y + ',' + e.Last.z;
      var glast = e.GLast.x + ',' + e.GLast.y + ',' + e.GLast.z;
      var gv0 = e.GVertices[0].x + ',' + e.GVertices[0].y;
      var dir = e.Dir().x + ',' + e.Dir().y + ',' + e.Dir().z;
      var ownerName = e.Owner ? e.Owner.Name : 'нет владельца';
    `,
  }, { root });
  rt.setEdgeProvider((r) => {
    // верхнее ребро фасада (нижняя копия): (700;450;0) → (100;450;0)
    const edge = r.candidates.find(at((p) => p.y === 450 && p.z === 0));
    return { hint: r.hint, axis: r.axis, edge };
  });

  const res = rt.run('b.js');
  assert.equal(res.ok, true, errMsg(res));
  assert.equal(rt.realm.get('count'), 2, 'у ребра две вершины');
  assert.equal(rt.realm.get('len'), 600, 'длина ребра — 600 мм');
  assert.equal(rt.realm.get('first'), '700,450,0', 'First — в ГСК');
  assert.equal(rt.realm.get('gfirst'), '700,450,0', 'GFirst = First');
  assert.equal(rt.realm.get('last'), '100,450,0', 'Last — в ГСК');
  assert.equal(rt.realm.get('glast'), '100,450,0', 'GLast = Last');
  assert.equal(rt.realm.get('gv0'), '700,450', 'GVertices[0] — в ГСК');
  assert.equal(rt.realm.get('dir'), '-1,0,0', 'Dir() — единичное направление ребра');
  assert.equal(rt.realm.get('ownerName'), 'Фасад', 'Owner — панель-владелец');
});

test('GetEdge: ответ с чужой подсказкой отклоняется — снова пауза', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
      var after = 'дошли';
    `,
  }, { root });
  rt.setEdgeProvider((r) => ({ hint: 'Укажите правую границу', axis: r.axis, edge: r.candidates[0] }));

  const res = rt.run('b.js');
  assert.equal(res.suspended, true, 'несовпавший ответ не принят');
  assert.equal(res.pick.hint, 'Укажите левую границу', 'движок ждёт ответа на свой вопрос');
  assert.equal(rt.realm.get('after'), undefined, 'скрипт не пошёл дальше');
});

test('GetEdge: ответ с чужой осью отклоняется — снова пауза', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
      var after = 'дошли';
    `,
  }, { root });
  rt.setEdgeProvider((r) => ({ hint: r.hint, axis: AxisX, edge: r.candidates[0] }));

  const res = rt.run('b.js');
  assert.equal(res.suspended, true, 'несовпавшая ось не принята');
  assert.deepEqual(res.pick.axis, AxisY, 'движок ждёт ответа по своей оси');
  assert.equal(rt.realm.get('after'), undefined, 'скрипт не пошёл дальше');
});

// ───────────────────────────────────────────── пауза, откат и перезапуск

test('GetEdge: пауза отдаёт suspended + pick (hint, axis) и не считается ошибкой', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
    `,
  }, { root });
  rt.setEdgeProvider(() => null);

  const res = rt.run('b.js');
  assert.equal(res.suspended, true);
  assert.equal(res.ok, false, 'скрипт не дошёл до конца');
  assert.equal(res.error, null, 'пауза — не ошибка');
  assert.equal(res.pick.hint, 'Укажите левую границу');
  assert.deepEqual(res.pick.axis, AxisY);
});

test('GetEdge: resumePick продолжает скрипт, модель откатывается и строится один раз', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front);
      var e = GetEdge('Укажите левую границу', AxisY);
      var done = 'готово';
    `,
  }, { root });
  let req = null;
  rt.setEdgeProvider((r) => { req = r; return null; });

  const res1 = rt.run('b.js');
  assert.equal(res1.suspended, true);
  assert.equal(countPanels(rt.writing.sceneTree()), 2, 'до выбора скрипт уже создал панель');

  const edge = req.candidates.find(at((p) => p.x === 100 && p.z === 0));
  assert.ok(edge, 'левое ребро — среди кандидатов');
  const res2 = rt.resumePick(edge);
  assert.equal(res2.ok, true, errMsg(res2));
  assert.equal(rt.realm.get('done'), 'готово', 'скрипт дошёл до конца');
  assert.equal(countPanels(rt.writing.sceneTree()), 2, 'панель создана ровно один раз (откат сработал)');
});

test('GetEdge: отмена выбора останавливает скрипт и откатывает модель', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var p = objects3d.NewPanel(100, 200, objects3d.PanelOrientation.front);
      var e = GetEdge('Укажите левую границу', AxisY);
      var done = 'готово';
    `,
  }, { root });
  rt.setEdgeProvider(() => null);

  const res = rt.run('b.js');
  assert.equal(res.suspended, true);
  assert.equal(rt.pickState().hint, 'Укажите левую границу', 'выбор в ожидании');

  const cancelled = rt.cancelPick();
  assert.equal(cancelled.cancelled, true);
  assert.equal(rt.pickState(), null, 'выбор сброшен');
  assert.equal(countPanels(rt.writing.sceneTree()), 1, 'созданная панель откачена');
  assert.equal(rt.realm.get('done'), undefined, 'скрипт не дошёл до конца');
});

// ─────────────────────────────────────────────── состояние выбора для вьювера

test('GetEdge: onPick сообщает вьюверу состояние выбора (пауза → сброс)', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
      var done = 'готово';
    `,
  }, { root });
  const seen = [];
  rt.onPick((st) => seen.push(st ? { ...st } : null));
  let req = null;
  rt.setEdgeProvider((r) => { req = r; return null; });

  const res = rt.run('b.js');
  assert.equal(res.suspended, true);
  assert.equal(seen.length, 1, 'вьювер узнал про ожидание выбора');
  assert.equal(seen[0].hint, 'Укажите левую границу');
  assert.deepEqual(seen[0].axis, AxisY);

  const res2 = rt.resumePick(req.candidates[0]);
  assert.equal(res2.ok, true, errMsg(res2));
  assert.equal(seen.length, 2, 'после ответа состояние выбора сброшено');
  assert.equal(seen[1], null, 'выбора больше нет');
});

test('GetEdge: отмена выбора сбрасывает состояние выбора (onPick → null)', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var e = GetEdge('Укажите левую границу', AxisY);
    `,
  }, { root });
  const seen = [];
  rt.onPick((st) => seen.push(st ? { ...st } : null));
  rt.setEdgeProvider(() => null);
  assert.equal(rt.run('b.js').suspended, true);
  assert.equal(seen.length, 1);

  rt.cancelPick();
  assert.equal(seen.length, 2, 'отмена сообщила вьюверу');
  assert.equal(seen[1], null, 'выбор сброшен');
});

// ────────────────────────────────────────────────── сценарий «Двери купе»

test('GetEdge: сценарий «Двери купе» — пять выборов, модель строится один раз', () => {
  const { root } = modelFixture();
  const rt = makeRuntime({
    'b.js': `
      var left = GetEdge('Укажите левую границу', AxisY).First.x;
      var right = GetEdge('Укажите правую границу', AxisY).First.x;
      var top = GetEdge('Укажите верхнюю границу', AxisX).First.y;
      var bottom = GetEdge('Укажите нижнюю границу', AxisX).First.y;
      var front = GetEdge('Укажите переднюю границу', AxisY).First.z;
      var width = right - left;
      var height = top - bottom;
      var depth = front;
      var panel = objects3d.NewPanel(width, height, objects3d.PanelOrientation.front);
      var built = 1;
    `,
  }, { root });

  let req = null;
  rt.setEdgeProvider((r) => { req = r; return null; });   // ждём клика пользователя

  // Что выбрал бы пользователь: левое, правое, верхнее, нижнее, переднее ребро.
  const picks = [
    at((p) => p.x === 100 && p.z === 0),
    at((p) => p.x === 700 && p.z === 0),
    at((p) => p.y === 450 && p.z === 0),
    at((p) => p.y === 50 && p.z === 0),
    at((p) => p.z === 16),
  ];

  let step = 0;
  let res = rt.run('b.js');
  while (res.suspended) {
    assert.ok(step < picks.length, `выборов больше не ожидалось (шаг ${step})`);
    const edge = req.candidates.find(picks[step]);
    assert.ok(edge, `кандидат найден на шаге ${step + 1}`);
    step++;
    res = rt.resumePick(edge);
  }

  assert.equal(res.ok, true, errMsg(res));
  assert.equal(step, 5, 'пять выборов ребра');
  assert.equal(rt.realm.get('width'), 600, 'ширина фасада');
  assert.equal(rt.realm.get('height'), 400, 'высота фасада');
  assert.equal(rt.realm.get('depth'), 16, 'глубина фасада');
  assert.equal(rt.realm.get('built'), 1);
  assert.equal(countPanels(rt.writing.sceneTree()), 2, 'панель построена один раз');
});
