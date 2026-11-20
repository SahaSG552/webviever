// blocks.js — ОБЩИЙ ВИД изделия и СБОРОЧНЫЕ ЧЕРТЕЖИ БЛОКОВ.
//
// Структура комплекта — «от большего к меньшему»:
//   1. Общий вид: каркас всего изделия, выноски — номера БЛОКОВ,
//      таблица блоков (наименование + габаритные размеры);
//   2. Сборочный чертёж блока: каркас блока, выноски — номера ПОЗИЦИЙ деталей,
//      таблица деталей блока;
//   3. Чертежи деталей этого блока;
//   4. Следующий блок — и так далее.

import { Vector3 } from 'three';
import { line, rect, text, circle, textWidth } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawHeader, frameRect } from './sheets.js';
import { drawTable, tableExtent } from './spec.js';
import { applyLayoutTemplate } from './layout.js';
import { layoutCallouts, layoutCalloutsLocal, subtreeBox, drawWireSegments, drawWireOps, drawWireDims } from './wire.js';
import { modelViewCells, drawModelView, modelViewNote } from './model-view.js';

/** Колонки таблицы блоков: ключ → заголовок и базовая ширина, мм. */
export const BLOCKS_COLS = {
  pos: { title: 'Поз', w: 8 },
  name: { title: 'Наименование блока', w: 44, align: 'start' },
  size: { title: 'Габарит Ш×В×Г', w: 30 },
  positions: { title: 'Дет.', w: 10 }
};
export const BLOCKS_COL_KEYS = Object.keys(BLOCKS_COLS);

/** Габарит в виде строки «Ш×В×Г» (мм). */
function sizeText(box, format) {
  if (!box) return '';
  const l = format.locale;
  return [box.w, box.h, box.d].map(v => fmtNum(Math.round(v), l)).join('×');
}

/** Проекция мирового габарита → прямоугольник на листе + центр. */
function projectBox(wire, box) {
  if (!box) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let cx = 0, cy = 0, n = 0;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const p = wire.project(new Vector3(x, y, z));
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
        cx += p.x; cy += p.y; n++;
      }
    }
  }
  return { box: { x0, y0, x1, y1 }, center: { x: cx / n, y: cy / n } };
}

/** Ширина таблицы по содержимому (колонки — узкие, лишнего места нет). */
function tableNeedW(cols, rows, format) {
  const size = format.text.table;
  let sum = 0;
  cols.forEach((c, i) => {
    let mx = textWidth(c.title, size, format.text.font);
    for (const r of rows) {
      const v = Array.isArray(r) ? r[i] : '';
      if (v == null) continue;
      mx = Math.max(mx, textWidth(String(v), size, format.text.font));
    }
    sum += mx + 1.6;
  });
  return sum;
}

/** Точка внутри прямоугольника (габарита) — с запасом от границы. */
function inBox(b, p, m = 1) {
  if (!b) return false;
  return p.x > b.x0 + m && p.x < b.x1 - m && p.y > b.y0 + m && p.y < b.y1 - m;
}

/**
 * Привязка выносок блоков: выбираем точку силуэта блока, которая «не принадлежит»
 * другим блокам (максимально далека от их силуэтов).
 *
 * Зачем: у длинных узких блоков (карниз идёт вдоль всего изделия) выбор «крайней
 * точки по направлению наружу» неоднозначен — номер вставал на левый конец
 * карниза вплотную к выноске соседнего блока. «Эксклюзивная» точка уводит
 * выноску туда, где блок виден сам по себе.
 */
function assignBlockAnchors(items) {
  for (const it of items) {
    if (!it.pts || !it.pts.length) continue;
    const others = items.filter(o => o !== it && o.pts && o.pts.length);
    if (!others.length) continue;
    // точки других блоков (подрезанные — чтобы не тормозить)
    const otherPts = [];
    for (const o of others) {
      const step = Math.max(1, Math.ceil(o.pts.length / 400));
      for (let i = 0; i < o.pts.length; i += step) otherPts.push(o.pts[i]);
    }
    // кандидаты — точки силуэта блока, не оказавшиеся внутри чужого блока
    let pool = it.pts.filter(p => !others.some(o => inBox(o.box, p)));
    if (!pool.length) pool = it.pts;
    let best = null, bd = -Infinity;
    for (const p of pool) {
      let d = Infinity;
      for (const q of otherPts) {
        const dd = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
        if (dd < d) d = dd;
      }
      if (d > bd) { bd = d; best = p; }
    }
    if (best) it.anchor = best;
  }
}

/**
 * Элементы выносок для блоков: реальный силуэт блока (точки его панелей) —
 * чтобы выноска привязывалась к видимой границе, а не к габариту.
 */
function blockItems(wire, blocks) {
  const byUid = new Map(wire.labels.map(l => [String(l.node.uid), l]));
  const items = [];
  for (const b of blocks) {
    const pts = [];
    let cx = 0, cy = 0, n = 0;
    const collect = node => {
      const l = byUid.get(String(node.uid));
      if (l) {
        for (const p of l.pts) pts.push(p);
        cx += l.center.x; cy += l.center.y; n++;
      }
      for (const c of node.children || []) collect(c);
    };
    collect(b.node);
    if (!n) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
    }
    items.push({ pos: b.pos, center: { x: cx / n, y: cy / n }, box: { x0, y0, x1, y1 }, pts });
  }
  assignBlockAnchors(items);
  return items;
}

/**
 * Каркас + выноски в сцену листа.
 * @param {Array} items [{pos, center, box}] — что выносить
 * @param {object} opts {mode: 'ring' — номера по кольцу снаружи вида (для блоков),
 *                       'local' — номер у детали (для позиций)}
 */
function drawWire(scene, wire, format, items, area, opts = {}) {
  if (!opts.preDrawn) {
    // видимые рёбра — чёрные, скрытые — светло-серые сплошные
    drawWireSegments(scene, wire.segments, format, { hidden: opts.hidden !== false });
    // операции (отверстия, пазы) и размеры 3D — поверх каркаса
    if (opts.ops !== false) drawWireOps(scene, wire.opPolys, format);
    if (opts.dims !== false) drawWireDims(scene, wire.dimPolys, format);
  }
  const co = opts.mode === 'ring'
    ? layoutCallouts(items, wire.rect, area, { pad: 4.5, step: 6.0 })
    : layoutCalloutsLocal(items, wire.rect, area, { r: opts.r || 1.9 });
  for (const c of co) {
    scene.push(line(c.center.x, c.center.y, c.x, c.y, { w: format.line.thin * 0.9, s: '#111' }));
    scene.push(circle(c.x, c.y, c.r, { w: format.line.thin, s: '#111', fill: '#fff' }));
    scene.push(text(c.x, c.y + c.fs * 0.36, String(c.pos), {
      size: c.fs, anchor: 'middle', bold: true, color: '#111'
    }));
  }
  return co;
}

/** Позиции деталей блока (по Поз) с количеством внутри блока. */
function blockPartRows(doc, block, format) {
  const byPos = new Map(doc.parts.map(p => [p.pos, p]));
  const rows = [];
  for (const pos of block.positions) {
    const p = byPos.get(pos);
    if (!p) continue;
    rows.push({
      part: p,
      qty: block.counts.get(pos) || 1,
      cells: [
        String(pos),
        p.desig || p.artPos || '',
        p.name || '',
        String(block.counts.get(pos) || 1),
        `${fmtNum(p.size.w, format.locale)}×${fmtNum(p.size.h, format.locale)}`
      ]
    });
  }
  return rows;
}

/**
 * ЛИСТ «ОБЩИЙ ВИД»: каркас изделия + выноски блоков + таблица блоков.
 */
export function buildOverviewSheet(doc, format, opts = {}) {
  const s = sheetSize(format);
  const f0 = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const tbH = 0; // сборочные листы без штампа
  const titleSize = format.text.title;
  const headerInset = format.header.enabled ? Math.max(0, Number(format.header.height) || 0) + 2 : 0;
  const scene = [];
  const f = drawFrame(scene, format);
  const editableStart = scene.length;
  const y = f.y + headerH + 2;

  // таблица блоков — справа
  const blocks = doc.blocks || [];
  const tableCfg = format.layout?.tables?.blocks || {};
  const labels = tableCfg.labels || {};
  const colDefs = Object.fromEntries(Object.entries(BLOCKS_COLS).map(([key, def]) => [
    key, { ...def, title: String(labels[key] || '').trim() || def.title }
  ]));
  const keys = (Array.isArray(tableCfg.columns) && tableCfg.columns.length ? tableCfg.columns : BLOCKS_COL_KEYS)
    .filter(key => colDefs[key]);
  const kk = keys.length ? keys : BLOCKS_COL_KEYS;
  const items = blocks.map((b, index) => ({
    index,
    pos: b.pos,
    name: b.name || '—',
    size: sizeText(b.box, format),
    positions: b.positions.length
  }));
  const sortKey = tableCfg.sort || 'pos';
  const dir = tableCfg.ascending === false ? -1 : 1;
  items.sort((a, b) => {
    if (sortKey === 'index') return (a.index - b.index) * dir;
    const av = a[sortKey], bv = b[sortKey];
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir || a.index - b.index;
    return String(av ?? '').localeCompare(String(bv ?? ''), 'ru', { numeric: true, sensitivity: 'base' }) * dir || a.index - b.index;
  });
  const rows = items.map(item => kk.map(key => String(item[key] ?? '')));
  const cols = kk.map(key => ({ ...colDefs[key] }));
  const tableW = Math.min(tableNeedW(cols, rows, format), f.w * 0.42);
  const tableX = f.x + f.w - tableW - 2;
  const tableExtentValue = tableExtent(cols, rows, tableW, format);
  const tableSource = { x: tableX, y, w: tableExtentValue.w, h: tableExtentValue.h };
  const contentBox = { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) };
  const intrinsic = {
    header: { w: 0, h: headerH },
    footer: { w: 0, h: tbH },
    blocks: { w: tableSource.w, h: tableSource.h }
  };

  // Каждый вид — своя ячейка: объёмный и фронтальный не делят масштаб.
  const ranges = [];
  const views = modelViewCells(format, 'overview', intrinsic, contentBox);
  for (const { node, cfg, cell } of views) {
    if (!cell) continue;
    const viewStart = scene.length;
    const { wire } = drawModelView(scene, opts.model, cell, format, node, {
      cfg, brepMeshes: opts.brepMeshes
    });
    if (wire && wire.segments.length) {
      const items = blockItems(wire, blocks);
      drawWire(scene, wire, format, items, cell, { mode: 'local', r: 2.2, preDrawn: true });
      if (views.length === 1) {
        scene.push(text(cell.x, cell.y + cell.h + format.text.size * 1.2,
          `${modelViewNote(cfg, 'изделия')}; номера блоков — по таблице`, {
            size: format.text.table, color: '#666', italic: true
          }));
      }
    }
    ranges.push({ content: node.content, start: viewStart, end: scene.length, source: cell });
  }

  // таблица блоков
  const tableStart = scene.length;
  const tableH = drawTable(scene, tableX, y, tableW, cols, rows, format);
  const tableEnd = scene.length;
  // Шапка — отдельная ячейка flex-дерева, поэтому контент листа занимает
  // всю внутреннюю рамку; вычитать её здесь нельзя (иначе двойной отступ).
  const boxes = { content: contentBox };
  ranges.push({ content: 'blocks', start: tableStart, end: tableEnd,
    source: { x: tableX, y, w: tableExtentValue.w, h: tableH } });
  applyLayoutTemplate(scene, boxes, 'overview', format, ranges, boxes.content);

  return [{
    kind: 'overview',
    layoutKey: 'overview',
    editableStart,
    name: 'Общий вид',
    title: 'Общая схема сборки',
    width: s.w,
    height: s.h,
    scene,
    editableStart,
    boxes
  }];
}

/**
 * ЛИСТ «СБОРОЧНЫЙ ЧЁРТЕЖ БЛОКА»: каркас блока + выноски позиций + таблица деталей.
 * Если таблица не влезает — продолжается на следующем листе.
 */
export function buildBlockSheet(doc, format, opts = {}) {
  const block = opts.block;
  if (!block) return [];
  const s = sheetSize(format);
  const f0 = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const tbH = 0;                 // штампа на схеме сборки нет
  const titleSize = format.text.title;
  const sheets = [];

  const partRows = blockPartRows(doc, block, format);
  const rowH = format.text.table * 1.6;
  const cols = [
    { title: 'Поз', w: 8 },
    { title: 'Обозначение', w: 32, align: 'start' },
    { title: 'Наименование', w: 34, align: 'start' },
    { title: 'Кол-во', w: 12 },
    { title: 'Размер', w: 22 }
  ];

  // сколько строк влезает
  const budget = f0.h - headerH - tbH - 6;
  const maxRows = Math.max(5, Math.floor((budget - titleSize * 2.6) / rowH));

  const chunks = [];
  for (let i = 0; i < partRows.length; i += maxRows) chunks.push(partRows.slice(i, i + maxRows));
  if (!chunks.length) chunks.push([]);

  chunks.forEach((chunk, ci) => {
    const scene = [];
    const f = drawFrame(scene, format);
    const editableStart = scene.length;
    const headerInset = format.header.enabled ? Math.max(0, Number(format.header.height) || 0) + 2 : 0;
    const y = f.y + headerH + 2;

    const tableW = Math.min(tableNeedW(cols, partRows.map(r => r.cells), format), f.w * 0.42);
    const tableX = f.x + f.w - tableW - 2;
    const tableRows = chunk.map(r => r.cells);
    const tableExtentValue = tableExtent(cols, tableRows, tableW, format);
    const tableSource = { x: tableX, y, w: tableExtentValue.w, h: tableExtentValue.h };
    const contentBox = { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) };
    const intrinsic = {
      header: { w: 0, h: headerH },
      footer: { w: 0, h: tbH },
      positions: { w: tableSource.w, h: tableSource.h }
    };

    // Каждый вид блока — отдельная ячейка со своим ракурсом.
    const ranges = [];
    if (ci === 0) {
      const views = modelViewCells(format, 'assembly', intrinsic, contentBox);
      for (const { node, cfg, cell } of views) {
        if (!cell) continue;
        const viewStart = scene.length;
        const { wire } = drawModelView(scene, opts.model, cell, format, node, {
          cfg, subtree: block.node, brepMeshes: opts.brepMeshes
        });
        if (wire && wire.segments.length) {
          const byUid = new Map(doc.parts.map(p => [String(p.node.uid), p.pos]));
          const items = [];
          for (const l of wire.labels) {
            const pos = byUid.get(String(l.node.uid));
            if (pos != null) items.push({ pos, center: l.center, box: l.box, pts: l.pts });
          }
          drawWire(scene, wire, format, items, cell, { r: 1.9, preDrawn: true });
          if (views.length === 1) {
            scene.push(text(cell.x, cell.y + cell.h + format.text.size * 1.2,
              modelViewNote(cfg, 'блока'), {
                size: format.text.table, color: '#666', italic: true
              }));
          }
        }
        ranges.push({ content: node.content, start: viewStart, end: scene.length, source: cell });
      }
    }

    // таблица деталей блока
    const tableStart = scene.length;
    const tableH = drawTable(scene, tableX, y, tableW, cols, tableRows, format);
    const tableEnd = scene.length;
    // Шапка — отдельная ячейка flex-дерева: контент занимает всю рамку.
    const boxes = { content: contentBox };
    ranges.push({ content: 'positions', start: tableStart, end: tableEnd,
      source: { x: tableX, y, w: tableExtentValue.w, h: tableH },
      visible: format.layout?.templates?.assembly?.positionsVisible !== false });
    applyLayoutTemplate(scene, boxes, 'assembly', format, ranges, boxes.content);

    // штамп на схеме сборки не нужен (информация — в шапке и таблице деталей)
    sheets.push({
      kind: 'assembly',
      layoutKey: 'assembly',
      name: `Сборка поз ${block.pos} — ${block.name}`,
      title: `Схема сборки блока «${block.name}»`,
      width: s.w,
      height: s.h,
      scene,
      block,
      editableStart,
      boxes
    });
  });

  return sheets;
}

