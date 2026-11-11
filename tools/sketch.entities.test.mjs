// Юнит-тесты итерации 42: общий словарь операций, миры сущностей,
// раздельные точки по мирам, склейка точек, дерево сущностей.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRILL_TYPES, drillTypeOf, holeAxisOf } from '../src/ops/kinds.js';
import { holeType, holeAxis, HOLE_LABEL } from '../src/ops/holetable.js';
import { worldKeyOf, worldsCompatible } from '../src/ops/world-rules.js';
import { splitSharedPoints } from '../src/ops/world-mutate.js';
import { entityTree } from '../src/ops/entity-tree.js';
import { contourToSketchModel } from '../src/sketch/bazis.js';
import { opsToSketch } from '../src/sketch/ops.js';
import * as M from '../src/sketch/model.js';

/* Таксономия отверстий должна жить в общем модуле — в 2D остаётся только
   таблица и форматирование. */
const HOLES = [
  { x: 10, y: 10, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 10, mode: 2 },   // лицевое
  { x: 20, y: 20, z: 16, dx: 0, dy: 0, dz: 1, d: 5, depth: 10, mode: 2 },  // обратное
  { x: 30, y: 30, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 16, mode: 1 },   // сквозное
  { x: 40, y: 40, z: 0, dx: 1, dy: 0, dz: 0, d: 5, depth: 10, mode: 2 }    // торцевое
];

test('таксономия отверстий в 2D — общая с 3D (src/entities.js)', () => {
  for (const h of HOLES) {
    assert.equal(holeType(h, 16), drillTypeOf(h, 16), 'вид сверления совпадает');
    assert.deepEqual(holeAxis(h), holeAxisOf(h), 'ось сверла совпадает');
  }
});

test('короткие подписи 2D совпадают с DRILL_TYPES.short', () => {
  for (const t of ['through', 'front', 'back', 'end']) {
    assert.equal(HOLE_LABEL[t], DRILL_TYPES[t].short, 'подпись ' + t);
  }
});

test('мир сущности: операция — по роли, контур — по loop, остальное — свободное', () => {
  assert.equal(worldKeyOf({ meta: { role: 'cut', idx: 3 } }), 'cut:3');
  assert.equal(worldKeyOf({ meta: { role: 'hole', idx: 7 } }), 'hole:7');
  assert.equal(worldKeyOf({ meta: { loop: 0 } }), 'contour:0');
  assert.equal(worldKeyOf({ meta: { loop: 2 } }), 'contour:2');
  assert.equal(worldKeyOf({ meta: {} }), 'free');
  assert.equal(worldKeyOf(null), 'free');
});

test('мир: роль проверяется ПЕРВОЙ (у паза по профилю loop=0)', () => {
  // ops.js задаёт пазу из профиля meta { role:'cut', idx:i, loop:0 } —
  // по loop он попал бы в мир контура детали
  assert.equal(worldKeyOf({ meta: { role: 'cut', idx: 2, loop: 0 } }), 'cut:2');
});

test('мир: entityId (активная сущность) важнее роли', () => {
  assert.equal(worldKeyOf({ meta: { entityId: 'contour:0' } }), 'contour:0');
  assert.equal(worldKeyOf({ meta: { entityId: 'cut:1', role: 'hole', idx: 4 } }), 'cut:1');
  // сечение, нарисованное при активной операции, несёт entityId='cut:1' ⇒ оно
  // попало бы в МИР ТРАЕКТОРИИ. Лечится тем, что назначатель сечения (ui.js →
  // assignSectionToActiveOp) снимает entityId при разметке — поэтому здесь
  // проверяем и сам порядок (entityId первый), и что без него мир — сечения.
  assert.equal(worldKeyOf({ meta: { entityId: 'cut:1', role: 'profile', idx: 1 } }), 'cut:1');
  assert.equal(worldKeyOf({ meta: { role: 'profile', idx: 1 } }), 'cut:1:prof');
});

test('мир сечения паза — отдельный, но изолирован как операция', () => {
  // Приставка «cut:» обязательна: worldsCompatible и worldMapOfPoints считают
  // мир изолированным по префиксам cut:/hole: — «profile:1» не изолировался бы.
  assert.equal(worldKeyOf({ meta: { role: 'profile', idx: 3 } }), 'cut:3:prof');
  assert.equal(worldKeyOf({ meta: { role: 'profile' } }), 'cut:0:prof');
  assert.equal(worldsCompatible('cut:3', 'cut:3:prof'), false, 'сечение не варится с траекторией');
  assert.equal(worldsCompatible('cut:3:prof', 'cut:3:prof'), true);
  assert.equal(worldsCompatible('cut:3:prof', 'cut:4:prof'), false);
  assert.equal(worldsCompatible('cut:3:prof', 'contour:0'), false);
  assert.equal(worldsCompatible('cut:3:prof', 'free'), false, 'свободное построение не тянет сечение');
});

test('совместимость миров: операции изолированы, контуры — тоже', () => {
  assert.equal(worldsCompatible('cut:1', 'cut:1'), true);
  assert.equal(worldsCompatible('cut:1', 'cut:2'), false);
  assert.equal(worldsCompatible('cut:1', 'contour:0'), false);
  assert.equal(worldsCompatible('hole:1', 'hole:1'), true);
  assert.equal(worldsCompatible('hole:1', 'contour:0'), false);
  assert.equal(worldsCompatible('contour:0', 'contour:0'), true);
  assert.equal(worldsCompatible('contour:0', 'contour:1'), false);
  assert.equal(worldsCompatible('free', 'contour:0'), true);
  assert.equal(worldsCompatible('free', 'cut:1'), false);
});

test('разделение общих точек: контур и операция получают разные узлы', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  const b = M.addPoint(sk, 0, 0);          // вторая точка в тех же координатах
  M.addLine(sk, a, M.addPoint(sk, 10, 0), { loop: 0 });
  M.addCircle(sk, b, 5, { role: 'hole', idx: 0 });
  const n = splitSharedPoints(sk);
  assert.equal(n, 0, 'разные точки — разделять нечего');
  // теперь одна точка используется и контуром, и операцией
  const shared = M.addPoint(sk, 50, 50);
  M.addLine(sk, shared, M.addPoint(sk, 60, 50), { loop: 0 });
  M.addCircle(sk, shared, 5, { role: 'hole', idx: 1 });
  const k = splitSharedPoints(sk);
  assert.equal(k, 1, 'одна точка разделена на две');
  const circle = sk.entities.find(e => e.meta && e.meta.role === 'hole' && e.meta.idx === 1);
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0 && (e.p1 === shared || e.p2 === shared));
  assert.notEqual(circle.c, line.p1, 'у контура и у отверстия разные узлы');
  assert.equal(M.pointOf(sk, circle.c).x, 50);
  assert.equal(M.pointOf(sk, line.p1).x, 50);
});

test('сборка из модели: вырез не делит узлы с контуром детали', () => {
  const contour = {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
      { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
      { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 0, y: 100 } },
      { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } },
      { t: 'list', contour: {
          ccw: false,
          elems: [
            { t: 'line', p1: { x: 10, y: 10 }, p2: { x: 20, y: 10 } },
            { t: 'line', p1: { x: 20, y: 10 }, p2: { x: 20, y: 20 } },
            { t: 'line', p1: { x: 20, y: 20 }, p2: { x: 10, y: 20 } },
            { t: 'line', p1: { x: 10, y: 20 }, p2: { x: 10, y: 10 } }
          ]
        } }
    ]
  };
  const sk = contourToSketchModel(contour);
  const outer = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const inner = sk.entities.filter(e => e.meta && e.meta.loop === 1);
  assert.equal(outer.length, 4);
  assert.equal(inner.length, 4);
  const outerPts = new Set(outer.flatMap(e => [e.p1, e.p2]));
  const innerPts = new Set(inner.flatMap(e => [e.p1, e.p2]));
  for (const p of innerPts) assert.equal(outerPts.has(p), false, 'узлы выреза не совпадают с узлами контура');
  // точки самого контура — общие (замкнутость сохраняется)
  assert.equal(outerPts.size, 4, 'контур замкнут: 4 узла на 4 ребра');
});

test('сборка из модели: операция не делит узлы с контуром', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0), c = M.addPoint(sk, 100, 100), d = M.addPoint(sk, 0, 100);
  M.addLine(sk, a, b, { loop: 0 }); M.addLine(sk, b, c, { loop: 0 });
  M.addLine(sk, c, d, { loop: 0 }); M.addLine(sk, d, a, { loop: 0 });
  const panel = { holes: [{ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, d: 8, depth: 10, mode: 2 }] };
  opsToSketch(panel, 16, sk);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole');
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  assert.ok(hole, 'отверстие построено');
  assert.notEqual(hole.c, line.p1, 'узел отверстия ≠ узлу контура');
  assert.equal(M.pointOf(sk, hole.c).x, 0);
});

test('склейка: контур и операция с совпавшей точкой НЕ сливаются', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  const h = M.addPoint(sk, 0.001, 0);      // операция подъехала к узлу контура
  M.addCircle(sk, h, 5, { role: 'hole', idx: 0 });
  const before = sk.points.length;
  const res = M.weldPoints(sk, 0.05);
  assert.equal(res.merged, 0, 'ничего не слито');
  assert.equal(sk.points.length, before, 'число точек не изменилось');
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole');
  assert.notEqual(line.p1, hole.c, 'узлы остались разными');
  assert.equal(M.pointOf(sk, hole.c).x, 0.001, 'центр отверстия не уехал к узлу контура');
});

test('склейка: две точки одной операции сливаются', () => {
  const sk = M.createSketch();
  const p = M.addPoint(sk, 0, 0), q = M.addPoint(sk, 0.001, 0);
  M.addCircle(sk, p, 5, { role: 'hole', idx: 0 });
  M.addCircle(sk, q, 5, { role: 'hole', idx: 0 });
  const res = M.weldPoints(sk, 0.05);
  assert.equal(res.merged, 1, 'точки одной операции слиты');
});

test('склейка: две точки одного контура сливаются', () => {
  const sk = M.createSketch();
  const p = M.addPoint(sk, 0, 0), q = M.addPoint(sk, 0.001, 0);
  M.addLine(sk, p, M.addPoint(sk, 50, 0), { loop: 0 });
  M.addLine(sk, q, M.addPoint(sk, 50, 50), { loop: 0 });
  const res = M.weldPoints(sk, 0.05);
  assert.equal(res.merged, 1, 'точки одного контура слиты');
});

test('дерево сущностей: группы в порядке ENTITY_GROUPS, категории по виду', () => {
  const node = { panel: {
    cuts: [
      { name: 'Паз 1', ptype: 3, traj: { elems: [] }, prof: { elems: [] } },
      { name: 'Скос 1', ptype: 5, traj: { elems: [] } },
      { name: 'Выборка 1', type: '2', prof: { elems: [] } }
    ],
    holes: [
      { x: 1, y: 1, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 16, mode: 1 },
      { x: 2, y: 2, z: 0, dx: 1, dy: 0, dz: 0, d: 5, depth: 8, mode: 2 }
    ]
  } };
  const t = entityTree(node, 16);
  assert.equal(t.contour.id, 'contour:0');
  assert.equal(t.contour.title, 'Контур детали');
  const titles = t.groups.map(g => g.title);
  assert.deepEqual(titles, ['Пазы', 'Сверление', 'Выборки']);
  // в группе «Пазы» — категории по виду операции
  const grooves = t.groups[0].categories;
  assert.deepEqual(grooves.map(c => c.title), ['Прямой паз', 'Скос']);
  assert.deepEqual(grooves[0].items.map(i => i.title), ['Паз 1']);
  assert.deepEqual(grooves[1].items.map(i => i.title), ['Скос 1']);
  assert.deepEqual(grooves[0].items.map(i => i.id), ['cut:0']);
  // сверление — категории по виду сверления
  const drills = t.groups[1].categories;
  assert.deepEqual(drills.map(c => c.title), ['Отверстия сквозные', 'Отверстия торцевые']);
  assert.deepEqual(drills[0].items.map(i => i.id), ['hole:0']);
  assert.deepEqual(drills[1].items.map(i => i.id), ['hole:1']);
  // выборка — своя группа
  assert.equal(t.groups[2].categories[0].title, 'Выборка');
  assert.equal(t.groups[2].categories[0].items[0].id, 'cut:2');
});

test('дерево сущностей: вырезы — по контурам loop > 0', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  M.addLine(sk, a, M.addPoint(sk, 10, 0), { loop: 0 });
  M.addLine(sk, M.addPoint(sk, 5, 5), M.addPoint(sk, 6, 6), { loop: 1 });
  const t = entityTree({ panel: { cuts: [], holes: [] } }, 16, sk);
  assert.deepEqual(t.cutouts.map(c => c.id), ['contour:1']);
  assert.deepEqual(t.cutouts.map(c => c.title), ['Вырез 1']);
});

test('владелец геометрии: новая линия попадает в мир активной сущности', () => {
  const sk = M.createSketch();
  sk.owner = 'hole:3';
  const id = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 10, 0));
  const e = sk.entities.find(x => x.id === id);
  assert.equal(e.meta.entityId, 'hole:3', 'линия принадлежит активной сущности');
  assert.equal(worldKeyOf(e), 'hole:3', 'мир линии — активная сущность');
});

test('владелец геометрии: контур и операция сохраняют свой мир', () => {
  const sk = M.createSketch();
  sk.owner = 'contour:0';
  M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 10, 0), { loop: 0 });
  M.addCircle(sk, M.addPoint(sk, 5, 5), 3, { role: 'hole', idx: 0 });
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole');
  assert.equal(line.meta.entityId, undefined, 'у контура свой мир');
  assert.equal(hole.meta.entityId, undefined, 'у операции свой мир');
});
