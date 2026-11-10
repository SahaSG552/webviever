import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, parseExpr, exprNames, looksLikeExpr, ExprError } from '../src/sketch/expr.js';
import { resolveExpressions, constList, namedDims } from '../src/sketch/consts.js';

/* ===================== разбор и вычисление ===================== */

test('выражения: арифметика и скобки', () => {
  assert.equal(evaluate('2+3*4'), 14);
  assert.equal(evaluate('(2+3)*4'), 20);
  assert.equal(evaluate('10/4'), 2.5);
  assert.equal(evaluate('10%3'), 1);
  assert.equal(evaluate('2^10'), 1024);
  assert.equal(evaluate('-3+1'), -2);
  assert.equal(evaluate(' 7 '), 7);
});

test('выражения: запятая как разделитель дробной части', () => {
  assert.equal(evaluate('1,5+2'), 3.5);
  assert.equal(evaluate(',25*4'), 1);
});

test('выражения: имена (в т.ч. кириллица) и функции', () => {
  const scope = { Ширина: 600, Кромка: 2 };
  assert.equal(evaluate('Ширина - 2*Кромка', scope), 596);
  assert.equal(evaluate('Ширина/2', scope), 300);
  assert.equal(evaluate('max(Ширина, 100)', scope), 600);
  assert.equal(evaluate('abs(0-Ширина)', scope), 600);
  assert.equal(evaluate('round(Ширина/3, 10)', scope), 200);
  assert.equal(evaluate('sqrt(Ширина*Ширина)', scope), 600);
});

test('выражения: ошибки — неизвестное имя, деление на ноль, мусор', () => {
  assert.throws(() => evaluate('Неизвестное + 1'), /неизвестное имя/i);
  assert.throws(() => evaluate('1/0'), ExprError);
  assert.throws(() => evaluate('2 +'), ExprError);
  assert.throws(() => evaluate('2 $ 3'), ExprError);
  assert.throws(() => evaluate(''), ExprError);
});

test('выражения: имена, используемые в формуле', () => {
  assert.deepEqual(exprNames('Ширина/2 - Кромка').sort(), ['Кромка', 'Ширина']);
  assert.deepEqual(exprNames('12'), []);
});

test('выражения: отличие числа от выражения', () => {
  assert.equal(looksLikeExpr('120'), false);
  assert.equal(looksLikeExpr('120.5'), false);
  assert.equal(looksLikeExpr('Ширина/2'), true);
  assert.equal(looksLikeExpr('2*Кромка'), true);
});

test('выражения: разбор отдаёт дерево', () => {
  const ast = parseExpr('1+2*3');
  assert.equal(ast.t, 'bin');
  assert.equal(ast.op, '+');
});

/* ===================== константы и именованные размеры ===================== */

const sketch = () => ({
  v: 1,
  points: [], entities: [],
  constraints: [
    { id: 'c1', type: 'distancePP', refs: [], value: 600, driving: true },
    { id: 'c2', type: 'distancePP', refs: [], value: 0, driving: true }
  ],
  dims: [
    { id: 1, constraint: 1, name: 'Ширина', expr: null, text: '600' },
    { id: 2, constraint: 2, name: 'Полка', expr: 'Ширина/2 - Кромка', text: 'Полка' }
  ],
  consts: [{ name: 'Кромка', value: 16 }]
});

test('константы: список и именованные размеры', () => {
  const sk = sketch();
  assert.equal(constList(sk).length, 1);
  assert.equal(namedDims(sk).length, 2);
});

test('выражения: именованный размер считается по константам и другим размерам', () => {
  const sk = sketch();
  const r = resolveExpressions(sk);
  assert.equal(r.ok, true);
  assert.equal(r.values['Полка'], 600 / 2 - 16);
  // значение переносится в ограничение размера
  assert.equal(sk.constraints[1].value, 284);
  assert.equal(r.applied.length, 1);
});

test('выражения: цикл в размерах не зависает, а сообщает об ошибке', () => {
  const sk = sketch();
  sk.dims[0].expr = 'Полка + 1';
  sk.dims[1].expr = 'Ширина + 1';
  const r = resolveExpressions(sk);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => /цикл/i.test(e)));
});

test('выражения: неизвестное имя в формуле — ошибка, а не тихий ноль', () => {
  const sk = sketch();
  sk.dims[1].expr = 'НетТакого + 1';
  const r = resolveExpressions(sk);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => /неизвестн/i.test(e)));
});

test('выражения: константа с нечисловым значением — ошибка', () => {
  const sk = sketch();
  sk.consts[0].value = 'abc';
  const r = resolveExpressions(sk);
  assert.equal(r.ok, false);
});

test('выражения: пустой скетч не ломается', () => {
  const r = resolveExpressions({});
  assert.equal(r.ok, true);
  assert.deepEqual(r.values, {});
});

/* ============ авторазмер по параметру панели (без имени) ============ */

test('авторазмер: размер без имени, но с выражением — ведущий', () => {
  const sk = {
    points: [], entities: [],
    constraints: [{ type: 'distancePP', refs: ['p1', 'p2'], value: 500, driving: true }],
    dims: [{ id: 1, constraint: 1, expr: 'Ширина', text: 'Ширина' }],
    consts: []
  };
  const r = resolveExpressions(sk, { 'Ширина': 582, 'Высота': 2606, 'Толщина': 19 });
  assert.equal(r.ok, true);
  // значение ограничения перезаписано параметром панели
  assert.equal(sk.constraints[0].value, 582);
  assert.equal(r.applied.length, 1);
  assert.equal(r.applied[0].name, null);
});

test('авторазмер: параметр панели меняется — размер следует за ним', () => {
  const sk = {
    points: [], entities: [],
    constraints: [{ type: 'distancePP', refs: ['p1', 'p2'], value: 582, driving: true }],
    dims: [{ id: 1, constraint: 1, expr: 'Ширина', text: 'Ширина' }],
    consts: []
  };
  resolveExpressions(sk, { 'Ширина': 600 });
  assert.equal(sk.constraints[0].value, 600);
  resolveExpressions(sk, { 'Ширина': 450 });
  assert.equal(sk.constraints[0].value, 450);
});

test('авторазмер: пользовательская константа перекрыта параметром панели — предупреждение', () => {
  const sk = {
    points: [], entities: [], constraints: [],
    dims: [{ id: 1, constraint: null, expr: 'Ширина', text: 'Ширина' }],
    consts: [{ name: 'Ширина', value: 999 }]
  };
  const r = resolveExpressions(sk, { 'Ширина': 582 });
  assert.ok(r.warnings.some(w => /перекрыт/i.test(w)));
  assert.equal(r.ok, true);
});
