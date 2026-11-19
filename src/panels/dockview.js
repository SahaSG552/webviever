// dockview.js — движок панелей v2 на dockview 8.9.1.
//
// Включается только флагом ?layout=dockview (см. src/panels/index.js).
// Снаружи повторяет API старого src/panels.js, чтобы main.js, toolbar.js,
// 2D-редактор и панель скриптов не знали, какой движок внутри.
//
// Центр раскладки — прозрачный placeholder («холст»): dockview нужен лист,
// чтобы слева/справа были настоящие группы, а WebGL-канвас оставался за ним.
// Панели живут в группах вкладками/split'ами, «Скрипты» — floating.

import { createDockview } from 'dockview';
import 'dockview/dist/styles/dockview.css';
import '../ui/design/dockview.css';
import { icon, panelIconName } from '../ui/design/icons.js';

const LS_V2 = 'bv.layout.v2';
const LS_V1 = 'bv.layout.v1';
const CANVAS_ID = '__canvas';
let collapsedSides = new Map(); // side -> width свёрнутой полосы

const registry = new Map(); // id -> {el, title, icon, float, temp, side}
const hidden = new Set();   // пользовательское скрытие, пишется в v2
const tempHidden = new Set(); // временное скрытие (2D), не пишется
const hiddenRecords = new Map(); // id -> {state, groupId, floating, box}
const layoutCbs = new Set();

let api = null;
let container = null;
let initialized = false;
let restoring = false;
let preHideLayout = null;
let saveTimer = 0;

function makeContainer() {
  if (container) return container;
  container = document.createElement('div');
  container.id = 'dockview';
  container.className = 'bv-dockview';
  container.setAttribute('aria-label', 'Рабочая область');
  document.body.appendChild(container);
  return container;
}

function updateBounds() {
  if (!container) return;
  const ins = chromeInsets();
  Object.assign(container.style, {
    left: ins.left + 'px',
    right: ins.right + 'px',
    top: ins.top + 'px',
    bottom: (26 + ins.bottom) + 'px',
  });
}

/**
 * Реальные отступы хрома — та же геометрия тулбаров, что в старом движке.
 * Вынесено отдельно, чтобы v2 не зависел от его реализации.
 */
export function chromeInsets() {
  const out = { left: 0, right: 0, top: 0, bottom: 0 };
  const W = innerWidth, H = innerHeight;
  for (const b of document.querySelectorAll('.tb-band:not(.float)')) {
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const side = b.dataset.side;
    if (side === 'left') { out.left = Math.max(out.left, r.right); continue; }
    if (side === 'right') { out.right = Math.max(out.right, W - r.left); continue; }
    if (side === 'top') { out.top = Math.max(out.top, r.bottom); continue; }
    if (side === 'bottom') { out.bottom = Math.max(out.bottom, H - r.top); continue; }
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

/** Ширина панелей слева/справа от холста (для куба видов и navstack). */
export function panelInsets() {
  const out = { left: 0, right: 0 };
  const c = canvasGroup();
  if (!c || !api || !container) return out;
  const cb = c.api.boundingBox;
  const root = container.getBoundingClientRect();
  if (!cb || !root.width) return out;
  for (const g of api.groups) {
    if (g.id === c.id || g.api.location.type !== 'grid') continue;
    const b = g.api.boundingBox;
    if (!b) continue;
    if (b.left + b.width <= cb.left + 1) out.left = Math.max(out.left, cb.left);
    else if (b.left >= cb.left + cb.width - 1) out.right = Math.max(out.right, root.width - cb.left - cb.width);
  }
  return out;
}

function canvasGroup() {
  return api && api.getPanel(CANVAS_ID)?.group;
}

function dispatchLayout() {
  updateBounds();
  try { window.dispatchEvent(new Event('bv-layout')); } catch (e) {}
  for (const cb of layoutCbs) {
    try { cb(); } catch (e) { console.warn('[panels] layout callback failed', e); }
  }
}

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}

function validV2(s) {
  if (!s || s.version !== 2 || s.rev !== 2 || !s.dockview || !s.dockview.grid) return false;
  const dv = s.dockview;
  const panels = dv.panels;
  if (!panels || !panels[CANVAS_ID]) return false;
  let leaves = 0;
  const walk = (node, depth) => {
    if (!node || depth > 40) return false;
    if (node.type === 'leaf') {
      leaves++;
      const d = node.data;
      if (!d || !Array.isArray(d.views) || !d.views.length) return false;
      if (!Number.isFinite(node.size) || node.size <= 0) return false;
      return d.views.every(id => panels[id]);
    }
    if (node.type !== 'branch' || !Array.isArray(node.data) || !node.data.length) return false;
    if (!Number.isFinite(node.size) || node.size <= 0) return false;
    return node.data.every(n => walk(n, depth + 1));
  };
  return walk(dv.grid.root, 0) && leaves < 500;
}

function loadV2() {
  const s = readJson(LS_V2);
  // rev=2: раскладки, сохранённые первой версией адаптера, могли иметь
  // группы в неверном порядке (referencePanel получал группу, не id).
  if (!validV2(s)) {
    // Битый/слишком старый снимок не должен повторяться при каждом запуске.
    if (s) try { localStorage.removeItem(LS_V2); } catch (e) {}
    return null;
  }
  return s;
}

function tempHiddenMain() {
  for (const id of tempHidden) if (!registry.get(id)?.temp) return true;
  return false;
}

function save() {
  if (!api || restoring) return;
  // В 2D основные панели скрыты ВРЕМЕННО: не затираем ими сохранённую
  // раскладку 3D. Иначе после выхода/перезагрузки останется один «Холст».
  if (tempHiddenMain()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try {
      localStorage.setItem(LS_V2, JSON.stringify({
        version: 2,
        rev: 2,
        dockview: api.toJSON(),
        hidden: [...hidden],
        collapsed: Object.fromEntries(collapsedSides),
      }));
    } catch (e) { /* квота/приватный режим — не ломаем UI */ }
    dispatchLayout();
  }, 80);
}

function isVisible(id) {
  if (tempHidden.has(id)) return false;
  if (registry.get(id)?.temp) return true;
  return !hidden.has(id);
}

export function isPanelVisible(id) { return isVisible(id); }

export function panelMenuEntries() {
  return [...registry.entries()].map(([id, r]) => ({ id, title: r.title || id }));
}

export function onLayout(cb) { layoutCbs.add(cb); return () => layoutCbs.delete(cb); }

function groupSide(group) {
  const cb = canvasGroup()?.api.boundingBox;
  const b = group?.api?.boundingBox;
  if (!cb || !b) return null;
  if (b.left + b.width <= cb.left + 2) return 'left';
  if (b.left >= cb.left + cb.width - 2) return 'right';
  return null;
}

function sideGroups(side) {
  if (!api) return [];
  return api.groups.filter(g => g !== canvasGroup()
    && !g.element.closest('.dv-floating')
    && groupSide(g) === side);
}

function expandSide(side) {
  const width = collapsedSides.get(side);
  if (!width) return;
  const groups = sideGroups(side);
  const other = sideGroups(side === 'left' ? 'right' : 'left');
  const canvas = canvasGroup();
  const otherWidth = other[0] ? Math.round(other[0].api.boundingBox.width) : 0;
  const canvasWidth = canvas ? Math.round(canvas.api.boundingBox.width) : 0;
  collapsedSides.delete(side);
  for (const g of groups) g.element.classList.remove('bv-side-collapsed');
  try {
    groups[0]?.api.setConstraints({ minimumWidth: 34 });
    groups[0]?.api.setSize({ width, height: groups[0]?.api.height });
    if (other[0] && otherWidth) other[0].api.setSize({ width: otherWidth, height: other[0].api.height });
    if (canvas && canvasWidth) canvas.api.setSize({ width: canvasWidth - (width - 34) });
  } catch (e) {}
  dispatchLayout();
  save();
}

function collapseSide(side) {
  if (collapsedSides.has(side)) return;
  const groups = sideGroups(side);
  const other = sideGroups(side === 'left' ? 'right' : 'left');
  const canvas = canvasGroup();
  if (!groups.length || !canvas) return;
  const width = Math.round(groups[0].api.boundingBox.width);
  if (width <= 40) return;
  const otherWidth = other[0] ? Math.round(other[0].api.boundingBox.width) : 0;
  const canvasWidth = Math.round(canvas.api.boundingBox.width);
  collapsedSides.set(side, width);
  for (const g of groups) g.element.classList.add('bv-side-collapsed');
  // Сжимаем саму боковую колонку до полосы иконок. У групп стоит
  // minimumWidth: 34 (optionsFor), иначе dockview держит минимум 100px.
  try {
    groups[0].api.setConstraints({ minimumWidth: 34 });
    groups[0].api.setSize({ width: 34, height: groups[0].api.height });
  } catch (e) {}
  // Dockview отдаёт освободившееся место соседней колонке. Возвращаем
  // противоположной колонке её ширину и отдаём прибавку холсту.
  try {
    if (other[0] && otherWidth) other[0].api.setSize({ width: otherWidth, height: other[0].api.height });
    canvas.api.setSize({ width: canvasWidth + width - 34 });
  } catch (e) {}
  dispatchLayout();
  save();
}

function toggleSide(side) {
  if (collapsedSides.has(side)) expandSide(side);
  else collapseSide(side);
}

function makeSideToggle(id) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pclose bv-dv-collapse';
  b.title = 'Свернуть колонку';
  b.setAttribute('aria-label', 'Свернуть колонку');
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => {
    e.stopPropagation();
    const side = groupSide(api?.getPanel(id)?.group);
    if (side) toggleSide(side);
  });
  return b;
}

function makeFloat(id) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pclose bv-dv-float';
  b.title = 'Сделать плавающей';
  b.setAttribute('aria-label', 'Сделать плавающей');
  b.innerHTML = icon('panel', { size: 12 });
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => {
    e.stopPropagation();
    const p = api?.getPanel(id);
    if (!p || p.group?.element?.closest('.dv-resize-container')) return;
    const r = container.getBoundingClientRect();
    const box = p.group.api.boundingBox;
    api.addFloatingGroup(p, {
      x: Math.max(8, Math.round(box.left - r.left + 24)),
      y: Math.max(8, Math.round(box.top - r.top + 24)),
      width: Math.max(280, Math.min(480, Math.round(box.width))),
      height: Math.max(180, Math.min(620, Math.round(box.height))),
    });
  });
  return b;
}

function makeClose(id) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pclose bv-dv-close';
  b.title = 'Скрыть панель';
  b.setAttribute('aria-label', 'Скрыть панель');
  b.innerHTML = icon('close', { size: 12 });
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); setPanelVisible(id, false); });
  return b;
}

function tabRenderer(id) {
  const el = document.createElement('div');
  el.className = 'bv-dv-tab';
  const ic = document.createElement('span');
  ic.className = 'picon';
  const title = document.createElement('span');
  title.className = 'ptitle';
  const badge = document.createElement('span');
  badge.className = 'pbadge';
  badge.id = 'badge-' + id;
  el.append(ic, title, badge);
  let offTitle = null;
  return {
    element: el,
    init(params) {
      const r = registry.get(id);
      const t = r?.title || params.title || id;
      ic.innerHTML = icon(r?.icon || panelIconName(id));
      title.textContent = t;
      el.title = t;
      const toggle = makeSideToggle(id);
      toggle.innerHTML = icon('chevronRight', { size: 11 });
      el.append(toggle, makeFloat(id), makeClose(id));
      el.addEventListener('click', e => {
        if (e.target.closest('.bv-dv-close,.bv-dv-float,.bv-dv-collapse')) return;
        const s = groupSide(api?.getPanel(id)?.group);
        if (s && collapsedSides.has(s)) expandSide(s);
      });
      try {
        offTitle = params.api.onDidTitleChange(ev => {
          title.textContent = ev.title || t;
          el.title = ev.title || t;
        });
      } catch (e) {}
    },
    update(params) {
      if (params?.title) { title.textContent = params.title; el.title = params.title; }
    },
    dispose() { try { offTitle?.dispose?.(); } catch (e) {} },
  };
}

function contentRenderer(name, id) {
  const el = document.createElement('div');
  if (name === 'bv-canvas') {
    el.className = 'bv-dv-canvas';
    return {
      element: el,
      init() {
        // v2: WebGL-канвас живёт ВНУТРИ центральной группы, а не под
        // прозрачным полноэкранным слоем dockview. Иначе браузер композитит
        // весь экран поверх WebGL каждый кадр — на слабых GPU это даёт
        // просадку и «зависание». Перенос узла сохраняет WebGL-контекст.
        const canvas = document.querySelector('#app > canvas, #dockview .bv-dv-canvas > canvas');
        if (canvas && canvas.parentElement !== el) el.appendChild(canvas);
        window.dispatchEvent(new Event('bv-canvas-host'));
      },
    };
  }
  el.className = 'bv-dv-host';
  el.dataset.pid = id;
  return {
    element: el,
    init() {
      if (el.dataset.mounted) return;
      const r = registry.get(id);
      if (!r) return;
      const body = document.createElement('div');
      body.className = 'pbody bv-dv-body';
      body.appendChild(r.el);
      el.appendChild(body);
      el.dataset.mounted = '1';
    },
  };
}

function optionsFor(id, extra = {}) {
  const r = registry.get(id);
  return {
    id,
    component: 'bv-panel',
    tabComponent: 'bv-tab',
    title: r?.title || id,
    initialWidth: id === 'tree' ? 560 : 340,
    // Узкая полоса свёрнутой колонки: без этого dockview держит минимум 100px.
    minimumWidth: 34,
    ...extra,
  };
}

function addCanvas() {
  if (!api || api.getPanel(CANVAS_ID)) return canvasGroup();
  const p = api.addPanel({
    id: CANVAS_ID,
    component: 'bv-canvas',
    title: 'Холст',
    inactive: true,
  });
  p.group.header.hidden = true;
  // Не даём уронить чужую панель в группу с невидимой шапкой: иначе она
  // станет вкладкой «Холста» и потеряется. Сплиты от краёв разрешены.
  try { p.group.locked = true; } catch (e) {}
  p.group.element.classList.add('bv-canvas-group');
  return p.group;
}

function addFloating(id) {
  const r = registry.get(id);
  const fd = (r && r.float) || {};
  const w = Math.max(260, Math.min(fd.w || 460, innerWidth - 80));
  const h = Math.max(160, Math.min(fd.h || 620, innerHeight - 120));
  const root = container.getBoundingClientRect();
  const cb = canvasGroup()?.api.boundingBox;
  // Координаты старых v1/2D-панелей — в системе окна, а floating в dockview
  // живёт в системе контейнера (он смещён тулбарами). Переводим.
  let x = fd.x != null ? fd.x - root.left : (cb ? cb.left + Math.max(12, (cb.width - w) / 2) : Math.max(12, root.width - w - 80));
  let y = fd.y != null ? fd.y - root.top : (cb ? cb.top + 20 : Math.max(12, 8));
  x = Math.max(8, Math.min(x, Math.max(8, root.width - 120)));
  y = Math.max(8, Math.min(y, Math.max(8, root.height - 60)));
  return api.addPanel(optionsFor(id, { floating: { x, y, width: w, height: h } }));
}

function addDocked(id, side, refPanel) {
  const extra = refPanel
    ? { position: { referencePanel: refPanel, direction: side === 'left' ? 'left' : side === 'right' ? 'right' : 'within' } }
    : {};
  return api.addPanel(optionsFor(id, extra));
}

function addMissing(id) {
  if (!api || api.getPanel(id) || !isVisible(id)) return;
  const r = registry.get(id);
  if (!r) return;
  if (r.float || r.temp) { addFloating(id); return; }
  addCanvas();
  const anchor = api.getPanel(CANVAS_ID) ? CANVAS_ID : api.panels[0]?.id;
  if (anchor) addDocked(id, r.side || 'right', anchor);
  else api.addPanel(optionsFor(id));
}

function v1ToLayout(v1) {
  const left = (v1?.left?.items || []).map(x => x.id);
  const right = (v1?.right?.items || []).map(x => x.id);
  const floats = (v1?.floats || []).map(x => ({ id: x.id, ...x }));
  const vis = id => isVisible(id) && !registry.get(id)?.temp && registry.has(id);
  addCanvas();
  const addColumn = (ids, side) => {
    let prev = null;
    for (const id of ids) {
      if (!vis(id)) continue;
      // referencePanel — это id панели, а не группа: группа в этом поле
      // трактуется dockview как ошибка и вставляет панель в начало.
      if (!prev) addDocked(id, side, CANVAS_ID);
      else api.addPanel(optionsFor(id, { position: { referencePanel: prev, direction: 'below' } }));
      prev = id;
    }
  };
  addColumn(left, 'left');
  addColumn(right, 'right');
  for (const f of floats) {
    if (!vis(f.id)) continue;
    if (f.w) registry.get(f.id).float = { x: f.x, y: f.y, w: f.w, h: f.h };
    addFloating(f.id);
  }
}

function defaultV1() {
  return {
    left: { w: 560, items: [{ id: 'tree', h: 400 }] },
    right: { w: 340, items: [
      { id: 'info', h: 420 }, { id: 'hist', h: 240 }, { id: 'agent', h: 260 }, { id: 'scripts-fav' },
    ] },
    floats: [{ id: 'scripts' }],
  };
}

function applySizes(v1) {
  requestAnimationFrame(() => {
    if (!api) return;
    const lg = api.getPanel('tree')?.group;
    if (lg && v1?.left?.w) { try { lg.api.setSize({ width: v1.left.w }); } catch (e) {} }
    const rg = api.getPanel('info')?.group || api.getPanel('scripts-fav')?.group;
    if (rg && v1?.right?.w) { try { rg.api.setSize({ width: v1.right.w }); } catch (e) {} }
    // Высоты из v1: сохраняем пропорции, но сжимаем под реальную высоту
    // колонки, оставляя ~100px последней панели. Иначе сумма 420+240+260
    // не влезает и dockview прижимает средние группы к минимуму.
    const colH = canvasGroup()?.api.boundingBox?.height || 0;
    for (const side of ['left', 'right']) {
      const items = (v1?.[side]?.items || []).filter(it => api.getPanel(it.id));
      if (items.length < 2 || !colH) continue;
      const fixed = items.slice(0, -1).filter(it => it.h);
      const total = fixed.reduce((s, it) => s + it.h, 0);
      const scale = Math.min(1, Math.max(0.35, (colH - 100) / total));
      for (const it of fixed) {
        const g = api.getPanel(it.id)?.group;
        if (g) { try { g.api.setSize({ height: Math.round(it.h * scale) }); } catch (e) {} }
      }
    }
    dispatchLayout();
  });
}

function buildInitial() {
  const v2 = loadV2();
  if (v2) {
    try {
      restoring = true;
      hidden.clear();
      for (const id of v2.hidden || []) hidden.add(id);
      collapsedSides = new Map(Object.entries(v2.collapsed || {})
        .filter(([side, d]) => (side === 'left' || side === 'right') && Number.isFinite(d) && d > 0)
        .map(([side, d]) => [side, Math.round(d)]));
      api.fromJSON(v2.dockview, { reuseExistingPanels: false });
      restoring = false;
      addCanvas();
      if (api.getPanel(CANVAS_ID)) {
        const g = api.getPanel(CANVAS_ID).group;
        g.header.hidden = true;
        try { g.locked = true; } catch (e) {}
        g.element.classList.add('bv-canvas-group');
      } else {
        throw new Error('no canvas placeholder');
      }
      for (const id of registry.keys()) addMissing(id);
      for (const side of collapsedSides.keys()) {
        for (const g of sideGroups(side)) g.element.classList.add('bv-side-collapsed');
      }
      dispatchLayout();
      return;
    } catch (e) {
      restoring = false;
      console.warn('[panels] v2 layout rejected, falling back', e);
      try { api.clear(); } catch (e2) {}
      hidden.clear();
      collapsedSides.clear();
    }
  }

  const v1 = readJson(LS_V1) || defaultV1();
  hidden.clear();
  collapsedSides.clear();
  for (const id of v1.hidden || []) hidden.add(id);
  v1ToLayout(v1);
  for (const id of registry.keys()) addMissing(id);
  applySizes(v1);
  dispatchLayout();
}

function init() {
  if (initialized || !container) return;
  initialized = true;
  updateBounds();
  api = createDockview(container, {
    className: 'bv-dockview',
    createComponent: ({ name, id }) => contentRenderer(name, id),
    createTabComponent: ({ name, id }) => (name === 'bv-tab' ? tabRenderer(id) : undefined),
    createWatermarkComponent: () => ({ element: document.createElement('div'), init() {} }),
    noPanelsOverlay: 'watermark',
    floatingGroupBounds: 'boundedWithinViewport',
    disableFloatingGroups: false,
    closeEmptyGroups: true,
    dndStrategy: 'pointer',
    singleTabMode: 'fullwidth',
    disableTabsOverflowList: false,
  });
  api.onDidLayoutChange(() => { if (!restoring) save(); });
  api.onDidRemovePanel(panel => {
    if (restoring || panel.id === CANVAS_ID) return;
    // Закрытие вкладки самой dockview (контекстное меню/крестик) — это скрытие.
    if (registry.has(panel.id) && isVisible(panel.id) && !api.getPanel(panel.id)) {
      hidden.add(panel.id);
      hiddenRecords.set(panel.id, { state: panel.toJSON(), groupId: panel.group.id });
      save();
    }
  });
  buildInitial();
  window.addEventListener('resize', () => { updateBounds(); dispatchLayout(); });
  window.addEventListener('bv-layout', () => { updateBounds(); });
  window.addEventListener('beforeunload', () => {
    if (!api) return;
    try {
      localStorage.setItem(LS_V2, JSON.stringify({ version: 2, rev: 2, dockview: api.toJSON(), hidden: [...hidden], collapsed: Object.fromEntries(collapsedSides) }));
    } catch (e) {}
  });
}

export function mountPanels(list) {
  if (api) return;
  makeContainer();
  for (const p of list) {
    registry.set(p.id, {
      el: p.el,
      title: p.title,
      icon: p.icon || panelIconName(p.id),
      float: p.float || null,
      temp: !!p.temp,
      side: p.side || (p.id === 'tree' ? 'left' : 'right'),
    });
  }
  // Микрозадача: main.js успевает добавить «Скрипты» и «Быстрый запуск»,
  // поэтому fromJSON(v2) видит все панели, а не создаёт пустые оболочки.
  queueMicrotask(init);
}

export function addPanel(id, title, el, side = 'right', { temp = false, float = false } = {}) {
  if (registry.has(id)) return;
  registry.set(id, {
    el,
    title,
    icon: panelIconName(id),
    float: float === true ? {} : (float || null),
    temp: !!temp,
    side,
  });
  if (temp) tempHidden.add(id);
  if (!initialized) return;
  if (isVisible(id)) addMissing(id);
  dispatchLayout();
}

export function removePanel(id) {
  const p = api?.getPanel(id);
  if (p) { restoring = true; try { api.removePanel(p); } finally { restoring = false; } }
  const r = registry.get(id);
  if (r?.el?.parentNode) r.el.remove();
  registry.delete(id);
  hidden.delete(id);
  tempHidden.delete(id);
  hiddenRecords.delete(id);
  save();
  dispatchLayout();
}

function rememberAndRemove(id, batch = false) {
  const p = api?.getPanel(id);
  if (!p) return;
  // Снимок всей раскладки нужен только для пакетного временного скрытия
  // (2D-режим). Обычное скрытие одной панели не должно откатывать чужие
  // перестановки при её возврате — для него есть hiddenRecords.
  if (batch && !preHideLayout) preHideLayout = api.toJSON();
  hiddenRecords.set(id, {
    state: p.toJSON(),
    groupId: p.group.id,
    floating: p.group.api.location.type === 'floating',
    box: p.group.api.boundingBox,
  });
  restoring = true;
  try { api.removePanel(p); } finally { restoring = false; }
}

function hasVisibleTemp() {
  for (const id of registry.keys()) {
    if (registry.get(id).temp && isVisible(id) && api?.getPanel(id)) return true;
  }
  return false;
}

function restorePreHide() {
  if (!preHideLayout || !api) return false;
  if (hidden.size || hasVisibleTemp()) return false;
  try {
    restoring = true;
    // fromJSON поверх непустой раскладки склеивает группы в плоский ряд —
    // очищаем canvas-остаток и восстанавливаем снимок с нуля.
    try { api.clear(); } catch (e) {}
    api.fromJSON(preHideLayout, { reuseExistingPanels: false });
    restoring = false;
    const c = api.getPanel(CANVAS_ID)?.group;
    if (c) { c.header.hidden = true; c.element.classList.add('bv-canvas-group'); }
    preHideLayout = null;
    hiddenRecords.clear();
    dispatchLayout();
    return true;
  } catch (e) {
    restoring = false;
    console.warn('[panels] restore layout failed', e);
    return false;
  }
}

function normalizeColumnWidths() {
  requestAnimationFrame(() => {
    if (!api) return;
    const lg = api.getPanel('tree')?.group;
    if (lg) { try { lg.api.setSize({ width: 560 }); } catch (e) {} }
    const rg = api.getPanel('info')?.group || api.getPanel('scripts-fav')?.group;
    if (rg) { try { rg.api.setSize({ width: 340 }); } catch (e) {} }
  });
}

function addFromRecord(id) {
  const rec = hiddenRecords.get(id);
  const r = registry.get(id);
  if (rec?.groupId && api.getGroup(rec.groupId)) {
    const g = api.getGroup(rec.groupId);
    const st = rec.state || {};
    api.addPanel({
      id,
      component: st.contentComponent || 'bv-panel',
      tabComponent: st.tabComponent || 'bv-tab',
      title: st.title || r?.title || id,
      params: st.params,
      position: { referenceGroup: g, direction: 'within' },
    });
    hiddenRecords.delete(id);
    return true;
  }
  if (rec?.floating && rec.box) {
    api.addPanel(optionsFor(id, {
      floating: { x: rec.box.left, y: rec.box.top, width: rec.box.width, height: rec.box.height },
    }));
    hiddenRecords.delete(id);
    return true;
  }
  addMissing(id);
  hiddenRecords.delete(id);
  return !!api.getPanel(id);
}

export function setPanelTempVisible(id, vis) {
  if (vis) {
    tempHidden.delete(id);
    if (api && !api.getPanel(id) && isVisible(id)) {
      // Показ 2D-панели не должен «возвращать» скрытые 3D-панели.
      const restored = registry.get(id)?.temp ? false : restorePreHide();
      if (!restored) { addMissing(id); if (!registry.get(id)?.temp) normalizeColumnWidths(); }
    }
  } else {
    tempHidden.add(id);
    rememberAndRemove(id, !registry.get(id)?.temp);
  }
  save();
  dispatchLayout();
}

export function setPanelVisible(id, vis) {
  const r = registry.get(id);
  if (!r) return;
  if (r.temp) { setPanelTempVisible(id, vis); return; }
  if (vis) {
    hidden.delete(id);
    if (api && !api.getPanel(id)) {
      if (!restorePreHide()) { addFromRecord(id); normalizeColumnWidths(); }
    }
  } else {
    hidden.add(id);
    rememberAndRemove(id, false);
  }
  save();
  dispatchLayout();
}

export function resetLayout() {
  try { localStorage.removeItem(LS_V2); localStorage.removeItem(LS_V1); } catch (e) {}
  hidden.clear();
  tempHidden.clear();
  hiddenRecords.clear();
  collapsedSides.clear();
  preHideLayout = null;
  // Панели 2D — временные: сброс 3D-раскладки не должен вываливать их все.
  for (const [id, r] of registry) if (r.temp) tempHidden.add(id);
  if (api) {
    restoring = true;
    try { api.clear(); } catch (e) {}
    restoring = false;
  }
  const v1 = defaultV1();
  v1ToLayout(v1);
  for (const id of registry.keys()) addMissing(id);
  applySizes(v1);
  save();
  dispatchLayout();
  try { document.dispatchEvent(new Event('bv-layout-reset')); } catch (e) {}
}
