import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isB3d, parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parsePool } from '../src/b3d/records.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));

test('контейнер BZ85: магия, таблица имён файла, границы payload', () => {
  assert.equal(isB3d(buf), true);
  const c = parseContainer(buf);
  assert.equal(c.tail.length, 64);
  // Таблица полей уровня файла: у Test.b3d их 18 (счётчик в шапке — 19).
  assert.equal(c.fileFields.length, 18);
  assert.equal(c.fileFields[0], 'ID');
  assert.ok(c.fileFields.includes('Thumbnail'));
  assert.ok(c.fileFields.includes('Furniture'));
  assert.ok(c.payloadStart > 0);
  // payload идёт ДО КОНЦА файла: хвост SHA-512 (64 Б) есть не во всех файлах,
  // и безусловное отрезание обрывало поток (см. §21 AGENTS.md)
  assert.equal(c.payloadEnd, buf.length);
  assert.ok(c.payloadStart < c.payloadEnd);
  // Превью: PNG-сигнатура в начале, чанк IEND — в конце.
  assert.ok(c.thumb);
  assert.deepEqual([...c.thumb.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(String.fromCharCode(...c.thumb.subarray(-8, -4)), 'IEND');
});

test('файл БЕЗ хвоста (payload до конца) читается целиком', async () => {
  // «Медовая_Гостиная_Стеллаж_МДФ.b3d»: zlib-пayload идёт до конца файла,
  // хвоста SHA-512 нет ⇒ отрезание последних 64 Б обрывало поток.
  const data = Buffer.from('запись '.repeat(2000), 'utf8');
  const z = zlib.deflateSync(data, { level: 3 });
  const file = new Uint8Array(0x15 + z.length);          // БЕЗ хвоста
  file.set([0x42, 0x5a, 0x38, 0x35], 0);
  file.set([0x01, 0x00, 0x00, 0xff], 4);
  file.set(z, 0x15);
  const c = parseContainer(file);
  assert.equal(c.payloadStart, 0x15);
  assert.equal(c.payloadEnd, file.length);
  const out = await inflatePayload(file, c.payloadStart, c.payloadEnd);
  assert.equal(Buffer.from(out).toString('utf8'), data.toString('utf8'));
});

test('inflate: payload распаковывается, длина > 100 КБ', async () => {
  const c = parseContainer(buf);
  const out = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  assert.ok(out.length > 100000, `payload: ${out.length} Б`);
  assert.ok(out.length > 8);
  // 'Butt' — имя словаря payload'а (свойство «кромка»), не поле уровня файла.
  // Словарь разбирается модулем records.js (parsePool) — дубли в тесте нет.
  assert.ok(parsePool(out).names.includes('Butt'));
});

test('не .b3d: магия не совпадает → isB3d false', () => {
  assert.equal(isB3d(new Uint8Array([1, 2, 3, 4, 5])), false);
  assert.throws(() => parseContainer(new Uint8Array([1, 2, 3, 4, 5])), /не BZ85/);
});

test('битый zlib → inflatePayload бросает Error', async () => {
  const c = parseContainer(buf);
  await assert.rejects(
    () => inflatePayload(buf, c.payloadStart, c.payloadStart + 10),
    /payload не распаковывается/
  );
});

test('битый контейнер: файл короткий / нет zlib → понятная ошибка', () => {
  // магия есть, но файла меньше хвоста в 64 Б
  assert.throws(() => parseContainer(new Uint8Array([0x42, 0x5a, 0x38, 0x35])), /файл слишком короткий/);
  // магия есть, файла достаточно, но zlib-потока нет
  const noZlib = new Uint8Array(128);
  noZlib.set([0x42, 0x5a, 0x38, 0x35], 0);
  assert.throws(() => parseContainer(noZlib), /zlib-payload не найден/);
});

test('isB3d: буфер короче магии → false', () => {
  assert.equal(isB3d(new Uint8Array([0x42, 0x5a, 0x38])), false);
  assert.equal(isB3d(new Uint8Array(0)), false);
});

test('zlib уровня 1–5 (78 5E) распознаётся как payload', async () => {
  const data = Buffer.from('проверка сжатия '.repeat(64), 'utf8');
  const z = zlib.deflateSync(data, { level: 3 });   // уровень 2–5 → FLEVEL = 1 (78 5E)
  assert.equal(z[0], 0x78);
  assert.equal(z[1], 0x5e);                 // FLEVEL = 1, а не 0x9c
  const file = new Uint8Array(0x15 + z.length + 64);
  file.set([0x42, 0x5a, 0x38, 0x35], 0);    // "BZ85"
  file.set([0x01, 0x00, 0x00, 0xff], 4);    // префикс
  // 0x08 — счётчик полей (0), 0x11 — пустая таблица полей, дальше — zlib
  file.set(z, 0x15);
  const c = parseContainer(file);
  assert.equal(c.payloadStart, 0x15);
  assert.equal(c.payloadEnd, file.length);
  const out = await inflatePayload(file, c.payloadStart, c.payloadEnd);
  assert.equal(Buffer.from(out).toString('utf8'), data.toString('utf8'));
});
