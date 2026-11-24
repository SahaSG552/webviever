// editor.js — ВИЗУАЛЬНЫЙ РЕДАКТОР КОМПОНОВКИ ЧЕРТЕЖА (страница draw-editor.html).
//
// Задача страницы: подобрать компоновку листа детали и настройки таблиц/выносок/
// ЛСК, ВИДЯ результат. Элементы чертежа — контейнеры (прямоугольники в мм листа):
// их можно двигать и растягивать мышью прямо в предпросмотре; содержимое вписывается
// в контейнер (вид масштабируется, таблицы ужимаются).
//
// Настройки живут в объекте формата (DEFAULT_FORMAT + патч). Слева — «гармошка»
// категорий, справа — живой предпросмотр и список отличий от дефолта.
// Найденные настройки выгружаются в JSON (кнопка «Экспорт JSON») — этот патч
// переносится в конечный продукт.

import '@ui-sdk/web/collapsible';
import { icon } from '../ui/design/icons.js';
import { initTooltips } from '../ui/design/tooltip.js';
import { initTheme, token } from '../ui/design/theme.js';
import { initDensity } from '../ui/design/density.js';
import { progressBegin, progressSet } from '../ui/design/progress.js';
import {
  buildDrawing, drawingFileName, renderSvg, DEFAULT_FORMAT, mergeFormat, PAPER, resizeAnchoredBox,
  collectDrawing, buildDetailSheets, OPS_COLS, EDGE_COLS, GROOVE_COLS, BLOCKS_COLS,
  SPEC_PANEL_COLS, SPEC_PROFILE_COLS, SPEC_HARDWARE_COLS
} from './index.js';
import { LAYOUT_CONTENTS, findLayoutNode, layoutTreeFor, updateLayoutNode, removeLayoutNode, splitLayoutNode, setLayoutContent, isModelViewContent } from './layout.js';
import { modelViewConfig } from './model-view.js';
import { parseBazisXml } from '../parse.js';
import { isB3d } from '../b3d/readb3d.js';
import { readB3dSmart } from '../b3d/readb3d-async.js';

const LS = 'bv.drawfmt.editor.workspace.v2';
const LS_SEED = 'bv.drawfmt.editor.seed.v1';  // одноразовая стартовая копия из панели выгрузки
const LS_LEGACY = 'bv.drawfmt.editor.v1';    // миграция старого состояния
const LS_MODEL = 'bv.drawfmt.editor.model';   // имя модели, открытой во вьюере
const LS_DEFAULTS = 'bv.drawfmt.editor.defaults.v1';
const LS_SAVED_AT = 'bv.drawfmt.editor.savedAt.v1';

const SAMPLES = [
  'MEBCOM1221.model.xml', 'MEBCOM1217.b3d', 'MEBCOM1221.b3d',
  'MEBCOM1222.model.xml', 'MEBCOM1169.model.xml', 'Test.model.xml'
];

/** Состояние страницы. */
let settingSeq = 0;

const state = {
  model: null,
  modelName: '',
  brepMeshes: new Map(),
  fmt: mergeFormat(DEFAULT_FORMAT, {}),
  defaults: mergeFormat(DEFAULT_FORMAT, {}),
  savedAt: 0,            // время последнего локального сохранения (мс)
  doc: null,
  partIndex: 0,
  sheet: null,
  sheets: [],
  sheetIndex: 0,
  zoom: 3,               // px на мм
  pan: { x: 0, y: 0 },
  panning: null,
  fitMode: 'page',       // 'page' | 'width' | null — авто-вписывание
  panMode: false,        // панорамирование левой кнопкой
  viewKey: '',           // размер листа, для которого уже вписан вид
  showBoxes: true,
  selectedLayoutId: '',
  hoveredLayoutId: '',
  flexSettingsOpen: false,
  draggingContent: null,
  openCats: {}
};

/* ─────────────────────────── утилиты ─────────────────────────── */

/** Вставляет иконки в статическую разметку страницы (data-icon). */
function paintStaticIcons() {
  for (const el of document.querySelectorAll('[data-icon]')) {
    if (el.dataset.iconPainted === '1') continue;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, { size: 14 }));
    el.dataset.iconPainted = '1';
  }
}

function getPath(obj, path) {
  let o = obj;
  for (const k of path.split('.')) {
    if (o == null) return undefined;
    o = o[k];
  }
  return o;
}

function setPath(obj, path, val) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] == null) o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = val;
}

function normalizeFormat(format) {
  for (const key of ['dimPadTop', 'dimPadBottom', 'dimPadLeft', 'dimPadRight', 'dimTextGap', 'dimFirstGap', 'dimChainGap']) {
    if (format.detail[key] == null) format.detail[key] = DEFAULT_FORMAT.detail[key];
  }
  // Repair damaged saved flex templates (containers without cells): otherwise
  // their sheet content is hidden and the on-sheet editor has nothing to select.
  format.layout.templates ||= {};
  for (const kind of Object.keys(LAYOUT_CONTENTS)) {
    const stored = format.layout.templates[kind];
    const resolved = layoutTreeFor(format, kind);
    // Пишем нормализованное дерево и для валидных ячеек: так из сохранённого
    // шаблона уходят пустые children (сериализованный лист), из-за которых
    // миграция спецификации и редактор теряли ячейки.
    if (resolved && stored !== resolved) format.layout.templates[kind] = resolved;
  }
  return format;
}

function clone(v) {
  if (Array.isArray(v)) return v.map(clone);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = clone(v[k]);
    return o;
  }
  return v;
}

/** Отличия текущих настроек от дефолтных: {путь: {from, to}}. */
function flatDiff(cur, def, prefix = '', out = {}) {
  for (const k of Object.keys(def)) {
    const p = prefix ? prefix + '.' + k : k;
    const cv = cur ? cur[k] : undefined;
    const dv = def[k];
    const dvObj = dv && typeof dv === 'object' && !Array.isArray(dv);
    const cvObj = cv && typeof cv === 'object' && !Array.isArray(cv);
    if (dvObj && cvObj) flatDiff(cv, dv, p, out);
    else if (JSON.stringify(cv) !== JSON.stringify(dv)) out[p] = { from: dv, to: cv };
  }
  for (const k of Object.keys(cur || {})) {
    if (!(k in def)) {
      const p = prefix ? prefix + '.' + k : k;
      out[p] = { from: undefined, to: cur[k] };
    }
  }
  return out;
}

/** Патч настроек из отличий (то, что уходит в продукт). */
function patchFromDiff(diff) {
  const patch = {};
  for (const [p, v] of Object.entries(diff)) {
    if (v.to === undefined) continue;
    setPath(patch, p, clone(v.to));
  }
  return patch;
}

function fmtVal(v) {
  if (v === undefined) return '—';
  if (v === null) return 'авто';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/* ─────────────────────── схема настроек (гармошка) ─────────────────────── */

const num = (path, label, min, max, step) => ({ t: 'num', path, label, min, max, step });
const chk = (path, label) => ({ t: 'check', path, label });
const sel = (path, label, options) => ({ t: 'select', path, label, options });
const txt = (path, label) => ({ t: 'text', path, label });
const cols = (path, label, map) => ({ t: 'columns', path, label, map });

const CATS = [
  {
    id: 'sheet', title: 'Лист', items: [
      sel('paper', 'Бумага', () => Object.keys(PAPER).map(k => [k, `${k} (${PAPER[k].w}×${PAPER[k].h})`])),
      { t: 'check', path: 'orientation', label: 'Альбомная ориентация', invert: true },
      chk('frame', 'Рамка листа'),
      num('margin.l', 'Поле слева, мм', 0, 40, 1),
      num('margin.r', 'Поле справа, мм', 0, 40, 1),
      num('margin.t', 'Поле сверху, мм', 0, 40, 1),
      num('margin.b', 'Поле снизу, мм', 0, 40, 1)
    ]
  },
  {
    id: 'text', title: 'Текст и линии', items: [
      sel('text.font', 'Шрифт чертежа', () => [['roboto', 'Roboto'], ['jetbrains', 'JetBrains Mono'], ['gost', 'ГОСТ 2.304 тип А'], ['robotomono', 'Roboto Mono']]),
      num('text.size', 'Обычный текст, мм', 1, 8, 0.1),
      num('text.dim', 'Размеры, мм', 1, 8, 0.1),
      num('text.table', 'Таблицы, мм', 1, 8, 0.1),
      num('text.row', 'Высота строки, мм', 1, 12, 0.1),
      num('line.thin', 'Тонкая линия, мм', 0.05, 1, 0.01),
      num('line.contour', 'Толщина контура детали, мм', 0.05, 1.5, 0.01),
      num('line.operation', 'Толщина контуров пазов и отверстий, мм', 0.05, 1.5, 0.01),
      num('line.thick', 'Толстая линия, мм', 0.05, 1.5, 0.01),
      num('line.dim', 'Размерная линия, мм', 0.05, 1, 0.01),
      num('line.table', 'Линия таблиц, мм', 0.05, 1, 0.01),
      num('line.frame', 'Рамка листа, мм', 0.05, 2, 0.01)
    ]
  },
  {
    id: 'perspective', title: 'Вид модели (общие)', items: [
      { t: 'hint', text: 'Это значения по умолчанию. Ракурс, проекция и видимость каждой ячейки настраиваются в её параметрах контента.' },
      chk('title.perspective', 'Показывать вид модели'),
      sel('title.view', 'Ракурс', () => [
        ['default', '3/4 (объёмный)'],
        ['front', 'Спереди (орто)'],
        ['back', 'Сзади (орто)'],
        ['left', 'Слева (орто)'],
        ['right', 'Справа (орто)']
      ]),
      { t: 'hint', text: 'Спереди / сзади / слева / справа — ортогональная камера; азимут, наклон и FOV для них не используются.' },
      sel('title.projection', 'Проекция 3/4', () => [['perspective', 'Перспектива'], ['axonometric', 'Аксонометрия']]),
      chk('title.hiddenLines', 'Показывать невидимые линии'),
      sel('title.fitMode', 'Вписывание', () => [['contain', 'Сохранять пропорции'], ['cover', 'Заполнять (обрезка)']]),
      num('title.stretch', 'Коррекция ширины', 0.5, 2, 0.05),
      chk('title.autoView', 'Автоподбор ракурса 3/4'),
      num('title.azimuth', 'Азимут 3/4, градусы', -180, 180, 1),
      num('title.elevation', 'Наклон камеры 3/4, градусы', 0, 89, 1),
      num('title.fov', 'Угол перспективы (FOV) 3/4', 10, 90, 1)
    ]
  },
  {
    id: 'sheets', title: 'Состав комплекта', items: [
      chk('title.enabled', 'Титульный лист'),
      sel('title.mode', 'Вид титула', () => [['blocks', 'общий вид + сборки'], ['single', 'один лист']]),
      chk('title.blocks', 'Схемы сборок блоков'),
      sel('title.blockDepth', 'Уровень блоков', () => [['auto', 'авто'], ['1', '1'], ['2', '2'], ['3', '3']]),
      chk('title.positions', 'Таблица позиций на титуле'),
      chk('spec.enabled', 'Спецификация'),
      chk('spec.blocks', 'Спецификация по блокам'),
      chk('profiles.enabled', 'Чертежи профилей')
    ]
  }
];

/* ───────────────────────── отрисовка настроек ───────────────────────── */

function renderCats() {
  const host = document.getElementById('cats');
  host.innerHTML = '';
  CATS.forEach(cat => {
    const box = document.createElement('ui-collapsible');
    box.className = 'cat';
    box.dataset.cat = cat.id;
    box.open = !!state.openCats?.[cat.id];
    box.innerHTML = `<ui-collapsible-trigger><button type="button" class="cat-trigger"><span class="cat-chev">${icon('chevronRight', { size: 12 })}</span><span>${cat.title}</span><span class="badge"></span></button></ui-collapsible-trigger><ui-collapsible-panel hidden><div class="body"></div></ui-collapsible-panel>`;
    box.addEventListener('openchange', (e) => {
      state.openCats ||= {};
      state.openCats[cat.id] = !!(e.detail && e.detail.value);
      try { localStorage.setItem(LS + '.openCats', JSON.stringify(state.openCats)); } catch (e2) { /* storage unavailable */ }
    });
    const body = box.querySelector('.body');
    for (const it of cat.items) {
      const el = renderItem(it);
      if (el) body.appendChild(el);
    }
    host.appendChild(box);
  });
  updateCatState();
}

/** Обновляет счётчики и подсветку без пересоздания контролов/гармошки. */
function updateCatState() {
  const host = document.getElementById('cats');
  CATS.forEach(cat => {
    const det = host.querySelector(`.cat[data-cat="${CSS.escape(cat.id)}"]`);
    if (!det) return;
    const n = countChanged(cat);
    const badge = det.querySelector('.badge');
    badge.textContent = n || '';
    badge.classList.toggle('changed', !!n);
  });
  host.querySelectorAll('.row[data-path]').forEach(row => {
    const path = row.dataset.path;
    row.classList.toggle('is-changed', JSON.stringify(getPath(state.fmt, path)) !== JSON.stringify(getPath(state.defaults || DEFAULT_FORMAT, path)));
  });
}

function countChanged(cat) {
  const diff = flatDiff(state.fmt, state.defaults || DEFAULT_FORMAT);
  let n = 0;
  for (const it of cat.items) {
    if (!it.path) continue;
    for (const p of Object.keys(diff)) {
      if (p === it.path || p.startsWith(it.path + '.')) { n++; break; }
    }
  }
  return n;
}

function labelsPathFor(path) {
  if (path.endsWith('.columns')) return path.slice(0, -'.columns'.length) + '.labels';
  if (path.endsWith('Columns')) return path.slice(0, -'Columns'.length) + 'Labels';
  return null;
}

/**
 * Переиспользуемый список полей/колонок: включение, порядок перетаскиванием и
 * редактирование названия двойным кликом. Один вертикальный столбец — так
 * проще сравнивать названия и переставлять строки, чем в облаке чипов.
 */
function renderOrderList({ path, labelsPath, items }) {
  const wrap = document.createElement('div');
  wrap.className = 'col-list';
  wrap.setAttribute('role', 'list');
  const all = items.map(item => item.key);
  const current = (getPath(state.fmt, path) || []).filter(key => all.includes(key));
  const enabled = new Set(current);
  const labels = labelsPath ? { ...(getPath(state.fmt, labelsPath) || {}) } : {};
  const ordered = current.concat(all.filter(key => !enabled.has(key)));
  let dragKey = '';

  const defaultTitle = key => (items.find(item => item.key === key)?.title || key);
  const titleOf = key => {
    const custom = labelsPath ? String(labels[key] || '').trim() : '';
    return custom || defaultTitle(key);
  };
  const persistOrder = () => {
    const order = [...wrap.querySelectorAll('.col-row')].map(el => el.dataset.key);
    setPath(state.fmt, path, order.filter(key => enabled.has(key)));
    changed(path);
  };
  const persistLabel = (key, text) => {
    if (!labelsPath) return;
    const value = String(text || '').trim();
    if (!value || value === defaultTitle(key)) delete labels[key];
    else labels[key] = value;
    setPath(state.fmt, labelsPath, { ...labels });
    changed(labelsPath);
  };
  const clearDropMarks = () => {
    for (const el of wrap.querySelectorAll('.col-row')) el.classList.remove('drop-before', 'drop-after');
  };

  for (const key of ordered) {
    const el = document.createElement('div');
    el.className = 'col-row' + (enabled.has(key) ? '' : ' off');
    el.dataset.key = key;
    el.draggable = true;
    el.setAttribute('role', 'listitem');

    const grip = document.createElement('span');
    grip.className = 'col-grip';
    grip.title = 'Перетащите строку, чтобы изменить порядок';
    grip.innerHTML = icon('grip', { size: 12 });
    el.appendChild(grip);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = enabled.has(key);
    cb.title = 'Показывать колонку';
    cb.setAttribute('aria-label', 'Показывать: ' + titleOf(key));
    cb.onchange = () => {
      if (cb.checked) enabled.add(key); else enabled.delete(key);
      el.classList.toggle('off', !cb.checked);
      persistOrder();
    };
    el.appendChild(cb);

    const makeLabel = () => {
      const label = document.createElement('span');
      label.className = 'col-label';
      label.textContent = titleOf(key);
      label.title = labelsPath ? 'Двойной клик — переименовать' : titleOf(key);
      if (labelsPath) label.addEventListener('dblclick', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!label.isConnected) return;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'col-label-input';
        input.value = titleOf(key);
        input.maxLength = 80;
        input.setAttribute('aria-label', 'Название колонки');
        el.draggable = false;
        label.replaceWith(input);
        input.focus();
        input.select();
        let cancelled = false;
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
          else if (e.key === 'Escape') { e.preventDefault(); cancelled = true; input.blur(); }
        });
        input.addEventListener('blur', () => {
          if (!input.isConnected) return;
          if (!cancelled) persistLabel(key, input.value);
          el.draggable = true;
          input.replaceWith(makeLabel());
        }, { once: true });
      });
      return label;
    };
    el.appendChild(makeLabel());

    el.addEventListener('dragstart', ev => {
      if (ev.target.closest('input')) { ev.preventDefault(); return; }
      dragKey = key;
      el.classList.add('is-dragging');
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        try { ev.dataTransfer.setData('text/plain', key); } catch (e) { /* не критично */ }
      }
    });
    el.addEventListener('dragend', () => {
      dragKey = '';
      el.classList.remove('is-dragging');
      clearDropMarks();
    });
    el.addEventListener('dragover', ev => {
      if (!dragKey || dragKey === key) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const after = ev.clientY > r.top + r.height / 2;
      el.classList.toggle('drop-after', after);
      el.classList.toggle('drop-before', !after);
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
    el.addEventListener('drop', ev => {
      if (!dragKey || dragKey === key) return;
      ev.preventDefault();
      const dragged = [...wrap.querySelectorAll('.col-row')].find(row => row.dataset.key === dragKey);
      if (!dragged) return;
      const r = el.getBoundingClientRect();
      const after = ev.clientY > r.top + r.height / 2;
      if (after) el.after(dragged); else el.before(dragged);
      clearDropMarks();
      persistOrder();
    });

    wrap.appendChild(el);
  }
  return wrap;
}

function renderItem(it) {
  const addReset = row => {
    if (!it.path) return;
    const reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'field-reset'; reset.innerHTML = icon('refresh', { size: 12 });
    reset.title = 'Вернуть сохранённое значение по умолчанию';
    reset.setAttribute('aria-label', 'Сбросить ' + it.label);
    reset.onclick = () => {
      setPath(state.fmt, it.path, clone(getPath(state.defaults || DEFAULT_FORMAT, it.path)));
      changed(it.path);
      renderCats();
    };
    row.appendChild(reset);
  };
  if (it.t === 'hint') {
    const d = document.createElement('div');
    d.className = 'hint';
    d.textContent = it.text;
    return d;
  }
  const row = document.createElement('div');
  row.className = 'row';
  if (it.path) row.dataset.path = it.path;
  const lab = document.createElement('label');
  lab.textContent = it.label;
  row.appendChild(lab);

  if (it.t === 'check') {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = `setting-${++settingSeq}`;
    lab.htmlFor = cb.id;
    const cur = getPath(state.fmt, it.path);
    cb.checked = it.invert ? cur === 'landscape' : !!cur;
    cb.onchange = () => {
      setPath(state.fmt, it.path, it.invert ? (cb.checked ? 'landscape' : 'portrait') : cb.checked);
      changed(it.path);
    };
    const control = document.createElement('span');
    control.className = 'row-check';
    control.appendChild(cb);
    row.appendChild(control);
    addReset(row);
    return row;
  }
  if (it.t === 'num') {
    const inp = document.createElement('input');
    inp.type = 'number';
    if (it.min != null) inp.min = it.min;
    if (it.max != null) inp.max = it.max;
    inp.step = it.step != null ? it.step : 1;
    const cur = getPath(state.fmt, it.path);
    const def = getPath(state.defaults || DEFAULT_FORMAT, it.path);
    inp.value = cur == null ? (def == null ? '' : String(def)) : cur;
    inp.onchange = () => {
      setPath(state.fmt, it.path, inp.value === '' ? null : Number(inp.value));
      changed(it.path);
    };
    inp.onfocus = () => { state.previewPath = it.path; renderPreview(); };
    inp.onblur = () => { state.previewPath = ''; renderPreview(); };
    row.appendChild(inp);
    addReset(row);
    return row;
  }
  if (it.t === 'text') {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = getPath(state.fmt, it.path) || '';
    inp.onchange = () => { setPath(state.fmt, it.path, inp.value); changed(it.path); };
    inp.onfocus = () => { state.previewPath = it.path; renderPreview(); };
    inp.onblur = () => { state.previewPath = ''; renderPreview(); };
    row.appendChild(inp);
    addReset(row);
    return row;
  }
  if (it.t === 'select') {
    const sel = document.createElement('select');
    const cur = getPath(state.fmt, it.path);
    for (const [v, t] of it.options()) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t;
      if (String(cur) === String(v)) o.selected = true;
      sel.appendChild(o);
    }
    const syncTitle = () => { sel.title = sel.options[sel.selectedIndex]?.text || ''; };
    sel.onfocus = () => { state.previewPath = it.path; renderPreview(); };
    sel.onblur = () => { state.previewPath = ''; renderPreview(); };
    sel.onchange = () => {
      let v = sel.value;
      if (it.path === 'title.blockDepth' && v !== 'auto') v = Number(v);
      if (it.path === 'header.fields') {
        const fields = { 'order-title-date': ['order', 'title', 'date'], 'order-title': ['order', 'title'], 'order-title-sheet': ['order', 'title', 'sheet'], custom: state.fmt.header.fields || [] };
        v = fields[v] || state.fmt.header.fields || [];
      }
      setPath(state.fmt, it.path, v);
      syncTitle();
      changed(it.path);
    };
    syncTitle();
    row.appendChild(sel);
    addReset(row);
    return row;
  }
  if (it.t === 'list' || it.t === 'columns') {
    row.classList.add('row-wide');
    const items = it.t === 'columns'
      ? Object.keys(it.map).map(key => ({ key, title: it.map[key] || key }))
      : it.options.map(([key, title]) => ({ key, title: title || key }));
    row.appendChild(renderOrderList({ path: it.path, labelsPath: it.labelsPath, items }));
    return row;
  }
  if (it.t === 'sheetboxes') return renderSheetBoxes();
  return null;
}

/** Контейнер содержимого сборочных перспектив и спецификаций. */
function renderSheetBoxes() {
  const wrap = document.createElement('div');
  wrap.className = 'body';
  wrap.style.padding = '0';
  for (const [key, title] of [['overview', 'Общий вид'], ['title', 'Титульный лист'], ['assembly', 'Сборочный лист'], ['spec', 'Спецификация']]) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.path = `layout.sheets.${key}`;
    const label = document.createElement('label');
    label.textContent = title;
    row.appendChild(label);
    const box = getPath(state.fmt, `layout.sheets.${key}`) || {};
    for (const [field, caption] of [['x', 'X'], ['y', 'Y'], ['w', 'Ш'], ['h', 'В']]) {
      const input = document.createElement('input');
      input.type = 'number'; input.step = 0.5; input.placeholder = 'авто';
      input.title = `${caption}, мм`; input.style.width = '58px';
      input.value = box[field] == null ? '' : box[field];
      input.onchange = () => {
        const next = { ...(getPath(state.fmt, `layout.sheets.${key}`) || {}) };
        next[field] = input.value === '' ? null : Number(input.value);
        setPath(state.fmt, `layout.sheets.${key}`, next);
        changed(`layout.sheets.${key}`);
      };
      row.appendChild(input);
    }
    const addSelect = (field, caption, options) => {
      const label = document.createElement('label');
      label.textContent = caption + ' ';
      const select = document.createElement('select');
      select.title = caption;
      for (const [value, text] of options) {
        const option = document.createElement('option');
        option.value = value; option.textContent = text;
        select.appendChild(option);
      }
      select.value = box[field] || 'center';
      select.onchange = () => {
        const next = { ...(getPath(state.fmt, `layout.sheets.${key}`) || {}), [field]: select.value };
        setPath(state.fmt, `layout.sheets.${key}`, next);
        changed(`layout.sheets.${key}`);
      };
      label.appendChild(select); row.appendChild(label);
    };
    addSelect('growX', 'Рост X', [['start', 'от левого'], ['center', 'от центра'], ['end', 'от правого']]);
    addSelect('growY', 'Рост Y', [['start', 'от верхнего'], ['center', 'от центра'], ['end', 'от нижнего']]);
    addSelect('alignX', 'Контент X', [['start', 'слева'], ['center', 'по центру'], ['end', 'справа']]);
    addSelect('alignY', 'Контент Y', [['start', 'сверху'], ['center', 'по центру'], ['end', 'снизу']]);
    wrap.appendChild(row);
  }
  return wrap;
}

/* ────────────────────────── сборка и предпросмотр ────────────────────────── */

function currentParts() {
  return state.doc ? state.doc.parts : [];
}

function rebuild() {
  if (!state.model) { state.sheet = null; state.sheets = []; renderPreview(); return; }
  const t0 = performance.now();
  const preserveSheet = !!state.sheet;
  const drawing = buildDrawing(state.model, state.fmt, { preview: state.snapshot || null, brepMeshes: state.brepMeshes, autoPerspective: false, editor: true });
  state.doc = drawing.doc;
  state.sheets = drawing.sheets;
  const parts = currentParts();
  if (state.partIndex >= parts.length) state.partIndex = Math.max(0, parts.length - 1);
  const idx = document.getElementById('detailIndex');
  idx.max = String(Math.max(1, parts.length));
  idx.value = String(state.partIndex + 1);
  if (!preserveSheet) {
    const detailSheet = state.sheets.findIndex(sh => sh.kind === 'detail' && String(sh.parts?.[0]?.pos) === String(parts[state.partIndex]?.pos));
    if (detailSheet >= 0) state.sheetIndex = detailSheet;
  }
  state.sheetIndex = Math.min(state.sheetIndex, Math.max(0, state.sheets.length - 1));
  state.buildMs = Math.round(performance.now() - t0);
  state.sheet = state.sheets[state.sheetIndex] || null;
  const viewKey = sheetViewKey();
  if (viewKey !== state.viewKey) {
    state.viewKey = viewKey;
    if (state.fitMode) scheduleFit(state.fitMode);
  }
  renderPreview();
  renderDiff();
  updateSheetNav();
}

function updateSheetNav() {
  const sh = state.sheet;
  const details = state.sheets.filter(s => s.kind === 'detail');
  const idx = document.getElementById('detailIndex');
  const detailNo = sh?.kind === 'detail' ? details.findIndex(s => s === sh) + 1 : 0;
  idx.value = String(detailNo || state.partIndex + 1 || 1);
  const pageText = state.sheets.length
    ? `Лист ${state.sheetIndex + 1}/${state.sheets.length}${sh?.kind === 'detail' ? ` · Поз ${sh.parts?.[0]?.pos || '—'}` : ''}`
    : 'нет листов';
  const pageEl = document.getElementById('page');
  pageEl.textContent = pageText;
  pageEl.title = state.sheets.length ? `${pageText} · сборка ${state.buildMs || 0} мс` : pageText;
  document.getElementById('sheetKind').textContent = sh ? `(${sh.kind})` : '';
}

const previewHighlight = new Map();

/** Подсветка связанных элементов без перерисовки панели параметров. */
function clearPreviewHighlight() {
  for (const [el, attrs] of previewHighlight) {
    if (attrs.stroke != null) el.setAttribute('stroke', attrs.stroke);
    if (attrs.fill != null) el.setAttribute('fill', attrs.fill);
  }
  previewHighlight.clear();
}

function applyPreviewHighlight(path) {
  clearPreviewHighlight();
  const paper = document.getElementById('paper');
  if (!paper || !path) return;
  let selector = '';
  let color = token('--bv-accent');
  if (path.startsWith('detail.dim')) selector = '[data-tag="dimension"]';
  else if (path === 'line.contour') { selector = '[data-tag="contour"]'; color = token('--bv-ok'); }
  if (!selector) return;
  for (const el of paper.querySelectorAll(selector)) {
    const attrs = { stroke: el.getAttribute('stroke'), fill: el.getAttribute('fill') };
    previewHighlight.set(el, attrs);
    if (el.tagName.toLowerCase() === 'text') el.setAttribute('fill', color);
    else el.setAttribute('stroke', color);
  }
}

function renderPreview() {
  const paper = document.getElementById('paper');
  const sh = state.sheet;
  // Re-rendering replaces the cell settings panel; keep the sidebar scroll and
  // the focused control so changing alignment does not jump the menu to top.
  const aside = document.querySelector('main > aside');
  const scrollSelectors = ['main > aside', '#layoutCellSettings .flex-cell-settings', '#cats'];
  const scrollState = scrollSelectors.map(selector => [selector, document.querySelector(selector)?.scrollTop || 0]);
  const focusedSetting = document.activeElement?.dataset?.setting || document.activeElement?.dataset?.contentSetting || '';
  const focusKind = document.activeElement?.dataset?.setting ? 'setting' : focusedSetting ? 'contentSetting' : '';
  if (!sh) { paper.innerHTML = '<div class="drop">Загрузите модель (.b3d или .model.xml)</div>'; return; }
  const accent = token('--bv-accent');
  const contourAccent = token('--bv-ok');
  const previewSheet = { ...sh, scene: (sh.scene || []).map(item => {
    const copy = { ...item };
    const dimActive = state.previewPath?.startsWith('detail.dim');
    if (dimActive && (item.tag === 'dimension' || item.dim)) {
      copy.s = accent; copy.color = accent; copy.w = Math.max(Number(item.w) || 0, 0.55); copy.lw = Math.max(Number(item.lw) || 0, 0.55);
    } else if (state.previewPath === 'line.contour' && item.tag === 'contour') {
      copy.s = contourAccent; copy.w = Math.max(Number(item.w) || 0, 0.75); copy.lw = Math.max(Number(item.lw) || 0, 0.75);
    } else if (state.previewPath?.startsWith('title.') && item.tag === 'perspective') {
      copy.s = accent; copy.w = Math.max(Number(item.w) || 0, 0.55);
    }
    return copy;
  }) };
  const svg = renderSvg(previewSheet, { font: state.fmt.text.font });
  const overlay = state.showBoxes ? buildOverlay(sh) : '';
  paper.innerHTML = svg.replace('</svg>', overlay + '</svg>');
  const fontNames = { jetbrains: 'JetBrains Mono', gost: 'GOST 2.304-81 Type A', robotomono: 'Roboto Mono' };
  paper.querySelectorAll('text').forEach(text => { if (fontNames[state.fmt.text.font]) text.style.fontFamily = `${fontNames[state.fmt.text.font]}, monospace`; });
  paper.style.width = Math.round(sh.width * state.zoom) + 'px';
  paper.style.height = Math.round(sh.height * state.zoom) + 'px';
  paper.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px)`;
  const el = paper.querySelector('svg');
  if (el) { el.style.width = '100%'; el.style.height = 'auto'; }
  bindOverlay(paper, sh);
  renderFlexSheetEditor(paper, sh);
  updateSheetNav();
  const restore = () => {
    if (focusedSetting) document.querySelector(`#layoutCellSettings [data-${focusKind}="${focusedSetting}"]`)?.focus({ preventScroll: true });
    for (const [selector, top] of scrollState) {
      const el = document.querySelector(selector);
      if (el && top) el.scrollTop = top;
    }
  };
  restore();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore);
}

/* ─────────────────────── навигация по листу ─────────────────────── */

function sheetViewKey(sheet = state.sheet) {
  return sheet ? `${sheet.kind}:${sheet.width}x${sheet.height}` : '';
}

function syncZoomField() {
  const input = document.getElementById('zoom');
  if (input) input.value = String(Math.round(state.zoom * 100) / 100);
}

function applyPaperTransform() {
  const paper = document.getElementById('paper');
  if (paper) paper.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px)`;
}

/** Меняет только масштаб листа, не перестраивая SVG и оверлеи. */
function applyViewSize() {
  const paper = document.getElementById('paper');
  const sh = state.sheet;
  if (!paper || !sh) return;
  paper.style.width = Math.round(sh.width * state.zoom) + 'px';
  paper.style.height = Math.round(sh.height * state.zoom) + 'px';
  const svg = paper.querySelector('svg');
  if (svg) { svg.style.width = '100%'; svg.style.height = 'auto'; }
  applyPaperTransform();
}

/** Вписывает лист в свободную область: целиком или по ширине. */
function fitToView(mode = 'page') {
  const preview = document.querySelector('section.preview');
  const sh = state.sheet;
  if (!preview || !sh) return;
  const barH = preview.querySelector('.sheetbar')?.offsetHeight || 0;
  const pad = 12;
  const availW = preview.clientWidth - pad * 2;
  const availH = preview.clientHeight - barH - pad * 2;
  if (availW < 20 || availH < 20) return;
  const zx = availW / sh.width;
  const zy = availH / sh.height;
  const fit = mode === 'width' ? zx : Math.min(zx, zy);
  state.fitMode = mode;
  state.zoom = Math.round(Math.max(0.25, Math.min(12, fit)) * 100) / 100;
  const paperW = sh.width * state.zoom;
  const paperH = sh.height * state.zoom;
  const areaH = preview.clientHeight - barH;
  state.pan = {
    x: Math.round((preview.clientWidth - paperW) / 2 - pad),
    y: Math.round((areaH - paperH) / 2 - pad)
  };
  syncZoomField();
  renderPreview();
}

/** Зум вокруг точки под курсором. */
function zoomAt(factor, clientX, clientY) {
  const paper = document.getElementById('paper');
  if (!paper || !state.sheet) return;
  const next = Math.max(0.25, Math.min(12, state.zoom * factor));
  if (Math.abs(next - state.zoom) < 0.001) return;
  const rect = paper.getBoundingClientRect();
  const k = next / state.zoom;
  state.pan.x += (clientX - rect.left) * (1 - k);
  state.pan.y += (clientY - rect.top) * (1 - k);
  state.zoom = Math.round(next * 100) / 100;
  state.fitMode = null;
  syncZoomField();
  applyViewSize();
}

function setPanMode(on) {
  state.panMode = !!on;
  const preview = document.querySelector('section.preview');
  const button = document.getElementById('pan');
  preview?.classList.toggle('is-pan', state.panMode);
  button?.classList.toggle('on', state.panMode);
  button?.setAttribute('aria-pressed', String(state.panMode));
}

/** Вписать после загрузки модели / смены листа, когда размеры уже посчитаны. */
function scheduleFit(mode = 'page') {
  state.fitMode = mode;
  const run = () => { if (state.sheet) fitToView(mode); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else run();
}

/** Рамки контейнеров поверх чертежа. */
function buildOverlay(sh) {
  const boxes = sh.boxes || {};
  const entries = [];
  for (const [boxKey, box] of Object.entries(boxes)) {
    if (!boxKey.startsWith('cell:') || !box) continue;
    const node = findLayoutNode(layoutTreeFor(state.fmt, sh.kind), box.cellId);
    entries.push({ key: box.cellId, title: node?.content || 'Ячейка', path: '', box });
  }
  let s = '<g class="ov">';
  for (const { key, title } of entries) {
    const b = entries.find(entry => entry.key === key)?.box || boxes[key];
    if (!b) continue;
    const w = Math.max(0.5, b.w), h = Math.max(0.5, b.h);
    s += `<rect class="box${state.selectedLayoutId === key ? ' multi' : ''}" data-layout-id="${key}" x="${b.x}" y="${b.y}" width="${w}" height="${h}"/>`;
    s += `<text x="${b.x + 0.6}" y="${b.y + 3}">${title}</text>`;
    s += `<text class="box-size" data-size="${key}" x="${b.x + w / 2}" y="${b.y + h / 2}" text-anchor="middle">${w.toFixed(1)} × ${h.toFixed(1)} мм</text>`;
    {
      s += `<text class="cell-content" x="${b.x + w / 2}" y="${b.y + h / 2}" text-anchor="middle">${String(b.content || title).replace(/[&<>\"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&apos;' }[ch]))}</text>`;
    }
  }
  s += '</g>';
  return s;
}

function renderFlexSheetEditor(paper, sheet) {
  paper.querySelector('.flex-overlay')?.remove();
  const settingsPanel = document.getElementById('layoutCellSettings');
  const libraryPanel = document.getElementById('layoutLibrary');
  const previousSettings = settingsPanel?.querySelector('.flex-more-settings');
  if (previousSettings) state.flexSettingsOpen = previousSettings.open;
  if (settingsPanel) { settingsPanel.innerHTML = ''; settingsPanel.hidden = true; }
  if (libraryPanel) libraryPanel.innerHTML = '';
  const kind = sheet?.kind;
  const tree = kind ? layoutTreeFor(state.fmt, kind) : null;
  if (!tree || !sheet.boxes || state.fmt.layout?.mode === 'legacy') return;
  // In flex mode the legacy single-container panel is not the layout owner;
  // keeping its stale selection would show controls that no longer do anything.
  const overlay = document.createElement('div');
  overlay.className = 'flex-overlay';
  const contentItems = LAYOUT_CONTENTS[kind] || LAYOUT_CONTENTS.detail;
  const labelOf = key => contentItems.find(([value]) => value === key)?.[1] || key || 'Пустая ячейка';
  const cellNodes = [];
  const visit = node => { if (Array.isArray(node.children) && node.children.length) node.children.forEach(visit); else cellNodes.push(node); };
  visit(tree);
  const byId = new Map(cellNodes.map(node => [node.id, node]));
  const cellBoxes = cellNodes.map(node => ({ node, box: sheet.boxes[`cell:${node.id}`] })).filter(item => item.box);
  if (!cellBoxes.length) return;
  // Контент считается занятым по дереву, даже если ячейка сейчас пустая и её
  // нет в sheet.boxes (например, спецификация без строк): иначе он висел бы
  // в «свободном контенте» и его можно было бы назначить второй раз.
  const used = new Set(cellNodes.map(node => node.content).filter(Boolean));
  const library = document.createElement('div'); library.className = 'flex-library';
  const libraryTitle = document.createElement('strong');
  libraryTitle.insertAdjacentHTML('afterbegin', icon('plus', { size: 14 }));
  libraryTitle.appendChild(document.createTextNode('Свободный контент'));
  library.appendChild(libraryTitle);
  const addToLibrary = (content, sourceId = null) => {
    if (sourceId) setCurrentTemplate(setLayoutContent(currentLayoutTree(), sourceId, null));
    state.draggingContent = null;
  };
  for (const [value, label] of contentItems) {
    if (used.has(value)) continue;
    const chip = document.createElement('div'); chip.className = 'flex-library-item'; chip.textContent = label; chip.draggable = true;
    chip.addEventListener('dragstart', ev => { state.draggingContent = { content: value, sourceId: null }; ev.dataTransfer?.setData('text/plain', value); });
    library.appendChild(chip);
  }
  library.addEventListener('dragover', ev => { if (state.draggingContent?.sourceId) ev.preventDefault(); });
  library.addEventListener('drop', ev => { ev.preventDefault(); const drag = state.draggingContent; if (drag?.sourceId) addToLibrary(drag.content, drag.sourceId); });
  if (libraryPanel && library.children.length > 1) libraryPanel.appendChild(library);
  else if (libraryPanel) libraryPanel.innerHTML = '<div class="hint">Все доступные элементы уже размещены в ячейках.</div>';
  for (const { node, box } of cellBoxes) {
    const cell = document.createElement('div');
    cell.className = `flex-hit-cell${node.id === state.selectedLayoutId ? ' is-selected' : ''}${node.id === state.hoveredLayoutId ? ' is-hovered' : ''}${node.content ? ' has-content' : ' is-empty'}`;
    cell.dataset.cellId = node.id;
    cell.style.left = `${box.x / sheet.width * 100}%`; cell.style.top = `${box.y / sheet.height * 100}%`;
    cell.style.width = `${box.w / sheet.width * 100}%`; cell.style.height = `${box.h / sheet.height * 100}%`;
    const label = document.createElement('span'); label.className = 'flex-cell-label'; label.textContent = labelOf(node.content); cell.appendChild(label);
    cell.addEventListener('pointerenter', () => { state.hoveredLayoutId = node.id; cell.classList.add('is-hovered'); });
    cell.addEventListener('pointerleave', () => { if (state.hoveredLayoutId === node.id) state.hoveredLayoutId = ''; cell.classList.remove('is-hovered'); });
    cell.addEventListener('click', ev => {
      if (ev.target.closest('.flex-cell-menu')) return;
      state.selectedLayoutId = node.id; state.flexSettingsOpen = true; renderPreview();
    });
    cell.draggable = !!node.content;
    cell.addEventListener('dragstart', ev => { if (!node.content) { ev.preventDefault(); return; } state.draggingContent = { content: node.content, sourceId: node.id }; ev.dataTransfer?.setData('text/plain', node.content); });
    cell.addEventListener('dragover', ev => { if (state.draggingContent) { ev.preventDefault(); cell.classList.add('drag-target'); } });
    cell.addEventListener('dragleave', () => cell.classList.remove('drag-target'));
    cell.addEventListener('drop', ev => {
      ev.preventDefault(); ev.stopPropagation(); cell.classList.remove('drag-target');
      const drag = state.draggingContent; state.draggingContent = null;
      if (!drag || drag.sourceId === node.id) return;
      const current = currentLayoutTree();
      const nextContent = findLayoutNode(current, node.id)?.content || null;
      let next = drag.sourceId ? setLayoutContent(current, drag.sourceId, nextContent) : current;
      next = setLayoutContent(next, node.id, drag.content);
      setCurrentTemplate(next);
    });
    overlay.appendChild(cell);
  }
  const subtreeBox = node => {
    if (!Array.isArray(node.children) || !node.children.length) return sheet.boxes[`cell:${node.id}`] || null;
    const children = node.children.map(subtreeBox).filter(Boolean);
    if (!children.length) return null;
    const x = Math.min(...children.map(b => b.x)), y = Math.min(...children.map(b => b.y));
    const right = Math.max(...children.map(b => b.x + b.w)), bottom = Math.max(...children.map(b => b.y + b.h));
    return { x, y, w: right - x, h: bottom - y };
  };
  const addDividers = parent => {
    if (!Array.isArray(parent.children) || !parent.children.length) return;
    const parentBox = subtreeBox(parent);
    if (!parentBox) return;
    const horizontal = parent.direction !== 'column';
    parent.children.slice(0, -1).forEach((child, i) => {
      const a = subtreeBox(child), b = subtreeBox(parent.children[i + 1]);
      if (!a || !b) return;
      const divider = document.createElement('div'); divider.className = `flex-divider ${horizontal ? 'is-vertical' : 'is-horizontal'}`;
      if (horizontal) {
        const x = (a.x + a.w + b.x) / 2;
        divider.style.left = `${x / sheet.width * 100}%`; divider.style.top = `${parentBox.y / sheet.height * 100}%`;
        divider.style.height = `${parentBox.h / sheet.height * 100}%`;
      } else {
        const y = (a.y + a.h + b.y) / 2;
        divider.style.top = `${y / sheet.height * 100}%`; divider.style.left = `${parentBox.x / sheet.width * 100}%`;
        divider.style.width = `${parentBox.w / sheet.width * 100}%`;
      }
      divider.title = `Перетащите, чтобы изменить размер ячеек; ${horizontal ? 'вертикальный' : 'горизонтальный'} разделитель`;
      divider.addEventListener('pointerdown', ev => beginFlexResize(ev, parent, i, horizontal, divider, sheet));
      overlay.appendChild(divider);
    });
    parent.children.forEach(addDividers);
  };
  addDividers(tree);
  const selected = byId.get(state.selectedLayoutId);
  if (selected) {
    const box = sheet.boxes[`cell:${selected.id}`];
    if (box) {
      const menu = document.createElement('div'); menu.className = 'flex-cell-menu';
      // Меню живёт в левой панели (position: static), а не поверх листа:
      // координаты ячейки и translateY(-100%) уводили его за пределы окна,
      // поэтому у нижних ячеек не было видно ни параметров, ни «Удалить».
      menu.addEventListener('pointerdown', ev => ev.stopPropagation());
      menu.addEventListener('click', ev => ev.stopPropagation());
      const title = document.createElement('strong');
      title.insertAdjacentHTML('afterbegin', icon('sliders', { size: 14 }));
      title.appendChild(document.createTextNode(labelOf(selected.content)));
      menu.appendChild(title);
      const actions = document.createElement('div'); actions.className = 'flex-menu-actions';
      const button = (text, iconName, titleText, action, danger = false) => {
        const el = document.createElement('button');
        el.type = 'button'; el.title = titleText; el.className = danger ? 'is-danger' : '';
        el.innerHTML = icon(iconName, { size: 14 }) + `<span>${text}</span>`;
        el.onclick = action; actions.appendChild(el); return el;
      };
      button('Вертикально', 'columns', 'Разделить вертикально: левая и правая ячейки', () => splitSelectedCell('row'));
      button('Горизонтально', 'rows', 'Разделить горизонтально: верхняя и нижняя ячейки', () => splitSelectedCell('column'));
      button('Удалить', 'trash', 'Удалить ячейку', () => { const parent = findLayoutParent(currentLayoutTree(), selected.id); if (parent) { setCurrentTemplate(removeLayoutNode(currentLayoutTree(), selected.id)); state.selectedLayoutId = ''; } }, true);
      menu.appendChild(actions);
      const content = document.createElement('select'); content.className = 'flex-content-select'; content.setAttribute('aria-label', 'Контент ячейки');
      const empty = document.createElement('option'); empty.value = ''; empty.textContent = 'Без контента'; content.appendChild(empty);
      for (const [value, label] of contentItems) { const option = document.createElement('option'); option.value = value; option.textContent = label; content.appendChild(option); }
      content.value = selected.content || '';
      content.onchange = () => setCurrentTemplate(setLayoutContent(currentLayoutTree(), selected.id, content.value || null));
      menu.appendChild(content);
      if (selected.content) button('Убрать контент', 'minus', 'Вернуть контент в библиотеку', () => setCurrentTemplate(setLayoutContent(currentLayoutTree(), selected.id, null)));
      const settings = document.createElement('details'); settings.className = 'flex-more-settings';
      settings.open = state.flexSettingsOpen;
      const summary = document.createElement('summary');
      summary.innerHTML = icon('chevronRight', { size: 12 }) + '<span>Параметры контента</span>';
      summary.addEventListener('click', () => setTimeout(() => { state.flexSettingsOpen = settings.open; }, 0));
      settings.appendChild(summary);
      const settingsHost = document.createElement('div'); settingsHost.className = 'flex-cell-settings'; settings.appendChild(settingsHost);
      menu.appendChild(settings);
      if (settingsPanel) { settingsPanel.hidden = false; settingsPanel.appendChild(menu); }
      renderLayoutCellSettings(settingsHost);
    }
  }
  paper.appendChild(overlay);
}

function findLayoutParent(tree, id, parent = null) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.id === id) return parent;
  for (const child of tree.children || []) { const found = findLayoutParent(child, id, tree); if (found) return found; }
  return null;
}

function splitSelectedCell(direction) {
  const tree = currentLayoutTree(), selected = findLayoutNode(tree, state.selectedLayoutId);
  if (!selected || (Array.isArray(selected.children) && selected.children.length)) return;
  const nextId = `${state.sheet.kind}-cell-${Date.now().toString(36)}`;
  setCurrentTemplate(splitLayoutNode(tree, selected.id, direction, nextId));
  state.selectedLayoutId = nextId;
}

function beginFlexResize(ev, parent, index, horizontal, handle, sheet) {
  ev.preventDefault(); ev.stopPropagation();
  const first = parent.children[index], second = parent.children[index + 1];
  const firstBox = subtreeFlexBounds(first, sheet.boxes), secondBox = subtreeFlexBounds(second, sheet.boxes);
  if (!firstBox || !secondBox) return;
  const initial = horizontal ? firstBox.w : firstBox.h;
  const total = initial + (horizontal ? secondBox.w : secondBox.h);
  const start = horizontal ? ev.clientX : ev.clientY;
  handle.dataset.base = horizontal ? handle.style.left : handle.style.top;
  const rect = document.querySelector('#paper svg').getBoundingClientRect();
  const pixelsPerUnit = (horizontal ? rect.width / sheet.width : rect.height / sheet.height);
  const onMove = moveEvent => {
    const delta = (horizontal ? moveEvent.clientX : moveEvent.clientY) - start;
    const next = Math.max(total * 0.08, Math.min(total * 0.92, initial + delta / pixelsPerUnit));
    const shift = (next - initial) * pixelsPerUnit;
    if (horizontal) handle.style.left = `calc(${handle.dataset.base} + ${shift}px)`;
    else handle.style.top = `calc(${handle.dataset.base} + ${shift}px)`;
    handle.classList.add('is-dragging');
    handle.dataset.ratio = String(next / total);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
    const ratio = Number(handle.dataset.ratio);
    handle.classList.remove('is-dragging'); handle.style.removeProperty('left'); handle.style.removeProperty('top'); delete handle.dataset.ratio; delete handle.dataset.base;
    if (!Number.isFinite(ratio)) return;
    const current = currentLayoutTree();
    let nextTree = current;
    for (const child of parent.children) {
      const box = subtreeFlexBounds(child, sheet.boxes);
      const extent = box ? (horizontal ? box.w : box.h) : 0;
      const priority = Math.max(0.01, Number(child.priority ?? 1));
      nextTree = updateLayoutNode(nextTree, child.id, { flex: Math.max(0.01, extent / priority), basis: 0 });
    }
    const firstExtent = total * ratio;
    const secondExtent = total - firstExtent;
    nextTree = updateLayoutNode(nextTree, first.id, { flex: Math.max(0.01, firstExtent / Math.max(0.01, Number(first.priority ?? 1))), basis: 0 });
    nextTree = updateLayoutNode(nextTree, second.id, { flex: Math.max(0.01, secondExtent / Math.max(0.01, Number(second.priority ?? 1))), basis: 0 });
    setCurrentTemplate(nextTree);
  };
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp, { once: true });
}

function subtreeFlexBounds(node, boxes) {
  if (!Array.isArray(node.children)) return boxes[`cell:${node.id}`] || null;
  const children = node.children.map(child => subtreeFlexBounds(child, boxes)).filter(Boolean);
  if (!children.length) return null;
  const x = Math.min(...children.map(b => b.x)), y = Math.min(...children.map(b => b.y));
  const right = Math.max(...children.map(b => b.x + b.w)), bottom = Math.max(...children.map(b => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

function currentLayoutTree() {
  const kind = state.sheet?.kind;
  if (!kind) return null;
  // Для повреждённого/старого шаблона layoutTreeFor отдаёт резервное дерево,
  // по которому уже построены боксы листа. Редактировать нужно именно его,
  // иначе выбранной на листе ячейки нет в state.fmt и её нельзя изменить.
  return layoutTreeFor(state.fmt, kind) || state.fmt.layout?.templates?.[kind] || null;
}
function setCurrentTemplate(tree) {
  if (!state.sheet) return;
  setPath(state.fmt, `layout.templates.${state.sheet.kind}`, tree);
  changed(`layout.templates.${state.sheet.kind}`);
}
function updateNode(id, update) {
  const tree = currentLayoutTree();
  if (tree) setCurrentTemplate(updateLayoutNode(tree, id, update));
}
function updateSelectedLayoutNode(update) {
  if (!state.selectedLayoutId) return;
  const node = findLayoutNode(currentLayoutTree(), state.selectedLayoutId);
  const next = { ...update };
  // A cell that hugs its content has no free space, so alignment has nothing
  // to move. Give it a flex share the first time alignment/growth is changed.
  if (Object.keys(update).some(key => ['alignX', 'alignY', 'grow'].includes(key)) && node && !(Number(node.flex) > 0)) {
    next.flex = 1;
  }
  updateNode(state.selectedLayoutId, next);
}

function renderLayoutCellSettings(host) {
  const tree = currentLayoutTree();
  const node = tree && findLayoutNode(tree, state.selectedLayoutId);
  if (!node || (Array.isArray(node.children) && node.children.length)) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false; host.innerHTML = '';
  const field = (label, control) => { const row = document.createElement('label'); row.className = 'layout-setting'; row.append(document.createTextNode(label), control); host.appendChild(row); };
  const number = (label, key, min = 0, step = 1) => {
    const input = document.createElement('input'); input.type = 'number'; input.min = String(min); input.step = String(step); input.value = String(node[key] ?? (key === 'priority' ? 1 : 0));
    input.dataset.setting = key; input.onchange = () => { const value = Math.max(min, Number(input.value) || 0); updateSelectedLayoutNode({ [key]: value }); input.value = String(value); }; field(label, input);
  };
  const select = (label, key, choices) => {
    const control = document.createElement('select'); control.dataset.setting = key;
    for (const [value, text] of choices) { const option = document.createElement('option'); option.value = value; option.textContent = text; control.appendChild(option); }
    control.value = node[key] || choices[0][0]; control.onchange = () => updateSelectedLayoutNode({ [key]: control.value }); field(label, control);
  };
  number('Доля flex', 'flex', 0, 0.1);
  const hug = document.createElement('button');
  hug.type = 'button';
  hug.innerHTML = icon('fit', { size: 13 }) + '<span>По размеру контента</span>';
  hug.title = 'flex=0: ячейка занимает натуральную высоту таблицы, а чертёж/вид поджимается. Шрифт таблицы не уменьшается.';
  hug.onclick = () => updateSelectedLayoutNode({ flex: 0, basis: 0, fit: 'intrinsic' });
  field('Размер ячейки', hug);
  number('Приоритет', 'priority', 0, 0.1);
  const margin = node.margin && typeof node.margin === 'object' ? node.margin : {};
  const margins = document.createElement('fieldset'); margins.className = 'layout-margins';
  const legend = document.createElement('legend'); legend.textContent = 'Отступы контента, мм'; margins.appendChild(legend);
  for (const [key, label] of [['top', 'Сверху'], ['right', 'Справа'], ['bottom', 'Снизу'], ['left', 'Слева']]) {
    const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.step = '0.5'; input.value = String(margin[key] ?? (Number(node.margin) || 0));
    input.setAttribute('aria-label', label); input.dataset.margin = key;
    input.onchange = () => updateSelectedLayoutNode({ margin: { ...(node.margin && typeof node.margin === 'object' ? node.margin : {}), [key]: Math.max(0, Number(input.value) || 0) } });
    const labelEl = document.createElement('label'); labelEl.append(document.createTextNode(label), input); margins.appendChild(labelEl);
  }
  host.appendChild(margins);
  select('Вписывание', 'fit', [['contain', 'Вписать целиком'], ['intrinsic', 'Натуральный размер']]);
  select('Выравнивание X', 'alignX', [['start', 'Начало'], ['center', 'Центр'], ['end', 'Конец']]);
  select('Выравнивание Y', 'alignY', [['start', 'Начало'], ['center', 'Центр'], ['end', 'Конец']]);
  select('Рост контента', 'grow', [['start', 'От начала'], ['center', 'Из центра'], ['end', 'От конца']]);
  renderSpecificContentSettings(host, node);
}

function renderSpecificContentSettings(host, node) {
  const content = node.content;
  const kind = state.sheet?.kind;
  const section = title => {
    const fieldset = document.createElement('fieldset'); fieldset.className = 'specific-content-settings';
    const legend = document.createElement('legend'); legend.textContent = title; fieldset.appendChild(legend); host.appendChild(fieldset);
    return fieldset;
  };
  const add = (parent, path, label, type = 'checkbox', options = [], min = 0, step = 0.5) => {
    const row = document.createElement('label'); row.className = 'layout-setting specific-content-setting';
    const caption = document.createElement('span'); caption.textContent = label; row.appendChild(caption);
    let input;
    if (type === 'select') {
      input = document.createElement('select');
      for (const [value, text] of options) { const option = document.createElement('option'); option.value = value; option.textContent = text; input.appendChild(option); }
      input.value = getPath(state.fmt, path) ?? options[0]?.[0] ?? '';
      input.onchange = () => { setPath(state.fmt, path, input.value); changed(path); };
    } else if (type === 'number') {
      input = document.createElement('input'); input.type = 'number'; input.min = String(min); input.step = String(step); input.value = String(getPath(state.fmt, path) ?? 0);
      input.onchange = () => { setPath(state.fmt, path, Math.max(min, Number(input.value) || 0)); changed(path); };
    } else if (type === 'text') {
      input = document.createElement('input'); input.type = 'text'; input.value = getPath(state.fmt, path) || '';
      input.onchange = () => { setPath(state.fmt, path, input.value); changed(path); };
    } else {
      input = document.createElement('input'); input.type = 'checkbox'; input.checked = !!getPath(state.fmt, path);
      input.onchange = () => { setPath(state.fmt, path, input.checked); changed(path); };
    }
    input.dataset.contentSetting = path;
    input.onfocus = () => { state.previewPath = path; applyPreviewHighlight(path); };
    input.onblur = () => { state.previewPath = ''; clearPreviewHighlight(); };
    row.appendChild(input); parent.appendChild(row);
  };
  const addHeaderField = (parent, key, label) => {
    const row = document.createElement('label'); row.className = 'layout-setting specific-content-setting';
    const caption = document.createElement('span'); caption.textContent = label; row.appendChild(caption);
    const input = document.createElement('input'); input.type = 'checkbox'; input.checked = (state.fmt.header.fields || []).includes(key);
    input.dataset.contentSetting = `header.fields.${key}`;
    input.onchange = () => {
      const fields = (state.fmt.header.fields || []).filter(field => field !== key);
      const order = ['order', 'title', 'date', 'sheet', 'total'];
      if (input.checked) fields.push(key);
      fields.sort((a, b) => (order.includes(a) ? order.indexOf(a) : order.length) - (order.includes(b) ? order.indexOf(b) : order.length));
      state.fmt.header.fields = fields; changed('header.fields');
    };
    row.appendChild(input); parent.appendChild(row);
  };
  const addColumns = (parent, path, label, map) => {
    const row = renderItem({ t: 'columns', path, label, map, labelsPath: labelsPathFor(path) });
    if (row) parent.appendChild(row);
  };
  const addList = (parent, path, label, options) => {
    const row = renderItem({ t: 'list', path, label, options, labelsPath: path === 'titleBlock.fields' ? 'titleBlock.fieldLabels' : null });
    if (row) parent.appendChild(row);
  };

  // ── вид модели: у каждой ячейки свои параметры ──────────────────────
  if (isModelViewContent(kind, content)) {
    const group = section('Вид изделия');
    const local = node.view && typeof node.view === 'object' ? node.view : {};
    const cfg = modelViewConfig(state.fmt, node);
    const setView = (key, value) => updateSelectedLayoutNode({ view: { ...local, [key]: value } });
    const addView = (label, key, type = 'checkbox', options = [], min = 0, step = 1) => {
      const row = document.createElement('label'); row.className = 'layout-setting specific-content-setting view-cell-setting';
      const caption = document.createElement('span'); caption.textContent = label; row.appendChild(caption);
      let input;
      if (type === 'select') {
        input = document.createElement('select');
        for (const [value, text] of options) { const option = document.createElement('option'); option.value = value; option.textContent = text; input.appendChild(option); }
        input.value = cfg[key];
        input.onchange = () => setView(key, input.value);
      } else if (type === 'number') {
        input = document.createElement('input'); input.type = 'number'; input.min = String(min); input.step = String(step); input.value = String(cfg[key]);
        input.onchange = () => setView(key, Math.max(min, Number(input.value) || 0));
      } else {
        input = document.createElement('input'); input.type = 'checkbox'; input.checked = cfg[key] !== false;
        input.onchange = () => setView(key, input.checked);
      }
      input.dataset.cellView = key;
      input.onfocus = () => { state.previewPath = `title.${key}`; applyPreviewHighlight(state.previewPath); };
      input.onblur = () => { state.previewPath = ''; clearPreviewHighlight(); };
      row.appendChild(input); group.appendChild(row);
    };
    addView('Ракурс', 'view', 'select', [
      ['default', '3/4 (объёмный)'], ['front', 'Спереди (орто)'], ['back', 'Сзади (орто)'],
      ['left', 'Слева (орто)'], ['right', 'Справа (орто)']
    ]);
    addView('Проекция 3/4', 'projection', 'select', [['perspective', 'Перспектива'], ['axonometric', 'Аксонометрия']]);
    addView('Невидимые линии', 'hiddenLines');
    addView('Вписывание', 'fitMode', 'select', [['contain', 'Сохранять пропорции'], ['cover', 'Заполнять (обрезка)']]);
    addView('Коррекция ширины', 'stretch', 'number', [], 0.5, 0.05);
    addView('Автоподбор 3/4', 'autoView');
    addView('Азимут 3/4, градусы', 'azimuth', 'number', [], -180, 1);
    addView('Наклон 3/4, градусы', 'elevation', 'number', [], 0, 1);
    addView('Угол перспективы (FOV) 3/4', 'fov', 'number', [], 10, 1);
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.innerHTML = icon('refresh', { size: 13 }) + '<span>Как в общих настройках</span>';
    reset.title = 'Убрать индивидуальные настройки этого вида';
    reset.onclick = () => updateSelectedLayoutNode({ view: null });
    const resetRow = document.createElement('label'); resetRow.className = 'layout-setting view-cell-setting';
    resetRow.append(document.createTextNode('Сбросить вид ячейки'), reset);
    group.appendChild(resetRow);
  }

  if (content === 'header') {
    const group = section('Наполнение шапки');
    add(group, 'header.dateOverride', 'Дата печати', 'text');
    add(group, 'header.height', 'Высота шапки, мм', 'number');
    for (const [key, label] of [['order', 'Заказ'], ['title', 'Название чертежа'], ['date', 'Дата'], ['product', 'Изделие'], ['article', 'Артикул'], ['material', 'Материал'], ['sheet', 'Номер листа'], ['total', 'Всего листов']]) addHeaderField(group, key, label);
    add(group, 'header.enabled', 'Показывать шапку');
  }

  // ── чертёж детали: всё, что относится к виду и его оформлению ───────
  if (kind === 'detail' && content === 'view') {
    const viewGroup = section('Вид детали');
    add(viewGroup, 'detail.grain', 'Направление текстуры');
    add(viewGroup, 'detail.blankView', 'Заготовка рядом');
    add(viewGroup, 'detail.backView', 'Обратная сторона');
    add(viewGroup, 'detail.twoSided', 'Обе стороны на листе');
    add(viewGroup, 'detail.gutter', 'Отступ от края, мм', 'number', [], 0, 1);
    add(viewGroup, 'detail.sideGap', 'Зазор между сторонами, мм', 'number', [], 0, 0.5);
    add(viewGroup, 'detail.scaleMode', 'Масштаб вида', 'select', [['auto', 'Авто (вписать)'], ['step5', 'Кратно 5'], ['custom', 'Ввод знаменателя']]);
    add(viewGroup, 'detail.scaleDenominator', 'Знаменатель масштаба (1:N)', 'number', [], 1, 1);
    add(viewGroup, 'detail.positions', 'Номера позиций');

    const dimGroup = section('Размеры и размерные цепочки');
    add(dimGroup, 'detail.dims', 'Размерные цепочки');
    add(dimGroup, 'detail.dimPadTop', 'Поле сверху от цепочек, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimPadBottom', 'Поле снизу от цепочек, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimPadLeft', 'Поле слева от цепочек, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimPadRight', 'Поле справа от цепочек, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimTextGap', 'Зазор текста до линии размера, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimFirstGap', 'От детали до первой цепи, мм', 'number', [], 0, 0.1);
    add(dimGroup, 'detail.dimChainGap', 'Минимальный шаг цепочек, мм', 'number', [], 0, 0.1);

  }

  // ── таблицы: их показ, колонки и сортировка ────────────────────────
  if (content === 'ops') {
    const group = section('Таблица операций');
    add(group, 'detail.holeTable', 'Показывать таблицу');
    addColumns(group, 'layout.tables.ops.columns', 'Колонки', OPS_COLS);
    add(group, 'layout.tables.ops.sort', 'Сортировка строк', 'select', [
      ['index', 'по номеру'], ['x', 'по X'], ['y', 'по Y'], ['d', 'по диаметру']
    ]);
    add(group, 'layout.tables.ops.ascending', 'По возрастанию');

    const lskGroup = section('Знак ЛСК');
    add(lskGroup, 'layout.lsk.anchor', 'Привязка', 'select', [['ops', 'у таблицы операций'], ['view', 'у вида']]);
    add(lskGroup, 'layout.lsk.corner', 'Угол', 'select', [['bl', 'слева снизу'], ['br', 'справа снизу'], ['tl', 'слева сверху'], ['tr', 'справа сверху']]);
    add(lskGroup, 'layout.lsk.offset', 'Отступ центра от угла наружу, мм', 'number', [], 0, 0.1);
    add(lskGroup, 'layout.lsk.arm', 'Длина луча оси, мм (0 — по кеглю)', 'number', [], 0, 0.1);
    add(lskGroup, 'layout.lsk.arrow', 'Размер стрелок, мм', 'number', [], 0.5, 0.1);
    add(lskGroup, 'layout.lsk.circle', 'Радиус кружка, мм', 'number', [], 0, 0.05);
    add(lskGroup, 'layout.lsk.textSize', 'Высота текста ЛСК, мм', 'number', [], 0.5, 0.1);
    add(lskGroup, 'layout.lsk.labels', 'Подписи X / Y / ЛСК (в БАЗИС нет)');
  }
  if (content === 'edges') {
    const group = section('Таблица кромок');
    add(group, 'detail.edges', 'Показывать таблицу');
    addColumns(group, 'layout.tables.edges.columns', 'Колонки', EDGE_COLS);
    add(group, 'layout.tables.edges.sort', 'Сортировка строк', 'select', [
      ['index', 'по номеру'], ['len', 'по длине'], ['t', 'по толщине']
    ]);
    add(group, 'layout.tables.edges.ascending', 'По возрастанию');
    const callout = section('Выноски кромок');
    add(callout, 'layout.callout.mode', 'Размещение', 'select', [
      ['outside', 'сразу за габаритом детали'], ['far', 'за полем размеров (дальше)'], ['inside', 'внутри детали']
    ]);
    add(callout, 'layout.callout.distance', 'Доп. отступ, мм', 'number', [], 0, 0.5);
    add(callout, 'layout.callout.radius', 'Радиус кружка, мм', 'number', [], 0.6, 0.1);
  }
  if (content === 'grooves') {
    const group = section('Таблица пазов');
    add(group, 'detail.grooves', 'Показывать таблицу');
    addColumns(group, 'layout.tables.grooves.columns', 'Колонки', GROOVE_COLS);
  }
  if (content === 'blocks') {
    const group = section('Таблица блоков');
    const titles = Object.fromEntries(Object.entries(BLOCKS_COLS).map(([key, def]) => [key, def.title]));
    addColumns(group, 'layout.tables.blocks.columns', 'Колонки', titles);
    add(group, 'layout.tables.blocks.sort', 'Сортировка строк', 'select', Object.entries(titles));
    add(group, 'layout.tables.blocks.ascending', 'По возрастанию');
  }
  if (content === 'spec') {
    const group = section('Спецификация на панели');
    add(group, 'spec.panels', 'Показывать таблицу панелей');
    add(group, 'spec.groupBy', 'Группировка', 'select', [['none', 'Без группировки'], ['material', 'По материалу']]);
    addColumns(group, 'layout.tables.spec.panelColumns', 'Колонки', SPEC_PANEL_COLS);
    add(group, 'layout.tables.spec.panelSort', 'Сортировка строк', 'select',
      Object.entries(SPEC_PANEL_COLS));
    add(group, 'layout.tables.spec.panelAscending', 'По возрастанию');
    const hint = document.createElement('div'); hint.className = 'hint';
    hint.textContent = 'Выбранная колонка без значений в таблицу не попадает.';
    group.appendChild(hint);
  }
  if (content === 'specProfiles') {
    const group = section('Спецификация на профили');
    add(group, 'spec.profiles', 'Показывать таблицу профилей');
    addColumns(group, 'layout.tables.spec.profileColumns', 'Колонки', SPEC_PROFILE_COLS);
    add(group, 'layout.tables.spec.profileSort', 'Сортировка строк', 'select',
      Object.entries(SPEC_PROFILE_COLS));
    add(group, 'layout.tables.spec.profileAscending', 'По возрастанию');
  }
  if (content === 'specHardware') {
    const group = section('Спецификация на фурнитуру и покупные изделия');
    add(group, 'spec.hardware', 'Показывать таблицу фурнитуры');
    addColumns(group, 'layout.tables.spec.hardwareColumns', 'Колонки', SPEC_HARDWARE_COLS);
    add(group, 'layout.tables.spec.hardwareSort', 'Сортировка строк', 'select',
      Object.entries(SPEC_HARDWARE_COLS));
    add(group, 'layout.tables.spec.hardwareAscending', 'По возрастанию');
  }
  if (content === 'positions' && kind === 'title') {
    const group = section('Таблица позиций');
    add(group, 'title.positions', 'Показывать таблицу позиций');
  }
  if (content === 'positions' && kind === 'assembly') {
    const group = section('Таблица позиций');
    add(group, 'layout.templates.assembly.positionsVisible', 'Показывать таблицу позиций');
  }

  if (content === 'footer') {
    const group = section('Штамп');
    add(group, 'titleBlock.enabled', 'Показывать штамп');
    add(group, 'titleBlock.height', 'Высота штампа, мм', 'number', [], 5, 1);
    add(group, 'titleBlock.width', 'Ширина штампа (угол), мм', 'number', [], 40, 1);
    add(group, 'titleBlock.logo', 'Показывать логотип');
    add(group, 'titleBlock.logoText', 'Текст логотипа', 'text');
    addList(group, 'titleBlock.fields', 'Поля штампа', [
      ['pos', 'Поз'], ['partNo', 'Обозначение'], ['name', 'Наименование'],
      ['size', 'Размер'], ['thickness', 'Толщина'], ['qty', 'Кол-во'],
      ['material', 'Материал'], ['scale', 'Масштаб']
    ]);
  }
}

function resizeWithFlex(sh, key, original, requested, growX, growY) {
  const frame = state.fmt.margin || {};
  const bounds = { left: Number(frame.l) || 0, top: Number(frame.t) || 0,
    right: sh.width - (Number(frame.r) || 0), bottom: sh.height - (Number(frame.b) || 0) };
  const all = Object.fromEntries(Object.entries(sh.boxes || {}).filter(([id, b]) => id !== key && id !== 'content' && id !== 'drawing' && b).map(([id, b]) => [id, { x: b.x, y: b.y, w: b.w, h: b.h }]));
  const direction = (axis, mode) => {
    if (mode === 'start') return 1;
    if (mode === 'end') return -1;
    const start = axis === 'x' ? original.x : original.y;
    const end = start + (axis === 'x' ? original.w : original.h);
    const nextStart = axis === 'x' ? resizeAnchoredBox(original, requested, growX, growY).x : resizeAnchoredBox(original, requested, growX, growY).y;
    const nextEnd = nextStart + (axis === 'x' ? requested.w : requested.h);
    return nextEnd - end >= start - nextStart ? 1 : -1;
  };
  const moveAxis = (box, axis, amount) => {
    const moved = { ...box, [axis]: box[axis] + amount };
    const lo = axis === 'x' ? bounds.left : bounds.top;
    const hi = axis === 'x' ? bounds.right : bounds.bottom;
    if (moved[axis] < lo - 1e-6 || moved[axis] + moved[axis === 'x' ? 'w' : 'h'] > hi + 1e-6) return null;
    return moved;
  };
  const fit = (axis, mode, span) => {
    const dir = direction(axis, mode);
    const start = axis === 'x' ? original.x : original.y;
    const oldSpan = axis === 'x' ? original.w : original.h;
    const anchorEnd = mode === 'end' ? true : mode === 'start' ? false : false;
    let box = { ...original, [axis]: anchorEnd ? start + oldSpan - span : mode === 'center' ? start + (oldSpan - span) / 2 : start,
      [axis === 'x' ? 'w' : 'h']: span };
    const initial = { ...all };
    const pushed = {};
    const move = (id, amount, seen = new Set()) => {
      if (seen.has(id)) return false;
      seen.add(id);
      const curr = pushed[id] || initial[id];
      const next = moveAxis(curr, axis, amount);
      if (!next) return false;
      const sizeKey = axis === 'x' ? 'w' : 'h', otherAxis = axis === 'x' ? 'y' : 'x';
      for (const otherId of Object.keys(initial)) {
        if (otherId === id) continue;
        const other = pushed[otherId] || initial[otherId];
        const overlaps = next[axis] < other[axis] + other[sizeKey] && next[axis] + next[sizeKey] > other[axis] &&
          next[otherAxis] < other[otherAxis] + other[otherAxis === 'x' ? 'w' : 'h'] && next[otherAxis] + next[otherAxis === 'x' ? 'w' : 'h'] > other[otherAxis];
        if (overlaps && !move(otherId, amount, seen)) return false;
      }
      pushed[id] = next;
      return true;
    };
    const lo = axis === 'x' ? bounds.left : bounds.top;
    const hi = axis === 'x' ? bounds.right : bounds.bottom;
    if (box[axis] < lo || box[axis] + span > hi) return null;
    for (const [id, other] of Object.entries(initial)) {
      const sizeKey = axis === 'x' ? 'w' : 'h', otherAxis = axis === 'x' ? 'y' : 'x';
      const overlapCross = box[otherAxis] < other[otherAxis] + other[otherAxis === 'x' ? 'w' : 'h'] && box[otherAxis] + box[otherAxis === 'x' ? 'w' : 'h'] > other[otherAxis];
      const overlaps = overlapCross && box[axis] < other[axis] + other[sizeKey] && box[axis] + span > other[axis];
      if (!overlaps) continue;
      const amount = dir > 0 ? box[axis] + span - other[axis] : box[axis] - (other[axis] + other[sizeKey]);
      if (!move(id, amount)) return null;
    }
    return { box, pushed };
  };
  let result = fit('x', growX, requested.w);
  if (!result) {
    let lo = original.w, hi = requested.w;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fit('x', growX, mid)) lo = mid; else hi = mid; }
    result = fit('x', growX, lo) || { box: { ...original }, pushed: {} };
  }
  let yResult = fit('y', growY, requested.h);
  if (!yResult) {
    let lo = original.h, hi = requested.h;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fit('y', growY, mid)) lo = mid; else hi = mid; }
    yResult = fit('y', growY, lo) || { box: result.box, pushed: {} };
  }
  return { box: { ...result.box, y: yResult.box.y, h: yResult.box.h }, pushed: { ...result.pushed, ...yResult.pushed } };
}

/** Перетаскивание и растягивание контейнеров. */
function bindOverlay(paper, sh) {
  const svg = paper.querySelector('svg');
  if (!svg) return;
  const toMM = ev => {
    const r = svg.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) / r.width * sh.width,
      y: (ev.clientY - r.top) / r.height * sh.height
    };
  };
  svg.querySelectorAll('.ov .box[data-layout-id]').forEach(node => {
    const cellId = node.dataset.layoutId;
    const cell = findLayoutNode(currentLayoutTree(), cellId);
    node.addEventListener('mousedown', ev => {
      ev.preventDefault(); ev.stopPropagation();
      state.selectedLayoutId = cellId;
      renderPreview();
    });
    node.addEventListener('dragover', ev => { ev.preventDefault(); node.classList.add('drag-over'); });
    node.addEventListener('dragleave', () => node.classList.remove('drag-over'));
    node.addEventListener('drop', ev => {
      ev.preventDefault(); ev.stopPropagation(); node.classList.remove('drag-over');
      const drag = state.draggingContent; state.draggingContent = null;
      if (!drag || drag.sourceId === cellId) return;
      const current = currentLayoutTree();
      const targetContent = findLayoutNode(current, cellId)?.content || null;
      let next = drag.sourceId ? setLayoutContent(current, drag.sourceId, targetContent) : current;
      next = setLayoutContent(next, cellId, drag.content);
      setCurrentTemplate(next);
    });
    if (cell?.content) node.setAttribute('draggable', 'true');
    node.addEventListener('dragstart', ev => {
      if (!cell?.content) { ev.preventDefault(); return; }
      state.draggingContent = { content: cell.content, sourceId: cellId };
      ev.dataTransfer?.setData('text/plain', cell.content);
    });
  });
}

/* ────────────────────────────── отличия ────────────────────────────── */

function changeSheet(delta) {
  if (!state.sheets.length) return;
  state.sheetIndex = (state.sheetIndex + delta + state.sheets.length) % state.sheets.length;
  state.sheet = state.sheets[state.sheetIndex];
  state.viewKey = sheetViewKey();
  if (state.fitMode) fitToView(state.fitMode);
  else { state.pan = { x: 0, y: 0 }; renderPreview(); }
}

function renderDiff() {
  const host = document.getElementById('diff');
  if (host) host.replaceChildren();
}

/* ──────────────────────────── действия страницы ──────────────────────────── */

let rebuildTimer = null;
function changed(path = '') {
  state.changedPath = path;
  saveLocal();
  updateCatState();
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuild, 60);
}

let fileSaveTimer = null;
async function saveLayoutFile() {
  try {
    const response = await fetch('/api/draw-layout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.fmt)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return true;
  } catch (error) {
    console.warn('[draw-editor] Не удалось сохранить настройки в файл', error);
    return false;
  }
}

function scheduleFileSave() {
  clearTimeout(fileSaveTimer);
  fileSaveTimer = setTimeout(saveLayoutFile, 250);
}

function saveLocal() {
  const json = JSON.stringify(state.fmt);
  const savedAt = Date.now();
  state.savedAt = savedAt;
  try {
    localStorage.setItem(LS, json);
    // Панель выгрузки и вьювер читают общий формат.
    localStorage.setItem('bv.drawfmt.v1', json);
    localStorage.setItem(LS + '.openCats', JSON.stringify(state.openCats));
    localStorage.setItem(LS_SAVED_AT, String(savedAt));
  } catch (e) { /* localStorage unavailable */ }
  scheduleFileSave();
}

async function loadLayoutFile() {
  try {
    const response = await fetch('/api/draw-layout', { cache: 'no-store' });
    if (!response.ok) return false;
    const saved = await response.json();
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return false;
    const serverAt = Number(response.headers.get('X-Layout-Mtime')) || Date.parse(response.headers.get('Last-Modified') || '') || 0;
    const localAt = Number(state.savedAt) || 0;
    // Локальные правки, ещё не дошедшие до файла (закрыли вкладку сразу после
    // изменения), не должны затираться старым серверным JSON при перезагрузке.
    // Сравниваем время сохранения; если локальное новее — оставляем его и
    // досылаем в файл, а не откатываем интерфейс.
    if (localAt > serverAt) {
      scheduleFileSave();
      return false;
    }
    state.fmt = normalizeFormat(mergeFormat(DEFAULT_FORMAT, saved));
    state.savedAt = serverAt || Date.now();
    try {
      const json = JSON.stringify(state.fmt);
      localStorage.setItem(LS, json);
      localStorage.setItem('bv.drawfmt.v1', json);
      localStorage.setItem(LS_SAVED_AT, String(state.savedAt));
    } catch (e) { /* localStorage unavailable */ }
    return true;
  } catch (e) { return false; }
}

function loadLocal() {
  try {
    state.openCats = JSON.parse(localStorage.getItem(LS + '.openCats')) || {};
    state.defaults = mergeFormat(DEFAULT_FORMAT, JSON.parse(localStorage.getItem(LS_DEFAULTS)) || {});
    const s = JSON.parse(localStorage.getItem(LS)) || JSON.parse(localStorage.getItem('bv.drawfmt.v1'));
    const seed = JSON.parse(localStorage.getItem(LS_SEED));
    const legacy = JSON.parse(localStorage.getItem(LS_LEGACY));
    const hasSeed = !!(seed && typeof seed === 'object');
    const hasLocal = !!(s && typeof s === 'object') || !!(legacy && typeof legacy === 'object') || hasSeed;
    if (s && typeof s === 'object') state.fmt = normalizeFormat(mergeFormat(DEFAULT_FORMAT, s));
    else if (legacy && typeof legacy === 'object') state.fmt = normalizeFormat(mergeFormat(DEFAULT_FORMAT, legacy));
    else state.fmt = mergeFormat(DEFAULT_FORMAT, {});
    // При каждом открытии из панели выгрузки её текущие настройки становятся
    // актуальными для этого окна, даже если у редактора уже есть workspace.
    if (hasSeed) state.fmt = mergeFormat(state.fmt, seed);
    // Старые версии не хранили отметку времени. Если локальные настройки уже
    // есть, считаем их актуальнее файла: иначе первая же перезагрузка затрёт
    // правки старым серверным JSON.
    state.savedAt = hasSeed ? Date.now() : (Number(localStorage.getItem(LS_SAVED_AT)) || (hasLocal ? Date.now() : 0));
    localStorage.setItem(LS, JSON.stringify(state.fmt));
    localStorage.setItem('bv.drawfmt.v1', JSON.stringify(state.fmt));
    localStorage.setItem(LS_SAVED_AT, String(state.savedAt));
    localStorage.removeItem(LS_SEED);
    localStorage.removeItem(LS_LEGACY);
  } catch (e) { /* пусто */ }
}

function download(data, mime, name) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function loadModelFromBytes(buf, name) {
  const u8 = new Uint8Array(buf);
  if (isB3d(u8)) {
    const r = await readB3dSmart(u8);
    state.model = r.model;
  } else {
    const head = new TextDecoder('latin1').decode(u8.subarray(0, 200));
    let text;
    if (/encoding="windows-1251"/i.test(head)) text = new TextDecoder('windows-1251').decode(u8);
    else text = new TextDecoder('utf-8').decode(u8);
    state.model = parseBazisXml(text);
  }
  state.modelName = name;
  state.brepMeshes.clear();
  state.partIndex = 0;
  state.snapshot = null;
  state.fitMode = 'page';
  state.viewKey = '';
  rebuild();
}

async function loadSample(name) {
  try {
    // Не только /samples: в списке может быть открытый проект с диска
    // (полный путь из localStorage). fetchModelBytes проверяет content-type,
    // иначе Vite отдаёт index.html с кодом 200 вместо модели.
    const buf = await fetchModelBytes(name);
    if (!buf) throw new Error('файл не найден: ' + name);
    const label = String(name).replace(/\\/g, '/').split('/').pop() || name;
    await loadModelFromBytes(buf, label);
    void buildEditorBrep();
  } catch (e) {
    alert('Не удалось загрузить образец: ' + e.message);
  }
}

/**
 * Модель, открытая во вьюере, подставляется автоматически: панель выгрузки
 * кладёт её имя в localStorage. Ищем файл по нескольким адресам:
 *   1) /samples/<имя>            — образец из public/samples;
 *   2) /@fs/<абсолютный путь>   — боевой проект с диска (работает не в Docker);
 *   3) /samples/<базовое имя>   — тот же файл, но по короткому имени.
 */
function modelCandidates(name) {
  const urls = [];
  const add = u => { if (!urls.includes(u)) urls.push(u); };
  add('/samples/' + encodeURIComponent(name));
  const abs = String(name).replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(abs)) {
    // /@fs/ ждёт «E:/…»: двоеточие диска не кодируем, остальные сегменты — да
    add('/@fs/' + abs.split('/').map((seg, i) => (i === 0 ? seg : encodeURIComponent(seg))).join('/'));
    add('/samples/' + encodeURIComponent(abs.split('/').pop()));
  }
  return urls;
}

async function fetchModelBytes(name) {
  for (const u of modelCandidates(name)) {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      if (!r.ok) continue;
      // vite на неизвестный путь отдаёт index.html с кодом 200 — это не файл
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) continue;
      return await r.arrayBuffer();
    } catch (e) { /* пробуем следующий адрес */ }
  }
  return null;
}

/**
 * Открыть модель из вьюера: панель выгрузки кладёт её имя в localStorage.
 * Если файл достать нельзя (модель открыта с диска в Docker) — показываем подсказку.
 */
async function autoLoadFromViewer() {
  if (state.model) return;
  let name = '';
  try { name = localStorage.getItem(LS_MODEL) || ''; } catch (e) { return; }
  if (!name) return;
  const sel = document.getElementById('sample');
  const short = String(name).replace(/\\/g, '/').split('/').pop();
  const label = short === name ? name : short;
  // Значение опции — ПОЛНЫЙ путь: кнопка «Загрузить» должна уметь открыть
  // проект с диска, а не искать только его короткое имя в /samples.
  let option = [...sel.options].find(o => o.value === name);
  if (!option) {
    option = document.createElement('option');
    option.value = name;
    option.textContent = label.replace('.model.xml', '');
    option.title = name;
    sel.appendChild(option);
  }
  sel.value = option.value;
  const buf = await fetchModelBytes(name);
  // Прямое сообщение из уже открытого вьюера имеет приоритет над загрузкой
  // по имени: файл может быть недоступен или это другой экземпляр документа.
  if (state.model) return;
  if (buf) {
    await loadModelFromBytes(buf, label);
    void buildEditorBrep();
    return;
  }
  const paper = document.getElementById('paper');
  if (paper) {
    paper.innerHTML = '<div class="drop">Модель вьюера «' +
      label.replace(/[<>&]/g, '') +
      '» недоступна с сервера — выберите образец или загрузите файл</div>';
  }
}

function bindUi() {
  const sel = document.getElementById('sample');
  for (const s of SAMPLES) {
    const o = document.createElement('option');
    o.value = s; o.textContent = s.replace('.model.xml', '');
    sel.appendChild(o);
  }
  document.getElementById('loadSample').onclick = () => loadSample(sel.value);
  document.getElementById('file').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    await loadModelFromBytes(await f.arrayBuffer(), f.name);
    void buildEditorBrep();
  };
  document.getElementById('detailIndex').onchange = e => {
    state.partIndex = Math.max(0, Number(e.target.value) - 1);
    const part = currentParts()[state.partIndex];
    if (part) {
      const target = state.sheets.findIndex(sh => sh.kind === 'detail' && String(sh.parts?.[0]?.pos) === String(part.pos));
      if (target >= 0) {
        state.sheetIndex = target;
        state.sheet = state.sheets[target];
        state.viewKey = sheetViewKey();
        if (state.fitMode) fitToView(state.fitMode);
        else { state.pan = { x: 0, y: 0 }; renderPreview(); }
      }
    }
  };
  document.getElementById('prev').onclick = () => changeSheet(-1);
  document.getElementById('next').onclick = () => changeSheet(1);
  const setZoom = value => {
    state.zoom = Math.round(Math.max(0.25, Math.min(12, Number(value) || 3)) * 100) / 100;
    state.fitMode = null;
    syncZoomField();
    applyViewSize();
  };
  document.getElementById('zoom').onchange = e => setZoom(e.target.value);
  document.getElementById('zoomOut').onclick = () => setZoom(state.zoom - 0.5);
  document.getElementById('zoomIn').onclick = () => setZoom(state.zoom + 0.5);
  document.getElementById('fitPage').onclick = () => fitToView('page');
  document.getElementById('fitWidth').onclick = () => fitToView('width');
  document.getElementById('pan').onclick = () => setPanMode(!state.panMode);
  const preview = document.querySelector('section.preview');
  preview.addEventListener('wheel', ev => {
    if (ev.target.closest('.sheetbar')) return;
    ev.preventDefault();
    zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX, ev.clientY);
  }, { passive: false });
  preview.addEventListener('mousedown', ev => {
    if (ev.target.closest('.sheetbar')) return;
    const panButton = ev.button === 1 || (ev.button === 0 && state.panMode);
    if (!panButton) return;
    ev.preventDefault();
    state.fitMode = null;
    state.panning = { x: ev.clientX, y: ev.clientY, pan: { ...state.pan } };
    preview.classList.add('panning');
  });
  window.addEventListener('mousemove', ev => {
    if (!state.panning) return;
    state.pan = { x: state.panning.pan.x + ev.clientX - state.panning.x, y: state.panning.pan.y + ev.clientY - state.panning.y };
    applyPaperTransform();
  });
  window.addEventListener('mouseup', () => {
    state.panning = null;
    preview.classList.remove('panning');
    document.getElementById('paper')?.classList.remove('panning');
  });
  document.addEventListener('keydown', ev => {
    const target = ev.target;
    if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const step = ev.shiftKey ? 120 : 40;
    if (ev.code === 'Digit0' || ev.code === 'Numpad0' || ev.code === 'KeyF' || ev.code === 'Home') {
      ev.preventDefault(); fitToView('page');
    } else if (ev.code === 'Digit9' || ev.code === 'Numpad9') {
      ev.preventDefault(); fitToView('width');
    } else if (ev.code === 'KeyP') {
      ev.preventDefault(); setPanMode(!state.panMode);
    } else if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault(); setZoom(state.zoom + 0.5);
    } else if (ev.key === '-' || ev.key === '_') {
      ev.preventDefault(); setZoom(state.zoom - 0.5);
    } else if (ev.code === 'Escape') {
      setPanMode(false);
    } else if (ev.key.startsWith('Arrow')) {
      ev.preventDefault();
      state.fitMode = null;
      if (ev.key === 'ArrowLeft') state.pan.x += step;
      if (ev.key === 'ArrowRight') state.pan.x -= step;
      if (ev.key === 'ArrowUp') state.pan.y += step;
      if (ev.key === 'ArrowDown') state.pan.y -= step;
      applyPaperTransform();
    }
  });
  let fitResizeTimer = 0;
  window.addEventListener('resize', () => {
    if (!state.fitMode) return;
    clearTimeout(fitResizeTimer);
    fitResizeTimer = setTimeout(() => fitToView(state.fitMode), 120);
  });
  document.getElementById('showBoxes').onchange = e => {
    state.showBoxes = e.target.checked;
    renderPreview();
  };
  document.getElementById('reset').onclick = () => {
    state.fmt = clone(state.defaults || DEFAULT_FORMAT);
    changed();
    renderCats();
  };
  document.getElementById('saveDefaults').onclick = () => {
    state.defaults = clone(state.fmt);
    try { localStorage.setItem(LS_DEFAULTS, JSON.stringify(state.defaults)); } catch (e) { /* storage unavailable */ }
    // Сохраняем и текущий формат: «по умолчанию» не должно зависеть от того,
    // успел ли предыдущий debounce дописать файл.
    saveLocal();
    renderCats(); updateCatState();
    alert('Текущие параметры сохранены как значения по умолчанию.');
  };
  document.getElementById('save').onclick = () => {
    saveLocal();
    alert('Настройки сохранены в браузере.');
  };
  document.getElementById('load').onclick = () => {
    loadLocal();
    changed();
  };
  document.getElementById('export').onclick = () => {
    const diff = flatDiff(state.fmt, DEFAULT_FORMAT);
    const patch = patchFromDiff(diff);
    const payload = { patch, full: state.fmt };
    download(JSON.stringify(payload, null, 2), 'application/json', 'draw-layout.json');
  };
  document.getElementById('import').onclick = () => document.getElementById('jsonFile').click();
  document.getElementById('jsonFile').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      state.fmt = mergeFormat(DEFAULT_FORMAT, j.patch || j.full || j);
      changed();
    } catch (err) {
      alert('Не удалось прочитать JSON: ' + err.message);
    }
  };
  document.getElementById('pdf').onclick = async () => {
    if (!state.model) { alert('Сначала загрузите модель.'); return; }
    const btn = document.getElementById('pdf');
    btn.disabled = true;
    btn.textContent = 'Собираем PDF…';
    try {
      const doc = buildDrawing(state.model, state.fmt, { brepMeshes: state.brepMeshes, autoPerspective: false });
      const { renderPdf } = await import('./pdf.js');
      const grab = async url => {
        const r = await fetch(url);
        return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
      };
      const fontMap = {
        roboto: ['/fonts/Roboto_400Regular.ttf', '/fonts/Roboto_500Medium.ttf'],
        jetbrains: ['/fonts/JetBrainsMono-Regular.ttf', '/fonts/JetBrainsMono-Medium.ttf'],
        gost: ['/fonts/GOST2.304-81TypeA-Regular.ttf', '/fonts/GOST2.304-81TypeA-Regular.ttf'],
        robotomono: ['/fonts/RobotoMono.ttf', '/fonts/RobotoMono.ttf']
      };
      const [fontPath, boldPath] = fontMap[state.fmt.text.font] || fontMap.roboto;
      const font = await grab(fontPath), fontBold = await grab(boldPath);
      if (!font || !fontBold) throw new Error('Не удалось загрузить выбранный шрифт');
      const bytes = await renderPdf(doc.sheets, { font, fontBold, fontFamily: state.fmt.text.font, title: drawingFileName(doc.doc) });
      download(bytes, 'application/pdf', drawingFileName(doc.doc) + '.pdf');
    } catch (err) {
      alert('PDF не собран: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Скачать PDF';
    }
  };
}

/* ─────────────────────────────── старт ─────────────────────────────── */

paintStaticIcons();
loadLocal();
void loadLayoutFile().then(loaded => { if (loaded) { renderCats(); renderPreview(); renderDiff(); } });
bindUi();
renderCats();
renderPreview();
renderDiff();
async function buildEditorBrep() {
  if (!state.model || state.brepBuilding) return;
  state.brepBuilding = true;
  const endProgress = progressBegin('Чертёж: построение BREP');
  try {
    const { buildPanelMesh } = await import('../brep.js');
    const { panelForBuild } = await import('../ops/features.js');
    const nodes = [];
    const walk = node => { if (node?.panel?.contour && ((node.panel.holes || []).length || (node.panel.cuts || []).length)) nodes.push(node); for (const child of node?.children || []) walk(child); };
    walk(state.model.root);
    progressSet(0, nodes.length, `BREP 0/${nodes.length}`);
    for (const [i, node] of nodes.entries()) {
      if (state.brepMeshes.has(String(node.uid))) { progressSet(i + 1, nodes.length, `BREP ${i + 1}/${nodes.length}`); continue; }
      try {
        const mesh = await buildPanelMesh(panelForBuild(node) || node.panel);
        if (mesh?.verts?.length && mesh?.tris?.length) state.brepMeshes.set(String(node.uid), { verts: mesh.verts, tris: mesh.tris });
      } catch (error) { console.warn('[draw-editor] BREP panel failed', node.uid, error); }
      progressSet(i + 1, nodes.length, `BREP ${i + 1}/${nodes.length}`);
      if (i % 2 === 1) { rebuild(); await new Promise(resolve => setTimeout(resolve, 0)); }
    }
    rebuild();
  } finally { endProgress(); state.brepBuilding = false; }
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.data?.type !== 'bv-draw-editor-model' || !event.data.model?.root) return;
  state.model = event.data.model;
  state.modelName = event.data.name || 'Открытая модель';
  state.partIndex = 0; state.sheetIndex = 0; state.sheet = null;
  state.brepMeshes.clear();
  window.opener?.postMessage({ type: 'bv-draw-editor-model-received' }, location.origin);
  rebuild();
  scheduleFit('page');
  void buildEditorBrep();
});
if (window.opener && window.opener.location.origin === location.origin) {
  try { window.opener.postMessage({ type: 'bv-draw-editor-ready' }, location.origin); } catch (e) { /* opener может закрыться */ }
}
initTheme();
initDensity();
initTooltips();
autoLoadFromViewer();   // fallback по имени, если редактор открыт напрямую
