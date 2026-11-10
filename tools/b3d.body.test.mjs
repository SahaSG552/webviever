// tools/b3d.body.test.mjs — слой 4: распознавание тела экструзии (профиля).
//
// Правила найдены замером по корпусу (988 экструзий в 25 файлах с эталоном):
//   • сечение — ЕДИНСТВЕННЫЙ blob записи;
//   • длина — float-поле НЕПОСРЕДСТВЕННО перед этим blob'ом (знак = направление);
//   • материал — строковое поле с «\r» (марка\рАрт).

import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf, trajBodyOf } from '../src/b3d/roles.js';

/** Blob геометрии: u32 count + примитивы 0x10 (line = 4×f64). */
function blobLines(lines) {
  const buf = new ArrayBuffer(4 + lines.length * 33);
  const dv = new DataView(buf);
  dv.setUint32(0, lines.length, true);
  let p = 4;
  for (const [x1, y1, x2, y2] of lines) {
    dv.setUint8(p, 0x10);
    dv.setFloat64(p + 1, x1, true);
    dv.setFloat64(p + 9, y1, true);
    dv.setFloat64(p + 17, x2, true);
    dv.setFloat64(p + 25, y2, true);
    p += 33;
  }
  return new Uint8Array(buf);
}

const rec = (name, type, v, kids = []) => ({ name, type, v, kids, raw: null });
const blob = (name, raw) => ({ name, type: 7, v: null, kids: [], raw });

test('тело экструзии: сечение — blob, длина — float перед ним', () => {
  const r = rec('Extr', 0, null, [
    rec('Edges', 4, 2004),
    rec('name', 6, 'Профиль'),
    rec('Butt', 6, 'Металл\rМ'),
    rec('F100752160', 5, -3.2),
    blob('MtWidth', blobLines([[13.509, -19.657, 70.509, -19.657], [70.509, -19.657, 70.509, 2.343]])),
  ]);
  const b = bodyOf(r);
  assert.ok(b, 'тело найдено');
  assert.equal(b.length, -3.2, 'длина со знаком');
  assert.equal(b.prims.length, 2, 'сечение: 2 примитива');
  assert.equal(b.mat, 'Металл\rМ', 'материал с разделителем \\r');
});

test('тело экструзии: длина — ближайшее float перед сечением, а не любое', () => {
  const r = rec('Extr', 0, null, [
    rec('GridSize', 5, 3),
    rec('Operations', 5, 539),
    blob('Estimate', blobLines([[0, 0, 10, 0]])),
  ]);
  const b = bodyOf(r);
  assert.equal(b.length, 539, 'взято поле перед сечением (539), а не GridSize=3');
});

test('тело экструзии: без blob — тела нет', () => {
  const r = rec('Extr', 0, null, [rec('name', 6, 'Профиль'), rec('Operations', 5, 100)]);
  assert.equal(bodyOf(r), null);
});

test('тело экструзии: материал без «\\r» — берётся последняя строка', () => {
  const r = rec('Extr', 0, null, [
    rec('name', 6, 'Профиль'),
    rec('Cuts', 6, 'Сталь'),
    rec('Operations', 5, 1),
    blob('offset2', blobLines([[0, 0, 1, 0]])),
  ]);
  const b = bodyOf(r);
  assert.equal(b.mat, 'Сталь', 'марка без артикула');
});

// ── тело по траектории (класс 2001) ──────────────────────────────────────────
// В записи ДВА blob'а геометрии: траектория (крупная) и профиль (мелкий).
// Имена полей пляшут ⇒ разделяем ПО ГАБАРИТУ (roles.js → trajBodyOf).
test('тело по траектории: профиль и траектория — по габариту blob\'ов, материал — с «\\r»', () => {
  const r = rec('Cuts', 0, null, [
    rec('Edges', 4, 2001),
    rec('sign', 6, 'Тело по траектории'),
    rec('Key', 4, 2054),
    rec('F182913894', 3, 30),
    rec('Clip', 6, 'пластик белый\rпл-б'),
    blob('F1057997087', blobLines([[-13.7, 12.3, -13.7, -21], [-13.7, -21, 50.3, -29.7], [50.3, -29.7, 51.2, -29.7]])),
    blob('Document', blobLines([[-3, -17, 2, -17], [2, -17, 2, 0], [2, 0, -3, 0]])),
  ]);
  const b = trajBodyOf(r);
  assert.ok(b, 'тело по траектории найдено');
  assert.equal(b.traj.length, 3, 'траектория — 3 примитива (крупный blob)');
  assert.equal(b.prof.length, 3, 'профиль — 3 примитива (мелкий blob)');
  assert.equal(b.mat, 'пластик белый\rпл-б', 'материал с разделителем \\r');
});

test('тело по траектории: одного blob\'а — тела нет', () => {
  const r = rec('Cuts', 0, null, [
    rec('Edges', 4, 2001),
    rec('sign', 6, 'Тело по траектории'),
    blob('Document', blobLines([[-3, -17, 2, -17], [2, -17, 2, 0]])),
  ]);
  assert.equal(trajBodyOf(r), null);
});
