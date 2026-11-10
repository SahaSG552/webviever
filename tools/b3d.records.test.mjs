import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parsePool, parseRecords } from '../src/b3d/records.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);

test('пул имён payload: служебные 8 + ID, имена ASCII', () => {
  const pool = parsePool(payload);
  assert.equal(pool.names[0], 'ID');
  assert.ok(pool.names.length > 100, `имён в пуле: ${pool.names.length}`);
  assert.ok(pool.names.every(n => /^[\x20-\x7e]+$/.test(n)), 'все имена — печатный ASCII');
  assert.ok(pool.end > 8 && pool.end < payload.length, `end=${pool.end} внутри payload`);
});

test('дерево записей Test.b3d разобрано полностью', () => {
  const r = parseRecords(payload);
  assert.equal(r.count, 43344, `записей: ${r.count}`);
  assert.equal(r.unparsedTail, 0, `хвост: ${r.unparsedTail} Б`);
  assert.ok(r.maxDepth >= 14, `глубина: ${r.maxDepth}`);
  assert.equal(r.roots.length, 1);
});

test('значения по типам: u8/u32/f64/строка/блоб/u64', () => {
  const byType = new Map();
  const stack = [...parseRecords(payload).roots];
  while (stack.length) {
    const r = stack.pop();
    if (!byType.has(r.type)) byType.set(r.type, r);
    for (const k of r.kids) stack.push(k);
  }
  assert.equal(byType.get(3) && typeof byType.get(3).v, 'number');       // u8
  assert.equal(byType.get(4) && typeof byType.get(4).v, 'number');       // int32
  assert.equal(byType.get(5) && typeof byType.get(5).v, 'number');       // f64
  assert.equal(byType.get(6) && typeof byType.get(6).v, 'string');       // UTF-16LE
  assert.ok(byType.get(7) && byType.get(7).raw instanceof Uint8Array);   // блоб
  assert.equal(byType.get(9) && typeof byType.get(9).v, 'bigint');       // u64
  assert.ok(byType.get(1).v === false || byType.get(2).v === true);      // boolean
});

test('DFS-порядок: родитель раньше детей', () => {
  const ats = [];
  const stack = [...parseRecords(payload).roots];
  while (stack.length) {
    const r = stack.pop();
    ats.push(r.at);
    for (let i = r.kids.length - 1; i >= 0; i--) stack.push(r.kids[i]);
  }
  assert.equal(ats.length, 43344);
  for (let i = 1; i < ats.length; i++) assert.ok(ats[i] >= ats[i - 1], `at[${i}] ${ats[i]} < ${ats[i - 1]}`);
});
