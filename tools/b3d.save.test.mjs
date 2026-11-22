// tools/b3d.save.test.mjs — сохранение модели в .b3d (UI/скрипты/тесты).
//
// Приёмка:
//   1) открыли .b3d, ничего не меняли ⇒ сохранение отдаёт ИСХОДНЫЕ байты;
//   2) после правки writer собирает файл, который наш же ридер читает без
//      расхождений (контур/пазы/кромки/материал/front/tex/мировые рамки/формы);
//   3) правка реально попадает в сохранённый файл.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';
import { saveB3dBytes, verifyB3dRoundTrip } from '../src/b3d/save.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

function sample(name) {
  const p = path.join(SAMPLES, name);
  if (!fs.existsSync(p)) return null;
  return new Uint8Array(fs.readFileSync(p));
}

test('save: .b3d без правок сохраняется байт-в-байт', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const res = saveB3dBytes(model, { template: src, dirty: false, name: 'Test.b3d' });
  assert.equal(res.reused, true, 'исходный файл переиспользован');
  assert.equal(Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)), 0, 'байты совпадают');
});

test('save: пересобранный Test.b3d проходит round-trip', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d', journal: [] });
  assert.equal(res.reused, false, 'файл пересобран');
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, check.errors.join('\n'));
  assert.equal(check.panels, 4, '4 панели');
});

test('save: правка панели видна после чтения сохранённого .b3d', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const panel = model.root.children.find((n) => n.type === 'panel');
  assert.ok(panel, 'в образце есть панель');
  const old = panel.name;
  panel.name = old + ' (правка)';
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d' });
  const back = readB3dSync(res.bytes).model;
  const again = back.root.children.find((n) => n.type === 'panel');
  assert.equal(again.name, old + ' (правка)', 'имя панели пережило сохранение');
});

test('save: реальный заказ с крепежом проходит round-trip', () => {
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'MEBCOM1221.b3d' });
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, check.errors.slice(0, 10).join('\n'));
  assert.ok(check.panels > 0, 'панели сохранены');
  assert.ok(check.fasteners > 0, 'крепёж сохранён');
});

test('save: правка панели не теряет чертёжные сущности шаблона', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d' });
  const back = readB3dSync(res.bytes).model;
  const types = back.root.children.map((n) => n.type);
  assert.equal(types.filter((t) => t === 'limits').length, 1, 'габаритная рамка сохранена');
  assert.equal(types.filter((t) => t === 'auxline').length, 2, 'вспомогательные линии сохранены');
});
