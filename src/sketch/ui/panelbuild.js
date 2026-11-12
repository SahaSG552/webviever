// panelbuild.js — сборка панелей скетча по id.
//
// Вынесено из god-файла src/sketch/ui.js (П4 «Фасады»): карта «id панели →
// конструктор». Панель «section» остаётся в ui.js — она зависит от состояния
// редактора (сечение паза), а не только от контекста панели.

import {
  buildOpsTable, buildEdgesTable, buildDetails, buildExpressions, buildAutoDims,
  buildContour, buildEditHub, buildMatPanel, buildFurnPanel, buildGapsPanel, buildConsPanel,
} from './panels.js';
import { buildEntitiesPanel } from './entitiespanel.js';

/**
 * Собрать панель скетча по её id.
 * @param {string} id идентификатор панели ('ops' | 'edges' | 'mat' | …)
 * @param {HTMLElement} box контейнер панели
 * @param {object} ctx контекст панели (данные панели)
 * @param {object} [opts] {onOpsBox} — вызывается для панели операций
 * @returns {boolean} true — панель этого вида собрана
 */
export function buildStandardPanel(id, box, ctx, opts = {}) {
  if (id === 'ops') {
    if (opts.onOpsBox) opts.onOpsBox(box);
    buildOpsTable(box, ctx);
  } else if (id === 'gaps') buildGapsPanel(box, ctx);
  else if (id === 'edges') buildEdgesTable(box, ctx);
  else if (id === 'edit') buildEditHub(box, ctx);
  else if (id === 'mat') buildMatPanel(box, ctx);
  else if (id === 'furn') buildFurnPanel(box, ctx);
  else if (id === 'details') buildDetails(box, ctx);
  else if (id === 'expressions') buildExpressions(box, ctx);
  else if (id === 'cons') buildConsPanel(box, ctx);
  else if (id === 'dims') buildAutoDims(box, ctx);
  else if (id === 'contour') buildContour(box, ctx);
  else if (id === 'entities') buildEntitiesPanel(box, ctx);
  else return false;
  return true;
}
