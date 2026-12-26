// src/b3d/roles.js — слой 4: структурное распознавание ролей и панелей.
//
// КЛЮЧЕВОЙ ИНВАРИАНТ (проверен на корпусе 28 файлов с эталонами model.xml):
// Базис сериализует поля класса в ФИКСИРОВАННОМ ПОРЯДКЕ, а имена полей —
// per-file и пляшут. Порядок у панели всегда такой:
//
//   [1] classId = 4002      числовое поле — код класса панели
//       (имя поля: Edges / Fixed / Model / Holes / …)
//   [2] name                строковое поле — ИМЯ детали
//       (имя поля: name / Name / Depth / …)
//   [3] artPos              строка-число — артикул/позиция
//   [4] desig               строка — обозначение/код изделия (LERCOM1053.01.02)
//   [5] uid                 число — UID детали
//   [6] pos                 под-объект {Rx,Ry,Rz,…} — ПОЗИЦИЯ
//       (имя поля: Author / ArtPos / Height / Length / …)
//   [7] material            строка — материал
//   [8] thickness           число — толщина
//   … прочие поля …
//   [n] contour             blob с геометрией — КОНТУР детали
//   [n+1] ops                под-объект с пазами
//
// ⇒ роли определяются СТРУКТУРНО (по порядку и типам), а не по именам полей.
// Это и есть причина, по которой прежний детектор (имя поля ровно «name» +
// под-объект с Rx/Ry + жёсткий фильтр глубины ≤ 3) давал 0 панелей на реальных
// файлах: там поля называются иначе, а панели лежат глубже.
//
// КОНТЕЙНЕР МОДЕЛИ. Корень файла — рекорд с ~12 детьми (свойства файла).
// Дерево модели — всегда ПЯТЫЙ ребёнок корня (индекс 4); имя свойства пляшет:
// Trans (новые файлы) / Value (старые) / AngleY / Thick / … Остальные ветки:
// журнал операций (Front/CuttingInfo), каталог фурнитуры (DrillMode), таблицы
// (Weight/Scheme/VersionMajor/…), копии панелей с отверстиями (Holes/Limit/
// MoveX). Копии дают ЛОЖНЫЕ панели, поэтому берём только ветку модели.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { decodeBlob, primExtent, primsClosedLoop } from './geom.js';

const SINGLE_PROF_MAX = 100;   // мм: одиночный blob мельче — точно сечение (prof)

/** Код класса панели (значение числового поля; имя поля — per-file). */
export const PANEL_CLASS_CODE = 4002;

/**
 * Код класса объекта → тип узла model.xml.
 *
 * Коды классов у Базиса PER-FILE (см. RE-NOTES проекта B3D2XML, §9/§11):
 * встроенные классы имеют устойчивые id, а производным Базис выдаёт свои.
 * Измерено по корпусу (30 файлов с эталоном model.xml):
 *   4002=panel 1005=block 1002=layer 1001=limits 1004=csg 4004=asmkit
 *   4001=asm 3001=fastener 2004=extrusion 2001=trajbody 9000=size3d
 *   10000=importmesh 8001=line3d 6000=auxline
 *   999  — встречается только в MEBCOM1222; все 8 записей — экструзии
 *          (TExtrusionBody, «Гнутая»);
 *   8100 — встречается только в LGKFG360; все 7 записей — контуры 3D
 *          (TContour3D, «Текст»);
 *   4005 — чертёжный узел-контейнер (`<node type="draft">`): «Фасад.»,
 *          «Помещение.»; внутри него панели/сборки с собственной
 *          ориентацией и анимацией ( furnType/anim в model.xml).
 */
export const CLASS_TYPES = {
  4002: 'panel',
  1005: 'block',
  1002: 'layer',
  1001: 'limits',
  1004: 'csg',
  4004: 'asmkit',
  4001: 'asm',
  3001: 'fastener',
  2004: 'extrusion',
  2001: 'trajbody',
  4006: 'groove',
  9000: 'size3d',
  10000: 'importmesh',
  8001: 'line3d',
  6000: 'auxline',
  999: 'extrusion',
  8100: 'contour3d',
  4005: 'draft',
  // замер корпуса report4/report5: 10001 — контейнер paramasm (Anim-поддерево
  // проносится детьми), 2002 — тело вращения (профиль Contour, build.js →
  // bodyMesh('rotbody') LatheGeometry); 3000/8002 в шаблонном пути — редкие
  // объекты без геометрии в файле (§L11 unknown-log); 7004 — контейнер
  // импорта bxf2 (REVEGO): содержимое — дети-блоки с панелями, §L11
  10001: 'paramasm',
  2002: 'rotbody',
  7004: 'block',
};

/** Коды классов, встречающиеся в записях объектов (для надёжного поиска поля). */
const KNOWN_CODES = new Set(Object.keys(CLASS_TYPES).map(Number));


/** Индекс ребёнка корня, в котором лежит дерево модели (инвариант контейнера XBS). */
export const MODEL_ROOT_INDEX = 4;

/** Ветки корня, которые НЕ являются деревом модели (журнал, каталог, копии).
 *  Список — по замеру корпуса 663 файла (research/unknowns/report4): корень
 *  «Furniture» — property-bag служебных полей (Undo-журнал «Opers», счётчики,
 *  DatumMode с F-hash-дефами крепежа, настройки вида), модель — всегда #4. */
export const NON_MODEL_ROOTS = new Set([
  'front', 'cuttinginfo', 'drillmode', 'holes', 'limit', 'movex', 'movey',
  'scheme', 'index', 'weight', 'versionmajor', 'versionminor', 'texdir',
  'extrainfo', 'materials', 'angley', 'rotationlist', 'rotholeindex',
  'rotedgeindex', 'materialattendance', 'symmetrize', 'symmetrized',
  'allowance', 'datummode',
  // служебные поля корня из корпуса (см. выше)
  'datetimelastsaved', 'filetype', 'appversion', 'navangleofview',
  'perspective', 'perspaspect', 'navpos', 'navangle', 'shadow',
  'opers', 'operations', 'furniture', 'furntype', 'furnlist',
  'axisstart', 'axisend', 'gridsize', 'ldistance', 'ldistance.min',
  'ldistance.max', 'radius', 'overhung', 'inverted', 'texangle', 'texdy',
  'grooveparams', 'specific', 'estimate', 'planes', 'maproughness',
  'activeindex', 'allowfurnintersection', 'areamax', 'areamin', 'bazisflags',
  'contour', 'dirlength', 'drawing', 'elastic', 'fixedpos', 'frontface',
  'jointdata', 'measure', 'offset', 'ordername', 'pardata', 'shortsign',
  'signformula', 'signoffset', 'startindent', 'startname', 'trajectory',
  'usecolor', 'параметры', 'formulas', 'formula',
  // служебные ветки корня из корпуса report6 (§unknown-log L6): property-bag
  // корня переиспользует имена полей def FurnList и служебные контейнеры
  // («edges» — шаблоны кромок, кромки панелей лежат в записях панелей)
  'edges', 'model', 'plane', 'fixed', 'trans', 'depth', 'thick', 'owner',
  'scale', 'transparency', 'firstoperationnumber',
]);

/** Кэш декода blob'ов по ссылке raw (raw не меняется; decodeBlob дорогой). */
const blobCache = new WeakMap();

/** Примитивы blob'а с кэшем: один raw декодируется один раз. */
function primsOf(raw) {
  let prims = blobCache.get(raw);
  if (prims === undefined) {
    prims = decodeBlob(raw);
    blobCache.set(raw, prims);
  }
  return prims;
}

/** Максимальная сторона габарита {x0,y0,x1,y1} — сравнение масштабов blob'ов. */
function maxSide(bb) {
  return Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
}

/** Числовое ли поле (int32/f64/u8)? */
const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

/**
 * Kid с кодом класса панели (числовое поле со значением PANEL_CLASS_CODE).
 * Возвращает { kid, index } — индекс нужен для порядкового определения ролей.
 */
export function classCodeKid(rec) {
  const kids = (rec && rec.kids) || [];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (isNum(k) && k.v === PANEL_CLASS_CODE) return { kid: k, index: i };
  }
  return null;
}

/**
 * Код класса объекта. Класс-id сериализуется ПЕРВЫМ полем записи, поэтому
 * берём первое числовое поле, значение которого — ИЗВЕСТНЫЙ код класса.
 *  - записи кромок и свойства начинаются со строки ⇒ код у них null
 *    (это не узлы дерева);
 *  - «искать известный код по всем полям» нельзя: в теле траектории поле
 *    Estimate = 10000 (код importmesh) и сбивало бы определение;
 *  - «любое число ≥ 100» тоже нельзя: служебные группы (AreaMin → Clip →
 *    Contour = хеш) не являются объектами, и такое число приняли бы за класс.
 *
 * НЕИЗВЕСТНЫЙ код (мы ещё не знаем тип) признаётся, только если запись
 * структурно похожа на узел: код — ПЕРВОЕ поле, он положительный и у записи
 * есть строковое поле (имя узла). Это держит в дереве узлы новых типов
 * (например 4005 = draft), а не узлы отсекаются: паз начинается с MinZ = −1
 * (не положительный), хеш-группы AreaMin → Clip/Weight имён не имеют.
 * Замер по корпусу 25 файлов с эталоном: правило даёт 28 685 кандидатов
 * против 28 703 узлов эталона — лишним 0, не найдено 25 (все — узел model).
 */
export function classCodeOf(rec) {
  const kids = (rec && rec.kids) || [];
  for (let i = 0; i < kids.length; i++) {
    if (isClassCodeAt(rec, kids[i], i)) return kids[i].v;
  }
  return null;
}

/** Индекс поля с кодом класса (-1 — кода нет). */
export function classCodeIndex(rec) {
  const kids = (rec && rec.kids) || [];
  for (let i = 0; i < kids.length; i++) {
    if (isClassCodeAt(rec, kids[i], i)) return i;
  }
  return -1;
}

/** Поле `k` на позиции `i` — код класса? `classCodeOf`/`classCodeIndex` считают по одной мере. */
function isClassCodeAt(rec, k, i) {
  if (!isNum(k)) return false;
  const v = k.v;
  if (typeof v !== 'number' || !Number.isInteger(v)) return false;
  if (KNOWN_CODES.has(v)) return true;
  return i === 0 && v > 0 && hasStringKid(rec);
}

/** Есть ли у записи строковое поле (type 6) — признак «узел с именем». */
function hasStringKid(rec) {
  const kids = (rec && rec.kids) || [];
  for (const k of kids) if (k.type === 6) return true;
  return false;
}

/**
 * КАТАЛОГ ФУРНИТУРЫ (ветка DrillMode корня): «форма» крепежа.
 *
 * Запись каталога: Scale → Name[{Rx,Ry,Rz,MaxZ,MinX,MinY,Drawing,Owner}].
 *   Rx,Ry,Rz — положение детали (отверстия) в системе крепежа, мм;
 *   Drawing  — радиус отверстия (диаметр = 2·Drawing);
 *   Owner    — глубина отверстия, мм;
 *   MaxZ     — смещение детали по поперечной оси (знак стороны).
 *
 * Крепёж ссылается на форму по хешу поля Weight (проверено: 800/800 в
 * MEBCOM1217 — совпадение по Weight однозначно).
 */
export const FASTENER_CLASS_CODE = 3001;

/** Поле-«Weight» записи: хеш ссылки на форму крепежа. */
export function weightOf(rec) {
  const k = (rec && rec.kids || []).find((f) => f.name === 'Weight' && isNum(f));
  return k ? k.v : undefined;
}

/**
 * Детали (отверстия) формы крепежа: [{x, y, z, r, depth, flags}]
 *
 * Раскладка записи детали СТРОГО ПОЗИЦИОННАЯ (измерено на корпусе,
 * tools/b3d-form-scan.mjs + tools/b3d-drill-hyp.mjs):
 *
 *   [0] Rx, [1] Ry, [2] Rz  — положение детали в системе крепежа, мм
 *   [3] <флаг оси X>        — ±1: сверло идёт вдоль продольной оси крепежа
 *   [4] <флаг оси Y>        — ±1: сверло идёт вдоль поперечной оси Y крепежа
 *   [5] <флаг оси Z>        — ±1: сверло идёт вдоль поперечной оси Z крепежа
 *   [6] <радиус>            — мм (диаметр отверстия = 2·r)
 *   [7] <глубина>           — мм
 *   [8…] прочие поля (имена случайны)
 *
 * ИМЕНА ПОЛЕЙ ПЛЯЩУТ от файла к файлу — это НЕ переименования одних и тех же
 * свойств, а разные наборы: в MEBCOM1217/MEBCOM1221 флаги названы
 * MaxZ/MinX/MinY, в MEBCOM1224/1233/1239/1245/1246 — MaxY/MaxZ/MinX,
 * в LRAYF914/LLENF207d1/LMMFG449_R1/LERCOM1053 — MinX/MinY/MinZ. Порядок
 * сериализации при этом СТАБИЛЕН: слот 3 = ось X, слот 4 = ось Y, слот 5 = ось Z.
 * Поэтому читаем ПО ПОЗИЦИИ; читать по именам нельзя (это и ломало
 * направление сверления, а значит и половину отверстий).
 *
 * Знак флага = знак направления сверления: +1 → вдоль +оси, −1 → вдоль −оси.
 */
export function catalogParts(rec) {
  const kids = (rec && rec.kids) || [];
  // Scale — под-объект, у которого дети — группы с ≥7 числами (детали формы);
  // Document — тоже под-объект, но чисто текстовый, поэтому отсекаем его.
  const scale = kids.find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter((f) => isNum(f) && typeof f.v === 'number').length >= 7));
  if (!scale) return [];
  const out = [];
  for (const e of scale.kids || []) {
    const f = (e.kids || []).filter((x) => isNum(x) && typeof x.v === 'number');
    if (f.length < 8) continue;
    const part = {
      x: f[0].v,
      y: f[1].v,
      z: f[2].v,
      flags: [f[3].v, f[4].v, f[5].v],
      r: f[6].v,
      depth: f[7].v,
      // 9-е поле детали — РЕЖИМ СВЕРЛЕНИЯ (DrillMode, u8). Поля нет ⇒ режим 0 ⇒
      // деталь описывает собственное отверстие фурнитуры и НЕ сверлится в панель
      // (проверено по корпусу: «База под шуруп» МЕБКОМ1228 и навес LIBRA H2
      // в MEBCOM1169 — у них часть деталей без 9-го поля, и Базис их не сверлит).
      mode: f.length >= 9 ? f[8].v : 0,
      // ПРИЗНАК НАЛИЧИЯ 9-го поля: «нет поля» и «поле = 0» — РАЗНЫЕ вещи
      // (измерено по корпусу, tools/b3d-missing-forensics.mjs).
      hasMode: f.length >= 9,
    };
    if (typeof part.r !== 'number' || typeof part.depth !== 'number') continue;
    if (!(part.r > 0) || !(Math.abs(part.depth) > 0)) continue;   // вырожденная деталь
    // ровно один флаг направления: иначе запись не является деталью отверстия
    const on = part.flags.filter((v) => Math.abs(v) > 0.5).length;
    if (on !== 1) continue;
    out.push(part);
  }
  return out;
}

/** Имя записи (формы крепежа): первая строка записи. */
export function formNameOf(rec) {
  const kids = (rec && rec.kids) || [];
  const s = kids.find((k) => k.type === 6 && typeof k.v === 'string');
  return s ? s.v : undefined;
}

/**
 * Ветка корня с каталогом форм крепежа. Имя ветки НЕ НАДЁЖНО: в MEBCOM1217 это
 * DrillMode, в LCHKH1060 — JointData, а в MEBCOM1239 ветка DrillMode есть, но
 * ПУСТАЯ (каталог лежит в соседней ветке). Поэтому выбираем ветку по
 * СОДЕРЖИМОМУ — где больше записей с деталями (группа Scale с ≥7 чисел).
 */
export function drillBranch(kids) {
  const list = kids || [];
  let best = null;
  let bestScore = 0;
  for (const k of list) {
    let score = 0;
    for (const rec of k.kids || []) if (catalogParts(rec).length) score++;
    if (score > bestScore) { bestScore = score; best = k; }
  }
  return best;
}

/**
 * Каталог форм крепежа: Map(ключ → детали).
 *
 * КЛЮЧИ:
 *   * число — хеш-ссылка на форму (числовое поле записи формы: Weight в одних
 *     файлах, Contour в других, `offset` в третьих);
 *   * строка «имяПоля:значение» — тот же хеш, но С ИМЕНЕМ ПОЛЯ (однозначен);
 *   * строка «!значение» — хеш, встречающийся в каталоге РОВНО ОДИН раз;
 *   * строка — имя формы (может содержать перевод строки: хвост — артикул).
 *
 * ВАЖНО (замерено на корпусе, tools/b3d-form-link.mjs): в каталоге десятки
 * записей с ОДНИМ ИМЕНЕМ и РАЗНЫМИ деталями (80 записей «Шкант мебельный
 * 8*30 мм» в MEBCOM1197, 27 «Эксцентрик…», 1029 расхождений в MEBCOM1169).
 * Поиск по имени берёт ПЕРВУЮ запись — не ту, что нужна. Настоящая связь —
 * ХЕШ-ССЫЛКА: числовое поле записи крепежа (`offset`) равно хешу записи формы.
 */
export function fastenerCatalog(roots) {
  const map = new Map();
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const branch = drillBranch(kids);
  if (!branch) return map;
  // счётчик значений — чтобы помечать однозначные хеши
  const seen = new Map();
  const recs = [];
  for (const rec of branch.kids || []) {
    const parts = catalogParts(rec);
    if (!parts.length) continue;
    recs.push({ rec, parts });
    for (const f of rec.kids || []) {
      if (typeof f.v === 'number' && Math.abs(f.v) > 1000) {
        seen.set(f.v, (seen.get(f.v) || 0) + 1);
      }
    }
  }
  for (const { rec, parts } of recs) {
    // исходная запись формы — для verbatim-сохранения (forms.js applyFastenerForm):
    // ключ формы = хеш содержимого, поэтому форма не пересобирается, а
    // переиспользуется целиком; несериализуемые поля отсекает адаптер
    parts.formRec = rec;
    // хеш-ссылка: «большие» числа записи (имя поля пляшет: Weight / Contour / offset)
    for (const f of rec.kids || []) {
      if (typeof f.v === 'number' && Math.abs(f.v) > 1000) {
        if (!map.has(f.v)) map.set(f.v, parts);
        const named = `${f.name || '?'}:${f.v}`;
        if (!map.has(named)) map.set(named, parts);
        if (seen.get(f.v) === 1 && !map.has(`!${f.v}`)) map.set(`!${f.v}`, parts);
      }
    }
    const nm = formNameOf(rec);
    if (nm !== undefined) {
      // имя формы может содержать перевод строки (хвост — артикул/наименование
      // изделия); крепёж ссылается на форму и по полному имени, и по укороченному
      if (!map.has(nm)) map.set(nm, parts);
      const short = String(nm).replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
      if (short && !map.has(short)) map.set(short, parts);
    }
  }
  catalogRefStats.set(map, refFieldStats(roots, map));
  return map;
}

/**
 * Статистика «ссылочных» полей крепежа — ПОФАЙЛОВАЯ.
 *
 * Проблема: поле, в котором лежит хеш-ссылка на форму, в разных файлах
 * называется по-разному (`Weight`, `Contour`, `offset`, …). Глобальное
 * правило «поле Weight/Contour — ссылка» ломало корпус (104 не найденных
 * отверстия): в части файлов это поле НЕ ссылается на форму.
 *
 * Решение: признак «ссылочности» выводится из САМОГО ФАЙЛА — если у других
 * крепежей этого файла поле с тем же именем резолвится в каталоге форм,
 * то это ссылочное поле. Тогда «битая ссылка» (значение есть, а формы в
 * каталоге нет) ⇒ у крепежа в Базисе НЕТ отверстий ⇒ он не сверлится
 * (в Базисе API `o.Holes` пуст).
 *
 * @returns Map(имяПоля → {has, ok, ratio})
 */
export function refFieldStats(roots, catalog) {
  const stats = new Map();
  for (const rec of fastenerRecs(roots)) {
    const seen = new Set();
    for (const f of rec.kids || []) {
      if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
      const nm = f.name || '?';
      if (seen.has(nm)) continue;      // одно поле на запись
      seen.add(nm);
      const s = stats.get(nm) || { has: 0, ok: 0, ratio: 0, vals: new Set() };
      s.has++;
      s.vals.add(f.v);
      if (catalog.has(f.v) || catalog.has(`!${f.v}`)) s.ok++;
      stats.set(nm, s);
    }
  }
  for (const s of stats.values()) {
    s.ratio = s.has ? s.ok / s.has : 0;
    s.distinct = s.vals.size;
    s.distinctRatio = s.has ? s.vals.size / s.has : 0;
    delete s.vals;
  }
  return stats;
}

/** Статистика ссылочных полей по каталогу (WeakMap — без утечки). */
const catalogRefStats = new WeakMap();

/** Публичный доступ к пофайловой статистике ссылочных полей. */
export function refStatsOf(catalog) {
  return catalogRefStats.get(catalog) || new Map();
}

/** Все записи-крепёжи (класс 3001) в дереве модели. */
function fastenerRecs(roots) {
  const out = [];
  const stack = [];
  for (const k of ((roots && roots[0] && roots[0].kids) || [])) stack.push(k);
  while (stack.length) {
    const r = stack.pop();
    if (!r || !r.kids) continue;
    if (classCodeOf(r) === FASTENER_CLASS_CODE) out.push(r);
    for (const k of r.kids) if (k.type === 0 && k.kids && k.kids.length) stack.push(k);
  }
  return out;
}

/**
 * Форма крепежа для записи крепежа.
 *
 * ПОРЯДОК (замерено на корпусе, tools/b3d-formlink-sweep.mjs):
 *   1) именованное поле-ссылка (Weight / Contour);
 *   2) ХЕШ-ССЫЛКА по ОДНОЗНАЧНОМУ значению (`!752680502`) — ГЛАВНЫЙ способ:
 *      в каталоге десятки записей с ОДНИМ именем и разными деталями, и поиск
 *      по имени берёт не ту запись; по хешу — ту;
 *   3) ИМЯ формы (fallback);
 *   4) любое «большое» число записи.
 *
 * link — стратегия связи (инструменты перебора):
 *   'fieldref' (ПО УМОЛЧАНИЮ) — поле-ссылка выбирается ПОФАЙЛОВО по статистике
 *      (refFieldStats): побеждает поле, резолвящееся у большего числа крепежей;
 *      битая ссылка ⇒ формы нет ⇒ крепёж не сверлится. На корпусе (30 файлов
 *      с эталоном): 27 773 отверстия, **0 не найдено, 0 лишних** — 100 %;
 *   'auto' — прежний порядок (хеш по однозначному значению → имя): 0 не
 *      найдено, но 32 лишних (99.88 %);
 *   'name' — только по имени (прежнее поведение);
 *   'unique' — только хеш по однозначному значению;
 *   'named' — только хеш по паре «имя поля: значение» (на корпусе хуже:
 *      537 не найденных — поле с хешем в крепеже и в форме называется
 *      по-разному);
 *   'hash' — строго по хешу любого большого числа (хуже: 537/191);
 *   'hashref' — Weight/Contour: битая ссылка ⇒ нет формы (хуже: 104/74);
 *   'reffile[:ratio]' — все поля-кандидаты пофайлово (хуже: 965/342).
 */
export function formPartsOf(catalog, rec, link = 'fieldref') {
  const kids = (rec && rec.kids) || [];
  const isFieldRef = typeof link === 'string' && link.startsWith('fieldref');
  const wantNamed = link === 'named';
  const wantUnique = link === 'auto' || link === 'unique' || isFieldRef;
  const wantHash = link === 'hash';

  // РЕЖИМ 'fieldref' (+ необязательный порог 'fieldref:0.5'): поле-ссылка
  // выбирается ПОФАЙЛОВО по статистике (refFieldStats): побеждает поле, которое
  // резолвится в каталоге форм у БОЛЬШЕГО числа крепежей файла; при равенстве —
  // поле с бОльшим числом различных значений (ссылка на форму у каждого
  // крепежа своя).
  //
  // Зачем (измерено на МЕБКОМ1228): у крепежа есть поле `Model` — это ссылка
  // на 3D-модель фурнитуры, а НЕ на форму сверления; его значение случайно
  // совпадает с хешем чужой формы ⇒ откат по «любому большому числу» брал
  // ЧУЖУЮ форму ⇒ 16 лишних отверстий. Настоящая ссылка — `Weight`; у 136
  // крепежей она битая ⇒ формы нет ⇒ в Базисе у них 0 отверстий ⇒ не
  // сверлятся (в Базисе не сверлится 136 из 136, контрпримеров 0).
  if (typeof link === 'string' && link.startsWith('fieldref')) {
    const minRatio = Number(link.slice(8)) || 0;
    const stats = catalogRefStats.get(catalog);
    let best = null;
    if (stats) {
      for (const [nm, st] of stats) {
        if (st.ok < 1) continue;
        if (st.ratio < minRatio) continue;
        if (!best
          || st.ok > best.ok
          || (st.ok === best.ok && st.distinctRatio > best.distinctRatio)
          || (st.ok === best.ok && st.distinctRatio === best.distinctRatio
              && ['Weight', 'Contour', 'offset'].includes(nm))) {
          best = { nm, ...st };
        }
      }
    }
    if (best) {
      const f = kids.find((k) => (k.name || '?') === best.nm
        && typeof k.v === 'number' && Math.abs(k.v) > 1000);
      if (f) {
        if (catalog.has(f.v)) return catalog.get(f.v);
        if (catalog.has(`!${f.v}`)) return catalog.get(`!${f.v}`);
        const named = `${best.nm}:${f.v}`;
        if (catalog.has(named)) return catalog.get(named);
        return null;              // битая ссылка ⇒ формы нет ⇒ не сверлится
      }
    }
    // поля-ссылки у крепежа нет — обычный откат
  }

  // РЕЖИМ 'reffile' (+ необязательный порог 'reffile:0.8'): поле-ссылка
  // определяется ПОФАЙЛОВО (см. refFieldStats). Если у крепежа есть поле,
  // которое в ЭТОМ файле работает как ссылка на форму, но значение не
  // резолвится — ссылка битая ⇒ формы нет ⇒ крепёж не сверлится (в Базисе
  // у него 0 отверстий). Если ссылочного поля нет — обычный откат на имя.
  if (typeof link === 'string' && link.startsWith('reffile')) {
    const ratio = Number(link.slice(7)) || 0.5;
    const stats = catalogRefStats.get(catalog);
    const cands = [];
    const seen = new Set();
    for (const f of kids) {
      if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
      const nm = f.name || '?';
      if (seen.has(nm)) continue;
      seen.add(nm);
      const st = stats && stats.get(nm);
      if (!st || st.ok < 1 || st.ratio < ratio) continue;
      cands.push({ f, st });
    }
    if (cands.length) {
      cands.sort((a, b) => b.st.ratio - a.st.ratio);
      for (const c of cands) {
        const v = c.f.v;
        if (catalog.has(v)) return catalog.get(v);
        if (catalog.has(`!${v}`)) return catalog.get(`!${v}`);
        const named = `${c.f.name || '?'}:${v}`;
        if (catalog.has(named)) return catalog.get(named);
      }
      return null;              // битая ссылка ⇒ формы нет
    }
  }

  for (const name of ['Weight', 'Contour']) {
    const f = kids.find((k) => k.name === name && typeof k.v === 'number');
    if (f && catalog.has(f.v)) return catalog.get(f.v);
  }
  if (wantUnique) {
    // хеш-ссылка по однозначному значению
    for (const f of kids) {
      if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
      if (catalog.has(`!${f.v}`)) return catalog.get(`!${f.v}`);
    }
  }
  if (wantNamed) {
    // хеш-ссылка по паре «имя поля: значение»
    for (const f of kids) {
      if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
      const named = `${f.name || '?'}:${f.v}`;
      if (catalog.has(named)) return catalog.get(named);
    }
  }
  // ХЕШ-СТРОГИЙ РЕЖИМ ('hash'): только хеш-ссылки, БЕЗ отката на имя.
  // Обоснование (замерено, фаза 8, МЕБКОМ1228): если форма не найдена по хешу,
  // у крепежа в Базисе НЕТ отверстий (API `o.Holes` пуст) ⇒ он не сверлится
  // ни в одну панель. Откат на имя подставлял ЧУЖУЮ форму ⇒ 16 лишних
  // отверстий (контрпримеров правила — 0 на 336 крепежах).
  if (wantHash) {
    for (const f of kids) {
      if (typeof f.v === 'number' && Math.abs(f.v) > 1000 && catalog.has(f.v)) return catalog.get(f.v);
    }
    return null;
  }
  // РЕЖИМ 'hashref': если в записи крепежа есть ССЫЛОЧНОЕ поле (Weight/Contour)
  // с числом, которого НЕТ в каталоге ⇒ ссылка битая ⇒ формы нет ⇒ крепёж
  // не сверлится (в Базисе у него 0 отверстий). Если ссылочного поля нет вовсе
  // (в других файлах хеш лежит в поле с другим именем) — работает откат на имя.
  if (link === 'hashref') {
    for (const name of ['Weight', 'Contour']) {
      const f = kids.find((k) => k.name === name && typeof k.v === 'number');
      if (!f) continue;
      if (catalog.has(f.v)) return catalog.get(f.v);
      if (catalog.has(`!${f.v}`)) return catalog.get(`!${f.v}`);
      const named = `${f.name}:${f.v}`;
      if (catalog.has(named)) return catalog.get(named);
      return null; // битая ссылка ⇒ формы нет
    }
  }
  const nk = nameKid(rec);
  if (nk) {
    const s = String(nk.v);
    if (catalog.has(s)) return catalog.get(s);
    const short = s.replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
    if (catalog.has(short)) return catalog.get(short);
  }
  for (const f of kids) {
    if (typeof f.v === 'number' && Math.abs(f.v) > 1000 && catalog.has(f.v)) return catalog.get(f.v);
  }
  return null;
}

/**
 * Запись — объект дерева: код класса стоит ПЕРВЫМ полем записи.
 */
export function looksLikeObject(rec) {
  if (!rec || !rec.kids) return false;
  const code = classCodeOf(rec);
  return code !== null;
}

/** Тип узла model.xml по записи объекта (null — не узел). */
export function objectType(rec) {
  if (!looksLikeObject(rec)) return null;
  const code = classCodeOf(rec);
  return code === null ? null : (CLASS_TYPES[code] || 'object');
}

/**
 * Поле-список детей объекта: под-объект (type 0), у которого все дети —
 * записи-объекты (есть код класса). Имя поля пляшет: sign / Data / …
 * Берём тот список, где объектов БОЛЬШЕ всего: у записи бывают и служебные
 * под-объекты (AreaMin → Clip/Recurse/Holes), у которых объектов нет.
 */
export function childListKid(rec) {
  const kids = (rec && rec.kids) || [];
  let best = null;
  let bestN = 0;
  for (const k of kids) {
    if (k.type !== 0) continue;
    const ch = k.kids || [];
    if (!ch.length || !ch.every((x) => x.type === 0)) continue;
    const n = ch.filter((x) => looksLikeObject(x)).length;
    if (n > bestN) { bestN = n; best = k; }
  }
  return best;
}

/**
 * Кватернион объекта: последние ЧЕТЫРЕ числовых поля под-объекта позиции.
 * В .b3d группа «позиция + поворот» — это 7 полей: 3 координаты и 4
 * компонента кватерниона (x,y,z,w). Имена полей переставлены per-file
 * (MEBCOM1217: Rx,Ry,Rz,Obj,Pos,Val,Mat; MEBCOM1221: Rw,Rx,Ry,Obj,Pos,Val,Mat),
 * но порядок сериализации стабилен ⇒ берём последние четыре.
 */
export function quatOf(rec) {
  const pk = posKid(rec);
  const nums = (pk && pk.kids || []).filter((k) => typeof k.v === 'number');
  if (nums.length >= 7) {
    const q = nums.slice(-4);
    return { x: q[0].v, y: q[1].v, z: q[2].v, w: q[3].v };
  }
  return { x: 0, y: 0, z: 0, w: 1 };
}

/**
 * Пользовательские свойства объекта: записи вида {имя, число}, спрятанные
 * в под-объекте на 2 уровня глубже (в MEBCOM1217 — AxisEnd → Holes → Data).
 * Имена полей не читаем — отбираем по форме: type-0 с ровно двумя детьми,
 * одно из которых — строка, другое — число.
 */
export function propsOf(rec) {
  const out = [];
  const seen = new Set();
  const walk = (k, depth) => {
    if (depth > 2 || !k || k.type !== 0 || seen.has(k)) return;
    seen.add(k);
    const ch = k.kids || [];
    if (ch.length === 2) {
      const s = ch.find((x) => x.type === 6);
      const n = ch.find((x) => isNum(x) && typeof x.v === 'number');
      if (s && n) { out.push({ n: String(s.v), v: n.v }); return; }
    }
    for (const c of ch) walk(c, depth + 1);
  };
  for (const k of (rec && rec.kids) || []) walk(k, 0);
  return out;
}

/**
 * Метаданные корня модели: имя и обозначение.
 * В .b3d их держит отдельная ветка корня (поле свойства называется
 * RotHoleIndex / RotEdgeIndex — имя пляшет): name="Model", Anim="<файл>.00.00".
 * Отбираем по форме: ребёнок корня без объектов-детей и с двумя строками.
 */
export function modelMeta(roots) {
  const kids = ((roots && roots[0] && roots[0].kids) || []);
  for (const k of kids) {
    if (k.type !== 0) continue;
    const ch = k.kids || [];
    if (ch.some((x) => x.type === 0 && objectType(x))) continue;      // есть объекты — не мета
    const strs = ch.filter((x) => x.type === 6);
    if (strs.length < 2) continue;
    return { name: String(strs[0].v), desig: String(strs[1].v) };
  }
  return null;
}

/**
 * Под-объект со списком КРОМОК панели: дети — записи с маркой кромки
 * (строка) и несколькими числами, но БЕЗ blob-геометрии (в отличие от
 * контейнера операций). Имя поля пляшет (MoveX / Model / …).
 *
 * У записи кромки ОБЯЗАТЕЛЬНО ДВЕ строки: «марка\rарт» и знак/арт. Замер по
 * корпусу — 9618 записей кромок, у всех ровно 2 строковых поля; по АР267 —
 * 524 настоящих против 23 ложных. Ложные списки (например «Drawings» с
 * Clip=".Ламинат." + три числа) имеют одну строку ⇒ отсекаются этим признаком.
 */
export function edgeListKid(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 0) continue;
    const ch = k.kids || [];
    if (!ch.length || !ch.every((x) => x.type === 0)) continue;
    if (ch.some((x) => geoBlobs(x).length)) continue;                 // это операции
    if (!ch.every((x) => (x.kids || []).filter((f) => isNum(f) && typeof f.v === 'number').length >= 3)) continue;
    if (!ch.every((x) => (x.kids || []).filter((f) => f.type === 6).length >= 2)) continue;
    if (!ch.every((x) => nameKid(x) !== null)) continue;
    return k;
  }
  return null;
}

/**
 * Кромка (butt) из записи: марка/арт/толщина/ширина и флаги.
 *
 * Порядок полей записи кромки РАЗНЫЙ в разных файлах:
 *   5 чисел: [толщина][ширина][индекс элемента][over][allow]
 *   4 числа: [толщина][индекс элемента][over][allow]  — ширины нет (width = −1)
 * Имена полей пляшут, поэтому раскладка определяется ЧИСЛОМ полей.
 * ⇒ марка и арт разделяются по первому \r (matSplit), как в API Базиса.
 */
export function edgeOf(rec) {
  const kids = rec.kids || [];
  const strs = kids.filter((k) => k.type === 6);
  const nums = kids.filter((k) => isNum(k) && typeof k.v === 'number');
  if (!strs.length) return null;
  const raw = String(strs[0].v);
  const cut = raw.search(/[\r\n]/);
  const mat = cut < 0 ? raw.replace(/\s+$/, '') : raw.substring(0, cut);
  const matArt = cut < 0 ? undefined : raw.substring(cut + 1).replace(/[\r\n].*/, '');
  const sign = strs.length > 1 ? String(strs[1].v) : matArt;
  const flag = kids.find((k) => k.type === 1 || k.type === 2);
  const wide = nums.length >= 5;
  // Шестое число — CutIndex (новый writer). В старых файлах его нет ⇒ -1.
  const cutPos = wide ? 5 : 4;
  return {
    mat,
    matArt,
    sign,
    thick: nums.length > 0 ? nums[0].v : undefined,
    width: wide ? nums[1].v : -1,
    elem: nums.length > (wide ? 2 : 1) ? nums[wide ? 2 : 1].v : undefined,
    over: nums.length > (wide ? 3 : 2) ? nums[wide ? 3 : 2].v : undefined,
    allow: nums.length > (wide ? 4 : 3) ? nums[wide ? 4 : 3].v : undefined,
    clip: flag ? flag.v === true || flag.v === 1 : undefined,
    cutIndex: nums.length > cutPos ? Number(nums[cutPos].v) : -1,
  };
}

/**
 * UID объекта: первое ЧИСЛОВОЕ поле после имени (не позиция — она под-объект).
 * Тип поля пляшет (u8 у ограничений, int32 у панелей), имя — тоже
 * (Key / Mat / Des / Obj). Порядок сериализации стабилен ⇒ ищем по порядку.
 * У записей без имени (importmesh) UID — первое число после кода класса.
 */
export function uidOf(rec) {
  const kids = (rec && rec.kids) || [];
  const nk = nameKid(rec);
  const pk = posKid(rec);
  let start;
  if (nk) {
    start = kids.indexOf(nk) + 1;
  } else {
    const ci = classCodeIndex(rec);
    start = ci >= 0 ? ci + 1 : 0;
  }
  for (let i = start; i < kids.length; i++) {
    const k = kids[i];
    if (k === pk || k === nk) continue;
    if (isNum(k) && typeof k.v === 'number') return k.v;
  }
  return undefined;
}


/** Под-объект позиции: type 0 с полями Rx и Ry (Rz рядом). */
export function posKid(rec) {
  const byName = (rec && rec.kids || []).find(
    (k) => k.type === 0 && k.kids.some((f) => f.name === 'Rx') && k.kids.some((f) => f.name === 'Ry'),
  );
  if (byName) return byName;
  // запасной путь: под-объект, у которого первые три поля — числа
  // (в MEBCOM1221 группа позиции названа Rw,Rx,Ry — имена пляшут, порядок нет)
  return ((rec && rec.kids) || []).find((k) => {
    if (k.type !== 0) return false;
    const kids = k.kids || [];
    if (kids.filter((x) => typeof x.v === 'number').length < 7) return false;
    return kids.slice(0, 3).every((x) => typeof x.v === 'number');
  }) || null;
}

/**
 * Компоненты позиции из под-объекта позиции.
 * Канонический случай — поля Rx/Ry/Rz; в части файлов имена группы позиции
 * переставлены (MEBCOM1221: Rw,Rx,Ry), но ПОРЯДОК сериализации сохраняет
 * X,Y,Z ⇒ берём первые три поля под-объекта.
 */
export function posComponents(pk) {
  if (!pk) return { x: 0, y: 0, z: 0 };
  const kids = pk.kids || [];
  const f = (n) => kids.find((x) => x.name === n);
  const rx = f('Rx'); const ry = f('Ry'); const rz = f('Rz');
  if (rx && ry && rz) {
    return { x: rx.v, y: ry.v, z: rz.v };
  }
  const first3 = kids.slice(0, 3).filter((x) => typeof x.v === 'number');
  if (first3.length === 3) return { x: first3[0].v, y: first3[1].v, z: first3[2].v };
  return {
    x: rx ? rx.v : 0,
    y: ry ? ry.v : 0,
    z: rz ? rz.v : 0,
  };
}

/**
 * Kid имени детали. Порядковое правило: первое строковое поле ПОСЛЕ кода
 * класса и ДО группы позиции. Если позиции в записи нет — первое строковое
 * поле после кода класса. Если и строки до позиции нет — имени у объекта
 * нет вовсе (так у импортированной сетки importmesh: у неё есть только
 * цвет; в эталонном model.xml у таких узлов атрибута name тоже нет).
 */
export function nameKid(rec) {
  const kids = (rec && rec.kids) || [];
  const ci = classCodeIndex(rec);
  const from = ci >= 0 ? ci + 1 : 0;
  const pk = posKid(rec);
  const pi = pk ? kids.indexOf(pk) : -1;
  if (pi >= 0) {
    for (let i = from; i < pi; i++) {
      if (kids[i].type === 6) return kids[i];
    }
    return null;
  }
  for (let i = from; i < kids.length; i++) {
    if (kids[i].type === 6) return kids[i];
  }
  return kids.find((k) => k.type === 6) || null;
}

/** Kid материала: первое строковое поле ПОСЛЕ позиции (у панели — материал). */
export function materialKid(rec) {
  const kids = (rec && rec.kids) || [];
  const pk = posKid(rec);
  const from = pk ? kids.indexOf(pk) + 1 : 0;
  for (let i = from; i < kids.length; i++) {
    if (kids[i].type === 6) return kids[i];
  }
  return null;
}

/** Декодированные blob-геометрии прямых детей: { field, prims, ext }. */
function geoBlobs(rec) {
  const out = [];
  for (const b of (rec && rec.kids) || []) {
    if (b.type !== 7 || !b.raw) continue;
    const prims = primsOf(b.raw);
    if (prims && prims.length) out.push({ field: b.name, prims, ext: primExtent(prims) });
  }
  return out;
}

/**
 * Контур детали: замкнутый blob прямых детей с максимальным габаритом.
 * Если замкнутого нет (контур из разрывных примитивов) — берём blob с
 * максимальным габаритом вообще: панель важнее «красивой» геометрии.
 */
export function contourBlob(rec) {
  const blobs = geoBlobs(rec);
  let bestClosed = null;
  let bestAny = null;
  for (const b of blobs) {
    if (!bestAny || maxSide(b.ext) > maxSide(bestAny.ext)) bestAny = b;
    if (primsClosedLoop(b.prims) && (!bestClosed || maxSide(b.ext) > maxSide(bestClosed.ext))) bestClosed = b;
  }
  return bestClosed || bestAny;
}

/**
 * Тело экструзии (профиля, класс 2004): сечение + длина протяжки.
 *
 * Замерено по корпусу (988 экструзий в 25 файлах с эталонным model.xml):
 *   • сечение — ЕДИНСТВЕННЫЙ blob записи (988/988);
 *   • длина — float-поле НЕПОСРЕДСТВЕННО перед этим blob'ом (988/988);
 *     знак задаёт направление протяжки: тело идёт от z=0 до z=длины
 *     (при длине < 0 — в −Z);
 *   • материал — строковое поле с «\r» (марка\рАрт) — 966/988,
 *     в остальных марка без артикула.
 *
 * Имена полей пляшут, поэтому длина ищется ПО ПОЗИЦИИ, а не по имени.
 */
export function bodyOf(rec) {
  const kids = (rec && rec.kids) || [];
  let blobIdx = -1;
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].type === 7 && kids[i].raw) blobIdx = i;
  }
  if (blobIdx < 0) return null;
  const prims = primsOf(kids[blobIdx].raw);
  if (!prims || !prims.length) return null;
  // длина протяжки — ближайшее float-поле перед сечением
  let length = 0;
  for (let i = blobIdx - 1; i >= 0; i--) {
    if (kids[i].type === 5 || kids[i].type === 10) { length = kids[i].v; break; }
  }
  // материал — строка с «\r» (марка\рАрт), иначе — последняя строка записи
  let mat;
  for (const k of kids) {
    if (k.type === 6 && typeof k.v === 'string' && k.v.includes('\r')) { mat = k.v; break; }
  }
  if (mat === undefined) {
    for (let i = kids.length - 1; i >= 0; i--) {
      if (kids[i].type === 6 && typeof kids[i].v === 'string') { mat = kids[i].v; break; }
    }
  }
  return { prims, length, mat };
}

/**
 * Тело по траектории (класс 2001): ПРОФИЛЬ + ТРАЕКТОРИЯ.
 *
 * Замерено по эталонным model.xml (LMRF191D1 «Уплотнитель» uid=3629,
 * MEBCOM1246 «Тело по траектории» uid=2054) и по файлам «Куимова мдф …»
 * (АР261): у записи ДВА blob'а геометрии —
 *   * ТРАЕКТОРИЯ — крупный blob (контур 419×409 у «Уплотнителя»);
 *   * ПРОФИЛЬ — мелкий blob (сечение 4.5×6.1).
 * В эталоне это ровно <traj> и <prof> внутри <body>.
 * Разделение — по габариту (roles.js → splitBodyBlobs): профиль меньше
 * траектории. Порядок блобов здесь ОБРАТНЫЙ пазу: профиль — второй blob
 * (замер по эталонным model.xml: 12/12), и он же — меньший по габариту.
 *
 * Материал — строковое поле с «\r» (марка\рАрт), иначе последняя строка записи
 * (как у экструзии).
 */
export function trajBodyOf(rec) {
  const blobs = geoBlobs(rec);
  if (blobs.length < 2) return null;
  const { prof, traj } = splitBodyBlobs(blobs);
  if (!prof || !traj || prof === traj) return null;
  const kids = (rec && rec.kids) || [];
  let mat;
  for (const k of kids) {
    if (k.type === 6 && typeof k.v === 'string' && k.v.includes('\r')) { mat = k.v; break; }
  }
  if (mat === undefined) {
    for (let i = kids.length - 1; i >= 0; i--) {
      if (kids[i].type === 6 && typeof kids[i].v === 'string') { mat = kids[i].v; break; }
    }
  }
  return { prof: prof.prims, traj: traj.prims, mat };
}

/**
 * Числовые f64-поля записи, стоящие ПОСЛЕ последнего под-объекта (type 0).
 *
 * У чертежных объектов (limits/размер) свойства класса сериализуются так:
 * [мелочь…] ПОД-ОБЪЕКТЫ (позиция, параметры) [Width Height Depth] [мелочь…].
 * Имена полей пляшут от файла к файлу, но ПОРЯДОК стабилен ⇒ роль ищем по позиции.
 */
function f64Tail(rec) {
  const kids = (rec && rec.kids) || [];
  let lastSub = -1;
  for (let i = 0; i < kids.length; i++) if (kids[i].type === 0) lastSub = i;
  const out = [];
  for (let i = lastSub + 1; i < kids.length && out.length < 5; i++) {
    const k = kids[i];
    if ((k.type === 5 || k.type === 10) && typeof k.v === 'number') out.push(k.v);
    else if (k.type !== 0) break;
  }
  return out;
}

/**
 * Габариты limits-объекта (класс 1001, TModelLimits): Width × Height × Depth.
 *
 * Замерено по корпусу (4664 объекта в 30 файлах с эталонным model.xml):
 * Width/Height/Depth = ПЕРВЫЕ ТРИ f64-поля после последнего под-объекта записи.
 * Имена полей при этом пляшут (FastID/offset/Owner, Camera/offset/Owner,
 * NavPos/Weight/Plane, NavRot/Elastic/Opers …) — 0 расхождений с эталоном.
 */
export function limitsDims(rec) {
  const t = f64Tail(rec);
  if (t.length < 3) return null;
  return { w: t[0], h: t[1], d: t[2] };
}

/**
 * Размерный объект (класс 9000, TSize3D): size (длина) / len (выносная) / val.
 *
 * Замерено по корпусу (195 объектов): size = первое f64 после последнего
 * под-объекта, len = второе, val = третье. В эталоне val == size во всех 195
 * случаях, поэтому при отсутствии третьего поля val = size.
 */
export function sizeDims(rec) {
  const t = f64Tail(rec);
  if (t.length < 2) return null;
  return { size: t[0], len: t[1], val: t.length > 2 ? t[2] : t[0] };
}

/**
 * Концы отрезка (класс 8001, TLine3D): p1 и p2 в локальных координатах.
 *
 * Это ДВА под-объекта по ровно три f64-поля (x, y, z) — под-объект позиции
 * (7 полей: Rx,Ry,Rz + кватернион) в это число не входит. Замерено: 22/22.
 */
export function linePoints(rec) {
  const kids = (rec && rec.kids) || [];
  const pts = [];
  for (const k of kids) {
    if (k.type !== 0) continue;
    const f3 = (k.kids || []).filter((x) => (x.type === 5 || x.type === 10) && typeof x.v === 'number');
    if (f3.length === 3) pts.push({ x: f3[0].v, y: f3[1].v, z: f3[2].v });
  }
  if (pts.length < 2) return null;
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  return { p1: a, p2: b };
}

/**
 * Признак видимости объекта: bool-поле записи (type 1/2).
 *
 * Замерено на limits (4664 объекта): bool-поле со значением false ⇔ visible="0"
 * в эталоне (1106/1106), отсутствие bool-поля ⇔ visible="1" (3558/3558).
 */
export function visibleOf(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type === 2) return '1';
    if (k.type === 1) return '0';
  }
  return null;
}

/**
 * Атрибут visible узла: есть у КАЖДОГО узла model.xml — экспортёр Базиса пишет
 * A('visible', o.Visible === false ? 0 : 1) для всех узлов дерева.
 *
 * Замерено по корпусу (31 файл, ~28 000 узлов): невидимые узлы есть только
 * среди limits — там признак видимости задан bool-полем записи (false ⇒ '0',
 * bool-поля нет ⇒ '1'; 4596/4596). У прочих типов bool-поля записи — чужие
 * динамические поля формы (крепёж, блок, слой), не признак видимости:
 * невидимых таких узлов в корпусе нет ⇒ visible='1'.
 */
export function visibleAttr(rec, type) {
  if (type === 'limits') return visibleOf(rec) || '1';
  return '1';
}

/**
 * Контур-геометрия чертежного объекта (contour3d, класс 8100 — «Текст»):
 * единственный blob с примитивами. Замерено: 7/7 совпадений по числу линий
 * с эталонным <contour>.
 */
export function contourBlobOf(rec) {
  const blobs = geoBlobs(rec);
  if (!blobs.length) return null;
  let best = blobs[0];
  for (const b of blobs) if (maxSide(b.ext) > maxSide(best.ext)) best = b;
  return best.prims;
}

/**
 * Контейнер операций (пазов): type-0 ребёнок с максимумом детей-операций.
 *
 * Операция = ребёнок контейнера с blob-геометрией; ИМЯ операции необязательно
 * (у 30 пазов корпуса имени нет вовсе — только число). Признак «имя + геометрия»
 * (прежнее правило) терял их: в LERCOM1053/LMRF204/LPPF503/LRAYF914 это были
 * все пазы. Замерено по корпусу: операций ровно столько же, сколько <cut>
 * в эталонном model.xml — 451 на 30 файлов, и контейнер в панели всегда один.
 */
export function opsKid(rec) {
  let best = null;
  let bestN = 0;
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 0) continue;
    let n = 0;
    for (const g of k.kids) {
      if (g.type !== 0) continue;
      if (geoBlobs(g).length) n++;
    }
    if (n > bestN) {
      bestN = n;
      best = k;
    }
  }
  return best;
}

/**
 * Подпись паза: строковое поле записи-операции, отличное от поля имени.
 * У пазов Test.b3d это поле 'Color' («Groove\r\n», «GR4x6»); значение берётся сырым —
 * XML-выгрузка хранит его ровно так же (атрибут sign с переводом строки внутри).
 */
function cutSign(op, nameField) {
  for (const k of op.kids) {
    if (k.type !== 6 || k === nameField) continue;
    return typeof k.v === 'string' ? k.v : '';
  }
  return '';
}

/**
 * Числовые признаки записи паза (имена полей пляшут, ТИПЫ стабильны):
 *   type  (CutType)   — u8-поле  (type=3); нет поля → 0 (обычный паз);
 *   thick (Thickness) — float-поле (type=5); знак важен: <0 ⇒ резать от HighZ;
 *   front (FrontSide) — bool-поле (type=1/2): true ⇒ 1 (лицевая грань), false ⇒ 0.
 * Замерено на 451 пазу корпуса (30 файлов): 0 расхождений с эталонным model.xml.
 *
 * ptype (CutType ПАРАМЕТРОВ паза) — u8 внутри под-объекта параметров записи
 * (у «фрезы из файла» там Elem=10 и путь к .frw). Тоже 204/204 без расхождений.
 */
/**
 * Под-объект ПАРАМЕТРОВ паза (Params) — признаки pr.* экспортёра Базиса.
 *
 * Замерено по корпусу (31 файл, 218 параметрических пазов): порядок внутри
 * под-объекта строгий — сначала u8 ptype, затем строки, затем float-поля,
 * затем (у «фрезы из файла», ptype=8) строка-путь к контуру .frw.
 *   строки до float-ов: pname (pr.Name), psign (pr.Sign), signformula
 *     (pr.SignFormula). Третьей строки нет, когда формула совпадает с pr.Sign:
 *     у таких пазов signformula = psign (замерено 127/127 двухстроковых
 *     под-объектов; у 88 пазов с третьей строкой signformula = эта строка).
 *   float-поля (по порядку): d (pr.Depth), w (pr.Width), off (pr.Offset),
 *     off2 (pr.Offset2), ang (pr.Angle), r (pr.Radius).
 *   строка после float-ов: frag (pr.Fragment) — путь к .frw.
 */
export function cutParams(op) {
  const cands = ((op && op.kids) || []).filter((k) => k.type === 0
    && (k.kids || []).some((x) => x.type === 3 && typeof x.v === 'number'));
  if (!cands.length) return null;
  // u8 параметров — ПЕРВЫМ ребёнком под-объекта (замерено: так во всех 218);
  // при ином порядке — первый под-объект с u8 (как искалось прежде).
  const sub = cands.find((k) => (k.kids || [])[0] && (k.kids || [])[0].type === 3) || cands[0];
  const sk = sub.kids || [];
  const u8 = sk.find((k) => k.type === 3 && typeof k.v === 'number');
  if (!u8) return null;
  const isFloat = (k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number';
  const flt = sk.filter(isFloat);
  const firstF = flt.length ? sk.indexOf(flt[0]) : Infinity;
  const lastF = flt.length ? sk.indexOf(flt[flt.length - 1]) : -Infinity;
  const strs = sk.map((k, i) => ({ v: k.v, i })).filter((x) => sk[x.i].type === 6);
  const pre = strs.filter((x) => x.i < firstF).map((x) => String(x.v == null ? '' : x.v));
  const post = strs.filter((x) => x.i > lastF).map((x) => String(x.v == null ? '' : x.v));
  const n = (i) => (flt[i] && typeof flt[i].v === 'number' ? flt[i].v : 0);
  const psign = pre[1] || '';
  return {
    ptype: u8.v,
    pname: pre[0] || '',
    psign,
    signformula: pre.length > 2 ? pre[2] : psign,
    d: n(0), w: n(1), off: n(2), off2: n(3), ang: n(4), r: n(5),
    frag: post[0] || '',
  };
}

function cutFields(op) {
  const kids = op.kids || [];
  const u8 = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  const flt = kids.find((k) => k.type === 5 && typeof k.v === 'number');
  const bool = kids.find((k) => (k.type === 1 || k.type === 2) && typeof k.v === 'boolean');
  const pr = cutParams(op);
  return {
    type: u8 ? u8.v : 0,
    thick: flt ? flt.v : 0,
    front: bool ? (bool.v ? 1 : 0) : 0,
    ptype: pr ? pr.ptype : undefined,
    params: pr,
  };
}

/**
 * Разделение blob'ов ПАЗА: prof = сечение, traj = путь.
 *
 * Замер по корпусу (446 пазов в 25 файлах с эталонным model.xml) и по
 * Test.b3d (15 пазов) — правило ПО ПОРЯДКУ, как и остальные роли полей:
 *   • ПРОФИЛЬ — ПЕРВЫЙ геометрический blob записи (446/446 и 15/15);
 *   • ТРАЕКТОРИЯ — второй (или единственный оставшийся).
 *
 * Почему не «меньший по габариту»: это следствие, а не признак. В АР270-2
 * («Zero+2мм») сечение — 332×12 мм, а траектория — прямая 12 мм, то есть
 * СЕЧЕНИЕ БОЛЬШЕ ПУТИ, и правило «меньший» меняло их местами: профилем
 * становилась прямая ⇒ паз уезжал на чужую сторону листа и портил DXF.
 *
 * Почему не «замкнутый = сечение»: у реальных профилей (Test.b3d «Groove2» —
 * кольцо из 11 примитивов) детектор замкнутости geom.js → primsClosedLoop
 * не срабатывает: соединительные линии короче допуска стыковки (0,034 мм),
 * и цепочка собирается не с того конца. Признак ненадёжен — порядок надёжен.
 */
export function splitCutBlobs(blobs) {
  if (blobs.length >= 2) {
    // профиль — первый blob, траектория — второй
    const prof = blobs[0];
    const traj = blobs[1];
    return { prof, traj };
  }
  // один blob: замкнутый (или маленький) — сечение; незамкнутый крупный — путь.
  // Замкнутость — без учёта порядка примитивов в blob'е (geom.js → primsClosedLoop):
  // сечение выемки лежит вперемешку (АР270-2, «Выемка G=8»).
  const only = blobs[0];
  if (!(primsClosedLoop(only.prims) || maxSide(only.ext) < SINGLE_PROF_MAX)) {
    return { prof: null, traj: only };
  }
  return { prof: only, traj: null };
}

/**
 * Разделение blob'ов ТЕЛА ПО ТРАЕКТОРИИ (класс 2001): prof = сечение,
 * traj = путь. Здесь порядок обратный пазу: профиль — ВТОРОЙ blob записи
 * (замер по эталонным model.xml: 12/12), и он же — меньший по габариту.
 * Поэтому тело разбирается габаритом, а не замкнутостью (замкнуты бывают оба:
 * траектория замкнута в 10 из 12 случаев).
 */
function splitBodyBlobs(blobs) {
  let prof = blobs[0];
  for (const b of blobs) if (maxSide(b.ext) < maxSide(prof.ext)) prof = b;
  let traj = null;
  for (const b of blobs) {
    if (b === prof) continue;
    if (!traj || maxSide(b.ext) > maxSide(traj.ext)) traj = b;
  }
  if (!traj && !(primsClosedLoop(prof.prims) || maxSide(prof.ext) < SINGLE_PROF_MAX)) {
    traj = prof;
    prof = null;
  }
  return { prof, traj };
}

/**
 * Панель из записи: pos = Rx/Ry/Rz, контур, пазы {name, sign, prof, traj} из
 * контейнера (или cuts = []). Экспортирована для адаптера (слой 5).
 * Метаданные (artPos/desig/uid/mat/thickness) — по инварианту порядка полей.
 */
export function buildPanel(rec) {
  const nk = nameKid(rec);
  const pk = posKid(rec);
  const pos = posComponents(pk);

  const cb = contourBlob(rec);
  const contour = cb ? cb.prims : null;
  const contourBB = cb ? cb.ext : null;

  const cuts = [];
  const box = opsKid(rec);
  if (box) {
    for (const op of box.kids) {
      if (op.type !== 0) continue;
      const blobs = geoBlobs(op);
      if (!blobs.length) continue;
      const onk = nameKid(op);           // имени может не быть вовсе
      const { prof, traj } = splitCutBlobs(blobs);
      cuts.push({
        name: onk ? onk.v : '',
        sign: cutSign(op, onk),
        prof: prof ? prof.prims : [],
        traj: traj ? traj.prims : null,
        ...cutFields(op),
      });
    }
  }

  // Порядковые роли: artPos — строки-числа после имени, desig — следующая;
  // uid — число после desig; материал — первая строка после позиции.
  const kids = rec.kids || [];
  const ni = nk ? kids.indexOf(nk) : -1;
  const stringsAfterName = ni >= 0 ? kids.slice(ni + 1).filter((k) => k.type === 6) : [];
  const numRe = /^-?\d+(\.\d+)?$/;
  const numericStrings = stringsAfterName.filter((s) => numRe.test(String(s.v)));
  const wordStrings = stringsAfterName.filter((s) => !numRe.test(String(s.v)));
  const mk = materialKid(rec);
  const artPos = numericStrings[0] ? String(numericStrings[0].v) : undefined;
  // обозначение — строка после artPos; МАТЕРИАЛ обозначением не является:
  // в моделях без обозначения первой строкой после artPos идёт материал
  // (АР269: обозначение пусто, ключ выгрузки DXF = ArtPos).
  let desig;
  if (numericStrings[1] && numericStrings[1] !== mk) desig = String(numericStrings[1].v);
  else if (wordStrings[0] && wordStrings[0] !== mk) desig = String(wordStrings[0].v);

  // uid: первое числовое поле ПОСЛЕ desig/имени, исключая позицию
  let uid;
  {
    const start = ni >= 0 ? ni + 1 : 0;
    for (let i = start; i < kids.length; i++) {
      const k = kids[i];
      if (k === pk || k === nk || k.type !== 4) continue;
      if (typeof k.v === 'number') { uid = k.v; break; }
    }
  }

  // толщина: первое число ПОСЛЕ материала (у панели сразу за материалом)
  let thickness;
  if (mk) {
    const mi = kids.indexOf(mk);
    for (let i = mi + 1; i < kids.length; i++) {
      const k = kids[i];
      if (isNum(k) && typeof k.v === 'number' && k.v > 0 && k.v <= 200) { thickness = k.v; break; }
    }
  }

  return {
    name: nk ? nk.v : '',
    pos,
    contour,
    contourBB,
    cuts,
    artPos,
    desig,
    uid,
    mat: mk ? mk.v : undefined,
    thickness,
    classField: classCodeKid(rec) ? classCodeKid(rec).kid.name : null,
    contourField: cb ? cb.field : null,
  };
}

/**
 * Запись — панель-кандидат? (позиция + имя + blob-геометрия).
 * Код класса 4002 НЕ обязателен здесь: findPanels отдаёт всех кандидатов,
 * а отбор панелей модели делает selectModelPanels.
 */
export function isPanelRec(rec) {
  if (!rec || !rec.kids) return false;
  if (!posKid(rec)) return false;
  if (!nameKid(rec)) return false;
  return !!contourBlob(rec);
}

/** Все панели-кандидаты дерева (итеративный DFS; копии журнала НЕ отфильтровываются). */
export function findPanels(roots, opts = {}) {
  const panels = [];
  const stack = [...(roots || [])].reverse();
  while (stack.length) {
    const rec = stack.pop();
    if (isPanelRec(rec)) panels.push(buildPanel(rec));
    const kids = (rec && rec.kids) || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  return panels;
}

/**
 * Индекс ребёнка корня с деревом модели.
 * 1) opts.modelRoot — явное задание (побочный файл с картой ролей);
 * 2) MODEL_ROOT_INDEX (4) — инвариант контейнера XBS;
 * 3) запасной путь: ветка с максимумом кандидатов, если 4-я пуста/не модельная.
 */
export function modelRootIndex(roots, opts = {}) {
  if (typeof opts.modelRoot === 'number') return opts.modelRoot;
  const kids = ((roots && roots[0] && roots[0].kids) || []);
  if (kids.length > MODEL_ROOT_INDEX) return MODEL_ROOT_INDEX;
  return -1;
}

/**
 * Панели МОДЕЛИ: кандидаты в ветке модели + код класса 4002 + дедуп по (имя, позиция).
 * Копии журнала/каталога отсекаются тем, что мы берём только ветку модели.
 */
export function selectModelPanels(roots, opts = {}) {
  const kids = ((roots && roots[0] && roots[0].kids) || []);
  const mi = modelRootIndex(roots, opts);
  const seen = new Set();
  const out = [];
  const stack = [];
  for (let i = kids.length - 1; i >= 0; i--) stack.push({ r: kids[i], top: i });
  while (stack.length) {
    const { r, top } = stack.pop();
    const kids = (r && r.kids) || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ r: kids[i], top });
    if (mi >= 0 && top !== mi) continue;
    if (!isPanelRec(r)) continue;
    const cc = classCodeKid(r);
    if (!cc) continue;
    const p = buildPanel(r);
    const key = `${p.name}@${p.pos.x.toFixed(3)};${p.pos.y.toFixed(3)};${p.pos.z.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ rec: r, panel: p });
  }
  return out;
}

/**
 * Записи-панели МОДЕЛИ (ветка модели + код класса), БЕЗ дедупа.
 * Копии журнала/каталога не участвуют — они в других ветках корня.
 */
function modelPanelRecs(roots, opts = {}) {
  const kids = ((roots && roots[0] && roots[0].kids) || []);
  const mi = modelRootIndex(roots, opts);
  const out = [];
  const stack = [];
  for (let i = kids.length - 1; i >= 0; i--) stack.push({ r: kids[i], top: i });
  while (stack.length) {
    const { r, top } = stack.pop();
    const kk = (r && r.kids) || [];
    for (let i = kk.length - 1; i >= 0; i--) stack.push({ r: kk[i], top });
    if (mi >= 0 && top !== mi) continue;
    if (!isPanelRec(r) || !classCodeOf(r)) continue;
    out.push(r);
  }
  return out;
}

/**
 * Прямые u8-листья записи, сериализованные ПОСЛЕ строки материала.
 * ЯКОРЬ: носители front/tex лежат только после материала (замер: подтверждённые
 * эталоном носители имеют idx > mat на +1.6…+4.6, ложные — ДО материала).
 * @returns Map(имя → {vals:Set, frac — средняя доля позиции среди детей})
 */
function u8AfterMaterial(rec) {
  const kids = (rec && rec.kids) || [];
  const mk = materialKid(rec);
  const from = mk ? kids.indexOf(mk) + 1 : 0;
  const len = kids.length || 1;
  const out = new Map();
  for (let i = from; i < kids.length; i++) {
    const k = kids[i];
    if (k.type !== 3) continue;
    const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
    if (!Number.isFinite(v)) continue;
    let e = out.get(k.name);
    if (!e) out.set(k.name, (e = { vals: new Set(), sum: 0, n: 0 }));
    e.vals.add(v); e.sum += i; e.n++;
  }
  for (const e of out.values()) e.frac = e.sum / e.n / len;
  return out;
}

/** Значение u8-поля имени name ПОСЛЕ материала (или null, если поля нет). */
function u8Value(rec, name) {
  const kids = (rec && rec.kids) || [];
  const mk = materialKid(rec);
  const from = mk ? kids.indexOf(mk) + 1 : 0;
  for (let i = from; i < kids.length; i++) {
    const k = kids[i];
    if (k.type === 3 && k.name === name) return typeof k.v === 'bigint' ? Number(k.v) : k.v;
  }
  return null;
}

/**
 * ЦВЕТ объекта из записи .b3d.
 *
 * Замер по корпусу (13 файлов со stage-эталоном, tools/b3d-color-field.mjs):
 * цвет лежит в ПЕРВОМ числовом поле ПОСЛЕ поля-uid (uid-поля в записях — «Key»,
 * «Mtr», «Model»… и по имени, и по позиции плавают). Значение-«цвет» —
 * 0 (чёрный), 255…0xFFFFFF (BGR) либо дефолт 0x1FFFFFFF; XBS не сериализует
 * default, поэтому у объекта с дефолтным цветом этого поля просто нет, и
 * первым числовым полем после uid оказывается другое (флаг 0/1 ⇒ дефолт).
 *
 * Точность правила на корпусе: 98.0 % объектов (215 863 из 220 264).
 * Поле-носитель по имени файла определить нельзя: в MEBCOM1169 это «Model»,
 * в MEBCOM1217 — «MoveY», в NOR518 — «MoveX» (имена плящут, как у front/tex).
 */
export const DEFAULT_COLOR = 536870911;   // 0x1FFFFFFF — цвет по умолчанию в Базисе

const colorLike = (v) => v === DEFAULT_COLOR || v === 0
  || (v >= 255 && v <= 0xffffff && Number.isInteger(v));

export function colorOf(rec) {
  const kids = (rec && rec.kids) || [];
  if (!kids.length) return DEFAULT_COLOR;
  const uid = uidOf(rec);
  if (uid === undefined || uid === null) return DEFAULT_COLOR;
  let at = -1;
  for (let i = 0; i < kids.length; i++) {
    const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
    if (typeof v === 'number' && v === Number(uid)) { at = i; break; }
  }
  if (at < 0) return DEFAULT_COLOR;
  for (let i = at + 1; i < kids.length; i++) {
    const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
    if (typeof v !== 'number') continue;        // bool/строка — не число
    return colorLike(v) ? v : DEFAULT_COLOR;  // первое ЧИСЛОВОЕ поле после uid
  }
  return DEFAULT_COLOR;
}

/**
 * Тип фурнитуры/изделия (`FurnType` в выгрузке Базиса) — строковое поле
 * «ExtraInfo» записи (замер: MEBCOM1169, блок «Навесы» → «Навесы»).
 */
/**
 * «Салонный тип» объекта (`SalonType` в выгрузке Базиса) — 0 или 1.
 *
 * Замер по корпусу: значение лежит в первом числовом поле после поля-uid,
 * домен — {0,1} (как у носителя front). Точность на корпусе: 96.95 %
 * (78 957 из 81 445); остаток — записи, где сразу после uid стоит флаг 1.
 */
export function salonTypeOf(rec) {
  const kids = (rec && rec.kids) || [];
  if (!kids.length) return 0;
  const uid = uidOf(rec);
  if (uid === undefined || uid === null) return 0;
  let at = -1;
  for (let i = 0; i < kids.length; i++) {
    const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
    if (typeof v === 'number' && v === Number(uid)) { at = i; break; }
  }
  if (at < 0) return 0;
  for (let i = at + 1; i < kids.length; i++) {
    const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
    if (typeof v !== 'number') continue;
    return (v === 0 || v === 1) ? v : 0;
  }
  return 0;
}

export function furnTypeOf(rec) {
  const kids = (rec && rec.kids) || [];
  for (const k of kids) {
    if (k.name === 'ExtraInfo' && k.type === 6) return String(k.v || '');
  }
  return '';
}

/**
 * Есть ли у панели прямой f64-лист ≈ π/2 ПОСЛЕ материала — структурный
 * маркер ориентации текстуры tex=1.
 *
 * Замер по корпусу (46 файлов, dev/scratch/_ft-prod.mjs): значение π/2 после
 * материала встречается РОВНО на панелях с tex=1 — ни на одной панели с
 * tex=0/2 и ни разу до материала/внутри контейнеров. Поэтому это независимый
 * от u8-носителя признак: он снимает pure-{1}-исключение там, где u8-носителя
 * в файле нет вовсе (АКАН021fas: `ParamType` = π/2, tex-носителя нет).
 *
 * @param {object} rec запись-панель
 * @returns {boolean}
 */
function texAngleIsQuarterTurn(rec) {
  const kids = (rec && rec.kids) || [];
  const mk = materialKid(rec);
  const from = mk ? kids.indexOf(mk) + 1 : 0;
  for (let i = from; i < kids.length; i++) {
    const k = kids[i];
    if (k.type !== 5 && k.type !== 10) continue;
    const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
    if (!Number.isFinite(v)) continue;
    // float32(π/2) = 1.5707963705062866 отличается от double π/2 на 4.4e-8.
    if (Math.abs(v - Math.PI / 2) <= 1e-5) return true;
  }
  return false;
}

/** Кэш носителей front/tex по дереву записей (WeakMap — без утечки). */
const frontTexCache = new WeakMap();

/**
 * НОСИТЕЛИ front/tex панели этого файла (имена полей) — реконструкция БЕЗ эталона.
 *
 * XBS не сериализует поле, равное default ⇒ «поля нет» — это тоже значение:
 * default front = 2 («default»), default tex = 0. Замер по корпусу (46 файлов,
 * dev/scratch/_ft-rule.mjs): в каждом файле носителю соответствует РОВНО ОДИН
 * кандидат, а по 25 файлам с эталоном — 2409 панелей, 0 расхождений.
 *
 * Правило (по ФОРМЕ и ПОЗИЦИИ, имена пляшут):
 *   1) только записи-панели модельной ветки (копии журнала дают ложные поля);
 *   2) прямые u8-листья ПОСЛЕ строки материала;
 *   3) front — значения ⊆ {0,1} (2 = default ⇒ поля нет), НЕ pure-{1};
 *      tex   — значения ⊆ {1,2} (0 = default), НЕ pure-{1};
 *   4) front = САМОЕ ПОЗДНЕЕ по средней позиции, tex = САМОЕ РАННЕЕ
 *      (tex сериализуется до front).
 *
 * @returns {{front: string|null, tex: string|null}}
 */
export function frontTexCarriers(roots, opts = {}) {
  if (!roots) return { front: null, tex: null };
  const cached = frontTexCache.get(roots);
  if (cached && opts.modelRoot === undefined) return cached;
  const agg = new Map();
  for (const rec of modelPanelRecs(roots, opts)) {
    for (const [name, e] of u8AfterMaterial(rec)) {
      let a = agg.get(name);
      if (!a) agg.set(name, (a = { vals: new Set(), sum: 0, n: 0 }));
      for (const v of e.vals) a.vals.add(v);
      a.sum += e.frac; a.n++;
    }
  }
  const list = [...agg].map(([name, a]) => ({
    name, vals: [...a.vals], frac: a.n ? a.sum / a.n : 0,
  }));
  const pure1 = (x) => x.vals.length === 1 && x.vals[0] === 1;
  const cF = list.filter((x) => x.vals.every((v) => v === 0 || v === 1) && !pure1(x));
  const cT = list.filter((x) => x.vals.every((v) => v === 1 || v === 2) && !pure1(x));
  // Строковый запасной носитель ориентации (TexDir: "1"/"2"). Берём его по тому
  // же статистическому правилу, а не «если строка есть»: артикул-позиция
  // панели — тоже строка-число ("1".."4" в 3915), и безусловное чтение такой
  // строки выдавало tex=1 у панели без поворота (round-trip «tex 0 → 1»).
  const strAgg = new Map();
  for (const rec of modelPanelRecs(roots, opts)) {
    const k = (rec.kids || []).find((x) => x.name === 'TexDir' && x.type === 6);
    if (!k) continue;
    let a = strAgg.get('TexDir');
    if (!a) strAgg.set('TexDir', (a = new Set()));
    a.add(String(k.v));
  }
  const strVals = strAgg.get('TexDir');
  const texDir = strVals && [...strVals].every((v) => v === '1' || v === '2')
    && !([...strVals].length === 1 && strVals.has('1')) ? 'TexDir' : null;
  const texBest = cT.length ? cT.reduce((a, b) => (b.frac < a.frac ? b : a)) : null;
  const res = {
    front: cF.length ? cF.reduce((a, b) => (b.frac > a.frac ? b : a)).name : null,
    tex: texBest ? texBest.name : null,
    // Значения tex-носителя по файлу: одно значение ⇒ носитель вырожден (не
    // различает ориентацию), и писатель обязан продублировать её угловым
    // маркером — иначе tex=1 у всех панелей читался бы как default 0.
    texVals: texBest ? texBest.vals : [],
    texDir,
  };
  if (opts.modelRoot === undefined) frontTexCache.set(roots, res);
  return res;
}

/**
 * front/tex панели по носителям файла. Отсутствующее поле ⇒ default (2 / 0).
 *
 * tex: значение u8-носителя (1 или 2) — приоритетно. Если носитель молчит
 * (в файле его нет, либо у конкретной панели поля нет), ориентация текстуры
 * определяется угловым маркером: прямой f64 ≈ π/2 после материала ⇒ tex=1.
 * @returns {{front: number, tex: number}}
 */
export function frontTexOf(rec, carriers) {
  const c = carriers || { front: null, tex: null };
  const out = { front: 2, tex: 0 };
  if (c.front) {
    const v = u8Value(rec, c.front);
    if (v !== null) out.front = v;
  }
  if (c.tex) {
    const v = u8Value(rec, c.tex);
    if (v !== null) out.tex = v;
  }
  if (out.tex === 0 && c.texDir) {
    // Запасной носитель: строковый TexDir ("1"/"2") — только если фронт-текст
    // файла действительно различает ориентацию (см. frontTexCarriers).
    const td = (rec.kids || []).find((k) => k.name === c.texDir && k.type === 6);
    const v = td ? Number(td.v) : NaN;
    if (v === 1 || v === 2) out.tex = v;
  }
  if (out.tex === 0 && texAngleIsQuarterTurn(rec)) out.tex = 1;
  return out;
}

/** Роли полей записи (роль → имя поля; что удалось распознать структурно). */
export function roleMap(rec) {
  const roles = {};
  if (!rec || !rec.kids) return roles;
  const nk = nameKid(rec);
  if (nk) roles.name = nk.name;
  if (posKid(rec)) roles.pos = 'Rx/Ry/Rz';
  const cc = classCodeKid(rec);
  if (cc) roles.classCode = cc.kid.name;
  const cb = contourBlob(rec);
  if (cb) roles.contour = cb.field;
  const mk = materialKid(rec);
  if (mk) roles.material = mk.name;
  const box = opsKid(rec);
  if (box) {
    roles.ops = box.name;
    // opProf/opTraj — по первому пазу, где такая роль есть (prof может отсутствовать)
    for (const op of box.kids) {
      if (!nameKid(op)) continue;
      const blobs = geoBlobs(op);
      if (!blobs.length) continue;
      const { prof, traj } = splitCutBlobs(blobs);
      if (prof && !roles.opProf) roles.opProf = prof.field;
      if (traj && !roles.opTraj) roles.opTraj = traj.field;
      if (roles.opProf && roles.opTraj) break;
    }
  }
  return roles;
}
