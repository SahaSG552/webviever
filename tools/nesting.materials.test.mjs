// tools/nesting.materials.test.mjs — material key, DB sheet format, fallback
// and local overrides (src/nesting/material-params.js, phases N2/N3).
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MATERIAL_FIELDS } from './materials-fdb-export.mjs';
import {
  materialKeyOf, sheetFormatOfDbRow, resolveMaterialParams,
  createMaterialOverrides, NESTING_MATERIALS_KEY,
} from '../src/nesting/material-params.js';

const F = Object.fromEntries(MATERIAL_FIELDS.map((f, i) => [f, i]));
const rowOf = (o) => MATERIAL_FIELDS.map((f) => (o[f] == null ? '' : String(o[f])));

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    dump: () => m,
  };
}

const part = (o = {}) => ({
  material: 'LDSP White U708', matArt: 'U708', thickness: 16, tex: 2, ...o,
});

test('key: article wins, thickness always separates', () => {
  assert.equal(materialKeyOf(part()), 'art:u708|t16');
  assert.notEqual(materialKeyOf(part({ thickness: 25 })), materialKeyOf(part()));
  // article from the "Name\rArticle" second line works too
  assert.equal(materialKeyOf(part({ matArt: '', material: 'LDSP\rU708' })), 'art:u708|t16');
});

test('key: no article -> normalised name + thickness', () => {
  const a = materialKeyOf(part({ matArt: '', material: 'LDSP  White' }));
  const b = materialKeyOf(part({ matArt: '', material: 'ldsp white' }));
  assert.equal(a, b);
  assert.notEqual(a, materialKeyOf(part({ matArt: '', thickness: 18 })));
});

test('sheetFormatOfDbRow: canonical {w: WIDTH, h: LENGTH} from a format-2 array row', () => {
  const row = rowOf({ LENGTH: '2780.00', WIDTH: '2050.00' });
  const db = { F, fields: MATERIAL_FIELDS, rows: [row] };
  assert.deepEqual(sheetFormatOfDbRow(row, db), { w: 2050, h: 2780 });
  // object rows read by field name; zero sizes are not a format
  assert.deepEqual(sheetFormatOfDbRow({ LENGTH: 2440, WIDTH: 1220 }), { w: 1220, h: 2440 });
  assert.equal(sheetFormatOfDbRow({ LENGTH: 0, WIDTH: 1220 }), null);
  assert.equal(sheetFormatOfDbRow(row), null, 'array row without field map: no guess');
});

test('defaults: sheet format from DB row, trim/kerf, grain from tex', () => {
  const row = rowOf({
    ID_M: '1', ARTICLE: 'U708', NAME: 'LDSP White U708', GROUP_TYPE: '2',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00', MEASURE: 'm2',
  });
  const db = { format: 2, fields: MATERIAL_FIELDS, rows: [row] };
  const p = resolveMaterialParams(part(), db, null);
  assert.equal(p.key, 'art:u708|t16');
  assert.equal(p.matArt, 'U708');
  assert.deepEqual(p.sheets, [{ w: 2050, h: 2780 }]);
  assert.equal(p.sheetSource, 'db');
  assert.equal(p.trimMm, 10);
  assert.equal(p.kerf, 4);
  assert.equal(p.rotation, 'grain', 'tex=2 -> grain');
  assert.equal(resolveMaterialParams(part({ tex: 3 }), null, null).rotation, 'free');
  assert.equal(resolveMaterialParams(part({ tex: 0 }), null, null).rotation, 'free');
});

test('fallback: no DB row / no sizes -> 1220x2440 (w x h), marked as fallback', () => {
  const p = resolveMaterialParams(part({ matArt: 'NOPE' }), { fields: MATERIAL_FIELDS, rows: [] }, null);
  assert.deepEqual(p.sheets, [{ w: 1220, h: 2440 }]);
  assert.equal(p.sheetSource, 'fallback');
  assert.deepEqual(resolveMaterialParams(part(), null, null).sheets, [{ w: 1220, h: 2440 }]);
});

test('overrides: field replaces wholesale, empty sheets fall back to DB', () => {
  const row = rowOf({
    ID_M: '1', ARTICLE: 'U708', NAME: 'LDSP White U708', GROUP_TYPE: '2',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00',
  });
  const db = { fields: MATERIAL_FIELDS, rows: [row] };
  const storage = fakeStorage();
  const store = createMaterialOverrides({ storage });
  const key = materialKeyOf(part());
  store.setMaterial(key, { sheets: [{ w: 2500, h: 1250 }, { w: 0, h: 5 }], trimMm: 5, kerf: 3.2, rotation: 'fixed' });

  // persisted under the nesting key, reloadable by a fresh store
  assert.ok(storage.dump().has(NESTING_MATERIALS_KEY));
  const reloaded = createMaterialOverrides({ storage });
  const p = resolveMaterialParams(part(), db, reloaded);
  assert.deepEqual(p.sheets, [{ w: 2500, h: 1250 }], 'invalid sheet entries dropped');
  assert.equal(p.sheetSource, 'override');
  assert.equal(p.trimMm, 5);
  assert.equal(p.kerf, 3.2);
  assert.equal(p.rotation, 'fixed');

  // plain map and direct patch forms resolve the same way
  assert.equal(resolveMaterialParams(part(), db, reloaded.get()).trimMm, 5);
  assert.equal(resolveMaterialParams(part(), db, { trimMm: 7 }).trimMm, 7);

  // clearing sheets -> DB format again; other fields stay
  reloaded.setMaterial(key, { sheets: [] });
  const p2 = resolveMaterialParams(part(), db, reloaded);
  assert.deepEqual(p2.sheets, [{ w: 2050, h: 2780 }]);
  assert.equal(p2.sheetSource, 'db');
  assert.equal(p2.trimMm, 5);

  reloaded.removeMaterial(key);
  assert.deepEqual(reloaded.getFor(key), {});
});

test('tex: DB TEXTURE_ORIENTATION wins over none, override wins over DB', () => {
  const row = rowOf({
    ID_M: '1', ARTICLE: 'U708', NAME: 'LDSP White U708', GROUP_TYPE: '2',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00', TEXTURE_ORIENTATION: '2',
  });
  const db = { format: 2, fields: MATERIAL_FIELDS, rows: [row] };
  const fromDb = resolveMaterialParams(part(), db, null);
  assert.equal(fromDb.tex, 2);
  assert.equal(fromDb.texSource, 'db');

  const withOverride = resolveMaterialParams(part(), db, { tex: 1 });
  assert.equal(withOverride.tex, 1);
  assert.equal(withOverride.texSource, 'override');

  // TEXTURE_ORIENTATION пуст в базах (решение владельца 21.12):
  // зерно листа берётся из tex панели; part() имеет tex=2 по умолчанию.
  const noDb = resolveMaterialParams(part(), null, null);
  assert.equal(noDb.tex, 2);
  assert.equal(noDb.texSource, 'panel');

  // tex панели отсутствует (0) — дефолт vertical=2
  const noTex = resolveMaterialParams(part({ tex: 0 }), null, null);
  assert.equal(noTex.tex, 2);
  assert.equal(noTex.texSource, 'panel');
});

test('sheet orientation: horizontal sheet texture (tex=1) swaps DB formats, not override formats', () => {
  const rowH = rowOf({
    ID_M: '1', ARTICLE: 'U708', NAME: 'LDSP White U708', GROUP_TYPE: '2',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00', TEXTURE_ORIENTATION: '1',
  });
  const dbH = { format: 2, fields: MATERIAL_FIELDS, rows: [rowH] };
  const fromDb = resolveMaterialParams(part(), dbH, null);
  assert.equal(fromDb.tex, 1);
  assert.deepEqual(fromDb.sheets, [{ w: 2780, h: 2050 }], 'DB format swapped: grain now along X');
  assert.equal(fromDb.sheetSource, 'db');

  // tex=1 from override also swaps the DB format
  const rowV = rowOf({
    ID_M: '1', ARTICLE: 'U708', NAME: 'LDSP White U708', GROUP_TYPE: '2',
    THICKNESS: '16.00', LENGTH: '2780.00', WIDTH: '2050.00', TEXTURE_ORIENTATION: '2',
  });
  const dbV = { format: 2, fields: MATERIAL_FIELDS, rows: [rowV] };
  assert.deepEqual(
    resolveMaterialParams(part(), dbV, { tex: 1 }).sheets,
    [{ w: 2780, h: 2050 }],
    'override tex=1 swaps the DB format',
  );
  // manual override formats keep their entered orientation
  const manual = resolveMaterialParams(part(), dbH, { sheets: [{ w: 2500, h: 1250 }] });
  assert.deepEqual(manual.sheets, [{ w: 2500, h: 1250 }], 'override sheets are not swapped');
  assert.equal(manual.sheetSource, 'override');
});
