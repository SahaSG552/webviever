// src/scripts/script-browser.js — таблица файлов скриптов (дерево + действия).
//
// Таблица (дизайн панели «Скрипты», 11.11):
//   ┌──────────────────────────┬──────┬───────┬──────┐
//   │ дерево папок и файлов    │  ★   │   ⚙   │  ▶   │
//   ├──────────────────────────┼──────┼───────┼──────┤
//   │ 📁 lib                   │      │       │      │
//   │ 📄 Фасады_мастер.js      │  ★   │   ⚙   │  ▶   │
//   └──────────────────────────┴──────┴───────┴──────┘
//
// Модуль чистый DOM: ни runtime, ни моделей — только дерево и кнопки. Так его
// можно проверять в node (linkedom) и переиспользовать в панели быстрого запуска.

import { buildTree, flattenTree } from './script-tree.js';
import { icon, iconEl } from '../ui/design/icons.js';

const CSS = `
.bv-scr-tree{width:100%;border-collapse:collapse;font:12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink, #dfe3e8)}
.bv-scr-tree th{font-weight:600;text-align:left;color:var(--bv-ink-2, #8b93a1);border-bottom:1px solid var(--bv-line, #2a2e36);padding:3px 6px}
.bv-scr-tree td{padding:2px 6px;border-bottom:1px solid var(--bv-line, #1e2229);vertical-align:middle}
.bv-scr-tree tr:hover td{background:var(--bv-bg-hover, #1b222c)}
.bv-scr-tree td.bv-scr-col-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:0;width:100%}
.bv-scr-tree td.bv-scr-col-act{width:34px;text-align:center}
.bv-scr-tree button{display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bv-ink-2, #8b93a1);cursor:pointer;font:inherit;padding:2px 4px;border-radius:var(--bv-r-xs, 4px)}
.bv-scr-tree button:hover{color:var(--bv-accent-quiet, #8fd8ff);background:var(--bv-bg-hover, #1b222c)}
.bv-scr-tree button .bv-icon{width:15px;height:15px}
.bv-scr-tree th{width:34px}
.bv-scr-tree th:first-child{width:auto}
.bv-scr-tree th .bv-icon{width:15px;height:15px;margin:0 auto}
.bv-scr-kind{display:inline-flex;color:var(--bv-ink-3, #6b7381);vertical-align:-3px;margin-right:5px}
.bv-scr-kind .bv-icon{width:15px;height:15px}
.bv-scr-tree .bv-scr-dir{color:var(--bv-warn, #e6c26a)}
.bv-scr-tree .bv-scr-file{color:var(--bv-ink, #dfe3e8)}
.bv-scr-tree .bv-scr-toggle{width:14px;display:inline-block}
.bv-scr-thead{display:flex;gap:4px;align-items:center;padding:3px 6px;flex:none}
/* ui-tree: те же колонки «Файл / ★ / ⚙ / ▶», что и в таблице-фолбэке. */
.bv-scr-cols{display:grid;grid-template-columns:minmax(0,1fr) 34px 34px 34px;align-items:center;gap:2px;padding:3px 6px;border-bottom:1px solid var(--bv-line, #2a2e36);font:600 12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink-2, #8b93a1)}
.bv-scr-cols>span{text-align:center;display:flex;justify-content:center}
.bv-scr-cols>span:first-child{justify-content:flex-start;text-align:left}
.bv-scr-cols .bv-icon{width:15px;height:15px}
.bv-scr-uitree{font:12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink, #dfe3e8);outline:none}
.bv-scr-uitree ui-tree-item,.bv-scr-uitree ui-tree-group{display:block}
.bv-scr-uitree ui-tree-item-label{display:grid;grid-template-columns:minmax(0,1fr) 34px 34px 34px;align-items:center;gap:2px;min-height:22px;padding:1px 6px;border-bottom:1px solid var(--bv-line, #1e2229);cursor:default}
.bv-scr-uitree ui-tree-item-label:hover{background:var(--bv-bg-hover, #1b222c)}
.bv-scr-uitree ui-tree-item-label:focus-visible{outline:2px solid var(--bv-accent);outline-offset:-2px}
.bv-scr-uitree .bv-scr-name{display:flex;align-items:center;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bv-scr-uitree .bv-scr-name>span:last-child{overflow:hidden;text-overflow:ellipsis}
.bv-scr-uitree ui-tree-item-indicator{display:inline-flex;align-items:center;justify-content:center;width:14px;flex:none;color:var(--bv-ink-3, #6b7381)}
.bv-scr-uitree ui-tree-item-indicator .bv-icon{width:13px;height:13px;transition:transform var(--bv-dur-1, .12s) var(--bv-ease, ease)}
.bv-scr-uitree ui-tree-item-indicator[data-expanded] .bv-icon{transform:rotate(90deg)}
.bv-scr-uitree button{display:inline-flex;align-items:center;justify-content:center;background:none;border:none;color:var(--bv-ink-2, #8b93a1);cursor:pointer;font:inherit;padding:2px 4px;border-radius:var(--bv-r-xs, 4px)}
.bv-scr-uitree button:hover{color:var(--bv-accent-quiet, #8fd8ff);background:var(--bv-bg-hover, #1b222c)}
.bv-scr-uitree button:focus-visible{outline:2px solid var(--bv-accent);outline-offset:1px}
.bv-scr-uitree button .bv-icon{width:15px;height:15px}
.bv-scr-uitree .bv-scr-actcell{display:flex;justify-content:center}
`;

/**
 * @param {object} opts
 *   document      — документ (для создания элементов);
 *   onRun(path)   — запуск скрипта;
 *   onStar(path)  — в избранное;
 *   onParams(path)— редактор параметров;
 *   onToggle(path)— свернуть/развернуть папку;
 *   isStarred(path) — помечен ли скрипт как избранный;
 * @returns объект таблицы
 */
export function createScriptBrowser(opts = {}) {
  const doc = opts.document || document;
  const collapsed = new Set();
  let files = [];
  let tree = [];

  let styleAdded = false;
  if (!styleAdded && doc.head) {
    const st = doc.createElement('style');
    st.id = 'bv-scripts-browser-style';
    st.textContent = CSS;
    doc.head.appendChild(st);
    styleAdded = true;
  }

  function el(tag, cls, text) {
    const d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }

  const table = el('table', 'bv-scr-tree');
  const thead = el('thead');
  const hrow = el('tr');
  const headings = [
    { title: 'Файл', icon: null },
    { title: 'Избранное', icon: 'bookmark' },
    { title: 'Параметры', icon: 'sliders' },
    { title: 'Запуск', icon: 'run' }
  ];
  for (const h of headings) {
    const th = el('th', null, h.icon ? '' : h.title);
    if (h.icon) th.innerHTML = icon(h.icon);
    th.title = h.title;
    if (h.icon) th.setAttribute('aria-label', h.title);
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  const tbody = el('tbody');
  table.append(thead, tbody);

  // Хеддер — как в «Структуре модели» (src/tree.js): поиск по названию и
  // развернуть/свернуть всё.
  const tools = el('div', 'bv-scr-thead');
  const search = doc.createElement('input');
  search.id = 'scrsearch';
  search.placeholder = 'Поиск...';
  search.style.cssText = 'flex:1 1 80px;min-width:60px;background:var(--bv-bg-control, #23262d);color:var(--bv-ink, #dfe3e8);border:1px solid var(--bv-line-input, #333945);border-radius:var(--bv-r-sm, 6px);padding:3px 7px;font:inherit';
  search.setAttribute('data-role', 'script-search');
  const expandBtn = el('button', null, '+');
  expandBtn.title = 'Развернуть всё';
  const collapseBtn = el('button', null, '−');
  collapseBtn.title = 'Свернуть всё';
  tools.append(search, expandBtn, collapseBtn);
  search.oninput = () => render();
  expandBtn.onclick = () => { collapsed.clear(); render(); };
  collapseBtn.onclick = () => {
    for (const n of flattenTree(tree, collapsed)) if (n.kind === 'dir') collapsed.add(n.path);
    render();
  };

  // ── вид дерева: ui-tree в браузере, таблица — фолбэк для node/linkedom ──
  // @ui-sdk/web/tree регистрируется в main.js (браузерный вход). В тестах
  // customElements нет, поэтому остаётся прежняя таблица с теми же
  // data-path/кнопками — её и проверяют.
  function uiTreeAvailable() {
    try {
      const win = doc.defaultView;
      return !!(win && win.customElements && win.customElements.get('ui-tree'));
    } catch { return false; }
  }
  const useUiTree = uiTreeAvailable();

  const cols = el('div', 'bv-scr-cols');
  cols.setAttribute('aria-hidden', 'true');
  const fileHead = el('span', null, 'Файл');
  cols.appendChild(fileHead);
  for (const h of headings.slice(1)) {
    const cell = el('span');
    cell.innerHTML = icon(h.icon);
    cell.title = h.title;
    cols.appendChild(cell);
  }

  const uiTree = el('ui-tree', 'bv-scr-uitree');
  uiTree.setAttribute('aria-label', 'Скрипты');
  uiTree.setAttribute('mode', 'none');
  uiTree.setAttribute('expand-on-press', 'true');
  let settingExpanded = false;

  /** Все папки дерева — для controlled expanded. */
  function allDirPaths(nodes) {
    const out = [];
    const walk = (list) => {
      for (const n of list || []) {
        if (n.kind !== 'dir') continue;
        out.push(n.path);
        walk(n.children);
      }
    };
    walk(nodes);
    return out;
  }

  const stop = (fn) => (e) => { if (e && e.stopPropagation) e.stopPropagation(); if (fn) fn(); };
  function actionCell(action, iconName, title, handler, pressed, extraClass) {
    const cell = el('span', 'bv-scr-actcell');
    const btn = el('button', null, '');
    btn.innerHTML = icon(iconName);
    btn.setAttribute('data-action', action);
    btn.title = title;
    btn.setAttribute('aria-label', title);
    if (pressed != null) btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    if (extraClass) btn.classList.add(...extraClass.split(' ').filter(Boolean));
    btn.onpointerdown = (e) => { if (e.stopPropagation) e.stopPropagation(); };
    btn.onmousedown = (e) => { if (e.stopPropagation) e.stopPropagation(); };
    btn.onclick = stop(handler);
    cell.appendChild(btn);
    return cell;
  }

  function buildUiNodes(nodes, depth) {
    const out = [];
    for (const n of nodes || []) {
      const item = el('ui-tree-item');
      item.setAttribute('value', n.path);
      item.dataset.path = n.path;
      item.dataset.kind = n.kind;
      const label = el('ui-tree-item-label');
      const name = el('span', 'bv-scr-name');
      name.style.paddingLeft = `${depth * 12}px`;
      if (n.kind === 'dir') {
        const ind = el('ui-tree-item-indicator');
        ind.innerHTML = icon('chevronRight');
        name.appendChild(ind);
      }
      const kindIcon = el('span', 'bv-scr-kind');
      kindIcon.innerHTML = icon(n.kind === 'dir' ? 'folder' : 'scriptFile');
      const text = el('span', n.kind === 'dir' ? 'bv-scr-dir' : 'bv-scr-file', n.name);
      name.append(kindIcon, text);
      label.appendChild(name);

      if (n.kind === 'file') {
        const starred = typeof opts.isStarred === 'function' ? opts.isStarred(n.path) : false;
        const hasParams = typeof opts.hasParams === 'function' ? opts.hasParams(n.path) : false;
        const running = typeof opts.isRunning === 'function' ? opts.isRunning(n.path) : false;
        const runTitle = running ? 'Остановить ' + n.name : 'Запустить ' + n.name;
        label.append(
          actionCell('star', starred ? 'bookmarkOn' : 'bookmark',
            starred ? 'Убрать из быстрого запуска' : 'Добавить в быстрый запуск',
            () => { if (typeof opts.onStar === 'function') opts.onStar(n.path); }, starred,
            starred ? 'is-starred' : ''),
          actionCell('params', 'sliders',
            hasParams ? 'Параметры сохранены — открыть' : 'Параметры (доступ к папкам и файлам)',
            () => { if (typeof opts.onParams === 'function') opts.onParams(n.path); }, null,
            hasParams ? 'has-params' : ''),
          actionCell('run', running ? 'stop' : 'run', runTitle,
            () => {
              if (running) { if (typeof opts.onStop === 'function') opts.onStop(n.path); }
              else if (typeof opts.onRun === 'function') opts.onRun(n.path);
            }, null, running ? 'is-running' : 'run-idle')
        );
      } else {
        label.append(el('span'), el('span'), el('span'));
      }
      item.appendChild(label);
      if (n.kind === 'dir' && n.children && n.children.length) {
        const group = el('ui-tree-group');
        group.append(...buildUiNodes(n.children, depth + 1));
        item.appendChild(group);
      }
      out.push(item);
    }
    return out;
  }

  function onExpandedChange(e) {
    if (settingExpanded) return;
    if (e && e.detail && e.detail.reason === 'imperative') return;
    const next = new Set((e && e.detail && e.detail.value) || []);
    const changed = [];
    for (const p of allDirPaths(tree)) {
      const isCollapsed = collapsed.has(p);
      if (next.has(p) && isCollapsed) { collapsed.delete(p); changed.push(p); }
      else if (!next.has(p) && !isCollapsed) { collapsed.add(p); changed.push(p); }
    }
    if (changed.length && typeof opts.onToggle === 'function') opts.onToggle(changed[0]);
  }
  if (useUiTree) uiTree.addEventListener('expandedchange', onExpandedChange);

  function renderUiTree(showTree, q) {
    uiTree.textContent = '';
    uiTree.append(...buildUiNodes(showTree, 0));
    settingExpanded = true;
    try {
      uiTree.expanded = q ? allDirPaths(showTree) : allDirPaths(tree).filter((p) => !collapsed.has(p));
    } finally { settingExpanded = false; }
  }

  const root = el('div');
  if (useUiTree) root.append(tools, cols, uiTree);
  else root.append(tools, table);

  /** Перерисовать дерево по новому списку файлов. */
  function setFiles(list) {
    files = list || [];
    tree = buildTree(files);
    render();
  }

  /** Отфильтровать дерево подстрокой поиска (путь целиком, без регистра). */
  function filteredTree(q) {
    if (!q) return tree;
    const keep = (node) => {
      const self = node.path.toLowerCase().includes(q);
      const kids = [];
      for (const c of node.children) if (keep(c)) kids.push(c);
      node.children = kids;
      return self || kids.length > 0;
    };
    const copy = JSON.parse(JSON.stringify(tree));
    keep({ path: '', children: copy });
    return copy;
  }

  function render() {
    const q = (search.value || '').trim().toLowerCase();
    const showTree = q ? filteredTree(q) : tree;
    if (useUiTree) {
      renderUiTree(showTree, q);
      return;
    }
    tbody.textContent = '';
    const useCollapsed = q ? collapsed : collapsed; // поиск раскрывает всё
    const rows = flattenTree(showTree, q ? new Set() : useCollapsed);
    for (const row of rows) {
      const tr = el('tr');
      tr.setAttribute('data-path', row.path);
      tr.setAttribute('data-kind', row.kind);

      const nameCell = el('td', 'bv-scr-col-name');
      const toggle = el('span', 'bv-scr-toggle');
      if (row.kind === 'dir') {
        const btn = el('button', null, '');
        btn.innerHTML = icon(collapsed.has(row.path) ? 'chevronRight' : 'chevronDown');
        btn.title = collapsed.has(row.path) ? 'Развернуть' : 'Свернуть';
        btn.setAttribute('aria-label', btn.title);
        btn.onclick = (e) => {
          e.stopPropagation();
          if (collapsed.has(row.path)) collapsed.delete(row.path);
          else collapsed.add(row.path);
          render();
          if (typeof opts.onToggle === 'function') opts.onToggle(row.path);
        };
        toggle.appendChild(btn);
      }
      nameCell.appendChild(toggle);
      const kindIcon = el('span', 'bv-scr-kind');
      kindIcon.innerHTML = icon(row.kind === 'dir' ? 'folder' : 'scriptFile');
      const label = el('span', row.kind === 'dir' ? 'bv-scr-dir' : 'bv-scr-file', row.name);
      label.style.paddingLeft = `${row.depth * 12}px`;
      nameCell.append(kindIcon, label);
      tr.appendChild(nameCell);

      const star = el('td', 'bv-scr-col-act');
      const param = el('td', 'bv-scr-col-act');
      const run = el('td', 'bv-scr-col-act');
      if (row.kind === 'file') {
        const starred = typeof opts.isStarred === 'function' ? opts.isStarred(row.path) : false;
        const hasParams = typeof opts.hasParams === 'function' ? opts.hasParams(row.path) : false;
        const running = typeof opts.isRunning === 'function' ? opts.isRunning(row.path) : false;
        const starBtn = el('button', null, '');
        starBtn.innerHTML = icon(starred ? 'bookmarkOn' : 'bookmark');
        starBtn.setAttribute('data-action', 'star');
        starBtn.title = starred ? 'Убрать из быстрого запуска' : 'Добавить в быстрый запуск';
        starBtn.setAttribute('aria-label', starBtn.title);
        starBtn.setAttribute('aria-pressed', starred ? 'true' : 'false');
        if (starred) starBtn.classList.add('is-starred');
        starBtn.onclick = () => { if (typeof opts.onStar === 'function') opts.onStar(row.path); };
        const paramBtn = el('button', null, '');
        paramBtn.innerHTML = icon('sliders');
        paramBtn.setAttribute('data-action', 'params');
        paramBtn.title = hasParams ? 'Параметры сохранены — открыть' : 'Параметры (доступ к папкам и файлам)';
        paramBtn.setAttribute('aria-label', paramBtn.title);
        if (hasParams) paramBtn.classList.add('has-params');
        paramBtn.onclick = () => { if (typeof opts.onParams === 'function') opts.onParams(row.path); };
        const runBtn = el('button', null, '');
        runBtn.innerHTML = icon(running ? 'stop' : 'run');
        runBtn.setAttribute('data-action', 'run');
        runBtn.title = running ? 'Остановить ' + row.name : 'Запустить ' + row.name;
        runBtn.setAttribute('aria-label', runBtn.title);
        runBtn.classList.add(running ? 'is-running' : 'run-idle');
        runBtn.onclick = () => {
          if (running) { if (typeof opts.onStop === 'function') opts.onStop(row.path); }
          else if (typeof opts.onRun === 'function') opts.onRun(row.path);
        };
        star.appendChild(starBtn);
        param.appendChild(paramBtn);
        run.appendChild(runBtn);
      }
      tr.appendChild(star);
      tr.appendChild(param);
      tr.appendChild(run);
      tbody.appendChild(tr);
    }
  }

  render();

  return {
    el: root,
    table,
    /** Новый список файлов подключённой папки. */
    setFiles,
    /** Перерисовать (после смены избранного). */
    refresh: render,
    /** Развернуть всё (после смены папки). */
    expandAll() { collapsed.clear(); render(); },
    /** Текущие строки дерева (для тестов/диагностики). */
    rows: () => flattenTree(tree, collapsed),
  };
}