/**
 * Юнит-тесты единого аллокатора ID размеров (nextDimId) и absence мёртвого
 * dimSelection в ui.js (чистка dim-домена из 2D-аудита, P2).
 *
 * nextDimId — единственный аллокатор ID размеров: max(existing ids) + 1.
 * Гарантирует уникальность после удаления размеров (дыры в ID не переиспользуются)
 * и при нестандартных ID (большие числа, пропуски).
 *
 * Запуск: node --test tools/sketch.dim-id.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createSketch, addPoint, addLine, addCircle } from '../src/sketch/model.js';
import { nextDimId, makeLinearDim, makeRadiusDim } from '../src/sketch/dims.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('nextDimId: пустой скетч → 1', () => {
  const sk = createSketch();
  assert.equal(nextDimId(sk), 1);
});

test('nextDimId: max+1 по существующим ID', () => {
  const sk = createSketch();
  sk.dims = [{ id: 1 }, { id: 2 }, { id: 5 }];
  assert.equal(nextDimId(sk), 6);
});

test('nextDimId: после удаления — дыра не переиспользуется', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  const c = addPoint(sk, 0, 50);
  addLine(sk, a, b);
  addLine(sk, a, c);
  const r1 = makeLinearDim(sk, a, b, { axis: 'x' });
  const r2 = makeLinearDim(sk, a, c, { axis: 'y' });
  assert.equal(r1.dim.id, 1);
  assert.equal(r2.dim.id, 2);
  // удаляем первый размер (id=1), остаётся id=2
  sk.dims = sk.dims.filter(d => d.id !== 1);
  assert.equal(nextDimId(sk), 3, 'новый ID = max+1 = 3, не 1');
});

test('nextDimId: нестандартные большие ID', () => {
  const sk = createSketch();
  sk.dims = [{ id: 1000 }, { id: 42 }];
  assert.equal(nextDimId(sk), 1001);
});

test('nextDimId: пропуски в ID не ломают аллокацию', () => {
  const sk = createSketch();
  sk.dims = [{ id: 3 }, { id: 7 }, { id: 100 }];
  assert.equal(nextDimId(sk), 101);
});

test('nextDimId: размер без id не ломает аллокацию', () => {
  const sk = createSketch();
  sk.dims = [{ id: 5 }, {}];
  assert.equal(nextDimId(sk), 6);
});

test('nextDimId: makeLinearDim использует nextDimId', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 100, 0);
  const c = addPoint(sk, 0, 50);
  addLine(sk, a, b);
  addLine(sk, a, c);
  const r1 = makeLinearDim(sk, a, b, { axis: 'x' });
  const r2 = makeLinearDim(sk, a, c, { axis: 'y' });
  assert.equal(r1.dim.id, 1);
  assert.equal(r2.dim.id, 2);
  // удаляем r1, следующий будет 3 (не 1)
  sk.dims = sk.dims.filter(d => d.id !== 1);
  const r3 = makeLinearDim(sk, a, b, { axis: 'x' });
  assert.equal(r3.dim.id, 3, 'ID не переиспользуется после удаления');
});

test('nextDimId: makeRadiusDim использует nextDimId', () => {
  const sk = createSketch();
  const c = addPoint(sk, 0, 0);
  const e = addCircle(sk, c, 10);
  const r1 = makeRadiusDim(sk, e, { kind: 'radius' });
  assert.equal(r1.dim.id, 1);
});

test('ui.js: dimSelection отсутствует (мёртвый код удалён)', () => {
  const src = readFileSync(join(__dirname, '../src/sketch/ui.js'), 'utf8');
  assert.ok(!src.includes('dimSelection'), 'dimSelection не должен присутствовать в ui.js');
});

test('ui.js: autoDim использует nextDimId, не sk.dims.length+1', () => {
  const src = readFileSync(join(__dirname, '../src/sketch/ui.js'), 'utf8');
  // autoDim должен использовать nextDimId(sk)
  const autoDimBody = src.match(/function autoDim\(pa, pb\) \{[\s\S]*?\n  \}/);
  assert.ok(autoDimBody, 'autoDim найден');
  assert.ok(autoDimBody[0].includes('nextDimId(sk)'), 'autoDim использует nextDimId');
  assert.ok(!autoDimBody[0].includes('sk.dims.length + 1'), 'autoDim не использует sk.dims.length+1');
});
