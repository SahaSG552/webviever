// tools/b3d.native-async.test.mjs — асинхронный путь чтения нативного BZ85
// (readNativeB3dAsync / nativeToViewerModelAsync, инфлейт через
// DecompressionStream вместо JS-инфлейта, §native-doc.js).
//
// Контракт: байт-в-байт то же, что синхронный readNativeB3d / readB3dSync,
// на всех layout'ах хвоста (64 Б / 128 Б / без хвоста), включая обрезанные
// и с повреждённым хвостом файлы.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  readNativeB3d, readNativeB3dAsync,
  nativeToViewerModel, nativeToViewerModelAsync,
} from '../src/b3d/native-doc.js';
import { readB3d, readB3dSync } from '../src/b3d/readb3d.js';
import { findCorpusByName } from './corpus-files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

const sampleFiles = fs.readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith('.b3d'));

test('native async: сэмплы — sync и async дают идентичную модель', async () => {
  assert.ok(sampleFiles.length >= 4, 'ожидались нативные сэмплы');
  for (const f of sampleFiles) {
    const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, f)));
    assert.deepStrictEqual(await nativeToViewerModelAsync(buf), nativeToViewerModel(buf), f);
    const rAsync = await readB3d(buf);
    const rSync = readB3dSync(buf);
    assert.deepStrictEqual(rAsync.model, rSync.model, f + ' model');
    assert.deepStrictEqual(rAsync.stats, rSync.stats, f + ' stats');
  }
});

test('native async: readNativeB3dAsync ≡ readNativeB3d (header/document/tail)', async () => {
  for (const f of sampleFiles) {
    const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, f)));
    assert.deepStrictEqual(await readNativeB3dAsync(buf), readNativeB3d(buf), f);
  }
});

test('native async: инфлейт действительно идёт через DecompressionStream', async () => {
  const OrigDS = globalThis.DecompressionStream;
  let used = 0;
  globalThis.DecompressionStream = class extends OrigDS {
    constructor(...a) { super(...a); used++; }
  };
  try {
    const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
    await readNativeB3dAsync(buf);
  } finally {
    globalThis.DecompressionStream = OrigDS;
  }
  assert.ok(used > 0, 'DecompressionStream не вызывался');
});

test('native async: fallback без DecompressionStream ≡ синхронный путь', async () => {
  const OrigDS = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  try {
    const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
    assert.deepStrictEqual(await readNativeB3dAsync(buf), readNativeB3d(buf));
    assert.deepStrictEqual(await nativeToViewerModelAsync(buf), nativeToViewerModel(buf));
  } finally {
    globalThis.DecompressionStream = OrigDS;
  }
});

test('native async: повреждённый хвост — ошибка «хвост SHA-512»', async () => {
  const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const bad = buf.slice();
  bad[bad.length - 1] ^= 0xff;
  await assert.rejects(() => readB3d(bad), /хвост SHA-512/);
  assert.throws(() => nativeToViewerModel(bad), /хвост SHA-512/);
  await assert.rejects(() => nativeToViewerModelAsync(bad), /хвост SHA-512/);
});

test('native async: обрезанный файл — результат идентичен синхронному', async () => {
  const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const cut = buf.subarray(0, buf.length - 1000);
  const rAsync = await readB3d(cut);
  const rSync = readB3dSync(cut);
  assert.deepStrictEqual(rAsync.model, rSync.model);
  assert.deepStrictEqual(rAsync.stats, rSync.stats);
});

//_layout'ы хвоста боевого корпуса (метки — по исходному замеру 19.12.2026):
// 64 Б (MEBCOM1221), 128 Б (MEBKOM1244A1, LMAR065), без хвоста (MEBCOM1035Б2,
// LRAYF924) — поток идёт до EOF.
// Состав корпуса меняется извне (файлы добавляют/перемещают): каждый файл
// ищется РЕКУРСИВНО по всему дереву CNC/- Projects (tools/corpus-files.mjs).
// Если найдено несколько копий одного имени — тестируются КАЖДАЯ найденная
// копия (пути отсортированы); если копий нет — skip с причиной. Контракт
// sync ≡ async проверяется для каждой найденной копии независимо от её
// фактического хвоста.
const CORPUS_LAYOUTS = [
  ['MEBCOM1221.b3d', 'tail64'],
  ['MEBKOM1244A1.b3d', 'tail128'],
  ['LMAR065.b3d', 'tail128'],
  ['MEBCOM1035Б2.b3d', 'tail0'],
  ['LRAYF924.b3d', 'tail0'],
];
for (const [file, layout] of CORPUS_LAYOUTS) {
  const matches = findCorpusByName(file);
  test(`native async: корпус ${file} (${layout}) — sync ≡ async`,
    { skip: matches.length ? false : `файл не найден в дереве корпуса: ${file}` },
    async () => {
      for (const p of matches) {
        const buf = new Uint8Array(fs.readFileSync(p));
        assert.deepStrictEqual(await nativeToViewerModelAsync(buf), nativeToViewerModel(buf), p);
        const rAsync = await readB3d(buf);
        const rSync = readB3dSync(buf);
        assert.deepStrictEqual(rAsync.model, rSync.model, p + ' model');
        assert.deepStrictEqual(rAsync.stats, rSync.stats, p + ' stats');
      }
    });
}
