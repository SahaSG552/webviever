// tools/scripts.elastic.test.mjs — namespace `elasticTransformation`
// (src/scripts/api/elastic.js, d.ts:11250-11270).
//
// Приёмка по боевому скрипту «NormalizeSelectedElasticObjectSize20.js»:
//   • ObjectIsElasticBlock(obj) — признак эластичного блока;
//   • GetObjectLocalSize(obj) — ЛОКАЛЬНЫЙ размер (габарит в ЛСК);
//   • ResizeObject(obj, {x,y,z}) — задаёт НОВЫЙ размер (не дельту);
//   • Load/SaveElasticParameters — параметры (плоскости, sizeMin/Max/Step).
//
// Модель — синтетическая (как в других scripts.*.test.mjs): блок с панелью
// 600×400 и секущей плоскостью X@300.

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createModelApi } from '../src/scripts/api/model.js';
import { createElasticApi } from '../src/scripts/api/elastic.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function rect(w, h) {
  return {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
      { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
      { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
      { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
    ],
  };
}

/** Блок 600×400 с плоскостью X@300 и рамкой limits. */
function fixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    gsize: { x: 600, y: 400, z: 16 },
    panel: { thickness: 16, mat: 'ЛДСП', matArt: '', contour: rect(600, 400), holes: [], cuts: [], butts: [] },
    children: [],
  };
  const limits = {
    uid: 12, type: 'limits', name: 'Габарит', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    body: { w: 600, h: 400, d: 16 }, children: [],
  };
  const block = {
    uid: 5, type: 'block', name: 'Корпус', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    elastic: { planes: [{ axis: 0, pos: 300, recurse: 1, weight: 1 }] },
    children: [panel, limits],
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [block] };
  return { root, block, panel, limits };
}

function makeApi(fx) {
  const st = { root: fx.root, file: 'E:/model.b3d', article: null, selected: [] };
  const model = createModelApi({}, () => st);
  const elastic = createElasticApi({ model });
  return { model, elastic, st };
}

const near = (a, b, tol = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) < tol, `${msg} (${a} ≈ ${b})`);

test('ObjectIsElasticBlock: блок с плоскостью — эластичный, панель — нет', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  const block = model.objectOf(fx.block);
  const panel = model.objectOf(fx.panel);
  assert.equal(elastic.ObjectIsElasticBlock(block), true);
  assert.equal(elastic.ObjectIsElasticBlock(panel), false);
});

test('GetObjectLocalSize: локальный размер блока', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  const s = elastic.GetObjectLocalSize(model.objectOf(fx.block));
  near(s.x, 600, 1e-6, 'размер по X');
  near(s.y, 400, 1e-6, 'размер по Y');
});

test('LoadElasticParameters: плоскости и границы', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  const ep = elastic.LoadElasticParameters(model.objectOf(fx.block));
  assert.ok(ep, 'параметры прочитаны');
  assert.equal(ep.planes.length, 1);
  assert.equal(ep.planes[0].axis, 'x');
  near(ep.planes[0].position, 300, 1e-6, 'позиция плоскости');
  near(ep.planes[0].weight, 1, 1e-6, 'вес плоскости');
  near(ep.sizeMin.x, 0, 1e-6, 'границы в .b3d нулевые');
});

test('SaveElasticParameters: параметры пишутся в модель', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  const ok = elastic.SaveElasticParameters(model.objectOf(fx.block), {
    planes: [{ axis: 'y', position: 250, weight: 2 }],
    sizeMin: { x: 100, y: 0, z: 0 },
    sizeMax: { x: 900, y: 0, z: 0 },
    sizeStep: { x: 10, y: 0, z: 0 },
  });
  assert.equal(ok, true);
  const el = fx.block.elastic;
  assert.equal(el.planes.length, 1);
  assert.equal(el.planes[0].axis, 1, 'ось Y записана числом');
  near(el.planes[0].pos, 250, 1e-6);
  near(el.min.x, 100, 1e-6);
  near(el.max.x, 900, 1e-6);
  near(el.step.x, 10, 1e-6);
});

test('ResizeObject: новый размер по X (растяжение за плоскостью)', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  const ok = elastic.ResizeObject(model.objectOf(fx.block), { x: 700, y: 400, z: 16 });
  assert.equal(ok, true);
  const s = elastic.GetObjectLocalSize(model.objectOf(fx.block));
  near(s.x, 700, 1e-3, 'размер блока вырос до 700');
  near(s.y, 400, 1e-3, 'размер по Y не тронут');
  // плоскость уехала вместе с материалом
  near(fx.block.elastic.planes[0].pos, 400, 1e-3, 'плоскость X@300 → 400');
  // рамка limits выросла
  near(fx.limits.body.w, 700, 1e-3, 'рамка блока выросла');
});

test('ResizeObject: сжатие по X', () => {
  const fx = fixture();
  const { model, elastic } = makeApi(fx);
  assert.equal(elastic.ResizeObject(model.objectOf(fx.block), { x: 500, y: 400, z: 16 }), true);
  const s = elastic.GetObjectLocalSize(model.objectOf(fx.block));
  near(s.x, 500, 1e-3, 'размер блока уменьшился до 500');
});

// ─────────────────────────── прогон скрипта в движке ───────────────────────────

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
    dispose() {},
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts', onScriptHistory: () => {} });
  rt.setModel({ root: fx.root, file: 'E:/model.b3d', selected: [5] });
  return rt;
}

test('скрипт: elasticTransformation.ResizeObject меняет размер блока', () => {
  const fx = fixture();
  const rt = makeRuntime(fx);
  rt.addScriptFile('probe.js', `
    var block = currentFileData.model.SelectedObj;
    var size = elasticTransformation.GetObjectLocalSize(block);
    elasticTransformation.ResizeObject(block, {x: size.x + 50, y: size.y, z: size.z});
    system.log('SIZE|' + elasticTransformation.GetObjectLocalSize(block).x);
  `, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  assert.ok(!res.error, 'скрипт выполнен без ошибки: ' + (res.error && res.error.message));
  assert.ok(logs.some((l) => l.startsWith('SIZE|650')), 'размер после ресайза: ' + logs.join('; '));
});
