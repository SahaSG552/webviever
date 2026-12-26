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
  // персистентность свёрнутых узлов
  const COLLAPSED_KEY = 'bv.tree.v1.scripts';
  function loadCollapsed() {
    try {
      const raw = localStorage.getItem(COLLAPSED_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch { return new Set(); }
  }
  function saveCollapsed() {
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed])); } catch { /* quota */ }
  }
  const collapsed = loadCollapsed();
  let files = [];
  let tree = [];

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
  search.oninput = () => {
    if (!useVirtual) { render(); return; }
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  };
  expandBtn.onclick = () => { collapsed.clear(); saveCollapsed(); render(); };
  collapseBtn.onclick = () => {
    for (const n of flattenTree(tree, collapsed)) if (n.kind === 'dir') collapsed.add(n.path);
    saveCollapsed();
    render();
  };

  // ── вид дерева ─────────────────────────────────────────────────────────
  // В настоящем браузере — виртуализированный список: в DOM живут только
  // видимые строки. 14k+ записей не должны превращаться в 14k <tr>/<ui-tree-item>.
  // В node/linkedom (тесты) остаётся таблица-фолбэк: она рендерит всё, но там
  // списки маленькие.
  function virtualAvailable() {
    try {
      const win = doc.defaultView;
      return !!(win && win.requestAnimationFrame && win.getComputedStyle);
    } catch { return false; }
  }
  const useVirtual = virtualAvailable();
  const ROW_H = 23;
  const OVERSCAN = 8;
  let rows = [];
  let scrollRaf = 0;
  let searchTimer = 0;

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

  const vlist = el('div', 'bv-scr-vlist');
  vlist.setAttribute('role', 'tree');
  vlist.setAttribute('aria-label', 'Скрипты');
  vlist.tabIndex = 0;
  const vcanvas = el('div', 'bv-scr-vcanvas');
  vlist.appendChild(vcanvas);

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

  function toggleDir(path) {
    if (collapsed.has(path)) collapsed.delete(path);
    else collapsed.add(path);
    saveCollapsed();
    render();
    if (typeof opts.onToggle === 'function') opts.onToggle(path);
  }

  function buildVirtualRow(row, index) {
    const tr = el('div', 'bv-scr-vrow');
    tr.dataset.path = row.path;
    tr.dataset.kind = row.kind;
    tr.dataset.index = String(index);
    tr.style.top = `${index * ROW_H}px`;
    tr.setAttribute('role', 'treeitem');
    tr.setAttribute('aria-level', String(row.depth + 1));
    tr.setAttribute('aria-posinset', String(index + 1));
    tr.setAttribute('aria-setsize', String(rows.length));
    if (row.kind === 'dir') tr.setAttribute('aria-expanded', String(!collapsed.has(row.path)));

    const name = el('div', 'bv-scr-vname');
    name.style.paddingLeft = `${row.depth * 12}px`;
    if (row.kind === 'dir') {
      const toggle = el('span', 'bv-scr-toggle');
      const btn = el('button', null, '');
      btn.innerHTML = icon(collapsed.has(row.path) ? 'chevronRight' : 'chevronDown');
      btn.title = collapsed.has(row.path) ? 'Развернуть' : 'Свернуть';
      btn.setAttribute('aria-label', btn.title);
      btn.onclick = (e) => { e.stopPropagation(); toggleDir(row.path); };
      toggle.appendChild(btn);
      name.appendChild(toggle);
    } else {
      name.appendChild(el('span', 'bv-scr-toggle'));
    }
    const kindIcon = el('span', 'bv-scr-kind');
    kindIcon.innerHTML = icon(row.kind === 'dir' ? 'folder' : 'scriptFile');
    const label = el('span', row.kind === 'dir' ? 'bv-scr-dir' : 'bv-scr-file', row.name);
    name.append(kindIcon, label);
    if (row.kind === 'dir') name.addEventListener('click', (e) => {
      if (!e.target.closest('button')) toggleDir(row.path);
    });
    tr.appendChild(name);

    if (row.kind === 'file') {
      const starred = typeof opts.isStarred === 'function' ? opts.isStarred(row.path) : false;
      const hasParams = typeof opts.hasParams === 'function' ? opts.hasParams(row.path) : false;
      const running = typeof opts.isRunning === 'function' ? opts.isRunning(row.path) : false;
      tr.append(
        actionCell('star', starred ? 'bookmarkOn' : 'bookmark',
          starred ? 'Убрать из быстрого запуска' : 'Добавить в быстрый запуск',
          () => { if (typeof opts.onStar === 'function') opts.onStar(row.path); }, starred,
          starred ? 'is-starred' : ''),
        actionCell('params', 'sliders',
          hasParams ? 'Параметры сохранены — открыть' : 'Параметры (доступ к папкам и файлам)',
          () => { if (typeof opts.onParams === 'function') opts.onParams(row.path); }, null,
          hasParams ? 'has-params' : ''),
        actionCell('run', running ? 'stop' : 'run',
          running ? 'Остановить ' + row.name : 'Запустить ' + row.name,
          () => {
            if (running) { if (typeof opts.onStop === 'function') opts.onStop(row.path); }
            else if (typeof opts.onRun === 'function') opts.onRun(row.path);
          }, null, running ? 'is-running' : 'run-idle')
      );
    } else {
      tr.append(el('span'), el('span'), el('span'));
    }
    return tr;
  }

  function renderVirtualWindow() {
    if (!vlist || !rows.length) { vcanvas.textContent = ''; return; }
    const viewport = vlist.clientHeight || 400;
    const start = Math.max(0, Math.floor(vlist.scrollTop / ROW_H) - OVERSCAN);
    const end = Math.min(rows.length, Math.ceil((vlist.scrollTop + viewport) / ROW_H) + OVERSCAN);
    const frag = doc.createDocumentFragment();
    for (let i = start; i < end; i++) frag.appendChild(buildVirtualRow(rows[i], i));
    vcanvas.textContent = '';
    vcanvas.appendChild(frag);
  }

  function scheduleWindowRender() {
    if (scrollRaf) return;
    const raf = doc.defaultView.requestAnimationFrame;
    scrollRaf = raf(() => { scrollRaf = 0; renderVirtualWindow(); });
  }
  if (useVirtual) {
    vlist.addEventListener('scroll', scheduleWindowRender, { passive: true });
    try {
      const RO = doc.defaultView.ResizeObserver;
      if (RO) new RO(scheduleWindowRender).observe(vlist);
    } catch (e) {}
  }

  function renderVirtual(q) {
    const showTree = q ? filteredTree(q) : tree;
    rows = flattenTree(showTree, q ? new Set() : collapsed);
    vcanvas.style.height = (rows.length * ROW_H) + 'px';
    if (q) vlist.scrollTop = 0;
    renderVirtualWindow();
  }

  const root = el('div', 'bv-scr-browser');
  if (useVirtual) root.append(tools, cols, vlist);
  else root.append(tools, table);

  /** Перерисовать дерево по новому списку файлов. */
  let collapsedInitialized = false;

  function setFiles(list) {
    files = list || [];
    tree = buildTree(files);
    // При первой загрузке (нет сохранённого стейта) — свернуть все корневые папки
    if (!collapsedInitialized) {
      collapsedInitialized = true;
      try {
        const raw = localStorage.getItem(COLLAPSED_KEY);
        if (!raw && tree.length) {
          for (const n of tree) if (n.kind === 'dir') collapsed.add(n.path);
          saveCollapsed();
        }
      } catch { /* ignore */ }
    }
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
    if (useVirtual) { renderVirtual(q); return; }

    const showTree = q ? filteredTree(q) : tree;
    tbody.textContent = '';
    const useCollapsed = q ? collapsed : collapsed; // поиск раскрывает всё
    const flat = flattenTree(showTree, q ? new Set() : useCollapsed);
    for (const row of flat) {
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
          saveCollapsed();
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
    expandAll() { collapsed.clear(); saveCollapsed(); render(); },
    /** Текущие строки дерева (для тестов/диагностики). */
    rows: () => flattenTree(tree, collapsed),
  };
}