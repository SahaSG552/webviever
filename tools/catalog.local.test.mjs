import test from 'node:test';
import assert from 'node:assert/strict';

function mockStorage() {
  const m = new Map();
  globalThis.localStorage = {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

const { fields, row } = (() => {
  const f = ['ID_M', 'ARTICLE', 'NAME', 'GROUP_TYPE', 'ID_GRM', 'GROUP_NAME', 'THICKNESS', 'WIDTH', 'COLOR', 'ISTAPE'];
  const row = ['1', 'A1', 'ЛДСП 16', '2', '4', '16мм', '16.00', '2050.00', '8369910', '0'];
  return { fields: f, row };
})();

function db() {
  const F = {};
  fields.forEach((f, i) => { F[f] = i; });
  return { F, fields, rows: [row.slice()], stamp: 's1', total: 1 };
}

test('локальный слой материалов: добавление, правка, удаление', async () => {
  mockStorage();
  const m = await import('../src/catalog/local.js');
  m.resetMaterialCatalog();
  const base = db();
  assert.equal(m.applyMaterialCatalog(base).rows.length, 1);

  const added = m.newMaterial({ NAME: 'Новый лист', ARTICLE: 'NEW', THICKNESS: '18.00' });
  m.saveMaterial(added, 's1');
  const merged = m.applyMaterialCatalog(base);
  assert.equal(merged.rows.length, 2);
  assert.equal(merged.rows[1][merged.F.NAME], 'Новый лист');
  assert.equal(merged.total, 2);

  const edit = { ...added, NAME: 'Новый лист (правка)' };
  m.saveMaterial(edit, 's1');
  const merged2 = m.applyMaterialCatalog(base);
  assert.equal(merged2.rows.find(r => r[merged2.F.ID_M] === added.ID_M)[merged2.F.NAME], 'Новый лист (правка)');

  m.deleteMaterial('1');
  const merged3 = m.applyMaterialCatalog(base);
  assert.equal(merged3.rows.some(r => r[merged3.F.ID_M] === '1'), false);

  m.resetMaterialCatalog();
  assert.equal(m.readMaterialCatalog().items && Object.keys(m.readMaterialCatalog().items).length, 0);
});

test('локальный слой фурнитуры: новая позиция попадает в группу', async () => {
  mockStorage();
  const m = await import('../src/catalog/local.js');
  m.resetFurnitureCatalog();
  const cat = {
    groups: [{ id: 'g1', name: 'Крепёж', class: 1, fasteners: [{ id: 'g1-f0', key: 'k0', name: 'Старый', class: 1 }] }],
    schemes: [], stats: {},
  };
  const nf = m.newFurniture({ class: 2, name: 'Новый эксцентрик' });
  m.saveFurniture(nf, 'g1');
  const merged = m.applyFurnitureCatalog(cat);
  assert.equal(merged.groups[0].fasteners.length, 2);
  assert.equal(merged.groups[0].fasteners[1].name, 'Новый эксцентрик');

  m.saveFurniture({ ...nf, key: nf.key, name: 'Переименован' }, 'g1');
  const merged2 = m.applyFurnitureCatalog(cat);
  assert.equal(merged2.groups[0].fasteners.find(f => f.key === nf.key).name, 'Переименован');

  m.deleteFurniture('k0');
  const merged3 = m.applyFurnitureCatalog(cat);
  assert.equal(merged3.groups[0].fasteners.some(f => f.key === 'k0'), false);
  m.resetFurnitureCatalog();
});
