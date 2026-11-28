// tools/b3d.unknowns.test.mjs — журнал неизвестных сущностей (src/b3d/unknowns.js).
// Проверки: сбор/слияние журнала, проводка в collectModel (objType + rootBranch),
// контракт readB3dSync (unknown в результате, на реальном семпле).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createUnknownLog, mergeUnknownLog, unknownLine, UNKNOWN_KINDS } from '../src/b3d/unknowns.js';
import { collectModel } from '../src/b3d/adapter.js';
import { readB3dSync } from '../src/b3d/readb3d.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('unknowns: add/summarize считает по kind+key, образцы не переполняются', () => {
  const log = createUnknownLog();
  log.add('objType', '7001', { name: 'А', parent: 'model' });
  log.add('objType', '7001', { name: 'А', parent: 'model' });
  log.add('objType', '7002', { name: 'Б', parent: 'model' });
  const s = log.summarize();
  assert.equal(s.length, 2);
  const e = s.find((x) => x.key === '7001');
  assert.equal(e.count, 2);
  assert.equal(e.kind, 'objType');
  assert.equal(e.samples.length, 2);
  assert.equal(e.fileCount, 1);
  assert.ok(UNKNOWN_KINDS[e.kind]);
});

test('unknowns: mergeUnknownLog переносит записи с именем файла', () => {
  const src = createUnknownLog();
  src.add('defField', 'DatumMode=3', { name: 'Присадка [x]' });
  const dst = createUnknownLog();
  mergeUnknownLog(dst, src.summarize(), 'ф1.b3d');
  mergeUnknownLog(dst, src.summarize(), 'ф2.b3d');
  const e = dst.summarize()[0];
  assert.equal(e.count, 2);
  assert.equal(e.fileCount, 2);
  assert.ok(e.files.includes('ф1.b3d') && e.files.includes('ф2.b3d'));
});

test('unknowns: unknownLine — человекочитаемая строка', () => {
  const log = createUnknownLog();
  log.add('rootBranch', '#5 «cutlist»', {});
  assert.match(unknownLine(log.summarize()[0]), /rootBranch \[#5 «cutlist»\] ×1 в 1 файл/);
});

// --- проводка в collectModel (шаблонный путь) ------------------------------

const field = (name, v, type = 5) => ({ type, name, v });
const str = (v) => ({ type: 6, name: 'name', v });
const rec = (kids, name = '') => ({ type: 0, name, v: null, kids });

test('adapter: неизвестный код класса и чужая корневая ветка попадают в журнал', () => {
  const unknownRec = rec([field('X', 7001), str('Неизвестная сущность')]);
  const panelRec = rec([
    field('C', 4002), str('Панель'), field('ArtPos', '1'),
    field('Mat', 0), field('Thick', 16),
  ]);
  const modelBranch = rec([panelRec, unknownRec], 'Trans');
  const roots = [rec([
    rec([], 'front'), rec([], 'holes'), rec([], 'limit'), rec([], 'scheme'),
    modelBranch,
    rec([], 'MyBranch'),
  ], 'Model')];

  const log = createUnknownLog();
  collectModel(roots, { unknownLog: log });
  const s = log.summarize();
  const obj = s.find((e) => e.kind === 'objType');
  assert.ok(obj, 'objType в журнале');
  assert.equal(obj.key, '7001');
  assert.equal(obj.samples[0].name, 'Неизвестная сущность');
  assert.equal(obj.samples[0].parent, 'model');
  const rb = s.find((e) => e.kind === 'rootBranch');
  assert.ok(rb, 'rootBranch в журнале');
  assert.match(rb.key, /MyBranch/i);
});

test('adapter: без unknownLog ничего не ломается (обратная совместимость)', () => {
  const modelBranch = rec([rec([field('X', 7001), str('x')])], 'Trans');
  const roots = [rec([
    rec([], 'front'), rec([], 'holes'), rec([], 'limit'), rec([], 'scheme'),
    modelBranch, rec([], 'Extra'),
  ], 'Model')];
  const { children } = collectModel(roots, {});
  assert.ok(Array.isArray(children));
});

// --- контракт readB3dSync ---------------------------------------------------

test('readB3dSync: результат несёт unknown (массив, может быть пуст)', () => {
  const p = path.join(here, '..', 'public', 'samples', 'Test.b3d');
  if (!fs.existsSync(p)) return; // семпла нет в CI — пропуск
  const res = readB3dSync(new Uint8Array(fs.readFileSync(p)));
  assert.ok(Array.isArray(res.unknown));
  assert.ok(res.model && res.stats);
});
