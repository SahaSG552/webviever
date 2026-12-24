// src/ui/tree.js — единый древовидный компонент для всего проекта.
//
// Консистентность: все деревья (структура модели, материалы, скрипты,
// выбор материала/кромки) используют этот компонент — одинаковые иконки,
// сворачивание/разворачивание, сохранение стейта в localStorage.
//
// Возможности:
// - свёрнуто по умолчанию; стейт развёрнутых узлов сохраняется в localStorage
// - иконки типов элементов (папка, панель, блок, кромка, лист, фурнитура,
//   отверстие, скрипт и т.д.)
// - клик по узлу — выбор; клик по стрелке — разворот/сворачивание
export const TREE_STORE_PREFIX = 'bv.tree.v1.';

/** Иконки типов элементов (из src/ui/design/icons.js). */
export const TREE_TYPE_ICONS = {
  folder: 'folder',
  panel: 'panel',
  block: 'blockNew',
  assembly: 'structure',
  fastener: 'furniture',
  hole: 'drilling',
  cut: 'cut',
  groove: 'grooves',
  edge: 'edges',
  sheet: 'material',
  material: 'material',
  script: 'scriptFile',
  body: 'file',
  drawing: 'draft',
  unknown: 'help',
};

/** Определить тип узла по данным (класс Базиса, роль и т.п.). */
export function nodeTypeIcon(node) {
  if (!node) return TREE_TYPE_ICONS.unknown;
  const cls = String(node.class || node.basisClass || '').toUpperCase();
  const role = String(node.role || node.meta?.role || '').toLowerCase();
  if (cls.includes('PANEL') || cls.includes('TURN')) return TREE_TYPE_ICONS.panel;
  if (cls.includes('BLOCK') || cls.includes('ASSEMBLY')) return TREE_TYPE_ICONS.block;
  if (cls.includes('FASTENER') || cls.includes('FURN')) return TREE_TYPE_ICONS.fastener;
  if (role === 'hole' || cls.includes('DRILL')) return TREE_TYPE_ICONS.hole;
  if (role === 'cut' || role === 'groove') return TREE_TYPE_ICONS.cut;
  if (role === 'script') return TREE_TYPE_ICONS.script;
  if (node.children && node.children.length) return TREE_TYPE_ICONS.folder;
  if (node.type === '3' || role === 'edge') return TREE_TYPE_ICONS.edge;
  if (node.type === '2' || role === 'sheet') return TREE_TYPE_ICONS.sheet;
  return TREE_TYPE_ICONS.unknown;
}

/** Читать стейт развёрнутых узлов из localStorage. */
export function readTreeState(scope) {
  try {
    const raw = localStorage.getItem(TREE_STORE_PREFIX + scope);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}

/** Сохранить стейт развёрнутых узлов в localStorage. */
export function writeTreeState(scope, expanded) {
  try {
    localStorage.setItem(TREE_STORE_PREFIX + scope, JSON.stringify([...expanded]));
  } catch { /* переполнение — не ломаем UI */ }
}

/**
 * Создать древовидный компонент.
 *
 * @param {object} opts
 * @param {HTMLElement} opts.container — контейнер для дерева
 * @param {string} opts.scope — уникальный идентификатор для localStorage
 * @param {Array} opts.nodes — корневые узлы {id, name, icon?, children?, count?}
 * @param {Function} opts.onSelect — callback при выборе узла (node) => void
 * @param {string} [opts.selectedId] — id выбранного узла
 * @param {boolean} [opts.defaultExpanded=false] — разворачивать все по умолчанию
 * @returns {{refresh: Function, getSelected: Function, setSelected: Function}}
 */
export function createTree(opts) {
  const { container, scope, nodes, onSelect, selectedId, defaultExpanded = false } = opts;
  const expanded = readTreeState(scope);
  if (defaultExpanded && expanded.size === 0) {
    // Первая инициализация — разворачиваем все корневые узлы
    const walk = (list) => {
      for (const n of list) {
        if (n.children && n.children.length) {
          expanded.add(String(n.id));
          walk(n.children);
        }
      }
    };
    walk(nodes || []);
    writeTreeState(scope, expanded);
  }
  let selected = selectedId != null ? String(selectedId) : null;

  function renderNodes(list, indent, parentEl) {
    for (const n of list) {
      const id = String(n.id);
      const hasChildren = n.children && n.children.length > 0;
      const isExpanded = expanded.has(id);
      const isSelected = selected === id;

      const row = document.createElement('div');
      row.className = 'bv-tree-node' + (isSelected ? ' sel' : '');
      row.style.paddingLeft = (6 + indent * 14) + 'px';
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.gap = '4px';
      row.style.cursor = 'pointer';
      row.style.whiteSpace = 'nowrap';
      row.style.overflow = 'hidden';
      row.style.textOverflow = 'ellipsis';

      // Стрелка разворота
      if (hasChildren) {
        const arrow = document.createElement('span');
        arrow.textContent = isExpanded ? '▼' : '▶';
        arrow.style.cssText = 'flex:none;width:12px;font-size:9px;user-select:none;opacity:.7;';
        arrow.addEventListener('click', (e) => {
          e.stopPropagation();
          if (isExpanded) expanded.delete(id);
          else expanded.add(id);
          writeTreeState(scope, expanded);
          refresh();
        });
        row.appendChild(arrow);
      } else {
        const spacer = document.createElement('span');
        spacer.style.cssText = 'flex:none;width:12px;';
        row.appendChild(spacer);
      }

      // Иконка типа
      const iconName = n.icon || nodeTypeIcon(n);
      const iconSpan = document.createElement('span');
      iconSpan.style.cssText = 'flex:none;width:16px;height:16px;display:inline-flex;';
      import('../design/icons.js').then(({ icon }) => {
        iconSpan.innerHTML = icon(iconName, { size: 14 });
      }).catch(() => {});
      row.appendChild(iconSpan);

      // Подпись
      const label = document.createElement('span');
      label.textContent = n.name + (n.count > 0 ? ' (' + n.count + ')' : '');
      label.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;';
      row.appendChild(label);

      row.addEventListener('click', () => {
        selected = id;
        if (onSelect) onSelect(n);
        refresh();
      });
      parentEl.appendChild(row);

      if (hasChildren && isExpanded) {
        renderNodes(n.children, indent + 1, parentEl);
      }
    }
  }

  function refresh() {
    container.innerHTML = '';
    renderNodes(nodes || [], 0, container);
  }

  refresh();

  return {
    refresh,
    getSelected: () => selected,
    setSelected: (id) => { selected = id != null ? String(id) : null; refresh(); },
  };
}
