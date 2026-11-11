// tools/entities.test.mjs — ОБЩИЙ СЛОВАРЬ СУЩНОСТЕЙ-ОПЕРАЦИЙ (2D ↔ 3D).
// Контракт, на который опираются и структура 3D, и 2D-редактор.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTITY_GROUPS, ENTITY_KINDS, DRILL_TYPES, DRILL_TYPE_SIDE, BASIS_PTYPE_KIND,
  kindOfCut, kindOfHole, drillTypeOf, holeAxisOf, sideOfDrillType, hasCustomProfile,
  categoryOfCut, categoryOfHole, kindTitle, groupTitle, drillTypeTitle,
  paramsOfKind,
} from '../src/ops/kinds.js';

test('словарь: у каждого вида есть группа, порядок и подпись', () => {
  for (const [id, k] of Object.entries(ENTITY_KINDS)) {
    assert.ok(k.title, 'подпись: ' + id);
    assert.ok(ENTITY_GROUPS[k.group], 'группа "' + k.group + '" для вида ' + id);
    assert.equal(typeof k.order, 'number');
  }
  for (const [id, t] of Object.entries(DRILL_TYPES)) {
    assert.ok(t.title && t.short, 'подпись: ' + id);
  }
  assert.equal(groupTitle('grooves'), 'Пазы');
  assert.equal(drillTypeTitle('through'), 'Сквозные');
  assert.equal(kindTitle('pocket'), 'Выборка');
});

test('виды операций: ptype Базиса → вид (общий словарь)', () => {
  assert.equal(BASIS_PTYPE_KIND[1], 'groove');
  assert.equal(BASIS_PTYPE_KIND[3], 'slot');
  assert.equal(BASIS_PTYPE_KIND[4], 'corner');
  assert.equal(BASIS_PTYPE_KIND[7], 'fillet');
  assert.equal(BASIS_PTYPE_KIND[10], 'mill');
  assert.equal(kindOfCut({ ptype: '5' }), 'chamfer');
  assert.equal(kindOfCut({ type: '2' }), 'pocket', 'выборка — type=2 без траектории');
  assert.equal(kindOfCut({ ptype: '2', traj: { elems: [] } }), 'groove');
});

test('виды сверления: сквозное / лицевое / обратное / торцевое', () => {
  assert.equal(drillTypeOf({ mode: 1 }, 16), 'through');
  assert.equal(drillTypeOf({ mode: 2, z: 16, dz: -1, depth: 10 }, 16), 'front');
  assert.equal(drillTypeOf({ mode: 2, z: 0, dz: 1, depth: 10 }, 16), 'back');
  assert.equal(drillTypeOf({ mode: 2, z: 8, dz: 0, dx: 1, depth: 10 }, 16), 'end');
  assert.equal(kindOfHole({ mode: 1 }, 16), 'drill');
  const ax = holeAxisOf({ dx: 0, dy: 0, dz: -1 });
  assert.equal(ax.vertical, true);
  assert.equal(ax.end, false);
});

test('категории операций: вид операции и вид сверления — раздельно', () => {
  const c = categoryOfCut({ ptype: '1' });
  assert.equal(c.key, 'cut:groove');
  assert.equal(c.group, 'grooves');
  const h = categoryOfHole({ mode: 2, z: 0, dz: 1, depth: 10 }, 16);
  assert.equal(h.key, 'hole:back');
  assert.equal(h.group, 'drills');
  assert.equal(h.title, 'Отверстия обратные');
});

test('параметры по виду операции: отсутствующее — null, а не 0', () => {
  const p = paramsOfKind('drill', { mode: 1, d: 5, x: 10, y: 20 }, 16);
  assert.equal(p.d, 5);
  assert.equal(p.depth, null, 'у сквозного отверстия глубина не задаётся');
  assert.equal(p.type, 'through');
  const g = paramsOfKind('groove', { ptype: '1', w: 12, d: 8, front: 1 }, 16);
  assert.equal(g.w, 12);
  assert.equal(g.side, 'top');
  assert.equal(g.ang, null);
});

test('вид сверления ↔ грань (оси type и side — разные, но связаны)', () => {
  assert.equal(DRILL_TYPE_SIDE.through, 'both');
  assert.equal(DRILL_TYPE_SIDE.front, 'top');
  assert.equal(DRILL_TYPE_SIDE.back, 'bottom');
  assert.equal(DRILL_TYPE_SIDE.end, 'side');
  assert.equal(sideOfDrillType('through'), 'both');
  assert.equal(sideOfDrillType('end'), 'side');
  const p = paramsOfKind('drill', { mode: 2, z: 0, dz: 1, depth: 10 }, 16);
  assert.equal(p.type, 'back');
  assert.equal(p.side, 'bottom');
});

test('профиль: стандартное сечение — прямоугольное, нестандартное — помечается', () => {
  const rect = { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 12, y: 0 } };
  const rectProf = { ccw: true, elems: [rect, rect, rect, rect] };
  assert.equal(hasCustomProfile({ prof: rectProf }), false);
  const arcProf = { ccw: true, elems: [rect, { t: 'arc', c: { x: 0, y: 0 }, r: 4 }, rect, rect] };
  assert.equal(hasCustomProfile({ prof: arcProf }), true);
  assert.equal(hasCustomProfile({}), false);
  assert.equal(paramsOfKind('groove', { ptype: '1', prof: arcProf }, 16).profile, true);
});
