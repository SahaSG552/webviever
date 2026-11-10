// Типы отверстий и таблица отверстий — по БАЗИС-Мебельщику (Drawings.pdf §2.3.4, §2.3.10).
//
// Термины БАЗИС:
//   • сквозное  — глубина не указывается (H пусто), видно с обеих сторон;
//   • с лицевой стороны / с обратной стороны — сверление по нормали от грани;
//   • торцевое   — сверление в торец (ось лежит в плоскости пласти).
//
// Лицевая сторона панели — Z+ (вьюер: кадр «top»), обратная — Z− («bottom»).
// Сортировка таблицы — как в БАЗИС: сквозные → лицевые → обратные → торцевые.
//
// ТАКСОНОМИЯ ЖИВЁТ В ОБЩЕМ МОДУЛЕ src/entities.js (владелец — 3D-сторона):
// вид сверления и ось сверла считаются там, чтобы 2D и 3D не разошлись.
// Здесь остались только таблица, группировка и форматирование.

import { DRILL_TYPES, drillTypeOf, holeAxisOf } from '../entities.js';
import { holeSide } from './side.js';

export const HOLE = {
  THROUGH: 'through',
  FRONT: 'front',
  BACK: 'back',
  END: 'end'
};

// порядок групп в таблице отверстий
const ORDER = [HOLE.THROUGH, HOLE.FRONT, HOLE.BACK, HOLE.END];

export const HOLE_LABEL = {
  [HOLE.THROUGH]: DRILL_TYPES.through.short,
  [HOLE.FRONT]: DRILL_TYPES.front.short,
  [HOLE.BACK]: DRILL_TYPES.back.short,
  [HOLE.END]: DRILL_TYPES.end.short
};

export const HOLE_TITLE = {
  [HOLE.THROUGH]: 'сквозное',
  [HOLE.FRONT]: 'с лицевой стороны',
  [HOLE.BACK]: 'с обратной стороны',
  [HOLE.END]: 'торцевое'
};

/** Ось сверла: нормализованный вектор + признаки «по нормали» / «в торец». */
export const holeAxis = holeAxisOf;

/** Тип отверстия по БАЗИС — общий модуль (src/entities.js). */
export const holeType = drillTypeOf;

/** Глубина для таблицы: у сквозного пусто (H в БАЗИС не заполняется). */
export function holeDepthCell(h, thk) {
  const t = Math.abs(thk || 16);
  const a = holeAxis(h);
  if (!a.end && (String(h.mode) === '1' || Math.abs(h.depth || 0) >= t - 0.5)) return null;
  return Math.abs(h.depth || 0);
}

/** Сторона отверстия для вида: 'top' | 'bottom' | 'side' — совпадает с ops.holeSide. */
export function holeFaceSide(h, thk) {
  const a = holeAxis(h);
  if (a.end) return 'side';
  const t = Math.abs(thk || 16);
  if (String(h.mode) === '1' || Math.abs(h.depth || 0) >= t - 0.5) return 'both';
  const z = h.z || 0;
  if (z <= 0.5) return 'bottom';
  if (t > 0 && z >= t - 0.5) return 'top';
  return 'both';
}

/** Число без хвостовых нулей: 8 → «8», 8.5 → «8,5». */
export function num(v) {
  if (v == null || !isFinite(v)) return '';
  const r = Math.round(v * 1000) / 1000;
  return String(r).replace('.', ',');
}

/**
 * Заголовок группы отверстий по виду крепежа — как в БАЗИС: «4отв ⌀3×1».
 * У сквозного отверстия глубина не задаётся, поэтому в заголовке её нет.
 */
export function holeGroupLabel(count, dia, depth) {
  const h = depth == null ? '' : '×' + num(depth);
  return count + 'отв ⌀' + num(dia) + h;
}

/**
 * Таблица отверстий панели — строки в порядке БАЗИС, с номерами.
 *
 * Порядок как в БАЗИС: сквозные → лицевые → обратные → торцевые;
 * внутри типа — по виду крепежа (Ø, глубина), внутри вида — по координатам.
 * Каждая группа получает заголовок «Nотв ØD×H» (те же группы, что и
 * размерные цепочки авторазмеров).
 *
 * @param {Array} holes массив отверстий панели (holes[i])
 * @param {number} thk толщина панели
 * @param {(x:number)=>number} [mapX] преобразование X под текущий вид (зеркало для «спины»)
 */
export function buildHoleTable(holes, thk, mapX) {
  const rows = (holes || []).map((h, i) => {
    const type = holeType(h, thk);
    return {
      i,                       // индекс в panel.holes
      type,
      label: HOLE_LABEL[type],
      title: HOLE_TITLE[type],
      dia: h.d || (h.r ? h.r * 2 : 0),
      depth: holeDepthCell(h, thk),
      through: type === HOLE.THROUGH,
      end: type === HOLE.END,
      side: holeFaceSide(h, thk),
      /* ПРАВИЛО СТОРОНЫ (итерация A): сторона по правилу (holeSide) — не то же
         самое, что holeFaceSide (вид сверления: скв/торц по mode и end). */
      ownSide: holeSide(h, thk),
      x: mapX ? mapX(h.x || 0) : (h.x || 0),
      y: h.y || 0
    };
  });
  rows.sort((a, b) => {
    const d = ORDER.indexOf(a.type) - ORDER.indexOf(b.type);
    if (d) return d;
    if (Math.abs(a.dia - b.dia) > 0.01) return a.dia - b.dia;
    const ad = a.depth == null ? -1 : a.depth, bd = b.depth == null ? -1 : b.depth;
    if (Math.abs(ad - bd) > 0.01) return ad - bd;
    if (Math.abs(a.x - b.x) > 0.01) return a.x - b.x;
    return a.y - b.y;
  });
  rows.forEach((r, k) => { r.n = k + 1; });

  // группы по виду крепежа — заголовки «Nотв ØD×H»
  const groups = new Map();
  for (const r of rows) {
    const key = r.type + '|' + r.dia + '|' + (r.depth == null ? '' : r.depth);
    let g = groups.get(key);
    if (!g) {
      g = { key, type: r.type, dia: r.dia, depth: r.depth, count: 0, label: '' };
      groups.set(key, g);
    }
    g.count++;
    r.group = g;
  }
  for (const g of groups.values()) g.label = holeGroupLabel(g.count, g.dia, g.depth);
  // первая строка каждой группы — по ней рисуем заголовок
  const seen = new Set();
  for (const r of rows) {
    r.groupFirst = !seen.has(r.group);
    seen.add(r.group);
  }
  return rows;
}

/** Группировка строк по типу — для подзаголовков в панели. */
export function groupHoleRows(rows) {
  const out = [];
  for (const type of ORDER) {
    const items = rows.filter(r => r.type === type);
    if (items.length) out.push({ type, label: HOLE_LABEL[type], title: HOLE_TITLE[type], rows: items });
  }
  return out;
}
