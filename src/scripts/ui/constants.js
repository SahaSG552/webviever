// ui/constants.js — константы API `UI.constants`.
//
// В Базисе это перечисления (VCL): позиция формы, стиль рамки, стиль шрифта,
// режимы прокрутки, опции сетки, кнопки мыши. Скрипты кладут их в свойства
// контролов (`form.Position = UI.constants.formPosition.screenCenter`),
// поэтому значения должны быть **сравнимы** (строки) и **глубоки** —
// `UI.constants.gridOption.rowSelect` — это уже значение, а не объект.
//
// Прежде эти константы отдавала косметическая заглушка (`stubs.js`): любой
// путь давал строкоподобный узел. Здесь — настоящие значения: неизвестное
// имя даёт `undefined` (скрипт тогда падает понятно), а не молчаливую пустышку.

/** @returns {object} объект `UI.constants` */
export function createUiConstants() {
  return {
    /** Положение формы на экране. */
    formPosition: {
      screenCenter: 'screenCenter',
      screenTopLeft: 'screenTopLeft',
      screenTopRight: 'screenTopRight',
      screenBottomLeft: 'screenBottomLeft',
      screenBottomRight: 'screenBottomRight',
      manual: 'manual',
    },
    /** Стиль рамки окна. */
    formBorderStyle: {
      sizeable: 'sizeable',
      fixed: 'fixed',
      dialog: 'dialog',
      none: 'none',
    },
    /** Состояние чекбокса (cxCheckBox). */
    cxCheckBoxState: {
      unchecked: 'unchecked',
      checked: 'checked',
      grayed: 'grayed',
    },
    /** Стиль рамки редактора (cxEdit): `BorderStyle` в стилях контролов. */
    cxEditBorderStyle: {
      borderNone: 'borderNone',
      borderSingle: 'borderSingle',
      border3D: 'border3D',
      borderHot: 'borderHot',
    },
    /** Стили шрифта (пишутся в `Set`). */
    fontStyle: {
      bold: 'bold',
      italic: 'italic',
      underline: 'underline',
      strikeOut: 'strikeOut',
    },
    /** Режим прокрутки. */
    scrollStyle: {
      none: 'none',
      vertical: 'vertical',
      horizontal: 'horizontal',
      both: 'both',
    },
    /** Опции таблицы (StringGrid). */
    gridOption: {
      rowSelect: 'rowSelect',
      colSelect: 'colSelect',
      horzLine: 'horzLine',
      vertLine: 'vertLine',
      fixedHorzLine: 'fixedHorzLine',
      fixedVertLine: 'fixedVertLine',
      colSizing: 'colSizing',
      rowSizing: 'rowSizing',
      thumbTracking: 'thumbTracking',
    },
    /** Кнопки мыши (для `interaction.events`). */
    mouseButton: {
      left: 'left',
      right: 'right',
      middle: 'middle',
    },
    /** Типы выравнивания (используются в подписях). */
    alignment: {
      left: 'left',
      center: 'center',
      right: 'right',
    },
  };
}
