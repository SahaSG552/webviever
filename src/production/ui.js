// production/ui.js — панель «Производство»: вход в раскрой и ЧПУ из модели.
//
// Проблема находки пользователя: раскрой и CAM открывались только из
// выпадающего меню «Экспорт» на верхнем тулбаре —.navigateться было неочевидно.
// Панель стыкуется справа (addPanel без temp/float), видна при первом запуске,
// дальше её видимостью и местом управляет пользователь как любой панелью
// (меню «Панели», перетаскивание по заголовку). Кнопки зовут те же открывашки,
// что меню «Экспорт» (window.__fileops.nesting / .cam в main.js): без модели
// они честно говорят «Сначала откройте модель» в статус-бар.

import { addPanel } from '../panels.js';
import { icon } from '../ui/design/icons.js';

export const PRODUCTION_PANEL_ID = 'production';

const CSS = `
.bv-prod{display:flex;flex-direction:column;gap:var(--bv-sp-2);padding:var(--bv-sp-2)}
.bv-prod button{display:flex;align-items:center;gap:var(--bv-sp-2);width:100%;min-height:44px;
  padding:var(--bv-sp-2) var(--bv-sp-3);background:var(--bv-bg-control);color:var(--bv-ink);
  border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-md);cursor:pointer;
  font:500 var(--bv-fs)/1.2 var(--bv-font-ui);text-align:left}
.bv-prod button:hover{background:var(--bv-bg-hover);border-color:var(--bv-accent)}
.bv-prod button .bv-icon{flex:none;color:var(--bv-accent)}
.bv-prod button .sub{display:block;font-weight:400;font-size:var(--bv-fs-sm);color:var(--bv-ink-3)}
.bv-prod .hint{color:var(--bv-ink-3);font-size:var(--bv-fs-sm);line-height:var(--bv-lh)}
`;

let styleAdded = false;
function ensureStyle() {
  if (styleAdded) return;
  styleAdded = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
}

function actionButton(iconName, title, sub, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  const ic = document.createElement('span');
  ic.innerHTML = icon(iconName, { size: 20 });
  const text = document.createElement('span');
  text.textContent = title;
  const s = document.createElement('span');
  s.className = 'sub';
  s.textContent = sub;
  text.appendChild(s);
  b.append(ic, text);
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Тело панели (без стыковки) — для тестов и переиспользования.
 * @param {{onNesting:Function, onCam:Function}} openers
 * @returns {HTMLElement}
 */
export function buildProductionEl({ onNesting, onCam } = {}) {
  const el = document.createElement('div');
  el.className = 'bv-prod';
  el.appendChild(actionButton('grid', 'Раскрой', 'Листовые детали по материалам, DXF/JSON', () => onNesting && onNesting()));
  el.appendChild(actionButton('cam', 'ЧПУ (CAM)', 'Траектории и G-code выделенной детали', () => onCam && onCam()));
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.textContent = 'Сначала откройте модель. Раскрой работает со всеми её деталями, ЧПУ — с выделенной панелью.';
  el.appendChild(hint);
  return el;
}

/** Поставить панель «Производство» в правую колонку (видна при первом запуске). */
export function mountProductionPanel() {
  ensureStyle();
  const el = buildProductionEl({
    onNesting: () => { if (window.__fileops && window.__fileops.nesting) window.__fileops.nesting(); },
    onCam: () => { if (window.__fileops && window.__fileops.cam) window.__fileops.cam(); },
  });
  addPanel(PRODUCTION_PANEL_ID, 'Производство', el, 'right', {});
  return el;
}
