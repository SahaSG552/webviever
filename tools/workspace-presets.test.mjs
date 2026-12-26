// tools/workspace-presets.test.mjs — пресеты рабочих пространств: CRUD и
// меню «Параметры» (без DOM: хранилище и пункты меню).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PRESETS_KEY, BUILTIN_PRESETS, loadPresets, savePresets,
  addPreset, renamePreset, updatePresetLayout, deletePreset,
} from '../src/ui/workspace-presets.js';
import { settingsMenuItems } from '../src/ui/settings-io.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

const LAYOUT = { left: { w: 300, items: [] }, right: { w: 360, items: [] }, floats: [], hidden: ['info'] };

test('пресеты: при первом запуске создаются встроенные и сохраняются', () => {
  const s = memStorage();
  const list = loadPresets(s);
  assert.deepEqual(list.map((p) => p.id), BUILTIN_PRESETS.map((p) => p.id));
  assert.ok(JSON.parse(s.getItem(PRESETS_KEY)).length === BUILTIN_PRESETS.length, 'встроенные записаны в LS');
});

test('пресеты: создать из раскладки, переименовать, обновить, удалить', () => {
  const s = memStorage();
  const p = addPreset('Мой цех', { storage: s, layout: LAYOUT });
  assert.equal(p.name, 'Мой цех');
  assert.deepEqual(p.layout, LAYOUT);
  assert.ok(loadPresets(s).some((x) => x.id === p.id));

  assert.equal(renamePreset(p.id, 'Раскрой', s), true);
  assert.equal(renamePreset(p.id, '   ', s), false, 'пустое имя не принимается');
  assert.equal(loadPresets(s).find((x) => x.id === p.id).name, 'Раскрой');

  const next = { ...LAYOUT, hidden: [] };
  assert.equal(updatePresetLayout(p.id, next, s), true);
  const updated = loadPresets(s).find((x) => x.id === p.id);
  assert.deepEqual(updated.layout, next);
  assert.equal(updated.panels, undefined, 'снимок заменяет карту видимости');

  assert.equal(deletePreset(p.id, s), true);
  assert.equal(deletePreset(p.id, s), false);
  assert.ok(!loadPresets(s).some((x) => x.id === p.id));
});

test('пресеты: повреждённый JSON не роняет — возвращаются встроенные', () => {
  const s = memStorage();
  s.setItem(PRESETS_KEY, '{битый');
  const list = loadPresets(s);
  assert.equal(list.length, BUILTIN_PRESETS.length);
});

test('меню «Параметры»: строки пресетов с действиями и команды файла настроек', () => {
  const s = memStorage();
  const p = addPreset('Тест', { storage: s, layout: LAYOUT });
  const items = settingsMenuItems({ storage: s, prompt: () => null, confirm: () => false, reload: () => {} });
  const row = items.find((i) => i.title === 'Тест');
  assert.ok(row, 'пресет есть в меню');
  assert.deepEqual(row.actions.map((a) => a.icon), ['pencil', 'refresh', 'trash']);
  const titles = items.map((i) => i.title || '');
  assert.ok(titles.some((t) => t.includes('Сохранить параметры в файл')));
  assert.ok(titles.some((t) => t.includes('Загрузить параметры из файла')));
  assert.ok(titles.some((t) => t.includes('Сбросить все параметры')));
  assert.ok(titles.some((t) => t.includes('как пресет')));
  assert.ok(p.id);
});
