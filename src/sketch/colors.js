// src/sketch/colors.js — цвета сущностей скетча по видам.
//
// Одна таблица на холст (ui.js → THEME) и на дерево (ui/entitiespanel.js),
// чтобы цвет элемента в дереве совпадал с его цветом на чертеже.

// Цвета выбраны средними по светлоте: читаются и на тёмном холсте,
// и на бумаге светлой темы (3:1+ к обоим фонам). ink/inkDim подменяются
// токенами темы в src/sketch/ui.js → readTheme().
export const ENTITY_COLORS = {
  ink: '#e8eef6',      // контур детали
  inkDim: '#9fb3c8',   // вырез в контуре
  groove: '#d08334',   // паз (прямой, угловой, скос, скругление)
  pocket: '#9a6ee8',   // выборка
  mill: '#bd5fd0',     // фрезеровка
  drill: '#2f86d8',    // сверление (сквозное, лицевое)
  drillDim: '#5d7fa3', // сверление (обратное)
  end: '#c8912f'       // торцевое отверстие (проекция)
};

/** Цвет вида операции по общему словарю (src/entities.js). */
export function colorOfKind(kind) {
  switch (kind) {
    case 'mill': return ENTITY_COLORS.mill;
    case 'pocket': return ENTITY_COLORS.pocket;
    case 'drill': return ENTITY_COLORS.drill;
    default: return ENTITY_COLORS.groove;
  }
}
