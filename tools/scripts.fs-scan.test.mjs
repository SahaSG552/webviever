// tools/scripts.fs-scan.test.mjs — статический поиск папок ФС в исходнике
// скрипта (src/scripts/fs-scan.js): до запуска панель предлагает подключить
// то, чего скрипту не хватает. Кандидаты — от конкретного к общему.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fsNeeds, filterUncovered, missingFromLogLines } from '../src/scripts/fs-scan.js';

test('fs-scan: CONFIG + конкатенации дают точные папки, а не корень диска', () => {
  // Схема боевого Фасады_мастер.js: пути с удвоенными слешами в CONFIG,
  // промежуточная переменная paramsDir, хвост 'done\' приклеивается к ней —
  // а не к корню диска.
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:/Работа/YandexDisk/",',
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

test('fs-scan: локальная base внутри paramsPath() даёт полный путь', () => {
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:/Работа/YandexDisk/",',
    '  paramsRel: "bazis_import/EXCEL/params/",',
    '};',
    'function paramsPath(sub) {',
    '  var base = CONFIG.yandexdisk + CONFIG.paramsRel;',
    "  return base + (sub || '');",
    '}',
    "var dir = paramsPath('');",
    'var files = fs.readdirSync(dir);',
    "var done = paramsPath('done/');",
    'fs.mkdirSync(done);',
    'var sd = "E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden";',
    'if (fs.existsSync(sd)) {}',
  ].join(String.fromCharCode(10));
  const needs = fsNeeds(src);
  assert.equal(needs[0], 'E:/Работа/YandexDisk/bazis_import/EXCEL/params');
  assert.ok(!needs.includes('E:/Работа/YandexDisk'), 'корень не предлагается, если есть две ветки');
});

test('fs-scan: конфиг без точек ФС-обращений даёт только корневой литерал', () => {
  const src = [
    'var CONFIG = {',
    '  yandexdisk: "E:/Работа/YandexDisk/",',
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

test('fs-scan: путь только из фолбэка (`||`) — не потребность скрипта', () => {
  // DXF_to_CNC: `String(cfgPP('outDir', 'dxfDir') || 'C:\\\\DXF')` — дефолт
  // «если конфиг пуст», а реальная папка — из конфиг-дефолтов.
  const src = [
    'var CFG = { outDir: "E:\\\\Работа\\\\DXF" };',
    "function cfg(k, d) { return CFG[k] || d; }",
    "mkdir(String(cfg('outDir') || 'C:\\\\DXF') + '\\\\' + name);"
  ].join('\n');
  const needs = fsNeeds(src);
  assert.ok(!needs.includes('C:/DXF'), 'фолбэк не в кандидатах: ' + JSON.stringify(needs));
  assert.ok(needs.includes('E:/Работа/DXF'), 'реальная папка из конфига есть');
});

test('fs-scan: путь и фолбэк, и обычный литерал — остаётся кандидатом', () => {
  const src = [
    'mkdirSync(dir || "D:\\\\Резерв", {recursive:true});',
    'writeFileSync("D:\\\\Резерв" + "\\\\x.txt", "1");'
  ].join('\n');
  assert.deepEqual(fsNeeds(src), ['D:/Резерв']);
});

test('fs-scan: filterUncovered убирает покрытых и оставляет непересекающихся', () => {
  const needs = ['E:/Работа/YandexDisk', 'C:/Другое', 'E:/scripts/Sudden/внутрь'];
  const covered = ['E:/scripts/Sudden'];
  assert.deepEqual(filterUncovered(needs, covered), ['E:/Работа/YandexDisk', 'C:/Другое']);
});

test('fs-scan: путь из alert-а прогона - с ПРОБЕЛАМИ в имени папки, без обрезки', () => {
  // Фасады_сохранить: `E:/Работа/YandexDisk/Спецификации и фасады_базис` -
  // раньше регулярка обрезала путь по первому пробелу ("...Спецификации").
  const dir = 'E:/Работа/YandexDisk/Спецификации и фасады_базис';
  const lines = [
    'alert: Не удалось прочитать ' + dir + ': ENOENT: no such directory: ' + dir + ' - Фасады_сохранить.js:54:15',
    'ENOENT: ENOENT: no such directory: ' + dir,
    'alert: Нет заказов: ни params-файлов, ни ORD-папок.',
  ];
  assert.deepEqual(missingFromLogLines(lines), [dir]);
});

test('fs-scan: двойные слеши бэкслешей и путь с хвостом в alert-е прогона', () => {
  const lines = [
    'alert: Не удалось прочитать E:\Работа\YandexDisk\bazis_import\ORD\: ENOENT: no such directory: E:/Работа/YandexDisk/bazis_import/ORD',
  ];
  assert.deepEqual(missingFromLogLines(lines), ['E:/Работа/YandexDisk/bazis_import/ORD']);
});