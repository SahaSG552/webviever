/**
 * Тесты Ф6 (кромки): allow/clip/over в записи кромки, elem в edgeGeometry,
 * частичная кромка — деление ребра точками и независимое назначение на части.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { assignButt, buttAt, remapButtsBySource, edgeLen } =
  await import('../src/sketch/edgeband.js');
const { edgeRows, edgeGeometry } = await import('../src/sketch/edges.js');

const L = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const rect = () => ({ ccw: true, elems: [L(0, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] });

test('assignButt хранит allow/clip/over; edgeRows их отдаёт', () => {
  const contour = rect();
  const p = { contour, butts: [] };
  const b = assignButt(p, contour.elems, 0, {
    mat: 'ПВХ 2×19', matArt: 'PVC2', sign: 'PVC2', thick: 2, width: 19,
    allow: 3, clip: false, over: 1.5
  }, -1);
  assert.equal(b.allow, 3);
  assert.equal(b.clip, false);
  assert.equal(b.over, 1.5);
  const rows = edgeRows(p);
  assert.equal(rows[0].allow, 3);
  assert.equal(rows[0].clip, false);
  assert.equal(rows[0].over, 1.5);
  // умолчания при отсутствии полей
  const b2 = assignButt(p, contour.elems, 1, { mat: 'X', matArt: 'X', sign: 'X', thick: 1, width: 19 }, -1);
  assert.equal(b2.allow, 1);
  assert.equal(b2.clip, true);
  assert.equal(b2.over, 0);
});

test('edgeGeometry несёт elem — подсветка hover/sel по ребру', () => {
  const contour = rect();
  const p = { contour, butts: [] };
  assignButt(p, contour.elems, 2, { mat: 'К', matArt: 'К', sign: 'К', thick: 1, width: 19 }, -1);
  const geom = edgeGeometry(p);
  assert.equal(geom.length, 1);
  assert.equal(geom[0].elem, 2);
});

test('частичная кромка: ребро поделено — кромка на одной части, вторая назначается отдельно', () => {
  const contour = rect();
  const p = { contour, butts: [] };
  // кромка на всём нижнем ребре (elem 0)
  assignButt(p, contour.elems, 0, { mat: 'К', matArt: 'К', sign: 'К', thick: 1, width: 19 }, -1);
  // деление ребра точками: elem 0 → два сегмента 0..40 и 40..100
  contour.elems[0] = L(0, 0, 40, 0);
  contour.elems.splice(1, 0, L(40, 0, 100, 0));
  // пересчёт кромок по источнику (как при правке контура в редакторе)
  remapButtsBySource(p, contour, { elems: [L(0, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] });
  // после расщепления кромка осталась хотя бы на одной части (БАЗИС §22.5.5)
  const part1 = buttAt(p, 0, -1), part2 = buttAt(p, 1, -1);
  assert.ok(part1 || part2, 'кромка пережила расщепление ребра');
  // частичная кромка: назначаем вторую часть отдельно (другой материал)
  const b2 = assignButt(p, contour.elems, part1 ? 1 : 0, {
    mat: 'К2', matArt: 'К2', sign: 'К2', thick: 0.4, width: 19
  }, -1);
  assert.ok(b2, 'вторая часть закромлена');
  const rows = edgeRows(p);
  assert.equal(rows.length, 2, 'две независимые кромки на двух частях ребра');
  const mats = rows.map(r => r.mat).sort();
  assert.deepEqual(mats, ['К', 'К2'].sort(), 'материалы частей независимы');
});

test('частичная кромка: длины частей корректны после расщепления', () => {
  const contour = rect();
  const p = { contour, butts: [] };
  assignButt(p, contour.elems, 0, { mat: 'К', matArt: 'К', sign: 'К', thick: 1, width: 19 }, -1);
  contour.elems[0] = L(0, 0, 40, 0);
  contour.elems.splice(1, 0, L(40, 0, 100, 0));
  remapButtsBySource(p, contour, { elems: [L(0, 0, 100, 0), L(100, 0, 100, 50), L(100, 50, 0, 50), L(0, 50, 0, 0)] });
  for (const b of p.butts.filter(x => Number(x.elem) <= 1)) {
    const el = contour.elems[Number(b.elem)];
    assert.ok(Math.abs(b.len - edgeLen(el)) < 1e-6, 'длина кромки = длине части ребра');
  }
});
