// tools/furn.test.mjs — тесты каталога фурнитуры.
//
// Запуск из корня проекта:
//   node --test tools/furn.test.mjs
//
// Часть тестов работает на настоящем Fasteners.config (путь — ../Fasteners.config
// от корня проекта, можно переопределить переменной окружения FURN_CONFIG).
// Если файла нет — эти тесты пропускаются (skip), а не падают.
// Тесты хелперов src/furn/catalog.js идут на синтетическом JSON и браузер не нуждают.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseConfigBuffer, buildCatalog } from './furn-export.mjs';
import {
  groupTree, searchFasteners, fastenerById, tableFor, planCount, schemesFor,
  schemeByName, groupNameOf, fastenerTitle, fastenerArticle, catalogStats,
  loadFurniture, resetFurnitureCache,
} from '../src/furn/catalog.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONFIG = process.env.FURN_CONFIG || path.resolve(ROOT, '..', 'Fasteners.config');
const HAS_CONFIG = fs.existsSync(CONFIG);

// ─────────────────────────── синтетический каталог ───────────────────────────

const SYNTH = {
  generated: '2026-01-01T00:00:00.000Z',
  source: { config: 'Fasteners.config', records: 10 },
  groups: [
    {
      id: 'g0', name: 'Петли', class: 4,
      fasteners: [
        {
          id: 'g0-f0', name: 'Петля накладная\rART-001', class: 4, type: 1,
          params: {
            Thick1: 16, Thick2: 16, HingeOffset: 16, PrimStep: 32, AdditStep: 32,
            StartIndent: 60, EndIndent: 0, MinWidth: 0, MinLength: 0,
            Plane1: null, Plane2: null, Plane1Holes: null, Plane2Holes: null,
          },
          dims: { A: null, D: 35, H: 13, Y: 22 },
          table: [
            { length: 1000, furnCount: 2 },
            { length: 1700, furnCount: 3 },
            { length: 0, furnCount: null },
          ],
          furniture: [{ name: 'Петля\rART-001', file: 'a/b.fr3d', size: { x: 0, y: 0, z: 0 }, cacheBytes: 10 }],
        },
        {
          id: 'g0-f1', name: 'Петля без таблицы', class: 4, type: null,
          params: {}, dims: {}, table: [], furniture: [],
        },
      ],
    },
    {
      id: 'g1', name: 'Схемы', class: 13,
      fasteners: [
        {
          id: 'g1-f0', name: 'Sensys H1', class: 13, type: 1,
          params: { Thick1: 16, Thick2: 16, HingeOffset: 16, PrimStep: 32, AdditStep: 32, StartIndent: 60, EndIndent: 0, MinWidth: 0, MinLength: 0, Plane1: null, Plane2: null, Plane1Holes: null, Plane2Holes: null },
          dims: {}, table: [{ length: 1000, furnCount: 2 }], furniture: [],
        },
      ],
    },
  ],
  schemes: [
    { id: 's0', name: 'Sensys H1', file: 'x.fr3d', class: 13, type: 1, params: {}, table: [{ length: 1000, furnCount: 2 }], groupName: 'Hettich', sourceFile: 'a.config' },
    { id: 's1', name: 'Прочее', file: null, class: 5, type: 2, params: {}, table: [], groupName: null, sourceFile: null },
  ],
};

// ─────────────────────────── хелперы catalog.js ───────────────────────────

test('groupTree: дерево групп с числом позиций, отсортированное по имени', () => {
  const t = groupTree(SYNTH);
  assert.equal(t.length, 2);
  assert.deepEqual(t.map(x => x.name), ['Петли', 'Схемы']);
  assert.equal(t[0].count, 2);
  assert.equal(t[0].class, 4);
  assert.equal(t[0].id, 'g0');
});

test('searchFasteners: поиск по имени и по артикулу', () => {
  assert.equal(searchFasteners(SYNTH, '').length, 3);
  assert.equal(searchFasteners(SYNTH, '', 'g0').length, 2);
  const byName = searchFasteners(SYNTH, 'накладная');
  assert.equal(byName.length, 1);
  assert.equal(byName[0].id, 'g0-f0');
  const byArticle = searchFasteners(SYNTH, 'ART-001');
  assert.equal(byArticle.length, 1);
  assert.equal(byArticle[0].id, 'g0-f0');
  assert.equal(searchFasteners(SYNTH, 'нет такого').length, 0);
});

test('fastenerById: поиск позиции по идентификатору', () => {
  assert.equal(fastenerById(SYNTH, 'g1-f0').name, 'Sensys H1');
  assert.equal(fastenerById(SYNTH, 'нет'), null);
  assert.equal(fastenerById(null, 'g0-f0'), null);
});

test('fastenerTitle / fastenerArticle: имя делится на описание и артикул', () => {
  const f = fastenerById(SYNTH, 'g0-f0');
  assert.equal(fastenerTitle(f), 'Петля накладная');
  assert.equal(fastenerArticle(f), 'ART-001');
  assert.equal(fastenerTitle(fastenerById(SYNTH, 'g0-f1')), 'Петля без таблицы');
});

test('groupNameOf: имя группы по позиции', () => {
  assert.equal(groupNameOf(SYNTH, 'g0-f0'), 'Петли');
  assert.equal(groupNameOf(SYNTH, 'g1-f0'), 'Схемы');
});

test('tableFor: ближайшая строка с Length ≥ заданной длины', () => {
  const f = fastenerById(SYNTH, 'g0-f0');
  assert.deepEqual(tableFor(f, 1000), { length: 1000, furnCount: 2 });
  assert.deepEqual(tableFor(f, 1200), { length: 1700, furnCount: 3 });
  assert.deepEqual(tableFor(f, 1700), { length: 1700, furnCount: 3 });
  // большей строки нет — по умолчанию null, с saturate — последняя строка
  assert.equal(tableFor(f, 2500), null);
  assert.deepEqual(tableFor(f, 2500, { saturate: true }), { length: 1700, furnCount: 3 });
  // строки без furnCount (пустые, Length=0) не учитываются — берётся ближайшая заполненная
  assert.deepEqual(tableFor(f, 0), { length: 1000, furnCount: 2 });
  assert.equal(tableFor(fastenerById(SYNTH, 'g0-f1'), 1000), null);
});

test('planCount: число фурнитуры по таблице', () => {
  const f = fastenerById(SYNTH, 'g0-f0');
  assert.equal(planCount(f, 1000), 2);
  assert.equal(planCount(f, 1500), 3);
  assert.equal(planCount(f, 5000), null);
  assert.equal(planCount(fastenerById(SYNTH, 'g0-f1'), 1000), null);
});

test('schemesFor: схемы по классу или по типу', () => {
  assert.equal(schemesFor(SYNTH, 13).length, 1);
  assert.equal(schemesFor(SYNTH, 13)[0].name, 'Sensys H1');
  assert.equal(schemesFor(SYNTH, 2).length, 1);      // по типу
  assert.equal(schemesFor(SYNTH, 99).length, 0);
  assert.equal(schemesFor(SYNTH, null).length, 2);
  assert.equal(schemeByName(SYNTH, 'Sensys H1').id, 's0');
  assert.equal(schemeByName(SYNTH, 'нет'), null);
});

test('catalogStats: сводка по каталогу', () => {
  const s = catalogStats(SYNTH);
  assert.equal(s.groups, 2);
  assert.equal(s.fasteners, 3);
  assert.equal(s.withTable, 2);
  assert.equal(s.tableRows, 4);
  assert.equal(s.schemes, 2);
});

test('loadFurniture: успешная загрузка (data-url) и устойчивость к отсутствующему файлу', async () => {
  resetFurnitureCache();
  const json = JSON.stringify(SYNTH);
  const ok = await loadFurniture('data:application/json,' + encodeURIComponent(json));
  assert.equal(ok.groups.length, 2);
  assert.equal(ok.groups[0].fasteners.length, 2);
  assert.equal(ok.error, null);

  resetFurnitureCache();
  const bad = await loadFurniture('file:///нет/такого/furniture.json');
  assert.equal(bad.groups.length, 0);
  assert.equal(bad.schemes.length, 0);
  assert.ok(bad.error, 'в пустом каталоге должна быть причина ошибки');
});

// ─────────────────────────── настоящий Fasteners.config ───────────────────────────

test('Fasteners.config: разбор контейнера — записей больше 10000', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const buf = fs.readFileSync(CONFIG);
  const parsed = parseConfigBuffer(buf);
  assert.ok(parsed.recordCount > 10000, 'записей должно быть > 10000, получено ' + parsed.recordCount);
  assert.equal(parsed.recordCount, 11365);
});

test('Fasteners.config: есть группы с именами и позициями', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  assert.equal(cat.groups.length, 33);
  assert.ok(cat.groups.every(g => typeof g.name === 'string' && g.name.length > 0), 'у всех групп должно быть имя');
  const t2 = groupTree(cat);
  assert.equal(t2.length, 33);
  assert.ok(t2.some(g => g.name === 'Схемы'), 'должна быть группа «Схемы»');
  assert.equal(cat.stats.fasteners, 267);
});

test('Fasteners.config: у позиций есть параметрическая таблица (968 строк в каталоге)', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const withTable = cat.groups.flatMap(g => g.fasteners).filter(f => f.table.length);
  assert.equal(withTable.length, 121, 'позиций с таблицей должно быть 121');
  const totalRows = cat.groups.flatMap(g => g.fasteners).reduce((n, f) => n + f.table.length, 0);
  assert.equal(totalRows, 968, 'строк в таблицах должно быть 968');

  // planCount по реальной таблице: ближайшая большая длина
  const f = withTable.find(x => x.table.some(r => r.furnCount !== null));
  assert.ok(f, 'нужна позиция с заполненной таблицей');
  const first = f.table.find(r => r.furnCount !== null);
  assert.equal(planCount(f, first.length), first.furnCount);
  assert.equal(tableFor(f, first.length).length, first.length);
});

test('Fasteners.config: параметры позиции вытащены (толщины, шаги, отступы)', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const f = cat.groups.flatMap(g => g.fasteners).find(x => x.params.Thick1 != null && x.table.length);
  assert.ok(f, 'нужна позиция с параметрами');
  assert.equal(typeof f.params.Thick1, 'number');
  assert.equal(typeof f.params.Thick2, 'number');
  assert.equal(typeof f.params.PrimStep, 'number');
  assert.equal(typeof f.params.AdditStep, 'number');
  assert.equal(typeof f.params.StartIndent, 'number');
  assert.equal(typeof f.params.EndIndent, 'number');
  // отсутствующие поля — null, а не 0
  assert.equal(f.params.Plane1, null);
  assert.equal(f.params.Plane2, null);
  assert.equal(f.dims.A, null);
});

test('Fasteners.config: собранный каталог сериализуется в JSON без потерь', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const back = JSON.parse(JSON.stringify(cat));
  assert.equal(back.groups.length, cat.groups.length);
  assert.equal(back.groups[0].fasteners.length, cat.groups[0].fasteners.length);
  // структура позиции
  const f = back.groups.flatMap(g => g.fasteners).find(x => x.table.length);
  for (const k of ['id', 'name', 'class', 'type', 'params', 'dims', 'table', 'furniture']) {
    assert.ok(k in f, 'в позиции должен быть ключ ' + k);
  }
  for (const k of ['Thick1', 'Thick2', 'HingeOffset', 'PrimStep', 'AdditStep', 'StartIndent', 'EndIndent', 'MinWidth', 'MinLength', 'Plane1', 'Plane2', 'Plane1Holes', 'Plane2Holes']) {
    assert.ok(k in f.params, 'в параметрах должен быть ключ ' + k);
  }
  for (const k of ['A', 'D', 'H', 'Y']) {
    assert.ok(k in f.dims, 'в габаритах должен быть ключ ' + k);
  }
});
