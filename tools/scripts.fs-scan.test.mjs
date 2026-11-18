// tools/scripts.fs-scan.test.mjs — статический поиск папок ФС в исходнике
// скрипта (src/scripts/fs-scan.js): до запуска панель предлагает подключить
// то, чего скрипту не хватает.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fsNeeds, filterUncovered } from '../src/scripts/fs-scan.js';

test('fs-scan: CONFIG-паттерн Фасады_мастер — комбинации, от конкретного к общему', () => {
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:\\\\Работа\\\\YandexDisk\\\\",',
    '  paramsRel: "bazis_import\\\\ORD\\\\params\\\\",',
    '  ordRel: "bazis_import\\\\ORD\\\\",',
    '  mapCsv: "map.csv",',
    '};',
  ].join('\n');
  assert.deepEqual(fsNeeds(src), [
    'E:/Работа/YandexDisk/bazis_import/ORD/params',
    'E:/Работа/YandexDisk/bazis_import/ORD',
    'E:/Работа/YandexDisk',
  ]);
});

test('fs-scan: абсолютный путь-файл даёт родительскую папку', () => {
  assert.deepEqual(fsNeeds(`var cfg = fs.readFileSync('E:\\\\data\\\\my_config.json', 'utf-8');`),
    ['E:/data']);
});

test('fs-scan: URL, короткие и непохожие на путь литералы игнорируются', () => {
  assert.deepEqual(fsNeeds("var a = 'https://x/y/z'; var b = 'абв'; var c = 'a|b<c';"), []);
});

test('fs-scan: одинарные кавычки и одиночные литералы-папки', () => {
  assert.deepEqual(fsNeeds("readdir('C:/Temp/orders')"), ['C:/Temp/orders']);
});

test('fs-scan: потомки идут раньше предка', () => {
  const src = "var a = 'E:/root/data'; var b = 'E:/root/data/sub/x';";
  assert.deepEqual(fsNeeds(src), ['E:/root/data/sub/x', 'E:/root/data']);
});

test('fs-scan: filterUncovered убирает покрытых и оставляет непересекающихся', () => {
  const needs = ['E:/Работа/YandexDisk', 'C:/Другое', 'E:/scripts/Sudden/внутрь'];
  const covered = ['E:/scripts/Sudden'];
  assert.deepEqual(filterUncovered(needs, covered), ['E:/Работа/YandexDisk', 'C:/Другое']);
});
