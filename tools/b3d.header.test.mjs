// tools/b3d.header.test.mjs — параметры изделия из header-объекта BZ85.
//
// В .b3d статья изделия лежит НЕ в payload, а в header-записи между PNG-превью
// и zlib-payload. Поля: Header (имя), Name (обозначение), ShortSign, OrderName.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';
import { parseContainer } from '../src/b3d/container.js';
import { parseHeader, serializeHeader, readHeaderArticle, patchHeaderArticle } from '../src/b3d/header.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function bytes(rel) {
  const p = path.resolve(ROOT, rel);
  return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
}

test('header: Test.b3d отдаёт имя и заказ изделия', () => {
  const src = bytes('public/samples/Test.b3d');
  if (!src) return;
  const c = parseContainer(src);
  assert.ok(c.headerStart < c.payloadStart, 'header между превью и payload');
  assert.deepEqual(readHeaderArticle(src, c), { name: 'АР243', order: 'АР243', fileType: '1', _orderSynthetic: true });
  // readB3dSync идёт нативным ридером: там OrderName есть полем — без флага
  assert.deepEqual(readB3dSync(src).model.article, { name: 'АР243', order: 'АР243', fileType: '1' });
});

test('header: MEBCOM1221.b3d отдаёт имя, код, префикс и заказ', () => {
  const src = bytes('public/samples/MEBCOM1221.b3d');
  if (!src) return;
  const c = parseContainer(src);
  assert.deepEqual(readHeaderArticle(src, c), {
    name: 'MEBCOM1221', code: 'MEBCOM1221', shortSign: 'MEBCOM1221',
    order: 'MEBCOM1221', fileType: '1', _orderSynthetic: true,
  });
});

test('header: СРБ209.b3d — имя и артикул различаются', () => {
  const src = bytes('tools/СРБ209.b3d');
  if (!src) return;
  const c = parseContainer(src);
  assert.deepEqual(readHeaderArticle(src, c), {
    name: 'СРБ209', code: '3867', order: 'СРБ209', fileType: '1', _orderSynthetic: true,
  });
});

test('header: настоящий заказ дописывается, когда поля OrderName в файле нет', () => {
  const src = bytes('public/samples/Test.b3d');
  if (!src) return;
  const c = parseContainer(src);
  const h = parseHeader(src, c);
  const idx = c.fileFields.indexOf('OrderName');
  assert.ok(idx >= 0, 'OrderName есть в таблице имён контейнера');
  assert.equal(patchHeaderArticle(h.roots, { name: 'АР243', order: 'ЗАКАЗ-9' }, idx), true);
  const head = serializeHeader(h.roots, h.tail);
  const joined = new Uint8Array(c.headerStart + head.length + (src.length - c.headerEnd));
  joined.set(src.subarray(0, c.headerStart), 0);
  joined.set(head, c.headerStart);
  joined.set(src.subarray(c.headerEnd), c.headerStart + head.length);
  const back = readHeaderArticle(joined, parseContainer(joined));
  assert.equal(back.order, 'ЗАКАЗ-9', 'заказ переживает запись/чтение header');
  assert.equal(back.name, 'АР243');
});

test('header: заказ = имени тоже пишется (Фасады_мастер ставит Заказ = Наименование)', () => {
  const src = bytes('public/samples/Test.b3d');
  if (!src) return;
  const c = parseContainer(src);
  const h = parseHeader(src, c);
  assert.equal(patchHeaderArticle(h.roots, { name: 'АР243', order: 'АР243' }, c.fileFields.indexOf('OrderName')), true);
  const head = serializeHeader(h.roots, h.tail);
  const joined = new Uint8Array(c.headerStart + head.length + (src.length - c.headerEnd));
  joined.set(src.subarray(0, c.headerStart), 0);
  joined.set(head, c.headerStart);
  joined.set(src.subarray(c.headerEnd), c.headerStart + head.length);
  assert.equal(readHeaderArticle(joined, parseContainer(joined)).order, 'АР243');
});

test('header: заказ из алиаса orderNumber (скрипты) пишется в OrderName', () => {
  const src = bytes('public/samples/Test.b3d');
  if (!src) return;
  const c = parseContainer(src);
  const h = parseHeader(src, c);
  patchHeaderArticle(h.roots, { name: 'АР243', orderNumber: 'Заказ-77' }, c.fileFields.indexOf('OrderName'));
  const head = serializeHeader(h.roots, h.tail);
  const joined = new Uint8Array(c.headerStart + head.length + (src.length - c.headerEnd));
  joined.set(src.subarray(0, c.headerStart), 0);
  joined.set(head, c.headerStart);
  joined.set(src.subarray(c.headerEnd), c.headerStart + head.length);
  assert.equal(readHeaderArticle(joined, parseContainer(joined)).order, 'Заказ-77');
});

test('header: сериализация без правок байт-в-байт', () => {
  for (const rel of ['public/samples/Test.b3d', 'public/samples/MEBCOM1221.b3d', 'tools/СРБ209.b3d']) {
    const src = bytes(rel);
    if (!src) continue;
    const c = parseContainer(src);
    const h = parseHeader(src, c);
    const out = serializeHeader(h.roots, h.tail);
    const orig = src.subarray(c.headerStart, c.headerEnd);
    assert.equal(Buffer.compare(Buffer.from(out), Buffer.from(orig)), 0, rel + ': header идентичен');
  }
});
