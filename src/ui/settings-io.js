// src/ui/settings-io.js — экспорт/импорт настроек из localStorage в JSON файл.
//
// Сохраняет все ключи с префиксом `bv.` из localStorage в JSON-файл,
// позволяет загрузить их обратно. Защита от потери настроек при очистке кэша.
//
// Использование:
//   exportSettings()   — скачать JSON с настройками
//   importSettings()   — открыть диалог выбора JSON и применить настройки
//   clearSettings()    — очистить все настройки (с подтверждением)

import { icon } from './design/icons.js';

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
          const count = applySettings(settings);
          resolve(count);
        } catch (e) {
          alert('Не удалось прочитать файл настроек: ' + e.message);
          resolve(0);
        }
      };
      r.onerror = () => { alert('Не удалось прочитать файл'); resolve(0); };
      r.readAsText(f);
    });
    inp.click();
  });
}

/**
 * Создать панель управления настройками.
 * @param {HTMLElement} container — контейнер для кнопок
 */
export function mountSettingsControls(container) {
  const row = document.createElement('div');
  row.className = 'bv-scr-settings-row';

  const mkBtn = (iconName, label, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = icon(iconName, { size: 14 }) + '<span>' + label + '</span>';
    b.title = title;
    b.onclick = onClick;
    return b;
  };

  const exportBtn = mkBtn('save', 'Сохранить', 'Скачать настройки в JSON файл', () => {
    const n = exportSettings();
    alert(`Сохранено настроек: ${n}`);
  });

  const importBtn = mkBtn('open', 'Загрузить', 'Загрузить настройки из JSON файла', async () => {
    const n = await importSettings();
    if (n > 0) {
      alert(`Загружено настроек: ${n}. Перезагрузите страницу для применения.`);
      location.reload();
    }
  });

  const clearBtn = mkBtn('trash', 'Сбросить', 'Удалить все настройки (localStorage)', () => {
    if (!confirm('Удалить ВСЕ настройки? Это действие нельзя отменить.\nСначала сохраните настройки в файл!')) return;
    const n = clearAllSettings();
    alert(`Удалено настроек: ${n}. Перезагрузите страницу.`);
    location.reload();
  });

  row.append(exportBtn, importBtn, clearBtn);
  container.appendChild(row);
  return row;
}
