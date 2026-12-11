import { icon } from '../ui/design/icons.js';
// src/scripts/access-editor.js — редактор параметров скрипта (доступ к ФС).
//
// Параметры скрипта — это ПАПКИ и ФАЙЛЫ, к которым скрипту нужен доступ на
// файловой системе. Например, «Фасады_мастер.js» читает заказы из
// `E:\Работа\YandexDisk\bazis_import\ORD` — без подключения этой папки скрипт
// пишет «Нет заказов: ни params-файлов, ни ORD-папок».
//
// Редактор: список подключений (путь + режим «чтение/запись»), добавление
// папки через File System Access API, удаление. Состояние — в настройках
// (./script-settings.js): выбранные пути запоминаются за скриптом.

const CSS = `
.bv-scr-acc{position:fixed;inset:0;background:var(--bv-overlay);display:flex;align-items:center;justify-content:center;z-index:1200}
/* ui-dialog: фон и центрирование делает наш слой, поведение — ui-sdk. */
.bv-scr-acc-dialog ui-dialog-backdrop{position:fixed;inset:0;background:var(--bv-overlay);z-index:1200}
.bv-scr-acc-dialog ui-dialog-content{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:transparent;z-index:1201}
.bv-scr-acc-dialog ui-dialog-content[hidden],.bv-scr-acc-dialog ui-dialog-backdrop[hidden]{display:none}
.bv-scr-acc-box{background:var(--bv-bg-panel);border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-md);color:var(--bv-ink);font:12px var(--bv-font-ui, system-ui, sans-serif);padding:10px 12px;min-width:460px;max-width:640px;max-height:70vh;overflow:auto}
.bv-scr-acc-title{font-weight:600;margin-bottom:6px}
.bv-scr-acc-hint{color:var(--bv-ink-2);margin-bottom:8px}
.bv-scr-acc-row{display:flex;align-items:center;gap:8px;padding:2px 0}
.bv-scr-acc-row b{flex:1 1 auto;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-scr-acc-row button{background:var(--bv-bg-control);color:var(--bv-ink);border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-sm);padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-acc-row select{background:var(--bv-bg-control);color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);padding:3px 5px;font:inherit}
.bv-scr-acc-row button:hover{background:var(--bv-bg-hover, #384049)}
.bv-scr-acc-tools{display:flex;gap:8px;margin-top:10px;justify-content:flex-end}
.bv-scr-acc-empty{color:var(--bv-ink-2);padding:4px 0}
.bv-scr-acc-err{color:var(--bv-danger);min-height:16px;padding:2px 0}
.bv-scr-acc-status{color:var(--bv-ink-2);min-height:16px;padding:2px 0}
.bv-scr-acc-sug{margin-bottom:8px}
.bv-scr-acc-sug button{display:inline-block;margin:2px 4px 2px 0;background:var(--bv-bg-control);color:var(--bv-accent-quiet);border:1px dashed var(--bv-line-strong);border-radius:var(--bv-r-sm);padding:2px 7px;font:11px ui-monospace,monospace;cursor:pointer;word-break:break-all}
.bv-scr-acc-sug button:hover{background:var(--bv-bg-hover, #384049);border-color:var(--bv-line-strong)}
`;

/**
 * @param {object} opts
 *   document   — документ;
 *   settings   — API настроек;
 *   scriptPath — путь скрипта (ключ параметров);
 *   onChanged  — после изменения параметров;
 *   onPickFolder — запрос папки у пользователя: `(prefix, {writable}) => Promise<{prefix, writable}|null>`
 *   defaultWritable — предложить «чтение и запись» для скрипта, который пишет
 * @returns объект редактора: {open(), close(), el}
 */
export function createAccessEditor(opts = {}) {
  const doc = opts.document || document;
  const settings = opts.settings;
  let scriptPath = opts.scriptPath;
  let defaultWritable = !!opts.defaultWritable;
  const onPickFolder = opts.onPickFolder;

  if (doc.head) {
    const st = doc.createElement('style');
    st.id = 'bv-scripts-access-style';
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

  function el(tag, cls, text) {
    const d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }

  // ui-dialog в браузере (focus trap, Escape, top layer), обычный overlay —
  // фолбэк для node/linkedom-тестов, где customElements нет.
  let useDialog = false;
  try {
    const win = doc.defaultView;
    useDialog = !!(win && win.customElements && win.customElements.get('ui-dialog'));
  } catch { useDialog = false; }
  let overlay;
  let content = null;
  if (useDialog) {
    overlay = el('ui-dialog', 'bv-scr-acc-dialog');
    const backdrop = el('ui-dialog-backdrop');
    backdrop.hidden = true;
    content = el('ui-dialog-content');
    content.hidden = true;
    content.setAttribute('initial-focus', '#bv-scr-acc-path');
    overlay.append(backdrop, content);
  } else {
    overlay = el('div', 'bv-scr-acc');
    overlay.style.display = 'none';
  }
  overlay.setAttribute('aria-hidden', 'true');
  const box = el('div', 'bv-scr-acc-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'bv-scr-acc-title');
  box.tabIndex = -1;
  const title = el('div', 'bv-scr-acc-title', 'Параметры скрипта');
  title.id = 'bv-scr-acc-title';
  const hint = el('div', 'bv-scr-acc-hint',
    'Папки и файлы, к которым скрипту нужен доступ. Они подключаются перед запуском и запоминаются.');
  const list = el('div');
  const addRow = el('div', 'bv-scr-acc-row bv-scr-acc-add');
  const pathInput = doc.createElement('input');
  pathInput.id = 'bv-scr-acc-path';
  pathInput.type = 'text';
  pathInput.placeholder = 'путь папки (E:\\…\\bazis_import)';
  pathInput.style.cssText = 'flex:1 1 auto;background:var(--bv-bg-control);color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);padding:3px 7px;font:inherit';
  const modeSel = doc.createElement('select');
  modeSel.className = 'bv-scr-acc-mode';
  modeSel.setAttribute('aria-label', 'Режим доступа');
  const modeOpts = [];
  for (const [value, label] of [['read', 'только чтение'], ['readwrite', 'чтение и запись']]) {
    const o = doc.createElement('option');
    o.value = value;
    o.textContent = label;
    modeOpts.push(o);
    modeSel.appendChild(o);
  }
  const setMode = (value) => {
    const v = value === 'readwrite' ? 'readwrite' : 'read';
    for (const o of modeOpts) o.selected = o.value === v;
    modeSel.setAttribute('data-value', v);
  };
  const getMode = () => {
    const hit = modeOpts.find((o) => o.selected);
    return hit ? hit.value : (modeSel.getAttribute('data-value') || 'read');
  };
  setMode(defaultWritable ? 'readwrite' : 'read');
  const addBtn = el('button', null, 'Выбрать папку…');
  addRow.append(pathInput, modeSel, addBtn);
  const tools = el('div', 'bv-scr-acc-tools');
  const closeBtn = el('button', null, 'Закрыть');
  // Ручной пересчёт папок скрипта (тот же путь, что перед запуском).
  const recalcBtn = el('button', null, 'Пересчитать папки');
  recalcBtn.title = 'Обойти папки скрипта и подтянуть изменения с диска';
  recalcBtn.style.display = typeof opts.onRecalc === 'function' ? '' : 'none';
  const status = el('div', 'bv-scr-acc-status');
  tools.append(recalcBtn, closeBtn);
  const errEl = el('div', 'bv-scr-acc-err');
  // Пути, найденные статическим сканом исходника (панель подставляет) —
  // клик по подсказке заполняет поле: путь обязан быть как в CONFIG скрипта.
  const sugRow = el('div', 'bv-scr-acc-sug');
  sugRow.style.display = 'none';
  box.append(title, hint, sugRow, list, addRow, errEl, status, tools);
  if (content) content.appendChild(box);
  else overlay.appendChild(box);

  function showErr(text) { errEl.textContent = String(text || ''); }
  function renderSuggestions() {
    sugRow.textContent = '';
    const list = opts.suggestions || [];
    if (!list.length) { sugRow.style.display = 'none'; return; }
    sugRow.appendChild(el('div', 'bv-scr-acc-hint', 'Пути из исходника скрипта — клик, чтобы подставить:'));
    for (const s of list) {
      const b = el('button', null, s);
      b.title = s + ' — клик: подставить в поле; при «Выбрать папку» путь копируется в буфер';
      b.onclick = () => { pathInput.value = s; showErr(''); };
      sugRow.appendChild(b);
    }
    sugRow.style.display = '';
  }

  function render() {
    list.textContent = '';
    const access = settings ? settings.paramsOf(scriptPath) : [];
    if (!access.length) {
      list.appendChild(el('div', 'bv-scr-acc-empty', 'Доступ не задан — скрипт будет работать только с подключёнными папками.'));
      return;
    }
    for (const a of access) {
      const row = el('div', 'bv-scr-acc-row');
      row.setAttribute('data-prefix', a.prefix);
      row.appendChild(el('b', null, a.prefix));
      row.appendChild(el('span', null, a.writable ? '· чтение и запись' : '· только чтение'));
      if (!a.writable && typeof onPickFolder === 'function') {
        const grant = el('button', null, 'Разрешить запись');
        grant.title = 'Заново выбрать эту папку и разрешить запись';
        grant.onclick = async () => {
          try {
            const picked = await onPickFolder(a.prefix, { writable: true, existing: true });
            if (!picked) return;
            showErr('');
            settings.addAccess(scriptPath, a.prefix, true);
            render();
            if (typeof opts.onChanged === 'function') opts.onChanged();
          } catch (e) {
            if (!(e && e.name === 'AbortError')) showErr(`не удалось разрешить запись: ${(e && e.message) || e}`);
          }
        };
        row.appendChild(grant);
      }
      const del = el('button', null, '');
      del.innerHTML = icon('close', { size: 13 });
      del.title = 'Убрать';
      del.onclick = () => {
        settings.removeAccess(scriptPath, a.prefix);
        // Размонтировать и убрать сохранённый handle (панель передаёт хук).
        if (typeof opts.onRemoveAccess === 'function') opts.onRemoveAccess(a.prefix);
        render();
        if (typeof opts.onChanged === 'function') opts.onChanged();
      };
      row.appendChild(del);
      list.appendChild(row);
    }
  }

  addBtn.onclick = async () => {
    if (typeof onPickFolder !== 'function') return;
    const prefix = String(pathInput.value || '').trim();
    if (!prefix) {
      // Браузер не сообщает настоящий путь выбранной папки, поэтому путь
      // скрипт должен получить ровно тот, что зашит в его CONFIG.
      showErr('Сначала введите путь, под которым папку ищет скрипт (как в CONFIG), затем выберите саму папку.');
      return;
    }
    // путь в буфер — проще найти папку в проводнике (жест кнопки)
    if (navigator.clipboard) navigator.clipboard.writeText(prefix).catch(() => {});
    try {
      const writable = getMode() === 'readwrite';
      const picked = await onPickFolder(prefix, { writable });
      if (!picked) return;
      showErr('');
      settings.addAccess(scriptPath, picked.prefix || prefix, picked.writable !== false);
      pathInput.value = '';
      render();
      if (typeof opts.onChanged === 'function') opts.onChanged();
    } catch (e) {
      if (!(e && e.name === 'AbortError')) showErr(`не удалось подключить: ${(e && e.message) || e}`);
    }
  };
  closeBtn.onclick = () => close();
  recalcBtn.onclick = async () => {
    if (typeof opts.onRecalc !== 'function') return;
    recalcBtn.disabled = true;
    status.textContent = 'пересчёт папок…';
    try {
      const r = await opts.onRecalc();
      status.textContent = r
        ? `изменено ${r.changed}, добавлено ${r.added}, удалено ${r.removed}`
          + (r.unchanged ? `, без изменений ${r.unchanged}` : '')
          + (r.missing ? `, без доступа ${r.missing}` : '')
        : '';
    } catch (e) {
      status.textContent = '';
      showErr(`не удалось пересчитать папки: ${(e && e.message) || e}`);
    } finally {
      recalcBtn.disabled = false;
    }
  };
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  overlay.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (useDialog || e.key !== 'Tab') return;
    // Ловушка фокуса: Tab не уходит в интерфейс под модалкой.
    const focusable = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(x => !x.disabled && x.offsetParent !== null);
    if (!focusable.length) { e.preventDefault(); box.focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  let returnFocus = null;
  function open() {
    returnFocus = doc.activeElement;
    setMode(defaultWritable ? 'readwrite' : 'read');
    renderSuggestions();
    render();
    overlay.setAttribute('aria-hidden', 'false');
    if (useDialog) {
      overlay.open = true;
      // ui-dialog сам ставит фокус по initial-focus; дублируем только если
      // селектор почему-то не сработал.
      setTimeout(() => {
        if (doc.activeElement && box.contains(doc.activeElement)) return;
        pathInput.focus();
      }, 30);
    } else {
      overlay.style.display = '';
      setTimeout(() => pathInput.focus(), 0);
    }
  }
  function close() {
    overlay.setAttribute('aria-hidden', 'true');
    if (useDialog) {
      overlay.open = false;
      returnFocus = null;
      return;
    }
    overlay.style.display = 'none';
    if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus();
    returnFocus = null;
  }

  return {
    el: overlay, open, close, render,
    get scriptPath() { return scriptPath; },
    set scriptPath(v) { scriptPath = v; },
    get suggestions() { return opts.suggestions || []; },
    set suggestions(v) { opts.suggestions = v || []; },
    get defaultWritable() { return defaultWritable; },
    set defaultWritable(v) { defaultWritable = !!v; },
  };
}