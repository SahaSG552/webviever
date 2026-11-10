// api/undo.js — глобальный namespace `Undo` (история изменений).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`): 11 скриптов зовут
// `Undo.Changing(obj)` / `Undo.RecursiveChanging(obj)` — «Изменение параметров
// материала.js»:247, «Фасады_мастер.js»:250, «Изменить материал v.9.js»:25,
// «_Сортировка эл-тов в модели.js»:70,84, «Изменение размера детали.js»:34.
//
// ВАЖНО: вызывается ОДНИМ аргументом — это «начать изменение объекта с записью
// в историю», а НЕ обёртка-колбэк (как `Undo.Changing(obj, fn)`). Скрипт сам
// правит объект после вызова.
//
// Снимок состояния — тот же механизм, что у `historyOperations`
// (см. ./writing.js → RegisterObjectChanging/CommitCurrentChanges/
// RevertCurrentChanges): движок умеет откатить правку панели.

/**
 * @param {object} o
 * @param {object} o.model   API модели (Ф1) — узлы и обёртки
 * @param {object} o.writing API записи (Ф6) — история изменений
 * @returns {object} namespace `Undo`
 */
export function createUndoApi({ model, writing } = {}) {
  const history = writing && writing.historyOperations;

  const register = (obj) => {
    if (!history) return false;
    try { return history.RegisterObjectChanging(obj); } catch (e) { return false; }
  };

  const api = {
    /**
     * Начать изменение объекта с записью в историю.
     * @returns true — изменение пошло в историю.
     */
    Changing(obj) {
      register(obj);
      return true;
    },

    /**
     * То же, но рекурсивно по вложенным объектам (для модели — по всем узлам).
     */
    RecursiveChanging(obj) {
      const node = model && model.nodeOfArg ? model.nodeOfArg(obj) : null;
      if (node) {
        register(node);
        for (const child of (node.children || [])) api.RecursiveChanging(child);
        return true;
      }
      // Весь модельный объект: регистрируем все узлы дерева.
      if (model && model.allNodes) {
        for (const n of model.allNodes()) register(n);
      }
      return true;
    },

    /** Зафиксировать изменения (то же, что `historyOperations.CommitCurrentChanges`). */
    Commit(description) {
      if (!history) return true;
      try { return history.CommitCurrentChanges(description); } catch (e) { return false; }
    },

    /** Отменить изменения (то же, что `historyOperations.RevertCurrentChanges`). */
    Undo() {
      if (!history) return false;
      try { return history.RevertCurrentChanges(); } catch (e) { return false; }
    },
  };

  return api;
}
