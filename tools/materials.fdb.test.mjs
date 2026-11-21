// tools/materials.fdb.test.mjs — M0: выгрузка LITE_MAIN.FDB в public/db/materials.json.
//
// Запуск: node --test tools/materials.fdb.test.mjs
// Если базы/isql нет — тест на реальном FDB пропускается, синтетический остаётся.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { MATERIAL_FIELDS, buildMaterialsDb, readMaterialsFdb } from './materials-fdb-export.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DB = process.env.MATERIALS_FDB || 'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_База Материалов/LITE_MAIN.FDB';
const HAS_DB = fs.existsSync(DB);

test('buildMaterialsDb: формат публикации и stamp', () => {
  const row = MATERIAL_FIELDS.map(() => '');
  row[0] = '1'; row[3] = '10.50'; row[13] = '2';
  const db = buildMaterialsDb([row, row], { source: 'x.FDB' });
  assert.equal(db.format, 2);
  assert.deepEqual(db.fields, MATERIAL_FIELDS);
  assert.equal(db.total, 2);
  assert.equal(db.stamp, '2;2;21.00');
  assert.equal(db.source, 'x.FDB');
});

test('LITE_MAIN.FDB: 4 958 строк и типы 820/1862/1698/578', (t) => {
  if (!HAS_DB) return t.skip('нет базы: ' + DB);
  let rows;
  try { rows = readMaterialsFdb(DB); }
  catch (e) { return t.skip('isql/FDB недоступен: ' + e.message); }
  assert.equal(rows.length, 4958);
  const by = {};
  for (const r of rows) by[r[MATERIAL_FIELDS.indexOf('GROUP_TYPE')]] = (by[r[MATERIAL_FIELDS.indexOf('GROUP_TYPE')]] || 0) + 1;
  assert.deepEqual(by, { 1: 820, 2: 1862, 3: 1698, 4: 578 });
  const sheet = rows.find(r => r[13] === '2');
  assert.ok(sheet[14] && Number(sheet[14]) > 0, 'у листового есть THICKNESS');
});

test('public/db/materials.json: актуальная выгрузка, а не старый снимок', () => {
  const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'db', 'materials.json'), 'utf8'));
  assert.equal(db.total, 4958);
  assert.equal(db.rows.length, 4958);
  assert.deepEqual(db.fields, MATERIAL_FIELDS);
  const F = Object.fromEntries(db.fields.map((x, i) => [x, i]));
  assert.equal(db.rows.filter(r => r[F.GROUP_TYPE] === '2').length, 1862);
  assert.equal(db.rows.filter(r => r[F.GROUP_TYPE] === '3').length, 1698);
});
