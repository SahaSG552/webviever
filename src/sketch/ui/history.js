/**
 * История 2D-редактора: отмена/повтор на снимках скетча (вынесено из ui.js,
 * Ф1 декомпозиции — docs/agents/2d-refactor-plan.md).
 *
 * Снимок — JSON всего скетча (точки, сущности, ограничения, размеры),
 * самосогласованный. ПРИМЕЧАНИЕ (Ф8): в снимок не входят кромки (butts),
 * правки операций (cutEdits/holeEdits) и материал (matEdits) — общий стек
 * сеанса сделает их частью истории.
 *
 * @param {object} opts
 * @param {() => string|null} opts.serialize текущий скетч как JSON (null — не писать)
 * @param {(json: string) => void} opts.restore восстановить скетч из JSON
 * @param {(msg: string, kind?: string) => void} [opts.toast]
 * @param {number} [opts.max] глубина истории
 */
export function createHistory({ serialize, restore, toast, max = 60 }) {
  let undoStack = [];
  let redoStack = [];
  let last = serialize() || '';

  /** Зафиксировать правку: снимок «до» в undo, redo очищается. */
  function sync() {
    const now = serialize();
    if (now == null || now === last) return;
    undoStack.push(last);
    if (undoStack.length > max) undoStack.shift();
    redoStack.length = 0;
    last = now;
  }

  function undo() {
    sync();
    if (!undoStack.length) { toast && toast('Отменять нечего'); return false; }
    const cur = serialize();
    if (cur != null) redoStack.push(cur);
    const prev = undoStack.pop();
    last = prev;
    restore(prev);
    toast && toast('Отмена');
    return true;
  }

  function redo() {
    if (!redoStack.length) { toast && toast('Повторять нечего'); return false; }
    const cur = serialize();
    if (cur != null) undoStack.push(cur);
    const next = redoStack.pop();
    last = next;
    restore(next);
    toast && toast('Повтор');
    return true;
  }

  return {
    sync, undo, redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    /** Сброс (новый скетч): история очищается, текущее состояние — база. */
    reset() { undoStack = []; redoStack = []; last = serialize() || ''; }
  };
}
