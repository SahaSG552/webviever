// tools/scripts.panel.design.test.mjs — редизайн панели «Скрипты» (11.11).
//
// Проверяется:
//   * дерево файлов выбранной папки скриптов (папки + файлы, вложенность);
//   * кнопки строки: ★ (в избранное), ⚙ (параметры), ▶ (запуск);
//   * панель быстрого запуска: избранные, порядок, иконка, запуск;
//   * параметры скрипта: папки доступа подключаются ПЕРЕД запуском и
//     запоминаются (после перезагрузки страницы — тоже);
//   * «скрипту не хватило доступа» — панель предлагает подключить папку.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';
import { createFavoritesPanel } from '../src/scripts/favorites-panel.js';
import { createScriptSettings } from '../src/scripts/script-settings.js';

const LT = String.fromCharCode(60);
const close = (tag) => LT + '/' + tag + '>';

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (n) => ctx[n], set: (n, v) => { ctx[n] = v; },
    has: (n) => n in ctx, delete: (n) => { delete ctx[n]; },
    global: () => ctx, dispose() {},
  };
}

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML(LT + '!doctype html>' + LT + 'html>' + LT + 'head>' + close('head') + LT + 'body>' + close('body') + close('html'));
    return document;
  } catch (e) {
    return null;
  }
}

function file(name, text) {
  const bytes = new TextEncoder().encode(text);
  return {
    kind: 'file', name,
    async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
  };
}
function dir(name, children) {
  return { kind: 'directory', name, async *values() { yield* children; } };
}

const SCRIPT_DIR = 'E:/scripts/Sudden';
const tree = dir('Sudden', [
  file('Фасады_мастер.js', "system.log('пошли');"),
  dir('lib', [file('helper.js', "system.log('помощник');")]),
]);

function makeRuntime(files = {}) {
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: SCRIPT_DIR });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, SCRIPT_DIR);
  return rt;
}

/** Хранилище настроек в памяти. */
function memStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}

test('панель: дерево папки скриптов — папки и файлы с кнопками действий', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const rows = [...panel.el.querySelectorAll('tr[data-path]')].map((tr) => tr.getAttribute('data-path'));
  assert.deepEqual(rows, ['lib', 'lib/helper.js', 'Фасады_мастер.js']);

  const fileRow = panel.el.querySelector('tr[data-path="Фасады_мастер.js"]');
  assert.ok(fileRow, 'строка файла найдена');
  const buttons = [...fileRow.querySelectorAll('button')];
  assert.deepEqual(buttons.map((b) => b.getAttribute('data-action')), ['star', 'params', 'run'], 'избранное, параметры и запуск');
  assert.ok(buttons.every((b) => b.querySelector('svg.bv-icon')), 'кнопки — иконки, не глифы');

  const dirRow = panel.el.querySelector('tr[data-path="lib"]');
  assert.equal(dirRow.querySelectorAll('td')[1].textContent, '', 'у папки нет действий');
  panel.dispose();
});

test('быстрый запуск: незагруженный скрипт неактивен (кнопка disabled, клик не запускает)', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const settings = createScriptSettings({ storage: memStorage() });
  settings.addFavorite('E:/Scripts/not_loaded.js', 'not_loaded.js');
  let ran = 0;
  const favorites = createFavoritesPanel({
    document: doc, settings,
    onRun: () => { ran++; },
    isAvailable: () => false,
  });
  const run = favorites.el.querySelector('.bv-scr-fav-row button.run-idle');
  assert.ok(run && run.disabled, 'кнопка запуска отключена');
  const name = favorites.el.querySelector('.bv-scr-fav-name');
  name.onclick();
  run.onclick();
  assert.equal(ran, 0, 'клик не запускает незагруженный скрипт');
  assert.ok(favorites.el.querySelector('.bv-scr-fav-row.is-missing'), 'строка помечена как неактивная');
  favorites.dispose();
});

test('панель: ★ добавляет скрипт в быстрый запуск, панель быстрого запуска его показывает', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const favorites = createFavoritesPanel({ document: doc, settings, onRun: () => {} });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const star = panel.el.querySelector('tr[data-path="Фасады_мастер.js"] button');
  star.onclick();
  assert.equal(settings.get().favorites.length, 1);
  assert.equal(settings.get().favorites[0].path, `${SCRIPT_DIR}/Фасады_мастер.js`);
  assert.ok(favorites.el.textContent.includes('Фасады_мастер.js'), 'панель быстрого запуска показывает скрипт');

  // повторный клик — убрать из избранного
  const star2 = panel.el.querySelector('tr[data-path="Фасады_мастер.js"] button');
  star2.onclick();
  assert.equal(settings.get().favorites.length, 0);
  panel.dispose();
  favorites.dispose();
});

test('панель: ⚙ открывает редактор параметров — папки доступа можно задать и убрать', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const gear = [...panel.el.querySelectorAll('tr[data-path="Фасады_мастер.js"] button')][1];
  gear.onclick();

  const editor = doc.querySelector('.bv-scr-acc');
  assert.ok(editor, 'редактор параметров открыт');
  assert.notEqual(editor.style.display, 'none');

  // добавляем путь доступа через сам редактор: ввод пути + выбор папки
  doc.defaultView.showDirectoryPicker = async () => dir('bazis_import', []);
  const pathInput = editor.querySelector('input[type=text]');
  pathInput.value = 'E:/Работа/YandexDisk/bazis_import';
  const addBtn = [...editor.querySelectorAll('button')].find((b) => b.textContent.includes('Выбрать папку'));
  await addBtn.onclick();

  const rows = [...editor.querySelectorAll('.bv-scr-acc-row[data-prefix]')].map((r) => r.getAttribute('data-prefix'));
  assert.deepEqual(rows, ['E:/Работа/YandexDisk/bazis_import']);
  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/Фасады_мастер.js`),
    [{ prefix: 'E:/Работа/YandexDisk/bazis_import', writable: false }]);
  panel.dispose();
});

test('панель: для пишущего скрипта ⚙ сразу предлагает «чтение и запись»', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  const writeTree = dir('Sudden', [
    file('save.js', "fs.writeFileSync('E:/out/work/result.txt', 'x');"),
  ]);
  await panel.loadScriptFolder(writeTree);

  const gear = [...panel.el.querySelectorAll('tr[data-path="save.js"] button')][1];
  gear.onclick();
  const editor = doc.querySelector('.bv-scr-acc');
  const mode = editor.querySelector('select[aria-label="Режим доступа"]');
  assert.equal(mode.getAttribute('data-value'), 'readwrite', 'скрипт пишет — режим записи предложен сразу');

  const picked = [];
  doc.defaultView.showDirectoryPicker = async (opts) => {
    picked.push(opts.mode);
    return dir('work', []);
  };
  editor.querySelector('input[type=text]').value = 'E:/out/work';
  const addBtn = [...editor.querySelectorAll('button')].find((b) => b.textContent.includes('Выбрать папку'));
  await addBtn.onclick();

  assert.deepEqual(picked, ['readwrite']);
  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/save.js`),
    [{ prefix: 'E:/out/work', writable: true }]);
  panel.dispose();
});

test('панель: сохранённую read-only папку можно разрешить на запись', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  const writeTree = dir('Sudden', [
    file('save.js', "fs.mkdirSync('E:/out/work', {recursive:true});"),
  ]);
  await panel.loadScriptFolder(writeTree);
  const scriptPath = `${SCRIPT_DIR}/save.js`;
  settings.addAccess(scriptPath, 'E:/out/work', false);

  const gear = [...panel.el.querySelectorAll('tr[data-path="save.js"] button')][1];
  gear.onclick();
  const editor = doc.querySelector('.bv-scr-acc');
  const grant = [...editor.querySelectorAll('button')].find((b) => b.textContent === 'Разрешить запись');
  assert.ok(grant, 'у read-only строки есть кнопка разрешения записи');

  const picked = [];
  doc.defaultView.showDirectoryPicker = async (opts) => {
    picked.push(opts.mode);
    return dir('work', []);
  };
  await grant.onclick();

  assert.deepEqual(picked, ['readwrite']);
  assert.deepEqual(settings.paramsOf(scriptPath), [{ prefix: 'E:/out/work', writable: true }]);
  assert.equal(rt.mounts.list().find((m) => m.prefix === 'E:/out/work').writable, true);
  panel.dispose();
});

test('панель: перед запуском подключаются папки из параметров скрипта', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const wanted = 'E:/Работа/YandexDisk/bazis_import';
  settings.addAccess(`${SCRIPT_DIR}/Фасады_мастер.js`, wanted, false);

  const picked = [];
  doc.defaultView.showDirectoryPicker = async (opts) => {
    picked.push(opts.mode);
    return dir('bazis_import', [file('ORD/заказ.txt', 'заказ')]);
  };

  const res = await panel.runScript(`${SCRIPT_DIR}/Фасады_мастер.js`);
  assert.equal(res.ok, true, 'скрипт выполнен');
  assert.deepEqual(picked, ['read'], 'запрошен доступ только на чтение');
  assert.ok(rt.mounts.list().some((m) => m.prefix === wanted), 'папка подключена');
  panel.dispose();
});

test('панель: read-only монтирование не покрывает write-доступ при запуске', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime({ 's.js': "system.log('ok');" });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const wanted = 'E:/out/work';
  const scriptPath = `${SCRIPT_DIR}/s.js`;
  settings.addAccess(scriptPath, wanted, true);
  await rt.mounts.addFsa(wanted, dir('work', []), { writable: false });
  assert.equal(rt.mounts.list().find((m) => m.prefix === wanted).writable, false);

  const picked = [];
  doc.defaultView.showDirectoryPicker = async (opts) => {
    picked.push(opts.mode);
    return dir('work', []);
  };
  const res = await panel.runScript(scriptPath);
  assert.equal(res.ok, true, 'скрипт выполнен');
  assert.deepEqual(picked, ['readwrite'], 'для записи разрешение запрошено заново');
  assert.equal(rt.mounts.list().find((m) => m.prefix === wanted).writable, true);
  panel.dispose();
});

test('панель: подключённая по запросу папка запоминается в параметрах скрипта', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime({
    's.js': "var d = fs.readdirSync('E:/Работа/YandexDisk/bazis_import/ORD');",
  });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  doc.defaultView.showDirectoryPicker = async () => dir('ORD', [file('1.bxf2', 'данные')]);
  const res = await panel.runScript(`${SCRIPT_DIR}/s.js`);
  assert.equal(res.ok, false);

  const row = panel.el.querySelector('.bv-scr-miss-row[data-prefix]');
  assert.ok(row, 'предложена папка для подключения');
  assert.equal(row.getAttribute('data-prefix'), 'E:/Работа/YandexDisk/bazis_import/ORD');
  await row.querySelector('button').onclick();

  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/s.js`),
    [{ prefix: 'E:/Работа/YandexDisk/bazis_import/ORD', writable: false }],
    'читающему скрипту доступ запомнен как «только чтение»');
  panel.dispose();
});

// Реальный сценарий Фасады_мастер.js: путь собирается в рантайме (конкатенация),
// статический скан его не видит — папку показывает парсер alert-а/ошибки прогона.
// Путь в alert-е — Windows-стиль с хвостовым `\\: ` перед сообщением (ENOENT).
test('панель: папка предлагается по alert скрипта; подключение перезапускает скрипт', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const src = `var part = ['Работа', 'YandexDisk', 'bazis_import', 'ORD'].join('/');
  try {
    fs.readdirSync('E:' + '/' + part);
  } catch (e) {
    alert('Не удалось прочитать E:\\\\' + part + '\\\\: ' + e.message);
  }`;
  const rt = makeRuntime({ 's.js': src });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const res = await panel.runScript(`${SCRIPT_DIR}/s.js`);
  assert.equal(res.ok, true, 'скрипт завершился alert-ом, а не ошибкой');

  const row = panel.el.querySelector('.bv-scr-miss-row[data-prefix]');
  assert.ok(row, 'папка предложена по alert-у прогона');
  assert.equal(row.getAttribute('data-prefix'), 'E:/Работа/YandexDisk/bazis_import/ORD',
    'хвостовые \\ и : в пути из alert-а срезаны');

  doc.defaultView.showDirectoryPicker = async () => dir('ORD', [file('1.bxf2', 'данные')]);
  await row.querySelector('button').onclick();

  const wanted = 'E:/Работа/YandexDisk/bazis_import/ORD';
  assert.ok(rt.mounts.list().some((m) => m.prefix === wanted), 'папка подключена');
  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/s.js`),
    [{ prefix: wanted, writable: true }], 'точный путь из alert-а — с записью');
  assert.equal(rt.mounts.files(wanted).length, 1,
    'скрипт перезапущен после подключения и прочёл папку');
  panel.dispose();
});

// Статический скан исходника (CONFIG-паттерн боевых скриптов: абсолютный корень
// + относительные литералы) предлагает корень, но если прогон назвал точный
// путь (alert/ошибка) — он приоритетнее: предлагается он, узкий.
test('панель: статический скан исходника; точный путь прогона приоритетнее', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const src = `var CONFIG = {
    yandexdisk: "E:\\\\Работа\\\\YandexDisk\\\\",
    ordRel: "bazis_import\\\\ORD\\\\",
    paramsRel: "bazis_import\\\\ORD\\\\params\\\\",
    mapCsv: "map.csv",
  };
  var files = fs.readdirSync(CONFIG.yandexdisk + CONFIG.ordRel);`;
  const rt = makeRuntime({ 's.js': src });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const res = await panel.runScript(`${SCRIPT_DIR}/s.js`);
  assert.equal(res.ok, false, 'прогон упал на отсутствующей папке');
  const row = panel.el.querySelector('.bv-scr-miss-row[data-prefix]');
  assert.ok(row, 'папка предложена после прогона');
  assert.equal(row.getAttribute('data-prefix'), 'E:/Работа/YandexDisk/bazis_import/ORD',
    'точный путь из ошибки прогона, а не статический корень');

  doc.defaultView.showDirectoryPicker = async () => dir('ORD', [
    file('params/queue.json', '[]'),
  ]);
  await row.querySelector('button').onclick();

  const wanted = 'E:/Работа/YandexDisk/bazis_import/ORD';
  assert.ok(rt.mounts.list().some((m) => m.prefix === wanted), 'папка подключена');
  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/s.js`),
    [{ prefix: wanted, writable: false }], 'read-only скрипт не просит запись');
  assert.equal(rt.mounts.files(wanted).length, 1,
    'скрипт перезапущен после подключения и прочёл папку');
  panel.dispose();
});

test('панель: папка подключается, даже если один файл исчез при чтении (NotFoundError)', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime();
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });

  // файл исчезает между выбором папки и чтением (Chromium: NotFoundError)
  const vanishing = {
    kind: 'file', name: 'скрытый.tmp',
    async getFile() {
      const e = new Error('A requested file or directory could not be found at the time an operation was processed.');
      e.name = 'NotFoundError';
      throw e;
    },
  };
  const broken = dir('Sudden', [vanishing, file('ok.js', 'var a = 1;')]);

  await panel.loadScriptFolder(broken);
  const paths = [...panel.el.querySelectorAll('tr[data-path]')].map((tr) => tr.getAttribute('data-path'));
  assert.ok(paths.includes('ok.js'), 'доступные файлы подключены: ' + paths.join(', '));
  panel.dispose();
});

test('панель: подключённая папка заказов видна скрипту по windows-пути (как в Фасады_мастер)', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime({
    'ord.js': [
      "var folder = 'E:\\\\Работа\\\\YandexDisk\\\\bazis_import\\\\ORD\\\\1000';",
      "system.log('ЕСТЬ=' + fs.existsSync(folder) + ';ФАЙЛЫ=' + fs.readdirSync(folder).join(','));",
    ].join('\n'),
  });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });

  // папка заказов подключается как каталог с вложенной папкой заказа
  const ord = dir('ORD', [dir('1000', [file('1.bxf2', 'данные')])]);
  await rt.mounts.addFsa('E:/Работа/YandexDisk/bazis_import/ORD', ord);

  const res = rt.run('ord.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const log = rt.lines().map((l) => l.text).join(' | ');
  assert.ok(log.includes('ЕСТЬ=true'), log);
  assert.ok(log.includes('1.bxf2'), log);
  panel.dispose();
});

test('панель: если скрипту не хватило папки — предлагаем её подключить', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime({
    's.js': "var d = fs.readdirSync('E:/Работа/YandexDisk/bazis_import/ORD'); system.log('нет заказов');",
  });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const res = await panel.runScript(`${SCRIPT_DIR}/s.js`);
  assert.equal(res.ok, false, 'скрипт упал на отсутствующей папке');
  const miss = panel.el.querySelector('.bv-scr-miss');
  assert.notEqual(miss.style.display, 'none', 'панель предлагает подключить папку');
  assert.ok(miss.textContent.includes('bazis_import'), miss.textContent);
  panel.dispose();
});

test('панель: кнопка «Стоп» активна во время прогона, зовёт rt.cancel() и гаснет после', async () => {
  const doc = await makeDom();
  if (!doc) return;
  const rt = makeRuntime({ 'Фасады_мастер.js': "system.log('пошли');" });
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });
  await panel.loadScriptFolder(tree);

  const stopBtn = panel.el.querySelector('button[data-action="stop"]');
  assert.ok(stopBtn, 'кнопка «Стоп» есть в панели');
  assert.equal(panel.stopBtn, stopBtn, 'панель отдаёт кнопку в своём API');
  assert.equal(stopBtn.disabled, true, 'без прогона кнопка отключена');

  let cancels = 0;
  const origCancel = rt.cancel.bind(rt);
  rt.cancel = () => { cancels++; return origCancel(); };

  const path = `${SCRIPT_DIR}/Фасады_мастер.js`;
  const running = panel.runScript(path);   // preflight-await: поток свободен, клик достижим
  assert.equal(stopBtn.disabled, false, 'во время прогона кнопка активна');
  assert.equal(panel.stopScript(path), true, 'стоп по текущему прогону принят');
  assert.equal(cancels, 1, 'stopScript соединён с rt.cancel() движка');
  assert.equal(stopBtn.disabled, true, 'после запроса отмены кнопка гаснет');

  const res = await running;
  assert.equal(res.ok, false, 'прогон остановлен до старта расчёта');
  assert.equal(res.cancelled, true);
  assert.equal(stopBtn.disabled, true, 'после прогона кнопка снова отключена');
  assert.equal(panel.stopScript(path), false, 'вне прогона стоп не принимается');
  panel.dispose();
});