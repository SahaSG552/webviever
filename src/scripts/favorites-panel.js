// src/scripts/favorites-panel.js — панель быстрого запуска скриптов.
//
// Список избранных скриптов: значок, имя, кнопки (запуск, иконка, вверх,
// вниз, удалить). Состояние — в настройках (./script-settings.js), поэтому
// переживает перезагрузку страницы.

const CSS = `
.bv-scr-fav{display:flex;flex-direction:column;gap:2px;padding:4px 6px;font:12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink, #dfe3e8);overflow:auto}
.bv-scr-fav-row{display:flex;align-items:center;gap:6px;padding:2px 4px;border-radius:var(--bv-r-xs, 4px)}
.bv-scr-fav-row:hover{background:var(--bv-bg-hover, #1b222c)}
.bv-scr-fav-icon{width:18px;text-align:center;cursor:pointer}
.bv-scr-fav-name{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.bv-scr-fav-row button{background:none;border:none;color:var(--bv-ink-2, #8b93a1);cursor:pointer;font:inherit;padding:1px 3px}
.bv-scr-fav-row button:hover{color:var(--bv-accent-quiet, #8fd8ff)}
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
      root.appendChild(el('div', 'bv-scr-fav-empty', 'Избранных скриптов нет — отметьте их звёздочкой в панели «Скрипты».'));
      return;
    }
    for (const f of items) {
      const row = el('div', 'bv-scr-fav-row');
      row.setAttribute('data-path', f.path);

      const icon = el('span', 'bv-scr-fav-icon', f.icon || '📜');
      icon.title = 'Иконка (клик — сменить)';
      icon.onclick = () => {
        const next = prompt('Иконка для скрипта:', f.icon || '📜');
        if (next === null || next === undefined) return;
        settings.setFavoriteIcon(f.path, String(next).slice(0, 4));
      };

      const name = el('span', 'bv-scr-fav-name', f.name || f.path);
      name.title = f.path;
      name.onclick = () => { if (typeof opts.onRun === 'function') opts.onRun(f.path, f); };

      const up = el('button', null, '↑');
      up.title = 'Выше';
      up.onclick = () => { settings.moveFavorite(f.path, -1); };

      const down = el('button', null, '↓');
      down.title = 'Ниже';
      down.onclick = () => { settings.moveFavorite(f.path, 1); };

      const del = el('button', null, '×');
      del.title = 'Убрать из быстрого запуска';
      del.onclick = () => { settings.removeFavorite(f.path); };

      const run = el('button', null, '▶');
      run.title = 'Запустить';
      run.onclick = () => { if (typeof opts.onRun === 'function') opts.onRun(f.path, f); };

      row.append(icon, name, up, down, del, run);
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