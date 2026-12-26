// panel.js — панель «Скрипты»: дерево файлов, параметры, быстрый запуск, вывод.
//
// Дизайн (11.11):
//   ┌──────────────────────────────────────────────────────────────┐
//   │ [папка скриптов] [Подключить папку…] [⟳] [zip] [⭐ быстрый] │
//   ├──────────────────────────────────────────────────────────────┤
//   │ дерево папок и файлов            │   ★   │   ⚙   │   ▶      │
//   ├──────────────────────────────────────────────────────────────┤
//   │ 📁 lib                           │      │      │           │
//   │ 📄 Фасады_мастер.js              │  ☆   │  ⚙   │   ▶      │
//   ├──────────────────────────────────────────────────────────────┤
//   │ вывод выполнения скрипта                                     │
//   └──────────────────────────────────────────────────────────────┘
//
// Что умеет:
//   * дерево ВЫБРАННОЙ папки скриптов (если папка не выбрана — предлагает
//     выбрать); папки сворачиваются, файлы запускаются;
//   * ★ — избранное: панель быстрого запуска (./favorites-panel.js);
//   * ⚙ — параметры скрипта: папки/файлы, к которым нужен доступ на ФС
//     (./access-editor.js); выбранное подключается ПЕРЕД запуском и
//     запоминается;
//   * ▶ — запуск; если скрипту не хватило доступа, в выводе предлагается
//     подключить недостающую папку;
//   * всё состояние панели и быстрого запуска — в настройках
//     (./script-settings.js), поэтому переживает перезагрузку страницы.
//
// Прежние возможности сохранены: подключение папок (FSA и webkitdirectory),
// восстановление доступа, выгрузка zip, запрос ребра (GetEdge), запрос папки
// из скрипта (system.requestFolder).

import { setPanelVisible, isPanelVisible } from '../panels.js';
import { icon } from '../ui/design/icons.js';
import { decodeScriptBytes } from './encoding.js';
import { pickPrompt } from '../edgepick.js';
import { createDirectoryStore } from './directory-store.js';
import { createScriptSettings } from './script-settings.js';
import { createScriptBrowser } from './script-browser.js';
import { progressBegin } from '../ui/design/progress.js';
import { createAccessEditor } from './access-editor.js';
import { fsNeedsDetailed, filterUncovered, filterUncoveredDetailed, missingFromLogLines } from './fs-scan.js';
import { pathKey, normalizePath, parentDir } from './paths.js';
import { mountSettingsControls } from '../ui/settings-io.js';

// Палитра — как у хрома самого вьювера (панели/кнопки в index.html):
// токены --rcad-* живут в СВЕТЛОЙ теме по умолчанию, а панели вьювера тёмные.
const CSS = `
.bv-scr-body{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;
  font:12px var(--bv-font-ui, system-ui, sans-serif);color:var(--bv-ink, #dfe3e8)}
.bv-scr-tools{display:flex;gap:4px;align-items:center;padding:4px 6px;flex-wrap:wrap;flex:none}
.bv-scr-settings{display:flex;gap:4px;align-items:center;padding:2px 6px;flex-wrap:wrap;flex:none;
  border-bottom:1px solid var(--bv-line,#2a2e36)}
.bv-scr-settings-row{display:flex;gap:4px;align-items:center;flex-wrap:wrap}
.bv-scr-tools button,.bv-scr-settings button,.bv-scr-mount button,.bv-scr-miss button{display:inline-flex;align-items:center;gap:4px;background:var(--bv-bg-control, #2c313a);color:var(--bv-ink, #dfe3e8);border:1px solid var(--bv-line-strong, #3a4150);
  border-radius:var(--bv-r-sm, 6px);padding:3px 7px;font:inherit;cursor:pointer;white-space:nowrap;font-size:11px}
.bv-scr-tools button:hover,.bv-scr-settings button:hover,.bv-scr-mount button:hover,.bv-scr-miss button:hover{background:var(--bv-bg-hover, #384049);border-color:var(--bv-line-strong, #4a5568)}
.bv-scr-settings .bv-icon{width:14px;height:14px}
.bv-scr-tools button:disabled{opacity:.45;cursor:default}
.bv-scr-tools input[type=text]{flex:1 1 140px;min-width:100px;background:var(--bv-bg-control, #23262d);color:var(--bv-ink, #dfe3e8);
  border:1px solid var(--bv-line-input, #333945);border-radius:var(--bv-r-sm, 6px);padding:2px 6px;font:inherit;font-size:11px}
.bv-scr-tools input[type=file]{display:none}
.bv-scr-tools .bv-icon{width:14px;height:14px}
.bv-scr-setup{display:flex;gap:4px;align-items:center;padding:0 6px 4px;flex-wrap:wrap;flex:none}
.bv-scr-setup input,.bv-scr-setup select{background:var(--bv-bg-control, #23262d);color:var(--bv-ink, #dfe3e8);
  border:1px solid var(--bv-line-input, #333945);border-radius:var(--bv-r-sm, 6px);padding:2px 6px;font:inherit;font-size:11px}
.bv-scr-setup input[type=text]{flex:1 1 160px;min-width:120px}
.bv-scr-setup button{background:var(--bv-bg-control, #2c313a);color:var(--bv-ink, #dfe3e8);border:1px solid var(--bv-line-strong, #3a4150);
  border-radius:var(--bv-r-sm, 6px);padding:3px 7px;font:inherit;cursor:pointer;white-space:nowrap;font-size:11px}
.bv-scr-setup button:hover{background:var(--bv-bg-hover, #384049);border-color:var(--bv-line-strong, #4a5568)}
.bv-scr-mount{display:flex;flex-direction:column;gap:1px;padding:0 6px 2px;flex:none;max-height:12%;overflow:auto}
.bv-scr-mount-row{display:flex;align-items:center;gap:4px;font-size:10px;color:var(--bv-ink-2, #8b93a1);padding:1px 0}
.bv-scr-mount-row b{color:var(--bv-ink, #dfe3e8);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bv-scr-mount-row button{background:none;border:1px solid var(--bv-line-strong, #3a4150);color:var(--bv-ink-2, #8b93a1);
  border-radius:var(--bv-r-xs, 4px);padding:0 4px;cursor:pointer;font:inherit;line-height:1.3;font-size:10px}
.bv-scr-mount-row button:hover{color:var(--bv-ink, #dfe3e8);border-color:var(--bv-line-strong, #4a5568)}
.bv-scr-treewrap{flex:1 1 auto;min-height:0;overflow:auto;border-top:1px solid var(--bv-line, #2a2e36);border-bottom:1px solid var(--bv-line, #2a2e36)}
.bv-scr-empty{padding:10px;color:var(--bv-ink-2, #8b93a1);line-height:1.6}
.bv-scr-empty b{color:var(--bv-ink, #dfe3e8)}
.bv-scr-pick{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:var(--bv-accent-weak, #1b2734);border-bottom:1px solid var(--bv-line, #2a2e36);color:var(--bv-accent-quiet, #8fd8ff);font-size:11px}
.bv-scr-pick button,.bv-scr-folder button{background:var(--bv-bg-control, #2c313a);color:var(--bv-ink, #dfe3e8);border:1px solid var(--bv-line-strong, #3a4150);
  border-radius:var(--bv-r-sm, 6px);padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-pick button:hover,.bv-scr-folder button:hover{background:var(--bv-bg-hover, #384049)}
.bv-scr-folder{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:color-mix(in srgb, var(--bv-warn, #e6c26a) 12%, var(--bv-bg-panel, #1b1e24));border-bottom:1px solid var(--bv-line, #2a2e36);color:var(--bv-warn, #e6c26a);font-size:11px}
.bv-scr-perm{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:color-mix(in srgb, var(--bv-warn, #e6c26a) 12%, var(--bv-bg-panel, #1b1e24));border-bottom:1px solid var(--bv-line, #2a2e36);color:var(--bv-warn, #e6c26a);font-size:11px}
.bv-scr-perm button{background:var(--bv-bg-control, #2c313a);color:var(--bv-warn, #e6c26a);border:1px solid color-mix(in srgb, var(--bv-warn, #e6c26a) 45%, transparent);
  border-radius:var(--bv-r-sm, 6px);padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-perm button:hover{background:var(--bv-bg-hover, #384049);border-color:var(--bv-warn, #e6c26a)}
.bv-scr-zip{display:none;align-items:center;gap:8px;padding:5px 8px;flex:none;
  background:var(--bv-accent-weak, #1b2734);border-bottom:1px solid var(--bv-line, #2a2e36);color:var(--bv-accent-quiet, #8fd8ff);font-size:11px}
.bv-scr-zip button{background:var(--bv-bg-control, #2c313a);color:var(--bv-ink, #dfe3e8);border:1px solid var(--bv-line-strong, #3a4150);
  border-radius:var(--bv-r-sm, 6px);padding:3px 8px;font:inherit;cursor:pointer}
.bv-scr-miss{display:none;flex-direction:column;gap:4px;padding:5px 8px;flex:none;
  background:color-mix(in srgb, var(--bv-danger, #ff7b72) 14%, var(--bv-bg-panel, #1b1e24));border-bottom:1px solid var(--bv-line, #2a2e36);color:var(--bv-danger, #ff9d92);font-size:11px}
.bv-scr-miss-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bv-scr-miss-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bv-scr-miss-row b{font-weight:400;color:var(--bv-danger, #ff9d92);word-break:break-all;cursor:copy}
.bv-scr-log{flex:0 0 auto;max-height:34%;min-height:90px;overflow:auto;padding:8px;background:var(--bv-bg-sunken, #14161a);
  font:11px/1.5 var(--bv-font-mono, Consolas, monospace);white-space:pre-wrap;word-break:break-word;color:var(--bv-ink-2, #b3bdcc)}
.bv-scr-log div{margin:0}
.bv-scr-log .k-run{color:var(--bv-accent-quiet, #8fd8ff)}
.bv-scr-log .k-done{color:var(--bv-ok, #7bd88f)}
.bv-scr-log .k-warn{color:var(--bv-warn, #e6c26a)}
.bv-scr-log .k-error{color:var(--bv-danger, #ff7b72)}
.bv-scr-log .k-log{color:var(--bv-ink-2, #8b93a1)}

/* ── нижняя панель (кэш + лог) ── */
.bv-scr-bottom{flex:none;border-top:1px solid var(--bv-line, #2a2e36);background:var(--bv-bg-sunken, #14161a)}
.bv-scr-bottom-head{display:flex;align-items:center;gap:6px;padding:4px 8px;flex:none;
  font-size:11px;color:var(--bv-ink-2, #8b93a1);cursor:default}
.bv-scr-cache-icon{display:inline-flex;align-items:center;color:var(--bv-ink-3, #6b7381);flex:none}
.bv-scr-cache-icon .bv-icon{width:14px;height:14px}
.bv-scr-cache-status{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-family:var(--bv-font-mono, Consolas, monospace);font-size:10px}
.bv-scr-log-indicators{display:inline-flex;gap:3px;flex:none}
.bv-scr-badge{display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:14px;
  padding:0 3px;border-radius:7px;font-size:9px;font-weight:600;line-height:1}
.bv-scr-badge-error{background:var(--bv-danger, #ff7b72);color:#fff}
.bv-scr-badge-warn{background:var(--bv-warn, #e6c26a);color:#1a1a1a}
.bv-scr-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;
  background:none;border:none;color:var(--bv-ink-3, #6b7381);cursor:pointer;border-radius:var(--bv-r-xs, 4px);padding:0}
.bv-scr-icon-btn:hover{color:var(--bv-ink, #dfe3e8);background:var(--bv-bg-hover, #1b222c)}
.bv-scr-icon-btn .bv-icon{width:14px;height:14px}
.bv-scr-bottom-toggle{flex:none}
.bv-scr-bottom input[type=checkbox]{width:13px;height:13px;margin:0;cursor:pointer;flex:none}
.bv-scr-bottom-drag{height:4px;cursor:row-resize;background:transparent;flex:none;position:relative}
.bv-scr-bottom-drag:hover{background:var(--bv-line, #2a2e36)}
.bv-scr-bottom-drag::after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  width:30px;height:2px;background:var(--bv-ink-4, #3a4150);border-radius:1px;opacity:0;transition:opacity .15s}
.bv-scr-bottom-drag:hover::after{opacity:1}
.bv-scr-bottom-content{display:none;overflow:auto;max-height:400px}
.bv-scr-bottom.expanded .bv-scr-bottom-content{display:block}
.bv-scr-bottom.expanded .bv-scr-bottom-drag{display:block}
.bv-scr-bottom:not(.expanded) .bv-scr-bottom-drag{display:none}
.bv-scr-bottom .bv-scr-log{max-height:none;min-height:0;border:none;padding:6px 8px}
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

/** id панели в системе панелей вьювера (совпадает с data-pid). */
export const SCRIPTS_PANEL_ID = 'scripts';

/**
 * @param {object} opts
 *   runtime        — движок скриптов (createScriptRuntime);
 *   document       — документ (по умолчанию глобальный);
 *   settings       — настройки панелей (./script-settings.js); если нет — свои;
 *   directoryStore — хранилище DirectoryHandle (./directory-store.js);
 *   favorites      — панель быстрого запуска (./favorites-panel.js);
 * @returns объект панели
 */
export function mountScriptPanel(opts = {}) {
  const doc = opts.document || document;
  const rt = opts.runtime;
  if (!rt) throw new Error('panel: нужен runtime (createScriptRuntime)');
  ensureStyle(doc);

  const win = doc.defaultView || globalThis;
  const storage = (() => { try { return win.localStorage || null; } catch (e) { return null; } })();
  const settings = opts.settings || createScriptSettings({ storage });
  const directoryStore = opts.directoryStore || createDirectoryStore(win.indexedDB);

  function el(tag, cls, text) {
    const d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = String(text);
    return d;
  }

  const root = el('div', 'bv-scr-body');
  let pendingPermCount = 0; // папки, ожидающие жеста (requestPermission без него запрещён)

  // ── панель инструментов ────────────────────────────────────────────────
  const tools = el('div', 'bv-scr-tools');
  const mountPath = doc.createElement('input');
  mountPath.type = 'text';
  mountPath.placeholder = 'путь папки скриптов (E:\\…\\Sudden)';
  mountPath.value = settings.get().scriptDir || rt.scriptDir || '';
  // Режим доступа к ПОДКЛЮЧАЕМОЙ папке: по умолчанию — только чтение
  // (подключение папки не должно её менять); запись включается явно.
  const mountMode = doc.createElement('select');
  mountMode.setAttribute('aria-label', 'Режим доступа');
  const readOnlyOption = doc.createElement('option');
  readOnlyOption.value = 'read';
  readOnlyOption.textContent = 'Только чтение';
  const readWriteOption = doc.createElement('option');
  readWriteOption.value = 'readwrite';
  readWriteOption.textContent = 'Чтение и запись';
  mountMode.append(readOnlyOption, readWriteOption);
  readOnlyOption.selected = true;
  const mountBtn = el('button', null, 'Подключить…');
  const mountScriptsBtn = el('button', null, 'Подключить папку скриптов…');
  const refreshBtn = el('button', 'bv-scr-icon-btn');
  refreshBtn.innerHTML = icon('refresh', { size: 14 });
  refreshBtn.title = 'Перечитать папку скриптов';
  refreshBtn.setAttribute('aria-label', 'Перечитать папку скриптов');
  // «Стоп» — отмена идущего прогона (rt.cancel()). Честно: во время синхронного
  // rt.run главный поток занят и кликнуть нельзя; кнопка работает на await-точках
  // запуска (доступ/папки, паузы GetEdge/requestFolder — там свои отмены) и ставит
  // флаг, который движок проверяет на границах API (emit, обходы, доступ Model[i]).
  const stopBtn = el('button', 'bv-scr-icon-btn', '');
  stopBtn.innerHTML = icon('stop', { size: 14 });
  stopBtn.setAttribute('data-action', 'stop');
  stopBtn.disabled = true;
  stopBtn.title = 'Остановить выполняющийся скрипт и откатить его изменения. '
    + 'Срабатывает на точках проверки движка (журнал, обход панелей/отверстий/контуров); '
    + 'чистый while(true) без вызовов API не прерывается.';
  // Пути/режим/прямое монтирование — только пока папка скриптов не выбрана
  // (первичная настройка); после подключения панель — просто дерево + ⟳.
  const setupRow = el('div', 'bv-scr-setup');
  setupRow.append(mountPath, mountMode, mountBtn);
  tools.append(mountScriptsBtn, refreshBtn, stopBtn);

  // Кнопки сохранения/загрузки настроек (защита от потери при очистке кэша)
  const settingsRow = el('div', 'bv-scr-settings');
  mountSettingsControls(settingsRow);

  const mountList = el('div', 'bv-scr-mount');

  // Доступ к папкам, требующий подтверждения (нужен жест пользователя):
  // восстанавливается кнопкой — на старте requestPermission запрещён.
  const permBox = el('div', 'bv-scr-perm');
  permBox.style.display = 'none';
  const permText = el('span');
  const permBtn = el('button', null, 'Восстановить доступ');
  permBtn.onclick = () => { restoreDirectories({ gesture: true }); };
  permBox.append(permText, permBtn);
  const treeWrap = el('div', 'bv-scr-treewrap');
  const treeHint = el('div', 'bv-scr-empty');
  treeHint.style.display = 'none';

  // ── блоки состояний ────────────────────────────────────────────────────
  const pickBox = el('div', 'bv-scr-pick');
  pickBox.style.display = 'none';
  const pickText = el('span');
  const pickCancel = el('button', null, 'Отмена выбора');
  pickBox.append(pickText, pickCancel);

  const folderBox = el('div', 'bv-scr-folder');
  folderBox.style.display = 'none';
  const folderText = el('span');
  const folderChoose = el('button', null, 'Выбрать папку…');
  const folderCancel = el('button', null, 'Отмена запроса');
  folderBox.append(folderText, folderChoose, folderCancel);

  const zipBox = el('div', 'bv-scr-zip');
  zipBox.style.display = 'none';
  const zipText = el('span');
  const zipSave = el('button', null, 'Скачать zip');
  const zipDismiss = el('button', null, 'Позже');
  zipBox.append(zipText, zipSave, zipDismiss);

  // ЗАПИСЬ РЕЗУЛЬТАТА в настоящую папку: скрипт записал файлы за пределами
  // подключённых папок (например, DXF в outDir из конфига) — предложим
  // выбрать эту папку на диске, и все её файлы запишутся напрямую (ФС-мост).
  const outBox = el('div', 'bv-scr-zip');
  outBox.style.display = 'none';
  outBox.style.background = 'color-mix(in srgb, var(--bv-ok) 14%, transparent)';
  outBox.style.color = 'var(--bv-ok)';

  // «Скрипту не хватило доступа» — предлагаем подключить недостающую папку.
  const missBox = el('div', 'bv-scr-miss');
  missBox.style.display = 'none';

  // ── нижняя панель: кэш + лог (сворачиваемая, с drag-ресайзом) ──────────
  // Компактный indicator кэша, индикаторы ошибок/предупреждений,
  // кнопка очистки с иконкой, drag-ресайз высоты.
  const bottomPanel = el('div', 'bv-scr-bottom');
  const bottomHeader = el('div', 'bv-scr-bottom-head');
  const bottomContent = el('div', 'bv-scr-bottom-content');
  const bottomDrag = el('div', 'bv-scr-bottom-drag');

  // Иконка кэша + компактный статус
  const cacheIcon = el('span', 'bv-scr-cache-icon');
  cacheIcon.innerHTML = icon('folder', { size: 14 });
  cacheIcon.title = 'Локальный кэш (OPFS)';
  const cacheStatus = el('span', 'bv-scr-cache-status', '');

  // Индикаторы ошибок/предупреждений из лога
  const logIndicators = el('span', 'bv-scr-log-indicators');
  const errBadge = el('span', 'bv-scr-badge bv-scr-badge-error');
  errBadge.innerHTML = icon('close', { size: 10 });
  errBadge.style.display = 'none';
  errBadge.title = 'Ошибки в логе';
  const warnBadge = el('span', 'bv-scr-badge bv-scr-badge-warn');
  warnBadge.innerHTML = icon('help', { size: 10 });
  warnBadge.style.display = 'none';
  warnBadge.title = 'Предупреждения в логе';
  logIndicators.append(errBadge, warnBadge);

  // Кнопка очистки кэша (с иконкой и тултипом)
  const cacheClearBtn = el('button', 'bv-scr-icon-btn');
  cacheClearBtn.innerHTML = icon('trash', { size: 14 });
  cacheClearBtn.title = 'Очистить локальный кэш';
  cacheClearBtn.setAttribute('aria-label', 'Очистить кэш');

  // Чекбокс кэша (компактный)
  const cacheChk = doc.createElement('input');
  cacheChk.type = 'checkbox';
  cacheChk.checked = settings.get().cacheFolder !== false;
  cacheChk.setAttribute('aria-label', 'Кэш папки скриптов');
  cacheChk.title = 'Включить/выключить кэш папки';

  // Toggle expand/collapse
  const bottomToggle = el('button', 'bv-scr-icon-btn bv-scr-bottom-toggle');
  bottomToggle.innerHTML = icon('chevronDown', { size: 12 });
  bottomToggle.title = 'Свернуть/развернуть панель';
  bottomToggle.setAttribute('aria-label', 'Свернуть панель');
  let bottomExpanded = false;

  bottomHeader.append(cacheIcon, cacheStatus, logIndicators, cacheChk, cacheClearBtn, bottomToggle);
  const logBox = el('div', 'bv-scr-log');
  bottomContent.appendChild(logBox);
  bottomPanel.append(bottomHeader, bottomDrag, bottomContent);

  // Состояние сворачивания (по умолчанию свёрнуто)
  function setBottomExpanded(expanded) {
    bottomExpanded = expanded;
    bottomPanel.classList.toggle('expanded', expanded);
    bottomToggle.innerHTML = icon(expanded ? 'chevronDown' : 'chevronRight', { size: 12 });
    bottomToggle.title = expanded ? 'Свернуть панель' : 'Развернуть панель';
    bottomToggle.setAttribute('aria-label', expanded ? 'Свернуть панель' : 'Развернуть панель');
    try { localStorage.setItem('bv.scr.bottomExpanded', expanded ? '1' : '0'); } catch { /* ignore */ }
  }
  // Восстановление стейта
  try {
    const saved = localStorage.getItem('bv.scr.bottomExpanded');
    setBottomExpanded(saved === '1');
  } catch { setBottomExpanded(false); }
  bottomToggle.addEventListener('click', () => setBottomExpanded(!bottomExpanded));

  // Drag-ресайз высоты содержимого
  let dragStartY = 0, dragStartHeight = 0, dragging = false;
  bottomDrag.addEventListener('pointerdown', (e) => {
    dragging = true;
    dragStartY = e.clientY;
    dragStartHeight = bottomContent.offsetHeight;
    bottomDrag.setPointerCapture(e.pointerId);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  bottomDrag.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const newHeight = Math.max(60, Math.min(400, dragStartHeight + dragStartY - e.clientY));
    bottomContent.style.height = newHeight + 'px';
  });
  bottomDrag.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    bottomDrag.releasePointerCapture(e.pointerId);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    try { localStorage.setItem('bv.scr.bottomHeight', String(bottomContent.offsetHeight)); } catch { /* ignore */ }
  });
  // Восстановление высоты
  try {
    const savedH = localStorage.getItem('bv.scr.bottomHeight');
    if (savedH) bottomContent.style.height = savedH + 'px';
  } catch { /* ignore */ }

  root.append(tools, settingsRow, setupRow, mountList, permBox, treeWrap, pickBox, folderBox, zipBox, outBox, missBox, bottomPanel);

  let selected = null;
  /** Последний запущенный скрипт — к нему привязываем запомненный доступ. */
  let lastRunPath = null;
  /** Полный путь выполняющегося скрипта (для состояния кнопки «Стоп»). */
  let runningPath = null;
  /** Пользователь нажал «Стоп» до старта/во время preflight. */
  let stopRequested = false;
  const names = [];
  const directoryEntries = new Map();

  // ── журнал ─────────────────────────────────────────────────────────────
  const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();
  let logErrorCount = 0, logWarnCount = 0;
  function updateLogBadges() {
    errBadge.style.display = logErrorCount > 0 ? 'inline-flex' : 'none';
    warnBadge.style.display = logWarnCount > 0 ? 'inline-flex' : 'none';
    if (logErrorCount > 0) errBadge.textContent = String(logErrorCount);
    if (logWarnCount > 0) warnBadge.textContent = String(logWarnCount);
  }
  function logLine(kind, text) {
    if (kind === 'error') logErrorCount++;
    else if (kind === 'warn') logWarnCount++;
    updateLogBadges();
    const div = doc.createElement('div');
    div.className = 'k-' + kind;
    div.textContent = String(text);
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
  }
  /** Уведомить хост (панель быстрого запуска) о смене состава загруженных скриптов. */
  function notifyState() {
    try { if (typeof opts.onStateChange === 'function') opts.onStateChange(); } catch (e) { /* не обязана */ }
  }
  /** Загружен ли скрипт (папка смонтирована / файл добавлен и читается). */
  function isLoaded(path) {
    return !!(rt.hasScript && rt.hasScript(path));
  }

  // ── дерево файлов ──────────────────────────────────────────────────────
  const browser = createScriptBrowser({
    document: doc,
    isStarred: (rel) => settings.get().favorites.some((f) => f.path === scriptPathOf(rel)),
    onStar: (rel) => {
      const path = scriptPathOf(rel);
      if (settings.get().favorites.some((f) => f.path === path)) {
        settings.removeFavorite(path);
        logLine('log', `убрано из быстрого запуска: ${rel}`);
      } else {
        settings.addFavorite(path, rel);
        logLine('log', `добавлено в быстрый запуск: ${rel}`);
      }
      browser.refresh();
    },
    onParams: (rel) => openParams(scriptPathOf(rel)),
    onRun: (rel) => { runScript(scriptPathOf(rel)); },
    onStop: (rel) => stopScript(scriptPathOf(rel)),
    isRunning: (rel) => runningPath === scriptPathOf(rel),
    hasParams: (rel) => (settings.paramsOf(scriptPathOf(rel)) || []).length > 0,
  });
  treeWrap.appendChild(browser.el);
  treeWrap.appendChild(treeHint);

  /** Префикс папки скриптов (из настроек или подключённой папки «scripts»). */
  function scriptPrefix() {
    const s = settings.get();
    if (s.scriptDir) return s.scriptDir;
    const mounted = rt.mounts.list().find((m) => m.kind === 'scripts');
    return mounted ? mounted.prefix : (rt.scriptDir || '');
  }

  /** Полный путь скрипта (префикс + относительный путь). */
  let setupEditMode = false; // пользователь правит путь папки скриптов

  function scriptPathOf(rel) {
    const prefix = scriptPrefix();
    if (!prefix) return String(rel);
    return `${prefix.replace(/\/+$/, '')}/${String(rel).replace(/^\/+/, '')}`;
  }

  /** Перерисовать дерево по подключённой папке скриптов. */
  function refreshTree() {
    const prefix = scriptPrefix();
    // Тултип кнопки выбора папки — показывает текущую подключённую папку
    if (prefix) {
      mountScriptsBtn.title = 'Текущая папка: ' + prefix + '\nКлик — сменить папку';
      mountScriptsBtn.setAttribute('aria-label', 'Сменить папку скриптов, текущая: ' + prefix);
    } else {
      mountScriptsBtn.title = 'Подключить папку скриптов';
      mountScriptsBtn.setAttribute('aria-label', 'Подключить папку скриптов');
    }
    setupRow.style.display = (prefix && !setupEditMode) ? 'none' : '';
    if (!prefix) {
      browser.setFiles([]);
      browser.el.style.display = 'none';
      treeHint.textContent = '';
      treeHint.appendChild(el('b', null, 'Папка скриптов не выбрана. '));
      treeHint.appendChild(doc.createTextNode('Подключите папку с скриптами — и здесь появится дерево файлов.'));
      const btn = el('button', null, 'Выбрать папку скриптов…');
      btn.onclick = () => chooseScriptFolder();
      treeHint.appendChild(doc.createElement('br'));
      treeHint.appendChild(btn);
      treeHint.style.display = '';
      return;
    }
    browser.el.style.display = '';
    const files = rt.mounts.files(prefix).map((f) => f.rel);
    const manual = [...rt.scripts()];
    if (!files.length && !manual.length) {
      // Пустое дерево при выбранной папке — почти всегда неподтверждённое
      // разрешение после перезагрузки страницы (плашка выше), либо в папке
      // нет .js/.mjs. Оставляем пустую таблицу, но объясняем — иначе это
      // выглядит как «не работает».
      treeHint.style.display = '';
      treeHint.textContent = '';
      treeHint.appendChild(doc.createTextNode('Дерево пусто: доступ к папке ' + prefix
        + ' не подтверждён — или в ней нет .js/.mjs файлов.'));
      treeHint.appendChild(doc.createElement('br'));
      if (pendingPermCount) {
        const btn = el('button', null, 'Восстановить доступ');
        btn.onclick = () => restoreDirectories({ gesture: true });
        treeHint.appendChild(btn);
        treeHint.appendChild(doc.createTextNode(' '));
      }
      const reBtn = el('button', null, 'Выбрать папку заново…');
      reBtn.onclick = () => chooseScriptFolder();
      treeHint.appendChild(reBtn);
      return;
    }
    treeHint.style.display = 'none';
    // Скрипты, загруженные вручную (кнопка «Добавить файл…»), тоже видны.
    for (const name of rt.scripts()) {
      if (!files.includes(name)) files.push(name);
    }
    browser.setFiles(files.map((rel) => ({ rel })));
  }

  // ── подключение папок ──────────────────────────────────────────────────
  async function saveDirectory(prefix, handle, kind = 'scripts', writable = true) {
    directoryEntries.set(prefix, { prefix, handle, kind, writable });
    if (directoryStore) {
      try { await directoryStore.put({ prefix, handle, kind, writable }); }
      catch (e) { logLine('warn', `папка подключена, но доступ не удалось запомнить: ${e && e.message}`); }
    }
    settings.rememberMount(prefix, writable, kind);
  }

  async function mountFolder(prefix, handle, writable) {
    await rt.mounts.addFsa(prefix, handle, { writable });
    await saveDirectory(prefix, handle, 'data', writable);
    renderMounts();
  }

  /** Выбор папки через File System Access API (или webkitdirectory).
   *  Отмена пользователя — null без шума; ЛЮБАЯ другая ошибка (SecurityError
   *  у встроенного браузера, not focused, лимиты) — в журнал: «кнопка не
   *  срабатывает» без причины не остаётся. */
  async function pickFolderHandle(mode) {
    if (typeof win.showDirectoryPicker !== 'function') {
      logLine('error', 'диалог выбора папки недоступен: браузер не поддерживает showDirectoryPicker (нужен Chrome/Edge, страница — не во фрейме)');
      return null;
    }
    try {
      return await win.showDirectoryPicker({ mode });
    } catch (e) {
      if (e && e.name === 'AbortError') return null; // пользователь отменил
      logLine('error', `диалог выбора папки не открылся: ${(e && (e.name + ': ' + e.message)) || e}`);
      return null;
    }
  }

  function registerMountedScripts(prefix) {
    const added = rt.addMountedScripts(prefix);
    for (const name of added) if (!names.includes(name)) names.push(name);
    if (!selected && added.length) selected = added[0];
    logLine('log', `скриптов найдено: ${added.length} — ${prefix}`);
    notifyState();
    return added;
  }

  /** Подключить (сменить) папку скриптов: размонтируем прежний префикс,
   *  монтируем выбранную папку под вводным путём. Прежнее подключение
   *  забывается ПОЛНОСТЬЮ (runtime-монтаж, handle в IndexedDB, настройки) —
   *  иначе при перезагрузке страницы «воскресала» старая папка. */
  function prevScriptMounts(targetPrefix) {
    return rt.mounts.list().filter((m) => {
      if (m.prefix.toLowerCase() === String(targetPrefix || '').toLowerCase()) return false;
      if ((directoryEntries.get(m.prefix) || {}).kind === 'scripts') return true;
      const d = settings ? settings.get().scriptDir : '';
      return !!d && pathKey(m.prefix) === pathKey(d);
    });
  }

  /** Полное отключение прежней папки скриптов (снятый mount, handle, настройки). */
  async function unmountScriptFolder(prev) {
    if (rt.removeMountedScripts) rt.removeMountedScripts(prev.prefix);
    rt.mounts.unmount(prev.prefix);
    directoryEntries.delete(prev.prefix);
    settings.forgetMount(prev.prefix);
    await forgetDirectory(prev.prefix);
    notifyState();
  }

  async function loadScriptFolder(handle, writable) {
    const mode = writable !== false;   // восстановление формирует свой writable; прямой клик — из mountMode
    const prefix = mountPath.value.trim();
    if (!prefix) throw new Error('укажите путь папки как в скриптах');
    for (const prev of prevScriptMounts(prefix)) await unmountScriptFolder(prev);
    await rt.mounts.addFsa(prefix, handle, { writable: mode });
    settings.setScriptDir(prefix);
    mountPath.value = prefix;
    await saveDirectory(prefix, handle, 'scripts', mode);
    logLine('log', `папка скриптов: ${mode ? 'чтение и запись' : 'только чтение'}`);
    logLine('warn', 'подключение папки = доверие её коду: скрипты из неё исполняются как локальные (доступ к файлам, модели вьюера)');
    registerMountedScripts(prefix);
    refreshTree();
    renderMounts();
    return prefix;
  }

  /**
   * Подключить папку скриптов БЕЗ File System Access API — тот же путь, что
   * проходит пользователь («Подключить папку скриптов»), но файлы приходят
   * готовым списком: агент/мост читает папку на стороне хоста (браузерный
   * пикер агенту недоступен). Файлы заворачиваются в псевдо-File и идут через
   * rt.mounts.addFiles — работает весь конвейер подключения (refresh,
   * префиксы, resolveMissing), а не прямая засылка в виртуальную ФС.
   * Доступа на запись нет (handle отсутствует) — как папка «только чтение».
   * @param {string} prefix настоящий путь папки (как в скриптах)
   * @param {{rel:string, bytes:Uint8Array}[]} entries файлы папки
   */
  async function loadScriptFolderHost(prefix, entries) {
    const p = String(prefix || '').trim();
    if (!p) throw new Error('укажите путь папки как в скриптах');
    const prevs = prevScriptMounts(p);
    const folderName = p.replace(/\\/g, '/').split('/').filter(Boolean).pop();
    const files = (entries || []).map((e) => {
      const rel = String(e.rel || '').replace(/\\/g, '/');
      return {
        name: rel.split('/').pop(),
        webkitRelativePath: folderName + '/' + rel,
        arrayBuffer: async () => (e.bytes instanceof ArrayBuffer ? e.bytes : e.bytes.buffer.slice(e.bytes.byteOffset, e.bytes.byteOffset + e.bytes.byteLength)),
      };
    });
    for (const prev of prevs) await unmountScriptFolder(prev);
    await rt.mounts.addFiles(p, files);
    settings.setScriptDir(p);
    mountPath.value = p;
    registerMountedScripts(p);
    refreshTree();
    renderMounts();
    return { prefix: p, mounts: rt.mounts.list() };
  }

  /**
   * Подключить папку, не падая из-за отдельных недоступных элементов:
   * Chromium бросает `NotFoundError`, если файл исчез между выбором папки и
   * чтением. Обход в mount.js такой элемент пропускает, но если папка не
   * читается совсем — показываем понятное сообщение, а не сырое исключение.
   */
  async function mountSafely(prefix, handle, writable, kind) {
    try {
      await rt.mounts.addFsa(prefix, handle, { writable });
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (e && (e.name === 'NotFoundError' || /could not be found/i.test(msg))) {
        logLine('warn', `часть файлов папки недоступна (${msg}) — подключаем то, что прочиталось`);
      } else {
        throw e;
      }
    }
    await saveDirectory(prefix, handle, kind || 'data', writable);
    renderMounts();
  }

  async function chooseScriptFolder() {
    const prefix = mountPath.value.trim();
    if (!prefix) { logLine('warn', 'укажите путь папки как в скриптах'); return; }
    // режим из селектора (honored, не игнорируем): read → handle тоже read
    const writable = mountMode.value === 'readwrite';
    const handle = await pickFolderHandle(writable ? 'readwrite' : 'read');
    if (!handle) return; // отмена пользователя — без шума (а не «браузер не умеет»)
    try {
      setupEditMode = false;
      await loadScriptFolder(handle, writable);
      logLine('log', `папка скриптов подключена: ${prefix}`);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      const msg = e && e.message ? e.message : String(e);
      logLine('error', `не удалось подключить папку скриптов: ${msg}`);
      logLine('log', 'проверьте путь в поле — он должен совпадать с путём папки как в скриптах');
    }
  }

  /** Восстановление доступа к сохранённым папкам (нужен жест пользователя).
   *  Последовательное (цепочкой), чтобы старт-восстановление и явный вызов
   *  не спрашивали разрешение дважды. */
  let restoreChain = Promise.resolve();
  // pendingPermCount объявлен выше (refreshTree зовётся при инициализации)
  function restoreDirectories(opts) {
    restoreChain = restoreChain.then(() => doRestoreDirectories(opts));
    return restoreChain;
  }
  async function doRestoreDirectories(opts) {
    pendingPermCount = 0;
    if (!directoryStore) return 0;
    // Разрешение запрашивается только при жесте пользователя: кнопка
    // «Восстановить доступ» передаёт {gesture:true}, либо navigator.userActivation
    // активен (реальный клик). На старте — только queryPermission.
    const mayRequest = !!(opts && opts.gesture)
      || (typeof navigator !== 'undefined' && !!navigator.userActivation?.isActive);
    let entries;
    try { entries = await directoryStore.list(); }
    catch (e) { logLine('error', `не удалось прочитать сохранённые папки: ${e && e.message}`); return 0; }
    console.log('[scripts] doRestoreDirectories: entries found:', entries ? entries.length : 0, entries);
    if (!entries || !entries.length) return 0;
    let restored = 0;
    const declared = declaredAccessPrefixes();
    for (const entry of entries || []) {
      console.log('[scripts] processing entry:', entry.prefix, 'kind:', entry.kind, 'writable:', entry.writable);
      // Data-папка (доступ скрипта) восстанавливается только если она всё ещё
      // заявлена в параметрах: отозванный доступ не должен воскресать при
      // перезагрузке страницы. Устаревшие записи подчищаем.
      if (entry.kind !== 'scripts' && !declared.has(pathKey(entry.prefix))) {
        Promise.resolve(directoryStore.remove(entry.prefix)).catch(() => {});
        continue;
      }
      // Папок скриптов — не более одной: сохранённый handle, чей префикс
      // разошёлся с настройками («сменить папку»), протух — подчищаем.
      if (entry.kind === 'scripts') {
        const cur = settings.get().scriptDir;
        if (cur && pathKey(cur) !== pathKey(entry.prefix)) {
          await forgetDirectory(entry.prefix);      // остаток «сменить папку» — подчищаем
          continue;
        }
        if (!cur) settings.setScriptDir(entry.prefix); // в настройках пусто — принимаем эту папку
      }
      // Уже подключено (тем же restoreDirectories ранее) — не трогаем,
      // но запоминаем запись: без неё панель не знает, что это ПАПКА
      // СКРИПТОВ (не рендерится в списке и не смещается при смене папки).
      if (rt.mounts.list().some((m) => m.prefix.toLowerCase() === String(entry.prefix).toLowerCase())) {
        directoryEntries.set(entry.prefix, entry);
        continue;
      }
      try {
        const writable = entry.writable !== false;
        const permissionMode = writable ? 'readwrite' : 'read';
        const permission = await entry.handle.queryPermission({ mode: permissionMode });
        // requestPermission без жеста пользователя запрещён («User activation
        // is required») — на старте в лог падала ошибка. Просим разрешение
        // только при активном жесте; иначе папка ждёт кнопки
        // «Восстановить доступ» (панель показывает её, пока есть такие).
        let granted = permission === 'granted';
        console.log('[scripts] permission check:', entry.prefix, 'permission:', permission, 'mayRequest:', mayRequest, 'granted:', granted);
        if (!granted && !mayRequest) {
          pendingPermCount++;
          logLine('warn', `доступ требует подтверждения: ${entry.prefix} — нажмите «Восстановить доступ»`);
          continue;
        }
        granted = granted
          || await entry.handle.requestPermission({ mode: permissionMode }) === 'granted';
        if (!granted) { logLine('warn', `доступ не восстановлен: ${entry.prefix}`); continue; }
        // lazy: список файлов сразу из кэша OPFS/IDB (без обхода диска —
        // обход и докачка байт в VFS уйдут перед запуском скрипта / по ⟳)
        await rt.mounts.addFsa(entry.prefix, entry.handle, { writable, lazy: true });
        if (entry.kind === 'scripts') {
          settings.setScriptDir(entry.prefix);
          registerMountedScripts(entry.prefix);
        }
        directoryEntries.set(entry.prefix, entry);
        settings.rememberMount(entry.prefix, writable, entry.kind);
        restored++;
      } catch (e) {
        logLine('warn', `не удалось восстановить ${entry.prefix}: ${e && e.message}`);
      }
    }
    if (pendingPermCount) logLine('log', 'подтвердите доступ — нажмите «Восстановить доступ» в панели');
    renderPermBox();
    logLine('log', `восстановлен доступ к папкам: ${restored}`);
    console.log('[scripts] doRestoreDirectories completed: restored=', restored, 'pendingPermCount=', pendingPermCount);
    refreshTree();
    renderMounts();
    notifyState();
    return restored;
  }

  /** Кнопка подтверждения доступа: видна, пока есть папки, ожидающие жеста. */
  function renderPermBox() {
    if (!pendingPermCount) { permBox.style.display = 'none'; return; }
    permText.textContent = `Доступ к ${pendingPermCount} папк${pendingPermCount === 1 ? 'е' : 'ам'} требует подтверждения`;
    permBox.style.display = 'flex';
  }

  /** Префиксы доступа, заявленные в параметрах хотя бы одного скрипта. */
  function declaredAccessPrefixes() {
    const out = new Set();
    try {
      const sp = settings.get().scriptParams || {};
      for (const k of Object.keys(sp)) for (const a of (sp[k].access || [])) out.add(pathKey(a.prefix));
    } catch (e) { /* нет настроек */ }
    return out;
  }

  /** Убрать из directoryStore ВСЕ варианты строки префикса ('E:\\x', 'E:/x',
   *  с хвостом '/' и без): IndexedDB ключ — сырая строка, точечный remove по
   *  не совпавшему варианту ничего не удаляет, и монтирование воскресает
   *  при восстановлении на старте. */
  async function forgetDirectory(prefix) {
    if (!directoryStore) return;
    try {
      const k = pathKey(prefix);
      for (const entry of await directoryStore.list()) {
        if (pathKey(entry.prefix) === k) await directoryStore.remove(entry.prefix);
      }
    } catch (e) { logLine('warn', `не удалось забыть сохранённую папку: ${e && e.message}`); }
  }

  function renderMounts() {
    mountList.textContent = '';
    // Здесь только папка скриптов. Доступы конкретных скриптов — в ⚙ скрипта.
    // «Папка скриптов» — покезпеченному префиксу настроек (это первоисточник):
    // в directoryEntries запись может отсутствовать (восстановили до панели).
    const scriptKey = pathKey(settings.get().scriptDir || '');
    for (const m of rt.mounts.list()) {
      const entry = directoryEntries.get(m.prefix) || {};
      const kind = entry.kind || (pathKey(m.prefix) === scriptKey ? 'scripts' : m.kind);
      if (kind !== 'scripts') continue;
      const row = el('div', 'bv-scr-mount-row');
      row.setAttribute('data-prefix', m.prefix);
      row.appendChild(el('b', null, m.prefix));
      row.appendChild(el('span', null, `${m.count} файл.${m.writable ? ' · запись разрешена' : ' · только чтение'}`));
      const reload = el('button', null, '');
      reload.innerHTML = icon('refresh', { size: 13 });
      reload.title = 'Перечитать папку';
      reload.setAttribute('aria-label', 'Перечитать папку');
      reload.onclick = async () => {
        try {
          await rt.refreshMounts(m.prefix);
          refreshTree();
          renderMounts();
          logLine('log', `перечитано: ${m.prefix}`);
        } catch (e) {
          logLine('error', `не удалось перечитать ${m.prefix}: ${e && e.message}`);
        }
      };
      const dropBtn = el('button', null, '');
      dropBtn.innerHTML = icon('close', { size: 13 });
      dropBtn.title = 'Отозвать доступ';
      dropBtn.onclick = () => {
        rt.mounts.unmount(m.prefix);
        directoryEntries.delete(m.prefix);
        settings.forgetMount(m.prefix);
        forgetDirectory(m.prefix);
        refreshTree();
        renderMounts();
        notifyState();
      };
      row.append(reload, dropBtn);
      mountList.appendChild(row);
    }
  }

  // ── параметры скрипта (доступ к ФС) ───────────────────────────────────
  let editor = null;
  function openParams(scriptPath) {
    if (!editor) {
      editor = createAccessEditor({
        document: doc,
        settings,
        scriptPath,
        onChanged: () => { renderMounts(); try { browser.refresh(); } catch (e) { /* дерево ещё не готово */ } },
        onRemoveAccess: (prefix) => {
          // Отзыв доступа — вместе с монтированием и сохранённым handle
          // (все варианты строки префикса, иначе handle воскреснет на старте).
          rt.mounts.unmount(prefix);
          directoryEntries.delete(prefix);
          settings.forgetMount(prefix);
          forgetDirectory(prefix);
          renderMounts();
          notifyState();
          try { browser.refresh(); } catch (e) { /* дерево ещё не готово */ }
        },
        onPickFolder: async (prefix, pickOpts = {}) => {
          const p = String(prefix || '').trim();
          if (!p) { logLine('warn', 'укажите путь папки в параметрах'); return null; }
          const writable = pickOpts.writable === true;
          const handle = await pickFolderHandle(writable ? 'readwrite' : 'read');
          if (!handle) return null;
          await mountFolder(p, handle, writable);
          return { prefix: p, writable };
        },
        // Ручной пересчёт папок скрипта — тот же путь, что перед запуском.
        onRecalc: async () => recalcFolders(scriptFolders(scriptPath)),
      });
      doc.body.appendChild(editor.el);
    }
    editor.scriptPath = scriptPath;
    // Пути, которые скан исходника считает нужными (ещё не подключены) —
    // подставляются кликом, набирать вручную не нужно. Если скрипт пишет,
    // редактор сразу предлагает «чтение и запись», а не read-only.
    try {
      const detailed = fsNeedsDetailed(rt.sourceOf(scriptPath).text);
      const covered = [
        ...rt.mounts.list().map((m) => m.prefix),
        ...settings.paramsOf(scriptPath).map((a) => a.prefix),
      ];
      editor.suggestions = filterUncovered(detailed.map((x) => x.path), covered).slice(0, 6);
      const writeCovered = [
        ...rt.mounts.list().filter((m) => m.writable).map((m) => m.prefix),
        ...settings.paramsOf(scriptPath).filter((a) => a.writable).map((a) => a.prefix),
      ];
      editor.defaultWritable = filterUncovered(
        detailed.filter((x) => x.writable).map((x) => x.path), writeCovered).length > 0;
    } catch (e) { editor.suggestions = []; editor.defaultWritable = false; }
    editor.open();
  }

  /** Подключить все папки, которые скрипту объявлены как доступные. */
  async function ensureAccess(scriptPath) {
    const access = settings.paramsOf(scriptPath);
    for (const a of access) {
      const mounted = rt.mounts.list().find((m) => m.prefix.toLowerCase() === a.prefix.toLowerCase());
      // Для write-потребности read-only монтирование НЕ считается покрытием:
      // иначе сохранённая когда-то папка «только чтение» тихо ломает запись.
      if (mounted && (!a.writable || mounted.writable)) continue;
      if (mounted && a.writable) logLine('log', `для ${a.prefix} нужен доступ на запись — запрашиваем заново`);
      // 1) сохранённый handle (разрешение уже могло быть выдано ранее)
      if (directoryStore) {
        try {
          const entry = await directoryStore.get(a.prefix);
          if (entry && entry.handle) {
            const permission = await entry.handle.queryPermission({ mode: a.writable ? 'readwrite' : 'read' });
            if (permission === 'granted') {
              await rt.mounts.addFsa(a.prefix, entry.handle, { writable: a.writable });
              renderMounts();
              logLine('log', `доступ восстановлен: ${a.prefix}`);
              continue;
            }
          }
        } catch (e) { /* хранилище недоступно — спросим пользователя */ }
      }
      // 2) спросить пользователя (жест мыши) и запомнить
      try {
        const handle = await pickFolderHandle(a.writable ? 'readwrite' : 'read');
        if (!handle) { logLine('warn', `нет доступа к ${a.prefix} — скрипт будет работать без неё`); continue; }
        await mountFolder(a.prefix, handle, a.writable);
        logLine('log', `папка подключена: ${a.prefix}`);
      } catch (e) {
        if (e && e.name === 'AbortError') { logLine('warn', `доступ к ${a.prefix} не выдан`); continue; }
        logLine('error', `не удалось подключить ${a.prefix}: ${e && e.message}`);
      }
    }
  }

  // ── пересчёт папок скрипта ────────────────────────────────────────────
  /** Папки, нужные скрипту: папка самого скрипта + его параметры доступа. */
  function scriptFolders(scriptPath) {
    const out = [];
    const seen = new Set();
    const add = (p) => {
      if (!p) return;
      const k = pathKey(p);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(p);
    };
    add(parentDir(scriptPath));
    for (const a of settings.paramsOf(scriptPath)) add(a.prefix);
    return out;
  }

  /**
   * Инкрементально пересчитать папки: обход метаданных + чтение ТОЛЬКО
   * изменившихся/новых файлов (mount.js + folder-snapshot.js). Ждём полностью —
   * скрипт обязан видеть актуальные данные. Папка без выданного доступа —
   * понятная строка в журнал, а не падение.
   */
  async function recalcFolders(prefixes) {
    const total = { changed: 0, added: 0, removed: 0, unchanged: 0, folders: 0, missing: 0 };
    for (const p of prefixes) {
      if (!rt.mounts.covers(p)) {
        total.missing++;
        logLine('warn', `нет доступа к папке ${p} — скрипт не увидит её содержимое (подключите её в параметрах скрипта)`);
        continue;
      }
      try {
        const rep = await rt.refreshMounts(p, { maxAge: 0 });
        for (const r of rep || []) {
          if (!r) continue;
          total.folders++;
          total.changed += r.changed || 0;
          total.added += r.added || 0;
          total.removed += r.removed || 0;
          total.unchanged += r.unchanged || 0;
        }
      } catch (e) {
        logLine('warn', `не удалось пересчитать папку ${p}: ${e && e.message}`);
      }
    }
    logLine('log', `папки пересчитаны: изменено ${total.changed}, добавлено ${total.added}, удалено ${total.removed}`
      + (total.unchanged ? `, без изменений ${total.unchanged}` : '')
      + (total.missing ? `, без доступа ${total.missing}` : ''));
    return total;
  }

  // ── недостающий доступ (статика по исходнику + alert-ы прогона) ────────
  // Пути из строк лога — общая логика в ./fs-scan.js (учитывает ПРОБЕЛЫ
  // в имени папки, источники ошибок, повторы слешей).
  const missingFromLines = missingFromLogLines;
  /** Недостающие папки по исходнику скрипта: пути ФС, не покрытые
   *  реально смонтированными папками (./fs-scan.js). */
  function preRunNeeds(scriptPath) {
    let src = '';
    try { src = (rt.sourceOf(scriptPath) || {}).text || ''; } catch (e) { src = ''; }
    if (!src) return [];
    // Только реально смонтированные папки: запись в параметрах без
    // выданного разрешения не даёт скрипту доступа. Read-only монтирование
    // не покрывает write-потребность.
    return filterUncoveredDetailed(fsNeedsDetailed(src), rt.mounts.list());
  }
  function showMissing(paths, allowRun = false) {
    const items = [];
    const seen = new Set();
    for (const raw of (paths || [])) {
      if (!raw) continue;
      const need = typeof raw === 'string' ? { path: raw, writable: true } : raw;
      if (!need.path || seen.has(need.path)) continue;
      seen.add(need.path);
      items.push({ path: need.path, writable: !!need.writable });
    }
    const list = filterUncoveredDetailed(items, rt.mounts.list());
    if (!list.length) return;
    missBox.textContent = '';
    const title = el('div', 'bv-scr-miss-head', 'Скрипту нужны эти папки — выберите их на диске:');
    missBox.appendChild(title);
    if (allowRun && lastRunPath) {
      const runAnyway = el('button', null, 'Запустить без доступа');
      runAnyway.title = 'Продолжить без подключения — точный путь скрипт может сообщить сам';
      runAnyway.onclick = () => {
        missBox.style.display = 'none';
        runScript(lastRunPath, { force: true });
      };
      title.appendChild(doc.createTextNode(' '));
      title.appendChild(runAnyway);
    }
    for (const need of list) {
      const p = need.path;
      const writable = need.writable !== false;
      const row = el('div', 'bv-scr-miss-row');
      row.setAttribute('data-prefix', p);
      const bp = el('b', null, p);
      bp.title = p + ' — клик: скопировать путь';  // длинный путь целиком — в подсказке
      bp.onclick = () => {
        if (navigator.clipboard) navigator.clipboard.writeText(p).catch(() => {});
        logLine('log', 'путь скопирован: ' + p);
      };
      row.appendChild(bp);
      const btn = el('button', null, 'Подключить…');
      btn.title = writable ? 'Нужен доступ на запись' : 'Нужен доступ на чтение';
      btn.onclick = async () => {
        try {
          // путь в буфер — проще найти папку в проводнике (жест кнопки)
          if (navigator.clipboard) navigator.clipboard.writeText(p).catch(() => {});
          // Режим — из статического скана: read-only нужен только читающим
          // скриптам, пишущим сразу даём запись.
          const handle = await pickFolderHandle(writable ? 'readwrite' : 'read');
          if (!handle) return;
          await mountFolder(p, handle, writable);
          // Запоминаем папку в параметрах СКРИПТА — в следующий раз доступ
          // восстановится автоматически (путь в настройках + handle в IndexedDB).
          if (lastRunPath) {
            settings.addAccess(lastRunPath, p, writable);
            logLine('log', `доступ к ${p} запомнен в параметрах скрипта`);
          }
          const left = filterUncoveredDetailed(items, rt.mounts.list());
          if (left.length) showMissing(left, allowRun);
          else {
            missBox.style.display = 'none';
            // Запускаем только когда подключены ВСЕ недостающие папки.
            // force: статический скан мог показать и родителя подключённой
            // папки (корень конфига) — повторно не блокируем.
            if (lastRunPath) await runScript(lastRunPath, { force: true });
          }
        } catch (e) {
          if (!(e && e.name === 'AbortError')) logLine('error', `не удалось подключить ${p}: ${(e && e.message) || e}`);
        }
      };
      row.appendChild(btn);
      missBox.appendChild(row);
    }
    missBox.style.display = 'flex';
  }

  /** Добавить файл скрипта вручную (загрузка файла/перетаскивание). */
  async function addFile(file) {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const text = decodeScriptBytes(buf);
      const path = rt.addScriptFile(file.name, text);
      if (!names.includes(file.name)) names.push(file.name);
      selected = file.name;
      logLine('log', `загружен: ${path}`);
      refreshTree();
      return path;
    } catch (e) {
      logLine('error', `не удалось прочитать ${file && file.name}: ${e && e.message}`);
      return null;
    }
  }

  // ── запись результата в настоящую папку ─────────────────────────────────
  /** Общая папка группы путей: самый длинный общий каталог (по сегментам). */
  function commonDirOf(paths) {
    const segs = (paths || []).map((p) => {
      let n = normalizePath(p);
      if (/\.[A-Za-z0-9]{1,8}$/.test(n)) n = parentDir(n);
      return n.toLowerCase().split('/');
    });
    if (!segs.length) return null;
    let common = segs[0];
    for (const s of segs.slice(1)) {
      const next = [];
      for (let i = 0; i < common.length && i < s.length && common[i] === s[i]; i++) next.push(common[i]);
      common = next;
    }
    return common.filter(Boolean).join('/');
  }

  let outTargets = [];   // [{dir, paths}]
  function showOutputTargets(skipped) {
    outTargets = [];
    // группа на каждый общий каталог; путь уже на диске не требуется — папку
    // покажем и создадим файлы в ней по подключению (handle создаёт каталоги).
    const groups = new Map();
    for (const p of skipped || []) {
      if (!/^[A-Za-z]:/i.test(normalizePath(p))) continue;   // только настоящие диски
      const dir = commonDirOf([p]);
      if (!dir || !dir.includes('/')) continue;              // диск без папки — не предлагаем
      groups.set(dir, (groups.get(dir) || []).concat(p));
    }
    // сгруппировать вложенные каталоги: предок покрывает потомков
    // (короткие пути — первыми; вложенный вливается в пути предка)
    const dirs = [...groups.keys()].sort((a, b) => a.length - b.length);
    for (const d of dirs) {
      const parent = outTargets.find((t) => d.startsWith(t.dir.toLowerCase() + '/'));
      if (parent) { parent.paths = parent.paths.concat(groups.get(d)); continue; }
      outTargets.push({ dir: d, paths: groups.get(d).slice() });
    }
    // dir из commonDirOf в нижнем регистре — вернуть каноническое написание
    outTargets = outTargets.map((t) => {
      const sample = t.paths[0] || '';
      return { dir: canonicalCaseDir(sample, t.dir), paths: t.paths };
    });
    renderOutBox();
  }
  /** Каноническое написание пути (регистр как у первого файла группы). */
  function canonicalCaseDir(samplePath, dirLower) {
    const n = normalizePath(samplePath).split('\\').join('/');
    const low = n.toLowerCase();
    const at = low.indexOf(dirLower);
    if (at < 0) return dirLower;
    return n.slice(at, at + dirLower.length).replace(/\/+$/, '');
  }
  function renderOutBox() {
    outBox.textContent = '';
    if (!outTargets.length) { outBox.style.display = 'none'; return; }
    outBox.appendChild(el('div', null, 'Скрипт записал файлы в папки вне подключённых:'));
    for (const t of outTargets) {
      const row = el('div', 'bv-scr-miss-row');
      const bp = el('b', null, t.dir + ' — файлов: ' + t.paths.length);
      bp.title = t.dir + ' — клик: скопировать путь';
      bp.style.color = 'var(--bv-ok)';
      bp.onclick = () => {
        if (navigator.clipboard) navigator.clipboard.writeText(t.dir).catch(() => {});
        logLine('log', 'путь скопирован: ' + t.dir);
      };
      const btn = el('button', null, 'Записать в папку…');
      btn.onclick = async () => {
        try {
          if (navigator.clipboard) navigator.clipboard.writeText(t.dir).catch(() => {});
          const handle = await pickFolderHandle('readwrite');
          if (!handle) return;
          await rt.mounts.addFsa(t.dir, handle, { writable: true });
          await saveDirectory(t.dir, handle, 'data', true);
          if (lastRunPath) settings.addAccess(lastRunPath, t.dir, true);
          logLine('log', `папка подключена: ${t.dir} — записываем файлы скрипта`);
          const r = await rt.flushMounts();
          const ok = (r && r.written || []).length;
          logLine(ok ? 'done' : 'warn', `на диск записано: ${ok}`);
          outTargets = outTargets.filter((x) => x !== t);
          pendingZip = pendingZip.filter((p) => !t.paths.some((tp) => normalizePath(tp).toLowerCase() === normalizePath(p).toLowerCase()));
          showOutputTargets(outTargets.flatMap((x) => x.paths));
          showPendingZip(pendingZip);
          renderMounts();
        } catch (e) {
          if (e && e.name === 'AbortError') return;
          logLine('error', `не удалось записать в ${t.dir}: ${e && e.message}`);
        }
      };
      row.append(bp, btn);
      outBox.appendChild(row);
    }
    outBox.style.display = 'flex';
  }

  // ── запуск ─────────────────────────────────────────────────────────────
  let flushChain = Promise.resolve();
  let pendingZip = [];
  function showPendingZip(paths) {
    pendingZip = paths || [];
    if (!pendingZip.length) {
      zipBox.style.display = 'none';
      zipText.textContent = '';
      return;
    }
    zipText.textContent = `Файлов вне подключённых папок: ${pendingZip.length} — сохранить zip?`;
    zipBox.style.display = 'flex';
  }
  function flushToDisk() {
    flushChain = flushChain.then(async () => {
      try {
        const r = await rt.flushMounts();
        const skipped = (r && r.skipped) ? r.skipped.slice() : [];
        // Сначала предлагаем настоящую папку (запись на диск), остаток — zip-ом.
        showOutputTargets(skipped);
        showPendingZip(skipped);
      } catch (e) {
        logLine('warn', `не удалось записать на диск: ${e && e.message}`);
      }
    });
    return flushChain;
  }

  /** Остановка до старта расчёта: снимает запрос на время preflight
   *  (перечитывание папок, диалог доступа). Синхронный `rt.run` уже нельзя
   *  прервать из UI — движок Базиса синхронный. */
  /** Кнопка «Стоп» активна только во время прогона и до первого запроса. */
  function refreshStopBtn() {
    stopBtn.disabled = !runningPath || stopRequested;
  }

  stopBtn.onclick = () => { stopScript(runningPath); };

  // Флаг для preflight (`stopRequested`, проверки между await-точками запуска)
  // + `rt.cancel()` для самого движка: прерывает на границах API (emit, обходы
  // Model/Holes/контуров) с откатом модели. Во время синхронного `rt.run`
  // кликнуть нельзя (поток занят) — кнопка честна в подсказке, а не терминатор.
  function stopScript(path) {
    if (!runningPath) return false;
    if (path && path !== runningPath) return false;
    stopRequested = true;
    logLine('warn', 'остановка: запрошена');
    try { rt.cancel(); } catch (e) { logLine('error', `не удалось запросить отмену: ${e && e.message}`); }
    refreshStopBtn();
    try { browser.refresh(); } catch (e) { /* дерево ещё не смонтировано */ }
    return true;
  }

  async function runScript(path, options = {}) {
    if (runningPath) {
      logLine('warn', `уже выполняется: ${baseName(path)}`);
      return { ok: false, busy: true };
    }
    if (!options.force && !isLoaded(path)) {
      logLine('warn', `скрипт не загружен: ${baseName(path)} — подключите папку скриптов`);
      return { ok: false, notLoaded: true };
    }
    runningPath = path;
    stopRequested = false;
    refreshStopBtn();
    try { browser.refresh(); } catch (e) { /* дерево ещё не смонтировано */ }
    try { if (typeof opts.onStateChange === 'function') opts.onStateChange(); } catch (e) { /* панель не обязана */ }
    const endProgress = progressBegin('Запуск: ' + baseName(path));
    try {
      const res = await runScriptInner(path, !!(options && options.force));
      if (stopRequested) logLine('warn', `остановлено: ${baseName(path)}`);
      return res;
    } finally {
      runningPath = null;
      stopRequested = false;
      refreshStopBtn();
      endProgress();
      try { browser.refresh(); } catch (e) { /* панель уже закрыта */ }
      try { if (typeof opts.onStateChange === 'function') opts.onStateChange(); } catch (e) { /* панель не обязана */ }
    }
  }

  async function runScriptInner(path, force = false) {
    selected = path;
    lastRunPath = path;
    // Замер по фазам: запуск скрипта кажется медленным, и нужно видеть, что
    // именно съедает время — перечитывание папок, проверка доступа, сам
    // прогон или запись результатов. Строка `[perf]` в журнале.
    const t0 = now();
    // Сначала доступ (могут подключиться папки параметров), потом пересчёт.
    await ensureAccess(path);
    const t1 = now();
    if (stopRequested) return { ok: false, cancelled: true };
    // Скрипт обязан видеть актуальные данные: пересчитываем ТОЛЬКО нужные ему
    // папки (папка скрипта + параметры доступа), а не все подключённые, и
    // ждём полностью — обход метаданных асинхронный, UI не блокируется.
    await recalcFolders(scriptFolders(path));
    const t2 = now();
    if (stopRequested) return { ok: false, cancelled: true };
    // Папки, которые скрипт ищет по абсолютным путям в исходнике, показываем
    // ДО прогона. Скрипт всё равно запускаем: часть скриптов сама сообщает
    // точный путь alert-ом, и после прогона список уточняется. Но даже если
    // скрипт молча видит пустую очередь (existsSync=false), пользователь уже
    // видит, какие папки нужно подключить.
    const needs = force ? [] : preRunNeeds(path);
    if (needs.length) {
      logLine('warn', 'скрипту нужен доступ к папкам — подключите их');
      showMissing(needs, true);
      refreshTree();
      return { ok: false, needsAccess: true, needs };
    }
    const from = rt.lines().length;
    const res = rt.run(path);
    const t3 = now();
    if (res && res.ok) {
      await flushChain;
    } else if (res && res.suspended) {
      logLine('log', `скрипт ждёт: ${res.pick ? res.pick.hint || 'выбор ребра' : res.folder ? res.folder.path : 'ответа'}`);
    } else if (res && res.error) {
      logLine('error', `${res.error.name}: ${res.error.message}`);
    }
    // Дозапуск: скрипт сообщает о нехватке доступа alert-ом/ошибкой (точный,
    // но вычисленный путь) — приоритет. Нет точных путей — берём статический
    // скан исходника (./fs-scan.js): вычислить их иначе не получится.
    const misses = missingFromLines(rt.lines().slice(from).map((l) => l.text));
    // После «Запустить без доступа» не возвращаем статический список снова:
    // показываем только точные пути из alert-ов/ошибок прогона.
    const list = misses.length ? misses : (force ? [] : preRunNeeds(path));
    if (list.length) showMissing(list);
    logPerf(t0, t1, t2, t3, now());
    refreshTree();
    return res;
  }

  /** Часы для замера фаз запуска (в node — нет performance, там Date). */
  function now() {
    try { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); } catch (e) { return Date.now(); }
  }

  /** Строка `[perf]` — куда ушло время запуска скрипта. */
  function logPerf(t0, t1, t2, t3, t4) {
    const ms = (a, b) => Math.round(b - a);
    logLine('log', `[perf] доступ ${ms(t0, t1)} мс · папки ${ms(t1, t2)} мс · прогон ${ms(t2, t3)} мс · запись ${ms(t3, t4)} мс`);
  }

  async function run() {
    if (!selected) { logLine('warn', 'нет выбранного скрипта'); return; }
    return runScript(selected);
  }

  // ── запрос ребра / папки ───────────────────────────────────────────────
  function showPick(state) {
    if (!state) {
      pickBox.style.display = 'none';
      pickText.textContent = '';
      return;
    }
    pickText.textContent = 'Выбор ребра: ' + pickPrompt(state.hint, state.axis);
    pickBox.style.display = 'flex';
  }
  pickCancel.onclick = () => {
    try { rt.cancelPick(); } catch (e) { logLine('error', `не удалось отменить выбор: ${e && e.message}`); }
  };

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
    folderBox.style.display = 'flex';
  }
  folderChoose.onclick = async () => {
    const req = folderRequest;
    if (!req) return;
    try {
      const mode = req.mode === 'read' ? 'read' : 'readwrite';
      const handle = await pickFolderHandle(mode);
      if (!handle) { logLine('warn', 'браузер не умеет выбирать папку'); rt.resumeFolder(false); return; }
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
    try { rt.cancelFolder(); } catch (e) { logLine('error', `не удалось отменить запрос папки: ${e && e.message}`); }
  };

  // ── выгрузка ───────────────────────────────────────────────────────────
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

  // ── кнопки панели ──────────────────────────────────────────────────────
  mountBtn.onclick = async () => {
    const prefix = mountPath.value.trim();
    if (!prefix) { logLine('warn', 'укажите путь папки — как он зашит в скриптах'); return; }
    const writable = mountMode.value === 'readwrite';
    try {
      const handle = await pickFolderHandle(writable ? 'readwrite' : 'read');
      if (!handle) { logLine('warn', 'браузер не умеет выбирать папку'); return; }
      if (setupEditMode) {
        // Правка пути папки скриптов (после «Подключить папку скриптов…»):
        // подключаем именно как скрипт-папку, а не как data-доступ —
        // с учётом селектора режима.
        setupEditMode = false;
        await loadScriptFolder(handle, writable);
        logLine('log', `папка скриптов подключена: ${prefix}`);
        return;
      }
      await mountFolder(prefix, handle, writable);
      logLine('log', `папка подключена (${writable ? 'чтение и запись' : 'только чтение'}): ${prefix}`);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      logLine('error', `не удалось подключить папку: ${e && e.message}`);
    }
  };
  mountScriptsBtn.onclick = () => {
    if (scriptPrefix() && !setupEditMode) {
      // Папка уже подключена — «Подключить папку скриптов…» означает «сменить»:
      // открываем правку пути (реальный путь выбранной папки браузер не
      // сообщает), путь точный — из шелла, копипастом.
      setupEditMode = true;
      refreshTree();
      mountPath.focus();
      logLine('log', 'правьте путь и нажмите «Подключить папку…» — прежняя папка отключится');
      return;
    }
    chooseScriptFolder();
  };
  refreshBtn.onclick = async () => {
    try {
      await rt.refreshMounts(null, { force: true }); // ⟳ — игнорировать снапшот-кэш
      refreshTree();
      renderMounts();
      logLine('log', 'папки перечитаны с диска');
    } catch (e) {
      logLine('error', `не удалось перечитать папки: ${e && e.message}`);
    }
    refreshCacheStatus();
  };
  cacheChk.onchange = () => {
    try {
      settings.update((s) => { s.cacheFolder = cacheChk.checked; });
      logLine('log', 'кэш папки скриптов ' + (cacheChk.checked ? 'включён' : 'выключен'));
    } catch (e) { /* storage отключён */ }
  };
  // путь в поле — ввод пользователя, а НЕ факт подключения: правка на лету
  // не должна «протухать» сохранённый handle (рестор чистит несовпадающее).
  // scriptDir персистится только при реальном подключении (loadScriptFolder).
  mountPath.oninput = null;

  // ── статус локального кэша (store общий для снапшота/«Недавних»/текстур) ──
  async function refreshCacheStatus(note) {
    try {
      const { getSharedStore } = await import('../store/opfs.js');
      const store = await getSharedStore();
      const st = await store.stats();
      const persisted = await store.ensurePersisted();
      const mb = (v) => (v ? Math.round(v / 1048576) : 0);
      const usage = mb(st && st.usage);
      const quota = mb(st && st.quota);
      const pct = quota > 0 ? Math.round((usage / quota) * 100) : 0;
      cacheStatus.textContent = `${usage}/${quota} МБ (${pct}%)`;
      cacheStatus.title = `${store.kind} · квота ${quota} МБ · persist: ${persisted ? 'да' : 'нет'}${note ? ' · ' + note : ''}`;
      cacheIcon.title = `Локальный кэш (OPFS): ${usage}/${quota} МБ`;
    } catch (e) {
      cacheStatus.textContent = 'недоступен';
      cacheStatus.title = 'кэш недоступен: ' + (e && e.message);
    }
  }
  cacheClearBtn.onclick = async () => {
    try {
      const { getSharedStore } = await import('../store/opfs.js');
      const n = await (await getSharedStore()).clearAll();
      logLine('log', `локальный кэш очищен (записей: ${n})`);
      refreshCacheStatus('очищен');
    } catch (e) {
      logLine('error', `очистка кэша не удалась: ${e && e.message}`);
    }
  };

  // ── подписки движка ────────────────────────────────────────────────────
  const off = rt.on((ev) => {
    logLine(ev.kind, ev.text);
    if (ev.kind === 'done') flushToDisk();
    // FileSystemObserver: папка перечиталась фоново — дерево/список папок не молчать
    if (ev.kind === 'mounts') { try { refreshTree(); } catch (e) { /* дерево могло не собраться */ } }
  });
  // Файлы, записанные GUI-обработчиком уже ПОСЛЕ прогона (кнопка «Выгрузить»
  // в дашборде скрипта): `done` о них не сообщает — панель сохраняет по сигналу.
  const offOutput = typeof rt.onOutput === 'function' ? rt.onOutput(() => { flushToDisk(); }) : () => {};

  const offPick = typeof rt.onPick === 'function' ? rt.onPick(showPick) : () => {};
  if (typeof rt.pickState === 'function') showPick(rt.pickState());
  const offFolder = typeof rt.onFolder === 'function' ? rt.onFolder(showFolder) : () => {};
  if (typeof rt.folderState === 'function') showFolder(rt.folderState());
  // Провайдер запроса папки: скрипт всегда ждёт выбора пользователя (панель
  // показывает блок с кнопками «Выбрать папку…»/«Отмена запроса»).
  if (typeof rt.setFolderProvider === 'function') rt.setFolderProvider(() => null);

  renderMounts();
  refreshTree();
  refreshCacheStatus();
  restoreDirectories(); // доступ восстанавливается сам, кнопка не нужна

  return {
    /** корневой элемент — его и регистрирует система панелей вьювера */
    el: root,
    logBox,
    pickBox,
    zipBox,
    folderBox,
    browser,
    settings,
    open() { setPanelVisible(SCRIPTS_PANEL_ID, true); },
    close() { setPanelVisible(SCRIPTS_PANEL_ID, false); },
    toggle() { setPanelVisible(SCRIPTS_PANEL_ID, !isPanelVisible(SCRIPTS_PANEL_ID)); },
    visible() { return isPanelVisible(SCRIPTS_PANEL_ID); },
    /** Добавить файл скрипта вручную (загрузка/перетаскивание). */
    addFile,
    /** Запуск скрипта по полному пути (или относительному — от папки скриптов). */
    runScript,
    /** Полный путь выполняющегося скрипта или null. */
    runningPath: () => runningPath,
    /** Кнопка «Стоп» панели (для тестов/диагностики состояния прогона). */
    stopBtn,
    isRunning: (path) => !!runningPath && runningPath === path,
    isLoaded,
    stopScript,
    run,
    /** Дождаться всех записей на диск. */
    settled() { return flushChain; },
    /** Выбрать скрипт (путь) для запуска. */
    select(name) { selected = name; },
    /** Перечитать дерево и список папок. */
    refresh() { refreshTree(); renderMounts(); },
    /** Подключить папку скриптов по handle (используется вьювером). */
    loadScriptFolder,
    /** Подключить папку скриптов списком файлов с хоста (мост/агент). */
    loadScriptFolderHost,
    /** Восстановить доступ к сохранённым папкам. */
    restoreDirectories,
    /** Пересчитать папки скрипта (папка скрипта + параметры доступа). */
    recalcScriptFolders: (path) => recalcFolders(scriptFolders(path)),
    dispose() { off(); offOutput(); offPick(); offFolder(); root.remove(); },
  };
}
