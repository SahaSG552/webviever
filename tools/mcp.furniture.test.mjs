// tools/mcp.furniture.test.mjs — F7: инструменты агента по фурнитуре.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createMcpTools } from '../src/mcp/tools.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'furniture.json'), 'utf8'));
const tools = createMcpTools({ loadCatalog: async () => CAT });

test('describe_furniture: паспорт, формы и установка', async () => {
  const r = await tools.describe_furniture({ key: '32b14b775760967e' });
  assert.equal(r.key, '32b14b775760967e');
  assert.equal(r.role, 'screw');
  assert.equal(r.infoErrors.length, 0);
  assert.match(r.info.meaning.summary, /стягивает/i);
  assert.equal(r.drilling.panel1[0].d1, 8);
  assert.ok(r.install.length >= 2);
});

test('describe_furniture: петля — свежий паспорт с чашкой и планкой', async () => {
  const hinge = CAT.groups.flatMap(g => g.fasteners || [])
    .find(f => Number(f.class) === 4 && f.dims && f.dims.D > 0 && f.dims.X2 > 0);
  assert.ok(hinge, 'нужна петля с габаритами чашки и планки');
  const r = await tools.describe_furniture({ key: hinge.key });
  assert.equal(r.info.drilling.source, 'dims (hinge)');
  assert.equal(r.drilling.panel1.length, 1, 'чашка');
  assert.equal(r.drilling.panel2.length, 2, 'планка');
  assert.equal(r.infoErrors.length, 0);
  const check = await tools.check_furniture({ key: hinge.key });
  assert.ok(!check.warnings.some(w => /нет форм сверления/.test(w)), 'у петли формы есть');
});

test('recommend_furniture: роль и монтаж фильтруют выдачу', async () => {
  const r = await tools.recommend_furniture({ role: 'hinge', panels: 2, limit: 5 });
  assert.ok(r.items.length > 0);
  assert.ok(r.items.every(x => x.role === 'hinge'));
  assert.ok(r.items.every(x => x.info && x.info.mount.panels === 2));
});

test('check_furniture: несовпадение толщины — ошибка, а не молчание', async () => {
  const r = await tools.check_furniture({ name: 'Евровинт', thick1: 18 });
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(x => x.id === 'thickness1'));
});

test('check_furniture: подходящая толщина — ok', async () => {
  const r = await tools.check_furniture({ name: 'Евровинт', thick1: 16 });
  assert.equal(r.ok, true);
});
