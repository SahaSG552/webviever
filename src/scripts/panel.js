// panel.js — тело панели «Скрипты» (журнал движка + запуск файлов).
//
// Панель — обычная панель вьювера (`src/panels.js`): рамку, заголовок, крестик
// и «плавающее» размещение рисует система панелей, здесь только СОДЕРЖИМОЕ.
// Регистрируется как плавающая (`addPanel(..., { float: true })`) — она нужна
// рядом со сценой и не должна занимать колонку.
//
// Что умеет: добавить `.js`-скрипты (и данные: `.bxf2`, `.json`, `.csv`,
// `.txt`) через выбор файлов или перетаскиванием, выполнить скрипт, показать живой
// журнал (`system.log`, `include`, ошибки с файлом и строкой), подключить папку
// с диска (File System Access API) и сохранить выгрузку скрипта zip-ом.

import { setPanelVisible, isPanelVisible } from '../panels.js';
import { decodeScriptBytes } from './encoding.js';

// Палитра — как у хрома самого вьювера (панели/кнопки в index.html):
// токены --rcad-* живут в СВЕТЛОЙ теме по умолчанию, а панели вьювера тёмные —
// на rcad-переменных содержимое панели выглядело бы белым пятном в тёмной рамке.
const CSS = `
.bv-scr-body{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;
  font:12px system-ui,sans-serif;color:#dfe3e8}
.bv-scr-tools{display:flex;gap:6px;align-items:center;padding:6px 8px;flex-wrap:wrap;flex:none}
.bv-scr-tools button,.bv-scr-mount button{background:#2c313a;color:#dfe3e8;border:1px solid #3a4150;
  border-radius:6px;padding:4px 9px;font:inherit;cursor:pointer}
.bv-scr-tools button:hover,.bv-scr-mount button:hover{background:#384049;border-color:#4a5568}
.bv-scr-tools input[type=file]{display:none}
.bv-scr-mount{display:flex;gap:6px;align-items:center;padding:0 8px 6px;flex-wrap:wrap;flex:none}
.bv-scr-mount input[type=text]{flex:1;min-width:120px;background:#23262d;color:#dfe3e8;
  border:1px solid #333945;border-radius:6px;padding:3px 7px;font:inherit}
.bv-scr-mounts{display:flex;flex-direction:column;gap:2px;padding:0 8px 4px;flex:none;max-height:22%;overflow:auto}
.bv-scr-mount-row{display:flex;align-items:center;gap:6px;font-size:11px;color:#8b93a1}
.bv-scr-mount-row b{color:#dfe3e8;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-scr-mount-row button{background:none;border:1px solid #3a4150;color:#8b93a1;
  border-radius:5px;padding:0 5px;cursor:pointer;font:inherit;line-height:1.4}
.bv-scr-mount-row button:hover{color:#dfe3e8;border-color:#4a5568}
.bv-scr-drop{flex:0 0 auto;max-height:30%;min-height:34px;overflow:auto;padding:4px 8px;
  border-top:1px solid #2a2e36;border-bottom:1px solid #2a2e36}
.bv-scr-drop.over{background:#1b2734}
.bv-scr-item{display:flex;align-items:center;gap:6px;padding:3px 0;cursor:pointer}
.bv-scr-item:hover{color:#fff}
.bv-scr-item.sel{color:#8fd8ff}
.bv-scr-item .bv-scr-run{margin-left:auto;font-size:11px;opacity:.75}
.bv-scr-empty{color:#8b93a1;padding:6px 0}
.bv-scr-log{flex:1 1 auto;min-height:0;overflow:auto;padding:8px;background:#14161a;
  font:11px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#b3bdcc}
.bv-scr-log div{margin:0}
.bv-scr-log .k-run{color:#8fd8ff}
.bv-scr-log .k-done{color:#7bd88f}
.bv-scr-log .k-warn{color:#e6c26a}
.bv-scr-log .k-error{color:#ff7b72}
.bv-scr-log .k-log{color:#8b93a1}
`;

let styleAdded = false;
function ensureStyle(doc) {
  if (styleAdded) return;
  styleAdded = true;
  const st = doc.createElement('style');
  st.id = 'bv-scripts-style';
  st.textContent = CSS;
  doc.head.appendChild(st);
}

const SCRIPT_EXT = /\.(js|mjs)$/i;
const DATA_EXT = /\.(bxf2|json|csv|txt|xml|config)$/i;

/** id панели в системе панелей вьювера (совпадает с data-pid). */
export const SCRIPTS_PANEL_ID = 'scripts';

/** @param {object} opts { runtime, document? } */
export function mountScriptPanel(opts = {}) {
  const doc = opts.document || document;
  const rt = opts.runtime;
  if (!rt) throw new Error('panel: нужен runtime (createScriptRuntime)');
  ensureStyle(doc);

  function el(tag, cls, text) {
    const d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }

  const root = el('div', 'bv-scr-body');

  const tools = el('div', 'bv-scr-tools');
  const pick = el('button', null, 'Добавить файлы');
  const fileInput = doc.createElement('input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.accept = '.js,.mjs,.bxf2,.json,.csv,.txt,.xml,.config';
  const runBtn = el('button', null, '▶ Выполнить');
  const clearBtn = el('button', null, 'Очистить');
  tools.append(pick, fileInput, runBtn, clearBtn);

  const mountBar = el('div', 'bv-scr-mount');
  const mountPath = doc.createElement('input');
  mountPath.type = 'text';
  mountPath.placeholder = 'путь папки как в скриптах (E:\\…\\Sudden)';
  mountPath.value = rt.scriptDir || '';
  const mountBtn = el('button', null, 'Подключить папку…');
  const mountFilesBtn = el('button', null, 'Папка (файлы)…');
  const zipBtn = el('button', null, 'Сохранить выгрузку (zip)');
  mountBar.append(mountPath, mountBtn, mountFilesBtn, zipBtn);
  const mountList = el('div', 'bv-scr-mounts');
  const folderInput = doc.createElement('input');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.style.display = 'none';

  const drop = el('div', 'bv-scr-drop');
  const logBox = el('div', 'bv-scr-log');

  root.append(tools, mountBar, mountList, folderInput, drop, logBox);

  let selected = null;
  const names = [];

  /** Значок у заголовка панели — сколько файлов загружено. */
  function updateBadge() {
    const b = doc.getElementById('badge-' + SCRIPTS_PANEL_ID);
    if (b) b.textContent = names.length ? String(names.length) : '';
  }

  function renderList() {
    drop.textContent = '';
    if (!names.length) {
      drop.appendChild(el('div', 'bv-scr-empty', 'Перетащите сюда скрипт (.js) или файл данных — или «Добавить файлы».'));
    }
    for (const name of names) {
      const row = el('div', 'bv-scr-item' + (name === selected ? ' sel' : ''));
      row.appendChild(el('span', null, SCRIPT_EXT.test(name) ? '📜' : '📄'));
      row.appendChild(el('span', null, name));
      if (SCRIPT_EXT.test(name)) row.appendChild(el('span', 'bv-scr-run', 'выполнить'));
      row.onclick = () => {
        if (SCRIPT_EXT.test(name)) { selected = name; renderList(); run(); }
        else { selected = name; renderList(); }
      };
      drop.appendChild(row);
    }
    updateBadge();
  }

  function appendFile(file) {
    const ok = SCRIPT_EXT.test(file.name) || DATA_EXT.test(file.name);
    if (!ok) { logLine('warn', `пропущен файл неизвестного типа: ${file.name}`); return; }
    // Файл читаем БАЙТАМИ: боевые скрипты Базиса записаны в ANSI (cp1251), и
    // `file.text()` (это всегда UTF-8) ломает их «Invalid or unexpected token».
    return file.arrayBuffer().then((buf) => {
      const text = decodeScriptBytes(new Uint8Array(buf));
      const path = SCRIPT_EXT.test(file.name) ? rt.addScriptFile(file.name, text) : rt.addFile(file.name, text);
      if (!names.includes(file.name)) names.push(file.name);
      if (SCRIPT_EXT.test(file.name) && !selected) selected = file.name;
      logLine('log', `загружен: ${path}`);
      renderList();
    }).catch((e) => logLine('error', `не удалось прочитать ${file.name}: ${e && e.message}`));
  }

  function logLine(kind, text) {
    const div = doc.createElement('div');
    div.className = 'k-' + kind;
    div.textContent = text;
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
  }

  async function run() {
    if (!selected) { logLine('warn', 'нет выбранного скрипта'); return; }
    try {
      await rt.refreshMounts();
    } catch (e) {
      logLine('warn', `не удалось перечитать подключённые папки: ${e && e.message}`);
    }
    const res = rt.run(selected);
    if (res && res.ok) {
      try { await rt.flushMounts(); } catch (e) { logLine('warn', `не удалось записать на диск: ${e && e.message}`); }
    }
  }

  function download(bytes, name) {
    const blob = new Blob([bytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function renderMounts() {
    mountList.textContent = '';
    for (const m of rt.mounts.list()) {
      const row = el('div', 'bv-scr-mount-row');
      row.appendChild(el('b', null, m.prefix));
      row.appendChild(el('span', null, `${m.count} файл.${m.writable ? ' · запись разрешена' : ' · только чтение'}`));
      const reload = el('button', null, '↻');
      reload.title = 'Перечитать папку';
      reload.onclick = async () => {
        try {
          await rt.refreshMounts(m.prefix);
          renderMounts();
          logLine('log', `перечитано: ${m.prefix}`);
        } catch (e) {
          logLine('error', `не удалось перечитать ${m.prefix}: ${e && e.message}`);
        }
      };
      const dropBtn = el('button', null, '×');
      dropBtn.title = 'Отключить папку';
      dropBtn.onclick = () => { rt.mounts.unmount(m.prefix); renderMounts(); };
      row.append(reload, dropBtn);
      mountList.appendChild(row);
    }
  }

  mountBtn.onclick = async () => {
    const prefix = mountPath.value.trim();
    if (!prefix) { logLine('warn', 'укажите путь папки — как он зашит в скриптах'); return; }
    const win = doc.defaultView || globalThis;
    if (typeof win.showDirectoryPicker !== 'function') {
      logLine('warn', 'браузер не умеет выбирать папку — нажмите «Папка (файлы)…»');
      folderInput.click();
      return;
    }
    try {
      const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      await rt.mounts.addFsa(prefix, handle);
      renderMounts();
      logLine('log', `папка подключена: ${prefix}`);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      logLine('error', `не удалось подключить папку: ${e && e.message}`);
    }
  };

  mountFilesBtn.onclick = () => folderInput.click();

  folderInput.onchange = async () => {
    const files = Array.from(folderInput.files || []);
    folderInput.value = '';
    if (!files.length) return;
    const prefix = mountPath.value.trim() || rt.scriptDir;
    try {
      await rt.mounts.addFiles(prefix, files);
      renderMounts();
      logLine('log', `подключено файлов: ${files.length} — ${prefix}`);
    } catch (e) {
      logLine('error', `не удалось подключить файлы: ${e && e.message}`);
    }
  };

  zipBtn.onclick = async () => {
    try {
      const z = await rt.outputsZip('scripts-output.zip');
      if (!z.count) { logLine('warn', 'скрипт ничего не записал'); return; }
      download(z.bytes, z.name);
      logLine('log', `выгрузка сохранена: ${z.name} (${z.count} файлов)`);
    } catch (e) {
      logLine('error', `не удалось собрать выгрузку: ${e && e.message}`);
    }
  };

  // журнал движка → панель (включая строки, добавленные другими вызовами run)
  const off = rt.on((ev) => logLine(ev.kind, ev.text));

  pick.onclick = () => fileInput.click();
  runBtn.onclick = run;
  clearBtn.onclick = () => { logBox.textContent = ''; rt.clearLines(); };
  fileInput.onchange = () => { for (const f of fileInput.files) appendFile(f); fileInput.value = ''; };

  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    for (const f of e.dataTransfer.files) appendFile(f);
  };

  renderList();

  return {
    /** корневой элемент — его и регистрирует система панелей вьювера */
    el: root,
    logBox,
    open() { setPanelVisible(SCRIPTS_PANEL_ID, true); },
    close() { setPanelVisible(SCRIPTS_PANEL_ID, false); },
    toggle() { setPanelVisible(SCRIPTS_PANEL_ID, !isPanelVisible(SCRIPTS_PANEL_ID)); },
    visible() { return isPanelVisible(SCRIPTS_PANEL_ID); },
    addFile: appendFile,
    run,
    select(name) { selected = name; renderList(); },
    dispose() { off(); root.remove(); },
  };
}
