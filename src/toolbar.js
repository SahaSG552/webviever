// toolbar.js — панели инструментов «Виды» и «Файл»:
// докинг к 4 сторонам (ориентация по стороне), сворот, скрытый скролл с индикатором,
// dropdown-кнопки (режимы рендера, экспорт), ПКМ по хедеру — чеклист панелей.
// Файл: создать/открыть/сохранить/импорт(плейсхолдер)/экспорт/недавние/закрыть.
import { setPanelVisible, isPanelVisible, resetLayout } from './panels.js';

const SW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
const ICONS = {
  front: SW + '<rect x="6" y="6" width="12" height="12" rx="1"/></svg>',
  back: SW + '<rect x="6" y="6" width="12" height="12" rx="1" stroke-dasharray="3.5 2.5"/></svg>',
  left: SW + '<rect x="6" y="6" width="12" height="12" rx="1"/><line x1="6" y1="5" x2="6" y2="19" stroke-width="3.5"/></svg>',
  right: SW + '<rect x="6" y="6" width="12" height="12" rx="1"/><line x1="18" y1="5" x2="18" y2="19" stroke-width="3.5"/></svg>',
  top: SW + '<rect x="6" y="6" width="12" height="12" rx="1"/><line x1="5" y1="6" x2="19" y2="6" stroke-width="3.5"/></svg>',
  bottom: SW + '<rect x="6" y="6" width="12" height="12" rx="1"/><line x1="5" y1="18" x2="19" y2="18" stroke-width="3.5"/></svg>',
  iso: SW + '<path d="M12 3.5 20 8v8l-8 4.5-8-4.5V8z"/><path d="M4 8l8 4 8-4M12 12v8.5"/></svg>',
  persp: SW + '<path d="M7 4h10l4 16H3z"/><path d="M12 4v16"/></svg>',
  shade: SW + '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/></svg>',
  edges: SW + '<rect x="4" y="4" width="16" height="16" rx="1"/><rect x="9" y="9" width="6" height="6"/></svg>',
  wire: SW + '<rect x="5" y="5" width="14" height="14" rx="1"/><path d="M5 5l14 14M19 5L5 19"/></svg>',
  xray: SW + '<rect x="3" y="7" width="12" height="12" rx="1"/><rect x="9" y="5" width="12" height="12" rx="1" stroke-dasharray="3 2.5"/></svg>',
  section: SW + '<rect x="5" y="4" width="14" height="16" rx="1"/><path d="M12 4v16"/><rect x="5" y="4" width="7" height="16" fill="currentColor" fill-opacity="0.3" stroke="none"/></svg>',
  draft: SW + '<path d="M3 15h18M6 15V9M9 15v-4M12 15V6M15 15v-4M18 15V9"/></svg>',
  draftOn: SW + '<path d="M3 15h18M6 15V9M9 15v-4M12 15V6M15 15v-4M18 15V9"/><path d="M2 21l4-4M6 21l4-4" stroke="currentColor"/></svg>',
  new: SW + '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
  open: SW + '<path d="M3 7V5a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  save: SW + '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
  imp: SW + '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/></svg>',
  exp: SW + '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 8l5-5 5 5M12 3v12"/></svg>',
  recent: SW + '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
  close: SW + '<path d="M18 6 6 18M6 6l12 12"/></svg>',
  panel: SW + '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg>',
  help: SW + '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .2c0 1.8-2.5 2-2.5 3.8"/><circle cx="12" cy="17.5" r="0.5" fill="currentColor"/></svg>',
  fit: SW + '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
  zoomsel: SW + '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>',
  back: SW + '<path d="M19 10H8l4-4M8 6l-4 4 4 4"/><path d="M9 20h8a2 2 0 0 0 2-2v-4"/></svg>',
  fwd: SW + '<path d="M5 10h11l-4-4M16 6l4 4-4 4"/><path d="M15 20H7a2 2 0 1-2-2v-4"/></svg>',
  // правка модели: материал / кромка / фурнитура / паз
  mat: SW + '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 10h18"/><path d="M3 15h18" stroke-dasharray="3 2"/></svg>',
  edge: SW + '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 5v14" stroke-width="3.5"/></svg>',
  furn: SW + '<circle cx="7" cy="12" r="3.2"/><path d="M10.2 12H20"/><path d="M16 9l4 3-4 3"/></svg>',
  cut: SW + '<rect x="3" y="6" width="18" height="12" rx="1"/><rect x="8" y="11" width="8" height="2.4" rx="1" fill="currentColor" stroke="none"/></svg>',
  edit: SW + '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  // построение в 3D: размер / параллельная / перпендикуляр / угол / биссектриса
  dim3d: SW + '<path d="M4 8v8M20 8v8"/><path d="M4 12h16"/><path d="M7.5 9.5L4 12l3.5 2.5M16.5 9.5L20 12l-3.5 2.5"/></svg>',
  parallel: SW + '<path d="M5 19L14 5"/><path d="M11 19L20 5"/></svg>',
  perp: SW + '<path d="M4 19h16"/><path d="M12 19V5"/><path d="M9 16h6"/></svg>',
  angle: SW + '<path d="M4 19h16"/><path d="M4 19L17 6"/><path d="M9.5 19a6 6 0 0 0 2.2-4.4"/></svg>',
  bisect: SW + '<path d="M4 19L19 5"/><path d="M4 19h15"/><path d="M4 19L13.5 12"/></svg>',
  // манипулятор (gumball): оси-стрелки из точки
  move: SW + '<circle cx="12" cy="12" r="2.2"/><path d="M12 12L20 6M12 12l8 6M12 12L4 6M12 12l-8 6"/><path d="M18.5 4.5L21 6l-2.5 1.5M5.5 4.5L3 6l2.5 1.5M18.5 17.5L21 18l-2.5 1.5M5.5 17.5L3 18l2.5 1.5"/></svg>',
  moveOn: SW + '<circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M12 12L20 6M12 12l8 6M12 12L4 6M12 12l-8 6"/><path d="M18.5 4.5L21 6l-2.5 1.5M5.5 4.5L3 6l2.5 1.5M18.5 17.5L21 18l-2.5 1.5M5.5 17.5L3 18l2.5 1.5"/></svg>'
};

const TITLES = { shade: 'Заливка', edges: 'С гранями', wire: 'Каркас', xray: 'Рентген' };

const registry = []; // {key, api, hidden}
// полосы: стыковка тулбаров друг в друга (как доки в Windows/VS): одна полоса = общий
// контейнер, члены в ряд (top/bottom) или столбец (left/right/vert-float), между ними сплиттер.
// LS 'bv.tbands': {seq, bands:[{id, side, x, y, vert, members:[lskey], sizes:{lskey:px}}]}
const BAND_LS = 'bv.tbands';
let bands = null;
const bandEls = new Map();

function bandsSave() { try { localStorage.setItem(BAND_LS, JSON.stringify(bands)); } catch (e) {} notifyLayout(); }
function bandsInit(defs) {
  try { const b = JSON.parse(localStorage.getItem(BAND_LS)); if (b && Array.isArray(b.bands)) bands = b; } catch (e) {}
  const known = defs.map(d => d.ls);
  if (!bands || !Array.isArray(bands.bands)) {
    bands = { seq: 1, bands: [] };
    for (const d of defs) {
      let side = d.side, x = 200, y = 200;
      try { const s = JSON.parse(localStorage.getItem(d.ls)); if (s) { if (s.side) side = s.side; if (s.x !== undefined) x = s.x; if (s.y !== undefined) y = s.y; } } catch (e) {}
      bands.bands.push({ id: 'b' + (bands.seq++), side, x, y, vert: side === 'left' || side === 'right', members: [d.ls], sizes: {} });
    }
  } else {
    const inBands = new Set();
    for (const b of bands.bands) { b.members = (b.members || []).filter(k => known.includes(k)); b.members.forEach(k => inBands.add(k)); }
    bands.bands = bands.bands.filter(b => b.members.length);
    for (const d of defs) if (!inBands.has(d.ls)) {
      let side = d.side;
      try { const s = JSON.parse(localStorage.getItem(d.ls)); if (s && s.side) side = s.side; } catch (e) {}
      bands.bands.push({ id: 'b' + (bands.seq++), side, x: 200, y: 200, vert: side === 'left' || side === 'right', members: [d.ls], sizes: {} });
    }
  }
  bandsSave();
}
function bandOf(key) { return bands.bands.find(b => (b.members || []).includes(key)); }

export function toolbarLayout() {
  // число видимых полос по сторонам — для оффсетов колонок (полоса top/bottom=52px, left/right=52px)
  const out = { left: 0, right: 0, top: 0, bottom: 0 };
  if (!bands) return out;
  for (const b of bands.bands) {
    if (b.side === 'float') continue;
    const vis = b.members.some(k => { const t = registry.find(x => x.key === k); return t && !t.hidden && t.api.el; });
    if (vis && out[b.side] !== undefined) out[b.side]++;
  }
  return out;
}
export function layoutToolbars() { renderBands(); }

function renderBands() {
  if (!bands) return;
  const seen = new Set();
  const perSide = { left: [], right: [], top: [], bottom: [] };
  for (const b of bands.bands) {
    const vis = b.members.some(k => { const t = registry.find(x => x.key === k); return t && !t.hidden && t.api.el; });
    if (!vis) { const old = bandEls.get(b.id); if (old) old.remove(); bandEls.delete(b.id); continue; }
    if (b.side === 'float') { placeFloatBand(b); seen.add(b.id); continue; }
    perSide[b.side].push(b);
  }
  perSide.left.forEach((b, i) => placeBand(b, { left: (i * 52) + 'px', top: '44px', bottom: '0px', width: '52px' }, 'v'));
  perSide.right.forEach((b, i) => placeBand(b, { right: (i * 52) + 'px', top: '44px', bottom: '0px', width: '52px' }, 'v'));
  perSide.top.forEach((b, i) => placeBand(b, { left: '0px', right: '0px', top: (i * 52) + 'px', height: '52px' }, 'h'));
  perSide.bottom.forEach((b, i) => placeBand(b, { left: '0px', right: '0px', bottom: (i * 52) + 'px', height: '52px' }, 'h'));
  for (const [id, el] of bandEls) if (!seen.has(id) && ![...perSide.left, ...perSide.right, ...perSide.top, ...perSide.bottom].includes(bands.bands.find(x => x.id === id))) { el.remove(); bandEls.delete(id); }
  bandsSave();
}

function bandEl(b) {
  let el = bandEls.get(b.id);
  if (!el) { el = document.createElement('div'); el.className = 'tb-band'; bandEls.set(b.id, el); document.body.appendChild(el); }
  return el;
}

function placeBand(b, pos, orient) {
  const el = bandEl(b);
  el.className = 'tb-band ' + (orient === 'h' ? 'h' : 'v');
  el.dataset.side = b.side || 'float';   // сторона полосы — по ней панели считают отступ
  el.style.cssText = '';
  Object.assign(el.style, pos);
  fillBand(el, b, orient);
}

function placeFloatBand(b) {
  const el = bandEl(b);
  el.className = 'tb-band float ' + (b.vert ? 'v' : 'h');
  el.dataset.side = 'float';
  el.style.cssText = '';
  el.style.left = b.x + 'px';
  el.style.top = b.y + 'px';
  fillBand(el, b, b.vert ? 'v' : 'h');
  applyBandSize(el, b);
  ensureBandResize(el, b);
}

// ресайз float-полосы: E/S/SE + W/N (сдвиг x/y), размеры членов — по полосе
function ensureBandResize(el, b) {
  if (el._rs) return;
  el._rs = true;
  const mk = cls => { const d = document.createElement('div'); d.className = 'rs ' + cls; el.appendChild(d); return d; };
  const hs = { e: mk('rs-e'), s: mk('rs-s'), se: mk('rs-se'), w: mk('rs-w'), n: mk('rs-n') };
  const start = (ev, mode) => {
    ev.preventDefault(); ev.stopPropagation();
    const r = el.getBoundingClientRect();
    const x0 = ev.clientX, y0 = ev.clientY, w0 = r.width, h0 = r.height, x00 = b.x, y00 = b.y;
    const mv = e2 => {
      const dx = e2.clientX - x0, dy = e2.clientY - y0;
      if (mode.includes('e')) b.w = Math.max(120, Math.round(w0 + dx));
      if (mode.includes('s')) b.h = Math.max(60, Math.round(h0 + dy));
      if (mode.includes('w')) { b.w = Math.max(120, Math.round(w0 - dx)); b.x = Math.round(x00 + (w0 - b.w)); }
      if (mode.includes('n')) { b.h = Math.max(60, Math.round(h0 - dy)); b.y = Math.round(y00 + (h0 - b.h)); }
      applyBandSize(el, b);
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); bandsSave(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  for (const [mode, h] of Object.entries(hs)) h.addEventListener('pointerdown', ev => start(ev, mode));
}
function applyBandSize(el, b) {
  el.style.left = b.x + 'px';
  el.style.top = b.y + 'px';
  const tbs = el.querySelectorAll(':scope > .toolbar');
  if (b.w) tbs.forEach(t => { t.style.width = b.w + 'px'; t.style.flex = 'none'; });
  if (b.h) tbs.forEach(t => { t.style.height = b.h + 'px'; t.style.flex = 'none'; });
}

// члены + сплиттеры между ними; последний член — flex (заполняет полосу)
function fillBand(el, b, orient) {
  el.innerHTML = '';
  const ms = b.members.map(k => registry.find(x => x.key === k)).filter(t => t && !t.hidden && t.api.el);
  ms.forEach((t, i) => {
    if (i) {
      const sp = document.createElement('div');
      sp.className = 'tb-split';
      sp.title = 'Размер';
      sp.addEventListener('pointerdown', e => startSplit(e, b, ms[i - 1].key, t.key, orient));
      el.appendChild(sp);
    }
    const tel = t.api.el;
    tel.classList.remove('side-left', 'side-right', 'side-top', 'side-bottom', 'float', 'vert');
    if (orient === 'h') tel.classList.add('side-top');
    else if (b.side === 'float' && !b.vert) tel.classList.add('float');
    else tel.classList.add('side-left');
    if (orient === 'h' && b.side === 'float' && b.vert) { tel.classList.remove('side-top'); tel.classList.add('side-left'); }
    tel.style.cssText = '';
    const sz = (b.sizes || {})[t.key] || 0;
    const last = i === ms.length - 1;
    // свёрнутый — только хедер с иконкой (размер сбрасывается)
    const col = !!t.api.st.collapsed;
    if (orient === 'h') {
      if (col) { tel.style.flex = 'none'; }
      else if (!last && sz > 0) { tel.style.width = sz + 'px'; tel.style.flex = 'none'; }
      else if (!last) { tel.style.flex = 'none'; }
      else { tel.style.flex = '1 1 auto'; }
    } else {
      if (col) { tel.style.flex = 'none'; }
      else if (!last && sz > 0) { tel.style.height = sz + 'px'; tel.style.flex = 'none'; }
      else if (!last) { tel.style.flex = 'none'; }
      else { tel.style.flex = '1 1 auto'; }
    }
    el.appendChild(tel);
  });
}

function startSplit(e, b, keyA, keyB, orient) {
  e.preventDefault(); e.stopPropagation();
  const a = registry.find(x => x.key === keyA), bb = registry.find(x => x.key === keyB);
  if (!a || !bb) return;
  b.sizes = b.sizes || {};
  const elA = a.api.el;
  const horizontal = orient === 'h';
  const cur = parseFloat((horizontal ? elA.style.width : elA.style.height) || '0') || (horizontal ? elA.offsetWidth : elA.offsetHeight);
  const x0 = horizontal ? e.clientX : e.clientY;
  const sizeB0 = parseFloat(b.sizes[keyB] || '0') || 0;
  const mv = ev => {
    const d = (horizontal ? ev.clientX : ev.clientY) - x0;
    const na = Math.max(110, cur + d);
    b.sizes[keyA] = Math.round(na);
    if (sizeB0 > 0) b.sizes[keyB] = Math.max(110, Math.round(sizeB0 - d));
    renderBands();
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); bandsSave(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
export function setToolbarHidden(key, hidden) {
  const t = registry.find(x => x.key === key);
  if (!t) return;
  t.hidden = hidden;
  try {
    const v = JSON.parse(localStorage.getItem('bv.tbvis') || '{}');
    v[key] = !!hidden;
    localStorage.setItem('bv.tbvis', JSON.stringify(v));
  } catch (e) {}
  renderBands();
  notifyLayout();
}
export function isToolbarHidden(key) {
  const t = registry.find(x => x.key === key);
  return !!(t && t.hidden);
}

// ---------- общий каркас одной панели инструментов ----------
function makeToolbar(cfg) {
  const st = loadLS(cfg.ls, { collapsed: false });
  const el = document.createElement('div');
  el.className = 'toolbar';
  el.innerHTML = '<div class="thead" title="' + (cfg.title || 'Панель') + ': тяни — переместить/стыковать, клик — свернуть, ПКМ — панели"><span class="tbicon">' + (ICONS[cfg.icon] || '') + '</span><span class="chev">▾</span></div><div class="tb-scrollwrap"><div class="tbody"></div></div><div class="tmore">•••</div>';
  const body = el.querySelector('.tbody');
  const chev = el.querySelector('.chev');
  const scrollwrap = el.querySelector('.tb-scrollwrap');
  const api = { el, st, apply, save: () => { saveLS(cfg.ls, api.st); } };

  function apply() {
    // вид члена (сворот); позицией и ориентацией управляет полоса
    el.classList.toggle('collapsed', !!api.st.collapsed);
    chev.textContent = api.st.collapsed ? '▸' : '▾';
    api.save();
    if (bands) renderBands();
    setTimeout(checkOverflow, 50);
  }

  function checkOverflow() {
    const over = body.scrollHeight > body.clientHeight + 2 || body.scrollWidth > body.clientWidth + 2;
    el.classList.toggle('overflow', over && !api.st.collapsed);
  }

  // кнопка: {icon,title,onClick} | {icon,title,items:[{icon?,title,onClick,active?}],cur:()=>iconKey}
  cfg.buttons.forEach((b, gi) => {
    if (b.sep) { const s = document.createElement('span'); s.className = 'sep'; body.appendChild(s); return; }
    const btn = document.createElement('button');
    btn.title = b.title;
    // data-bid: «<полоса>:<подпись>» (напр. bv.filetb:Создать) — для
    // автоматизации/моста: клик по кнопке без поиска по DOM.
    btn.setAttribute('data-bid', (cfg.ls || '') + ':' + b.title);
    if (b.items) {
      // split: основной клик — первый item / меню, стрелка — меню
      const main = document.createElement('span');
      const arr = document.createElement('span');
      arr.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:9px;height:9px;display:block"><path d="M6 9l6 6 6-6"/></svg>';
      const paint = () => { main.innerHTML = ICONS[b.cur ? b.cur() : (typeof b.items === 'function' ? b.icon : b.items[0].icon)]; };
      paint();
      btn.appendChild(main); btn.appendChild(arr);
      btn.style.flexDirection = 'column'; btn.style.gap = '0';
      const menu = ev => {
        ev.stopPropagation();
        hideMenu();
        const list = typeof b.items === 'function' ? b.items() : b.items;
        const m = document.createElement('div');
        m.id = 'tmenu';
        const r = btn.getBoundingClientRect();
        const vert = el.classList.contains('side-left') || (el.closest('.tb-band.v') !== null);
        if (vert) { m.style.left = (r.right + 6) + 'px'; m.style.top = Math.max(46, Math.min(r.top, innerHeight - 40 - list.length * 30)) + 'px'; }
        else { m.style.left = Math.max(4, Math.min(r.left - 40, innerWidth - 220)) + 'px'; m.style.top = (r.bottom + 4) + 'px'; }
        for (const it of list) {
          if (it.sep) { const s = document.createElement('div'); s.style.cssText = 'height:1px;background:#2a2e36;margin:3px 8px'; m.appendChild(s); continue; }
          const d = document.createElement('div');
          d.className = 'tmenu-item';
          d.style.display = 'flex';
          d.style.alignItems = 'center';
          d.style.gap = '8px';
          if (it.icon) { const ic = document.createElement('span'); ic.innerHTML = ICONS[it.icon]; ic.firstChild.style.width = '16px'; ic.firstChild.style.height = '16px'; d.appendChild(ic); }
          const t = document.createElement('span'); t.textContent = it.title; t.style.flex = '1'; d.appendChild(t);
          // крестик у пункта (шаблоны в «Открыть»): удалить запись списка
          if (it.del) {
            const x = document.createElement('span');
            x.textContent = '×';
            x.title = it.del.title || 'Убрать';
            x.style.cssText = 'padding:0 4px;cursor:pointer;color:#8b93a1;border-radius:3px';
            x.addEventListener('click', e3 => { e3.stopPropagation(); hideMenu(); it.del.onClick(); paint(); });
            d.appendChild(x);
          }
          if (it.disabled) { d.style.color = '#5a6270'; d.style.cursor = 'default'; }
          else d.addEventListener('click', e2 => { e2.stopPropagation(); hideMenu(); it.onClick(); paint(); });
          m.appendChild(d);
        }
        document.body.appendChild(m);
        setTimeout(() => document.addEventListener('click', hideMenu), 0);
      };
      btn.addEventListener('click', menu);
    } else {
      // обычная кнопка; b.cur() — иконка состояния (переключатель), b.id — для тестов/автоматизации
      const paint = () => { btn.innerHTML = ICONS[b.cur ? b.cur() : b.icon]; };
      paint();
      if (b.id) btn.id = b.id;
      btn.addEventListener('click', e => { e.stopPropagation(); b.onClick(e); if (b.cur) paint(); });
    }
    body.appendChild(btn);
  });

  // драг хедера + сворот
  const head = el.querySelector('.thead');
  head.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    let moved = false;
    const mv = ev => {
      if (!moved && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 5) return;
      if (!moved) { moved = true; el.classList.add('dragging'); el.style.zIndex = 300; el.style.pointerEvents = 'none'; }
      el.style.left = Math.max(0, ev.clientX - dx) + 'px';
      el.style.top = Math.max(8, ev.clientY - dy) + 'px';
      el.style.bottom = el.style.right = '';
    };
    const up = ev => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      el.style.pointerEvents = '';
      el.classList.remove('dragging');
      el.style.zIndex = '';
      if (!moved) { api.st.collapsed = !api.st.collapsed; apply(); return; }
      dropToolbar(cfg.ls, el, ev);
      el.classList.remove('dragging');
      el.style.zIndex = '';
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
  head.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showPanelsMenu(e.clientX, e.clientY); });

  addEventListener('resize', () => setTimeout(checkOverflow, 60));
  apply();
  let startHidden = false;
  try { startHidden = !!(JSON.parse(localStorage.getItem('bv.tbvis') || '{}')[cfg.ls]); } catch (e) {}
  registry.push({ key: cfg.ls, api, hidden: startHidden });
  enableBtnDrag(el, body, cfg);
  addOverflowNav(el, body, scrollwrap);
  return api;
}

// стрелки у каждого tbody отдельно: видны только со стороны перекрытия;
// горизонтальный скролл колесом (вертикальный работает нативно)
function addOverflowNav(el, body, scrollwrap) {
  const isH = () => {
    if (el.classList.contains('side-top')) return true;
    if (el.classList.contains('side-left')) return false;
    const band = el.closest('.tb-band');
    if (band) return band.classList.contains('h');
    return !el.classList.contains('vert');
  };
  const mk = (cls, title) => {
    const b = document.createElement('button');
    b.className = 'tb-nav ' + cls;
    b.title = title;
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l-6 6 6 6"/></svg>';
    if (cls === 'next') b.querySelector('svg path').setAttribute('d', 'M10 6l6 6-6 6');
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (isH()) body.scrollBy({ left: cls === 'prev' ? -160 : 160, behavior: 'smooth' });
      else body.scrollBy({ top: cls === 'prev' ? -160 : 160, behavior: 'smooth' });
    });
    scrollwrap.appendChild(b);
    return b;
  };
  const prev = mk('prev', 'Назад');
  const next = mk('next', 'Вперёд');
  const update = () => {
    const h = isH();
    const max = h ? body.scrollWidth - body.clientWidth : body.scrollHeight - body.clientHeight;
    const pos = h ? body.scrollLeft : body.scrollTop;
    const over = max > 4 && !el.classList.contains('collapsed');
    prev.classList.toggle('on', over && pos > 2);
    next.classList.toggle('on', over && pos < max - 2);
    el.classList.toggle('overflow', over);
  };
  body.addEventListener('scroll', update, { passive: true });
  body.addEventListener('wheel', e => {
    if (!isH() || el.classList.contains('collapsed')) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    if (body.scrollWidth <= body.clientWidth + 2) return;
    e.preventDefault();
    body.scrollLeft += e.deltaY;
  }, { passive: false });
  new MutationObserver(update).observe(body, { childList: true });
  // ponytail: RO по body+wrap ловит ресайз сплиттером/доком мгновенно;
  // глобальный resize — страховка для старых браузеров (RO есть везде, но пусть будет)
  let pending = 0;
  const debounced = () => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; update(); }); };
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(debounced);
    ro.observe(body); ro.observe(scrollwrap); ro.observe(el);
  }
  setTimeout(update, 60);
  addEventListener('resize', () => setTimeout(update, 60));
  return { update };
}

// перетаскивание кнопок между тулбарами (полный кастом раскладки, персист bv.btnlayout)
function btnLayoutLoad() { try { return JSON.parse(localStorage.getItem('bv.btnlayout') || '{}'); } catch (e) { return {}; } }
function btnLayoutSave(m) { try { localStorage.setItem('bv.btnlayout', JSON.stringify(m)); } catch (e) {} }
function enableBtnDrag(el, body, cfg) {
  body.querySelectorAll(':scope > button').forEach(btn => {
    if (!btn.dataset.bid) btn.dataset.bid = cfg.ls + ':' + (btn.title || btn.textContent.trim()).slice(0, 24);
    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const x0 = e.clientX, y0 = e.clientY;
      let moved = false, ghost = null;
      const mv = ev => {
        if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 7) return;
        if (!moved) {
          moved = true;
          ghost = btn.cloneNode(true);
          ghost.style.cssText = 'position:fixed;z-index:400;pointer-events:none;opacity:.85;width:' + btn.offsetWidth + 'px;height:' + btn.offsetHeight + 'px';
          document.body.appendChild(ghost);
        }
        ghost.style.left = (ev.clientX - btn.offsetWidth / 2) + 'px';
        ghost.style.top = (ev.clientY - btn.offsetHeight / 2) + 'px';
        document.querySelectorAll('.toolbar .tbody').forEach(tb => tb.classList.remove('drop-hint'));
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const tgt = under && under.closest ? under.closest('.toolbar .tbody') : null;
        if (tgt && tgt !== body) tgt.classList.add('drop-hint');
      };
      const up = ev => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
        document.querySelectorAll('.toolbar .tbody').forEach(tb => tb.classList.remove('drop-hint'));
        if (ghost) ghost.remove();
        if (!moved) return; // обычный клик — штатное действие кнопки
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const tgt = under && under.closest ? under.closest('.toolbar .tbody') : null;
        if (tgt && btn.parentNode !== tgt) {
          tgt.appendChild(btn);
          const tgtBar = tgt.closest('.toolbar');
          const tgtKey = (registry.find(x => x.api.el === tgtBar) || {}).key;
          if (tgtKey) { const m = btnLayoutLoad(); m[btn.dataset.bid] = tgtKey; btnLayoutSave(m); }
          notifyLayout();
        }
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  });
  // раскладка из LS: кнопки, назначенные другим тулбарам, переезжают туда
  const layout = btnLayoutLoad();
  body.querySelectorAll(':scope > button').forEach(btn => {
    const want = layout[btn.dataset.bid];
    if (!want || want === cfg.ls) return;
    const t = registry.find(x => x.key === want);
    if (t && t.api.el) {
      const tb = t.api.el.querySelector('.tbody');
      if (tb) tb.appendChild(btn);
    }
  });
}

/**
 * Сбросить раскладку тулбаров к умолчанию (полосы, стороны, скрытие) —
 * «аварийный выход», если полосы утащили в угол и они накрывают панели.
 */
export function resetToolbars() {
  for (const k of [BAND_LS, 'bv.toolbar', 'bv.filetb', 'bv.tbvis']) { try { localStorage.removeItem(k); } catch (e) {} }
  for (const el of bandEls.values()) el.remove();
  bandEls.clear();
  bands = null;
  for (const t of registry) t.hidden = false;
  mountToolbarsDone();
  notifyLayout();
}

// собрать все тулбары в полосы (миграция старого формата) и отрисовать
// Полосы по умолчанию. Ключ ls — «якорь» полосы в localStorage.
const BAND_DEFS = [
  { ls: 'bv.toolbar', side: 'left' },
  { ls: 'bv.filetb', side: 'top' },
  { ls: 'bv.edittb', side: 'left' },
  { ls: 'bv.draft3dtb', side: 'left' }
];

export function mountToolbarsDone() {
  bandsInit(BAND_DEFS);
  applyBtnLayout();
  renderBands();
}

/**
 * Полоса для внешнего тулбара: если её ещё нет — создать и перерисовать.
 * Нужен модулям, которые монтируют свою панель (например src/draft3d/index.js).
 */
export function ensureBand(ls, side) {
  if (!BAND_DEFS.some(d => d.ls === ls)) BAND_DEFS.push({ ls, side: side || 'left' });
  bandsInit(BAND_DEFS);
  renderBands();
}

// повторное применение раскладки кнопок (после монтирования всех тулбаров)
export function applyBtnLayout() {
  const layout = btnLayoutLoad();
  for (const t of registry) {
    const body = t.api.el.querySelector('.tbody');
    if (!body) continue;
    body.querySelectorAll(':scope > button').forEach(btn => {
      if (!btn.dataset.bid) return;
      const want = layout[btn.dataset.bid];
      if (!want || want === t.key) return;
      const dst = registry.find(x => x.key === want);
      if (dst && dst.api.el) {
        const tb = dst.api.el.querySelector('.tbody');
        if (tb) tb.appendChild(btn);
      }
    });
  }
}

// сброс тулбара: вытащить из полосы; цель — чужой тулбар (merge), сторона (новая полоса), иначе float
function dropToolbar(lskey, el, ev) {
  const from = bandOf(lskey);
  const under = document.elementFromPoint(ev.clientX, ev.clientY);
  const targetBar = under && under.closest ? under.closest('.tb-band') : null;
  const targetTb = under && under.closest ? under.closest('.toolbar') : null;
  // 1) merge: бросили на чужой тулбар/члена полосы
  let targetBand = null;
  if (targetBar) {
    const bid = [...bandEls.entries()].find(([, e]) => e === targetBar);
    if (bid) targetBand = bands.bands.find(b => b.id === bid[0]);
  }
  if (!targetBand && targetTb && targetTb !== el) {
    const t = registry.find(x => x.api.el === targetTb);
    if (t) targetBand = bandOf(t.key);
  }
  // 0) reorder внутри своей же полосы (поменять местами)
  if (targetBand && from && targetBand.id === from.id) {
    const ms = targetBand.members.filter(k => k !== lskey);
    ms.splice(bandIndexAt(targetBand, ev), 0, lskey);
    targetBand.members = ms;
    renderBands();
    return;
  }
  if (targetBand && (!from || targetBand.id !== from.id)) {
    detachFromBand(lskey);
    if (!targetBand.members.includes(lskey)) targetBand.members.push(lskey);
    renderBands();
    return;
  }
  // 2) сторона → новая полоса в стеке
  const s = dropSide(ev);
  if (s) {
    detachFromBand(lskey);
    bands.bands.push({ id: 'b' + (bands.seq++), side: s, x: 200, y: 200, vert: s === 'left' || s === 'right', members: [lskey], sizes: {} });
    renderBands();
    return;
  }
  // 3) float: своя полоса; была одна в полосе — едет вся полоса
  if (from && from.members.length === 1) {
    from.side = 'float';
    from.x = Math.max(0, ev.clientX - 60);
    from.y = Math.max(8, ev.clientY - 15);
  } else {
    detachFromBand(lskey);
    bands.bands.push({ id: 'b' + (bands.seq++), side: 'float', x: Math.max(0, ev.clientX - 60), y: Math.max(8, ev.clientY - 15), vert: true, members: [lskey], sizes: {} });
  }
  renderBands();
}
// индекс вставки в полосе по координате (для reorder)
function bandIndexAt(band, ev) {
  const h = band.side === 'top' || band.side === 'bottom' || (!band.vert && band.side === 'float');
  const ms = band.members.map(k => registry.find(x => x.key === k)).filter(t => t && !t.hidden && t.api.el);
  for (let i = 0; i < ms.length; i++) {
    const r = ms[i].api.el.getBoundingClientRect();
    if (h ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2) return band.members.indexOf(ms[i].key);
  }
  return band.members.length;
}
function detachFromBand(lskey) {  const from = bandOf(lskey);
  if (!from) return;
  from.members = from.members.filter(k => k !== lskey);
  if (from.sizes) delete from.sizes[lskey];
  if (!from.members.length) bands.bands = bands.bands.filter(b => b !== from);
}

function dropSide(ev) {
  if (ev.clientX < 56) return 'left';
  if (ev.clientX > innerWidth - 56) return 'right';
  if (ev.clientY < 56) return 'top';
  if (ev.clientY > innerHeight - 56) return 'bottom';
  return null;
}
function loadLS(k, def) { try { const s = JSON.parse(localStorage.getItem(k)); if (s && s.side) return s; } catch (e) {} return def; }
function saveLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function notifyLayout() { window.dispatchEvent(new Event('bv-layout')); }
function hideMenu() { const m = document.getElementById('tmenu'); if (m) m.remove(); document.removeEventListener('click', hideMenu); }

const PANEL_NAMES = [
  ['tree', 'Структура', 'panel'], ['info', 'Свойства', 'panel'], ['hist', 'История', 'panel'],
  ['agent', 'Агент', 'panel'], ['scripts', 'Скрипты', 'panel'],
  ['bv.toolbar', 'Виды', 'toolbar'], ['bv.filetb', 'Файл', 'toolbar'],
  ['bv.edittb', 'Редактирование', 'toolbar'], ['bv.draft3dtb', 'Построение 3D', 'toolbar'],
];
function showPanelsMenu(x, y) {
  hideMenu();
  const m = document.createElement('div');
  m.id = 'tmenu';
  m.style.left = Math.min(x, innerWidth - 220) + 'px';
  m.style.top = Math.min(y, innerHeight - 220) + 'px';
  for (const [id, title, kind] of PANEL_NAMES) {
    const d = document.createElement('div');
    d.className = 'tmenu-item';
    const vis = kind === 'panel' ? isPanelVisible(id) : !isToolbarHidden(id);
    d.textContent = (vis ? '☑ ' : '☐ ') + title;
    d.addEventListener('click', ev => {
      ev.stopPropagation();
      if (kind === 'panel') setPanelVisible(id, !isPanelVisible(id));
      else setToolbarHidden(id, !isToolbarHidden(id));
      hidePanels();
    });
    m.appendChild(d);
  }
  // аварийный сброс раскладки: панель могли растянуть на всё окно или утащить
  const sep = document.createElement('div');
  sep.className = 'tmenu-sep';
  m.appendChild(sep);
  const rs = document.createElement('div');
  rs.className = 'tmenu-item';
  rs.textContent = '⟲ Сбросить раскладку панелей';
  rs.addEventListener('click', ev => {
    ev.stopPropagation();
    resetLayout();
    hidePanels();
  });
  m.appendChild(rs);
  const rt = document.createElement('div');
  rt.className = 'tmenu-item';
  rt.textContent = '⟲ Сбросить раскладку тулбаров';
  rt.addEventListener('click', ev => {
    ev.stopPropagation();
    resetToolbars();
    hidePanels();
  });
  m.appendChild(rt);
  document.body.appendChild(m);
  setTimeout(() => document.addEventListener('click', hidePanels), 0);
}
function hidePanels() { const m = document.getElementById('tmenu'); if (m) m.remove(); document.removeEventListener('click', hidePanels); }

// ---------- «Виды» ----------
export function mountViewsToolbar() {
  const setViewBtn = sel => document.querySelector('#vbar ' + sel);
  return makeToolbar({
    ls: 'bv.toolbar', side: 'left', title: 'Виды', icon: 'iso',
    buttons: [
      { icon: 'front', title: 'Спереди', onClick: () => setViewBtn('[data-view="front"]').click() },
      { icon: 'back', title: 'Сзади', onClick: () => setViewBtn('[data-view="back"]').click() },
      { icon: 'left', title: 'Слева', onClick: () => setViewBtn('[data-view="left"]').click() },
      { icon: 'right', title: 'Справа', onClick: () => setViewBtn('[data-view="right"]').click() },
      { icon: 'top', title: 'Сверху', onClick: () => setViewBtn('[data-view="top"]').click() },
      { icon: 'bottom', title: 'Снизу', onClick: () => setViewBtn('[data-view="bottom"]').click() },
      { icon: 'iso', title: 'Изометрия', onClick: () => setViewBtn('[data-view="iso"]').click() },
      { sep: 1 },
      { icon: 'persp', title: 'Перспектива/Орто', onClick: () => setViewBtn('#proj').click() },
      { sep: 1 },
      {
        title: 'Режим отображения', icon: 'shade',
        cur: () => window.__viewer && window.__viewer.viewMode || 'shade',
        items: ['shade', 'edges', 'wire', 'xray'].map(k => ({
          icon: k, title: TITLES[k], onClick: () => window.__viewer.setMode(k)
        }))
      },
      { sep: 1 },
      {
        id: 'drafttb',
        title: 'Чертёжные элементы (габаритные рамки, размеры, отрезки)',
        icon: 'draft',
        cur: () => (window.__viewer && window.__viewer.draftOn) ? 'draftOn' : 'draft',
        onClick: () => window.__viewer.setDraft(!(window.__viewer && window.__viewer.draftOn)),
      },
      { sep: 1 },
      { icon: 'section', title: 'Сечение плоскостью', onClick: () => document.getElementById('secbtn').click() }
    ]
  });
}

// ---------- «Файл» ----------
export function mountFileToolbar() {
  const ops = () => window.__fileops || {};
  return makeToolbar({
    ls: 'bv.filetb', side: 'top', vert: false, title: 'Файл', icon: 'open',
    buttons: [
      { icon: 'new', title: 'Создать', onClick: () => ops().newDoc() },
      { icon: 'open', title: 'Открыть', items: () => window.__fileops.openMenu() },
      {
        title: 'Сборка', icon: 'edges',
        items: [
          { icon: 'edges', title: 'BREP выделенная', onClick: () => document.getElementById('brepSel').click() },
          { icon: 'edges', title: 'BREP всё', onClick: () => document.getElementById('brepAll').click() }
        ]
      },
      {
        title: 'Сохранить', icon: 'save',
        items: [
          { icon: 'save', title: 'Сохранить в файл (model.xml)', onClick: () => ops().saveFile() },
          { icon: 'save', title: 'Сохранить изменения (снапшот, войдёт в историю)', onClick: () => ops().saveChanges() },
          { icon: 'save', title: 'Как шаблон…', onClick: () => ops().saveTemplate() }
        ]
      },
      { sep: 1 },
      {
        title: 'Импорт', icon: 'imp',
        items: [
          // ponytail: импорт-плейсхолдеры. Что можно прикрутить позже:
          //  - STEP: smlibwasm step_import (readStep → Part → меш/дерево) — прямая дорога, движок уже в воркере
          //  - DXF: паросер контуров (LWPOLYLINE/ARC/CIRCLE) → контур панели
          //  - SKP/OBJ: меш-импорт three.js + обёртка в body/contour3d
          { icon: 'imp', title: 'STEP — в разработке', disabled: true, onClick: () => {} },
          { icon: 'imp', title: 'DXF — в разработке', disabled: true, onClick: () => {} },
          { icon: 'imp', title: 'SketchUp — в разработке', disabled: true, onClick: () => {} }
        ]
      },
      {
        title: 'Экспорт: выделенное, иначе всё видимое (скрытое не сохраняется)', icon: 'exp',
        items: [
          { icon: 'exp', title: 'STEP (мир)', onClick: () => ops().exportDoc('step') },
          { icon: 'exp', title: 'STL (мир)', onClick: () => ops().exportDoc('stl') },
          { icon: 'exp', title: 'GLB (мир)', onClick: () => ops().exportDoc('glb') },
          { sep: 1 },
          { icon: 'exp', title: 'Чертежи (PDF/SVG) — листы, спецификация, сверление', onClick: () => ops().drawings() }
        ]
      },
      { sep: 1 },
      { icon: 'recent', title: 'Недавние', onClick: e => ops().recent(e) },
      { icon: 'close', title: 'Закрыть', onClick: () => ops().closeDoc() },
      { sep: 1 },
      { icon: 'panel', title: 'Панели: показать/скрыть (сброс раскладки)', onClick: e => showPanelsMenu(e.clientX, e.clientY) },
      { icon: 'help', title: 'Горячие клавиши', onClick: e => window.__help((e.clientX || 200) + 6, (e.clientY || 100) + 6) }
    ]
  });
}

// ---------- «Редактирование» ----------
// Панель правки модели: материалы, кромки, фурнитура, пазы.
// Кнопки работают по ВЫДЕЛЕНИЮ (деталь/блок), как в БАЗИС.
export function mountEditToolbar() {
  const ops = () => window.__editops || {};
  return makeToolbar({
    ls: 'bv.edittb', side: 'left', title: 'Редактирование', icon: 'edit',
    buttons: [
      { icon: 'mat', title: 'Материалы деталей (выделенные)', onClick: () => ops().materials() },
      { icon: 'edge', title: 'Кромки (облицовка) деталей', onClick: () => ops().edges() },
      { icon: 'furn', title: 'Фурнитура: каталог, схемы крепежа, установка', onClick: () => ops().furniture() },
      { icon: 'cut', title: 'Пазы и отверстия деталей', onClick: () => ops().cuts() },
      { sep: 1 },
      {
        id: 'gumballBtn',
        title: 'Манипулятор (gumball): вкл/выкл, привязка, шаг поворота',
        icon: 'move',
        cur: () => (window.__viewer && window.__viewer.gumballOn) ? 'moveOn' : 'move',
        items: () => (window.__gumballMenu ? window.__gumballMenu() : []),
      }
    ]
  });
}

// ---------- «Построение 3D» ----------
// Инструменты построения в 3D (размер, параллельная, перпендикуляр, линия под
// углом, биссектриса). Операции регистрирует модуль src/draft3d/index.js —
// он вызывает mountDraft3DToolbar(ops) при монтаже.
let draft3dOps = null;
let draft3dTb = null;
export function mountDraft3DToolbar(ops) {
  draft3dOps = ops || draft3dOps;
  if (!draft3dTb) {
    const op = name => () => { if (draft3dOps && draft3dOps[name]) draft3dOps[name](); };
    draft3dTb = makeToolbar({
      ls: 'bv.draft3dtb', side: 'left', title: 'Построение 3D', icon: 'draft',
      buttons: [
        { icon: 'dim3d', title: 'Размер 3D — две точки', onClick: op('size') },
        {
          title: 'Вспомогательные построения (бесконечные линии)',
          icon: 'parallel',
          items: [
            { icon: 'parallel', title: 'Параллельная линия — отрезок и точка', onClick: op('parallel') },
            { icon: 'perp', title: 'Перпендикуляр — отрезок и точка', onClick: op('perp') },
            { icon: 'angle', title: 'Линия под углом — отрезок, точка и угол', onClick: op('angle') },
            { icon: 'bisect', title: 'Биссектриса — два отрезка', onClick: op('bisector') },
          ],
        },
        { sep: 1 },
        { icon: 'close', title: 'Отменить построение', onClick: op('cancel') }
      ]
    });
  }
  ensureBand('bv.draft3dtb', 'left');
  return draft3dTb;
}
