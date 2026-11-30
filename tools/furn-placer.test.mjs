// tools/furn-placer.test.mjs — интерактивная установка фурнитуры (F1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { placementFromFaces, createFurnPlacer } from '../src/furn/placer.js';

test('F1: placement — позиция = точка клика, +Z вдоль нормали грани', () => {
  const pl = placementFromFaces([
    { point: { x: 100, y: 200, z: 300 }, normal: { x: 0, y: 0, z: 1 } },
  ]);
  assert.deepEqual(pl.pos, { x: 100, y: 200, z: 300 });
  // нормаль +Z → единичный кватернион
  assert.deepEqual(pl.quat.map(v => Math.round(v * 1e6)), [0, 0, 0, 1e6]);
});

test('F1: нормаль -Y → кватернион поворота на 90° вокруг X', () => {
  const pl = placementFromFaces([{ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: -1, z: 0 } }]);
  const [x, y, z, w] = pl.quat;
  assert.ok(Math.abs(Math.abs(w) - Math.SQRT1_2) < 1e-6, 'полуоборот: w=±√2/2');
  assert.ok(Math.abs(Math.abs(x) - Math.SQRT1_2) < 1e-6, 'ось X');
  assert.ok(Math.abs(y) < 1e-6 && Math.abs(z) < 1e-6);
});

test('F1: без нормали — +Z по умолчанию; без клика — null', () => {
  const pl = placementFromFaces([{ point: { x: 1, y: 2, z: 3 } }]);
  assert.deepEqual(pl.quat.map(v => Math.round(v * 1e6)), [0, 0, 0, 1e6]);
  assert.equal(placementFromFaces([]), null);
  assert.equal(placementFromFaces(null), null);
});

function fakePickFactory(hits) {
  // hits: очередь ответов pick (по кликам/ховерам)
  let i = 0;
  return () => hits[Math.min(i++, hits.length - 1)] ?? null;
}

test('F1: одиночная фурнитура — один клик сразу вызывает install', async () => {
  const calls = [];
  const pick = fakePickFactory([
    { point: { x: 10, y: 0, z: 0 }, node: { uid: 1 }, face: { normal: { x: 0, y: 0, z: 1 } } },
  ]);
  const p = createFurnPlacer({
    pick,
    install: (picks, placement) => { calls.push({ picks, placement }); return { ok: true }; },
    addToScene: () => {},
  });
  p.begin({ name: 'Конфирмат' }, {}, false);
  assert.ok(p.active());
  const res = p.click(100, 100);
  assert.equal(calls.length, 1, 'install вызван после первого клика');
  assert.equal(res && res.ok, true);
  assert.ok(!p.active(), 'режим закрыт');
});

test('F1: парная фурнитура — два клика, режим продолжается (F2 multi)', () => {
  const calls = [];
  let i = 0;
  const pts = [
    { x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 10, y: 0, z: 0 },
  ];
  const pick = () => ({ point: pts[Math.min(i, pts.length - 1)], node: { uid: 1 + i++ }, face: { normal: { x: 0, y: 0, z: 1 } } });
  const p = createFurnPlacer({
    pick,
    install: (picks) => { calls.push(picks); return { ok: true }; },
    addToScene: () => {},
  });
  p.begin({ name: 'Петля' }, {}, true);   // paired → multi
  assert.ok(p.click(1, 1) === null, 'первый клик — ждём ответную грань');
  p.click(2, 2);
  assert.equal(calls.length, 1, 'первая установка');
  assert.equal(calls[0].length, 2);
  assert.ok(p.active(), 'F2: режим продолжается для следующей панели');
  p.click(3, 3);
  assert.equal(calls.length, 2, 'вторая установка — панель 1 та же');
  assert.equal(calls[1][0].node.uid, calls[0][0].node.uid, 'панель 1 фиксирована');
  assert.equal(calls[1].length, 2);
  p.cancel();
  assert.ok(!p.active());
});

test('F1: клик мимо модели не завершает и не падает; cancel() отменяет', () => {
  const calls = [];
  const pick = fakePickFactory([null, { point: { x: 1, y: 1, z: 1 }, face: { normal: { x: 0, y: 1, z: 0 } } }]);
  const p = createFurnPlacer({
    pick,
    install: (picks) => { calls.push(picks); return { ok: true }; },
    addToScene: () => {},
  });
  p.begin({ name: 'Шкант' }, {}, false);
  assert.ok(p.click(5, 5) === null, 'мимо — ждём дальше');
  assert.ok(p.active());
  // Esc в браузере зовёт cancel() (обработчик keydown, в node без DOM — guard)
  p.cancel();
  assert.ok(!p.active(), 'cancel отменяет');
  assert.equal(calls.length, 0);
});
