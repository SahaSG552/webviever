// tools/scripts.real-master.test.mjs — прогон РЕАЛЬНОГО боевого скрипта
// `Фасады_мастер.js` через панель (linkedom).
//
// Особенность скрипта: пути в CONFIG зашиты с удвоенными слешами
// (`"E:\\\\Работа\\..."` — Windows это прощает), alert содержит сырой base
// с `\\` и хвостовым `\: `. Проверяется:
//   * прогон без подключённой_ORD-папки завершается alert-ами (ok), без throw;
//   * панель предлагает ТОЧНЫЙ префикс `E:/Работа/YandexDisk/bazis_import/ORD`
//     (одинарные слеши, без хвостового `\:`) — кликаемый;
//   * после подключения скрипт перезапускается и читает файлы подключённой
//     папки по пути, как в Базисе.
//
// Тест пропускается, если боевой скрипт недоступен (другая машина).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';
import { createScriptSettings } from '../src/scripts/script-settings.js';

const LT = String.fromCharCode(60);
const close = (tag) => LT + '/' + tag + '>';
const SRC = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/Фасады_мастер.js';
const SCRIPT_DIR = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';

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
  const { parseHTML } = await import('linkedom');
  return parseHTML(LT + '!doctype html>' + LT + 'html>' + LT + 'head>' + close('head') + LT + 'body>' + close('body') + close('html')).document;
}

function memStorage() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); } };
}

function dirMock(name, children) {
  return { kind: 'directory', name, async *values() { yield* children; } };
}
function fileMock(name, text) {
  const bytes = new TextEncoder().encode(text);
  return {
    kind: 'file', name,
    async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
  };
}

test('реальный Фасады_мастер.js: точный префикс ORD из alert-а, подключение, перезапуск', { skip: !fs.existsSync(SRC) && 'боевой скрипт недоступен на этой машине' }, async () => {
  const doc = await makeDom();
  const source = fs.readFileSync(SRC, 'utf-8');
  const rt = createScriptRuntime({ realm: createRealm(), scriptDir: SCRIPT_DIR });
  rt.addScriptFile('Фасады_мастер.js', source, SCRIPT_DIR);
  const settings = createScriptSettings({ storage: memStorage() });
  const panel = mountScriptPanel({ runtime: rt, document: doc, settings });

  // Папка скриптов уже подключена (реальная среда) — map.csv читается.
  await rt.mounts.addFsa(SCRIPT_DIR, dirMock('Sudden', [fileMock('Фасады_мастер.js', source), fileMock('map.csv', '1;мат')]));

  // Папки из CONFIG ещё не подключены — панель сначала просит доступ.
  const blocked = await panel.runScript(`${SCRIPT_DIR}/Фасады_мастер.js`);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.needsAccess, true, 'до прогона запрошен доступ к папкам');
  assert.ok([...panel.el.querySelectorAll('.bv-scr-miss-row[data-prefix]')]
    .some((r) => r.getAttribute('data-prefix') === 'E:/Работа/YandexDisk/bazis_import/ORD'), 'предложена папка ORD');
  assert.ok(![...panel.el.querySelectorAll('.bv-scr-miss-row[data-prefix]')]
    .some((r) => r.getAttribute('data-prefix') === 'E:/Работа/YandexDisk'), 'корень не предлагается');

  const res = await panel.runScript(`${SCRIPT_DIR}/Фасады_мастер.js`, { force: true });
  assert.equal(res.ok, true, 'без ORD-папки скрипт выходит alert-ами, а не ошибкой');
  const runsBefore = rt.lines().filter((l) => l.kind === 'run').length;

  const rows = [...panel.el.querySelectorAll('.bv-scr-miss-row[data-prefix]')].map((r) => r.getAttribute('data-prefix'));
  const wanted = 'E:/Работа/YandexDisk/bazis_import/ORD';
  assert.deepEqual(rows, [wanted], 'предложен ТОЧНЫЙ префикс ORD: один, с одинарными слешами');

  // Пользователь выбирает папку ORD.
  doc.defaultView.showDirectoryPicker = async () => dirMock('ORD', [
    dirMock('3717', [fileMock('-3717_merged.bxf2', '<bxf/>')]),
    dirMock('params', [fileMock('queue.json', '[]'), fileMock('params_3717.json', '{}')]),
  ]);
  await panel.el.querySelector('.bv-scr-miss-row button').onclick();
  await panel.settled();

  assert.ok(rt.mounts.list().some((m) => m.prefix === wanted), 'ORD подключена');
  assert.deepEqual(settings.paramsOf(`${SCRIPT_DIR}/Фасады_мастер.js`),
    [{ prefix: wanted, writable: true }], 'доступ запомнен в параметрах скрипта');
  assert.equal(rt.mounts.files(wanted).length, 3, 'файлы ORD в виртуальной ФС');
  const runsAfter = rt.lines().filter((l) => l.kind === 'run').length;
  assert.ok(runsAfter > runsBefore, 'скрипт перезапущен после подключения');
  panel.dispose();
});
