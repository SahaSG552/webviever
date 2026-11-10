import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  autoDims, chainSegments, groupHoles, profileBox, visibleHoles,
  groupLabel, fmtAuto, dimLabelPos
} from '../src/sketch/autodim.js';

/** Панель 600×400 с отверстиями: скетч как в редакторе (профиль + отверстия). */
function makeSketch(holes = []) {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 600, 0),
    c = M.addPoint(sk, 600, 400), d = M.addPoint(sk, 0, 400);
  M.addLine(sk, a, b, { loop: 0 });
  M.addLine(sk, b, c, { loop: 0 });
  M.addLine(sk, c, d, { loop: 0 });
  M.addLine(sk, d, a, { loop: 0 });
  for (const h of holes) {
    M.addCircle(sk, M.addPoint(sk, h.x, h.y), h.d / 2, {
      role: 'hole', idx: h.idx || 0, side: h.side || 'top', kind: 'face',
      depth: h.depth != null ? h.depth : 10, d: h.d
    });
  }
  return sk;
}

const HOLE = (x, y, d = 8, depth = 12, side = 'top') => ({ x, y, d, depth, side });

/* ===================== габарит и видимость ===================== */

test('авторазмеры: габарит профиля берётся по контуру', () => {
  const sk = makeSketch([HOLE(100, 100)]);
  const box = profileBox(sk);
  assert.deepEqual([box.x0, box.y0, box.x1, box.y1], [0, 0, 600, 400]);
  assert.equal(box.w, 600);
  assert.equal(box.h, 400);
});

test('авторазмеры: отверстия другой стороны не попадают в чертёж', () => {
  const sk = makeSketch([HOLE(100, 100, 8, 12, 'top'), HOLE(200, 200, 8, 12, 'bottom')]);
  const top = visibleHoles(sk, 'top');
  assert.equal(top.length, 1);
  assert.equal(top[0].x, 100);
  const bottom = visibleHoles(sk, 'bottom');
  assert.equal(bottom.length, 1);
  assert.equal(bottom[0].x, 200);
});

/* ===================== группировка ===================== */

test('авторазмеры: отверстия группируются по виду крепежа (как в таблице БАЗИС)', () => {
  const holes = [
    { d: 8, depth: 12, side: 'top' }, { d: 8, depth: 12, side: 'top' },
    { d: 5, depth: 13, side: 'top' },
    { d: 8, depth: 12, side: 'bottom' }
  ];
  const g = groupHoles(holes);
  assert.equal(g.length, 3, 'лицевые, обратные и другой диаметр — разные группы');
  assert.equal(groupLabel(g[0]), '2отв ⌀8×12');
  assert.equal(groupLabel(g[1]), '1отв ⌀5×13');
  assert.equal(groupLabel(g[2]), '1отв ⌀8×12');
});

test('авторазмеры: сквозное отверстие — без глубины в подписи', () => {
  const g = groupHoles([{ d: 8, depth: null, side: 'both' }]);
  assert.equal(groupLabel(g[0]), '1отв ⌀8');
});

test('авторазмеры: торцевое отверстие помечается', () => {
  const g = groupHoles([{ d: 5, depth: 10, side: 'side' }]);
  assert.equal(groupLabel(g[0]), '1отв ⌀5×10 торец');
});

/* ===================== цепочки ===================== */

test('авторазмеры: цепочка идёт от края через отверстия и замыкается на край', () => {
  const sk = makeSketch([HOLE(100, 50), HOLE(100, 250)]);
  const box = profileBox(sk);
  const segs = chainSegments([{ x: 100, y: 50 }, { x: 100, y: 250 }], 'y', box, {});
  // от нижнего края (0) до 50, затем 50→250, затем 250→400 (замыкающее, справочное)
  assert.equal(segs.length, 3);
  assert.deepEqual(segs.map(s => Math.round(s.value)), [50, 200, 150]);
  assert.equal(segs[segs.length - 1].ref, true, 'замыкающее звено — справочный размер');
  assert.equal(segs[0].ref, false);
  // сумма звеньев = габарит
  const sum = segs.reduce((s, x) => s + x.value, 0);
  assert.ok(Math.abs(sum - box.h) < 1e-6);
});

test('авторазмеры: отверстие ровно на краю не даёт нулевого звена', () => {
  const sk = makeSketch([HOLE(0, 200), HOLE(100, 200)]);
  const box = profileBox(sk);
  const segs = chainSegments([{ x: 0, y: 200 }, { x: 100, y: 200 }], 'x', box, {});
  assert.ok(segs.every(s => s.value > 0.05), 'нулевых звеньев нет');
  assert.ok(Math.abs(segs.reduce((s, x) => s + x.value, 0) - box.w) < 1e-6);
});

test('авторазмеры: у отверстия на краю выносная линия идёт от края детали', () => {
  const sk = makeSketch([HOLE(150, 100)]);
  const box = profileBox(sk);
  const segs = chainSegments([{ x: 150, y: 100 }], 'x', box, {});
  assert.equal(segs.length, 2);
  // первое звено: от левого края (0) до отверстия (150), по высоте отверстия
  assert.equal(segs[0].a.x, 0);
  assert.equal(segs[0].a.y, 100);
  assert.equal(segs[0].b.x, 150);
  assert.equal(segs[0].b.y, 100);
});

/* ===================== сборка комплекта ===================== */

test('авторазмеры: цепочки к отверстиям и габаритные', () => {
  const sk = makeSketch([HOLE(100, 100), HOLE(100, 300)]);
  const r = autoDims(sk, { face: 'top' });
  const chains = r.dims.filter(d => d.kind === 'chain');
  const overall = r.dims.filter(d => d.kind === 'overall');
  assert.ok(chains.length >= 4, 'есть цепочки по X и Y');
  assert.equal(overall.length, 2, 'два габаритных размера');
  // габаритные — внешний уровень: ширина снизу, высота слева
  const w = overall.find(d => d.axis === 'x');
  const h = overall.find(d => d.axis === 'y');
  assert.equal(w.value, 600);
  assert.equal(h.value, 400);
  assert.equal(w.side, 'bottom');
  assert.equal(h.side, 'left');
  assert.ok(w.at < 0, 'габарит по ширине — ниже детали');
  assert.ok(h.at < 0, 'габарит по высоте — левее детали');
  // цепочки — ближе к детали, чем габаритные
  for (const c of chains) {
    if (c.axis === 'x') assert.ok(c.at > 400, 'цепочка по X — выше детали');
    if (c.axis === 'y') assert.ok(c.at > 600, 'цепочка по Y — правее детали');
  }
});

test('авторазмеры: каждая группа отверстий — своя цепочка и свой уровень', () => {
  const sk = makeSketch([
    HOLE(100, 100, 8, 12), HOLE(100, 300, 8, 12),
    HOLE(200, 150, 5, 13), HOLE(200, 250, 5, 13)
  ]);
  const r = autoDims(sk, { face: 'top' });
  const groups = new Set(r.dims.filter(d => d.kind === 'chain').map(d => d.group));
  assert.equal(groups.size, 2, 'две группы отверстий — две цепочки');
  const levels = new Set(r.dims.filter(d => d.kind === 'chain' && d.axis === 'x').map(d => d.level));
  assert.ok(levels.size >= 1);
});

test('авторазмеры: габаритные выключаются опцией', () => {
  const sk = makeSketch([HOLE(100, 100)]);
  const r = autoDims(sk, { face: 'top', overall: false });
  assert.equal(r.dims.filter(d => d.kind === 'overall').length, 0);
  assert.ok(r.dims.filter(d => d.kind === 'chain').length > 0);
});

test('авторазмеры: цепочки выключаются опцией', () => {
  const sk = makeSketch([HOLE(100, 100)]);
  const r = autoDims(sk, { face: 'top', chains: false });
  assert.equal(r.dims.filter(d => d.kind === 'chain').length, 0);
  assert.equal(r.dims.filter(d => d.kind === 'overall').length, 2);
});

test('авторазмеры: звёздочка ставится только на замыкающем звене', () => {
  const sk = makeSketch([HOLE(100, 100, 8, 12), HOLE(300, 100, 8, 12)]);
  const r = autoDims(sk, { face: 'top' });
  const chain = r.dims.filter(d => d.kind === 'chain' && d.axis === 'x' && d.level === 1);
  assert.ok(chain.length >= 3);
  assert.equal(chain.filter(d => d.ref).length, 1, 'ровно одно справочное звено');
  assert.ok(chain[chain.length - 1].ref, 'справочное — последнее');
  assert.ok(String(chain[chain.length - 1].text).endsWith('*'));
  assert.ok(!String(chain[0].text).endsWith('*'));
});

test('авторазмеры: без отверстий остаются только габаритные', () => {
  const sk = makeSketch([]);
  const r = autoDims(sk, { face: 'top' });
  assert.equal(r.dims.filter(d => d.kind === 'chain').length, 0);
  assert.equal(r.dims.filter(d => d.kind === 'overall').length, 2);
});

test('авторазмеры: пустой скетч не ломается', () => {
  const r = autoDims(M.createSketch(), { face: 'top' });
  assert.equal(r.dims.length, 0);
  assert.equal(r.box, null);
});

/* ===================== формат и позиция ===================== */

test('авторазмеры: формат числа — запятая, как в БАЗИС', () => {
  assert.equal(fmtAuto(87.5), '87,5');
  assert.equal(fmtAuto(31), '31');
  assert.equal(fmtAuto(0.30000000001), '0,3');
  assert.equal(fmtAuto(NaN), '—');
});

test('авторазмеры: позиция текста рядом с размерной линией', () => {
  const p = dimLabelPos({ axis: 'x', side: 'top', at: 410, a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, textGap: 4 });
  assert.equal(p.x, 50);
  assert.equal(p.y, 414);
  const q = dimLabelPos({ axis: 'y', side: 'right', at: 610, a: { x: 0, y: 0 }, b: { x: 0, y: 100 }, textGap: 4 });
  assert.equal(q.x, 614);
  assert.equal(q.y, 50);
});
