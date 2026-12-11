import { icon } from '../../ui/design/icons.js';
// ui/dom.js — отрисовка модели контролов в DOM.
//
// Модель (./controls.js) не знает про DOM, здесь она превращается в элементы.
// Раскладка — **абсолютная**, как в VCL: скрипты задают `Left/Top/Width/Height`
// сами и не рассчитывают ничего. Поэтому каждый контейнер (тело формы, группа,
// область прокрутки) — `position:relative`, а дети внутри — `position:absolute`.
//
// Все окна живут в одном оверлее поверх страницы (`position:fixed`, `pointer-events:none`),
// чтобы окно скрипта не ломало раскладку вьювера и не перехватывало клики мимо
// себя; сами окна — `pointer-events:auto`.

const STYLE_ID = 'bv-script-ui-style';

const CSS = [
  '.bv-ui-overlay{position:fixed;inset:0;pointer-events:none;z-index:700;}',
  '.bv-ui-form{position:absolute;pointer-events:auto;background:var(--bv-bg-panel);color:var(--bv-ink);border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-md);box-shadow:var(--bv-shadow-2);font:var(--bv-fs)/var(--bv-lh) var(--bv-font-ui);overflow:hidden;display:flex;flex-direction:column;}',
  '.bv-ui-form-title{display:flex;align-items:center;justify-content:space-between;gap:8px;height:var(--bv-head-h);padding:0 8px;background:var(--bv-bg-header);border-bottom:1px solid var(--bv-line);font:500 var(--bv-fs-md)/var(--bv-head-h) var(--bv-font-ui);flex:0 0 auto;}',
  '.bv-ui-form-cap{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
  '.bv-ui-form-x{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin-right:-4px;padding:0;border:0;border-radius:var(--bv-r-xs);background:transparent;color:var(--bv-ink-3);cursor:pointer;line-height:1;}',
  '.bv-ui-form-x:hover{background:var(--bv-bg-hover);color:var(--bv-ink);}',
  '.bv-ui-form-x .bv-icon{width:13px;height:13px;}',
  // Тело — flex-строка, занимающая всю высоту окна. Иначе оно схлопывается в 0
  // (все дети абсолютные ⇒ у блока нет высоты содержимого), overflow:auto обрезает
  // их, и клик по кнопке упирается в форму (поймал браузерный e2e).
  '.bv-ui-form-body{position:relative;overflow:auto;flex:1 1 auto;min-height:0;background:var(--bv-bg-panel);}',
  '.bv-ui-label{position:absolute;white-space:nowrap;color:var(--bv-ink);}',
  '.bv-ui-btn{position:absolute;padding:2px 10px;background:var(--bv-bg-control);color:var(--bv-ink);border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-sm);font:inherit;cursor:pointer;transition:background var(--bv-dur-1) var(--bv-ease),border-color var(--bv-dur-1) var(--bv-ease);}',
  '.bv-ui-btn:hover{background:var(--bv-bg-hover);border-color:var(--bv-accent-line);}',
  '.bv-ui-btn:active{background:var(--bv-bg-active);}',
  '.bv-ui-btn:focus-visible{outline:2px solid var(--bv-focus-ring);outline-offset:-2px;}',
  '.bv-ui-chk{position:absolute;display:flex;align-items:center;gap:5px;color:var(--bv-ink);}',
  '.bv-ui-chk input{margin:0;accent-color:var(--bv-accent);}',
  '.bv-ui-edit{position:absolute;box-sizing:border-box;padding:1px 4px;background:var(--bv-bg-sunken);color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);font:inherit;}',
  '.bv-ui-edit:focus,.bv-ui-combo:focus,.bv-ui-list:focus{outline:none;border-color:var(--bv-accent);}',
  '.bv-ui-group{position:absolute;box-sizing:border-box;border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);padding:10px 6px 6px;margin:0;min-width:0;}',
  '.bv-ui-group legend{padding:0 4px;color:var(--bv-ink-2);font-size:var(--bv-fs-sm);}',
  '.bv-ui-group-body{position:relative;width:100%;height:100%;}',
  '.bv-ui-scroll{position:absolute;overflow:auto;box-sizing:border-box;}',
  '.bv-ui-scroll-content{position:relative;min-width:100%;min-height:100%;}',
  '.bv-ui-list,.bv-ui-combo{position:absolute;box-sizing:border-box;background:var(--bv-bg-control);color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);font:var(--bv-fs)/var(--bv-lh) var(--bv-font-ui);}',
  '.bv-ui-grid{position:absolute;overflow:auto;box-sizing:border-box;border:1px solid var(--bv-line);background:var(--bv-bg-panel);}',
  '.bv-ui-grid table{border-collapse:collapse;font:var(--bv-fs)/1.35 var(--bv-font-ui);}',
  '.bv-ui-grid th,.bv-ui-grid td{border:1px solid var(--bv-line);padding:2px 5px;text-align:left;white-space:nowrap;}',
  '.bv-ui-grid td{background:var(--bv-bg-panel);}',
  '.bv-ui-grid th{background:var(--bv-bg-header);font-weight:600;}',
  '.bv-ui-grid tr.bv-sel td,.bv-ui-grid tr.bv-sel th{background:var(--bv-accent-weak);}',
].join('\n');;

/**
 * Рендерер GUI-слоя скриптов.
 * @param {{doc?:Document, dispatch?:Function, getForms?:Function}} opts
 */
export function createDomRenderer(opts = {}) {
  const doc = opts.doc || null;
  const dispatch = typeof opts.dispatch === 'function' ? opts.dispatch : () => {};
  const getForms = typeof opts.getForms === 'function' ? opts.getForms : () => [];
  const elements = new Map();      // контрол → элемент
  const containers = new Map();    // контрол-контейнер → элемент для детей
  const gridBodies = new Map();    // StringGrid → tbody
  let overlay = null;
  let scheduled = false;
  let zTop = 10;

  function ensureStyle() {
    if (!doc || !doc.head) return;
    if (typeof doc.getElementById === 'function' && doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.appendChild(style);
  }

  function ensureOverlay() {
    if (!doc || !doc.body) return null;
    if (overlay && overlay.parentNode) return overlay;
    overlay = doc.createElement('div');
    overlay.className = 'bv-ui-overlay';
    overlay.setAttribute('data-bv-ui', 'overlay');
    doc.body.appendChild(overlay);
    return overlay;
  }

  function build(ctl) {
    switch (ctl.kind) {
      case 'form': return buildForm(ctl);
      case 'label': return buildLabel(ctl);
      case 'button': return buildButton(ctl);
      case 'buttoninput': return buildButtonInput(ctl);
      case 'checkbox': return buildCheckBox(ctl);
      case 'textedit': return buildTextEdit(ctl);
      case 'floatinput': return buildFloatInput(ctl);
      case 'buttmaterialinput': return buildButtMaterialInput(ctl);
      case 'combobox': return buildComboBox(ctl);
      case 'listbox': return buildListBox(ctl);
      case 'groupbox': return buildGroupBox(ctl);
      case 'panel': return buildGroupBox(ctl);   // TPanel рисуем тем же билдером
      case 'scrollbox': return buildScrollBox(ctl);
      case 'stringgrid': return buildGrid(ctl);
      default: return doc.createElement('div');
    }
  }

  function buildForm(ctl) {
    const el = doc.createElement('div');
    el.className = 'bv-ui-form';
    el.setAttribute('data-bv-ui', 'form');
    const title = doc.createElement('div');
    title.className = 'bv-ui-form-title';
    const cap = doc.createElement('span');
    cap.className = 'bv-ui-form-cap';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'bv-ui-form-x';
    close.innerHTML = icon('close', { size: 13 });
    close.addEventListener('click', () => ctl.Hide());
    title.appendChild(cap);
    title.appendChild(close);
    const body = doc.createElement('div');
    body.className = 'bv-ui-form-body';
    el.appendChild(title);
    el.appendChild(body);
    containers.set(ctl, body);
    return el;
  }

  function buildLabel(ctl) {
    const el = doc.createElement('div');
    el.className = 'bv-ui-label';
    el.setAttribute('data-bv-ui', 'label');
    return el;
  }

  function buildButton(ctl) {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'bv-ui-btn';
    el.setAttribute('data-bv-ui', 'button');
    el.addEventListener('click', () => dispatch(ctl, 'OnClick'));
    return el;
  }

  // Кнопка панели скрипта (`NewButtonInput`) — по клику срабатывает `OnChange`.
  function buildButtonInput(ctl) {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'bv-ui-btn';
    el.setAttribute('data-bv-ui', 'buttoninput');
    el.addEventListener('click', () => dispatch(ctl, 'OnChange'));
    return el;
  }

  function buildCheckBox(ctl) {
    const el = doc.createElement('label');
    el.className = 'bv-ui-chk';
    el.setAttribute('data-bv-ui', 'checkbox');
    const input = doc.createElement('input');
    input.type = 'checkbox';
    const span = doc.createElement('span');
    el.appendChild(input);
    el.appendChild(span);
    input.addEventListener('change', () => {
      ctl.Checked = !!input.checked;
      dispatch(ctl, 'OnClick');
    });
    return el;
  }

  function buildTextEdit(ctl) {
    const el = doc.createElement('input');
    el.type = 'text';
    el.className = 'bv-ui-edit';
    el.setAttribute('data-bv-ui', 'textedit');
    el.addEventListener('input', () => {
      ctl.text = el.value;
      dispatch(ctl, 'OnChange');
    });
    return el;
  }

  /** Числовое поле (`NewFloatInput`): значение — число (`Value`). */
  function buildFloatInput(ctl) {
    const el = doc.createElement('input');
    el.type = 'number';
    el.className = 'bv-ui-edit';
    el.setAttribute('data-bv-ui', 'floatinput');
    el.addEventListener('input', () => {
      const n = Number(el.value);
      ctl.Value = Number.isFinite(n) ? n : 0;
      dispatch(ctl, 'OnChange');
    });
    return el;
  }

  /** Поле выбора материала кромки (`NewButtMaterialInput`). */
  function buildButtMaterialInput(ctl) {
    const el = doc.createElement('input');
    el.type = 'text';
    el.className = 'bv-ui-edit';
    el.setAttribute('data-bv-ui', 'buttmaterialinput');
    el.addEventListener('input', () => {
      ctl.Value = el.value;
      dispatch(ctl, 'OnChange');
    });
    return el;
  }

  function buildComboBox(ctl) {
    const el = doc.createElement('select');
    el.className = 'bv-ui-combo';
    el.setAttribute('data-bv-ui', 'combobox');
    el.addEventListener('change', () => {
      ctl.ItemIndex = el.selectedIndex;
      dispatch(ctl, 'OnEditValueChanged');
    });
    return el;
  }

  function buildListBox(ctl) {
    const el = doc.createElement('select');
    el.className = 'bv-ui-list';
    el.setAttribute('data-bv-ui', 'listbox');
    el.multiple = !!ctl.multiSelect;
    el.addEventListener('click', () => {
      ctl.ItemIndex = el.selectedIndex;
      dispatch(ctl, 'OnClick');
    });
    el.addEventListener('dblclick', () => {
      ctl.ItemIndex = el.selectedIndex;
      dispatch(ctl, 'OnDblClick');
    });
    return el;
  }

  function buildGroupBox(ctl) {
    const el = doc.createElement('fieldset');
    el.className = 'bv-ui-group';
    el.setAttribute('data-bv-ui', 'groupbox');
    const legend = doc.createElement('legend');
    const body = doc.createElement('div');
    body.className = 'bv-ui-group-body';
    el.appendChild(legend);
    el.appendChild(body);
    containers.set(ctl, body);
    return el;
  }

  function buildScrollBox(ctl) {
    const el = doc.createElement('div');
    el.className = 'bv-ui-scroll';
    el.setAttribute('data-bv-ui', 'scrollbox');
    const inner = doc.createElement('div');
    inner.className = 'bv-ui-scroll-content';
    el.appendChild(inner);
    containers.set(ctl, inner);
    return el;
  }

  function buildGrid(ctl) {
    const el = doc.createElement('div');
    el.className = 'bv-ui-grid';
    el.setAttribute('data-bv-ui', 'stringgrid');
    const table = doc.createElement('table');
    el.appendChild(table);
    el.addEventListener('click', (ev) => onGridEvent(ctl, ev, 'OnClick'));
    el.addEventListener('dblclick', (ev) => onGridEvent(ctl, ev, 'OnDblClick'));
    return el;
  }

  function onGridEvent(ctl, ev, eventName) {
    const cell = ev.target && typeof ev.target.closest === 'function'
      ? ev.target.closest('td,th')
      : null;
    if (!cell || !cell.getAttribute) return;
    const r = Number(cell.getAttribute('data-r'));
    const c = Number(cell.getAttribute('data-c'));
    if (!Number.isFinite(r) || !Number.isFinite(c)) return;
    ctl.Row = r;
    ctl.Col = c;
    dispatch(ctl, eventName);
  }

  function ensureElement(ctl) {
    let el = elements.get(ctl);
    if (!el) {
      el = build(ctl);
      elements.set(ctl, el);
    }
    return el;
  }

  function applyFont(el, font) {
    const style = font.style;
    const bold = style && typeof style.has === 'function' && style.has('bold');
    const italic = style && typeof style.has === 'function' && style.has('italic');
    const underline = style && typeof style.has === 'function' && style.has('underline');
    el.style.fontSize = `${font.size}px`;
    el.style.fontWeight = bold ? '700' : '400';
    el.style.fontStyle = italic ? 'italic' : 'normal';
    el.style.textDecoration = underline ? 'underline' : 'none';
  }

  function syncOptions(el, ctl) {
    const sig = ctl.items.join('');
    if (el.getAttribute('data-items') !== sig) {
      el.setAttribute('data-items', sig);
      el.textContent = '';
      for (const item of ctl.items) {
        const opt = doc.createElement('option');
        opt.textContent = item;
        el.appendChild(opt);
      }
    }
    const count = el.children.length;
    if (ctl.itemIndex >= 0 && ctl.itemIndex < count && el.selectedIndex !== ctl.itemIndex) {
      el.selectedIndex = ctl.itemIndex;
    } else if (ctl.itemIndex < 0 && el.selectedIndex !== -1) {
      // Как в Базисе: пустой ItemIndex = ничего не выбрано. Без этого <select>
      // сам подставляет первый пункт — UI показывает выбор, которого скрипт
      // не делал (логика дашборда «Обработанные» идёт дальше пустого состояния).
      el.selectedIndex = -1;
    }
  }

  function syncGrid(ctl, el) {
    const table = el.children[0];
    if (!table) return;
    const sig = `${ctl.rowCount}|${ctl.colCount}|${ctl.fixedRows}|${ctl.fixedCols}`;
    if (table.getAttribute('data-sig') !== sig) {
      table.setAttribute('data-sig', sig);
      table.textContent = '';
      const tbody = doc.createElement('tbody');
      for (let r = 0; r < ctl.rowCount; r++) {
        const tr = doc.createElement('tr');
        tr.setAttribute('data-r', String(r));
        if (ctl.defaultRowHeight > 0) tr.style.height = `${ctl.defaultRowHeight}px`;
        for (let c = 0; c < ctl.colCount; c++) {
          const cell = doc.createElement(r < ctl.fixedRows || c < ctl.fixedCols ? 'th' : 'td');
          cell.setAttribute('data-r', String(r));
          cell.setAttribute('data-c', String(c));
          const w = ctl.colWidths[c];
          if (w) cell.style.width = `${w}px`;
          tr.appendChild(cell);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      gridBodies.set(ctl, tbody);
    }
    const tbody = gridBodies.get(ctl);
    if (!tbody) return;
    for (let r = 0; r < ctl.rowCount; r++) {
      const tr = tbody.children[r];
      if (!tr) continue;
      if (tr.className !== (r === ctl.row ? 'bv-sel' : '')) tr.className = r === ctl.row ? 'bv-sel' : '';
      for (let c = 0; c < ctl.colCount; c++) {
        const cell = tr.children[c];
        if (!cell) continue;
        const value = ctl.cellAt(r, c);
        if (cell.textContent !== value) cell.textContent = value;
      }
    }
  }

  function syncControl(ctl) {
    const el = ensureElement(ctl);
    const style = el.style;
    if (ctl.kind === 'form') {
      placeForm(el, ctl);
    } else {
      style.position = 'absolute';
      style.left = `${ctl.left}px`;
      style.top = `${ctl.top}px`;
      style.width = `${ctl.width}px`;
      style.height = `${ctl.height}px`;
    }
    style.display = ctl.visible ? '' : 'none';
    applyFont(el, ctl.font);
    el.title = ctl.showHint ? ctl.hint : '';

    switch (ctl.kind) {
      case 'form': {
        const cap = el.children[0] && el.children[0].children[0];
        if (cap && cap.textContent !== ctl.caption) cap.textContent = ctl.caption;
        break;
      }
      case 'label': {
        const text = ctl.caption || ctl.text;
        if (el.textContent !== text) el.textContent = text;
        if (ctl.autoSize) { style.width = ''; style.height = ''; }
        break;
      }
      case 'button':
      case 'buttoninput': {
        if (el.textContent !== ctl.caption) el.textContent = ctl.caption;
        break;
      }
      case 'checkbox': {
        const input = el.children[0];
        const span = el.children[1];
        if (input && !!input.checked !== !!ctl.checked) input.checked = !!ctl.checked;
        if (span && span.textContent !== ctl.caption) span.textContent = ctl.caption;
        break;
      }
      case 'textedit': {
        if (el.value !== ctl.text) el.value = ctl.text;
        break;
      }
      case 'floatinput': {
        const s = String(ctl.value);
        if (el.value !== s) el.value = s;
        break;
      }
      case 'buttmaterialinput': {
        if (el.value !== ctl.value) el.value = ctl.value;
        break;
      }
      case 'combobox':
      case 'listbox': {
        syncOptions(el, ctl);
        if (ctl.kind === 'listbox') {
          const size = Math.max(2, Math.round(ctl.height / 18));
          if (el.getAttribute('size') !== String(size)) el.setAttribute('size', String(size));
          if (!!el.multiple !== !!ctl.multiSelect) el.multiple = !!ctl.multiSelect;
        }
        break;
      }
      case 'groupbox': {
        const legend = el.children[0];
        if (legend && legend.textContent !== ctl.caption) legend.textContent = ctl.caption;
        break;
      }
      case 'stringgrid': {
        syncGrid(ctl, el);
        break;
      }
      default: break;
    }
  }

  function placeForm(el, ctl) {
    const ov = ensureOverlay();
    const width = ctl.width || 200;
    const height = ctl.height || 120;
    let left = ctl.left;
    let top = ctl.top;
    if (ctl.position === 'screenCenter') {
      const view = doc && doc.defaultView;
      const vw = (ov && ov.clientWidth) || (view && view.innerWidth) || 1024;
      const vh = (ov && ov.clientHeight) || (view && view.innerHeight) || 768;
      left = Math.max(0, Math.round((vw - width) / 2));
      top = Math.max(0, Math.round((vh - height) / 2));
    }
    el.style.position = 'absolute';
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
  }

  function syncChildren(parent, container) {
    if (!container) return;
    for (const child of parent.children) {
      const el = ensureElement(child);
      if (el.parentNode !== container) container.appendChild(el);
      syncControl(child);
      const sub = containers.get(child);
      if (sub) syncChildren(child, sub);
    }
  }

  /** Отрисовать показанные окна. */
  function render() {
    if (!doc) return;
    ensureStyle();
    const ov = ensureOverlay();
    if (!ov) return;
    for (const form of getForms()) {
      const el = ensureElement(form);
      if (el.parentNode !== ov) ov.appendChild(el);
      zTop += 1;
      el.style.zIndex = String(zTop);
      syncControl(form);
      syncChildren(form, containers.get(form));
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    const run = () => { scheduled = false; render(); };
    // rAF стоит в фоновой вкладке до нуля — форма скрипта не отрисуется, пока
    // вкладка не на переднем плане (прогон агентом через мост как раз идёт в
    // фоновой вкладке). Рисуем таймером: в скрытой вкладке это 1 кадр/с —
    // для формы дашборда достаточно, лишних перерисовок нет (scheduled-guard).
    setTimeout(run, 0);
  }

  return {
    render,
    schedule,
    elementOf: (ctl) => elements.get(ctl) || null,
    dispose() {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      elements.clear();
      containers.clear();
      gridBodies.clear();
    },
  };
}
