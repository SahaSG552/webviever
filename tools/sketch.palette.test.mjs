import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sketchPaletteGroups } from '../src/sketch/ui/palette.js';
import { drawingOf } from '../src/ui/icons.js';
import { DRAWINGS } from '../src/ui/rcad-icons.js';

/** Все id палитры — без дублей. */
function allItems(groups) {
  const out = [];
  for (const g of groups) for (const it of g.items) out.push({ group: g.id, ...it });
  return out;
}

test('палитра: состав инструментов', () => {
  const items = allItems(sketchPaletteGroups());
  const ids = items.map(i => i.id);
  for (const want of [
    'select', 'line', 'polyline', 'rect', 'circle', 'arc', 'ellipse', 'spline',
    'trim', 'extend', 'offset', 'fillet', 'cutout', 'union', 'subtract', 'intersect',
    'xline', 'auxParallel', 'auxNormal', 'bisector', 'rubber',
    'coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular',
    'equalLength', 'equalRadius', 'fixPoint',
    'dim', 'dims', 'details', 'ops', 'edges', 'contour', 'expressions'
  ]) {
    assert.ok(ids.includes(want), 'инструмент ' + want);
  }
  assert.equal(new Set(ids).size, ids.length, 'id не повторяются');
});

test('палитра: вспомогательные построения — отдельная группа', () => {
  const groups = sketchPaletteGroups();
  const g = groups.find(x => x.id === 'construct');
  assert.ok(g, 'группа «Построения» есть');
  assert.deepEqual(g.items.map(i => i.id), ['xline', 'auxParallel', 'auxNormal', 'bisector', 'rubber']);
});

test('палитра: ограничения не пересекаются с построениями (разные id)', () => {
  const items = allItems(sketchPaletteGroups());
  const cons = items.filter(i => i.group === 'constraints').map(i => i.id);
  const con = items.filter(i => i.group === 'construct').map(i => i.id);
  for (const c of cons) assert.ok(!con.includes(c), 'id ' + c + ' не должен повторяться');
  assert.ok(!cons.includes('auxParallel'));
  assert.ok(!cons.includes('auxNormal'));
});

test('палитра: у каждого инструмента есть иконка и подсказка', () => {
  for (const it of allItems(sketchPaletteGroups())) {
    assert.ok(it.icon, 'иконка у ' + it.id);
    const d = drawingOf(it.icon);
    assert.ok(d, 'иконка ' + it.icon + ' разрешается');
    assert.notEqual(d, DRAWINGS.missing, 'иконка ' + it.icon + ' — не заглушка');
    assert.ok(it.title && it.title.length > 2, 'подпись у ' + it.id);
  }
});

test('палитра: в режиме просмотра инструменты правки отключены', () => {
  const groups = sketchPaletteGroups({ canEdit: false });
  const items = allItems(groups);
  const edit = items.find(i => i.id === 'line');
  assert.equal(edit.disabled, true);
  const sel = items.find(i => i.id === 'select');
  assert.equal(sel.disabled, undefined, '«Выбор» остаётся доступным');
});
