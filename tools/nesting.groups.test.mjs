// tools/nesting.groups.test.mjs — nesting groups store + effective config
// priority (src/nesting/groups-store.js). ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createGroupsStore, effectiveMaterialParams, materialsOfParts,
  normalizeGroup, normalizePostSettings, normalizeSaw, SAW_DEFAULTS,
  NESTING_GROUPS_KEY,
} from '../src/nesting/groups-store.js';
import { createMaterialOverrides, materialKeyOf } from '../src/nesting/material-params.js';
import { buildServerPayload } from '../src/nesting/server.js';

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    dump: () => m,
  };
}
let seq = 0;
const idgen = () => `g${(seq += 1)}`;
const part = (o = {}) => ({
  part_id: 'P1', pos: 1, name: 'Side', qty: 2, thickness: 16,
  material: 'LDSP White', matArt: 'U708', tex: 2, ...o,
});

test('store: create/rename/update/remove group, assignment persisted', () => {
  seq = 0;
  const storage = fakeStorage();
  const store = createGroupsStore({ storage, idgen });
  const g = store.createGroup('Base 16', { sheets: [{ w: 2440, h: 1220 }], kerf: 4 });
  assert.equal(g.id, 'g1');
  assert.deepEqual(g.postprocessors, [], 'no postprocessors by default (DXF export is always available)');
  assert.deepEqual(g.strategies, ['sparrow', 'extreme', 'blf'], 'default race trio');
  store.renameGroup(g.id, 'LDSP 16');
  store.updateGroup(g.id, { postprocessors: ['filato_csv'], strategies: ['guillotine'], spacing: 3, rotation: 'grain' });
  const key = materialKeyOf(part());
  store.assign(key, g.id);
  assert.equal(store.groupFor(key).name, 'LDSP 16');
  assert.ok(storage.dump().has(NESTING_GROUPS_KEY));

  const reloaded = createGroupsStore({ storage, idgen });
  assert.equal(reloaded.groups().length, 1);
  assert.deepEqual(reloaded.groupFor(key).postprocessors, ['filato_csv']);
  assert.deepEqual(reloaded.groupFor(key).strategies, ['guillotine']);
  assert.equal(reloaded.groupFor(key).spacing, 3);

  store.removeGroup(g.id);
  assert.equal(store.groupFor(key), null, 'removing a group unassigns its materials');
  assert.deepEqual(store.groups(), []);
});

test('no group: material is not configured and stays out of the payload', () => {
  seq = 100;
  const store = createGroupsStore({ storage: fakeStorage(), idgen });
  const override = createMaterialOverrides({ storage: fakeStorage() });
  const p1 = part();
  const p2 = part({ part_id: 'P2', pos: 2, matArt: 'W1000', material: 'Oak' });
  const mats = materialsOfParts([p1, p2], null, override, store);
  assert.equal(mats.length, 2);
  assert.ok(mats.every((m) => !m.configured && !m.groupId));
  assert.equal(effectiveMaterialParams(p1, null, override, store).configured, false);

  const g = store.createGroup('Only U708');
  store.assign(materialKeyOf(p1), g.id);
  const mats2 = materialsOfParts([p1, p2], null, override, store);
  const configured = mats2.filter((m) => m.configured);
  assert.equal(configured.length, 1);
  assert.equal(configured[0].key, materialKeyOf(p1));

  const payload = buildServerPayload(
    { version: 1, units: 'mm', params: {}, parts: [p1, p2] },
    configured,
    { spacing: 2 },
  );
  assert.equal(payload.materials.length, 1, 'unassigned material excluded from server request');
  assert.equal(payload.materials[0].key, materialKeyOf(p1));
  assert.equal(payload.params.spacing, 2);
});

test('priority: group > per-material override > db/fallback', () => {
  seq = 200;
  const storage = fakeStorage();
  const store = createGroupsStore({ storage, idgen });
  const overrides = createMaterialOverrides({ storage: fakeStorage() });
  const key = materialKeyOf(part());
  overrides.setMaterial(key, {
    sheets: [{ w: 2000, h: 1000 }], trimMm: 7, kerf: 9, rotation: 'fixed',
  });
  // baseline: override wins over fallback
  let eff = effectiveMaterialParams(part(), null, overrides, store);
  assert.equal(eff.kerf, 9);
  assert.equal(eff.sheetSource, 'override');

  const g = store.createGroup('G', {
    postprocessor: 'selco_xml', kerf: 3, spacing: 2, trimMm: 5,
    rotation: 'grain', sheets: [{ w: 2500, h: 1200 }],
  });
  store.assign(key, g.id);
  eff = effectiveMaterialParams(part(), null, overrides, store);
  assert.deepEqual(
    {
      postprocessor: eff.postprocessor, kerf: eff.kerf, spacing: eff.spacing,
      trimMm: eff.trimMm, rotation: eff.rotation, sheets: eff.sheets, sheetSource: eff.sheetSource,
    },
    {
      postprocessor: 'selco_xml', kerf: 3, spacing: 2,
      trimMm: 5, rotation: 'grain', sheets: [{ w: 2500, h: 1200 }], sheetSource: 'group',
    },
  );

  // group fields cleared -> fall through to the per-material override
  store.updateGroup(g.id, { kerf: null, trimMm: null, rotation: null, sheets: [] });
  eff = effectiveMaterialParams(part(), null, overrides, store);
  assert.equal(eff.kerf, 9);
  assert.equal(eff.trimMm, 7);
  assert.equal(eff.rotation, 'fixed');
  assert.deepEqual(eff.sheets, [{ w: 2000, h: 1000 }], 'empty group sheets fall back per-material');
  assert.equal(eff.sheetSource, 'override');
});

test('normalize: bazis strategy dropped (it is a postprocessor), packAxis validated', () => {
  const g = normalizeGroup({ id: 'x', strategies: ['bazis', 'sparrow', 'junk'], packAxis: 'y', postprocessor: 'bazis' });
  assert.deepEqual(g.strategies, ['sparrow']);
  assert.equal(g.packAxis, 'y');
  assert.deepEqual(g.postprocessors, [], 'legacy bazis postprocessor dropped');
  const g2 = normalizeGroup({ id: 'y', postprocessor: 'selco_xml' });
  assert.deepEqual(g2.postprocessors, ['selco_xml'], 'legacy selco migrates to the array');
  assert.equal(g2.packAxis, null);
});

test('postSettings: private per-post fields normalised, unknown posts dropped', () => {
  const ps = normalizePostSettings({
    filato_csv: { fileNameTemplate: ' {order}-{material} ', material: ' LDSP 16 ', enabled: 0 },
    selco_xml: { file_name_template: 'selco-{order}' },
    bazis: { fileNameTemplate: 'nope' },
    dxf: 'junk',
  });
  assert.deepEqual(ps, {
    filato_csv: { fileNameTemplate: '{order}-{material}', material: 'LDSP 16', enabled: false },
    selco_xml: { fileNameTemplate: 'selco-{order}' },
  });
  assert.deepEqual(normalizePostSettings(null), {});
  assert.deepEqual(normalizePostSettings({ filato_csv: { fileNameTemplate: '  ' } }), {}, 'empty entry dropped');

  // roundtrip through the store + effective params of an assigned material
  seq = 300;
  const storage = fakeStorage();
  const store = createGroupsStore({ storage, idgen });
  const g = store.createGroup('Posts', {
    postprocessors: ['filato_csv'],
    postSettings: { filato_csv: { fileNameTemplate: '{order}-{material}', material: 'LDSP 16' } },
  });
  const key = materialKeyOf(part());
  store.assign(key, g.id);
  const reloaded = createGroupsStore({ storage, idgen });
  assert.deepEqual(reloaded.groupFor(key).postSettings, {
    filato_csv: { fileNameTemplate: '{order}-{material}', material: 'LDSP 16' },
  });
  const eff = effectiveMaterialParams(part(), null, createMaterialOverrides({ storage: fakeStorage() }), reloaded);
  assert.deepEqual(eff.postSettings, {
    filato_csv: { fileNameTemplate: '{order}-{material}', material: 'LDSP 16' },
  });
});

test('saw: bazis common defaults from the original shop config, criteria normalized', () => {
  assert.deepEqual(normalizeSaw(null), SAW_DEFAULTS);
  assert.equal(SAW_DEFAULTS.maxStripLen, 3000);
  assert.equal(SAW_DEFAULTS.maxTurns, 99);
  assert.equal(SAW_DEFAULTS.firstCut, 'y');
  const s = normalizeSaw({ maxTurns: null, maxStripLen: null, criteria: ['turns', 'kim', 'turns', 'junk'], bazisSort: 'nope' });
  assert.equal(s.maxTurns, null, 'null turns kept as unlimited');
  assert.equal(s.maxStripLen, 0, 'null limit kept as no-limit');
  assert.deepEqual(s.criteria.slice(0, 2), ['turns', 'kim']);
  assert.equal(s.criteria.length, 7, 'missing criteria appended in canonical place');
  assert.equal(s.bazisSort, 'auto');
  const g = normalizeGroup({ id: 'x', saw: { maxCutLen: 2500 } });
  assert.equal(g.saw.maxCutLen, 2500);
  assert.equal(g.saw.maxPanelSize, SAW_DEFAULTS.maxPanelSize);
});

test('postSettings: outputDir and folder flags from the original post body', () => {
  const ps = normalizePostSettings({
    filato_csv: { fileNameTemplate: '{order}-{sheet}', outputDir: 'filato/out', createOrderFolder: 1, createMaterialFolder: true },
    selco_xml: { create_order_folder: 0 },
  });
  assert.deepEqual(ps.filato_csv, {
    fileNameTemplate: '{order}-{sheet}', outputDir: 'filato/out',
    createOrderFolder: true, createMaterialFolder: true,
  });
  assert.equal(ps.selco_xml, undefined, 'empty post settings dropped');
});

test('migration v1->v2: landscape group sheets flipped to portrait once', () => {
  const storage = fakeStorage();
  storage.setItem(NESTING_GROUPS_KEY, JSON.stringify({
    version: 1,
    groups: [{
      id: 'g1', name: 'Old', sheets: [{ w: 2800, h: 2070 }, { w: 2070, h: 2780 }, { w: 2440, h: 1220 }],
    }],
    assignment: {},
  }));
  const store = createGroupsStore({ storage, idgen });
  assert.deepEqual(store.groups()[0].sheets, [
    { w: 2070, h: 2800 }, { w: 2070, h: 2780 }, { w: 2440, h: 1220 },
  ], 'old width-first entry flipped; portrait and fallback untouched');
  store.updateGroup('g1', { kerf: 5 });
  const reloaded = createGroupsStore({ storage, idgen });
  assert.deepEqual(reloaded.groups()[0].sheets[0], { w: 2070, h: 2800 }, 'v2 not flipped again');
});

test('shop: saw/engine/posts priority over group legacy values', () => {
  seq = 0;
  const storage = fakeStorage();
  const store = createGroupsStore({ storage, idgen });
  const g = store.createGroup('G', {
    sheets: [{ w: 1000, h: 1000 }], postprocessors: ['filato_csv'],
    saw: { maxStripLen: 1111 }, engine: { seed: 5 },
    postSettings: { filato_csv: { material: 'GroupMat' } },
  });
  const key = materialKeyOf(part());
  store.assign(key, g.id);
  const ov = createMaterialOverrides({ storage: fakeStorage() });
  let eff = effectiveMaterialParams(part(), null, ov, store);
  assert.equal(eff.saw.maxStripLen, 1111, 'group saw before shop is touched');
  store.updateShopSaw({ maxStripLen: 2222 });
  store.updateShopEngine({ seed: 9 });
  store.updateShopPost('filato_csv', { material: 'ShopMat', fileNameTemplate: '{order}' });
  eff = effectiveMaterialParams(part(), null, ov, store);
  assert.equal(eff.saw.maxStripLen, 2222, 'shop saw wins once set');
  assert.equal(eff.engine.seed, 9, 'shop engine wins once set');
  assert.equal(eff.postSettings.filato_csv.material, 'GroupMat', 'group post field wins over shop');
  assert.equal(eff.postSettings.filato_csv.fileNameTemplate, '{order}', 'shop post field fills the rest');
  const reloaded = createGroupsStore({ storage, idgen });
  assert.equal(reloaded.getShop().saw.maxStripLen, 2222, 'shop persisted');
});

test('empty/invalid group sheets are dropped, never a broken format', () => {
  assert.deepEqual(normalizeGroup({ id: 'x', sheets: [{ w: 0, h: 5 }, { w: 100, h: 50 }] }).sheets, [{ w: 100, h: 50 }]);
  assert.deepEqual(normalizeGroup({ id: 'x', sheets: 'junk' }).sheets, []);
  assert.equal(normalizeGroup(null), null);
  assert.equal(normalizeGroup({ name: 'no id' }), null);
});
