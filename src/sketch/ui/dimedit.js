/**
 * Инлайн-редактор значения прямо на холсте — вместо модального `window.prompt`.
 *
 * Поле живёт в контейнере оверлея (координаты — относительно него), само поле
 * перехватывает Enter (коммит) и Esc (отмена), чтобы глобальный обработчик
 * клавиш редактора скетча их не съел.
 */
export function openInlineEditor(container, opts = {}) {
  const {
    x = 0,
    y = 0,
    value = '',
    unit = '',
    width = 96,
    validate = null,
    onCommit = null,
    onCancel = null
  } = opts;

  const input = document.createElement('input');
  input.className = 'rcad-dim-edit';
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = unit ? `${value} ${unit}` : String(value);
  input.style.left = `${Math.round(x)}px`;
  input.style.top = `${Math.round(y - 10)}px`;
  input.style.width = `${Math.max(72, width + (unit ? 18 : 0))}px`;

  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    input.remove();
  }

  function commit() {
    if (closed) return;
    const raw = input.value.trim();
    close();
    if (raw === '') { if (onCancel) onCancel(); return; }
    const text = unit && raw.endsWith(unit) ? raw.slice(0, -unit.length).trim() : raw;
    if (validate) {
      const err = validate(text);
      if (err) { if (onCancel) onCancel(err); return; }
    }
    if (onCommit) onCommit(text);
  }

  function cancel() {
    if (closed) return;
    close();
    if (onCancel) onCancel();
  }

  input.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); cancel(); }
  });

  input.addEventListener('blur', () => { if (!closed) commit(); });

  container.appendChild(input);
  // Фокус ставим и сразу, и после события клика: браузер по умолчанию
  // переводит фокус на цель клика ПОСЛЕ обработчика, и поле теряет фокус —
  // тогда введённое значение не доходит до инструмента (жалобы на «не работает»).
  input.focus();
  if (input.select) input.select();
  setTimeout(() => { if (!closed && document.activeElement !== input) { input.focus(); if (input.select) input.select(); } }, 0);

  return { input, close, commit, cancel };
}

