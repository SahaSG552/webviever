// tools/furn.plan.test.mjs — F5: план схемы и раскладка вдоль стыка.

import test from 'node:test';
import assert from 'node:assert/strict';

import { planScheme, layoutScheme, schemeMode } from '../src/furn/plan.js';

function scheme(over = {}) {
  return {
    id: 's1', name: 'Схема', class: 13, type: 1,
    params: {
      Thick1: 16, Thick2: 16, PrimStep: 32, AdditStep: 32,
      StartIndent: 50, EndIndent: 50, MinWidth: 0, MinLength: 0,
    },
    table: [{ length: 1000, furnCount: 3 }],
    furniture: [{ name: 'Конфирмат', class: 1 }],
    positions: [{ name: 'Конфирмат', position: '1', class: 1 }],
    ...over,
  };
}

const joint = {
  length: 1000, thick1: 16, thick2: 16,
  edge: { p1: { x: 0, y: 0, z: 0 }, p2: { x: 1000, y: 0, z: 0 } },
};

test('planScheme: количество из таблицы, параметры и применимость', () => {
  const p = planScheme(scheme(), joint);
  assert.equal(p.ok, true);
  assert.equal(p.count, 3);
  assert.equal(p.layout.startIndent, 50);
  assert.equal(p.layout.primStep, 32);
  assert.equal(p.layout.mode, 'symmetric');
  assert.equal(schemeMode({ type: 0 }), 'base');
});

test('planScheme: толщина не совпала — схема неприменима', () => {
  const p = planScheme(scheme(), { ...joint, thick1: 18 });
  assert.equal(p.ok, false);
  assert.ok(p.applies.reasons.some(r => r.includes('Thick1')));
  assert.equal(p.count, null);
});

test('layoutScheme: отступы от краёв и равномерная раскладка', () => {
  const p = planScheme(scheme(), joint);
  const pos = layoutScheme(p, joint);
  assert.equal(pos.length, 3);
  assert.deepEqual(pos.map(x => Math.round(x.t)), [50, 500, 950]);
  assert.deepEqual(pos.map(x => Math.round(x.point.x)), [50, 500, 950]);
  assert.ok(pos.every(x => x.point.y === 0 && x.point.z === 0));
});

test('layoutScheme: одна единица — по центру, без стыка — пусто', () => {
  const p = planScheme(scheme({ table: [{ length: 1000, furnCount: 1 }] }), joint);
  assert.deepEqual(layoutScheme(p, joint).map(x => Math.round(x.t)), [500]);
  assert.deepEqual(layoutScheme(p, null), []);
});

test('layoutScheme: EndIndent=0 — «не задано», отступ конца равен отступу начала', () => {
  const s = scheme({ params: { ...scheme().params, StartIndent: 50, EndIndent: 0 } });
  const p = planScheme(s, joint);
  // последний крепёж не должен вставать ровно на торец стыка
  assert.deepEqual(layoutScheme(p, joint).map(x => Math.round(x.t)), [50, 500, 950]);
  assert.ok(p.notes.some(n => /EndIndent/.test(n)), 'в плане видно, что отступ конца взят с начала');
});

test('layoutScheme: заданный EndIndent>0 остаётся своим', () => {
  const s = scheme({ params: { ...scheme().params, StartIndent: 50, EndIndent: 80 } });
  const p = planScheme(s, joint);
  assert.deepEqual(layoutScheme(p, joint).map(x => Math.round(x.t)), [50, 485, 920]);
  assert.ok(!p.notes.some(n => /EndIndent/.test(n)));
});
