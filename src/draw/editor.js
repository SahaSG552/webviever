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

import {
  buildDrawing, drawingFileName, renderSvg, DEFAULT_FORMAT, mergeFormat, PAPER,
  collectDrawing, buildDetailSheets, OPS_COLS, EDGE_COLS, GROOVE_COLS
} from './index.js';
import { parseBazisXml } from '../parse.js';
import { isB3d } from '../b3d/readb3d.js';
import { readB3dSmart } from '../b3d/readb3d-async.js';

const LS = 'bv.drawfmt.editor.v1';
const LS_MODEL = 'bv.drawfmt.editor.model';   // имя модели, открытой во вьюере

const SAMPLES = [
  'MEBCOM1221.model.xml', 'MEBCOM1217.b3d', 'MEBCOM1221.b3d',
  'MEBCOM1222.model.xml', 'MEBCOM1169.model.xml', 'Test.model.xml'
];

/** Состояние страницы. */
const state = {
  model: null,
  modelName: '',
  fmt: mergeFormat(DEFAULT_FORMAT, {}),
  doc: null,
  partIndex: 0,
  sheet: null,
  zoom: 3,               // px на мм
  showBoxes: true,
  drag: null
};

/* ─────────────────────────── утилиты ─────────────────────────── */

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
      num('margin.b', 'Поле снизу, мм', 0, 40, 1),
      num('header.height', 'Высота шапки, мм', 0, 30, 0.5),
      chk('header.enabled', 'Шапка листа')
    ]
  },
  {
    id: 'layout', title: 'Компоновка (контейнеры)', items: [
      { t: 'boxes' },
      { t: 'hint', text: 'Контейнеры двигаются и растягиваются мышью в предпросмотре. Пустые X/Y/W/H = «по авто».' }
    ]
  },
  {
    id: 'view', title: 'Вид детали', items: [
      chk('detail.dims', 'Размерные цепочки'),
      chk('detail.grain', 'Направление текстуры'),
      chk('detail.blankView', 'Заготовка рядом'),
      chk('detail.backView', 'Обратная сторона'),
      chk('detail.twoSided', 'Обе стороны на листе'),
      num('detail.gutter', 'Отступ от края, мм', 0, 30, 1),
      chk('detail.positions', 'Номера позиций')
    ]
  },
  {
    id: 'ops', title: 'Таблица операций', items: [
      chk('detail.holeTable', 'Показывать таблицу'),
      cols('layout.tables.ops.columns', 'Колонки', OPS_COLS),
      sel('layout.tables.ops.sort', 'Сортировка строк', () => [
        ['index', 'по номеру'], ['x', 'по X'], ['y', 'по Y'], ['d', 'по диаметру']
      ]),
      chk('layout.tables.ops.ascending', 'По возрастанию')
    ]
  },
  {
    id: 'edges', title: 'Таблица кромок', items: [
      chk('detail.edges', 'Показывать таблицу'),
      cols('layout.tables.edges.columns', 'Колонки', EDGE_COLS),
      sel('layout.tables.edges.sort', 'Сортировка строк', () => [
        ['index', 'по номеру'], ['len', 'по длине'], ['t', 'по толщине']
      ]),
      chk('layout.tables.edges.ascending', 'По возрастанию')
    ]
  },
  {
    id: 'grooves', title: 'Таблица пазов', items: [
      chk('detail.grooves', 'Показывать таблицу'),
      cols('layout.tables.grooves.columns', 'Колонки', GROOVE_COLS)
    ]
  },
  {
    id: 'lsk', title: 'Знак ЛСК', items: [
      sel('layout.lsk.anchor', 'Привязка', () => [['ops', 'у таблицы операций'], ['view', 'у вида']]),
      sel('layout.lsk.corner', 'Угол', () => [
        ['bl', 'слева снизу'], ['br', 'справа снизу'], ['tl', 'слева сверху'], ['tr', 'справа сверху']
      ]),
      num('layout.lsk.offset', 'Отступ центра от угла наружу, мм (40 px ≈ 13,3)', 0, 40, 0.5),
      num('layout.lsk.arm', 'Длина луча оси, мм (0 — по кеглю)', 0, 30, 0.5),
      num('layout.lsk.circle', 'Радиус кружка, мм', 0, 5, 0.1),
      chk('layout.lsk.labels', 'Подписи X / Y / ЛСК (в БАЗИС нет)')
    ]
  },
  {
    id: 'callout', title: 'Выноски кромок', items: [
      sel('layout.callout.mode', 'Размещение', () => [
        ['outside', 'сразу за габаритом детали'],
        ['far', 'за полем размеров (дальше)'],
        ['inside', 'внутри детали']
      ]),
      num('layout.callout.distance', 'Доп. отступ, мм', 0, 40, 0.5),
      num('layout.callout.radius', 'Радиус кружка, мм', 0.6, 4, 0.1)
    ]
  },
  {
    id: 'title', title: 'Штамп', items: [
      chk('titleBlock.enabled', 'Показывать штамп'),
      num('titleBlock.height', 'Высота штампа, мм', 5, 60, 1),
      num('titleBlock.width', 'Ширина штампа (угол), мм', 40, 200, 1),
      chk('titleBlock.logo', 'Блок «логотип»'),
      txt('titleBlock.logoText', 'Текст логотипа'),
      { t: 'list', path: 'titleBlock.fields', label: 'Поля штампа', options: [
        ['pos', 'Поз'], ['partNo', 'Обозначение'], ['name', 'Наименование'],
        ['size', 'Размер'], ['thickness', 'Толщина'], ['qty', 'Кол-во'],
        ['material', 'Материал'], ['scale', 'Масштаб']
      ] }
    ]
  },
  {
    id: 'text', title: 'Текст и линии', items: [
      num('text.size', 'Обычный текст, мм', 1, 8, 0.1),
      num('text.dim', 'Размеры, мм', 1, 8, 0.1),
      num('text.table', 'Таблицы, мм', 1, 8, 0.1),
      num('text.row', 'Высота строки, мм', 1, 12, 0.1),
      num('line.thin', 'Тонкая линия, мм', 0.05, 1, 0.01),
      num('line.thick', 'Толстая линия, мм', 0.05, 1.5, 0.01),
      num('line.dim', 'Размерная линия, мм', 0.05, 1, 0.01),
      num('line.table', 'Линия таблиц, мм', 0.05, 1, 0.01),
      num('line.frame', 'Рамка листа, мм', 0.05, 2, 0.01)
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
  for (const cat of CATS) {
    const det = document.createElement('details');
    det.className = 'cat';
    const changed = countChanged(cat);
    det.innerHTML = `<summary>${cat.title}<span class="badge ${changed ? 'changed' : ''}">${changed || ''}</span></summary><div class="body"></div>`;
    const body = det.querySelector('.body');
    for (const it of cat.items) {
      const el = renderItem(it);
      if (el) body.appendChild(el);
    }
    host.appendChild(det);
  }
}

function countChanged(cat) {
  const diff = flatDiff(state.fmt, DEFAULT_FORMAT);
  let n = 0;
  for (const it of cat.items) {
    if (!it.path) continue;
    for (const p of Object.keys(diff)) {
      if (p === it.path || p.startsWith(it.path + '.')) { n++; break; }
    }
  }
  return n;
}

function renderItem(it) {
  if (it.t === 'hint') {
    const d = document.createElement('div');
    d.className = 'hint';
    d.textContent = it.text;
    return d;
  }
  const row = document.createElement('div');
  row.className = 'row';
  const lab = document.createElement('label');
  lab.textContent = it.label;
  row.appendChild(lab);

  if (it.t === 'check') {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const cur = getPath(state.fmt, it.path);
    cb.checked = it.invert ? cur === 'landscape' : !!cur;
    cb.onchange = () => {
      setPath(state.fmt, it.path, it.invert ? (cb.checked ? 'landscape' : 'portrait') : cb.checked);
      changed();
    };
    lab.appendChild(cb);
    return row;
  }
  if (it.t === 'num') {
    const inp = document.createElement('input');
    inp.type = 'number';
    if (it.min != null) inp.min = it.min;
    if (it.max != null) inp.max = it.max;
    inp.step = it.step != null ? it.step : 1;
    const cur = getPath(state.fmt, it.path);
    inp.value = cur == null ? '' : cur;
    inp.onchange = () => {
      setPath(state.fmt, it.path, inp.value === '' ? null : Number(inp.value));
      changed();
    };
    row.appendChild(inp);
    return row;
  }
  if (it.t === 'text') {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = getPath(state.fmt, it.path) || '';
    inp.onchange = () => { setPath(state.fmt, it.path, inp.value); changed(); };
    row.appendChild(inp);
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
    sel.onchange = () => {
      let v = sel.value;
      if (it.path === 'title.blockDepth' && v !== 'auto') v = Number(v);
      setPath(state.fmt, it.path, v);
      changed();
    };
    row.appendChild(sel);
    return row;
  }
  if (it.t === 'list') {
    // набор полей (штамп) — галочки + порядок
    const wrap = document.createElement('div');
    wrap.className = 'cols';
    const cur = (getPath(state.fmt, it.path) || []).slice();
    const all = it.options.map(o => o[0]);
    const ordered = cur.filter(k => all.includes(k)).concat(all.filter(k => !cur.includes(k)));
    for (const key of ordered) {
      const on = cur.includes(key);
      const chip = document.createElement('span');
      chip.className = 'col' + (on ? '' : ' off');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = on;
      cb.onchange = () => {
        const list = (getPath(state.fmt, it.path) || []).filter(k => k !== key);
        if (cb.checked) list.push(key);
        setPath(state.fmt, it.path, list);
        changed();
      };
      const title = (it.options.find(o => o[0] === key) || [key, key])[1];
      chip.appendChild(cb);
      chip.appendChild(document.createTextNode(' ' + title));
      wrap.appendChild(chip);
    }
    row.appendChild(wrap);
    return row;
  }
  if (it.t === 'columns') {
    const wrap = document.createElement('div');
    wrap.className = 'cols';
    const cur = (getPath(state.fmt, it.path) || []).slice();
    const all = Object.keys(it.map);
    const ordered = cur.filter(k => all.includes(k)).concat(all.filter(k => !cur.includes(k)));
    for (const key of ordered) {
      const on = cur.includes(key);
      const chip = document.createElement('span');
      chip.className = 'col' + (on ? '' : ' off');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = on;
      cb.onchange = () => {
        const list = (getPath(state.fmt, it.path) || []).filter(k => k !== key);
        if (cb.checked) list.push(key);
        setPath(state.fmt, it.path, list);
        changed();
      };
      chip.appendChild(cb);
      chip.appendChild(document.createTextNode(' ' + (it.map[key] || key)));
      const up = document.createElement('button');
      up.textContent = '◀';
      up.title = 'выше';
      up.onclick = () => {
        const list = (getPath(state.fmt, it.path) || []).slice();
        const i = list.indexOf(key);
        if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); setPath(state.fmt, it.path, list); changed(); }
      };
      const dn = document.createElement('button');
      dn.textContent = '▶';
      dn.title = 'ниже';
      dn.onclick = () => {
        const list = (getPath(state.fmt, it.path) || []).slice();
        const i = list.indexOf(key);
        if (i >= 0 && i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); setPath(state.fmt, it.path, list); changed(); }
      };
      chip.appendChild(up);
      chip.appendChild(dn);
      wrap.appendChild(chip);
    }
    row.appendChild(wrap);
    return row;
  }
  if (it.t === 'boxes') return renderBoxes();
  return null;
}

/** Список контейнеров элементов листа: видимость + габариты. */
const BOX_KEYS = [
  ['view', 'Вид детали'],
  ['ops', 'Таблица операций'],
  ['grooves', 'Таблица пазов'],
  ['edges', 'Таблица кромок'],
  ['title', 'Штамп']
];

function renderBoxes() {
  const wrap = document.createElement('div');
  wrap.className = 'body';
  wrap.style.padding = '0';
  for (const [key, title] of BOX_KEYS) {
    const b = getPath(state.fmt, 'layout.' + key) || {};
    const row = document.createElement('div');
    row.className = 'row';
    const lab = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = b.visible !== false;
    cb.onchange = () => {
      const box = Object.assign({}, getPath(state.fmt, 'layout.' + key) || {});
      box.visible = cb.checked;
      setPath(state.fmt, 'layout.' + key, box);
      changed();
    };
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' ' + title));
    row.appendChild(lab);
    for (const [f, lbl] of [['x', 'X'], ['y', 'Y'], ['w', 'Ш'], ['h', 'В']]) {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = 0.5;
      inp.placeholder = 'авто';
      inp.title = lbl + ', мм';
      inp.style.width = '58px';
      inp.value = b[f] == null ? '' : b[f];
      inp.onchange = () => {
        const box = Object.assign({}, getPath(state.fmt, 'layout.' + key) || {});
        box[f] = inp.value === '' ? null : Number(inp.value);
        setPath(state.fmt, 'layout.' + key, box);
        changed();
      };
      row.appendChild(inp);
    }
    const rst = document.createElement('button');
    rst.className = 'ghost';
    rst.textContent = 'авто';
    rst.title = 'Вернуть авто-компоновку этого элемента';
    rst.onclick = () => {
      const box = Object.assign({}, getPath(state.fmt, 'layout.' + key) || {});
      box.x = null; box.y = null; box.w = null; box.h = null;
      setPath(state.fmt, 'layout.' + key, box);
      changed();
    };
    row.appendChild(rst);
    wrap.appendChild(row);
  }
  return wrap;
}

/* ────────────────────────── сборка и предпросмотр ────────────────────────── */

function currentParts() {
  return state.doc ? state.doc.parts : [];
}

function rebuild() {
  if (!state.model) { state.sheet = null; renderPreview(); return; }
  const t0 = performance.now();
  state.doc = collectDrawing(state.model);
  const parts = currentParts();
  if (state.partIndex >= parts.length) state.partIndex = Math.max(0, parts.length - 1);
  const part = parts[state.partIndex];
  const fmt = mergeFormat(DEFAULT_FORMAT, state.fmt);
  const sheets = part ? buildDetailSheets(state.doc, fmt, { parts: [part] }) : [];
  state.sheet = sheets[0] || null;
  state.buildMs = Math.round(performance.now() - t0);
  const idx = document.getElementById('detailIndex');
  idx.max = String(Math.max(1, parts.length));
  idx.value = String(state.partIndex + 1);
  document.getElementById('page').textContent = parts.length
    ? `Поз ${part ? part.pos : '—'} · ${part ? (part.name || '') : ''} · сборка ${state.buildMs} мс`
    : 'нет деталей';
  renderPreview();
  renderDiff();
}

function renderPreview() {
  const paper = document.getElementById('paper');
  const sh = state.sheet;
  if (!sh) { paper.innerHTML = '<div class="drop">Загрузите модель (.b3d или .model.xml)</div>'; return; }
  const svg = renderSvg(sh);
  const overlay = state.showBoxes ? buildOverlay(sh) : '';
  paper.innerHTML = svg.replace('</svg>', overlay + '</svg>');
  paper.style.width = Math.round(sh.width * state.zoom) + 'px';
  const el = paper.querySelector('svg');
  if (el) { el.style.width = '100%'; el.style.height = 'auto'; }
  bindOverlay(paper, sh);
}

/** Рамки контейнеров поверх чертежа. */
function buildOverlay(sh) {
  const boxes = sh.boxes || {};
  let s = '<g class="ov">';
  for (const [key, title] of BOX_KEYS) {
    const b = boxes[key];
    if (!b) continue;
    const w = Math.max(0.5, b.w), h = Math.max(0.5, b.h);
    s += `<rect class="box" data-key="${key}" x="${b.x}" y="${b.y}" width="${w}" height="${h}"/>`;
    s += `<text x="${b.x + 0.6}" y="${b.y + 3}">${title}</text>`;
    // ручки изменения размера
    const hs = 2.2;
    for (const [hx, hy, cur] of [
      [b.x, b.y, 'nw'], [b.x + w, b.y, 'ne'], [b.x, b.y + h, 'sw'], [b.x + w, b.y + h, 'se']
    ]) {
      s += `<rect class="handle" data-key="${key}" data-corner="${cur}" x="${hx - hs / 2}" y="${hy - hs / 2}" width="${hs}" height="${hs}"/>`;
    }
  }
  s += '</g>';
  return s;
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
  svg.querySelectorAll('.ov .box, .ov .handle').forEach(node => {
    node.addEventListener('mousedown', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      const key = node.dataset.key;
      const corner = node.dataset.corner || null;
      const b = (sh.boxes || {})[key];
      if (!b) return;
      const p = toMM(ev);
      state.drag = {
        key, corner, start: p,
        orig: { x: b.x, y: b.y, w: b.w, h: b.h }
      };
      node.classList.add('sel');
    });
  });
}

// слушатели мыши — один раз на страницу (перерисовка их не плодит)
function bindDrag() {
  const onMove = ev => {
    const d = state.drag;
    if (!d) return;
    const paper = document.getElementById('paper');
    const svg = paper.querySelector('svg');
    const sh = state.sheet;
    if (!svg || !sh) return;
    const r = svg.getBoundingClientRect();
    const p = {
      x: (ev.clientX - r.left) / r.width * sh.width,
      y: (ev.clientY - r.top) / r.height * sh.height
    };
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    let { x, y, w, h } = d.orig;
    if (d.corner) {
      if (d.corner.includes('w')) { x += dx; w -= dx; }
      if (d.corner.includes('e')) { w += dx; }
      if (d.corner.includes('n')) { y += dy; h -= dy; }
      if (d.corner.includes('s')) { h += dy; }
      if (w < 4) w = 4;
      if (h < 4) h = 4;
    } else {
      x += dx; y += dy;
    }
    state.drag.next = { x, y, w, h };
    // живое перемещение рамки (сама перерисовка — по отпусканию)
    const rect = svg.querySelector(`.ov .box[data-key="${d.key}"]`);
    if (rect) {
      rect.setAttribute('x', x);
      rect.setAttribute('y', y);
      rect.setAttribute('width', w);
      rect.setAttribute('height', h);
    }
  };
  const onUp = () => {
    const d = state.drag;
    state.drag = null;
    if (!d || !d.next) return;
    const box = Object.assign({}, getPath(state.fmt, 'layout.' + d.key) || {});
    box.x = +d.next.x.toFixed(2);
    box.y = +d.next.y.toFixed(2);
    box.w = +d.next.w.toFixed(2);
    box.h = +d.next.h.toFixed(2);
    box.visible = true;
    setPath(state.fmt, 'layout.' + d.key, box);
    changed();
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

/* ────────────────────────────── отличия ────────────────────────────── */

function renderDiff() {
  const host = document.getElementById('diff');
  const diff = flatDiff(state.fmt, DEFAULT_FORMAT);
  const keys = Object.keys(diff);
  if (!keys.length) {
    host.innerHTML = '<h3>Отличия от дефолта</h3><div class="empty">Настройки совпадают с дефолтными.</div>';
    return;
  }
  const rows = keys.map(k => {
    const d = diff[k];
    return `<tr><td class="path">${k}</td><td>${fmtVal(d.from)}</td><td class="val">→ ${fmtVal(d.to)}</td></tr>`;
  }).join('');
  host.innerHTML = `<h3>Отличия от дефолта (${keys.length})</h3><table>${rows}</table>`;
}

/* ──────────────────────────── действия страницы ──────────────────────────── */

let rebuildTimer = null;
function changed() {
  saveLocal();
  renderCats();
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuild, 60);
}

function saveLocal() {
  try {
    localStorage.setItem(LS, JSON.stringify(state.fmt));
  } catch (e) { /* пусто */ }
}

function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(LS));
    if (s && typeof s === 'object') state.fmt = mergeFormat(DEFAULT_FORMAT, s);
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
  state.partIndex = 0;
  rebuild();
}

async function loadSample(name) {
  try {
    const r = await fetch('/samples/' + encodeURIComponent(name));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    await loadModelFromBytes(await r.arrayBuffer(), name);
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
      const r = await fetch(u);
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
  if (![...sel.options].some(o => o.value === label)) {
    const o = document.createElement('option');
    o.value = label; o.textContent = label.replace('.model.xml', '');
    sel.appendChild(o);
  }
  sel.value = label;
  const buf = await fetchModelBytes(name);
  if (buf) {
    await loadModelFromBytes(buf, label);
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
  };
  document.getElementById('detailIndex').onchange = e => {
    state.partIndex = Math.max(0, Number(e.target.value) - 1);
    rebuild();
  };
  document.getElementById('zoom').onchange = e => {
    state.zoom = Math.max(1, Math.min(12, Number(e.target.value) || 3));
    renderPreview();
  };
  document.getElementById('showBoxes').onchange = e => {
    state.showBoxes = e.target.checked;
    renderPreview();
  };
  document.getElementById('showDiff').onchange = e => {
    document.getElementById('diff').style.display = e.target.checked ? '' : 'none';
  };
  document.getElementById('reset').onclick = () => {
    state.fmt = mergeFormat(DEFAULT_FORMAT, {});
    changed();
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
      const doc = buildDrawing(state.model, state.fmt, {});
      const { renderPdf } = await import('./pdf.js');
      const grab = async url => {
        const r = await fetch(url);
        return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
      };
      const font = await grab('/fonts/Roboto_400Regular.ttf');
      const fontBold = await grab('/fonts/Roboto_500Medium.ttf');
      const bytes = await renderPdf(doc.sheets, { font, fontBold, title: drawingFileName(doc.doc) });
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

loadLocal();
bindUi();
bindDrag();
renderCats();
renderPreview();
renderDiff();
autoLoadFromViewer();   // модель из вьюера — сразу в редакторе
