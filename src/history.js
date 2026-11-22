// history.js — панель «История» (БАЗИС 3.2 + classcad.ai rollback bar)
// Всегда есть стартовая точка «Модель открыта»: первая правка откатывается к ней.
// В историю попадают только реальные изменения (пустые правки отсекает main.js).
import { emptyState } from './ui/design/empty.js';

export function createHistory(container) {
  const ops = [];
  let idx = -1;
  let cb = null;
  let savedIdx = 0; // позиция «сохранено»: undo ниже неё = отмена несохранённого

  container.innerHTML = '<div class="hbody"></div>';
  const body = container.querySelector('.hbody');

  function render() {
    const badge = document.getElementById('badge-hist');
    if (badge) badge.textContent = (ops.length ? (idx) + '/' + (ops.length - 1) : '') + (idx !== savedIdx ? ' •' : '');
    body.innerHTML = '';
    if (ops.length <= 1) {
      body.appendChild(emptyState(container.ownerDocument || document, {
        icon: 'history',
        title: 'Пока нет операций',
        hint: 'Правки дерева, видимость и удаление фиксируются здесь — шаг можно откатить.',
      }));
      return;
    }
    ops.forEach((op, i) => {
      const d = document.createElement('div');
      d.className = 'hitem' + (i === idx ? ' cur' : '') + (i > idx ? ' future' : '');
      d.innerHTML = '<span class="hnum">' + i + '</span><span class="hname"></span>';
      d.querySelector('.hname').textContent = op.name;
      d.title = i === idx ? 'Текущий шаг' : (i < idx ? 'Откатить сюда' : 'Повторить до сюда');
      d.addEventListener('click', () => goTo(i));
      body.appendChild(d);
    });
    const cur = body.querySelector('.hitem.cur');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Запись истории в форме, которую понимает журнал Базиса
   * (`Front/CuttingInfo` в .b3d): человекочитаемое имя, код Rw, признак
   * свойства, пользователь, автор и время. `journalName` может отличаться от
   * подписи в панели (например, «Выполнение скрипта: file.js»).
   */
  function recordMeta(name, meta = {}) {
    const at = Number(meta.at);
    return {
      kind: meta.kind || 'edit',
      rw: Number.isFinite(Number(meta.rw)) ? Math.max(0, Math.min(255, Number(meta.rw))) : 8,
      prop: !!meta.prop,
      user: String(meta.user || 'webviewer'),
      author: String(meta.author || 'webviewer'),
      at: Number.isFinite(at) && at > 0 ? at : Date.now(),
      journalName: String(meta.journalName || name || ''),
      // В .b3d пишем только записи с достоверной структурой (скрипты и
      // будущие явные payload'ы), а не каждую правку дерева.
      journal: meta.journal !== false,
      payload: Array.isArray(meta.payload) ? meta.payload : null,
      undoCount: Math.max(0, Number(meta.undoCount) || 0)
    };
  }

  function add(name, doFn, undoFn, meta, apply) {
    const prevIdx = idx;
    const prevSaved = savedIdx;
    ops.splice(idx + 1);
    if (savedIdx > idx) savedIdx = -1; // ветка срезала точку сохранения — снова грязно
    ops.push({ name, doFn, undoFn, ...recordMeta(name, meta) });
    idx = ops.length - 1;
    if (apply) {
      try {
        doFn();
      } catch (e) {
        // Не оставляем в истории операцию, которая не выполнилась.
        ops.pop();
        idx = prevIdx;
        savedIdx = prevSaved;
        render();
        if (cb) cb();
        throw e;
      }
    }
    render();
    if (cb) cb();
  }

  function push(name, doFn, undoFn, meta) { add(name, doFn, undoFn, { journal: false, ...meta }, true); }

  /** Добавить уже выполненную операцию (например, завершённый скрипт). */
  function record(name, doFn, undoFn, meta) { add(name, doFn, undoFn, meta, false); }

  function goTo(i) {
    if (i === idx) return;
    while (idx > i) { ops[idx].undoFn(); idx--; }
    while (idx < i) { idx++; ops[idx].doFn(); }
    render();
    if (cb) cb();
  }

  function undo() { if (idx > 0) goTo(idx - 1); }
  function redo() { if (idx < ops.length - 1) goTo(idx + 1); }

  // стартовая точка: idx 0 = «Модель открыта», undo первой правки → сюда.
  // `clear(name)` позволяет очистить историю, не выдавая текущее состояние
  // за только что открытую модель.
  function clear(name = 'Модель открыта') {
    ops.length = 0;
    idx = 0;
    ops.push({ name, doFn: () => {}, undoFn: () => {} });
    savedIdx = 0;
    render();
    if (cb) cb();
  }

  /**
   * Записи для журнала операций .b3d: только применённая ветка истории
   * (ops[1..idx]). Если пользователь откатился назад, добавляется служебная
   * запись «Отмена N действий» с Owner=N — так же, как это делает БАЗИС.
   */
  function journal() {
    const applied = ops.slice(1, idx + 1).filter(op => op.journal !== false).map(op => ({
      name: op.journalName || op.name,
      rw: op.rw,
      prop: op.prop,
      user: op.user,
      author: op.author,
      at: op.at,
      payload: op.payload,
      undoCount: op.undoCount
    }));
    const undone = ops.slice(idx + 1).filter(op => op.journal !== false).length;
    if (undone) {
      const last = ops[ops.length - 1] || ops[idx] || {};
      applied.push({
        name: `Отмена ${undone} действий`,
        rw: 10,
        prop: false,
        user: last.user || 'webviewer',
        author: last.author || 'webviewer',
        at: 0,
        payload: null,
        undoCount: undone
      });
    }
    return applied;
  }

  /** Обновить уже записанный шаг (после GUI-скрипта изменил `after`). */
  function update(i, doFn, undoFn) {
    if (!Number.isInteger(i) || i < 0 || i >= ops.length || i > idx) return false;
    if (doFn) ops[i].doFn = doFn;
    if (undoFn) ops[i].undoFn = undoFn;
    render();
    if (cb) cb();
    return true;
  }

  /**
   * Дополнить последнюю запись скрипта (GUI строит объекты после run()).
   * Индекс не храним: между кликами пользователь мог нажать undo/redo.
   */
  function updateLastScript(doFn, undoFn) {
    for (let i = ops.length - 1; i >= 1; i--) {
      if (ops[i].kind !== 'script') continue;
      return update(i, doFn, undoFn);
    }
    return false;
  }

  function checkpoint() { savedIdx = idx; render(); if (cb) cb(); }
  function isDirty() { return idx !== savedIdx; }

  clear();
  return {
    push, record, update, updateLastScript, undo, redo, clear, goTo, render, checkpoint, isDirty, journal,
    onChange(fn) { cb = fn; },
    get idx() { return idx; },
    get length() { return ops.length; }
  };
}
