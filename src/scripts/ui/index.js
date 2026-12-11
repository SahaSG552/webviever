// ui/index.js — namespace `UI`, мост в realm и глобалы `alert`/`confirm`.
//
// Здесь сходятся три вещи:
//   1. **Фабрики** `UI.components.New*` — скрипт создаёт контролы, получает
//      объект-контрол и настраивает его (VCL-стиль: `Left`, `Caption`, `OnClick`).
//   2. **Мост событий**: клик по кнопке в DOM должен вызвать функцию, объявленную
//      в realm. Функцияrealm не пересекает границу с DOM-объектом, поэтому
//      обработчик кладётся во временный глобал realm и вызывается оттуда —
//      так исключение приходит из области скрипта (с его sourceURL), а не из
//      вьювера.
//   3. **Глобалы** `alert`/`confirm` и namespace `interaction` — скрипты зовут их
//      без `UI.`.
//
// Константы `UI.constants` — значения, а не функции (см. ./constants.js): в
// Базисе это перечисления, скрипты кладут их прямо в свойства.

import { createUiConstants } from './constants.js';
import {
  Form, Label, Button, ButtonInput, CheckBox, TextEdit, GroupBox, ScrollBox, ListBox, ComboBox, StringGrid, FloatInput, ButtMaterialInput, Panel,
} from './controls.js';
import { createDomRenderer } from './dom.js';
import { runInRealm } from '../sandbox.js';

const FACTORIES = {
  NewForm: Form,
  NewLabel: Label,
  NewButton: Button,
  NewCheckBox: CheckBox,
  NewTextEdit: TextEdit,
  NewGroupBox: GroupBox,
  NewPanel: Panel,
  NewScrollBox: ScrollBox,
  NewListBox: ListBox,
  NewComboBox: ComboBox,
  NewStringGrid: StringGrid,
  NewFloatInput: FloatInput,
  NewButtMaterialInput: ButtMaterialInput,
};

const HANDLER_GLOBAL = '__bvUiHandler';
const SENDER_GLOBAL = '__bvUiSender';

/**
 * GUI-слой скриптов: `UI`, `interaction`, `alert`, `confirm`.
 * @param {{realm:object, host?:object, document?:Document, interaction?:object,
 *   onGuiHandled?:Function}} opts
 */
export function createUiApi(opts = {}) {
  const realm = opts.realm;
  const host = opts.host || { log() {}, warn() {} };
  const doc = opts.document || null;
  const forms = new Set();
  let seq = 0;
  let scriptFile = '';

  const ctx = {
    forms,
    nextId() { return ++seq; },
    invalidate() { renderer.schedule(); },
  };

  const renderer = createDomRenderer({
    doc,
    getForms: () => forms,
    dispatch: (ctl, eventName) => fire(ctl, eventName),
  });

  /** Вызвать обработчик скрипта из realm (ошибка приходит как ошибка скрипта). */
  function callHandler(handler, sender) {
    realm.set(HANDLER_GLOBAL, handler);
    realm.set(SENDER_GLOBAL, sender);
    try {
      return runInRealm(realm, `${HANDLER_GLOBAL}(${SENDER_GLOBAL});`, scriptFile || 'ui-handler.js');
    } finally {
      realm.delete(HANDLER_GLOBAL);
      realm.delete(SENDER_GLOBAL);
    }
  }

  function fire(ctl, eventName) {
    const handler = ctl.handlerFor(eventName);
    if (typeof handler !== 'function') return;
    const res = callHandler(handler, ctl);
    // Обработчик GUI мог СОЗДАТЬ объекты модели (кнопка «Построить» боевого
    // «Фасады_мастер.js» кладёт панели и крепёж). Прогон уже завершён —
    // если не вложить созданное в дерево сейчас, сцена вьювера не узнает о
    // новых узлах: «панели построены», а канвас пуст. Хук пуст, когда
    // обработчик ничего не создал (adoptCreated → 0 без домов).
    if (typeof opts.onGuiHandled === 'function') {
      try { opts.onGuiHandled(); }
      catch (e) { host.warn('сцена не обновлена: ' + (e && e.message)); }
    }
    if (!res.ok) host.warn(`обработчик ${eventName}: ${res.error.message} (${res.error.at})`);
  }

  const components = {};
  for (const [name, Klass] of Object.entries(FACTORIES)) {
    components[name] = (...args) => {
      const owner = args[0] || null;
      const parent = args[1] || owner;
      const ctl = new Klass(ctx, owner, parent);
      if (parent && typeof parent.addChild === 'function') parent.addChild(ctl);
      return ctl;
    };
  }

  const UI = { components, constants: createUiConstants(), dialogs: null };

  /**
   * `UI.dialogs.MessageBox` / `UI.dialogs.ErrorBox` (bazis-api.d.ts:12165-12169) —
   * окно с сообщением / с ошибкой. Оба — **void**: скрипт ждёт окно, а не
   * значение (156 и 50 обращений в боевых скриптах: «AnimationAxisEditor20.js»:58,
   * «AutoTest20.js»:19, «CleanModelForProduction20.js»:245).
   *
   * Движок синхронный и без VCL ⇒ показываем модальное окно браузера
   * (`window.alert`), а само сообщение пишем в журнал: пользователь видит
   * его в панели «Скрипты», а тесты — в `rt.lines()`. `ErrorBox` — в журнал
   * предупреждений (`warn`), `MessageBox` — обычной строкой (`log`).
   */
  const DIALOG_BUTTONS = Object.freeze({
    abort: 'abort', all: 'all', cancel: 'cancel', close: 'close',
    ignore: 'ignore', no: 'no', noToAll: 'noToAll', ok: 'ok',
    retry: 'retry', yes: 'yes', yesToAll: 'yesToAll',
  });
  const dialogs = {
    /** Перечисления API (bazis-api.d.ts:12211-12224). */
    DialogMessageButton: DIALOG_BUTTONS,
    DialogMessageResult: DIALOG_BUTTONS,
    DialogMessageType: Object.freeze({
      confirmation: 'confirmation', error: 'error', info: 'info', information: 'info', warning: 'warning',
    }),
    MessageBox(message) {
      const text = message == null ? '' : String(message);
      host.log(`MessageBox: ${text}`);
      showAlert(text);
      return undefined;
    },
    ErrorBox(message) {
      const text = message == null ? '' : String(message);
      host.warn(`ErrorBox: ${text}`);
      showAlert(text);
      return undefined;
    },
    /**
     * `RunInputQueryDialog(caption, prompt, items, ref)` — запрос строки у
     * пользователя; ответ кладётся в `ref.value` (ReferenceObject), возвращается
     * `true` (подтверждено) / `false` (отменено).
     * Замер: «РедактПарКрепежа.js»:12-17, «FindObjectByUID20.js»:12.
     * Диалога Базиса в браузере нет ⇒ спрашиваем обычным `prompt`.
     */
    RunInputQueryDialog(caption, prompt, items, ref) {
      const question = prompt == null ? String(caption || '') : String(prompt);
      const answer = nativeDialog('prompt', question);
      if (answer === null || answer === undefined) return false;
      if (ref && typeof ref === 'object') ref.value = String(answer);
      return true;
    },
    /**
     * `RunOpenFileDialog(...)` — выбор файла. В браузере файлового диалога нет
     * ⇒ пустой результат + запись в журнал.
     */
    RunOpenFileDialog() {
      host.warn('RunOpenFileDialog — выбор файла недоступен в браузере');
      return '';
    },
    /**
     * `RunMessageDialog(message, type, buttons)` — синхронный диалог с набором
     * кнопок. В браузере: yes/no → `confirm`, остальное → `alert` и первая
     * доступная кнопка. Возвращаем строку из `DialogMessageResult`.
     */
    RunMessageDialog(message, type, buttons) {
      const set = buttons && typeof buttons.forEach === 'function' ? new Set(buttons) : new Set();
      const text = message == null ? '' : String(message);
      if (set.has('yes') || set.has('no')) {
        const yes = !!nativeDialog('confirm', text);
        return yes ? 'yes' : 'no';
      }
      if (type === 'error') host.warn(`RunMessageDialog: ${text}`);
      else host.log(`RunMessageDialog: ${text}`);
      showAlert(text);
      if (set.has('ok')) return 'ok';
      if (set.has('close')) return 'close';
      if (set.has('cancel')) return 'cancel';
      for (const b of set) return b;
      return 'ok';
    },
    RunYesNoDialog(message, type) {
      const text = message == null ? '' : String(message);
      const yes = !!nativeDialog('confirm', text);
      return yes;
    },
    RunDirectorySelectDialog(caption, defaultPath) {
      host.warn('RunDirectorySelectDialog — выбор папки через requestFolder');
      return defaultPath == null ? '' : String(defaultPath);
    },
    RunSaveFileDialog() {
      host.warn('RunSaveFileDialog — сохранение через modelIOOperations');
      return '';
    },
  };
  UI.dialogs = dialogs;

  // ── Панель кнопок скрипта (`NewButtonInput`) ──────────────────────────────
  //
  // В Базисе `NewButtonInput` создаёт кнопку на панели ввода скрипта: скрипт
  // заводит несколько кнопок ('V', 'X', '<', '>' — «Шкаф Даната4.js»:10-30) и
  // ждёт, пока пользователь нажмёт нужную. Наш рендерер рисует ОКНА, поэтому
  // кнопки кладём в неявную форму-панель: она появляется вместе с первой
  // кнопкой и живёт, пока её создал скрипт.
  let buttonPanel = null;

  function ensureButtonPanel() {
    if (!buttonPanel) {
      buttonPanel = new Form(ctx, null, null);
      buttonPanel.Caption = '';
      buttonPanel.Left = 16;
      buttonPanel.Top = 16;
      buttonPanel.Width = 220;
      buttonPanel.Height = 72;
      buttonPanel.Show();
    }
    return buttonPanel;
  }

  /**
   * `NewButtonInput('Построить')` — СВОБОДНЫЙ глобал Базиса (в `bazis-api.d.ts`
   * его нет, в `UI.components` тоже). Возвращает кнопку, у которой скрипты
   * задают `OnChange` — он срабатывает по клику.
   */
  function newButtonInput(caption) {
    const panel = ensureButtonPanel();
    const ctl = new ButtonInput(ctx, null, panel);
    ctl.Caption = caption == null ? '' : String(caption);
    ctl.Left = 8;
    ctl.Top = 8 + panel.children.length * 28;
    ctl.Width = Math.max(80, Math.min(320, 16 + ctl.Caption.length * 7));
    ctl.Height = 24;
    panel.addChild(ctl);
    panel.Height = 44 + panel.children.length * 28;
    return ctl;
  }

  /**
   * `NewForm()` — СВОБОДНЫЙ глобал Базиса: форма скрипта (в `UI.components`
   * есть `NewForm`, но скрипты зовут без namespace — «!Изменить чекбоксы
   * объектов.js»:2, «Снять_добавить_учёт…v4_0.js»:2).
   */
  function newForm() {
    const form = new Form(ctx, null, null);
    form.Left = 40;
    form.Top = 40;
    form.Width = 320;
    form.Height = 240;
    return form;
  }

  /**
   * `NewFloatInput(caption)` — СВОБОДНЫЙ глобал Базиса: числовое поле ввода
   * («ПЕТЛЯ.js»:1-2, «ДОВОДЧИК.js»). Кладём в неявную форму-панель — как
   * `NewButtonInput`.
   */
  /**
   * `NewButtMaterialInput(caption)` — СВОБОДНЫЙ глобал Базиса: поле выбора
   * материала кромки («Текущая кромка по периметру.js»:1).
   */
  function newButtMaterialInput(caption) {
    const panel = ensureButtonPanel();
    const ctl = new ButtMaterialInput(ctx, null, panel);
    ctl.Caption = caption == null ? '' : String(caption);
    ctl.Left = 8;
    ctl.Top = 8 + panel.children.length * 28;
    ctl.Width = 200;
    ctl.Height = 24;
    panel.addChild(ctl);
    panel.Height = 44 + panel.children.length * 28;
    return ctl;
  }

  function newFloatInput(caption) {
    const panel = ensureButtonPanel();
    const ctl = new FloatInput(ctx, null, panel);
    ctl.Caption = caption == null ? '' : String(caption);
    ctl.Left = 8;
    ctl.Top = 8 + panel.children.length * 28;
    ctl.Width = 140;
    ctl.Height = 24;
    panel.addChild(ctl);
    panel.Height = 44 + panel.children.length * 28;
    return ctl;
  }

  let provider = opts.interaction || null;
  let mouseMove = null;
  let mouseDown = null;
  let keyDown = null;
  let keyUp = null;

  const interaction = {
    events: {
      SetMouseMoveHandler(fn) {
        mouseMove = typeof fn === 'function' ? fn : null;
        if (provider && typeof provider.setMouseMoveHandler === 'function') provider.setMouseMoveHandler(mouseMove);
      },
      SetMouseDownHandler(fn) {
        mouseDown = typeof fn === 'function' ? fn : null;
        if (provider && typeof provider.setMouseDownHandler === 'function') provider.setMouseDownHandler(mouseDown);
      },
      // Клавиатура (d.ts:11456-11457): обработчики нажатия/отпускания клавиш.
      // «Обработка событий в окне модели.js»:33 — `SetKeyDownHandler(...)`.
      SetKeyDownHandler(fn) {
        keyDown = typeof fn === 'function' ? fn : null;
        if (provider && typeof provider.setKeyDownHandler === 'function') provider.setKeyDownHandler(keyDown);
      },
      SetKeyUpHandler(fn) {
        keyUp = typeof fn === 'function' ? fn : null;
        if (provider && typeof provider.setKeyUpHandler === 'function') provider.setKeyUpHandler(keyUp);
      },
      ClearKeyDownHandler() {
        keyDown = null;
        if (provider && typeof provider.setKeyDownHandler === 'function') provider.setKeyDownHandler(null);
      },
      ClearKeyUpHandler() {
        keyUp = null;
        if (provider && typeof provider.setKeyUpHandler === 'function') provider.setKeyUpHandler(null);
      },
      ClearMouseMoveHandler() {
        mouseMove = null;
        if (provider && typeof provider.setMouseMoveHandler === 'function') provider.setMouseMoveHandler(null);
      },
      ClearMouseDownHandler() {
        mouseDown = null;
        if (provider && typeof provider.setMouseDownHandler === 'function') provider.setMouseDownHandler(null);
      },
    },
    windowData: {
      GetPoint3D() {
        if (!provider || typeof provider.getPoint3D !== 'function') return null;
        try { return provider.getPoint3D(); } catch (e) { return null; }
      },
    },
    // Интерактивные запросы (`GetObject`/`GetVector`/`GetEdge`) — см.
    // ../api/requests.js: движок синхронный, запрос отдаёт выделение вьювера.
    getRequest: opts.getRequest || null,
  };

  /** Точка входа события мыши от вьювера (пока провайдера нет — заглушка). */
  function emitMouseMove(x, y, button) {
    if (!mouseMove) return false;
    const res = callHandler(mouseMove, { x, y, button });
    return res.ok;
  }

  function emitMouseDown(x, y, button) {
    if (!mouseDown) return false;
    const res = callHandler(mouseDown, { x, y, button });
    return res.ok;
  }

  /**
   * Модальное окно браузера. В Node/тестах окна нет ⇒ ничего не показываем
   * (сообщение уже в журнале), но скрипт не падает.
   */
  function showAlert(text) {
    const view = doc && doc.defaultView;
    if (view && typeof view.alert === 'function') { view.alert(text); return true; }
    return false;
  }

  function nativeDialog(kind, message) {
    const text = String(message == null ? '' : message);
    host.log(`${kind}: ${text}`);
    // Режим агента (мост запущен): блокирующие modal-окна не показываем —
    // прогон должен идти без человека у экрана. Ответ — из window.__bridgeDialogs:
    // confirm → confirm (по умолчанию false), alert/prompt → undefined.
    const view = doc && doc.defaultView;
    const bridge = view && view.__bridgeDialogs;
    if (bridge && bridge.block !== true) {
      if (kind === 'confirm') return !!bridge.confirm;
      return undefined;
    }
    if (view && typeof view[kind] === 'function') return view[kind](text);
    // Диалога нет (Node/тесты или браузер без `window[kind]`):
    //   confirm → false, alert/prompt → undefined (значения нет).
    if (kind === 'confirm') return false;
    return undefined;
  }

  const alert = (message) => nativeDialog('alert', message);
  const confirm = (message) => !!nativeDialog('confirm', message);

  /**
   * `prompt(text)` — ВВОД строки пользователем (свободный глобал Базиса).
   *
   * Замер по боевым скриптам: 6 скриптов — «Выделение панелей по номерам
   * позиций.js»:6 (`var positions = prompt('Введите номера позиций')`),
   * «Панели по списку.js»:8-9 (`Py = prompt('Ширина:')`), «Изменить толщину.js».
   *
   * В Базисе это модальный диалог ввода. Движок синхронный и в браузере:
   * спросить нельзя ⇒ возвращаем ПУСТУЮ строку (скрипт получает строку, а
   * не `undefined`, и не падает на `.split()`), а сам запрос пишем в журнал —
   * пользователь видит, чего скрипт ждал.
   */
  const prompt = (message) => {
    const value = nativeDialog('prompt', message == null ? '' : String(message));
    return value === undefined || value === null ? '' : String(value);
  };

  return {
    UI,
    interaction,
    alert,
    confirm,
    prompt,
    forms,
    renderer,

    /** `NewButtonInput` — свободный глобал Базиса (кнопка панели скрипта). */
    newButtonInput,

    /** `NewForm` — свободный глобал Базиса (форма скрипта). */
    newForm,

    /** `NewFloatInput` — свободный глобал Базиса (числовое поле ввода). */
    newFloatInput,

    /** `NewButtMaterialInput` — свободный глобал (выбор материала кромки). */
    newButtMaterialInput,

    /** Отрисовать окна прямо сейчас (тесты и «показать сейчас»). */
    syncNow() { renderer.render(); },

    /** Файл скрипта — для sourceURL в ошибках обработчиков. */
    setScriptFile(path) { scriptFile = String(path || ''); },

    /** Провайдер 3D-координат и мышиных событий (подключает вьювер). */
    setInteractionProvider(next) { provider = next || null; },
    emitMouseMove,
    emitMouseDown,

    dispose() {
      renderer.dispose();
      forms.clear();
    },
  };
}
