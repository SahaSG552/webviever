// tools/numexpr.test.mjs — математика в числовых полях свойств.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalNumericField, evalArith } from '../src/numexpr.js';

test('numexpr: абсолютные значения и выражения', () => {
  assert.equal(evalNumericField('58', 999), 58);
  assert.equal(evalNumericField('58+20', 999), 78);
  assert.equal(evalNumericField('=58+20', 999), 78);
  assert.equal(evalNumericField('20*2', 999), 40);
  assert.equal(evalNumericField('(58+20)/2', 999), 39);
  assert.equal(evalNumericField('10,5', 0), 10.5);
});

test('numexpr: относительные +20 / *1.5 / /2', () => {
  assert.equal(evalNumericField('+20', 58), 78, 'базовый сценарий: 58 +20 → 78');
  assert.equal(evalNumericField('*1.5', 100), 150);
  assert.equal(evalNumericField('/4', 100), 25);
  assert.equal(evalNumericField('+ 2 * 3', 10), 16);
});

test('numexpr: минус — относительный или абсолютный по opts', () => {
  assert.equal(evalNumericField('-20', 58, { minusRelative: true }), 38);
  assert.equal(evalNumericField('-20', 58, { minusRelative: false }), -20);
  assert.equal(evalNumericField('-20', 58), -20, 'по умолчанию абсолютный (поля положения)');
});

test('numexpr: мусор и деление на ноль → null', () => {
  assert.equal(evalNumericField('abc', 58), null);
  assert.equal(evalNumericField('', 58), null);
  assert.equal(evalNumericField('58+', 58), null);
  assert.equal(evalNumericField('58/0', 58), null);
  assert.equal(evalNumericField('+', 58), null);
  assert.equal(evalArith('2*(3+4)'), 14);
});
