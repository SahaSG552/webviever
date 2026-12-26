import { icon } from '../../ui/design/icons.js';

/**
 * Панель параметров и командная строка 2D-редактора.
 *
 * Аналог «Панели параметров» и «командной строки» БАЗИС-Мебельщика
 * (Drawings.pdf, гл. 9.2): при вызове команды появляются элементы управления,
 * обеспечивающие выполнение команды; рядом с курсором — подсказка и параметры
 * текущего шага (R, D, L, Fi, Dx, Dy, «Направление» …), между ними
 * переключение по Tab; внизу — командная строка: можно ввести имя команды или
 * варианта («arc3pt»), список команд подсказывается выпадающим списком.
 *
 * Элементы:
 *   • нижняя панель: инструмент, вариант построения, что делать дальше,
 *     сообщения, живые координаты, командная строка, действия;
 *   • блок у курсора: подсказка текущего шага и поля параметров;
 *   • выпадающий список команд (палитра) — по набору текста.
 */
import { el } from './dom.js';
import { matchCommands } from '../commands.js';

/** Создать панель параметров и командную строку.
 * @param {HTMLElement} root контейнер оверлея
 * @param {object} handlers { onParam, onFinish, onUndoStep, onCancel, onHelp, onRun }
 */
export function createCmdBar(root, handlers = {}) {
  const statusHost = handlers.statusbar || null;
  const hostHint = statusHost ? statusHost.querySelector('#stHint') : null;
  const hostHover = statusHost ? statusHost.querySelector('#stHover') : null;
  const defaultHint = hostHint ? hostHint.textContent : '';
  const bar = el('div', statusHost ? 'rcad-cmdbar sk-status-cmdbar' : 'rcad-cmdbar');
  bar.title = 'Tab / Shift+Tab — переход по опциям команды (поля параметров)';

  const tool = el('span', 'rcad-cmd-tool', '—');
  const variant = el('select', 'rcad-cmd-variant');
  variant.title = 'Вариант построения';
  variant.style.display = 'none';
  const prompt = el('span', 'rcad-cmd-prompt', '');
  const msg = el('span', 'rcad-cmd-msg', '');
  const coords = el('span', 'rcad-cmd-coords', '');

  // --- командная строка ---
  const cmdIn = document.createElement('input');
  cmdIn.type = 'text';
  cmdIn.className = 'rcad-cmd-line';
  cmdIn.autocomplete = 'off';
  cmdIn.spellcheck = false;
  cmdIn.placeholder = 'Команда (например arc3pt)';
  cmdIn.setAttribute('aria-label', 'Команда');
  cmdIn.title = 'Введите имя команды или варианта построения';

  // --- действия ---
  const acts = el('span', 'rcad-cmd-acts');
  const bUndo = el('button', 'rcad-cmd-btn', '');
  bUndo.innerHTML = icon('undo') + '<span>Шаг</span>';
  bUndo.type = 'button';
  bUndo.title = 'Отменить текущий шаг (Esc)';
  const bFinish = el('button', 'rcad-cmd-btn rcad-cmd-ok', '');
  bFinish.innerHTML = icon('check') + '<span>Закончить</span>';
  bFinish.type = 'button';
  bFinish.title = 'Закончить построение (Enter)';
  const bCancel = el('button', 'rcad-cmd-btn', '');
  bCancel.innerHTML = icon('close') + '<span>Отмена</span>';
  bCancel.type = 'button';
  bCancel.title = 'Отменить команду (Esc дважды)';
  const bHelp = el('button', 'rcad-cmd-btn rcad-cmd-help', '');
  bHelp.type = 'button';
  bHelp.innerHTML = icon('help', { size: 15 });
  bHelp.title = 'Справка по инструменту';
  bHelp.setAttribute('aria-label', 'Справка по инструменту');
  acts.append(bUndo, bFinish, bCancel, bHelp);

  bUndo.addEventListener('click', () => handlers.onUndoStep && handlers.onUndoStep());
  bFinish.addEventListener('click', () => handlers.onFinish && handlers.onFinish());
  bCancel.addEventListener('click', () => handlers.onCancel && handlers.onCancel());
  bHelp.addEventListener('click', () => handlers.onHelp && handlers.onHelp());

  const left = el('span', 'rcad-cmd-left');
  left.append(tool, variant, prompt);
  // Полоса параметров команды (Rhino: инлайн-параметры в командной строке).
  // Появляется при запуске команды: поля ввода / списки / флаги.
  const paramStrip = el('span', 'rcad-cmd-paramstrip');
  paramStrip.style.display = 'none';
  const right = el('span', 'rcad-cmd-right');
  right.append(msg, coords, cmdIn, acts);
  bar.append(left, paramStrip, right);
  if (statusHost) {
    // В общей статусной строке видны только командная строка и действия.
    // left/right остаются в DOM как скрытые источники текстов для автотестов;
    // живые подсказки идут в #stHint/#stHover главного окна.
    left.style.display = 'none';
    right.style.display = 'none';
    bar.append(cmdIn, acts);
    statusHost.appendChild(bar);
  } else {
    root.append(bar);
  }

  /* --- блок у курсора: только подсказка шага (параметры — в нижней полосе) --- */
  const dyn = el('div', 'rcad-cmd-dyn');
  dyn.style.display = 'none';
  const dynPrompt = el('div', 'rcad-cmd-dynprompt', '');
  dyn.append(dynPrompt);
  root.append(dyn);

  /* --- палитра команд (выпадающий список) --- */
  const palette = el('div', 'rcad-cmd-palette');
  palette.style.display = 'none';
  // палитра — в body: должна перекрывать панели (они с большим z-index)
  document.body.appendChild(palette);

  /** Текущие поля: [{key, type, node, get, set, onEnter, onChange}] */
  let fields = [];
  let matches = [];
  let active = -1;

  function makeField(p) {
    const key = p.key || p.label || '';
    const wrap = el('span', 'rcad-cmd-field');
    wrap.dataset.key = key;                 // адресация поля из автотестов
    const label = el('span', 'rcad-cmd-plabel', '');
    wrap.appendChild(label);

    if (p.options && p.options.length) {
      const sel = document.createElement('select');
      sel.className = 'rcad-cmd-in rcad-cmd-sel';
      for (const o of p.options) {
        const op = document.createElement('option');
        op.value = o.v;
        op.textContent = o.t;
        sel.appendChild(op);
      }
      if (p.value != null) sel.value = String(p.value);
      sel.addEventListener('change', () => { p.onChange && p.onChange(sel.value); });
      sel.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Tab') { ev.preventDefault(); cycle(ev.shiftKey ? -1 : 1); }
        else if (ev.key === 'Enter') { ev.preventDefault(); commitField(sel); }
      });
      wrap.appendChild(sel);
      return {
        key, type: 'select', node: sel, label, _alias: p.alias || null,
        get: () => sel.value,
        set: v => { sel.value = v == null ? '' : String(v); },
        onEnter: p.onEnter || null, onChange: p.onChange || null
      };
    }

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'rcad-cmd-in';
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.value = p.value != null ? String(p.value) : '';
    /* dirty — пользователь сам вводил значение. Пока не вводил, содержимое
       поля (начальное или «живое», подставленное программой) при получении
       фокуса выделяется целиком: ввод ЗАМЕНЯЕТ его, а не дописывает в конец
       («1025» вместо «25»). */
    const f = {
      key, type: 'text', node: inp, label, _alias: p.alias || null,
      dirty: false,
      get: () => inp.value.trim(),
      set: v => { inp.value = v == null ? '' : String(v); },
      onEnter: p.onEnter || null, onChange: p.onChange || null
    };
    inp.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commitField(inp); }
      else if (ev.key === 'Escape') { ev.preventDefault(); inp.blur(); }
      else if (ev.key === 'Tab') { ev.preventDefault(); cycle(ev.shiftKey ? -1 : 1); }
    });
    inp.addEventListener('blur', () => { p.onBlur && p.onBlur(inp.value); });
    /* Живой ввод: onChange при каждом нажатии клавиши (solidcraft: «the text
       changes as if typed, so previews follow» — preview.rs:44). Нужно для
       предпросмотра масштаба и массива. */
    inp.addEventListener('input', () => { f.dirty = true; p.onChange && p.onChange(inp.value.trim()); });
    inp.addEventListener('focus', () => { if (!f.dirty) inp.select(); });
    /* Клик мышью: пока значение не правили, выделяем его целиком — ввод
       заменит его, а не допишет в конец. Каретку мышью не ставим
       (preventDefault), иначе выделение снимается на mouseup. */
    inp.addEventListener('mousedown', ev => {
      if (f.dirty) return;
      ev.preventDefault();
      inp.focus();
      inp.select();
    });
    wrap.appendChild(inp);
    return f;
  }

  function commitField(node) {
    const f = fields.find(x => x.node === node);
    if (f && f.onEnter) f.onEnter(f.get());
  }

  /**
   * Переключение между опциями команды по Tab / Shift+Tab.
   * Перебираются ВСЕ поля параметров — и текстовые, и списки (AutoCAD:
   * опции команды перебираются клавишей Tab; Shift+Tab — обратно).
   */
  function cycle(dir) {
    const list = fields.slice();
    if (!list.length) return false;
    let i = list.findIndex(f => f.node === document.activeElement);
    i = (i + dir + list.length) % list.length;
    const f = list[i];
    f.node.focus();
    if (f.node.select) f.node.select();
    return true;
  }

  /* --- палитра команд --- */
  function renderPalette() {
    const q = cmdIn.value.trim();
    matches = matchCommands(q);
    palette.innerHTML = '';
    if (!q) { palette.style.display = 'none'; active = -1; return; }
    active = 0;
    matches.forEach((m, i) => {
      const row = el('div', 'rcad-cmd-pitem' + (i === 0 ? ' is-active' : ''));
      const name = m.variant ? m.variant.title : m.cmd.title;
      const id = m.variant ? m.variant.id : m.cmd.id;
      row.appendChild(el('span', 'rcad-cmd-pname', name));
      row.appendChild(el('span', 'rcad-cmd-pid', id));
      row.addEventListener('mousedown', ev => { ev.preventDefault(); runMatch(i); });
      palette.appendChild(row);
    });
    palette.style.display = matches.length ? '' : 'none';
    if (matches.length) placePalette();
  }

  /** Поставить палитру над полем ввода (как подсказка команды в AutoCAD). */
  function placePalette() {
    const r = cmdIn.getBoundingClientRect();
    palette.style.left = Math.round(r.left) + 'px';
    palette.style.top = Math.round(r.top - 6) + 'px';
  }

  function highlight(i) {
    if (!matches.length) return;
    active = (i + matches.length) % matches.length;
    [...palette.children].forEach((c, k) => c.classList.toggle('is-active', k === active));
  }

  function runMatch(i) {
    const m = matches[i == null ? active : i];
    const text = m ? (m.variant ? m.variant.id : m.cmd.id) : cmdIn.value.trim();
    cmdIn.value = '';
    palette.style.display = 'none';
    matches = [];
    active = -1;
    if (handlers.onRun) handlers.onRun(text, m || null);
  }

  cmdIn.addEventListener('input', renderPalette);
  cmdIn.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') { ev.preventDefault(); runMatch(matches.length ? active : null); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); highlight(active + 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); highlight(active - 1); }
    else if (ev.key === 'Tab') {
      ev.preventDefault();
      if (ev.shiftKey) cycle(-1);
      else if (matches.length) highlight(active + 1);
      else cycle(1);
    }
    else if (ev.key === 'Escape') { ev.preventDefault(); cmdIn.value = ''; palette.style.display = 'none'; cmdIn.blur(); }
  });
  cmdIn.addEventListener('blur', () => setTimeout(() => { palette.style.display = 'none'; }, 120));

  const api = {
    el: bar,
    dyn,

    /** Инструмент и текущий шаг. */
    setTool(name) {
      tool.textContent = name || '—';
      bar.classList.toggle('rcad-cmd-active', !!name);
      if (hostHover) hostHover.textContent = name || '';
    },

    /** Что делать дальше (следующее действие). */
    setPrompt(text) {
      prompt.textContent = text || '';
      dynPrompt.textContent = text || '';
      if (hostHint && !msg.textContent) hostHint.textContent = text || defaultHint;
    },

    /** Сообщение (ошибка/подсказка). kind: '' | 'err' | 'ok' | 'info' */
    setMessage(text, kind = '') {
      msg.textContent = text || '';
      msg.className = 'rcad-cmd-msg' + (kind ? ' rcad-' + kind : '');
      if (hostHint) hostHint.textContent = text || defaultHint;
    },

    /** Живые координаты курсора, мм. */
    setCoords(x, y) {
      coords.textContent = (x == null || y == null) ? '' : `X ${x.toFixed(1)}  Y ${y.toFixed(1)}`;
    },

    /**
     * Поля параметров. Рендерятся в нижнюю полосу командной строки
     * (Rhino: инлайн-параметры команды), а не во floating-блок у курсора.
     * Список (БАЗИС: «появляются элементы управления»):
     *   [{key:'R', label:'R', unit:'мм', value:'12', alias:'r', onEnter(v)},
     *    {key:'dir', label:'Направление', options:[{v,t}], value:'x', alias:'d', onChange(v)}]
     * Одно поле — частный случай (см. setParam).
     */
    setParams(list) {
      paramStrip.innerHTML = '';
      fields = [];
      if (!list || !list.length) { paramStrip.style.display = 'none'; api.showDyn(false); return; }
      const arr = Array.isArray(list) ? list : [list];
      for (const p of arr) {
        if (!p) continue;
        const f = makeField(p);
        fields.push(f);
        f.label.textContent = p.unit ? `${p.label || p.key} (${p.unit})` : (p.label || p.key || '');
        // Алиас — горячая клавиша для фокуса поля (Rhino: _Radius, _Diameter)
        if (p.alias) {
          f.label.title = `Алиас: ${p.alias} — нажмите для фокуса поля`;
          f.label.classList.add('rcad-cmd-alias');
          f.label.dataset.alias = p.alias;
        }
        paramStrip.appendChild(f.node.parentNode);
      }
      paramStrip.style.display = '';
      api.showDyn(true);
    },

    /** Одно поле параметра (обратная совместимость). */
    setParam(p) {
      if (!p) { api.setParams(null); return; }
      api.setParams([p]);
    },

    /** Обновить значение поля без потери фокуса (живой предпросмотр). */
    paramValue(v, key) {
      const f = key ? fields.find(x => x.key === key) : fields[0];
      if (!f) return;
      if (f.type === 'text' && document.activeElement === f.node) return;
      f.set(v);
    },

    /** Задать значение поля (имя из прежнего API). */
    setParamValue(v, key) { api.paramValue(v, key); },

    /** Текущее значение поля (по ключу; без ключа — первое). */
    paramValueOf(key) {
      const f = key ? fields.find(x => x.key === key) : fields[0];
      return f ? f.get() : null;
    },

    /** Ключи текущих полей. */
    paramKeys() { return fields.map(f => f.key); },

    /** Показать/скрыть действия. */
    setActions({ undo, finish, cancel } = {}) {
      bUndo.disabled = !undo;
      bFinish.disabled = !finish;
      bCancel.disabled = !cancel;
    },

    /** Показать/скрыть панель целиком. */
    setVisible(on) { bar.style.display = on ? '' : 'none'; },

    /** Показать/скрыть блок у курсора. */
    showDyn(on) { dyn.style.display = on ? '' : 'none'; },

    /** Позиция блока у курсора (экранные координаты контейнера). */
    setCursor(x, y) {
      dyn.style.left = Math.round(x + 18) + 'px';
      dyn.style.top = Math.round(y + 20) + 'px';
    },

    /**
     * Варианты построения команды (список в панели).
     * @param {Array<{id:string,title:string}>} list
     * @param {string} current
     * @param {function} onChange
     */
    setVariants(list, current, onChange) {
      variant.innerHTML = '';
      if (!list || list.length < 2) { variant.style.display = 'none'; return; }
      for (const v of list) {
        const o = document.createElement('option');
        o.value = v.id;
        o.textContent = v.title;
        variant.appendChild(o);
      }
      if (current) variant.value = current;
      variant.style.display = '';
      variant.onchange = () => onChange && onChange(variant.value);
    },

    /** Фокус в командную строку. */
    focusCommand() { cmdIn.focus(); },

    /** Фокус в командную строку и вставка текста (Rhino: начало набора команды). */
    focusCommandWithText(text) {
      cmdIn.focus();
      if (text) {
        cmdIn.value = text;
        cmdIn.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },

    /** Убрать элементы палитры из DOM (при закрытии 2D-режима). */
    destroy() {
      if (palette.parentNode) palette.parentNode.removeChild(palette);
      if (bar.parentNode) bar.parentNode.removeChild(bar);
      if (hostHint) hostHint.textContent = defaultHint;
      if (hostHover) hostHover.textContent = '';
    },

    /** Фокус в текстовое поле параметра (живое значение выделяется). */
    focusParam(key) {
      const f = key ? fields.find(x => x.key === key && x.type === 'text')
        : fields.find(x => x.type === 'text');
      if (!f) return false;
      f.node.focus();
      f.node.select();
      return true;
    },

    /** Фокус в поле параметра по алиасу (Rhino: _Radius, _Diameter). */
    focusParamByAlias(alias) {
      if (!alias) return false;
      const a = String(alias).toLowerCase();
      const f = fields.find(x => {
        const p = x._alias;
        return p && String(p).toLowerCase() === a;
      });
      if (!f) return false;
      f.node.focus();
      if (f.node.select) f.node.select();
      return true;
    },

    /**
     * Ввести символ в поле параметра (выделенное заменяется символом) —
     * перевод цифрового ввода с холста/командной строки в поле параметра
     * (AutoCAD: цифра задаёт текущий параметр).
     *
     * @param {string} ch символ
     * @param {string} [key] ключ поля (по умолчанию — первое текстовое)
     * @returns {boolean} true — символ введён
     */
    insertParam(ch, key) {
      const f = key ? fields.find(x => x.key === key && x.type === 'text')
        : fields.find(x => x.type === 'text');
      if (!f) return false;
      const inp = f.node;
      inp.focus();
      inp.select();                    // живое значение целиком — ввод его заменит
      const s = inp.selectionStart, e2 = inp.selectionEnd;
      inp.value = inp.value.slice(0, s) + ch + inp.value.slice(e2);
      const pos = s + ch.length;
      inp.setSelectionRange(pos, pos);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },

    /** Переключение между опциями команды по Tab / Shift+Tab. */
    cycleParams(dir) { return cycle(dir); },

    /** Есть ли сейчас поля параметров (для подсказки и горячих клавиш). */
    hasParams() { return fields.length > 0; }
  };

  return api;
}
