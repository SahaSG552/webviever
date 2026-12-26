// tools/selpanel.test.mjs — панель «Выделение»: списки фильтра следуют за
// текущей моделью (без пересоздания панели) и сохраняют отметки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

import { createSelPanel } from '../src/selpanel.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const rectElems = (w, h) => [line(0, 0, w, 0), line(w, 0, w, h), line(w, h, 0, h), line(0, h, 0, 0)];
const mkPanel = (uid, mat, thickness = 16) => ({
  type: 'panel', uid, name: 'Д' + uid, pos: { x: 0, y: 0, z: 0 }, quat: [0, 0, 0, 1],
  panel: { mat, thickness, tex: 0, contour: { ccw: '1', elems: rectElems(600, 400) }, holes: [], cuts: [], butts: [] },
  children: [],
});

function setup() {
  const { window } = parseHTML('<!doctype html><html><body></body></html>');
  globalThis.document = window.document;
  const p1 = mkPanel(1, 'Дуб 16');
  const p2 = mkPanel(2, 'Дуб 16');
  const root = { type: 'model', uid: 100, children: [p1, p2] };
  let picked = null;
  const panel = createSelPanel({
    getRoot: () => root,
    getPosByUid: () => new Map(),
    applySelect: (uids) => { picked = uids; },
  });
  return { p1, p2, root, panel, picked: () => picked, win: window };
}

function groupOf(panel, legendText) {
  return [...panel.el.querySelectorAll('fieldset.selpanel-gr')]
    .find((fs) => fs.querySelector('legend')?.textContent === legendText);
}
function checkbox(group, value) {
  return [...group.querySelectorAll('input[type=checkbox]')]
    .find((cb) => cb.dataset.value === String(value));
}

test('панель «Выделение»: смена материала панели обновляет список и выделение работает', () => {
  const { p1, p2, panel, picked, win } = setup();
  const matGrp = groupOf(panel, 'Материал панели');
  assert.ok(checkbox(matGrp, 'Дуб 16'), 'старый материал в списке');

  // отметили толщину (значение не меняется) — она должна сохраниться после обновления
  const thGrp = groupOf(panel, 'Толщина, мм');
  checkbox(thGrp, 16).checked = true;

  // правка модели: у p1 новый материал
  p1.panel.mat = 'Бук 18';
  panel.refresh();

  const matGrp2 = groupOf(panel, 'Материал панели');
  assert.ok(checkbox(matGrp2, 'Дуб 16'), 'старый материал ещё у второй панели');
  assert.ok(checkbox(matGrp2, 'Бук 18'), 'новый материал появился в фильтре');
  assert.ok(checkbox(groupOf(panel, 'Толщина, мм'), 16).checked, 'отметка толщины сохранилась');

  // у второй панели тоже меняем — старый материал исчезает, его отметка снимается
  const oldCb = checkbox(matGrp2, 'Дуб 16');
  oldCb.checked = true;
  p2.panel.mat = 'Бук 18';
  panel.refresh();
  const matGrp3 = groupOf(panel, 'Материал панели');
  assert.equal(checkbox(matGrp3, 'Дуб 16'), undefined, 'исчезнувший материал убран из списка');
  assert.equal(checkbox(matGrp3, 'Бук 18').checked, false, 'исчезнувшая отметка не тянется в новый список');

  // выбираем новый материал и применяем фильтр
  checkbox(matGrp3, 'Бук 18').checked = true;
  panel.el.querySelector('.selpanel-btn').dispatchEvent(new win.Event('click'));
  assert.deepEqual(picked(), ['1', '2'], 'фильтр выделяет панели с новым материалом');
});

test('панель «Выделение»: повторный refresh без изменений не пересоздаёт поля', () => {
  const { panel, win } = setup();
  const before = groupOf(panel, 'Материал панели');
  panel.refresh();
  assert.equal(groupOf(panel, 'Материал панели'), before, 'DOM не тронут при том же наборе значений');
  // клик «Выделить» после правки без refresh подтягивает свежий список
  panel.el.querySelector('.selpanel-btn').dispatchEvent(new win.Event('click'));
  assert.ok(checkbox(groupOf(panel, 'Материал панели'), 'Дуб 16'));
});
