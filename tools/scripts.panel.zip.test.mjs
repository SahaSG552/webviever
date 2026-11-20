// Ф5.4: панель предлагает zip для файлов, которые не удалось записать на диск.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';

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

test('панель: файлы вне подключённых папок предлагаются к выгрузке zip', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  rt.addScriptFile('w.js', "fs.writeFileSync('E:\\\\out\\\\part.dxf', 'DXF');", 'E:/scripts/Sudden');
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  panel.select('w.js');
  await panel.runScript('w.js', { force: true });
  await panel.settled();

  assert.notEqual(panel.zipBox.style.display, 'none', 'блок выгрузки показан');
  assert.ok(panel.zipBox.textContent.includes('1'), 'указано число файлов');
  panel.dispose();
});

test('панель: всё записанное на диск — предложения zip нет', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  rt.addScriptFile('w.js', "fs.writeFileSync('E:\\\\out\\\\part.dxf', 'DXF');", 'E:/scripts/Sudden');
  // Папка подключена и доступна для записи ⇒ файл уходит на диск, а не в zip.
  const nodes = new Map();
  const handle = {
    kind: 'directory', name: 'out',
    async *values() {},
    async getFileHandle(name, opts) {
      return { async createWritable() { return { async write(data) { nodes.set(name, new Uint8Array(data)); }, async close() {} }; } };
    },
    async getDirectoryHandle() { throw new Error('unexpected'); },
    async removeEntry(name) { nodes.delete(name); },
  };
  await rt.mounts.addFsa('E:/out', handle);
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  panel.select('w.js');
  await panel.run();
  await panel.settled();

  assert.equal(panel.zipBox.style.display, 'none', 'предложения zip нет');
  assert.equal(nodes.has('part.dxf'), true, 'файл записан на диск');
  panel.dispose();
});
