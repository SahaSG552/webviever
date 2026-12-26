/**
 * Иконки вьювера — грамматика Plotter (чертёж, не пиктограмма).
 *
 * Правила набора:
 *  · сетка 24 × 24, рисунок живёт в поле 3…21;
 *  · один вес линии (--bv-icon-stroke), цвет — currentColor;
 *  · иерархия — прозрачностью, не толщиной: основная форма 1,
 *    вторичная (data-role="sub") 0.38, направляющая (guide) 0.2;
 *  · штрих означает смысл, а не «техничность»: hidden — невидимая сторона,
 *    guide — ось/выноска, move — перенос; сплошная линия — сама форма;
 *  · заливка только как область со смыслом: data-fill — тон региона (12 %),
 *    data-role="solid" — символ (точка, наконечник, метка);
 *  · плоские проекции: никакой изометрии, теней и градиентов.
 *
 * Иконки возвращаются строкой, потому что так их ждут toolbar.js
 * (innerHTML) и панели; для DOM есть iconEl().
 */

import { SKETCH_ICON_DRAWINGS } from './icons-sketch.js';

const svg = (body) => `<svg class="bv-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

/* Одна «плита» — панель/лист/деталь в ортогональной проекции. */
const plate = (x = 3.5, y = 4.5, w = 17, h = 15) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`;

/* Область-тон: одна заливка на смысл (выбранная сторона, срез, материал). */
const region = (d) => `<path data-fill d="${d}"/>`;

export const ICON_DRAWINGS = {
  ...SKETCH_ICON_DRAWINGS,
  /* ───────── панели: структура, свойства, история, агент ───────── */

  // иерархия: корень и две ветви; связи — вторичные, узлы — основная форма
  structure:
    `<g data-role="sub"><path d="M12 8.5v3.5M5.5 15.5v-2h13v2"/></g>` +
    `<rect x="8.5" y="3.5" width="7" height="5" rx="1"/>` +
    `<rect x="3" y="15.5" width="6" height="5" rx="1"/>` +
    `<rect x="15" y="15.5" width="6" height="5" rx="1"/>`,

  // свойства: плита, строки «ключ — значение» и замер под ней
  properties:
    plate() +
    `<g data-role="sub"><path d="M7 8.5h4M13.5 8.5h3.5M7 11.5h5.5M15 11.5h2M7 14.5h3.5"/></g>` +
    `<g data-role="sub"><path d="M6 19.5v2M18 19.5v2M6 20.5h12"/></g>`,

  // история: стопка листов, верхний — текущий; ось стопки пунктиром
  history:
    `<g data-role="sub"><path d="M7 5.5h11.5a1.5 1.5 0 0 1 1.5 1.5v10"/><path d="M4.5 8.5h11.5a1.5 1.5 0 0 1 1.5 1.5v10"/></g>` +
    `<rect x="2.5" y="4.5" width="14" height="15" rx="1.5"/>` +
    `<g data-role="guide"><path d="M2.5 9h14"/></g>` +
    `<circle cx="5.5" cy="6.8" r="0.7" data-role="solid"/>`,

  // агент: узел связан выноской с точкой на детали (агент работает на модели)
  agent:
    plate(2.5, 6.5, 12, 13) +
    `<g data-role="sub"><path d="M8.5 6.5v13M2.5 12.5h12M16.6 9.4 12 13.4"/></g>` +
    `<circle cx="18" cy="6" r="2.3"/>` +
    `<circle cx="12" cy="13.5" r="1.2" data-role="solid"/>`,

  // скрипты: лист с последовательностью шагов и запуском (сплошной знак)
  scripts:
    `<path d="M4 3.5h9.5L19 9v11.5H4Z"/><path d="M13.5 3.5V9H19"/>` +
    `<g data-role="sub"><path d="M7 12h5.5M7 15h4"/></g>` +
    `<path d="M10.5 17.2 14 19l-3.5 1.8Z" data-role="solid"/>`,

  // CAM: плита, внутренний контур траектории и центр сверления
  cam:
    plate() +
    `<g data-role="sub"><rect x="7" y="7.5" width="10" height="9" rx="1"/></g>` +
    `<circle cx="12" cy="12" r="1.8"/>` +
    `<g data-role="sub"><path d="M12 8.5v1.6M12 13.9v1.6M8.5 12h1.6M13.9 12h1.6"/></g>`,

  // быстрый запуск: лист с закладкой
  favorites:
    `<path d="M4.5 3.5H14L19 8.5V20.5H4.5Z"/><path d="M14 3.5V8.5H19"/>` +
    `<path d="M8.5 10.5h4.5v6.5L10.75 15.4 8.5 17Z"/>`,

  /* ───────── панели детали ───────── */

  // материал: разрез плиты, штриховка привязана к телу
  material:
    plate(2.5, 6.5, 19, 11) +
    `<g data-role="sub"><path d="M3.5 16.5 12 7M8 16.5 16.5 7M12.5 16.5 20.5 8M17 16.5 20.5 12.6M3.5 11.5 8 7M19.5 16.5 20.5 15.4"/></g>`,

  // фурнитура: чашка петли, ось и ответная планка
  furniture:
    `<rect x="2.5" y="4.5" width="8" height="15" rx="1"/>` +
    `<g data-role="sub"><path d="M6.5 4.5v15M2.5 10h8"/></g>` +
    `<circle cx="16.5" cy="12" r="3.6"/>` +
    `<g data-role="guide"><path d="M12.5 12h.4M20.6 12h-.5M16.5 5v2.4M16.5 19v-2.4"/></g>` +
    `<circle cx="16.5" cy="12" r="1" data-role="solid"/>`,

  // саморез: шляпка с прорезью, стержень с резьбой, острие
  screw:
    `<path d="M7 3.5h10M9 3.5v2.5h6V3.5"/>` +
    `<path d="M9.5 6v10L12 20.5 14.5 16V6Z"/>` +
    `<g data-role="sub"><path d="M9.5 9.5l5-1.4M9.5 12l5-1.4M9.5 14.8l3.5-1"/></g>`,

  // отверстие: круг с перекрестием осей и центральной точкой
  holeCross:
    `<circle cx="12" cy="12" r="6.5"/>` +
    `<g data-role="guide"><path d="M12 2.5v19M2.5 12h19"/></g>` +
    `<circle cx="12" cy="12" r="1.3" data-role="solid"/>`,

  // блок: плита с узлами сборки
  blockSolid:
    `<rect x="3" y="3.5" width="18" height="17" rx="1"/>` +
    `<g data-role="sub"><path d="M3 9h18M3 15h18M9 3.5v17M15 3.5v17"/></g>` +
    `<circle cx="12" cy="12" r="1.5" data-role="solid"/>`,

  // панель-деталь (узел дерева): плита с торцом-толщиной
  board:
    `<rect x="2.5" y="4" width="19" height="13.5" rx="1"/>` +
    `<g data-role="sub"><path d="M2.5 17.5v2h19v-2"/></g>`,

  // производство: лист с раскроенными деталями (одна деталь — тон)
  production:
    `<rect x="3" y="4" width="18" height="16" rx="1"/>` +
    `<g data-role="sub"><path d="M12.5 4v16M3 12h18M17 12v8"/></g>` +
    region('M3.5 4.5h9v7.5h-9Z'),

  // ───────── типы узлов модели (CLASS_TYPES) ─────────

  // слой: стопка плит
  layer:
    `<g data-role="sub"><rect x="5.5" y="3.5" width="13" height="4" rx="0.5"/><rect x="4" y="8.5" width="16" height="4" rx="0.5"/><rect x="2.5" y="13.5" width="19" height="4" rx="0.5"/></g>` +
    `<rect x="2.5" y="13.5" width="19" height="4" rx="0.5"/>`,

  // пределы: плита с граничными метками
  limits:
    plate() +
    `<g data-role="sub"><path d="M6 6v12M18 6v12M6 6h12M6 18h12"/></g>` +
    `<circle cx="6" cy="6" r="1" data-role="solid"/><circle cx="18" cy="6" r="1" data-role="solid"/><circle cx="6" cy="18" r="1" data-role="solid"/><circle cx="18" cy="18" r="1" data-role="solid"/>`,

  // CSG: плита с вычитанием (круг внутри)
  csg:
    plate() +
    `<circle cx="12" cy="12" r="4" data-role="sub"/>` +
    `<g data-role="guide"><path d="M12 6.5v11M6.5 12h11"/></g>`,

  // экструзия: плита с выступающим профилем
  extrusion:
    `<rect x="3" y="8" width="12" height="8" rx="1"/>` +
    `<g data-role="move"><path d="M15 12h5"/></g>` +
    `<path d="M18 9l3 3-3 3Z" data-role="solid"/>`,

  // тело по траектории: путь с профилем
  trajbody:
    `<path d="M4 18C8 10 12 6 20 6"/>` +
    `<circle cx="4" cy="18" r="1.5" data-role="solid"/>` +
    `<circle cx="20" cy="6" r="1.5" data-role="solid"/>` +
    `<g data-role="sub"><rect x="10" y="9" width="4" height="6" rx="0.5" transform="rotate(-30 12 12)"/></g>`,

  // тело вращения: профиль вокруг оси и зеркальная половина
  rotbody:
    `<g data-role="guide"><path d="M12 2.5v19"/></g>` +
    `<path d="M8 18.5C8 10 10 6.5 12 6.5"/>` +
    `<g data-role="sub"><path d="M16 18.5C16 10 14 6.5 12 6.5"/><path d="M8 18.5h8"/></g>`,

  // импорт сетки: плита с ячейками
  importmesh:
    `<rect x="3" y="3.5" width="18" height="17" rx="1"/>` +
    `<g data-role="sub"><path d="M3 8h18M3 12.5h18M3 17h18M8 3.5v17M14 3.5v17"/></g>`,

  // 3D линия: линия в пространстве
  line3d:
    `<path d="M4 18 12 6 20 14"/>` +
    `<circle cx="4" cy="18" r="1.2" data-role="solid"/><circle cx="12" cy="6" r="1.2" data-role="solid"/><circle cx="20" cy="14" r="1.2" data-role="solid"/>`,

  // вспомогательная линия: пунктир
  auxline:
    `<path d="M3 12h18" stroke-dasharray="3 2"/>` +
    `<g data-role="guide"><path d="M3 8v8M21 8v8"/></g>`,

  // 3D контур: замкнутый контур в пространстве
  contour3d:
    `<path d="M4 16 8 8 16 6 20 14 12 18Z"/>` +
    `<g data-role="sub"><path d="M4 16 12 18M8 8 12 18M16 6 12 18"/></g>`,

  // параметрическая сборка: узлы с параметрами
  paramasm:
    `<rect x="8.5" y="3.5" width="7" height="5" rx="1"/>` +
    `<rect x="3" y="15.5" width="6" height="5" rx="1"/>` +
    `<rect x="15" y="15.5" width="6" height="5" rx="1"/>` +
    `<g data-role="sub"><path d="M12 8.5v3.5M5.5 15.5v-2h13v2"/></g>` +
    `<g data-role="guide"><path d="M10 5.5h4M5 18h2M17 18h2"/></g>`,

  // ───────── виды операций (ENTITY_KINDS) ─────────

  // прямой паз операции: плита с прямоугольным пазом (не путать со sketch-«slot»)
  opSlot:
    plate() +
    `<rect x="7" y="9" width="10" height="6" rx="0.5"/>` +
    `<g data-role="guide"><path d="M4.5 12h1.5M18 12h1.5"/></g>`,

  // угловой паз: плита с пазом в углу
  corner:
    plate() +
    `<path d="M7 7h5v5H7Z"/>` +
    `<g data-role="sub"><path d="M7 7 5 5M12 12l2 2"/></g>`,

  // паз с профилем: плита с Т-образным пазом и сечением профиля
  profileGroove:
    plate() +
    `<path d="M6 9h12v2.5h-3v3h-6v-3H6Z"/>` +
    `<g data-role="sub"><path d="M9 12.5h6"/></g>`,

  // скос операции: плита со скошенным углом
  opChamfer:
    `<path d="M3 5h14l4 4v10H3Z"/>` +
    `<g data-role="sub"><path d="M17 5 21 9"/></g>` +
    `<g data-role="guide"><path d="M17 5v4h4"/></g>`,

  // скругление операции: плита со скруглённым углом
  opFillet:
    `<path d="M3 5h12a6 6 0 0 1 6 6v8H3Z"/>` +
    `<g data-role="guide"><path d="M15 5a6 6 0 0 1 6 6"/></g>`,

  // выборка: плита с фрезерованным карманом (тон региона + контур углубления)
  pocket:
    plate() +
    region('M7.5 8h9v8h-9Z') +
    `<rect x="7.5" y="8" width="9" height="8" rx="0.5"/>`,

  // фрезеровка: фреза (круг с зубьями)
  mill:
    `<circle cx="12" cy="12" r="6"/>` +
    `<g data-role="sub"><path d="M12 6v2M12 16v2M6 12h2M16 12h2M8 8l1.5 1.5M16 16l-1.5-1.5M16 8l-1.5 1.5M8 16l1.5-1.5"/></g>` +
    `<circle cx="12" cy="12" r="1.5" data-role="solid"/>`,

  // ───────── виды сверления (DRILL_TYPES) ─────────

  // сквозное: круг со стрелками насквозь
  drillThrough:
    `<circle cx="12" cy="12" r="5"/>` +
    `<g data-role="move"><path d="M12 2v4M12 18v4"/></g>` +
    `<path d="M9.5 4 12 2l2.5 2M9.5 20 12 22l2.5-2Z" data-role="solid"/>`,

  // лицевое: круг на передней грани
  drillFront:
    `<circle cx="12" cy="12" r="5"/>` +
    `<g data-role="sub"><path d="M4 4h16v16H4Z"/></g>` +
    `<circle cx="12" cy="12" r="1.2" data-role="solid"/>`,

  // обратное: круг на задней грани (пунктир)
  drillBack:
    `<circle cx="12" cy="12" r="5" stroke-dasharray="2.5 1.5"/>` +
    `<g data-role="hidden"><rect x="4" y="4" width="16" height="16" rx="1"/></g>` +
    `<circle cx="12" cy="12" r="1.2" data-role="solid"/>`,

  // торцевое: круг на торце
  drillEnd:
    `<rect x="3" y="7" width="18" height="10" rx="1"/>` +
    `<circle cx="12" cy="12" r="3"/>` +
    `<g data-role="guide"><path d="M12 7v10"/></g>` +
    `<circle cx="12" cy="12" r="0.9" data-role="solid"/>`,
  edges:
    plate() +
    region('M3.5 4.5h17v3h-17Z') +
    `<path d="M3.5 7.5h17"/>` +
    `<g data-role="guide"><path d="M20.5 3.5v5"/></g>`,

  // пазы: плита с замкнутым пазом и осью траектории
  grooves:
    plate() +
    `<path d="M7.5 9.5h9a2 2 0 0 1 0 4h-9a2 2 0 0 1 0-4Z"/>` +
    `<g data-role="guide"><path d="M4.5 11.5h1.6M19 11.5h1.4"/></g>`,

  // операции: плита с отверстиями и осями
  drilling:
    plate() +
    `<circle cx="9" cy="9.5" r="1.9"/><circle cx="15" cy="14.5" r="1.9"/>` +
    `<g data-role="sub"><path d="M6 9.5h7M9 6.5v7M12 14.5h7M15 11.5v7"/></g>`,

  // контур и вырезы: внешний контур и окно внутри
  contour:
    plate() +
    `<path d="M9 9.5h6v5H9Z"/>` +
    `<g data-role="sub"><path d="M9 9.5 7.5 8M15 14.5l1.5 1.5"/></g>`,

  // позиции: плита со списком номеров
  positions:
    plate() +
    `<circle cx="7" cy="8" r="1.1"/><path d="M10 8h7M7 12h1.1M10 12h7M7 16h1.1M10 16h5"/>`,

  // выделение: пунктирная рамка с курсором
  selection:
    `<rect x="3" y="3" width="14" height="14" rx="1" stroke-dasharray="3.5 2.5"/>` +
    `<path d="M12 12 20 15.5 16.8 17.3 18.5 20.5 16 21.5 14.2 18.3 11.5 20Z"/>`,

  // размеры: два свидетеля, размерная линия и засечки
  dimension:
    `<g data-role="sub"><path d="M4 5v14M20 5v14M4 12h16"/></g>` +
    `<path d="M2.9 13.1 5.1 10.9M18.9 13.1 21.1 10.9"/>`,

  // выражения: имя = значение, обе части в рамках
  expressions:
    `<rect x="2.5" y="8" width="6" height="8" rx="1"/><rect x="15.5" y="8" width="6" height="8" rx="1"/>` +
    `<path d="M10.5 10.5h3M10.5 13.5h3"/>` +
    `<g data-role="sub"><path d="M4.5 19h15"/></g>`,

  // скетч: профиль на плите, концы закреплены
  sketch:
    plate() +
    `<path d="M6.5 15.5c2.5-6 5.5-7 8.5-4s2.5 4 2.5 4"/>` +
    `<circle cx="6.5" cy="15.5" r="1.1" data-role="solid"/><circle cx="17.5" cy="15.5" r="1.1" data-role="solid"/>`,

  // ограничения: две линии, совпадающая точка и знаки направления
  constraints:
    `<path d="M4 18.5h9.5M13.5 18.5V6"/>` +
    `<circle cx="13.5" cy="18.5" r="1.8"/>` +
    `<g data-role="sub"><path d="M6 16.5v4M16 6H9.5"/></g>`,

  // сущности: независимые примитивы на общей базе
  entities:
    `<path d="M3.5 16.5 8.5 12"/><circle cx="16" cy="8.5" r="3.4"/><path d="M3.5 7.5a5 5 0 0 1 5 5"/>` +
    `<g data-role="sub"><path d="M3 20.5h18"/></g>`,

  // сечение: секущая плоскость и тон среза (штриховка не вводится — 16 px)
  section:
    plate() +
    region('M12 4.5h8.5v15H12Z') +
    `<g data-role="guide"><path d="M12 2.5v19"/></g>` +
    `<g data-role="sub"><path d="M13.5 17.5 17.5 11M16.5 17.5 19 13"/></g>`,

  /* ───────── виды: плоские проекции плиты ───────── */

  // спереди — передняя грань с направлением взгляда
  front:
    plate(6, 6, 12, 12) +
    region('M6 6h12v12H6Z') +
    `<circle cx="12" cy="12" r="1.4" data-role="solid"/>`,

  // сзади — дальняя плита за передней (скрытый контур штрихом)
  viewBack:
    `<g data-role="hidden"><rect x="7.5" y="3.5" width="12" height="12" rx="1"/></g>` +
    `<rect x="4.5" y="8.5" width="12" height="12" rx="1"/>`,

  // слева/справа/сверху/снизу — направление взгляда: перенос + сплошной наконечник
  left:
    plate(8, 6, 12, 12) +
    `<g data-role="move"><path d="M2 12h3"/></g><path d="M5 9 8 12 5 15Z" data-role="solid"/>`,
  right:
    plate(4, 6, 12, 12) +
    `<g data-role="move"><path d="M22 12h-3"/></g><path d="M19 9 16 12 19 15Z" data-role="solid"/>`,
  top:
    plate(6, 8, 12, 12) +
    `<g data-role="move"><path d="M12 2v3"/></g><path d="M9 5 12 8 15 5Z" data-role="solid"/>`,
  bottom:
    plate(6, 4, 12, 12) +
    `<g data-role="move"><path d="M12 22v-3"/></g><path d="M9 19 12 16 15 19Z" data-role="solid"/>`,

  // изометрия — набор проекций (плоско, без аксонометрии)
  iso:
    `<rect x="2.5" y="4.5" width="11" height="9" rx="1"/>` +
    `<g data-role="sub"><rect x="15.5" y="4.5" width="6" height="6" rx="1"/><rect x="15.5" y="12.5" width="6" height="7" rx="1"/><path d="M13.5 9h2M13.5 16h2"/></g>`,

  // перспектива — центр проекции и лучи от контура (плоская схема)
  persp:
    plate(4.5, 6, 15, 12) +
    `<g data-role="guide"><path d="M4.5 6 12 12M19.5 6 12 12M4.5 18 12 12M19.5 18 12 12"/></g>` +
    `<circle cx="12" cy="12" r="0.9" data-role="solid"/>`,

  /* ───────── режимы отображения ───────── */

  shade: plate(4, 5.5, 16, 13) + region('M5 6.5h14v11H5Z'),
  // «С гранями»: плита с внутренней гранью и рёбрами к ней
  faces:
    plate(4, 5.5, 16, 13) +
    region('M6.5 8h11v8h-11Z') +
    `<g data-role="sub"><path d="M4 5.5 6.5 8M20 5.5 17.5 8M4 18.5 6.5 16M20 18.5 17.5 16"/></g>` +
    `<rect x="6.5" y="8" width="11" height="8" rx="0.5"/>`,
  wire: plate(4, 5.5, 16, 13) + `<g data-role="sub"><path d="M4 5.5 20 18.5M20 5.5 4 18.5"/></g>`,
  xray:
    plate(3.5, 7.5, 13, 11) +
    `<g data-role="hidden"><rect x="7.5" y="3.5" width="13" height="11" rx="1"/></g>`,
  // Ч/Б (технический): плита со штриховкой — чертёжная подача
  tech:
    plate(4, 5.5, 16, 13) +
    `<g data-role="sub"><path d="M6.5 16.5 16 7M9.5 17 17 9.5"/></g>`,
  // быстрый рендер: молния; включённый — тон-подложка (data-fill)
  fast:
    `<path d="M13.5 3 6 13.5h4.5L10.5 21 18 10.5h-4.5L13.5 3Z" data-role="solid"/>`,
  fastOn:
    `<path d="M13.5 3 6 13.5h4.5L10.5 21 18 10.5h-4.5L13.5 3Z" data-fill/>` +
    `<path d="M13.5 3 6 13.5h4.5L10.5 21 18 10.5h-4.5L13.5 3Z"/>`,
  // реалистичный свет: солнце; включённый — диск сплошной
  lightOn:
    `<circle cx="12" cy="12" r="4" data-role="solid"/>` +
    `<g data-role="sub"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/></g>`,

  // чертёжные элементы: плита с размером; включённые — засечки сплошные
  draft:
    plate(3.5, 5.5, 17, 10) +
    `<g data-role="sub"><path d="M6 18v2M18 18v2M6 19h12"/></g>` +
    `<path d="M5 9h14M5 6.5v5M19 6.5v5"/>`,
  draftOn:
    plate(3.5, 5.5, 17, 10) +
    `<path d="M6 18v2M18 18v2M6 19h12M5 9h14M5 6.5v5M19 6.5v5"/>` +
    `<circle cx="12" cy="10.5" r="1.1" data-role="solid"/>`,

  /* ───────── файлы, запуск, состояние ───────── */

  folder:
    `<path d="M3 6.5h5.5l2 2.5H21V19H3Z"/>` +
    `<g data-role="sub"><path d="M3 9h18"/></g>`,
  file:
    `<path d="M5 2.5h8.5L18.5 7.5v14H5Z"/><path d="M13.5 2.5v5h5"/>`,
  // скрипт: лист с исполняемыми строками
  scriptFile:
    `<path d="M4.5 2.5h9L18.5 7.5v14h-14Z"/><path d="M13.5 2.5v5h5"/>` +
    `<g data-role="sub"><path d="M7.5 11.5h4M7.5 14.5h5.5M7.5 17.5h3"/></g>`,
  // закладка: «закрепить в быстром запуске»
  bookmark: `<path d="M6.5 3.5h11v17l-5.5-3.8L6.5 20.5Z"/>`,
  bookmarkOn: `<path d="M6.5 3.5h11v17l-5.5-3.8L6.5 20.5Z" data-fill/><path d="M6.5 3.5h11v17l-5.5-3.8L6.5 20.5Z"/>`,
  // параметры доступа: две направляющие и ползунки
  sliders:
    `<g data-role="sub"><path d="M3 7.5h18M3 16.5h18"/></g>` +
    `<circle cx="9" cy="7.5" r="2.1"/><circle cx="16" cy="16.5" r="2.1"/>`,
  // параметры (настройки): шестерня — кольцо, зубцы по кругу, ступица
  settings:
    `<circle cx="12" cy="12" r="2.6"/>` +
    `<circle cx="12" cy="12" r="6"/>` +
    `<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>`,
  // перечитать / обновить: круговое движение с наконечником
  refresh:
    `<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/>` +
    `<path d="M20.5 3.5v5h-5"/>`,
  // выполнить: сплошной знак «пуск» в рамке шага
  run: `<path d="M8 5.5 19 12 8 18.5Z" data-role="solid"/>`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="1" data-role="solid"/>`,
  check: `<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>`,
  checkbox: `<rect x="4" y="4" width="16" height="16" rx="2"/>`,
  checkboxOn:
    `<rect x="4" y="4" width="16" height="16" rx="2" data-fill/>` +
    `<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12.2 11 15.2 16.5 9"/>`,
  checkboxPartial:
    `<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12h8"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  minus: `<path d="M5 12h14"/>`,
  arrowUp: `<path d="M12 20V5M6.5 10.5 12 5l5.5 5.5"/>`,
  arrowDown: `<path d="M12 4v15M6.5 13.5 12 19l5.5-5.5"/>`,
  trash:
    `<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 14h9l1-14"/>` +
    `<g data-role="sub"><path d="M10.5 11v6M13.5 11v6"/></g>`,
  eye:
    `<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/>` +
    `<circle cx="12" cy="12" r="2.6"/>`,
  eyeOff:
    `<path d="M3.5 7.5C5.8 10.5 8.6 12 12 12s6.2-1.5 8.5-4.5"/>` +
    `<path d="M4 4l16 16"/>` +
    `<g data-role="sub"><path d="M6.5 14.5 4.5 17M17.5 14.5l2 2.5M12 15.5V19"/></g>`,
  eyePartial:
    `<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/>` +
    `<path d="M12 6.5a5.5 5.5 0 0 1 0 11Z" data-fill/>` +
    `<circle cx="12" cy="12" r="2.6"/>`,
  // терминал: приглашение к выполнению
  terminal:
    `<rect x="3" y="4.5" width="18" height="15" rx="1.5"/>` +
    `<path d="M7 9.5 10.5 12 7 14.5"/><g data-role="sub"><path d="M12.5 15h4.5"/></g>`,
  sun:
    `<circle cx="12" cy="12" r="4"/>` +
    `<g data-role="sub"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/></g>`,
  moon:
    `<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>`,
  grid:
    `<rect x="3.5" y="3.5" width="17" height="17" rx="1"/>` +
    `<g data-role="sub"><path d="M9 3.5v17M15 3.5v17M3.5 9h17M3.5 15h17"/></g>`,
  snap:
    `<g data-role="sub"><path d="M4 4l16 16M20 4 4 20"/></g>` +
    `<circle cx="12" cy="12" r="2.4"/>` +
    `<circle cx="12" cy="12" r="0.9" data-role="solid"/>`,

  /* ───────── управление деревом ───────── */

  expandAll: `<path d="M7 4 12 9 17 4M7 11 12 16 17 11"/>`,
  collapseAll: `<path d="M7 9 12 4 17 9M7 16 12 11 17 16"/>`,
  // выделение блока целиком: тон на всю плиту
  selectBlock:
    `<rect x="3.5" y="4.5" width="17" height="15" rx="1"/>` +
    region('M5 6h14v12H5Z'),
  // выделение отдельных элементов: контур и точка выбора
  selectItem:
    `<rect x="3.5" y="4.5" width="17" height="15" rx="1"/>` +
    `<rect x="8" y="9" width="8" height="6" rx="0.5" data-role="sub"/>` +
    `<circle cx="12" cy="12" r="1.1" data-role="solid"/>`,
  columns:
    `<rect x="3.5" y="4.5" width="17" height="15" rx="1"/>` +
    `<g data-role="sub"><path d="M9 4.5v15M15 4.5v15"/></g>`,
  rows:
    `<rect x="3.5" y="4.5" width="17" height="15" rx="1"/>` +
    `<g data-role="sub"><path d="M3.5 9.5h17M3.5 15h17"/></g>`,
  blockNew:
    `<g data-role="sub"><path d="M12 8.5v3.5M5.5 15.5v-2h13v2"/></g>` +
    `<rect x="8.5" y="3.5" width="7" height="5" rx="1"/>` +
    `<rect x="3" y="15.5" width="6" height="5" rx="1"/>` +
    `<rect x="15" y="15.5" width="6" height="5" rx="1"/>` +
    `<path d="M18 5v5M15.5 7.5h5"/>`,
  blockExplode:
    `<rect x="3" y="8" width="11" height="11" rx="1"/>` +
    `<g data-role="move"><path d="M15 8h4.5v4.5"/></g>` +
    `<g data-role="sub"><path d="M13 13h5.5v6H13Z"/></g>`,
  grip:
    `<g data-role="solid"><circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17" r="1"/><circle cx="15" cy="17" r="1"/></g>`,
  sort:
    `<g data-role="sub"><path d="M4 9h11M4 13h8M4 17h5"/></g>` +
    `<path d="M18 4v16M15.5 7.5 18 5l2.5 2.5"/>`,
  nest:
    `<rect x="3" y="3.5" width="15" height="15" rx="1"/>` +
    `<g data-role="sub"><rect x="8" y="8.5" width="13" height="12" rx="1"/></g>` +
    `<g data-role="guide"><path d="M16.5 14.5h6v9"/></g>`,
  // выбор узла-приёмника: та же схема + точка выбора
  nestPick:
    `<rect x="3" y="3.5" width="15" height="15" rx="1"/>` +
    `<g data-role="sub"><rect x="8" y="8.5" width="13" height="12" rx="1"/></g>` +
    `<g data-role="guide"><path d="M16.5 14.5h6v9"/></g>` +
    `<circle cx="16" cy="16" r="2.4"/><circle cx="16" cy="16" r="1" data-role="solid"/>`,

  /* ───────── файл ───────── */

  new:
    `<path d="M5 2.5h8.5L18.5 7.5v14H5Z"/><path d="M13.5 2.5v5h5"/>` +
    `<path d="M9.5 14h4M11.5 12v4"/>`,
  open:
    `<path d="M3 6.5h6l2 2.5h10v10.5H3Z"/>` +
    `<g data-role="sub"><path d="M3 9h18"/></g>`,
  save:
    `<path d="M4.5 3.5h13L20.5 7.5v13h-16Z"/><path d="M7.5 3.5v6h8v-6M7.5 20.5v-7h9v7"/>`,
  // импорт: стрелка вниз в лоток
  imp:
    `<path d="M4 15.5v3.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3.5"/>` +
    `<path d="M12 3.5v10M8.5 10l3.5 3.5 3.5-3.5"/>` +
    `<path d="M13.8 12.1 12 15.3l-1.8-3.2Z" data-role="solid"/>`,
  // экспорт: стрелка вверх из лотка
  exp:
    `<path d="M4 15.5v3.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3.5"/>` +
    `<path d="M12 14V4M8.5 7.5 12 4l3.5 3.5"/>` +
    `<path d="M10.2 5.9 12 2.7l1.8 3.2Z" data-role="solid"/>`,
  recent:
    `<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  chevronDown: `<path d="M6 9.5 12 15.5 18 9.5"/>`,
  chevronLeft: `<path d="M14.5 5 8.5 12l6 7"/>`,
  chevronRight: `<path d="M9.5 5l6 7-6 7"/>`,
  panel:
    plate(3, 4.5, 18, 15) +
    region('M4 5.5h3.5v13H4Z') +
    `<path d="M7.5 4.5v15"/>` +
    `<g data-role="sub"><path d="M11 9h6.5M11 12h6.5M11 15h4"/></g>`,
  // рабочее пространство (пресет раскладки): окно 2×2 с активной ячейкой
  workspace:
    `<rect x="3" y="4.5" width="18" height="15" rx="1"/>` +
    region('M3.5 5h7v6.5h-7Z') +
    `<g data-role="sub"><path d="M10.5 4.5v15M3 11.5h18M14 11.5v8"/></g>`,
  help:
    `<circle cx="12" cy="12" r="8.5"/>` +
    `<path d="M9.4 9.2a2.7 2.7 0 0 1 5.4.3c0 1.9-2.7 2.1-2.7 4"/>` +
    `<circle cx="12" cy="17" r="0.9" data-role="solid"/>`,
  fit:
    `<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/>`,
  // повернуть: объект (квадрат) и дуга поворота вокруг центра
  rotate:
    `<rect x="8.5" y="8.5" width="7" height="7" rx="0.8" transform="rotate(-18 12 12)"/>` +
    `<g data-role="guide"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><circle cx="12" cy="12" r="1" data-role="solid"/></g>` +
    `<path d="M19.8 3.4v4.4h-4.4"/>`,
  assign:
    `<path d="M3.5 11.8V3.5h8.3l8.7 8.7-8.3 8.3-8.7-8.7Z"/>` +
    `<circle cx="8.2" cy="8.2" r="1.2" data-role="solid"/>`,
  zoomsel:
    `<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/>` +
    `<rect x="8" y="8" width="8" height="8" rx="1"/>` +
    `<circle cx="12" cy="12" r="1" data-role="solid"/>`,
  download:
    `<path d="M12 3.5v12M7.5 11 12 15.5 16.5 11"/>` +
    `<path d="M4 17.5v2a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5v-2"/>`,
  swap:
    `<path d="M3.5 8.5h16M16 5l3.5 3.5L16 12"/>` +
    `<path d="M20.5 15.5h-16M8 12l-3.5 3.5L8 19"/>`,
  zoomIn:
    `<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M10.5 7.8v5.4M7.8 10.5h5.4"/>`,
  zoomOut:
    `<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M7.8 10.5h5.4"/>`,
  fwd: `<path d="M4 12h16M13 5l7 7-7 7"/>`,
  arrowBack: `<path d="M20 12H4M11 5l-7 7 7 7"/>`,
  undo: `<path d="M4 10h10a5 5 0 0 1 0 10H9"/><path d="M8 5 3 10l5 5"/>`,
  redo: `<path d="M20 10H10a5 5 0 0 0 0 10h5"/><path d="M16 5l5 5-5 5"/>`,

  /* ───────── редактирование модели ───────── */

  pencil:
    `<path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 3L8 18.5 4 20Z"/>` +
    `<g data-role="sub"><path d="M14.5 6 18 9.5"/></g>`,
  // редактирование: плита с секциями и карандаш поверх
  edit:
    `<rect x="3" y="5" width="14" height="13" rx="1"/>` +
    `<g data-role="sub"><path d="M3 9h14M7 5v13"/></g>` +
    `<path d="M12.8 18.2l.8-2.9 5.2-5.2a1.7 1.7 0 0 1 2.4 2.4l-5.2 5.2-3.2.5Z"/>` +
    `<g data-role="sub"><path d="M17.8 9.8 20 12"/></g>`,
  // «пазы и отверстия»: паз и отверстие вместе
  cut:
    plate() +
    `<path d="M6.5 8.5h5a1.5 1.5 0 0 1 0 3h-5a1.5 1.5 0 0 1 0-3Z"/>` +
    `<circle cx="16" cy="14.5" r="1.7"/>` +
    `<g data-role="sub"><path d="M13 14.5h5M16 11.5v6"/></g>`,

  /* ───────── построение 3D ───────── */

  dim3d:
    `<g data-role="sub"><path d="M4 6v12M20 6v12"/></g>` +
    `<path d="M4 12h16"/><path d="M2.9 13.1 5.1 10.9M18.9 13.1 21.1 10.9"/>`,
  dim3dOn:
    `<g data-role="sub"><path d="M4 6v12M20 6v12"/></g>` +
    `<path d="M4 12h16"/><path d="M2.9 13.1 5.1 10.9M18.9 13.1 21.1 10.9"/>` +
    `<circle cx="4" cy="12" r="1" data-role="solid"/><circle cx="20" cy="12" r="1" data-role="solid"/>`,
  parallel:
    `<path d="M4 19 12 5M12 19 20 5"/>` +
    `<g data-role="guide"><path d="M8 12h4M11 8h4"/></g>`,
  perp:
    `<path d="M4 19h16M12 19V5"/>` +
    `<path d="M12 15.5h3.5V19"/>`,
  angle:
    `<path d="M4 19h16M4 19 17 6"/>` +
    `<g data-role="sub"><path d="M10.6 19a6 6 0 0 0 2.1-4.3"/></g>`,
  bisect:
    `<path d="M4 19h16M4 19 19 5"/>` +
    `<g data-role="guide"><path d="M4 19 12.2 11.9"/></g>`,
  move:
    `<circle cx="12" cy="12" r="1.8"/>` +
    `<path d="M12 10.2V4M12 13.8V20M10.2 12H4M13.8 12H20"/>` +
    `<path d="M9.5 6.5 12 4l2.5 2.5M9.5 17.5 12 20l2.5-2.5M6.5 9.5 4 12l2.5 2.5M17.5 9.5 20 12l-2.5 2.5"/>`,
  moveOn:
    `<circle cx="12" cy="12" r="2.4" data-role="solid"/>` +
    `<path d="M12 9.6V4M12 14.4V20M9.6 12H4M14.4 12H20"/>` +
    `<path d="M9.5 6.5 12 4l2.5 2.5M9.5 17.5 12 20l2.5-2.5M6.5 9.5 4 12l2.5 2.5M17.5 9.5 20 12l-2.5 2.5"/>`,
  // манипулятор (gumball): три оси из центра и дуга поворота
  gumball:
    `<circle cx="11" cy="13" r="1.7"/>` +
    `<path d="M11 11.3V4M12.7 13H20M9.7 14.3 4.6 19.4"/>` +
    `<path d="M8.8 6.2 11 4l2.2 2.2M17.8 10.8 20 13l-2.2 2.2M6.4 17.6 4.4 19.6l2.8.2"/>` +
    `<g data-role="sub"><path d="M12.5 4.2A9 9 0 0 1 20 11.6"/></g>` +
    `<path d="M18.4 9.6 20 11.6l-2.3.9"/>`,
  gumballOn:
    `<circle cx="11" cy="13" r="2.5" data-role="solid"/>` +
    `<path d="M11 10.5V4M13.5 13H20M9.1 14.9 4.6 19.4"/>` +
    `<path d="M8.8 6.2 11 4l2.2 2.2M17.8 10.8 20 13l-2.2 2.2M6.4 17.6 4.4 19.6l2.8.2"/>` +
    `<g data-role="sub"><path d="M12.5 4.2A9 9 0 0 1 20 11.6"/></g>` +
    `<path d="M18.4 9.6 20 11.6l-2.3.9"/>`,
  // старый ключ `back` (стрелка «назад») — оставлен для совместимости
  back: `<path d="M20 12H4M11 5l-7 7 7 7"/>`,
  // короткие имена кнопок панели «Редактирование»
  mat: `<g data-role="sub"><path d="M3.5 16.5 12 7M8 16.5 16.5 7M12.5 16.5 20.5 8M17 16.5 20.5 12.6M3.5 11.5 8 7M19.5 16.5 20.5 15.4"/></g><rect x="2.5" y="6.5" width="19" height="11" rx="1"/>`,
  // кромка: полоса облицовки на верхнем торце
  edge: `<path data-fill d="M3.5 4.5h17v3h-17Z"/><path d="M3.5 7.5h17"/><g data-role="guide"><path d="M20.5 3.5v5"/></g><rect x="3.5" y="4.5" width="17" height="15" rx="1"/>`,
  // кисть кромки активна: та же полоса + маркер-точка на торце
  edgeOn: `<path data-fill d="M3.5 4.5h17v3h-17Z"/><path d="M3.5 7.5h17"/><rect x="3.5" y="4.5" width="17" height="15" rx="1"/><circle cx="12" cy="6" r="1.3" data-role="solid"/>`,
  // торцы без кромки: выкл — пустая пунктирная полоса торца
  edgeOff: `<path d="M3.5 4.5h17M3.5 7.5h17" data-role="sub"/><rect x="3.5" y="4.5" width="17" height="3" data-role="sub" stroke-dasharray="2.5 2"/><rect x="3.5" y="4.5" width="17" height="15" rx="1"/>`,
  // индикация необлицованных торцов: полоса + знак предупреждения
  edgeMissingOn: `<path data-fill d="M3.5 4.5h17v3h-17Z"/><path d="M3.5 7.5h17"/><rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M12 9.6 15.4 15.8H8.6Z"/><circle cx="12" cy="14" r="0.85" data-role="solid"/>`,
  furn: `<circle cx="16.5" cy="12" r="3.6"/><g data-role="guide"><path d="M12.5 12h.4M20.6 12h-.5M16.5 5v2.4M16.5 19v-2.4"/></g><circle cx="16.5" cy="12" r="1" data-role="solid"/><g data-role="sub"><path d="M6.5 4.5v15M2.5 10h8"/></g><rect x="2.5" y="4.5" width="8" height="15" rx="1"/>`,
  bisector: `<path d="M4 19h16M4 19 19 5"/><g data-role="guide"><path d="M4 19 12.2 11.9"/></g>`,
  missing: `<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M8 8l8 8M16 8l-8 8" data-role="sub"/>`
};

/** Панель (id панели) → знак. Для панелей 2D-редактора id идёт с префиксом `sk-`. */
export const PANEL_ICONS = {
  tree: 'structure',
  info: 'properties',
  hist: 'history',
  agent: 'agent',
  scripts: 'scripts',
  'scripts-fav': 'bookmark',
  diag: 'check',
  selpanel: 'selection',
  'sk-mat': 'material',
  'sk-furn': 'furniture',
  'sk-edges': 'edges',
  'sk-gaps': 'grooves',
  'sk-ops': 'drilling',
  'sk-contour': 'contour',
  'sk-dims': 'dimension',
  'sk-expressions': 'expressions',
  'sk-details': 'sketch',
  'sk-cons': 'constraints',
  'sk-entities': 'entities',
  'sk-section': 'section',
  'sk-options': 'sliders',
  'sk-edit': 'edit',
  'sk-nesting': 'nest',
  'sk-cam': 'cam',
  production: 'production'
};

export function panelIconName(id) {
  return PANEL_ICONS[id] || PANEL_ICONS[String(id).replace(/^sk-/, '')] || 'panel';
}

/** Разметка иконки для innerHTML. */
export function icon(name, { size = 0, className = '' } = {}) {
  const body = ICON_DRAWINGS[name] || ICON_DRAWINGS.missing;
  let out = svg(body);
  if (className) out = out.replace('class="bv-icon"', `class="bv-icon ${className}"`);
  if (size) out = out.replace('class="bv-icon', `style="width:${size}px;height:${size}px" class="bv-icon`);
  return out;
}

/** Иконка как DOM-узел (для шапок панелей и кнопок). */
export function iconEl(name, opts = {}) {
  const host = document.createElement('span');
  host.className = 'bv-icon-host';
  host.innerHTML = icon(name, opts);
  return host.firstElementChild;
}
