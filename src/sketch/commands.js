/**
 * ЕДИНЫЙ РЕЕСТР 2D-редактора: команды, ограничения, действия, панели.
 *
 * Единственный источник имён, иконок, горячих клавиш и групп для палитры,
 * командной строки и клавиатуры (docs/agents/2d-refactor-plan.md §Ф0).
 * Раньше хоткеи жили в трёх таблицах ui.js (TOOL_KEYS/SHIFT_TOOLS/CONS_KEYS)
 * и расходились с подписями палитры — конфликтные клавиши разрешены здесь.
 *
 * Именование — как в CAD-системах (AutoCAD/БАЗИС): команда вводится именем
 * или сокращением («line», «l»), варианты построения — отдельными именами
 * («arc2pt», «arc3pt», «arcC»). БАЗИС-Мебельщик для построений тоже имеет
 * несколько способов («Окружность: задание радиуса/диаметра/по трём точкам»),
 * поэтому у каждой команды может быть список вариантов.
 *
 * Разрешение конфликтов хоткеев (политика «инструмент > ограничение > панель»):
 *  • Shift+R — инструмент explode (панель «Контур» открывается из меню);
 *  • Shift+A — ограничение «Касание» (команда assign — через палитру/строку «as»);
 *  • Shift+G — инструмент rubber (панель «Пазы» — из меню);
 *  • E — инструмент ellipse (панель «Кромки» — из меню);
 *  • K/Shift+E/Shift+M/Shift+F — панели «Константы»/«Редактирование»/
 *    «Материал»/«Фурнитура» (свободные клавиши, были без бинда).
 */
export const COMMANDS = [
  /* --- Выбор --- */
  { id: 'select', title: 'Выбор', tool: 'select', aliases: [], key: 'V', displayKey: 'Esc', group: 'select', icon: 'select' },
  /* --- Геометрия (эталон Rhino: Curve Drawing) --- */
  { id: 'line', title: 'Отрезок', tool: 'line', aliases: ['l', 'ln'], key: 'L', group: 'geometry', icon: 'line' },
  { id: 'polyline', title: 'Ломаная', tool: 'polyline', aliases: ['pl'], key: 'P', group: 'geometry', icon: 'polyline' },
  {
    id: 'rect', title: 'Прямоугольник', tool: 'rect', aliases: ['rec'], key: 'R', group: 'geometry', icon: 'rect',
    variants: [
      { id: 'rect2pt', title: 'По двум точкам', aliases: ['rec2'] },
      { id: 'rect3pt', title: 'По трём точкам', aliases: ['rec3'] },
      { id: 'rectC', title: 'От центра', aliases: ['recc'] },
      { id: 'rectRounded', title: 'Скруглённый', aliases: ['recr'] }
    ]
  },
  {
    id: 'circle', title: 'Окружность', tool: 'circle', aliases: ['c'], key: 'C', group: 'geometry', icon: 'circle',
    variants: [
      { id: 'circleCR', title: 'Центр и радиус', aliases: ['circcr'] },
      { id: 'circle2pt', title: 'По двум точкам (диаметр)', aliases: ['circ2'] },
      { id: 'circle3pt', title: 'По трём точкам', aliases: ['circ3'] },
      { id: 'circle2tan', title: 'Касательная к двум сторонам', aliases: ['circ2t'] },
      { id: 'circle3tan', title: 'Касательная к трём сторонам', aliases: ['circ3t'] }
    ]
  },
  {
    id: 'arc', title: 'Дуга', tool: 'arc', aliases: ['a'], key: 'A', group: 'geometry', icon: 'arc',
    variants: [
      { id: 'arc2pt', title: 'По двум точкам и радиусу', aliases: ['arc2'] },
      { id: 'arc3pt', title: 'По трём точкам', aliases: ['arc3'] },
      { id: 'arcC', title: 'От центра', aliases: ['arcc'] },
      { id: 'arcTan', title: 'Касательная к стороне', aliases: ['arct'] }
    ]
  },
  {
    id: 'slot', title: 'Слот', tool: 'slot', aliases: ['sl'], key: 'Shift+Y', group: 'geometry', icon: 'slot',
    variants: [
      { id: 'slotC2C', title: 'Центр–центр', aliases: ['slc2c'] },
      { id: 'slotOverall', title: 'Общий размер', aliases: ['slo'] },
      { id: 'slotCenterPoint', title: 'От центра и точки', aliases: ['slcp'] },
      { id: 'slotArc3pt', title: 'Дуга по трём точкам', aliases: ['sla3'] },
      { id: 'slotArcCenter', title: 'Дуга от центра', aliases: ['slac'] }
    ]
  },
  {
    id: 'polygon', title: 'Многоугольник', tool: 'polygon', aliases: ['pg'], key: 'Shift+J', group: 'geometry', icon: 'polygon',
    variants: [
      { id: 'polyInscribed', title: 'Вписанный', aliases: ['pgi'] },
      { id: 'polyCircumscribed', title: 'Описанный', aliases: ['pgc'] },
      { id: 'polyEdge', title: 'По стороне', aliases: ['pge'] }
    ]
  },
  { id: 'ellipse', title: 'Эллипс', tool: 'ellipse', aliases: ['e'], key: 'E', group: 'geometry', icon: 'ellipse' },
  {
    id: 'spline', title: 'Сплайн', tool: 'spline', aliases: ['s'], key: 'S', group: 'geometry', icon: 'spline',
    variants: [
      { id: 'splineFit', title: 'По точкам (подгонка)', aliases: ['splf'] },
      { id: 'splineCtrl', title: 'По контрольным точкам', aliases: ['splc'] }
    ]
  },
  /* --- Примитивы (Rhino: Point, Text, Hatch) --- */
  { id: 'point', title: 'Точка', tool: 'point', aliases: ['pt'], key: null, group: 'geometry', icon: 'point' },
  { id: 'text', title: 'Текст', tool: 'text', aliases: ['txt'], key: null, group: 'geometry', icon: 'text' },
  { id: 'hatch', title: 'Штриховка', tool: 'hatch', aliases: ['ht'], key: null, group: 'geometry', icon: 'hatch' },

  /* --- Правка (эталон Rhino: Curve Tools) --- */
  { id: 'trim', title: 'Обрезать', tool: 'trim', aliases: ['t'], key: 'T', group: 'edit', icon: 'trim' },
  { id: 'extend', title: 'Продлить', tool: 'extend', aliases: ['x'], key: 'X', group: 'edit', icon: 'extend' },
  { id: 'split2', title: 'Разбить элемент 2 точками', tool: 'split2', aliases: ['sp2'], key: 'Shift+S', group: 'edit', icon: 'split' },
  /* Редактирование кривых (Rhino: Rebuild, Fair, Match, FitCrv, SimplifyCrv, BlendCrv, Flip, InsertKnot, RemoveKnot) */
  { id: 'rebuild', title: 'Перестроить кривую', tool: 'rebuild', aliases: ['rb'], key: null, group: 'edit', icon: 'rebuild' },
  { id: 'fair', title: 'Сгладить', tool: 'fair', aliases: ['fr'], key: null, group: 'edit', icon: 'fair' },
  { id: 'match', title: 'Подогнать форму', tool: 'match', aliases: ['mt'], key: null, group: 'edit', icon: 'match' },
  { id: 'fitcrv', title: 'Подогнать через точки', tool: 'fitcrv', aliases: ['fc'], key: null, group: 'edit', icon: 'fitcrv' },
  { id: 'simplifycrv', title: 'Упростить кривую', tool: 'simplifycrv', aliases: ['sc'], key: null, group: 'edit', icon: 'simplifycrv' },
  { id: 'blendcrv', title: 'Плавное соединение', tool: 'blendcrv', aliases: ['bc'], key: null, group: 'edit', icon: 'blendcrv' },
  { id: 'flip', title: 'Развернуть направление', tool: 'flip', aliases: ['fl'], key: null, group: 'edit', icon: 'flip' },
  { id: 'insertknot', title: 'Добавить узел', tool: 'insertknot', aliases: ['ik'], key: null, group: 'edit', icon: 'insertknot' },
  { id: 'removeknot', title: 'Удалить узел', tool: 'removeknot', aliases: ['rk'], key: null, group: 'edit', icon: 'removeknot' },
  /* Выбор контура целиком (solidcraft: entity list) — контур переносится,
     копируется и отражается ГРУППОЙ, вместе со своими размерами. */
  { id: 'loop', title: 'Контур целиком (выбрать/перенести)', tool: 'loop', aliases: ['lc', 'contour'], key: null, group: 'edit', icon: 'contour' },
  { id: 'offset', title: 'Смещение контура', tool: 'offset', aliases: ['o'], key: 'O', group: 'edit', icon: 'offset' },
  { id: 'offsetMultiple', title: 'Эквидистанта в N слоёв', tool: 'offsetMultiple', aliases: ['om'], key: null, group: 'edit', icon: 'offset' },
  { id: 'fillet', title: 'Скругление (сопряжение)', tool: 'fillet', aliases: ['n'], key: 'N', group: 'edit', icon: 'fillet' },
  { id: 'chamfer', title: 'Фаска', tool: 'chamfer', aliases: ['chm'], key: 'Shift+H', group: 'edit', icon: 'chamfer' },
  { id: 'connect', title: 'Соединить элементы (угол)', tool: 'connect', aliases: ['cn'], key: null, group: 'edit', icon: 'join' },
  { id: 'join', title: 'Соединить в контур', tool: 'join', aliases: ['jn'], key: 'Shift+O', group: 'edit', icon: 'join' },
  { id: 'explode', title: 'Разорвать контур', tool: 'explode', aliases: ['ex'], key: 'Shift+R', group: 'edit', icon: 'explode' },
  /* Convert (ui/misc-tools.js): эллипс/сплайн → линии и дуги (fitArcs).
     Хоткей — null: все буквы и все Shift-буквы заняты в реестре
     (инструменты > ограничения > действия > панели), свободных нет;
     как у loop/offsetMultiple/connect/assign/align/distribute/setpt. */
  { id: 'convert', title: 'Convert в примитивы', tool: 'convert', aliases: ['cv', 'conv'], key: null, group: 'edit', icon: 'convert' },
  { id: 'union', title: 'Объединить контуры', tool: 'union', aliases: ['m'], key: 'M', group: 'edit', icon: 'union' },
  { id: 'subtract', title: 'Вычесть контур', tool: 'subtract', aliases: [], key: 'Shift+U', group: 'edit', icon: 'subtract' },
  { id: 'intersect', title: 'Пересечение контуров', tool: 'intersect', aliases: [], key: 'Shift+I', group: 'edit', icon: 'intersect' },
  { id: 'cutout', title: 'Вырез', tool: 'cutout', aliases: ['cut'], key: 'Shift+C', group: 'edit', icon: 'cutout' },
  /* назначение сущности: нарисованная геометрия → операция детали */
  { id: 'assign', title: 'Назначить сущность', tool: 'assign', aliases: ['as'], key: null, group: 'edit', icon: 'assign' },
  /* --- Трансформ (эталон Rhino: Transform) --- */
  { id: 'move', title: 'Перемещение', tool: 'move', aliases: ['mv'], key: 'Shift+V', group: 'transform', icon: 'move' },
  { id: 'rotate', title: 'Поворот', tool: 'rotate', aliases: ['ro'], key: 'Shift+T', group: 'transform', icon: 'rotate' },
  /* Modify-операции solidcraft (crates/ui-egui/src/sketch_modify_ui.rs, enum Mod). */
  { id: 'mirror', title: 'Зеркало', tool: 'mirror', aliases: ['mir'], key: 'Shift+Z', group: 'transform', icon: 'mirror' },
  { id: 'copy', title: 'Копия', tool: 'copy', aliases: ['cp'], key: 'Shift+D', group: 'transform', icon: 'copy' },
  { id: 'scale', title: 'Масштаб', tool: 'scale', aliases: ['sc'], key: 'Shift+Q', group: 'transform', icon: 'scale' },
  {
    id: 'pattern', title: 'Массив', tool: 'pattern', aliases: ['arr'], key: 'Shift+W', group: 'transform', icon: 'pattern',
    variants: [
      { id: 'patternRect', title: 'Прямоугольный', aliases: ['parr'] },
      { id: 'patternCirc', title: 'Круговой', aliases: ['parc'] }
    ]
  },
  /* выравнивание/распределение/координата — Rhino Align/Distribute/SetPt (Ф5в) */
  { id: 'align', title: 'Выравнивание', tool: 'align', aliases: ['al'], key: null, group: 'transform', icon: 'align' },
  { id: 'distribute', title: 'Распределение', tool: 'distribute', aliases: ['dst'], key: null, group: 'transform', icon: 'distribute' },
  { id: 'setpt', title: 'Задать координату', tool: 'setpt', aliases: ['sp'], key: null, group: 'transform', icon: 'setpt' },
  /* --- Построения (вспомогательная геометрия) --- */
  { id: 'xline', title: 'Прямая (бесконечная)', tool: 'xline', aliases: [], key: 'Shift+L', group: 'construct', icon: 'xline' },
  { id: 'auxParallel', title: 'Параллельная прямая', tool: 'auxParallel', aliases: [], key: 'Shift+P', group: 'construct', icon: 'parallelLine' },
  { id: 'auxNormal', title: 'Нормаль к элементу', tool: 'auxNormal', aliases: [], key: 'Shift+N', group: 'construct', icon: 'normalLine' },
  { id: 'bisector', title: 'Биссектриса угла', tool: 'bisector', aliases: [], key: 'Shift+B', group: 'construct', icon: 'bisector' },
  { id: 'rubber', title: 'Резиновая нить', tool: 'rubber', aliases: [], key: 'Shift+G', group: 'construct', icon: 'rubber' },
  /* --- Кромка (мебельное) --- */
  { id: 'edge', title: 'Кромка (назначить на ребро)', tool: 'edge', aliases: ['k'], key: 'Shift+K', group: 'edit', icon: 'edges' },
  /* --- Размеры (эталон Rhino: Dimension) --- */
  {
    id: 'dim', title: 'Размер', tool: 'dim', aliases: [], key: 'D', group: 'dimensions', icon: 'dim',
    variants: [
      { id: 'dimlinear', title: 'Линейный', aliases: ['dimlin'] },
      { id: 'dimaligned', title: 'Параллельный', aliases: ['dimal'] },
      { id: 'dimradius', title: 'Радиус', aliases: ['dimrad'] },
      { id: 'dimdiameter', title: 'Диаметр', aliases: ['dimdia'] },
      { id: 'dimangle', title: 'Угловой', aliases: ['dimang'] },
      { id: 'dimordinate', title: 'Ординатный', aliases: ['dimord'] },
      { id: 'leader', title: 'Выноска', aliases: ['lead'] }
    ]
  },
  /* --- Анализ (эталон Rhino: Analyze) --- */
  { id: 'distance', title: 'Расстояние', tool: 'distance', aliases: ['dist'], key: null, group: 'analysis', icon: 'distance' },
  { id: 'area', title: 'Площадь', tool: 'area', aliases: ['ar'], key: null, group: 'analysis', icon: 'area' },
  { id: 'length', title: 'Длина', tool: 'length', aliases: ['len'], key: null, group: 'analysis', icon: 'length' },
  { id: 'boundingbox', title: 'Габарит', tool: 'boundingbox', aliases: ['bbox'], key: null, group: 'analysis', icon: 'boundingbox' },
  { id: 'areacentroid', title: 'Центроид', tool: 'areacentroid', aliases: ['acent'], key: null, group: 'analysis', icon: 'areacentroid' }
];

/**
 * Ограничения решателя (ui.js: applyConstraint(id, arity)).
 * Тангенс и «снять ограничение» — отдельные действия (ACTIONS).
 */
export const CONSTRAINTS = [
  { id: 'coincident', title: 'Совпадение', icon: 'coincident', key: 'J', arity: 2 },
  { id: 'horizontal', title: 'Горизонталь', icon: 'horizontal', key: 'H', arity: 1 },
  { id: 'vertical', title: 'Вертикаль', icon: 'vertical', key: 'U', arity: 1 },
  { id: 'parallel', title: 'Параллель', icon: 'parallel', key: 'Q', arity: 2 },
  { id: 'perpendicular', title: 'Перпендикуляр', icon: 'perpendicular', key: 'W', arity: 2 },
  { id: 'equalLength', title: 'Равная длина', icon: 'equal', key: 'Z', arity: 2 },
  { id: 'equalRadius', title: 'Равный радиус', icon: 'equalRadius', key: 'Y', arity: 2 },
  { id: 'fixPoint', title: 'Фиксация', icon: 'fixPoint', key: 'F', arity: 1 }
];

/**
 * Действия (не инструменты, не панели): обработчик в ui.js.
 */
export const ACTIONS = [
  { id: 'tangent', title: 'Касание', icon: 'tangent', key: 'Shift+A', group: 'constraints' },
  { id: 'unconstrain', title: 'Снять ограничение (с выделенного)', icon: 'close', key: 'Shift+X', group: 'constraints' },
  { id: 'dims', title: 'Размеры по БАЗИС', icon: 'dimHorizontal', key: 'G', group: 'dimensions' }
];

/**
 * Док-панели 2D-режима (ui.js: SK_PANELS / openSketchPanel).
 * Клавиша — только у панелей, чей бинд не конфликтует с инструментами.
 */
export const PANELS = [
  { id: 'edit', title: 'Редактирование детали', icon: 'edit', key: 'Shift+E' },
  { id: 'mat', title: 'Материал', icon: 'material', key: 'Shift+M' },
  { id: 'furn', title: 'Фурнитура', icon: 'furniture', key: 'Shift+F' },
  { id: 'details', title: 'Скетч', icon: 'sketch', key: 'B' },
  { id: 'entities', title: 'Сущности', icon: 'entities', key: null },
  { id: 'ops', title: 'Операции', icon: 'drilling', key: 'I' },
  { id: 'gaps', title: 'Пазы', icon: 'grooves', key: null },
  { id: 'edges', title: 'Кромки', icon: 'edges', key: null },
  { id: 'contour', title: 'Контур и вырезы', icon: 'contour', key: null },
  { id: 'expressions', title: 'Константы', icon: 'expressions', key: 'K' },
  { id: 'cons', title: 'Ограничения', icon: 'constraints', key: null },
  { id: 'options', title: 'Опции эскиза', icon: 'sketch', key: null },
  { id: 'section', title: 'Сечение паза', icon: 'section', key: null }
];

/** Все записи реестра одним списком (для индекса хоткеев). */
export function allEntries() {
  return [
    ...COMMANDS.map(c => ({ kind: 'tool', ...c })),
    ...CONSTRAINTS.map(c => ({ kind: 'constraint', ...c })),
    ...ACTIONS.map(a => ({ kind: 'action', ...a })),
    ...PANELS.map(p => ({ kind: 'panel', ...p }))
  ];
}

const normKey = k => !k ? null : String(k).toLowerCase().replace(/\s+/g, '');

let hotkeyIdx = null;
/**
 * Индекс «клавиша → запись» (клавиша нормализована: 'shift+a').
 * Строится один раз; при сборке проверяется уникальность.
 */
export function hotkeyIndex() {
  if (hotkeyIdx) return hotkeyIdx;
  const idx = new Map();
  for (const e of allEntries()) {
    /* displayKey — только для ПОДПИСИ в палитре (например «Esc» у «Выбор»),
       в индекс хоткеев идёт функциональная клавиша `key`. */
    const k = normKey(e.key);
    if (!k) continue;
    if (idx.has(k)) throw new Error('sketch/commands: дублируется хоткей ' + k +
      ' (' + idx.get(k).id + ' и ' + e.id + ')');
    idx.set(k, e);
  }
  hotkeyIdx = idx;
  return idx;
}

/** Запись реестра по нормализованной клавише (например 'shift+r'). */
export function entryForHotkey(hk) {
  return hotkeyIndex().get(normKey(hk)) || null;
}

/** Заголовок по id (инструмент, ограничение, действие или панель). */
const titleIdx = new Map(allEntries().map(e => [e.id, e.title]));
export function titleOf(id) {
  return titleIdx.get(id) || null;
}

/** Все команды вместе с вариантами (для палитры). */
export function allCommands() {
  const out = [];
  for (const c of COMMANDS) {
    out.push({ cmd: c, variant: null });
    for (const v of c.variants || []) out.push({ cmd: c, variant: v });
  }
  return out;
}

/** Варианты команды (первый — основной). */
/* --- память варианта семейства -------------------------------------------
   solidcraft (crates/ui-egui/src/sketch_families.rs:62-90, Choices): у семейства
   инструментов запоминается последний запущенный вариант — это настройка
   пользователя, она переживает перезапуск. Команда-«носитель» горячей клавиши —
   первая в семействе, варианты перебираются шевроном на кнопке. */
const VAR_KEY = 'rcad.sketch.variants.v1';

function varStore() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; }
  catch (e) { return null; }
}

/** Запомнить последний использованный вариант команды. */
export function rememberVariant(cmdId, variantId) {
  const st = varStore();
  if (!st || !cmdId || !variantId) return;
  let all = {};
  try { all = JSON.parse(st.getItem(VAR_KEY) || '{}'); } catch (e) { all = {}; }
  all[cmdId] = variantId;
  try { st.setItem(VAR_KEY, JSON.stringify(all)); } catch (e) { /* приватный режим */ }
}

/** Последний использованный вариант команды (или null). */
export function lastVariant(cmdId) {
  const st = varStore();
  if (!st) return null;
  try {
    const all = JSON.parse(st.getItem(VAR_KEY) || '{}');
    return all[cmdId] || null;
  } catch (e) { return null; }
}

export function variantsOf(cmd) {
  if (!cmd) return [];
  return cmd.variants && cmd.variants.length ? cmd.variants : [{ id: cmd.id, title: cmd.title }];
}

const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

/**
 * Найти команду по имени/сокращению (в т.ч. по имени варианта).
 * @returns {{cmd:object, variant:object|null}|null}
 */
export function findCommand(text) {
  const q = norm(text);
  if (!q) return null;
  for (const c of COMMANDS) {
    if (norm(c.id) === q) return { cmd: c, variant: null };
    for (const a of c.aliases || []) if (norm(a) === q) return { cmd: c, variant: null };
    for (const v of c.variants || []) {
      if (norm(v.id) === q) return { cmd: c, variant: v };
      for (const a of v.aliases || []) if (norm(a) === q) return { cmd: c, variant: v };
    }
  }
  return null;
}

/**
 * Команды, подходящие под набранный текст (для выпадающего списка палитры).
 * Сначала точное начало имени/сокращения, потом — вхождение в названии.
 */
export function matchCommands(text, limit = 12) {
  const q = norm(text);
  const all = allCommands();
  const scored = [];
  for (const it of all) {
    const id = norm(it.variant ? it.variant.id : it.cmd.id);
    const alias = (it.variant ? (it.variant.aliases || []) : (it.cmd.aliases || [])).map(norm);
    const title = norm(it.variant ? it.variant.title : it.cmd.title);
    let score = -1;
    if (!q) score = 0;
    else if (id === q || alias.includes(q)) score = 3;
    else if (id.startsWith(q)) score = 2;
    else if (alias.some(a => a.startsWith(q))) score = 2;
    else if (title.includes(q)) score = 1;
    if (score >= 0) scored.push({ ...it, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
