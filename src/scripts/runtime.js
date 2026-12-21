// runtime.js — движок скриптов Базиса: область выполнения + виртуальная ФС + API.
//
// Что здесь происходит при `run('Excel_to_Bazis.js')`:
//   1. скрипт (из `addScriptFile` или из виртуальной ФС) исполняется в realm —
//      своей глобальной области (см. ./realm.js);
//   2. до исполнения области отдаются globals, которые реально зовут скрипты:
//      `system`, `fs`, `console`, `__dirname`, `__filename`, `apiVersion`,
//      `NewCOMObject`, плюс заглушки непрописанных namespace'ов (./stubs.js);
//   3. `system.include` разрешает путь **относительно папки того скрипта, который
//      его вызывает** (стопка `dirStack` — вызовы синхронные, поэтому стопка и есть
//      состояние), читает байты из виртуальной ФС, снимает BOM и исполняет в той же
//      области ⇒ `var BZ` из bz_lib.js становится виден вызывающему скрипту;
//   4. всё, что скрипт написал в `system.log`, идёт в журнал движка — его показывает
//      панель «Скрипты» и забирают тесты.
//
// Движок **синхронный** — как Базис. Асинхронный RPC-мост сюда не проектируем:
// скрипты пишут `x = Model.GetParam(...)` и ждут значение, а не Promise.

import { createRealm } from './realm.js';
import { createVfs } from './fs.js';
import { createMounts } from './mount.js';
import { writeZip } from './zip.js';
import { runInRealm, stripBom } from './sandbox.js';
import { createSystemApi } from './api/system.js';
import { createModelApi } from './api/model.js';
import { createPropertiesApi } from './api/properties.js';
import { createDrillingApi } from './api/drilling.js';
import { createWritingApi } from './api/writing.js';
import { createRequireShim } from './api/require.js';
import { createBazisClasses } from './api/classes.js';
import { createUndoApi } from './api/undo.js';
import { createBatchApi } from './api/batch.js';
import { createRequestApi } from './api/requests.js';
import { worldPanelEdges, isParallelTo, sameAxis, makeEdge, emptyEdge } from './api/edges.js';
import { createVectorApi } from './api/vectors.js';
import { createGeometry3dApi } from './api/geometry3d.js';
import { createElasticApi } from './api/elastic.js';
import { createArrangeApi } from './api/arrange.js';
import { createCameraApi } from './api/camera.js';
import { createExecutionApi, ExecutionStopped, requestCancel, resetCancel, clearCancel, throwIfCancelled, takeExternalCancel } from './api/execution.js';
import { createApiStubs, makePartialNamespace } from './stubs.js';
import { createUiApi } from './ui/index.js';
import { normalizePath, isAbsolute, joinPath, parentDir, baseName } from './paths.js';

const DEFAULT_DIR = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';

/**
 * Версии API скриптов.
 *   * `scriptApiVersion` — текущая (скрипт может её задать:
 *     «Пример изменения версии API.js»:8 `apiVersion.SetScriptApiVersion(0)`);
 *   * `REAL_API_VERSION` — настоящая версия приложения (не меняется скриптом).
 */
const DEFAULT_API_VERSION = 3;
const REAL_API_VERSION = 3;

/** Имя файла в zip: путь без буквы диска (`E:/a/b.txt` → `a/b.txt`). */
function zipName(p) {
  return normalizePath(p).replace(/^[A-Za-z]:\//, '').replace(/^\/+/, '');
}

/**
 * article для состояния модели скриптов. Флаг сборочной единицы корня
 * (`model.rootAsmUnit` из src/b3d/native-doc.js — Article → ExtraInfo →
 * Drawings в нативном header'е .b3d) пробрасывается ВНУТРЬ article как
 * `_rootAsmUnit`: `setModel` копирует article целиком, а другие ключи
 * состояния отбрасывает, поэтому отдельным ключом флаг не проходит;
 * `Model.IsAssemblyUnit` (src/scripts/api/model.js) читает
 * `article._rootAsmUnit`. Без флага (модель из XML, старый читатель)
 * article отдаётся как есть — дефолт IsAssemblyUnit=true сохраняется.
 */
export function stateArticleOf(model) {
  if (!model || model.rootAsmUnit === undefined) return (model && model.article) || null;
  return { ...(model.article || {}), _rootAsmUnit: model.rootAsmUnit };
}

export function createScriptRuntime(opts = {}) {
  const realm = createRealm(opts);
  const vfs = createVfs();
  const scriptDir = normalizePath(opts.scriptDir || DEFAULT_DIR);
  const lines = [];
  const listeners = new Set();
  const pickListeners = new Set();   // состояние выбора ребра для вьювера
  const folderListeners = new Set(); // состояние запроса папки для панели
  const outputListeners = new Set(); // «появились файлы вне прогона» (GUI-кнопки)
  const dirStack = [];
  const scripts = new Map();          // имя → путь в виртуальной ФС
  let comWarned = false;
  let scriptApiVersion = DEFAULT_API_VERSION;

  /**
   * Честный текст в журнале: «записан» — только когда путь попадает в
   * подключённую с записью папку (flush действительно уйдёт на диск);
   * иначе файл лежит в виртуальной ФС до «Записать в папку…»/zip.
   */
  function honestWrite(path) {
    try {
      if (mounts.flushable(path)) return `→ файл записан: ${path}`;
    } catch (e) { /* mounts мог не подняться — считаем виртуальной ФС */ }
    return `→ файл готов (виртуальная ФС, вне подключённых папок): ${path}`;
  }

  const host = {
    log(text) { emit('log', text); },
    warn(text) { emit('warn', text); },
    /** Папка изменилась на диске (FileSystemObserver, mount.js) — панель обновляет дерево. */
    onMountsChanged(prefix) { emit('mounts', prefix || ''); },
    writeFile(path, text) { vfs.put(path, text); },
    writeFileBytes(path, bytes) { vfs.put(path, bytes); },
    /** Журнал истории вьювера для `SaveModelToFile` (Front/CuttingInfo). */
    historyJournal() {
      try { return opts.historyJournal ? opts.historyJournal() : []; }
      catch (e) { return []; }
    },
    /** Исходный .b3d: из него сохраняем существующий журнал/шапку. */
    modelTemplate() {
      try { return opts.modelTemplate ? opts.modelTemplate() : null; }
      catch (e) { return null; }
    },
    /** БД материалов для API текстур (`Material.Path/PathAbsolute`);
     *  фолбэк — кэш `src/materials.js`, загруженный приложением. */
    materialDb: opts.materialDb || null,
    /** Корень каталога текстур на диске (переопределение TEXTURE_DISK_ROOT). */
    textureRoot: opts.textureRoot || null,
    includeScript(path) { includePath(path); },

    /**
     * Запрос папки у пользователя (`system.requestFolder`) — см. сессию
     * запроса папки ниже. Провайдер (вьювер) показывает выбор каталога.
     */
    requestFolder(path, mode) { return requestFolder(path, mode); },

    /** Есть ли файл в виртуальной ФС (`system.fileExists`). */
    fileExists(path) {
      // Относительный путь — от папки исполняемого скрипта, как у
      // `readTextFile`/`writeTextFile`/`include`. Без resolvePath «ADODB.ini»
      // искался от корня и давал false при живом файле рядом со скриптом
      // («РедактПарКрепежа.js»:34).
      try { return !!vfs.fs.existsSync(resolvePath(path)); } catch (e) { return false; }
    },

    /**
     * Чтение текста файла для `system.readTextFile`: относительный путь —
     * от папки исполняемого скрипта (как `system.include`), файл читается из
     * виртуальной ФС с разбором кодировки (BOM → UTF-8 → cp1251).
     */
    readTextFile(path) {
      return vfs.fs.readFileSync(resolvePath(path), 'utf-8');
    },

    /**
     * Запись текстового файла (виртуальная ФС). Относительный путь — от папки
     * исполняемого скрипта, как `system.include` и `system.readTextFile`.
     * Пишется через `vfs.put`, поэтому файл помечается «грязным» и уходит на
     * диск (в подключённой папке) или в zip.
     */
    writeTextFile(path, text) {
      const p = resolvePath(path);
      vfs.put(p, String(text));
      emit('log', `→ файл записан: ${p}`);
    },

    /**
     * Прочитать байты файла виртуальной ФС (фаза Ф7 — чтение модели из файла).
     * Относительный путь — от папки исполняемого скрипта; если точного пути
     * нет, файл ищется по имени в подключённых папках (тот же фолбэк, что у `fs`).
     */
    readFileBytes(path) {
      return vfs.fs.readFileSync(resolvePath(path));
    },

    /**
     * Отдать загруженную модель хосту (вьювер подменяет сцену) и переключить
     * состояние движка на новое дерево — дальше скрипт работает с загруженной
     * моделью (`Model.forEachPanel` и т.п.).
     */
    loadModel(model, path, b3dBytes) {
      if (!opts.loadModel) throw new Error('хост вьювера не умеет загружать модель');
      // Байты .b3d (третий аргумент) — дальше в хост: он ставит их шаблоном
      // сохранения (b3dBuf), иначе SaveModelToFile уходит в seed-схему.
      opts.loadModel(model, path, b3dBytes);
      // Флаг asmUnit корня (`model.rootAsmUnit`) — внутрь article как
      // `_rootAsmUnit` (stateArticleOf), иначе Model.IsAssemblyUnit после
      // LoadModelFromFile видел бы дефолт, а не флаг из header'а .b3d.
      setModel({ root: model.root, file: model.file || path, article: stateArticleOf(model) });
    },
  };

  const system = createSystemApi(host);
  const stubs = createApiStubs(host);

  // Фаза Ф4: настоящие папки. Скрипт ходит по ФС синхронно и по настоящим
  // путям (`SCRIPT_DIR + CONFIG_NAME`), поэтому папка подключается ДО запуска
  // (её файлы кладутся в виртуальную ФС под реальными путями), а изменения
  // скрипта помечаются «грязными» — их пишем обратно на диск или отдаём zip-ом.
  let quiet = 0;
  const putQuiet = (p, data) => {
    quiet++;
    try { return vfs.put(p, data); } finally { quiet--; }
  };
  const mounts = createMounts({ vfs, host, put: putQuiet, snapshotEnabled: opts.folderCache });
  // Запись ПОСЛЕ возврата из `run`: обработчики GUI-кнопок исполняются уже без
  // `dirStack`, поэтому событие `done` о них не узнаёт. Панель по этому сигналу
  // предлагает «Записать в папку…»/zip (иначе файлы молча остаются в ВФС).
  let outputNoticeQueued = false;
  function emitOutput() {
    for (const fn of outputListeners) { try { fn(); } catch (e) { /* панель не роняет скрипт */ } }
  }
  function queueOutputNotice() {
    if (outputNoticeQueued) return;
    outputNoticeQueued = true;
    queueMicrotask(() => {
      outputNoticeQueued = false;
      if (!dirStack.length) emitOutput();
    });
  }
  vfs.setHooks({
    onWrite: (p, bytes) => {
      if (!quiet) {
        mounts.markDirty(p, bytes);
        // внутри run файлы заберёт flush по `done`; вне run (GUI-клик) — сигнал.
        if (!dirStack.length) queueOutputNotice();
      }
      // честный журнал записи: скрипт пишет и через `fs.writeFileSync`, и через
      // `system.writeTextFile` — одна точка правды (см. honestWrite)
      if (dirStack.length) emit('log', honestWrite(p));
    },
    onRename: (src, dst) => {
      if (!quiet) {
        mounts.markRename(src, dst);
        if (!dirStack.length) queueOutputNotice();
      }
    },
    // Удаление скриптом. У менеджера монтирований отдельного «удалить» нет —
    // регистрируем переименование в себя: flush сначала пишет «грязное», потом
    // удаляет, и файл с диска исчезает. Побочно удалённый путь попадает в
    // zip-выгрузку пустым файлом (mounts.outputs) — mount.js не трогаем.
    onDelete: (p) => {
      if (!quiet) mounts.markRename(p, p);
      if (dirStack.length) emit('log', `→ файл удалён: ${p}`);
    },
    resolveMissing: (p) => mounts.resolveMissing(p),
  });

  // Фаза Ф3: GUI-слой (VCL → DOM) — фабрики `UI.components`, константы, мост
  // кликов в realm, глобалы `alert`/`confirm` и namespace `interaction`.
  const ui = createUiApi({ realm, host, document: opts.document, onGuiHandled: () => adoptCreated() });

  // Ф3: проекции камеры для скриптов (`SetCamera(p3dFront)`) — вид меняет
  // провайдер вьювера (см. ./api/camera.js).
  const camera = createCameraApi({ host, setView: opts.setView });

  // Состояние модели, которое читают обёртки (см. ./api/model.js): дерево, файл,
  // артикул и выделение. Пишет его хост через setModel/setSelected либо отдаёт
  // живое состояние провайдером `opts.getModelState` — обёртки читают его **в
  // момент обращения**, поэтому одна фабрика живёт на весь движок, а кэш обёрток
  // сбрасывается только при смене дерева.
  let modelState = { root: null, file: '', article: null, selected: [] };
  // Папка текущего/последнего прогона: `Properties.Save` в OnFinish живёт уже
  // после возврата run(), когда dirStack пуст, но файл должен лечь рядом со скриптом.
  let currentRunDir = scriptDir;
  // sceneRoot будет задан после создания writing
  let sceneRootFn = () => modelState.root;
  const model = createModelApi(host, () => modelState, () => sceneRootFn());

  // `Action.Properties` — дерево свойств операции (XML Load/Save). Панель #info
  // показывает его, когда операция остаётся открытой (`Action.Continue`).
  const properties = createPropertiesApi({
    readTextFile: (p) => host.readTextFile(p),
    writeTextFile: (p, text) => host.writeTextFile(p, text),
    warn: (text) => host.warn(text),
    absolutePath: () => currentRunDir,
    onError: (e, item) => host.warn(`свойство «${item && item.Name ? item.Name : '?'}»: ${(e && e.message) || e}`),
    onSetActive: (item) => setActivePropertyMaterial(item),
    onMountFurniture: (value, method, args) => mountPropertyFurniture(value, method, args),
  });
  Object.defineProperty(model.Action, 'Properties', {
    enumerable: true,
    configurable: true,
    get() { return properties; },
  });

  // Фаза Ф6: запись модели — создание объектов, операции над панелью, история
  // и сохранение .b3d (см. ./api/writing.js).
  const writing = createWritingApi(host, model, () => modelState);
  sceneRootFn = writing.sceneTree;
  // `Action.Cancel()` — отменить незакоммиченные изменения (откат истории).
  model.setCancelHook(() => {
    try { return writing.historyOperations.RevertCurrentChanges(); }
    catch (e) { host.warn('Action.Cancel: ' + (e && e.message)); return false; }
  });
  // Жизненный цикл операции: Continue/Finish/Commit/Cancel. Finish/Cancel
  // закрывают панель свойств, Commit фиксирует промежуточное состояние.
  model.setActionHooks({
    continue: continueAction,
    finish: finishAction,
    commit: commitAction,
    cancel: cancelAction,
  });

  /** Глобал `ActiveMaterial` — то, что читают скрипты после `Mat.SetActive()`. */
  const ActiveMaterial = {
    get Name() { return writing.materialData.GetActiveMaterial().name || ''; },
    set Name(v) {
      const a = writing.materialData.GetActiveMaterial();
      writing.materialData.SetupActiveMaterial(v, a.thickness, a.width);
    },
    get Article() { return writing.materialData.GetActiveMaterial().article || ''; },
    set Article(v) {
      const a = writing.materialData.GetActiveMaterial();
      const full = v ? `${a.name}\r${v}` : a.name;
      writing.materialData.SetupActiveMaterial(full, a.thickness, a.width);
    },
    get Thickness() { return writing.materialData.GetActiveMaterial().thickness; },
    set Thickness(v) {
      const a = writing.materialData.GetActiveMaterial();
      writing.materialData.SetupActiveMaterial(a.article ? `${a.name}\r${a.article}` : a.name, v, a.width);
    },
    get Width() { return writing.materialData.GetActiveMaterial().width; },
    set Width(v) {
      const a = writing.materialData.GetActiveMaterial();
      writing.materialData.SetupActiveMaterial(a.article ? `${a.name}\r${a.article}` : a.name, a.thickness, v);
    },
    /** `ActiveMaterial.Make('ДСП', 16)` — сделать материал активным. */
    Make(name, thickness, width) {
      return writing.materialData.SetupActiveMaterial(name, thickness, width);
    },
  };

  // Фаза Ф2: мост движка сверления (см. ./api/drilling.js). Считает не он —
  // отверстия посчитаны адаптером `.b3d`; здесь они отдаются в форме
  // `THoleDrilling`. Фабрика живёт на движок, состояние — в модели Ф1.
  const drilling = createDrillingApi(model);

  // Классы Базиса (`instanceof`), история (`Undo`), пакетная обработка
  // (`batchProcessing`), интерактивные запросы (`GetObject`) и векторы —
  // свободные глобалы/namespace'ы, которых не хватало боевым скриптам
  // (замер: прогон 261 файла из папки `Bazis8\Скрипты`).
  const classes = createBazisClasses(model);
  const undo = createUndoApi({ model, writing });
  const batch = createBatchApi(model);
  const requests = createRequestApi({ model, host, pick: pickEdge });
  const vectors = createVectorApi();
  // `geometry3d` — математика над векторами (d.ts:11412-11439).
  const geometry3d = createGeometry3dApi();
  // Расстановка позиций и обозначений (`arrangePositions`) — по d.ts:11195.
  const arrange = createArrangeApi({ model, host });
  // `elasticTransformation` — параметры эластичности блока и его ресайз
  // (d.ts:11250-11270). Сцена пересобирается после правок.
  const elastic = createElasticApi({
    model,
    host,
    notify: (r) => { if (opts.onModelChanged && r) opts.onModelChanged(r); },
  });

  /* ---------------- запрос папки (system.requestFolder) ----------------
   *
   * В Базисе такого API нет: папку выбирает пользователь в UI, а скрипт пишет
   * по зашитому пути. Здесь скрипт может попросить папку явно: движок
   * приостанавливает прогон, панель показывает «выберите папку», пользователь
   * подключает каталог (File System Access API) — прогон возобновляется, и
   * повторный вызов `requestFolder` отдаёт записанный ответ, не спрашивая снова.
   */
  const folderSession = {
    provider: null,      // провайдер запроса: ({path, mode}) => {ok} | null («нужен выбор»)
    answers: [],         // ответы по порядку вызовов: [{path, mode, ok}]
    callIndex: 0,        // номер текущего вызова requestFolder в прогоне
    pending: null,       // ожидающий ответа запрос: {index, path, mode}
    snapshot: null,      // снимок модели до первого прогона сессии
    target: null,        // что перезапускать после ответа
  };

  /** Пауза запроса папки: исключение разворачивает realm. */
  class FolderSuspended extends Error {
    constructor(message) { super(message); this.name = 'FolderSuspended'; }
  }

  /**
   * `system.requestFolder(path, mode)` — попросить папку у пользователя.
   * Ответ `true` — папка подключена (префикс `path` смонтирован).
   */
  function requestFolder(path, mode) {
    const p = normalizePath(path);
    const m = mode === 'read' ? 'read' : 'readwrite';
    const index = folderSession.callIndex++;
    const answer = folderSession.answers[index];
    if (answer && answer.path === p && answer.mode === m) return answer.ok;

    // Папка уже подключена — вопроса нет (и повторно не спрашиваем).
    // Режим `readwrite` требует монтирования с правом записи.
    const mounted = mounts.list().find((x) => p.toLowerCase() === x.prefix.toLowerCase());
    if (mounted && (m === 'read' || mounted.writable)) {
      folderSession.answers[index] = { path: p, mode: m, ok: true };
      return true;
    }

    if (!folderSession.provider) {
      host.warn(`requestFolder(${p}) — запрос папки недоступен (нет вьювера), возвращаю false`);
      folderSession.answers[index] = { path: p, mode: m, ok: false };
      return false;
    }
    let res = null;
    try {
      res = folderSession.provider({ path: p, mode: m });
    } catch (e) {
      host.warn(`requestFolder(${p}) — провайдер запроса сорвался: ${e && e.message}`);
      res = null;
    }
    if (res && res.ok) {
      folderSession.answers[index] = { path: p, mode: m, ok: true };
      return true;
    }
    folderSession.pending = { index, path: p, mode: m };
    emitFolder({ ...folderSession.pending });
    throw new FolderSuspended(`requestFolder(${p}) — ожидается выбор папки`);
  }

  /** Ответ на ожидающий запрос папки: записать и перезапустить скрипт. */
  function resumeFolder(ok) {
    const pending = folderSession.pending;
    if (!pending) {
      host.warn('resumeFolder: запрос папки не ожидается');
      return { ok: false, suspended: false, folder: null, error: { name: 'Error', message: 'запрос папки не ожидается' }, logs: [] };
    }
    folderSession.answers[pending.index] = { path: pending.path, mode: pending.mode, ok: !!ok };
    folderSession.pending = null;
    emitFolder(null);
    restoreModelSnapshot(folderSession.snapshot);
    return runScript(folderSession.target, false);
  }

  /** Отмена запроса папки: скрипт продолжает работу с ответом «нет». */
  function cancelFolder() {
    const wasPending = !!folderSession.pending;
    if (!wasPending) return { cancelled: false };
    const res = resumeFolder(false);
    host.log('выбор папки отменён');
    return { cancelled: true, result: res };
  }

  /* ---------------- управление выполнением (execution) ----------------
   *
   * `execution.CancelExecution()` — «прервать выполнение и отменить несохранённые
   * изменения»: движок откатывает дерево модели к снимку ДО прогона и говорит
   * хосту (`onModelRestored`) ⇒ вьювер пересобирает сцену. `FinishExecution()` /
   * `Finish()` завершают скрипт, сохраняя изменения.
   */
  const execution = createExecutionApi({
    host,
    onCancel: () => {
      if (!cancelSnapshot) return;
      restoreModelSnapshot(cancelSnapshot);
      cancelSnapshot = null;
    },
  });
  /** Снимок модели ДО прогона — нужен для отката при `execution.CancelExecution`. */
  let cancelSnapshot = null;
  /** Сессия истории прогона: снимок до старта и путь (переживает паузы). */
  let historySession = null;
  let historySeq = 0;   // id сессии: хост обновляет запись истории по идентификатору
  /** Открытая операция скрипта: свойства + отложенная запись истории. */
  let actionSession = null;
  const propertyListeners = new Set();

  function emitProperties() {
    const state = actionSession && actionSession.open
      ? {
          open: true,
          path: actionSession.path,
          title: `Параметры скрипта: ${baseName(actionSession.path)}`,
          root: properties,
          committed: !!actionSession.committed,
          hint: model.Action.Hint || '',
        }
      : { open: false };
    for (const fn of propertyListeners) {
      try { fn(state); } catch (e) { /* панель не роняет движок */ }
    }
  }

  /** Открыть операцию по текущей сессии истории (если скрипт её оставил). */
  function ensureActionSession(path) {
    if (actionSession) return actionSession;
    if (!historySession) return null;
    actionSession = {
      path: path || historySession.path,
      before: historySession.before,
      open: false,
      continued: false,
      started: false,
      finished: false,
      committed: false,
    };
    return actionSession;
  }

  function runActionCallback(name, fn, arg) {
    if (typeof fn !== 'function') return undefined;
    try { return fn(arg); }
    catch (e) { host.warn(`Action.${name}: ${(e && e.message) || e}`); return undefined; }
  }

  function closeActionSession() {
    actionSession = null;
    emitProperties();
  }

  /** `Action.Continue()` — оставить операцию открытой после тела скрипта. */
  function continueAction() {
    const s = ensureActionSession();
    if (s) s.continued = true;
  }

  /** `Action.Commit()` — зафиксировать промежуточное состояние, панель оставить. */
  function commitAction() {
    const s = ensureActionSession();
    if (!s) return undefined;
    s.committed = true;
    adoptCreated();
    emitProperties();
    return true;
  }

  /** `Action.Finish()` — OnFinish, одна запись истории, закрыть панель. */
  function finishAction() {
    const s = ensureActionSession();
    if (!s) {
      // Скрипт завершился без открытой панели: OnFinish всё равно обязан
      // выполниться (например, он сохраняет XML настроек).
      runActionCallback('OnFinish', model.Action.OnFinish);
      return undefined;
    }
    if (s.finished) return true;
    s.finished = true;
    runActionCallback('OnFinish', model.Action.OnFinish);
    adoptCreated();
    if (historySession) {
      commitScriptHistory();
      historySession = null;
    }
    closeActionSession();
    return true;
  }

  /** `Action.Cancel()` — откатить к снимку до операции, закрыть без истории. */
  function cancelAction() {
    const s = actionSession || ensureActionSession();
    if (s) {
      if (s.before) restoreModelSnapshot(s.before);
      actionSession = null;
      historySession = null;
      emitProperties();
      return true;
    }
    if (historySession) {
      if (historySession.before) restoreModelSnapshot(historySession.before);
      historySession = null;
      emitProperties();
      return true;
    }
    return undefined;
  }

  /** Состояние интерактивного `Action` для оверлеев main.js. */
  function actionViewState() {
    if (!actionSession || !actionSession.open || actionSession.finished) return { open: false };
    const st = model.actionPointerState ? model.actionPointerState() : {};
    return {
      open: true,
      point: st.pos || null,
      hasObject: !!st.hasObject,
      showPoints: !!st.showPoints,
      showEdges: !!st.showEdges,
      hint: model.Action.Hint || '',
      hasClick: typeof model.Action.OnClick === 'function',
    };
  }

  /**
   * Курсор в 3D: обновить `Action.Pos3`/`Get3DObject` и позвать `OnMove`.
   * Возвращает состояние оверлея; main рисует точку при `ShowPoints`.
   */
  function actionPointer(hit) {
    if (!model.setActionPointer) return actionViewState();
    model.setActionPointer(hit && hit.point ? hit.point : null, hit && hit.node ? hit.node : null);
    if (actionSession && actionSession.open && !actionSession.finished && hit && hit.point) {
      runActionCallback('OnMove', model.Action.OnMove);
    }
    return actionViewState();
  }

  /** Клик в 3D: `Action.OnClick`. consumed=true — не менять выделение модели. */
  function actionClick(hit) {
    if (!model.setActionPointer) return { consumed: false, state: actionViewState() };
    model.setActionPointer(hit && hit.point ? hit.point : null, hit && hit.node ? hit.node : null);
    const active = actionSession && actionSession.open && !actionSession.finished;
    if (!active || typeof model.Action.OnClick !== 'function') {
      return { consumed: false, state: actionViewState() };
    }
    runActionCallback('OnClick', model.Action.OnClick);
    return { consumed: true, state: actionViewState() };
  }

  /** После тела скрипта: открыть панель, если скрипт позвал Continue или создал свойства. */
  function openActionAfterRun(path) {
    if (!historySession) return false;
    const hasProperties = properties.Count > 0;
    const s = ensureActionSession(path);
    if (!s) return false;
    if (!s.continued && !hasProperties) return false;
    if (s.finished) return false;
    s.open = true;
    // `OnStart` — уже после построения дерева свойств, но до показа панели:
    // скрипт строит модель по загруженным значениям и вешает OnChange.
    if (!s.started && typeof model.Action.OnStart === 'function') {
      s.started = true;
      runActionCallback('OnStart', model.Action.OnStart);
    }
    if (!actionSession || actionSession.finished) return false;
    emitProperties();
    return true;
  }

  function setActivePropertyMaterial(item) {
    const v = item && item.Value && typeof item.Value === 'object' ? item.Value : null;
    if (!v) return false;
    const name = String(v.Name || v.name || '');
    const article = String(v.Article || v.article || '');
    const full = article ? `${name}\r${article}` : name;
    if (item.kind === 'material') {
      writing.materialData.SetupActiveMaterial(full, v.Thickness !== undefined ? v.Thickness : v.thickness, v.Width !== undefined ? v.Width : v.width);
      return true;
    }
    if (item.kind === 'butt') {
      const th = v.Thickness !== undefined ? v.Thickness : v.thickness;
      const w = v.Width !== undefined ? v.Width : v.width;
      writing.materialData.SetupActiveButtMaterial(full, th, w, v.Tape !== 'N' && v.isTape !== false, v.Sign || v.sign, v.Overhung || v.overhung, v.Clip === 1 || v.Clip === true || v.doClipPanel === true, v.Allowance || v.allowance);
      return true;
    }
    return false;
  }

  /** Аргументы `.Mount/.Mount1` → `MountParams` (d.ts:10908). */
  function mountParamsFromArgs(method, args) {
    const a = Array.isArray(args) ? args : [];
    const p = {};
    if (method === 'Mount') {
      p.panel1 = a[0];
      p.panel2 = a[1];
      if (a[2] && typeof a[2] === 'object') p.position = a[2];
      else p.position = { x: a[2], y: a[3], z: a[4] };
    } else {
      p.panel1 = a[0];
      if (a[1] && typeof a[1] === 'object') {
        p.position = a[1];
        p.rotationAngle = a[2];
      } else {
        p.position = { x: a[1], y: a[2], z: a[3] };
        p.rotationAngle = a[4];
      }
    }
    return p;
  }

  /** Фурнитура из свойств: `NewFurniture.Value.Mount/Mount1` → узел + отверстия. */
  function mountPropertyFurniture(value, method, args) {
    const info = value && (value.info || value);
    const params = mountParamsFromArgs(method, args);
    try {
      const node = writing.fastenerOperations.MountFurniture(info, params);
      if (node) host.log(`${method}: установлена ${value && (value.Name || value.name) || 'фурнитура'}`);
      return node;
    } catch (e) {
      host.warn(`${method}: монтаж не выполнен — ${e && e.message ? e.message : e}`);
      return undefined;
    }
  }

  /* ---------------- выбор ребра (GetEdge) ----------------
   *
   * В Базисе `GetEdge` ПРИОСТАНАВЛИВАЕТ скрипт, пока пользователь не выберет
   * ребро кликом по 3D («Двери купе.js»:8-13 — пять выборов подряд). Движок
   * синхронный ⇒ скрипт останавливается на вызове, вьювер показывает подсказку
   * и ждёт клика, потом зовёт `rt.resumePick(edge)` — скрипт перезапускается с
   * записанным ответом. Чтобы объекты не создавались дважды, перед перезапуском
   * модель откатывается к состоянию до первого прогона.
   */
  const pickSession = {
    provider: null,      // провайдер выбора (вьювер): ({hint, axis, candidates}) => ответ
    answers: [],         // ответы по порядку вызовов: [{hint, axis, edge}]
    callIndex: 0,        // номер текущего вызова GetEdge в прогоне
    pending: null,       // ожидающий ответа вопрос: {index, hint, axis}
    snapshot: null,      // снимок модели до первого прогона сессии
    target: null,        // что перезапускать после ответа
  };

  /** Пауза выбора: исключение разворачивает realm, движок ждёт ответа. */
  class PickSuspended extends Error {
    constructor(message) { super(message); this.name = 'PickSuspended'; }
  }

  /** Кандидаты выбора: рёбра панелей модели (в ГСК), отфильтрованные по оси. */
  function edgeCandidates(axis) {
    const root = modelState.root;
    const out = [];
    for (const node of model.allNodes()) {
      if (node.type !== 'panel') continue;
      for (const e of worldPanelEdges(root, node)) {
        if (axis && !isParallelTo(e, axis)) continue;
        out.push({ uid: node.uid, kind: e.kind, poly: e.poly, dir: e.dir, length: e.length, straight: e.straight });
      }
    }
    return out;
  }

  /** Ответ относится к текущему вопросу? (пустая подсказка/ось — «любая»). */
  function answerMatches(ans, hint, axis) {
    if (!ans) return false;
    if (ans.hint !== undefined && ans.hint !== null && String(ans.hint) !== String(hint || '')) return false;
    if (ans.axis !== undefined && ans.axis !== null && !sameAxis(ans.axis, axis)) return false;
    return true;
  }

  /** Кандидат → `T3DEdge` (владелец — живая панель модели по uid). */
  function edgeObject(candidate) {
    const node = candidate && candidate.uid !== undefined ? model.nodeByUid(candidate.uid) : null;
    return makeEdge(candidate, node ? model.objectOf(node) : null);
  }

  /**
   * `GetEdge(hint, axis)` — выбор ребра. Ответ провайдера → `T3DEdge`;
   * «нужен выбор» → пауза скрипта (вьювер ждёт клика по ребру).
   */
  function pickEdge(hint, axis) {
    const index = pickSession.callIndex++;
    const answer = pickSession.answers[index];
    if (answerMatches(answer, hint, axis)) return edgeObject(answer.edge);

    if (!pickSession.provider) {
      host.warn(`GetEdge(${hint || ''}) — выбор ребра недоступен (нет вьювера), возвращаю пустое ребро`);
      return emptyEdge();
    }

    const candidates = edgeCandidates(axis);
    let res = null;
    try {
      res = pickSession.provider({ hint, axis, candidates });
    } catch (e) {
      host.warn(`GetEdge(${hint || ''}) — провайдер выбора сорвался: ${e && e.message}`);
      res = null;
    }
    if (res && res.edge) {
      if (answerMatches(res, hint, axis)) {
        pickSession.answers[index] = { hint, axis, edge: res.edge };
        return edgeObject(res.edge);
      }
      host.warn(`GetEdge(${hint || ''}) — ответ не совпал с вопросом, ждём новый выбор`);
    }
    pickSession.pending = { index, hint, axis };
    emitPick({ ...pickSession.pending });
    throw new PickSuspended(`GetEdge(${hint || ''}) — ожидается выбор ребра`);
  }

  /** Снимок модели — для отката при перезапуске скрипта. */
  function takeModelSnapshot() {
    const root = modelState.root;
    if (!root) return null;
    try {
      return structuredClone(root);
    } catch (e) {
      host.warn(`снимок модели для отката не снят: ${e && e.message}`);
      return null;
    }
  }

  /** Откат модели к снимку; хост вьювера пересобирает по ней сцену. */
  function restoreModelSnapshot(snapshot) {
    const snap = snapshot === undefined ? pickSession.snapshot : snapshot;
    if (!snap) return false;
    try {
      const root = structuredClone(snap);
      setModel({ root });
      if (opts.onModelRestored) opts.onModelRestored(root);
      return true;
    } catch (e) {
      host.warn(`откат модели не удался: ${e && e.message}`);
      return false;
    }
  }

  /**
   * Отдать хосту запись истории прогона. `update=true` — скрипт с формой
   * продолжает строить объекты по кликам GUI уже после возврата `run()`;
   * заменяем `after` у той же записи, а не плодим новые.
   */
  function sendScriptHistory(update = false) {
    const session = historySession;
    if (!session || !opts.onScriptHistory) return;
    const after = takeModelSnapshot();
    if (!session.before || !after) return;
    session.after = after;
    session.committed = true;
    try {
      opts.onScriptHistory({
        path: session.path,
        name: baseName(session.path),
        sessionId: session.id,
        before: session.before,
        after,
        update,
      });
    } catch (e) {
      host.warn(`история скрипта не записана: ${e && e.message}`);
    }
  }

  /** Завершённый прогон отдаём хосту одной записью истории (до/после). */
  function commitScriptHistory(cancelled = false) {
    if (!historySession || cancelled) { historySession = null; return; }
    sendScriptHistory(false);
  }

  /** Новый запуск скрипта: сессия выбора сбрасывается, модель снимается в снимок. */
  function resetPickSession() {
    const hadPending = !!pickSession.pending;
    pickSession.answers.length = 0;
    pickSession.callIndex = 0;
    pickSession.pending = null;
    if (hadPending) emitPick(null);
    // провайдер есть ⇒ откат возможен; база отката — уже снятый снимок "до"
    // (тот же объект: restoreModelSnapshot клонирует, снимок никто не мутирует)
    pickSession.snapshot = pickSession.provider ? ((historySession && historySession.before) || takeModelSnapshot()) : null;
  }

  /** Новый запуск скрипта: сессия запроса папки сбрасывается. */
  function resetFolderSession() {
    const hadPending = !!folderSession.pending;
    folderSession.answers.length = 0;
    folderSession.callIndex = 0;
    folderSession.pending = null;
    if (hadPending) emitFolder(null);
    // см. resetPickSession: share снимка "до" вместо лишнего structuredClone
    folderSession.snapshot = folderSession.provider ? ((historySession && historySession.before) || takeModelSnapshot()) : null;
  }

  /** Ответ на ожидающий выбор: записать и перезапустить скрипт с откатом модели. */
  function resumePick(edge) {
    const pending = pickSession.pending;
    if (!pending) {
      host.warn('resumePick: выбор ребра не ожидается');
      return { ok: false, suspended: false, pick: null, error: { name: 'Error', message: 'выбор ребра не ожидается' }, logs: [] };
    }
    pickSession.answers[pending.index] = { hint: pending.hint, axis: pending.axis, edge };
    pickSession.pending = null;
    emitPick(null);
    restoreModelSnapshot();
    return runScript(pickSession.target, false);
  }

  /** Отмена выбора: скрипт останавливается, модель откатывается. */
  function cancelPick() {
    const wasPending = !!pickSession.pending;
    pickSession.pending = null;
    pickSession.answers.length = 0;
    pickSession.callIndex = 0;
    if (wasPending) emitPick(null);
    restoreModelSnapshot();
    pickSession.snapshot = null;
    if (wasPending) host.log('выбор ребра отменён');
    return { cancelled: wasPending };
  }

  ui.interaction.getRequest = requests.getRequest;

  // `require('fs')` / `require('path')` зовут скрипты на уровне загрузки
  // (`Фасады_мастер.js:47`, `Excel_to_Bazis.js:46`) — см. ./api/require.js.
  const requireShim = createRequireShim({ fs: vfs.fs, host });
  // `system.require(id)` — загрузка ЛОКАЛЬНОГО модуля скрипта (не node-require).
  host.requireModule = (id) => requireModule(id);

  /**
   * Передать движку текущую модель вьюера — то, что читают обёртки Ф1.
   * `root` — корень дерева модели, `file` — путь, который скрипт ждёт в
   * `Action.ModelFilename`, `article` — `currentFileData.article` (в вьювере
   * поля нижним регистром: `name`/`code`/`order`/`shortSign`),
   * `selected` — uid'ы (или узлы) выделения.
   * Смена ДЕРЕВА ⇒ сброс кэша обёрток: старые узлы больше не живы, и держать
   * обёртки, указывающие на них, нельзя.
   * @returns новое состояние
   */
  function setModel(st = {}) {
    const treeChanged = 'root' in st && st.root !== modelState.root;
    if ('root' in st) modelState.root = st.root || null;
    if ('file' in st) modelState.file = String(st.file || '');
    if ('article' in st) modelState.article = st.article || null;
    if ('selected' in st) modelState.selected = (st.selected || []).map((s) => String(s && typeof s === 'object' ? s.uid : s));
    if (treeChanged) { model.reset(); writing.reset(); }
    return modelState;
  }

  /** Выделение скрипту (`Model.Selections`) — uid'ы или узлы. */
  function setSelected(sel) {
    return setModel({ selected: (sel || []).map((s) => (s && typeof s === 'object' ? s.uid : s)) });
  }

  /**
   * Свежее состояние от хоста перед исполнением скрипта. Провайдер обязателен
   * потому, что вьювер меняет выделение НЕ только через наш API (клик на
   * канвасе, дерево, «Развернуть всё»), а скрипт читает `Model.Selections`
   * ровно один раз — в момент запуска. Ошибка провайдера не роняет запуск:
   * движок работает на последнем известном состоянии.
   */
  function refreshModelState() {
    if (!opts.getModelState) return modelState;
    let st;
    try {
      st = opts.getModelState();
    } catch (e) {
      host.warn(`состояние модели не получено: ${e && e.message}`);
      return modelState;
    }
    if (st) setModel(st);
    return modelState;
  }

  function emit(kind, text) {
    throwIfCancelled();     // внешняя отмена: любая запись в журнал — точка проверки
    const ev = { kind, text: String(text) };
    lines.push(ev);
    if (opts.maxLogs && lines.length > opts.maxLogs) lines.splice(0, lines.length - opts.maxLogs);
    for (const fn of listeners) { try { fn(ev); } catch (e) { /* панель не роняет скрипт */ } }
    return ev;
  }

  /**
   * Состояние выбора ребра — для вьювера (подсказка + кнопка «Отмена»).
   * `state` — `{index, hint, axis}` (ждём выбора) либо null (выбора нет).
   * Это НЕ строка журнала: событие состояния, а не текст скрипта.
   */
  function emitPick(state) {
    for (const fn of pickListeners) { try { fn(state); } catch (e) { /* панель не роняет скрипт */ } }
  }

  /**
   * Состояние запроса папки — для панели («выберите папку» + отмена).
   * `state` — `{index, path, mode}` (ждём выбора) либо null (выбора нет).
   */
  function emitFolder(state) {
    for (const fn of folderListeners) { try { fn(state); } catch (e) { /* панель не роняет скрипт */ } }
  }

  /** Папка, относительно которой скрипт ищет соседние файлы. */
  function currentDir() {
    return dirStack.length ? dirStack[dirStack.length - 1] : currentRunDir;
  }

  function resolvePath(p) {
    const s = normalizePath(p);
    return isAbsolute(s) ? s : joinPath(currentDir(), s);
  }

  /**
   * `system.require(id)` — загрузить ЛОКАЛЬНЫЙ модуль скрипта.
   *
   * Замер: «Пазы из БазисМебельщика2.js»:1 —
   *   `system.require('CutEdgeBazis._js'); new CutEdgeBazis.Obj();`
   * (файл лежит рядом со скриптом; Базис переименовывает расширение `.js` в
   * `._js`, чтобы модуль не запускался двойным кликом).
   *
   * Модуль исполняется в общей области скрипта (как `system.include`), а
   * возвращается объект с его ЭКСПОРТАМИ — новыми глобалами, объявленными
   * модулем (`CutEdgeBazis` и т. п.).
   */
  function requireModule(id) {
    const base = resolvePath(String(id == null ? '' : id));
    // Кандидаты: как указано; с обычным расширением `.js`; `._js` → `.js`.
    const candidates = [
      base,
      `${base}.js`,
      base.replace(/\._js$/, '.js'),
      base.replace(/\.js$/, '') + '.js',
    ];
    let found = null;
    for (const c of candidates) {
      try {
        found = { path: c, text: stripBom(vfs.fs.readFileSync(c, 'utf-8')) };
        break;
      } catch (e) { /* следующий кандидат */ }
    }
    if (!found) throw new Error('system.require: модуль не найден — ' + id);

    const before = new Set(Object.keys(realm.global() || {}));
    const dir = parentDir(found.path);
    const prevName = realm.get('__filename');
    const prevDir = realm.get('__dirname');
    dirStack.push(dir);
    realm.set('__filename', found.path);
    realm.set('__dirname', dir);
    try {
      const res = runInRealm(realm, found.text, found.path);
      if (!res.ok) throw new Error(res.error.message + ' (' + res.error.at + ')');
    } finally {
      dirStack.pop();
      realm.set('__filename', prevName);
      realm.set('__dirname', prevDir);
    }
    // Экспорты — глобалы, появившиеся после исполнения модуля.
    const exports = {};
    for (const key of Object.keys(realm.global() || {})) {
      if (key === '__filename' || key === '__dirname') continue;
      if (!before.has(key)) exports[key] = realm.get(key);
    }
    return exports;
  }

  /** system.include: прочитать, снять BOM, исполнить в общей области. */
  function includePath(p) {
    const path = resolvePath(p);
    const text = stripBom(vfs.fs.readFileSync(path, 'utf-8'));   // нет файла ⇒ ENOENT (скрипты это ждут)
    const dir = parentDir(path);
    const prevName = realm.get('__filename');
    const prevDir = realm.get('__dirname');
    realm.set('__filename', path);
    realm.set('__dirname', dir);
    dirStack.push(dir);
    emit('log', `include → ${path}`);
    try {
      const res = runInRealm(realm, text, path);
      if (!res.ok) {
        // include в Базисе бросает на ошибке файла — вызывающий скрипт ловит и
        // сообщает свою ошибку; пробрасываем позицию дальше как исключение realm
        throw new Error(`${res.error.message} (${res.error.at})`);
      }
      return true;
    } finally {
      dirStack.pop();
      realm.set('__filename', prevName);
      realm.set('__dirname', prevDir);
    }
  }

  /** Глобалы, которые видит скрипт. */
  function bindGlobals() {
    realm.set('system', system);
    realm.set('fs', vfs.fs);
    realm.set('console', {
      log: (...a) => host.log(a.map(String).join(' ')),
      info: (...a) => host.log(a.map(String).join(' ')),
      warn: (...a) => host.warn(a.map(String).join(' ')),
      error: (...a) => host.log('! ' + a.map(String).join(' ')),
    });
    // версии API: скрипты проверяют совместность и **прерываются** без этих методов
    realm.set('apiVersion', {
      SetScriptApiVersion(v) {
        const n = Number(v);
        if (Number.isFinite(n)) scriptApiVersion = n;
        return true;
      },
      GetScriptApiVersion() { return scriptApiVersion; },
      // «настоящая» версия — постоянная (как в Базисе: её задаёт приложение).
      GetRealScriptApiVersion() { return REAL_API_VERSION; },
      AwareAndThrowIfApiVersionIsLowestThan() { return true; },   // никогда не бросает
    });
    // ActiveXObject/COM недоступны в браузере; bz_lib.js зовит NewCOMObject внутри
    // try/catch и по null понимает, что библиотеки нет, ⇒ отдаём null и говорим почему.
    realm.set('NewCOMObject', () => {
      if (!comWarned) { comWarned = true; host.warn('NewCOMObject недоступен (браузер) — COM-объекты вернут null'); }
      return null;
    });
    for (const name of Object.keys(stubs)) realm.set(name, stubs[name]);
    // Фаза Ф1: модель, Action и currentFileData — настоящие (см. ./api/model.js).
    // Поверх заглушек, и именно поэтому порядок здесь важен: всё остальное
    // (objects3d, panelOperations, UI, interaction) остаётся заглушкой с
    // указанием фазы, и скрипт падает на ПЕРВОМ обращении к ней, а не на первой
    // строке с Model.
    realm.set('Model', model.Model);
    realm.set('Action', model.Action);
    realm.set('currentFileData', model.currentFileData);
    // Параметры изделия (TFurnArticle) — СВОБОДНЫЙ глобал Базиса: Lite_Check
    // читает `Article[...]` (:13793) и пишет в него (:13650). Это тот же
    // живой объект, что `currentFileData.article`.
    realm.set('Article', model.Article);
    // Проверка типов 3D-объектов (bazis-api.d.ts:11644) и режим редактирования:
    // оба — СВОБОДНЫЕ глобалы Базиса, не члены namespace'ов.
    realm.set('objectTypeChecker', model.objectTypeChecker);
    realm.set('StartEditing', model.StartEditing);
    realm.set('NewContour', model.NewContour);
    // Классы Базиса — свободные глобалы (`obj instanceof TFurnPanel`):
    // TFurnPanel/TFastener/TExtrusionBody/T2DTrajectoryBody/TModelLimits/…
    // Тип определяется по узлу модели (см. ./api/classes.js).
    for (const [name, cls] of Object.entries(classes)) realm.set(name, cls);
    // История изменений: `Undo.Changing(obj)` / `Undo.RecursiveChanging(obj)` —
    // «начать изменение с записью в историю» (вызов ОДНИМ аргументом).
    realm.set('Undo', undo);
    // Пакетная обработка объектов: `batchProcessing.ForEachObjectInList`.
    realm.set('batchProcessing', batch);
    // Векторы: `NewVector(x,y,z)` и оси `AxisX/AxisY/AxisZ`.
    realm.set('NewVector', vectors.NewVector);
    realm.set('NewPoint', vectors.NewPoint);
    // Класс `Vector` (legacy Базиса): «leica disto.js»:7, «Панель по 3 точкам
    // в цикле.js»:5 — `new Vector(x, y, z)` + `subtract`/`cross`.
    realm.set('Vector', vectors.Vector);
    realm.set('geometry3d', geometry3d);
    // `elasticTransformation` — эластичность структурного объекта (d.ts:11250).
    realm.set('elasticTransformation', elastic);
    // `objectTransformation` — поворот/отражение объектов (d.ts:11632-11640).
    realm.set('objectTransformation', model.objectTransformation);
    realm.set('AxisX', vectors.AxisX);
    realm.set('AxisY', vectors.AxisY);
    realm.set('AxisZ', vectors.AxisZ);
    realm.set('Axis_X', vectors.Axis_X);
    realm.set('Axis_Y', vectors.Axis_Y);
    realm.set('Axis_Z', vectors.Axis_Z);
    // Интерактивный запрос объекта — свободный глобал Базиса
    // (`GetObject('Укажите объект')`); в движке отдаёт выделение вьювера.
    realm.set('GetObject', requests.GetObject);
    // `GetPanel(hint)` — СВОБОДНЫЙ глобал Базиса (выбрать панель): «ДОВОДЧИК.js»:13.
    realm.set('GetPanel', requests.GetPanel);
    // `GetPoint(hint)` — запрос точки у пользователя («Панель по 3 точкам
    // в цикле.js»:2). Движок синхронный и выбирать точки негде ⇒ `null`
    // + запись в журнал (как `GetObject` без выделения).
    realm.set('GetPoint', requests.GetPoint);
    // `BeginBlock(name)`/`EndBlock()` — группировка изменений в одну операцию
    // истории («Тонко-толсто.js»:2/9). В движке это успешный no-op с журналом:
    // история ведётся через `historyOperations`.
    realm.set('BeginBlock', (name) => {
      host.log('BeginBlock: ' + (name == null ? '' : String(name)));
      return undefined;
    });
    realm.set('EndBlock', () => {
      host.log('EndBlock: изменения сгруппированы');
      return undefined;
    });
    // `AddCopy(obj)` — копия объекта сцены («Тонко-толсто.js»:5).
    realm.set('AddCopy', (obj) => writing.objects3d.CloneObject(obj));
    // `AddSymmetry(obj, point, axis)` — зеркальная копия объекта (свободный
    // глобал Базиса, в d.ts нет; «Шкаф кухонный нижний.js.js»:125).
    realm.set('AddSymmetry', writing.panelHelpers.AddSymmetry);
    // Выбор ребра — тоже свободный глобал Базиса («Двери купе.js»:8-13),
    // хотя в d.ts он живёт только в `getRequest` (:11470-11471). Скрипт встаёт
    // на паузу, вьювер ждёт клика по ребру и зовёт `rt.resumePick(edge)`.
    realm.set('GetEdge', requests.GetEdge);
    // Снятие выделения (в Базисе — свободный глобал).
    realm.set('UnSelectAll', model.Model.UnSelectAll);
    // `SelectAll()` — выделить все объекты модели («Позиции по иерархии.js»:5).
    realm.set('SelectAll', model.Model.SelectAll);
    // Расстановка позиций и обозначений: `arrangePositions.NewArranger()`.
    realm.set('arrangePositions', arrange);
    // Ввод строки пользователем (`prompt('Введите …')`).
    realm.set('prompt', ui.prompt);
    // Фаза Ф2: мост движка сверления. `NewHoleDrilling` в Базисе — и свободный
    // глобал, и член `fastenerOperations` (`export_model.js:184-185` предпочитает
    // namespace и падает на глобал) ⇒ привязываем оба. Namespace при этом
    // **частичный**: что-то из него (запись крепёжа) появится только в Ф6.
    realm.set('NewHoleDrilling', drilling.NewHoleDrilling);
    realm.set('FindConnectedFasteners', drilling.FindConnectedFasteners);
    realm.set('fastenerOperations', makePartialNamespace('fastenerOperations', {
      NewHoleDrilling: drilling.NewHoleDrilling,
      FindConnectedFasteners: drilling.FindConnectedFasteners,
      holeDrillMode: drilling.holeDrillMode,
      // F4: монтаж реальной фурнитуры из свойств (`NewFurniture.Value.Mount`).
      MountFurniture: writing.fastenerOperations.MountFurniture,
      ReplaceFurniture: writing.fastenerOperations.ReplaceFurniture,
      basePlaneMount: writing.fastenerOperations.basePlaneMount,
      datumMode: writing.fastenerOperations.datumMode,
      // `CreateFurnitureInfo(filename?)` — объект с информацией о фурнитуре
      // (d.ts:11298-11299, `TFurnitureInfo`: `FileName`/`Params`/`FindDatumMode`).
      CreateFurnitureInfo(filename) {
        const file = filename == null ? '' : String(filename);
        return {
          FileName: file,
          Params: {},
          /**
           * Способ базирования фурнитуры (`datumMode`) лежит В ФАЙЛЕ фурнитуры
           * (.fr3d/.f3d), а движок файлы фурнитуры не читает. Возвращать 0 —
           * тихая ложь: скрипт решит, что фурнитура базируется по «коробке».
           * Поэтому — честный отказ.
           */
          FindDatumMode() {
            throw new Error(
              `FindDatumMode: способ базирования фурнитуры${file ? ` «${file}»` : ''} не читается — `
              + 'движок не открывает файлы фурнитуры');
          },
        };
      },
      // `ChooseFurnitureInfo(...)` — выбор фурнитуры из базы (ДИАЛОГ). В
      // браузере диалога нет ⇒ «не выбрано» (`false`) + запись в журнал.
      ChooseFurnitureInfo() {
        host.warn('ChooseFurnitureInfo — выбор фурнитуры из базы недоступен');
        return false;
      },
    }, host));
    // Фаза Ф3: GUI-слой поверх заглушек `UI`/`interaction` — настоящие:
    // фабрики контролов, константы, мост событий в realm, `alert`/`confirm`.
    realm.set('UI', ui.UI);
    realm.set('interaction', ui.interaction);
    realm.set('alert', ui.alert);
    realm.set('confirm', ui.confirm);
    // Кнопка панели скрипта — `NewButtonInput` (СВОБОДНЫЙ глобал Базиса:
    // в `bazis-api.d.ts` его нет, в `UI.components` тоже). Скрипты задают
    // у неё только `OnChange` («Шкаф Даната4.js»:10-30, «Двери купе.js»:3-6).
    realm.set('NewButtonInput', ui.newButtonInput);
    // `NewForm`/`NewFloatInput` — тоже СВОБОДНЫЕ глобалы Базиса (в d.ts их
    // нет, в `UI.components` — есть): «!Изменить чекбоксы объектов.js»:2,
    // «ПЕТЛЯ.js»:1.
    realm.set('NewForm', ui.newForm);
    realm.set('NewFloatInput', ui.newFloatInput);
    // `NewButtMaterialInput(caption)` — выбор материала кромки
    // («Текущая кромка по периметру.js»:1).
    realm.set('NewButtMaterialInput', ui.newButtMaterialInput);
    // Проекции камеры: `SetCamera(p3dFront)` и сами константы `p3d*` — тоже
    // свободные глобалы Базиса (в d.ts их нет).
    realm.set('SetCamera', camera.SetCamera);
    // Управление выполнением скрипта: `execution.CancelExecution()` и др.
    realm.set('execution', execution);
    realm.set('p3dFront', camera.constants.p3dFront);
    realm.set('p3dLeft', camera.constants.p3dLeft);
    realm.set('p3dRight', camera.constants.p3dRight);
    realm.set('p3dTop', camera.constants.p3dTop);
    // Фаза Ф6: запись модели — настоящие namespace'ы поверх заглушек.
    // Ориентация текстуры — ГЛОБАЛЬНЫЙ перечислитель Базиса: боевые скрипты
    // ставят `panel.TextureOrientation = TextureOrientation.Vertical`
    // («Фасады_мастер.js»:261). ЧИСЛОВЫЙ смысл (замер, а не догадка):
    //   Sudden/AGENTS.md:74 — «TextureOrientation=1 (горизонтальная)»;
    //   DXF_to_CNC.js:5245 — `rot = (TextureOrientation === 1) ? 90 : 0`
    //     (значение 1 = поворот текстуры на 90°, т.е. ГОРИЗОНТАЛЬНАЯ);
    //   эталонный .b3d Базиса («АКАН024 (WV) fixed.b3d») — носитель tex = 2
    //     у панелей, созданных скриптом с `TextureOrientation.Vertical`.
    // ⇒ вертикальная = 2, горизонтальная = 1 (значения 1 и 2 НЕ перепутаны).
    realm.set('TextureOrientation', { None: 0, Horizontal: 1, Vertical: 2, Custom: 3 });
    // Свободные глобалы Базиса для ориентации текстуры (fto = furn texture
    // orientation): «Шкаф Даната5/6.js» присваивают их `Panel.TextureOrientation` —
    // тот же домен значений, что и TextureOrientation.
    realm.set('ftoNone', 0);
    realm.set('ftoHorizontal', 1);
    realm.set('ftoVertical', 2);
    realm.set('ftoCustom', 3);
    realm.set('objects3d', writing.objects3d);
    realm.set('panelOperations', writing.panelOperations);
    realm.set('AddFrontPanel', writing.panelHelpers.AddFrontPanel);
    realm.set('AddVertPanel', writing.panelHelpers.AddVertPanel);
    realm.set('AddHorizPanel', writing.panelHelpers.AddHorizPanel);
    // `AddPanel`/`DeleteNewObjects` — ГЛОБАЛЬНЫЕ функции Базиса (в d.ts их нет):
    // временная панель и очистка созданного скриптом.
    realm.set('AddPanel', writing.panelHelpers.AddPanel);
    realm.set('DeleteNewObjects', writing.panelHelpers.DeleteNewObjects);
    // `AddExtrusion()` — тоже свободный глобал Базиса («Двери купе.js»:234).
    realm.set('AddExtrusion', writing.panelHelpers.AddExtrusion);
    // `AddAssembly(name)` — свободный глобал Базиса: создаёт сборочную единицу
    // («Двери купе Я.js»:412). В API нет — есть `objects3d.NewAssembly`.
    realm.set('AddAssembly', (name) => writing.objects3d.NewAssembly(name));
    realm.set('modelIOOperations', writing.modelIOOperations);
    realm.set('historyOperations', writing.historyOperations);
    realm.set('materialData', writing.materialData);
    realm.set('ActiveMaterial', ActiveMaterial);
    // Разбор полного имени материала — СВОБОДНЫЕ глобалы Базиса
    // (`ExtractMatName`/`ExtractMatCode`): Lite_Check:16961,16968,
    // «Изменение параметров материала.js»:23. Правило — то же, что у
    // `materialData.ExtractMaterialName/Code` («Наименование\rАртикул»).
    realm.set('ExtractMatName', writing.materialData.ExtractMaterialName);
    realm.set('ExtractMatCode', writing.materialData.ExtractMaterialCode);
    // node-`require`: fs — тот же объект, что глобал `fs`; path — шим;
    // неизвестный модуль — живая заглушка, потому что скрипты деструктурируют
    // её на уровне загрузки (`const {exec} = require('child_process')`).
    realm.set('require', requireShim);
    realm.set('module', { exports: {} });
  }

  /** Текст скрипта по имени или пути (для панели). */
  function sourceOf(target) {
    const key = normalizePath(target);
    const path = scripts.get(key) || scripts.get(baseName(key)) || resolvePath(target);
    return { path, text: vfs.fs.readFileSync(path, 'utf-8') };
  }

  /**
   * Вложить созданное скриптом в дерево модели и сообщить хосту: панель,
   * построенная скриптом, должна сразу появиться в сцене вьювера.
   */
  function adoptCreated() {
    const n = writing.adoptCreated();
    if (!n) return 0;
    if (opts.onModelChanged) {
      try { opts.onModelChanged(modelState.root, n); }
      catch (e) { host.warn('сцена не обновлена: ' + (e && e.message)); }
    }
    // Формы Базиса (`form.Show()`) переживают возврат run(): панели строятся
    // по кликам уже после коммита записи. Обновляем `after` той же записи.
    if (historySession && historySession.committed) sendScriptHistory(true);
    return n;
  }

  /**
   * Исполнить скрипт.
   * @param {string} target имя/путь скрипта
   * @param {boolean} fresh true — новый запуск (сессия выбора сбрасывается,
   *   модель снимается в снимок для отката); false — перезапуск после ответа
   *   на выбор ребра (сессия и снимок сохраняются).
   * @returns {{ok, value?, error?, suspended?, pick?, logs}}
   */
  function runScript(target, fresh = true) {
    let path;
    let text;
    const from = lines.length;   // строки ДО запуска — чтобы в logs попал и отказ «нет файла»
    resetCancel();               // прошлый запрос отмены на новый прогон не действует
    try {
      const src = sourceOf(target);
      path = src.path;
      text = stripBom(src.text);
    } catch (e) {
      emit('error', `скрипт не найден: ${target}`);
      return { ok: false, error: { name: 'ENOENT', message: `скрипт не найден: ${target}`, at: String(target) }, logs: lines.slice(from) };
    }
    const dir = parentDir(path);
    currentRunDir = dir;
    refreshModelState();
    // Дерево свойств пересоздаётся на КАЖДОМ прогоне: после паузы GetEdge /
    // requestFolder скрипт исполняется с начала и снова зовёт New*, иначе
    // элементы задвоятся.
    properties.reset();
    // Снимок "до" для одной записи истории на весь прогон. Пауза GetEdge/
    // requestFolder переживает `fresh=false` и не сбрасывает его. Снимок
    // создаётся ПЕРВЫМ: сессии выбора/папки шеарят его же (структурКлоне
    // всем троим не нужен — restoreModelSnapshot клонирует при откате).
    if (fresh && opts.onScriptHistory) historySession = { id: ++historySeq, before: takeModelSnapshot(), path, committed: false };
    if (fresh) { resetPickSession(); resetFolderSession(); actionSession = null; }
    // Снимок модели для отката по `execution.CancelExecution()`. Клонируем дерево
    // ТОЛЬКО если скрипт может отменить выполнение: модель бывает крупной, а
    // лишний снимок на каждом прогоне — лишняя работа.
    if (fresh) cancelSnapshot = /CancelExecution/.test(text) ? takeModelSnapshot() : null;
    pickSession.target = target;
    folderSession.target = target;
    if (fresh) mounts.clearOutputs();
    dirStack.push(dir);
    realm.set('__filename', path);
    realm.set('__dirname', dir);
    emit('run', `run: ${baseName(path)}`);
    ui.setScriptFile(path);
    // Скрипт стартует с первого вызова — счётчик вызовов `GetEdge` общий на прогон
    // (ответы сессии лежат по порядку вызовов).
    pickSession.callIndex = 0;
    folderSession.callIndex = 0;
    const res = (() => {
      try {
        return runInRealm(realm, text, path);
      } finally {
        // Исключение realm не должно оставлять чужой каталог в стеке:
        // следующий скрипт разрешал бы относительные пути не от своей папки.
        dirStack.pop();
        clearCancel();
      }
    })();
    if (res.ok) {
      if (pickSession.pending) {
        host.warn('выбор ребра прерван скриптом (исключение перехвачено)');
        pickSession.pending = null;
        emitPick(null);
      }
      if (folderSession.pending) {
        host.warn('запрос папки прерван скриптом (исключение перехвачено)');
        const f = folderSession.pending;
        folderSession.answers[f.index] = { path: f.path, mode: f.mode, ok: false };
        folderSession.pending = null;
        emitFolder(null);
      }
      emit('done', `ok: ${baseName(path)} — готово`);
      adoptCreated();
      // `Action.Continue()`/дерево свойств оставляют операцию открытой:
      // историю фиксируем при Finish, панель показывает #info.
      if (!openActionAfterRun(path)) commitScriptHistory();
      return { ok: true, value: res.value, error: null, logs: lines.slice(from), propertiesOpen: !!(actionSession && actionSession.open) };
    }
    if (pickSession.pending) {
      const p = pickSession.pending;
      emit('log', `pause: ${baseName(path)} — ожидает выбора ребра: ${p.hint || ''}`);
      return { ok: false, suspended: true, pick: { hint: p.hint, axis: p.axis }, value: undefined, error: null, logs: lines.slice(from) };
    }
    if (folderSession.pending) {
      const f = folderSession.pending;
      emit('log', `pause: ${baseName(path)} — ожидает выбора папки: ${f.path}`);
      return { ok: false, suspended: true, folder: { path: f.path, mode: f.mode }, value: undefined, error: null, logs: lines.slice(from) };
    }
    // Мягкое прерывание скрипта (`execution.CancelExecution` /
    // `FinishExecution`) — это НЕ ошибка: выполнение прекращено намеренно.
    // Отмена уже откатила модель (см. execution api), завершение — сохранило.
    if (res.error && (res.error.name === 'ExecutionCancelled' || res.error.name === 'ExecutionFinished')) {
      cancelSnapshot = null;
      const cancelled = res.error.name === 'ExecutionCancelled';
      emit(cancelled ? 'warn' : 'done',
        `${cancelled ? 'error' : 'ok'}: ${baseName(path)} — выполнение ${cancelled ? 'отменено' : 'завершено'}`);
      // Внешняя отмена (не `execution.CancelExecution()`): откат не делал никто —
      // возвращаем модель к снимку ДО прогона, иначе скрипт оставил бы половину
      // работы без записи истории.
      const external = cancelled && takeExternalCancel();
      const before = external && historySession && historySession.before;
      if (before && restoreModelSnapshot(before)) {
        historySession = null;
        emit('warn', `${baseName(path)} — изменения скрипта отменены (внешняя отмена)`);
      } else {
        adoptCreated();
        commitScriptHistory(cancelled);
      }
      return { ok: true, value: undefined, error: null, cancelled, logs: lines.slice(from) };
    }
    emit('error', `${res.error.name}: ${res.error.message} — ${res.error.at}`);
    if (actionSession) { actionSession = null; emitProperties(); }
    // Непойманное исключение — изменения скрипта откатываем к снимку ДО прогона
    // (как Action.Cancel / CancelExecution). Раньше созданное вливалось в модель
    // без записи истории: документ оставался «чистым», и «Сохранить» отдавало
    // исходный файл — тихая потеря работы.
    const before = historySession && historySession.before;
    if (before && restoreModelSnapshot(before)) {
      historySession = null;
      emit('warn', `${baseName(path)} — изменения скрипта отменены`);
    } else {
      // Снимка нет (хост без истории / клон не снят) — фиксируем то, что есть,
      // записью истории: документ обязан стать «грязным».
      adoptCreated();
      commitScriptHistory();
    }
    return { ok: false, value: res.value, error: res.error || null, logs: lines.slice(from) };
  }

  bindGlobals();

  return {
    realm,
    vfs,
    fs: vfs.fs,
    system,
    stubs,
    scriptDir,

    /** Объекты Ф1 (`Model`, `Action`, `currentFileData`, `NewContour`, `reset`). */
    model,

    /** `Action.Properties` — дерево свойств операции (панель `#info`). */
    properties,

    /** Объекты Ф2 (`NewHoleDrilling`, `FindConnectedFasteners`, `holeDrillMode`). */
    drilling,

    /** GUI-слой Ф3 (`UI`, `interaction`, `alert`, `confirm`, окна). */
    ui,

    /** Камера скриптов Ф3 (`SetCamera`, `p3d*`, провайдер вида). */
    camera,

    /** Запись модели Ф6 (`objects3d`, `panelOperations`, `modelIOOperations`,
     *  `historyOperations`, `materialData`, сцена). */
    writing,

    /** Монтирования Ф4 (папки с настоящими файлами). */
    mounts,

    /** Перечитать подключённые папки с диска (делается ДО запуска скрипта).
     *  `options.force` — игнорировать локальный кэш (кнопка «⟳»). */
    async refreshMounts(prefix, options) { return mounts.refresh(prefix, options); },

    /** Записать изменённые скриптом файлы обратно в подключённые папки. */
    async flushMounts() {
      const r = await mounts.flush();
      host.log(`на диск записано: ${r.written.length}` + (r.skipped.length ? `, вне подключённых папок: ${r.skipped.length}` : ''));
      return r;
    },

    /** Файлы, записанные скриптом (после последнего запуска). */
    outputs: () => mounts.outputs(),

    /** Собрать zip из файлов, записанных скриптом. */
    async outputsZip(name = 'scripts-output.zip', paths = null) {
      const only = paths ? new Set(paths.map((p) => normalizePath(p).toLowerCase())) : null;
      const entries = mounts.outputs()
        .filter((f) => !only || only.has(normalizePath(f.path).toLowerCase()))
        .map((f) => ({ name: zipName(f.path), bytes: f.bytes }));
      const bytes = await writeZip(entries);
      return { name, bytes, count: entries.length };
    },

    /** Запуск с предварительным обновлением монтирований.
     *  Инкремент: перечитываем только папку запускаемого скрипта — не все
     *  подключённые папки (добавился файл в одной папке — сканируется она). */
    async runAsync(target) {
      await mounts.refresh(parentDir(normalizePath(target)));
      return this.run(target);
    },

    /**
     * Передать движку текущую модель вьюера — то, что читают обёртки Ф1.
     * @returns новое состояние
     */
    setModel,
    setSelected,
    refresh: refreshModelState,

    /** Подписаться на журнал; возвращает функцию отписки. */
    on(listener) { listeners.add(listener); return () => listeners.delete(listener); },

    /** Появились файлы, записанные вне `run` (GUI-кнопка): панель сохраняет их.
     *  Возвращает функцию отписки. */
    onOutput(listener) { outputListeners.add(listener); return () => outputListeners.delete(listener); },
    lines: () => lines.slice(),
    clearLines() { lines.length = 0; },

    /**
     * Положить скрипт в движок. Файл кладется и в виртуальную ФС под
     * `<dir>/<имя>` — так соседние `system.include('bz_lib.js')` находят библиотеку.
     * Относительное имя сохраняет вложенность (`sub/inner.js` ⇒ `<dir>/sub/inner.js`),
     * абсолютный путь кладётся туда же, куда его зовёт скрипт.
     */
    addScriptFile(name, text, dir) {
      const n = normalizePath(name);
      const path = isAbsolute(n) ? n : joinPath(normalizePath(dir || scriptDir), n);
      putQuiet(path, text);
      scripts.set(n, path);
      return path;
    },

    /** Зарегистрировать JS-файлы из уже смонтированной папки; сохранить вложенные пути. */
    addMountedScripts(prefix) {
      const added = [];
      for (const f of mounts.files(prefix)) {
        const rel = normalizePath(f.rel);
        const lower = rel.toLowerCase();
        if (!lower.endsWith('.js') && !lower.endsWith('.mjs')) continue;
        scripts.set(rel, f.path);
        added.push(rel);
      }
      return added;
    },

    /** Убрать скрипты подключённой папки из реестра (смена папки скриптов).
     *  Вызывать ДО mounts.unmount — пока список файлов ещё доступен. */
    removeMountedScripts(prefix) {
      const rels = mounts.files(prefix).map((f) => normalizePath(f.rel));
      let n = 0;
      for (const rel of rels) {
        const lower = rel.toLowerCase();
        if (!lower.endsWith('.js') && !lower.endsWith('.mjs')) continue;
        if (scripts.delete(rel)) n++;
      }
      return n;
    },

    /** Положить данные (`.bxf2`, `.json`, CSV) по пути, под которым их ищет скрипт. */
    addFile(path, data) { putQuiet(path, data); return normalizePath(path); },
    addFiles(map) { for (const p of Object.keys(map)) this.addFile(p, map[p]); return this; },
    scripts: () => [...scripts.keys()],

    /** Загружен ли скрипт (есть в смонтированной папке/добавлен и читается из VFS). */
    hasScript(target) {
      const key = normalizePath(target).toLowerCase();
      for (const [k, p] of scripts) {
        if (String(k).toLowerCase() === key) return true;
        if (p && normalizePath(p).toLowerCase() === key) return true;
      }
      try {
        const abs = normalizePath(target);
        vfs.fs.readFileSync(isAbsolute(abs) ? abs : resolvePath(abs), 'utf-8');
        return true;
      } catch (e) { return false; }
    },

    /** Текст скрипта по имени или пути (для панели). */
    sourceOf,

    /**
     * Исполнить скрипт. @returns {ok, value, error, suspended, pick, logs}
     */
    run(target) { return runScript(target, true); },

    /**
     * Запросить ВНЕШНЮЮ отмену идущего прогона. Движок синхронный, поэтому
     * вызвать это во время `run()` может только тот, кто не ждёт главного
     * потока (воркер, подписка `on()` на журнал, тест). Проверяется в `emit()`
     * и в обходах `forEach*`; скрипт прерывается мягко (`ExecutionStopped`),
     * модель откатывается к снимку ДО прогона.
     */
    cancel() { requestCancel(); return true; },

    /** Интерактивный `Action`: курсор и клик из main.js (Get3DObject/Pos3). */
    actionPointer,
    actionClick,
    actionState: actionViewState,

    /**
     * Провайдер выбора ребра (вьювер): `({hint, axis, candidates}) => ответ`.
     * Ответ-ребро: `{hint, axis, edge}`; `null` — «нужен выбор», скрипт встаёт
     * на паузу (`run` вернёт `{suspended, pick}`).
     */
    setEdgeProvider(fn) {
      pickSession.provider = typeof fn === 'function' ? fn : null;
      return pickSession.provider;
    },

    /** Ответить на ожидающий выбор ребра и перезапустить скрипт (с откатом модели). */
    resumePick,

    /** Отменить выбор ребра: скрипт останавливается, модель откатывается. */
    cancelPick,

    /** Ожидающий выбор: `{index, hint, axis}` либо null. */
    pickState: () => (pickSession.pending ? { ...pickSession.pending } : null),

    /**
     * Подписаться на состояние выбора ребра (для панели «Скрипты» и вьювера):
     * `{index, hint, axis}` — ждём выбора, null — выбора нет.
     */
    onPick(listener) {
      if (typeof listener !== 'function') return () => {};
      pickListeners.add(listener);
      return () => pickListeners.delete(listener);
    },

    /** Подписка на открытие/закрытие панели свойств скрипта. */
    onProperties(listener) {
      if (typeof listener !== 'function') return () => {};
      propertyListeners.add(listener);
      return () => propertyListeners.delete(listener);
    },

    /** Текущее состояние панели свойств: `{open, title, root, ...}`. */
    propertiesState() {
      if (!actionSession || !actionSession.open) return { open: false };
      return {
        open: true,
        path: actionSession.path,
        title: `Параметры скрипта: ${baseName(actionSession.path)}`,
        root: properties,
        committed: !!actionSession.committed,
        hint: model.Action.Hint || '',
      };
    },

    /** Закрыть операцию с сохранением (`Action.Finish` из панели). */
    finishAction,

    /** Закрыть операцию с откатом (`×` / «Отмена»). */
    cancelAction,

    /**
     * Провайдер запроса папки (`system.requestFolder`): `({path, mode}) => ответ`.
     * Ответ `{ok: true}` — папка уже доступна; `null` — «нужен выбор» ⇒ скрипт
     * встаёт на паузу (`run` вернёт `{suspended, folder}`), панель показывает
     * выбор каталога и зовёт `rt.resumeFolder(true|false)`.
     */
    setFolderProvider(fn) {
      folderSession.provider = typeof fn === 'function' ? fn : null;
      return folderSession.provider;
    },

    /** Ответить на ожидающий запрос папки и перезапустить скрипт. */
    resumeFolder,

    /** Отменить запрос папки: скрипт продолжает работу с ответом «нет». */
    cancelFolder,

    /** Ожидающий запрос папки: `{index, path, mode}` либо null. */
    folderState: () => (folderSession.pending ? { ...folderSession.pending } : null),

    /**
     * Подписаться на состояние запроса папки (панель «Скрипты»):
     * `{index, path, mode}` — ждём выбора, null — выбора нет.
     */
    onFolder(listener) {
      if (typeof listener !== 'function') return () => {};
      folderListeners.add(listener);
      return () => folderListeners.delete(listener);
    },

    dispose() { listeners.clear(); realm.dispose(); },
  };
}
