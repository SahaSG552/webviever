/* ===================== гигиена редактора (итерация 15) =====================
 *
 * Находки аудита узлового редактирования:
 *  A. удаление вершины ломаной разваливало ломаную (сборщик мусора точек
 *     съедал общую точку до того, как звенья соединялись);
 *  B. clearNonDriving был инвертирован — сносил УПРАВЛЯЮЩИЕ размеры вместо
 *     вспомогательных ограничений, и индексы ограничений в sk.dims (1-based)
 *     сдвигались (размеры указывали на чужие ограничения);
 *  C. ограничения без id не подсвечивались глифом и не назывались в статусе
 *     («молчащий» конфликт).
 *
 * Источники правил: FluidCAD (Trim/Node — вершина ломаной соединяет звенья),
 * AutoCAD NODE, solidcraft (управляющие/справочные ограничения).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { removeGrip } from '../src/sketch/grips.js';
import { conflictTitles } from '../src/sketch/ui/panels.js';

/* ---------- A. удаление вершины ломаной ---------- */

/** Ломаная из двух звеньев: A—B—C. */
function polylineSk(meta) {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0);
  const B = M.addPoint(sk, 50, 0);
  const C = M.addPoint(sk, 100, 0);
  const l1 = M.addLine(sk, A, B, meta);
  const l2 = M.addLine(sk, B, C, meta);
  return { sk, A, B, C, l1, l2 };
}

/** Ручка конца отрезка в точке ptId. */
function endGrip(entityId, ptId) {
  return { entityId, kind: 'end', ptId, key: 'end:' + ptId };
}

test('гигиена: удаление вершины ломаной соединяет звенья (аудит A)', () => {
  const { sk, A, B, C, l1 } = polylineSk();
  const r = removeGrip(sk, endGrip(l1, B));
  assert.ok(r.ok, r.error);
  assert.equal(sk.entities.length, 1, 'остался один отрезок');
  const e = sk.entities[0];
  assert.equal(e.type, 'line');
  assert.deepEqual([e.p1, e.p2].sort(), [A, C].sort(), 'новый отрезок соединяет крайние точки');
  // точка-вершина убрана сборщиком мусора — иначе остался бы «висячий» узел
  assert.equal(M.pointOf(sk, B), undefined, 'общая точка удалена');
  assert.ok(M.pointOf(sk, A) && M.pointOf(sk, C), 'крайние точки живы');
});

test('гигиена: при удалении вершины метаданные переносятся на новый отрезок', () => {
  const { sk, B, l1 } = polylineSk({ loop: 3, section: 1 });
  const r = removeGrip(sk, endGrip(l1, B));
  assert.ok(r.ok, r.error);
  const e = sk.entities[0];
  assert.ok(e.meta, 'метаданные перенесены');
  assert.equal(e.meta.loop, 3, 'номер контура сохранён (иначе отрезок выпал бы из детали)');
  assert.equal(e.meta.section, 1);
});

test('гигиена: в стыке трёх отрезков вершина не удаляется (геометрия цела)', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 50, 0), C = M.addPoint(sk, 50, 50);
  const l1 = M.addLine(sk, A, B), l2 = M.addLine(sk, B, C), l3 = M.addLine(sk, B, A);
  const before = sk.entities.length;
  const r = removeGrip(sk, endGrip(l1, B));
  assert.equal(r.ok, false, 'отказ');
  assert.ok(/сходятся/.test(r.error), r.error);
  assert.equal(sk.entities.length, before, 'чужая геометрия не разрушена');
  assert.ok(M.entityOf(sk, l2) && M.entityOf(sk, l3));
});

/* ---------- B. clearNonDriving ---------- */

test('гигиена: clearNonDriving снимает вспомогательные, сохраняет управляющие (аудит B)', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, A, B);
  // итерация 36: ограничение по умолчанию ВЕДУЩЕЕ; вспомогательное надо пометить явно
  const aux = M.addConstraint(sk, { type: 'horizontal', refs: [M.P(A), M.P(B)], driving: false });
  const drv = M.addConstraint(sk, { type: 'length', refs: [M.E(l)], value: 100, driving: true });
  M.clearNonDriving(sk);
  assert.equal(sk.constraints.length, 1, 'осталось одно ограничение');
  assert.equal(sk.constraints[0], drv, 'осталось управляющее');
  assert.ok(!sk.constraints.includes(aux), 'вспомогательное снято');
});

test('гигиена: clearNonDriving пересчитывает 1-based индексы ограничений в размерах', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, A, B);
  const aux = M.addConstraint(sk, { type: 'horizontal', refs: [M.P(A), M.P(B)], driving: false });
  const drv = M.addConstraint(sk, { type: 'length', refs: [M.E(l)], value: 100, driving: true });
  // legacy-ссылка на индекс ограничения (1-based)
  sk.dims.push({ type: 'length', entityId: l, constraint: 2, value: 100 });
  assert.equal(M.dimConstraint(sk, sk.dims[0]), drv, 'до сброса индекс указывал на управляющее');
  M.clearNonDriving(sk);
  const d = sk.dims[0];
  assert.equal(typeof d.constraint, 'number', 'ссылка осталась индексом');
  assert.equal(d.constraint, 1, 'индекс пересчитан: было 2, стало 1');
  assert.equal(M.dimConstraint(sk, d), drv, 'размер указывает на СВОЁ ограничение, а не на чужое');
  assert.notEqual(M.dimConstraint(sk, d), aux);
});

test('гигиена: clearNonDriving не ломает объектные ссылки на ограничения', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, A, B);
  M.addConstraint(sk, { type: 'horizontal', refs: [M.P(A), M.P(B)] });
  const drv = M.addConstraint(sk, { type: 'length', refs: [M.E(l)], value: 100, driving: true });
  sk.dims.push({ type: 'length', entityId: l, constraint: drv, value: 100 });
  M.clearNonDriving(sk);
  assert.equal(M.dimConstraint(sk, sk.dims[0]), drv, 'объектная ссылка цела');
});

test('гигиена: вспомогательное ограничение размера (auxOf) переживает сброс', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, A, B);
  const drv = M.addConstraint(sk, { type: 'distancePP', refs: [M.P(A), M.P(B)], value: 100, driving: true });
  const aux = M.addConstraint(sk, { type: 'horizontal', refs: [M.P(A), M.P(B)], auxOf: drv.id });
  M.clearNonDriving(sk);
  assert.ok(sk.constraints.includes(aux), 'выравнивание пары точек сохранено (иначе размер стал бы косым)');
  assert.ok(sk.constraints.includes(drv), 'размер сохранён');
});

test('гигиена: вспомогательное ограничение умирает вместе со своим размером', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, A, B);
  const drv = M.addConstraint(sk, { type: 'distancePP', refs: [M.P(A), M.P(B)], value: 100, driving: true });
  const aux = M.addConstraint(sk, { type: 'horizontal', refs: [M.P(A), M.P(B)], auxOf: drv.id });
  M.removeEntity(sk, l);
  assert.ok(!sk.constraints.includes(aux), 'осиротевшее вспомогательное снято');
  assert.ok(!sk.constraints.includes(drv), 'размер снят вместе с ребром');
});

/* ---------- C. id ограничений и называние конфликтов ---------- */

test('гигиена: ограничения получают устойчивый id (аудит C)', () => {
  const sk = M.createSketch();
  const a = M.addConstraint(sk, { type: 'horizontal', refs: [] });
  const b = M.addConstraint(sk, { type: 'vertical', refs: [] });
  assert.equal(a.id, 'c1');
  assert.equal(b.id, 'c2');
  const c = M.addConstraint(sk, { type: 'parallel', refs: [], id: 'cX' });
  assert.equal(c.id, 'cX', 'явный id не перебивается');
});

test('гигиена: конфликт называется по-русски и с id', () => {
  const sk = M.createSketch();
  M.addConstraint(sk, { type: 'horizontal', refs: [] });
  const c2 = M.addConstraint(sk, { type: 'tangentLineCircle', refs: [] });
  M.addConstraint(sk, { type: 'radius', refs: [] });
  const s = conflictTitles(sk, [c2.id]);
  assert.equal(s, 'Касание (c2)', s);
  assert.equal(conflictTitles(sk, ['c99']), 'c99', 'неизвестный id остаётся как есть');
  assert.equal(conflictTitles(sk, []), 'решение не сходится');
});
