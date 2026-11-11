// tools/scripts.outputszip.test.mjs — Ф5.4: выгрузка результата в zip по требованию.
//
// Проверяются три вещи:
//   1. новый запуск скрипта очищает выгрузку предыдущего (`clearOutputs`);
//   2. перезапуск после ответа на запрос (пауза) выгрузку НЕ теряет;
//   3. в zip попадает ровно то, что записал скрипт (файлы, добавленные
//      пользователем, — не попадают).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import zlib from 'node:zlib';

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

/** Имена файлов в zip-архиве (собственный writer, поэтому читаем вручную). */
function zipNames(bytes) {
  const buf = Buffer.from(bytes);
  const names = [];
  let i = 0;
  while (i + 30 <= buf.length) {
    if (buf.readUInt32LE(i) !== 0x04034b50) break;
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const method = buf.readUInt16LE(i + 8);
    const compSize = buf.readUInt32LE(i + 18);
    const name = buf.slice(i + 30, i + 30 + nameLen).toString('utf8');
    const dataStart = i + 30 + nameLen + extraLen;
    const data = buf.slice(dataStart, dataStart + compSize);
    names.push({ name, data: method === 0 ? data : zlib.inflateRawSync(data) });
    i = dataStart + compSize;
  }
  return names;
}

test('выгрузка: новый запуск скрипта очищает выгрузку предыдущего', () => {
  const rt = makeRuntime({
    'a.js': "fs.writeFileSync('E:\\\\out\\\\a.dxf', 'A');",
    'b.js': "fs.writeFileSync('E:\\\\out\\\\b.dxf', 'B');",
  });
  assert.equal(rt.run('a.js').ok, true);
  assert.deepEqual(rt.outputs().map((o) => o.path), ['E:/out/a.dxf']);

  assert.equal(rt.run('b.js').ok, true);
  assert.deepEqual(rt.outputs().map((o) => o.path), ['E:/out/b.dxf'], 'выгрузка от прошлого прогона очищена');
});

test('выгрузка: перезапуск после паузы не теряет уже записанные файлы', () => {
  const rt = makeRuntime({
    'w.js': [
      "fs.writeFileSync('E:\\\\out\\\\before.txt', 'СОХРАНИТЬ');",
      "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite');",
      "system.log('ok=' + ok);",
    ].join('\n'),
  });
  rt.setFolderProvider(() => null);
  assert.equal(rt.run('w.js').suspended, true);
  assert.equal(rt.outputs().length, 1, 'вывод существует до паузы');

  rt.resumeFolder(true);
  assert.equal(rt.outputs().length, 1, 'вывод пережил перезапуск');
  assert.equal(rt.outputs()[0].path, 'E:/out/before.txt');
});

test('выгрузка: zip содержит только то, что записал скрипт', async () => {
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\out\\\\part.dxf', 'DXF-ТЕСТ');",
  });
  rt.addFile('E:/out/данные.bxf2', 'пользовательские данные');
  assert.equal(rt.run('w.js').ok, true);

  const z = await rt.outputsZip('scripts-output.zip');
  const files = zipNames(z.bytes);
  assert.equal(z.count, 1);
  assert.equal(files[0].name, 'out/part.dxf');
  assert.equal(files[0].data.toString('utf8'), 'DXF-ТЕСТ');
});
