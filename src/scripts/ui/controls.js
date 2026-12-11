// ui/controls.js — модель VCL-контролов без DOM.
//
// Почему отдельно от отрисовки: движок скриптов **синхронный** и тестируется
// на node (`node:vm` + linkedom), а контролы должны одинаково работать без
// браузера. Поэтому здесь — чистая модель (свойства, состояние, обработчики),
// а `ui/dom.js` превращает её в DOM.
//
// Имена свойств — **как в Базисе** (VCL): `Left`, `Top`, `Caption`, `OnClick`…
// Скрипты пишут `lab.Left = 12; lab.Caption = 'текст'; b.OnClick = fn;` —
// значит свойства должны быть обычными присваиваемыми полями (getter/setter
// дают ту же семантику, но дополнительно умеют оповестить рендерер).
//
// Специфика API Базиса, которую нельзя «причесать»:
//   * у ComboBox список элементов лежит в `.Properties.Items`, а не в `.Items`;
//   * у StringGrid ячейку можно записать семью способами — все должны работать
//     (скрипт перебирает их и берёт первый, который round-trip'ится);
//   * `Cells` — **сначала колонка, потом строка** (`Cells[col][row]`), в отличие
//     от `Rows`/`Cols`, где индекс первый;
//   * `Rows[r].ToStringArray()` — чтение строки целиком;
//   * `FixedRows` — строки «заморожены» (шапка), нумерация строк с нуля,
//     как в VCL: 0…FixedRows-1 — шапка, дальше данные.

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const txt = (v) => (v == null ? '' : String(v));

function makeFont() {
  return { size: 9, style: new Set(), family: '', color: '' };
}

/**
 * Индексируемый объект-«массив» с чтением и записью по числовому индексу.
 * Нужен там, где скрипт ждёт `obj[i] = value` (Items, Rows, Cols, Cells).
 */
function makeIndexed(get, set) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'toString' || prop === 'valueOf') return () => txt(get(0));
      if (/^-?\d+$/.test(prop)) return get(Number(prop));
      if (prop === 'length') return undefined;
      return t[prop];
    },
    set(t, prop, value) {
      if (/^-?\d+$/.test(prop)) { set(Number(prop), value); return true; }
      t[prop] = value; return true;
    },
  });
}

/**
 * Список элементов (`ListBox.Items`, `ComboBox.Properties.Items`):
 * `Clear()`, `Add(s)`, `Count`, `items[i]` (чтение и запись).
 */
function makeItemList(owner) {
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'Clear') return () => owner.clearItems();
      if (prop === 'Add') return (s) => owner.addItem(s);
      if (prop === 'Delete') return (i) => owner.deleteItem(i);
      if (prop === 'Count') return owner.items.length;
      if (prop === 'length') return owner.items.length;
      if (/^-?\d+$/.test(prop)) return owner.items[Number(prop)];
      return t[prop];
    },
    set(t, prop, value) {
      if (/^-?\d+$/.test(prop)) { owner.setItem(Number(prop), value); return true; }
      t[prop] = value; return true;
    },
  });
}

/** База всех контролов. */
export class Control {
  constructor(ctx, kind, owner, parent) {
    this.ctx = ctx || null;
    this.kind = kind;
    this.owner = owner || null;
    this.parent = parent || null;
    this.children = [];
    this.handlers = Object.create(null);
    this.visible = true;
    this.left = 0;
    this.top = 0;
    this.width = 120;
    this.height = 24;
    this.caption = '';
    this.text = '';
    this.hint = '';
    this.showHint = false;
    this.autoSize = false;
    this.font = makeFont();
    // VCL: у контролов есть Colors с AssignedColors («Выделение по маске v20.js»:25
    // пишет `btn.Colors.AssignedColors = new Set([])`). Цвет не применяется —
    // только чтобы запись не падала; движок контролы рисует токенами вьювера.
    this.Colors = { AssignedColors: new Set() };
    this.destroyed = false;
  }

  /**
   * Выравнивание текста (VCL Properties.Alignment): скрипты пишут Horz/Vert
   * («Выделение по маске v20.js»:51). На рендер не влияет — только хранение.
   * Accessor на Control: Form и ComboBox перекрывают своим `Properties`
   * (палитра формы / Items выпадающего списка) — поле в конструкторе ломало
   * их создание («has only a getter»).
   */
  get Properties() {
    if (!this._propsAlign) this._propsAlign = { Alignment: { Horz: 0, Vert: 0 } };
    return this._propsAlign;
  }
  set Properties(v) { this._propsAlign = v; }

  /** Оповестить рендерер: модель изменилась. */
  touch() {
    if (this.ctx && this.ctx.invalidate) this.ctx.invalidate(this);
  }

  addChild(ctl) {
    ctl.parent = this;
    this.children.push(ctl);
    this.touch();
    return ctl;
  }

  // ───────────────────────────────────────────────────────── свойства (VCL)

  get Left() { return this.left; }
  set Left(v) { this.left = num(v); this.touch(); }

  get Top() { return this.top; }
  set Top(v) { this.top = num(v); this.touch(); }

  get Width() { return this.width; }
  set Width(v) { this.width = num(v); this.touch(); }

  get Height() { return this.height; }
  set Height(v) { this.height = num(v); this.touch(); }

  get Visible() { return this.visible; }
  set Visible(v) { this.visible = !!v; this.touch(); }

  get Caption() { return this.caption; }
  set Caption(v) { this.caption = txt(v); this.touch(); }

  get Text() { return this.text; }
  set Text(v) { this.text = txt(v); this.touch(); }

  get Hint() { return this.hint; }
  set Hint(v) { this.hint = txt(v); this.touch(); }

  get ShowHint() { return this.showHint; }
  set ShowHint(v) { this.showHint = !!v; this.touch(); }

  get AutoSize() { return this.autoSize; }
  set AutoSize(v) { this.autoSize = !!v; this.touch(); }

  /** `lab.Font.Size` и `lab.Style.Font.Size` — один и тот же объект. */
  get Font() { return this.font; }
  get Style() { return { Font: this.font }; }

  /**
   * `SetLayout(x, y, w, h)` — раскладка элемента формы (Delphi-стиль).
   * Замер: «!Изменить чекбоксы объектов.js»:11 и далее.
   */
  SetLayout(x, y, w, h) {
    this.Left = x;
    this.Top = y;
    if (w !== undefined && w !== null) this.Width = w;
    if (h !== undefined && h !== null) this.Height = h;
    return this;
  }

  // ───────────────────────────────────────────────────────────── обработчики

  get OnClick() { return this.handlers.OnClick || null; }
  set OnClick(fn) { this.handlers.OnClick = fn || null; }

  get OnDblClick() { return this.handlers.OnDblClick || null; }
  set OnDblClick(fn) { this.handlers.OnDblClick = fn || null; }

  get OnChange() { return this.handlers.OnChange || null; }
  set OnChange(fn) { this.handlers.OnChange = fn || null; }

  get OnEnter() { return this.handlers.OnEnter || null; }
  set OnEnter(fn) { this.handlers.OnEnter = fn || null; }

  get OnExit() { return this.handlers.OnExit || null; }
  set OnExit(fn) { this.handlers.OnExit = fn || null; }

  // Немедленная перерисовка VCL-формы: в DOM всё уже актуально ⇒ no-op.
  // Замер: «SearchAndReplace20.js»:234 `UserForm1.Repaint()`.
  Repaint() { this.touch(); return this; }
  Refresh() { return this.Repaint(); }
  Update() { return this.Repaint(); }
  Invalidate() { this.touch(); return this; }

  /** Обработчик по имени (для рендерера). */
  handlerFor(name) { return this.handlers[name] || null; }
}

/** Окно (форма). */
/**
 * Палитра компонентов формы (`Form.Properties`): `NewBool`/`NewButton`/…
 * Имена — как в Delphi-формах Базиса; класс контрола выводится из имени.
 */
const PROPS_BY_NAME = {
  NewBool: 'CheckBox',
  NewButton: 'Button',
  NewLabel: 'Label',
  NewEdit: 'TextEdit',
  NewCheckBox: 'CheckBox',
  NewComboBox: 'ComboBox',
  NewListBox: 'ListBox',
  NewGroupBox: 'GroupBox',
  NewScrollBox: 'ScrollBox',
  NewStringGrid: 'StringGrid',
  NewFloatInput: 'FloatInput',
  NewButtMaterialInput: 'ButtMaterialInput',
};

function makeFormProperties(form) {
  const target = {};
  return new Proxy(target, {
    get(_t, name) {
      if (typeof name !== 'string') return undefined;
      const className = PROPS_BY_NAME[name];
      if (!className) return undefined;
      return (caption, value) => {
        const Klass = { CheckBox, Button, Label, TextEdit, ComboBox, ListBox, GroupBox, ScrollBox, StringGrid, FloatInput, ButtMaterialInput }[className];
        const ctl = new Klass(form.ctx, form, form);
        ctl.Caption = caption == null ? '' : String(caption);
        if (value !== undefined && ctl instanceof CheckBox) ctl.Checked = !!value;
        form.addChild(ctl);
        return ctl;
      };
    },
  });
}

export class Form extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'form', owner, parent);
    this.shown = false;
    this.position = '';
    this.borderStyle = '';
    this.sizeable = false;
  }

  /**
   * `Form.Properties` — палитра компонентов Delphi-формы: скрипт создаёт
   * элементы через `Props.NewBool("…")`, `Props.NewButton("…")` и т. п.
   * Замер: «!Изменить чекбоксы объектов.js»:3-36 (`Props = Window1.Form.Properties;
   * Window1.doc = Props.NewBool("Учитывать в документации", false);`).
   */
  get Properties() {
    if (!this._props) this._props = makeFormProperties(this);
    return this._props;
  }

  /** Показать окно. В Базисе `Show` не блокирует: скрипт после него живёт. */
  Show() {
    this.shown = true;
    this.visible = true;
    if (this.ctx && this.ctx.forms) this.ctx.forms.add(this);
    this.touch();
    return this;
  }

  /**
   * `ShowModal()` — модальный показ формы (Delphi-стиль). В браузере окно
   * не блокирует скрипт ⇒ показываем как обычное окно.
   * Замер: «!Изменить чекбоксы объектов.js» (`Window1.Form.ShowModal()`).
   */
  ShowModal() {
    return this.Show();
  }

  Hide() {
    this.shown = false;
    this.visible = false;
    this.touch();
    return this;
  }

  Close() { return this.Hide(); }

  get Position() { return this.position; }
  set Position(v) { this.position = txt(v); this.touch(); }

  get BorderStyle() { return this.borderStyle; }
  set BorderStyle(v) { this.borderStyle = txt(v); this.touch(); }

  get Sizeable() { return this.sizeable; }
  set Sizeable(v) { this.sizeable = !!v; this.touch(); }
}

/** Надпись. */
export class Label extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'label', owner, parent); }
}

/** Кнопка. */
export class Button extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'button', owner, parent); }
}

/**
 * Кнопка ввода Базиса (`NewButtonInput`) — отдельная кнопка панели скрипта.
 * Отличие от `Button`: срабатывает `OnChange`, а не `OnClick` — именно так её
 * ждут боевые скрипты («Шкаф Даната4.js»:10-30, «Двери купе.js»:3-6).
 */
export class ButtonInput extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'buttoninput', owner, parent); }
}

/**
 * Числовое поле ввода Базиса (`NewFloatInput`) — свободный глобал.
 * Замер: «ПЕТЛЯ.js»:1-2 (`Х = NewFloatInput("Размер"); Х.Value = 110;`),
 * «ДОВОДЧИК.js». Значение — ЧИСЛО (`Value`), обработчик — `OnChange`.
 */
export class FloatInput extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'floatinput', owner, parent);
    this.value = 0;
  }
  get Value() { return this.value; }
  set Value(v) {
    const n = Number(v);
    this.value = Number.isFinite(n) ? n : 0;
    this.text = String(this.value);
    this.touch();
  }
}

/**
 * Поле выбора материала кромки Базиса (`NewButtMaterialInput`) — свободный
 * глобал. Замер: «Текущая кромка по периметру.js»:1
 * (`Kromcka = NewButtMaterialInput("Кромка")`) — скрипт ждёт, пока пользователь
 * выберет материал, и потом наносит его на панель (`panel.AddButt(...)`).
 */
export class ButtMaterialInput extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'buttmaterialinput', owner, parent);
    this.value = '';
  }
  get Value() { return this.value; }
  set Value(v) { this.value = v == null ? '' : String(v); this.touch(); }
}

/** Флажок. */
export class CheckBox extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'checkbox', owner, parent);
    this.checked = false;
  }
  get Checked() { return this.checked; }
  set Checked(v) { this.checked = !!v; this.touch(); }
}

/** Поле ввода. */
export class TextEdit extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'textedit', owner, parent);
    this.multiline = false;
  }
}

/** Группа (рамка с заголовком). */
export class GroupBox extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'groupbox', owner, parent); }
}

/**
 * Панель-область без рамки (VCL TPanel). Замер: «Выделение по маске v20.js»
 * зовёт `UI.components.NewPanel(...)` десятки раз; фабрики не было ⇒ undefined.
 * Рендерится тем же билдером, что GroupBox (dom.js case 'panel').
 */
export class Panel extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'panel', owner, parent); }
}

/** Прокручиваемая область. */
export class ScrollBox extends Control {
  constructor(ctx, owner, parent) { super(ctx, 'scrollbox', owner, parent); }
}

/** Список (одно- или многострочный выбор). */
export class ListBox extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'listbox', owner, parent);
    this.items = [];
    this.itemIndex = -1;
    this.multiSelect = false;
    this.sorted = false;
    this._items = makeItemList(this);
  }

  get Items() { return this._items; }
  get ItemIndex() { return this.itemIndex; }
  set ItemIndex(v) { this.itemIndex = num(v, -1); this.touch(); }
  get MultiSelect() { return this.multiSelect; }
  set MultiSelect(v) { this.multiSelect = !!v; this.touch(); }
  get Sorted() { return this.sorted; }
  set Sorted(v) { this.sorted = !!v; this.touch(); }

  clearItems() { this.items.length = 0; this.itemIndex = -1; this.touch(); }
  addItem(s) { this.items.push(txt(s)); this.touch(); return this.items.length - 1; }
  deleteItem(i) { this.items.splice(num(i, 0), 1); this.touch(); }
  setItem(i, v) { this.items[num(i, 0)] = txt(v); this.touch(); }
}

/** Выпадающий список. В Базисе элементы лежат в `.Properties.Items`. */
export class ComboBox extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'combobox', owner, parent);
    this.items = [];
    this.itemIndex = -1;
    this._items = makeItemList(this);
    const self = this;
    this._props = {
      Items: this._items,
      get OnEditValueChanged() { return self.handlers.OnEditValueChanged || null; },
      set OnEditValueChanged(fn) { self.handlers.OnEditValueChanged = fn || null; },
    };
  }

  get Properties() { return this._props; }
  get Items() { return this._items; }
  get ItemIndex() { return this.itemIndex; }
  set ItemIndex(v) { this.itemIndex = num(v, -1); this.touch(); }

  clearItems() { this.items.length = 0; this.itemIndex = -1; this.touch(); }
  addItem(s) { this.items.push(txt(s)); this.touch(); return this.items.length - 1; }
  deleteItem(i) { this.items.splice(num(i, 0), 1); this.touch(); }
  setItem(i, v) { this.items[num(i, 0)] = txt(v); this.touch(); }
}

/**
 * Таблица (StringGrid).
 *
 * Хранилище — `gridRows[row][col]`. Нумерация строк с нуля; первые `FixedRows`
 * строк — «замороженная» шапка (как в VCL). Скрипт пишет шапку в строку 0,
 * данные — в строки 1…N, и в обработчике клика читает `sender.Row`.
 */
export class StringGrid extends Control {
  constructor(ctx, owner, parent) {
    super(ctx, 'stringgrid', owner, parent);
    this.colCount = 0;
    this.rowCount = 0;
    this.fixedRows = 0;
    this.fixedCols = 0;
    this.defaultRowHeight = 0;
    this.scrollBars = '';
    this.options = [];
    this.colWidths = [];
    this.gridRows = [];
    this.row = 0;
    this.col = 0;
    this._rows = makeRowsProxy(this);
    this._cols = makeColsProxy(this);
    this._cells = makeCellsProxy(this);
    this._colWidths = makeIndexed(
      (i) => this.colWidths[i],
      (i, v) => { this.colWidths[i] = num(v); this.touch(); });
  }

  get Rows() { return this._rows; }
  get Cols() { return this._cols; }
  get Cells() { return this._cells; }
  get ColWidths() { return this._colWidths; }

  get ColCount() { return this.colCount; }
  set ColCount(v) {
    this.colCount = Math.max(0, num(v));
    for (const row of this.gridRows) row.length = this.colCount;
    this.touch();
  }

  get RowCount() { return this.rowCount; }
  set RowCount(v) {
    this.rowCount = Math.max(0, num(v));
    while (this.gridRows.length < this.rowCount) this.gridRows.push(new Array(this.colCount).fill(''));
    this.gridRows.length = this.rowCount;
    this.touch();
  }

  get FixedRows() { return this.fixedRows; }
  set FixedRows(v) { this.fixedRows = Math.max(0, num(v)); this.touch(); }

  get FixedCols() { return this.fixedCols; }
  set FixedCols(v) { this.fixedCols = Math.max(0, num(v)); this.touch(); }

  get DefaultRowHeight() { return this.defaultRowHeight; }
  set DefaultRowHeight(v) { this.defaultRowHeight = num(v); this.touch(); }

  get ScrollBars() { return this.scrollBars; }
  set ScrollBars(v) { this.scrollBars = txt(v); this.touch(); }

  get Options() { return this.options; }
  set Options(v) { this.options = Array.isArray(v) ? v.slice() : []; this.touch(); }

  /** Текущая строка (как в VCL: 0…FixedRows-1 — шапка). */
  get Row() { return this.row; }
  set Row(v) { this.row = num(v); this.touch(); }

  get Col() { return this.col; }
  set Col(v) { this.col = num(v); this.touch(); }

  cellAt(r, c) {
    const row = this.gridRows[r];
    if (!row) return '';
    return row[c] == null ? '' : String(row[c]);
  }

  setCell(r, c, v) {
    r = num(r, -1); c = num(c, -1);
    if (r < 0 || c < 0) return;
    while (this.gridRows.length <= r) this.gridRows.push(new Array(this.colCount).fill(''));
    if (this.gridRows.length > this.rowCount) this.rowCount = this.gridRows.length;
    const row = this.gridRows[r];
    while (row.length <= c) row.push('');
    if (row.length > this.colCount) this.colCount = row.length;
    row[c] = txt(v);
    this.touch();
  }

  rowValues(r) {
    const row = this.gridRows[r] || [];
    const out = [];
    for (let c = 0; c < this.colCount; c++) out.push(row[c] == null ? '' : String(row[c]));
    return out;
  }
}

/** Строка сетки: `ToStringArray()`, `Strings[c]`, `Items[c]`, `[c]`. */
function makeRowProxy(grid, r) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'ToStringArray') return () => grid.rowValues(r);
      if (prop === 'Strings' || prop === 'Items') {
        return makeIndexed((c) => grid.cellAt(r, c), (c, v) => grid.setCell(r, c, v));
      }
      if (/^-?\d+$/.test(prop)) return grid.cellAt(r, Number(prop));
      return t[prop];
    },
    set(t, prop, value) {
      if (/^-?\d+$/.test(prop)) { grid.setCell(r, Number(prop), value); return true; }
      t[prop] = value; return true;
    },
  });
}

function makeRowsProxy(grid) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'Count') return grid.rowCount;
      if (/^-?\d+$/.test(prop)) return makeRowProxy(grid, Number(prop));
      return t[prop];
    },
  });
}

/** Колонка сетки: `Strings[r]`, `Items[r]`, `[r]`. */
function makeColProxy(grid, c) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'ToStringArray') {
        return () => {
          const out = [];
          for (let r = 0; r < grid.rowCount; r++) out.push(grid.cellAt(r, c));
          return out;
        };
      }
      if (prop === 'Strings' || prop === 'Items') {
        return makeIndexed((r) => grid.cellAt(r, c), (r, v) => grid.setCell(r, c, v));
      }
      if (/^-?\d+$/.test(prop)) return grid.cellAt(Number(prop), c);
      return t[prop];
    },
    set(t, prop, value) {
      if (/^-?\d+$/.test(prop)) { grid.setCell(Number(prop), c, value); return true; }
      t[prop] = value; return true;
    },
  });
}

function makeColsProxy(grid) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'Count') return grid.colCount;
      if (/^-?\d+$/.test(prop)) return makeColProxy(grid, Number(prop));
      return t[prop];
    },
  });
}

/** `Cells[col][row]` — колонка ПЕРВАЯ (в отличие от Rows/Cols). */
function makeCellsProxy(grid) {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === 'symbol') return t[prop];
      if (prop === 'Count') return grid.colCount;
      if (/^-?\d+$/.test(prop)) {
        const c = Number(prop);
        return makeIndexed((r) => grid.cellAt(r, c), (r, v) => grid.setCell(r, c, v));
      }
      return t[prop];
    },
  });
}
