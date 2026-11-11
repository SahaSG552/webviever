// tools/scripts.requestfolder.test.mjs — Ф5.3: скрипт просит папку у пользователя.
//
// `system.requestFolder(path, mode)` — расширение движка (в Базисе такого API
// нет): скрипт явно просит каталог под указанным путём-префиксом. Движок
// синхронный ⇒ прогон приостанавливается, панель показывает «выберите папку»,
// пользователь подключает каталог — прогон возобновляется, и повторный вызов
// `requestFolder` отдаёт записанный ответ, не спрашивая снова.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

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

function makeRuntime(files = {}) {
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

function logsOf(rt) {
  return rt.lines().map((l) => l.text);
}

test('requestFolder: без вьювера скрипт получает false и предупреждение', () => {
  const rt = makeRuntime({
    'r.js': "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite'); system.log('ok=' + ok);",
  });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok=false')));
});

test('requestFolder: скрипт встаёт на паузу и ждёт выбора папки', () => {
  const rt = makeRuntime({
    'r.js': "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite'); system.log('ok=' + ok);",
  });
  rt.setFolderProvider(() => null);
  const res = rt.run('r.js');
  assert.equal(res.ok, false);
  assert.equal(res.suspended, true);
  assert.deepEqual(res.folder, { path: 'E:/data/out', mode: 'readwrite' });
  const state = rt.folderState();
  assert.equal(state.path, 'E:/data/out');
  assert.equal(state.mode, 'readwrite');
});

test('requestFolder: после выбора папки прогон возобновляется и ответ записан', () => {
  const rt = makeRuntime({
    'r.js': [
      "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite');",
      "system.log('ok=' + ok);",
    ].join('\n'),
  });
  rt.setFolderProvider(() => null);
  const first = rt.run('r.js');
  assert.equal(first.suspended, true);

  const second = rt.resumeFolder(true);
  assert.equal(second.ok, true, JSON.stringify(second.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok=true')), logsOf(rt).join(' | '));
  assert.equal(rt.folderState(), null, 'запрос снят');
});

test('requestFolder: отмена запроса — скрипт продолжает с ответом false', () => {
  const rt = makeRuntime({
    'r.js': [
      "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite');",
      "system.log('ok=' + ok);",
    ].join('\n'),
  });
  rt.setFolderProvider(() => null);
  const first = rt.run('r.js');
  assert.equal(first.suspended, true);

  const second = rt.resumeFolder(false);
  assert.equal(second.ok, true, JSON.stringify(second.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok=false')), logsOf(rt).join(' | '));
});

test('requestFolder: уже подключённая папка не спрашивается', async () => {
  const rt = makeRuntime({
    'r.js': [
      "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite');",
      "system.log('ok=' + ok);",
    ].join('\n'),
  });
  const folder = {
    kind: 'directory', name: 'out',
    async *values() {},
  };
  await rt.mounts.addFsa('E:/data/out', folder);
  let asked = 0;
  rt.setFolderProvider(() => { asked++; return null; });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.equal(asked, 0, 'провайдер не вызывался');
  assert.ok(logsOf(rt).some((l) => l.includes('ok=true')));
});

test('requestFolder: режим read не требует права записи', async () => {
  const rt = makeRuntime({
    'r.js': [
      "var ok = system.requestFolder('E:\\\\data\\\\out', 'read');",
      "system.log('ok=' + ok);",
    ].join('\n'),
  });
  const folder = { kind: 'directory', name: 'out', async *values() {} };
  await rt.mounts.addFsa('E:/data/out', folder, { writable: false });
  let asked = 0;
  rt.setFolderProvider(() => { asked++; return null; });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.equal(asked, 0);
  assert.ok(logsOf(rt).some((l) => l.includes('ok=true')));
});
