// tools/b3d.elastic-save.test.mjs — ПЕРСИСТЕНТНОСТЬ ЭЛАСТИЧНЫХ БЛОКОВ В .b3d.
//
// До EL1 ресайз блока и правка плоскостей ТЕРЯЛИСЬ при сохранении .b3d:
// в записи блока обновлялись только имя/позиция, а секущие плоскости
// («Cuts») оставались прежними ⇒ повторное открытие давало старый размер.
//
// Приёмка:
//   1) ресайз блока по оси ⇒ плоскости сдвинуты, размер блока вырос;
//   2) правка позиции плоскости из панели свойств ⇒ позиция сохранена;
//   3) добавление плоскости ⇒ плоскость появилась в файле;
//   4) удаление плоскости ⇒ плоскости в файле нет;
//   5) блок без листков-плоскостей: плоскость записать НЕЛЬЗЯ (формат не
//      позволяет угадать имена полей) ⇒ файл цел, потеря посчитана;
//   6) сохранение без правок не меняет файл байт-в-байт.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';
import { writeTemplateB3d } from '../src/b3d/template-save.js';
import { planElasticResizeModel, applyElasticPlanModel, modelWorldBBox } from '../src/b3d/elastic-model.js';
import { patchElasticPlanes, elasticPlanesOf } from '../src/b3d/elastic.js';
import { findCorpusByName } from './corpus-files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Файлы корпуса ищутся РЕКУРСИВНО по имени во всём дереве CNC/- Projects
// (tools/corpus-files.mjs): если найдено несколько копий — тестируются
// КАЖДАЯ (пути отсортированы); копий нет — skip с причиной.
const FILE_NAME = 'LERCOM1053.b3d';
const STABLE_NAME = 'LMMF469.b3d';
const fileMatches = findCorpusByName(FILE_NAME);
const stableMatches = findCorpusByName(STABLE_NAME);
const noFile = (matches, name) => (matches.length ? false : 'файл не найден в дереве корпуса: ' + name);

/** Блок с плоскостями из прочитанной модели. */
function firstElasticBlock(model) {
  let found = null;
  const walk = (n) => {
    if (found || !n) return;
    if (n.type === 'block' && n.elastic && n.elastic.planes.length) { found = n; return; }
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  return found;
}

/** Плоскости блока в модели: [{axis, pos}] */
function planesOf(model, uid) {
  let out = null;
  const walk = (n) => {
    if (out || !n) return;
    if (String(n.uid) === String(uid)) { out = (n.elastic && n.elastic.planes) || []; return; }
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  return out || [];
}

// ─────────────────────────── МОДЕЛЬНЫЙ УРОВЕНЬ (синтетика) ───────────────────────────

/** Запись-листок плоскости: [ось(int), позиция, флаг] либо [позиция, флаг]. */
function leaf(name, values) {
  return {
    name,
    type: 0,
    kids: values.map((v, i) => ({
      name: name + (i + 1),
      type: Number.isInteger(v) && i === 0 && values.length === 3 ? 3 : 5,
      v,
      kids: [],
    })),
  };
}

test('patchElasticPlanes: позиция плоскости пишется в существующий листок', () => {
  const rec = { name: 'Block', type: 0, kids: [leaf('ArtPos', [1, 100, 1])] };
  const r = patchElasticPlanes(rec, [{ axis: 1, pos: 120, recurse: 1 }]);
  assert.equal(r.changed, true);
  assert.equal(rec.kids[0].kids[1].v, 120, 'позиция обновлена');
  assert.equal(rec.kids[0].kids[0].v, 1, 'ось не тронута');
  assert.equal(r.unserializable, 0);
});

test('patchElasticPlanes: ось и флаг пишутся в трёхчисловой листок', () => {
  const rec = { name: 'Block', type: 0, kids: [leaf('ArtPos', [0, 100, 1])] };
  const r = patchElasticPlanes(rec, [{ axis: 2, pos: 100, recurse: 0 }]);
  assert.equal(rec.kids[0].kids[0].v, 2, 'ось записана');
  assert.equal(rec.kids[0].kids[2].v, 0, 'флаг записан');
  assert.equal(r.unserializable, 0);
});

test('patchElasticPlanes: добавление плоскости копирует существующий листок', () => {
  const rec = { name: 'Block', type: 0, kids: [leaf('ArtPos', [1, 100, 1])] };
  const r = patchElasticPlanes(rec, [{ axis: 1, pos: 100, recurse: 1 }, { axis: 1, pos: 300, recurse: 1 }]);
  assert.equal(r.added, 1);
  assert.equal(rec.kids.length, 2, 'второй листок добавлен');
  assert.equal(rec.kids[1].kids[1].v, 300, 'позиция новой плоскости');
  // плоскости читаются обратно в правильном порядке
  const back = elasticPlanesOf(rec);
  assert.equal(back.length, 2);
  assert.deepEqual(back.map((p) => p.pos), [100, 300]);
});

test('patchElasticPlanes: удаление плоскости вынимает листок', () => {
  const rec = { name: 'Block', type: 0, kids: [leaf('ArtPos', [1, 100, 1]), leaf('ArtPos', [1, 300, 1])] };
  const r = patchElasticPlanes(rec, [{ axis: 1, pos: 100, recurse: 1 }]);
  assert.equal(r.removed, 1);
  assert.equal(rec.kids.length, 1);
  assert.equal(elasticPlanesOf(rec).length, 1);
});

test('patchElasticPlanes: блок без листков-плоскостей — запись невозможна (потеря учтена)', () => {
  const rec = { name: 'Block', type: 0, kids: [] };
  const r = patchElasticPlanes(rec, [{ axis: 0, pos: 100, recurse: 1 }]);
  assert.equal(r.unserializable, 1, 'потеря посчитана');
  assert.equal(r.added, 0);
  assert.equal(rec.kids.length, 0, 'запись не тронута');
});

test('patchElasticPlanes: в двуxчисловой листок можно записать только ось X', () => {
  const rec = { name: 'Block', type: 0, kids: [leaf('width', [100, 1])] };
  const r = patchElasticPlanes(rec, [{ axis: 1, pos: 100, recurse: 1 }]);
  assert.equal(r.unserializable, 1, 'ось Y в двуxчисловой листок не пишется');
});

// ─────────────────────────── БОЕВОЙ ФАЙЛ (корпус) ───────────────────────────
// Каждый тест проходит по ВСЕМ найденным копиям файла (рекурсивный поиск,
// пути отсортированы); если копий нет — skip с причиной.

test('EL1: ресайз эластичного блока переживает сохранение .b3d', { skip: noFile(fileMatches, FILE_NAME) }, () => {
  for (const p of fileMatches) {
  const src = new Uint8Array(fs.readFileSync(p));
  const { model } = readB3dSync(src, { native: false });
  const block = firstElasticBlock(model);
  assert.ok(block, 'в файле есть блок с плоскостями: ' + p);
  const axis = block.elastic.planes[0].axis | 0;
  const delta = 50;
  const before = modelWorldBBox(model.root, block.uid);
  const beforePlanes = block.elastic.planes.map((pl) => ({ axis: pl.axis | 0, pos: pl.pos }));

  const plan = planElasticResizeModel(model.root, { blockUid: block.uid, axis, delta, autoPlanes: false });
  assert.ok(plan, 'план ресайза построен: ' + p);
  applyElasticPlanModel(model.root, plan);

  const res = writeTemplateB3d(model, src, { name: path.basename(p) });
  assert.equal(res.elasticLost, 0, 'плоскости записались без потерь: ' + p);
  const back = readB3dSync(res.bytes, { native: false }).model;

  const after = modelWorldBBox(back.root, block.uid);
  const sizeBefore = before.max[axis] - before.min[axis];
  const sizeAfter = after.max[axis] - after.min[axis];
  assert.ok(Math.abs((sizeAfter - sizeBefore) - delta) < 1e-3, `размер вырос на ${delta}: ${sizeBefore} → ${sizeAfter} (${p})`);

  const backPlanes = planesOf(back, block.uid);
  assert.equal(backPlanes.length, beforePlanes.length, 'число плоскостей сохранилось: ' + p);
  for (let i = 0; i < beforePlanes.length; i++) {
    const b = beforePlanes[i];
    const a = backPlanes[i];
    assert.equal(a.axis | 0, b.axis, `ось плоскости ${i} (${p})`);
    if (b.axis === axis) {
      assert.ok(Math.abs(a.pos - (b.pos + delta)) < 1e-3, `плоскость ${i}: ${b.pos} → ${a.pos} (${p})`);
    } else {
      assert.ok(Math.abs(a.pos - b.pos) < 1e-3, `плоскость ${i} другой оси не тронута: ${a.pos} (${p})`);
    }
  }
  }
});

test('EL1: правка позиции плоскости сохраняется в .b3d', { skip: noFile(fileMatches, FILE_NAME) }, () => {
  for (const p of fileMatches) {
  const src = new Uint8Array(fs.readFileSync(p));
  const { model } = readB3dSync(src, { native: false });
  const block = firstElasticBlock(model);
  const i = 0;
  const old = block.elastic.planes[i].pos;
  const newPos = old + 17.5;
  block.elastic.planes[i].pos = newPos;

  const res = writeTemplateB3d(model, src, { name: path.basename(p) });
  const back = readB3dSync(res.bytes, { native: false }).model;
  const backPlanes = planesOf(back, block.uid);
  assert.ok(Math.abs(backPlanes[i].pos - newPos) < 1e-3, `позиция плоскости: ${newPos} → ${backPlanes[i].pos} (${p})`);
  }
});

test('EL1: добавление плоскости сохраняется в .b3d', { skip: noFile(fileMatches, FILE_NAME) }, () => {
  for (const p of fileMatches) {
  const src = new Uint8Array(fs.readFileSync(p));
  const { model } = readB3dSync(src, { native: false });
  const block = firstElasticBlock(model);
  const axis = (block.elastic.planes[0].axis | 0);
  const before = block.elastic.planes.length;
  block.elastic.planes.push({ axis, pos: 250, recurse: 1, weight: 1 });

  const res = writeTemplateB3d(model, src, { name: path.basename(p) });
  assert.equal(res.elasticLost, 0, p);
  const back = readB3dSync(res.bytes, { native: false }).model;
  const backPlanes = planesOf(back, block.uid);
  assert.equal(backPlanes.length, before + 1, 'плоскость добавлена: ' + p);
  assert.ok(backPlanes.some((pl) => Math.abs(pl.pos - 250) < 1e-3), 'новая плоскость на месте: ' + p);
  }
});

test('EL1: удаление плоскости сохраняется в .b3d', { skip: noFile(fileMatches, FILE_NAME) }, () => {
  for (const p of fileMatches) {
  const src = new Uint8Array(fs.readFileSync(p));
  const { model } = readB3dSync(src, { native: false });
  const block = firstElasticBlock(model);
  const before = block.elastic.planes.length;
  const dropped = block.elastic.planes.pop();
  assert.ok(block.elastic.planes.length < before, p);

  const res = writeTemplateB3d(model, src, { name: path.basename(p) });
  const back = readB3dSync(res.bytes, { native: false }).model;
  const backPlanes = planesOf(back, block.uid);
  assert.equal(backPlanes.length, before - 1, 'плоскость удалена: ' + p);
  assert.ok(!backPlanes.some((pl) => Math.abs(pl.pos - dropped.pos) < 1e-3), 'удалённой плоскости нет: ' + p);
  }
});

test('EL1: сохранение без правок не меняет файл байт-в-байт', { skip: noFile(stableMatches, STABLE_NAME) }, () => {
  for (const p of stableMatches) {
  const src = new Uint8Array(fs.readFileSync(p));
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { name: path.basename(p) });
  assert.equal(Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)), 0, 'байты совпали: ' + p);
  }
});
