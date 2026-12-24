// src/ui/modals.js — стек модальных окон с закрытием по ESC в обратном порядке (LIFO).
//
// Каждый модальный диалог при открытии вызывает pushModal(closeFn), при закрытии —
// popModal(closeFn). Единственный глобальный обработчик keydown на Escape закрывает
// только верхнее окно стека. Это prevents ситуацию, когда ESC закрывает неактивное
// окно, когда несколько диалогов открыты одновременно (например, редактор кромок
// → пикер материалов → диалог выбора группы).

const stack = [];
let listening = false;

function onKeydown(ev) {
  if (ev.key !== 'Escape') return;
  const top = stack[stack.length - 1];
  if (!top) return;
  ev.stopPropagation();
  ev.preventDefault();
  top();
}

function ensureListener() {
  if (listening) return;
  listening = true;
  document.addEventListener('keydown', onKeydown, true);
}

/**
 * Добавить диалог в стек. closeFn — функция закрытия диалога.
 * Возвращает функцию для удаления из стека (вызывается при закрытии диалога).
 */
export function pushModal(closeFn) {
  ensureListener();
  stack.push(closeFn);
  return () => {
    const i = stack.indexOf(closeFn);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Количество открытых модальных диалогов. */
export function modalDepth() {
  return stack.length;
}
