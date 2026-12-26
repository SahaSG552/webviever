// src/scripts/favorites-panel.js — панель быстрого запуска скриптов.
//
// Список избранных скриптов: значок, имя, кнопки (запуск, иконка, вверх,
// вниз, удалить). Состояние — в настройках (./script-settings.js), поэтому
// переживает перезагрузку страницы.

import { icon } from '../ui/design/icons.js';
import { emptyState } from '../ui/design/empty.js';


/**
 * @param {object} opts
 *   document  — документ;
 *   settings  — API настроек (./script-settings.js);
 *   onRun(path, favorite) — запуск избранного скрипта;
 * @returns объект панели
 */
export function createFavoritesPanel(opts = {}) {
  const doc = opts.document || document;
  const settings = opts.settings;

  function el(tag, cls, text) {
    const d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }

  const root = el('div', 'bv-scr-fav');
  let items = [];

  function render() {
    root.textContent = '';
    items = settings ? settings.get().favorites : [];
    if (!items.length) {
      root.appendChild(emptyState(doc, {
        icon: 'bookmark',
        title: 'Быстрый запуск пуст',
        hint: 'Отметьте скрипт звёздочкой в панели «Скрипты» — он появится здесь.',
      }));
      return;
    }
    for (const f of items) {
      const row = el('div', 'bv-scr-fav-row');
      row.setAttribute('data-path', f.path);

      // Пользовательская иконка — это данные (эмодзи допустим), по умолчанию — знак набора.
      const iconBox = el('span', 'bv-scr-fav-icon');
      iconBox.classList.add('is-starred');
      if (f.icon) iconBox.textContent = f.icon;
      else iconBox.innerHTML = icon('scriptFile', { size: 16 });
      iconBox.title = 'Иконка (клик — сменить)';
      iconBox.setAttribute('role', 'button');
      iconBox.setAttribute('tabindex', '0');
      iconBox.onclick = () => {
        const next = prompt('Иконка для скрипта:', f.icon || '');
        if (next === null || next === undefined) return;
        settings.setFavoriteIcon(f.path, String(next).slice(0, 4));
      };

      const available = typeof opts.isAvailable === 'function' ? !!opts.isAvailable(f.path) : true;
      row.classList.toggle('is-missing', !available);
      const name = el('span', 'bv-scr-fav-name', f.name || f.path);
      name.title = available ? f.path : f.path + ' — скрипт не загружен (подключите папку скриптов)';
      name.onclick = () => { if (available && typeof opts.onRun === 'function') opts.onRun(f.path, f); };

      const up = el('button', null, '');
      up.innerHTML = icon('arrowUp');
      up.title = 'Выше';
      up.setAttribute('aria-label', 'Переместить выше: ' + (f.name || f.path));
      up.onclick = () => { settings.moveFavorite(f.path, -1); };

      const down = el('button', null, '');
      down.innerHTML = icon('arrowDown');
      down.title = 'Ниже';
      down.setAttribute('aria-label', 'Переместить ниже: ' + (f.name || f.path));
      down.onclick = () => { settings.moveFavorite(f.path, 1); };

      const del = el('button', null, '');
      del.innerHTML = icon('close');
      del.title = 'Убрать из быстрого запуска';
      del.setAttribute('aria-label', 'Убрать из быстрого запуска: ' + (f.name || f.path));
      del.onclick = () => { settings.removeFavorite(f.path); };

      const running = typeof opts.isRunning === 'function' ? opts.isRunning(f.path) : false;
      const run = el('button', null, '');
      run.innerHTML = icon(running ? 'stop' : 'run');
      run.title = !available ? 'Скрипт не загружен — подключите папку скриптов'
        : (running ? 'Остановить ' + (f.name || f.path) : 'Запустить');
      run.setAttribute('aria-label', run.title);
      run.classList.add(running ? 'is-running' : 'run-idle');
      if (!available) run.disabled = true;
      run.onclick = () => {
        if (!available) return;
        if (running) { if (typeof opts.onStop === 'function') opts.onStop(f.path, f); }
        else if (typeof opts.onRun === 'function') opts.onRun(f.path, f);
      };

      row.append(iconBox, name, up, down, del, run);
      root.appendChild(row);
    }
  }

  render();
  const off = settings ? settings.subscribe(render) : () => {};

  return {
    el: root,
    /** Перерисовать список. */
    refresh: render,
    /** Текущие избранные (для тестов). */
    items: () => items.slice(),
    dispose() { off(); },
  };
}