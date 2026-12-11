// api/properties.js — `Action.Properties`: дерево свойств операции Базиса.
//
// Замер по корпусу (`Bazis8\Скрипты`, 261 файл): `Action.Properties` — самый
// массовый пробел движка (51 скрипт). Скрипты создают элементы
//
//   var g = Properties.NewGroup('Корпус');
//   var n = g.NewNumber('Ширина', 500);
//   var c = g.NewCombo('Петли', 'Слева\nСправа');
//   c.Value; c.ItemIndex; n.Name; n.Visible = false; n.Store = false;
//
// затем `Properties.Load('Save.xml')`, `Properties.Save(...)`,
// `Action.Continue()`/`Action.Finish()`. Панель `#info` (этап 3) — отдельный
// слой; здесь только модель, XML и события. `PropertyItem` намеренно НЕ VCL-
// контрол (`ui/controls.js`): у него другая семантика — Value/Store/ItemIndex.

import {
  parseXml, serializeXml, childNode, childNodes, nodeToValue, valueToNode,
  cloneXmlNode,
} from '../property-xml.js';

const KIND_OBJECT_VALUE = new Set(['material', 'butt', 'furniture']);
const KIND_SCALAR_BOOL = new Set(['bool', 'group']);

const BOOL_TRUE = new Set(['y', 'yes', 'true', '1', 'да', 'истина']);
const BOOL_FALSE = new Set(['n', 'no', 'false', '0', 'нет', 'ложь']);

function boolOf(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (BOOL_TRUE.has(s)) return true;
  if (BOOL_FALSE.has(s)) return false;
  return !!v;
}

function flagOf(node, name, def) {
  const n = childNode(node, name);
  if (!n) return def;
  return boolOf(n.text);
}

function numberText(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function defaultObjectValue(kind) {
  if (kind === 'material') return { Name: '', Thickness: 0, Width: -1 };
  if (kind === 'butt') return { Name: '', Thickness: 0, Width: -1, Tape: 'Y', Sign: '', Clip: 1 };
  if (kind === 'furniture') return null;
  return null;
}

/** Неперечислимый алиас: XML хранит `Name`, а `panelOperations.AddButt` ждёт `name`. */
function alias(obj, from, to) {
  if (!obj || typeof obj !== 'object' || from in obj || !(to in obj)) return obj;
  try {
    Object.defineProperty(obj, from, {
      enumerable: false, configurable: true,
      get() { return obj[to]; },
      set(v) { obj[to] = v; },
    });
  } catch (e) { /* объект может быть заморожен */ }
  return obj;
}

/**
 * Значения материала/кромки/фурнитуры живут в двух мирах: XML Базиса пишет
 * `Name/Thickness/Width/Tape/Clip`, а `panelOperations.AddButt` и старые
 * скрипты читают `name/thickness/isTape/doClipPanel`. Даём оба написания,
 * не раздувая XML (алиасы неперечислимые).
 */
function normalizeObjectValue(kind, value, state) {
  if (!value || typeof value !== 'object') return value;
  if (kind === 'material') {
    alias(value, 'name', 'Name');
    alias(value, 'thickness', 'Thickness');
    alias(value, 'width', 'Width');
    alias(value, 'article', 'Article');
  } else if (kind === 'butt') {
    alias(value, 'name', 'Name');
    alias(value, 'thickness', 'Thickness');
    alias(value, 'width', 'Width');
    alias(value, 'sign', 'Sign');
    alias(value, 'overhung', 'Overhung');
    alias(value, 'allowance', 'Allowance');
    // Лента в XML — `Y/N`, а `panelOperations.AddButt` ждёт boolean `isTape`.
    if (value.isTape !== undefined && value.Tape === undefined) value.Tape = value.isTape ? 'Y' : 'N';
    if (value.Tape === undefined) value.Tape = 'Y';
    try {
      Object.defineProperty(value, 'isTape', {
        enumerable: false, configurable: true,
        get() { return boolOf(value.Tape); },
        set(v) { value.Tape = v ? 'Y' : 'N'; },
      });
    } catch (e) { /* замороженный объект */ }
    if (value.Clip === undefined) value.Clip = value.doClipPanel ? 1 : 0;
    try {
      Object.defineProperty(value, 'doClipPanel', {
        enumerable: false, configurable: true,
        get() { return boolOf(value.Clip); },
        set(v) { value.Clip = v ? 1 : 0; },
      });
    } catch (e) { /* замороженный объект */ }
  } else if (kind === 'furniture') {
    alias(value, 'name', 'Name');
    // Значение фурнитуры — не только данные: скрипты зовут `.Mount/Mount1`.
    if (typeof value.Mount !== 'function') {
      Object.defineProperty(value, 'Mount', {
        enumerable: false, configurable: true,
        value(...args) { return state && state.onMountFurniture ? state.onMountFurniture(value, 'Mount', args) : undefined; },
      });
    }
    if (typeof value.Mount1 !== 'function') {
      Object.defineProperty(value, 'Mount1', {
        enumerable: false, configurable: true,
        value(...args) { return state && state.onMountFurniture ? state.onMountFurniture(value, 'Mount1', args) : undefined; },
      });
    }
  }
  return value;
}

function makeItemsCollection(item) {
  const target = {
    get Count() { return item._items.length; },
    get length() { return item._items.length; },
    Add(v) {
      if (v && typeof v === 'object' && v._isPropertyItem) item._adopt(v);
      else item.NewString(v == null ? '' : String(v), v == null ? '' : String(v));
      return item;
    },
    Clear() { item.Clear(); return item; },
    Remove(v) {
      const i = typeof v === 'number' ? v : item._items.indexOf(v);
      if (i >= 0 && i < item._items.length) item._items.splice(i, 1);
      return item;
    },
    IndexOf(v) { return item._items.indexOf(v); },
    ToStringArray() { return item._items.map((x) => x.Name); },
  };
  return new Proxy(target, {
    get(t, prop, recv) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) return item._items[Number(prop)];
      return Reflect.get(t, prop, recv);
    },
    set(t, prop, value) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        item._items[Number(prop)] = value;
        return true;
      }
      return Reflect.set(t, prop, value);
    },
  });
}

class PropertyItem {
  constructor(kind, name, value, opts = {}) {
    this._isPropertyItem = true;
    this.kind = kind || 'string';
    this._name = name == null ? '' : String(name);
    this._items = [];
    this._parent = opts.parent || null;
    this._state = opts.state || { suppress: 0 };
    this._io = opts.io || null;
    this._options = [];
    this._itemIndex = -1;
    this._value = undefined;
    this._attrs = {};
    this._extra = [];
    this._active = false;

    this._visible = true;
    this._enabled = true;
    this._readOnly = false;
    this._store = true;
    this._expanded = true;
    this._childrenEnabled = true;
    this._canClear = true;

    this.OnChange = null;
    this.OnValueChange = null;
    this.OnClick = null;
    this.OnActivate = null;

    this.Items = makeItemsCollection(this);
    this.Value = value;

    return new Proxy(this, {
      get(target, prop, recv) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return target._items[Number(prop)];
        // Материал/кромка/фурнитура: поля объекта доступны как `mat.Thickness`
        // («ПараметрыФасадов.js»:1042 — `MatFasad.Thickness`).
        if (typeof prop === 'string' && prop !== 'Name' && prop !== 'Value'
          && KIND_OBJECT_VALUE.has(target.kind) && target._value
          && typeof target._value === 'object' && prop in target._value
          && !(prop in target)) {
          return target._value[prop];
        }
        return Reflect.get(target, prop, recv);
      },
      set(target, prop, value, recv) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) {
          target._items[Number(prop)] = value;
          return true;
        }
        if (typeof prop === 'string' && prop !== 'Name' && prop !== 'Value'
          && KIND_OBJECT_VALUE.has(target.kind) && target._value
          && typeof target._value === 'object' && prop in target._value
          && !(prop in target)) {
          target._value[prop] = value;
          target._emit();
          return true;
        }
        return Reflect.set(target, prop, value, recv);
      },
    });
  }

  get Count() { return this._items.length; }
  get CanClear() { return this._canClear; }
  set CanClear(v) { this._setFlag('_canClear', v); }

  get Name() { return this._name; }
  set Name(v) {
    // Имя — не значение: `Полки.js` переписывает `SelfCount[i].Name` внутри
    // обработчика OnValueChange. Если отсюда снова звать OnValueChange —
    // получится бесконечная рекурсия.
    const s = v == null ? '' : String(v);
    if (s !== this._name) this._name = s;
  }

  get Value() { return this._value; }
  set Value(v) {
    const nv = this._coerce(v);
    if (this._value === nv) return;
    this._value = nv;
    this._syncIndexFromValue();
    this._emit();
  }

  get Checked() { return !!this._value; }
  set Checked(v) { this.Value = boolOf(v); }

  get ItemIndex() { return this._itemIndex; }
  set ItemIndex(v) {
    const n = Math.trunc(numberText(v, -1));
    if (n === this._itemIndex) return;
    this._itemIndex = n;
    if (this.kind === 'combo' && n >= 0 && n < this._options.length) this._value = this._options[n];
    this._emit();
  }

  get Options() { return this._options.slice(); }
  /** `ComboItems` — то же, что `Options` («НОВ/Позиции по иерархии.js»:57). */
  get ComboItems() { return this._options.slice(); }
  get Visible() { return this._visible; }
  set Visible(v) { this._setFlag('_visible', v); }
  get Enabled() { return this._enabled; }
  set Enabled(v) { this._setFlag('_enabled', v); }
  get ReadOnly() { return this._readOnly; }
  set ReadOnly(v) { this._setFlag('_readOnly', v); }
  get Store() { return this._store; }
  set Store(v) { this._setFlag('_store', v); }
  get Expanded() { return this._expanded; }
  set Expanded(v) { this._setFlag('_expanded', v); }
  get ChildrenEnabled() { return this._childrenEnabled; }
  set ChildrenEnabled(v) {
    const b = boolOf(v);
    if (b === this._childrenEnabled) return;
    this._childrenEnabled = b;
    for (const c of this._items) c.Enabled = b;
  }

  _setFlag(prop, v) {
    const b = boolOf(v);
    if (this[prop] === b) return;
    this[prop] = b;
    this._bubbleChange();
  }

  _coerce(v) {
    switch (this.kind) {
      case 'number': return numberText(v, 0);
      case 'color': return numberText(v, 0);
      case 'group':
      case 'bool': return boolOf(v);
      case 'combo':
      case 'string':
      case 'selector':
      case 'image':
      case 'label': return v == null ? '' : String(v);
      case 'material':
      case 'butt':
      case 'furniture':
        if (v == null || v === '') return defaultObjectValue(this.kind);
        if (typeof v === 'object') return normalizeObjectValue(this.kind, v, this._state);
        return normalizeObjectValue(this.kind, { Name: String(v), Thickness: 0, Width: -1 }, this._state);
      default: return v;
    }
  }

  _comboOptions(v) {
    if (Array.isArray(v)) return v.map(String);
    return String(v == null ? '' : v).split(/\r?\n/).filter((s) => s !== '');
  }

  /** `Combo.AddItem` — так скрипты наполняют списки выбора. */
  AddItem(v) {
    if (this.kind === 'combo') {
      this._options.push(String(v == null ? '' : v));
      if (this._itemIndex < 0) {
        this._itemIndex = 0;
        this._value = this._options[0];
      }
      return this;
    }
    return this.Items.Add(v);
  }

  _syncIndexFromValue() {
    if (this.kind !== 'combo') return;
    const i = this._options.indexOf(String(this._value == null ? '' : this._value));
    if (i >= 0) this._itemIndex = i;
    else if (this._itemIndex < 0 || this._itemIndex >= this._options.length) this._itemIndex = -1;
  }

  _adopt(child) {
    child._parent = this;
    child._state = this._state;
    child._io = this._io;
    this._items.push(child);
    return child;
  }

  _create(kind, name, value, opts = {}) {
    const child = new PropertyItem(kind, name, value, { ...opts, parent: this, state: this._state, io: this._io });
    this._items.push(child);
    return child;
  }

  _emit() {
    if (this._state.suppress) return;
    if (typeof this.OnValueChange === 'function') {
      try { this.OnValueChange(this); }
      catch (e) { if (this._state.onError) this._state.onError(e, this); }
    }
    this._bubbleChange();
  }

  _bubbleChange() {
    let cur = this;
    while (cur) {
      if (typeof cur.OnChange === 'function') {
        try { cur.OnChange(cur); }
        catch (e) { if (cur._state && cur._state.onError) cur._state.onError(e, cur); }
      }
      cur = cur._parent;
    }
  }

  NewGroup(name) { return this._create('group', name, true); }
  NewNumber(name, value) {
    const n = typeof name === 'number' && arguments.length === 1 ? String(name) : (name == null ? '' : String(name));
    const v = arguments.length >= 2 ? value : 0;
    return this._create('number', n, v);
  }
  NewString(name, value) { return this._create('string', name, value == null ? '' : value); }
  NewBool(name, value) { return this._create('bool', name, value === undefined ? false : value); }
  NewButton(name) { return this._create('button', name, undefined); }
  NewLabel(text) { return this._create('label', text, undefined); }
  NewSeparator() { return this._create('separator', '', undefined); }
  NewCombo(name, items) {
    const it = this._create('combo', name, '');
    it._options = it._comboOptions(items);
    it._itemIndex = it._options.length ? 0 : -1;
    it._value = it._options.length ? it._options[0] : '';
    return it;
  }
  NewMaterial(name, value) { return this._create('material', name, value === undefined ? defaultObjectValue('material') : value); }
  NewButt(name, value) { return this._create('butt', name, value === undefined ? defaultObjectValue('butt') : value); }
  NewFurniture(name, value) { return this._create('furniture', name, value === undefined ? null : value); }
  NewSelector(name, value) { return this._create('selector', name, value == null ? '' : value); }
  NewImage(name, file) { return this._create('image', name, file == null ? '' : file); }
  NewColor(name) { return this._create('color', name, 0); }

  /** Загрузить настройки в этот узел (группа тоже умеет Load/Save). */
  Load(file) { return this._io ? this._io.load(this, file) : false; }

  /** Сохранить этот узел как `<Options>`. */
  Save(file) { return this._io ? this._io.save(this, file) : false; }

  AbsolutePath() {
    const p = String((this._io && this._io.absolutePath()) || '').replace(/[\\/]+$/, '');
    return p ? p.replace(/\//g, '\\') + '\\' : '';
  }

  Clear() {
    if (this.kind === 'combo') {
      this._options.splice(0, this._options.length);
      this._itemIndex = -1;
      this._value = '';
      return;
    }
    this._items.splice(0, this._items.length);
  }

  /**
   * Активировать материал/кромку: `MatKorp.SetActive()` — дальше скрипт читает
   * `ActiveMaterial.Thickness`/`Name`. Выбор каталога делает панель (этап 4),
   * а движок передаёт выбранное значение в `materialData`.
   */
  SetActive() {
    this._active = true;
    if (this._state.onSetActive) this._state.onSetActive(this);
    return this;
  }

  /** Совместимость с формой (`SetLayout` в свойствах операции не нужен). */
  SetLayout() { return this; }
}

export function createPropertiesApi(opts = {}) {
  const readTextFile = typeof opts.readTextFile === 'function' ? opts.readTextFile : null;
  const writeTextFile = typeof opts.writeTextFile === 'function' ? opts.writeTextFile : null;
  const warn = typeof opts.warn === 'function' ? opts.warn : () => {};
  const absolutePath = typeof opts.absolutePath === 'function' ? opts.absolutePath : () => '';

  const state = {
    suppress: 0,
    onError: typeof opts.onError === 'function' ? opts.onError : null,
    onSetActive: typeof opts.onSetActive === 'function' ? opts.onSetActive : null,
    onMountFurniture: typeof opts.onMountFurniture === 'function' ? opts.onMountFurniture : null,
  };
  const root = new PropertyItem('root', '', undefined, { state });

  function applyFlags(item, node) {
    item._visible = flagOf(node, 'Visible', item._visible);
    item._enabled = flagOf(node, 'Enabled', item._enabled);
    item._readOnly = flagOf(node, 'ReadOnly', item._readOnly);
    item._store = flagOf(node, 'Store', item._store);
    item._expanded = flagOf(node, 'Expanded', item._expanded);
    item._childrenEnabled = flagOf(node, 'ChildrenEnabled', item._childrenEnabled);
    item._canClear = flagOf(node, 'CanClear', item._canClear);
  }

  function applyValue(item, node) {
    const hasChildren = node.children && node.children.length;
    if (KIND_OBJECT_VALUE.has(item.kind)) {
      if (hasChildren) item._value = nodeToValue(node);
      else {
        const t = String(node.text == null ? '' : node.text).trim();
        item._value = t ? { Name: t, Thickness: 0, Width: -1 } : defaultObjectValue(item.kind);
      }
      return;
    }
    if (KIND_SCALAR_BOOL.has(item.kind)) { item._value = boolOf(node.text); return; }
    if (item.kind === 'number') { item._value = numberText(String(node.text || '').trim(), 0); return; }
    item._value = String(node.text == null ? '' : node.text).trim();
  }

  function inferKind(node) {
    if (childNode(node, 'Items')) return 'group';
    const v = childNode(node, 'Value');
    if (v && v.children && v.children.length) return 'material';
    if (childNode(node, 'ItemIndex')) return 'combo';
    const t = v ? String(v.text == null ? '' : v.text).trim() : '';
    if (t === 'Y' || t === 'N') return 'bool';
    if (t !== '' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(t)) return 'number';
    return 'string';
  }

  function createInferred(node) {
    return new PropertyItem(inferKind(node), node.attrs && node.attrs.Name ? node.attrs.Name : '', undefined, { parent: null, state });
  }

  function applyItem(item, node) {
    if (node.attrs && node.attrs.Name !== undefined) item._name = String(node.attrs.Name);
    item._attrs = { ...(node.attrs || {}) };
    delete item._attrs.Name;
    item._extra = [];
    applyFlags(item, node);
    let valueNode = null;
    let itemsNode = null;
    for (const c of node.children || []) {
      if (c.name === 'Value') { valueNode = c; continue; }
      if (c.name === 'Items') { itemsNode = c; continue; }
      if (c.name === 'ItemIndex') {
        item._itemIndex = Math.trunc(numberText(String(c.text || '').trim(), -1));
        continue;
      }
      if (['Visible', 'Enabled', 'ReadOnly', 'Store', 'Expanded', 'ChildrenEnabled', 'CanClear'].includes(c.name)) continue;
      item._extra.push(cloneXmlNode(c));
    }
    if (valueNode) {
      applyValue(item, valueNode);
      if (item.kind === 'combo' && item._options.length) item._syncIndexFromValue();
      // XML пишет ItemIndex после Value: он уточняет выбранный пункт.
      const idxNode = childNode(node, 'ItemIndex');
      if (idxNode) {
        const n = Math.trunc(numberText(String(idxNode.text || '').trim(), -1));
        if (n >= 0 && n < item._options.length) item._value = item._options[n];
        item._itemIndex = n;
      }
    } else if (item.kind === 'combo') {
      const idxNode = childNode(node, 'ItemIndex');
      if (idxNode) item._itemIndex = Math.trunc(numberText(String(idxNode.text || '').trim(), -1));
      item._syncIndexFromValue();
    }
    if (itemsNode) applyItems(item, itemsNode);
  }

  function applyItems(parent, itemsNode) {
    const used = new Set();
    for (const node of childNodes(itemsNode, 'Item')) {
      const name = node.attrs && node.attrs.Name !== undefined ? String(node.attrs.Name) : '';
      let idx = -1;
      for (let i = 0; i < parent._items.length; i++) {
        if (used.has(i)) continue;
        if (parent._items[i]._name === name) { idx = i; break; }
      }
      let item;
      if (idx >= 0) { item = parent._items[idx]; used.add(idx); }
      else {
        item = createInferred(node);
        item._parent = parent;
        item._state = parent._state;
        item._io = parent._io;
        parent._items.push(item);
        used.add(parent._items.length - 1);
      }
      applyItem(item, node);
    }
  }

  function applyOptions(optionsNode, target = root) {
    if (!optionsNode) return;
    target._attrs = { ...(optionsNode.attrs || {}) };
    applyFlags(target, optionsNode);
    const itemsNode = childNode(optionsNode, 'Items');
    target._extra = [];
    for (const c of optionsNode.children || []) {
      if (c.name === 'Items') continue;
      if (['ReadOnly', 'Visible', 'Enabled', 'Store', 'Expanded', 'ChildrenEnabled', 'CanClear'].includes(c.name)) continue;
      target._extra.push(cloneXmlNode(c));
    }
    if (itemsNode) applyItems(target, itemsNode);
  }

  function flagNode(name, value) {
    return { name, attrs: {}, text: value ? 'Y' : 'N', children: [] };
  }

  function itemValueNode(item) {
    const v = item._value;
    if (item.kind === 'button' || item.kind === 'label' || item.kind === 'separator') return null;
    if (item.kind === 'group' || item.kind === 'bool') return flagNode('Value', boolOf(v));
    if (item.kind === 'number' || item.kind === 'color') {
      return { name: 'Value', attrs: {}, text: String(numberText(v, 0)), children: [] };
    }
    if (KIND_OBJECT_VALUE.has(item.kind)) {
      if (v == null) return { name: 'Value', attrs: {}, text: '', children: [] };
      if (typeof v === 'object') return valueToNode('Value', v);
      return { name: 'Value', attrs: {}, text: String(v), children: [] };
    }
    const s = v == null ? '' : String(v);
    if (s === '') return null;
    return { name: 'Value', attrs: {}, text: s, children: [] };
  }

  function itemNode(item) {
    const node = { name: 'Item', attrs: { ...(item._attrs || {}) }, text: '', children: [] };
    if (item._name !== '') node.attrs.Name = item._name;
    if (!item._visible) node.children.push(flagNode('Visible', false));
    if (!item._enabled) node.children.push(flagNode('Enabled', false));
    if (item._readOnly) node.children.push(flagNode('ReadOnly', true));
    if (!item._store) node.children.push(flagNode('Store', false));
    if (!item._expanded) node.children.push(flagNode('Expanded', false));
    if (!item._childrenEnabled) node.children.push(flagNode('ChildrenEnabled', false));
    if (!item._canClear) node.children.push(flagNode('CanClear', false));
    for (const extra of item._extra) node.children.push(cloneXmlNode(extra));
    const v = itemValueNode(item);
    if (v) node.children.push(v);
    if (item.kind === 'combo' && item._itemIndex >= 0) {
      node.children.push({ name: 'ItemIndex', attrs: {}, text: String(item._itemIndex), children: [] });
    }
    const kids = item._items.filter((c) => c._store !== false);
    if (kids.length) {
      node.children.push({ name: 'Items', attrs: {}, text: '', children: kids.map(itemNode) });
    }
    return node;
  }

  function optionsNode(target = root) {
    const node = { name: 'Options', attrs: { ...(target._attrs || {}) }, text: '', children: [] };
    if (!target._visible) node.children.push(flagNode('Visible', false));
    if (!target._enabled) node.children.push(flagNode('Enabled', false));
    if (target._readOnly) node.children.push(flagNode('ReadOnly', true));
    for (const extra of target._extra) node.children.push(cloneXmlNode(extra));
    const kids = target._items.filter((c) => c._store !== false);
    node.children.push({ name: 'Items', attrs: {}, text: '', children: kids.map(itemNode) });
    return node;
  }

  const io = {
    absolutePath,
    load(target, file) {
      if (!readTextFile || file == null || file === '') return false;
      let text;
      try { text = readTextFile(String(file)); }
      catch (e) {
        // Отсутствие файла — штатная ситуация: скрипт создаёт настройки с нуля.
        return false;
      }
      try {
        const doc = parseXml(text);
        const options = doc && (doc.name === 'Options' ? doc : childNode(doc, 'Options'));
        if (!options) { warn(`Properties.Load: в ${file} нет <Options>`); return false; }
        state.suppress++;
        try { applyOptions(options, target); } finally { state.suppress--; }
        return true;
      } catch (e) {
        warn(`Properties.Load: ${file}: ${(e && e.message) || e}`);
        return false;
      }
    },
    save(target, file) {
      if (!writeTextFile || file == null || file === '') return false;
      try {
        writeTextFile(String(file), serializeXml(optionsNode(target)));
        return true;
      } catch (e) {
        warn(`Properties.Save: ${file}: ${(e && e.message) || e}`);
        return false;
      }
    },
  };
  root._io = io;

  Object.defineProperties(root, {
    reset: {
      value() {
        state.suppress++;
        try {
          root._items.splice(0, root._items.length);
          root._name = '';
          root._value = undefined;
          root._attrs = {};
          root._extra = [];
          root._readOnly = false;
          root._visible = true;
          root._enabled = true;
          root._store = true;
          root._expanded = true;
          root._childrenEnabled = true;
          root._canClear = true;
          root.OnChange = null;
          root.OnValueChange = null;
        } finally { state.suppress--; }
        return root;
      },
    },
  });

  return root;
}
