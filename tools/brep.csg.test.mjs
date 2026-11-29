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

// --- вложенные CSG-операнды (класс 1004 в 1004, §L13 unknown-log) ---

test('csg nested: cut внутри cut — вложенная булева как операнд', () => {
  // база [0..100]³; вложенный cut: бокс [50..150]³ минус бокс [100..150]³ =
  // [50..100]³ — целиком внутри базы; вычитание даёт половину
  const nested = {
    csgType: 0,
    ops: [op(100, translate(50, 0, 0)), op(100, translate(100, 0, 0))],
  };
  const r = buildCsg(0, [op(100), { nested, matrix: undefined }]);
  const expect = 100 ** 3 - 50 * 100 * 100;
  assert.ok(Math.abs(r.volume - expect) < 1, 'объём cut с вложенным cut: ' + r.volume);
  assert.equal(r.valid, true);
  assert.equal(r.opFails.length, 0);
});

test('csg nested: matrix вложенного операнда кладёт тело в СК родителя', () => {
  // тот же вложенный cut, но сдвинут матрицей на X=+60 → вырезается
  // из базы [60..100] (пересечение с базой) → объём меньше, чем без сдвига
  const nested = {
    csgType: 0,
    ops: [op(100, translate(50, 0, 0)), op(100, translate(100, 0, 0))],
  };
  const r = buildCsg(0, [op(100), { nested, matrix: Array.from(translate(60, 0, 0)) }]);
  // тело вложенного: [110..160]³ → с базой не пересекается
  assert.ok(Math.abs(r.volume - 100 ** 3) < 1, 'сдвинутый вложенный не режет: ' + r.volume);
  const r2 = buildCsg(0, [op(100), { nested, matrix: Array.from(translate(30, 0, 0)) }]);
  // тело вложенного: [80..130]³ → режет [80..100]: 20×100×100
  assert.ok(Math.abs(r2.volume - (100 ** 3 - 20 * 100 * 100)) < 1, 'сдвиг на 30 режет 20×100×100: ' + r2.volume);
});

test('csg nested: отказ вложенной булевы — операнд отбрасывается, не краш', () => {
  const brokenNested = { csgType: 1, ops: [op(100)] };   // <2 операндов внутри
  const r = buildCsg(1, [op(100), { nested: brokenNested }, op(100, translate(50, 0, 0))]);
  assert.ok(Math.abs(r.volume - 150 * 100 * 100) < 1, 'fuse мимо битого nested: ' + r.volume);
  assert.equal(r.opFails.length, 1);
});
