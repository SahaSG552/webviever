// tools/furn.replace.test.mjs — F4: замена фурнитуры с пересверливанием.
//
// Проверяем то, чего не хватало: старые отверстия по `fast` снимаются,
// новые строятся по паспорту, остальные отверстия панели не трогаются,
// снимок откатывает всё байт-в-байт (одна запись истории).

import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFurnitureReplacement, restoreFurniture, panelsWithFast } from '../src/furn/replace.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function rect(w, h) {
  return { ccw: true, elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ] };
}

function fixture() {
  const panel = {
    uid: 11, type: 'panel', name: 'Полка', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
    panel: {
      thickness: 16, mat: 'ЛДСП', matArt: '', contour: rect(300, 200),
      holes: [
        { x: 50, y: 50, z: 16, r: 2, depth: 8, axis: 2, sign: 1, mode: 2, fast: 21 },
        { x: 120, y: 80, z: 16, r: 3, depth: 6, axis: 2, sign: 1, mode: 2, fast: 99 },
      ],
      cuts: [], butts: [], plastics: [],
    },
  };
  const fastener = {
    uid: 21, type: 'fastener', name: 'Старый шкант', artPos: '1',
    pos: { x: 50, y: 50, z: 0 }, quat: IDENT,
    fast: { mat: 'Старый шкант', art: 'OLD', drill: [{ x: 0, y: 0, z: 0, r: 2, depth: 8, axis: 2, sign: 1, mode: 2 }] },
    children: [],
  };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: IDENT.pos, quat: IDENT, children: [panel, fastener] };
  return { root, panel, fastener };
}

const info = {
  name: 'Новый шкант', key: 'k-new', article: 'NEW', role: 'dowel',
  drilling: { panel1: [{ d: 6, depth: 10 }], panel2: [] },
};

test('замена: старое отверстие снято, новое построено, чужие не тронуты', () => {
  const { root, panel, fastener } = fixture();
  const beforeFast = JSON.parse(JSON.stringify(fastener.fast));
  const snap = applyFurnitureReplacement(root, fastener, { fastenerName: 'Новый шкант', fastenerId: 'new', info, params: {} });
  assert.equal(fastener.name, 'Новый шкант');
  assert.equal(fastener.fast.art, 'new');
  assert.equal(fastener.fast.drill[0].r, 3, 'форма из нового паспорта');
  assert.equal(panel.panel.holes.some(h => String(h.fast) === '99'), true, 'чужое отверстие сохранено');
  const made = panel.panel.holes.filter(h => String(h.fast) === '21');
  assert.ok(made.length >= 1, 'новое отверстие привязано к тому же fast UID');
  assert.equal(made[0].r, 3);
  restoreFurniture(snap);
  assert.equal(fastener.name, 'Старый шкант');
  assert.deepEqual(fastener.fast, beforeFast);
  assert.deepEqual(panel.panel.holes.map(h => h.fast), [21, 99], 'откат вернул прежние отверстия');
});

test('поиск панелей по fast: не зависит от вложенности', () => {
  const { root, panel, fastener } = fixture();
  const block = { uid: 5, type: 'block', children: [panel] };
  root.children.push(block);
  root.children = root.children.filter(c => c !== panel);
  assert.deepEqual(panelsWithFast(root, fastener.uid), [panel]);
});

test('без drilling — прежняя присадка не теряется', () => {
  const { root, fastener } = fixture();
  applyFurnitureReplacement(root, fastener, { fastenerName: 'Без паспорта', fastenerId: 'x', info: { name: 'Без паспорта' }, params: {} });
  assert.equal(fastener.fast.drill[0].r, 2, 'форма осталась прежней');
});
