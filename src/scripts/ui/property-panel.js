// property-panel.js — панель свойств операции Базиса (`Action.Properties`).
//
// Слой DOM: строит строки `label / control` из дерева `PropertyItem`, зовёт
// обработчики скрипта (`OnValueChange`/`OnChange`/`OnClick`) через свойства
// модели и перерисовывается после изменения. Сам не решает, когда закрывать
// операцию: это делает runtime (`Action.Finish`/`Cancel`).
//
// Панель живёт в существующем `#info`, поэтому использует `--bv-*` токены и
// общий вид «Свойств»; литералов цвета здесь нет.

import { icon } from '../../ui/design/icons.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ESC[c]);
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function itemPath(path, i) { return path ? `${path}/${i}` : String(i); }

/**
 * @param {object} opts
 * @param {Document} opts.document
 * @param {Function} [opts.onPickMaterial]
 * @param {Function} [opts.onPickButt]
 * @param {Function} [opts.onPickFurniture]
 * @param {Function} [opts.onPickFile]
 * @param {Function} [opts.onCancel]
 * @param {Function} [opts.onFinish]
 * @param {Function} [opts.onChanged]
 * @param {Function} [opts.onError]
 */
export function createPropertyPanel(opts = {}) {
  const doc = opts.document;
  if (!doc) throw new Error('property-panel: нужен document');
  let active = null;
  let queued = false;

  function schedule() {
    if (queued) return;
    queued = true;
    const run = () => { queued = false; renderActive(); };
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else setTimeout(run, 0);
  }

  function renderActive() {
    if (!active) return;
    const { container, root, title, hint } = active;
    if (!container || !container.isConnected) return;
    const focusPath = doc.activeElement && doc.activeElement.dataset ? doc.activeElement.dataset.pvpath : '';
    container.replaceChildren(build(root, title, hint));
    if (focusPath) {
      const n = container.querySelector(`[data-pvpath="${focusPath.replace(/"/g, '\\"')}"]`);
      if (n && typeof n.focus === 'function') { try { n.focus(); } catch (e) {} }
    }
  }

  function build(root, title, hint) {
    const wrap = el(doc, 'div', 'pv-wrap');
    const head = el(doc, 'div', 'pv-head');
    head.append(el(doc, 'span', 'pv-title', title || 'Параметры скрипта'));
    if (hint) head.append(el(doc, 'span', 'pv-hint', hint));
    wrap.append(head);
    const tree = el(doc, 'div', 'pv-tree');
    const kids = root && root._items ? root._items : [];
    if (!kids.length) tree.append(el(doc, 'div', 'pv-empty', 'У скрипта нет параметров'));
    kids.forEach((item, i) => renderItem(item, itemPath('', i), tree));
    wrap.append(tree);
    const foot = el(doc, 'div', 'pv-foot');
    if (opts.onFinish) {
      const done = el(doc, 'button', 'pv-btn', 'Готово');
      done.type = 'button';
      done.title = 'Завершить операцию и сохранить изменения';
      done.addEventListener('click', () => { if (opts.onFinish) opts.onFinish(); });
      foot.append(done);
    }
    const cancel = el(doc, 'button', 'pv-btn', 'Отмена');
    cancel.type = 'button';
    cancel.title = 'Отменить операцию и вернуть модель';
    cancel.addEventListener('click', () => { if (opts.onCancel) opts.onCancel(); });
    foot.append(cancel);
    if (opts.onFinish) {
      const apply = el(doc, 'button', 'pv-btn', 'Применить');
      apply.type = 'button';
      apply.title = 'Завершить операцию и записать изменения';
      apply.addEventListener('click', () => opts.onFinish());
      foot.append(apply);
    }
    wrap.append(foot);
    return wrap;
  }

  function renderItem(item, path, box) {
    if (!item || item.Visible === false) return;
    const readOnly = !!item.ReadOnly || item.Enabled === false;
    const row = el(doc, 'div', 'pv-row');
    row.dataset.pvpath = path;
    const label = el(doc, 'div', 'pv-label', item.Name || '');
    const value = el(doc, 'div', 'pv-value');

    const finish = () => { schedule(); if (opts.onChanged) opts.onChanged(item); };
    const safe = (fn) => {
      try { fn(); }
      catch (e) { if (opts.onError) opts.onError(e, item); }
    };
    const setValue = (v) => {
      safe(() => { item.Value = v; });
      finish();
    };

    switch (item.kind) {
      case 'separator': {
        row.append(el(doc, 'div', 'pv-sep'));
        break;
      }
      case 'label': {
        row.classList.add('pv-labelrow');
        label.remove();
        value.append(el(doc, 'span', 'pv-static', item.Name || ''));
        break;
      }
      case 'group': {
        renderGroup(item, path, row, label, value, readOnly);
        break;
      }
      case 'bool': {
        const cb = el(doc, 'input', 'pv-check');
        cb.type = 'checkbox';
        cb.checked = !!item.Value;
        cb.disabled = readOnly;
        cb.addEventListener('change', () => setValue(cb.checked));
        value.append(cb);
        break;
      }
      case 'number': {
        const inp = el(doc, 'input', 'pv-input pv-num');
        inp.type = 'number';
        inp.step = 'any';
        inp.value = String(item.Value == null ? '' : item.Value);
        inp.disabled = readOnly;
        const apply = () => { const v = inp.value === '' ? 0 : Number(inp.value); if (Number.isFinite(v)) setValue(v); };
        inp.addEventListener('change', apply);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
        value.append(inp);
        break;
      }
      case 'string': {
        const inp = el(doc, 'input', 'pv-input');
        inp.type = 'text';
        inp.value = String(item.Value == null ? '' : item.Value);
        inp.disabled = readOnly;
        inp.addEventListener('change', () => setValue(inp.value));
        value.append(inp);
        break;
      }
      case 'combo': {
        const sel = el(doc, 'select', 'pv-input pv-select');
        sel.disabled = readOnly;
        const list = item.Options || [];
        list.forEach((o) => {
          const op = el(doc, 'option', '', String(o));
          op.value = String(o);
          op.dataset.value = String(o);
          if (String(o) === String(item.Value)) op.selected = true;
          sel.append(op);
        });
        sel.addEventListener('change', () => {
          const i = sel.selectedIndex;
          const v = list[i] == null ? '' : String(list[i]);
          safe(() => { item.ItemIndex = i; });
          if (String(item.Value) !== v) setValue(v);
          else finish();
        });
        value.append(sel);
        break;
      }
      case 'color': {
        const inp = el(doc, 'input', 'pv-color');
        inp.type = 'color';
        inp.value = '#' + (num(item.Value) & 0xffffff).toString(16).padStart(6, '0');
        inp.disabled = readOnly;
        inp.addEventListener('change', () => setValue(parseInt(inp.value.slice(1), 16) || 0));
        value.append(inp);
        break;
      }
      case 'button': {
        const btn = el(doc, 'button', 'pv-btn pv-action', item.Name || 'Выполнить');
        btn.type = 'button';
        btn.disabled = readOnly;
        btn.addEventListener('click', () => {
          safe(() => {
            const fn = typeof item.OnClick === 'function' ? item.OnClick : item.OnChange;
            if (typeof fn === 'function') fn(item);
          });
          finish();
        });
        value.append(btn);
        break;
      }
      case 'material':
      case 'butt': {
        renderObjectValue(item, value, readOnly, item.kind === 'butt' ? opts.onPickButt : opts.onPickMaterial);
        break;
      }
      case 'furniture': {
        renderObjectValue(item, value, readOnly, opts.onPickFurniture);
        break;
      }
      case 'selector':
      case 'image': {
        const inp = el(doc, 'input', 'pv-input');
        inp.type = 'text';
        inp.value = String(item.Value == null ? '' : item.Value);
        inp.disabled = readOnly;
        inp.addEventListener('change', () => setValue(inp.value));
        value.append(inp);
        if (opts.onPickFile) {
          const btn = el(doc, 'button', 'pv-btn pv-pick', '…');
          btn.type = 'button';
          btn.title = 'Выбрать файл';
          btn.disabled = readOnly;
          btn.addEventListener('click', async () => {
            const path = await opts.onPickFile(item);
            if (path != null) setValue(path);
          });
          value.append(btn);
        }
        break;
      }
      default: {
        value.append(el(doc, 'span', 'pv-static', item.Value == null ? '' : String(item.Value)));
        break;
      }
    }
    if (item.kind !== 'separator' && item.kind !== 'label') {
      row.append(label, value);
      box.append(row);
    } else {
      box.append(row);
    }
  }

  function renderGroup(item, path, row, label, value, readOnly) {
    row.classList.add('pv-group');
    const head = el(doc, 'button', 'pv-grouphead');
    head.type = 'button';
    const chev = el(doc, 'span', 'pv-chev');
    chev.innerHTML = icon(item.Expanded === false ? 'chevronRight' : 'chevronDown', { size: 10 });
    head.append(chev, el(doc, 'span', 'pv-grouptitle', item.Name || ''));
    head.addEventListener('click', () => { item.Expanded = item.Expanded === false; schedule(); });
    row.append(head);
    if (item.Expanded !== false) {
      const body = el(doc, 'div', 'pv-groupbody');
      (item._items || []).forEach((child, i) => renderItem(child, itemPath(path, i), body));
      row.append(body);
    }
  }

  async function renderObjectValue(item, value, readOnly, picker) {
    const v = item.Value && typeof item.Value === 'object' ? item.Value : {};
    const name = String(v.Name || v.name || '');
    const thick = v.Thickness !== undefined ? v.Thickness : v.thickness;
    const text = name ? `${name}${thick != null && thick !== '' ? ' · ' + thick + ' мм' : ''}` : 'не выбран';
    value.append(el(doc, 'span', 'pv-static pv-object' + (name ? '' : ' pv-muted'), text));
    if (picker && !readOnly) {
      const btn = el(doc, 'button', 'pv-btn pv-pick', '…');
      btn.type = 'button';
      btn.title = item.kind === 'material' ? 'Выбрать материал' : item.kind === 'butt' ? 'Выбрать кромку' : 'Выбрать фурнитуру';
      btn.addEventListener('click', async () => {
        const picked = await picker(item);
        if (picked == null) return;
        try { item.Value = picked; }
        catch (e) { if (opts.onError) opts.onError(e, item); }
        schedule();
      });
      value.append(btn);
    }
  }

  return {
    render(container, state) {
      active = {
        container,
        root: state.root,
        title: state.title || 'Параметры скрипта',
        hint: state.hint || '',
      };
      renderActive();
    },
    refresh() { schedule(); },
    close() { active = null; },
    get isOpen() { return !!active; },
  };
}
