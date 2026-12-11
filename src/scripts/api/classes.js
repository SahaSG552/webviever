// api/classes.js — классы Базиса как СВОБОДНЫЕ глобалы (`instanceof`).
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, прогон 261 файла):
// классы нужны ради `instanceof`, и это самый массовый пробел:
//
//   TFurnBlock — 17 скриптов, TFurnPanel — 13, TLayer3D — 10, TFastener — 5,
//   T2DTrajectoryBody — 3, TExtrusionBody — 3, ParametricBlock — 3,
//   TModelLimits — 2, ReferenceObject — 2.
//
// Примеры: «_Сортировка эл-тов в модели.js» (`obj instanceof TFurnPanel`),
// «Выкл_Вкл фурнитуру.js» (`obj instanceof TFastener`).
//
// Класс в Базисе — ТИП объекта, а наш движок отдаёт живые обёртки (plain
// objects). Поэтому класс реализован через `Symbol.hasInstance`: проверка типа
// идёт по узлу модели (`objectTypeChecker`), а не по прототипу. Конструктор
// скрипту не нужен — объекты создаёт движок.

/**
 * Класс Базиса: `instanceof` работает, создать объект скрипт не может.
 * @param {string} name
 * @param {(obj: any) => boolean} predicate
 */
function bazisClass(name, predicate) {
  const cls = function () {
    throw new Error(`${name}: создать объект этого класса скрипт не может (объекты Базиса создаёт движок)`);
  };
  Object.defineProperty(cls, Symbol.hasInstance, {
    value(obj) {
      try { return !!predicate(obj); } catch (e) { return false; }
    },
  });
  Object.defineProperty(cls, 'name', { value: name, configurable: true });
  cls.className = name;
  return cls;
}

/**
 * @param {object} model API модели (Ф1) — нужен `typeOfObject` и `Model`.
 * @returns {object} глобалы классов
 */
export function createBazisClasses(model) {
  const byType = (t) => (obj) => model.typeOfObject(obj) === t;

  const classes = {
    TFurnPanel: bazisClass('TFurnPanel', byType('panel')),
    TFurnBlock: bazisClass('TFurnBlock', byType('furnBlock')),
    // Параметрический блок в модели не отличается от обычного — по типу узла
    // это тот же блок.
    ParametricBlock: bazisClass('ParametricBlock', byType('furnBlock')),
    TFurnAsm: bazisClass('TFurnAsm', byType('furnAsm')),
    TFastener: bazisClass('TFastener', byType('fastener')),
    TExtrusionBody: bazisClass('TExtrusionBody', byType('extrusion')),
    T2DTrajectoryBody: bazisClass('T2DTrajectoryBody', byType('trajectoryBody')),
    T2DRotationBody: bazisClass('T2DRotationBody', byType('rotationBody')),
    TModelLimits: bazisClass('TModelLimits', byType('limits')),
    TSize3D: bazisClass('TSize3D', byType('size')),
    TLayer3D: bazisClass('TLayer3D', byType('layer')),
    TContour3D: bazisClass('TContour3D', byType('contour')),
    TCustomGroove: bazisClass('TCustomGroove', byType('customGroove')),
    TDraftBlock: bazisClass('TDraftBlock', byType('draftBlock')),
    TImportedMesh: bazisClass('TImportedMesh', byType('importedMesh')),
    T3DObjectList: bazisClass('T3DObjectList', byType('structObject')),
    TModel3D: bazisClass('TModel3D', (obj) => obj === model.Model),
  };

  /**
   * `ReferenceObject` — контейнер значения, который можно передать по ссылке
   * («AF-Soft\_ИКОС\FindObjectByUID20.js»:10 `new ReferenceObject("")`,
   * «ResetExtrusionBodyContour20.js»:78).
   */
  classes.ReferenceObject = class ReferenceObject {
    constructor(value) { this._value = value === undefined ? '' : value; }
    get Value() { return this._value; }
    set Value(v) { this._value = v; }
    // Нижний регистр: скрипты читают именно его («Добавление пазов на панель.js»:
    // `let contourZ = ref.value;` после `TangentOn(0, ref)`).
    get value() { return this._value; }
    set value(v) { this._value = v; }
  };

  return classes;
}
