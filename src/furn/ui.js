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
  fastenerByKey,
} from './catalog.js';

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
  ['Plane1', 'Плоскость 1'],
  ['Plane2', 'Плоскость 2'],
  ['Plane1Holes', 'Отверстия пл. 1'],
  ['Plane2Holes', 'Отверстия пл. 2'],
];

// Подписи вложенных числовых полей плоскостей.
const LEAF_LABELS = {
  x: 'X, мм', y: 'Y, мм', z: 'Z, мм', d: 'Ø, мм', h: 'Глуб., мм',
  d1: 'Ø1, мм', d2: 'Ø2, мм', h1: 'Глуб. 1, мм', h2: 'Глуб. 2, мм',
};

const CSS = `
.bv-furn{position:fixed;inset:0;z-index:520;display:flex;align-items:center;justify-content:center;
  background:rgba(0,0,0,.55);font:12px var(--rcad-font-ui,system-ui);color:var(--rcad-ink,#e8eef6)}
.bv-furn-box{width:min(1120px,95vw);height:min(720px,90vh);display:flex;flex-direction:column;
  background:var(--rcad-panel,#20242b);border:1px solid var(--rcad-border,#333c48);border-radius:10px;
  box-shadow:var(--rcad-shadow,0 12px 44px rgba(0,0,0,.55));overflow:hidden}
.bv-furn-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;
  font-weight:600;border-bottom:1px solid var(--rcad-border,#333c48)}
.bv-furn-head .bv-furn-sub{font-weight:400;color:var(--rcad-fg-dim,#9aa4b2);font-size:11px}
.bv-furn-x{background:none;border:none;color:var(--rcad-fg-dim,#9aa4b2);font-size:18px;cursor:pointer;line-height:1}
.bv-furn-x:hover{color:var(--rcad-ink,#e8eef6)}
.bv-furn-body{flex:1;display:flex;min-height:0}
.bv-furn-col{display:flex;flex-direction:column;min-height:0}
.bv-furn-tree{width:230px;flex:none;border-right:1px solid var(--rcad-border,#333c48);overflow:auto;padding:6px 4px}
.bv-furn-mid{flex:1;min-width:220px;border-right:1px solid var(--rcad-border,#333c48)}
.bv-furn-right{width:390px;flex:none;overflow:auto;padding:10px 12px}
.bv-furn-node{padding:4px 7px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;color:var(--rcad-fg-dim,#9aa4b2)}
.bv-furn-node:hover{background:var(--rcad-canvas,#10141a);color:var(--rcad-ink,#e8eef6)}
.bv-furn-node.sel{background:var(--bv-accent-weak, #2c4a66);color:var(--bv-ink, #fff)}
.bv-furn-node .bv-furn-cnt{opacity:.6;margin-left:5px}
.bv-furn-tools{padding:8px;border-bottom:1px solid var(--rcad-border,#333c48)}
.bv-furn-tools input,.bv-furn-tools select,.bv-furn-right input,.bv-furn-right select{
  background:var(--rcad-canvas,#10141a);color:inherit;border:1px solid var(--rcad-border,#333c48);
  border-radius:6px;padding:4px 7px;font:inherit;width:100%}
.bv-furn-tools input[type=number]{width:96px}
.bv-furn-tools .bv-furn-filter{display:flex;gap:6px;margin-top:6px}
.bv-furn-tools .bv-furn-filter select{flex:1}
.bv-furn-info .bv-furn-kv{display:grid;grid-template-columns:92px 1fr;gap:3px 8px;margin:4px 0}
.bv-furn-info .bv-furn-kv b{font-weight:500;color:var(--rcad-fg-dim,#9aa4b2)}
.bv-furn-info ol,.bv-furn-info ul{margin:4px 0 0 16px;padding:0}
.bv-furn-info li{margin:2px 0;line-height:1.45}
.bv-furn-badge{display:inline-block;padding:0 5px;border:1px solid var(--rcad-border,#333c48);
  border-radius:4px;font-size:10px;line-height:16px;color:var(--rcad-fg-dim,#9aa4b2);margin-left:4px}
.bv-furn-check{color:var(--bv-warn, #d7a84b)}
.bv-furn-list{flex:1;overflow:auto;padding:4px 6px}
.bv-furn-row{padding:5px 8px;border-radius:6px;cursor:pointer}
.bv-furn-row:hover{background:var(--rcad-canvas,#10141a)}
.bv-furn-row.sel{background:var(--bv-accent-weak, #2c4a66)}
.bv-furn-row .bv-furn-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-furn-row .bv-furn-a{color:var(--rcad-fg-dim,#9aa4b2);font-size:11px;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
.bv-furn-empty{color:var(--rcad-fg-dim,#9aa4b2);padding:14px;text-align:center}
.bv-furn-sec{margin:0 0 10px}
.bv-furn-sec h4{margin:0 0 6px;font-size:11px;font-weight:600;text-transform:uppercase;
  letter-spacing:.04em;color:var(--rcad-fg-dim,#9aa4b2)}
.bv-furn-fields{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px}
.bv-furn-field{display:flex;flex-direction:column;gap:2px}
.bv-furn-field label{font-size:10px;color:var(--rcad-fg-dim,#9aa4b2)}
.bv-furn-field input{width:100%}
.bv-furn-field.wide{grid-column:1/-1}
.bv-furn-sub{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;padding:6px;
  border:1px solid var(--rcad-border,#333c48);border-radius:6px;margin-top:4px}
.bv-furn-sub .bv-furn-field label{font-size:10px}
.bv-furn-tbl{max-height:190px;overflow:auto;border:1px solid var(--rcad-border,#333c48);border-radius:6px}
.bv-furn-tbl table{width:100%;border-collapse:collapse}
.bv-furn-tbl th,.bv-furn-tbl td{padding:3px 8px;text-align:right;font-weight:400;
  border-bottom:1px solid var(--rcad-border,#333c48)}
.bv-furn-tbl th{position:sticky;top:0;background:var(--rcad-panel,#20242b);color:var(--rcad-fg-dim,#9aa4b2);font-size:10px}
.bv-furn-tbl tr.cur{background:var(--bv-accent-weak, #2c4a66);color:var(--bv-ink, #fff)}
.bv-furn-note{font-size:11px;color:var(--rcad-fg-dim,#9aa4b2);margin-top:6px;line-height:1.5}
.bv-furn-foot{display:flex;align-items:center;gap:10px;padding:9px 14px;
  border-top:1px solid var(--rcad-border,#333c48)}
.bv-furn-status{flex:1;color:var(--rcad-fg-dim,#9aa4b2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-furn-foot button{background:var(--rcad-canvas,#10141a);color:inherit;
  border:1px solid var(--rcad-border,#333c48);border-radius:6px;padding:6px 16px;cursor:pointer;font:inherit}
.bv-furn-foot button:hover{border-color:var(--rcad-accent,var(--bv-accent, #4a90d9))}
.bv-furn-foot button.primary{background:var(--rcad-accent,var(--bv-accent, #4a90d9));border-color:transparent;color:#fff}
.bv-furn-foot button:disabled{opacity:.4;cursor:default}
`;

// Порядок полей вложенного объекта плоскости.
const LEAF_ORDER = ['x', 'y', 'z', 'd', 'h', 'd1', 'd2', 'h1', 'h2', 'Class'];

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

/** Записать значение по пути «A.B.C» в объект (создавая промежуточные объекты). */
function setPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}

/** Числовые листья объекта (для редактора плоскостей). */
function numericLeaves(obj, prefix, depth, out) {
  if (!obj || typeof obj !== 'object' || depth > 2) return out;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v && typeof v === 'object') {
      numericLeaves(v, prefix ? prefix + '.' + k : k, depth + 1, out);
    } else if (typeof v === 'number') {
      out.push({ path: prefix ? prefix + '.' + k : k, key: k, value: v });
    }
  }
  return out;
}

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
      wrap.remove();
      resolve(val);
    };

    const state = {
      groupId: '',
      query: '',
      role: '',
      fastener: null,
      scheme: null,
      params: {},
      length: null,
    };
    let countNoteEl = null;   // строка «количество фурнитуры» (обновляется из таблицы)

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
    const applyBtn = el('button', 'primary', 'Применить');
    foot.appendChild(status);
    foot.appendChild(cancelBtn);
    foot.appendChild(applyBtn);
    box.appendChild(foot);

    // ── левая колонка: дерево групп ────────────────────────────────────────
    function renderTree() {
      treeCol.innerHTML = '';
      const all = el('div', 'bv-furn-node' + (state.groupId === '' ? ' sel' : ''), 'Все группы');
      all.addEventListener('click', () => { state.groupId = ''; renderTree(); renderList(); });
      treeCol.appendChild(all);
      for (const g of groupTree(cat)) {
        const n = el('div', 'bv-furn-node' + (state.groupId === g.id ? ' sel' : ''));
        n.appendChild(document.createTextNode(g.name || '(без имени)'));
        n.appendChild(el('span', 'bv-furn-cnt', String(g.count)));
        n.title = (g.name || '') + ' — ' + g.count + ' поз.';
        n.addEventListener('click', () => { state.groupId = g.id; renderTree(); renderList(); });
        treeCol.appendChild(n);
      }
      if (!groupTree(cat).length) {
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
      state.fastener = f;
      state.scheme = null;
      state.params = clone(f.params) || {};
      state.length = defaultLength(f);
      renderList();
      renderRight();
    }

    function selectScheme(s) {
      state.scheme = s;
      state.params = clone(s.params) || {};
      const d = defaultLength(s);
      state.length = d;
      renderRight();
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
      const info = src && src.info;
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
      headSub.textContent = isScheme
        ? 'схема: ' + (state.scheme.name || '(без имени)')
        : [groupNameOf(cat, src.id), roleTitle(src.role)].filter(Boolean).join(' · ');

      renderInfoCard(src);

      // --- параметры ---
      const secP = el('div', 'bv-furn-sec');
      secP.appendChild(el('h4', null, isScheme ? 'Параметры схемы' : 'Параметры'));
      const fields = el('div', 'bv-furn-fields');
      for (const [key, label] of PARAM_FIELDS) {
        const val = state.params ? state.params[key] : null;
        const field = el('div', 'bv-furn-field');
        field.appendChild(el('label', null, label));
        if (val && typeof val === 'object') {
          // плоскость: числовые листья вложенного объекта
          const leaves = numericLeaves(val, '', 0, []);
          leaves.sort((a, b) => {
            const ia = LEAF_ORDER.indexOf(a.key), ib = LEAF_ORDER.indexOf(b.key);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
          });
          const sub = el('div', 'bv-furn-sub');
          for (const lf of leaves) {
            const sf = el('div', 'bv-furn-field');
            sf.appendChild(el('label', null, LEAF_LABELS[lf.key] || lf.key));
            const inp = el('input');
            inp.type = 'number';
            inp.step = 'any';
            inp.value = String(lf.value);
            inp.addEventListener('input', () => {
              const v = inp.value === '' ? null : Number(inp.value);
              setPath(state.params, key + '.' + lf.path, v);
              updateCount();
            });
            sf.appendChild(inp);
            sub.appendChild(sf);
          }
          if (!leaves.length) sub.appendChild(el('div', 'bv-furn-note', 'нет числовых полей'));
          field.appendChild(sub);
          field.classList.add('wide');
        } else {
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
        }
        fields.appendChild(field);
      }
      secP.appendChild(fields);
      rightCol.appendChild(secP);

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
      const tbl = (src.table || []).filter(r => r && typeof r.length === 'number');
      if (!tbl.length) {
        secT.appendChild(el('div', 'bv-furn-note', 'Параметрической таблицы нет'));
      } else {
        const boxT = el('div', 'bv-furn-tbl');
        const table = el('table');
        const thead = el('thead');
        const hr = el('tr');
        hr.appendChild(el('th', null, 'Длина, мм'));
        hr.appendChild(el('th', null, 'Кол-во'));
        thead.appendChild(hr);
        table.appendChild(thead);
        const tbody = el('tbody');
        for (const r of tbl) {
          const tr = el('tr');
          tr.dataset.len = String(r.length);
          tr.appendChild(el('td', null, String(r.length)));
          tr.appendChild(el('td', null, r.furnCount == null ? '—' : String(r.furnCount)));
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        boxT.appendChild(table);
        secT.appendChild(boxT);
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
      const row = typeof state.length === 'number' ? tableFor(src, state.length) : null;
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
      renderStatus();
    }

    function renderStatus() {
      const f = state.fastener;
      if (!f) {
        status.textContent = cat && cat.error ? 'Каталог не загружен: ' + cat.error : 'Позиция не выбрана';
        return;
      }
      const src = activeSource();
      const row = typeof state.length === 'number' ? tableFor(src, state.length) : null;
      const bits = [];
      bits.push(fastenerTitle(f) || '(без имени)');
      const gname = groupNameOf(cat, f.id);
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
      const src = activeSource();
      const row = typeof state.length === 'number' ? tableFor(src, state.length) : null;
      const chosen = state.scheme || f;
      finish({
        fastenerId: f.id,
        fastenerKey: f.key || null,
        fastenerName: f.name,
        info: chosen.info || f.info || null,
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
