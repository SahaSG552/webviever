// tools/b3d.draft.test.mjs — слой 4: распознавание ЧЕРТЁЖНЫХ сущностей.
//
// Правила найдены замером по корпусу (30 файлов с эталонным model.xml):
//   • limits (1001)  — Width/Height/Depth = первые три f64 ПОСЛЕ последнего
//     под-объекта записи (4664/4664 совпадений; имена полей пляшут);
//   • size3d (9000)  — size/len/val = f64[0..2] после последнего под-объекта
//     (195/195; val == size во всех случаях);
//   • line3d (8001)  — p1/p2 = два под-объекта по три f64 (22/22);
//   • visible        — bool-поле записи ⇔ visible (4664/4664).

import test from 'node:test';
import assert from 'node:assert/strict';
import { limitsDims, sizeDims, linePoints, visibleOf, contourBlobOf } from '../src/b3d/roles.js';

const rec = (name, type, v, kids = []) => ({ name, type, v, kids, raw: null });
const sub = (name, kids) => rec(name, 0, null, kids);
const f = (name, v) => rec(name, 5, v);
const i = (name, v) => rec(name, 4, v);
const u8 = (name, v) => rec(name, 3, v);
const s = (name, v) => rec(name, 6, v);
const b = (name) => rec(name, 1, false);
const t = (name) => rec(name, 2, true);

test('limits: w/h/d — первые три f64 после последнего под-объекта', () => {
  const r = rec('L', 0, null, [
    i('Holes', 1001),
    s('Depth', 'Габаритная рамка'),
    i('Obj', 105),
    b('Elem'),
    i('MoveX', 65280),
    sub('Height', [f('Rx', 0), f('Ry', 0), f('Rz', 0)]),
    sub('Recurse', []),
    f('NavRot', 150),
    f('Elastic', 1445),
    f('Opers', 16),
    f('ParamType', 0),
    u8('BazisFlags', 6),
  ]);
  const d = limitsDims(r);
  assert.ok(d, 'габариты найдены');
  assert.equal(d.w, 150);
  assert.equal(d.h, 1445);
  assert.equal(d.d, 16);
});

test('limits: имена полей не важны — важна позиция', () => {
  const r = rec('L', 0, null, [
    i('Edges', 1001),
    s('sign', 'Линия стыка'),
    i('Key', 515),
    sub('Author', [f('Rx', 0), f('Ry', 0), f('Rz', 0)]),
    sub('Contour', []),
    f('FastID', 0),
    f('offset', 0),
    f('Owner', 149),
  ]);
  const d = limitsDims(r);
  assert.equal(d.w, 0);
  assert.equal(d.h, 0);
  assert.equal(d.d, 149, 'линия стыки: длина');
});

test('limits: без тройки — габаритов нет', () => {
  const r = rec('L', 0, null, [i('Holes', 1001), s('Depth', 'x')]);
  assert.equal(limitsDims(r), null);
});

test('size3d: size/len/val — f64[0..2] после последнего под-объекта', () => {
  const r = rec('S', 0, null, [
    i('Holes', 9000),
    s('Depth', 'Размер'),
    u8('Obj', 159),
    i('Plane', 16711680),
    sub('Length', [f('Rx', 18.5), f('Ry', 2898.5), f('Rz', 20)]),
    sub('ParData', []),
    f('Front', 1482),
    f('Elastic', 92.061),
    f('NavPos', 1482),
    f('F1582574839', 0),
  ]);
  const d = sizeDims(r);
  assert.equal(d.size, 1482);
  assert.equal(d.len, 92.061);
  assert.equal(d.val, 1482);
});

test('size3d: без третьего поля val = size', () => {
  const r = rec('S', 0, null, [
    i('Holes', 9000),
    sub('Length', [f('Rx', 0), f('Ry', 0), f('Rz', 0)]),
    f('A', 100),
    f('B', 20),
  ]);
  const d = sizeDims(r);
  assert.equal(d.size, 100);
  assert.equal(d.len, 20);
  assert.equal(d.val, 100);
});

test('line3d: p1/p2 — два под-объекта по три f64', () => {
  const r = rec('Ln', 0, null, [
    i('Holes', 8001),
    s('User', 'Отрезок1'),
    sub('Height', [f('Rx', 105), f('Ry', 600), f('Rz', 475), f('Obj', 0.707), f('Pos', 0), f('Val', 0), f('Mat', 0.707)]),
    sub('Contour', []),
    sub('Color', [f('Art', 750), f('Cut', 180), f('Des', 0)]),
    sub('Count', [f('Art', 1650), f('Cut', 180), f('Des', 0)]),
  ]);
  const p = linePoints(r);
  assert.ok(p, 'точки найдены');
  assert.deepEqual(p.p1, { x: 750, y: 180, z: 0 });
  assert.deepEqual(p.p2, { x: 1650, y: 180, z: 0 });
});

test('line3d: под-объект позиции (7 полей) за точку не считается', () => {
  const r = rec('Ln', 0, null, [
    sub('Height', [f('Rx', 1), f('Ry', 2), f('Rz', 3), f('Obj', 0), f('Pos', 0), f('Val', 0), f('Mat', 1)]),
    sub('A', [f('x', 10), f('y', 20), f('z', 30)]),
    sub('B', [f('x', 40), f('y', 50), f('z', 60)]),
  ]);
  const p = linePoints(r);
  assert.deepEqual(p.p1, { x: 10, y: 20, z: 30 });
  assert.deepEqual(p.p2, { x: 40, y: 50, z: 60 });
});

test('line3d: одной точки нет', () => {
  const r = rec('Ln', 0, null, [sub('A', [f('x', 1), f('y', 2), f('z', 3)])]);
  assert.equal(linePoints(r), null);
});

test('visible: bool-поле записи — признак видимости', () => {
  assert.equal(visibleOf(rec('L', 0, null, [b('Elem'), f('x', 1)])), '0');
  assert.equal(visibleOf(rec('L', 0, null, [t('Elem'), f('x', 1)])), '1');
  assert.equal(visibleOf(rec('L', 0, null, [f('x', 1)])), null, 'bool-поля нет — признака нет');
});

test('contour3d: контур — blob с примитивами', () => {
  const raw = new Uint8Array(4 + 33);
  const dv = new DataView(raw.buffer);
  dv.setUint32(0, 1, true);
  dv.setUint8(4, 0x10);
  dv.setFloat64(5, 0, true);
  dv.setFloat64(13, 0, true);
  dv.setFloat64(21, 10, true);
  dv.setFloat64(29, 0, true);
  const r = rec('C', 0, null, [rec('Document', 7, null, [])]);
  r.kids[0].raw = raw;
  const prims = contourBlobOf(r);
  assert.ok(prims && prims.length, 'примитивы найдены');
  assert.equal(prims[0].x2, 10);
});
