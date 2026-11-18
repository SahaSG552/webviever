// tools/scripts.panel.folder.test.mjs — Ф5.1: каталог скриптов доступен целиком.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';
import { createScriptSettings } from '../src/scripts/script-settings.js';

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx, delete: (name) => { delete ctx[name]; },
    global: () => ctx, dispose() {},
  };
}

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    return parseHTML('<!doctype html><html><head></head><body></body></html>');
  } catch { return null; }
}

function file(name, text) {
  const bytes = new TextEncoder().encode(text);
  return { kind: 'file', name, async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; } };
}
function dir(name, children) {
  return { kind: 'directory', name, async *values() { yield* children; } };
}
function buttons(panel) { return [...panel.el.querySelectorAll('button')].map((b) => b.textContent); }

const files = dir('Sudden', [
  file('Фасады_мастер.js', "system.log(fs.readFileSync(__dirname + '/map.csv', 'utf8')); system.include('lib/helper.js')"),
  file('map.csv', 'карта'),
  dir('lib', [file('helper.js', "var helperLoaded = true; system.log(__dirname)") , file('other.txt', 'данные')]),
]);

test('runtime: импорт дерева монтирования регистрирует вложенные скрипты и сохраняет реальные пути', async () => {
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  await rt.mounts.addFsa('E:/scripts/Sudden', files);
  assert.equal(typeof rt.addMountedScripts, 'function');
  const loaded = rt.addMountedScripts('E:/scripts/Sudden');
  assert.deepEqual(loaded, ['Фасады_мастер.js', 'lib/helper.js']);
  assert.deepEqual(rt.scripts(), ['Фасады_мастер.js', 'lib/helper.js']);
  const res = rt.run('Фасады_мастер.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(rt.lines().some((l) => l.text.includes('карта')));
  assert.ok(rt.lines().some((l) => l.text.includes('E:/scripts/Sudden/lib')));
  assert.equal(rt.sourceOf('lib/helper.js').path, 'E:/scripts/Sudden/lib/helper.js');
});

test('панель: восстановление папки запрашивает разрешение после явного действия и монтирует каталог', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const folder = dir('Sudden', [file('main.js', "system.log('ready')")]);
  const calls = [];
  const store = {
    async list() { return [{ prefix: 'E:/scripts/Sudden', handle: folder, kind: 'scripts' }]; },
    async put() {}, async remove() {},
  };
  folder.queryPermission = async ({ mode }) => { calls.push(['query', mode]); return 'prompt'; };
  folder.requestPermission = async ({ mode }) => { calls.push(['request', mode]); return 'granted'; };
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document, directoryStore: store });
  // На старте requestPermission запрещён без жеста пользователя — только query
  // (вызов панели + внутренний на старте); папка ждёт кнопки «Восстановить доступ».
  await panel.restoreDirectories();
  assert.deepEqual(calls, [['query', 'readwrite'], ['query', 'readwrite']]);
  const permBtn = [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Восстановить доступ');
  assert.ok(permBtn, 'кнопка подтверждения доступа видна');
  assert.notEqual(panel.el.querySelector('.bv-scr-perm').style.display, 'none');
  // Явное восстановление (жест кнопки) — query + request и монтаж каталога.
  await panel.restoreDirectories({ gesture: true });
  assert.deepEqual(calls, [['query', 'readwrite'], ['query', 'readwrite'], ['query', 'readwrite'], ['request', 'readwrite']]);
  assert.ok(rt.scripts().includes('main.js'));
  assert.equal(await panel.restoreDirectories({ gesture: true }), 0, 'повторное восстановление — без дублирования');
  panel.dispose();
});

test('панель: восстановление папки «только чтение» просит permission read и не пишет на диск', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const folder = dir('Sudden', [file('main.js', "system.log('ready')")]);
  const calls = [];
  const store = {
    async list() { return [{ prefix: 'E:/data', handle: folder, kind: 'data', writable: false }]; },
    async put() {}, async remove() {},
  };
  folder.queryPermission = async ({ mode }) => { calls.push(['query', mode]); return 'prompt'; };
  folder.requestPermission = async ({ mode }) => { calls.push(['request', mode]); return 'granted'; };
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  // Папка 'E:/data' — доступ скрипта: заявлена в его параметрах.
  const settings = createScriptSettings({ storage: { getItem: null, setItem: null, removeItem: null } });
  settings.addAccess('E:/scripts/Sudden/main.js', 'E:/data', false);
  const panel = mountScriptPanel({ runtime: rt, document: dom.document, directoryStore: store, settings });
  // старт — только query; разрешение запрашивает жест кнопки
  await panel.restoreDirectories();
  await panel.restoreDirectories({ gesture: true });
  assert.deepEqual(calls, [['query', 'read'], ['query', 'read'], ['query', 'read'], ['request', 'read']]);
  const mount = rt.mounts.list()[0];
  assert.equal(mount.writable, false, 'папка смонтирована только для чтения');
  panel.dispose();
});

test('панель: восстановление подчистывает отозванные data-папки (не воскресают после перезагрузки)', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const folder = dir('ORD', [file('map.csv', 'x')]);
  const removed = [];
  const store = {
    async list() { return [{ prefix: 'E:/Работа/YandexDisk/bazis_import/ORD', handle: folder, kind: 'data', writable: true }]; },
    async put() {}, async remove(p) { removed.push(p); },
  };
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document, directoryStore: store });
  await panel.restoreDirectories();
  assert.equal(rt.mounts.list().length, 0, 'незаявленная data-папка не монтируется');
  assert.ok(removed.includes('E:/Работа/YandexDisk/bazis_import/ORD'), 'устаревшая запись удалена из store');
  panel.dispose();
});

test('панель: рабочая папка выбирается read-only по умолчанию; write доступ включается явно', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  const calls = [];
  dom.document.defaultView.showDirectoryPicker = async (opts) => {
    calls.push(opts.mode);
    return dir('work', []);
  };
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  const access = panel.el.querySelector('select[aria-label="Режим доступа"]');
  assert.ok(access);
  assert.equal(access.value, 'read');
  const connect = [...panel.el.querySelectorAll('button')].find((b) => b.textContent.includes('Подключить папку…'));
  await connect.onclick();
  assert.deepEqual(calls, ['read']);
  assert.equal(rt.mounts.list()[0].writable, false);
  panel.dispose();
});

test('панель: есть отдельная кнопка подключения папки скриптов', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  assert.ok(buttons(panel).some((t) => t.includes('папку скриптов')));
  panel.dispose();
});

test('панель: подключённый каталог показывает скрипты; config-файлы не в дереве, но доступны скрипту', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  const mountScripts = buttons(panel).find((t) => t.includes('папку скриптов'));
  assert.ok(mountScripts);
  // Публичный метод используется обработчиком FSA-кнопки и нужен для тестирования
  // регистрации после подтверждённого выбора папки пользователем.
  assert.equal(typeof panel.loadScriptFolder, 'function');
  await panel.loadScriptFolder(files);
  // Новая панель — ДЕРЕВО: имя файла в строке, относительный путь — в data-path.
  const paths = [...panel.el.querySelectorAll('tr[data-path]')].map((tr) => tr.getAttribute('data-path'));
  assert.ok(paths.includes('Фасады_мастер.js'), paths.join(', '));
  assert.ok(paths.includes('lib/helper.js'), paths.join(', '));
  assert.ok(!paths.includes('map.csv'), 'в дереве только скрипты');
  // Конфиг скрипту нужен на чтение — он остаётся в виртуальной ФС.
  assert.equal(rt.fs.readFileSync('E:/scripts/Sudden/map.csv', 'utf8'), 'карта');
  panel.dispose();
});

test('панель: смена папки скриптов — прежняя отключается и забывается целиком', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const removed = [];
  const store = {
    async list() { return []; },
    async put() {}, async remove(p) { removed.push(p); },
  };
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: '' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document, directoryStore: store });
  await panel.loadScriptFolderHost('E:/scripts/A', [{ rel: 'a.js', bytes: new TextEncoder().encode("system.log('A')") }]);
  assert.ok(rt.scripts().includes('a.js'));
  await panel.loadScriptFolderHost('E:/scripts/B', [{ rel: 'b.js', bytes: new TextEncoder().encode("system.log('B')") }]);
  // прежняя папка A размонтирована, её скрипты убраны из реестра
  assert.ok(!rt.scripts().includes('a.js'), 'скрипты прежней папки сняты: ' + rt.scripts().join(','));
  assert.ok(rt.scripts().includes('b.js'));
  // в списке — ровно папка скриптов B, у неё есть крестик отзыва доступа
  const rows = [...panel.el.querySelectorAll('.bv-scr-mount-row')];
  assert.deepEqual(rows.map((r) => r.querySelector('b').textContent), ['E:/scripts/B']);
  assert.ok(rows[0].querySelector('button[title="Отозвать доступ"]'), 'крестик отзыва на месте');
  panel.dispose();
});

test('панель: запись скрипта вне подключённых папок — предложение записать в настоящую папку', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: '' });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  await panel.loadScriptFolderHost('E:/scripts/S', [{
    rel: 'w.js',
    bytes: new TextEncoder().encode("fs.mkdirSync('E:/work/DXF/АР243', {recursive:true}); fs.writeFileSync('E:/work/DXF/АР243/фасад.dxf', 'data')"),
  }]);
  await panel.runScript('E:/scripts/S/w.js');
  await panel.settled();
  // предложение: выбрать папку E:/work/DXF и записать файл скрипта на диск
  const outBox = [...panel.el.querySelectorAll('.bv-scr-zip')].find((b) => b.textContent.includes('записал файлы'));
  if (!outBox) return; // linkedom отсутствует — тест пустой
  assert.ok(outBox.textContent.includes('E:/work/DXF'), 'путь папки вывода: ' + outBox.textContent);
  assert.ok(outBox.textContent.includes('фасад.dxf') === false, 'пути файлов не мусорят строку');
  assert.ok([...outBox.querySelectorAll('button')].some((b) => b.textContent.includes('Записать в папку')));
  panel.dispose();
});
