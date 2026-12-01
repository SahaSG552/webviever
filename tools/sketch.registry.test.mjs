/**
 * Тесты единого реестра 2D-редактора (src/sketch/commands.js).
 * Гарантии Ф0 (2d-refactor-plan.md): хоткеи уникальны, палитра генерируется
 * из реестра, названия — один источник.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMANDS, CONSTRAINTS, ACTIONS, PANELS,
  hotkeyIndex, entryForHotkey, titleOf, allEntries, findCommand
} from '../src/sketch/commands.js';
import { sketchPaletteGroups } from '../src/sketch/ui/palette.js';
import { toolName } from '../src/sketch/tools.js';

test('реестр: хоткеи уникальны (индекс строится без исключений)', () => {
  const idx = hotkeyIndex();
  assert.ok(idx.size > 40, 'ожидаются десятки хоткеев, есть ' + idx.size);
});

test('реестр: конфликтные клавиши разрешены по политике', () => {
  assert.equal(entryForHotkey('shift+r').id, 'explode', 'Shift+R — инструмент explode');
  assert.equal(entryForHotkey('shift+a').id, 'tangent', 'Shift+A — касание');
  assert.equal(entryForHotkey('shift+g').id, 'rubber', 'Shift+G — резиновая нить');
  assert.equal(entryForHotkey('e').id, 'ellipse', 'E — эллипс (панель кромок без клавиши)');
  assert.equal(entryForHotkey('v').id, 'select');
  // панели получили свободные клавиши и реально биндятся
  for (const k of ['b', 'i', 'k', 'shift+e', 'shift+m', 'shift+f']) {
    assert.equal(entryForHotkey(k).kind, 'panel', k + ' — панель');
  }
  // «мёртвых обещаний» больше нет: у панелей без клавиши ключ null
  for (const p of PANELS) {
    const e = entryForHotkey(String(p.key || '').toLowerCase().replace(/\s+/g, ''));
    if (p.key) { assert.ok(e, 'хоткей панели ' + p.id + ' есть в индексе'); }
  }
});

test('реестр: каждая запись имеет группу и иконку (кроме панелей/действий)', () => {
  for (const c of COMMANDS) {
    assert.ok(c.title, 'title у ' + c.id);
    assert.ok(c.icon, 'icon у ' + c.id);
    assert.ok(c.group || c.id === 'select', 'group у ' + c.id);
  }
  for (const c of CONSTRAINTS) {
    assert.ok(c.title && c.icon && c.key, 'полнота ограничения ' + c.id);
    assert.ok(c.arity >= 1, 'арность ограничения ' + c.id);
  }
});

test('палитра генерируется из реестра (те же id и клавиши)', () => {
  const groups = sketchPaletteGroups({});
  const paletteIds = new Map();
  for (const g of groups) for (const it of g.items) paletteIds.set(it.id, it.key);
  const registryIds = new Map(allEntries().map(e => [e.id, e.displayKey || e.key]));
  for (const [id, key] of registryIds) {
    if (id === 'select') continue; // displayKey «Esc»
    assert.ok(paletteIds.has(id), 'id ' + id + ' из реестра есть в палитре');
    assert.equal(paletteIds.get(id) || null, key || null, 'клавиша ' + id + ' совпадает');
  }
  // панели в палитре — ровно те, что в реестре
  const panelsGroup = groups.find(g => g.id === 'panels');
  assert.deepEqual(panelsGroup.items.map(i => i.id), PANELS.map(p => p.id));
});

test('названия: реестр — источник, tools.js — фолбэк', () => {
  assert.equal(toolName('explode'), titleOf('explode'));
  assert.ok(toolName('trim').length > 2);
});

test('командная строка: новые записи находятся по имени', () => {
  assert.equal(findCommand('dim')?.cmd.id, 'dim');
  assert.equal(findCommand('select')?.cmd.id, 'select');
  assert.equal(findCommand('ex')?.cmd.id, 'explode');
});

test('дубликаты клавиш внутри реестра невозможны (метаданные согласованы)', () => {
  const seen = new Map();
  for (const e of allEntries()) {
    const k = String(e.key || '').toLowerCase().replace(/\s+/g, '');
    if (!k) continue;
    assert.ok(!seen.has(k), 'клавиша ' + k + ' у ' + seen.get(k) + ' и ' + e.id);
    seen.set(k, e.id);
  }
  assert.equal(seen.size, hotkeyIndex().size);
  void ACTIONS;
  void COMMANDS;
  void CONSTRAINTS;
});
