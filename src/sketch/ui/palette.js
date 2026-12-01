import { icon, iconEl } from '../../ui/design/icons.js';

/**
 * Вертикальная палитра инструментов в стиле rcad: группы, иконка 20×20,
 * активный инструмент залит акцентом. Подпись — в `title`, чтобы не съедать ширину.
 *
 * @param {HTMLElement} root контейнер палитры
 * @param {{groups: Array, onSelect: (item: object) => void}} opts
 */
export function createPalette(root, { groups, onSelect, variantsOf }) {
  const buttons = new Map();
  let menu = null;

  /* Всплывающий список вариантов семейства (solidcraft: шеврон у кнопки
     семейства → поп-ап со всеми вариантами, toolbar.rs:1732-1759). */
  function closeMenu() {
    if (menu) { menu.remove(); menu = null; }
    document.removeEventListener('pointerdown', onDocDown, true);
  }
  function onDocDown(ev) {
    if (menu && !menu.contains(ev.target)) closeMenu();
  }
  function openVariants(anchor, item, variants) {
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'rcad-variant-menu';
    for (const v of variants) {
      const row = document.createElement('button');
      row.type = 'button';
      row.textContent = v.title;
      row.dataset.variant = v.id;
      row.addEventListener('click', () => { closeMenu(); onSelect(item, v.id); });
      menu.appendChild(row);
    }
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.round(r.right + 4) + 'px';
    menu.style.top = Math.round(r.top) + 'px';
    document.addEventListener('pointerdown', onDocDown, true);
  }

  for (const group of groups) {
    const g = document.createElement('div');
    g.className = 'rcad-palette-group';

    if (group.label) {
      const l = document.createElement('div');
      l.className = 'rcad-palette-label';
      l.textContent = group.label;
      g.appendChild(l);
    }

    for (const item of group.items) {
      const b = document.createElement('button');
      b.className = 'rcad-tool';
      b.type = 'button';
      b.dataset.id = item.id;
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', item.title);
      b.title = item.key ? `${item.title} (${item.key})` : item.title;
      if (item.disabled) b.disabled = true;

      const ic = iconEl(item.icon, { size: 20 });
      if (ic) b.appendChild(ic);
      else b.textContent = '?';

      const variants = variantsOf ? (variantsOf(item.id) || []) : [];
      b.addEventListener('click', () => {
        if (b.disabled) return;
        // кнопка семейства запускает последний использованный вариант
        onSelect(item, variants.length ? undefined : undefined);
      });

      if (variants.length > 1) {
        // семейство: основная кнопка + шеврон со списком вариантов (solidcraft)
        const wrap = document.createElement('div');
        wrap.className = 'rcad-tool-wrap';
        const caret = document.createElement('button');
        caret.className = 'rcad-tool-caret-btn';
        caret.type = 'button';
        caret.title = item.title + ' — варианты построения';
        caret.setAttribute('aria-label', item.title + ' — варианты построения');
        caret.innerHTML = icon('chevronDown', { size: 9 });
        caret.addEventListener('click', ev => {
          ev.stopPropagation();
          if (b.disabled) return;
          openVariants(caret, item, variants);
        });
        wrap.appendChild(b);
        wrap.appendChild(caret);
        g.appendChild(wrap);
      } else {
        g.appendChild(b);
      }
      buttons.set(item.id, b);
    }

    root.appendChild(g);
  }

  function setActive(id) {
    for (const [key, b] of buttons) {
      b.setAttribute('aria-pressed', key === id ? 'true' : 'false');
    }
  }

  function setEnabled(id, on) {
    const b = buttons.get(id);
    if (b) b.disabled = !on;
  }

  function setTitle(id, title) {
    const b = buttons.get(id);
    if (b) b.title = title;
  }

  return { element: root, setActive, setEnabled, setTitle, buttons, closeMenu };
}

/**
 * Состав палитры редактора скетча — ГЕНЕРИРУЕТСЯ из единого реестра
 * (src/sketch/commands.js: COMMANDS/CONSTRAINTS/ACTIONS/PANELS).
 * Подписи клавиш и иконки — из реестра; ручных списков больше нет.
 * Порядок групп — по БАЗИС-Мебельщику (Строить / Править / Размеры / Операции),
 * состав групп — по компоновке Rhino (2d-refactor-plan.md §3.1).
 */
import { COMMANDS, CONSTRAINTS, ACTIONS, PANELS } from '../commands.js';

export function sketchPaletteGroups({ canEdit = true } = {}) {
  const byGroup = (group) => COMMANDS
    .filter(c => c.group === group)
    .map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.displayKey || c.key }));
  const groups = [
    {
      id: 'select',
      label: '',
      items: byGroup('select')
    },
    { id: 'geometry', label: 'Геометрия', items: byGroup('geometry') },
    { id: 'edit', label: 'Правка', items: byGroup('edit') },
    { id: 'transform', label: 'Трансформ', items: byGroup('transform') },
    { id: 'construct', label: 'Построения', items: byGroup('construct') },
    {
      id: 'constraints',
      label: 'Ограничения',
      items: [
        ...CONSTRAINTS.slice(0, 5).map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.key })),
        ...ACTIONS.filter(a => a.group === 'constraints').map(a => ({ id: a.id, icon: a.icon, title: a.title, key: a.key })),
        ...CONSTRAINTS.slice(5).map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.key }))
      ]
    },
    {
      id: 'dimensions',
      label: 'Размеры',
      items: [
        ...byGroup('dimensions'),
        ...ACTIONS.filter(a => a.id === 'dims').map(a => ({ id: a.id, icon: a.icon, title: a.title, key: a.key }))
      ]
    },
    {
      id: 'panels',
      label: 'Панели',
      items: PANELS.map(p => ({ id: p.id, icon: p.icon, title: p.title, key: p.key }))
    }
  ];

  if (!canEdit) {
    for (const g of groups) {
      if (g.id === 'select' || g.id === 'panels') continue;
      for (const it of g.items) it.disabled = true;
    }
  }
  return groups;
}

