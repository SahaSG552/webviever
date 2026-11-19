// theme.js — переключение светлой/тёмной темы.
//
// Тема — это атрибут data-theme на <html>: CSS берёт значения из
// src/ui/design/tokens.css. JS не красит элементы сам, он только
// переключает атрибут, хранит выбор и сообщает подписчикам (3D-сцена,
// 2D-редактор) о смене — они читают токены через getComputedStyle.

import { icon } from './icons.js';
import { announce, initA11y } from './a11y.js';

const KEY = 'bv.theme';
export const THEMES = ['dark', 'light'];

export function currentTheme() {
  const t = document.documentElement.dataset.theme;
  return THEMES.includes(t) ? t : 'dark';
}

/** Текущее значение токена (для canvas/three.js, где CSS не применим). */
export function token(name, fallback = '') {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

export function applyTheme(theme, { persist = true } = {}) {
  const t = THEMES.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = t;
  if (persist) { try { localStorage.setItem(KEY, t); } catch { /* приватный режим */ } }
  window.dispatchEvent(new CustomEvent('bv-theme', { detail: { theme: t } }));
  syncThemeButton();
  return t;
}

export function toggleTheme() {
  const t = applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
  announce(t === 'light' ? 'Светлая тема' : 'Тёмная тема');
  return t;
}

/** Иконка кнопки — «какая тема включится»: солнце в тёмной, луна в светлой. */
export function themeIcon(theme = currentTheme()) {
  return icon(theme === 'light' ? 'moon' : 'sun', { size: 13 });
}

/** Подписать все кнопки темы на странице (statusbar + 2D-топбар). */
export function syncThemeButton() {
  const t = currentTheme();
  const next = t === 'light' ? 'тёмная' : 'светлая';
  for (const btn of document.querySelectorAll('[data-bv-theme-toggle]')) {
    btn.innerHTML = themeIcon(t);
    btn.title = `Тема: ${t === 'light' ? 'светлая' : 'тёмная'} (включить ${next})`;
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(t === 'light'));
  }
}

let inited = false;

export function initTheme() {
  if (inited) return currentTheme();
  inited = true;
  initA11y();
  // bootstrap в index.html уже выставил сохранённую тему до первой отрисовки;
  // здесь только нормализуем значение и подписываем кнопки.
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* нет доступа */ }
  if (!THEMES.includes(document.documentElement.dataset.theme)) {
    applyTheme(THEMES.includes(saved) ? saved : 'dark', { persist: false });
  }
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('[data-bv-theme-toggle]');
    if (!btn) return;
    e.preventDefault();
    toggleTheme();
  });
  syncThemeButton();
  return currentTheme();
}
