// src/scripts/favorites-panel.js — панель быстрого запуска скриптов.
//
// Список избранных скриптов: значок, имя, кнопки (запуск, иконка, вверх,
// вниз, удалить). Состояние — в настройках (./script-settings.js), поэтому
// переживает перезагрузку страницы.

import { icon } from '../ui/design/icons.js';
import { emptyState } from '../ui/design/empty.js';

const CSS = `
.bv-scr-fav{display:flex;flex-direction:column;gap:2px;padding:4px 6px;font:12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink, #dfe3e8);overflow:auto}
.bv-scr-fav-row{display:flex;align-items:center;gap:6px;padding:2px 4px;border-radius:var(--bv-r-xs, 4px)}
.bv-scr-fav-row:hover{background:var(--bv-bg-hover, #1b222c)}
.bv-scr-fav-icon{width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;color:var(--bv-ink-2, #8b93a1);text-align:center;cursor:pointer}
.bv-scr-fav-icon .bv-icon{width:16px;height:16px}
.bv-scr-fav-row button .bv-icon{width:14px;height:14px}
.bv-scr-fav-name{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.bv-scr-fav-row button{background:none;border:none;color:var(--bv-ink-2, #8b93a1);cursor:pointer;font:inherit;padding:1px 3px}
.bv-scr-fav-row button:hover{color:var(--bv-accent-quiet, #8fd8ff)}
.bv-scr-fav-row.is-missing{opacity:.45}
.bv-scr-fav-row.is-missing .bv-scr-fav-name{cursor:default}
.bv-scr-fav-row button:disabled{opacity:.45;cursor:default;filter:none;color:var(--bv-ink-2, #8b93a1)}
.bv-scr-fav-row button.run-idle{color:var(--bv-ok)}
.bv-scr-fav-row button.is-running{color:var(--bv-danger);filter:drop-shadow(0 0 4px color-mix(in srgb, var(--bv-danger) 60%, transparent))}
.bv-scr-fav-row button.is-running:hover{color:var(--bv-accent-ink);background:var(--bv-danger);border-radius:var(--bv-r-xs)}
.bv-scr-fav-icon.is-starred{color:var(--bv-warn);filter:drop-shadow(0 0 4px color-mix(in srgb, var(--bv-warn) 65%, transparent))}
.bv-scr-fav-empty{color:var(--bv-ink-2, #8b93a1);padding:6px 2px}
`;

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

  if (doc.head) {
    const st = doc.createElement('style');
    st.id = 'bv-scripts-favorites-style';
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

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