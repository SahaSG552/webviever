// empty.js — единое пустое состояние панели.
//
// Одна композиция на весь интерфейс: знак, короткий заголовок, подсказка
// «что сделать». Кнопка необязательна и не должна быть единственным путём.

import { icon } from './icons.js';

/**
 * @param {Document} doc
 * @param {{icon?: string, title: string, hint?: string, action?: {label: string, onClick: Function}}} opts
 * @returns {HTMLElement}
 */
export function emptyState(doc, opts = {}) {
  const box = doc.createElement('div');
  box.className = 'bv-empty';
  if (opts.icon) {
    const ico = doc.createElement('span');
    ico.innerHTML = icon(opts.icon);
    box.appendChild(ico.firstElementChild || ico);
  }
  const title = doc.createElement('b');
  title.textContent = opts.title || '';
  box.appendChild(title);
  if (opts.hint) {
    const p = doc.createElement('p');
    p.textContent = opts.hint;
    box.appendChild(p);
  }
  if (opts.action && opts.action.label) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = opts.action.label;
    btn.addEventListener('click', () => opts.action.onClick?.());
    box.appendChild(btn);
  }
  return box;
}
