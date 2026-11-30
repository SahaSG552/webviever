// tools/edge-menu.test.mjs — K1/K2: контекстное меню кромки (ПКМ по торцу) в мини-DOM.
// linkedom — минимальный DOM; операции проверяются по panel.butts узлов-деталей.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { openEdgeMenu } from '../src/edge-menu.js';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.innerWidth = 1280;
globalThis.innerHeight = 800;
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);
globalThis.dispatchEvent = window.dispatchEvent.bind(window);

// элементы контура панели (как в edge-geometry.test.mjs)
const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const contour = {
  ccw: true,
  elems: [line(0, 0, 100, 0), line(100, 0, 100, 50), line(100, 50, 0, 50), line(0, 50, 0, 0)],
};

function makeNode(uid, name, butts) {
  return { uid, name, panel: { contour, thickness: 16, butts: JSON.parse(JSON.stringify(butts)) } };
}

const EDGE = { elem: 0, cutIndex: -1, key: '0/-1', missing: false, mat: 'Кромка ПВХ 1×19' };
const MISSING = { elem: 1, cutIndex: -1, key: '1/-1', missing: true };

function setup(nodes, edge) {
  const ops = [];
  const api = {
    pickEdgeMaterial: async () => ({ Name: 'Кромка ABS 2×23', Article: 'ABS23', Thickness: '2', Width: '23' }),
    histOp: (name, doFn, undoFn) => { ops.push({ name, doFn, undoFn }); doFn(); },
    refreshNodeEdges: () => {},
    setStats: () => {},
  };
  const m = openEdgeMenu({ x: 10, y: 10, edge, nodes, api });
  return { m, ops };
}

function itemByText(m, text) {
  for (const d of m.querySelectorAll('.tmenu-item')) {
    if (d.textContent.includes(text)) return d;
  }
  return null;
}

test('K1: меню по кромлённому торцу — заголовок с материалом, замена и параметры', () => {
  const n1 = makeNode(1, 'Полка', [{ elem: 0, cutIndex: -1, mat: 'Кромка ПВХ 1×19', matArt: 'PVC19', thick: 1, width: 19, allow: 0, clip: 0 }]);
  const { m, ops } = setup([n1], EDGE);
  assert.ok(m.querySelector('.tmenu-head').textContent.includes('Кромка ПВХ 1×19'));
  // область «только эта» + правка параметров
  const thick = m.querySelector('.tmenu-input');
  thick.value = '2';
  itemByText(m, 'Заменить материал').click();
  // pickEdgeMaterial асинхронный — ждём микротаск
  return Promise.resolve().then(() => {
    assert.equal(ops.length, 1, 'одна запись истории');
    assert.equal(n1.panel.butts[0].mat, 'Кромка ABS 2×23');
    assert.equal(n1.panel.butts[0].matArt, 'ABS23');
    assert.equal(n1.panel.butts.length, 1, 'кромка одна — назначение по ключу, не дубль');
    assert.ok(!document.getElementById('vmenu'), 'меню закрыто');
  });
});

test('K1: «Без кромки» — назначение на торец и на все торцы детали', () => {
  const n1 = makeNode(1, 'Боковина', []);
  const { m, ops } = setup([n1], MISSING);
  assert.ok(m.querySelector('.tmenu-head').textContent.includes('Без кромки'));
  itemByText(m, 'Назначить материал').click();
  return Promise.resolve().then(() => {
    assert.equal(n1.panel.butts.length, 1);
    assert.equal(n1.panel.butts[0].elem, 1);
    assert.equal(n1.panel.butts[0].cutIndex, -1, 'наружный периметр');
    // отмена истории возвращает пустой butts
    ops[0].undoFn();
    assert.equal(n1.panel.butts.length, 0);
  });
});

test('K1: «На все торцы детали» — все элементы контура с гранью', () => {
  const n1 = makeNode(1, 'Боковина', []);
  const { m } = setup([n1], MISSING);
  itemByText(m, 'На все торцы детали').click();
  return Promise.resolve().then(() => {
    assert.equal(n1.panel.butts.length, 4, 'все 4 элемента контура');
    assert.ok(n1.panel.butts.every(b => b.cutIndex === -1));
  });
});

test('K1: подрез/припуск применяются к кромке', () => {
  const n1 = makeNode(1, 'Полка', [{ elem: 0, cutIndex: -1, mat: 'E', thick: 1, width: 19, allow: 0, clip: 0 }]);
  const { m, ops } = setup([n1], EDGE);
  const chkClip = m.querySelectorAll('.tmenu-row input[type="checkbox"]')[1];
  chkClip.checked = true;
  m.querySelector('.tmenu-apply').click();
  assert.equal(n1.panel.butts[0].clip, 1);
  assert.equal(ops.length, 1);
  ops[0].undoFn();
  assert.equal(n1.panel.butts[0].clip, 0, 'undo возвращает подрез');
});

test('K2: мультивыбор — меню у кромлённого торца заменяет у всех выделенных по области «все»', () => {
  const b = { elem: 0, cutIndex: -1, mat: 'Старая', matArt: 'OLD', thick: 1, width: 19, allow: 0, clip: 0 };
  const n1 = makeNode(1, 'Полка А', [b]);
  const n2 = makeNode(2, 'Полка Б', [{ elem: 2, cutIndex: -1, mat: 'Старая', matArt: 'OLD', thick: 1, width: 19 }]);
  const { m, ops } = setup([n1, n2], EDGE);
  // переключить область на «все кромки выделенных»
  const scopeBtns = m.querySelectorAll('.tmenu-scope-btn');
  scopeBtns[1].click();
  itemByText(m, 'Заменить материал').click();
  return Promise.resolve().then(() => {
    assert.equal(n1.panel.butts[0].mat, 'Кромка ABS 2×23');
    assert.equal(n2.panel.butts[0].mat, 'Кромка ABS 2×23', 'вторая выделенная деталь тоже заменена');
    assert.equal(ops.length, 1, 'одна запись истории на все детали');
  });
});

test('K2: мультивыбор — «Без кромки» + Назначить не трогает выделение (узлы приходят снаружи)', () => {
  const n1 = makeNode(1, 'А', []);
  const n2 = makeNode(2, 'Б', []);
  const { m } = setup([n1, n2], MISSING);
  itemByText(m, 'На все торцы детали').click();
  return Promise.resolve().then(() => {
    assert.equal(n1.panel.butts.length, 4);
    assert.equal(n2.panel.butts.length, 4, 'обе детали обллицованы по контуру');
  });
});
