import { icon } from './ui/design/icons.js';
import { emptyState } from './ui/design/empty.js';
import { nodeTypeIcon } from './ui/tree.js';
// tree.js — «Структура модели» как в БАЗИС (3.1)
// Колонки: Элемент|Поз.|Обозн.|Видим.|Цвет|Сб.ед.|Смета|Раскрой|ЧПУ|Докум.|Польз.
// Отступ вложенности — внутри ячейки Элемент (сетка не съезжает).
// Редактирование: имя F2/двойной клик (%s=старое), позиция — клик, флаги — клик,
// порядок — Ctrl+↑/↓, удаление — Delete/меню. Выбор: клик, Ctrl+клик, Shift — диапазон.
// Операции над структурой (сортировка, вложенность, блоки) — чистая логика в
// treeops.js, здесь только кнопки и вызов api.onTreeOp(имя, payload).
import { SORT_MODES } from './treeops.js';
import { featureCategories } from './ops/features.js';

const COLS = [
  { id: 'label', title: 'Элемент', w: 0, fixed: true },
  { id: 'artPos', title: 'Поз.', w: 52 },
  { id: 'desig', title: 'Обозн.', w: 70 },
  { id: 'color', title: 'Цвет', w: 44 },
  { id: 'asm', title: 'Сб.ед.', w: 44 },
  { id: 'estimate', title: 'Смета', w: 44 },
  { id: 'cutting', title: 'Раскрой', w: 52 },
  { id: 'cnc', title: 'ЧПУ', w: 44 },
  { id: 'docs', title: 'Докум.', w: 52 },
  { id: 'props', title: 'Польз.', w: 40 }
];

let colWidths = {};
let hiddenCols = new Set();
let selected = new Set();
let anchorUid = null;

/**
 * Типы узлов-контейнеров (слои Базиса, сборки): их содержимое можно
 * «разгруппировать» — поднять к родителю контейнера (слой 1002, сборки
 * asm/asmkit/csg). Блок (1005) разрушается отдельной операцией.
 */
const GROUP_TYPES = new Set(['layer', 'asm', 'asmkit', 'csg']);

// ── операции над структурой: состояние режима ожидания узла-приёмника ──
let pickTarget = false;   // true → следующий клик по строке выбирает приёмника
let pickBtn = null;       // кнопка «Вложение/извлечение» (подсветка режима)
let blockSeq = 0;         // авто-имя нового блока: «Блок 1», «Блок 2»…

/**
 * Фурнитура-сверление (параметрическое): узел фурнитуры, несущий только
 * записи fast.drill. Это НЕ «отверстие» и не отдельная операция: узел —
 * владелец присадки, а panel.holes с его `fast` — производные отверстия.
 * Поэтому узел остаётся в структуре и в сцене (каркас), даже если меша нет.
 */
export function isDrillFastener(c) {
  return !!c && c.type === 'fastener' && c.fast && Array.isArray(c.fast.drill)
    && c.fast.drill.length > 0 && !c.body;
}

const LAZY_TREE_THRESHOLD = 200;
function countTreeNodes(node, limit) {
  let n = 0;
  const stack = [node];
  while (stack.length) {
    const cur = stack.pop();
    for (const c of walkableChildren(cur)) {
      if (++n > limit) return n;
      if (c.children && c.children.length) stack.push(c);
    }
  }
  return n;
}
/** Обход дерева: параметрическая фурнитура — такая же сущность, как панель. */
function walkableChildren(node) {
  return (node.children || []);
}

// ── ПЕРЕТАСКИВАНИЕ В СТРУКТУРЕ (drag & drop) ───────────────────────────────
// Что перетаскивают: {kind:'node', node} | {kind:'feature', node, fid}.
let dragPayload = null;
let dragSourceLi = null;

// Выделенные обработки (features): {owner:uid, fids:['hole:0',…]} — выбираются
// строками в структуре (Ctrl/Shift — несколько строк одного узла); выделение
// объекта подсвечивает и его обработки.
let selectedFeature = null;

/** Ключ раскрытой категории обработок в наборе keepOpen. */
function featKey(owner, cat) { return 'feat:' + String(owner) + ':' + String(cat || ''); }

// персистентность колонок: скрытие/ширины переживают перезапуск
try {
  const s = JSON.parse(localStorage.getItem('bv.treecols'));
  if (s) { hiddenCols = new Set(s.hidden || []); colWidths = s.widths || {}; }
} catch (e) {}
function saveCols() {
  try { localStorage.setItem('bv.treecols', JSON.stringify({ hidden: [...hiddenCols], widths: colWidths })); } catch (e) {}
}

// персистентность раскрытости дерева: UIDs раскрытых узлов переживают перезапуск
const TREE_EXPAND_KEY = 'bv.tree.v1.model';
function loadExpandedState() {
  try {
    const raw = localStorage.getItem(TREE_EXPAND_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}
function saveExpandedState(uids) {
  try { localStorage.setItem(TREE_EXPAND_KEY, JSON.stringify([...uids])); } catch (e) {}
}

export function expandedUids(container) {
  const s = new Set();
  container.querySelectorAll('li.tnode:not(.closed)[data-uid]').forEach(li => { if (li.querySelector('ul')) s.add(li.dataset.uid); });
  // раскрытые категории обработок — отдельными ключами 'feat:<uid>:<категория>'
  container.querySelectorAll('li.tfeat-group:not(.closed)').forEach(li => {
    if (li.dataset.featOwner) s.add(featKey(li.dataset.featOwner, li.dataset.featCat));
  });
  return s;
}

function colTemplate() {
  const parts = ['minmax(140px,1fr)'];
  for (const c of COLS.slice(1)) {
    if (hiddenCols.has(c.id)) continue;
    const w = colWidths[c.id] || c.w;
    parts.push(w + 'px');
  }
  return parts.join(' ');
}

function applyCols(body) {
  body.style.setProperty('--tcols', colTemplate());
  for (const c of COLS) body.classList.toggle('hide-' + c.id, hiddenCols.has(c.id));
}

export function renderTree(root, container, api, keepOpen) {
  // Объединяем переданный keepOpen с сохранённым состоянием из localStorage
  const savedExpanded = loadExpandedState();
  const mergedKeepOpen = new Set([...(keepOpen || []), ...savedExpanded]);
  container.innerHTML = '';
  pickTarget = false;               // перерисовка дерева отменяет режим выбора приёмника
  const tools = document.createElement('div');
  tools.className = 'ttools';
  tools.style.flexWrap = 'wrap';    // кнопок стало больше — пусть переносятся, а не режутся
  tools.innerHTML =
    '<input id="tsearch" placeholder="Поиск..."/>' +
    '<button id="texpand" title="Развернуть всё">' + icon('expandAll') + '</button>' +
    '<button id="tcollapse" title="Свернуть всё">' + icon('collapseAll') + '</button>' +
    '<button id="tseldeep" title="Выделение: блок целиком (вкл) или отдельные элементы">' + icon('selectBlock') + '</button>' +
    '<button id="tfurn" title="Выделять фурнитуру вместе с панелями (по умолчанию — панель без фурнитуры)">' + icon('furniture') + '</button>' +
    '<button id="tcols" title="Видимость колонок">' + icon('columns') + '</button>' +
    '<button id="tnewblock" title="Создать блок из выделенного">' + icon('blockNew') + '</button>' +
    '<button id="texplode" title="Разрушить выделенный блок">' + icon('blockExplode') + '</button>' +
    '<button id="tsort" title="Сортировка элементов">' + icon('sort') + '</button>' +
    '<button id="tnest" title="Вложение / извлечение из вложенности">' + icon('nest') + '</button>';
  container.appendChild(tools);
  const deepBtn = tools.querySelector('#tseldeep');
  const paintDeep = () => {
    const deep = localStorage.getItem('bv.selDeep') !== '0';
    deepBtn.innerHTML = icon(deep ? 'selectBlock' : 'selectItem');
    deepBtn.classList.toggle('on', deep);
    deepBtn.title = deep ? 'Выделение: блок целиком. Клик — выделять отдельные элементы' : 'Выделение: отдельные элементы. Клик — выделять блок целиком';
  };
  paintDeep();
  deepBtn.addEventListener('click', () => {
    const deep = localStorage.getItem('bv.selDeep') !== '0';
    localStorage.setItem('bv.selDeep', deep ? '0' : '1');
    paintDeep();
    if (api.onSelMode) api.onSelMode(!deep);
  });
  const furnBtn = tools.querySelector('#tfurn');
  const paintFurn = () => {
    const on = localStorage.getItem('bv.selFurniture') === '1';
    furnBtn.classList.toggle('on', on);
    furnBtn.title = on
      ? 'Выделять фурнитуру вместе с панелями: вкл. Клик — панель без фурнитуры'
      : 'Выделять фурнитуру вместе с панелями: выкл. Клик — вместе с фурнитурой';
  };
  paintFurn();
  furnBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    const on = localStorage.getItem('bv.selFurniture') === '1';
    localStorage.setItem('bv.selFurniture', on ? '0' : '1');
    paintFurn();
    if (api.onFurnMode) api.onFurnMode(!on);
  });
  const colBtn = tools.querySelector('#tcols');
  colBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    toggleColMenu(container);
  });

  // ── операции над структурой: блоки, сортировка, вложенность ──
  tools.querySelector('#tnewblock').addEventListener('click', ev => {
    ev.stopPropagation();
    const nodes = selectedNodes(api);
    blockSeq++;
    treeOp(api, 'create-block', { name: 'Блок ' + blockSeq, nodes });
  });
  tools.querySelector('#texplode').addEventListener('click', ev => {
    ev.stopPropagation();
    const target = selectedNodes(api).find(n => n.type === 'block' || GROUP_TYPES.has(n.type));
    if (!target) { treeMsg('Разрушить можно только блок или слой — выделите его'); return; }
    treeOp(api, target.type === 'block' ? 'explode-block' : 'explode-group', { node: target });
  });
  const sortBtn = tools.querySelector('#tsort');
  sortBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    const nodes = selectedNodes(api);
    const target = nodes.length === 1 ? nodes[0] : null;  // null → дети корня модели
    showToolMenu(sortBtn, SORT_MODES.map(m => ({
      title: m.title,
      fn: () => treeOp(api, 'sort', { parent: target, mode: m.id, desc: false })
    })));
  });
  pickBtn = tools.querySelector('#tnest');
  pickBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    showToolMenu(pickBtn, [
      { title: 'Извлечь из вложенности', fn: () => doUnparent(api) },
      {
        title: 'Вложить в…', fn: () => {
          if (!selectedNodes(api).length) { treeMsg('Вложить нечего — выделите элементы'); return; }
          pickTarget = true;
          paintPickMode();
          treeMsg('Выберите узел-приёмник (Esc — отмена)');
        }
      }
    ]);
  });
  paintPickMode();
  const body = document.createElement('div');
  body.className = 'tbody';
  container.appendChild(body);
  applyCols(body);
  const hrow = document.createElement('div');
  hrow.className = 'thead trow';
  hrow.innerHTML = COLS.map(c =>
    `<span class="th c-${c.id}" data-col="${c.id}">${c.title}<span class="colgrip"></span></span>`).join('');
  body.appendChild(hrow);
  hrow.querySelectorAll('.colgrip').forEach(g => {
    g.addEventListener('mousedown', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const th = g.parentElement, id = th.dataset.col;
      const col = COLS.find(c => c.id === id);
      if (!col || col.fixed) return;
      const x0 = ev.clientX, w0 = colWidths[id] || col.w;
      const mv = e => { colWidths[id] = Math.max(28, w0 + e.clientX - x0); applyCols(body); };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); saveCols(); };
      addEventListener('mousemove', mv);
      addEventListener('mouseup', up);
    });
  });
  const ul = document.createElement('ul');
  ul.className = 'troot';
  ul.setAttribute('role', 'tree');
  ul.setAttribute('aria-label', 'Структура модели');
  ul.setAttribute('aria-multiselectable', 'true');
  body.appendChild(ul);
  const liByUid = new Map();
  container._liByUid = liByUid;
  container._treeRoot = root;
  container._treeApi = api;
  const lazy = countTreeNodes(root, LAZY_TREE_THRESHOLD) > LAZY_TREE_THRESHOLD;
  appendKids(root, ul, api, mergedKeepOpen, 0, liByUid, lazy);
  if (!ul.querySelector('li.tnode')) {
    body.appendChild(emptyState(document, {
      icon: 'structure',
      title: 'Модель пуста',
      hint: 'Откройте .b3d или .model.xml — дерево панелей, крепежа и операций появится здесь.',
    }));
  }
  syncTreeAria(body);
  tools.querySelector('#texpand').addEventListener('click', () => {
    let more = true;
    while (more) {
      more = false;
      body.querySelectorAll('li.closed').forEach(li => {
        if (li._ensureKids) { li._ensureKids(); more = true; }
        li.classList.remove('closed');
        if (li._ensureBuilt) li._ensureBuilt();
      });
    }
    syncTreeAria(body);
    saveExpandedState(expandedUids(body));
  });
  tools.querySelector('#tcollapse').addEventListener('click', () => { body.querySelectorAll('li:has(ul)').forEach(li => li.classList.add('closed')); syncTreeAria(body); saveExpandedState(expandedUids(body)); });
  tools.querySelector('#tsearch').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    if (q && container._treeRoot) {
      // Материализуем только те ленивые ветки, в которых есть совпадения
      const walkMatch = (n, path) => {
        for (const c of walkableChildren(n)) {
          const lbl = ((c.artPos || '') + ' ' + (c.name || '') + ' ' + (c.type || '') + ' ' + (c.desig || '')).toLowerCase();
          if (lbl.includes(q)) {
            for (const anc of path) {
              const ali = anc.uid != null ? liByUid.get(String(anc.uid)) : null;
              if (ali && ali._ensureKids) ali._ensureKids();
            }
          }
          if (c.children && c.children.length) {
            path.push(c);
            walkMatch(c, path);
            path.pop();
          }
        }
      };
      walkMatch(container._treeRoot, []);
    }
    body.querySelectorAll('li.tnode').forEach(li => {
      if (!q) { li.classList.remove('hidden', 'match'); return; }
      const hit = (li.dataset.label || '').toLowerCase().includes(q);
      li.classList.toggle('match', hit);
      li.classList.toggle('hidden', !hit && !li.querySelector('li.match'));
      if (hit) { let p = li.parentElement; while (p && p !== body) { if (p.tagName === 'LI') p.classList.remove('closed'); p = p.parentElement; } }
    });
  });
  body.addEventListener('keydown', e => {
    if (e.key === 'Escape' && pickTarget) {   // отмена выбора узла-приёмника
      pickTarget = false;
      paintPickMode();
      treeMsg('Отменено');
      return;
    }
    const li = e.target.closest && e.target.closest('li.tnode');
    if (!li || !li.dataset.uid) return;
    // Обработка (features): Delete — удалить её (а не узел-владелец)
    const frow = e.target.closest && e.target.closest('li.tfeat-item');
    if (frow && e.key === 'Delete') {
      e.preventDefault();
      const owner = uidToNode(api, frow.dataset.owner);
      if (api.onDeleteFeature) api.onDeleteFeature(owner, frow.dataset.fid);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = visibleTreeItems(body);
      const at = items.indexOf(li);
      const next = items[at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) next.focus({ preventScroll: false });
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const isOpen = !li.classList.contains('closed');
      const sub = li.querySelector(':scope > ul');
      if (e.key === 'ArrowRight' && sub) {
        if (!isOpen) { li.classList.remove('closed'); syncTreeAria(body); saveExpandedState(expandedUids(body)); }
        else { const first = sub.querySelector(':scope > li.tnode'); if (first) first.focus(); }
      } else if (e.key === 'ArrowLeft') {
        if (isOpen && sub) { li.classList.add('closed'); syncTreeAria(body); saveExpandedState(expandedUids(body)); }
        else { const p = li.parentElement && li.parentElement.closest('li.tnode'); if (p) p.focus(); }
      }
      return;
    }
    if (e.key === 'F2') { e.preventDefault(); startRename(li, api); }
    else if (e.key === 'Delete') { e.preventDefault(); api.onDelete(uidToNode(api, li.dataset.uid)); }
    else if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      api.onMove(uidToNode(api, li.dataset.uid), e.key === 'ArrowUp' ? -1 : 1);
    }
  });
  hideMenu();
  body.addEventListener('contextmenu', e => {
    const li = e.target.closest && e.target.closest('li.tnode');
    if (!li || !li.dataset.uid) return;
    e.preventDefault();
    showMenu(e.clientX, e.clientY, uidToNode(api, li.dataset.uid), api);
  });
  document.addEventListener('click', hideMenu);
  paintSelection(body);
  paintFeatureSel(body);
}

// ── операции над структурой: сообщения, вызов api.onTreeOp, меню ──

/** Сообщение в статусной строке (тот же приём, что в sketch-режиме). */
function treeMsg(text) {
  const h = document.getElementById('stHint');
  if (h) h.textContent = text;
}

/**
 * Единая точка вызова операции над структурой.
 * Владелец модели подключает api.onTreeOp(имяОперации, payload) и решает,
 * как применить правку (история + перерисовка). Без колбэка — понятное сообщение.
 */
function treeOp(api, name, payload) {
  if (!api || typeof api.onTreeOp !== 'function') {
    treeMsg('операция недоступна');
    return false;
  }
  try {
    api.onTreeOp(name, payload);
  } catch (e) {
    treeMsg('Операция не выполнена: ' + (e && e.message ? e.message : e));
    return false;
  }
  return true;
}

/** Выделенные узлы модели (uid из состояния дерева → узел через api.findNode). */
function selectedNodes(api) {
  const out = [];
  if (!api || typeof api.findNode !== 'function') return out;
  for (const uid of getSelected()) {
    const n = api.findNode(uid);
    if (n) out.push(n);
  }
  return out;
}

/** Извлечь выделенные узлы из вложенности (на уровень корня модели). */
function doUnparent(api) {
  const nodes = selectedNodes(api);
  if (!nodes.length) { treeMsg('Нечего извлекать — выделите элемент'); return; }
  treeOp(api, 'unparent', { nodes });
}

/** Подсветка режима «выбери узел-приёмник». */
function paintPickMode() {
  if (!pickBtn) return;
  pickBtn.classList.toggle('on', pickTarget);
  pickBtn.innerHTML = icon(pickTarget ? 'nestPick' : 'nest');
  pickBtn.title = pickTarget
    ? 'Выберите узел-приёмник (Esc — отмена)'
    : 'Вложение / извлечение из вложенности';
}

/** Выпадающее меню кнопки панели (пункты: {title, fn}). */
function showToolMenu(anchor, items) {
  hideMenu();
  const r = anchor.getBoundingClientRect();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = r.left + 'px';
  m.style.top = (r.bottom + 4) + 'px';
  for (const it of items) {
    if (!it) continue;
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.textContent = it.title;
    d.addEventListener('click', ev => { ev.stopPropagation(); hideMenu(); it.fn(); });
    m.appendChild(d);
  }
  document.body.appendChild(m);
}

function toggleColMenu(container) {
  hideMenu();
  const r = container.querySelector('#tcols').getBoundingClientRect();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = r.left + 'px';
  m.style.top = (r.bottom + 4) + 'px';
  COLS.forEach(c => {
    if (c.fixed) return;
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.innerHTML = icon(hiddenCols.has(c.id) ? 'checkbox' : 'checkboxOn') + '<span>' + c.title + '</span>';
    d.setAttribute('role', 'menuitemcheckbox');
    d.setAttribute('aria-checked', hiddenCols.has(c.id) ? 'false' : 'true');
    d.addEventListener('click', ev => {
      ev.stopPropagation();
      if (hiddenCols.has(c.id)) hiddenCols.delete(c.id); else hiddenCols.add(c.id);
      const body = container.querySelector('.tbody');
      if (body) applyCols(body);
      saveCols();
      toggleColMenu(container);
    });
    m.appendChild(d);
  });
  document.body.appendChild(m);
}

function uidToNode(api, uid) { return api.findNode ? api.findNode(uid) : { uid }; }

function check(v) { return (v === 0 || v === '0' || v === false) ? '—' : icon('check'); }

/**
 * КАТЕГОРИИ ОБРАБОТОК внутри детали — по эталону solidcraft: обработки это
 * ВЛОЖЕННЫЕ в объект сущности (пазы, выборки, скосы, скругления,
 * фрезеровка, отверстия), а не плоский список рядом с объектом.
 *
 * • группы-категории лежат В ТОМ ЖЕ списке, что и дети детали (то есть
 *   обработки — её собственные дети, и следуют за ней при перемещении);
 * • категории: каждый вид пазов в своей («Прямой паз», «Угловой паз»,
 *   «Выборка», «Скос», «Скругление», «Фрезеровка»), отверстия — по виду
 *   сверления (сквозные / лицевые / обратные / торцевые, как в 2D-редакторе);
 * • каждая категория СВОРАЧИВАЕМАЯ и свёрнута по умолчанию (иначе структура
 *   разрастается), ключ раскрытия — 'feat:<uid>:<категория>';
 * • обработку можно выделить (двусторонняя связь с таблицей обработок в
 *   панели «Свойства»), подавить, удалить и перетащить в другой узел.
 */
function appendFeatureGroups(node, ul, api, keepOpen, depth) {
  const cats = featureCategories(node);
  if (!cats.length) return;
  const owner = String(node.uid);
  for (const cat of cats) {
    const grp = document.createElement('li');
    grp.className = 'tfeat-group';
    grp.dataset.featOwner = owner;
    grp.dataset.featCat = cat.key;
    const isOpen = keepOpen.has(featKey(owner, cat.key));
    if (!isOpen) grp.classList.add('closed');

    const head = document.createElement('div');
    head.className = 'trow tfeat-head';
    head.innerHTML =
      '<span class="tc c-label"><span class="ttoggle"></span><span class="ticon"></span><span class="tlabel"></span></span>';
    // Иконка категории операций
    const catIconEl = head.querySelector('.ticon');
    if (catIconEl) {
      const catNode = { kind: cat.source === 'hole' ? 'drill' : (cat.key || 'cut'), role: cat.source };
      catIconEl.innerHTML = icon(nodeTypeIcon(catNode), { size: 14 });
    }
    head.querySelector('.c-label').style.setProperty('--d', depth);
    head.querySelector('.tlabel').textContent = cat.title + ' (' + cat.items.length + ')';

    const fl = document.createElement('ul');
    fl.className = 'tfeat';

    const ensureBuilt = () => {
      if (fl.dataset.built) return;
      fl.dataset.built = '1';
      for (const f of cat.items) {
        const fli = document.createElement('li');
        fli.className = 'tfeat-item' + (f.suppressed ? ' suppressed' : '');
        fli.dataset.owner = owner;
        fli.dataset.fid = f.id;
        fli.draggable = true;
        const row = document.createElement('div');
        row.className = 'trow';
        row.tabIndex = 0;
        // подпись строки: у отверстия имя уже содержит Ø и глубину, у паза —
        // название операции и её размеры; «· профиль» — нестандартное сечение;
        // имя профиля (pname) — если оно отличается от названия операции
        const pn = f.source === 'hole' || !f.params.profileName || f.params.profileName === f.name
          ? '' : ' · ' + f.params.profileName;
        const params = f.source === 'hole'
          ? ''
          : `${f.params.w}×${f.params.d}${f.params.ang ? ' ∠' + f.params.ang : ''}`
            + (f.params.profile ? ' · ' + (f.params.profileLib || 'профиль') : '') + pn;
        row.innerHTML =
          '<span class="tc c-label"><span class="ttoggle"></span><span class="ticon"></span><button class="teye" title="Подавить/восстановить">' + icon(f.suppressed ? 'eyeOff' : 'eye') + '</button>' +
          '<span class="tlabel"></span></span>';
        // Иконка типа операции
        const featIconEl = row.querySelector('.ticon');
        if (featIconEl) {
          const featNode = { kind: f.kind, role: f.source === 'hole' ? 'hole' : f.kind, type: f.type };
          featIconEl.innerHTML = icon(nodeTypeIcon(featNode), { size: 14 });
        }
        // Feature item — на том же уровне, что и группа (не depth + 1)
        row.querySelector('.c-label').style.setProperty('--d', depth);
        row.querySelector('.tlabel').textContent = f.name + (params ? ' (' + params + ')' : '');
        row.querySelector('.teye').addEventListener('click', ev => {
          ev.stopPropagation();
          if (api.onToggleFeature) api.onToggleFeature(node, f.id);
        });
        // ВЫДЕЛЕНИЕ ОБРАБОТКИ: двусторонняя связь с таблицей обработок в «Свойствах».
        // Ctrl/Shift — мультивыделение строк-обработок (как в БАЗИС-структуре).
        row.addEventListener('click', ev => {
          if (ev.target.closest('.teye')) return;
          ev.stopPropagation();
          const mode = (ev.ctrlKey || ev.metaKey) ? 'ctrl' : ev.shiftKey ? 'shift' : null;
          selectedFeature = { owner, fids: [String(f.id)] };
          paintFeatureSel();
          if (api.onSelectFeature) api.onSelectFeature(node, f.id, mode);
        });
        row.addEventListener('contextmenu', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          showFeatureMenu(ev.clientX, ev.clientY, node, f, api);
        });
        // ПЕРЕТАСКИВАНИЕ ОБРАБОТКИ в другой узел структуры
        fli.addEventListener('dragstart', ev => {
          ev.stopPropagation();                 // узел-владелец не должен перехватывать перетаскивание
          dragPayload = { kind: 'feature', node, fid: String(f.id) };
          ev.dataTransfer.effectAllowed = 'move';
          try { ev.dataTransfer.setData('text/plain', 'feature:' + owner + ':' + f.id); } catch (e) {}
          fli.classList.add('dragging');
        });
        fli.addEventListener('dragend', () => {
          dragPayload = null;
          fli.classList.remove('dragging');
          clearDropMarks();
        });
        fli.appendChild(row);
        fl.appendChild(fli);
      }
      paintFeatureSel(fl);
    };

    grp._ensureBuilt = ensureBuilt;
    head.querySelector('.ttoggle').addEventListener('click', ev => {
      ev.stopPropagation();
      grp.classList.toggle('closed');
      if (!grp.classList.contains('closed')) ensureBuilt();
      const treeContainer = grp.closest('.tbody') || grp.ownerDocument.body;
      saveExpandedState(expandedUids(treeContainer));
    });
    grp.appendChild(head);
    if (isOpen) ensureBuilt();
    grp.appendChild(fl);
    ul.appendChild(grp);
  }
}

/**
 * Точечное обновление групп обработок одного узла: после правки параметров
 * (глубина/диаметр), удаления (Delete) или дублирования строки-обработки в
 * структуре устаревают — имена и пересчитываются из параметров, лишние
 * уходят. Полный rerenderTree не нужен: раскрытость категорий узла
 * сохраняем (переносим 'feat:-ключи' незакрытых групп в keepOpen).
 */
export function refreshFeatureRows(container, node, api) {
  const li = node && node.uid && container.querySelector(`li[data-uid="${node.uid}"]`);
  if (!li) return;
  const sub = li.querySelector(':scope > ul');
  if (!sub) return;
  const groups = [...sub.querySelectorAll(':scope > li.tfeat-group')];
  const cats = featureCategories(node);
  if (!groups.length && !cats.length) return;
  const keepOpen = new Set();
  for (const g of groups) {
    if (!g.classList.contains('closed')) keepOpen.add(featKey(g.dataset.featOwner, g.dataset.featCat));
  }
  const rowDepth = li.querySelector(':scope > .trow .c-label');
  const depth = rowDepth ? (parseInt(rowDepth.style.getPropertyValue('--d'), 10) || 0) + 1 : 1;
  groups.forEach(g => g.remove());
  appendFeatureGroups(node, sub, api, keepOpen, depth);
  paintFeatureSel(sub);
}

/** Меню обработки: подавить/восстановить, удалить. */
function showFeatureMenu(x, y, node, f, api) {
  hideMenu();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = x + 'px';
  m.style.top = y + 'px';
  const items = [
    [f.suppressed ? 'Восстановить' : 'Подавить', () => api.onToggleFeature && api.onToggleFeature(node, f.id)],
    // дублирование — только отверстие-обработка (копия сместится на +10 мм по X)
    ...(f.source === 'hole' && api.onDuplicateFeature ? [['Дублировать', () => api.onDuplicateFeature(node, f.id)]] : []),
    ['Удалить обработку', () => api.onDeleteFeature && api.onDeleteFeature(node, f.id)],
  ];
  items.forEach(([t, fn]) => {
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.textContent = t;
    d.addEventListener('click', ev => { ev.stopPropagation(); hideMenu(); fn(); });
    m.appendChild(d);
  });
  document.body.appendChild(m);
}

function appendKids(node, ul, api, keepOpen, depth, liByUid, lazy) {
  for (const c of walkableChildren(node)) {
    const kids = c.children || [];
    const cats = featureCategories(c);           // обработки детали — её собственные дети
    const hasKids = kids.length > 0;
    const hasFeat = cats.length > 0;
    const li = document.createElement('li');
    li.className = 'tnode' + (hasKids || hasFeat ? ' haskids' : '');
    if ((hasKids || hasFeat) && !keepOpen.has(String(c.uid))) li.classList.add('closed');
    li.dataset.uid = c.uid || '';
    if (liByUid && c.uid != null) liByUid.set(String(c.uid), li);
    li.dataset.label = ((c.artPos || '') + ' ' + (c.name || '') + ' ' + (c.type || '') + ' ' + (c.desig || '')).trim();
    li.tabIndex = 0;
    li.setAttribute('role', 'treeitem');
    li.setAttribute('aria-level', String(depth + 1));
    li.setAttribute('aria-selected', selected.has(c.uid) ? 'true' : 'false');
    if (hasKids || hasFeat) li.setAttribute('aria-expanded', li.classList.contains('closed') ? 'false' : 'true');
    const row = document.createElement('div');
    row.className = 'trow';
    row.innerHTML =
      '<span class="tc c-label"><span class="ttoggle"></span><span class="ticon"></span><button class="teye" title="Видимость">' + icon('eye') + '</button><span class="tlabel"></span></span>' +
      '<span class="tc c-artPos"></span>' +
      '<span class="tc c-desig"></span>' +
      '<span class="tc c-color"></span>' +
      '<span class="tc c-asm"></span>' +
      '<span class="tc c-estimate"></span>' +
      '<span class="tc c-cutting"></span>' +
      '<span class="tc c-cnc"></span>' +
      '<span class="tc c-docs"></span>' +
      '<span class="tc c-props"></span>';
    row.querySelector('.c-label').style.setProperty('--d', depth);
    paintRow(row, c);
    row.querySelector('.ttoggle').addEventListener('click', ev => {
      ev.stopPropagation();
      if (li.classList.contains('closed') && li._ensureKids) li._ensureKids();
      li.classList.toggle('closed');
      const treeContainer = li.closest('.tbody') || li.ownerDocument.body;
      syncTreeAria(treeContainer);
      saveExpandedState(expandedUids(treeContainer));
    });
    row.addEventListener('click', ev => {
      if (ev.target.closest('input')) return;
      if (pickTarget) {                      // режим «Вложить в…»: клик выбирает приёмника
        ev.stopPropagation();
        pickTarget = false;
        paintPickMode();
        const nodes = selectedNodes(api).filter(n => n !== c);
        if (!nodes.length) { treeMsg('Вложить нечего — выделите элементы'); return; }
        treeOp(api, 'reparent', { nodes, parent: c });
        return;
      }
      if (ev.ctrlKey || ev.metaKey) {
        if (selected.has(c.uid)) selected.delete(c.uid); else selected.add(c.uid);
        anchorUid = c.uid;
      } else if (ev.shiftKey && anchorUid) {
        const sibs = [...ul.querySelectorAll(':scope > li.tnode')].map(x => x.dataset.uid);
        const a = sibs.indexOf(String(anchorUid)), b = sibs.indexOf(String(c.uid));
        if (a >= 0 && b >= 0) sibs.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(u => selected.add(u));
      } else {
        selected = new Set([c.uid]);
        anchorUid = c.uid;
      }
      api.onSelectMulti([...selected]);
      paintFeatureSel();
    });
    row.querySelector('.tlabel').addEventListener('dblclick', ev => { ev.stopPropagation(); startRename(li, api, c); });
    row.querySelector('.c-artPos').addEventListener('click', ev => { ev.stopPropagation(); selected = new Set([c.uid]); anchorUid = c.uid; api.onSelectMulti([...selected]); startPos(li, api, c); });
    ['asm', 'estimate', 'cutting', 'cnc', 'docs'].forEach(k => {
      row.querySelector('.c-' + k).addEventListener('click', ev => { ev.stopPropagation(); api.onToggleFlag(c, k); });
    });
    row.querySelector('.teye').addEventListener('click', ev => { ev.stopPropagation(); api.onToggleVis(c); });
    row.querySelector('.c-color').addEventListener('click', ev => { ev.stopPropagation(); pickColor(api, c); });
    li.appendChild(row);
    if (hasKids || hasFeat) {
      const buildSub = () => {
        if (li._kidsBuilt) return;
        li._kidsBuilt = true;
        const sub = document.createElement('ul');
        sub.setAttribute('role', 'group');
        if (hasKids) appendKids(c, sub, api, keepOpen, depth + 1, liByUid, lazy);
        // категории обработок — ВНУТРИ детали, рядом с её детьми
        appendFeatureGroups(c, sub, api, keepOpen, depth + 1);
        li.appendChild(sub);
      };
      li._ensureKids = buildSub;
      // Ленивое дерево: на больших моделях строим детей сразу только для уже раскрытых веток
      if (!lazy || !li.classList.contains('closed')) buildSub();
    }
    setupNodeDrag(li, c, api);
    ul.appendChild(li);
  }
}

export function isHidden(v) { return v === '0' || v === 0 || v === false; }

// состояние видимости: off (сам скрыт) / mix (сам видим, внутри есть скрытые) / on
export function visState(c) {
  if (isHidden(c.visible)) return 'off';
  if (!c.children || !c.children.length) return 'on';
  let h = false;
  const walk = x => { for (const k of x.children || []) { if (isHidden(k.visible)) { h = true; return; } walk(k); if (h) return; } };
  walk(c);
  return h ? 'mix' : 'on';
}

function nodeColorHex(c) {
  // цвет РЁБЕР из таблицы структуры (лица/пласти красятся материалом из БД)
  return c.edgeColor || '#000000';
}
export function tcolorHex(mc) {
  // Delphi TColor 0x00BBGGRR → css; отсутствие/0 = чёрный (как в БАЗИС)
  const v = parseInt(mc, 16);
  if (!Number.isFinite(v)) return '#000000';
  const r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255;
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function paintRow(row, c) {
  const hidden = isHidden(c.visible);
  row.classList.toggle('dim', hidden);
  // Иконка типа элемента
  const iconEl = row.querySelector('.ticon');
  if (iconEl) iconEl.innerHTML = icon(nodeTypeIcon(c), { size: 14 });
  row.querySelector('.tlabel').textContent = c.name || c.type || '?';
  row.querySelector('.c-artPos').textContent = c.artPos || '';
  row.querySelector('.c-desig').textContent = c.desig || '';
  const vst = visState(c);
  const eye = row.querySelector('.teye');
  eye.innerHTML = icon(vst === 'off' ? 'eyeOff' : vst === 'mix' ? 'eyePartial' : 'eye');
  eye.title = vst === 'mix' ? 'Видимость: частично скрыто' : 'Видимость';
  const col = row.querySelector('.c-color');
  col.textContent = '';
  const hex = nodeColorHex(c);
  const sw = document.createElement('span');
  sw.className = 'csw';
  sw.style.background = hex;
  sw.title = 'Цвет рёбер: ' + hex + ' (клик — изменить)';
  col.appendChild(sw);
  row.querySelector('.c-asm').innerHTML = (c.asmUnit === 1 || c.asmUnit === '1' || c.asmUnit === true) ? icon('check') : '—';
  row.querySelector('.c-estimate').innerHTML = check(c.estimate !== undefined ? c.estimate : 1);
  row.querySelector('.c-cutting').innerHTML = check(c.cutting !== undefined ? c.cutting : 1);
  row.querySelector('.c-cnc').innerHTML = check(c.cnc !== undefined ? c.cnc : 1);
  row.querySelector('.c-docs').innerHTML = check(c.docs !== undefined ? c.docs : 1);
  row.querySelector('.c-props').textContent = (c.props && c.props.length) ? String(c.props.length) : '';
  if (selected.has(c.uid) || selected.has(String(c.uid))) row.classList.add('sel');
}

export function refreshRow(container, c) {
  const li = c.uid && container.querySelector(`li[data-uid="${c.uid}"]`);
  if (!li) return;
  paintRow(li.querySelector('.trow'), c);
  li.dataset.label = ((c.artPos || '') + ' ' + (c.name || '') + ' ' + (c.type || '') + ' ' + (c.desig || '')).trim();
}

// bulk-обновление только видимости (глаз+dim): один проход по DOM вместо N querySelector.
// Скрытие тысяч узлов упиралось в refreshRow на каждый (60k+ запросов).
export function paintVisBulk(container, nodes) {
  let map = container._liByUid;
  if (!map) {
    map = new Map();
    container.querySelectorAll('li.tnode[data-uid]').forEach(li => map.set(li.dataset.uid, li));
  }
  for (const c of nodes) {
    if (!c) continue;
    const li = map.get(String(c.uid));
    if (!li) continue;
    const row = li.querySelector('.trow');
    if (!row) continue;
    const hidden = isHidden(c.visible);
    row.classList.toggle('dim', hidden);
    const vst = visState(c);
    const eye = row.querySelector('.teye');
    if (eye) {
      eye.innerHTML = icon(vst === 'off' ? 'eyeOff' : vst === 'mix' ? 'eyePartial' : 'eye', { size: 14 });
      eye.title = vst === 'mix' ? 'Видимость: частично скрыто' : 'Видимость';
    }
  }
}

function paintSelection(body) {
  body = body || document;
  body.querySelectorAll('.trow.sel').forEach(r => {
    r.classList.remove('sel');
    const li = r.closest('li.tnode');
    if (li) li.setAttribute('aria-selected', 'false');
  });
}

/** Синхронизировать aria-expanded у ветвей после сворачивания/разворачивания. */
function syncTreeAria(body) {
  if (!body || !body.querySelectorAll) return;
  body.querySelectorAll('li.tnode').forEach(li => {
    const has = li._ensureKids || li.querySelector(':scope > ul');
    if (has) li.setAttribute('aria-expanded', li.classList.contains('closed') ? 'false' : 'true');
  });
}

/** Видимые строки дерева — для стрелок ↑/↓ по паттерну WAI-ARIA Tree. */
function visibleTreeItems(body) {
  return [...body.querySelectorAll('li.tnode')].filter(li => !li.closest('li.closed') && !li.classList.contains('hidden'));
}

export function treeHighlight(container, uids, visible) {
  selected = new Set((uids === null || uids === undefined) ? [] : (Array.isArray(uids) ? uids : [uids]));
  if (selected.size) anchorUid = [...selected].pop();
  container.querySelectorAll('.trow.sel').forEach(r => {
    r.classList.remove('sel');
    const li = r.closest('li.tnode');
    if (li) li.setAttribute('aria-selected', 'false');
  });
  const map = container._liByUid;
  let lastLi = null;
  for (const uid of selected) {
    const k = String(uid);
    const li = map ? map.get(k) : container.querySelector(`li[data-uid="${k}"]`);
    if (li) {
      li.querySelector('.trow').classList.add('sel');
      li.setAttribute('aria-selected', 'true');
      lastLi = li;
    }
  }
  if (lastLi && selected.size <= 20) lastLi.scrollIntoView({ block: 'nearest' });
  paintFeatureSel(container);
}

export function getSelected() { return [...selected]; }

// раскрыть ветку до uid и показать строку (выбор на канвасе → виден в структуре)
export function revealUid(container, uid, opts) {
  if (uid == null) return;
  const k = String(uid);
  let li = container._liByUid ? container._liByUid.get(k) : container.querySelector(`li[data-uid="${k}"]`);
  if (!li && container._treeRoot && container._liByUid) {
    // Ленивое дерево: находим путь от корня модели до uid и материализуем только эту ветку
    const path = [];
    const findPath = (node) => {
      if (node && String(node.uid) === k) return true;
      for (const c of walkableChildren(node)) {
        path.push(c);
        if (findPath(c)) return true;
        path.pop();
      }
      return false;
    };
    if (findPath(container._treeRoot)) {
      for (const anc of path) {
        const ali = anc.uid != null ? container._liByUid.get(String(anc.uid)) : null;
        if (ali && ali._ensureKids) ali._ensureKids();
      }
      li = container._liByUid.get(k);
    }
  }
  if (!li) return;
  let p = li.parentElement;
  while (p && p !== container) {
    if (p.tagName === 'LI') p.classList.remove('closed');
    p = p.parentElement;
  }
  if (!opts || opts.scroll !== false) li.scrollIntoView({ block: 'nearest' });
}

function startRename(li, api, c) {
  c = c || uidToNode(api, li.dataset.uid);
  const lab = li.querySelector('.tlabel');
  const old = c.name || '';
  const inp = document.createElement('input');
  inp.className = 'tedit';
  inp.value = old;
  inp.replaceWith && lab.replaceWith(inp);
  inp.focus();
  inp.select();
  let closed = false; // Esc → blur не должен коммитить второй раз
  const commit = ok => {
    if (closed) return;
    closed = true;
    const nl = document.createElement('span');
    nl.className = 'tlabel';
    inp.replaceWith(nl);
    if (ok) {
      let v = inp.value;
      if (v.includes('%s')) v = v.replace(/%s/g, old);
      api.onRename(c, v);
    } else refreshRow(api.container, c);
  };
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') commit(true);
    else if (e.key === 'Escape') commit(false);
  });
  inp.addEventListener('blur', () => commit(true));
}

function startPos(li, api, c) {
  c = c || uidToNode(api, li.dataset.uid);
  const cell = li.querySelector('.c-artPos');
  const old = c.artPos || '';
  const inp = document.createElement('input');
  inp.className = 'tedit';
  inp.value = old;
  cell.textContent = '';
  cell.appendChild(inp);
  inp.focus();
  inp.select();
  let closed = false;
  const commit = ok => {
    if (closed) return;
    closed = true;
    if (ok) {
      let v = inp.value;
      if (v.includes('%s')) v = v.replace(/%s/g, old);
      api.onSetPos(c, v);
    }
    refreshRow(api.container, c);
  };
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') commit(true);
    else if (e.key === 'Escape') commit(false);
  });
  inp.addEventListener('blur', () => commit(true));
}

function hideMenu() { const m = document.getElementById('tmenu'); if (m) m.remove(); }

// ─────────────────────── ПЕРЕТАСКИВАНИЕ В СТРУКТУРЕ ───────────────────────

/** Снять маркеры места приземления (кроме except). */
function clearDropMarks(except) {
  document.querySelectorAll('#tree li.drop-in, #tree li.drop-before, #tree li.drop-after')
    .forEach(li => { if (li !== except) li.classList.remove('drop-in', 'drop-before', 'drop-after'); });
}

/**
 * Место приземления по позиции курсора в строке:
 * сверху — «перед узлом», снизу — «после узла», середина — «внутрь узла».
 */
function dropMode(ev, li) {
  const r = li.getBoundingClientRect();
  const t = (ev.clientY - r.top) / (r.height || 1);
  if (t < 0.28) return 'before';
  if (t > 0.72) return 'after';
  return 'inside';
}

/**
 * Перетаскивание элемента структуры: изменить порядок или перенести в другой
 * узел (например — деталь из одного блока в другой). Мировое положение и
 * ориентация узла при переносе сохраняются (считает модель, treeops.moveNode).
 */
function setupNodeDrag(li, c, api) {
  li.draggable = true;
  li.addEventListener('dragstart', ev => {
    if (ev.target.closest('.teye, input, .tmenu-item')) { ev.preventDefault(); return; }
    // перетаскивание обработки — это отдельная операция, узел её не перехватывает
    if (ev.target.closest('.tfeat-item')) return;
    // событие не поднимаем к ПРЕДКАМ: иначе перетаскиваемым оказался бы весь
    // родительский узел (его dragstart перезапишет, что именно тащим)
    ev.stopPropagation();
    dragPayload = { kind: 'node', node: c };
    dragSourceLi = li;
    ev.dataTransfer.effectAllowed = 'move';
    try { ev.dataTransfer.setData('text/plain', String(c.uid)); } catch (e) {}
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => {
    dragPayload = null;
    dragSourceLi = null;
    li.classList.remove('dragging');
    clearDropMarks();
  });
  li.addEventListener('dragover', ev => {
    const p = dragPayload;
    if (!p) return;
    if (p.kind === 'node') {
      if (p.node === c) return;
      // нельзя ВНУТРЬ СВОЕГО ПОТОМКА (цикл): приёмник лежит в поддереве
      // перетаскиваемого узла
      if (dragSourceLi && dragSourceLi.contains(li)) return;
    }
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const mode = p.kind === 'feature' ? 'inside' : dropMode(ev, li);
    li.classList.remove('drop-in', 'drop-before', 'drop-after');
    li.classList.add(mode === 'inside' ? 'drop-in' : mode === 'before' ? 'drop-before' : 'drop-after');
  });
  li.addEventListener('dragleave', ev => {
    if (!li.contains(ev.relatedTarget)) li.classList.remove('drop-in', 'drop-before', 'drop-after');
  });
  li.addEventListener('drop', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    const p = dragPayload;
    const mode = li.classList.contains('drop-before') ? 'before'
      : li.classList.contains('drop-after') ? 'after' : 'inside';
    clearDropMarks();
    dragPayload = null;
    dragSourceLi = null;
    if (!p) return;
    if (p.kind === 'node') {
      if (p.node === c) return;
      treeOp(api, 'move', { node: p.node, target: c, mode });
    } else if (p.kind === 'feature') {
      if (p.node === c) return;
      treeOp(api, 'move-feature', { node: p.node, fid: p.fid, target: c });
    }
  });
}

/**
 * Подсветка обработок: выделенная обработка — отдельно; обработки
 * выделенного объекта — приглушённо (выделяются вместе с объектом).
 */
export function paintFeatureSel(body) {
  const root = body || document;
  const owners = new Set([...selected].map(String));
  root.querySelectorAll('li.tfeat-item').forEach(li => {
    const own = owners.has(String(li.dataset.owner));
    li.classList.toggle('own-sel', own);
    const isSel = !!selectedFeature
      && String(selectedFeature.owner) === String(li.dataset.owner)
      && selectedFeature.fids.includes(String(li.dataset.fid));
    li.classList.toggle('sel', isSel);
  });
}

/**
 * Выделить обработки извне (из таблицы операций в «Свойствах» или из дерева).
 * fid — один идентификатор или массив («hole:0», «hole:3») — для
 * мультивыделения строк (Ctrl/Shift); null — снять.
 */
export function setSelectedFeature(owner, fid) {
  const fids = fid == null ? [] : (Array.isArray(fid) ? fid : [fid]).map(String);
  selectedFeature = owner == null || !fids.length ? null : { owner: String(owner), fids };
  paintFeatureSel();
}

// выбор цвета рёбер: нативный picker, коммит в историю при закрытии (change)
let colorInp = null, colorNode = null, colorApi = null;
function pickColor(api, c) {
  if (!api.onSetEdgeColor) return;
  if (!colorInp) {
    colorInp = document.createElement('input');
    colorInp.type = 'color';
    colorInp.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:0;height:0;left:0;top:0';
    document.body.appendChild(colorInp);
    colorInp.addEventListener('change', () => { if (colorApi && colorNode) colorApi.onSetEdgeColor(colorNode, colorInp.value); });
  }
  colorNode = c; colorApi = api;
  const cur = nodeColorHex(c);
  colorInp.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#000000';
  colorInp.click();
}

function showMenu(x, y, c, api) {
  hideMenu();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = x + 'px';
  m.style.top = y + 'px';
  const sel = getSelected().map(String);
  const multi = sel.length > 1 && sel.includes(String(c.uid));
  const isGroup = GROUP_TYPES.has(c.type);
  const items = [
    ['Переименовать', () => { const li = document.querySelector(`li[data-uid="${c.uid}"]`); if (li) startRename(li, api, c); }],
    ['Изменить позицию', () => { const li = document.querySelector(`li[data-uid="${c.uid}"]`); if (li) startPos(li, api, c); }],
    multi ? ['Скрыть выделенное (' + sel.length + ')', () => api.onToggleVis(c)]
      : [isHidden(c.visible) ? 'Показать' : 'Скрыть', () => api.onToggleVis(c)],
    multi && api.onHideUnselected ? ['Скрыть невыделенное', () => api.onHideUnselected()] : null,
    ['Показать все', () => api.onShowAll && api.onShowAll()],
    // РЕЖИМ ЧЕРТЕЖА: проекция сцены на плоскость детали по текущему повороту камеры
    c.panel && api.onPartDrawing ? ['Режим чертежа (плоскость детали)', () => api.onPartDrawing(c)] : null,
    // РЕДАКТИРОВАТЬ ЧЕРТЁЖ (2D): 2D-редактор открывается на ГРАНИ, видной по камере
    c.panel && api.onEditSketch ? ['Редактировать чертёж (2D)', () => api.onEditSketch(c)] : null,
    // ВЫРЕЗ (класс 4006): тело-вырез → паз пересекаемой панели (panel.cuts[]).
    c.type === 'groove' && c.body && api.onTreeOp ? ['Применить вырез', () => api.onTreeOp('apply-cutout', { node: c })] : null,
    // СЛОЙ/ГРУППА: разгруппировать — поднять содержимое к родителю слоя.
    isGroup ? ['Разгруппировать', () => api.onTreeOp('explode-group', { node: c })] : null,
    ['Удалить', () => api.onDelete(c)],
    ['Развернуть ветку', () => { const li = document.querySelector(`li[data-uid="${c.uid}"]`); if (li) { li.classList.remove('closed'); const tc = li.closest('.tbody'); if (tc) saveExpandedState(expandedUids(tc)); } }],
    ['Свернуть ветку', () => { const li = document.querySelector(`li[data-uid="${c.uid}"]`); if (li) { li.classList.add('closed'); const tc = li.closest('.tbody'); if (tc) saveExpandedState(expandedUids(tc)); } }]
  ];
  items.forEach(it => {
    if (!it) return;
    const [t, fn] = it;
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    d.textContent = t;
    d.addEventListener('click', ev => { ev.stopPropagation(); hideMenu(); fn(); });
    m.appendChild(d);
  });
  document.body.appendChild(m);
}
