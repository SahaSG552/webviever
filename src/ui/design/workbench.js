import { ICON_DRAWINGS, PANEL_ICONS, icon } from './icons.js';
import { SKETCH_ICON_DRAWINGS } from './icons-sketch.js';
import { currentTheme, applyTheme } from './theme.js';

const COLOR_TOKENS = [
  '--bv-bg-app', '--bv-bg-sunken', '--bv-bg-panel', '--bv-bg-header',
  '--bv-bg-raised', '--bv-bg-control', '--bv-bg-hover', '--bv-bg-active',
  '--bv-ink', '--bv-ink-2', '--bv-ink-3', '--bv-ink-4',
  '--bv-line', '--bv-line-strong', '--bv-line-input',
  '--bv-accent', '--bv-accent-ink', '--bv-accent-weak', '--bv-accent-line',
  '--bv-warn', '--bv-danger', '--bv-ok', '--bv-edge-band',
  '--bv-canvas-3d', '--bv-canvas-2d',
];

const METRIC_TOKENS = [
  '--bv-control-h', '--bv-tool', '--bv-head-h', '--bv-icon', '--bv-icon-sm',
  '--bv-icon-stroke', '--bv-fs-xs', '--bv-fs-sm', '--bv-fs', '--bv-fs-md', '--bv-fs-lg',
  '--bv-r-xs', '--bv-r-sm', '--bv-r-md', '--bv-r-lg',
];

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) return [+m[1], +m[2], +m[3]];
  const h = String(str || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(h)) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  return null;
}

function luminance([r, g, b]) {
  const f = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRatio(c1, c2) {
  const a = parseRgb(c1);
  const b = parseRgb(c2);
  if (!a || !b) return null;
  const l1 = luminance(a);
  const l2 = luminance(b);
  return ((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
}

function mountWorkbench() {
  const root = document.getElementById('workbench');
  if (!root) return;

  const sketchKeys = new Set(Object.keys(SKETCH_ICON_DRAWINGS));
  const panelIconKeys = new Set(Object.values(PANEL_ICONS || {}));
  const allIconKeys = Object.keys(ICON_DRAWINGS);

  let activeTab = 'icons';
  let iconQuery = '';
  let iconGroup = 'all';
  let iconSize = 24;
  let showGrid = false;

  root.innerHTML = `
    <div class="ds-top">
      <div class="ds-title">Design System Workbench · БАЗИС WebViewer</div>
      <div class="ds-tabs">
        <button class="ds-tab is-active" data-tab="icons">Иконки (${allIconKeys.length})</button>
        <button class="ds-tab" data-tab="tokens">Токены и контраст</button>
        <button class="ds-tab" data-tab="components">Компоненты</button>
      </div>
      <div class="ds-controls">
        <button class="ds-btn" id="dsThemeToggle">Тема: ${currentTheme()}</button>
      </div>
    </div>

    <section class="ds-section is-active" data-panel="icons">
      <div class="ds-card">
        <div class="ds-comp-row">
          <input class="ds-input" id="dsIconSearch" placeholder="Поиск по ключу (line, move, hole...)" style="min-width:240px"/>
          <select class="ds-input" id="dsIconGroup">
            <option value="all">Все (${allIconKeys.length})</option>
            <option value="chrome">Хром и 3D (${allIconKeys.length - sketchKeys.size})</option>
            <option value="sketch">2D-скетч (${sketchKeys.size})</option>
            <option value="panel">Панели (${panelIconKeys.size})</option>
          </select>
          <select class="ds-input" id="dsIconSize">
            <option value="16">16 px (шапка/дерево)</option>
            <option value="20">20 px (тулбар)</option>
            <option value="24" selected>24 px (база 1:1)</option>
            <option value="32">32 px (крупно)</option>
            <option value="48">48 px (детали)</option>
          </select>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="dsIconGrid"/> Сетка 24×24
          </label>
          <span class="ds-mono" id="dsIconCount"></span>
        </div>
      </div>
      <div class="ds-icons-grid" id="dsIconsGrid"></div>
    </section>

    <section class="ds-section" data-panel="tokens">
      <div class="ds-grid-tokens" id="dsTokensGrid"></div>
    </section>

    <section class="ds-section" data-panel="components">
      <div class="ds-grid-tokens">
        <div class="ds-card">
          <strong>Кнопки</strong>
          <div class="ds-comp-row">
            <button class="ds-btn">Обычная</button>
            <button class="ds-btn primary">Акцент</button>
            <button class="ds-btn" disabled style="opacity:var(--bv-disabled-opacity)">Отключена</button>
          </div>
        </div>
        <div class="ds-card">
          <strong>Поля ввода и формулы</strong>
          <div class="ds-comp-row">
            <input class="ds-input" value="600-16*2" aria-label="Формула"/>
            <input class="ds-input" value="18 мм" style="width:90px" aria-label="Толщина"/>
          </div>
        </div>
        <div class="ds-card">
          <strong>Семантика</strong>
          <div class="ds-comp-row">
            <span style="color:var(--bv-ok)">● Готово</span>
            <span style="color:var(--bv-warn)">▲ Предупреждение</span>
            <span style="color:var(--bv-danger)">✕ Ошибка</span>
          </div>
        </div>
      </div>
    </section>
  `;

  function renderTokens() {
    const grid = root.querySelector('#dsTokensGrid');
    const cs = getComputedStyle(document.documentElement);
    const panelBg = cs.getPropertyValue('--bv-bg-panel').trim();

    const colorCard = document.createElement('div');
    colorCard.className = 'ds-card';
    colorCard.innerHTML = '<strong>Цвета (контраст к --bv-bg-panel)</strong>';
    for (const name of COLOR_TOKENS) {
      const val = cs.getPropertyValue(name).trim();
      const ratio = contrastRatio(val, panelBg);
      const row = document.createElement('div');
      row.className = 'ds-swatch';
      row.innerHTML = `
        <div class="ds-color-box" style="background:${val}"></div>
        <div style="flex:1">
          <div class="ds-mono">${name}</div>
          <div class="ds-mono">${val}${ratio ? ` · WCAG ${ratio}:1` : ''}</div>
        </div>
      `;
      colorCard.appendChild(row);
    }

    const metricCard = document.createElement('div');
    metricCard.className = 'ds-card';
    metricCard.innerHTML = '<strong>Метрики и типографика</strong>';
    for (const name of METRIC_TOKENS) {
      const val = cs.getPropertyValue(name).trim();
      const row = document.createElement('div');
      row.className = 'ds-swatch';
      row.innerHTML = `<div class="ds-mono" style="flex:1">${name}</div><div class="ds-mono">${val}</div>`;
      metricCard.appendChild(row);
    }

    grid.replaceChildren(colorCard, metricCard);
  }

  function renderIcons() {
    const grid = root.querySelector('#dsIconsGrid');
    const q = iconQuery.trim().toLowerCase();
    const filtered = allIconKeys.filter((k) => {
      if (q && !k.toLowerCase().includes(q)) return false;
      if (iconGroup === 'sketch') return sketchKeys.has(k);
      if (iconGroup === 'chrome') return !sketchKeys.has(k);
      if (iconGroup === 'panel') return panelIconKeys.has(k);
      return true;
    });

    root.querySelector('#dsIconCount').textContent = `Показано: ${filtered.length}`;
    grid.innerHTML = '';
    for (const key of filtered) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'ds-icon-card';
      card.title = `Копировать ключ "${key}"`;
      const tag = sketchKeys.has(key) ? '2D' : panelIconKeys.has(key) ? 'panel' : '3D';
      card.innerHTML = `
        <span class="ds-badge">${tag}</span>
        <div class="ds-icon-frame${showGrid ? ' has-grid' : ''}" style="--bv-icon:${iconSize}px">
          ${icon(key)}
        </div>
        <div class="ds-icon-name">${key}</div>
      `;
      card.addEventListener('click', () => {
        navigator.clipboard?.writeText(key).catch(() => {});
      });
      grid.appendChild(card);
    }
  }

  root.querySelectorAll('.ds-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      root.querySelectorAll('.ds-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
      root.querySelectorAll('.ds-section').forEach((s) => s.classList.toggle('is-active', s.dataset.panel === activeTab));
      if (activeTab === 'tokens') renderTokens();
    });
  });

  root.querySelector('#dsThemeToggle').addEventListener('click', (e) => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    e.currentTarget.textContent = `Тема: ${next}`;
    renderTokens();
  });

  root.querySelector('#dsIconSearch').addEventListener('input', (e) => { iconQuery = e.target.value; renderIcons(); });
  root.querySelector('#dsIconGroup').addEventListener('change', (e) => { iconGroup = e.target.value; renderIcons(); });
  root.querySelector('#dsIconSize').addEventListener('change', (e) => { iconSize = Number(e.target.value) || 24; renderIcons(); });
  root.querySelector('#dsIconGrid').addEventListener('change', (e) => { showGrid = e.target.checked; renderIcons(); });

  renderIcons();
  renderTokens();
}

mountWorkbench();
