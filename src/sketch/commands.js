/**
 * Реестр команд 2D-редактора.
 *
 * Именование — как в CAD-системах (AutoCAD/БАЗИС): команда вводится именем
 * или сокращением («line», «l»), варианты построения — отдельными именами
 * («arc2pt», «arc3pt», «arcC»). БАЗИС-Мебельщик для построений тоже имеет
 * несколько способов («Окружность: задание радиуса/диаметра/по трём точкам»),
 * поэтому у каждой команды может быть список вариантов.
 */
export const COMMANDS = [
  { id: 'line', title: 'Отрезок', tool: 'line', aliases: ['l', 'ln'], key: 'L' },
  { id: 'polyline', title: 'Ломаная', tool: 'polyline', aliases: ['pl'], key: 'P' },
  {
    id: 'rect', title: 'Прямоугольник', tool: 'rect', aliases: ['rec'], key: 'R',
    variants: [
      { id: 'rect2pt', title: 'По двум точкам', aliases: ['rec2'] },
      { id: 'rect3pt', title: 'По трём точкам', aliases: ['rec3'] },
      { id: 'rectC', title: 'От центра', aliases: ['recc'] },
      { id: 'rectRounded', title: 'Скруглённый', aliases: ['recr'] }
    ]
  },
  {
    id: 'circle', title: 'Окружность', tool: 'circle', aliases: ['c'], key: 'C',
    variants: [
      { id: 'circleCR', title: 'Центр и радиус', aliases: ['circcr'] },
      { id: 'circle2pt', title: 'По двум точкам (диаметр)', aliases: ['circ2'] },
      { id: 'circle3pt', title: 'По трём точкам', aliases: ['circ3'] },
      { id: 'circle2tan', title: 'Касательная к двум сторонам', aliases: ['circ2t'] },
      { id: 'circle3tan', title: 'Касательная к трём сторонам', aliases: ['circ3t'] }
    ]
  },
  {
    id: 'arc', title: 'Дуга', tool: 'arc', aliases: ['a'], key: 'A',
    variants: [
      { id: 'arc2pt', title: 'По двум точкам и радиусу', aliases: ['arc2'] },
      { id: 'arc3pt', title: 'По трём точкам', aliases: ['arc3'] },
      { id: 'arcC', title: 'От центра', aliases: ['arcc'] },
      { id: 'arcTan', title: 'Касательная к стороне', aliases: ['arct'] }
    ]
  },
  {
    id: 'slot', title: 'Слот', tool: 'slot', aliases: ['sl'], key: 'Shift+Y',
    variants: [
      { id: 'slotC2C', title: 'Центр–центр', aliases: ['slc2c'] },
      { id: 'slotOverall', title: 'Общий размер', aliases: ['slo'] },
      { id: 'slotCenterPoint', title: 'От центра и точки', aliases: ['slcp'] },
      { id: 'slotArc3pt', title: 'Дуга по трём точкам', aliases: ['sla3'] },
      { id: 'slotArcCenter', title: 'Дуга от центра', aliases: ['slac'] }
    ]
  },
  {
    id: 'polygon', title: 'Многоугольник', tool: 'polygon', aliases: ['pg'], key: 'Shift+J',
    variants: [
      { id: 'polyInscribed', title: 'Вписанный', aliases: ['pgi'] },
      { id: 'polyCircumscribed', title: 'Описанный', aliases: ['pgc'] },
      { id: 'polyEdge', title: 'По стороне', aliases: ['pge'] }
    ]
  },
  { id: 'ellipse', title: 'Эллипс', tool: 'ellipse', aliases: ['e'], key: 'E' },
  {
    id: 'spline', title: 'Сплайн', tool: 'spline', aliases: ['s'], key: 'S',
    variants: [
      { id: 'splineFit', title: 'По точкам (подгонка)', aliases: ['splf'] },
      { id: 'splineCtrl', title: 'По контрольным точкам', aliases: ['splc'] }
    ]
  },
  { id: 'trim', title: 'Обрезать', tool: 'trim', aliases: ['t'], key: 'T' },
  { id: 'extend', title: 'Продлить', tool: 'extend', aliases: ['x'], key: 'X' },
  { id: 'split2', title: 'Разбить элемент 2 точками', tool: 'split2', aliases: ['sp2'], key: 'Shift+S' },
  /* Выбор контура целиком (solidcraft: entity list) — контур переносится,
     копируется и отражается ГРУППОЙ, вместе со своими размерами. */
  { id: 'loop', title: 'Выбрать контур', tool: 'loop', aliases: ['lc', 'contour'] },
  { id: 'offset', title: 'Смещение контура', tool: 'offset', aliases: ['o'], key: 'O' },
  { id: 'fillet', title: 'Скругление', tool: 'fillet', aliases: ['n'], key: 'N' },
  { id: 'move', title: 'Перемещение', tool: 'move', aliases: ['mv'], key: 'Shift+V' },
  { id: 'rotate', title: 'Поворот вокруг точки', tool: 'rotate', aliases: ['ro'], key: 'Shift+T' },
  /* Modify-операции solidcraft (crates/ui-egui/src/sketch_modify_ui.rs, enum Mod). */
  { id: 'mirror', title: 'Зеркало', tool: 'mirror', aliases: ['mir'], key: 'Shift+Z' },
  { id: 'copy', title: 'Копия', tool: 'copy', aliases: ['cp'], key: 'Shift+D' },
  { id: 'scale', title: 'Масштаб', tool: 'scale', aliases: ['sc'], key: 'Shift+Q' },
  {
    id: 'pattern', title: 'Массив', tool: 'pattern', aliases: ['arr'], key: 'Shift+W',
    variants: [
      { id: 'patternRect', title: 'Прямоугольный', aliases: ['parr'] },
      { id: 'patternCirc', title: 'Круговой', aliases: ['parc'] }
    ]
  },
  { id: 'cutout', title: 'Вырез', tool: 'cutout', aliases: ['cut'], key: 'Shift+C' },
  /* назначение сущности: нарисованная геометрия → операция детали */
  { id: 'assign', title: 'Назначить сущность', tool: 'assign', aliases: ['as'], key: 'Shift+A' },
  /* JOIN/EXPLODE — работа с контуром как с объектом (AutoCAD) */
  { id: 'join', title: 'Соединить в контур', tool: 'join', aliases: ['jn'], key: 'Shift+O' },
  { id: 'explode', title: 'Разорвать контур', tool: 'explode', aliases: ['ex'], key: 'Shift+R' },
  { id: 'union', title: 'Объединить контуры', tool: 'union', aliases: ['m'], key: 'M' }
];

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
