// tools/furn.mount.test.mjs — F4: чистый план монтажа фурнитуры.
//
// Запуск: node --test tools/furn.mount.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildCatalog, defaultConfigPath } from './furn-export.mjs';
import { mountDrills, mountName, mountQuat, normalizeMountInfo } from '../src/furn/mount.js';
import { freshInfo, buildInfo } from '../src/furn/info.js';
import { loadFurniture, resetFurnitureCache } from '../src/furn/catalog.js';

const CONFIG = process.env.FURN_CONFIG || defaultConfigPath();
const HAS_CONFIG = fs.existsSync(CONFIG);

test('mountDrills: конфирмат — отверстие в пласть и отверстие в торец', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const conf = cat.groups.flatMap(g => g.fasteners).find(f => f.key === '32b14b775760967e');
  assert.ok(conf && conf.info);
  const dr = mountDrills(conf.info);
  // d1 = 8 (пласть первой панели), d2 = 5 (торец второй), h = 50
  assert.equal(dr.length, 2);
  assert.equal(dr[0].r, 4);
  assert.equal(dr[0].depth, 50);
  assert.equal(dr[0].axis, 2);
  assert.equal(dr[0].sign, 1);
  assert.equal(dr[1].r, 2.5, 'второе отверстие — из d2, а не копия первого');
  assert.equal(dr[1].depth, 50);
  // ось ответной детали в паспорте не задана — не выдумываем
  assert.equal(dr[1].axis, -1);
  assert.ok(dr[1].unplaced, 'форма без оси помечена');
});

test('mountDrills: формы плоскостей стоят по своим координатам', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const f = cat.groups.flatMap(g => g.fasteners)
    .find(x => x.info && x.info.drilling.panel1.length && x.info.drilling.panel2.length);
  assert.ok(f, 'нужна позиция с Plane1/Plane2');
  const dr = mountDrills(f.info);
  assert.equal(dr.length, f.info.drilling.panel1.length + f.info.drilling.panel2.length);
  assert.ok(dr.every(x => x.r > 0 && x.depth > 0));
  // координаты берутся из паспорта, а не из начала координат
  const forms = f.info.drilling.panel1.concat(f.info.drilling.panel2);
  forms.forEach((form, i) => {
    assert.equal(dr[i].x, form.x || 0);
    assert.equal(dr[i].y, form.y || 0);
  });
});

test('mountDrills: петля — чашка в фасад и два отверстия планки в боковину', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const hinge = cat.groups.flatMap(g => g.fasteners)
    .find(f => f.class === 4 && f.dims && f.dims.D > 0 && f.dims.X2 > 0);
  assert.ok(hinge, 'нужна петля с чашкой и планкой');
  // свежий паспорт: в замороженном info петли форм нет
  const info = freshInfo(hinge, { groupName: 'Петли' });
  assert.equal(info.drilling.source, 'dims (hinge)');
  assert.equal(info.drilling.panel1.length, 1, 'чашка');
  assert.equal(info.drilling.panel2.length, 2, 'планка');
  assert.ok(info.drilling.panel2.length > 0, 'paired = true');

  const dr = mountDrills(info);
  assert.equal(dr.length, 3);
  const cup = dr.find(d => d.r === info.drilling.panel1[0].d / 2);
  assert.ok(cup, 'чашка есть');
  assert.equal(cup.axis, 2);
  assert.equal(cup.y, info.drilling.panel1[0].y);
  const plates = dr.filter(d => d !== cup);
  assert.deepEqual(plates.map(d => d.x).sort((a, b) => a - b), [-info.hinge.plate.spacing / 2, info.hinge.plate.spacing / 2]);
  // формы не схлопываются в одну точку
  const points = new Set(dr.map(d => d.x + '|' + d.y));
  assert.equal(points.size, 3, 'каждая форма — в своей точке');
});

test('mountDrills: формы без координат помечаются, а не выдумываются', () => {
  const dr = mountDrills({ drilling: { panel1: [{ d: 8, depth: 50 }], panel2: [] } });
  assert.equal(dr.length, 1);
  assert.equal(dr[0].x, 0);
  assert.equal(dr[0].unplaced, 'в паспорте нет координат');
});

test('mountDrills: явная ось вызывающего важнее правил по умолчанию', () => {
  const info = { drilling: { panel1: [{ d: 8, depth: 50, x: 5, y: 6 }], panel2: [{ d: 5, depth: 20, x: -7 }] } };
  const dr = mountDrills(info, { axis: 0, sign: -1 });
  assert.ok(dr.every(d => d.axis === 0 && d.sign === -1));
  assert.ok(dr.every(d => !d.unplaced));
  assert.deepEqual(dr.map(d => [d.x, d.y]), [[5, 6], [-7, 0]]);
});

test('freshInfo: петля получает чашку и планку, ручные тексты сохраняются', (t) => {
  if (!HAS_CONFIG) return t.skip('Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const conf = cat.groups.flatMap(g => g.fasteners).find(f => f.key === '32b14b775760967e');
  assert.ok(conf, 'нужен конфирмат');
  // в замороженном паспорте петли форм нет — свежий их считает
  const info = freshInfo(conf, { groupName: 'Евровинты' });
  assert.equal(info.drilling.panel1[0].d1, 8);
  assert.match(info.meaning.summary, /стягивает/i, 'ручное уточнение из --info на месте');
  assert.deepEqual(info.install, conf.info.install, 'ручные шаги установки не потеряны');
  // без замороженного info — просто свежий паспорт
  const bare = freshInfo({ ...conf, info: null }, { groupName: 'Евровинты' });
  assert.equal(bare.drilling.panel1[0].d1, 8);
  assert.equal(bare.confidence, buildInfo(conf, { groupName: 'Евровинты' }).confidence);
});

test('каталог браузера не теряет собственное сверление позиции (drill)', async () => {
  // normalize() в catalog.js раньше выбрасывал поле drill — buildInfo в браузере
  // не видел отверстия простых позиций, и установка теряла присадку.
  resetFurnitureCache();
  const synth = {
    groups: [{ id: 'g0', name: 'Евровинты', class: 1, fasteners: [{
      id: 'g0-f0', key: 'k-conf', name: 'Конфирмат 7х50\rKON', class: 1, type: null,
      params: {}, dims: {}, table: [], furniture: [], planes: [],
      drill: { d1: 8, d2: 5, h: 50, h1: 0, h2: null, x: null, y: null },
      info: null,
    }] }],
    schemes: [],
  };
  const cat = await loadFurniture('data:application/json,' + encodeURIComponent(JSON.stringify(synth)));
  const f = cat.groups[0].fasteners[0];
  assert.equal(f.drill.d1, 8, 'drill пережил normalize');
  const dr = mountDrills(freshInfo(f, { groupName: 'Евровинты' }));
  assert.deepEqual(dr.map(d => d.r), [4, 2.5], 'пласть и торец из свежего паспорта');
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
