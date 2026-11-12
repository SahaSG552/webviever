// format.js — ФОРМАТ ЛИСТА и его настройка.
// Всё, что можно менять при выгрузке, собрано здесь: бумага, поля, рамка,
// штамп, состав листов, что показывать в видах и таблицах, размеры шрифтов
// и толщины линий. Пользовательский патч сливается с умолчаниями mergeFormat().

/** Форматы бумаги (мм, портрет). */
export const PAPER = {
  A5: { w: 148, h: 210 },
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  A2: { w: 420, h: 594 },
  A1: { w: 594, h: 841 },
  Letter: { w: 215.9, h: 279.4 }
};

/** Стандартные масштабы (коэффициент уменьшения): 1:1, 1:2, 1:2.5, 1:5, 1:10, 1:20. */
export const SCALES = [1, 0.5, 0.4, 0.25, 0.2, 0.1, 0.05];

/** Умолчания формата — «как в БАЗИС»: альбомный A4, рамка, штамп справа внизу. */
export const DEFAULT_FORMAT = {
  paper: 'A4',
  orientation: 'landscape',
  margin: { l: 10, r: 10, t: 10, b: 10 },
  frame: true,

  title: {
    enabled: true,          // титульный лист
    mode: 'blocks',         // 'blocks' — общий вид + сборки блоков, 'single' — один титул
    perspective: true,      // вставлять снимок 3D-сцены
    positions: false,       // таблица позиций деталей на титуле (номера — в спецификации)
    callouts: 'local',      // 'local' — номер у детали (как в БАЗИС), 'ring' — по кольцу
    blocks: true,           // схемы сборок блоков (между общим видом и чертежами деталей)
    blockDepth: 'auto'      // уровень вложенности блоков: 1 | 2 | 3 | 'auto'
  },

  spec: {
    enabled: true,          // лист спецификации
    blocks: true,           // спецификация к каждому блоку (после схемы сборки)
    panels: true,           // таблица панелей
    profiles: true,         // таблица профилей (экструзий)
    hardware: true          // таблица фурнитуры
  },

  // чертежи профилей (проекция + сечение) — в конце комплекта
  profiles: {
    enabled: true
  },

  detail: {
    enabled: true,
    columns: 1,             // одна деталь на лист
    rows: 1,                // рядов на листе
    twoSided: true,         // деталь с обработкой с двух сторон → два листа
    blankView: false,       // «заготовка / лицевая в модели» рядом с видом
    backView: true,         // показывать обратную сторону (если twoSided — отдельным листом)
    dims: true,             // размерные цепочки по БАЗИС
    holeTable: true,        // таблица сверления
    grooves: true,          // пазы: траектория + таблица
    edges: true,            // кромки: выделение граней + примечание
    grain: true,            // стрелки направления текстуры
    positions: true,        // номера позиций (Поз) в заголовке детали
    gutter: 5               // отступ вида от таблицы и штампа, мм
  },

  titleBlock: {
    enabled: true,
    width: 120,
    height: 15,             // компактный штамп-полоса внизу листа
    logo: true,             // блок «логотип» (можно заменить своим текстом/картинкой)
    logoText: 'БАЗИС',
    fields: ['pos', 'partNo', 'size', 'thickness', 'qty', 'material']
  },

  // ─────────────────────────────────────────────────────────────
  // КОМПОНОВКА ЛИСТА ДЕТАЛИ — «контейнеры» элементов.
  //
  // Каждый элемент чертежа живёт в своём контейнере (прямоугольник в мм листа).
  // Если координаты не заданы (null) — элемент встаёт по АВТО-компоновке
  // (как раньше: вид слева, таблицы в правой колонке, штамп внизу).
  // Если заданы — элемент рисуется именно там и вписывается в контейнер:
  // вид масштабируется под него, таблицы ужимаются по высоте/ширине.
  //
  // Контейнеры задаёт визуальный редактор (draw-editor.html).
  // ─────────────────────────────────────────────────────────────
  layout: {
    // контейнеры: x, y — левый верхний угол (мм листа), w, h — размер
    view:    { x: null, y: null, w: null, h: null, visible: true },
    ops:     { x: null, y: null, w: null, h: null, visible: true },
    grooves: { x: null, y: null, w: null, h: null, visible: true },
    edges:   { x: null, y: null, w: null, h: null, visible: true },
    title:   { x: null, y: null, w: null, h: null, visible: true },

    // Знак ЛСК (локальная система координат) — СНАРУЖИ выбранного угла
    // таблицы операций:
    //  anchor  — к чему привязан ('ops' — угол таблицы операций, 'view' — вида);
    //  corner  — от какого угла отходить: 'bl' | 'br' | 'tl' | 'tr';
    //  offset  — РАВНОМЕРНЫЙ отступ центра кружка от угла наружу по обеим
    //            осям, мм (40 px в редакторе при 3 px/мм = 13.3 мм);
    //  circle  — радиус кружка в центре знака, мм;
    //  arm     — длина луча оси, мм; 0 — авто (4.5 × кегль таблицы);
    //  labels  — подписи X/Y/ЛСК (в БАЗИС их нет — по умолчанию выключены).
    lsk: {
      anchor: 'ops',
      corner: 'bl',
      offset: 10,             // 30 px при 3 px/мм — требование редактора
      circle: 1.2,             // радиус 1.2 мм (диаметр 2.4 мм)
      arm: 22,                 // лучи ЛСК по эталону БАЗИС
      labels: false
    },

    // Выноски кромок (номер облицовки у детали):
    //  mode   — 'outside' (сразу за габаритом) | 'far' (за полем размеров)
    //           | 'inside' (внутри детали);
    //  distance — доп. отступ от габарита, мм (для 'far' — от поля размеров).
    callout: {
      mode: 'outside',
      distance: 0,
      radius: 1.2
    },

    // Таблицы: состав и порядок колонок, сортировка строк.
    // Ключи колонок: ops — n|d|h|x|y|type, edges — n|mat|t|w|len,
    //                grooves — n|w|d|side|off.
    tables: {
      ops: {
        columns: ['n', 'd', 'h', 'x', 'y', 'type'],
        sort: 'index',            // 'index' | 'x' | 'y' | 'd'
        ascending: true
      },
      edges: {
        columns: ['n', 'mat', 't', 'w', 'len'],
        sort: 'index',
        ascending: true
      },
      grooves: {
        columns: ['n', 'w', 'd', 'side', 'off'],
        sort: 'index',
        ascending: true
      }
    }
  },

  header: {
    enabled: true,
    height: 8,
    // в шапке — только заказ и описание изображаемого на чертеже
    fields: ['order', 'title']
  },

  text: {
    size: 3.0,              // обычный текст (мм)
    dim: 2.4,               // размеры
    table: 2.2,             // таблицы
    row: 2.9,               // высота строки таблицы (мм)
    title: 4.2              // заголовки листов
  },

  line: {
    thin: 0.13,             // тонкая (контур детали)
    thick: 0.35,            // толстая (облицовка, граница)
    dim: 0.13,              // размерные линии
    table: 0.18,            // линии таблиц
    frame: 0.5              // рамка листа
  },

  scale: 'auto',            // 'auto' | число (коэффициент)
  scaleList: SCALES,

  locale: 'ru'              // 'ru' — запятая как десятичный разделитель
};

/** Глубокое слияние патча настроек с базой. */
export function mergeFormat(base, patch) {
  if (!patch || typeof patch !== 'object') return clone(base);
  const out = clone(base);
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = mergeFormat(out[k], v);
    } else if (v !== undefined) {
      out[k] = clone(v);
    }
  }
  return out;
}

function clone(v) {
  if (Array.isArray(v)) return v.map(clone);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = clone(v[k]);
    return o;
  }
  return v;
}

/** Размер листа (мм) с учётом ориентации. */
export function sheetSize(format) {
  const p = PAPER[format.paper] || PAPER.A4;
  return format.orientation === 'portrait'
    ? { w: p.w, h: p.h }
    : { w: p.h, h: p.w };
}

/**
 * Подпись числа в формате листа: ru — «12,5», en — «12.5».
 */
export function fmtNum(v, locale = 'ru') {
  if (v == null || !isFinite(v)) return '';
  const r = Math.round(v * 1000) / 1000;
  const s = String(r);
  return locale === 'en' ? s : s.replace('.', ',');
}

/** Выбор масштаба: наибольший из списка, при котором деталь влезает в рамку. */
export function pickScale(need, avail, list = SCALES) {
  for (const s of list) {
    if (need * s <= avail) return s;
  }
  return list[list.length - 1];
}

/**
 * Масштаб по предельному коэффициенту: наибольший из списка, не превышающий kFit.
 * Если ни один стандартный не подходит — берётся сам kFit (иначе деталь не влезет).
 */
export function fitScale(kFit, list = SCALES) {
  if (!(kFit > 0)) return list[list.length - 1];
  for (const s of list) {
    if (s <= kFit + 1e-9) return s;
  }
  return kFit;
}

/** Подпись масштаба: 1 → «1:1», 0.5 → «1:2». */
export function scaleLabel(s) {
  if (!s) return '';
  if (s >= 1) return '1:' + Math.round(1 / s);
  return '1:' + Math.round(1 / s);
}
