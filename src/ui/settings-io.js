// src/ui/settings-io.js — настройки интерфейса: экспорт/импорт в JSON-файл,
// сброс и меню «Параметры» (пресеты раскладки панелей + файл настроек).
//
// Ключи с префиксом `bv.` из localStorage сохраняются в JSON и загружаются
// обратно; пресеты рабочих пространств живут в ./workspace-presets.js.

import {
  loadPresets, addPreset, renamePreset, updatePresetLayout, deletePreset, applyPreset,
} from './workspace-presets.js';

const PREFIX = 'bv.';

/** Собрать все ключи localStorage с префиксом bv. */
export function collectSettings() {
  const settings = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) {
        try {
          settings[key] = JSON.parse(localStorage.getItem(key));
        } catch {
          settings[key] = localStorage.getItem(key);
        }
      }
    }
  } catch { /* localStorage unavailable */ }
  return settings;
}

/** Применить настройки из объекта. */
export function applySettings(settings) {
  if (!settings || typeof settings !== 'object') return 0;
  let count = 0;
  for (const [key, value] of Object.entries(settings)) {
    if (!key.startsWith(PREFIX)) continue;
    try {
      if (value === null || value === undefined) {
        localStorage.removeItem(key);
      } else if (typeof value === 'string') {
        localStorage.setItem(key, value);
      } else {
        localStorage.setItem(key, JSON.stringify(value));
      }
      count++;
    } catch { /* quota or unavailable */ }
  }
  return count;
}

/** Очистить все настройки с префиксом bv. */
export function clearAllSettings() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch { /* ignore */ }
  return keys.length;
}

/** Скачать настройки в JSON файл. */
export function exportSettings() {
  const settings = collectSettings();
  const data = {
    _meta: {
      app: 'webviewer',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      keysCount: Object.keys(settings).length,
    },
    settings,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `webviewer-settings-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return Object.keys(settings).length;
}

/** Открыть диалог импорта настроек из JSON файла. */
export function importSettings() {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) { resolve(0); return; }
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(String(r.result || '{}'));
          const settings = data.settings || data;
          resolve(applySettings(settings));
        } catch (e) {
          notify('Не удалось прочитать файл настроек: ' + e.message);
          resolve(0);
        }
      };
      r.onerror = () => { notify('Не удалось прочитать файл настроек'); resolve(0); };
      r.readAsText(f);
    });
    inp.click();
  });
}

/** Короткое сообщение в строке состояния (если вьювер уже поднят). */
function notify(msg) {
  try { globalThis.__viewer && globalThis.__viewer.setStats && globalThis.__viewer.setStats(msg); } catch { /* ignore */ }
}

/**
 * Пункты выпадающего меню «Параметры» в тулбаре «Файл».
 * Формат — как у items тулбара: {icon,title,onClick,actions?,sep?}.
 * @param {object} [opts]
 * @param {Storage} [opts.storage] — для тестов/инъекции
 * @param {() => void} [opts.reload] — перезагрузка страницы после импорта/сброса
 */
export function settingsMenuItems(opts = {}) {
  const storage = opts.storage;
  const reload = opts.reload || (() => { try { location.reload(); } catch { /* ignore */ } });
  const ask = opts.prompt || (globalThis.prompt ? (m, d) => globalThis.prompt(m, d) : () => null);
  const confirmFn = opts.confirm || (globalThis.confirm ? (m) => globalThis.confirm(m) : () => false);
  const items = [];

  for (const p of loadPresets(storage)) {
    items.push({
      icon: 'workspace',
      title: p.name,
      onClick: () => { if (applyPreset(p)) notify('Рабочее пространство: ' + p.name); },
      actions: [
        {
          icon: 'pencil',
          title: 'Переименовать пресет',
          onClick: () => {
            const name = ask('Название пресета:', p.name);
            if (name != null && renamePreset(p.id, name, storage)) notify('Пресет переименован: ' + String(name).trim());
          },
        },
        {
          icon: 'refresh',
          title: 'Запомнить текущую раскладку в этот пресет',
          onClick: () => {
            if (updatePresetLayout(p.id, null, storage)) notify('Пресет обновлён: ' + p.name);
          },
        },
        {
          icon: 'trash',
          title: 'Удалить пресет',
          onClick: () => {
            if (confirmFn('Удалить пресет «' + p.name + '»?') && deletePreset(p.id, storage)) notify('Пресет удалён: ' + p.name);
          },
        },
      ],
    });
  }

  items.push({
    icon: 'plus',
    title: 'Сохранить текущую раскладку как пресет…',
    onClick: () => {
      const name = ask('Название нового пресета:', 'Мой пресет');
      if (name == null || !String(name).trim()) return;
      const p = addPreset(name, { storage });
      notify('Пресет сохранён: ' + p.name);
    },
  });
  items.push({ sep: 1 });
  items.push({
    icon: 'save',
    title: 'Сохранить параметры в файл…',
    onClick: () => { const n = exportSettings(); notify('Сохранено параметров: ' + n); },
  });
  items.push({
    icon: 'open',
    title: 'Загрузить параметры из файла…',
    onClick: async () => {
      const n = await importSettings();
      if (n > 0) { notify('Загружено параметров: ' + n + '. Перезагрузка…'); setTimeout(reload, 120); }
    },
  });
  items.push({
    icon: 'trash',
    title: 'Сбросить все параметры…',
    onClick: () => {
      if (!confirmFn('Удалить ВСЕ настройки? Это действие нельзя отменить.\nСначала сохраните настройки в файл!')) return;
      const n = clearAllSettings();
      notify('Удалено параметров: ' + n + '. Перезагрузка…');
      setTimeout(reload, 120);
    },
  });
  return items;
}
