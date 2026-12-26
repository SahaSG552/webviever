import { icon, panelIconName } from './ui/design/icons.js';

// panels.js — общий контракт стыкуемых панелей для главного окна и 2D-редактора.
// У каждого scope (main/sketch) свой реестр видимых панелей и своя раскладка:
// вход в 2D не должен neither показывать панели 3D, nor затирать их состояние.
const LS = 'bv.layout.v1';
const SKETCH_LS = 'bv.layout.sketch.v1';
const MAIN = 'main';
const SKETCH = 'sketch';
const TOP = 8; // высота верхней панели
const MIN_COL_W = 200;
const MIN_CANVAS = 380;
const MIN_FREE = 120;

const registry = new Map(); // id -> {el, wrap, title, scope}
const floatDefs = new Map(); // `${scope}:${id}` -> default float definition
const pending = { [MAIN]: new Map(), [SKETCH]: new Map() };
const tempHidden = { [MAIN]: new Set(), [SKETCH]: new Set() };
const loadedLayouts = { [MAIN]: false, [SKETCH]: false };
let activeScope = MAIN;
let dockL = null, dockR = null;
let layouts = { [MAIN]: null, [SKETCH]: null };
let migrated = false;

function storageGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* приватный режим */ }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch (e) { /* приватный режим */ }
}
function layoutKey(scope) { return scope === SKETCH ? SKETCH_LS : LS; }
function loadLayout(scope) {
  try {
    const s = JSON.parse(storageGet(layoutKey(scope)));
    if (s && s.left && s.right) return s;
  } catch (e) { /* повреждённая раскладка — начинаем заново */ }
  return null;
}
function blankLayout() {
  return {
    left: { w: 300, items: [] },
    right: { w: 360, items: [] },
    floats: [], hidden: []
  };
}
function normalizeLayout(st) {
  if (!st) return st;
  st.left = st.left || { w: 300, items: [] };
  st.right = st.right || { w: 360, items: [] };
  st.left.items = Array.isArray(st.left.items) ? st.left.items : [];
  st.right.items = Array.isArray(st.right.items) ? st.right.items : [];
  st.floats = Array.isArray(st.floats) ? st.floats : [];
  st.hidden = Array.isArray(st.hidden) ? st.hidden : [];
  return st;
}
function stateFor(scope = activeScope) {
  if (!layouts[scope]) layouts[scope] = blankLayout();
  return normalizeLayout(layouts[scope]);
}
function save(scope = activeScope) {
  loadedLayouts[scope] = true;
  storageSet(layoutKey(scope), JSON.stringify(stateFor(scope)));
}
function hasPanelLayout(scope = activeScope) {
  return loadedLayouts[scope] || !!storageGet(layoutKey(scope));
}
function scopeOf(id) {
  const r = registry.get(id);
  if (r) return r.scope;
  // Старые id 2D-панелей были sk-*; сохраняем совместимость с внешними вызовами.
  return String(id).startsWith('sk-') ? SKETCH : MAIN;
}
function floatKey(scope, id) { return scope + ':' + id; }

/** Переключить активный набор панелей. Вызывается при входе/выходе из 2D. */
export function setPanelScope(scope) {
  activeScope = scope === SKETCH ? SKETCH : MAIN;
  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.panelScope = activeScope;
  }
  render();
}
export function getPanelScope() { return activeScope; }

// Старая версия хранила sk-* записи в bv.layout.v1. Переносим их в отдельную
// раскладку один раз, не теряя позицию и видимость пользовательских панелей.
function migrateLegacyLayouts() {
  if (migrated) return;
  migrated = true;
  const main = layouts[MAIN];
  if (!main) return;
  normalizeLayout(main);
  const sketch = stateFor(SKETCH);
  const isSketch = id => String(id).startsWith('sk-');
  let moved = false;
  for (const side of ['left', 'right']) {
    const keep = [];
    for (const item of main[side].items) {
      if (isSketch(item.id)) {
        if (!sketch[side].items.some(x => x.id === item.id)) sketch[side].items.push(item);
        moved = true;
      } else keep.push(item);
    }
    main[side].items = keep;
  }
  const floats = [];
  for (const item of main.floats) {
    if (isSketch(item.id)) {
      if (!sketch.floats.some(x => x.id === item.id)) sketch.floats.push(item);
      moved = true;
    } else floats.push(item);
  }
  main.floats = floats;
  const sketchHidden = new Set(sketch.hidden);
  for (const id of main.hidden) {
    if (isSketch(id)) { sketchHidden.add(id); moved = true; }
  }
  main.hidden = main.hidden.filter(id => !isSketch(id));
  sketch.hidden = [...sketchHidden];
  if (moved) { save(MAIN); save(SKETCH); }
}

// Инициализация читается до первого render/addPanel.
layouts = { [MAIN]: loadLayout(MAIN), [SKETCH]: loadLayout(SKETCH) };
loadedLayouts[MAIN] = !!layouts[MAIN];
loadedLayouts[SKETCH] = !!layouts[SKETCH];
migrateLegacyLayouts();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Реальные видимые отступы хрома — по геометрии полос тулбаров. */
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

/** Ширина занятых панелями полос слева/справа — для куба видов/navstack. */
export function panelInsets() {
  const l = document.getElementById('dockL');
  const r = document.getElementById('dockR');
  const hasL = !!l && l.querySelectorAll('.panel').length > 0;
  const hasR = !!r && r.querySelectorAll('.panel').length > 0;
  return { left: hasL ? l.offsetWidth : 0, right: hasR ? r.offsetWidth : 0 };
}

const layoutCbs = new Set();
export function onLayout(cb) { layoutCbs.add(cb); return () => layoutCbs.delete(cb); }

/** Меню панелей не смешивает наборы главного окна и 2D-редактора. */
export function panelMenuEntries(scope = activeScope) {
  return [...registry.entries()]
    .filter(([, r]) => r.scope === scope)
    .map(([id, r]) => ({ id, title: r.title || id }));
}

export function isPanelVisible(id) {
  const scope = scopeOf(id);
  if (tempHidden[scope].has(id)) return false;
  const st = layouts[scope];
  return !(st && (st.hidden || []).includes(id));
}

/** Временное скрытие только для совместимости старых вызовов; не сохраняется. */
export function setPanelTempVisible(id, vis) {
  const scope = scopeOf(id);
  if (vis) tempHidden[scope].delete(id);
  else tempHidden[scope].add(id);
  render();
}

/** Пользовательская видимость сохраняется в раскладке своего scope. */
export function setPanelVisible(id, vis) {
  const scope = scopeOf(id);
  const st = stateFor(scope);
  tempHidden[scope].delete(id);
  st.hidden = st.hidden || [];
  if (vis) st.hidden = st.hidden.filter(x => x !== id);
  else if (!st.hidden.includes(id)) st.hidden.push(id);
  save(scope);
  render();
}

function addCloseBtn(head, id) {
  const b = document.createElement('button');
  b.className = 'pclose';
  b.type = 'button';
  b.title = 'Скрыть панель';
  b.innerHTML = icon('close', { size: 12 });
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => { e.stopPropagation(); setPanelVisible(id, false); });
  head.appendChild(b);
}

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

function sanitize(scope = activeScope) {
  const state = stateFor(scope);
  const W = innerWidth, H = innerHeight;
  state.left = state.left || { w: MIN_COL_W, items: [] };
  state.right = state.right || { w: MIN_COL_W, items: [] };
  state.floats = state.floats || [];
  state.hidden = state.hidden || [];
  const maxL = Math.max(MIN_COL_W, W - MIN_CANVAS - (state.right.w || 0));
  const maxR = Math.max(MIN_COL_W, W - MIN_CANVAS - (state.left.w || 0));
  state.left.w = clamp(Math.round(state.left.w) || MIN_COL_W, MIN_COL_W, maxL);
  state.right.w = clamp(Math.round(state.right.w) || MIN_COL_W, MIN_COL_W, maxR);
  for (const side of ['left', 'right']) {
    for (const it of state[side].items || []) it.h = clamp(it.h || 300, 60, Math.max(60, H - 100));
  }
  const minY = Math.max(0, chromeInsets().top);
  for (const f of state.floats) {
    f.w = clamp(Math.round(f.w) || 320, MIN_COL_W, Math.max(MIN_COL_W, W - MIN_FREE));
    f.h = clamp(Math.round(f.h) || 300, 80, Math.max(80, H - MIN_FREE));
    f.x = clamp(Math.round(f.x) || 0, 0, Math.max(0, W - 200));
    f.y = clamp(Math.round(f.y) || 0, minY, Math.max(minY, H - 60));
  }
}

function defaultFloatPos(w, h, scope = activeScope) {
  const ins = chromeInsets();
  const st = stateFor(scope);
  const colL = (st.left && st.left.w) || 0;
  const colR = (st.right && st.right.w) || 0;
  const x0 = ins.left + colL + 12;
  const freeW = Math.max(w, innerWidth - ins.left - colR - x0 - 12);
  return {
    x: clamp(Math.round(x0 + (freeW - w) / 2), 0, Math.max(0, innerWidth - 200)),
    y: clamp(Math.round(ins.top + 8), 0, Math.max(0, innerHeight - 60)),
    w,
    h: Math.min(h, Math.max(80, innerHeight - ins.top - 40)),
  };
}

function placeNew(id, list, scope) {
  const state = stateFor(scope);
  const p = (list || []).find(x => x.id === id);
  if (p && p.float) {
    const fd = p.float === true ? {} : p.float;
    const d = defaultFloatPos(fd.w || 460, fd.h || 620, scope);
    state.floats.push({ id, x: fd.x != null ? fd.x : d.x, y: fd.y != null ? fd.y : d.y,
      w: fd.w || d.w, h: fd.h || d.h, col: false });
  } else {
    state.left.items.push({ id, h: 300, col: false });
  }
}

function buildWrap(id, title, scope) {
  const wrap = document.createElement('div');
  wrap.className = 'panel';
  wrap.dataset.pid = id;
  wrap.dataset.scope = scope;
  const head = document.createElement('div');
  head.className = 'phead';
  const ic = document.createElement('span');
  ic.className = 'picon';
  ic.innerHTML = icon(panelIconName(id));
  const t = document.createElement('span');
  t.className = 'ptitle';
  t.textContent = title;
  const chev = document.createElement('span');
  chev.className = 'pchev';
  chev.innerHTML = icon('chevronDown', { size: 10 });
  const badge = document.createElement('span');
  badge.className = 'pbadge';
  badge.id = 'badge-' + id;
  head.append(ic, t, chev, badge);
  addCloseBtn(head, id);
  const body = document.createElement('div');
  body.className = 'pbody';
  wrap.append(head, body);
  registry.set(id, { el: null, wrap, title, scope });
  initDrag(id, head, wrap);
  return { wrap, head, body };
}

function ensureDockElements() {
  if (!dockL) dockL = document.getElementById('dockL');
  if (!dockR) dockR = document.getElementById('dockR');
  if (!dockL) {
    dockL = document.createElement('div'); dockL.id = 'dockL'; dockL.className = 'dockcol';
    document.body.appendChild(dockL);
  }
  if (!dockR) {
    dockR = document.createElement('div'); dockR.id = 'dockR'; dockR.className = 'dockcol';
    document.body.appendChild(dockR);
  }
  if (!document.getElementById('dropL')) {
    const dl = document.createElement('div'); dl.id = 'dropL'; dl.className = 'drop-edge';
    document.body.appendChild(dl);
  }
  if (!document.getElementById('dropR')) {
    const dr = document.createElement('div'); dr.id = 'dropR'; dr.className = 'drop-edge';
    document.body.appendChild(dr);
  }
}

export function mountPanels(list, { scope = MAIN } = {}) {
  migrateLegacyLayouts();
  ensureDockElements();
  const firstMain = scope === MAIN && !loadedLayouts[MAIN];
  const state = stateFor(scope);
  if (firstMain) {
    state.left = { w: 560, items: [{ id: 'tree', h: 400, col: false }] };
    state.right = { w: 340, items: [
      { id: 'info', h: 420, col: false }, { id: 'hist', h: 240, col: false }, { id: 'agent', h: 260, col: false }
    ] };
    state.floats = [];
    state.hidden = [];
    loadedLayouts[MAIN] = true;
  }
  const known = new Set(list.map(p => p.id));
  for (const id of layoutIds(scope)) if (!known.has(id)) stash(id, scope);
  for (const p of list) {
    const { wrap, body } = buildWrap(p.id, p.title, scope);
    const el = p.el;
    registry.get(p.id).el = el;
    if (el.parentNode) el.parentNode.insertBefore(wrap, el);
    else document.body.appendChild(wrap);
    body.appendChild(el);
    if (p.float) floatDefs.set(floatKey(scope, p.id), p.float === true ? {} : p.float);
  }
  for (const p of list) if (!locate(p.id, scope)) placeNew(p.id, list, scope);
  save(scope);
  render();
}

/**
 * Добавить панель в свой scope. `temp: true` оставлен только для старых
 * вызовов и означает sketch-scope; видимость больше не является сеансной.
 */
export function addPanel(id, title, el, side = 'right', {
  temp = false, float = false, defaultHidden = false, dockRight = false, scope: requestedScope
} = {}) {
  migrateLegacyLayouts();
  const scope = requestedScope || (temp ? SKETCH : MAIN);
  if (registry.has(id)) return;
  ensureDockElements();
  const state = stateFor(scope);
  const { wrap, body } = buildWrap(id, title, scope);
  registry.get(id).el = el;
  body.appendChild(el);
  document.body.appendChild(wrap);
  if (float) floatDefs.set(floatKey(scope, id), float === true ? {} : float);
  const p = pending[scope].get(id) || null;
  pending[scope].delete(id);
  const rec = p ? p.rec : takeRecord(id, scope);
  const wasHidden = p ? p.hidden : (state.hidden || []).includes(id);
  state.hidden = state.hidden.filter(x => x !== id);
  if (rec) {
    restoreRecord(rec, scope);
  } else if (float) {
    const fd = float === true ? {} : float;
    const d = defaultFloatPos(fd.w || 460, fd.h || 620, scope);
    state.floats.push({ id, x: fd.x != null ? fd.x : d.x, y: fd.y != null ? fd.y : d.y,
      w: fd.w || d.w, h: fd.h || d.h, col: false });
    if (defaultHidden && !state.hidden.includes(id)) state.hidden.push(id);
  } else {
    const targetSide = dockRight ? 'right' : side;
    state[targetSide].items.push({ id, h: 300, col: false });
    if (defaultHidden && !state.hidden.includes(id)) state.hidden.push(id);
  }
  if (wasHidden && !state.hidden.includes(id)) state.hidden.push(id);
  save(scope);
  render();
}

/**
 * Снять DOM-обёртку, но не удалять запись раскладки: при следующем входе в 2D
 * панель вернётся с сохранёнными положением, размером и видимостью.
 */
export function removePanel(id) {
  const scope = scopeOf(id);
  const r = registry.get(id);
  if (r) { r.wrap.remove(); registry.delete(id); }
  tempHidden[scope].delete(id);
  render();
}

function locate(id, scope = scopeOf(id)) {
  const state = stateFor(scope);
  let i = state.left.items.findIndex(x => x.id === id); if (i >= 0) return { side: 'left', i };
  i = state.right.items.findIndex(x => x.id === id); if (i >= 0) return { side: 'right', i };
  i = state.floats.findIndex(x => x.id === id); if (i >= 0) return { side: 'float', i };
  return null;
}
function removeAt(loc, scope) {
  const state = stateFor(scope);
  if (loc.side === 'float') state.floats.splice(loc.i, 1);
  else state[loc.side].items.splice(loc.i, 1);
}
function layoutIds(scope) {
  const state = stateFor(scope);
  const out = new Set();
  for (const it of state.left.items || []) out.add(it.id);
  for (const it of state.right.items || []) out.add(it.id);
  for (const f of state.floats || []) out.add(f.id);
  for (const id of state.hidden || []) out.add(id);
  return out;
}
function takeRecord(id, scope) {
  const state = stateFor(scope);
  const lists = [['left', state.left.items], ['right', state.right.items], ['float', state.floats]];
  for (const [side, list] of lists) {
    if (!Array.isArray(list)) continue;
    const i = list.findIndex(x => x.id === id);
    if (i < 0) continue;
    const [item] = list.splice(i, 1);
    return { side, i, item };
  }
  return null;
}
function restoreRecord(rec, scope) {
  const state = stateFor(scope);
  if (rec.side === 'float') { state.floats.push(rec.item); return; }
  const list = state[rec.side].items;
  list.splice(Math.max(0, Math.min(rec.i, list.length)), 0, rec.item);
}
function stash(id, scope) {
  const state = stateFor(scope);
  const rec = takeRecord(id, scope);
  const hidden = (state.hidden || []).includes(id);
  state.hidden = (state.hidden || []).filter(x => x !== id);
  pending[scope].set(id, { rec, hidden });
}
function itemOf(id, scope = scopeOf(id)) {
  const loc = locate(id, scope);
  if (!loc) return null;
  const state = stateFor(scope);
  return loc.side === 'float' ? state.floats[loc.i] : state[loc.side].items[loc.i];
}

function render() {
  if (typeof document === 'undefined' || !document.body) return;
  migrateLegacyLayouts();
  ensureDockElements();
  const scope = activeScope;
  const state = stateFor(scope);
  sanitize(scope);
  if (document.body) document.body.dataset.panelScope = scope;
  const shown = new Set();
  for (const side of ['left', 'right']) {
    const col = side === 'left' ? dockL : dockR;
    const st = state[side];
    col.style.width = st.w + 'px';
    col.innerHTML = '';
    const vis = st.items.filter(it => scopeOf(it.id) === scope && isPanelVisible(it.id) && registry.get(it.id));
    const edge = document.createElement('div');
    edge.className = 'dedge';
    edge.tabIndex = 0;
    edge.setAttribute('role', 'separator');
    edge.setAttribute('aria-orientation', 'vertical');
    edge.setAttribute('aria-label', side === 'left' ? 'Ширина левой колонки' : 'Ширина правой колонки');
    edge.setAttribute('aria-valuenow', String(st.w));
    edge.title = 'Потяните или используйте ←/→ (Shift — крупнее)';
    edge.addEventListener('pointerdown', e => startEdge(e, side, scope));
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
      save(scope);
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
      if (it.col) s.flex = '0 0 auto';
      else if (idx === vis.length - 1) { s.flex = '1 1 auto'; s.minHeight = '60px'; }
      else {
        // Preferenced height сохраняется в it.h, но flex-shrink не даёт
        // нижним панелям уехать за окно при большом числе открытых панелей.
        s.flex = '0 1 auto'; s.height = (it.h || 300) + 'px'; s.minHeight = '60px';
      }
      if (idx < vis.length - 1) {
        const vs = document.createElement('div');
        vs.className = 'vsplit';
        vs.tabIndex = 0;
        vs.setAttribute('role', 'separator');
        vs.setAttribute('aria-orientation', 'horizontal');
        vs.setAttribute('aria-label', 'Высота панели');
        vs.setAttribute('aria-valuenow', String(it.h || 300));
        vs.title = 'Потяните или используйте ↑/↓ (Shift — крупнее)';
        vs.addEventListener('pointerdown', e => startVSplit(e, side, st.items.indexOf(it), scope));
        vs.addEventListener('keydown', e => {
          const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
          if (!dir) return;
          e.preventDefault();
          const step = e.shiftKey ? 32 : 8;
          it.h = Math.max(60, (it.h || 300) + dir * step);
          const w = registry.get(it.id).wrap;
          w.style.height = it.h + 'px';
          vs.setAttribute('aria-valuenow', String(it.h));
          save(scope);
        });
        col.appendChild(vs);
      }
    });
  }
  for (const f of state.floats) {
    const r = registry.get(f.id);
    if (!r || r.scope !== scope) continue;
    if (!isPanelVisible(f.id)) continue;
    shown.add(f.id);
    document.body.appendChild(r.wrap);
    r.wrap.classList.toggle('collapsed', !!f.col);
    r.wrap.classList.add('is-float');
    const s = r.wrap.style;
    s.position = 'fixed'; s.left = f.x + 'px'; s.top = f.y + 'px';
    s.width = f.w + 'px'; s.flex = s.minHeight = '';
    s.height = f.col ? 'auto' : f.h + 'px';
    ensureFloatResize(r.wrap, f, scope);
  }
  // Скрытые и неактивные панели остаются в DOM только с display:none:
  // они не занимают место и не перехватывают указатель.
  for (const [id, r] of registry) {
    const visible = shown.has(id) && r.scope === scope;
    if (!visible && !r.wrap.parentNode) document.body.appendChild(r.wrap);
    r.wrap.style.display = visible ? '' : 'none';
  }
  save(scope);
  for (const cb of layoutCbs) cb();
}

function ensureFloatResize(wrap, f, scope) {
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
      const maxW = Math.max(MIN_COL_W, innerWidth - MIN_FREE);
      const maxH = Math.max(80, innerHeight - 40);
      if (mode.includes('e')) f.w = clamp(w0 + dx, MIN_COL_W, maxW);
      if (mode.includes('s')) f.h = clamp(h0 + dy, 80, maxH);
      if (mode.includes('w')) {
        const right = x00 + w0;
        f.x = Math.max(0, right - clamp(w0 - dx, MIN_COL_W, maxW));
        f.w = Math.max(MIN_COL_W, right - f.x);
      }
      if (mode.includes('n')) {
        const bottom = y00 + h0;
        f.y = Math.max(0, bottom - clamp(h0 - dy, 80, maxH));
        f.h = Math.max(80, bottom - f.y);
        if (f.col) f.col = false;
      }
      render();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(scope); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  for (const [mode, el] of Object.entries(handles)) {
    el.addEventListener('pointerdown', ev => start(ev, mode));
  }
}

function startEdge(e, side, scope) {
  e.preventDefault();
  const state = stateFor(scope);
  const st = state[side];
  const x0 = e.clientX, w0 = st.w;
  const col = side === 'left' ? dockL : dockR;
  const mv = ev => {
    const other = side === 'left' ? state.right.w : state.left.w;
    const maxW = Math.max(MIN_COL_W, innerWidth - MIN_CANVAS - other);
    st.w = Math.round(clamp(w0 + (side === 'left' ? ev.clientX - x0 : x0 - ev.clientX), MIN_COL_W, maxW));
    col.style.width = st.w + 'px';
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(scope); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

function startVSplit(e, side, idx, scope) {
  e.preventDefault();
  const state = stateFor(scope);
  const it = state[side].items[idx];
  if (!it) return;
  const y0 = e.clientY, h0 = it.h || 300;
  const wrap = registry.get(it.id).wrap;
  const mv = ev => { it.h = Math.max(60, h0 + ev.clientY - y0); wrap.style.height = it.h + 'px'; };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(scope); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

function dropTarget(ev, self, scope) {
  const state = stateFor(scope);
  if (ev.clientX < 56) return { type: 'col', side: 'left', idx: state.left.items.length };
  if (ev.clientX > innerWidth - 56) return { type: 'col', side: 'right', idx: state.right.items.length };
  const el = document.elementFromPoint(ev.clientX, ev.clientY);
  const pw = el && el.closest('.panel');
  if (pw && pw !== self && pw.dataset.pid && scopeOf(pw.dataset.pid) === scope) {
    const loc = locate(pw.dataset.pid, scope);
    if (loc && loc.side !== 'float') {
      const rc = pw.getBoundingClientRect();
      return { type: 'col', side: loc.side, idx: loc.i + (ev.clientY < rc.top + rc.height / 2 ? 0 : 1) };
    }
  }
  return null;
}

function initDrag(id, head, wrap) {
  const scope = scopeOf(id);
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
        const ph = document.createElement('div');
        ph.className = 'panel-ghost';
        ph.style.height = rect.height + 'px';
        wrap.parentNode.insertBefore(ph, wrap);
        wrap._ghost = ph;
        wrap.classList.add('dragging');
        wrap.style.width = Math.max(240, Math.min(rect.width, 480)) + 'px';
        wrap.style.height = 'auto';
        document.body.appendChild(wrap);
      }
      wrap.style.left = Math.max(0, ev.clientX - dx) + 'px';
      wrap.style.top = Math.max(TOP, ev.clientY - dy) + 'px';
      const t = dropTarget(ev, wrap, scope);
      const state = stateFor(scope);
      const items = t ? state[t.side].items : null;
      if (!t) setHint(null);
      else if (t.idx >= items.length) setHint({ side: t.side, pw: null, before: false });
      else {
        const target = registry.get(items[t.idx].id);
        const pw = target ? target.wrap : null;
        const rc = pw.getBoundingClientRect();
        setHint({ side: t.side, pw, before: ev.clientY < rc.top + rc.height / 2 });
      }
    };
    const up = ev => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      setHint(null);
      wrap.classList.remove('dragging');
      if (wrap._ghost) { wrap._ghost.remove(); delete wrap._ghost; }
      const state = stateFor(scope);
      if (!moved) {
        const it = itemOf(id, scope);
        if (it) it.col = !it.col;
        render();
        return;
      }
      const t = dropTarget(ev, wrap, scope);
      const loc = locate(id, scope);
      const it = loc ? (loc.side === 'float' ? state.floats[loc.i] : state[loc.side].items[loc.i]) : null;
      const curH = Math.round(rect.height);
      if (loc) removeAt(loc, scope);
      if (!t) {
        const w = clamp(Math.max(240, Math.min(rect.width, 480)), MIN_COL_W, Math.max(MIN_COL_W, innerWidth - MIN_FREE));
        const minY = Math.max(0, chromeInsets().top);
        state.floats.push({
          id, x: clamp(ev.clientX - dx, 0, Math.max(0, innerWidth - 200)),
          y: clamp(ev.clientY - dy, minY, Math.max(minY, innerHeight - 60)),
          w, h: clamp(curH, 80, Math.max(80, innerHeight - MIN_FREE)), col: false
        });
      } else {
        const item = { id, h: Math.max(120, curH), col: false };
        state[t.side].items.splice(Math.min(t.idx, state[t.side].items.length), 0, item);
      }
      save(scope);
      render();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}

function defaultLayout(scope) {
  const state = blankLayout();
  if (scope === MAIN) {
    state.left = { w: 560, items: [] };
    state.right = { w: 340, items: [] };
  }
  for (const [id, r] of registry) {
    if (r.scope !== scope) continue;
    const fd = floatDefs.get(floatKey(scope, id));
    if (fd) {
      const d = defaultFloatPos(fd.w || 460, fd.h || 620, scope);
      state.floats.push({ id, x: fd.x != null ? fd.x : d.x, y: fd.y != null ? fd.y : d.y,
        w: fd.w || d.w, h: fd.h || d.h, col: false });
      continue;
    }
    const side = scope === MAIN && id === 'tree' ? 'left' : 'right';
    state[side].items.push({ id, h: id === 'tree' ? 400 : id === 'info' ? 420 : id === 'hist' ? 240 : id === 'agent' ? 260 : 300, col: false });
    if (scope === SKETCH && id !== 'options' && id !== 'edit') state.hidden.push(id);
  }
  return state;
}

/** Снимок раскладки scope (колонки, плавающие панели, скрытые) — для пресетов. */
export function captureLayout(scope = activeScope) {
  const st = stateFor(scope);
  return JSON.parse(JSON.stringify({ left: st.left, right: st.right, floats: st.floats, hidden: st.hidden }));
}

/** Применить снимок раскладки (из пресета) с сохранением в LS. */
export function applyLayout(snapshot, scope = activeScope) {
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.left || !snapshot.right) return false;
  layouts[scope] = normalizeLayout(JSON.parse(JSON.stringify(snapshot)));
  loadedLayouts[scope] = true;
  pending[scope].clear();
  tempHidden[scope].clear();
  save(scope);
  render();
  return true;
}

/** Сброс только активного scope; другой набор панелей не затрагивается. */
export function resetLayout(scope = activeScope) {
  migrateLegacyLayouts();
  layouts[scope] = defaultLayout(scope);
  loadedLayouts[scope] = true;
  pending[scope].clear();
  tempHidden[scope].clear();
  storageRemove(layoutKey(scope));
  save(scope);
  render();
  try {
    const ev = new Event('bv-layout-reset');
    ev.detail = { scope };
    document.dispatchEvent(ev);
  } catch (e) { /* нет Event в mini-DOM */ }
}
