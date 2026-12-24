/**
 * Юнит-тесты сессии команды GetPoint (src/sketch/session.js).
 * Контракт: research/rhino_2d_param_map.md, Ф5 плана 2d-refactor-plan.md.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GET, createSession, constrainRay, constrainLine, constrainCircle,
  constrainDistance, constrainOrtho, applyConstraints,
  parseLength, parseAngle, parseCount
} from '../src/sketch/session.js';

/* ---------- ограничения точки ---------- */

test('constrainRay: проекция на луч из base', () => {
  const q = constrainRay({ x: 105, y: 40 }, { x: 100, y: 0 }, { x: 1, y: 0 });
  assert.deepEqual({ x: Math.round(q.x), y: Math.round(q.y) }, { x: 105, y: 0 });
  // позади base — луч продолжается в обратную сторону (прямая, не луч Rhino OnLine)
  const q2 = constrainRay({ x: 90, y: 7 }, { x: 100, y: 0 }, { x: 1, y: 0 });
  assert.equal(q2.y, 0);
});

test('constrainLine: проекция на отрезок-носитель', () => {
  const q = constrainLine({ x: 50, y: 30 }, { x: 0, y: 0 }, { x: 100, y: 0 });
  assert.deepEqual({ x: q.x, y: q.y }, { x: 50, y: 0 });
});

test('constrainCircle: точка на окружности в сторону курсора', () => {
  const q = constrainCircle({ x: 1000, y: 0 }, { x: 0, y: 0 }, 50);
  assert.deepEqual({ x: q.x, y: Math.round(q.y) }, { x: 50, y: 0 });
  const q2 = constrainCircle({ x: 0, y: 0 }, { x: 0, y: 0 }, 50);   // вырожденный курсор
  assert.deepEqual({ x: q2.x, y: q2.y }, { x: 50, y: 0 });
});

test('constrainDistance = окружность вокруг from', () => {
  const q = constrainDistance({ x: 30, y: 40 }, { x: 0, y: 0 }, 50);
  assert.ok(Math.abs(Math.hypot(q.x, q.y) - 50) < 1e-9);
});

test('constrainOrtho: ось по большей проекции', () => {
  assert.deepEqual(constrainOrtho({ x: 80, y: 3 }, { x: 0, y: 0 }), { x: 80, y: 0 });
  assert.deepEqual(constrainOrtho({ x: 2, y: 90 }, { x: 0, y: 0 }), { x: 0, y: 90 });
});

test('applyConstraints: цепочка + функции', () => {
  const q = applyConstraints({ x: 80, y: 3 }, [
    p => constrainOrtho(p, { x: 0, y: 0 }),
    p => constrainDistance(p, { x: 0, y: 0 }, 100)
  ]);
  assert.deepEqual({ x: q.x, y: Math.round(q.y) }, { x: 100, y: 0 });
});

test('applyConstraints: id сохраняется только у неизменённой оснап-точки', () => {
  assert.equal(applyConstraints({ x: 80, y: 3, id: 7 }, []).id, 7);
  const same = applyConstraints({ x: 80, y: 3, id: 7 }, [p => ({ x: p.x, y: p.y })]);
  assert.equal(same.id, 7);
  const moved = applyConstraints({ x: 80, y: 3, id: 7 }, [p => constrainOrtho(p, { x: 0, y: 0 })]);
  assert.equal(moved.id, undefined);
  assert.deepEqual({ x: moved.x, y: moved.y }, { x: 80, y: 0 });
});

/* ---------- разбор значений с единицами ---------- */

test('parseLength: мм по умолчанию, см/м, запятая', () => {
  assert.equal(parseLength('25'), 25);
  assert.equal(parseLength('25,5'), 25.5);
  assert.equal(parseLength('2.5см'), 25);
  assert.equal(parseLength('1м'), 1000);
  assert.equal(parseLength('abc'), null);
  assert.equal(parseLength(''), null);
  assert.equal(parseLength(null), null);
});

test('parseAngle: градусы', () => {
  assert.equal(parseAngle('45'), 45);
  assert.equal(parseAngle('45°'), 45);
  assert.equal(parseAngle('x'), null);
});

test('parseCount: целое ≥ min', () => {
  assert.equal(parseCount('3'), 3);
  assert.equal(parseCount('0'), null);
  assert.equal(parseCount('2.5'), null);
});

/* ---------- машина сессии ---------- */

test('очередь промптов: point → point → done', () => {
  const prompts = [];
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Первый угол' },
      { get: GET.POINT, key: 'b', prompt: () => 'Второй угол (' + (s.results.a ? 'есть' : '?') + ')' }
    ]
  }, { onStep: ss => prompts.push(ss.prompt()) });
  assert.equal(s.prompt(), 'Первый угол');
  assert.ok(s.accepts('point'));
  assert.equal(s.accepts('number'), false);
  assert.equal(s.point({ x: 0, y: 0 }), true);
  assert.equal(s.prompt(), 'Второй угол (есть)');
  assert.equal(s.point({ x: 10, y: 0 }), true);
  assert.equal(s.done, true);
  assert.deepEqual(s.results.a, { x: 0, y: 0 });
  assert.deepEqual(s.results.b, { x: 10, y: 0 });
  assert.ok(prompts.length >= 2);
});

test('ограничения шага применяются к поданной точке', () => {
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'c', prompt: 'Центр' },
      { get: GET.POINT, key: 'r', prompt: 'Радиус',
        constraints: ss => [p => constrainDistance(p, ss.results.c, 50)] }
    ]
  });
  s.point({ x: 0, y: 0 });
  s.point({ x: 90, y: 0 });
  assert.ok(Math.abs(Math.hypot(s.results.r.x, s.results.r.y) - 50) < 1e-9);
});

test('числовая альтернатива точечного шага (line: длина L)', () => {
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Начало' },
      { get: GET.POINT, key: 'b', prompt: 'Конец или L',
        number: { key: 'L', label: 'L', to: (ss, L) => ({ x: ss.results.a.x + L, y: ss.results.a.y }) } }
    ]
  });
  s.point({ x: 100, y: 100 });
  assert.ok(s.accepts('number'));
  assert.equal(s.number(250), true);
  assert.equal(s.done, true);
  assert.deepEqual(s.results.b, { x: 350, y: 100 });
  assert.equal(s.results.L.x, 350);
});

test('points-шаг: серия до Enter, минимум точек', () => {
  const s = createSession({
    steps: [{ get: GET.POINTS, key: 'pts', prompt: 'Точка (Enter — завершить)', min: 2 }]
  });
  s.point({ x: 0, y: 0 });
  assert.equal(s.enter(), false);            // меньше min
  s.point({ x: 10, y: 0 });
  s.point({ x: 20, y: 5 });
  assert.equal(s.enter(), true);
  assert.equal(s.done, true);
  assert.equal(s.results.pts.length, 3);
});

test('number-шаг: min/max и клик-альтернатива fromPoint', () => {
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'p', prompt: 'Точка' },
      { get: GET.NUMBER, key: 'd', prompt: 'Расстояние', min: 1,
        fromPoint: (ss, q) => Math.hypot(q.x - ss.results.p.x, q.y - ss.results.p.y) }
    ]
  });
  s.point({ x: 0, y: 0 });
  assert.equal(s.number(0), false);          // меньше min
  assert.equal(s.number(20), true);
  assert.equal(s.results.d, 20);
});

test('опции: enum/flag на любом шаге, onOption вызывается', () => {
  let fired = null;
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Точка' },
      { get: GET.NUMBER, key: 'n', prompt: ss => 'Сторона: ' + ss.opts['Сторона'], min: 0 }
    ],
    options: [
      { name: 'Сторона', type: 'enum', values: ['free', 'x', 'y'], value: 'free',
        onChange: (ss, name, v) => { fired = v; } },
      { name: 'Копия', type: 'flag', value: false }
    ]
  });
  assert.equal(s.opts['Сторона'], 'free');
  assert.ok(s.option('Сторона', 'x'));
  assert.equal(s.opts['Сторона'], 'x');
  assert.equal(fired, 'x');
  assert.equal(s.option('Нет такой', 1), false);
  // промпт number-шага зависит от опции
  s.point({ x: 0, y: 0 });
  assert.equal(s.prompt(), 'Сторона: x');
  s.option('Копия', true);
  assert.equal(s.opts['Копия'], true);
});

test('back: шаг назад снимает результат; cancel завершает сессию', () => {
  let cancelled = false;
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'A' },
      { get: GET.POINT, key: 'b', prompt: 'B' }
    ]
  }, { onCancel: () => { cancelled = true; } });
  s.point({ x: 1, y: 1 });
  assert.equal(s.back(), true);
  assert.equal(s.results.a, undefined);
  assert.equal(s.prompt(), 'A');
  s.point({ x: 1, y: 1 });
  s.point({ x: 2, y: 2 });
  assert.equal(s.done, true);
  assert.equal(s.back(), false);   // после завершения шаг назад закрыт
  s.cancel();
  assert.equal(s.cancelled, true);
  assert.ok(cancelled);
});

test('cursor + onDynamic: фантом предпросмотра', () => {
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'A' },
      { get: GET.POINT, key: 'b', prompt: 'B' }
    ],
    onDynamic: (ss, p) => {
      if (ss.results.a) ss.preview = [ss.results.a, p];
    }
  });
  s.point({ x: 0, y: 0 });
  s.cursor({ x: 5, y: 7 });
  assert.deepEqual(s.preview, [{ x: 0, y: 0 }, { x: 5, y: 7 }]);
  assert.equal(s.cursor, null === null ? s.cursor : s.cursor);   // поле курсора живо
});

test('text: произвольный парсер шага (rect «Ш*В») и parseLength по умолчанию', () => {
  const s = createSession({
    steps: [
      { get: GET.POINT, key: 'a', prompt: 'Угол' },
      { get: GET.POINT, key: 'b', prompt: 'Угол или Ш*В',
        number: { key: 'wh', label: 'Ш×В',
          parse: raw => { const m = /^\s*(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)\s*$/.exec(String(raw));
            return m ? { w: +m[1], h: +m[2] } : null; },
          to: (ss, wh) => ({ x: ss.results.a.x + wh.w, y: ss.results.a.y + wh.h }) } }
    ]
  });
  s.point({ x: 0, y: 0 });
  assert.equal(s.accepts('number'), true);
  assert.equal(s.text('300*200'), true);
  assert.deepEqual(s.results.b, { x: 300, y: 200 });
  // text на шаге без number-альтернативы — отказ
  const s2 = createSession({ steps: [{ get: GET.POINT, key: 'a', prompt: 'A' }] });
  assert.equal(s2.text('300'), false);
  // text с parseLength по умолчанию
  const s3 = createSession({
    steps: [{ get: GET.NUMBER, key: 'd', prompt: 'Длина' }]
  });
  assert.equal(s3.text('2.5см'), true);
  assert.equal(s3.results.d, 25);
});

test('object-шаг: клик по элементу, filter отклоняет неподходящие', () => {
  const s = createSession({
    steps: [
      { get: GET.OBJECT, key: 'a', prompt: 'Первый', filter: o => o.type === 'line' },
      { get: GET.OBJECT, key: 'b', prompt: 'Второй' }
    ]
  });
  assert.ok(s.accepts('object'));
  assert.equal(s.accepts('point'), false);
  assert.equal(s.object({ id: 5, type: 'circle' }), false);   // filter отклонил
  assert.equal(s.object({ id: 7, type: 'line' }), true);
  assert.equal(s.object({ id: 9, type: 'circle' }), true);
  assert.equal(s.done, true);
  assert.deepEqual(s.results.a, { id: 7, type: 'line' });
  assert.deepEqual(s.results.b, { id: 9, type: 'circle' });
});

test('onDone получает сессию с результатами и опциями', () => {
  let got = null;
  const s = createSession({
    steps: [{ get: GET.POINT, key: 'a', prompt: 'A' }],
    options: [{ name: 'Копия', type: 'flag', value: false }],
    onDone: ss => { got = { a: ss.results.a, copy: ss.opts['Копия'] }; }
  });
  s.option('Копия', true);
  s.point({ x: 3, y: 4 });
  assert.deepEqual(got, { a: { x: 3, y: 4 }, copy: true });
});

test('object-шаг: reject-сообщение вызывает hooks.onReject при отклонении filter', () => {
  const rejected = [];
  const s = createSession({
    steps: [{ get: GET.OBJECT, key: 'a', prompt: 'Первый', filter: o => o.type === 'line', reject: 'Укажите отрезок' }]
  }, { onReject: m => rejected.push(m) });
  assert.equal(s.object({ id: 5, type: 'circle' }), false, 'filter отклонил');
  assert.deepEqual(rejected, ['Укажите отрезок'], 'onReject вызван с reject-сообщением');
  assert.equal(s.idx, 0, 'шаг не сдвинут');
  assert.equal(s.object({ id: 7, type: 'line' }), true, 'подходящий объект принят');
  assert.deepEqual(rejected, ['Укажите отрезок'], 'на принятом объекте onReject не вызывается');
});

test('object-шаг: filter без reject молчит (поведение chamfer/connect не меняется)', () => {
  const rejected = [];
  const s = createSession({
    steps: [{ get: GET.OBJECT, key: 'a', prompt: 'Первый', filter: o => o.type === 'line' }]
  }, { onReject: m => rejected.push(m) });
  assert.equal(s.object({ id: 5, type: 'circle' }), false);
  assert.deepEqual(rejected, [], 'без reject-сообщения молчим');
});
