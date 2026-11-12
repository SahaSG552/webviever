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
// Текст подсказки выбора ребра — общий для панели и вьювера: модуль чистый,
// без three.js (см. src/edgepick.js), поэтому берётся и в node-тестах.
import { pickPrompt } from '../edgepick.js';
import { createDirectoryStore } from './directory-store.js';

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
.bv-scr-pick{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:#1b2734;border-bottom:1px solid #2a2e36;color:#8fd8ff;font-size:11px}
.bv-scr-pick button{background:#2c313a;color:#dfe3e8;border:1px solid #3a4150;
  border-radius:6px;padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-pick button:hover{background:#384049;border-color:#4a5568}
.bv-scr-folder{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:#2b2417;border-bottom:1px solid #2a2e36;color:#e6c26a;font-size:11px}
.bv-scr-folder button{background:#2c313a;color:#dfe3e8;border:1px solid #3a4150;
  border-radius:6px;padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-folder button:hover{background:#384049;border-color:#4a5568}
.bv-scr-zip{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:#1b2734;border-bottom:1px solid #2a2e36;color:#8fd8ff;font-size:11px}
.bv-scr-zip button{background:#2c313a;color:#dfe3e8;border:1px solid #3a4150;
  border-radius:6px;padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-zip button:hover{background:#384049;border-color:#4a5568}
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
  const mountMode = doc.createElement('select');
  mountMode.setAttribute('aria-label', 'Режим доступа');
  const readOnlyOption = doc.createElement('option');
  readOnlyOption.value = 'read';
  readOnlyOption.textContent = 'Только чтение';
  const readWriteOption = doc.createElement('option');
  readWriteOption.value = 'readwrite';
  readWriteOption.textContent = 'Чтение и запись';
  mountMode.append(readOnlyOption, readWriteOption);
  // Режим по умолчанию — «только чтение»: подключение папки не должно её менять.
  // Выбор задаём через `selected` option'а: у `select.value` в linkedom нет сеттера.
  readOnlyOption.selected = true;
  const mountScriptsBtn = el('button', null, 'Подключить папку скриптов…');
  const mountFilesBtn = el('button', null, 'Папка (файлы)…');
  const restoreMountsBtn = el('button', null, 'Восстановить доступ');
  const zipBtn = el('button', null, 'Сохранить выгрузку (zip)');
  mountBar.append(mountPath, mountMode, mountBtn, mountScriptsBtn, mountFilesBtn, restoreMountsBtn, zipBtn);
  const mountList = el('div', 'bv-scr-mounts');
  const folderInput = doc.createElement('input');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.style.display = 'none';
  const scriptFolderInput = doc.createElement('input');
  scriptFolderInput.type = 'file';
  scriptFolderInput.multiple = true;
  scriptFolderInput.setAttribute('webkitdirectory', '');
  scriptFolderInput.style.display = 'none';

  const drop = el('div', 'bv-scr-drop');
  const logBox = el('div', 'bv-scr-log');

  // Режим выбора ребра (`GetEdge`): скрипт встал на паузу — панель показывает
  // подсказку («Укажите левую границу (параллельно Y)») и кнопку отмены.
  // Пока выбора нет — блок скрыт.
  const pickBox = el('div', 'bv-scr-pick');
  pickBox.style.display = 'none';
  const pickText = el('span', 'bv-scr-pick-text');
  const pickCancel = el('button', null, 'Отмена выбора');
  pickBox.append(pickText, pickCancel);

  // Запрос папки скриптом (`system.requestFolder`): скрипт ждёт, пока
  // пользователь подключит каталог. Показываем путь и кнопки выбора/отмены.
  const folderBox = el('div', 'bv-scr-folder');
  folderBox.style.display = 'none';
  const folderText = el('span', 'bv-scr-folder-text');
  const folderChoose = el('button', null, 'Выбрать папку…');
  const folderCancel = el('button', null, 'Отмена запроса');
  folderBox.append(folderText, folderChoose, folderCancel);

  // Ф5.4: файлы, которые скрипт записал, но которые НЕ удалось записать на диск
  // (вне подключённых папок или в папку «только чтение») — предлагаем zip.
  const zipBox = el('div', 'bv-scr-zip');
  zipBox.style.display = 'none';
  const zipText = el('span', 'bv-scr-zip-text');
  const zipSave = el('button', null, 'Скачать zip');
  const zipDismiss = el('button', null, 'Позже');
  zipBox.append(zipText, zipSave, zipDismiss);

  root.append(tools, mountBar, mountList, folderInput, scriptFolderInput, drop, pickBox, folderBox, zipBox, logBox);

  let selected = null;
  const names = [];
  const settings = (() => { try { return doc.defaultView && doc.defaultView.localStorage; } catch { return null; } })();
  const win = doc.defaultView || globalThis;
  const directoryStore = opts.directoryStore || createDirectoryStore(win.indexedDB);
  const directoryEntries = new Map();
  try {
    const savedPrefix = settings && settings.getItem('bv.scripts.mountPrefix');
    if (savedPrefix) mountPath.value = savedPrefix;
  } catch { /* localStorage необязателен */ }
  mountPath.oninput = () => { try { settings && settings.setItem('bv.scripts.mountPrefix', mountPath.value.trim()); } catch { /* storage отключён */ } };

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

  /**
   * Состояние выбора ребра из движка (`rt.onPick`): `{index, hint, axis}` —
   * скрипт ждёт клика по ребру; null — выбора нет.
   */
  function showPick(state) {
    if (!state) {
      pickBox.style.display = 'none';
      pickText.textContent = '';
      return;
    }
    pickText.textContent = 'Выбор ребра: ' + pickPrompt(state.hint, state.axis);
    pickBox.style.display = '';
  }

  pickCancel.onclick = () => {
    try {
      rt.cancelPick();
    } catch (e) {
      logLine('error', `не удалось отменить выбор: ${e && e.message}`);
    }
  };

  /**
   * Состояние запроса папки из движка (`rt.onFolder`): `{index, path, mode}` —
   * скрипт ждёт, пока пользователь подключит каталог; null — запроса нет.
   */
  let folderRequest = null;
  function showFolder(state) {
    folderRequest = state || null;
    if (!state) {
      folderBox.style.display = 'none';
      folderText.textContent = '';
      return;
    }
    folderText.textContent = `Скрипт просит папку: ${state.path}`
      + (state.mode === 'read' ? ' (только чтение)' : '');
    folderBox.style.display = '';
  }

  folderChoose.onclick = async () => {
    const req = folderRequest;
    if (!req) return;
    const w = doc.defaultView || globalThis;
    if (typeof w.showDirectoryPicker !== 'function') {
      logLine('warn', 'браузер не умеет выбирать папку — подключите её вручную в поле выше');
      return;
    }
    try {
      const mode = req.mode === 'read' ? 'read' : 'readwrite';
      const handle = await w.showDirectoryPicker({ mode });
      await rt.mounts.addFsa(req.path, handle, { writable: req.mode !== 'read' });
      await saveDirectory(req.path, handle, 'data', req.mode !== 'read');
      renderMounts();
      logLine('log', `папка подключена: ${req.path}`);
      rt.resumeFolder(true);
    } catch (e) {
      if (e && e.name === 'AbortError') { rt.resumeFolder(false); return; }
      logLine('error', `не удалось подключить папку: ${e && e.message}`);
      rt.resumeFolder(false);
    }
  };

  folderCancel.onclick = () => {
    try {
      rt.cancelFolder();
    } catch (e) {
      logLine('error', `не удалось отменить запрос папки: ${e && e.message}`);
    }
  };

  /**
   * Запись изменённых файлов на диск — по очереди (одна запись за раз).
   * Очередь нужна: запуск может инициировать запись и сам (событие «готово»),
   * и следом — ещё одну (повторный запуск), а две записи в одну папку нельзя.
   */
  let flushChain = Promise.resolve();
  /** Файлы, ожидающие выгрузки zip (вне доступных для записи папок). */
  let pendingZip = [];
  function showPendingZip(paths) {
    pendingZip = paths || [];
    if (!pendingZip.length) {
      zipBox.style.display = 'none';
      zipText.textContent = '';
      return;
    }
    zipText.textContent = `Файлов вне подключённых папок: ${pendingZip.length} — сохранить zip?`;
    zipBox.style.display = '';
  }
  function flushToDisk() {
    flushChain = flushChain.then(async () => {
      try {
        const r = await rt.flushMounts();
        showPendingZip(r && r.skipped ? r.skipped : []);
      } catch (e) {
        logLine('warn', `не удалось записать на диск: ${e && e.message}`);
      }
    });
    return flushChain;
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
      // Файлы пишутся по событию «готово» — оно приходит и при финальном
      // прогоне после выбора ребра, когда `run()` панели уже отработал.
      await flushChain;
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

  function registerMountedScripts(prefix) {
    const added = rt.addMountedScripts(prefix);
    for (const name of added) if (!names.includes(name)) names.push(name);
    if (!selected && added.length) selected = added[0];
    renderList();
    renderMounts();
    logLine('log', `скриптов найдено: ${added.length} — ${prefix}`);
    return added;
  }

  async function saveDirectory(prefix, handle, kind = 'scripts', writable = true) {
    directoryEntries.set(prefix, { prefix, handle, kind, writable });
    if (directoryStore) {
      try { await directoryStore.put({ prefix, handle, kind, writable }); }
      catch (e) { logLine('warn', `папка подключена, но доступ не удалось запомнить: ${e && e.message}`); }
    }
  }

  async function loadScriptFolder(handle) {
    const prefix = mountPath.value.trim();
    if (!prefix) throw new Error('укажите путь папки как в скриптах');
    await rt.mounts.addFsa(prefix, handle);
    try { settings && settings.setItem('bv.scripts.mountPrefix', prefix); } catch { /* storage отключён */ }
    await saveDirectory(prefix, handle, 'scripts');
    return registerMountedScripts(prefix);
  }

  async function restoreDirectories() {
    if (!directoryStore) { logLine('warn', 'восстановление папок не поддерживается этим браузером'); return 0; }
    let entries;
    try { entries = await directoryStore.list(); }
    catch (e) { logLine('error', `не удалось прочитать сохранённые папки: ${e && e.message}`); return 0; }
    let restored = 0;
    for (const entry of entries || []) {
      try {
        // Режим доступа — по сохранённому признаку; старая запись (без признака)
        // считается записываемой (папка скриптов подключается для чтения и правки).
        const writable = entry.writable !== false;
        const permissionMode = writable ? 'readwrite' : 'read';
        const permission = await entry.handle.queryPermission({ mode: permissionMode });
        const granted = permission === 'granted'
          || await entry.handle.requestPermission({ mode: permissionMode }) === 'granted';
        if (!granted) { logLine('warn', `доступ не восстановлен: ${entry.prefix}`); continue; }
        await rt.mounts.addFsa(entry.prefix, entry.handle, { writable });
        if (entry.kind === 'scripts') registerMountedScripts(entry.prefix);
        else renderMounts();
        directoryEntries.set(entry.prefix, entry);
        restored++;
      } catch (e) {
        logLine('warn', `не удалось восстановить ${entry.prefix}: ${e && e.message}`);
      }
    }
    logLine('log', `восстановлен доступ к папкам: ${restored}`);
    return restored;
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
      dropBtn.onclick = async () => {
        rt.mounts.unmount(m.prefix);
        directoryEntries.delete(m.prefix);
        try { if (directoryStore) await directoryStore.remove(m.prefix); } catch { /* уже отключено */ }
        renderMounts();
      };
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
      const writable = mountMode.value === 'readwrite';
      const mode = writable ? 'readwrite' : 'read';
      const handle = await win.showDirectoryPicker({ mode });
      await rt.mounts.addFsa(prefix, handle, { writable });
      await saveDirectory(prefix, handle, 'data', writable);
      renderMounts();
      logLine('log', `папка подключена (${writable ? 'чтение и запись' : 'только чтение'}): ${prefix}`);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      logLine('error', `не удалось подключить папку: ${e && e.message}`);
    }
  };

  mountScriptsBtn.onclick = async () => {
    const prefix = mountPath.value.trim();
    if (!prefix) { logLine('warn', 'укажите путь папки как в скриптах'); return; }
    const win = doc.defaultView || globalThis;
    if (typeof win.showDirectoryPicker !== 'function') {
      logLine('warn', 'браузер не умеет выбирать папку — выберите «Папка скриптов (файлы)…»');
      scriptFolderInput.click();
      return;
    }
    try {
      const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      await loadScriptFolder(handle);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      logLine('error', `не удалось подключить папку скриптов: ${e && e.message}`);
    }
  };

  restoreMountsBtn.onclick = restoreDirectories;
  mountFilesBtn.onclick = () => folderInput.click();
  scriptFolderInput.onchange = async () => {
    const files = Array.from(scriptFolderInput.files || []);
    scriptFolderInput.value = '';
    if (!files.length) return;
    const prefix = mountPath.value.trim() || rt.scriptDir;
    try {
      await rt.mounts.addFiles(prefix, files);
      registerMountedScripts(prefix);
    } catch (e) {
      logLine('error', `не удалось подключить папку скриптов: ${e && e.message}`);
    }
  };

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

  // Ф5.4: архив только с файлами, которые не попали на диск — уже записанное
  // на диск не дублируется.
  zipSave.onclick = async () => {
    try {
      const paths = pendingZip.slice();
      const z = await rt.outputsZip('scripts-output.zip', paths);
      if (!z.count) { logLine('warn', 'нечего выгружать'); showPendingZip([]); return; }
      download(z.bytes, z.name);
      logLine('log', `выгрузка сохранена: ${z.name} (${z.count} файлов)`);
      showPendingZip([]);
    } catch (e) {
      logLine('error', `не удалось собрать выгрузку: ${e && e.message}`);
    }
  };
  zipDismiss.onclick = () => showPendingZip([]);

  // Журнал и завершение движка → панель. `done` приходит и при resumePick(),
  // когда исходный вызов run() панели уже вернулся в состоянии suspended.
  const off = rt.on((ev) => {
    logLine(ev.kind, ev.text);
    if (ev.kind === 'done') flushToDisk();
  });
  const offPick = typeof rt.onPick === 'function' ? rt.onPick(showPick) : () => {};
  if (typeof rt.pickState === 'function') showPick(rt.pickState());
  const offFolder = typeof rt.onFolder === 'function' ? rt.onFolder(showFolder) : () => {};
  if (typeof rt.folderState === 'function') showFolder(rt.folderState());
  // Панель умеет показать запрос папки: провайдер всегда отвечает «нужен выбор» —
  // подключение каталога делает пользователь (кнопка «Выбрать папку…»).
  if (typeof rt.setFolderProvider === 'function') rt.setFolderProvider(() => null);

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
    pickBox,
    zipBox,
    folderBox,
    open() { setPanelVisible(SCRIPTS_PANEL_ID, true); },
    close() { setPanelVisible(SCRIPTS_PANEL_ID, false); },
    toggle() { setPanelVisible(SCRIPTS_PANEL_ID, !isPanelVisible(SCRIPTS_PANEL_ID)); },
    visible() { return isPanelVisible(SCRIPTS_PANEL_ID); },
    addFile: appendFile,
    loadScriptFolder,
    restoreDirectories,
    run,
    /** Дождаться всех записей на диск, инициированных событиями завершения. */
    settled() { return flushChain; },
    select(name) { selected = name; renderList(); },
    dispose() { off(); offPick(); offFolder(); root.remove(); },
  };
}
