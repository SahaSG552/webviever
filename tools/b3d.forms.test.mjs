// tools/b3d.forms.test.mjs — каталог сверления в боевых файлах: схема Holes/Recurse.
//
// В реальных .b3d запись формы несёт Holes (имя, строка) и Recurse (ключ, int32),
// а не Model/DateTime; глубина лежит в Color (Depth = −радиус). Здесь крепёж
// ссылается на форму полем Recurse — раньше его искали только как DateTime,
// поэтому связи не было ни у одного крепежа.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isFormRecord, formInfo, ensureForm, applyFastenerForm,
} from '../src/b3d/forms.js';

const r = (name, type, v, kids) => (kids ? { name, type, v, kids } : { name, type, v });
const kid = (rec, name) => ((rec && rec.kids) || []).find((k) => k.name === name) || null;

/** Объект Trans-детали: 8 чисел по порядку (x,y,z, флаги×3, r, depth). */
const part = (vals) => r('Objs', 0, null, vals.map((v, i) => r('F' + i, 5, v)));

/** Форма в реальной схеме: имя Holes, ключ Recurse, глубина Color, радиус Fixed/Undo. */
function form(name = '3x1', key = 1001, rad = 1.5, depth = 8, vals = [0, 0, 0, 0, 0, 1, 1.5, 8]) {
  return r('F' + key, 0, null, [
    r('Holes', 6, name),
    r('Recurse', 4, key),
    r('Fixed', 5, -rad),
    r('Undo', 5, rad),
    r('Color', 5, depth),
    r('Depth', 5, -rad),
    r('Trans', 0, null, [part(vals)]),
  ]);
}
const catalogOf = (...forms) => r('Catalog', 0, null, forms);

test('isFormRecord: реальная схема Holes+Recurse+Undo', () => {
  assert.equal(isFormRecord(form()), true, 'форма из боевого файла');
  assert.equal(isFormRecord(r('F0', 0, null, [
    r('Holes', 6, '3x1'), r('Recurse', 4, 5),
  ])), false, 'без Undo/Color — не форма (похоже на крепёж)');
  assert.equal(isFormRecord({ name: 'x', type: 5, v: 1 }), false, 'не запись type 0');
});

test('formInfo: ключ Recurse, имя Holes, глубина Color (не Depth=−r)', () => {
  const info = formInfo(form('3x1', 1001, 1.5, 8));
  assert.deepEqual(info, { key: 1001, name: '3x1', r: 1.5, depth: 8 });
  // Depth = −r: если читать глубину из него, получили бы 1.5 вместо 8.
  assert.notEqual(info.depth, 1.5);
});

test('ensureForm: новая форма пишется в схеме Recurse', () => {
  const cat = catalogOf(form('3x1', 1001));
  const key = ensureForm(cat, { name: 'Петля 35', r: 17.5, depth: 12.5 });
  assert.ok(key > 0, 'ключ выдан');
  const created = cat.kids.find((k) => k.name === 'F' + key);
  assert.ok(created, 'запись формы добавлена в каталог');
  assert.equal(kid(created, 'Holes').v, 'Петля 35', 'имя — в Holes');
  assert.equal(kid(created, 'Recurse').v, key, 'ключ — в Recurse');
  assert.equal(kid(created, 'Color').v, 12.5, 'глубина — в Color');
  assert.equal(kid(created, 'Fixed').v, -17.5, 'радиус — в Fixed');
  assert.equal(kid(created, 'Undo').v, 17.5, 'радиус — в Undo');
  assert.equal(kid(created, 'Depth').v, -17.5, 'Depth = −радиус');
  assert.equal(kid(created, 'DateTime'), null, 'DateTime в реальной схеме нет');
});

test('applyFastenerForm: крепёж находит форму по Recurse', () => {
  const cat = catalogOf(form('3x1', 1001));
  const fast = r('F7', 0, null, [r('Holes', 6, '3x1'), r('Recurse', 4, 7)]);
  // Деталь Trans: x,y,z, флаги (ось Z), r, depth — сверление вдоль Z.
  const node = { name: '3x1', fast: { drill: [{ r: 1.5, depth: 8, axis: 2, sign: 1 }] } };
  const key = applyFastenerForm(fast, node, cat);
  assert.equal(key, 1001, 'ключ существующей формы');
  assert.equal(kid(fast, 'Recurse').v, 1001, 'ссылка записана в Recurse');
  assert.equal(cat.kids.length, 1, 'дубль формы не создан');
});
