// index.js — выбор движка панелей.
//
// По умолчанию — проверенный src/panels.js (v1). Новый движок на dockview
// включается только флагом ?layout=dockview, чтобы можно было сравнить
// поведение и один релиз пожить на нём, не рискуя док-панелями и 2D.
import * as legacy from '../panels.js';

function pickBackend() {
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.get('layout') === 'dockview') return 'dockview';
  } catch (e) { /* location нет (тесты/SSR) — остаёмся на v1 */ }
  return globalThis.__BV_LAYOUT_BACKEND === 'dockview' ? 'dockview' : 'legacy';
}

export const panelsBackend = pickBackend();
// dockview (и его CSS) грузим только за флагом: unit-тесты в Node и обычный
// legacy-режим не должны тянуть браузерный пакет и стили.
const dockview = panelsBackend === 'dockview' ? await import('./dockview.js') : null;
const impl = dockview || legacy;

export const mountPanels = (...a) => impl.mountPanels(...a);
export const addPanel = (...a) => impl.addPanel(...a);
export const removePanel = (...a) => impl.removePanel(...a);
export const setPanelVisible = (...a) => impl.setPanelVisible(...a);
export const isPanelVisible = (...a) => impl.isPanelVisible(...a);
export const setPanelTempVisible = (...a) => impl.setPanelTempVisible(...a);
export const resetLayout = (...a) => impl.resetLayout(...a);
export const onLayout = (...a) => impl.onLayout(...a);
export const panelMenuEntries = (...a) => impl.panelMenuEntries(...a);
export const chromeInsets = (...a) => impl.chromeInsets(...a);

/** Ширина занятых панелями полос слева/справа — для куба видов/navstack. */
export function panelInsets() {
  if (panelsBackend === 'dockview') return dockview.panelInsets();
  const l = document.getElementById('dockL');
  const r = document.getElementById('dockR');
  const hasL = !!l && l.querySelectorAll('.panel').length > 0;
  const hasR = !!r && r.querySelectorAll('.panel').length > 0;
  return { left: hasL ? l.offsetWidth : 0, right: hasR ? r.offsetWidth : 0 };
}
