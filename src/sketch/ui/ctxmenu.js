// src/sketch/ui/ctxmenu.js — контекстное меню 2D-редактора.
//
// Итерация 45, задача 2 (жалоба F): «контекстное меню сущностей и элементов не
// работает». До этого меню в 2D-редакторе не было вообще; ПКМ был занят
// панорамированием (перетаскиванием).
//
// Меню у курсора: заголовок (сущность + имя контура) и пункты. Закрывается по
// клику вне, Esc и по выбору пункта. Клавиатура: стрелки — по пунктам, Enter —
// выполнить (как в меню AutoCAD/FluidCAD).
//
// Модуль без зависимостей: только DOM, поэтому работает и в браузере, и в
// тестах на linkedom.

let current = null;

/** Закрыть открытое меню (если открыто). */
export function closeCtxMenu() {
  if (!current) return;
  current.el.remove();
  document.removeEventListener('pointerdown', onDocDown, true);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('blur', closeCtxMenu);
  current = null;
}

/** Открыто ли меню сейчас (для проверок). */
export function isCtxMenuOpen() {
  return !!current;
}

function onDocDown(ev) {
  if (current && !current.el.contains(ev.target)) closeCtxMenu();
}

function onKey(ev) {
  if (!current) return;
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    closeCtxMenu();
    return;
  }
  const items = [...current.el.querySelectorAll('.rcad-ctxmenu-item:not([disabled])')];
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    ev.stopPropagation();
    const n = items.length;
    const next = ev.key === 'ArrowDown' ? (i + 1) % n : (i <= 0 ? n - 1 : i - 1);
    items[next].focus();
    return;
  }
  if (ev.key === 'Enter' && i >= 0) {
    ev.preventDefault();
    ev.stopPropagation();
    items[i].click();
  }
}

/**
 * Открыть контекстное меню у курсора.
 *
 * @param {{title?:string, items:Array<{label:string,hint?:string,disabled?:boolean,sep?:boolean,onClick?:Function}>, x:number, y:number}} opts
 * @returns {{el:HTMLElement, close:Function}}
 */
export function openCtxMenu(opts) {
  const { title, items, x, y } = opts || {};
  closeCtxMenu();
  const el = document.createElement('div');
  el.className = 'rcad-ctxmenu';
  el.setAttribute('role', 'menu');
  if (title) {
    const h = document.createElement('div');
    h.className = 'rcad-ctxmenu-title';
    h.textContent = title;
    el.appendChild(h);
  }
  for (const it of items || []) {
    if (!it) continue;
    if (it.sep) {
      const s = document.createElement('div');
      s.className = 'rcad-ctxmenu-sep';
      el.appendChild(s);
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rcad-ctxmenu-item';
    b.setAttribute('role', 'menuitem');
    b.textContent = it.label;
    if (it.hint) b.title = it.hint;
    if (it.disabled) {
      b.disabled = true;
      b.classList.add('is-disabled');
    }
    b.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      closeCtxMenu();
      if (it.onClick) it.onClick();
    });
    el.appendChild(b);
  }
  document.body.appendChild(el);
  // не вылезает за окно
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  let left = Number(x) || 0, top = Number(y) || 0;
  if (left + r.width > vw - 4) left = Math.max(4, vw - r.width - 4);
  if (top + r.height > vh - 4) top = Math.max(4, vh - r.height - 4);
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(top) + 'px';
  current = { el };
  document.addEventListener('pointerdown', onDocDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeCtxMenu);
  const first = el.querySelector('.rcad-ctxmenu-item:not([disabled])');
  if (first) first.focus();
  return { el, close: closeCtxMenu };
}
