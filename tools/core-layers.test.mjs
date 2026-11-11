// tools/core-layers.test.mjs — guard-тест слоёв L1/L2 и циклов импортов (задача 1).
//
// L1 — src/geom: чистое геометрическое ядро (без DOM, three.js, wasm, Node API).
// L2 — src/ops: домен операций (только вниз: L1 и сам L2).
// Циклы импортов в src/** — запрещены (Тарьян).

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkLayer, findCycles, importGraph, L1_FORBIDDEN, L2_FORBIDDEN } from './layer-checker.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('L1 (src/geom) не зависит от DOM, Node API, three.js или wasm', () => {
  const { files, violations } = checkLayer(path.join(root, 'src', 'geom'), L1_FORBIDDEN);
  assert.ok(files.length > 0, 'src/geom непусто');
  assert.deepEqual(violations, [], `L1 нарушения: ${violations.join(', ')}`);
});

test('L2 (src/ops) не зависит от DOM/three/wasm/sketch/draw/draft3d', () => {
  const { files, violations } = checkLayer(path.join(root, 'src', 'ops'), L2_FORBIDDEN);
  assert.ok(files.length > 0, 'src/ops непусто');
  assert.deepEqual(violations, [], `L2 нарушения: ${violations.join(', ')}`);
});

test('Нет циклов импортов в src/**', () => {
  const graph = importGraph(path.join(root, 'src'));
  const cycles = findCycles(graph);
  assert.deepEqual(cycles, [], `Есть циклы: ${JSON.stringify(cycles)}`);
});
