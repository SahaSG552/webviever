// src/entities.js — ОБЩИЙ СЛОВАРЬ СУЩНОСТЕЙ-ОПЕРАЦИЙ ДЕТАЛИ (2D ↔ 3D)
//
// Единый язык операций детали для 2D-редактора (src/sketch/*) и 3D-структуры
// (src/features/model.js, src/tree.js). Модуль создан 3D-стороной, чтобы
// словарь не дублировали оба редактора: правила вида операции и вида
// сверления живут здесь ОДИН раз.
//
// ── ТРИ ОСИ, ИХ НЕ НАДО ПУТАТЬ ───────────────────────────────────────────────
//   1) kind — ЧТО это за операция: groove | slot | corner | profileGroove |
//      chamfer | fillet | pocket | mill | drill            (ENTITY_KINDS)
//   2) side — ГРАНЬ, с которой операцию видно/правят: 'top' | 'bottom' |
//      'both' | 'side'                     (2D-редактор: src/sketch/ops.js)
//   3) type — ВИД СВЕРЛЕНИЯ, только для kind==='drill':
//      through | front | back | end                        (DRILL_TYPES)
//
// ── ХРАНЕНИЕ ────────────────────────────────────────────────────────────────
// Модель Базиса (.b3d и model.xml) хранит операции ПЛОСКИМИ массивами:
//    node.panel.cuts[]  — пазы/выборки/скосы/фрезеровка
//    node.panel.holes[] — отверстия
// Словарь — это ВИД над этими массивами, а не новое хранилище. Обе стороны
// (2D-редактор и 3D-структура) пишут в те же массивы — поэтому «правым в 3D —
// правится в 2D» работает без конвертации.
//
// Поля операции (как в model.xml / .b3d):
//   cut:  { name, sign, type, ptype, front, thick, w, d, ang, r, off, off2,
//           traj (контур траектории), prof (контур профиля) }
//   hole: { x, y, z, dx, dy, dz, d, depth, r, mode, src, fast }
//   mode отверстия: 1 — сквозное, 2 — глухое.

// ── ГРУППЫ (категории верхнего уровня) ───────────────────────────────────────
export const ENTITY_GROUPS = {
  grooves: { title: 'Пазы', order: 1 },
  drills: { title: 'Сверление', order: 2 },
  pockets: { title: 'Выборки', order: 3 },
  mills: { title: 'Фрезеровка', order: 4 },
};

// ── ВИДЫ ОПЕРАЦИЙ ───────────────────────────────────────────────────────────
// order — порядок внутри группы (в дереве 3D это порядок категорий).
export const ENTITY_KINDS = {
  groove: { title: 'Паз', group: 'grooves', order: 1 },
  slot: { title: 'Прямой паз', group: 'grooves', order: 2 },
  corner: { title: 'Угловой паз', group: 'grooves', order: 3 },
  profileGroove: { title: 'Паз с профилем', group: 'grooves', order: 4 },
  chamfer: { title: 'Скос', group: 'grooves', order: 5 },
  fillet: { title: 'Скругление', alias: 'R-паз', group: 'grooves', order: 6 },
  pocket: { title: 'Выборка', group: 'pockets', order: 1 },
  mill: { title: 'Фрезеровка', group: 'mills', order: 1 },
  drill: { title: 'Сверление', group: 'drills', order: 1 },
};

// ── ВИД СВЕРЛЕНИЯ (ось kind==='drill') ───────────────────────────────────────
// Порядок — как в БАЗИС и в 2D-редакторе: сквозные → лицевые → обратные → торцевые.
export const DRILL_TYPES = {
  through: { title: 'Сквозные', short: 'скв.', order: 1 },
  front: { title: 'Лицевые', short: 'лиц.', order: 2 },
  back: { title: 'Обратные', short: 'обр.', order: 3 },
  end: { title: 'Торцевые', short: 'торц.', order: 4 },
};

// ── ВИД СВЕРЛЕНИЯ ↔ ГРАНЬ (ось side) ────────────────────────────────────────
// Оси «вид сверления» и «грань» — разные, но выводимы друг из друга:
// сквозное отверстие видно с обеих сторон ('both'), торцевое — это сверление
// в торец панели ('side'), лицевое — со стороны Z+ ('top'), обратное — Z−
// ('bottom'). Значения оси side — как в 2D-редакторе (src/sketch/ops.js).
export const DRILL_TYPE_SIDE = {
  through: 'both',
  front: 'top',
  back: 'bottom',
  end: 'side',
};

/** Грань отверстия по виду сверления. */
export function sideOfDrillType(type) {
  return DRILL_TYPE_SIDE[type] || 'both';
}

// ── СООТВЕТСТВИЕ ptype БАЗИСА → вид операции ────────────────────────────────
// ptype: 1/2 — паз (по траектории), 3 — прямой паз, 4 — угловой паз,
//         5/6 — скос, 7 — скругление, 8 — контурная фреза, 10 — фрезеровка.
// type === '2' без траектории — выборка (замкнутый контур).
export const BASIS_PTYPE_KIND = {
  1: 'groove',
  2: 'groove',
  3: 'slot',
  4: 'corner',
  5: 'chamfer',
  6: 'chamfer',
  7: 'fillet',
  8: 'mill',
  10: 'mill',
};

/** Число поля (в .b3d значения приходят строками). */
function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

/**
 * Вид операции паза/выборки/скоса.
 *
 * Паз Базиса с НЕСТАНДАРТНЫМ сечением (профиль из библиотеки, а не
 * прямоугольник) — это отдельный вид: `profileGroove`. Осторожно с признаком:
 * нестандартное сечение обязано быть НЕ ПУСТЫМ — иначе голые данные паза
 * (`{ ptype:'2', traj:{…} }` без профиля) стали бы «пазом с профилем».
 *
 * @param {object} cut операция node.panel.cuts[i]
 * @returns {string} id из ENTITY_KINDS
 */
export function kindOfCut(cut) {
  if (!cut) return 'groove';
  const pt = Number(cut.ptype);
  if (pt === 1 || pt === 2) {
    if (hasCustomProfile(cut)) return 'profileGroove';
    return 'groove';
  }
  if (Number.isFinite(pt) && BASIS_PTYPE_KIND[pt]) return BASIS_PTYPE_KIND[pt];
  if (String(cut.type) === '2' && !cut.traj) return 'pocket';
  return 'groove';
}

/**
 * Ось сверла отверстия: нормализованный вектор + признаки «по нормали» /
 * «в торец». Правило: ось почти по нормали (|z| > 0.9) — сверление поперёк
 * толщины, иначе — сверление в торец панели.
 */
export function holeAxisOf(h) {
  const dx = num(h && h.dx), dy = num(h && h.dy), dz = num(h && h.dz);
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0)) return { x: 0, y: 0, z: 1, len: 0, vertical: true, end: false };
  const z = dz / len;
  return { x: dx / len, y: dy / len, z, len, vertical: Math.abs(z) > 0.9, end: Math.abs(z) <= 0.9 };
}

/**
 * Вид сверления отверстия: сквозное / с лицевой стороны / с обратной стороны /
 * торцевое. Лицевая сторона панели — Z+, обратная — Z−.
 *
 * @param {object} h отверстие node.panel.holes[i]
 * @param {number} thk толщина панели
 */
export function drillTypeOf(h, thk) {
  const a = holeAxisOf(h);
  if (a.end) return 'end';
  const t = Math.abs(num(thk) || 16);
  if (String(h && h.mode) === '1' || Math.abs(num(h && h.depth)) >= t - 0.5) return 'through';
  const z = num(h && h.z);
  if (z <= 0.5) return 'back';                 // вход на нижней грани → с обратной стороны
  if (t > 0 && z >= t - 0.5) return 'front';  // вход на верхней грани → с лицевой стороны
  return a.z >= 0 ? 'back' : 'front';
}

/** Вид операции отверстия (в ENTITY_KINDS это всегда 'drill'). */
export function kindOfHole(h, thk) {
  return 'drill';
}

/** Подпись вида операции. */
export function kindTitle(kind) {
  return (ENTITY_KINDS[kind] || {}).title || 'Операция';
}

/** Подпись группы. */
export function groupTitle(group) {
  return (ENTITY_GROUPS[group] || {}).title || 'Операции';
}

/** Подпись вида сверления. */
export function drillTypeTitle(type) {
  return (DRILL_TYPES[type] || {}).title || 'Отверстия';
}

/**
 * КАТЕГОРИЯ операции — то, чем она показана в дереве структуры.
 *
 * Для пазов/выборок/скосов категория = вид операции (каждый вид — своя
 * категория). Для отверстий категория = вид сверления (сквозные / лицевые /
 * обратные / торцевые).
 *
 * @returns {{key:string, group:string, kind:string, title:string, type?:string}}
 */
export function categoryOfCut(cut) {
  const kind = kindOfCut(cut);
  return { key: 'cut:' + kind, group: kindGroup(kind), kind, title: kindTitle(kind) };
}

/** Категория отверстия (по виду сверления). */
export function categoryOfHole(h, thk) {
  const type = drillTypeOf(h, thk);
  return {
    key: 'hole:' + type,
    group: 'drills',
    kind: 'drill',
    type,
    title: 'Отверстия ' + drillTypeTitle(type).toLowerCase(),
  };
}

/** Группа вида операции. */
export function kindGroup(kind) {
  return (ENTITY_KINDS[kind] || {}).group || 'grooves';
}

/**
 * Признак НЕСТАНДАРТНОГО ПРОФИЛЯ сечения паза.
 *
 * У любого паза Базиса есть контур профиля `prof` (сечение). Стандартный паз —
 * прямоугольное сечение (4 отрезка). Если сечение сложнее (дуги, ломаная) —
 * это профиль из библиотеки: имя профиля в данных Базиса НЕТ, только
 * геометрия, поэтому 3D-структура показывает геометрический признак, а 2D
 * дополнительно может подставить имя из своей библиотеки профилей.
 */
export function hasCustomProfile(cut) {
  const prof = cut && cut.prof;
  const elems = prof && (Array.isArray(prof.elems) ? prof.elems : prof);
  if (!elems || !elems.length) return false;
  if (elems.length === 4 && elems.every(e => e && e.t === 'line')) return false;
  return true;
}

/**
 * Параметры операции по её виду — общий контракт для 2D и 3D.
 * Значения, которых у операции нет, = null (а не 0), чтобы «нет параметра»
 * отличалось от «параметр равен нулю».
 *
 * @returns {object} набор параметров по виду операции
 */
export function paramsOfKind(kind, op, thk) {
  switch (kind) {
    case 'drill': {
      const type = drillTypeOf(op, thk);
      return {
        kind, type,
        side: sideOfDrillType(type),
        d: num(op && op.d) || (op && op.r ? num(op.r) * 2 : 0),
        depth: type === 'through' ? null : Math.abs(num(op && op.depth)),
        x: num(op && op.x), y: num(op && op.y), z: num(op && op.z),
        dir: { x: num(op && op.dx), y: num(op && op.dy), z: num(op && op.dz) },
        fast: (op && op.fast) || null,
      };
    }
    case 'pocket':
      return {
        kind, depth: Math.abs(num(op && op.d)) || null,
        contour: (op && op.prof) || (op && op.traj) || null,
        side: (op && op.front) != null ? (String(op.front) === '1' ? 'top' : 'bottom') : null,
      };
    case 'groove':
    case 'slot':
    case 'corner':
    case 'profileGroove':
    case 'chamfer':
    case 'fillet':
    case 'mill':
    default:
      return {
        kind,
        w: num(op && op.w), d: num(op && op.d),
        ang: op && op.ang != null ? num(op.ang) : null,
        r: op && op.r != null ? num(op.r) : null,
        side: (op && op.front) != null ? (String(op.front) === '1' ? 'top' : 'bottom') : null,
        profile: hasCustomProfile(op),
        traj: (op && op.traj) || null,
        prof: (op && op.prof) || null,
      };
  }
}
