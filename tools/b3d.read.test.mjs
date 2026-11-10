// tools/b3d.read.test.mjs — слой 6: readB3d целиком (файл .b3d → модель вьюера).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer } from '../src/b3d/container.js';
import { readB3d } from '../src/b3d/readb3d.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));

test('readB3d: Test.b3d → 4 панели, 15 пазов', async () => {
  const r = await readB3d(buf);
  assert.equal(r.stats.panels, 4);
  const panels = r.model.root.children.filter((n) => n.type === 'panel');
  assert.equal(panels.length, 4);
  const cuts = panels.reduce((s, n) => s + n.panel.cuts.length, 0);
  assert.equal(cuts, 15);
  // поля, которые читает loadModel (loadText использует model.file/model.stats)
  assert.ok(r.model.root);
  assert.ok(r.model.stats);
});

test('readB3d на мусоре → Error про BZ85', async () => {
  await assert.rejects(() => readB3d(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /BZ85/);
});

test('readB3d: битый payload → Error, а не пустая модель', async () => {
  const c = parseContainer(buf);
  const broken = new Uint8Array(buf);
  broken[c.payloadStart] = 0xff;
  broken[c.payloadStart + 1] = 0xff;
  await assert.rejects(() => readB3d(broken), /не удалось прочитать/);
});
