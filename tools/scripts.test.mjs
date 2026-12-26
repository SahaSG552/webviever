// tools/scripts.test.mjs — движок скриптов Базиса (фаза Ф0).
//
// Ф0 по AGENTS.md §51.4: «скрипт грузится и выполняется, `system.log` виден в
// панели». Проверяем контракт движка, а не браузерную область: realm в тестах —
// `node:vm` с тем же интерфейсом, что `createIframeRealm` в src/scripts/realm.js.
//
// Почему vm: скрипты Базиса объявляют глобалы (`var BZ = …`) и ждут, что их
// увидит включивший файл. В vm-контексте `var` на верхнем уровне — свойство
// глобального объекта контекста, ровно как в realm браузера.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

import { normalizePath, isAbsolute, pathKey, baseName, parentDir, joinPath } from '../src/scripts/paths.js';
import { createVfs } from '../src/scripts/fs.js';
import { stripBom, normalizeError, runInRealm } from '../src/scripts/sandbox.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';
import { API_PHASE, createApiStubs } from '../src/scripts/stubs.js';

const HERE = dirname(fileURLToPath(import.meta.url));

/** realm на node:vm — тот же интерфейс, что у iframe-области вьювера. */
function createVmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ },
  };
}

function makeRuntime(files = {}, dir = 'E:/scripts/Sudden') {
  const rt = createScriptRuntime({ realm: createVmRealm(), scriptDir: dir });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, dir);
  return rt;
}

const logsOf = (rt, kind) => rt.lines().filter((l) => !kind || l.kind === kind).map((l) => l.text);

// ──────────────────────────────────────────────────────────────────── пути

test('пути Windows: `\` и `/` — одно и то же; регистр не важен', () => {
  assert.equal(normalizePath('E:\\Работа\\Sudden\\bz_lib.js'), 'E:/Работа/Sudden/bz_lib.js');
  assert.equal(normalizePath('E:/a//b/./c/../d/'), 'E:/a/b/d');
  assert.equal(normalizePath('a\\b'), 'a/b');
  assert.equal(isAbsolute('E:\\a'), true);
  assert.equal(isAbsolute('C:/'), true);
  assert.equal(isAbsolute('a/b'), false);
  assert.equal(isAbsolute('\\server\\share'), true);
  assert.equal(pathKey('E:\\Scripts\\BZ_LIB.JS'), pathKey('e:/scripts/bz_lib.js'));
  assert.equal(baseName('E:\\a\\b.js'), 'b.js');
  assert.equal(parentDir('E:\\a\\b.js'), 'E:/a');
  assert.equal(parentDir('a'), '.');
  assert.equal(joinPath('E:/a/b', 'c.js'), 'E:/a/b/c.js');
  assert.equal(joinPath('E:/a/b', '../c.js'), 'E:/a/c.js');
  assert.equal(joinPath('E:/a/b', 'E:/x/y.js'), 'E:/x/y.js', 'абсолютный не склеивается');
});

// ──────────────────────────────────────────────────────────────── виртуальная ФС

test('вFS: набор методов ровно тот, что зовут скрипты', () => {
  assert.deepEqual(
    Object.keys(createVfs().fs).sort(),
    ['appendFileSync', 'existsSync', 'lstatSync', 'mkdirSync', 'readdirSync', 'readFileSync',
      'renameSync', 'statSync', 'unlinkSync', 'writeFileSync'].sort());
});

test('вFS: unlinkSync/appendFileSync/statSync/lstatSync — замер по боевым скриптам', () => {
  const { fs } = createVfs();
  fs.writeFileSync('E:/a/b.txt', 'привет');
  // stat: файл и каталог, ссылки в виртуальной ФС нет
  assert.equal(fs.statSync('e:/A/B.TXT').size, 12);       // «привет» в UTF-8 — 12 байт
  assert.equal(fs.statSync('E:/a/b.txt').isFile(), true);
  assert.equal(fs.statSync('E:/a/b.txt').isSymbolicLink(), false);
  assert.equal(fs.lstatSync('E:/a').isDirectory(), true);
  assert.throws(() => fs.statSync('E:/a/нет.txt'), /ENOENT/);
  // append: дописывает к существующему, создаёт новый
  fs.appendFileSync('E:/a/b.txt', ' мир');
  assert.equal(fs.readFileSync('E:/a/b.txt', 'utf-8'), 'привет мир');
  fs.appendFileSync('E:/a/c.txt', 'x');
  assert.equal(fs.readFileSync('E:/a/c.txt', 'utf-8'), 'x');
  // unlink: файла больше нет, каталог не трогает
  fs.unlinkSync('E:/a/b.txt');
  assert.equal(fs.existsSync('E:/a/b.txt'), false);
  assert.throws(() => fs.unlinkSync('E:/a/b.txt'), /ENOENT/);
});

test('вFS: readFileSync без кодировки — байты, но toString() даёт текст (как Buffer)', () => {
  const { fs } = createVfs();
  fs.writeFileSync('E:/a/b.txt', 'привет');
  const bytes = fs.readFileSync('E:/a/b.txt');
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.length, 12);
  assert.equal(bytes.toString(), 'привет');
});

test('вFS: чтение/запись, исходный регистр пути сохраняется', () => {
  const { fs, text } = createVfs();
  fs.writeFileSync('E:\\Работа\\Bazis\\Scripts\\BZ_lib.js', 'привет');
  assert.equal(fs.existsSync('e:/работа/bazis/scripts/bz_lib.js'), true);
  assert.equal(fs.readFileSync('E:/работа/BAZIS/Scripts/BZ_LIB.JS', 'utf-8'), 'привет');
  assert.equal(text('E:/Работа/Bazis/Scripts/BZ_lib.js'), 'привет');
});

test('вFS: readdirSync — с именами как записаны и с withFileTypes', () => {
  const { fs } = createVfs();
  fs.writeFileSync('E:/p/One.js', '1');
  fs.writeFileSync('E:/p/two.csv', '2');
  fs.mkdirSync('E:/p/Подпапка');
  const names = fs.readdirSync('E:\\P').slice().sort();
  assert.deepEqual(names, ['One.js', 'two.csv', 'Подпапка']);
  const items = fs.readdirSync('E:/p', { withFileTypes: true });
  assert.deepEqual(items.map((i) => [i.name, i.isDirectory(), i.isFile()]).sort(),
    [['One.js', false, true], ['Подпапка', true, false], ['two.csv', false, true]].sort());
});

test('вFS: отсутствие файла и папки — ENOENT (скрипты ловят это)', () => {
  const { fs } = createVfs();
  assert.equal(fs.existsSync('E:/нет.txt'), false);
  assert.throws(() => fs.readFileSync('E:/нет.txt', 'utf-8'), (e) => e.code === 'ENOENT');
  assert.throws(() => fs.readdirSync('E:/нет'), (e) => e.code === 'ENOENT');
});

test('вFS: renameSync переносит байты, readFileSync без кодировки — Uint8Array', () => {
  const { fs, bytes } = createVfs();
  fs.writeFileSync('E:/p/a.txt', new Uint8Array([1, 2, 3]));
  fs.renameSync('E:/p/a.txt', 'E:/p/b\\c.txt');
  assert.equal(fs.existsSync('E:/p/a.txt'), false);
  assert.deepEqual([...bytes('E:/p/b/c.txt')], [1, 2, 3]);
  const raw = fs.readFileSync('E:/p/b/c.txt');
  assert.ok(raw instanceof Uint8Array, 'без кодировки — байты');
});

// ──────────────────────────────────────────────────────────────── realm/ошибки

test('stripBom: UTF-8 BOM снимается (bz_lib.js идёт с BOM)', () => {
  assert.equal(stripBom('﻿var x = 1'), 'var x = 1');
  assert.equal(stripBom('var x = 1'), 'var x = 1');
  assert.equal(stripBom(null), '');
});

test('normalizeError: ошибка из чужой области — name/message/позиция без instanceof', () => {
  const realm = createVmRealm();
  const res = runInRealm(realm, 'system_log_marker = 1;\nthrow new Error("капут");', 'E:/scripts/err.js');
  assert.equal(res.ok, false);
  assert.equal(res.error.name, 'Error');
  assert.equal(res.error.message, 'капут');
  assert.equal(res.error.line, 2);
  assert.equal(res.error.column, 7);
  assert.equal(res.error.at, 'err.js:2:7');
});

test('normalizeError: фреймы движка (не скрипта) позицией скрипта не подменяются', () => {
  const e = normalizeError({ name: 'TypeError', message: 'x', stack: 'TypeError: x\n    at Object.runInContext (node:vm:302:6)' }, 'E:/a/b.js');
  assert.equal(e.line, 0);
  assert.equal(e.at, 'b.js');
});

// ────────────────────────────────────────────────────────────────── рантайм

test('Ф0: скрипт выполняется, system.log попадает в журнал', () => {
  const rt = makeRuntime({
    'hello.js': `
      system.log('старт', 1, { a: 2 });
      var x = 40 + 2;
      system.log('x=' + x);
    `,
  });
  const res = rt.run('hello.js');
  assert.equal(res.ok, true, logsOf(rt, 'error').join('\n'));
  assert.ok(logsOf(rt, 'log').some((t) => t === 'старт 1 {"a":2}'), 'объект — как JSON');
  assert.ok(logsOf(rt, 'log').includes('x=42'));
  assert.ok(logsOf(rt, 'run').includes('run: hello.js'));
  assert.ok(logsOf(rt, 'done').includes('ok: hello.js — готово'));
  assert.equal(rt.realm.get('x'), 42, 'var на верхнем уровне — глобал области');
});

test('рантайм: value — последнее выражение скрипта', () => {
  const rt = makeRuntime({ 'v.js': '1 + 2' });
  assert.equal(rt.run('v.js').value, 3);
});

test('рантайм: скрипт не найден — ошибка, а не падение', () => {
  const rt = makeRuntime({});
  const res = rt.run('нет-такого.js');
  assert.equal(res.ok, false);
  assert.equal(res.error.name, 'ENOENT');
  assert.ok(logsOf(rt, 'error').some((t) => t.includes('скрипт не найден')));
  // вызывающий обязан получить эту строку и в своём ответе: панель пишет журнал
  // из res.logs, и без неё отказ выглядел бы молчаливым
  assert.ok(res.logs.some((l) => l.kind === 'error' && l.text.includes('скрипт не найден')),
    'отказ «нет файла» возвращён вызывающему в logs');
});

test('рантайм: __filename/__dirname видны скрипту и равны боевым путям', () => {
  const rt = makeRuntime({ 'here.js': "system.log(__filename + ' | ' + __dirname)" });
  rt.run('here.js');
  assert.ok(logsOf(rt).includes('E:/scripts/Sudden/here.js | E:/scripts/Sudden'));
});

test('рантайм: apiVersion обязана существовать (8 обращений в Sudden)', () => {
  const rt = makeRuntime({
    'api.js': `
      apiVersion.SetScriptApiVersion(1);
      apiVersion.AwareAndThrowIfApiVersionIsLowestThan(999);
      system.log('api ok');
    `,
  });
  assert.equal(rt.run('api.js').ok, true);
  assert.ok(logsOf(rt).includes('api ok'));
});

test('рантайм: NewCOMObject → null (bz_lib.js зовит его в try/catch)', () => {
  const rt = makeRuntime({ 'com.js': "system.log('com=' + NewCOMObject('Excel.Application'))" });
  assert.equal(rt.run('com.js').ok, true);
  assert.ok(logsOf(rt).includes('com=null'));
  assert.ok(logsOf(rt, 'warn').some((t) => t.includes('NewCOMObject')), 'причина — в журнале');
});

test('рантайм: fs в скрипте — та же виртуальная ФС', () => {
  const rt = makeRuntime({ 'io.js': `
    fs.writeFileSync('E:/out/результат.txt', 'готово');
    system.log(fs.readFileSync('E:/out/результат.txt', 'utf-8'), fs.existsSync('E:/out'));
  ` });
  assert.equal(rt.run('io.js').ok, true);
  assert.ok(logsOf(rt).includes('готово true'));
  assert.equal(rt.vfs.text('E:/out/результат.txt'), 'готово');
});

test('рантайм: system.writeTextFile кладёт файл в вFS', () => {
  // двойной экранинг: строка ТЕСТА должна отдать скрипту исходник с `\\`,
  // чтобы в строке САМОГО скрипта путь остался `E:\out\a.dxf` (боевая запись)
  const rt = makeRuntime({ 'w.js': "system.writeTextFile('E:\\\\out\\\\a.dxf', 'SECTION')" });
  assert.equal(rt.run('w.js').ok, true);
  assert.equal(rt.vfs.text('E:/out/a.dxf'), 'SECTION');
});

test('рантайм: system.sleep не спит, а помечает в журнале', () => {
  const rt = makeRuntime({ 's.js': "system.sleep(5000); system.log('дальше')" });
  const t0 = Date.now();
  assert.equal(rt.run('s.js').ok, true);
  assert.ok(Date.now() - t0 < 500, 'спать в главном потоке нельзя');
  assert.ok(logsOf(rt, 'warn').some((t) => t.includes('sleep(5000)')));
});

// ───────────────────────────────────────────────── system.include (семантика Базиса)

test('include: глобалы вызывающего видны включённому и наоборот (BZ_INCLUDING → BZ)', () => {
  const rt = makeRuntime({
    'bz_lib.js': `﻿
var BZ = (function () {
  return { version: typeof BZ_INCLUDING === 'boolean' ? 'включён' : 'сам', n: 8 };
})();`,
    'Excel_to_Bazis.js': `
var BZ_INCLUDING = true;
system.include('bz_lib.js');
system.log('BZ=' + BZ.version + '/' + BZ.n);
`,
  });
  const res = rt.run('Excel_to_Bazis.js');
  assert.equal(res.ok, true, logsOf(rt, 'error').join('\n'));
  assert.ok(logsOf(rt).includes('BZ=включён/8'), 'BZ из bz_lib.js виден вызывающему');
});

test('include: голое имя — относительно папки ВКЛЮЧАЮЩЕГО скрипта (стопка папок)', () => {
  const rt = makeRuntime({
    'main.js': "system.include('sub/inner.js'); system.log('DEEP=' + typeof DEEP_OK)",
    'sub/inner.js': "system.include('deep.js'); system.log('dirname внутри=' + __dirname)",
    'sub/deep.js': 'var DEEP_OK = 1;',
  });
  const res = rt.run('main.js');
  assert.equal(res.ok, true, logsOf(rt, 'error').join('\n'));
  assert.ok(logsOf(rt).includes('DEEP=number'));
  assert.ok(logsOf(rt).includes('dirname внутри=E:/scripts/Sudden/sub'));
});

test('include: возвращает __dirname вызывающего (стопка не течёт)', () => {
  const rt = makeRuntime({
    'main.js': "system.include('sub/inner.js'); system.log('после=' + __dirname)",
    'sub/inner.js': "system.log('внутри=' + __dirname)",
  });
  rt.run('main.js');
  assert.ok(logsOf(rt).includes('внутри=E:/scripts/Sudden/sub'));
  assert.ok(logsOf(rt).includes('после=E:/scripts/Sudden'));
});

test('include: отсутствующий файл — исключение, которое скрипт ловит', () => {
  const rt = makeRuntime({
    'main.js': `
try { system.include('нет_такой_библиотеки.js'); system.log('включился'); }
catch (e) { system.log('нет библиотеки: ' + e.name); }
system.log('живём');
`,
  });
  assert.equal(rt.run('main.js').ok, true);
  assert.ok(logsOf(rt).includes('нет библиотеки: ENOENT'));
  assert.ok(logsOf(rt).includes('живём'));
});

test('include: ошибка во включённом файле пробрасывается с позицией', () => {
  const rt = makeRuntime({
    'main.js': "try { system.include('bad.js') } catch (e) { system.log('поймал: ' + e.message) }",
    'bad.js': 'var q = 1;\nundefined_function();',
  });
  assert.equal(rt.run('main.js').ok, true);
  const caught = logsOf(rt).find((t) => t.startsWith('поймал:'));
  assert.ok(caught, 'исключение дошло до скрипта');
  assert.match(caught, /bad\.js:2:\d+/);
});

test('include: абсолютный путь работает как есть', () => {
  const rt = makeRuntime({
    'main.js': "system.include('E:/other/lib.js'); system.log('V=' + V)",
  });
  rt.addFile('E:/other/lib.js', 'var V = 7;');
  assert.equal(rt.run('main.js').ok, true);
  assert.ok(logsOf(rt).includes('V=7'));
});

// ──────────────────────────────────────────────────────────── заглушки API

test('заглушки: цепочка свойств жива, вызов — ошибка с фазой', () => {
  const warns = [];
  const stubs = createApiStubs({ warn: (t) => warns.push(t) });
  assert.ok(stubs.Model, 'if (Model) — истина');
  assert.equal(typeof stubs.UI.components.NewStringGrid, 'function');
  assert.throws(() => stubs.Model.GetParam('x'), /фаза Ф1/);
  assert.equal(warns.length, 1);
});

test('заглушки: косметические константы — значения на ЛЮБОЙ глубине (замер Sudden)', () => {
  const stubs = createApiStubs({ warn() {} });
  // в Sudden обращения ДВУХ ступеней: UI.constants.<группа>.<имя>
  assert.equal(String(stubs.UI.constants.gridOption.rowSelect), 'rowSelect');
  assert.equal(String(stubs.UI.constants.gridOption.horzLine), 'horzLine');
  assert.equal(String(stubs.UI.constants.formPosition.screenCenter), 'screenCenter');
  assert.equal(String(stubs.UI.constants.fontStyle.bold), 'bold');
  assert.equal(String(stubs.UI.constants.mouseButton.left), 'left');
  assert.equal(String(stubs.UI.constants.formPosition.top), 'top');
  assert.equal(String(stubs.UI.constants.gridOption['1']), '1');
});

test('заглушки: не принимаются за Promise (await не «съедает» объект)', () => {
  const stubs = createApiStubs({ warn() {} });
  assert.equal(stubs.Model.then, undefined);
});

test('заглушки: фазы соответствуют AGENTS.md §51.4', () => {
  assert.equal(API_PHASE.Model, 'Ф1');
  assert.equal(API_PHASE.Action, 'Ф1');
  assert.equal(API_PHASE.currentFileData, 'Ф1');     // реализовано в Ф1
  assert.equal(API_PHASE.NewHoleDrilling, 'Ф2');
  assert.equal(API_PHASE.UI, 'Ф3');
  assert.equal(API_PHASE.interaction, 'Ф3');
  assert.equal(API_PHASE.objects3d, 'Ф6');           // запись модели — Ф6…Ф9
  assert.equal(API_PHASE.panelOperations, 'Ф6');
});

// ────────────────────────────────────────────────────────── панель «Скрипты»

test('панель: CSS в app.css (HEX-цвета), панель не создаёт style и остаётся панелью вьювера', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'scripts', 'panel.js'), 'utf-8');
  const appCss = readFileSync(join(HERE, '..', 'src', 'ui', 'design', 'app.css'), 'utf-8');
  const at = appCss.indexOf('панель «Скрипты»');
  assert.ok(at >= 0, 'секция стилей скриптов есть в app.css');
  const css = appCss.slice(at);
  for (const m of css.matchAll(/#([0-9a-fA-F]{3,8})\b/g)) {
    assert.match(m[1], /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i, `цвет «#${m[1]}» не HEX`);
  }
  assert.match(src, /export function mountScriptPanel/);
  assert.doesNotMatch(src, /document\.createElement\('style'\)/, 'стили не инлайнятся из JS');
  // панель — СОДЕРЖИМОЕ: рамку/заголовок/крестик рисует система панелей вьювера
  assert.match(appCss, /\.bv-scr-body\{/, 'тело панели — .bv-scr-body');
  assert.doesNotMatch(src, /position:fixed/, 'панель не позиционируется сама — это делает src/panels.js');
  assert.doesNotMatch(src, /z-index/, 'слои панели — дело системы панелей');
  // регистрация: плавающая панель вьювера
  const main = readFileSync(join(HERE, '..', 'src', 'main.js'), 'utf-8');
  assert.match(main, /addPanel\('scripts',\s*'Скрипты',\s*scriptsPanel\.el[^)]*float:\s*true/,
    'панель «Скрипты» регистрируется как ПЛАВАЮЩАЯ панель вьювера');
});

test('рантайм: подписка на журнал работает и отписывается', () => {
  const rt = makeRuntime({});
  const seen = [];
  const off = rt.on((ev) => seen.push(ev.text));
  rt.system.log('раз');
  off();
  rt.system.log('два');
  assert.deepEqual(seen, ['раз']);
});

test('рантайм: addFiles и scripts()/sourceOf для панели', () => {
  const rt = createScriptRuntime({ realm: createVmRealm(), scriptDir: 'E:/s' });
  rt.addScriptFile('a.js', 'system.log("a")');
  rt.addFiles({ 'E:/s/data.bxf2': 'X' });
  assert.deepEqual(rt.scripts(), ['a.js']);
  const src = rt.sourceOf('a.js');
  assert.equal(src.path, 'E:/s/a.js');
  assert.match(src.text, /system\.log/);
  assert.equal(rt.vfs.text('E:/s/data.bxf2'), 'X');
});

test('рантайм: dispose не оставляет висящих подписок', () => {
  const rt = makeRuntime({ 'x.js': 'system.log(1)' });
  rt.run('x.js');
  rt.dispose();
  assert.deepEqual(rt.lines().filter((l) => l.kind === 'error'), []);
});
