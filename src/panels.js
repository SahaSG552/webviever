import { icon, panelIconName } from './ui/design/icons.js';

// panels.js — стыкуемые/свободные панели как в БАЗИС:
// колонки слева/справа, вертикальный стек, флоат, сворот кликом по заголовку,
// общая ширина колонки, вертикальные сплиттеры, всё в localStorage.
const LS = 'bv.layout.v1';
const TOP = 8; // высота верхней панели
const MIN_COL_W = 200;   // минимальная ширина колонки панелей
const MIN_CANVAS = 380;  // минимальная ширина холста между колонками
const MIN_FREE = 120;    // минимальная свободная полоса окна (плавающая панель не закрывает всё)
const registry = new Map(); // id -> {el, wrap, title}
const floatDefs = new Map(); // id -> {x?, y?, w?, h?} — панели, которые по умолчанию ПЛАВАЮЩИЕ
const pending = new Map();  // id -> {rec, hidden} — записи раскладки ещё не подключённых панелей
let state = load();

/**
 * ОТЛОЖЕННЫЕ записи раскладки (см. `pending`).
 *
 * Панель «Скрипты» подключается через addPanel() ПОСЛЕ mountPanels() — её запись
 * (положение, размер, флаг скрытия) лежит в localStorage с прошлой сессии.
 * Раньше mountPanels() удалял записи всех незнакомых панелей, и положение
 * «Скриптов» терялось: после перезагрузки панель вставала по умолчанию.
 *
 * Теперь такие записи не удаляются, а ОТКЛАДЫВАЮТСЯ сюда; addPanel() забирает
 * отложенную запись и возвращает панель ровно туда, где её оставил
 * пользователь. Запись, которую так и не забрали, в localStorage не попадает —
 * чистка «несуществующих панелей» сохраняется.
 */
let dockL = null, dockR = null;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS));
    if (s && s.left && s.right) return s;
  } catch (e) {}
  return null;
}
function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Привести раскладку к допустимым границам. Без этого панель, растянутая на
 * всё окно или уведённая за верхний край, накрывает холст, а её заголовок
 * уходит за границу окна — панель нельзя ни свернуть, ни закрыть.
 * Правила: колонки вместе оставляют холст; плавающая панель помещается в
 * окно и её заголовок всегда на экране.
 */
function sanitize() {
  if (!state) return;
  const W = innerWidth, H = innerHeight;
  state.left = state.left || { w: MIN_COL_W, items: [] };
  state.right = state.right || { w: MIN_COL_W, items: [] };
  state.floats = state.floats || [];
  state.hidden = state.hidden || [];
  // ширины колонок: вместе они оставляют холст (иначе панели ложатся друг на друга)
  const maxL = Math.max(MIN_COL_W, W - MIN_CANVAS - (state.right.w || 0));
  const maxR = Math.max(MIN_COL_W, W - MIN_CANVAS - (state.left.w || 0));
  state.left.w = clamp(Math.round(state.left.w) || MIN_COL_W, MIN_COL_W, maxL);
  state.right.w = clamp(Math.round(state.right.w) || MIN_COL_W, MIN_COL_W, maxR);
  for (const side of ['left', 'right']) {
    for (const it of state[side].items || []) it.h = clamp(it.h || 300, 60, Math.max(60, H - 100));
  }
  const minY = Math.max(0, chromeInsets().top); // заголовок не под верхней полосой
  for (const f of state.floats) {
    f.w = clamp(Math.round(f.w) || 320, MIN_COL_W, Math.max(MIN_COL_W, W - MIN_FREE));
    f.h = clamp(Math.round(f.h) || 300, 80, Math.max(80, H - MIN_FREE));
    f.x = clamp(Math.round(f.x) || 0, 0, Math.max(0, W - 200)); // левый край (заголовок) в окне
    f.y = clamp(Math.round(f.y) || 0, minY, Math.max(minY, H - 60)); // заголовок всегда в окне
  }
}

/**
 * Реальные отступы хрома — по геометрии полос тулбаров, а не по их счёту:
 * полосы бывают разной высоты и могут стоять в углу. Счётчик давал неверный
 * отступ, и верхняя полоса накрывала заголовки панелей.
 */
export function chromeInsets() {
  const out = { left: 0, right: 0, top: 0, bottom: 0 };
  const W = innerWidth, H = innerHeight;
  for (const b of document.querySelectorAll('.tb-band:not(.float)')) {
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    // сторона полосы помечена тулбарами (data-side): полос на стороне может
    // быть НЕСКОЛЬКО (Виды/Редактирование/Построение 3D) — отступ считаем
    // по самой дальней из них, а не по первой прилипшей к краю.
    const side = b.dataset.side;
    if (side === 'left') { out.left = Math.max(out.left, r.right); continue; }
    if (side === 'right') { out.right = Math.max(out.right, W - r.left); continue; }
    if (side === 'top') { out.top = Math.max(out.top, r.bottom); continue; }
    if (side === 'bottom') { out.bottom = Math.max(out.bottom, H - r.top); continue; }
    // запасной вариант (полоса без метки): прилипание к краю окна
    if (r.width >= r.height) {
      if (r.top <= 2) out.top = Math.max(out.top, r.bottom);
      if (r.bottom >= H - 2) out.bottom = Math.max(out.bottom, H - r.top);
    } else {
      if (r.left <= 2) out.left = Math.max(out.left, r.right);
      if (r.right >= W - 2) out.right = Math.max(out.right, W - r.left);
    }
  }
  return out;
}

/** Ширина занятых панелями полос слева/справа — для куба видов/navstack. */
export function panelInsets() {
  const l = document.getElementById('dockL');
  const r = document.getElementById('dockR');
  const hasL = !!l && l.querySelectorAll('.panel').length > 0;
  const hasR = !!r && r.querySelectorAll('.panel').length > 0;
  return { left: hasL ? l.offsetWidth : 0, right: hasR ? r.offsetWidth : 0 };
}

// слушателей раскладки может быть несколько (приложение + 2D-режим)
const layoutCbs = new Set();
export function onLayout(cb) { layoutCbs.add(cb); return () => layoutCbs.delete(cb); }

/**
 * ВРЕМЕННОЕ СКРЫТИЕ (итерация 49): 2D-режим прячет панели основного экрана на
 * время своей работы, но это НЕ решение пользователя — значит, в localStorage
 * оно попадать не должно. Иначе после перезагрузки страницы (а 2D-режим при
 * перезагрузке не восстанавливается) панели остаются скрытыми, и пользователь
 * каждый раз настраивает раскладку заново.
 */
const tempHidden = new Set();

/**
 * Панели ВРЕМЕННОГО типа (панели 2D-редактора): их видимость живёт только
 * внутри сеанса 2D-режима и в раскладку (localStorage) НЕ пишется.
 *
 * Иначе закрытие панели кнопкой «×» (она зовёт setPanelVisible) оставляло id
 * в state.hidden, а видимость считалась и по раскладке, и по временному флагу —
 * панель нельзя было открыть снова (e2e sketch.area: «зона чертежа снова
 * урезана»).
 */
const tempPanels = new Set();

/**
 * Панели для контекстного меню «показать/скрыть»: единственный источник —
 * registry. Новую панель достаточно добавить через addPanel()/mountPanels(),
 * и она появится в меню по ПКМ без правки toolbar.js (правило для агентов).
 * @returns {Array<{id:string,title:string}>}
 */
export function panelMenuEntries() {
  return [...registry.entries()].map(([id, r]) => ({ id, title: r.title || id }));
}

export function isPanelVisible(id) {
  if (tempHidden.has(id)) return false;
  if (tempPanels.has(id)) return true;          // временная панель: только флаг
  return !(state.hidden || []).includes(id);
}

/**
 * Скрыть/показать панель ВРЕМЕННО (не сохраняя в localStorage).
 * Семантика второго аргумента — как у setPanelVisible: true = панель видима.
 */
export function setPanelTempVisible(id, vis) {
  if (vis) {
    tempHidden.delete(id);
    if (tempPanels.has(id)) state.hidden = (state.hidden || []).filter(x => x !== id);
  } else tempHidden.add(id);
  render();
}

export function setPanelVisible(id, vis) {
  /* Временная панель (2D-режим): видимость не пишется в раскладку. */
  if (tempPanels.has(id)) { setPanelTempVisible(id, vis); return; }
  state.hidden = state.hidden || [];
  if (vis) { state.hidden = state.hidden.filter(x => x !== id); tempHidden.delete(id); }
  else if (!state.hidden.includes(id)) state.hidden.push(id);
  render();
}

/**
 * Кнопка «×» в заголовке панели — скрыть панель (в БАЗИС у каждой панели есть
 * крестик). Без неё панель, растянутая на всё окно, нечем убрать: меню панелей
 * спрятано под правым кликом по тулбару.
 */
function addCloseBtn(head, id) {
  const b = document.createElement('button');
  b.className = 'pclose';
  b.type = 'button';
  b.title = 'Скрыть панель';
  b.innerHTML = icon('close', { size: 12 });
  b.addEventListener('pointerdown', e => e.stopPropagation());   // не тянуть панель за кнопку
  b.addEventListener('click', e => { e.stopPropagation(); setPanelVisible(id, false); });
  head.appendChild(b);
}

/**
 * Кнопка действия в заголовке панели (не только «×»). Действия группируются
 * перед крестиком, не участвуют в перетаскивании панели и доступны так же,
 * как панель: через registry, а не поиском по DOM снаружи.
 */
export function addPanelAction(id, el) {
  const rec = registry.get(id);
  if (!rec || !el) return false;
  const head = rec.wrap.querySelector(':scope > .phead');
  if (!head) return false;
  let actions = head.querySelector(':scope > .pactions');
  if (!actions) {
    actions = document.createElement('span');
    actions.className = 'pactions';
    head.insertBefore(actions, head.querySelector(':scope > .pclose'));
  }
  if (el.tagName === 'BUTTON') {
    el.type = 'button';
    el.classList.add('paction');
    el.addEventListener('pointerdown', e => e.stopPropagation());
  }
  actions.appendChild(el);
  return true;
}

/**
 * Сбросить раскладку панелей к значениям по умолчанию — «аварийный выход»,
 * если панель растянули на всё окно или утащили в плавающее положение.
 */
export function resetLayout() {
  try { localStorage.removeItem(LS); } catch (e) {}
  const DEF_H = { tree: 400, info: 420, hist: 240, agent: 260 };
  const left = [], right = [], floats = [];
  for (const id of registry.keys()) {
    // Плавающие по умолчанию панели («Скрипты») — снова плавающие.
    if (floatDefs.has(id)) {
      const fd = floatDefs.get(id) || {};
      const d = defaultFloatPos(fd.w || 460, fd.h || 620);
      floats.push({
        id,
        x: fd.x != null ? fd.x : d.x,
        y: fd.y != null ? fd.y : d.y,
        w: fd.w || d.w,
        h: fd.h || d.h,
        col: false,
      });
      continue;
    }
    const item = { id, h: DEF_H[id] || 300, col: false };
    (id === 'tree' ? left : right).push(item);
  }
  state = { left: { w: 560, items: left }, right: { w: 340, items: right }, floats, hidden: [] };
  pending.clear();
  tempHidden.clear();
  render();
  // 2D-режим слушает это событие: сброс не должен выводить панели 3D поверх чертежа
  try { document.dispatchEvent(new Event('bv-layout-reset')); } catch (e) {}
}

/**
 * Позиция плавающей панели по умолчанию — в свободной полосе холста
 * (между колонками), а не поверх колонок: иначе панель накрывает «Структуру».
 * Координаты считаются от реальных отступов хрома (полосы тулбаров).
 */
function defaultFloatPos(w, h) {
  const ins = chromeInsets();
  const colL = (state && state.left && state.left.w) || 0;
  const colR = (state && state.right && state.right.w) || 0;
  const x0 = ins.left + colL + 12;
  const freeW = Math.max(w, innerWidth - ins.left - colR - x0 - 12);
  return {
    x: clamp(Math.round(x0 + (freeW - w) / 2), 0, Math.max(0, innerWidth - 200)),
    y: clamp(Math.round(ins.top + 8), 0, Math.max(0, innerHeight - 60)),
    w,
    h: Math.min(h, Math.max(80, innerHeight - ins.top - 40)),
  };
}

/**
 * Положить панель, которой ещё нет в раскладке: плавающей — в `floats`
 * (в свободную полосу холста), обычной — в левую колонку.
 */
function placeNew(id, list) {
  const p = (list || []).find(x => x.id === id);
  if (p && p.float) {
    const fd = p.float === true ? {} : p.float;
    const d = defaultFloatPos(fd.w || 460, fd.h || 620);
    state.floats.push({
      id,
      x: fd.x != null ? fd.x : d.x,
      y: fd.y != null ? fd.y : d.y,
      w: fd.w || d.w,
      h: fd.h || d.h,
      col: false,
    });
  } else {
    state.left.items.push({ id, h: 300, col: false });
  }
}

export function mountPanels(list) {
  // Раскладка отклонённого dockview больше не читается — убираем старый ключ.
  try { localStorage.removeItem('bv.layout.v2'); } catch (e) {}
  dockL = document.createElement('div'); dockL.id = 'dockL'; dockL.className = 'dockcol';
  dockR = document.createElement('div'); dockR.id = 'dockR'; dockR.className = 'dockcol';
  const dl = document.createElement('div'); dl.id = 'dropL'; dl.className = 'drop-edge';
  const dr = document.createElement('div'); dr.id = 'dropR'; dr.className = 'drop-edge';
  document.body.append(dockL, dockR, dl, dr);
  for (const p of list) {
    const wrap = document.createElement('div');
    wrap.className = 'panel'; wrap.dataset.pid = p.id;
    const head = document.createElement('div'); head.className = 'phead';
    const ic = document.createElement('span'); ic.className = 'picon';
    ic.innerHTML = icon(p.icon || panelIconName(p.id));
    const t = document.createElement('span'); t.className = 'ptitle'; t.textContent = p.title;
    const chev = document.createElement('span'); chev.className = 'pchev'; chev.innerHTML = icon('chevronDown', { size: 10 });
    const badge = document.createElement('span'); badge.className = 'pbadge'; badge.id = 'badge-' + p.id;
    head.append(ic, t, chev, badge);
    addCloseBtn(head, p.id);
    const body = document.createElement('div'); body.className = 'pbody';
    const el = p.el;
    el.parentNode.insertBefore(wrap, el);
    body.appendChild(el);
    wrap.append(head, body);
    registry.set(p.id, { el, wrap, title: p.title });
    initDrag(p.id, head, wrap);
    if (p.float) floatDefs.set(p.id, p.float === true ? {} : p.float);
  }
  // чистка состояния от несуществующих панелей + добавление новых
  const known = new Set(list.map(p => p.id));
  if (!state) {
    state = {
      left: { w: 560, items: [{ id: 'tree', h: 400, col: false }] },
      right: { w: 340, items: [{ id: 'info', h: 420, col: false }, { id: 'hist', h: 240, col: false }, { id: 'agent', h: 260, col: false }] },
      floats: []
    };
  }
  state.left.items = state.left.items || [];
  state.right.items = state.right.items || [];
  state.floats = state.floats || [];
  if (!Array.isArray(state.hidden)) state.hidden = [];
  // Панели, которых ещё нет (подключаются позже через addPanel), не удаляем,
  // а откладываем — иначе теряется положение панели (см. pending).
  for (const id of layoutIds()) if (!known.has(id)) stash(id);
  for (const id of known) if (!locate(id)) placeNew(id, list);
  render();
}

/**
 * Добавить панель на лету (например, панели 2D-редактора скетча).
 * Панель становится такой же: сворот кликом по заголовку, перетаскивание
 * между колонками, ресайз, сохранение раскладки.
 *
 * `float: true` — панель сразу ПЛАВАЮЩАЯ (в свободной полосе холста):
 * так сделана панель «Скрипты» — её некуда стыковать по умолчанию, она
 * нужна рядом со сценой и не должна занимать колонку.
 *
 * `defaultHidden: true` — панель скрыта при ПЕРВОМ появлении (нет сохранённой
 * записи в раскладке); дальше видимостью управляет только пользователь
 * (меню ПКМ), и выбор переживает перезагрузку. Вызывать setPanelVisible(id,
 * false) при старте приложения нельзя — это затирает пользовательский выбор.
 */
export function addPanel(id, title, el, side = 'right', { temp = false, float = false, defaultHidden = false } = {}) {
  if (registry.has(id)) return;
  if (temp) tempPanels.add(id);
  const wrap = document.createElement('div');
  wrap.className = 'panel';
  wrap.dataset.pid = id;
  const head = document.createElement('div');
  head.className = 'phead';
  const ic = document.createElement('span');
  ic.className = 'picon';
  ic.innerHTML = icon(panelIconName(id));
  const t = document.createElement('span');
  t.className = 'ptitle';
  t.textContent = title;
  const chev = document.createElement('span');
  chev.className = 'pchev'; chev.innerHTML = icon('chevronDown', { size: 10 });
  const badge = document.createElement('span');
  badge.className = 'pbadge'; badge.id = 'badge-' + id;
  head.append(ic, t, chev, badge);
  addCloseBtn(head, id);
  const body = document.createElement('div');
  body.className = 'pbody';
  body.appendChild(el);
  wrap.append(head, body);
  registry.set(id, { el, wrap, title });
  initDrag(id, head, wrap);
  if (!state) {
    state = { left: { w: 560, items: [] }, right: { w: 340, items: [] }, floats: [], hidden: [] };
  }
  state.left.items = state.left.items || [];
  state.right.items = state.right.items || [];
  state.floats = state.floats || [];
  if (!Array.isArray(state.hidden)) state.hidden = [];
  // Запись панели из раскладки: отложенная mountPanels() или ещё лежащая в state.
  // Пользовательское положение ВАЖНЕЕ значения по умолчанию ⇒ панель встаёт туда,
  // куда её оставили (в т.ч. «Скрипты» — на сохранённое место, а не по умолчанию).
  const p = pending.get(id) || null;
  pending.delete(id);
  const rec = p ? p.rec : takeRecord(id);
  const wasHidden = p ? p.hidden : (state.hidden || []).includes(id);
  state.hidden = state.hidden.filter(x => x !== id);
  if (float) floatDefs.set(id, float === true ? {} : float);
  if (rec) {
    restoreRecord(rec);
  } else if (float) {
    const fd = float === true ? {} : float;
    const d = defaultFloatPos(fd.w || 460, fd.h || 620);
    state.floats.push({
      id,
      x: fd.x != null ? fd.x : d.x,
      y: fd.y != null ? fd.y : d.y,
      w: fd.w || d.w,
      h: fd.h || d.h,
      col: false,
    });
    // Скрытость по умолчанию — только при ПЕРВОЙ постановке (нет сохранённой
    // записи): иначе принудительное скрытие при каждом старте затирает выбор
    // пользователя в bv.layout.v1 (жалоба «панель перестаёт показываться»).
    if (defaultHidden && !state.hidden.includes(id)) state.hidden.push(id);
  } else {
    state[side].items.push({ id, h: 300, col: false });
    if (defaultHidden && !state.hidden.includes(id)) state.hidden.push(id);
  }
  if (wasHidden) state.hidden.push(id);
  render();
}

/** Убрать панель (например, при выходе из 2D-режима). */
export function removePanel(id) {
  const loc = locate(id);
  if (loc) removeAt(loc);
  pending.delete(id);
  const r = registry.get(id);
  if (r) { r.wrap.remove(); registry.delete(id); }
  state.hidden = (state.hidden || []).filter(x => x !== id);
  tempHidden.delete(id);
  tempPanels.delete(id);
  render();
}

function locate(id) {
  let i = state.left.items.findIndex(x => x.id === id); if (i >= 0) return { side: 'left', i };
  i = state.right.items.findIndex(x => x.id === id); if (i >= 0) return { side: 'right', i };
  i = state.floats.findIndex(x => x.id === id); if (i >= 0) return { side: 'float', i };
  return null;
}
function removeAt(loc) {
  if (loc.side === 'float') state.floats.splice(loc.i, 1);
  else state[loc.side].items.splice(loc.i, 1);
}

/** Все id, встречающиеся в раскладке (панели + скрытые). */
function layoutIds() {
  const out = new Set();
  for (const it of state.left.items || []) out.add(it.id);
  for (const it of state.right.items || []) out.add(it.id);
  for (const f of state.floats || []) out.add(f.id);
  for (const id of state.hidden || []) out.add(id);
  return out;
}

/**
 * Забрать запись панели из раскладки (вместе с её местом в колонке).
 * Возвращает {side, i, item} — запись нужна, чтобы вернуть панель туда же.
 */
function takeRecord(id) {
  const lists = [
    ['left', state.left.items],
    ['right', state.right.items],
    ['float', state.floats],
  ];
  for (const [side, list] of lists) {
    if (!Array.isArray(list)) continue;
    const i = list.findIndex(x => x.id === id);
    if (i < 0) continue;
    const [item] = list.splice(i, 1);
    return { side, i, item };
  }
  return null;
}

/** Вернуть панель на сохранённое место: плавающей — с теми же x/y/w/h, в колонке — на прежний индекс. */
function restoreRecord(rec) {
  if (rec.side === 'float') { state.floats.push(rec.item); return; }
  const list = state[rec.side].items;
  list.splice(Math.max(0, Math.min(rec.i, list.length)), 0, rec.item);
}

/**
 * Отложить запись панели, которая ещё не подключена в этой сессии:
 * забрать её из раскладки и запомнить вместе с флагом скрытия.
 */
function stash(id) {
  const rec = takeRecord(id);
  const hidden = (state.hidden || []).includes(id);
  state.hidden = (state.hidden || []).filter(x => x !== id);
  pending.set(id, { rec, hidden });
}
function itemOf(id) {
  const loc = locate(id);
  if (!loc) return null;
  return loc.side === 'float' ? state.floats[loc.i] : state[loc.side].items[loc.i];
}

function render() {
  sanitize();
  /* Показанные панели: всё остальное убираем из потока (итерация 49). */
  const shown = new Set();
  for (const side of ['left', 'right']) {
    const col = side === 'left' ? dockL : dockR;
    const st = state[side];
    col.style.width = st.w + 'px';
    col.innerHTML = '';
    const vis = st.items.filter(it => isPanelVisible(it.id) && registry.get(it.id));
    // край-ресайз только там, где есть живые панели (пустая колонка не перехватывает курсор)
    const edge = document.createElement('div');
    edge.className = 'dedge';
    edge.tabIndex = 0;
    edge.setAttribute('role', 'separator');
    edge.setAttribute('aria-orientation', 'vertical');
    edge.setAttribute('aria-label', side === 'left' ? 'Ширина левой колонки' : 'Ширина правой колонки');
    edge.setAttribute('aria-valuenow', String(st.w));
    edge.title = 'Потяните или используйте ←/→ (Shift — крупнее)';
    edge.addEventListener('pointerdown', e => startEdge(e, side));
    edge.addEventListener('keydown', e => {
      const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (!dir) return;
      e.preventDefault();
      const other = side === 'left' ? state.right.w : state.left.w;
      const maxW = Math.max(MIN_COL_W, innerWidth - MIN_CANVAS - other);
      const step = e.shiftKey ? 32 : 8;
      st.w = Math.round(clamp(st.w + dir * step * (side === 'left' ? 1 : -1), MIN_COL_W, maxW));
      col.style.width = st.w + 'px';
      edge.setAttribute('aria-valuenow', String(st.w));
      save();
    });
    if (vis.length) {
      col.appendChild(edge);
      requestAnimationFrame(() => {
        const lastR = registry.get(vis[vis.length - 1].id);
        if (!lastR) return;
        const rb = lastR.wrap.getBoundingClientRect().bottom;
        const cb = col.getBoundingClientRect().bottom;
        edge.style.bottom = Math.max(0, cb - rb) + 'px';
      });
    }
    vis.forEach((it, idx) => {
      const r = registry.get(it.id);
      shown.add(it.id);
      col.appendChild(r.wrap);
      r.wrap.classList.toggle('collapsed', !!it.col);
      r.wrap.classList.remove('is-float');
      const s = r.wrap.style;
      s.position = s.left = s.top = s.width = s.height = s.flex = s.minHeight = '';
      if (it.col) { s.flex = '0 0 auto'; }
      else if (idx === vis.length - 1) { s.flex = '1 1 auto'; s.minHeight = '100px'; }
      else { s.flex = 'none'; s.height = (it.h || 300) + 'px'; }
      if (idx < vis.length - 1) {
        const vs = document.createElement('div');
        vs.className = 'vsplit';
        vs.tabIndex = 0;
        vs.setAttribute('role', 'separator');
        vs.setAttribute('aria-orientation', 'horizontal');
        vs.setAttribute('aria-label', 'Высота панели');
        vs.setAttribute('aria-valuenow', String(it.h || 300));
        vs.title = 'Потяните или используйте ↑/↓ (Shift — крупнее)';
        vs.addEventListener('pointerdown', e => startVSplit(e, side, st.items.indexOf(it)));
        vs.addEventListener('keydown', e => {
          const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
          if (!dir) return;
          e.preventDefault();
          const step = e.shiftKey ? 32 : 8;
          it.h = Math.max(60, (it.h || 300) + dir * step);
          const w = registry.get(it.id).wrap;
          w.style.height = it.h + 'px';
          vs.setAttribute('aria-valuenow', String(it.h));
          save();
        });
        col.appendChild(vs);
      }
    });
  }
  for (const f of state.floats) {
    const r = registry.get(f.id);
    if (!r) continue;
    if (!isPanelVisible(f.id)) { r.wrap.remove(); continue; }
    shown.add(f.id);
    document.body.appendChild(r.wrap);
    r.wrap.classList.toggle('collapsed', !!f.col);
    r.wrap.classList.add('is-float');
    const s = r.wrap.style;
    s.position = 'fixed'; s.left = f.x + 'px'; s.top = f.y + 'px';
    s.width = f.w + 'px'; s.flex = s.minHeight = '';
    s.height = f.col ? 'auto' : f.h + 'px';
    ensureFloatResize(r.wrap, f);
  }
  /* НЕПОКАЗАННЫЕ ПАНЕЛИ — ИЗ ПОТОКА (итерация 49, жалоба «панели слетают и
     растягиваются на весь экран»): обёртка скрытой панели оставалась в <body>
     блочным элементом во всю ширину окна и перекрывала холст. Теперь такая
     панель просто не показывается. */
  for (const [id, r] of registry) {
    r.wrap.style.display = shown.has(id) ? '' : 'none';
  }
  save();
  for (const cb of layoutCbs) cb();
}

// драг-ресайз отдельностоящей панели: все края и углы (W/N сдвигают x/y)
function ensureFloatResize(wrap, f) {
  if (wrap._rs) return;
  wrap._rs = true;
  const mk = cls => { const d = document.createElement('div'); d.className = 'rs ' + cls; wrap.appendChild(d); return d; };
  const handles = { e: mk('rs-e'), s: mk('rs-s'), se: mk('rs-se'), w: mk('rs-w'), n: mk('rs-n'), sw: mk('rs-sw'), ne: mk('rs-ne'), nw: mk('rs-nw') };
  const start = (ev, mode) => {
    ev.preventDefault(); ev.stopPropagation();
    const x0 = ev.clientX, y0 = ev.clientY;
    const w0 = f.w, h0 = f.col ? wrap.offsetHeight : f.h, x00 = f.x, y00 = f.y;
    const mv = e2 => {
      const dx = e2.clientX - x0, dy = e2.clientY - y0;
      // размер и положение — в пределах окна: заголовок панели не уходит за край
      const maxW = Math.max(MIN_COL_W, innerWidth - MIN_FREE);
      const maxH = Math.max(80, innerHeight - 40);
      if (mode.includes('e')) f.w = clamp(w0 + dx, MIN_COL_W, maxW);
      if (mode.includes('s')) f.h = clamp(h0 + dy, 80, maxH);
      if (mode.includes('w')) {
        const right = x00 + w0;          // правый край панели не двигаем
        f.x = Math.max(0, right - clamp(w0 - dx, MIN_COL_W, maxW));
        f.w = Math.max(MIN_COL_W, right - f.x);
      }
      if (mode.includes('n')) {
        const bottom = y00 + h0;         // нижний край панели не двигаем
        f.y = Math.max(0, bottom - clamp(h0 - dy, 80, maxH));
        f.h = Math.max(80, bottom - f.y);
        if (f.col) f.col = false;
      }
      render();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  for (const [mode, el] of Object.entries(handles)) el.addEventListener('pointerdown', ev => start(ev, mode));
}

// ширина колонки — общая для всех панелей в ней
function startEdge(e, side) {
  e.preventDefault();
  const st = state[side];
  const x0 = e.clientX, w0 = st.w;
  const col = side === 'left' ? dockL : dockR;
  const mv = ev => {
    // ширину колонки ограничиваем: вторая колонка + холст должны помещаться
    const other = side === 'left' ? state.right.w : state.left.w;
    const maxW = Math.max(MIN_COL_W, innerWidth - MIN_CANVAS - other);
    st.w = Math.round(clamp(w0 + (side === 'left' ? ev.clientX - x0 : x0 - ev.clientX), MIN_COL_W, maxW));
    col.style.width = st.w + 'px';
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

// вертикальный размер панели (та, что над сплиттером; последняя — flex)
function startVSplit(e, side, idx) {
  e.preventDefault();
  const it = state[side].items[idx];
  const y0 = e.clientY, h0 = it.h || 300;
  const wrap = registry.get(it.id).wrap;
  const mv = ev => { it.h = Math.max(60, h0 + ev.clientY - y0); wrap.style.height = it.h + 'px'; };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

function dropTarget(ev, self) {
  if (ev.clientX < 56) return { type: 'col', side: 'left', idx: state.left.items.length };
  if (ev.clientX > innerWidth - 56) return { type: 'col', side: 'right', idx: state.right.items.length };
  const el = document.elementFromPoint(ev.clientX, ev.clientY);
  const pw = el && el.closest('.panel');
  if (pw && pw !== self && pw.dataset.pid) {
    const loc = locate(pw.dataset.pid);
    if (loc && loc.side !== 'float') {
      const rc = pw.getBoundingClientRect();
      return { type: 'col', side: loc.side, idx: loc.i + (ev.clientY < rc.top + rc.height / 2 ? 0 : 1) };
    }
  }
  return null; // свободное окно
}

function initDrag(id, head, wrap) {
  head.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = wrap.getBoundingClientRect();
    const dx = e.clientX - rect.left, dy = e.clientY - rect.top;
    const dropL = document.getElementById('dropL'), dropR = document.getElementById('dropR');
    let moved = false, hint = null;
    const setHint = h => {
      if (hint) {
        if (hint.pw) hint.pw.classList.remove('hint-top', 'hint-bottom');
        else if (hint.side === 'left') dropL.style.display = 'none';
        else dropR.style.display = 'none';
      }
      hint = h;
      if (hint) {
        if (hint.pw) hint.pw.classList.add(hint.before ? 'hint-top' : 'hint-bottom');
        else if (hint.side === 'left') dropL.style.display = 'block';
        else dropR.style.display = 'block';
      }
    };
    const mv = ev => {
      if (!moved && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 5) return;
      if (!moved) {
        moved = true;
        // плейсхолдер держит место в колонке, сама панель едет за курсором (fixed)
        const ph = document.createElement('div');
        ph.className = 'panel-ghost';
        ph.style.height = rect.height + 'px';
        wrap.parentNode.insertBefore(ph, wrap);
        wrap._ghost = ph;
        wrap.classList.add('dragging');
        wrap.style.width = Math.max(240, Math.min(rect.width, 480)) + 'px';
        wrap.style.height = 'auto';
        document.body.appendChild(wrap); // вырываем из flex-колонки: иначе left/top игнорируются
      }
      wrap.style.left = Math.max(0, ev.clientX - dx) + 'px';
      wrap.style.top = Math.max(TOP, ev.clientY - dy) + 'px';
      const t = dropTarget(ev, wrap);
      const items = t ? state[t.side].items : null;
      if (!t) setHint(null);
      else if (t.idx >= items.length) setHint({ side: t.side, pw: null, before: false });
      else {
        const pw = registry.get(items[t.idx].id) ? registry.get(items[t.idx].id).wrap : null;
        const rc = pw.getBoundingClientRect();
        setHint({ side: t.side, pw, before: ev.clientY < rc.top + rc.height / 2 });
      }
    };
    const up = ev => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      setHint(null);
      wrap.classList.remove('dragging');
      if (wrap._ghost) { wrap._ghost.remove(); delete wrap._ghost; }
      if (!moved) { // клик по заголовку = свернуть/развернуть
        const it = itemOf(id);
        if (it) it.col = !it.col;
        render();
        return;
      }
      const t = dropTarget(ev, wrap);
      const loc = locate(id);
      const it = loc ? (loc.side === 'float' ? state.floats[loc.i] : state[loc.side].items[loc.i]) : null;
      const curH = Math.round(rect.height);
      removeAt(loc);
      if (!t) {
        // плавающая панель: помещается в окно, заголовок остаётся на экране
        const w = clamp(Math.max(240, Math.min(rect.width, 480)), MIN_COL_W, Math.max(MIN_COL_W, innerWidth - MIN_FREE));
        const minY = Math.max(0, chromeInsets().top);
        state.floats.push({
          id,
          x: clamp(ev.clientX - dx, 0, Math.max(0, innerWidth - 200)),
          y: clamp(ev.clientY - dy, minY, Math.max(minY, innerHeight - 60)),
          w,
          h: clamp(curH, 80, Math.max(80, innerHeight - MIN_FREE)),
          col: false
        });
      } else {
        const item = { id, h: Math.max(120, curH), col: false };
        state[t.side].items.splice(Math.min(t.idx, state[t.side].items.length), 0, item);
      }
      render();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}
