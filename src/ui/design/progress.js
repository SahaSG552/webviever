// progress.js — один индикатор долгих операций на всё приложение.
//
// Полоса появляется с задержкой 150 мс, чтобы короткие операции не мигали.
// Для известного объёма — determinate (`progressSet`), иначе — бегущая полоса.
// aria-busy и role=progressbar дают экранному диктору то же состояние.

let el = null;
let fill = null;
let label = null;
let count = 0;
let timer = 0;
let visible = false;
let value = null;

function ensure() {
  if (el || typeof document === 'undefined' || !document.body) return;
  el = document.createElement('div');
  el.className = 'bv-progress';
  el.id = 'bv-progress';
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.setAttribute('aria-label', 'Выполняется операция');
  fill = document.createElement('i');
  label = document.createElement('span');
  label.className = 'bv-progress-label';
  el.append(fill, label);
  document.body.appendChild(el);
}

function show() {
  ensure();
  if (!el) return;
  visible = true;
  el.classList.add('is-on');
  el.classList.toggle('is-indeterminate', value == null);
  if (value != null) {
    el.setAttribute('aria-valuenow', String(Math.round(value)));
    fill.style.width = Math.max(0, Math.min(100, value)) + '%';
  } else {
    el.removeAttribute('aria-valuenow');
    fill.style.width = '';
  }
}

function hide() {
  if (!el) return;
  visible = false;
  el.classList.remove('is-on', 'is-indeterminate');
  fill.style.width = '0';
  el.removeAttribute('aria-valuenow');
}

/** Начать операцию. Возвращает функцию завершения (идемпотентную). */
export function progressBegin(text = '') {
  ensure();
  count++;
  if (label) label.textContent = text || '';
  if (el) {
    el.setAttribute('aria-label', text || 'Выполняется операция');
    document.body.setAttribute('aria-busy', 'true');
  }
  if (count === 1) {
    value = null;
    clearTimeout(timer);
    timer = setTimeout(show, 150);
  }
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    count = Math.max(0, count - 1);
    if (count === 0) {
      clearTimeout(timer);
      timer = 0;
      if (visible) hide();
      if (typeof document !== 'undefined' && document.body) document.body.removeAttribute('aria-busy');
      if (label) label.textContent = '';
    }
  };
}

/** Задать прогресс 0..100 (если объём известен). */
export function progressSet(done, total, text) {
  if (total > 0) {
    value = Math.max(0, Math.min(100, (done / total) * 100));
    if (text != null && label) label.textContent = text;
    if (visible && el) {
      el.classList.remove('is-indeterminate');
      el.setAttribute('aria-valuenow', String(Math.round(value)));
      fill.style.width = value + '%';
    }
  }
}

/** Сбросить индикатор (например, операция отменена). */
export function progressEndAll() {
  count = 0;
  value = null;
  clearTimeout(timer);
  timer = 0;
  if (visible) hide();
  if (typeof document !== 'undefined' && document.body) document.body.removeAttribute('aria-busy');
}

/** Обёртка: `await withProgress('Загрузка', () => doWork())`. */
export async function withProgress(text, fn) {
  const end = progressBegin(text);
  try { return await fn(); } finally { end(); }
}
