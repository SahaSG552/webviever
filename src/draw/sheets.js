// sheets.js — ЛИСТЫ: рамка, шапка, штамп, компоновка деталей.
//
// Лист деталей построен как в БАЗИС: в ячейке — «заготовка» (лицевая в модели),
// вид с размерами по БАЗИС, таблица сверления; внизу — штамп позиции.

import { line, rect, text, textWidth, circle } from './scene.js';
import { fmtNum, sheetSize, scaleLabel } from './format.js';
import { drawView, drawHoleTable, drawGrooveTable, drawEdgeTable, drawLsk, holeTableWidth, grooveTableWidth, edgeTableWidth, viewFit, viewScale } from './detail.js';
import { holeFaceSide } from '../ops/holetable.js';
import { cutSide } from '../sketch/ops.js';
import { contourBBox } from '../ops/edit.js';
import { DEFAULT_LAYOUT_TEMPLATES, fitSceneRange, insetLayoutCell, layoutFlexTree, layoutTreeFor, normalizeLayoutTree, pruneLayoutTree } from './layout.js';

/** Габарит контура панели (в системе панели). */
function partBox(panel) {
  return contourBBox(panel && panel.contour);
}

/** Рамка листа (внутренние поля). */
export function frameRect(format) {
  const s = sheetSize(format);
  return {
    x: format.margin.l, y: format.margin.t,
    w: s.w - format.margin.l - format.margin.r,
    h: s.h - format.margin.t - format.margin.b
  };
}

/** Рамка + поля. */
export function drawFrame(scene, format) {
  const s = sheetSize(format);
  const f = frameRect(format);
  if (format.frame) {
    scene.push(rect(f.x, f.y, f.w, f.h, { lw: format.line.frame, s: '#111' }));
    scene.push(rect(f.x + 1.5, f.y + 1.5, f.w - 3, f.h - 3, { lw: format.line.thin, s: '#111' }));
  }
  return f;
}

/**
 * Шапка листа: только название заказа и описание изображённого чертежа.
 *
 * В шапке НЕТ артикула/изделия/материала: материал печатается в штампе,
 * а что изображено — в названии чертежа (title листа).
 *
 * @param {string} title описание чертежа («Общая схема сборки», «Схема сборки
 *        блока „…“», «Чертёж детали Поз 3 — Перегородка»)
 */
export function drawHeader(scene, format, info, sheetNo, sheetCount, title, box = null) {
  if (!format.header.enabled) return 0;
  const f = frameRect(format);
  const h = box?.h ?? format.header.height;
  const headerX = box?.x ?? f.x;
  const y = box?.y != null ? box.y + 1.5 : f.y + 1.5;
  const width = box?.w ?? f.w;
  const labels = { order: 'Заказ', date: 'Дата печати', product: 'Изделие', article: 'Артикул', material: 'Материал' };
  const size = format.text.size;
  const fields = (format.header.fields || []).map(key => {
    if (key === 'title') return { key, value: title || '' };
    if (key === 'sheet') return { key, value: `Лист ${sheetNo} из ${sheetCount}` };
    if (key === 'total') return { key, value: `Всего листов: ${sheetCount}` };
    const value = info[key];
    return { key, value: value ? `${labels[key] || key}: ${value}` : '' };
  }).filter(field => field.value);
  const x0 = headerX + 3, right = headerX + width - 3;
  const available = Math.max(1, right - x0);
  const leftFields = fields.filter(field => field.key !== 'sheet' && field.key !== 'total');
  const rightFields = fields.filter(field => field.key === 'sheet' || field.key === 'total');
  const widthOf = field => textWidth(field.value, size, format.text.font);
  const naturalTotal = [...leftFields, ...rightFields].reduce((sum, field) => sum + widthOf(field), 0)
    + Math.max(0, fields.length - 1) * size * 1.2;
  const fit = naturalTotal > available ? Math.max(0.55, available / naturalTotal) : 1;
  let x = x0;
  for (const field of leftFields) {
    scene.push(text(x, y + size, field.value, { size: size * fit, color: '#111' }));
    x += widthOf(field) * fit + size * 1.2 * fit;
  }
  x = right;
  for (const field of rightFields.slice().reverse()) {
    scene.push(text(x, y + size, field.value, { size: size * fit, anchor: 'end', color: '#111' }));
    x -= widthOf(field) * fit + size * 1.2 * fit;
  }
  scene.push(line(headerX + 1.5, y + size * 1.6, headerX + width - 1.5, y + size * 1.6, { w: format.line.thin, s: '#111' }));
  return h;
}

/**
 * Штамп (основная надпись) — данные ТЕКУЩЕГО чертежа.
 *
 * placement: 'band'  — полоса внизу (лист детали: параметры детали);
 *           'corner' — блок в правом нижнем углу (общий вид).
 * box — явный контейнер (мм листа) из format.layout.title: элемент рисуется
 * ровно в нём. Штамп рисуется ВНУТРИ рамки (с зазором) — на границу листа
 * не налезает.
 */
export function drawTitleBlock(scene, format, info, placement = 'band', box = null) {
  if (!format.titleBlock.enabled) return { w: 0, h: 0 };
  const f = frameRect(format);
  const size = format.text.size;
  const small = format.text.table;
  const fields = format.titleBlock.fields || [];
  const labels = {
    pos: 'Поз', partNo: 'Обозначение', size: 'Размер', thickness: 'Толщина',
    qty: 'Кол-во', material: 'Материал', name: 'Наименование', scale: 'Масштаб',
    ...(format.titleBlock.fieldLabels || {})
  };
  const values = {
    pos: info.pos != null ? String(info.pos) : '',
    partNo: info.partNo || '',
    size: info.size || '',
    thickness: info.thickness != null ? `${fmtNum(info.thickness, format.locale)} мм` : '',
    qty: info.qty != null ? `${info.qty} шт` : '',
    material: info.material || '',
    name: info.name || '',
    scale: info.scale || ''
  };

  const gap = 1.5;                       // зазор штампа до рамки листа
  if (placement === 'band') {
    const h = box && box.h != null ? box.h : format.titleBlock.height;
    const y = box && box.y != null ? box.y : f.y + f.h - gap - h;
    const x = box && box.x != null ? box.x : f.x + gap;
    const w = box && box.w != null ? box.w : f.w - gap * 2;
    scene.push(rect(x, y, w, h, { lw: format.line.frame, s: '#111' }));
    // Отдельная ячейка логотипа: настройка раньше существовала только в
    // формате, но отрисовка штампа её игнорировала.
    const logoW = format.titleBlock.logo ? Math.min(Math.max(18, textWidth(format.titleBlock.logoText || 'БАЗИС', small * 1.5) + 5), w * 0.2) : 0;
    if (logoW > 0) {
      scene.push(line(x + logoW, y, x + logoW, y + h, { w: format.line.thin * 0.8, s: '#bbb' }));
      scene.push(text(x + logoW / 2, y + h * 0.58, format.titleBlock.logoText || 'БАЗИС', { size: Math.min(small * 1.5, h * 0.32), anchor: 'middle', bold: true, color: '#333' }));
    }
    // ячейки: ширина — по содержимому, материал — на остаток
    const matIdx = fields.indexOf('material');
    const others = fields.filter(k => k !== 'material');
    const avail = w - logoW;
    const matW = matIdx >= 0 ? Math.min(avail * 0.42, 96) : 0;
    const rest = avail - matW;
    const widths = others.map(k => Math.max(textWidth(labels[k] || k, small), textWidth(values[k] || '', small * 1.15)) + 2.2);
    const sumW = widths.reduce((a, b) => a + b, 0);
    const kk = sumW > rest ? rest / sumW : 1;
    let cx = x + logoW;
    others.forEach((key, i) => {
      const cw = widths[i] * kk;
      if (i) scene.push(line(cx, y, cx, y + h, { w: format.line.thin * 0.8, s: '#bbb' }));
      scene.push(text(cx + cw / 2, y + small * 1.25, labels[key] || key, {
        size: small, anchor: 'middle', color: '#666'
      }));
      const v = values[key] || '';
      const fs = textWidth(v, small * 1.15) > cw - 1 ? small * 0.95 : small * 1.15;
      scene.push(text(cx + cw / 2, y + small * 3.3, v, { size: fs, anchor: 'middle', bold: true, color: '#111' }));
      cx += cw;
    });
    if (matIdx >= 0) {
      scene.push(line(cx, y, cx, y + h, { w: format.line.thin * 0.8, s: '#bbb' }));
      scene.push(text(cx + matW / 2, y + small * 1.25, labels.material, { size: small, anchor: 'middle', color: '#666' }));
      const v = values.material || '';
      let fs = small * 1.15;
      while (fs > 0.9 && textWidth(v, fs) > matW - 2) fs -= 0.05;
      scene.push(text(cx + matW / 2, y + small * 3.3, v, { size: fs, anchor: 'middle', bold: true, color: '#111' }));
    }
    return { w, h, x, y };
  }

  // corner — компактный блок с подписями слева и значениями справа
  const w = format.titleBlock.width, h = format.titleBlock.height;
  const x = f.x + f.w - gap - w, y = f.y + f.h - gap - h;
  scene.push(rect(x, y, w, h, { lw: format.line.frame, s: '#111' }));
  const rows = fields.filter(k => k !== 'material');
  const rowH = (h - 2) / (rows.length + 1);
  rows.forEach((key, i) => {
    const ry = y + 1 + i * rowH;
    scene.push(text(x + 2, ry + rowH * 0.65, (labels[key] || key) + ':', { size: small, color: '#555' }));
    scene.push(text(x + w - 2, ry + rowH * 0.65, values[key] || '', { size: small, anchor: 'end', bold: true, color: '#111' }));
    scene.push(line(x, ry + rowH, x + w, ry + rowH, { w: format.line.thin * 0.6, s: '#bbb' }));
  });
  const my = y + h - (h - 1 - rows.length * rowH);
  scene.push(line(x, my, x + w, my, { w: format.line.thin, s: '#111' }));
  scene.push(text(x + 2, my + rowH * 0.7, values.material || '', { size: small, color: '#111', italic: true }));
  return { w, h, x, y };
}

/**
 * Какие стороны детали показывать на чертеже.
 *
 * Правило заказчика: чертёж делается ТОЛЬКО на сторону с обработками.
 * Если обработки есть только с изнанки — рисуется только обратная сторона
 * (и наоборот). Если обработки с обеих сторон — оба вида на одном листе.
 *
 * Сквозные и торцевые отверстия обработкой стороны не считаются: они видны
 * с обеих сторон и показываются на любом виде.
 */
export function partSides(part) {
  const panel = (part && part.panel) || {};
  const thk = Math.abs(panel.thickness || 16);
  let top = false, bottom = false;
  for (const h of panel.holes || []) {
    const side = holeFaceSide(h, thk);
    if (side === 'top') top = true;
    else if (side === 'bottom') bottom = true;
  }
  for (const c of panel.cuts || []) {
    const side = cutSide(c, thk);
    if (side === 'top') top = true;
    else if (side === 'bottom') bottom = true;
  }
  const sides = [];
  if (top) sides.push('top');
  if (bottom) sides.push('bottom');
  if (!sides.length) sides.push('top');       // деталь без обработок — лицевая
  return sides;
}

/** Нужна ли обратная сторона детали (совместимость со старыми вызовами). */
export function needsBackSide(part) {
  return partSides(part).includes('bottom');
}

/**
 * Область вида внутри ячейки (без колонки таблиц операций) — по ней считается
 * масштаб. Для обеих сторон одна и та же → масштаб у них общий.
 */
function cellViewArea(part, side, area, format) {
  const gutter = format.detail.gutter != null ? format.detail.gutter : 5;
  const maxTableW = Math.min(area.w * 0.42, 62);
  const holeW = format.detail.holeTable ? holeTableWidth(part, [side], format, maxTableW) : 0;
  const edgeW = format.detail.edges ? edgeTableWidth(part, format) : 0;
  const tableW = Math.min(maxTableW, Math.max(holeW, edgeW));
  return {
    x: area.x + gutter,
    y: area.y + gutter,
    w: area.w - tableW - gutter * 2,
    h: area.h - gutter * 2
  };
}

/**
 * Вид детали с размерами (без таблиц) — для одной стороны.
 */
export function detailView(scene, part, side, area, format, opts = {}) {
  const small = format.text.table;
  const drawOpts = { alignX: opts.alignX, alignY: opts.alignY, sharedMargins: opts.sharedMargins, fit: opts.fit };
  if (opts.k) drawOpts.k = opts.k;
  const view = drawView(scene, part, side, area, format, drawOpts);
  if (format.detail.blankView) {
    const bArea = {
      x: area.x, y: area.y,
      w: Math.min(area.w * 0.22, 42), h: Math.min(area.h * 0.3, 50)
    };
    drawView(scene, part, side, bArea, format, { blank: true, raw: true });
    scene.push(rect(bArea.x, bArea.y, bArea.w, bArea.h, { lw: format.line.thin, s: '#ccc', dash: '3 2' }));
  }
  // подпись вида: какая сторона показана + масштаб
  const cap = side === 'bottom' ? 'Обратная сторона' : 'Лицевая сторона';
  scene.push(text(area.x, area.y - 1, cap, { size: small, color: '#666', italic: true }));
  scene.push(text(area.x + area.w, area.y - 1, 'М ' + scaleLabel(view.k), {
    size: small, anchor: 'end', color: '#666'
  }));
  return view.k;
}

/**
 * Настройки таблицы (состав/порядок колонок, сортировка) из формата.
 * fit=true — таблица должна вписаться в контейнер (ужимается шрифт).
 */
export function tableOpts(format, key, fit = false) {
  const t = (format.layout && format.layout.tables && format.layout.tables[key]) || {};
  return {
    columns: t.columns,
    labels: t.labels,
    sort: t.sort,
    ascending: t.ascending !== false,
    fit
  };
}

/**
 * Таблицы детали: операций, пазов, кромок — ОДИН комплект на весь лист
 * (даже если показаны две стороны) + знаки ЛСК у углов таблицы операций.
 *
 * targets — явные контейнеры из format.layout ({ops, grooves, edges});
 *           если контейнера нет — элемент встаёт по авто-компоновке (стек
 *           в колонке справа от вида).
 *
 * Возвращает фактические контейнеры нарисованных элементов (мм листа) —
 * они нужны редактору компоновки и для привязки знака ЛСК.
 */
function shiftSceneRange(scene, start, dx, dy) {
  if (!dx && !dy) return;
  for (let i = start; i < scene.length; i++) {
    const item = scene[i];
    for (const key of ['x', 'x1', 'x2', 'cx']) if (Number.isFinite(item[key])) item[key] += dx;
    for (const key of ['y', 'y1', 'y2', 'cy']) if (Number.isFinite(item[key])) item[key] += dy;
    for (const key of ['p0', 'c1', 'c2', 'p']) if (item[key]) item[key] = { x: item[key].x + dx, y: item[key].y + dy };
    if (Array.isArray(item.pts)) item.pts = item.pts.map(p => ({ x: p.x + dx, y: p.y + dy }));
  }
}

function alignOffset(free, mode) {
  return mode === 'end' ? free : mode === 'center' ? free / 2 : 0;
}

/**
 * Единое правило размещения любой таблицы в flex-ячейке:
 *  * ширина — ровно столько, сколько нужно колонкам для текста (не растягиваем);
 *  * высота — фактическая высота нарисованной таблицы;
 *  * положение — по alignX/alignY ячейки;
 *  * масштаб — только аварийно, если ячейка физически меньше таблицы.
 * Возвращает фактические границы контента для редактора/ЛСК.
 */
function placeTableInCell(scene, cell, { draw, width, height = 0 }) {
  const inner = insetLayoutCell(cell);
  const contentW = Math.min(width, inner.w);
  const tmp = [];
  const drawnH = draw(tmp, contentW);
  const naturalH = Math.max(height, drawnH);
  let contentH = naturalH;
  let contentW2 = contentW;
  const overflow = naturalH > inner.h + 0.05;
  if (overflow) {
    fitSceneRange(tmp, 0, tmp.length, { x: 0, y: 0, w: contentW, h: naturalH }, { ...cell, fit: 'intrinsic' });
    const k = Math.min(1, inner.h / Math.max(1e-6, naturalH), inner.w / Math.max(1e-6, contentW));
    contentW2 = contentW * k;
    contentH = naturalH * k;
  }
  const x = inner.x + alignOffset(Math.max(0, inner.w - contentW2), cell.alignX);
  const y = inner.y + alignOffset(Math.max(0, inner.h - contentH), cell.alignY);
  if (!overflow) shiftSceneRange(tmp, 0, x, y);
  scene.push(...tmp);
  return { contentX: x, contentY: y, contentW: contentW2, contentH };
}

function buildFlexDetailSheet(part, sides, format, frame, scene, options) {
  const { headerH, bandH, gap, sideGap, layout } = options;
  const inner = { x: frame.x + gap, y: frame.y + gap, w: frame.w - gap * 2, h: frame.h - gap * 2 };
  const opsOn = format.detail.holeTable && (part.panel.holes || []).length > 0 && layout.ops?.visible !== false;
  const groovesOn = format.detail.grooves && (part.panel.cuts || []).length > 0 && layout.grooves?.visible !== false;
  const edgeW = format.detail.edges && layout.edges?.visible !== false ? edgeTableWidth(part, format, tableOpts(format, 'edges')) : 0;
  const opsW = opsOn ? holeTableWidth(part, sides, format, Infinity, tableOpts(format, 'ops')) : 0;
  const grooveW = groovesOn ? grooveTableWidth(part, format, tableOpts(format, 'grooves')) : 0;
  const opsH = opsOn ? drawHoleTable([], part, sides, 0, 0, opsW, format, Infinity, tableOpts(format, 'ops')) : 0;
  const groovesH = groovesOn ? drawGrooveTable([], part, 0, 0, grooveW, format, tableOpts(format, 'grooves')) : 0;
  const edgesH = edgeW ? drawEdgeTable([], part, sides.length === 1 ? sides[0] : 'both', 0, 0, edgeW, format, Infinity, tableOpts(format, 'edges')) : 0;
  const intrinsic = {
    ops: { w: opsW, h: opsH },
    grooves: { w: grooveW, h: groovesH },
    edges: { w: edgeW, h: edgesH },
    view: { w: 1, h: 1 }, scene: { w: 0, h: 0 },
    header: { w: 0, h: headerH }, footer: { w: 0, h: bandH }
  };
  const tree = layoutTreeFor(format, 'detail');
  const visibleTree = pruneLayoutTree(tree, intrinsic) || normalizeLayoutTree(DEFAULT_LAYOUT_TEMPLATES.detail, DEFAULT_LAYOUT_TEMPLATES.detail);
  // Natural width can be clamped by the sheet; table wrapping then changes its
  // intrinsic height. Re-measure at the allocated width until the stack of
  // tables stops changing — иначе соседние таблицы перекрываются.
  const measure = (key, width) => key === 'ops'
    ? drawHoleTable([], part, sides, 0, 0, width, format, Infinity, tableOpts(format, key))
    : key === 'grooves'
      ? drawGrooveTable([], part, 0, 0, width, format, tableOpts(format, key))
      : drawEdgeTable([], part, sides.length === 1 ? sides[0] : 'both', 0, 0, width, format, Infinity, tableOpts(format, key));
  let cells = layoutFlexTree(visibleTree, inner, intrinsic);
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const key of ['ops', 'grooves', 'edges']) {
      const cell = cells[key];
      if (!cell || !intrinsic[key].w) continue;
      const width = key === 'edges' ? cell.w : Math.min(intrinsic[key].w, cell.w);
      const h = measure(key, width);
      if (Math.abs(h - intrinsic[key].h) > 0.01) { intrinsic[key].h = h; changed = true; }
    }
    cells = layoutFlexTree(visibleTree, inner, intrinsic);
    if (!changed) break;
  }
  const boxes = { drawing: inner, header: cells.header || { x: frame.x, y: frame.y, w: frame.w, h: headerH }, footer: cells.footer || { x: frame.x, y: frame.y + frame.h - bandH - gap, w: frame.w, h: bandH } };
  for (const [key, cell] of Object.entries(layoutFlexTree(tree, inner, intrinsic))) if (key.startsWith('cell:')) boxes[key] = cell;
  for (const key of ['ops', 'grooves', 'edges']) {
    const cell = cells[key];
    if (!cell || !intrinsic[key].h) continue;
    const draw = key === 'ops'
      ? (target, width) => drawHoleTable(target, part, sides, 0, 0, width, format, Infinity, tableOpts(format, key))
      : key === 'grooves'
        ? (target, width) => drawGrooveTable(target, part, 0, 0, width, format, tableOpts(format, key))
        : (target, width) => drawEdgeTable(target, part, sides.length === 1 ? sides[0] : 'both', 0, 0, width, format, Infinity, tableOpts(format, key));
    boxes[key] = { ...cell, ...placeTableInCell(scene, cell, { draw, width: intrinsic[key].w, height: intrinsic[key].h }) };
  }
  const viewCell = cells.view;
  if (viewCell) {
    const viewArea = insetLayoutCell(viewCell);
    boxes.view = viewArea;
    // Captions are drawn just above each view area; keep them inside the cell
    // instead of letting them overlap the sheet header/hole table above.
    const capH = Math.min(format.text.table * 1.8, viewArea.h * 0.2);
    const place = (cells) => cells.map(c => ({ ...c, area: { ...c.area, y: c.area.y + capH, h: Math.max(1, c.area.h - capH) } }));
    let viewCells = [{ side: sides[0], area: viewArea }];
    if (sides.length === 2) {
      const halfW = (viewArea.w - sideGap) / 2;
      const halfH = (viewArea.h - sideGap) / 2;
      const sideBySide = place([
        { side: 'top', area: { x: viewArea.x, y: viewArea.y, w: halfW, h: viewArea.h } },
        { side: 'bottom', area: { x: viewArea.x + halfW + sideGap, y: viewArea.y, w: halfW, h: viewArea.h } }
      ]);
      const stacked = place([
        { side: 'top', area: { x: viewArea.x, y: viewArea.y, w: viewArea.w, h: halfH } },
        { side: 'bottom', area: { x: viewArea.x, y: viewArea.y + halfH + sideGap, w: viewArea.w, h: halfH } }
      ]);
      // Pick the arrangement that yields the larger readable scale. Stacking
      // tall views in a short cell can leave less room than dimension margins,
      // forcing an oversized minimum scale and pushing labels into the header.
      const sharedScale = cells => Math.min(...cells.map(c => viewScale(part, c.side, c.area, format)));
      viewCells = sharedScale(stacked) > sharedScale(sideBySide) ? stacked : sideBySide;
    } else {
      viewCells = place(viewCells);
    }
    // Обе стороны должны стоять на одном контуре: общие поля размеров
    // (максимум по сторонам) дают одинаковое начало координат. Поля зависят
    // от плана цепочек, план — от масштаба, поэтому уточняем их пару раз.
    let sharedMargins = null;
    if (sides.length === 2) {
      const area = viewCells[0].area;
      const union = list => ({
        top: Math.max(...list.map(f => f.margins.top)), bottom: Math.max(...list.map(f => f.margins.bottom)),
        left: Math.max(...list.map(f => f.margins.left)), right: Math.max(...list.map(f => f.margins.right))
      });
      sharedMargins = union(sides.map(face => viewFit(part, face, area, format)));
      for (let i = 0; i < 3; i++) {
        const next = union(sides.map(face => viewFit(part, face, area, format, sharedMargins)));
        if (Math.abs(next.top - sharedMargins.top) < 0.01 && Math.abs(next.bottom - sharedMargins.bottom) < 0.01 &&
            Math.abs(next.left - sharedMargins.left) < 0.01 && Math.abs(next.right - sharedMargins.right) < 0.01) break;
        sharedMargins = next;
      }
    }
    const fits = viewCells.map(c => viewFit(part, c.side, c.area, format, sharedMargins));
    const k = Math.min(...fits.map(f => f.k));
    viewCells.forEach((c, i) => detailView(scene, part, c.side, c.area, format, {
      k, fit: fits[i], alignX: viewCell.alignX, alignY: viewCell.alignY, sharedMargins
    }));
  }
  const lskMarks = [];
  const lskCfg = layout.lsk || {};
  const opsCell = boxes.ops;
  const opsBox = opsCell && Number.isFinite(opsCell.contentX)
    ? { x: opsCell.contentX, y: opsCell.contentY, w: opsCell.contentW, h: opsCell.contentH }
    : opsCell;
  if (format.detail.holeTable && opsBox) {
    const offset = lskCfg.offset != null ? lskCfg.offset : 1.1;
    const radius = lskCfg.circle != null ? lskCfg.circle : 0.4;
    const corner = lskCfg.corner || 'bl';
    const left = corner === 'bl' || corner === 'tl';
    const bottom = corner === 'bl' || corner === 'br';
    const ax = left ? opsBox.x - offset : opsBox.x + opsBox.w + offset;
    const ay = bottom ? opsBox.y + opsBox.h + offset : opsBox.y - offset;
    const bx = left ? opsBox.x + opsBox.w + offset : opsBox.x - offset;
    const common = { arm: lskCfg.arm, arrow: lskCfg.arrow, circle: radius, textSize: lskCfg.textSize, labels: lskCfg.labels === true, dirY: bottom ? -1 : 1 };
    if (sides.includes('top')) { drawLsk(scene, 'top', ax, ay, format, { ...common, dirX: left ? 1 : -1 }); lskMarks.push({ x: ax, y: ay, face: 'top' }); }
    if (sides.includes('bottom')) { drawLsk(scene, 'bottom', bx, ay, format, { ...common, dirX: left ? -1 : 1 }); lskMarks.push({ x: bx, y: ay, face: 'bottom' }); }
  }
  const titleBox = cells.footer ? insetLayoutCell({ ...cells.footer, h: bandH || cells.footer.h }) : boxes.footer;
  boxes.footer = titleBox;
  if (bandH > 0) drawTitleBlock(scene, format, {
    pos: part.pos, partNo: part.desig || part.name,
    size: `${fmtNum(part.size.w, format.locale)}×${fmtNum(part.size.h, format.locale)}`,
    thickness: part.thickness, qty: part.qty, material: part.material
  }, 'band', titleBox);
  return { kind: 'detail', name: `Поз ${part.pos}`, title: `Чертёж детали Поз ${part.pos} — ${part.name || part.desig || ''}`.trim(),
    width: sheetSize(format).w, height: sheetSize(format).h, scene, parts: [part], side: sides[0], sides,
    boxes: { ...boxes, title: titleBox, lsk: lskMarks[0] || null, lskAll: lskMarks } };
}

/**
 * Листы деталей: одна деталь — один лист.
 * Деталь с обработкой с двух сторон: ОБА вида (лицевой и обратный) — на одном
 * листе, но таблица операций и таблица кромок — ОДНИ на весь лист.
 * Если обработки только с одной стороны — показывается только она.
 *
 * Компоновка: контейнеры элементов задаются в format.layout (x, y, w, h в мм
 * листа). Что не задано — встаёт по авто-компоновке (вид слева, таблицы в
 * правой колонке, штамп полосой внизу). Фактические контейнеры возвращаются
 * в sheet.boxes — по ним работает визуальный редактор компоновки.
 */
export function buildDetailSheets(doc, format, opts = {}) {
  const sheets = [];
  const parts = opts.parts || doc.parts;
  if (!parts.length) return sheets;
  const f = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const gap = 1.5;
  const sideGap = Math.max(0, Number(format.detail.sideGap ?? 1.5));
  const L = format.layout || {};
  const gutter = format.detail.gutter != null ? format.detail.gutter : 5;
  const titleVisible = format.titleBlock.enabled && (!L.title || L.title.visible !== false);
  const bandH = titleVisible ? format.titleBlock.height : 0;

  // явный контейнер из настроек (null — авто)
  const boxOf = key => {
    const b = L[key];
    if (!b) return null;
    if (b.visible === false) return null;
    if (b.x == null && b.y == null && b.w == null && b.h == null) return null;
    return {
      x: b.x != null ? b.x : null,
      y: b.y != null ? b.y : null,
      w: b.w != null ? b.w : null,
      h: b.h != null ? b.h : null
    };
  };

  for (const part of parts) {
    const sides = (format.detail.twoSided && format.detail.backView)
      ? partSides(part)
      : ['top'];
    const scene = [];
    drawFrame(scene, format);
    const flexSheet = buildFlexDetailSheet(part, sides, format, f, scene, { headerH, bandH, gap, sideGap, layout: L });
    sheets.push(flexSheet);
  }
  return sheets;
}
