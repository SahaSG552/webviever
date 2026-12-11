// api/batch.js — namespace `batchProcessing` (пакетная обработка объектов).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`): 5 скриптов.
//   * «AF-Soft\_ИКОС\hideAllLimits20.js»:8, «showAllLimits20.js»:8,
//     «setLimitsColorToLime20.js»:8, «ApplyMultiFunctionGrooves20.js»:14 —
//     `batchProcessing.ForEachObjectInList(model, cb)`;
//   * «Выделение по маске v20.js»:1324 —
//     `batchProcessing.ForEachObjectInList(currentFileData.model, cb, true,
//     [objectTypeChecker.ObjectTypeValue.panel])`.
//
// Контракт — bazis-api.d.ts:11224-11238:
//   `ForEachObjectInList(list, func, recursive?, objTypes?)` — «вызвать функцию
//   для объектов внутри структурного объекта; при рекурсивной обработке
//   структурного объекта сначала обрабатываются вложенные объекты, потом сам
//   структурный объект».
//
// Два важных отличия движка от Базиса:
//   1) `list` — в Базисе это `T3DObjectList` (структурный объект: блок/сборка/
//      модель). В движке структурные объекты отдаются обёртками, а `Model` и
//      `currentFileData.model` — API-объект движка, а не узел ⇒ список берём
//      из `rootNode()`;
//   2) `objTypes` приходит массивом (`[ObjectTypeValue.panel]`), хотя в спеке
//      объявлен `Set` ⇒ принимаем и массив, и множество, и одно значение.
//
// Остальные функции namespace'а (пазы/кромки/пласти/отверстия) в боевых
// скриптах не зовутся, но они описаны в спеке — реализуем их по обёрткам
// модели, чтобы namespace был не пустой.

import { throwIfCancelled } from './execution.js';

/**
 * @param {object} model API модели (Ф1): узлы, обёртки, типы объектов.
 * @returns {object} namespace `batchProcessing`
 */
export function createBatchApi(model) {
  /** Узел структурного объекта, переданного скриптом. */
  function listNode(list) {
    if (!list || typeof list !== 'object') return null;
    // `Model` и `currentFileData.model` — API-объект движка ⇒ модель целиком.
    if (list === model.Model) return model.rootNode();
    const node = model.nodeOfArg(list);
    return node || null;
  }

  /** Множество типов из аргумента скрипта (массив/Set/одно значение). */
  function typeFilter(objTypes) {
    if (objTypes === undefined || objTypes === null) return null;
    const list = objTypes instanceof Set ? [...objTypes]
      : (Array.isArray(objTypes) ? objTypes : [objTypes]);
    const set = new Set(list.map((t) => String(t)));
    return set.size ? set : null;
  }

  function typeOk(obj, types) {
    if (!types) return true;
    const t = model.typeOfObject(obj);
    return !!t && types.has(String(t));
  }

  const api = {
    /**
     * Обход объектов структурного объекта.
     * @param {object} list  структурный объект (модель, блок, сборка)
     * @param {Function} func  обработчик объекта
     * @param {boolean} [recursive]  рекурсивно (тогда сам структурный объект —
     *        последний в обходе)
     * @param {Set<string>|string[]|string} [objTypes]  фильтр типов
     */
    ForEachObjectInList(list, func, recursive, objTypes) {
      if (typeof func !== 'function') return;
      const node = listNode(list);
      if (!node) return;
      const types = typeFilter(objTypes);

      const emit = (n) => {
        const obj = model.objectOf(n);
        if (!obj) return;
        if (!typeOk(obj, types)) return;
        throwIfCancelled();     // внешняя отмена: обход — точка проверки
        func(obj);
      };

      if (!recursive) {
        for (const child of (node.children || [])) emit(child);
        return;
      }
      // Рекурсивно: сначала вложенные объекты, потом сам структурный объект.
      const walk = (n) => {
        for (const child of (n.children || [])) {
          walk(child);
          emit(child);
        }
      };
      walk(node);
      emit(node);
    },

    /** Кромки (облицовки) панели. */
    ForEachButtInPanel(panel, func) {
      if (typeof func !== 'function') return;
      const node = model.nodeOfArg(panel);
      const butts = (node && node.panel && node.panel.butts) || [];
      for (const b of butts) { throwIfCancelled(); func(model.buttObject ? model.buttObject(b) : b); }
    },

    /** Пазы панели. */
    ForEachCutInPanel(panel, func) {
      if (typeof func !== 'function') return;
      const node = model.nodeOfArg(panel);
      const cuts = (node && node.panel && node.panel.cuts) || [];
      for (const c of cuts) { throwIfCancelled(); func(model.cutObject ? model.cutObject(c) : c); }
    },

    /** Пласти (облицовки пласти) панели. */
    ForEachPlasticInPanel(panel, func) {
      if (typeof func !== 'function') return;
      const node = model.nodeOfArg(panel);
      const plastics = (node && node.panel && node.panel.plastics) || [];
      for (const p of plastics) { throwIfCancelled(); func(model.plasticObject ? model.plasticObject(p) : p); }
    },

    /** Отверстия крепежа. */
    ForEachHoleInFurniture(furn, func) {
      if (typeof func !== 'function') return;
      const node = model.nodeOfArg(furn);
      const holes = (node && node.fast && node.fast.holes) || [];
      for (const h of holes) { throwIfCancelled(); func(model.holeObject ? model.holeObject(h) : h); }
    },

    /** Элементы двумерного контура. */
    ForEachElementInList(list, func) {
      if (typeof func !== 'function') return;
      const elems = (list && list.elems) || (Array.isArray(list) ? list : []);
      for (const e of elems) { throwIfCancelled(); func(e); }
    },
  };

  return api;
}
