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

  function push(name, doFn, undoFn) {
    ops.splice(idx + 1);
    if (savedIdx > idx) savedIdx = -1; // ветка срезала точку сохранения — снова грязно
    ops.push({ name, doFn, undoFn });
    idx = ops.length - 1;
    doFn();
    render();
    if (cb) cb();
  }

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

  function checkpoint() { savedIdx = idx; render(); if (cb) cb(); }
  function isDirty() { return idx !== savedIdx; }

  clear();
  return {
    push, undo, redo, clear, goTo, render, checkpoint, isDirty,
    onChange(fn) { cb = fn; },
    get idx() { return idx; },
    get length() { return ops.length; }
  };
}
