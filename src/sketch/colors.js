// src/sketch/colors.js — цвета сущностей скетча по видам.
//
// Одна таблица на холст (ui.js → THEME) и на дерево (ui/entitiespanel.js),
// чтобы цвет элемента в дереве совпадал с его цветом на чертеже.

// Цвета выбраны средними по светлоте: читаются и на тёмном холсте,
// и на бумаге светлой темы (3:1+ к обоим фонам). Это фолбэки до первой
// загрузки CSS: readTheme() (src/sketch/ui/theme.js) перечитывает токены
// (--rcad-ink/--rcad-ink-2, --rcad-op-*) и перекрывает их при старте
// и по событию `bv-theme`.
export const ENTITY_COLORS = {
  ink: '#dfe3e8',      // контур детали (--rcad-ink = --bv-ink)
  inkDim: '#9aa3b0',   // вырез в контуре (--rcad-ink-2 = --bv-ink-2)
  groove: '#b98245',   // паз (прямой, угловой, скос, скругление)
  pocket: '#8c78c0',   // выборка
  mill: '#ad6a9d',     // фрезеровка
  drill: '#4f8fbf',    // сверление (сквозное, лицевое)
  drillDim: '#6f8299', // сверление (обратное)
  end: '#b39a55'       // торцевое отверстие (проекция)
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
