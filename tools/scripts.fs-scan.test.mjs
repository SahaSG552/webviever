// tools/scripts.fs-scan.test.mjs — статический поиск папок ФС в исходнике
// скрипта (src/scripts/fs-scan.js): до запуска панель предлагает подключить
// то, чего скрипту не хватает. Кандидаты — от конкретного к общему.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fsNeeds, filterUncovered } from '../src/scripts/fs-scan.js';

test('fs-scan: CONFIG + конкатенации дают точные папки, а не корень диска', () => {
  // Схема боевого Фасады_мастер.js: пути с удвоенными слешами в CONFIG,
  // промежуточная переменная paramsDir, хвост 'done\' приклеивается к ней —
  // а не к корню диска.
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:\\\\\\\\Работа\\\\\\\\YandexDisk\\\\\\\\",',
    '  paramsRel: "bazis_import\\\\\\\\ORD\\\\\\\\params\\\\\\\\",',
    '  ordRel: "bazis_import\\\\\\\\ORD\\\\\\\\",',
    '  mapCsv: "map.csv",',
    '};',
    'var paramsDir = CONFIG.yandexdisk + CONFIG.paramsRel;',
    'var base = CONFIG.yandexdisk + CONFIG.ordRel;',
    'var entries = fs.readdirSync(base, {withFileTypes: true});',
    'if (!fs.existsSync(folder)) {',
    '  var folder = CONFIG.yandexdisk + CONFIG.ordRel + ordNumber;',
    '  var files = fs.readdirSync(folder);',
    '}',
    'var doneDir = paramsDir + \'done\\\\\';',
    'if (!fs.existsSync(doneDir)) fs.mkdirSync(doneDir, {recursive: true});',
    'q2 = JSON.parse(fs.readFileSync(paramsDir + \'queue.json\', \'utf-8\'));',
  ].join('\n');
  const needs = fsNeeds(src);
  // точные пути USAGE-мест, без слепых комбинаций вида `YandexDisk/done`
  assert.deepEqual(needs, [
    'E:/Работа/YandexDisk/bazis_import/ORD/params/done',
    'E:/Работа/YandexDisk/bazis_import/ORD/params',
    'E:/Работа/YandexDisk/bazis_import/ORD',
    'E:/Работа/YandexDisk',
  ]);
  assert.ok(!needs.includes('E:/Работа/YandexDisk/done'), 'нет слепой комбинации root+done');
});

test('fs-scan: конфиг без точек ФС-обращений даёт только корневой литерал', () => {
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:\\\\\\\\Работа\\\\\\\\YandexDisk\\\\\\\\",',
    '  paramsRel: "bazis_import\\\\\\\\ORD\\\\\\\\params\\\\\\\\",',
    '  ordRel: "bazis_import\\\\\\\\ORD\\\\\\\\",',
    '  mapCsv: "map.csv",',
    '};',
  ].join('\n');
  // Без точек обращения к ФС связать yandexdisk с rel-ами нечем: это
  // делает parse call-sites (arg является конкатенацией литералов+имён).
  assert.deepEqual(fsNeeds(src), ['E:/Работа/YandexDisk']);
});

test('fs-scan: абсолютный путь-файл даёт родительскую папку', () => {
  assert.deepEqual(fsNeeds(`var cfg = fs.readFileSync('E:\\\\\\\\data\\\\\\\\my_config.json', 'utf-8');`),
    ['E:/data']);
});

test('fs-scan: URL, короткие и непохожие на путь литералы игнорируются', () => {
  assert.deepEqual(fsNeeds("var a = 'https://x/y/z'; var b = 'абв'; var c = 'a|b<c';"), []);
});

test('fs-scan: одинарные кавычки и одиночные литералы-папки', () => {
  assert.deepEqual(fsNeeds("readdir('C:/Temp/orders')"), ['C:/Temp/orders']);
});

test('fs-scan: filterUncovered убирает покрытых и оставляет непересекающихся', () => {
  const needs = ['E:/Работа/YandexDisk', 'C:/Другое', 'E:/scripts/Sudden/внутрь'];
  const covered = ['E:/scripts/Sudden'];
  assert.deepEqual(filterUncovered(needs, covered), ['E:/Работа/YandexDisk', 'C:/Другое']);
});
