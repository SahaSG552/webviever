// src/ui/tree.js — единая библиотека древовидных компонентов для всего проекта.
//
// Архитектура:
//   createTree() — базовый компонент: состояние, раскрытие, выбор, иконки
//   Рендереры:    list (div) и table (с колонками и действиями)
//
// Консистентность во всём проекте:
// - свёрнуто по умолчанию; стейт в localStorage (префикс bv.tree.v1.)
// - иконки типов элементов из единого реестра TREE_TYPE_ICONS
// - одинаковые стрелки раскытия (chevronRight/chevronDown)
// - ARIA tree semantics (role=treeitem, aria-expanded, aria-level)
//
// Использование:
//   // Простое дерево (список)
//   createTree({ container, scope, nodes, onSelect })
//
//   // Дерево-таблица (с колонками и действиями)
//   createTree({
//     container, scope, nodes, onSelect,
//     renderer: 'table',
//     columns: [
//       { id: 'name', title: 'Название', render: (node) => node.name },
//       { id: 'actions', title: '', render: (node) => buttonEl },
//     ],
//   })

import { icon } from './design/icons.js';

export const TREE_STORE_PREFIX = 'bv.tree.v1.';

/** Иконки типов элементов (единый реестр для всего проекта). */
export const TREE_TYPE_ICONS = {
  folder: 'folder',
  // ── Узлы модели (CLASS_TYPES) ──
  panel: 'board',
  block: 'blockSolid',
  layer: 'layer',
  limits: 'limits',
  csg: 'csg',
  assembly: 'structure',
  asm: 'structure',
  asmkit: 'paramasm',
  paramasm: 'paramasm',
  fastener: 'screw',
  extrusion: 'extrusion',
  trajbody: 'trajbody',
  rotbody: 'rotbody',
  size3d: 'dimension',
  importmesh: 'importmesh',
  line3d: 'line3d',
  auxline: 'auxline',
  contour3d: 'contour3d',
  draft: 'draft',
  // ── Операции (ENTITY_KINDS) ──
  cut: 'cut',
  groove: 'grooves',
  slot: 'opSlot',
  corner: 'corner',
  profileGroove: 'profileGroove',
  chamfer: 'opChamfer',
  fillet: 'opFillet',
  pocket: 'pocket',
  mill: 'mill',
  drill: 'drilling',
  hole: 'holeCross',
  // ── Виды сверления (DRILL_TYPES) ──
  drillThrough: 'drillThrough',
  drillFront: 'drillFront',
  drillBack: 'drillBack',
  drillEnd: 'drillEnd',
  // ── Материалы ──
  edge: 'edges',
  sheet: 'material',
  material: 'material',
  // ── Прочее ──
  script: 'scriptFile',
  body: 'file',
  drawing: 'draft',
  unknown: 'help',
};

/** Определить тип узла по данным (класс Базиса, роль, type и т.п.). */
export function nodeTypeIcon(node) {
  if (!node) return TREE_TYPE_ICONS.unknown;
  const cls = String(node.class || node.basisClass || node.type || '').toUpperCase();
  const role = String(node.role || node.meta?.role || node.kind || '').toLowerCase();
  const type = String(node.type || '').toLowerCase();

  // ── Узлы модели по type ──
  if (type === 'panel') return TREE_TYPE_ICONS.panel;
  if (type === 'block' || type === 'asm' || type === 'asmkit') return TREE_TYPE_ICONS.block;
  if (type === 'layer') return TREE_TYPE_ICONS.layer;
  if (type === 'limits') return TREE_TYPE_ICONS.limits;
  if (type === 'csg') return TREE_TYPE_ICONS.csg;
  if (type === 'fastener') return TREE_TYPE_ICONS.fastener;
  if (type === 'extrusion') return TREE_TYPE_ICONS.extrusion;
  if (type === 'trajbody') return TREE_TYPE_ICONS.trajbody;
  if (type === 'groove') return TREE_TYPE_ICONS.groove;
  if (type === 'rotbody') return TREE_TYPE_ICONS.rotbody;
  if (type === 'size3d') return TREE_TYPE_ICONS.size3d;
  if (type === 'importmesh') return TREE_TYPE_ICONS.importmesh;
  if (type === 'line3d') return TREE_TYPE_ICONS.line3d;
  if (type === 'auxline') return TREE_TYPE_ICONS.auxline;
  if (type === 'contour3d') return TREE_TYPE_ICONS.contour3d;
  if (type === 'draft') return TREE_TYPE_ICONS.draft;
  if (type === 'paramasm') return TREE_TYPE_ICONS.paramasm;

  // ── Операции по kind/role ──
  if (role === 'cut' || role === 'groove' || role === 'slot' || role === 'corner' ||
      role === 'profilegroove' || role === 'chamfer' || role === 'fillet' ||
      role === 'pocket' || role === 'mill') {
    return TREE_TYPE_ICONS[role] || TREE_TYPE_ICONS.cut;
  }
  if (role === 'drill' || role === 'hole') return TREE_TYPE_ICONS.hole;
  if (role === 'through') return TREE_TYPE_ICONS.drillThrough;
  if (role === 'front') return TREE_TYPE_ICONS.drillFront;
  if (role === 'back') return TREE_TYPE_ICONS.drillBack;
  if (role === 'end') return TREE_TYPE_ICONS.drillEnd;
  if (role === 'script') return TREE_TYPE_ICONS.script;
  if (role === 'edge') return TREE_TYPE_ICONS.edge;
  if (role === 'sheet') return TREE_TYPE_ICONS.sheet;

  // ── По классу Базиса ──
  if (cls.includes('PANEL') || cls.includes('TURN')) return TREE_TYPE_ICONS.panel;
  if (cls.includes('BLOCK') || cls.includes('ASSEMBLY') || cls.includes('ASM')) return TREE_TYPE_ICONS.block;
  if (cls.includes('FASTENER') || cls.includes('FURN')) return TREE_TYPE_ICONS.fastener;
  if (cls.includes('DRILL') || cls.includes('HOLE')) return TREE_TYPE_ICONS.hole;
  if (cls.includes('CUT') || cls.includes('GROOVE')) return TREE_TYPE_ICONS.cut;
  if (cls.includes('EXTRUSION')) return TREE_TYPE_ICONS.extrusion;
  if (cls.includes('TRAJ')) return TREE_TYPE_ICONS.trajbody;
  if (cls.includes('ROT')) return TREE_TYPE_ICONS.rotbody;
  if (cls.includes('SIZE3D') || cls.includes('DIMENSION')) return TREE_TYPE_ICONS.size3d;
  if (cls.includes('LINE3D')) return TREE_TYPE_ICONS.line3d;
  if (cls.includes('AUXLINE')) return TREE_TYPE_ICONS.auxline;
  if (cls.includes('CONTOUR3D')) return TREE_TYPE_ICONS.contour3d;
  if (cls.includes('DRAFT')) return TREE_TYPE_ICONS.draft;
  if (cls.includes('SCRIPT')) return TREE_TYPE_ICONS.script;

  // ── По детям (папка) ──
  if (node.children && node.children.length) return TREE_TYPE_ICONS.folder;

  // ── По type материала ──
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

/** Собрать все ID узлов дерева включая потомков. */
export function collectNodeIds(node, ids) {
  if (!node) return;
  ids.add(String(node.id));
  for (const child of (node.children || [])) collectNodeIds(child, ids);
}

/** Найти узел по ID в дереве. */
export function findNodeById(list, id) {
  for (const n of list) {
    if (String(n.id) === String(id)) return n;
    const found = findNodeById(n.children || [], id);
    if (found) return found;
  }
  return null;
}

/**
 * Создать древовидный компонент.
 *
 * @param {object} opts
 * @param {HTMLElement} opts.container — контейнер для дерева
 * @param {string} opts.scope — уникальный идентификатор для localStorage
 * @param {Array} opts.nodes — корневые узлы {id, name, icon?, children?, count?, ...}
 * @param {Function} opts.onSelect — callback при выборе узла (node) => void
 * @param {string} [opts.selectedId] — id выбранного узла
 * @param {boolean} [opts.defaultExpanded=false] — разворачивать все по умолчанию
 * @param {string} [opts.renderer='list'] — 'list' (div) или 'table'
 * @param {Array} [opts.columns] — колонки для table-рендера
 *   { id, title, render: (node) => HTMLElement|string, width? }
 * @returns {{refresh: Function, getSelected: Function, setSelected: Function, getExpanded: Function}}
 */
export function createTree(opts) {
  const {
    container, scope, nodes, onSelect, selectedId,
    defaultExpanded = false, renderer = 'list', columns = [],
  } = opts;

  const expanded = readTreeState(scope);
  if (defaultExpanded && expanded.size === 0) {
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

  // ── Список-рендерер (div) ─────────────────────────────────────────
  function renderListNodes(list, indent, parentEl) {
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
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(indent + 1));
      if (hasChildren) row.setAttribute('aria-expanded', String(isExpanded));

      // Стрелка разворота
      if (hasChildren) {
        const arrow = document.createElement('span');
        arrow.className = 'bv-tree-arrow';
        arrow.innerHTML = icon(isExpanded ? 'chevronDown' : 'chevronRight', { size: 12 });
        arrow.style.cssText = 'flex:none;width:14px;height:14px;display:inline-flex;cursor:pointer;opacity:.7;';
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
        spacer.style.cssText = 'flex:none;width:14px;';
        row.appendChild(spacer);
      }

      // Иконка типа
      const iconName = n.icon || nodeTypeIcon(n);
      const iconSpan = document.createElement('span');
      iconSpan.className = 'bv-tree-icon';
      iconSpan.style.cssText = 'flex:none;width:16px;height:16px;display:inline-flex;';
      iconSpan.innerHTML = icon(iconName, { size: 14 });
      row.appendChild(iconSpan);

      // Подпись
      const label = document.createElement('span');
      label.className = 'bv-tree-label';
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
        renderListNodes(n.children, indent + 1, parentEl);
      }
    }
  }

  // ── Таблица-рендерер (с колонками) ────────────────────────────────
  function renderTableNodes(list, indent, parentEl) {
    for (const n of list) {
      const id = String(n.id);
      const hasChildren = n.children && n.children.length > 0;
      const isExpanded = expanded.has(id);
      const isSelected = selected === id;

      const row = document.createElement('div');
      row.className = 'bv-tree-row' + (isSelected ? ' sel' : '');
      row.style.display = 'grid';
      row.style.gridTemplateColumns = '14px 16px minmax(140px,1fr) ' + columns.map(c => (c.width || 'auto') + 'px').join(' ');
      row.style.alignItems = 'center';
      row.style.gap = '4px';
      row.style.padding = '2px 6px';
      row.style.cursor = 'pointer';
      row.style.whiteSpace = 'nowrap';
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(indent + 1));
      if (hasChildren) row.setAttribute('aria-expanded', String(isExpanded));

      // Стрелка разворота
      if (hasChildren) {
        const arrow = document.createElement('span');
        arrow.className = 'bv-tree-arrow';
        arrow.innerHTML = icon(isExpanded ? 'chevronDown' : 'chevronRight', { size: 12 });
        arrow.style.cssText = 'width:14px;height:14px;display:inline-flex;cursor:pointer;opacity:.7;';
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
        spacer.style.cssText = 'width:14px;';
        row.appendChild(spacer);
      }

      // Иконка типа + отступ вложенности
      const iconWrap = document.createElement('span');
      iconWrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;';
      iconWrap.style.paddingLeft = (indent * 14) + 'px';
      const iconName = n.icon || nodeTypeIcon(n);
      const iconSpan = document.createElement('span');
      iconSpan.style.cssText = 'width:16px;height:16px;display:inline-flex;';
      iconSpan.innerHTML = icon(iconName, { size: 14 });
      iconWrap.appendChild(iconSpan);
      row.appendChild(iconWrap);

      // Колонки
      for (const col of columns) {
        const cell = document.createElement('span');
        cell.className = 'bv-tree-cell bv-tree-cell-' + col.id;
        cell.style.cssText = 'overflow:hidden;text-overflow:ellipsis;';
        const content = col.render ? col.render(n) : (n[col.id] || '');
        if (content instanceof HTMLElement) cell.appendChild(content);
        else cell.textContent = String(content ?? '');
        row.appendChild(cell);
      }

      row.addEventListener('click', (e) => {
        if (e.target.closest('button, input, select, a')) return;
        selected = id;
        if (onSelect) onSelect(n);
        refresh();
      });
      parentEl.appendChild(row);

      if (hasChildren && isExpanded) {
        renderTableNodes(n.children, indent + 1, parentEl);
      }
    }
  }

  function refresh() {
    container.innerHTML = '';
    container.setAttribute('role', 'tree');
    if (renderer === 'table') renderTableNodes(nodes || [], 0, container);
    else renderListNodes(nodes || [], 0, container);
  }

  refresh();

  return {
    refresh,
    getSelected: () => selected,
    setSelected: (id) => { selected = id != null ? String(id) : null; refresh(); },
    getExpanded: () => new Set(expanded),
  };
}
