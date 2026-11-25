// tools/b3d.elastic-unify.test.mjs — ЭКВИВАЛЕНТНОСТЬ ДВИЖКОВ РЕСАЙЗА.
//
// После EL4 движок по записям (.b3d, src/b3d/elastic.js) и движок по модели
// (src/b3d/elastic-model.js) дают ОДИН И ТОТ ЖЕ результат: одинаковые
// локальные сдвиги узлов и одинаковые новые позиции секущих плоскостей.
//
// Семантика — по замеру эталона Базиса LMZHF673D1 → LMZHF673D1-2:
// секущая плоскость — РАЗРЕЗ, в который вставляется длина; материал перед
// плоскостью неподвижен, за ней — едет; вложенный эластичный блок
// «перехватывает» ресайз своей (ближайшей по дереву) плоскостью.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';
import { planElasticResize } from '../src/b3d/elastic.js';
import { planElasticResizeModel } from '../src/b3d/elastic-model.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const FILE = path.join(CORPUS, 'LMZHF673D1.b3d');
const hasCorpus = fs.existsSync(FILE);

async function readRoots(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  return parseRecords(payload).roots;
}

/** Блок с плоскостями в мире (по модели). */
function elasticBlocks(model) {
  const out = [];
  const walk = (n) => {
    if (n.type === 'block' && n.elastic && n.elastic.planes.length) out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  return out;
}

test('движки ресайза эквивалентны: сдвиги узлов и позиции плоскостей совпадают', async (t) => {
  if (!hasCorpus) return t.skip('корпус .b3d недоступен');

  const rootsA = await readRoots(FILE);
  const rootsB = await readRoots(FILE);
  const model = toViewerModel(rootsB);

  const blocks = elasticBlocks(model);
  assert.ok(blocks.length, 'в файле есть блоки с плоскостями');

  let checkedBlocks = 0;
  let checkedShifts = 0;
  let checkedPlanes = 0;

  for (const block of blocks) {
    const axis = (block.elastic.planes[0] && block.elastic.planes[0].axis) | 0;
    const delta = 60;
    const planRec = planElasticResize(rootsA, { blockUid: block.uid, axis, delta });
    const planMod = planElasticResizeModel(model.root, { blockUid: block.uid, axis, delta });
    if (!planRec || !planMod) continue;
    checkedBlocks++;

    // ── локальные сдвиги узлов
    const keys = new Set([...planRec.shift.keys(), ...planMod.shift.keys()]);
    for (const key of keys) {
      const a = planRec.shift.get(key) || [0, 0, 0];
      const b = planMod.shift.get(key) || [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(a[i] - b[i]) < 1e-6,
          `блок ${block.uid}: узел ${key}, ось ${i}: записей ${a[i]} ≠ модель ${b[i]}`);
      }
      checkedShifts++;
    }

    // ── новые позиции плоскостей (локальные — так они и пишутся в .b3d)
    const recPlanes = planRec.planes.filter((p) => p.node.uid === block.uid);
    const modPlanes = planMod.planes.filter((p) => String(p.uid) === String(block.uid));
    assert.equal(recPlanes.length, modPlanes.length,
      `блок ${block.uid}: число плоскостей в планах различается`);
    for (let i = 0; i < recPlanes.length; i++) {
      const a = recPlanes[i];
      const b = modPlanes[i];
      // исходная локальная позиция плоскости — из модели блока
      const localOld = (block.elastic.planes[i] && block.elastic.planes[i].pos) || 0;
      assert.ok(Math.abs(a.pos - localOld) < 1e-3,
        `блок ${block.uid}: позиция плоскости ${i}: ${a.pos} ≠ ${localOld}`);
      assert.ok(Math.abs(a.newPos - b.newLocalPos) < 1e-3,
        `блок ${block.uid}: новая позиция плоскости ${i}: ${a.newPos} ≠ ${b.newLocalPos}`);
      checkedPlanes++;
    }
  }

  assert.ok(checkedBlocks > 0, 'проверен хотя бы один блок');
  assert.ok(checkedShifts > 0, 'проверены сдвиги узлов');
  assert.ok(checkedPlanes > 0, 'проверены позиции плоскостей');
});
