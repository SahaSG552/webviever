/**
 * Иконки инструментов 2D-редактора — та же грамматика, что у хрома
 * (см. icons.js): сетка 24 × 24, один вес линии, вторичные построения —
 * прозрачностью, штрих со смыслом.
 *
 * Каждый знак показывает, что инструмент делает с геометрией:
 *  · базовая форма — что выбрано/построено (сплошная линия);
 *  · построение, ось, выноска — тише (data-role="sub"/"guide");
 *  · удаляемое/предлагаемое — штрихом (hidden/move);
 *  · результат (пересечение, заливка) — тоном (data-fill).
 *
 * Рисунки переиспользуют имена из основного набора, если смысл совпадает
 * (move, rotate, contour, edges, drilling…), и добавляют инструментальные.
 */

export const SKETCH_ICON_DRAWINGS = {
  /* ───────── выбор и геометрия ───────── */

  select: `<path d="M6 4.5 18.5 12.8l-5.2 1.1-2.5 5.1Z"/>` +
    `<circle cx="6" cy="4.5" r="1.1" data-role="solid"/>`,

  line:
    `<path d="M4.5 19.5 19.5 4.5"/>` +
    `<circle cx="4.5" cy="19.5" r="1.2" data-role="solid"/>` +
    `<circle cx="19.5" cy="4.5" r="1.2" data-role="solid"/>`,

  polyline:
    `<path d="M3.5 17.5 8.5 8.5 14 14 20.5 5.5"/>` +
    `<g data-role="solid"><circle cx="8.5" cy="8.5" r="0.9"/><circle cx="14" cy="14" r="0.9"/></g>`,

  rect:
    `<rect x="3.5" y="6" width="17" height="12"/>` +
    `<circle cx="3.5" cy="6" r="1.1" data-role="solid"/>`,

  rectCenter:
    `<rect x="4" y="6.5" width="16" height="11"/>` +
    `<g data-role="guide"><path d="M12 4v16M4 12h16"/></g>` +
    `<circle cx="12" cy="12" r="0.9" data-role="solid"/>`,

  circle:
    `<circle cx="12" cy="12" r="7.5"/>` +
    `<g data-role="guide"><path d="M12 3v18M3 12h18"/></g>`,

  ellipse:
    `<ellipse cx="12" cy="12" rx="8.5" ry="5.5"/>` +
    `<g data-role="guide"><path d="M12 5.5v13M3.5 12h17"/></g>`,

  arc:
    `<path d="M4 18A8 8 0 0 1 20 18"/>` +
    `<g data-role="sub"><path d="M12 18 20 18"/></g>` +
    `<circle cx="12" cy="18" r="1.1" data-role="solid"/>`,

  spline:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<g data-role="sub"><path d="M3.5 18.5h17"/></g>` +
    `<circle cx="3.5" cy="16.5" r="1" data-role="solid"/>` +
    `<circle cx="20.5" cy="12.5" r="1" data-role="solid"/>`,

  slot:
    `<path d="M7 8h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8Z"/>` +
    `<g data-role="guide"><path d="M5 12h1.5M17.5 12H19"/></g>`,

  polygon:
    `<path d="M12 3.5l7.2 5.3-2.7 9.2H7.5L4.8 8.8Z"/>` +
    `<circle cx="12" cy="3.5" r="1.1" data-role="solid"/>`,

  /* ───────── правка ───────── */

  fillet:
    `<path d="M4 20v-8a8 8 0 0 1 8-8h8"/>` +
    `<g data-role="sub"><path d="M4 9h4M9 4v4"/></g>`,
  chamfer:
    `<path d="M4 20v-8L12 4h8"/>` +
    `<g data-role="hidden"><path d="M4 12h8V4"/></g>`,
  trim:
    `<g data-role="hidden"><path d="M9 12h12.5"/></g>` +
    `<path d="M2.5 12H9"/>` +
    `<g data-role="sub"><path d="M9 3.5v17"/></g>` +
    `<path d="M7.2 10.2 10.8 13.8M10.8 10.2 7.2 13.8"/>`,
  extend:
    `<path d="M2.5 12H9.5"/>` +
    `<g data-role="move"><path d="M9.5 12h8"/></g>` +
    `<path d="M15 9.5 18.5 12 15 14.5" data-role="solid"/>` +
    `<g data-role="sub"><path d="M20 4v16"/></g>`,
  split:
    `<path d="M2.5 12h7.5M14 12h7.5"/>` +
    `<g data-role="sub"><path d="M12 5v14"/></g>` +
    `<circle cx="10.5" cy="12" r="1" data-role="solid"/>` +
    `<circle cx="13.5" cy="12" r="1" data-role="solid"/>`,
  offset:
    `<path d="M2.5 18 10 6l11.5 12"/>` +
    `<g data-role="sub"><path d="M6 20.5 11.5 11 20 20.5"/></g>` +
    `<g data-role="guide"><path d="M8.5 13.5 12 17.5"/></g>`,
  join:
    `<path d="M3.5 19.5 12 5l8.5 14.5Z"/>` +
    `<g data-role="sub"><path d="M3.5 19.5h17"/></g>` +
    `<g data-role="solid"><circle cx="3.5" cy="19.5" r="0.9"/><circle cx="12" cy="5" r="0.9"/><circle cx="20.5" cy="19.5" r="0.9"/></g>`,
  explode:
    `<path d="M2.5 20 6.5 15M10.5 10.5l2-2.6M16.5 4.5 20.5 2"/>` +
    `<g data-role="sub"><path d="M8 21h14M1.5 6l4-1"/></g>` +
    `<g data-role="move"><path d="M7.5 18.5 10 16M14.5 8 17 5.5"/></g>`,
  convert:
    `<path d="M2.5 17.5C5 10 8.5 9.5 10.5 14.5"/>` +
    `<g data-role="sub"><path d="M13.5 19.5h7.5"/><path d="M14 13.5a3.5 3.5 0 0 1 7 0"/></g>` +
    `<g data-role="move"><path d="M12 5h5M14.5 3l2.5 2-2.5 2"/></g>`,

  union:
    `<path d="M3 7h11v3.5h7V18H10v-3H3Z"/>` +
    `<g data-role="sub"><path d="M14 10V7M10 18v-7"/></g>`,
  subtract:
    `<rect x="3" y="7" width="11" height="11"/>` +
    `<g data-role="hidden"><rect x="10" y="10" width="11" height="11"/></g>` +
    `<path d="M16.5 5.5h5M19 3v5"/>`,
  intersect:
    `<g data-role="sub"><path d="M3 7h11v11H3Z"/><path d="M10 10h11v11H10Z"/></g>` +
    `<path data-fill d="M10 10h4v8h-4Z"/><path d="M10 10h4v8h-4Z"/>`,

  cutout:
    `<rect x="3" y="4.5" width="18" height="15"/>` +
    `<path d="M8 9h8v6H8Z"/>` +
    `<g data-role="sub"><path d="M8.5 14.5 15.5 9.5M11 15l5-5"/></g>`,

  /* ───────── построения ───────── */

  xline:
    `<path d="M2.5 12h19"/>` +
    `<g data-role="guide"><path d="M12 9.5v5"/></g>` +
    `<circle cx="12" cy="12" r="1" data-role="solid"/>`,

  parallelLine:
    `<path d="M3.5 19.5 15 4.5M7.5 19.5 19 4.5"/>` +
    `<g data-role="sub"><path d="M5.5 13h4M9.5 13h4"/></g>`,

  normalLine:
    `<path d="M2.5 18 21.5 6"/>` +
    `<path d="M9.5 13.4 14.6 20.6"/>` +
    `<path d="M10.6 15.3h3v-3"/>` +
    `<circle cx="12" cy="16.8" r="1" data-role="solid"/>`,

  rubber:
    `<path d="M7 3v10"/>` +
    `<g data-role="hidden"><path d="M7 15v6"/></g>` +
    `<g data-role="move"><path d="M7 13h8"/></g>` +
    `<path d="M12.5 10.5 15 13l-2.5 2.5Z" data-role="solid"/>` +
    `<path d="M16 8v10"/>`,

  mirror:
    `<path d="M3 18.5 9.5 6v12.5Z"/>` +
    `<g data-role="guide"><path d="M12 3v18"/></g>` +
    `<g data-role="sub"><path d="M21 18.5 14.5 6v12.5Z"/></g>`,

  copy:
    `<g data-role="sub"><rect x="3.5" y="7.5" width="11.5" height="11.5"/></g>` +
    `<path data-fill d="M9 4.5h11.5V16H9Z"/>` +
    `<rect x="9" y="4.5" width="11.5" height="11.5"/>` +
    `<g data-role="move"><path d="M6 13.5 9 10.5"/></g>`,

  scale:
    `<rect x="3.5" y="13" width="7" height="7"/>` +
    `<g data-role="sub"><rect x="3.5" y="3.5" width="17" height="17"/></g>` +
    `<g data-role="move"><path d="M10.5 13 17.5 6"/></g>` +
    `<path d="M14.5 5.5h4v4" data-role="solid"/><path d="M14.5 5.5h4v4"/>`,

  pattern:
    `<g data-role="sub"><rect x="3" y="3.5" width="4.5" height="4.5"/><rect x="9.75" y="3.5" width="4.5" height="4.5"/><rect x="16.5" y="3.5" width="4.5" height="4.5"/>
    <rect x="3" y="9.75" width="4.5" height="4.5"/><rect x="16.5" y="9.75" width="4.5" height="4.5"/>
    <rect x="3" y="16" width="4.5" height="4.5"/><rect x="9.75" y="16" width="4.5" height="4.5"/><rect x="16.5" y="16" width="4.5" height="4.5"/></g>` +
    `<rect x="9.75" y="9.75" width="4.5" height="4.5"/>`,

  /* выравнивание/распределение/координата (Rhino Align/Distribute/SetPt) */
  align:
    `<g data-role="sub"><rect x="8" y="4" width="12" height="5.5"/><rect x="12" y="14.5" width="8" height="5.5"/></g>` +
    `<path d="M4.5 3.5v17" data-role="solid"/><path d="M4.5 3.5v17"/>` +
    `<path d="M8 6.75h-3.5M12 17.25H4.5"/>`,

  distribute:
    `<g data-role="sub"><rect x="3.5" y="9" width="4" height="6"/><rect x="16.5" y="9" width="4" height="6"/></g>` +
    `<rect x="10" y="9" width="4" height="6" data-role="solid"/><rect x="10" y="9" width="4" height="6"/>` +
    `<path d="M7.5 12h2.5M14 12h2.5" data-role="solid"/><path d="M7.5 12h2.5M14 12h2.5"/>`,

  setpt:
    `<g data-role="sub"><rect x="6" y="5" width="12" height="14"/></g>` +
    `<path d="M3.5 12h17" data-role="solid"/><path d="M3.5 12h17"/>` +
    `<path d="M6 9.5v5M18 9.5v5"/>`,

  /* ───────── ограничения ───────── */

  coincident:
    `<path d="M3 18.5h9M12 18.5V6"/>` +
    `<circle cx="12" cy="18.5" r="1.8"/>` +
    `<circle cx="12" cy="18.5" r="0.7" data-role="solid"/>`,
  unconstrain:
    `<path d="M3 18.5h6"/><g data-role="hidden"><path d="M9 18.5h9M12 18.5V6"/></g>` +
    `<circle cx="12" cy="18.5" r="1.8"/>` +
    `<path d="M17 5.5 21 9.5M21 5.5 17 9.5"/>`,
  horizontal:
    `<path d="M3 12h18"/>` +
    `<g data-role="sub"><path d="M3 9v6M21 9v6"/></g>`,
  vertical:
    `<path d="M12 3v18"/>` +
    `<g data-role="sub"><path d="M9 3h6M9 21h6"/></g>`,
  parallel:
    `<path d="M4 19 12 5M12 19 20 5"/>` +
    `<g data-role="sub"><path d="M7 8.5h3M13 8.5h3"/></g>`,
  perpendicular:
    `<path d="M4 19h16M12 19V5"/>` +
    `<path d="M12 15.5h3.5V19"/>`,
  tangent:
    `<circle cx="12" cy="13" r="6"/>` +
    `<path d="M3 6.5h18"/>` +
    `<g data-role="guide"><path d="M12 6.5v6.5"/></g>` +
    `<circle cx="12" cy="6.5" r="1" data-role="solid"/>`,
  equal:
    `<path d="M3 9.5h7M14 9.5h7M3 15h7M14 15h7"/>` +
    `<g data-role="sub"><path d="M12 7v4M12 14v4"/></g>`,
  equalRadius:
    `<circle cx="7.5" cy="12" r="4.5"/><circle cx="18" cy="12" r="4.5"/>` +
    `<g data-role="sub"><path d="M7.5 12h4.5M18 12h-4.5"/></g>`,
  fixPoint:
    `<g data-role="guide"><path d="M12 3v18M3 12h18"/></g>` +
    `<path d="M9.5 9.5h5v5h-5Z" data-role="solid"/>` +
    `<g data-role="sub"><path d="M9.5 5.5v2M14.5 16.5v2M5.5 9.5h2M16.5 14.5h2"/></g>`,

  /* ───────── размеры ───────── */

  dim:
    `<g data-role="sub"><path d="M4 5v14M20 5v14M4 12h16"/></g>` +
    `<path d="M2.9 13.1 5.1 10.9M18.9 13.1 21.1 10.9"/>`,
  dimHorizontal:
    `<g data-role="sub"><path d="M4 7v10M20 7v10M4 12h16"/></g>` +
    `<path d="M2.9 13.1 5.1 10.9M18.9 13.1 21.1 10.9"/>`,
  dimOrdinate:
    `<g data-role="sub"><path d="M4 3v18M4 12h16"/></g>` +
    `<path d="M2.9 13.1 5.1 10.9"/>` +
    `<circle cx="20" cy="12" r="1.5" data-role="solid"/>`,
  leader:
    `<path d="M4 20 12 12l8-8"/>` +
    `<circle cx="4" cy="20" r="1.5" data-role="solid"/>` +
    `<path d="M14 4h6v6" data-role="sub"/>`,

  /* ───────── анализ ───────── */

  distance:
    `<path d="M4 12h16"/>` +
    `<g data-role="sub"><path d="M4 9v6M20 9v6"/></g>` +
    `<circle cx="4" cy="12" r="1.5" data-role="solid"/>` +
    `<circle cx="20" cy="12" r="1.5" data-role="solid"/>`,

  area:
    `<path d="M4 4h16v16H4Z" data-fill/>` +
    `<path d="M4 4h16v16H4Z"/>` +
    `<path d="M8 8h8v8H8Z" data-role="sub"/>`,

  length:
    `<path d="M4 18 20 6"/>` +
    `<g data-role="sub"><path d="M4 20h16"/></g>` +
    `<circle cx="4" cy="18" r="1.2" data-role="solid"/>` +
    `<circle cx="20" cy="6" r="1.2" data-role="solid"/>`,

  boundingbox:
    `<rect x="4" y="4" width="16" height="16" data-role="sub"/>` +
    `<path d="M4 4l4 4M20 4l-4 4M4 20l4-4M20 20l-4-4"/>` +
    `<rect x="8" y="8" width="8" height="8"/>`,

  areacentroid:
    `<path d="M4 4h16v16H4Z" data-fill/>` +
    `<path d="M4 4h16v16H4Z"/>` +
    `<circle cx="12" cy="12" r="2" data-role="solid"/>` +
    `<g data-role="sub"><path d="M12 6v12M6 12h12"/></g>`,

  /* ───────── примитивы создания (Rhino: Point, Text, Hatch) ───────── */

  point:
    `<circle cx="12" cy="12" r="3"/>` +
    `<g data-role="guide"><path d="M12 3v18M3 12h18"/></g>` +
    `<circle cx="12" cy="12" r="1" data-role="solid"/>`,

  text:
    `<path d="M5 5h14M12 5v14M9 19h6"/>` +
    `<g data-role="sub"><path d="M5 9h14M5 15h14"/></g>`,

  hatch:
    `<rect x="3.5" y="3.5" width="17" height="17"/>` +
    `<g data-role="sub"><path d="M3.5 8.5h17M3.5 13.5h17M3.5 18.5h17"/></g>` +
    `<g data-role="guide"><path d="M8.5 3.5v17M13.5 3.5v17M18.5 3.5v17"/></g>`,

  /* ───────── редактирование кривых (Rhino Curve Tools) ───────── */

  rebuild:
    `<path d="M4 12a8 8 0 1 1 2.3 5.7"/>` +
    `<path d="M4 12l-2 2M4 12l2-2" data-role="sub"/>` +
    `<circle cx="12" cy="12" r="2" data-role="solid"/>`,

  fair:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<g data-role="sub"><path d="M3.5 18.5h17"/></g>` +
    `<g data-role="guide"><path d="M3.5 12h17"/></g>`,

  match:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5"/>` +
    `<path d="M9.5 18.5C13 9 17.5 8 20.5 13.5" data-role="sub"/>` +
    `<g data-role="move"><path d="M12 5h5M14.5 3l2.5 2-2.5 2"/></g>`,

  fitcrv:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<g data-role="solid"><circle cx="3.5" cy="16.5" r="1"/><circle cx="9" cy="9" r="1"/><circle cx="14.5" cy="11.5" r="1"/><circle cx="20.5" cy="12.5" r="1"/></g>`,

  simplifycrv:
    `<path d="M3.5 16.5C5 12 7 9 9 9s4 3 6 3 4-2 5.5-2"/>` +
    `<g data-role="sub"><path d="M3.5 18.5C5 14 7 11 9 11s4 3 6 3 4-2 5.5-2"/></g>` +
    `<g data-role="move"><path d="M12 5l3 3-3 3"/></g>`,

  blendcrv:
    `<path d="M3.5 16.5C5 12 7 10 9 10"/>` +
    `<path d="M15 10c2 0 4 2 5.5 6.5" data-role="sub"/>` +
    `<path d="M9 10c2 0 4 0 6 0" data-role="solid"/>` +
    `<circle cx="9" cy="10" r="1" data-role="solid"/><circle cx="15" cy="10" r="1" data-role="solid"/>`,

  flip:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<g data-role="move"><path d="M12 5l-3 3 3 3M12 5l3 3-3 3"/></g>`,

  insertknot:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<circle cx="12" cy="9" r="1.5" data-role="solid"/>` +
    `<g data-role="move"><path d="M12 4v3M12 11v3"/></g>`,

  removeknot:
    `<path d="M3.5 16.5C7 7 11.5 6 14.5 11.5s4 5 6 1"/>` +
    `<circle cx="12" cy="9" r="1.5" data-role="hidden"/>` +
    `<g data-role="move"><path d="M10 7l4 4M14 7l-4 4"/></g>`,
};
