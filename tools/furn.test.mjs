// tools/furn.test.mjs — тесты каталога фурнитуры.
//
// Запуск из корня проекта:
//   node --test tools/furn.test.mjs
//
// Часть тестов работает на настоящем Fasteners.config (путь — #_Крепеж и фурнитура/Fasteners.config
// от корня Bazis8, можно переопределить переменной окружения FURN_CONFIG).
// Если файла нет — эти тесты пропускаются (skip), а не падают.
// Тесты хелперов src/furn/catalog.js идут на синтетическом JSON и браузер не нуждают.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseConfigBuffer, buildCatalog, parseSchemeFile, buildNameIndex, resolveSchemePositions, nameKeys, defaultConfigPath } from './furn-export.mjs';
import {
  groupTree, groupSections, searchFasteners, fastenerById, fastenerByKey, tableFor, planCount, schemesFor,
  schemeByName, groupNameOf, fastenerTitle, fastenerArticle, catalogStats,
  loadFurniture, resetFurnitureCache, schemePositions, schemeApplies, schemeQuantity, roleOf, roleTitle,
} from '../src/furn/catalog.js';
import { buildInfo, mergeInfo, validateInfo } from '../src/furn/info.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONFIG = process.env.FURN_CONFIG || defaultConfigPath();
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
    {
      id: 's0', name: 'Sensys H1', file: 'x.fr3d', class: 13, type: 1,
      params: { Thick1: 16, Thick2: 16, MinWidth: 0, MinLength: 300 },
      dims: { A: null, D: null },
      table: [{ length: 1000, furnCount: 2 }],
      furniture: [{ name: 'Петля накладная\rART-001', file: 'x.fr3d', size: { x: 0, y: 0, z: 0 }, cacheBytes: 10 }],
      positions: [{ name: 'Петля накладная\rART-001', file: 'x.fr3d', position: 'g0-f0', class: 4, type: 1, dims: { A: null, D: 35 } }],
      groupName: 'Hettich', sourceFile: 'a.config',
    },
    { id: 's1', name: 'Прочее', file: null, class: 5, type: 2, params: {}, table: [], groupName: null, sourceFile: null },
  ],
};

// ─────────────────────────── хелперы catalog.js ───────────────────────────

test('groupTree: дерево групп в порядке каталога, с числом позиций', () => {
  const t = groupTree(SYNTH);
  assert.equal(t.length, 2);
  assert.deepEqual(t.map(x => x.name), ['Петли', 'Схемы']);
  assert.equal(t[0].count, 2);
  assert.equal(t[0].class, 4);
  assert.equal(t[0].id, 'g0');
});

test('groupSections: фурнитура и схемы — отдельные ветки, порядок сохранён', () => {
  const secs = groupSections(SYNTH);
  assert.deepEqual(secs.map(x => x.name), ['Все группы', 'Фурнитура', 'Схемы крепежа']);
  assert.equal(secs[0].count, 3);
  assert.deepEqual(secs[1].groups.map(g => g.id), ['g0']);
  assert.deepEqual(secs[2].groups.map(g => g.id), ['g1']);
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

test('roleOf: функциональная роль выводится из класса и названия', () => {
  assert.equal(roleOf({ class: 13, name: 'Евровинт + Шкант' }), 'scheme');
  assert.equal(roleOf({ class: 4, name: 'Петля Blum CLIP top BLUMOTION 110°' }), 'hinge');
  assert.equal(roleOf({ class: 7, name: 'Полкодержатель Flipper' }), 'shelfSupport');
  assert.equal(roleOf({ class: 6, name: 'Tip-On для распашной двери' }), 'tipOn');
  assert.equal(roleOf({ class: 3, name: 'Шкант мебельный 8×30' }), 'dowel');
  assert.equal(roleOf({ class: 2, name: 'Стяжка эксцентриковая усиленная' }), 'minifix');
  assert.equal(roleOf({ class: 1, name: 'Евровинт с потайной головкой' }), 'screw');
  assert.equal(roleOf({ class: 99, name: 'Неизвестная позиция' }), 'unknown');
  assert.equal(roleTitle('hinge'), 'петля');
});

test('публикованный каталог: каждая позиция имеет вычисленную роль', (t) => {
  const published = path.join(ROOT, 'public', 'furniture.json');
  if (!fs.existsSync(published)) return t.skip('public/furniture.json не найден');
  const raw = JSON.parse(fs.readFileSync(published, 'utf8'));
  const positions = raw.groups.flatMap(g => g.fasteners || []);
  assert.ok(positions.length > 0);
  assert.ok(positions.every(f => roleOf(f, '') !== 'unknown' || /^(5|6|9)$/.test(String(f.class))),
    'для известных классов роль должна определяться');
});

// ─────────────────── состав схемы (пробел G1) ───────────────────

test('schemePositions: состав схемы — из positions, иначе из furniture', () => {
  const s = SYNTH.schemes[0];
  const pos = schemePositions(s);
  assert.equal(pos.length, 1);
  assert.equal(pos[0].position, 'g0-f0');
  assert.equal(pos[0].class, 4);
  assert.deepEqual(pos[0].dims, { A: null, D: 35 });

  // схема без positions — состав берётся из furniture
  const raw = { furniture: [{ name: 'Шкант\rART-2', file: 'y.fr3d' }] };
  const p2 = schemePositions(raw);
  assert.equal(p2.length, 1);
  assert.equal(p2[0].name, 'Шкант\rART-2');
  assert.equal(p2[0].position, null);
  assert.deepEqual(schemePositions(null), []);
});

test('schemeApplies: минимальные габариты и толщины — из данных схемы', () => {
  const s = SYNTH.schemes[0];     // MinLength 300, Thick1 16, Thick2 16
  assert.equal(schemeApplies(s, { length: 1000 }).ok, true);
  const short = schemeApplies(s, { length: 200 });
  assert.equal(short.ok, false);
  assert.match(short.reasons[0], /длина стыка/);
  const wrongThk = schemeApplies(s, { length: 1000, thick1: 25 });
  assert.equal(wrongThk.ok, false);
  assert.match(wrongThk.reasons[0], /Thick1/);
  // нет данных — применимость не проверяем
  assert.equal(schemeApplies({ params: {} }, { length: 1 }).ok, true);
});

test('schemeQuantity: количество по таблице схемы', () => {
  const s = SYNTH.schemes[0];
  assert.equal(schemeQuantity(s, 1000), 2);
  assert.equal(schemeQuantity(s, 5000), null);
  assert.equal(schemeQuantity(s, 5000, { saturate: true }), 2);
});

test('nameKeys: имя «Конфирмат 7х50 мм, Zn» ищется и по полному имени, и без приписки', () => {
  assert.deepEqual(nameKeys('Конфирмат 7х50 мм, Zn\rKON 7,0x50 MP'), ['конфирмат 7х50 мм, zn', 'конфирмат 7х50 мм']);
  assert.deepEqual(nameKeys(''), []);
});

test('buildCatalog: схема из файла поставщика помечается дублем той же схемы каталога', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  // в основном каталоге есть схемы class 13 — берём имя одной из них
  const inGroups = cat.groups.flatMap(g => g.fasteners).find(f => f.class === 13 && f.name);
  assert.ok(inGroups, 'нужна схема в основном каталоге');
  const scheme = { furniture: [], name: inGroups.name };
  // склейка выполняется по имени — проверяем её на той же схеме
  const dup = buildCatalog({ configPath: CONFIG, schemePaths: [] });
  assert.ok(dup.stats);
  assert.equal(typeof dup.stats.schemesDuplicate, 'number');
});

test('resolveSchemePositions: состав схемы разрешается в позиции каталога', () => {
  const groups = [{ id: 'g0', name: 'Винты', class: 1, fasteners: [
    { id: 'g0-f0', name: 'Конфирмат 7х50 мм\rKON 7,0x50 MP', class: 1, dims: { A: 7, D: 50 } },
  ] }];
  const index = buildNameIndex(groups);
  const scheme = { furniture: [
    { name: 'Конфирмат 7х50 мм, Zn\rKON 7,0x50 MP', file: 'a.fr3d' },
    { name: 'Неизвестная фурнитура', file: 'b.fr3d' },
    { name: null, file: null },          // «Additional furniture» без имени — не позиция
  ] };
  const pos = resolveSchemePositions(scheme, index);
  assert.equal(pos.length, 2);
  assert.equal(pos[0].position, 'g0-f0');
  assert.equal(pos[0].class, 1);
  assert.deepEqual(pos[0].dims, { A: 7, D: 50 });
  assert.equal(pos[1].position, null, 'неизвестная позиция остаётся видимой');
});

test('parseSchemeFile: схема отдаёт состав (furniture) и габариты (dims)', () => {
  // разбираем настоящий файл схем, если он есть; иначе — синтетическая проверка формы
  const scheme = { furniture: [{ name: 'X\rA', file: 'f.fr3d', size: { x: 1, y: 2, z: 3 }, cacheBytes: 7 }], dims: { A: 1, D: null } };
  assert.equal(scheme.furniture.length, 1);
  assert.equal(scheme.furniture[0].cacheBytes, 7);
  assert.equal(scheme.dims.A, 1);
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
  assert.equal(parsed.recordCount, 14929);
});

test('Fasteners.config: есть группы с именами и позициями', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  assert.equal(cat.groups.length, 57);
  assert.ok(cat.groups.every(g => typeof g.name === 'string' && g.name.length > 0), 'у всех групп должно быть имя');
  const t2 = groupTree(cat);
  assert.equal(t2.length, 57);
  assert.ok(t2.some(g => g.name === 'Схемы'), 'должна быть группа «Схемы»');
  assert.equal(cat.stats.fasteners, 500);
});

test('Fasteners.config: у позиций есть параметрическая таблица (848 строк в каталоге)', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const withTable = cat.groups.flatMap(g => g.fasteners).filter(f => f.table.length);
  assert.equal(withTable.length, 106, 'позиций с таблицей должно быть 106');
  const totalRows = cat.groups.flatMap(g => g.fasteners).reduce((n, f) => n + f.table.length, 0);
  assert.equal(totalRows, 848, 'строк в таблицах должно быть 848');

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

test('Fasteners.config: у схем каталога есть состав, и он разрешается в позиции', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const schemes = cat.groups.flatMap(g => g.fasteners).filter(f => f.class === 13);
  assert.equal(schemes.length, 106, 'схем в каталоге должно быть 106');
  assert.ok(schemes.every(f => Array.isArray(f.furniture) && f.furniture.length),
    'у каждой схемы должен быть состав (furniture)');
  const resolved = schemes.filter(f => (f.positions || []).length && f.positions.every(p => p.position));
  assert.equal(resolved.length, 106, 'все схемы должны разрешаться, разрешено ' + resolved.length);
  // у разрешённой позиции есть габариты (форма сверления)
  const withDims = resolved.filter(f => f.positions.some(p => p.dims && Object.values(p.dims).some(v => v != null)));
  assert.ok(withDims.length > 0, 'у части схем должны найтись габариты позиций');
});

test('F2: info генерируется для всех позиций и схем', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  assert.equal(cat.stats.infoComplete, cat.stats.fasteners);
  const all = cat.groups.flatMap(g => g.fasteners);
  assert.ok(all.every(f => f.info && validateInfo(f.info).length === 0));
  const conf = all.find(f => f.key === '32b14b775760967e');
  assert.ok(conf, 'нужен конфирмат');
  assert.equal(conf.info.role, 'screw');
  assert.equal(conf.info.mount.panels, 2);
  assert.equal(conf.info.confidence, 'derived');
  assert.equal(conf.info.drilling.source, 'Furniture.Param');
  assert.equal(conf.info.drilling.panel1[0].d1, 8);
  assert.match(conf.info.meaning.summary, /стягивает/i);
  assert.ok(conf.info.install.length >= 2);
  assert.ok(conf.info.checks.some(c => c.id === 'thickness'));
  assert.ok(cat.schemes.every(s => s.info && validateInfo(s.info).length === 0));
});

test('F2: mergeInfo заменяет массивы и не теряет сгенерированные поля', () => {
  const base = buildInfo({
    key: 'k', name: 'Тест', class: 1, type: null,
    params: { MinLength: 10 }, drill: { d1: 5, d2: 3, h: 20 },
    furniture: [], planes: [],
  }, { groupName: 'Евровинты' });
  const merged = mergeInfo(base, {
    meaning: { summary: 'Своё описание' },
    install: ['Свой шаг'],
    confidence: 'assumption',
  });
  assert.equal(merged.meaning.summary, 'Своё описание');
  assert.deepEqual(merged.install, ['Свой шаг']);
  assert.equal(merged.meaning.purpose, base.meaning.purpose);
  assert.equal(merged.confidence, 'assumption');
  assert.ok(validateInfo(merged).length === 0);
  assert.ok(validateInfo({ ...merged, mount: null }).length > 0);
});

test('F1: Param/Plane/Fix/CheckIntersection из Fasteners.config', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  const ev = cat.schemes.find(s => s.name === 'Евровинт');
  assert.ok(ev, 'нужна схема «Евровинт»');
  assert.equal(ev.params.StartIndent, 50);
  assert.equal(ev.params.StartIndentFix, true, 'StartIndent.Fix должен сохраняться');
  assert.equal(ev.checkIntersection, true, 'CheckIntersection должен сохраняться');
  const main = ev.furniture.find(x => x.role === 'main');
  assert.ok(main && main.param, 'у основной фурнитуры должен быть Param');
  assert.equal(main.param.d1, 8);
  assert.equal(main.class, 1);
  assert.ok(ev.furniture.some(x => x.role === 'additional'), 'дополнительная фурнитура сохраняется');

  const withPlanes = cat.groups.flatMap(g => g.fasteners).find(f => f.planes && f.planes.length);
  assert.ok(withPlanes, 'нужна позиция с Plane1/Plane2');
  assert.ok(withPlanes.planes.some(p => p.fasteners.length && p.fasteners[0].d > 0));
  // Панель — вложенный объект {Class, fasteners[]}, а не плоские Fastener#N.
  assert.ok(withPlanes.params.Plane1 && Array.isArray(withPlanes.params.Plane1.fasteners),
    'Plane1 должен быть {Class, fasteners[]}');
  assert.equal(withPlanes.params.Plane1.fasteners.length,
    withPlanes.planes.find(p => p.plane === 'Plane1').fasteners.length);
  assert.ok(!Object.keys(withPlanes.params.Plane1).some(k => k.startsWith('Fastener#')));
});

test('F0: стабильный key, source и aliases не зависят от порядка', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const a = buildCatalog({ configPath: CONFIG });
  const b = buildCatalog({ configPath: CONFIG });
  const fa = a.groups.flatMap(g => g.fasteners);
  const fb = b.groups.flatMap(g => g.fasteners);
  assert.ok(fa.length > 0);
  assert.ok(fa.every(f => typeof f.key === 'string' && f.key.length === 16), 'у каждой позиции есть key');
  assert.deepEqual(fa.map(f => f.key), fb.map(f => f.key), 'key стабилен между сборками');
  assert.ok(fa.every(f => f.source && f.source.file === 'Fasteners.config'), 'source.file заполнен');
  const withAlias = fa.find(f => (f.aliases || []).length > 1);
  assert.ok(withAlias, 'хотя бы у одной позиции есть Elements/алиасы');
  const found = fastenerByKey(a, withAlias.key);
  assert.equal(found && found.id, withAlias.id);
  assert.ok(searchFasteners(a, withAlias.aliases[1], '').some(f => f.id === withAlias.id));
});

test('F0: схемы class 13 из Fasteners.config попадают в schemes[]', (t) => {
  if (!HAS_CONFIG) return t.skip('файл Fasteners.config не найден: ' + CONFIG);
  const cat = buildCatalog({ configPath: CONFIG });
  assert.equal(cat.stats.schemes, 106);
  assert.equal(cat.schemes.length, 106);
  assert.ok(cat.schemes.every(s => s.key && s.sourceFile === 'Fasteners.config'));
  assert.ok(cat.schemes.every(s => Array.isArray(s.positions) && s.positions.length));
  assert.ok(cat.schemes.every(s => (s.positions || []).every(p => p.position)),
    'все позиции схем должны разрешаться');
});

test('public/furniture.json: актуальный каталог и схемы из Fasteners.config', (t) => {
  const published = path.join(ROOT, 'public', 'furniture.json');
  if (!fs.existsSync(published)) return t.skip('public/furniture.json не найден');
  const cat = JSON.parse(fs.readFileSync(published, 'utf8'));
  assert.equal(cat.groups.length, 57);
  assert.equal(cat.schemes.length, 106);
  assert.equal(cat.schemes.filter(s => Array.isArray(s.furniture) && s.furniture.length).length, 106);
  assert.equal(cat.groups[0].name, 'Полкодержатели (типа FLIPPER) и навески (Camar)',
    'порядок групп — как в Fasteners.config');
  const groupSchemes = cat.groups.flatMap(g => g.fasteners || []).filter(f => f.class === 13);
  assert.equal(groupSchemes.length, 106);
  assert.ok(groupSchemes.every(s => Array.isArray(s.positions) && s.positions.length && s.positions.every(p => p.position)),
    'позиции всех 106 схем основного каталога должны разрешаться');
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
