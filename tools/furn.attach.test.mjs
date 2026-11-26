// tools/furn.attach.test.mjs — фурнитура — родитель своих отверстий.
//
// Четыре инварианта (регрессия после 1ab1f84):
//   1) отверстие панели с h.fast — производное крепежа (владелец в дереве);
//   2) панель/фурнитура двигаются и поворачиваются ВМЕСТЕ, присадка пересчитывается;
//   3) клик по такому отверстию в 3D выбирает крепёж, а не «отдельное отверстие»;
//   4) отверстия не появляются отдельными узлами структуры (только внутри панели).
import test from 'node:test';
import assert from 'node:assert/strict';
import { redrillFastener } from '../src/scripts/adopt-drill.js';
import { planNodeRotate } from '../src/b3d/elastic-model.js';
import {
  panelFurniture, furnitureOfNodes, moveFurniture, rotateFurniture,
  restorePanelFurniture, holePickTarget, fastenersOfPanel, panelsDrilledBy, unitQuat, quatDelta,
} from '../src/furn/attach.js';
import { renderTree } from '../src/tree.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const contour = {
  elems: [line(0, 0, 200, 0), line(200, 0, 200, 200), line(200, 200, 0, 200), line(0, 200, 0, 0)],
};
const node = (o) => ({ pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [], ...o });
const panel = (uid, pos) => node({
  type: 'panel', uid, name: 'Панель ' + uid, pos,
  panel: { thickness: 16, contour, holes: [] },
});
const drill = (x, y, z, sign = -1) => ({ x, y, z, r: 4, depth: 13, axis: 2, sign, mode: 2 });
const fastener = (uid, pos, parts) => node({
  type: 'fastener', uid, name: 'Крепёж ' + uid, pos,
  fast: { drill: parts.map((p) => drill(...p)) },
});

/**
 * Панель A (0..200), панель B (200..400), крепёж F1 — сразу на ДВУХ панелях,
 * схема S со своим крепежом F3 (только A) и одиночный F4 (только A).
 */
function buildModel() {
  const A = panel(10, { x: 0, y: 0, z: 0 });
  const B = panel(11, { x: 200, y: 0, z: 0 });
  const F1 = fastener(20, { x: 50, y: 50, z: 16 }, [[0, 0, 0], [250, 0, 0]]);
  const F3 = fastener(21, { x: 150, y: 150, z: 16 }, [[0, 0, 0]]);
  const S = node({ type: 'block', uid: 30, name: 'Схема', children: [F3] });
  const F4 = fastener(22, { x: 100, y: 100, z: 16 }, [[0, 0, 0]]);
  const root = node({ type: 'model', uid: 1, children: [A, B, S, F1, F4] });
  for (const f of [F1, F3, F4]) redrillFastener(root, f.uid);   // владелец сверлит панели
  return { root, A, B, F1, F3, S, F4 };
}

const holeKey = (h) => String(h.fast) + ':' + (h._part != null ? h._part : '?');
const holesByKey = (p) => Object.fromEntries((p.panel.holes || []).map((h) => [holeKey(h), { x: h.x, y: h.y, z: h.z, d: h.d, depth: h.depth }]));
function assertNear(a, b, eps = 1e-6, what = '') {
  assert.ok(Math.abs(a - b) <= eps, (what ? what + ': ' : '') + a + ' ≠ ' + b);
}
function assertSameHoles(before, after, eps = 1e-6) {
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort(), 'состав присадки сохранился');
  for (const k of Object.keys(before)) {
    for (const f of ['x', 'y', 'z', 'd', 'depth']) {
      assertNear(after[k][f], before[k][f], eps, 'отверстие ' + k + '.' + f);
    }
  }
}

test('отверстие панели принадлежит крепежу: владелец в дереве, fast = UID', () => {
  const { root, A, B, F1, F3, F4 } = buildModel();
  assert.equal((A.panel.holes || []).length, 3);
  assert.equal((B.panel.holes || []).length, 1);
  const owners = fastenersOfPanel(root, A).map((f) => String(f.uid)).sort();
  assert.deepEqual(owners, [String(F1.uid), String(F3.uid), String(F4.uid)].sort());
  for (const h of A.panel.holes) assert.ok(h.fast != null, 'у каждого отверстия есть владелец');
  for (const h of B.panel.holes) assert.equal(String(h.fast), String(F1.uid));
  assert.deepEqual(panelsDrilledBy(root, [F1]).map((p) => p.uid).sort(), [A.uid, B.uid]);
});

test('перенос панели: схемы и одиночный крепёж едут вместе, присадка пересчитана', () => {
  const { root, A, B, F1, F3, S, F4 } = buildModel();
  const furn = panelFurniture(root, A);
  assert.deepEqual(furn.schemes.map((n) => n.uid), [S.uid], 'схема едет как целое');
  assert.deepEqual(furn.fasteners.map((n) => String(n.uid)).sort(), [String(F1.uid), String(F4.uid)].sort(),
    'одиночный крепёж вне схем — отдельно');
  const beforeA = holesByKey(A);
  const beforeB = holesByKey(B);
  A.pos = { x: 10, y: 0, z: 0 };                     // панель уже сдвинута
  const panels = moveFurniture(root, furn, { x: 10, y: 0, z: 0 });
  assert.deepEqual(panels.map((p) => p.uid).sort(), [A.uid, B.uid], 'затронуты обе панели крепежа');
  assertNear(F1.pos.x, 60, 1e-6, 'крепёж на двух панелях');
  assertNear(F4.pos.x, 110, 1e-6, 'одиночный крепёж');
  assertNear(S.pos.x, 10, 1e-6, 'схема сдвинулась РОВНО на дельту (не дважды)');
  assertNear(F3.pos.x, 150, 1e-6, 'локальная позиция крепежа внутри схемы не менялась');
  assertSameHoles(beforeA, holesByKey(A), 0.001);      // в ЛСК панели присадка та же
  const afterB = holesByKey(B);
  assertNear(afterB[String(F1.uid) + ':1'].x, beforeB[String(F1.uid) + ':1'].x + 10, 0.001,
    'отверстие на второй панели пересчитано по новой рамке крепежа');
  assert.equal(A.panel.holes.every((h) => !h._health || h._health.status === 'ok'), true);
});

test('поворот панели: фурнитура поворачивается, присадка остаётся на месте в ЛСК панели', () => {
  const { root, A, F1, S, F3 } = buildModel();
  const furn = panelFurniture(root, A);
  const beforeA = holesByKey(A);
  const pivot = [100, 100, 0];
  const plan = planNodeRotate(root, { uid: A.uid, axis: 2, angle: Math.PI / 2, pivot, axisDir: [0, 0, 1] });
  assert.ok(plan, 'план поворота панели');
  // как в main: кватернион плана нормируется, фурнитуре отдаётся точная дельта
  const qFrom = unitQuat([0, 0, 0, 1]);
  const qTo = unitQuat(plan.quat);
  A.pos = { ...plan.pos };
  A.quat = { x: qTo[0], y: qTo[1], z: qTo[2], w: qTo[3] };
  const panels = rotateFurniture(root, furn, { pivot, quat: quatDelta(qFrom, qTo) });
  assert.ok(panels.some((p) => p.uid === A.uid), 'панель пересобрана с новой присадкой');
  // (50,50) вокруг (100,100) на +90° → (150,50); схема (0,0) → (200,0)
  assertNear(F1.pos.x, 150, 1e-6, 'крепёж повёрнут: X');
  assertNear(F1.pos.y, 50, 1e-6, 'крепёж повёрнут: Y');
  assertNear(S.pos.x, 200, 1e-6, 'схема повернулась вместе с панелью: X');
  assertNear(S.pos.y, 0, 1e-6, 'схема повернулась вместе с панелью: Y');
  assertNear(F3.pos.x, 150, 1e-6, 'крепеж внутри схемы остался локально на месте');
  assertSameHoles(beforeA, holesByKey(A), 1e-6);
});

test('откат переноса возвращает рамки фурнитуры из снимка', () => {
  const { root, A, F1, S } = buildModel();
  const furn = panelFurniture(root, A);
  const beforeA = holesByKey(A);
  A.pos = { x: 10, y: 0, z: 0 };
  moveFurniture(root, furn, { x: 10, y: 0, z: 0 });
  restorePanelFurniture(furn);
  assertNear(F1.pos.x, 50, 1e-6, 'крепёж вернулся');
  assertNear(S.pos.x, 0, 1e-6, 'схема вернулась');
  assertSameHoles(beforeA, holesByKey(A), 0.001);
});

test('выделение нескольких панелей: фурнитура не двигается дважды', () => {
  const { root, A, F1, F3, F4, S } = buildModel();
  const furn = furnitureOfNodes(root, [A, S]);
  assert.deepEqual(furn.frames.map((f) => String(f.node.uid)).sort(), [String(F1.uid), String(F4.uid)].sort(),
    'схема выделена сама — её крепёж ею и двигается (в кадрах его нет)');
  A.pos = { x: 5, y: 0, z: 0 };
  S.pos = { x: 5, y: 0, z: 0 };
  const panels = moveFurniture(root, furn, { x: 5, y: 0, z: 0 });
  assertNear(F1.pos.x, 55, 1e-6);
  assertNear(F3.pos.x, 150, 1e-6);
  assert.ok(panels.length >= 1);
});

test('крепёж внутри панели едет с ней как ребёнок — отдельно не двигаем', () => {
  const A = panel(10, { x: 0, y: 0, z: 0 });
  const child = fastener(25, { x: 20, y: 20, z: 16 }, [[0, 0, 0]]);
  A.children = [child];
  const root = node({ type: 'model', uid: 1, children: [A] });
  redrillFastener(root, 25);
  assert.equal((A.panel.holes || []).length, 1);
  assert.equal(furnitureOfNodes(root, [A]).frames.length, 0);
});

test('клик по отверстию в 3D выбирает владельца-крепёж, а не отверстие', () => {
  const { root, A, F1 } = buildModel();
  const linked = A.panel.holes.findIndex((h) => String(h.fast) === String(F1.uid));
  const t = holePickTarget(root, A, linked);
  assert.equal(t.kind, 'fastener');
  assert.equal(String(t.uid), String(F1.uid));
  assert.equal(t.node.type, 'fastener');
  // свободное отверстие (fast нет) остаётся самостоятельным
  A.panel.holes.push({ x: 20, y: 20, z: 16, d: 6, depth: 10, r: 3, mode: 2 });
  assert.equal(holePickTarget(root, A, A.panel.holes.length - 1).kind, 'hole');
  // битая ссылка: отдельного выбора отверстия тоже нет
  A.panel.holes.push({ x: 30, y: 30, z: 16, d: 6, depth: 10, r: 3, mode: 2, fast: 9999 });
  assert.equal(holePickTarget(root, A, A.panel.holes.length - 1).kind, 'none');
});

test('структура: отверстия не отдельные узлы — только панель и её фурнитура', async () => {
  let dom = null;
  try { const { parseHTML } = await import('linkedom'); dom = parseHTML('<!doctype html><html><head></head><body></body></html>'); } catch { return; }
  global.document = dom.document;
  global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { root, A, F1 } = buildModel();
  const cont = dom.document.createElement('div');
  const findNode = (uid) => {
    let out = null;
    const walk = (n) => { if (String(n.uid) === String(uid)) out = n; for (const c of n.children || []) walk(c); };
    walk(root);
    return out;
  };
  renderTree(root, cont, { findNode, onSelectMulti: () => {} }, new Set());
  const rows = [...cont.querySelectorAll('li.tnode')];
  const uids = rows.map((r) => String(r.dataset.uid)).filter(Boolean);
  const ids = new Set();
  const collect = (n) => { ids.add(String(n.uid)); for (const ch of n.children || []) collect(ch); };
  collect(root);
  for (const u of uids) assert.ok(ids.has(u), 'в структуре только узлы модели, не отверстия: ' + u);
  const labels = rows.map((r) => r.textContent);
  assert.ok(labels.some((t) => t.includes('Панель 10')), 'панель показана');
  assert.ok(labels.some((t) => t.includes('Крепёж 20')), 'крепёж показан');
  // корень не рисуется строкой: узлов-детей ровно столько же, сколько строк
  assert.equal(rows.length, ids.size - 1, 'строк ровно по числу узлов модели — отверстия не узлы');
});