import { DRAWINGS } from './rcad-icons.js';

/**
 * Иконки: рисунки ClassCAD (@buerli.io/react-cad, ISC), см. rcad-icons.js.
 *
 * Рисунок — лист 20 × 20, слои снизу вверх; слой = [перо, путь]. Знак из одного пути в
 * чернилах — просто строка. Часть пути в квадратных скобках заливается в тон самой линии:
 * это наконечник стрелки.
 *
 * Перо передаётся в атрибут `data-t`, красит его тема (см. theme.css):
 *   '' чернила · sub серый · dash штрих · sub-dash серый штрих · axis ось ·
 *   fill заливка · sub-fill заливка серым · tone тон
 */

/** Рисунки, которых в ClassCAD нет, — свои, в той же грамматике. */
const OWN = {
  ellipse: [['tone', 'M3.5 10a6.5 4 0 1 0 13 0a6.5 4 0 1 0 -13 0Z'], ['', 'M3.5 10a6.5 4 0 1 0 13 0a6.5 4 0 1 0 -13 0Z']],
  extend: [['', 'M3 16L11 8'], ['sub-dash', 'M11 8L17 2']],
  // смещение: исходная линия, её копия и расстояние между ними
  offset: [['', 'M3 6H17'], ['', 'M3 14H17'], ['sub', 'M3 10H17']],
  // равенство радиусов: окружность и знак «=»
  equalRadius: [['', 'M5.5 6.5a3.5 3.5 0 1 0 0.01 0Z'], ['', 'M11 8H17'], ['', 'M11 12H17']],
  // резиновая нить: фрагмент кромки смещён вектором
  rubberBand: [['', 'M4 3V17'], ['', 'M11.5 7V13'], ['sub', 'M4 10H11.5']],
  grid: [['', 'M3 10H17'], ['', 'M10 3V17'], ['sub', 'M3 3H17V17H3Z']],
  // перемещение: фигура и вектор переноса
  move: [['', 'M3 14h6V8h6v6h2'], ['sub', 'M3 14V8']],
  // поворот: дуга со стрелкой вокруг точки
  rotate: [['', 'M10 16a6 6 0 1 1 5.2-3'], ['sub', 'M15 3v5h-5']],
  // масштаб: малая фигура и увеличенная копия со стрелкой
  scale: [['sub', 'M3 13h5V8H3z'], ['', 'M9 13V7h8v8H9z'], ['', 'M6 11.5h4M8.6 9.4l2 2-2 2']],
  // массив: сетка копий (solidcraft sketch.pattern.*)
  pattern: [['sub', 'M3 3h5v5H3z'], ['sub', 'M12 3h5v5h-5z'], ['sub', 'M3 12h5v5H3z'], ['', 'M12 12h5v5h-5z']],
  // слот: две прямые с закруглёнными концами
  slot: [['', 'M5 7h10a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z']],
  // многоугольник (solidcraft sketch.polygon.*)
  polygon: [['', 'M10 3l6 4.5-2.3 7H6.3L4 7.5 10 3z']],
  // прямоугольник со скруглением (solidcraft rectangle.rounded)
  rectRounded: [['', 'M5 4h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z']],
  // назначение сущности: окружность → операция
  assign: [['tone', 'M6.2 8A2.2 2.2 0 1 0 6.2 3.6A2.2 2.2 0 1 0 6.2 8Z'], ['', 'M9.6 6.2h3.2'], ['', 'M11.6 4.8L13.8 6.2l-2.2 1.4']],
  // дерево сущностей: корень, ствол и две ветви
  tree: [['tone', 'M3 3h4.5v3.5H3z'], ['', 'M5.2 6.5V17'], ['', 'M5.2 9.5h5.3'], ['', 'M5.2 14h5.3'],
    ['sub', 'M10.5 8h4v3h-4z'], ['sub', 'M10.5 12.5h4v3h-4z']]
};

/**
 * Имя рисунка ClassCAD для каждой иконки нашего интерфейса.
 * Для геометрии и ограничений взяты те знаки, что ClassCAD использует сам
 * (набор «sketch» в его грамматике) — чтобы палитра читалась так же, как у него.
 */
export const ICON_MAP = {
  select: 'select',
  line: 'line',
  polyline: 'loop',
  rect: 'rect2Points',
  rectCenter: 'rectCenter',
  circle: 'circleCenter',
  arc: 'arcCenter',
  arc3Points: 'arc3Points',
  arcTangent: 'arcTangent',
  ellipse: '@ellipse',
  spline: 'compositeCurve',
  fillet: 'sketchFillet',
  chamfer: 'chamfer',
  trim: 'trim',
  split: 'split',
  extend: '@extend',
  offset: '@offset',
  // булевы операции над контурами (ClassCAD: union / subtraction / intersection)
  union: 'union',
  subtract: 'subtraction',
  intersect: 'intersection',
  cutout: 'rect2Points',
  contour: 'viewEdges',
  // JOIN — элементы сшиваются в контур; EXPLODE — контур распадается на элементы
  join: 'loop',
  explode: 'split',
  constructionLine: 'constructionLine',
  normal: 'normal',
  bisector: 'mirrorLine',
  // вспомогательные построения и резиновая нить (БАЗИС §9.2.4, §10.1.8)
  xline: 'constructionLine',
  parallelLine: 'parallelLines',
  normalLine: 'normal',
  rubber: '@rubberBand',
  move: '@move',
  rotate: '@rotate',
  mirror: 'mirror',
  copy: 'copy',
  scale: '@scale',
  pattern: '@pattern',
  slot: '@slot',
  polygon: '@polygon',
  rectRounded: '@rectRounded',
  useGeometry: 'useGeometry',
  useReference: 'useReference',

  coincident: 'coincident',
  horizontal: 'horizontal',
  vertical: 'vertical',
  parallel: 'parallelLines',
  perpendicular: 'perpendicular',
  tangent: 'tangent',
  concentric: 'concentric',
  equal: 'equal',
  equalLength: 'equal',
  equalRadius: '@equalRadius',
  fixPoint: 'fixed',
  pointOnLine: 'pointsOnPlane',

  dim: 'dimLinear',
  dimHorizontal: 'dimHorizontal',
  dimVertical: 'dimVertical',
  radius: 'radius',
  diameter: 'diameter',
  angle: 'angle',

  expressions: 'expressions',
  details: 'menu',
  tree: '@tree',
  assign: '@assign',
  ops: 'fastened',
  edges: 'edges',
  undo: 'undo',
  redo: 'redo',
  zoomFit: 'zoomFit',
  edit: 'edit',
  panel: 'sidebar',
  check: 'check',
  close: 'close',
  snap: 'intersectionPoint',
  grid: '@grid'
};

export const ICON_NAMES = Object.keys(ICON_MAP);

const SVG_NS = 'http://www.w3.org/2000/svg';

const layersOf = drawing => (typeof drawing === 'string' ? [['', drawing]] : drawing);

/** Пуговица в квадратных скобках — заливка в тон самой линии. */
function partsOf(d) {
  if (!d.includes('[')) return { lines: d, solid: '' };
  let solid = '';
  const lines = d.replace(/\[([^\]]*)\]/g, (_, part) => {
    solid += part;
    return '';
  });
  return { lines, solid };
}

/** Толщина линии в px на экране — как у ClassCAD. */
function weight(size) {
  if (size <= 14) return 1.3;
  if (size <= 16) return 1.4;
  if (size <= 18) return 1.45;
  if (size <= 24) return 1.5;
  if (size <= 40) return 1.75;
  return 2;
}

export function drawingOf(name) {
  const mapped = ICON_MAP[name];
  if (!mapped) return DRAWINGS.missing;
  if (mapped.startsWith('@')) return OWN[mapped.slice(1)];
  return DRAWINGS[mapped] || DRAWINGS.missing;
}

/**
 * Собирает SVG-иконку.
 * @param {string} name имя иконки из ICON_MAP
 * @param {{size?:number, title?:string, className?:string}} [opts]
 * @returns {SVGElement|null}
 */
export function iconSVG(name, opts = {}) {
  const drawing = drawingOf(name);
  if (!drawing) return null;
  return drawingSVG(drawing, opts);
}

/**
 * Собирает SVG по рисунку ClassCAD напрямую — для листа-образца и нестандартных знаков.
 * @param {object|string} drawing рисунок из DRAWINGS
 */
export function drawingSVG(drawing, opts = {}) {
  if (!drawing) return null;
  const { size = 20, title, className = '' } = opts;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'rcad-icon ' + className);
  svg.style.setProperty('--w', String((weight(size) * 20) / size));
  svg.setAttribute('focusable', 'false');
  if (title) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', title);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }

  layersOf(drawing).forEach((layer, i) => {
    const pen = Array.isArray(layer) ? layer[0] : '';
    const d = Array.isArray(layer) ? layer[1] : layer;
    const { lines, solid } = partsOf(d);
    if (!solid) {
      const el = document.createElementNS(SVG_NS, 'path');
      if (pen) el.setAttribute('data-t', pen);
      el.setAttribute('d', d);
      svg.appendChild(el);
      return;
    }
    const g = document.createElementNS(SVG_NS, 'g');
    if (pen) g.setAttribute('data-t', pen);
    if (lines) {
      const lp = document.createElementNS(SVG_NS, 'path');
      lp.setAttribute('d', lines);
      g.appendChild(lp);
    }
    const sp = document.createElementNS(SVG_NS, 'path');
    sp.setAttribute('data-solid', '');
    sp.setAttribute('d', solid);
    g.appendChild(sp);
    svg.appendChild(g);
  });

  return svg;
}
