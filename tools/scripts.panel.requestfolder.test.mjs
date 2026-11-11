// tools/scripts.panel.requestfolder.test.mjs — Ф5.3: панель «Скрипты» показывает
// запрос папки от скрипта (`system.requestFolder`) и умеет его отменить.
//
// linkedom ставится опционально: без него DOM проверять нечем — тесты молча
// пропускаются.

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

function makeRuntime(files = {}) {
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: 'E:/scripts/Sudden' });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    return parseHTML('<!doctype html><html><head></head><body></body></html>');
  } catch { return null; }
}

function buttonByText(panel, text) {
  return [...panel.el.querySelectorAll('button')].find((b) => b.textContent.includes(text)) || null;
}

const REQUEST = "var ok = system.requestFolder('E:\\\\data\\\\out', 'readwrite'); system.log('ok=' + ok);";

test('панель: запрос папки показывает путь и кнопки выбора/отмены', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 'r.js': REQUEST });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  const res = rt.run('r.js');
  assert.equal(res.suspended, true, 'скрипт встал на паузу');
  assert.notEqual(panel.folderBox.style.display, 'none', 'блок запроса показан');
  assert.ok(panel.folderBox.textContent.includes('E:/data/out'), 'путь из запроса');
  assert.ok(buttonByText(panel, 'Выбрать папку'), 'кнопка выбора есть');
  assert.ok(buttonByText(panel, 'Отмена запроса'), 'кнопка отмены есть');

  panel.dispose();
});

test('панель: «Отмена» снимает запрос и скрипт продолжает с ответом false', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 'r.js': REQUEST });
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  assert.equal(rt.run('r.js').suspended, true);

  const cancel = buttonByText(panel, 'Отмена запроса');
  assert.ok(cancel, 'кнопка отмены есть');
  cancel.onclick();

  assert.equal(rt.folderState(), null, 'запрос снят');
  assert.equal(panel.folderBox.style.display, 'none', 'блок запроса спрятан');
  assert.ok(rt.lines().some((l) => l.text.includes('ok=false')), 'скрипт получил false');

  panel.dispose();
});

test('панель: смонтированная во время ожидания показывает текущий запрос', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 'r.js': REQUEST });
  rt.setFolderProvider(() => null);
  assert.equal(rt.run('r.js').suspended, true, 'пауза до монтирования панели');

  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  assert.notEqual(panel.folderBox.style.display, 'none', 'блок показан');
  assert.ok(panel.folderBox.textContent.includes('E:/data/out'));

  panel.dispose();
});
