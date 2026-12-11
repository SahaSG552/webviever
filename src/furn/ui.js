// ui.js — модальное окно каталога параметрической фурнитуры Базиса.
//
// Окно показывает: дерево групп → список позиций с поиском → параметры позиции
// (толщины, шаги, отступы, плоскости) → таблицу «длина → количество фурнитуры» →
// список «схем крепежа» с их параметрами. Результат — выбранная позиция/схема
// с отредактированными параметрами.
//
// Модуль самодостаточный: каталог передаёт вызывающий код
// (в приложении — await loadFurniture() из ./catalog.js).

import {
  groupTree, searchFasteners, fastenerById, fastenerTitle, fastenerArticle,
  tableFor, schemesFor, schemeByName, groupNameOf, schemePositions, roleOf, roleTitle,
  fastenerByKey, resetFurnitureCache, groupSections,
} from './catalog.js';
import { buildInfo, freshInfo } from './info.js';
import { loadFurnitureMeshes, meshForFurnitureName } from './meshes.js';
import { FurniturePreview, previewSource, previewModel } from './preview.js';
import { saveFurniture, deleteFurniture, newFurniture } from '../catalog/local.js';
import { hingeSpec, hingeDrilling, isHinge, applyHingeDims } from './hinge.js';

// Поля параметров в порядке показа + подписи (как в Базисе).
const PARAM_FIELDS = [
  ['Thick1', 'Толщина 1, мм'],
  ['Thick2', 'Толщина 2, мм'],
  ['HingeOffset', 'Отступ петли, мм'],
  ['PrimStep', 'Основной шаг, мм'],
  ['AdditStep', 'Доп. шаг, мм'],
  ['StartIndent', 'Нач. отступ, мм'],
  ['EndIndent', 'Кон. отступ, мм'],
  ['MinWidth', 'Мин. ширина, мм'],
  ['MinLength', 'Мин. длина, мм'],
];

// Поля формы сверления в плоскости (панели 1/2). Порядок — как в Базисе.
const FORM_FIELDS = [
  ['x', 'X, мм'], ['y', 'Y, мм'], ['z', 'Z, мм'],
  ['d', 'Ø, мм'], ['depth', 'Глубина, мм'],
  ['d1', 'Ø1, мм'], ['d2', 'Ø2, мм'],
  ['h1', 'Глубина 1, мм'], ['h2', 'Глубина 2, мм'],
];

// Поля петли: чашка (фасад) и ответная планка (боковина). Порядок — от
// геометрии к привязке: диаметр → глубина → отступ/межцентровое.
const HINGE_FIELDS = [
  ['cup', 'd', 'Чашка: Ø, мм'],
  ['cup', 'depth', 'Чашка: глубина, мм'],
  ['cup', 'edge', 'Чашка: от кромки фасада, мм'],
  ['plate', 'd', 'Планка: Ø отверстия, мм'],
  ['plate', 'depth', 'Планка: глубина, мм'],
  ['plate', 'spacing', 'Планка: межцентровое, мм'],
  ['plate', 'edge', 'Планка: от кромки боковины, мм'],
  ['pilot', 'd', 'Монтаж: Ø, мм'],
  ['pilot', 'depth', 'Монтаж: глубина, мм'],
];

const CSS = `
.bv-furn{position:fixed;inset:0;z-index:520;display:flex;align-items:center;justify-content:center;
  background:var(--bv-overlay);font:12px var(--bv-font-ui);color:var(--bv-ink)}
.bv-furn-box{width:min(1460px,97vw);height:min(820px,94vh);display:flex;flex-direction:column;
  background:var(--bv-bg-panel);border:1px solid var(--bv-line-strong);border-radius:10px;
  box-shadow:var(--bv-shadow-3);overflow:hidden}
.bv-furn-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;
  font-weight:600;border-bottom:1px solid var(--bv-line-strong)}
.bv-furn-head .bv-furn-sub{font-weight:400;color:var(--bv-ink-3);font-size:11px}
.bv-furn-x{background:none;border:none;color:var(--bv-ink-3);font-size:18px;cursor:pointer;line-height:1}
.bv-furn-x:hover{color:var(--bv-ink)}
.bv-furn-body{flex:1;display:flex;min-height:0}
.bv-furn-col{display:flex;flex-direction:column;min-height:0}
.bv-furn-tree{width:300px;flex:none;border-right:1px solid var(--bv-line-strong);overflow:auto;padding:6px 6px}
.bv-furn-mid{flex:1;min-width:220px;border-right:1px solid var(--bv-line-strong)}
.bv-furn-right{width:520px;flex:none;overflow:auto;padding:10px 14px}
.bv-furn-node{display:flex;align-items:flex-start;gap:6px;padding:5px 8px;border-radius:5px;cursor:pointer;
  color:var(--bv-ink-3);line-height:1.3}
.bv-furn-node:hover{background:var(--bv-bg-sunken);color:var(--bv-ink)}
.bv-furn-node.sel{background:var(--bv-accent-weak);color:var(--bv-ink)}
.bv-furn-node.child{padding-left:24px}
.bv-furn-name{flex:1;min-width:0;overflow-wrap:anywhere}
.bv-furn-node .bv-furn-cnt{flex:none;opacity:.6;margin-left:auto}
.bv-furn-section{display:flex;align-items:center;gap:6px;margin-top:8px;padding:6px 8px 5px;
  border-top:1px solid var(--bv-line);color:var(--bv-ink-2);font-weight:600;cursor:pointer;user-select:none}
.bv-furn-section:first-child{border-top:none;margin-top:0}
.bv-furn-section:hover{color:var(--bv-ink)}
.bv-furn-section .bv-furn-cnt{margin-left:auto;font-weight:400;opacity:.6}
.bv-furn-section svg{flex:none;opacity:.7}
.bv-furn-tools{padding:8px;border-bottom:1px solid var(--bv-line-strong)}
.bv-furn-tools input,.bv-furn-tools select,.bv-furn-right input,.bv-furn-right select{
  background:var(--bv-bg-sunken);color:inherit;border:1px solid var(--bv-line-strong);
  border-radius:6px;padding:4px 7px;font:inherit;width:100%}
.bv-furn-tools input[type=number]{width:96px}
.bv-furn-tools .bv-furn-filter{display:flex;gap:6px;margin-top:6px}
.bv-furn-tools .bv-furn-filter select{flex:1}
.bv-furn-info .bv-furn-kv{display:grid;grid-template-columns:92px 1fr;gap:3px 8px;margin:4px 0}
.bv-furn-info .bv-furn-kv b{font-weight:500;color:var(--bv-ink-3)}
.bv-furn-info ol,.bv-furn-info ul{margin:4px 0 0 16px;padding:0}
.bv-furn-info li{margin:2px 0;line-height:1.45}
.bv-furn-badge{display:inline-block;padding:0 5px;border:1px solid var(--bv-line-strong);
  border-radius:4px;font-size:10px;line-height:16px;color:var(--bv-ink-3);margin-left:4px}
.bv-furn-check{color:var(--bv-warn)}
.bv-furn-list{flex:1;overflow:auto;padding:4px 6px}
.bv-furn-row{padding:5px 8px;border-radius:6px;cursor:pointer}
.bv-furn-row:hover{background:var(--bv-bg-sunken)}
.bv-furn-row.sel{background:var(--bv-accent-weak)}
.bv-furn-row .bv-furn-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-furn-row .bv-furn-a{color:var(--bv-ink-3);font-size:11px;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
.bv-furn-empty{color:var(--bv-ink-3);padding:14px;text-align:center}
.bv-furn-sec{margin:0 0 10px}
.bv-furn-sec h4{margin:0 0 6px;font-size:11px;font-weight:600;text-transform:uppercase;
  letter-spacing:.04em;color:var(--bv-ink-3)}
.bv-furn-fields{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px}
.bv-furn-field{display:flex;flex-direction:column;gap:2px}
.bv-furn-field label{font-size:10px;color:var(--bv-ink-3)}
.bv-furn-field input{width:100%}
.bv-furn-field.wide{grid-column:1/-1}
.bv-furn-sub{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;padding:6px;
  border:1px solid var(--bv-line-strong);border-radius:6px;margin-top:4px}
.bv-furn-sub .bv-furn-field label{font-size:10px}
.bv-furn-tbl{max-height:190px;overflow:auto;border:1px solid var(--bv-line-strong);border-radius:6px}
.bv-furn-tbl table{width:100%;border-collapse:collapse}
.bv-furn-tbl th,.bv-furn-tbl td{padding:3px 8px;text-align:right;font-weight:400;
  border-bottom:1px solid var(--bv-line-strong)}
.bv-furn-tbl th{position:sticky;top:0;background:var(--bv-bg-panel);color:var(--bv-ink-3);font-size:10px}
.bv-furn-tbl tr.cur{background:var(--bv-accent-weak);color:var(--bv-ink)}
.bv-furn-note{font-size:11px;color:var(--bv-ink-3);margin-top:6px;line-height:1.5}
.bv-furn-foot{display:flex;align-items:center;gap:10px;padding:9px 14px;
  border-top:1px solid var(--bv-line-strong)}
.bv-furn-status{flex:1;color:var(--bv-ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-furn-foot button{background:var(--bv-bg-sunken);color:inherit;
  border:1px solid var(--bv-line-strong);border-radius:6px;padding:6px 16px;cursor:pointer;font:inherit}
.bv-furn-foot button:hover{border-color:var(--bv-accent)}
.bv-furn-foot button.primary{background:var(--bv-accent);border-color:transparent;color:var(--bv-accent-ink)}
.bv-furn-foot button:disabled{opacity:.4;cursor:default}
.bv-furn-preview{flex:none}
.bv-furn-right>*{flex:none}
.bv-prev{border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);margin-bottom:10px;background:var(--bv-bg-sunken);overflow:hidden}
.bv-prev-tabs{display:flex;align-items:center;gap:2px;padding:4px 6px;border-bottom:1px solid var(--bv-line)}
.bv-prev-tabs button{background:none;border:1px solid transparent;color:var(--bv-ink-3);border-radius:var(--bv-r-xs);padding:2px 9px;font:inherit;cursor:pointer}
.bv-prev-tabs button.on{color:var(--bv-ink);border-color:var(--bv-line-strong);background:var(--bv-bg-active)}
.bv-prev-hint{margin-left:auto;color:var(--bv-ink-4);font-size:var(--bv-fs-xs)}
.bv-prev-stage{position:relative;height:260px;min-height:180px}
.bv-prev-2d,.bv-prev-3d{position:absolute;inset:0;width:100%;height:100%}
.bv-prev-webgl{display:block;width:100%;height:100%}
.bv-furn-edit{border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);padding:7px;margin-bottom:8px;display:grid;grid-template-columns:1fr 1fr;gap:5px 8px}
.bv-furn-edit .wide{grid-column:1/-1}
.bv-furn-btnrow{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}
.bv-furn-btnrow button{background:var(--bv-bg-control);border:1px solid var(--bv-line-strong);color:var(--bv-ink-2);border-radius:var(--bv-r-xs);padding:3px 8px;font:inherit;cursor:pointer}
.bv-furn-btnrow button:hover{color:var(--bv-ink);border-color:var(--bv-accent)}
.bv-furn-plane-head{display:flex;align-items:center;gap:7px;margin:8px 0 4px;padding-top:6px;border-top:1px solid var(--bv-line)}
.bv-furn-plane-head b{font-weight:600}
.bv-furn-plane-head .bv-furn-cnt{margin-left:auto;color:var(--bv-ink-3)}
.bv-furn-form{border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);padding:6px;margin:4px 0;background:var(--bv-bg-sunken)}
.bv-furn-form-head{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--bv-ink-3);margin-bottom:4px}
.bv-furn-form-head button{margin-left:auto;background:none;border:none;color:var(--bv-ink-3);cursor:pointer;padding:0 3px}
.bv-furn-form-head button:hover{color:var(--bv-warn)}
.bv-furn-form-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px}
.bv-furn-form-grid .bv-furn-field label{font-size:10px}
.bv-furn-form-grid input:disabled{opacity:.8}
.bv-furn-dirty{color:var(--bv-warn)}
`;


let styleAdded = false;
function ensureStyle() {
  if (styleAdded) return;
  styleAdded = true;
  const st = document.createElement('style');
  st.id = 'bv-furn-style';
  st.textContent = CSS;
  document.head.appendChild(st);
}

function el(tag, cls, text) {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (text != null) d.textContent = String(text);
  return d;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

import { icon } from '../ui/design/icons.js';

/**
 * Открыть модальное окно каталога фурнитуры.
 * @param {object} opts
 *   catalog — каталог (см. catalog.js)
 *   container — куда вставить окно (по умолчанию document.body)
 *   title — заголовок окна
 *   initial — {fastenerId, schemeName, length, params} — предварительный выбор
 * @returns {Promise<object|null>} выбор или null при отмене
 */
export function openFurnitureModal(opts = {}) {
  ensureStyle();
  const cat = opts.catalog || { groups: [], schemes: [] };
  const host = opts.container || document.body;
  const initial = opts.initial || {};

  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      try { preview?.dispose(); } catch { /* WebGL уже мог быть потерян */ }
      wrap.remove();
      resolve(val);
    };

    const editMode = opts.mode === 'edit';
    const state = {
      groupId: '',
      query: '',
      role: '',
      fastener: null,
      scheme: null,
      params: {},
      table: [],
      drilling: { panel1: [], panel2: [] },
      hinge: null,
      length: null,
      group: '',
      collapsed: {},
    };
    let countNoteEl = null;   // строка «количество фурнитуры» (обновляется из таблицы)
    let preview = null;
    let meshes = null;
    loadFurnitureMeshes().then(m => { meshes = m; syncPreview(); }).catch(() => {});

    const wrap = el('div', 'bv-furn');
    const box = el('div', 'bv-furn-box');
    wrap.appendChild(box);

    const head = el('div', 'bv-furn-head');
    const headTitle = el('span', null, opts.title || 'Каталог фурнитуры');
    const headSub = el('span', 'bv-furn-sub', '');
    head.appendChild(headTitle);
    head.appendChild(headSub);
    const xBtn = el('button', 'bv-furn-x', '');
    xBtn.innerHTML = icon('close', { size: 14 });
    xBtn.title = 'Закрыть';
    head.appendChild(xBtn);
    box.appendChild(head);

    const body = el('div', 'bv-furn-body');
    const treeCol = el('div', 'bv-furn-col bv-furn-tree');
    const midCol = el('div', 'bv-furn-col bv-furn-mid');
    const rightCol = el('div', 'bv-furn-col bv-furn-right');
    body.appendChild(treeCol);
    body.appendChild(midCol);
    body.appendChild(rightCol);
    box.appendChild(body);

    const foot = el('div', 'bv-furn-foot');
    const status = el('span', 'bv-furn-status', '');
    const cancelBtn = el('button', null, 'Отмена');
    const applyBtn = el('button', 'primary', editMode ? 'Сохранить' : 'Применить');
    foot.appendChild(status);
    foot.appendChild(cancelBtn);
    foot.appendChild(applyBtn);
    box.appendChild(foot);

    // ── левая колонка: дерево групп ────────────────────────────────────────
    function renderTree() {
      treeCol.innerHTML = '';
      const sections = groupSections(cat);
      const allCount = sections.find(x => x.kind === 'all')?.count || 0;
      const all = el('div', 'bv-furn-node' + (state.groupId === '' ? ' sel' : ''));
      all.appendChild(el('span', 'bv-furn-name', 'Все группы'));
      all.appendChild(el('span', 'bv-furn-cnt', String(allCount)));
      all.title = 'Все позиции каталога — ' + allCount;
      all.addEventListener('click', () => { state.groupId = ''; renderTree(); renderList(); });
      treeCol.appendChild(all);

      const groupNode = (g, child) => {
        const n = el('div', 'bv-furn-node' + (state.groupId === g.id ? ' sel' : '') + (child ? ' child' : ''));
        n.appendChild(el('span', 'bv-furn-name', g.name || '(без имени)'));
        n.appendChild(el('span', 'bv-furn-cnt', String(g.count)));
        n.title = (g.name || '') + ' — ' + g.count + ' поз.';
        n.addEventListener('click', () => { state.groupId = g.id; renderTree(); renderList(); });
        treeCol.appendChild(n);
      };

      for (const sec of sections) {
        if (sec.kind === 'all') continue;
        const collapsed = !!state.collapsed[sec.id];
        const head = el('div', 'bv-furn-section');
        head.innerHTML = icon(collapsed ? 'chevronRight' : 'chevronDown', { size: 12 });
        head.appendChild(el('span', 'bv-furn-name', sec.name));
        head.appendChild(el('span', 'bv-furn-cnt', String(sec.count)));
        head.title = sec.name + ' — ' + sec.count + ' поз.';
        head.addEventListener('click', () => {
          state.collapsed[sec.id] = !collapsed;
          renderTree();
        });
        treeCol.appendChild(head);
        if (collapsed) continue;
        for (const g of sec.groups) groupNode(g, true);
      }
      if (!sections.length || !allCount) {
        treeCol.appendChild(el('div', 'bv-furn-empty', 'Каталог не загружен'));
      }
    }

    // ── средняя колонка: поиск и список позиций ────────────────────────────
    const tools = el('div', 'bv-furn-tools');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Поиск: имя или артикул…';
    search.value = state.query;
    search.addEventListener('input', () => { state.query = search.value; renderList(); });
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = midCol.querySelector('.bv-furn-row');
      if (first) first.click();
    });
    tools.appendChild(search);
    const filterRow = el('div', 'bv-furn-filter');
    const roleSel = el('select');
    roleSel.title = 'Фильтр по роли';
    const optAll = el('option', null, 'Все роли');
    optAll.value = '';
    roleSel.appendChild(optAll);
    const roleSet = new Map();
    for (const g of cat.groups || []) {
      for (const f of g.fasteners || []) if (f.role && !roleSet.has(f.role)) roleSet.set(f.role, roleTitle(f.role));
    }
    for (const [r, title] of [...roleSet].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'ru'))) {
      const o = el('option', null, title);
      o.value = r;
      roleSel.appendChild(o);
    }
    roleSel.addEventListener('change', () => { state.role = roleSel.value; renderList(); });
    filterRow.appendChild(roleSel);
    tools.appendChild(filterRow);
    midCol.appendChild(tools);

    const list = el('div', 'bv-furn-list');
    midCol.appendChild(list);

    function renderList() {
      list.innerHTML = '';
      let rows = searchFasteners(cat, state.query, state.groupId);
      if (state.role) rows = rows.filter(f => f.role === state.role);
      if (!rows.length) {
        list.appendChild(el('div', 'bv-furn-empty', 'Ничего не найдено'));
        return;
      }
      for (const f of rows) {
        const r = el('div', 'bv-furn-row' + (state.fastener && state.fastener.id === f.id ? ' sel' : ''));
        r.appendChild(el('div', 'bv-furn-t', fastenerTitle(f) || '(без имени)'));
        const art = fastenerArticle(f);
        if (art) r.appendChild(el('div', 'bv-furn-a', art));
        r.appendChild(el('div', 'bv-furn-a', 'Роль: ' + roleTitle(f.role)));
        r.title = (f.name || '') + '\n' + (groupNameOf(cat, f.id) || '');
        r.addEventListener('click', () => selectFastener(f));
        list.appendChild(r);
      }
    }

    // ── выбор позиции / схемы ──────────────────────────────────────────────
    function selectFastener(f) {
      state.fastener = clone(f);
      state.scheme = null;
      state.params = clone(f.params) || {};
      state.table = clone(f.table) || [];
      state.hinge = isHinge(f) ? clone(f.info && f.info.hinge || hingeSpec(f)) : null;
      state.drilling = state.hinge ? hingeDrilling(state.hinge) : drillingOf(f);
      state.length = defaultLength(f);
      state.group = groupIdOf(f.id);
      renderList();
      renderRight();
    }

    function selectScheme(s) {
      state.scheme = s;
      state.params = clone(s.params) || {};
      state.table = clone(s.table) || [];
      state.hinge = null;
      state.drilling = drillingOf(s);
      const d = defaultLength(s);
      state.length = d;
      renderRight();
    }

    function groupIdOf(id) {
      for (const g of cat.groups || []) {
        if ((g.fasteners || []).some(x => String(x.id) === String(id))) return String(g.id);
      }
      return '';
    }

    function drillingOf(src) {
      const d = (src && src.info && src.info.drilling) || {};
      const copy = (list) => (Array.isArray(list) ? list.map(f => ({
        d: f.d, depth: f.depth, d1: f.d1, d2: f.d2, h: f.h, h1: f.h1, h2: f.h2,
        x: f.x, y: f.y,
      })) : []);
      return { panel1: copy(d.panel1), panel2: copy(d.panel2) };
    }

    /** Длина по умолчанию — первая строка таблицы с числом фурнитуры. */
    function defaultLength(src) {
      const t = (src && src.table) || [];
      const row = t.find(r => r && typeof r.length === 'number' && typeof r.furnCount === 'number');
      if (row) return row.length;
      const first = t.find(r => r && typeof r.length === 'number');
      return first ? first.length : null;
    }

    function activeSource() {
      return state.scheme || state.fastener;
    }

    /** Паспорт фурнитуры для человека/агента: смысл, монтаж, формы, проверки. */
    function renderInfoCard(src) {
      let info = src && src.info;
      // Паспорт пересобираем из актуальных данных: в опубликованном JSON он
      // мог быть сгенерирован старой версией (например, у петли ещё не было
      // форм из dims). Ошибка генерации не должна ломать карточку.
      try { info = freshInfo(src, { groupName: groupNameOf(cat, src.id) }) || info; } catch { /* старый info */ }
      const sec = el('div', 'bv-furn-sec bv-furn-info');
      sec.appendChild(el('h4', null, 'Паспорт фурнитуры'));
      if (!info) {
        sec.appendChild(el('div', 'bv-furn-note', 'Паспорт info отсутствует в каталоге (пересоберите public/furniture.json).'));
        rightCol.appendChild(sec);
        return;
      }
      const m = info.meaning || {};
      const mount = info.mount || {};
      sec.appendChild(el('div', 'bv-furn-note', m.summary || 'Назначение не определено.'));
      const kv = el('div', 'bv-furn-kv');
      const addKv = (k, v) => {
        if (v == null || v === '') return;
        kv.appendChild(el('b', null, k));
        kv.appendChild(el('span', null, String(v)));
      };
      addKv('Роль', roleTitle(info.role));
      addKv('Назначение', m.purpose);
      addKv('Стык', m.joint);
      addKv('Монтаж', mount.fastType + (mount.panels ? ' · ' + mount.panels + ' панел.' : ''));
      addKv('Базирование', (mount.datumModes || []).join(', '));
      addKv('Источник', info.drilling && info.drilling.source);
      addKv('Достоверность', info.confidence);
      sec.appendChild(kv);
      if (info.install && info.install.length) {
        sec.appendChild(el('div', 'bv-furn-note', 'Порядок установки:'));
        const ol = el('ol');
        for (const t of info.install) ol.appendChild(el('li', null, t));
        sec.appendChild(ol);
      }
      if (info.checks && info.checks.length) {
        sec.appendChild(el('div', 'bv-furn-note', 'Проверки:'));
        const ul = el('ul');
        for (const c of info.checks) {
          const li = el('li', c.level === 'error' ? 'bv-furn-check' : null, c.text);
          ul.appendChild(li);
        }
        sec.appendChild(ul);
      }
      const dr = info.drilling || {};
      const n1 = (dr.panel1 || []).length, n2 = (dr.panel2 || []).length;
      if (n1 || n2) {
        sec.appendChild(el('div', 'bv-furn-note',
          'Формы сверления: ' + n1 + ' на панели 1, ' + n2 + ' на панели 2 (мм)'));
      }
      rightCol.appendChild(sec);
    }

    /**
     * Петля: чашка + ответная планка. Это не дубль Plane1/Plane2 — у петель
     * их нет, формы лежат в dims. Правки пишутся в dims при сохранении.
     */
    function renderHingeCard(src) {
      if (!state.hinge || !isHinge(src)) return;
      const sec = el('div', 'bv-furn-sec');
      sec.appendChild(el('h4', null, 'Петля: чашка и ответная планка'));
      sec.appendChild(el('div', 'bv-furn-note',
        '3D: чашка входит в пласть фасада, планка ставится на перпендикулярную боковину. '
        + 'Позиции — от кромок; диаметр и глубина — в мм.'));
      const grid = el('div', 'bv-furn-fields');
      for (const [group, key, label] of HINGE_FIELDS) {
        const obj = state.hinge[group] || (state.hinge[group] = {});
        const field = el('div', 'bv-furn-field');
        field.appendChild(el('label', null, label));
        const inp = el('input');
        inp.type = 'number';
        inp.step = 'any';
        const val = obj[key];
        inp.value = val == null ? '' : String(val);
        inp.placeholder = '0';
        inp.disabled = !editMode;
        inp.addEventListener('input', () => {
          const v = inp.value === '' ? 0 : Number(inp.value);
          if (!Number.isFinite(v)) return;
          obj[key] = v;
          state.hinge[group] = obj;
          state.drilling = hingeDrilling(state.hinge);
          state.dirty = true;
          syncPreview();
        });
        field.appendChild(inp);
        grid.appendChild(field);
      }
      sec.appendChild(grid);
      rightCol.appendChild(sec);
    }

    // ── живой предпросмотр ────────────────────────────────────────────────
    function ensurePreview() {
      try { preview?.dispose(); } catch { /* ignore */ }
      const host = el('div', 'bv-furn-preview');
      rightCol.appendChild(host);
      preview = new FurniturePreview();
      preview.mount(host);
      return preview;
    }

    function syncPreview() {
      if (!preview) return;
      const src = activeSource();
      if (!src) return;
      const working = previewSource(src, state.params, state.table, state.drilling, state.hinge);
      const mesh = editMode ? null : meshForFurnitureName(cat, meshes, src.name || '');
      const model = previewModel(working, { length: state.length, mesh });
      preview.update(model, mesh);
    }

    function renderEditCard(src) {
      const f = state.fastener;
      if (!f || state.scheme) {
        const n = el('div', 'bv-furn-note', state.scheme ? 'Схемы редактируются в исходном файле; здесь меняйте позиции.' : 'Выберите позицию.');
        rightCol.appendChild(n);
        return;
      }
      const sec = el('div', 'bv-furn-sec');
      sec.appendChild(el('h4', null, 'Карточка позиции'));
      const box = el('div', 'bv-furn-edit');
      const addField = (label, value, onInput, wide) => {
        const lab = el('label', 'bv-furn-field' + (wide ? ' wide' : ''));
        lab.appendChild(el('span', null, label));
        const inp = el('input');
        inp.value = value == null ? '' : String(value);
        inp.addEventListener('input', () => { onInput(inp.value); state.dirty = true; });
        lab.appendChild(inp);
        box.appendChild(lab);
        return inp;
      };
      const title = fastenerTitle(f);
      const article = fastenerArticle(f);
      let titleVal = title, articleVal = article;
      addField('Наименование', title, v => {
        titleVal = v;
        f.name = v + (articleVal ? String.fromCharCode(13) + articleVal : '');
      }, true);
      addField('Артикул', article, v => {
        articleVal = v;
        f.name = (titleVal || '') + (v ? String.fromCharCode(13) + v : '');
      });
      const groupSel = el('select');
      for (const g of groupTree(cat)) {
        const o = el('option', null, g.name || '(без имени)'); o.value = String(g.id);
        groupSel.appendChild(o);
      }
      if (state.group) groupSel.value = state.group;
      groupSel.addEventListener('change', () => { state.group = groupSel.value; state.dirty = true; });
      const gl = el('label', 'bv-furn-field');
      gl.appendChild(el('span', null, 'Группа'));
      gl.appendChild(groupSel);
      box.appendChild(gl);
      addField('Класс', f.class, v => { f.class = v === '' ? null : Number(v); f.role = roleOf(f, groupNameOf(cat, f.id)); });
      addField('Type', f.type, v => { f.type = v === '' ? null : Number(v); });
      addField('Ключ', f.key || '', () => {}, true);
      sec.appendChild(box);
      const row = el('div', 'bv-furn-btnrow');
      const bNew = el('button', null, '+ Новая');
      const bDup = el('button', null, 'Дублировать');
      const bDel = el('button', null, 'Удалить');
      bNew.addEventListener('click', () => {
        state.fastener = newFurniture({ class: 1, type: null });
        state.fastener.name = 'Новая фурнитура';
        state.params = {};
        state.table = [];
        state.hinge = null;
        state.drilling = { panel1: [], panel2: [] };
        state.length = 300;
        state.scheme = null;
        state.dirty = true;
        renderList();
        renderRight();
      });
      bDup.addEventListener('click', () => {
        const copy = clone(f);
        copy.key = null; copy.id = null;
        copy.name = (fastenerTitle(f) || 'Фурнитура') + ' (копия)' + (fastenerArticle(f) ? String.fromCharCode(13) + fastenerArticle(f) : '');
        state.fastener = newFurniture({ ...copy, key: undefined, id: undefined });
        state.params = clone(state.params);
        state.table = clone(state.table);
        state.drilling = clone(state.drilling);
        state.dirty = true;
        renderList();
        renderRight();
      });
      bDel.addEventListener('click', () => {
        const key = f.key || f.id;
        if (!key) return;
        if (!confirm('Удалить «' + (fastenerTitle(f) || '') + '» из локального каталога?')) return;
        deleteFurniture(key, String(key).startsWith('f_'));
        for (const g of cat.groups || []) {
          g.fasteners = (g.fasteners || []).filter(x => String(x.key || x.id) !== String(key));
        }
        resetFurnitureCache();
        state.fastener = null;
        state.scheme = null;
        state.params = {};
        state.table = [];
        state.hinge = null;
        state.drilling = { panel1: [], panel2: [] };
        state.dirty = false;
        renderList();
        renderRight();
      });
      row.append(bNew, bDup, bDel);
      sec.appendChild(row);
      if (state.dirty) sec.appendChild(el('div', 'bv-furn-note bv-furn-dirty', 'Есть несохранённые изменения'));
      rightCol.appendChild(sec);
    }

    function planeClassOf(src, plane) {
      const p = (src && src.planes || []).find(x => x && x.plane === plane);
      if (p && p.class != null) return p.class;
      const v = state.params && state.params[plane] && state.params[plane].Class;
      return v == null ? null : v;
    }

    /**
     * Панели 1/2 и формы сверления. Раньше Plane1/Plane2 рисовались как
     * «плоский» объект с листьями x/y/d, из-за чего несколько отверстий
     * схлопывались в один набор полей. Здесь каждая форма — отдельный блок.
     */
    function renderPlanes(src) {
      const sec = el('div', 'bv-furn-sec');
      sec.appendChild(el('h4', null, 'Панели и формы сверления'));
      const panels = [
        ['panel1', 'Панель 1', 'Plane1'],
        ['panel2', 'Панель 2', 'Plane2'],
      ];
      for (const [key, title, plane] of panels) {
        const list = (state.drilling && state.drilling[key]) || [];
        const head = el('div', 'bv-furn-plane-head');
        head.appendChild(el('b', null, title));
        const cls = planeClassOf(src, plane);
        if (cls != null) head.appendChild(el('span', 'bv-furn-badge', 'class ' + cls));
        head.appendChild(el('span', 'bv-furn-cnt', list.length + ' форм'));
        if (editMode) {
          const add = el('button', null, '+ форма');
          add.addEventListener('click', () => {
            list.push({ x: 20 + list.length * 32, y: 0, d: 5, depth: 10 });
            state.drilling[key] = list;
            state.dirty = true;
            renderRight();
          });
          head.appendChild(add);
        }
        sec.appendChild(head);
        if (!list.length) {
          sec.appendChild(el('div', 'bv-furn-note', 'Форм сверления нет'));
          continue;
        }
        list.forEach((form, i) => {
          const box = el('div', 'bv-furn-form');
          const fh = el('div', 'bv-furn-form-head');
          fh.appendChild(el('span', null, 'Форма ' + (i + 1)));
          if (editMode) {
            const rm = el('button', null, '×');
            rm.title = 'Удалить форму';
            rm.addEventListener('click', () => {
              list.splice(list.indexOf(form), 1);
              state.drilling[key] = list;
              state.dirty = true;
              renderRight();
            });
            fh.appendChild(rm);
          }
          box.appendChild(fh);
          const grid = el('div', 'bv-furn-form-grid');
          for (const [k, label] of FORM_FIELDS) {
            const have = form[k] != null;
            if (!editMode && !have && !['x', 'y', 'd', 'depth'].includes(k)) continue;
            const field = el('div', 'bv-furn-field');
            field.appendChild(el('label', null, label));
            const inp = el('input');
            inp.type = 'number';
            inp.step = 'any';
            inp.value = have ? String(form[k]) : '';
            inp.disabled = !editMode;
            inp.addEventListener('input', () => {
              form[k] = inp.value === '' ? null : Number(inp.value);
              state.dirty = true;
              syncPreview();
            });
            field.appendChild(inp);
            grid.appendChild(field);
          }
          box.appendChild(grid);
          sec.appendChild(box);
        });
      }
      rightCol.appendChild(sec);
    }

    // ── правая колонка: параметры, таблица, схемы ─────────────────────────
    function renderRight() {
      rightCol.innerHTML = '';
      const src = activeSource();
      if (!src) {
        rightCol.appendChild(el('div', 'bv-furn-empty', 'Выберите позицию'));
        headSub.textContent = '';
        applyBtn.disabled = true;
        renderStatus();
        return;
      }
      applyBtn.disabled = false;

      const isScheme = !!state.scheme;
      headSub.textContent = editMode
        ? 'редактор · ' + (fastenerTitle(src) || '(без имени)')
        : isScheme
          ? 'схема: ' + (state.scheme.name || '(без имени)')
          : [groupNameOf(cat, src.id), roleTitle(src.role)].filter(Boolean).join(' · ');

      ensurePreview();
      if (editMode) renderEditCard(src);
      renderInfoCard(src);
      if (!isScheme) renderHingeCard(src);

      // --- параметры ---
      const secP = el('div', 'bv-furn-sec');
      secP.appendChild(el('h4', null, isScheme ? 'Параметры схемы' : 'Параметры'));
      const fields = el('div', 'bv-furn-fields');
      for (const [key, label] of PARAM_FIELDS) {
        const val = state.params ? state.params[key] : null;
        const field = el('div', 'bv-furn-field');
        field.appendChild(el('label', null, label));
        const inp = el('input');
        inp.type = 'number';
        inp.step = 'any';
        if (typeof val === 'number') inp.value = String(val);
        else inp.placeholder = 'нет в файле';
        inp.addEventListener('input', () => {
          const v = inp.value === '' ? null : Number(inp.value);
          if (state.params) state.params[key] = v;
          updateCount();
        });
        field.appendChild(inp);
        fields.appendChild(field);
      }
      secP.appendChild(fields);
      rightCol.appendChild(secP);
      if (!isScheme) renderPlanes(src);

      // --- длина и количество ---
      const secL = el('div', 'bv-furn-sec');
      secL.appendChild(el('h4', null, 'Длина и количество'));
      const lenField = el('div', 'bv-furn-field');
      lenField.appendChild(el('label', null, 'Длина изделия, мм'));
      const lenInp = el('input');
      lenInp.type = 'number';
      lenInp.step = 'any';
      if (typeof state.length === 'number') lenInp.value = String(state.length);
      lenInp.addEventListener('input', () => {
        state.length = lenInp.value === '' ? null : Number(lenInp.value);
        updateCount();
      });
      lenField.appendChild(lenInp);
      secL.appendChild(lenField);
      countNoteEl = el('div', 'bv-furn-note', '');
      secL.appendChild(countNoteEl);
      rightCol.appendChild(secL);

      // --- таблица ---
      const secT = el('div', 'bv-furn-sec');
      secT.appendChild(el('h4', null, 'Таблица: длина → количество'));
      const tbl = (state.table || []).filter(r => r && typeof r.length === 'number');
      if (!tbl.length) {
        secT.appendChild(el('div', 'bv-furn-note', 'Параметрической таблицы нет'));
      } else {
        const boxT = el('div', 'bv-furn-tbl');
        const table = el('table');
        const thead = el('thead');
        const hr = el('tr');
        hr.appendChild(el('th', null, 'Длина, мм'));
        hr.appendChild(el('th', null, 'Кол-во'));
        if (editMode) hr.appendChild(el('th', null, ''));
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        for (const r of tbl) {
          const tr = el('tr');
          tr.dataset.len = String(r.length);
          if (editMode) {
            for (const key of ['length', 'furnCount']) {
              const td = el('td');
              const inp = el('input');
              inp.type = 'number'; inp.step = 'any'; inp.value = r[key] == null ? '' : String(r[key]);
              inp.addEventListener('input', () => { r[key] = inp.value === '' ? null : Number(inp.value); state.dirty = true; updateCount(); });
              td.appendChild(inp); tr.appendChild(td);
            }
            const td = el('td');
            const del = el('button', null, '×');
            del.title = 'Удалить строку';
            del.addEventListener('click', () => { state.table.splice(state.table.indexOf(r), 1); state.dirty = true; renderRight(); });
            td.appendChild(del); tr.appendChild(td);
          } else {
            tr.appendChild(el('td', null, String(r.length)));
            tr.appendChild(el('td', null, r.furnCount == null ? '—' : String(r.furnCount)));
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        boxT.appendChild(table);
        secT.appendChild(boxT);
      }
      if (editMode) {
        const add = el('button', null, '+ Строка таблицы');
        add.addEventListener('click', () => { state.table.push({ length: state.length || 300, furnCount: 1 }); state.dirty = true; renderRight(); });
        secT.appendChild(add);
      }
      rightCol.appendChild(secT);

      // --- схемы крепежа ---
      const secS = el('div', 'bv-furn-sec');
      secS.appendChild(el('h4', null, 'Схемы крепежа'));
      const sel = el('select');
      const optNone = el('option', null, '— нет схемы —');
      optNone.value = '';
      sel.appendChild(optNone);
      const listSchemes = pickSchemes();
      for (const s of listSchemes) {
        const o = el('option', null, (s.name || '(без имени)') + (s.sourceFile ? '  ·  ' + s.sourceFile : ''));
        o.value = s.id;
        sel.appendChild(o);
      }
      if (state.scheme) {
        // помечаем выбранной опцию (не пишем в select.value — в части DOM-реализаций
        // это свойство только для чтения)
        for (const o of sel.options) {
          if (o.value === state.scheme.id) { o.selected = true; break; }
        }
      }
      sel.addEventListener('change', () => {
        if (!sel.value) { state.scheme = null; renderRight(); return; }
        const s = (cat.schemes || []).find(x => String(x.id) === sel.value);
        if (s) selectScheme(s);
      });
      secS.appendChild(sel);
      if (state.scheme && state.scheme.file) {
        secS.appendChild(el('div', 'bv-furn-note', 'Файл: ' + state.scheme.file));
      }
      // Состав схемы: что в неё входит (пробел G1 — раньше состав терялся).
      const comp = state.scheme ? schemePositions(state.scheme) : [];
      if (comp.length) {
        const boxC = el('div', 'bv-furn-note');
        boxC.appendChild(el('div', null, 'Состав схемы:'));
        for (const p of comp) {
          const title = fastenerTitle({ name: p.name });
          const linked = p.position ? fastenerById(cat, p.position) : null;
          const role = linked ? linked.role : roleOf({ class: p.class, name: p.name });
          const extra = p.position
            ? '  ·  позиция ' + p.position + ' (класс ' + p.class + ', роль: ' + roleTitle(role) + ')'
            : '  ·  позиция в каталоге не найдена';
          boxC.appendChild(el('div', null, '— ' + (title || '(без имени)') + extra));
        }
        secS.appendChild(boxC);
      }
      if (!listSchemes.length) {
        secS.appendChild(el('div', 'bv-furn-note', 'Схем для этой позиции нет'));
      }
      rightCol.appendChild(secS);

      updateCount();
      renderStatus();
    }

    /** Схемы, подходящие позиции: сначала по её классу/типу, иначе — все. */
    function pickSchemes() {
      const f = state.fastener;
      if (!f) return cat.schemes || [];
      const byClass = schemesFor(cat, f.class);
      if (byClass.length) return byClass;
      const byType = schemesFor(cat, f.type);
      if (byType.length) return byType;
      return cat.schemes || [];
    }

    /** Подсветка строки таблицы и строка «количество фурнитуры». */
    function updateCount() {
      const src = activeSource();
      if (!src) return;
      const srcNow = { ...src, table: state.table };
      const row = typeof state.length === 'number' ? tableFor(srcNow, state.length) : null;
      if (countNoteEl) {
        countNoteEl.textContent = row
          ? 'Количество фурнитуры: ' + row.furnCount + ' шт. (строка ' + row.length + ' мм)'
          : 'Для длины ' + (state.length == null ? '—' : state.length) + ' мм строки в таблице нет';
      }
      rightCol.querySelectorAll('.bv-furn-tbl tr').forEach(tr => {
        const isCur = !!row && Number(tr.dataset.len) === row.length;
        tr.classList.toggle('cur', isCur);
        if (isCur) {
          const p = tr.parentElement;
          if (p && p.parentElement && p.parentElement.scrollTo) {
            const top = tr.offsetTop - p.clientHeight / 2;
            p.parentElement.scrollTop = Math.max(0, top);
          }
        }
      });
      syncPreview();
      renderStatus();
    }

    function renderStatus() {
      const f = state.fastener;
      if (!f) {
        status.textContent = cat && cat.error ? 'Каталог не загружен: ' + cat.error : 'Позиция не выбрана';
        return;
      }
      const src = { ...activeSource(), table: state.table };
      const row = typeof state.length === 'number' ? tableFor(src, state.length) : null;
      const bits = [];
      bits.push(fastenerTitle(f) || '(без имени)');
      const gname = groupNameOf(cat, f.id) || (state.group ? groupTree(cat).find(g => String(g.id) === String(state.group))?.name : '');
      if (gname) bits.push('группа: ' + gname);
      if (state.scheme) bits.push('схема: ' + (state.scheme.name || ''));
      if (typeof state.length === 'number') bits.push('длина: ' + state.length + ' мм');
      bits.push(row ? 'фурнитуры: ' + row.furnCount : 'фурнитуры: нет в таблице');
      status.textContent = bits.join(' · ');
    }

    // ── кнопки и клавиатура ────────────────────────────────────────────────
    xBtn.addEventListener('click', () => finish(null));
    cancelBtn.addEventListener('click', () => finish(null));
    applyBtn.addEventListener('click', () => {
      const f = state.fastener;
      if (!f) { finish(null); return; }   // ничего не выбрано — отмена без результата
      if (editMode) {
        // Сырые формы сохраняем: редактируются только поля формы, а Name/Path/
        // Color/Class не должны пропадать при сохранении.
        const rawParams = clone(f.params) || {};
        const mergeForms = (oldList, newList) => (newList || []).map((form, i) => ({
          ...((oldList && oldList[i]) || {}),
          ...form,
        }));
        const p1Class = (rawParams.Plane1 && rawParams.Plane1.Class != null) ? rawParams.Plane1.Class : f.class;
        const p2Class = (rawParams.Plane2 && rawParams.Plane2.Class != null) ? rawParams.Plane2.Class : f.class;
        const p1Forms = mergeForms(rawParams.Plane1 && rawParams.Plane1.fasteners, state.drilling.panel1);
        const p2Forms = mergeForms(rawParams.Plane2 && rawParams.Plane2.fasteners, state.drilling.panel2);
        if (state.hinge) {
          applyHingeDims(f, state.hinge);
          f.hinge = clone(state.hinge);
        }
        f.params = clone(state.params) || {};
        f.table = clone(state.table) || [];
        f.params.Plane1 = { Class: p1Class, fasteners: p1Forms };
        f.params.Plane2 = { Class: p2Class, fasteners: p2Forms };
        f.planes = [
          { plane: 'Plane1', class: p1Class, fasteners: clone(state.drilling.panel1) || [] },
          { plane: 'Plane2', class: p2Class, fasteners: clone(state.drilling.panel2) || [] },
        ];
        f.furniture = [];
        f.role = roleOf(f, groupNameOf(cat, f.id));
        try { f.info = buildInfo(f, { groupName: groupNameOf(cat, f.id) }); } catch { /* старый info */ }
        saveFurniture(f, state.group || groupIdOf(f.id));
        resetFurnitureCache();
        finish({ saved: true, fastenerId: f.id, fastenerKey: f.key || null, fastenerName: f.name });
        return;
      }
      const src = { ...activeSource(), table: state.table };
      const row = typeof state.length === 'number' ? tableFor(src, state.length) : null;
      const chosen = state.scheme || f;
      // Свежий паспорт (buildInfo + ручные уточнения): в опубликованном JSON он
      // мог быть собран старой версией — у петли не было чашки/планки.
      let info = null;
      try {
        info = freshInfo(chosen, { groupName: (chosen && chosen.groupName) || groupNameOf(cat, f.id) });
      } catch { info = chosen.info || f.info || null; }
      finish({
        fastenerId: f.id,
        fastenerKey: f.key || null,
        fastenerName: f.name,
        info: info || chosen.info || f.info || null,
        groupName: groupNameOf(cat, f.id),
        schemeName: state.scheme ? state.scheme.name : null,
        schemeKey: state.scheme ? state.scheme.key || null : null,
        params: clone(state.params) || {},
        length: state.length,
        furnCount: row ? row.furnCount : null,
      });
    });
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) finish(null); });
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); finish(null); }
    }
    document.addEventListener('keydown', onKey, true);

    host.appendChild(wrap);

    // ── начальное состояние ────────────────────────────────────────────────
    renderTree();
    renderList();
    const first = initial.fastenerId ? fastenerById(cat, initial.fastenerId)
      : (initial.key ? fastenerByKey(cat, initial.key) : null);
    if (first) {
      state.groupId = '';
      selectFastener(first);
      if (initial.schemeName) {
        const s = schemeByName(cat, initial.schemeName);
        if (s) selectScheme(s);
      }
      // начальные значения важнее умолчаний схемы
      if (initial.params && typeof initial.params === 'object') {
        state.params = { ...state.params, ...clone(initial.params) };
      }
      if (typeof initial.length === 'number') state.length = initial.length;
      renderRight();
    } else {
      renderRight();
    }
    setTimeout(() => search.focus(), 30);
  });
}
