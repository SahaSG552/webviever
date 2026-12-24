/**
 * Юнит-тесты итерации 49, задача 2 — панели главного экрана.
 *
 * Жалоба: «если был открыт режим чертежа и страница перезагрузилась, то на
 * главном экране панели слетают, растягиваются на весь экран… я уже устал
 * перенастраивать панели».
 *
 * Проверяем два правила:
 *  D1 — скрытая панель НЕ занимает место в потоке (её обёртка оставалась в
 *       <body> блочным элементом во всю ширину окна);
 *  D2 — 2D-режим прячет панели ВРЕМЕННО: в bv.layout.v1 это не попадает,
 *       иначе после перезагрузки страницы панели остаются скрытыми.
 *
 * Мини-DOM — linkedom (как в tools/treeops.test.mjs).
 * `src/panels.js` читает раскладку ОДИН раз при импорте, поэтому каждый
 * сценарий грузит СВОЙ экземпляр модуля (query-строка сбрасывает кэш).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

/* ─────────────── мини-DOM и localStorage-заглушка ─────────────── */
const { window } = parseHTML(
  '<!doctype html><html><body>' +
  '<div id="dockL"></div><div id="dockR"></div>' +
  '<div id="tree"><h2>Структура модели</h2></div>' +
  '<div id="info"></div><div id="hist"></div><div id="agent"></div>' +
  '</body></html>'
);
globalThis.window = window;
globalThis.document = window.document;
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};
globalThis.innerWidth = 1600;
globalThis.innerHeight = 950;
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);

const PANEL_IDS = ['tree', 'info', 'hist', 'agent'];
const DEF_ITEMS = id => ({ id, h: 300, col: false });
const cleanState = () => ({
  left: { w: 560, items: [DEF_ITEMS('tree')] },
  right: { w: 340, items: [DEF_ITEMS('info'), DEF_ITEMS('hist'), DEF_ITEMS('agent')] },
  floats: [],
  hidden: []
});

let seq = 0;
/** Загрузить СВЕЖИЙ экземпляр panels.js с заданной сохранённой раскладкой. */
async function loadPanels(saved) {
  // чистим DOM от прошлого сценария: сначала возвращаем сами панели в <body>,
  // потом убираем их обёртки (иначе панель остаётся «сиротой» вне DOM).
  // Если панель удалили совсем (сценарий removePanel) — создаём заново.
  for (const id of PANEL_IDS) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; }
    document.body.appendChild(el);
  }
  for (const el of document.querySelectorAll('.panel')) el.remove();
  if (saved) store.set('bv.layout.v1', JSON.stringify(saved));
  else store.delete('bv.layout.v1');
  store.delete('bv.layout.sketch.v1');
  seq += 1;
  const P = await import('../src/panels.js?seq=' + seq);
  P.mountPanels(PANEL_IDS.map(id => ({
    id, title: id, el: document.getElementById(id)
  })));
  return P;
}

const wrapOf = id => document.querySelector('.panel[data-pid="' + id + '"]');
const layout = () => JSON.parse(store.get('bv.layout.v1') || '{}');
const hiddenInLayout = () => layout().hidden || [];

/* ─────────────── D1: скрытая панель не занимает место в потоке ─────────────── */
test('D1: скрытая панель уходит из потока (обёртка не блоком в <body>)', async () => {
  const st = cleanState();
  st.hidden = [...PANEL_IDS];                    // состояние после 2D-режима
  const P = await loadPanels(st);
  for (const id of PANEL_IDS) {
    const wrap = wrapOf(id);
    assert.ok(wrap, 'обёртка ' + id + ' есть в DOM');
    assert.equal(wrap.style.display, 'none',
      'скрытая панель ' + id + ' не должна показываться (иначе растягивается на всё окно)');
  }
  assert.equal(P.isPanelVisible('tree'), false);
});

test('D1: показанная панель стоит в своей колонке', async () => {
  const st = cleanState();
  st.hidden = [...PANEL_IDS];
  const P = await loadPanels(st);
  P.setPanelVisible('tree', true);
  const wrap = wrapOf('tree');
  assert.equal(wrap.parentElement.id, 'dockL', 'видимая панель — в левой колонке');
  assert.notEqual(wrap.style.display, 'none', 'видимая панель показывается');
  for (const id of ['info', 'hist', 'agent']) {
    assert.equal(wrapOf(id).style.display, 'none', id + ' скрыта');
  }
});

/* ─────────────── D2: временное скрытие не попадает в раскладку ─────────────── */
test('D2: временное скрытие не пишется в bv.layout.v1', async () => {
  const P = await loadPanels(cleanState());
  P.setPanelTempVisible('tree', false);
  assert.equal(P.isPanelVisible('tree'), false, 'панель скрыта');
  assert.ok(!hiddenInLayout().includes('tree'),
    'временное скрытие не должно попадать в сохранённую раскладку');
  P.setPanelTempVisible('tree', true);
  assert.equal(P.isPanelVisible('tree'), true, 'панель снова видима');
});

test('D2: пользовательское скрытие по-прежнему сохраняется', async () => {
  const P = await loadPanels(cleanState());
  P.setPanelVisible('info', false);
  assert.ok(hiddenInLayout().includes('info'), 'скрытие панели пользователем сохраняется');
});

test('D2: временное скрытие снимается, когда панель показана пользователем', async () => {
  const P = await loadPanels(cleanState());
  P.setPanelTempVisible('info', false);
  assert.equal(P.isPanelVisible('info'), false);
  P.setPanelVisible('info', true);
  assert.equal(P.isPanelVisible('info'), true,
    'явный показ панели снимает и временное скрытие');
});

test('D2: removePanel снимает временный флаг', async () => {
  const P = await loadPanels(cleanState());
  P.setPanelTempVisible('hist', false);
  P.removePanel('hist');
  assert.equal(P.isPanelVisible('hist'), true, 'удалённая панель не остаётся скрытой');
});

/* ─────────────── D3: панель, добавленная ПОЗЖЕ, помнит позицию ─────────────── */

/**
 * Панель «Скрипты» подключается через addPanel() ПОСЛЕ mountPanels()
 * (в main.js так и сделано) ⇒ чистка раскладки в mountPanels() не должна
 * выбрасывать её запись, а addPanel() — должен вернуть панель на сохранённое
 * место, а не в положение по умолчанию.
 */
async function loadWithLatePanel(saved) {
  const P = await loadPanels(saved);
  let el = document.getElementById('scripts');
  if (!el) { el = document.createElement('div'); el.id = 'scripts'; }
  document.body.appendChild(el);
  P.addPanel('scripts', 'Скрипты', el, 'right', { float: true });
  return P;
}

test('D3: плавающая панель, добавленная позже, восстанавливает сохранённую позицию', async () => {
  const st = cleanState();
  st.floats = [{ id: 'scripts', x: 300, y: 200, w: 500, h: 400, col: false }];
  await loadWithLatePanel(st);
  const wrap = wrapOf('scripts');
  assert.ok(wrap, 'обёртка scripts есть в DOM');
  assert.equal(wrap.style.left, '300px', 'панель осталась на своём месте по X');
  assert.equal(wrap.style.top, '200px', 'панель осталась на своём месте по Y');
  assert.equal(wrap.style.width, '500px', 'панель сохранила ширину');
  const saved = layout();
  const f = (saved.floats || []).find(x => x.id === 'scripts');
  assert.ok(f, 'запись панели осталась в раскладке');
  assert.equal(f.x, 300, 'координата X записана в раскладку');
  assert.equal(f.y, 200, 'координата Y записана в раскладку');
});

test('D3: скрытие панели, добавленной позже, переживает перезагрузку', async () => {
  const st = cleanState();
  st.hidden = ['scripts'];
  const P = await loadWithLatePanel(st);
  assert.equal(P.isPanelVisible('scripts'), false, 'панель осталась скрытой, как её скрыл пользователь');
});

test('D3: 2D-панель с старой float-записью сохраняет позицию в отдельной раскладке', async () => {
  const st = cleanState();
  st.floats = [{ id: 'sk-options', x: 500, y: 8, w: 326, h: 266, col: false }];
  const P = await loadPanels(st);
  const el = document.createElement('div');
  el.id = 'sk-options';
  document.body.appendChild(el);
  P.setPanelScope('sketch');
  P.addPanel('sk-options', 'Опции эскиза', el, 'right', { temp: true, dockRight: true });
  const wrap = wrapOf('sk-options');
  assert.equal(wrap.style.left, '500px', 'сохранённая позиция X не затирается');
  assert.equal(wrap.style.top, '8px', 'сохранённая позиция Y не затирается');
  assert.ok(!layout().floats.some(x => x.id === 'sk-options'),
    '2D-запись не попадает в раскладку главного окна');
  const sketch = JSON.parse(store.get('bv.layout.sketch.v1') || '{}');
  assert.ok(sketch.floats.some(x => x.id === 'sk-options' && x.x === 500 && x.y === 8),
    'позиция сохраняется в собственной раскладке 2D');
});

/* ─────────────── D4: самостоятельные раскладки main/sketch ─────────────── */
test('D4: 2D не смешивает панели и сохраняет их видимость отдельно', async () => {
  const P = await loadPanels(cleanState());
  const mainBefore = layout();
  P.setPanelScope('sketch');
  const el = document.createElement('div');
  el.id = 'sk-options';
  document.body.appendChild(el);
  P.addPanel('sk-options', 'Опции эскиза', el, 'right', { scope: 'sketch' });
  assert.equal(wrapOf('tree').style.display, 'none', 'главная панель скрыта в 2D');
  assert.equal(wrapOf('sk-options').style.display !== 'none', true, '2D-панель видима');
  assert.ok(!P.panelMenuEntries('main').some(p => p.id === 'sk-options'));
  assert.ok(P.panelMenuEntries('sketch').some(p => p.id === 'sk-options'));
  P.setPanelVisible('sk-options', false);
  assert.equal(P.isPanelVisible('sk-options'), false);
  assert.ok(JSON.parse(store.get('bv.layout.sketch.v1')).hidden.includes('sk-options'));
  P.setPanelScope('main');
  assert.equal(P.isPanelVisible('tree'), true, 'главная панель не затронута');
  assert.deepEqual(layout(), mainBefore, 'раскладка главного окна не изменилась');
  P.setPanelScope('sketch');
  assert.equal(P.isPanelVisible('sk-options'), false, 'видимость 2D сохранилась');
});

/* ─────────────── сквозной сценарий жалобы ─────────────── */
test('D: 2D-режим не портит раскладку — после перезагрузки панели на месте', async () => {
  const P = await loadPanels(cleanState());
  // 2D-режим прячет основные панели — временно
  for (const id of PANEL_IDS) P.setPanelTempVisible(id, false);
  assert.deepEqual(hiddenInLayout(), [], 'в раскладке ничего не скрыто');
  // «перезагрузка страницы»: на диске — раскладка без скрытых панелей
  const saved = layout();
  assert.deepEqual(saved.hidden, [], 'в сохранённой раскладке нет скрытых панелей');
  // новая загрузка с этой раскладкой — панели стоят в колонках и видимы
  const P2 = await loadPanels(saved);
  assert.equal(wrapOf('tree').parentElement.id, 'dockL');
  assert.equal(wrapOf('info').parentElement.id, 'dockR');
  for (const id of PANEL_IDS) {
    assert.notEqual(wrapOf(id).style.display, 'none', id + ' видима после перезагрузки');
  }
  assert.equal(P2.isPanelVisible('tree'), true);
});
