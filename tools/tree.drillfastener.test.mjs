// tools/tree.drillfastener.test.mjs — параметрическая фурнитура-сверления
// остаётся отдельной сущностью структуры: она владеет присадкой (panel.holes
// с её `fast`), видна каркасом и должна выбираться/двигаться.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTree, isDrillFastener } from '../src/tree.js';

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    return parseHTML('<!doctype html><html><head></head><body></body></html>');
  } catch { return null; }
}

const drillFastener = { type: 'fastener', uid: 'f1', name: 'Крепеж 900013', fast: { drill: [{ r: 5, depth: 13, axis: 2, sign: 1 }] } };
const hardwareFastener = { type: 'fastener', uid: 'f2', name: 'Петля', fast: { drill: [] } };

const model = {
  type: 'model', uid: '1', name: 'Model',
  children: [
    { type: 'panel', uid: 'p1', name: 'Фасад', panel: { thickness: 16, holes: [{ x: 0, y: 0 }] }, children: [] },
    drillFastener,
    hardwareFastener,
    { type: 'foo', uid: 'u1', name: 'Прочее', children: [] },
  ],
};

test('структура: параметрическая фурнитура-сверление показывается наравне с панелями', async () => {
  const dom = await makeDom();
  if (!dom) return;
  global.document = dom.document;
  global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const isDrill = isDrillFastener(drillFastener);
  assert.equal(isDrill, true);
  assert.equal(isDrillFastener(hardwareFastener), false, 'фурнитура без drill — обычный узел');
  assert.equal(isDrillFastener({ type: 'fastener', fast: { drill: [] } }), false);
  assert.equal(isDrillFastener({ type: 'panel' }), false);

  const cont = dom.document.createElement('div');
  renderTree(model, cont, {
    findNode: (uid) => [model, ...model.children].find((n) => String(n.uid) === String(uid)),
    onSelectMulti: () => {},
  }, new Set());
  const labels = [...cont.querySelectorAll('li.tnode .tlabel')].map((x) => x.textContent);
  assert.ok(labels.some((t) => t.includes('Фасад')), 'панель показана');
  assert.ok(labels.some((t) => t.includes('Петля')), 'настоящая фурнитура показана');
  assert.ok(labels.some((t) => t.includes('Крепеж 900013')), 'фурнитура-сверление — отдельная сущность-владелец отверстий');
});
