// shortcuts.js — горячие клавиши: карта {действие: клавиши + описание}.
// Библиотека описаний — SHORTCUTS (группы), показ — панель помощи из тулбара «Файл».
export const SHORTCUTS = [
  { group: 'Выбор', keys: 'ЛКМ', desc: 'Выбрать (клик в пустоту — снять)' },
  { group: 'Выбор', keys: 'Ctrl/Shift + ЛКМ', desc: 'Добавить/убрать из выбора' },
  { group: 'Выбор', keys: 'Space', desc: 'Блок целиком ↔ отдельные элементы' },
  { group: 'Выбор', keys: 'Esc', desc: 'Снять выделение' },
  { group: 'Правка', keys: 'F2 / двойной клик', desc: 'Переименовать' },
  { group: 'Правка', keys: 'Delete', desc: 'Удалить выделенное' },
  { group: 'Правка', keys: 'Ctrl+↑ / Ctrl+↓', desc: 'Порядок в структуре' },
  { group: 'Правка', keys: 'Ctrl+Z / Ctrl+Shift+Z', desc: 'Отменить / вернуть' },
  { group: 'Правка', keys: 'Ctrl+D', desc: 'Перемещение выделенного: стартовая точка → смещение (снап к объектам, Tab — числа, Enter — применить, Esc — отмена)' },
  { group: 'Файл', keys: 'Ctrl+S', desc: 'Сохранить в файл' },
  { group: 'Вид', keys: 'СКМ-клик', desc: 'Меню проекций' },
  { group: 'Вид', keys: 'ПКМ-клик', desc: 'Скрыть/показать' },
  { group: 'Вид', keys: 'ПКМ-drag', desc: 'Панорама' },
  { group: 'Вид', keys: 'Ctrl+Shift+P', desc: 'Сбросить раскладку панелей' }
];

// Space/Escape/Ctrl+S и т.д. Игнорируем ввод в полях.
export function initShortcuts(handlers) {
  document.addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') document.activeElement.blur();
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); handlers.toggleSelDeep && handlers.toggleSelDeep(); return; }
    if (e.key === 'Escape') { handlers.clearSel && handlers.clearSel(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); handlers.save && handlers.save(); return; }
    // аварийный сброс раскладки панелей (панель могли растянуть на всё окно)
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); handlers.resetPanels && handlers.resetPanels(); return; }
  });
}

export function showShortcutsHelp(x, y) {
  const old = document.getElementById('tmenu');
  if (old) old.remove();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = Math.min(x, innerWidth - 340) + 'px';
  m.style.top = Math.min(y, innerHeight - 60 - SHORTCUTS.length * 26) + 'px';
  m.style.minWidth = '300px';
  let g = '';
  for (const s of SHORTCUTS) {
    if (s.group !== g) {
      g = s.group;
      const h = document.createElement('div');
      h.className = 'tmenu-item';
      h.style.cssText = 'color:var(--bv-accent-quiet);font-weight:600;cursor:default';
      h.textContent = g;
      m.appendChild(h);
    }
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.style.cssText = 'display:flex;justify-content:space-between;gap:12px;cursor:default';
    const k = document.createElement('b'); k.textContent = s.keys;
    const t = document.createElement('span'); t.style.color = 'var(--bv-ink-3)'; t.textContent = s.desc;
    d.appendChild(t); d.appendChild(k);
    m.appendChild(d);
  }
  document.body.appendChild(m);
  const hide = () => { m.remove(); document.removeEventListener('click', hide); };
  setTimeout(() => document.addEventListener('click', hide), 0);
}
