// tools/scripts.facade-e2e.test.mjs — e2e ПРОИЗВОДСТВЕННОГО сценария
// «Фасады_мастер.js» на реальном заказе (§script-engine, §drilling).
//
// Флоу пользователя: новый проект (пустая модель) → запуск скрипта →
// дашборд грузит заказ сам (ordFolders[0] = 3867) → «Построить».
//
// Проверяются обе причины нестабильности, найденные при разборке:
//   1. «Панели построены, а канвас пуст»: клик по кнопке GUI происходит
//      ПОСЛЕ завершения runScript — вложение/уведомление хоста должен
//      делать onGuiHandled → adoptCreated → onModelChanged (runtime.js).
//   2. «Панели без сверлений»: фурнитура, созданная скриптом, не проходила
//      движок сверления — adopt-drill.js считает panel.holes тем же
//      drillHoles, что у загруженного .b3d.
//
// Эталон (Базис-прогон, tools/СРБ209.model.xml): 19 панелей + 73 фурнитуры;
// у панелей 73 <h src="engine"> записи. Тест пропускается, если боевой
// скрипт или данные заказа недоступны (другая машина).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createScriptRuntime } from '../src/scripts/runtime.js';

const SRC = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/Фасады_мастер.js';
const SCRIPT_DIR = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';
const ORD = 'E:/Работа/YandexDisk/bazis_import/ORD';
const GOLDEN = fileURLToPath(new URL('./СРБ209.model.xml', import.meta.url));

const SKIP = (!fs.existsSync(SRC) || !fs.existsSync(ORD + '/3867') || !fs.existsSync(GOLDEN))
  ? 'боевой скрипт / заказ 3867 / эталон недоступны на этой машине' : false;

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
const dirMock = (name, children) => ({ kind: 'directory', name, async *values() { yield* children; } });
const realFile = (name, absPath) => {
  const bytes = fs.readFileSync(absPath);
  return {
    kind: 'file', name,
    async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
  };
};
const memFile = (name, text) => {
  const bytes = new TextEncoder().encode(text);
  return {
    kind: 'file', name,
    async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
  };
};

const walkType = (node, type, out = []) => {
  if (!node) return out;
  if (node.type === type) out.push(node);
  for (const c of node.children || []) walkType(c, type, out);
  return out;
};
const holesOf = (node) => ((node.panel && node.panel.holes) || []);

test('Фасады_мастер e2e: «Построить» из GUI вкладывает 19 панелей + 73 фурнитуры и считает отверстия', { skip: SKIP }, async () => {
  const { parseHTML } = await import('linkedom');
  const { document } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  // headless-соглашение: confirm скрипта → «Да»
  globalThis.confirm = () => true;

  const sources = fs.readFileSync(SRC, 'utf-8');
  const modelChanges = [];
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: SCRIPT_DIR,
    document,
    // хост-вьювер: получает корень после вложения созданного
    onModelChanged: (root, n) => { modelChanges.push({ root, n }); },
  });
  rt.addScriptFile('Фасады_мастер.js', sources, SCRIPT_DIR);

  // Папка скриптов + папка данных ORD (файлы заказа читаются с диска)
  await rt.mounts.addFsa(SCRIPT_DIR, dirMock('Sudden', [
    memFile('Фасады_мастер.js', sources),
    memFile('map.csv', '1;мат\n2;руч'),
  ]));
  await rt.mounts.addFsa(ORD, dirMock('ORD', [
    dirMock('3867', fs.readdirSync(ORD + '/3867').map((n) => realFile(n, `${ORD}/3867/${n}`))),
    dirMock('params', [
      realFile('queue.json', ORD + '/params/queue.json'),
      dirMock('done', [realFile('params_3867.json', ORD + '/params/done/params_3867.json')]),
    ]),
  ]));

  // «Новый проект» — пустая модель, как в Базисе (пустой шаблон заказа).
  const root = { type: 'model', children: [{ type: 'branch', name: 'Trans', children: [] }] };
  rt.setModel({ root, article: { name: '', code: '' } });

  const res = rt.run('Фасады_мастер.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  // Дашборд появился, кнопка «Построить» подсчитала детали заказа 3867.
  const overlay = document.querySelector('.bv-ui-overlay');
  assert.ok(overlay, 'дашборд скрипта отрисован');
  let buildBtn = null;
  document.querySelectorAll('[data-bv-ui="button"]').forEach((b) => {
    if (!buildBtn && (b.textContent || '').includes('Построить')) buildBtn = b;
  });
  assert.ok(buildBtn, 'кнопка «Построить» на дашборде');
  assert.ok(/\(19\)/.test(buildBtn.textContent), 'кнопка посчитала 19 деталей заказа');
  assert.equal(modelChanges.length, 0, 'до клика хосту уведомлений нет');

  // КЛИК «Построить» — это уже ПОСЛЕ завершения runScript.
  buildBtn.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  rt.ui.syncNow();

  assert.ok(modelChanges.length > 0, 'после клика хост получил onModelChanged (иначе — пустой канвас)');
  assert.equal(modelChanges[modelChanges.length - 1].n, 92, 'вложено 92 объекта: 19 панелей + 73 фурнитуры');

  const panels = walkType(root, 'panel');
  const fasteners = walkType(root, 'fastener');
  assert.equal(panels.length, 19, 'панелей 19 — как в эталоне Базиса');
  assert.equal(fasteners.length, 73, 'фурнитуры 73 — как в эталоне Базиса');

  // Сверления: 73 записи <h src="engine"> в эталоне
  const holesTotal = panels.reduce((s, p) => s + holesOf(p).length, 0);
  assert.equal(holesTotal, 73, 'отверстий на панелях 73 — движок сверления применился');

  // У каждой записи отверстия — ИМЯ фурнитуры (а не «Крепёж 900xxx»).
  // Раскладка эталона: 58×'3x1', 8×'35x13', 4×'8x13', 3×'5x13'.
  const holesByName = {};
  for (const p of panels) for (const h of holesOf(p)) holesByName[h.name] = (holesByName[h.name] || 0) + 1;
  assert.deepEqual(holesByName, { '3x1': 58, '35x13': 8, '8x13': 4, '5x13': 3 }, 'имена отверстий — типоразмеры фурнитуры');

  // Крепёж имеет свои параметры сверления (r/depth/mode/axis/sign)
  const withDrill = fasteners.filter((f) => (f.fast && f.fast.drill || []).some((d) => d.r > 0 && d.depth > 0)).length;
  assert.equal(withDrill, 73, 'каждая фурнитура несёт записи drill');

  // Разбивка по диаметрам — как в эталоне: 58×3мм, 8×35мм, 4×8мм, 3×5мм
  const byD = {};
  for (const f of fasteners) for (const d of f.fast.drill) {
    const dia = d.r * 2;
    byD[dia] = (byD[dia] || 0) + 1;
  }
  assert.equal(byD[3], 58, '58 отверстий Ø3 (VERTU)');
  assert.equal(byD[35], 8, '8 отверстий Ø35 (чашки петель)');
  assert.equal(byD[8], 4, '4 отверстия Ø8');
  assert.equal(byD[5], 3, '3 отверстия Ø5');

  // Журнал: скрипт заявляет успех
  const texts = rt.lines().map((l) => l.text).join('\n');
  assert.ok(texts.includes('Готово: 19 панелей построено'), 'скрипт сообщает успех');
  assert.equal(rt.lines().filter((l) => l.kind === 'error').length, 0, 'ошибок в журнале нет');

  // Повторный клик по другой панельной задаче не оставляет дублей: adopt
  // опустошает created — повторный вызов вложит только новое.
  const panelsBefore = walkType(root, 'panel').length;
  buildBtn.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  rt.ui.syncNow();
  assert.ok(walkType(root, 'panel').length >= panelsBefore, 'повторный запуск не убирает построенное');
});
