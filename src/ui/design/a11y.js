// a11y.js — доступность: живые регионы и подсказки клавиш.
//
// Поведение берём из @ui-sdk/core (Apache-2.0): библиотека не рисует стили,
// а даёт проверенные примитивы WAI-ARIA. Здесь — тонкая обёртка, чтобы
// остальной код не зависел от API пакета и переживал его бету.
import { announce as uiAnnounce, prepareAnnouncements } from '@ui-sdk/core';
import { formatShortcut, ariaKeyshortcuts } from '@ui-sdk/core/shortcuts';

let ready = false;

/** Создать живые регионы заранее (иначе первое сообщение теряется). */
export function initA11y(doc = document) {
  if (ready) return;
  ready = true;
  try { prepareAnnouncements(doc); } catch { /* среда без DOM */ }
}

/**
 * Сообщить скринридеру текст. Ошибки — assertive (перебивают),
 * остальное — polite (после паузы).
 */
export function announce(text, priority = 'polite') {
  if (!text) return;
  try { uiAnnounce(String(text), { priority }); } catch { /* нет DOM */ }
}

/** Подпись клавиши в платформенной нотации: 'mod+shift+z' → 'Ctrl+Shift+Z'. */
export function shortcutLabel(keys) {
  try { return formatShortcut(keys); } catch { return keys; }
}

/** Проставить элементу ARIA-подсказку о горячей клавише. */
export function setAriaShortcut(el, keys) {
  if (!el || !keys) return;
  try { el.setAttribute('aria-keyshortcuts', ariaKeyshortcuts(keys)); } catch { /* старый браузер */ }
}
