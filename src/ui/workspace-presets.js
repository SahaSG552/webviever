// workspace-presets.js — пресеты рабочих пространств (раскладка панелей).
//
// Пресет либо снимок раскладки (layout: колонки/плавающие/скрытые), либо
// карта видимости панелей (panels: {id: bool}) — так заданы встроенные.
// Список хранится в localStorage (bv.ws.presets); встроенные создаются один
// раз и дальше принадлежат пользователю: их можно переименовать, перезаписать
// текущей раскладкой и удалить.

import {
  panelMenuEntries, setPanelVisible, captureLayout, applyLayout,
} from '../panels.js';

export const PRESETS_KEY = 'bv.ws.presets';

/** Встроенные пресеты (видимость панелей главного окна). */
export const BUILTIN_PRESETS = [
  { id: 'view', name: 'Просмотр', panels: { tree: true } },
  { id: 'design', name: 'Конструирование', panels: { tree: true, info: true, hist: true, selpanel: true } },
  { id: 'scripts', name: 'Скрипты', panels: { tree: true, info: true, scripts: true, 'scripts-fav': true, diag: true } },
];

const clone = (v) => JSON.parse(JSON.stringify(v));
const store = (s) => s || globalThis.localStorage;

/** Прочитать пресеты; при первом запуске записать встроенные. */
export function loadPresets(storage) {
  const s = store(storage);
  try {
    const raw = s.getItem(PRESETS_KEY);
    if (raw != null) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        return list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
      }
    }
  } catch { /* повреждённый JSON — начнём со встроенных */ }
  const init = clone(BUILTIN_PRESETS);
  savePresets(init, s);
  return init;
}

export function savePresets(list, storage) {
  try { store(storage).setItem(PRESETS_KEY, JSON.stringify(list)); } catch { /* quota */ }
  return list;
}

function newId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Создать пресет из текущей раскладки. */
export function addPreset(name, { storage, layout } = {}) {
  const list = loadPresets(storage);
  const preset = {
    id: newId(),
    name: String(name || '').trim() || 'Пресет',
    layout: layout || captureLayout('main'),
  };
  list.push(preset);
  savePresets(list, storage);
  return preset;
}

export function renamePreset(id, name, storage) {
  const list = loadPresets(storage);
  const p = list.find((x) => x.id === id);
  if (!p) return false;
  const clean = String(name || '').trim();
  if (!clean) return false;
  p.name = clean;
  savePresets(list, storage);
  return true;
}

/** Перезаписать пресет текущей раскладкой (в т.ч. встроенный). */
export function updatePresetLayout(id, layout, storage) {
  const list = loadPresets(storage);
  const p = list.find((x) => x.id === id);
  if (!p) return false;
  p.layout = layout || captureLayout('main');
  delete p.panels;
  savePresets(list, storage);
  return true;
}

export function deletePreset(id, storage) {
  const list = loadPresets(storage);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  savePresets(next, storage);
  return true;
}

/** Применить пресет к окну. */
export function applyPreset(preset) {
  if (!preset) return false;
  if (preset.layout) return applyLayout(preset.layout, 'main');
  const map = preset.panels || {};
  for (const p of panelMenuEntries('main')) setPanelVisible(p.id, !!map[p.id]);
  return true;
}
