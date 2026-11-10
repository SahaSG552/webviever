// tools/b3d.load.test.mjs — фаза Ф7: чтение модели из файла скриптом.
//
// Сценарий: скрипт зовёт `modelIOOperations.LoadModelFromFile(path)` — модель
// лежит в виртуальной ФС (файл сохранил сам скрипт, или он подключён с диска).
// Движок СИНХРОНЕН ⇒ чтение .b3d внутри скрипта обязано быть синхронным:
// свой распаковщик (`src/b3d/inflate.js`) вместо `DecompressionStream`.
//
// Приёмка Ф7 (ledger .superpowers/sdd/2026-11-04-script-engine/progress.md):
// «модель, прочитанная скриптом, та же, что читает асинхронный путь, и сцена
// вьювера подменяется».

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { readB3d, readB3dSync } from '../src/b3d/readb3d.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

/** realm на node:vm — тот же интерфейс, что у области скриптов во вьювере. */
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
    dispose() { },
  };
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

// ── синхронное чтение .b3d ───────────────────────────────────────────────────

test('readB3dSync даёт ту же модель, что асинхронный readB3d', async () => {
  for (const name of ['Test.b3d', 'MEBCOM1221.b3d']) {
    const buf = fs.readFileSync(path.join(SAMPLES, name));
    const u8 = new Uint8Array(buf);
    const async1 = await readB3d(u8);
    const sync1 = readB3dSync(u8);
    assert.deepEqual(sync1.stats, async1.stats, `${name}: счётчики разошлись`);
    assert.equal(
      JSON.stringify(sync1.model.root),
      JSON.stringify(async1.model.root),
      `${name}: дерево разошлось с асинхронным чтением`,
    );
  }
});

test('readB3dSync на файле не-BZ85 падает с понятной ошибкой', () => {
  assert.throws(() => readB3dSync(new Uint8Array([1, 2, 3, 4, 5])), /не удалось прочитать \.b3d/);
});

// ── скрипт грузит модель из виртуальной ФС ───────────────────────────────────

const LOAD_SCRIPT = `
var ok = modelIOOperations.LoadModelFromFile('E:/out/order.b3d');
var panels = 0;
Model.forEachPanel(function (p) { panels++; });
system.log('загружено: ' + ok + '; панелей: ' + panels);
`;

function makeLoader(bytes, script = LOAD_SCRIPT) {
  const loaded = [];
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({ root: null, file: '', article: null, selected: [] }),
    loadModel: (model, p) => { loaded.push({ model, path: p }); },
  });
  rt.addScriptFile('load.js', script, 'E:/scripts/Sudden');
  if (bytes) rt.addFile('E:/out/order.b3d', new Uint8Array(bytes));
  return { rt, loaded };
}

test('скрипт грузит .b3d из виртуальной ФС — сцена подменяется, модель видна движку', () => {
  const bytes = fs.readFileSync(path.join(SAMPLES, 'MEBCOM1221.b3d'));
  const { rt, loaded } = makeLoader(bytes);
  const res = rt.run('load.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(loaded.length, 1, 'хост должен получить ровно одну загруженную модель');
  assert.equal(loaded[0].path, 'E:/out/order.b3d');
  assert.ok(loaded[0].model && loaded[0].model.root, 'вьювер должен получить дерево модели');
  const log = logsOf(rt).join('\n');
  assert.match(log, /загружено: true/, log);
  // после загрузки движок видит ПАНЕЛИ ЗАГРУЖЕННОЙ модели (не пустое дерево)
  const panels = Number((log.match(/панелей: (\d+)/) || [])[1]);
  assert.ok(panels > 0, 'движок должен видеть панели загруженной модели: ' + log);
});

test('LoadModelFromFile на несуществующем файле возвращает false, а не бросает', () => {
  const { rt, loaded } = makeLoader(null, `
var ok = modelIOOperations.LoadModelFromFile('E:/out/net-takogo.b3d');
system.log('ok=' + ok);
`);
  const res = rt.run('load.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(loaded.length, 0);
  assert.match(logsOf(rt).join('\n'), /ok=false/);
});

test('LoadModelFromFile на мусорном файле возвращает false', () => {
  const { rt, loaded } = makeLoader(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), `
var ok = modelIOOperations.LoadModelFromFile('E:/out/order.b3d');
system.log('ok=' + ok);
`);
  const res = rt.run('load.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(loaded.length, 0);
  assert.match(logsOf(rt).join('\n'), /ok=false/);
});
