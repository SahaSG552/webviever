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
import { drawFrame, drawHeader, drawTitleBlock, frameRect } from './sheets.js';
import { drawTable } from './spec.js';
import { wireView, layoutCallouts, layoutCalloutsLocal, subtreeBox, drawWireSegments } from './wire.js';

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
    let mx = textWidth(c.title, size);
    for (const r of rows) {
      const v = Array.isArray(r) ? r[i] : '';
      if (v == null) continue;
      mx = Math.max(mx, textWidth(String(v), size));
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
  // видимые рёбра — чёрные, скрытые — светло-серые тонким пунктиром
  drawWireSegments(scene, wire.segments, format);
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
  const tbH = format.titleBlock.enabled ? format.titleBlock.height : 0;
  const titleSize = format.text.title;
  const scene = [];
  const f = drawFrame(scene, format);
  let y = f.y + headerH + 2;
  scene.push(text(f.x + 2, y + titleSize, 'Общий вид изделия', {
    size: titleSize, bold: true, color: '#111'
  }));
  y += titleSize * 1.5;

  // таблица блоков — справа
  const blocks = doc.blocks || [];
  const rows = blocks.map(b => [
    String(b.pos),
    b.name || '—',
    sizeText(b.box, format),
    String(b.positions.length)
  ]);
  const cols = [
    { title: 'Поз', w: 8 },
    { title: 'Наименование блока', w: 44, align: 'start' },
    { title: 'Габарит Ш×В×Г', w: 30 },
    { title: 'Дет.', w: 10 }
  ];
  const tableW = Math.min(tableNeedW(cols, rows, format), f.w * 0.42);
  const viewArea = {
    x: f.x + 2, y,
    w: f.w - 4 - tableW - 4,
    h: f.h - headerH - (y - f.y) - tbH - 4
  };

  // каркас изделия
  const wire = opts.model ? wireView(opts.model, viewArea, {
    azimuth: opts.azimuth, elevation: opts.elevation, margin: 7
  }) : null;
  if (wire && wire.segments.length) {
    const items = blockItems(wire, blocks);
    drawWire(scene, wire, format, items, viewArea, { mode: 'local', r: 2.2 });
    scene.push(text(viewArea.x, viewArea.y + viewArea.h + format.text.size * 1.2,
      'Каркасный вид изделия; невидимые рёбра — светло-серым пунктиром; номера блоков — по таблице', {
        size: format.text.table, color: '#666', italic: true
      }));
  }

  // таблица блоков
  let ty = y;
  scene.push(text(f.x + f.w - tableW - 2, ty + titleSize * 0.8, 'Сборочные узлы', {
    size: titleSize * 0.8, bold: true, color: '#111'
  }));
  ty += titleSize * 1.3;
  drawTable(scene, f.x + f.w - tableW - 2, ty, tableW, cols, rows, format);

  drawTitleBlock(scene, format, {
    partNo: doc.article.order || doc.article.name,
    name: doc.article.name,
    size: `${blocks.length} узл.`,
    qty: doc.parts.reduce((a, p) => a + p.qty, 0),
    material: (doc.parts[0] && doc.parts[0].material) || ''
  }, 'corner');

  return [{
    kind: 'overview',
    name: 'Общий вид',
    title: 'Общая схема сборки',
    width: s.w,
    height: s.h,
    scene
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
    let y = f.y + headerH + 2;
    const head = ci === 0
      ? `Сборочный чертёж. Поз ${block.pos} — ${block.name}`
      : `Сборочный чертёж. Поз ${block.pos} — ${block.name} (продолжение)`;
    scene.push(text(f.x + 2, y + titleSize, head, { size: titleSize, bold: true, color: '#111' }));
    y += titleSize * 1.5;

    const tableW = Math.min(tableNeedW(cols, partRows.map(r => r.cells), format), f.w * 0.42);
    const viewArea = {
      x: f.x + 2, y,
      w: f.w - 4 - tableW - 4,
      h: f.h - headerH - (y - f.y) - tbH - 4
    };

    // каркас блока + выноски позиций (только на первом листе)
    if (ci === 0 && opts.model) {
      const wire = wireView(opts.model, viewArea, {
        azimuth: opts.azimuth, elevation: opts.elevation, margin: 7,
        subtree: block.node
      });
      if (wire && wire.segments.length) {
        const byUid = new Map(doc.parts.map(p => [String(p.node.uid), p.pos]));
        const items = [];
        for (const l of wire.labels) {
          const pos = byUid.get(String(l.node.uid));
          if (pos != null) items.push({ pos, center: l.center, box: l.box, pts: l.pts });
        }
        drawWire(scene, wire, format, items, viewArea, { r: 1.9 });
        scene.push(text(viewArea.x, viewArea.y + viewArea.h + format.text.size * 1.2,
          'Каркас блока; невидимые рёбра — светло-серым пунктиром', {
            size: format.text.table, color: '#666', italic: true
          }));
      }
    }

    // таблица деталей блока
    let ty = y;
    scene.push(text(f.x + f.w - tableW - 2, ty + titleSize * 0.8, 'Детали блока', {
      size: titleSize * 0.8, bold: true, color: '#111'
    }));
    ty += titleSize * 1.3;
    drawTable(scene, f.x + f.w - tableW - 2, ty, tableW, cols, chunk.map(r => r.cells), format);

    // штамп на схеме сборки не нужен (информация — в шапке и таблице деталей)
    sheets.push({
      kind: 'assembly',
      name: `Сборка поз ${block.pos} — ${block.name}`,
      title: `Схема сборки блока «${block.name}»`,
      width: s.w,
      height: s.h,
      scene,
      block
    });
  });

  return sheets;
}

