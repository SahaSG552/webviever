import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { selectInBox, applyBoxSelection, inRect, segIntersect, entityHitsBox } from '../src/sketch/select.js';

function sk2() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);      // нижняя кромка
  const c = M.addPoint(sk, 100, 100), d = M.addPoint(sk, 0, 100); // верхняя кромка
  const e = M.addPoint(sk, 200, 0), f = M.addPoint(sk, 200, 50);  // отдельный отрезок
  const ids = {
    bottom: M.addLine(sk, a, b, { loop: 0 }),
    top: M.addLine(sk, c, d, { loop: 0 }),
    far: M.addLine(sk, e, f, { loop: 0 })
  };
  return { sk, ids };
}

test('выделение: точка в прямоугольнике', () => {
  assert.equal(inRect({ x: 5, y: 5 }, { x0: 0, y0: 0, x1: 10, y1: 10 }), true);
  assert.equal(inRect({ x: 15, y: 5 }, { x0: 0, y0: 0, x1: 10, y1: 10 }), false);
});

test('выделение: пересечение отрезков', () => {
  assert.equal(segIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 }, { x: 5, y: 5 }), true);
  assert.equal(segIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 }), false);
});

test('выделение рамкой «в окне» — только целиком попавшие', () => {
  const { sk, ids } = sk2();
  const box = { x0: -10, y0: -10, x1: 150, y1: 10 };
  const sel = selectInBox(sk, box, 'window');
  assert.ok(sel.has(ids.bottom), 'нижняя кромка выбрана');
  assert.ok(!sel.has(ids.top), 'верхняя кромка не выбрана');
  assert.ok(!sel.has(ids.far), 'дальний отрезок не выбран');
});

test('выделение рамкой «через» — попадают и пересекающие', () => {
  const { sk, ids } = sk2();
  // рамка накрывает верхнюю кромку частично? нет — накрывает полностью,
  // но «через» берёт и элементы, пересекающие рамку
  const box = { x0: -10, y0: -10, x1: 150, y1: 10 };
  const win = selectInBox(sk, box, 'window');
  const cross = selectInBox(sk, { x0: 90, y0: -20, x1: 210, y1: 20 }, 'crossing');
  assert.ok(cross.has(ids.bottom), 'нижняя кромка пересекает рамку');
  assert.ok(cross.has(ids.far), 'дальний отрезок пересекает рамку');
  assert.ok(!cross.has(ids.top), 'верхняя кромка не пересекает');
  assert.ok(win.size >= 1);
});

test('выделение: Shift добавляет, Ctrl снимает, обычное — заменяет', () => {
  const ids = new Set([1, 2]);
  applyBoxSelection(ids, new Set([3]), 'add');
  assert.deepEqual([...ids].sort(), [1, 2, 3]);
  applyBoxSelection(ids, new Set([1]), 'remove');
  assert.deepEqual([...ids].sort(), [2, 3]);
  const replaced = applyBoxSelection(ids, new Set([7]), 'replace');
  assert.deepEqual([...replaced], [7]);
});

test('выделение: бесконечная прямая — «в окне» не берётся, «через» берётся', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  const p = M.addPoint(sk, 50, 50);
  const xid = M.addXLine(sk, p, 1, 0, { aux: true });
  const box = { x0: -100, y0: -100, x1: 100, y1: 100 };
  const win = selectInBox(sk, box, 'window');
  assert.equal(win.size, 1, 'в окне — только отрезок (прямая не может быть целиком внутри)');
  const cross = selectInBox(sk, box, 'crossing');
  assert.ok(cross.has(xid), 'через — прямая пересекает рамку');
  const away = selectInBox(sk, { x0: 500, y0: 500, x1: 600, y1: 600 }, 'crossing');
  assert.ok(!away.has(xid), 'прямая вне рамки не выбрана');
});

test('выделение: элемент пересекает рамку ребром', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b, { loop: 0 });
  const box = { x0: 40, y0: -10, x1: 60, y1: 10 };
  assert.equal(entityHitsBox(sk, M.entityOf(sk, id), box), true);
  const sel = selectInBox(sk, box, 'crossing');
  assert.ok(sel.has(id));
});

/* ---- итерация 13: «через» справа налево и нормализация рамки ---- */

test('рамка «через» справа налево берёт и то, что целиком внутри рамки', () => {
  const { sk, ids } = sk2();
  // рамка протянута справа налево: углы приходят в обратном порядке
  const box = { x0: 150, y0: -10, x1: -10, y1: 10 };
  const cross = selectInBox(sk, box, 'crossing');
  assert.ok(cross.has(ids.bottom), 'нижняя кромка целиком внутри рамки — выбрана');
  assert.ok(!cross.has(ids.top), 'верхняя кромка вне рамки — не выбрана');
  assert.ok(!cross.has(ids.far), 'дальний отрезок вне рамки — не выбран');
});

test('рамка «в окне»: углы в любом порядке дают тот же результат', () => {
  const { sk, ids } = sk2();
  const sel = selectInBox(sk, { x0: 150, y0: -10, x1: -10, y1: 10 }, 'window');
  assert.ok(sel.has(ids.bottom), 'нижняя кромка целиком внутри — выбрана');
  assert.ok(!sel.has(ids.top));
  assert.ok(!sel.has(ids.far));
});

test('выделение: дуга — «в окне» по габариту дуги, а не окружности', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0), p2 = M.addPoint(sk, 0, 50);
  const arc = M.addArc(sk, c, p1, p2, 50, true, { loop: 0 });
  // дуга — четверть окружности: её габарит 50×50, а не 100×100
  const tight = selectInBox(sk, { x0: -1, y0: -1, x1: 51, y1: 51 }, 'window');
  assert.ok(tight.has(arc), 'дуга по габариту дуги выбрана');
  const partial = selectInBox(sk, { x0: -10, y0: -10, x1: 10, y1: 60 }, 'window');
  assert.ok(!partial.has(arc), 'дуга, выходящая за рамку, не выбрана');
});

test('выделение: эллипс и сплайн выбираются рамкой', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 50, 50);
  const el = M.addEllipse(sk, c, 20, 10, 0, { loop: 0 });
  const p1 = M.addPoint(sk, 0, 0), p2 = M.addPoint(sk, 100, 0);
  const sp = M.addSpline(sk, [p1, p2], false, { loop: 0 });
  const sel = selectInBox(sk, { x0: -10, y0: -10, x1: 200, y1: 200 }, 'window');
  assert.ok(sel.has(el), 'эллипс выбран');
  assert.ok(sel.has(sp), 'сплайн выбран');
});
