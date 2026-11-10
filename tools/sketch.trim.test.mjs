/**
 * Юнит-тесты итерации 31: «Обрезать/Продлить» — красная подсветка удаляемой
 * части (solidcraft/FluidCAD) и фантом продления.
 *
 * Запуск: node --test tools/sketch.trim.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSketch, addPoint, addLine } from '../src/sketch/model.js';
import { removedPartByBoundary, keptSpanByBoundary, extendPreview, trimByBoundary } from '../src/sketch/interactions.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Прямая (0;0)—(100;0) и граница x = 50. */
function scene() {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  const line = addLine(sk, a, b);
  const c1 = addPoint(sk, 50, -50), c2 = addPoint(sk, 50, 50);
  const boundary = addLine(sk, c1, c2);
  return { sk, line, boundary };
}

test('keptSpanByBoundary — остаётся часть, содержащая точку клика', () => {
  const { sk, line, boundary } = scene();
  const k = keptSpanByBoundary(sk, line, boundary, { x: 10, y: 0 });
  assert.ok(k, 'граница найдена');
  assert.ok(near(k.s0, 0, 1e-6), 'левая граница: ' + k.s0);
  assert.ok(near(k.s1, 0.5, 1e-6), 'правая граница: ' + k.s1);
  // клик справа от границы — остаётся правая часть
  const k2 = keptSpanByBoundary(sk, line, boundary, { x: 80, y: 0 });
  assert.ok(near(k2.s0, 0.5, 1e-6) && near(k2.s1, 1, 1e-6), 'остаётся [0.5;1]');
});

test('removedPartByBoundary — удаляемая часть (для красной подсветки)', () => {
  const { sk, line, boundary } = scene();
  const parts = removedPartByBoundary(sk, line, boundary, { x: 10, y: 0 });
  assert.equal(parts.length, 1, 'один удаляемый кусок');
  const xs = parts[0].map(p => p.x);
  assert.ok(near(Math.min(...xs), 50, 1e-3), 'удаляется от границы: ' + Math.min(...xs));
  assert.ok(near(Math.max(...xs), 100, 1e-3), 'удаляется до конца: ' + Math.max(...xs));
  // клик справа — удаляется левая часть
  const parts2 = removedPartByBoundary(sk, line, boundary, { x: 80, y: 0 });
  const xs2 = parts2[0].map(p => p.x);
  assert.ok(near(Math.min(...xs2), 0, 1e-3) && near(Math.max(...xs2), 50, 1e-3),
    'удаляется [0;50]: ' + Math.min(...xs2) + '..' + Math.max(...xs2));
});

test('removedPartByBoundary — обрезка по границе реально оставляет ту же часть', () => {
  const { sk, line, boundary } = scene();
  const out = trimByBoundary(sk, line, boundary, { x: 10, y: 0 });
  assert.ok(out, 'обрезка выполнена');
  const pts = new Map(out.points.map(p => [p.id, p]));
  // в результате остались обрезок И граница — берём тот, что горизонтальный
  const kept = out.entities
    .filter(x => x.type === 'line')
    .map(x => ({ x1: pts.get(x.p1).x, x2: pts.get(x.p2).x }))
    .find(p => Math.abs(p.x1 - p.x2) > 1e-6);
  assert.ok(kept, 'остался горизонтальный отрезок');
  const xs = [kept.x1, kept.x2].sort((u, v) => u - v);
  assert.ok(near(xs[0], 0, 1e-3) && near(xs[1], 50, 1e-3),
    'осталась левая половина: ' + xs.join('..'));
});

test('removedPartByBoundary — нет пересечения с границей ⇒ пусто', () => {
  const { sk, line } = scene();
  const far = addLine(sk, addPoint(sk, 200, -50), addPoint(sk, 200, 50));
  assert.deepEqual(removedPartByBoundary(sk, line, far, { x: 10, y: 0 }), []);
});

test('extendPreview — фантом: конец растянется до границы', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 50, 0);
  const line = addLine(sk, a, b);
  const boundary = addLine(sk, addPoint(sk, 100, -50), addPoint(sk, 100, 50));
  const g = extendPreview(sk, line, 1, boundary);
  assert.ok(g, 'фантом построен');
  const ext = g.ext;
  assert.ok(near(ext[0].x, 50, 1e-6), 'продление начинается с текущего конца: ' + ext[0].x);
  assert.ok(near(ext[1].x, 100, 1e-6) && near(ext[1].y, 0, 1e-6),
    'продление доходит до границы: ' + ext[1].x + ',' + ext[1].y);
  // второго конца до границы дотянуть нельзя — пересечения в ту сторону нет
  assert.equal(extendPreview(sk, line, 0, boundary), null);
});

test('extendPreview — без пересечения фантома нет', () => {
  const sk = createSketch();
  const line = addLine(sk, addPoint(sk, 0, 0), addPoint(sk, 50, 0));
  const par = addLine(sk, addPoint(sk, 0, 20), addPoint(sk, 50, 20));   // параллельная
  assert.equal(extendPreview(sk, line, 1, par), null);
});

test('extendPreview — до границы за пределами отрезка (это и есть продление)', () => {
  const sk = createSketch();
  const line = addLine(sk, addPoint(sk, 0, 0), addPoint(sk, 50, 0));
  const far = addLine(sk, addPoint(sk, 200, -50), addPoint(sk, 200, 50));
  const g = extendPreview(sk, line, 1, far);
  assert.ok(g, 'фантом построен');
  assert.ok(near(g.ext[1].x, 200, 1e-6), 'конец дотягивается до границы: ' + g.ext[1].x);
});
