import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { rubberLinear, rubberAngular, clipSegment, inBox } from '../src/sketch/rubber.js';
import { addXLine, parallelLines, normalLine, bisectors, deleteAux, lineOf, intersectLines } from '../src/sketch/construct.js';

/* ===================== резиновая нить ===================== */

function rectSketch(x0, y0, x1, y1) {
  const sk = M.createSketch();
  const ids = [];
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => M.addPoint(sk, x, y));
  for (let i = 0; i < 4; i++) {
    ids.push(M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0 }));
  }
  return { sk, ids };
}

test('резиновая нить: отрезок окна (Liang–Barsky)', () => {
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  const iv = clipSegment({ x: -5, y: 5 }, { x: 15, y: 5 }, box);
  assert.ok(iv);
  assert.ok(Math.abs(iv[0] - 0.25) < 1e-9);
  assert.ok(Math.abs(iv[1] - 0.75) < 1e-9);
  assert.equal(clipSegment({ x: 20, y: 20 }, { x: 30, y: 30 }, box), null);
});

test('резиновая нить: фрагмент кромки смещается, контур замыкается', () => {
  const { sk, ids } = rectSketch(0, 0, 100, 100);
  const before = sk.entities.length;
  // окно захватывает середину левой кромки (x=0, y от 30 до 70)
  const res = rubberLinear(sk, { x0: -10, y0: 30, x1: 5, y1: 70 }, { x: 20, y: 0 }, ids);
  assert.equal(res.ok, true);
  assert.equal(res.changed, 1, 'изменена одна кромка');
  assert.ok(sk.entities.length > before, 'появились соединительные отрезки');
  // смещённый фрагмент: точка (0,50) → (20,50)
  const hasMoved = sk.entities.some(e => {
    if (e.type !== 'line') return false;
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    return Math.abs(a.x - 20) < 1e-6 && Math.abs(b.x - 20) < 1e-6
      && Math.abs(Math.min(a.y, b.y) - 30) < 1e-6 && Math.abs(Math.max(a.y, b.y) - 70) < 1e-6;
  });
  assert.ok(hasMoved, 'фрагмент смещён на 20 мм по X');
});

test('резиновая нить: соединительные отрезки ведут от кромки к смещённому фрагменту', () => {
  const { sk, ids } = rectSketch(0, 0, 100, 100);
  rubberLinear(sk, { x0: -10, y0: 30, x1: 5, y1: 70 }, { x: 20, y: 0 }, ids);
  const conn = sk.entities.filter(e => e.type === 'line').map(e => ({
    a: M.pointOf(sk, e.p1), b: M.pointOf(sk, e.p2)
  })).filter(p => p.a && p.b);
  const isConn = p => (Math.abs(p.a.x) < 1e-6 && Math.abs(p.b.x - 20) < 1e-6)
    || (Math.abs(p.b.x) < 1e-6 && Math.abs(p.a.x - 20) < 1e-6);
  assert.ok(conn.some(isConn), 'есть соединительный отрезок');
});

test('резиновая нить: нулевое смещение — отказ', () => {
  const { sk, ids } = rectSketch(0, 0, 100, 100);
  const res = rubberLinear(sk, { x0: -10, y0: 30, x1: 5, y1: 70 }, { x: 0, y: 0 }, ids);
  assert.equal(res.ok, false);
});

test('резиновая нить: угловая — фрагмент поворачивается вокруг центра', () => {
  const { sk, ids } = rectSketch(0, 0, 100, 100);
  const res = rubberAngular(sk, { x0: -10, y0: 30, x1: 5, y1: 70 }, { x: 0, y: 50 }, 90, ids);
  assert.equal(res.ok, true);
  assert.ok(res.changed >= 1);
  const arcs = sk.entities.filter(e => e.type === 'arc');
  assert.ok(arcs.length >= 2, 'соединительные дуги (как в БАЗИС)');
});

/* ===================== вспомогательные построения ===================== */

test('построения: бесконечная прямая — точка и направление', () => {
  const sk = M.createSketch();
  const id = addXLine(sk, { x: 10, y: 20 }, 3, 4);
  assert.ok(id);
  const e = M.entityOf(sk, id);
  assert.equal(e.type, 'xline');
  assert.ok(Math.abs(e.x - 0.6) < 1e-9 && Math.abs(e.y - 0.8) < 1e-9, 'вектор единичный');
  assert.equal(e.meta.aux, true, 'помечена как вспомогательная');
});

test('построения: параллельная через точку', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const lid = M.addLine(sk, a, b, { loop: 0 });
  const ids = parallelLines(sk, M.entityOf(sk, lid), { x: 50, y: 30 });
  assert.equal(ids.length, 1);
  const e = M.entityOf(sk, ids[0]);
  const p = M.pointOf(sk, e.p1);
  assert.ok(Math.abs(p.x - 50) < 1e-9 && Math.abs(p.y - 30) < 1e-9, 'проходит через точку');
  assert.ok(Math.abs(e.y) < 1e-9, 'направление параллельно исходному');
});

test('построения: параллельная на расстоянии L — две прямые по обе стороны', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const lid = M.addLine(sk, a, b, { loop: 0 });
  const ids = parallelLines(sk, M.entityOf(sk, lid), { x: 50, y: 0 }, 10);
  assert.equal(ids.length, 2, 'две прямые');
  const ys = ids.map(i => M.pointOf(sk, M.entityOf(sk, i).p1).y).sort((a2, b2) => a2 - b2);
  assert.ok(Math.abs(ys[0] + 10) < 1e-9 && Math.abs(ys[1] - 10) < 1e-9, 'по обе стороны ±10 мм');
});

test('построения: нормаль перпендикулярна элементу', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const lid = M.addLine(sk, a, b, { loop: 0 });
  const ids = normalLine(sk, M.entityOf(sk, lid), { x: 50, y: 30 });
  assert.equal(ids.length, 1);
  const e = M.entityOf(sk, ids[0]);
  assert.ok(Math.abs(e.x) < 1e-9 && Math.abs(Math.abs(e.y) - 1) < 1e-9, 'перпендикуляр по вертикали');
});

test('построения: биссектриса угла — две взаимно перпендикулярные прямые', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const c = M.addPoint(sk, 0, 0), d = M.addPoint(sk, 0, 100);
  const l1 = M.addLine(sk, a, b, { loop: 0 });
  const l2 = M.addLine(sk, c, d, { loop: 0 });
  const ids = bisectors(sk, M.entityOf(sk, l1), M.entityOf(sk, l2));
  assert.equal(ids.length, 2, 'две биссектрисы');
  const e1 = M.entityOf(sk, ids[0]), e2 = M.entityOf(sk, ids[1]);
  const dot = e1.x * e2.x + e1.y * e2.y;
  assert.ok(Math.abs(dot) < 1e-9, 'биссектрисы перпендикулярны');
  const p1 = M.pointOf(sk, e1.p1), p2 = M.pointOf(sk, e2.p1);
  assert.ok(Math.abs(p1.x) < 1e-9 && Math.abs(p1.y) < 1e-9, 'проходят через вершину угла');
  assert.ok(Math.abs(p2.x) < 1e-9 && Math.abs(p2.y) < 1e-9);
});

test('построения: пересечение прямых', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const c = M.addPoint(sk, 50, -50), d = M.addPoint(sk, 50, 50);
  const l1 = M.addLine(sk, a, b, { loop: 0 });
  const l2 = M.addLine(sk, c, d, { loop: 0 });
  const p = intersectLines(lineOf(sk, M.entityOf(sk, l1)), lineOf(sk, M.entityOf(sk, l2)));
  assert.ok(p);
  assert.ok(Math.abs(p.x - 50) < 1e-9 && Math.abs(p.y) < 1e-9);
});

test('построения: удаление вспомогательной геометрии', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  addXLine(sk, { x: 0, y: 0 }, 1, 1);
  addXLine(sk, { x: 5, y: 5 }, 0, 1);
  assert.equal(deleteAux(sk), 2, 'удалены обе вспомогательные прямые');
  assert.equal(sk.entities.length, 1, 'профиль не тронут');
});

test('построения: точка в прямоугольнике', () => {
  assert.equal(inBox({ x: 5, y: 5 }, { x0: 0, y0: 0, x1: 10, y1: 10 }), true);
  assert.equal(inBox({ x: 15, y: 5 }, { x0: 0, y0: 0, x1: 10, y1: 10 }), false);
});

test('построения: от бесконечной прямой — параллельная, нормаль и биссектриса', () => {
  const sk = M.createSketch();
  const xid = addXLine(sk, { x: 0, y: 0 }, 1, 0);            // горизонтальная
  const xe = M.entityOf(sk, xid);
  const l = lineOf(sk, xe);
  assert.ok(l, 'прямая распознаётся как источник построений');
  assert.ok(Math.abs(l.d.x - 1) < 1e-9 && Math.abs(l.d.y) < 1e-9, 'направление совпадает');

  const par = parallelLines(sk, xe, { x: 0, y: 40 });
  assert.equal(par.length, 1);
  const pe = M.entityOf(sk, par[0]);
  assert.ok(Math.abs(pe.y) < 1e-9, 'параллельная горизонтальна');
  assert.ok(Math.abs(M.pointOf(sk, pe.p1).y - 40) < 1e-9, 'проходит через заданную точку');

  const nor = normalLine(sk, xe, { x: 0, y: 40 });
  assert.equal(nor.length, 1);
  const ne = M.entityOf(sk, nor[0]);
  assert.ok(Math.abs(ne.x) < 1e-9 && Math.abs(Math.abs(ne.y) - 1) < 1e-9, 'нормаль вертикальна');

  const vid = addXLine(sk, { x: 0, y: 0 }, 0, 1);            // вертикальная
  const bis = bisectors(sk, xe, M.entityOf(sk, vid));
  assert.equal(bis.length, 2, 'две биссектрисы');
  const b1 = M.entityOf(sk, bis[0]), b2 = M.entityOf(sk, bis[1]);
  assert.ok(Math.abs(b1.x * b2.x + b1.y * b2.y) < 1e-9, 'биссектрисы перпендикулярны');
});
