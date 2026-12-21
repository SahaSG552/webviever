// tools/b3d.trajbody-body.test.mjs — атрибуты <body> у trajbody (классы
// 2001/4006): material (mat/matArt) и ширина материала (matWidth/MtWidth).
//
// Путь данных:
//   native record (Mat, MtWidth) → native-doc.js → viewer node.body
//   → src/scripts/api/model.js (MaterialName/MaterialWidth) → export_model_xml.js
//   → <body mat="..." matArt="..." matWidth="...">
//
// База: LMRF191D1 — 10 узлов trajbody (2001), у всех в нативной записи есть
// Mat и MtWidth=10000; эталонный model.xml пишет <body mat="..." matArt="..."
// matWidth="10000" matColor="ff00">. До фикса native-doc.js читал MtWidth
// только для 2004 (extrusion), а API для trajbody не имел геттеров
// MaterialName/MaterialWidth ⇒ выгрузка писала пустой <body>.
//
// matColor/matTex Global НЕ трогаем: API для trajbody намеренно не задаёт
// Material (геттер) — чтобы не менять глобальный вопрос материалов.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createModelApi } from '../src/scripts/api/model.js';
import { nativeToViewerModel, writeNativeB3d } from '../src/b3d/native-doc.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const P = (x, y, z) => ({ x, y, z });
const L = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

// Профиль «Уплотнителя» (LMRF191D1, uid=4090) — простой прямоугольник.
const PROF = [L(0, 0, 10, 0), L(10, 0, 10, 5), L(10, 5, 0, 5), L(0, 5, 0, 0)];
const TRAJ = [L(0, 0, 100, 0), L(100, 0, 100, 100), L(100, 100, 0, 100), L(0, 100, 0, 0)];

function apiOf(root) {
  const st = { root, file: 'E:/model.b3d', article: null, selected: [] };
  return createModelApi({}, () => st);
}

function byUid(api, uid) {
  const M = api.Model;
  const walk = (o) => {
    if (String(o.UID) === String(uid)) return o;
    const n = o.Count || 0;
    for (let i = 0; i < n; i++) {
      const hit = walk(o[i]);
      if (hit) return hit;
    }
    return null;
  };
  return walk(M);
}

function trajbodyNode(overrides = {}) {
  const { body: bodyOverrides, ...rest } = overrides;
  return {
    uid: 4090, type: 'trajbody', name: 'Уплотнитель',
    pos: P(53.217, 20.2, 19.1), quat: IDENT,
    body: {
      prof: { ccw: true, elems: PROF },
      traj: { ccw: false, elems: TRAJ },
      mat: 'INTEGRO Уплотнитель для рамочного профиля, прозрачный',
      matArt: 'КП 80 203 ПР',
      matWidth: 10000,
      ...bodyOverrides,
    },
    children: [],
    ...rest,
  };
}

function rootWith(node) {
  return { uid: 1, type: 'model', name: 'Model', pos: P(0, 0, 0), quat: IDENT, children: [node] };
}

// ── API: MaterialName / MaterialWidth для trajbody ──────────────────────────

test('trajbody API: MaterialName отдаёт полное «Имя\\rАртикул»', () => {
  const api = apiOf(rootWith(trajbodyNode()));
  const o = byUid(api, 4090);
  assert.equal(o.MaterialName, 'INTEGRO Уплотнитель для рамочного профиля, прозрачный\rКП 80 203 ПР');
});

test('trajbody API: MaterialWidth отдаёт MtWidth из нативной записи', () => {
  const api = apiOf(rootWith(trajbodyNode()));
  const o = byUid(api, 4090);
  assert.equal(o.MaterialWidth, 10000);
});

test('trajbody API: MaterialWidth без MtWidth отдаёт undefined (не выдумываем)', () => {
  const api = apiOf(rootWith(trajbodyNode({ body: { matWidth: undefined } })));
  const o = byUid(api, 4090);
  assert.equal(o.MaterialWidth, undefined);
});

test('trajbody API: MaterialName сеттер записывает mat/matArt', () => {
  const api = apiOf(rootWith(trajbodyNode()));
  const o = byUid(api, 4090);
  o.MaterialName = 'Новый материал\rartik';
  assert.equal(o.MaterialName, 'Новый материал\rartik');
});

test('trajbody API: MaterialWidth сеттер записывает body.matWidth', () => {
  const api = apiOf(rootWith(trajbodyNode()));
  const o = byUid(api, 4090);
  o.MaterialWidth = 5000;
  assert.equal(o.MaterialWidth, 5000);
});

// ── Native round-trip: MtWidth переживает write → read ──────────────────────
// Writer перенумеровывает ID (allocId), поэтому ищем узел по имени, не по UID.

function findByName(root, name) {
  return (function walk(n) {
    if (n.name === name) return n;
    for (const c of n.children || []) { const hit = walk(c); if (hit) return hit; }
    return null;
  })(root);
}

test('trajbody round-trip: MtWidth пишется и читается обратно (2001)', () => {
  const node = trajbodyNode();
  const root = rootWith(node);
  const bytes = writeNativeB3d({ root, file: 'E:/out/traj.b3d', article: { name: 'Test' } }).bytes;
  const model2 = nativeToViewerModel(bytes).model;
  const found = findByName(model2.root, 'Уплотнитель');
  assert.ok(found, 'trajbody узел на месте после round-trip');
  assert.equal(found.type, 'trajbody', 'тип сохранился');
  assert.equal(found.body.mat, 'INTEGRO Уплотнитель для рамочного профиля, прозрачный', 'mat пережил');
  assert.equal(found.body.matArt, 'КП 80 203 ПР', 'matArt пережил');
  assert.equal(found.body.matWidth, 10000, 'MtWidth пережил round-trip');
});

test('trajbody round-trip: без MtWidth поле не добавляется (2001)', () => {
  const node = trajbodyNode({ body: { matWidth: undefined } });
  const root = rootWith(node);
  const bytes = writeNativeB3d({ root, file: 'E:/out/traj2.b3d', article: { name: 'Test' } }).bytes;
  const model2 = nativeToViewerModel(bytes).model;
  const found = findByName(model2.root, 'Уплотнитель');
  assert.ok(found, 'trajbody узел на месте');
  assert.equal(found.body.matWidth, undefined, 'MtWidth не добавлен, если его не было');
});

test('trajbody round-trip: 4006 (паз по траектории) тоже пишет MtWidth', () => {
  const node = {
    ...trajbodyNode(),
    typeCode: 4006,
    body: { prof: { ccw: true, elems: PROF }, traj: { ccw: false, elems: TRAJ },
      mat: 'Паз материал', matArt: 'ПАЗ-01', matWidth: 3000 },
  };  const root = rootWith(node);
  const bytes = writeNativeB3d({ root, file: 'E:/out/groove.b3d', article: { name: 'Test' } }).bytes;
  const model2 = nativeToViewerModel(bytes).model;
  const found = findByName(model2.root, 'Уплотнитель');
  assert.ok(found, 'groove/trajbody узел на месте');
  assert.equal(found.typeCode, 4006, 'typeCode=4006 сохранился');
  assert.equal(found.body.matWidth, 3000, 'MtWidth у 4006 пережил round-trip');
});
