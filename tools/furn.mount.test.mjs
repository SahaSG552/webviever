// tools/furn.mount.test.mjs — F4: чистый план монтажа фурнитуры.
//
// Запуск: node --test tools/furn.mount.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildCatalog, defaultConfigPath } from './furn-export.mjs';
import { mountDrills, mountName, mountQuat, normalizeMountInfo } from '../src/furn/mount.js';

const CONFIG = process.env.FURN_CONFIG || defaultConfigPath();
const HAS_CONFIG = fs.existsSync(CONFIG);

test('mountDrills: форма конфирмата → r/depth из info', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const conf = cat.groups.flatMap(g => g.fasteners).find(f => f.key === '32b14b775760967e');
  assert.ok(conf && conf.info);
  const dr = mountDrills(conf.info);
  assert.equal(dr.length, 1);
  assert.equal(dr[0].r, 4);
  assert.equal(dr[0].depth, 50);
  assert.equal(dr[0].axis, 2);
  assert.equal(dr[0].sign, 1);
});

test('mountDrills: две плоскости дают две формы', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const f = cat.groups.flatMap(g => g.fasteners).find(x => x.info && x.info.drilling.panel1.length && x.info.drilling.panel2.length);
  assert.ok(f, 'нужна позиция с Plane1/Plane2');
  const dr = mountDrills(f.info);
  assert.equal(dr.length, 2);
  assert.ok(dr.every(x => x.r > 0 && x.depth > 0));
});

test('normalizeMountInfo: значение свойства и API-объект не теряются', () => {
  const api = normalizeMountInfo({ Name: 'Петля', FileName: 'h.f3d', Params: { x: 1 } });
  assert.equal(api.name, 'Петля');
  assert.equal(api.confidence, 'assumption');
  assert.deepEqual(api.drilling.panel1, []);
  assert.equal(mountName(api), 'Петля');
  const withInfo = normalizeMountInfo({ Name: 'Свойство', info: { name: 'Из info', drilling: { panel1: [] } } });
  assert.equal(withInfo.name, 'Из info');
});

test('mountQuat: 90° вокруг Z', () => {
  const q = mountQuat(90);
  assert.ok(Math.abs(q.z - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(q.w - Math.SQRT1_2) < 1e-9);
});
