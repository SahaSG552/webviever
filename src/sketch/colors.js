// src/sketch/colors.js — цвета сущностей скетча по видам.
//
// Одна таблица на холст (ui.js → THEME) и на дерево (ui/entitiespanel.js),
// чтобы цвет элемента в дереве совпадал с его цветом на чертеже.

export const ENTITY_COLORS = {
  ink: '#e8eef6',      // контур детали
  inkDim: '#9fb3c8',   // вырез в контуре
  groove: '#f2a15c',   // паз (прямой, угловой, скос, скругление)
  pocket: '#b58cff',   // выборка
  mill: '#d78cff',     // фрезеровка
  drill: '#4fb3ff',    // сверление (сквозное, лицевое)
  drillDim: '#2f7fd1', // сверление (обратное)
  end: '#e2a03f'       // торцевое отверстие (проекция)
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
