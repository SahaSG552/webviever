// src/draft3d/index.js — публичный модуль «Построение 3D».
//
// Инструменты построения в 3D по образцу 2D-инструментов Базиса
// (src/sketch/construct.js): размер 3D, параллельная линия, перпендикуляр,
// линия под углом, биссектриса.
//
// РЕЖИМЫ ВСПОМОГАТЕЛЬНЫХ ПОСТРОЕНИЙ (2026-10-30) — CAD-интерактив:
//   • шаг «выбор» — наведение на грань (грань подсвечивается через api.setHover,
//     рисуется ПУНКТИРНАЯ бесконечная прямая, коллинеарная грани) или на узел
//     детали (угловая/центральная точка контура или габарита — тоже подсвечивается);
//   • клик подтверждает выбор; для узла вторым шагом выбирается ВТОРАЯ точка
//     (при наведении видна линия между точками);
//   • шаг «смещение» — отступ от грани (или от базовой линии): ведётся курсором
//     (живой предпросмотр) или вводится числом в панели параметров; отступ
//     перпендикулярен грани, направление — «от грани» согласно текущему виду;
//   • результат — условно бесконечная линия (тип line3d, признак
//     node.line3d.infinite = true): без начальной/конечной точки, длину править
//     нельзя — можно только сместить положение или удалить узел.
//
// ИНТЕГРАЦИЯ (родитель подключает в src/main.js):
//
//   import { mountDraft3DToolbar, createDraft3DTool } from './draft3d/index.js';
//   const draft3d = mountDraft3DToolbar({
//     getModel: () => currentModel,
//     getRoot: () => currentModel && currentModel.root,
//     getCamera: () => activeCam,
//     renderer, scene, domElement: renderer.domElement,
//     pickPoint: (x, y) => pickPointAt(x, y),
//     addNode: (node, parent) => { ... },
//     removeNode: (node) => { ... },
//     histOp: (name, apply, revert) => histOp(name, apply, revert),
//     rebuildScene: () => rebuildScene(),
//     rerenderTree: () => rerenderTree(),
//     selectByUids: (uids) => selectByUids(uids),
//     setStats: (t) => setStats(t),
//     setHover: (hit) => { ... },   // ПОДСВЕТКА: null | {kind:'face'|'point', node, point, normal}
//   });
//
// Модуль ESM без node:-API; three.js — только в ./tool.js (в браузере и в node).

import { mountDraft3DToolbar as mountToolbarBand } from '../toolbar.js';
import { createTool, TOOL_INFO } from './tool.js';
import { createParamsPanel } from './panel.js';

export { TOOL_INFO };

// один инструмент на один api — чтобы кнопки полосы и createDraft3DTool
// работали с одним и тем же состоянием
const instances = new WeakMap();

/**
 * Инструмент построения в 3D (без полосы кнопок).
 * api — см. контракт интеграции (см. шапку файла).
 */
export function createDraft3DTool(api) {
  if (!api || typeof api !== 'object') throw new Error('createDraft3DTool: нужен api');
  let tool = instances.get(api);
  if (!tool) {
    tool = createTool(api);
    instances.set(api, tool);
  }
  return tool;
}

/**
 * Полоса кнопок «Построение 3D» + инструмент.
 * Вызывать ДО mountToolbarsDone() (родитель) — либо после: полоса создаётся
 * и отрисовывается сразу (ensureBand в toolbar.js).
 * Возвращает инструмент (тот же, что createDraft3DTool(api)).
 */
export function mountDraft3DToolbar(api) {
  const tool = createDraft3DTool(api);
  const panel = createParamsPanel(tool);
  tool.panel = panel;
  mountToolbarBand({
    size: () => tool.start('size'),
    parallel: () => tool.start('parallel'),
    perp: () => tool.start('perp'),
    angle: () => tool.start('angle'),
    bisector: () => tool.start('bisector'),
    cancel: () => tool.cancel(),
  });
  return tool;
}

/** Удалить узел, созданный инструментом, — с записью в историю. */
export function deleteDraft3DNode(api, node) {
  const tool = createDraft3DTool(api);
  return tool.deleteNode(node);
}

// чистая геометрия — для тестов и для переиспользования
export * from './geom.js';
