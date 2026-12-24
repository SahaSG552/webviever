import { COMMANDS, CONSTRAINTS, ACTIONS, PANELS } from '../commands.js';

/**
 * Группы инструментов для командных бэндов 2D-редактора — ГЕНЕРИРУЮТСЯ
 * из единого реестра (src/sketch/commands.js: COMMANDS/CONSTRAINTS/ACTIONS/PANELS).
 * Подписи клавиш и иконки — из реестра; ручных списков больше нет.
 * Порядок групп — по БАЗИС-Мебельщику (Строить / Править / Размеры / Операции),
 * состав групп — по компоновке Rhino (2d-refactor-plan.md §3.1).
 * Саму плавающую палитру больше не создаём: кнопки живут в `toolbar.js`.
 */

export function sketchPaletteGroups({ canEdit = true } = {}) {
  const byGroup = (group) => COMMANDS
    .filter(c => c.group === group)
    .map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.displayKey || c.key }));
  const groups = [
    {
      id: 'select',
      label: '',
      items: byGroup('select')
    },
    { id: 'geometry', label: 'Геометрия', items: byGroup('geometry') },
    { id: 'edit', label: 'Правка', items: byGroup('edit') },
    { id: 'transform', label: 'Трансформ', items: byGroup('transform') },
    { id: 'construct', label: 'Построения', items: byGroup('construct') },
    {
      id: 'constraints',
      label: 'Ограничения',
      items: [
        ...CONSTRAINTS.slice(0, 5).map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.key })),
        ...ACTIONS.filter(a => a.group === 'constraints').map(a => ({ id: a.id, icon: a.icon, title: a.title, key: a.key })),
        ...CONSTRAINTS.slice(5).map(c => ({ id: c.id, icon: c.icon, title: c.title, key: c.key }))
      ]
    },
    {
      id: 'dimensions',
      label: 'Размеры',
      items: [
        ...byGroup('dimensions'),
        ...ACTIONS.filter(a => a.id === 'dims').map(a => ({ id: a.id, icon: a.icon, title: a.title, key: a.key }))
      ]
    },
    { id: 'analysis', label: 'Анализ', items: byGroup('analysis') },
    {
      id: 'panels',
      label: 'Панели',
      items: PANELS.map(p => ({ id: p.id, icon: p.icon, title: p.title, key: p.key }))
    }
  ];

  if (!canEdit) {
    for (const g of groups) {
      if (g.id === 'select' || g.id === 'panels') continue;
      for (const it of g.items) it.disabled = true;
    }
  }
  return groups;
}

