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
import { writeTemplateB3d } from '../src/b3d/template-save.js';
import { sha512 } from '../src/b3d/writer.js';
import { parseContainer } from '../src/b3d/container.js';
import { inflateSync } from '../src/b3d/inflate.js';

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

test('save: dirty без правок возвращает исходный контейнер', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  // Свойство payload-диффа принадлежит шаблонному writer'у (UI при отсутствии
  // правок идёт по clean-пути, при правках — в нативный документ).
  const res = writeTemplateB3d(model, src, { journal: [] });
  assert.equal(Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)), 0, 'байты исходного файла');
});

test('save: параметры изделия пишутся в header .b3d', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  model.article = { ...model.article, name: 'Изделие-X', order: 'Изделие-X' };
  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  assert.notEqual(Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)), 0, 'header изменился — файл пересобран');
  const back = readB3dSync(res.bytes, { native: false }).model;
  assert.equal(back.article.name, 'Изделие-X', 'имя изделия из header');
  assert.equal(back.article.order, 'Изделие-X', 'заказ из header');
});

test('save: правка кода/префикса изделия переживает сохранение', () => {
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  model.article = { ...model.article, code: 'ART-001', shortSign: 'АР' };
  const res = writeTemplateB3d(model, src, { name: 'MEBCOM1221.b3d' });
  const back = readB3dSync(res.bytes, { native: false }).model;
  assert.equal(back.article.code, 'ART-001');
  assert.equal(back.article.shortSign, 'АР');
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
  const again = flatten(back.root.children).find((n) => n.type === 'panel');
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
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  const back = readB3dSync(res.bytes, { native: false }).model;
  const types = back.root.children.map((n) => n.type);
  assert.equal(types.filter((t) => t === 'limits').length, 1, 'габаритная рамка сохранена');
  assert.equal(types.filter((t) => t === 'auxline').length, 2, 'вспомогательные линии сохранены');
});


function flatten(nodes, out = []) {
  for (const n of nodes || []) {
    out.push(n);
    flatten(n.children, out);
  }
  return out;
}

function panelNames(model) {
  return flatten(model.root.children || [])
    .filter((n) => n.type === 'panel')
    .map((n) => n.name);
}

test('save: dirty без правок не меняет ни одной записи (Test.b3d)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { journal: [] });
  const a = flatten(readB3dSync(src, { native: false }).model.root.children);
  const b = flatten(readB3dSync(res.bytes, { native: false }).model.root.children);
  assert.equal(b.length, a.length, 'число узлов не изменилось');
  for (let i = 0; i < a.length; i++) {
    assert.equal(b[i].type, a[i].type, `тип узла ${i}`);
    assert.equal(b[i].name, a[i].name, `имя узла ${i}`);
    assert.equal(b[i].uid, a[i].uid, `uid узла ${i}`);
    assert.deepEqual(b[i].pos, a[i].pos, `позиция узла ${i}`);
  }
});

test('save: правка панели не переставляет ветки корня (Test.b3d)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const before = model.root.children.map((n) => n.type + ':' + (n.children || []).length);
  const panel = model.root.children.find((n) => n.type === 'panel');
  assert.ok(panel);
  panel.name += ' (rename)';
  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  const back = readB3dSync(res.bytes, { native: false }).model;
  const after = back.root.children.map((n) => n.type + ':' + (n.children || []).length);
  assert.deepEqual(after, before, 'порядок и состав детей корня сохранены');
});

test('save: хвост SHA-512 тела пересчитан (Test.b3d)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d' });
  const len = res.bytes.length;
  const tail = res.bytes.subarray(len - 64);
  const body = res.bytes.subarray(0, len - 64);
  const salt = Uint8Array.from([0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe]);
  const salted = new Uint8Array(body.length + salt.length);
  salted.set(body, 0);
  salted.set(salt, body.length);
  assert.deepEqual(Buffer.from(tail), Buffer.from(sha512(salted)), 'хвостовой хеш корректен');
});

test('save: удаление панели убирает её и не трогает соседей', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const all = flatten(model.root.children);
  const panel = all.find((n) => n.type === 'panel');
  assert.ok(panel);
  const drop = panel.uid;
  const walk = (n) => {
    if (!n.children) return false;
    const i = n.children.indexOf(panel);
    if (i >= 0) { n.children.splice(i, 1); return true; }
    return n.children.some(walk);
  };
  assert.equal(walk(model.root), true);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d' });
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, check.errors.slice(0, 8).join('\n'));
  const back = readB3dSync(res.bytes).model;
  const uids = flatten(back.root.children).filter((n) => n.type === 'panel').map((n) => n.uid);
  assert.equal(uids.includes(drop), false, 'удалённой панели нет');
  assert.equal(uids.length, 3, 'остальные три панели на месте');
});

test('save: добавленная панель появляется в файле', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const all = flatten(model.root.children);
  const panel = all.find((n) => n.type === 'panel');
  assert.ok(panel);
  const copy = JSON.parse(JSON.stringify(panel));
  copy.name = panel.name + ' (new)';
  copy.uid = Math.max(...all.map((n) => Number(n.uid) || 0)) + 1;
  model.root.children.push(copy);
  const res = saveB3dBytes(model, { template: src, dirty: true, name: 'Test.b3d' });
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, check.errors.slice(0, 8).join('\n'));
  const names = panelNames(readB3dSync(res.bytes).model);
  assert.equal(names.includes(copy.name), true, 'новая панель сохранена');
});


function inflated(bytes) {
  const c = parseContainer(bytes);
  return inflateSync(bytes, c.payloadStart, c.payloadEnd).data;
}

test('save: dirty без правок оставляет payload байт-в-байт (Test.b3d)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  const a = inflated(src);
  const b = inflated(res.bytes);
  assert.equal(b.length, a.length, 'длина payload');
  assert.equal(Buffer.compare(Buffer.from(b), Buffer.from(a)), 0, 'payload идентичен');
});

test('save: dirty без правок оставляет payload байт-в-байт (MEBCOM1221.b3d)', () => {
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { name: 'MEBCOM1221.b3d' });
  const a = inflated(src);
  const b = inflated(res.bytes);
  assert.equal(b.length, a.length, 'длина payload');
  assert.equal(Buffer.compare(Buffer.from(b), Buffer.from(a)), 0, 'payload идентичен');
});

test('save: кватернион крепежа ~0.0001 не обнуляется (шаблонный путь)', () => {
  // MEBCOM1221: «Крышечка…» uid 824 — quat.x/y = 0.000149; patchPos раньше
  // пропускал поля с расхождением ≤ 0.001 ⇒ кватернион обнулялся, verify
  // («quat.x: 0.0001 → 0») отменял сохранение.
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const fast = flatten(model.root.children).find((n) => n.type === 'fastener'
    && Math.abs(Number(n.quat && n.quat.x)) > 0 && Math.abs(Number(n.quat.x)) < 0.001);
  if (!fast) return; // в образце нет такого крепежа — проверка не применима
  const res = writeTemplateB3d(model, src, { name: 'MI.b3d' });
  const check = verifyB3dRoundTrip(model, res.bytes, { native: false });
  assert.equal(check.ok, true, (check.errors || []).slice(0, 10).join('\n'));
});

test('save: seed-путь (без шаблона) сохраняет кватернионы крепежа точно', () => {
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  // SaveModelToFile без шаблона (b3dBuf нет) — writeModelB3d по seed-схеме.
  const res = saveB3dBytes(model, { template: null, dirty: true, name: 'MI.b3d' });
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, (check.errors || []).slice(0, 10).join('\n'));
  // verifyB3dRoundTrip сверяет МИРОВЫЕ рамки крепежа (кват с допуском 1e-6):
  // до правки здесь падало «quat.x: 0.0001 → 0».
  assert.ok(check.fasteners > 0, 'крепёж сохранён весь');
});

test('save: без шаблона и без правок — нативный writer, присадка не теряется (AB2)', () => {
  // Раньше template=null && dirty=false уходил в writeModelB3d (seed-схема),
  // который пишет присадку только формами из библиотеки по хешу: из 37
  // присадок эталона выживали 2 (эталон AB2, ШВГ 600x1200x530).
  const src = sample('MEBCOM1221.b3d');
  if (!src) return;
  const { model } = readB3dSync(src);
  const drillBefore = countDrill(model.root);
  assert.ok(drillBefore > 0, 'в модели есть fast.drill');
  const res = saveB3dBytes(model, { template: null, dirty: false, name: 'MI.b3d' });
  const { model: back } = readB3dSync(res.bytes);
  assert.equal(countDrill(back.root), drillBefore, 'все drill-записи пережили round-trip');
  const check = verifyB3dRoundTrip(model, res.bytes);
  assert.equal(check.ok, true, (check.errors || []).slice(0, 10).join('\n'));
});

function countDrill(root) {
  let n = 0;
  const walk = (nd) => {
    if (nd.type === 'fastener' && nd.fast && Array.isArray(nd.fast.drill)) n += nd.fast.drill.length;
    for (const c of nd.children || []) walk(c);
  };
  walk(root);
  return n;
}
