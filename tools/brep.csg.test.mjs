// Тесты CSG-булевых операций (Obj/1004) — src/brep-worker.js buildCsg.
// Запуск в node: wasm-движок грузится и без воркера; booleans детерминированы.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCsg } from '../src/brep-worker.js';

const RECT = [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
  { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
  { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 0, y: 100 } },
  { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } },
];

// column-major матрица переноса
const translate = (x, y, z) => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const op = (thick, matrix) => ({ elems: RECT, thick, matrix: matrix ? Array.from(matrix) : undefined });

test('csg fuse: два бокса с перекрытием — объём суммы минус общее', () => {
  // база [0..100]³, второй сдвинут на X=50 → объединение 150×100×100
  const r = buildCsg(1, [op(100), op(100, translate(50, 0, 0))]);
  assert.ok(r.tris.length >= 12, 'меш не пуст');
  assert.ok(Math.abs(r.volume - 150 * 100 * 100) < 1, 'объём fuse: ' + r.volume);
  assert.equal(r.valid, true);
});

test('csg cut: вычитание бокса уменьшает объём базы', () => {
  // второй бокс целиком внутри базы с запасом → вычитается 50×100×100
  const r = buildCsg(0, [op(100), op(100, translate(50, 0, 0))]);
  assert.ok(Math.abs(r.volume - (100 * 100 * 100 - 50 * 100 * 100)) < 1, 'объём cut: ' + r.volume);
  assert.equal(r.valid, true);
});

test('csg: отрицательная протяжка операнда направляется в −Z', () => {
  // база [0..100]³; операнд-«нож» ниже нуля не режет базу, выше — режет
  const no = buildCsg(0, [op(100), op(-50, translate(50, 0, 0))]);
  assert.ok(Math.abs(no.volume - 100 * 100 * 100) < 1, 'нож в −Z не режет: ' + no.volume);
  const yes = buildCsg(0, [op(100), op(50, translate(50, 0, 0))]);
  assert.ok(Math.abs(yes.volume - (100 * 100 * 100 - 50 * 100 * 50)) < 1, 'нож в +Z режет: ' + yes.volume);
});

test('csg: один операнд — честная ошибка, без вялого результата', () => {
  assert.throws(() => buildCsg(1, [op(100)]), /≥2 операндов/);
  assert.throws(() => buildCsg(1, []), /≥2 операндов/);
});

test('csg: битый операнд отбрасывается, остальные строятся', () => {
  // второй операнд с незамкнутым контуром — fuse вырождается в один операнд → ошибка,
  // но не краш; третий валидный спасает операцию
  const broken = { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }], thick: 10 };
  const r = buildCsg(1, [op(100), broken, op(100, translate(150, 0, 0))]);
  assert.ok(r.volume > 100 * 100 * 100, 'fuse с битым операндом: ' + r.volume);
  assert.equal(r.opFails.length, 1);
});
