// tools/b3d.stats.from-tree.test.mjs — счётчики модели по дереву (statsFromTree).
//
// Модель, изменённая скриптом после загрузки (.b3d → парс-счётчики, потом
// «Построить» — 19 панелей + 73 крепежа с отверстиями), показывала в get_stats
// парс-числа. statsFromTree пересчитывает счётчики с дерева той же конвенцией,
// что адаптер §b3d: узлы (включая корень), панели, крепёж, отверстия/пазы/торцы
// панелей, тела по panel.body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statsFromTree } from '../src/b3d/readb3d.js';

test('statsFromTree: пустая модель → корень, остальное нули', () => {
  const s = statsFromTree({ type: 'model', children: [] });
  assert.deepEqual(s, { errors: [], panels: 0, cuts: 0, nodes: 0, fasteners: 0, holes: 0, butts: 0, bodies: 0 });
});

test('statsFromTree: панели с отверстиями + крепёж + тела — как в адаптере (§b3d)', () => {
  const root = {
    type: 'model',
    children: [
      { type: 'limits', name: 'Габаритная рамка' },
      {
        type: 'panel',
        name: 'Фасад',
        panel: {
          thickness: 19,
          holes: [
            { x: 8, y: 62, d: 5, depth: 13, name: '5x13' },
            { x: 8, y: 94, d: 8, depth: 13, name: '8x13' },
          ],
          cuts: [{ type: 'гпаз' }, { type: 'паз' }],
          butts: [{ a: 0 }],
          body: { kind: 'профиль' },
        },
        children: [],
      },
      {
        type: 'panel',
        name: 'Полка',
        panel: { thickness: 16, holes: [], cuts: [], butts: [] },
        children: [],
      },
      { type: 'fastener', name: ' 3x1' },
      { type: 'fastener', name: ' 35x13' },
      { type: 'fastener', name: ' 8x13' },
    ],
  };
  const s = statsFromTree(root);
  assert.equal(s.nodes, 6, 'дочерние узлы (корень не считается, как в адаптере §b3d)');
  assert.equal(s.panels, 2);
  assert.equal(s.holes, 2);
  assert.equal(s.cuts, 2);
  assert.equal(s.butts, 1);
  assert.equal(s.bodies, 1);
  assert.equal(s.fasteners, 3);
});
