// tools/edge-material.test.mjs — E0: индекс кромочных материалов из публикации.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  edgeRows, edgeMaterials, edgeMaterialOf, edgeMaterialByName,
  searchEdgeMaterials, edgeMaterialKey,
} from '../src/materials.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'db', 'materials.json'), 'utf8'));
const F = Object.fromEntries(raw.fields.map((x, i) => [x, i]));
const db = { F, rows: raw.rows, fields: raw.fields };

test('E0: в публикации 1 698 кромочных материалов', () => {
  assert.equal(edgeRows(db).length, 1698);
  assert.equal(edgeMaterials(db).length, 1698);
});

test('E0: ширина/толщина/артикул/цвет приходят из базы', () => {
  const m = edgeMaterialByName(db, 'Кромка Egger 1х19 AU604 ST9 Зелёный эвкалипт');
  assert.ok(m, 'кромка AU604 1×19 найдена');
  assert.equal(m.article, 'AU604_ST9_1х19мм');
  assert.equal(m.thickness, 1);
  assert.equal(m.width, 19);
  assert.equal(m.isTape, true);
  assert.match(m.color, /^#[0-9a-f]{6}$/);
  assert.ok(m.key.includes('\r'));
  assert.equal(edgeMaterialKey(m), m.key);
});

test('E0: поиск по артикулу и фильтр по ширине', () => {
  const byArt = searchEdgeMaterials(db, 'AU604_ST9_1х19мм');
  assert.ok(byArt.some(m => m.article === 'AU604_ST9_1х19мм'));
  const wide = searchEdgeMaterials(db, '', { width: 43, limit: 10 });
  assert.ok(wide.length > 0);
  assert.ok(wide.every(m => m.width === 43));
  assert.ok(wide.every(m => m.thickness > 0));
});

test('E0: fallback по имени без артикула не теряет материал', () => {
  const m = edgeMaterialByName(db, 'Кромка Egger 1х19 AU604 ST9 Зелёный эвкалипт\u000b');
  assert.ok(m && m.article === 'AU604_ST9_1х19мм');
  const row = edgeRows(db)[0];
  const obj = edgeMaterialOf(db, row);
  assert.ok(obj.name && obj.width > 0);
});
