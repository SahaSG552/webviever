// tools/b3d.inflate.test.mjs — синхронная распаковка zlib (фаза Ф7).
//
// ЗАЧЕМ свой распаковщик: движок скриптов СИНХРОНЕН (контракт из
// docs/agents/script-engine.md), а `DecompressionStream` — асинхронный.
//// `modelIOOperations.LoadModelFromFile` обязан вернуть модель СЕЙЧАС,
//// как в Базисе, ⇒ payload .b3d надо разжать синхронно.
//
// Эталон — `node:zlib`: наш распаковщик обязан дать байт в байт то же, что
// даёт zlib, на синтетике и на настоящих .b3d.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { inflateSync } from '../src/b3d/inflate.js';
import { parseContainer } from '../src/b3d/container.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

/** Псевдослучайные данные (детерминированные). */
function pseudoRandom(n, seed = 12345) {
  const out = new Uint8Array(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = (x >>> 16) & 0xff;
  }
  return out;
}

test('inflateSync распаковывает zlib-поток байт в байт', () => {
  const cases = [
    new Uint8Array(0),
    new Uint8Array([0x41]),
    new TextEncoder().encode('Фасад 600×700, материал ЛДСП «Белый»'),
    pseudoRandom(1000),
    pseudoRandom(70000, 999),
    new Uint8Array(50000).fill(7),
  ];
  for (const src of cases) {
    const comp = zlib.deflateSync(src);
    const r = inflateSync(new Uint8Array(comp), 0, comp.length);
    assert.equal(r.complete, true, 'поток должен быть целым');
    assert.equal(r.truncated, false);
    assert.deepEqual(Array.from(r.data), Array.from(src), 'байты не совпали');
  }
});

test('inflateSync начинает читать с заданного смещения и знает конец потока', () => {
  const src = pseudoRandom(5000, 7);
  const comp = zlib.deflateSync(src);
  const padded = new Uint8Array(comp.length + 16);
  padded.set(comp, 8);
  padded.set(pseudoRandom(8, 3), 0);
  const r = inflateSync(padded, 8, padded.length);
  assert.deepEqual(Array.from(r.data), Array.from(src));
  assert.equal(r.complete, true);
  // конец zlib-потока = 8 + длина сжатого (deflateSync уже включает Adler-32)
  assert.equal(r.streamEnd, 8 + comp.length);
});

test('inflateSync игнорирует мусор после потока (хвост SHA-512 в .b3d)', () => {
  const src = pseudoRandom(1000, 42);
  const comp = zlib.deflateSync(src);
  const withJunk = new Uint8Array(comp.length + 64);
  withJunk.set(comp, 0);
  const r = inflateSync(withJunk, 0, withJunk.length);
  assert.deepEqual(Array.from(r.data), Array.from(src));
  assert.equal(r.complete, true);
  assert.equal(r.truncated, false);
});

test('inflateSync на обрезанном потоке отдаёт распакованное и помечает truncated', () => {
  const src = pseudoRandom(200000, 5);
  const comp = zlib.deflateSync(src);
  const cut = comp.subarray(0, Math.floor(comp.length / 2));
  const r = inflateSync(cut, 0, cut.length);
  assert.equal(r.complete, false);
  assert.equal(r.truncated, true);
  assert.ok(r.data.length > 0, 'хоть что-то должно распаковаться');
  assert.ok(r.data.length <= src.length);
});

test('inflateSync распаковывает payload настоящих .b3d так же, как node:zlib', () => {
  for (const name of ['Test.b3d', 'MEBCOM1221.b3d']) {
    const buf = fs.readFileSync(path.join(SAMPLES, name));
    const c = parseContainer(buf);
    const ours = inflateSync(buf, c.payloadStart, c.payloadEnd);
    const theirs = zlib.inflateSync(buf.subarray(c.payloadStart, c.payloadEnd));
    assert.equal(ours.complete, true, `${name}: поток должен быть целым`);
    assert.equal(ours.data.length, theirs.length, `${name}: длина`);
    assert.deepEqual(
      Buffer.from(ours.data).toString('base64'),
      Buffer.from(theirs).toString('base64'),
      `${name}: байты не совпали с node:zlib`,
    );
  }
});
