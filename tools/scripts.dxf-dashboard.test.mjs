// tools/scripts.dxf-dashboard.test.mjs — Ф3 на настоящем коде: дашборд DXF_to_CNC.
//
// Критерий приёмки Ф3 — «дашборд DXF открывается, клики работают». Поэтому здесь
// не выдуманный пример, а **реальная функция** `showExportDashboard()` из
// продакшн-файла `Sudden/DXF_to_CNC.js`: она вырезается из файла как есть и
// исполняется в realm движка. Проверяются ровно те вещи, которые скрипт делает:
// список материалов, сетка деталей (6 колонок, шапка + строки), фильтр-кнопки,
// счётчик отмеченных.
//
// Если продакшн-файла на машине нет — тест ПРОПУСКАЕТСЯ (а не падает): путь
// переопределяется переменной окружения DXF_TO_CNC_JS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const DXF_SRC = process.env.DXF_TO_CNC_JS || 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/DXF_to_CNC.js';

function extractDashboard(src) {
  const lines = src.split(/\r?\n/);
  const start = lines.findIndex((l) => /^function showExportDashboard\(/.test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^function\s+\w+\s*\(/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

/** Заглушки тех глобалов, что дашборд берёт из остального скрипта. */
const STUBS = `
var OrigSel = [];
var CFG = {postprocessors: {dxf: {}}, activePostProcessor: 'dxf'};
var CONFIG_NAME = 'DXF_to_CNC_config.json';
var SCRIPT_DIR = 'E:/scripts/Sudden/';
var snapshotCalled = 0, exportCalled = false, configOpened = false;
function OrderName() { return 'ТЕСТ-ЗАКАЗ'; }
function cfgPP(k) { return CFG.postprocessors.dxf[k]; }
function snapshotFromInfos() { snapshotCalled++; }
function RunExport() { exportCalled = true; }
function showConfigPanel() { configOpened = true; }
`;

/** Запуск дашборда на двух деталях из двух материалов. */
const CALL = `
var infos = [
  {mat: 'ЛДСП 16', key: 'K1', name: 'Боковина', w: 600, h: 800, t: 16, selected: false,
   twoSided: false, tsvOnly: false, hasViborka: false, hasProfile: false, hasFrax: false,
   conflict: false, front: true, back: false, highZIsFront: true, ffSpecified: true, texture: 0,
   nonrect: false, cuts: [{layer: 'L1', kind: 'paz'}], nFaceHoles: 4, nBackHoles: 0, nTsv: 0, panel: {}},
  {mat: 'ХДФ 3', key: 'K2', name: 'Дно', w: 400, h: 500, t: 3, selected: false,
   twoSided: true, tsvOnly: false, hasViborka: true, hasProfile: false, hasFrax: false,
   conflict: false, front: false, back: true, highZIsFront: false, ffSpecified: false, texture: 1,
   nonrect: false, cuts: [], nFaceHoles: 0, nBackHoles: 2, nTsv: 0, panel: {}}
];
var matList = ['ЛДСП 16', 'ХДФ 3'];
var byMat = {'ЛДСП 16': 1, 'ХДФ 3': 1};
showExportDashboard(infos, matList, byMat);
`;

function makeRuntime(files, document) {
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ },
  };
  const rt = createScriptRuntime({ realm, document, scriptDir: 'E:/scripts/Sudden' });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, rt.scriptDir);
  return rt;
}

const buttonByText = (document, text) => Array.from(document.querySelectorAll('[data-bv-ui="button"]'))
  .find((b) => b.textContent.startsWith(text));

const buttonByCaption = (document, captions) => Array.from(document.querySelectorAll('[data-bv-ui="button"]'))
  .find((b) => captions.includes(b.textContent));

test('дашборд DXF_to_CNC: окно открывается, сетка заполнена, клики работают', (t) => {
  if (!existsSync(DXF_SRC)) { t.skip(`нет продакшн-файла: ${DXF_SRC}`); return; }
  const dashboard = extractDashboard(readFileSync(DXF_SRC, 'utf-8'));
  assert.ok(dashboard, 'функция showExportDashboard найдена в продакшн-файле');

  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  const rt = makeRuntime({ 'dash.js': `${STUBS}\n${dashboard}\n${CALL}` }, document);
  const res = rt.run('dash.js');
  assert.equal(res.ok, true, res.error && `${res.error.message} (${res.error.at})`);

  rt.ui.syncNow();

  const form = document.querySelector('[data-bv-ui="form"]');
  assert.ok(form, 'окно дашборда отрисовано');
  assert.ok(form.querySelector('.bv-ui-form-cap').textContent.includes('DXF_to_CNC'), 'подпись окна');

  const matBox = document.querySelector('[data-bv-ui="listbox"]');
  assert.ok(matBox, 'список материалов');
  assert.equal(matBox.children.length, 2, 'два материала в списке');
  assert.ok(matBox.children[0].textContent.includes('ЛДСП 16'), 'строка материала');

  const header = document.querySelector('th[data-r="0"][data-c="1"]');
  assert.ok(header, 'шапка сетки');
  assert.equal(header.textContent, 'Ключ');
  const key = document.querySelector('td[data-r="1"][data-c="1"]');
  assert.ok(key, 'строка детали');
  assert.equal(key.textContent, 'K1');
  assert.equal(document.querySelector('td[data-r="1"][data-c="3"]').textContent, '600×800×16');
  assert.ok(document.querySelector('td[data-r="1"][data-c="4"]').textContent.includes('отв:4'));

  const check = document.querySelector('td[data-r="1"][data-c="0"]');
  assert.equal(check.textContent, '', 'деталь не отмечена');

  const btnAll = buttonByCaption(document, ['☑ Все', '☐ Ничего']);
  assert.ok(btnAll, 'кнопка «Все»');
  btnAll.dispatchEvent(new window.Event('click', { bubbles: true }));
  rt.ui.syncNow();
  const upload = buttonByText(document, '▶ Выгрузить отмеченные');
  assert.ok(upload, 'кнопка выгрузки');
  assert.equal(upload.textContent, '▶ Выгрузить отмеченные (1)', 'счётчик отмеченных обновился');
  assert.equal(document.querySelector('td[data-r="1"][data-c="0"]').textContent, '✓',
    'отметка видна в сетке');

  document.querySelector('td[data-r="1"][data-c="0"]')
    .dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  rt.ui.syncNow();
  assert.equal(document.querySelector('td[data-r="1"][data-c="0"]').textContent, '',
    'двойной клик снял отметку');
  assert.equal(buttonByText(document, '▶ Выгрузить отмеченные').textContent,
    '▶ Выгрузить отмеченные (0)', 'счётчик отмеченных уменьшился');
});
