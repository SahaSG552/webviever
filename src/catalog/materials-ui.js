// materials-ui.js — редактор базы материалов (локальный слой поверх LITE_MAIN.FDB).
//
// Компоновка по смыслу: слева типы/группы, в центре таблица материалов,
// справа — паспорт выбранного материала с превью. Редактор не притворяется,
// что пишет в Firebird: он меняет локальный слой, экспортирует и импортирует
// JSON, а публикация остаётся неизменной.

import { icon } from '../ui/design/icons.js';
import { createTree } from '../ui/tree.js';
import { makeSplitter, collectNodeIds, findNodeById } from '../ui/splitter.js';
import {
  loadMaterials, invalidateMaterials, thickList, tcolorCss, TYPENAMES, groupTree,
} from '../materials.js';
import { resolveMaterial, loadMaterialMap } from '../mattex.js';
import {
  materialFromRow, materialToRow, newMaterial, saveMaterial, deleteMaterial,
  readMaterialCatalog, resetMaterialCatalog, exportCatalog, importCatalog,
  writeMaterialCatalog,
} from './local.js';
import { lmxmlToCatalog } from './lmxml-import.js';

const TYPES = [
  ['1', 'Прочие материалы'],
  ['2', 'Листовой и погонный материалы'],
  ['3', 'Кромочный материал'],
  ['4', 'Фурнитура'],
];

const FIELDS = [
  ['NAME', 'Наименование'], ['ARTICLE', 'Артикул'],
  ['GROUP_NAME', 'Группа'], ['GROUP_TYPE', 'Тип'],
  ['MEASURE', 'Ед. изм.'], ['THICKNESS', 'Толщина, мм'],
  ['WIDTH', 'Ширина, мм'], ['LENGTH', 'Длина, мм'],
  ['EDGE_LABEL', 'Метка кромки'], ['OVERHANG', 'Свес кромки, мм'],
  ['COLOR', 'Цвет (TColor)'], ['TEXTURE', 'Текстура (путь)'],
  ['PRICE', 'Цена'], ['WEIGHT', 'Вес'], ['COMMENT', 'Комментарий'],
];

function el(tag, cls, text) {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (text != null) d.textContent = String(text);
  return d;
}

function esc(s) { return String(s == null ? '' : s); }

function hexToTcolor(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '0';
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  return String(r | (g << 8) | (b << 16));
}

function typeLabel(t, name) { return name || TYPENAMES[t] || TYPES.find(x => x[0] === String(t))?.[1] || ('Тип ' + t); }

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function pickFile(cb, accept = '.json,application/json') {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept;
  inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (!f) return;
    const r = new FileReader();
    r.onload = () => cb(String(r.result || ''), f.name);
    r.onerror = () => cb('', f.name);
    r.readAsText(f);
  });
  inp.click();
}

function texUrl(path, root) {
  const t = String(path || '').replace(/\\/g, '/');
  if (!t) return '';
  if (/^[A-Za-z]:\//.test(t)) return '/tex/' + encodeURIComponent(t);
  if (t.startsWith('/') || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  const r = String(root || '').replace(/^\/+|\/+$/g, '');
  return (r ? '/' + r + '/' : '/') + t;
}

/**
 * Открыть редактор материалов.
 * @param {object} [opts] {container, onChanged, initialId}
 * @returns {Promise<void>}
 */
export function openMaterialCatalogEditor(opts = {}) {
  const host = opts.container || document.body;
  return new Promise((resolve) => {
    let db = null, map = null, selected = null;
    let draft = null, dirty = false;
    let selType = '', selGroup = '', query = '';
    let selGroupIds = new Set();
    let done = false;
    let cleanupSplitters = [];

    const wrap = el('div', 'bv-cat');
    const box = el('div', 'bv-cat-box');
    wrap.appendChild(box);
    const head = el('div', 'bv-cat-head');
    head.appendChild(el('span', 'bv-cat-title', 'База материалов'));
    const sub = el('span', 'bv-cat-sub', 'LITE_MAIN.FDB · локальные правки');
    head.appendChild(sub);
    const xBtn = el('button', 'bv-cat-x', '');
    xBtn.innerHTML = icon('close', { size: 14 });
    xBtn.title = 'Закрыть';
    head.appendChild(xBtn);
    box.appendChild(head);

    const body = el('div', 'bv-cat-body');
    const tree = el('div', 'bv-cat-tree');
    const splitter1 = el('div', 'bv-splitter');
    const mid = el('div', 'bv-cat-mid');
    const splitter2 = el('div', 'bv-splitter');
    const right = el('div', 'bv-cat-right');
    body.append(tree, splitter1, mid, splitter2, right);
    box.appendChild(body);

    const foot = el('div', 'bv-cat-foot');
    const status = el('span', 'bv-cat-status', '');
    const importBtn = el('button', null, 'Импорт');
    const exportBtn = el('button', null, 'Экспорт');
    const resetBtn = el('button', null, 'Сбросить правки');
    const closeBtn = el('button', null, 'Закрыть');
    foot.append(status, resetBtn, importBtn, exportBtn, closeBtn);
    box.appendChild(foot);

    const finish = () => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      for (const c of cleanupSplitters) c();
      wrap.remove();
      resolve();
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(); } };
    document.addEventListener('keydown', onKey, true);
    xBtn.addEventListener('click', finish);
    closeBtn.addEventListener('click', finish);
    wrap.addEventListener('pointerdown', e => { if (e.target === wrap) finish(); });

    // Drag-ресайз колонок
    cleanupSplitters.push(makeSplitter(splitter1, tree, {
      min: 150, max: 500, storageKey: 'bv.catalog.treeWidth',
    }));
    cleanupSplitters.push(makeSplitter(splitter2, mid, {
      min: 200, max: 600, storageKey: 'bv.catalog.midWidth',
    }));

    const allRows = () => db ? db.rows : [];
    const rowId = (r) => String(r[db.F.ID_M] || '');
    const get = (r, f) => db && db.F[f] != null ? r[db.F[f]] : '';
    const setStatus = (t, kind) => {
      status.textContent = t || '';
      status.className = 'bv-cat-status' + (kind ? ' ' + kind : '');
    };

    let treeInstance = null;

    function renderTree() {
      if (!db) return;
      // Строим узлы для единого компонента дерева (src/ui/tree.js)
      const roots = groupTree(db);
      const rootNode = {
        id: '__root__',
        name: 'База материалов',
        icon: 'folder',
        children: roots,
      };
      const allNode = {
        id: '__all__',
        name: 'Все материалы',
        icon: 'material',
        children: [],
      };
      const nodes = [allNode, rootNode];

      // Всегда пересоздаём дерево — refresh() использует старый nodes
      treeInstance = null;
      treeInstance = createTree({
        container: tree,
        scope: 'materials-catalog',
        nodes,
        selectedId: selGroup || (selType === '' && selGroup === '' ? '__all__' : null),
        onSelect: (node) => {
          if (node.id === '__all__' || node.id === '__root__') {
            selType = ''; selGroup = ''; selGroupIds = new Set();
          } else {
            selGroup = node.id;
            selType = node.type || '';
            // Собираем ID из ИСХОДНОГО дерева (не отфильтрованного)
            selGroupIds = new Set();
            const originalNode = findNodeById(roots, node.id);
            if (originalNode) collectNodeIds(originalNode, selGroupIds);
          }
          renderList();
        },
      });
      // Обновляем выбранный узел
      const selId = selGroup || (selType === '' && selGroup === '' ? '__all__' : null);
      if (selId) treeInstance.setSelected(selId);
      // Если группа уже выбрана — собираем ID потомков
      if (selGroup && selGroupIds.size === 0) {
        const node = findNodeById(roots, selGroup);
        if (node) collectNodeIds(node, selGroupIds);
      }
      // Примечание о локальных правках
      const local = el('div', 'bv-cat-note', 'Локальные правки: ' + (readMaterialCatalog().items ? Object.keys(readMaterialCatalog().items).length : 0));
      tree.appendChild(local);
    }

    function visibleRows() {
      if (!db) return [];
      const q = query.trim().toLowerCase();
      const rows = allRows().filter(r => {
        // Если выбрана конкретная папка — показываем ВСЕ материалы из неё и подгрупп
        // (без фильтра по типу). Тип применяется только когда папка не выбрана.
        if (selGroupIds.size > 0) {
          const gid = String(get(r, 'ID_GRM') || '');
          if (!selGroupIds.has(gid)) return false;
        } else {
          if (selType && String(get(r, 'GROUP_TYPE')) !== selType) return false;
          if (selGroup && String(get(r, 'ID_GRM')) !== selGroup) return false;
        }
        if (!q) return true;
        return String(get(r, 'NAME') || '').toLowerCase().includes(q)
          || String(get(r, 'ARTICLE') || '').toLowerCase().includes(q)
          || String(get(r, 'COMMENT') || '').toLowerCase().includes(q);
      });
      // локально добавленные — сверху: после «Сохранить» новая строка видна сразу
      rows.sort((a, b) => (String(get(b, 'ID_M')).startsWith('m_') ? 1 : 0) - (String(get(a, 'ID_M')).startsWith('m_') ? 1 : 0));
      // Лимит 500 — достаточно для просмотра; при необходимости можно убрать.
      return rows.slice(0, 500);
    }

    const tools = el('div', 'bv-cat-tools');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Поиск: наименование, артикул, комментарий…';
    search.addEventListener('input', () => { query = search.value; renderList(); });
    const addBtn = el('button', 'primary', '+ Материал');
    addBtn.title = 'Добавить материал';
    const dupBtn = el('button', null, 'Дублировать');
    const delBtn = el('button', null, 'Удалить');
    const toolRow = el('div', 'bv-cat-tools-row');
    toolRow.append(addBtn, dupBtn, delBtn);
    tools.append(search, toolRow);
    mid.appendChild(tools);
    const list = el('div', 'bv-cat-list');
    mid.appendChild(list);

    function renderList() {
      list.innerHTML = '';
      const rows = visibleRows();
      if (!rows.length) { list.appendChild(el('div', 'bv-cat-empty', 'Ничего не найдено')); return; }
      for (const r of rows) {
        const id = rowId(r);
        const row = el('div', 'bv-cat-row' + (selected === id ? ' sel' : ''));
        const sw = el('span', 'csw');
        const materialName = get(r, 'NAME');
        const tex = map && materialName ? resolveMaterial(map, materialName) : null;
        if (tex && tex.url) {
          sw.style.backgroundImage = 'url("' + tex.url + '")';
          sw.style.backgroundSize = 'cover';
        } else {
          sw.style.background = tcolorCss(get(r, 'COLOR'));
        }
        row.appendChild(sw);
        const main = el('div', 'bv-cat-rmain');
        main.appendChild(el('div', 'bv-cat-rname', get(r, 'NAME') || '(без имени)'));
        main.appendChild(el('div', 'bv-cat-rsub', [get(r, 'ARTICLE'), get(r, 'GROUP_NAME')].filter(Boolean).join(' · ')));
        row.appendChild(main);
        row.appendChild(el('span', 'bv-cat-rth', get(r, 'THICKNESS') ? get(r, 'THICKNESS') + ' мм' : ''));
        row.title = (get(r, 'NAME') || '') + String.fromCharCode(10) + (get(r, 'COMMENT') || '');
        row.addEventListener('click', () => selectRow(r));
        list.appendChild(row);
      }
      list.appendChild(el('div', 'bv-cat-note', 'Показано ' + rows.length + ' из ' + allRows().length));
    }

    function selectRow(r) {
      selected = rowId(r);
      draft = materialFromRow(db, r);
      dirty = false;
      renderList();
      renderRight();
    }

    function freshDraft() {
      const type = selType || '2';
      const g = db.groups ? db.groups.find(x => x.id === selGroup && x.type === type) : null;
      return newMaterial({
        GROUP_TYPE: type,
        TYPE_NAME: typeLabel(type),
        ID_GRM: g ? g.id : '',
        GROUP_NAME: g ? g.name : '',
        THICKNESS: type === '3' ? '1.00' : '16.00',
        WIDTH: type === '3' ? '19.00' : '2050.00',
        LENGTH: type === '3' ? '0.00' : '2780.00',
        EDGE_LABEL: type === '3' ? 'Кромка' : '',
        ISTAPE: type === '3' ? '1' : '0',
      });
    }

    addBtn.addEventListener('click', () => {
      selected = null;
      draft = freshDraft();
      dirty = true;
      renderList();
      renderRight();
    });
    dupBtn.addEventListener('click', () => {
      if (!draft) return;
      const copy = { ...draft, ID_M: '', NAME: (draft.NAME || 'Материал') + ' (копия)' };
      selected = null;
      draft = newMaterial(copy);
      dirty = true;
      renderList();
      renderRight();
    });
    delBtn.addEventListener('click', () => {
      if (!draft || !selected) return;
      if (!confirm('Удалить материал «' + (draft.NAME || '') + '» из локального слоя?')) return;
      deleteMaterial(selected);
      selected = null;
      draft = null;
      dirty = false;
      invalidateMaterials();
      reload().then(() => { renderTree(); renderList(); renderRight(); });
      setStatus('Материал удалён из локального слоя', 'ok');
      opts.onChanged?.();
    });

    // ── Правая панель: паспорт материала ─────────────────────────────
    function field(label, key, opts = {}) {
      const f = el('label', 'bv-cat-field' + (opts.wide ? ' wide' : ''));
      f.appendChild(el('span', null, label));
      let inp;
      if (opts.options) {
        inp = el('select');
        for (const [v, t] of opts.options) {
          const o = el('option', null, t); o.value = v; inp.appendChild(o);
        }
        inp.value = draft[key] == null ? '' : String(draft[key]);
      } else if (opts.textarea) {
        inp = el('textarea');
        inp.rows = 2;
        inp.value = draft[key] == null ? '' : String(draft[key]);
      } else {
        inp = el('input');
        inp.value = draft[key] == null ? '' : String(draft[key]);
        if (opts.type) inp.type = opts.type;
        if (opts.placeholder) inp.placeholder = opts.placeholder;
      }
      inp.addEventListener('input', () => { draft[key] = inp.value; dirty = true; });
      inp.addEventListener('change', () => { draft[key] = inp.value; dirty = true; });
      f.appendChild(inp);
      return f;
    }

    function renderRight() {
      right.innerHTML = '';
      if (!draft) {
        right.appendChild(el('div', 'bv-cat-empty', 'Выберите материал слева или добавьте новый'));
        return;
      }
      // Превью
      const prev = el('div', 'bv-cat-preview');
      right.appendChild(prev);
      renderPreview();

      const sec1 = el('div', 'bv-cat-sec');
      sec1.appendChild(el('h4', null, 'Материал'));
      const grid = el('div', 'bv-cat-fields');
      grid.appendChild(field('Наименование', 'NAME', { wide: true }));
      grid.appendChild(field('Артикул', 'ARTICLE'));
      grid.appendChild(field('Группа', 'GROUP_NAME'));
      const typeField = field('Тип', 'GROUP_TYPE', { options: TYPES });
      grid.appendChild(typeField);
      typeField.querySelector('select')?.addEventListener('change', () => {
        draft.TYPE_NAME = typeLabel(draft.GROUP_TYPE);
        dirty = true;
        renderList(); renderRight();
      });
      grid.appendChild(field('Ед. изм.', 'MEASURE'));
      grid.appendChild(field('Толщина, мм', 'THICKNESS'));
      grid.appendChild(field('Ширина, мм', 'WIDTH'));
      grid.appendChild(field('Длина, мм', 'LENGTH'));
      sec1.appendChild(grid);
      right.appendChild(sec1);

      const sec2 = el('div', 'bv-cat-sec');
      sec2.appendChild(el('h4', null, 'Кромка и внешний вид'));
      const g2 = el('div', 'bv-cat-fields');
      g2.appendChild(field('Метка кромки', 'EDGE_LABEL'));
      g2.appendChild(field('Свес, мм', 'OVERHANG'));
      const colorField = field('Цвет (TColor)', 'COLOR', { placeholder: 'десятичное число' });
      g2.appendChild(colorField);
      const colorPick = el('input', 'bv-cat-colorpick');
      colorPick.type = 'color';
      colorPick.value = tcolorCss(draft.COLOR);
      colorPick.title = 'Выбрать цвет';
      colorPick.addEventListener('input', () => {
        draft.COLOR = hexToTcolor(colorPick.value);
        const inp = colorField.querySelector('input');
        if (inp) inp.value = draft.COLOR;
        dirty = true;
        renderPreview();
      });
      colorField.appendChild(colorPick);
      g2.appendChild(field('Текстура', 'TEXTURE', { placeholder: 'путь к файлу' }));
      const tape = el('label', 'bv-cat-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = draft.ISTAPE === '1';
      cb.disabled = draft.GROUP_TYPE !== '3';
      cb.title = cb.disabled ? 'ISTAPE есть только у кромочного материала' : 'ISTAPE';
      cb.addEventListener('change', () => { draft.ISTAPE = cb.checked ? '1' : '0'; dirty = true; renderPreview(); });
      tape.append(cb, el('span', null, 'Кромка-лента (ISTAPE, только кромка)'));
      g2.appendChild(tape);
      sec2.appendChild(g2);
      right.appendChild(sec2);

      const sec3 = el('div', 'bv-cat-sec');
      sec3.appendChild(el('h4', null, 'Учёт'));
      const g3 = el('div', 'bv-cat-fields');
      g3.appendChild(field('Цена', 'PRICE'));
      g3.appendChild(field('Вес', 'WEIGHT'));
      g3.appendChild(field('Комментарий', 'COMMENT', { wide: true, textarea: true }));
      sec3.appendChild(g3);
      right.appendChild(sec3);

      const saveBtn = el('button', 'primary bv-cat-save', dirty ? 'Сохранить материал' : 'Сохранено');
      saveBtn.disabled = !dirty;
      saveBtn.addEventListener('click', () => {
        if (!draft) return;
        saveMaterial(draft);
        dirty = false;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Сохранено';
        invalidateMaterials();
        reload().then(() => { renderTree(); renderList(); renderRight(); });
        setStatus('Материал сохранён в локальный слой', 'ok');
        opts.onChanged?.();
      });
      right.appendChild(saveBtn);
    }

    function renderPreview() {
      const prev = right.querySelector('.bv-cat-preview');
      if (!prev || !draft) return;
      prev.innerHTML = '';
      const sw = el('div', 'bv-cat-swatch');
      const materialName = draft.NAME || '';
      const tex = map && materialName ? resolveMaterial(map, materialName) : null;
      if (tex && tex.url) {
        sw.style.backgroundImage = 'url("' + tex.url + '")';
        sw.style.backgroundSize = 'cover';
      } else {
        sw.style.background = tcolorCss(draft.COLOR);
      }
      prev.appendChild(sw);
      const box = el('div', 'bv-cat-pv');
      box.appendChild(el('div', 'bv-cat-rname', draft.NAME || '(без имени)'));
      box.appendChild(el('div', 'bv-cat-rsub', [draft.ARTICLE, draft.GROUP_NAME].filter(Boolean).join(' · ')));
      const bits = [];
      if (draft.THICKNESS) bits.push('толщина ' + draft.THICKNESS + ' мм');
      if (draft.WIDTH) bits.push('ширина ' + draft.WIDTH + ' мм');
      if (draft.LENGTH && draft.GROUP_TYPE === '2') bits.push('лист ' + draft.LENGTH + ' мм');
      if (bits.length) box.appendChild(el('div', 'bv-cat-note', bits.join(' · ')));
      if (tex && tex.url) {
        const img = el('img', 'bv-cat-tex'); img.src = texUrl(tex.url); img.alt = '';
        box.appendChild(img);
      }
      prev.appendChild(box);
    }

    // ── Загрузка данных ───────────────────────────────────────────────
    async function reload() {
      db = await loadMaterials();
      map = await loadMaterialMap().catch(() => null);
    }

    resetBtn.addEventListener('click', () => {
      if (!confirm('Удалить ВСЕ локальные правки материалов? Публикация LITE_MAIN.FDB не изменится.')) return;
      resetMaterialCatalog();
      invalidateMaterials();
      reload().then(() => {
        selected = null; draft = null;
        renderTree(); renderList(); renderRight();
        setStatus('Локальные правки сброшены', 'ok');
        opts.onChanged?.();
      });
    });
    exportBtn.addEventListener('click', () => download('materials.local.json', exportCatalog('materials')));
    importBtn.addEventListener('click', () => pickFile((text, fileName) => {
      try {
        const lower = String(fileName || '').toLowerCase();
        if (lower.endsWith('.xml')) {
          // Импорт LM.xml (экспорт Basis) — парсим и конвертируем в локальный каталог.
          // db нужен для резолва ID_GRM по полному пути группы.
          const cat = lmxmlToCatalog(text, db);
          writeMaterialCatalog(cat);
          const n = Object.keys(cat.items).length;
          setStatus('Импортировано ' + n + ' материалов из LM.xml', 'ok');
        } else {
          // JSON — локальный каталог (как экспорт)
          importCatalog('materials', text);
          setStatus('Импортировано из JSON', 'ok');
        }
        invalidateMaterials();
        reload().then(() => {
          selected = null; draft = null;
          renderTree(); renderList(); renderRight();
          opts.onChanged?.();
        });
      } catch (e) { setStatus('Импорт не удался: ' + e.message, 'err'); }
    }, '.json,.xml,application/json,text/xml'));

    host.appendChild(wrap);
    reload().then(async () => {
      renderTree();
      if (opts.initialId) {
        const r = db.rows.find(x => rowId(x) === String(opts.initialId));
        if (r) selectRow(r);
      }
      if (!draft && allRows().length) selectRow(allRows()[0]);
      else { renderList(); renderRight(); }
      setStatus('Записей: ' + allRows().length + ' · толщины: ' + thickList(db).join(', '));
      setTimeout(() => search.focus(), 30);
    }).catch(e => setStatus('База не загрузилась: ' + (e && e.message), 'err'));
  });
}
