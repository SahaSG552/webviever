// tools/draft3d.ui.test.mjs — проверка инструмента «Построение 3D» в мини-DOM.
// linkedom — минимальный DOM (как в tools/treeops.test.mjs), three — настоящий (сцена/камера).
//
// Проверяем:
//  * полоса «Построение 3D» монтируется, кнопки на месте и включают инструмент;
//  * выбор точек создаёт узел (size3d) и пишет команду в историю;
//  * ВСПОМОГАТЕЛЬНЫЕ ПОСТРОЕНИЯ (parallel/perp/angle/bisector) — CAD-интерактив:
//      наведение на грань → подсветка грани + пунктирная бесконечная прямая,
//      коллинеарная грани; наведение на узел детали → подсветка узла;
//      клик подтверждает выбор; шаг смещения — курсором или числом;
//      результат — условно бесконечная линия (line3d, line3d.infinite = true);
//  * отмена (Esc) сбрасывает режим, откат истории убирает узел.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import * as THREE from 'three';
import { INFINITE_LENGTH } from '../src/draft3d/geom.js';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.innerWidth = 1280;
globalThis.innerHeight = 800;
// в браузере addEventListener/removeEventListener/dispatchEvent — глобальные функции
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);
globalThis.dispatchEvent = window.dispatchEvent.bind(window);
if (window.MutationObserver) globalThis.MutationObserver = window.MutationObserver;

// canvas в linkedom без 2D-контекста — подменяем на заглушку (нужна подпись размера)
const origCreate = document.createElement.bind(document);
document.createElement = (tag, ...rest) => {
  if (String(tag).toLowerCase() === 'canvas') {
    const ctx = {
      font: '', textBaseline: '', fillStyle: '',
      measureText: t => ({ width: 10 * String(t).length }),
      fillText: () => {},
    };
    return { width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,' };
  }
  return origCreate(tag, ...rest);
};

/** Поддельный canvas: слушатели событий собираем вручную. */
function fakeEl() {
  const handlers = {};
  return {
    handlers,
    addEventListener(t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
    removeEventListener(t, fn) {
      const a = handlers[t] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    fire(t, ev) { for (const fn of (handlers[t] || []).slice()) fn(ev); },
  };
}

function makeApi() {
  const root = { uid: 'root', type: 'model', name: 'Модель', children: [] };
  const hist = [];
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 5000);
  cam.position.set(0, 0, 1000);
  cam.up.set(0, 1, 0);
  cam.updateProjectionMatrix();
  const el = fakeEl();
  const api = {
    root, hist, scene, cam, el,
    picks: [],
    stats: '',
    hover: null,                       // последняя подсветка (api.setHover)
    getModel: () => ({ root }),
    getRoot: () => root,
    getCamera: () => cam,
    renderer: {},
    domElement: el,
    pickPoint() { return api.picks.shift() || null; },
    addNode(node, parent) { (parent.children = parent.children || []).push(node); },
    removeNode(node) {
      const i = root.children.indexOf(node);
      if (i >= 0) root.children.splice(i, 1);
    },
    histOp(name, apply, revert) { hist.push({ name, apply, revert }); apply(); },
    rebuildScene() {},
    rerenderTree() {},
    selectByUids() {},
    setStats(t) { api.stats = t; },
    setHover(h) { api.hover = h; },
  };
  return api;
}

/** Клик по канве в точке (пикер отдаёт заранее подготовленную точку). */
function clickAt(api, x, y) {
  api.el.fire('pointerdown', { button: 0, clientX: x, clientY: y });
  api.el.fire('pointerup', { button: 0, clientX: x, clientY: y });
}

/** Попадание в грань элемента: точка + нормаль грани (в ЛСК узла). */
function facePick(point, normal, uid = 'n1') {
  return { point, node: { uid, quat: { x: 0, y: 0, z: 0, w: 1 } }, face: { normal } };
}

/**
 * Панель-деталь: контур 400×300 в плоскости XY, толщина 16.
 * Узлы детали: углы контура (0,0)…(400,300), центр контура (200,150),
 * центр габарита (200,150,8).
 */
function panelNode(uid = 'p1') {
  const rect = [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } },
    { t: 'line', p1: { x: 400, y: 0 }, p2: { x: 400, y: 300 } },
    { t: 'line', p1: { x: 400, y: 300 }, p2: { x: 0, y: 300 } },
    { t: 'line', p1: { x: 0, y: 300 }, p2: { x: 0, y: 0 } },
  ];
  return {
    type: 'panel',
    name: 'Боковина',
    uid,
    pos: { x: 0, y: 0, z: 0 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    gsize: { x: 400, y: 300, z: 16 },
    panel: { thickness: 16, matColor: 0xb8a89a, contour: { ccw: true, elems: rect } },
  };
}

/** Панель в дереве модели (чтобы считать её мировую рамку). */
function addPanel(api) {
  const p = panelNode();
  api.root.children.push(p);
  return p;
}

/** Попадание в грань панели. */
function panelPick(point, panel, normal) {
  return { point, node: panel, face: { normal } };
}

/** Узлы-построения в дереве (чертежные узлы, созданные инструментом). */
function draftNodes(api) {
  return api.root.children.filter(n => n.draft);
}

/** Отрезки «призрака» (предпросмотра) в сцене: [[x,y,z], [x,y,z], …]. */
function ghostPositions(api) {
  const g = api.scene.children.find(o => o.name === 'draft3d-preview');
  if (!g) return [];
  const out = [];
  for (const c of g.children) {
    if (!c.isLine) continue;
    const m = c.material;
    if (!m || !m.color || m.color.getHex() !== 0x3aa0ff) continue;   // только «призрак», не опорный отрезок
    const p = c.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
  }
  return out;
}

/** Пунктирные прямые предпросмотра (наведение на грань, шаг смещения). */
function dashLines(api) {
  const g = api.scene.children.find(o => o.name === 'draft3d-preview');
  if (!g) return [];
  return g.children.filter(c => c.isLine && c.material && c.material.isLineDashedMaterial === true);
}

const mod = await import('../src/draft3d/index.js');

test('полоса «Построение 3D»: кнопки инструментов на месте', () => {
  const api = makeApi();
  mod.mountDraft3DToolbar(api);
  const bars = [...document.querySelectorAll('.toolbar')];
  const bar = bars.find(b => (b.querySelector('.thead') || {}).title === 'Построение 3D: тяни — переместить/стыковать, клик — свернуть, ПКМ — панели');
  assert.ok(bar, 'полоса «Построение 3D» создана');
  const titles = [...bar.querySelectorAll('.tbody > button')].map(b => b.title);
  assert.ok(titles.includes('Размер 3D — две точки'), 'кнопка «Размер 3D»');
  assert.ok(titles.includes('Вспомогательные построения (бесконечные линии)'),
    'вспомогательные построения — одной кнопкой-выпадающим списком');
  assert.ok(titles.includes('Отменить построение'), 'кнопка «Отмена»');
  // вспомогательные построения — внутри выпадающего списка
  const drop = [...bar.querySelectorAll('.tbody > button')]
    .find(b => b.title === 'Вспомогательные построения (бесконечные линии)');
  drop.dispatchEvent(new window.Event('click', { bubbles: true }));
  const menu = document.getElementById('tmenu');
  assert.ok(menu, 'выпадающий список построений открылся');
  const items = [...menu.querySelectorAll('.tmenu-item')].map(d => d.textContent);
  assert.ok(items.includes('Параллельная линия — отрезок и точка'), 'пункт «Параллельная»');
  assert.ok(items.includes('Перпендикуляр — отрезок и точка'), 'пункт «Перпендикуляр»');
  assert.ok(items.includes('Линия под углом — отрезок, точка и угол'), 'пункт «Под углом»');
  assert.ok(items.includes('Биссектриса — два отрезка'), 'пункт «Биссектриса»');
  menu.remove();
});

test('кнопка полосы включает инструмент, Esc — выключает', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  const bar = [...document.querySelectorAll('.toolbar')]
    .find(b => (b.querySelector('.thead') || {}).title && b.querySelector('.thead').title.startsWith('Построение 3D'));
  const btn = [...bar.querySelectorAll('.tbody > button')].find(b => b.title === 'Размер 3D — две точки');
  btn.dispatchEvent(new window.Event('click'));
  assert.equal(tool.mode(), 'size', 'инструмент «Размер 3D» включился');
  assert.ok(api.stats.includes('Размер 3D'), 'подсказка в статусе: ' + api.stats);

  window.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
  assert.equal(tool.mode(), null, 'Esc выключил инструмент');
});

test('размер 3D: две точки — узел size3d и запись в истории', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('size');
  api.picks.push({ point: { x: 0, y: 0, z: 0 }, node: null, face: null });
  api.picks.push({ point: { x: 300, y: 400, z: 0 }, node: null, face: null });
  clickAt(api, 10, 10);
  clickAt(api, 200, 200);

  assert.equal(api.root.children.length, 1, 'узел добавлен в дерево');
  const node = api.root.children[0];
  assert.equal(node.type, 'size3d');
  assert.equal(node.body.size, 500);
  assert.equal(node.body.val, 500);
  assert.ok(node.body.len !== 0, 'отвод задан');
  assert.equal(api.hist.length, 1, 'одна команда в истории');
  assert.ok(api.hist[0].name.includes('Размер 3D'), 'название команды: ' + api.hist[0].name);

  // откат — узел исчезает; повтор — возвращается
  api.hist[0].revert();
  assert.equal(api.root.children.length, 0, 'после отката узла нет');
  api.hist[0].apply();
  assert.equal(api.root.children.length, 1, 'после повтора узел вернулся');
  assert.equal(api.root.children[0], node, 'тот же узел');
});

test('точка не выбрана — режим сбрасывается с сообщением', () => {  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('size');
  clickAt(api, 10, 10);          // пикер ничего не вернул
  assert.equal(tool.mode(), null, 'режим отменён');
  assert.ok(api.stats.includes('не выбрана точка'), 'сообщение: ' + api.stats);
  assert.equal(api.root.children.length, 0, 'узлов не создано');
});

test('удаление созданного узла — команда истории', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('size');
  api.picks.push({ point: { x: 0, y: 0, z: 0 }, node: null, face: null });
  api.picks.push({ point: { x: 100, y: 0, z: 0 }, node: null, face: null });
  clickAt(api, 10, 10);
  clickAt(api, 100, 10);
  const node = api.root.children[0];
  const n = api.hist.length;
  assert.equal(tool.deleteNode(node), true);
  assert.equal(api.hist.length, n + 1, 'запись в историю добавлена');
  assert.equal(api.root.children.length, 0, 'узел удалён');
  api.hist[api.hist.length - 1].revert();
  assert.equal(api.root.children.length, 1, 'откат вернул узел');
});

/* ===================== наведение: подсветка граней и узлов ===================== */

test('наведение на грань — грань подсвечивается (api.setHover)', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 200, clientY: 200 });

  assert.ok(api.hover, 'подсветка передана приложению');
  assert.equal(api.hover.kind, 'face', 'подсвечена грань');
  assert.equal(api.hover.node, panel, 'подсветка грани панели');
  assert.ok(api.hover.normal, 'нормаль грани передана');
  assert.ok(Math.abs(api.hover.normal.z - 1) < 1e-6, 'нормаль грани: ' + JSON.stringify(api.hover.normal));
  assert.equal(tool.state().hoverKind, 'face', 'состояние инструмента: грань под курсором');
});

test('наведение на узел детали — узел подсвечивается (api.setHover)', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  // угловая точка контура (0,0,0)
  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });

  assert.ok(api.hover, 'подсветка передана приложению');
  assert.equal(api.hover.kind, 'point', 'подсвечен узел детали');
  assert.equal(api.hover.nodeKind, 'corner', 'угловая точка контура');
  assert.equal(api.hover.node, panel, 'узел панели');
  assert.equal(api.hover.point.x, 0);
  assert.equal(api.hover.point.y, 0);
  assert.equal(tool.state().hoverKind, 'point', 'состояние инструмента: узел под курсором');
});

test('наведение на центральную точку контура — узел подсвечивается', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 200, y: 150, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 300, clientY: 300 });

  assert.ok(api.hover, 'подсветка передана приложению');
  assert.equal(api.hover.kind, 'point', 'подсвечен узел детали');
  assert.equal(api.hover.nodeKind, 'contour-center', 'центральная точка контура');
});

test('курсор ушёл с детали — подсветка снимается', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 200, clientY: 200 });
  assert.ok(api.hover, 'грань подсвечена');

  api.picks.push(null);                       // пикер ничего не нашёл
  api.el.fire('pointermove', { clientX: 300, clientY: 300 });
  assert.equal(api.hover, null, 'подсветка снята');
});

/* ===================== РАЗМЕР: УЗЛЫ И РЁБРА ===================== */

test('размер: узел детали под курсором распознаётся (угол детали)', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('size');
  const panel = addPanel(api);

  // угол контура (0,0,0) — экранные координаты считает камера теста
  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 400, clientY: 300 });

  assert.ok(api.hover, 'подсветка передана приложению');
  assert.equal(api.hover.kind, 'point', 'подсвечен узел детали, а не грань');
  assert.equal(api.hover.nodeKind, 'corner', 'угловая точка контура');
});

test('размер от угла до угла — длина между узлами детали', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('size');
  const panel = addPanel(api);

  // первый угол (0,0,0)
  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 400, clientY: 300 });
  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 400, 300);

  // второй угол (400,300,0)
  api.picks.push(panelPick({ x: 400, y: 300, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 690, clientY: 83 });
  api.picks.push(panelPick({ x: 400, y: 300, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 690, 83);

  const node = draftNodes(api)[0];
  assert.ok(node, 'узел размера создан');
  assert.equal(node.type, 'size3d');
  assert.ok(Math.abs(node.body.size - 500) < 1e-6, 'размер = расстояние между углами (500 мм): ' + node.body.size);
  assert.ok(Math.abs(node.pos.x - 0) < 1e-6 && Math.abs(node.pos.y - 0) < 1e-6, 'опорная точка — первый угол');
});

/* ===================== построения ПО ГРАНИ ===================== */

test('наведение на грань — пунктирная бесконечная прямая, коллинеарная грани', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 200, clientY: 200 });

  const dashes = dashLines(api);
  assert.equal(dashes.length, 1, 'пунктирная прямая нарисована');
  const p = dashes[0].geometry.getAttribute('position');
  assert.ok(Math.abs(p.getZ(0)) < 1e-6 && Math.abs(p.getZ(1)) < 1e-6,
    'прямая лежит в плоскости грани (коллинеарна грани): ' + JSON.stringify([p.getZ(0), p.getZ(1)]));
  const midX = (p.getX(0) + p.getX(1)) / 2;
  const midY = (p.getY(0) + p.getY(1)) / 2;
  assert.ok(Math.abs(midX - 100) < 1e-6 && Math.abs(midY - 50) < 1e-6,
    'середина прямой проходит через точку грани: ' + JSON.stringify([midX, midY]));
  const len = Math.hypot(p.getX(1) - p.getX(0), p.getY(1) - p.getY(0), p.getZ(1) - p.getZ(0));
  assert.ok(len > 1000, 'прямая бесконечная (длина ' + len + ' мм)');
});

test('по грани: клик подтверждает грань — дальше шаг смещения', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 200, clientY: 200 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 200, 200);

  assert.equal(tool.state().sub, 'offset', 'инструмент ждёт смещение');
  assert.equal(draftNodes(api).length, 0, 'линия ещё не создана');
  assert.equal(tool.state().faces, 1, 'грань выбрана');
});

test('по грани: отступ курсором — перпендикулярен грани, «от грани» к камере', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);
  const n = { x: 0, y: Math.SQRT1_2, z: Math.SQRT1_2 };   // наклонная грань

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, n));
  api.el.fire('pointermove', { clientX: 200, clientY: 200 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, n));
  clickAt(api, 200, 200);
  assert.equal(tool.state().sub, 'offset');

  // курсор вверх по экрану — смещение «от грани» (к камере)
  api.el.fire('pointermove', { clientX: 400, clientY: 150 });
  const off = tool.state().offset;
  assert.ok(off > 100, 'смещение ведётся курсором: ' + off);

  // подтверждение кликом — узел создан, смещение перпендикулярно грани
  clickAt(api, 400, 150);
  const nodes = draftNodes(api);
  assert.equal(nodes.length, 1, 'узел создан');
  const node = nodes[0];
  assert.equal(node.type, 'line3d');
  assert.equal(node.name, 'Параллельная');
  // опорная точка смещена от грани по нормали
  const exp = {
    x: 100 + n.x * off,
    y: 50 + n.y * off,
    z: 0 + n.z * off,
  };
  assert.ok(Math.abs(node.pos.x - exp.x) < 1e-3 && Math.abs(node.pos.y - exp.y) < 1e-3
    && Math.abs(node.pos.z - exp.z) < 1e-3,
  'узел смещён от грани по нормали: ' + JSON.stringify(node.pos) + ' ≠ ' + JSON.stringify(exp));
});

test('по грани: смещение числом — линия на заданном расстоянии от грани', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);

  tool.setParams({ offset: 50, offsetMode: 'number' });
  assert.equal(tool.getParams().offset, 50, 'смещение принято числом');

  // предпросмотр — на 50 мм от грани
  const g = ghostPositions(api);
  assert.equal(g.length, 2, 'пунктирный предпросмотр нарисован');
  assert.ok(Math.abs(g[0][2] - 50) < 1e-6 && Math.abs(g[1][2] - 50) < 1e-6,
    'прямая смещена на 50 мм от грани: ' + JSON.stringify(g));

  clickAt(api, 100, 100);
  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.ok(Math.abs(node.pos.z - 50) < 1e-6, 'узел на расстоянии 50 мм от грани: ' + node.pos.z);
});

test('по грани: перпендикуляр строится по нормали грани', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('perp');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  clickAt(api, 100, 100);          // подтверждение (шаг смещения)

  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.equal(node.name, 'Перпендикуляр');
  const d = node.body.line.p2;
  const d1 = node.body.line.p1;
  assert.ok(Math.abs(d.z - INFINITE_LENGTH / 2) < 1e-6 && Math.abs(d.x) < 1e-6 && Math.abs(d.y) < 1e-6,
    'перпендикуляр идёт вдоль нормали грани: ' + JSON.stringify(d));
  assert.ok(Math.abs(d1.z + INFINITE_LENGTH / 2) < 1e-6,
    'обратный конец — симметрично: ' + JSON.stringify(d1));
});

test('по грани: биссектриса — две грани выбираются по очереди', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('bisector');
  const panel = addPanel(api);

  // первая грань — кликом
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  assert.equal(draftNodes(api).length, 0, 'после первой грани ничего не построено');
  assert.equal(tool.state().faces, 1, 'выбрана одна грань');
  assert.equal(tool.state().sub, 'pick', 'ждём вторую грань');

  // вторая грань — под курсором, предпросмотр биссектрисы
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 1, z: 0 }));
  api.el.fire('pointermove', { clientX: 120, clientY: 100 });
  assert.equal(dashLines(api).length, 1, 'призрак биссектрисы нарисован');

  // клик по второй грани — шаг смещения
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 1, z: 0 }));
  clickAt(api, 120, 100);
  assert.equal(tool.state().sub, 'offset', 'шаг смещения');

  clickAt(api, 120, 100);          // подтверждение
  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.equal(node.name, 'Биссектриса');
  const d = node.body.line.p2;
  // направление (0,1,1)/√2 — равные углы к обеим граням
  assert.ok(Math.abs(Math.abs(d.y) - Math.abs(d.z)) < 1e-6, 'равные углы к граням: ' + JSON.stringify(d));
  assert.ok(Math.abs(d.x) < 1e-6, 'вдоль ребра нет смещения');
});

test('клик в пустое место — построение не начинается', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('perp');
  clickAt(api, 10, 10);            // пикер ничего не вернул
  assert.equal(tool.state().sub, 'pick', 'инструмент ждёт выбора грани/узла');
  assert.equal(draftNodes(api).length, 0, 'ничего не построено');
  assert.equal(tool.mode(), 'perp', 'инструмент остался активен');
});

/* ===================== построения ПО ТОЧКАМ (узлам детали) ===================== */

test('узел детали: первая точка → вторая точка → смещение → подтверждение', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  // первый клик — угловая точка контура (0,0,0)
  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  assert.equal(tool.state().sub, 'pick2', 'ждём вторую точку');
  assert.equal(tool.state().count, 1, 'выбрана одна точка');

  // наведение на вторую точку (400,0,0) — видна линия между точками
  api.picks.push(panelPick({ x: 400, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 300, clientY: 100 });
  const g = ghostPositions(api);
  assert.equal(g.length, 2, 'предпросмотр линии между точками нарисован');
  assert.ok(Math.abs(g[0][0] + INFINITE_LENGTH / 2) < 1e-6 && Math.abs(g[0][1]) < 1e-6,
    'пунктир симметричен относительно первой точки: ' + JSON.stringify(g));
  assert.ok(Math.abs(g[1][0] - INFINITE_LENGTH / 2) < 1e-6,
    'линия бесконечная в направлении второй точки: ' + JSON.stringify(g));

  // второй клик — вторая точка
  api.picks.push(panelPick({ x: 400, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 300, 100);
  assert.equal(tool.state().sub, 'offset', 'шаг смещения');
  assert.equal(tool.state().count, 2, 'выбраны две точки');

  // подтверждение
  clickAt(api, 300, 100);
  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.equal(node.type, 'line3d');
  assert.equal(node.pos.x, 0);
  assert.equal(node.pos.y, 0);
  assert.ok(Math.abs(node.body.line.p2.x - INFINITE_LENGTH / 2) < 1e-6, 'линия вдоль P1→P2: ' + JSON.stringify(node.body.line.p2));
  assert.ok(Math.abs(node.body.line.p1.x + INFINITE_LENGTH / 2) < 1e-6, 'обратный конец симметричен: ' + JSON.stringify(node.body.line.p1));
});

test('узел детали: смещение числом — линия сдвинута от базовой', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  api.picks.push(panelPick({ x: 400, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 300, 100);
  assert.equal(tool.state().sub, 'offset');

  tool.setParams({ offset: 25, offsetMode: 'number' });
  clickAt(api, 300, 100);
  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  // смещение перпендикулярно базовой линии (в сторону камеры — по +Z)
  assert.ok(Math.abs(node.pos.z - 25) < 1e-6, 'смещение перпендикулярно линии: ' + JSON.stringify(node.pos));
  assert.ok(Math.abs(node.pos.x) < 1e-6, 'вдоль базовой линии смещения нет');
});

test('узлы детали: смещение ведётся курсором, перпендикулярно базовой линии', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  // центр контура (200,150,0) и центр габарита (200,150,8) — базовая линия по Z
  api.picks.push(panelPick({ x: 200, y: 150, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 300, 300);
  api.picks.push(panelPick({ x: 200, y: 150, z: 8 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 300, 300);
  assert.equal(tool.state().sub, 'offset', 'шаг смещения');

  api.el.fire('pointermove', { clientX: 400, clientY: 150 });
  const off = tool.state().offset;
  assert.ok(Math.abs(off) > 10, 'смещение ведётся курсором: ' + off);

  clickAt(api, 400, 150);
  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.ok(Math.abs(node.pos.z - 0) < 1e-6, 'смещения вдоль базовой линии нет');
  assert.ok(Math.abs(node.pos.x - 200) > 10, 'смещение вбок от базовой линии: ' + JSON.stringify(node.pos));
});

test('грань видна анфас — курсор отступ не двигает, подсказка предлагает число', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  assert.equal(tool.state().sub, 'offset');
  assert.equal(tool.state().offsetDriven, false, 'ось смещения параллельна взгляду — курсор не поможет');

  api.el.fire('pointermove', { clientX: 200, clientY: 150 });
  assert.equal(tool.state().offset, 0, 'курсор отступ не двигает');

  const panels = [...document.querySelectorAll('#draft3d-params')];
  const hint = panels[panels.length - 1].querySelector('#draft3d-hint');
  assert.ok(hint.textContent.includes('анфас'), 'подсказка предлагает число: ' + hint.textContent);
});

test('линия под углом по двум точкам: два узла с разными UID', () => {  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.setParams({ angle: 30 });
  tool.start('angle');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 0, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  api.picks.push(panelPick({ x: 400, y: 0, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 300, 100);
  clickAt(api, 300, 100);          // подтверждение

  const nodes = draftNodes(api);
  assert.equal(nodes.length, 2, 'две линии ±30°');
  const uids = nodes.map(n => String(n.uid));
  assert.equal(new Set(uids).size, 2, 'UID разные: ' + uids.join(','));
  assert.equal(api.hist.length, 1, 'одна команда в истории на оба узла');
  for (const n of nodes) {
    assert.equal(n.type, 'line3d');
    assert.equal(n.name, 'Линия под углом');
  }
});

/* ===================== результат: условно бесконечная линия ===================== */

test('результат — условно бесконечная линия: концов нет, длину править нельзя', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  clickAt(api, 100, 100);

  const node = draftNodes(api)[0];
  assert.ok(node, 'узел создан');
  assert.equal(node.type, 'line3d');
  assert.ok(node.line3d && node.line3d.infinite === true, 'признак бесконечной линии');
  // опорная точка — СЕРЕДИНА линии (равноудаляться от точки клика)
  const H = INFINITE_LENGTH / 2;
  const near = (a, b) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
  assert.ok(near(node.body.line.p1, { x: -H, y: 0, z: 0 }), 'начало — на половину длины «позади» опорной точки');
  assert.ok(near(node.body.line.p2, { x: H, y: 0, z: 0 }), 'конец — на половину длины «вперёд»');
  const len = Math.hypot(node.body.line.p2.x - node.body.line.p1.x, node.body.line.p2.y - node.body.line.p1.y, node.body.line.p2.z - node.body.line.p1.z);
  assert.ok(Math.abs(len - INFINITE_LENGTH) < 1e-6, 'длина «бесконечной» линии = INFINITE_LENGTH мм: ' + len);

  // длину править нельзя: параметр длины не влияет на созданную линию
  tool.setParams({ length: 500 });
  assert.equal(tool.getParams().length, 500, 'параметр длины принят инструментом');
  const node2 = draftNodes(api)[0];
  const len2 = Math.hypot(node2.body.line.p2.x - node2.body.line.p1.x, node2.body.line.p2.y - node2.body.line.p1.y, node2.body.line.p2.z - node2.body.line.p1.z);
  assert.ok(Math.abs(len2 - INFINITE_LENGTH) < 1e-6, 'длина линии не изменилась: ' + len2);

  // в панели параметров поля длины нет — длину не отредактировать
  const panels = [...document.querySelectorAll('#draft3d-params')];
  const panelUi = panels[panels.length - 1];
  assert.ok(panelUi, 'панель параметров создана');
  assert.ok(!panelUi.querySelector('#draft3d-length'), 'поля «Длина построения» нет');
});

test('Esc на шаге смещения — возврат к выбору грани/точки', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  tool.start('parallel');
  const panel = addPanel(api);

  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  assert.equal(tool.state().sub, 'offset');

  window.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
  assert.equal(tool.state().sub, 'pick', 'вернулись к выбору');
  assert.equal(tool.mode(), 'parallel', 'инструмент остался активен');
  assert.equal(draftNodes(api).length, 0, 'ничего не построено');
});

/* ===================== панель параметров ===================== */

test('панель параметров: смещение числом отключает ведение курсором', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  // панели накапливаются в DOM по одной на инструмент — берём последнюю
  const panels = [...document.querySelectorAll('#draft3d-params')];
  const panel = panels[panels.length - 1];
  assert.ok(panel, 'панель параметров создана');
  assert.ok(panel.querySelector('#draft3d-len'), 'поле «Отвод» на месте');
  assert.ok(panel.querySelector('#draft3d-angle'), 'поле «Угол» на месте');
  const off = panel.querySelector('#draft3d-offset');
  assert.ok(off, 'поле «Смещение от грани» на месте');

  tool.start('parallel');
  off.value = '50';
  off.dispatchEvent(new window.Event('input'));
  assert.equal(tool.getParams().offset, 50, 'смещение передано инструменту');
  assert.equal(tool.state().offsetMode, 'number', 'смещение задано числом');

  // и построение по грани уходит на это расстояние
  const p2 = addPanel(api);
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, p2, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  const g = ghostPositions(api);
  assert.equal(g.length, 2);
  assert.ok(Math.abs(g[0][2] - 50) < 1e-6, 'призрак смещён на 50 мм: ' + JSON.stringify(g));
});

test('панель параметров: угол задаёт наклон линии под углом', () => {
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);
  const panels = [...document.querySelectorAll('#draft3d-params')];
  const panel = panels[panels.length - 1];
  const ang = panel.querySelector('#draft3d-angle');
  assert.ok(ang, 'поле «Угол» на месте');
  ang.value = '45';
  ang.dispatchEvent(new window.Event('input'));
  assert.equal(tool.getParams().angle, 45, 'угол передан инструменту');
});

/* ===================== сцена ===================== */

test('созданные узлы строятся сценой (формат как читает src/build.js)', async () => {
  const { buildScene } = await import('../src/build.js');
  const api = makeApi();
  const tool = mod.mountDraft3DToolbar(api);

  // размер: база отрезка (0,0,0) → (300,400,0)
  tool.start('size');
  api.picks.push({ point: { x: 0, y: 0, z: 0 }, node: null, face: null });
  api.picks.push({ point: { x: 300, y: 400, z: 0 }, node: null, face: null });
  clickAt(api, 10, 10);
  clickAt(api, 200, 200);

  // параллельная по грани панели: грань (100,50,0), нормаль +Z
  const panel = addPanel(api);
  tool.start('parallel');
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  api.el.fire('pointermove', { clientX: 100, clientY: 100 });
  api.picks.push(panelPick({ x: 100, y: 50, z: 0 }, panel, { x: 0, y: 0, z: 1 }));
  clickAt(api, 100, 100);
  clickAt(api, 100, 100);

  const scene = new THREE.Scene();
  const group = buildScene({ root: api.root }, scene);
  const byType = {};
  group.traverse(o => {
    // группа узла (позиция/кватернион) — не спрайт и не линии
    if (o.userData && o.userData.node && o.isGroup) byType[o.userData.node.type] = o;
  });

  // ── размер ──
  const sz = byType.size3d;
  assert.ok(sz, 'узел размера попал в сцену');
  assert.ok(Math.abs(sz.position.x - 0) < 1e-6 && Math.abs(sz.position.y - 0) < 1e-6, 'позиция узла = первая точка');
  const szLine = sz.children.find(c => c.isLine);
  assert.ok(szLine, 'размер нарисован линиями');
  assert.equal(szLine.userData.draft, true, 'объект размера — чертежный (переключатель «Чертёж»)');
  const sp = sz.children.find(c => c.isSprite);
  assert.ok(sp, 'подпись размера создана');
  // база размера в ЛСК: (0,0,0) → (500,0,0)
  const sp2 = szLine.geometry.getAttribute('position');
  assert.ok(Math.abs(sp2.getX(0)) < 1e-6 && Math.abs(sp2.getY(0)) < 1e-6, 'начало базы в локальном нуле');
  assert.ok(Math.abs(sp2.getX(1) - 500) < 1e-6, 'длина базы = размер: ' + sp2.getX(1));

  // ── бесконечная вспомогательная линия ──
  const ln = byType.line3d;
  assert.ok(ln, 'узел линии попал в сцену');
  assert.ok(Math.abs(ln.position.x - 100) < 1e-6 && Math.abs(ln.position.y - 50) < 1e-6,
    'узел линии в опорной точке грани');
  const lp = ln.children.find(c => c.isLine).geometry.getAttribute('position');
  assert.ok(Math.abs(lp.getX(0) + INFINITE_LENGTH / 2) < 1e-6 && Math.abs(lp.getY(0)) < 1e-6,
    'начало линии — на половину длины «позади» опорной точки: ' + lp.getX(0));
  assert.ok(Math.abs(lp.getX(1) - INFINITE_LENGTH / 2) < 1e-6,
    'бесконечная линия симметрична относительно опорной точки: ' + lp.getX(1));
});
