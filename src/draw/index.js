// index.js — публичный API выгрузки чертежей.
//
//   const doc = buildDrawing(model, { paper: 'A3', detail: { columns: 3 } });
//   doc.sheets — листы (общий вид, сборки блоков, детали, спецификация)
//   renderSvg(sheet) — лист в SVG
//   renderPdf(doc.sheets, { font }) — комплект в PDF

import { mergeFormat, DEFAULT_FORMAT, sheetSize } from './format.js';
import { collectDrawing, collectBlocks } from './collect.js';
import { buildOverviewSheet, buildBlockSheet } from './blocks.js';
import { buildTitleSheet } from './title.js';
import { buildSpecSheet } from './spec.js';
import { buildProfileSheets } from './profile.js';
import { buildDetailSheets } from './sheets.js';
import { drawHeader } from './sheets.js';
import { subtreeBox } from './wire.js';
import { renderSvg } from './svg.js';
import { textWidth } from './scene.js';
import { layoutTreeFor, layoutFlexTree } from './layout.js';

export { DEFAULT_FORMAT, mergeFormat, sheetSize, PAPER, SCALES } from './format.js';
export { collectDrawing, collectBlocks } from './collect.js';
export { renderSvg, itemToSvg } from './svg.js';
export { buildDetailSheets, tableOpts } from './sheets.js';
export { OPS_COLS, EDGE_COLS, GROOVE_COLS } from './detail.js';
export { BLOCKS_COLS } from './blocks.js';
export { SPEC_PANEL_COLS, SPEC_PROFILE_COLS, SPEC_HARDWARE_COLS } from './spec.js';
export { buildEstimate, fmtMoney } from './estimate.js';
// renderPdf НЕ реэкспортируется: pdf.js (pdf-lib + fontkit) грузится лениво,
// чтобы не тащить ~600 КБ в основной бандл — import('./pdf.js') по месту.

/**
 * Собрать комплект чертежей по модели.
 *
 * Порядок листов (по умолчанию, режим 'blocks') — «от большего к меньшему»:
 *   общий вид изделия (выноски блоков, таблица блоков)
 *   → схема сборки блока 1 (выноски позиций, таблица деталей блока)
 *   → чертежи деталей блока 1
 *   → схема сборки блока 2 → чертежи деталей блока 2 → …
 *   → сводная спецификация
 *
 * @param {object} model модель вьювера ({article, root})
 * @param {object} [patch] настройки формата (см. DEFAULT_FORMAT)
 * @param {object} [opts] {preview: dataURL снимка 3D, parts: [...]}
 */
export function buildDrawing(model, patch, opts = {}) {
  // Миграция и нормализация старого шаблона спецификации должны попасть в
  // ИСХОДНЫЙ формат: редактор потом ищет ячейки по state.fmt, а не по копии.
  if (patch?.layout?.templates?.spec) {
    const specTree = layoutTreeFor(patch, 'spec');
    if (specTree) patch.layout.templates.spec = specTree;
  }
  const format = mergeFormat(DEFAULT_FORMAT, patch);
  const doc = collectDrawing(model);
  const sheets = [];

  // блоки (сборочные узлы) + их габариты в мировых координатах
  doc.blocks = collectBlocks(model, doc, { depth: format.title.blockDepth });
  for (const b of doc.blocks) b.box = subtreeBox(model, b.node);

  const blocksMode = format.title.mode !== 'single';

  const perspectiveOpts = {
    ...opts,
    autoView: format.title.autoView,
    fov: format.title.fov,
    fitMode: format.title.fitMode,
    stretch: format.title.stretch
  };

  if (format.title.enabled) {
    if (blocksMode) {
      // Общий вид и сборочные перспективы — только для НАСТОЯЩИХ блоков
      // (узлов с несколькими деталями). Если блоков нет (плоская модель:
      // все детали лежат прямо в корне), перспективных листов не делаем —
      // детали идут только листами чертежа.
      if (doc.blocks.length) {
        for (const sh of buildOverviewSheet(doc, format, { ...perspectiveOpts, model })) sheets.push(sh);
      } else {
        // Даже плоская модель (без сборочных блоков) получает общий вид сцены.
        // Это титульный обзор всего изделия, не отдельный лист «сборки детали».
        for (const sh of buildTitleSheet(doc, format, { ...perspectiveOpts, model })) sheets.push(sh);
      }
    } else {
      for (const sh of buildTitleSheet(doc, format, { ...perspectiveOpts, model })) sheets.push(sh);
    }
  }

  // ОБЩАЯ спецификация — сразу после общей схемы сборки
  if (format.spec.enabled) {
    for (const sh of buildSpecSheet(doc, format, opts)) sheets.push(sh);
  }

  if (blocksMode && format.title.blocks && doc.blocks.length) {
    // по блокам: схема сборки → спецификация блока → чертежи деталей этого блока
    const drawn = new Set();
    for (const b of doc.blocks) {
      for (const sh of buildBlockSheet(doc, format, { ...perspectiveOpts, model, block: b })) sheets.push(sh);
      if (format.spec.enabled && format.spec.blocks !== false) {
        for (const sh of buildSpecSheet(doc, format, { ...opts, block: b })) sheets.push(sh);
      }
      if (!format.detail.enabled) continue;
      const parts = doc.parts.filter(p => b.positions.includes(p.pos) && !drawn.has(p.pos));
      for (const p of parts) drawn.add(p.pos);
      for (const sh of buildDetailSheets(doc, format, { ...opts, parts })) sheets.push(sh);
    }
    // детали, не попавшие ни в один блок
    if (format.detail.enabled) {
      const rest = doc.parts.filter(p => !drawn.has(p.pos));
      for (const sh of buildDetailSheets(doc, format, { ...opts, parts: rest })) sheets.push(sh);
    }
  } else if (format.detail.enabled) {
    for (const sh of buildDetailSheets(doc, format, opts)) sheets.push(sh);
  }

  // чертежи профилей — в конце комплекта
  if (format.profiles && format.profiles.enabled && doc.profiles.length) {
    for (const sh of buildProfileSheets(doc, format, opts)) sheets.push(sh);
  }

  // шапка (заказ + описание чертежа + лист N из M) — после того, как известно число листов
  const info = {
    order: doc.article.order,
    product: doc.article.name,
    article: doc.article.code || doc.article.name,
    material: (doc.parts[0] && doc.parts[0].material) || '',
    date: format.header.dateOverride || opts.date || new Date().toLocaleDateString('ru-RU'),
    sheet: '', total: ''
  };
  sheets.forEach((sh, i) => {
    const head = [];
    const flex = !!sh.boxes && Object.keys(sh.boxes).some(key => key.startsWith('cell:'));
    let headerBox = null;
    if (flex) {
      const tree = layoutTreeFor(format, sh.kind);
      if (tree && (sh.boxes?.content || sh.boxes?.drawing)) {
        const normalized = tree;
        const intrinsic = {
          header: { w: 0, h: format.header?.enabled ? Math.max(0, Number(format.header.height) || 0) : 0 },
          footer: { w: 0, h: format.titleBlock?.enabled ? Math.max(0, Number(format.titleBlock.height) || 0) : 0 }
        };
        const cells = layoutFlexTree(normalized, sh.boxes.content || sh.boxes.drawing, intrinsic);
        const findHeader = node => {
          if (!node || typeof node !== 'object') return null;
          if (!Array.isArray(node.children) && node.content === 'header') return cells[`cell:${node.id}`] || null;
          for (const child of node.children || []) { const found = findHeader(child); if (found) return found; }
          return null;
        };
        headerBox = findHeader(normalized);
        if (headerBox) {
          sh.boxes.header = headerBox;
          sh.boxes[`cell:${headerBox.cellId}`] = headerBox;
        }
      }
    }
    drawHeader(head, format, info, i + 1, sheets.length, sh.title || sh.name, headerBox);
    sh.scene = head.concat(sh.scene);
    if (Number.isFinite(sh.editableStart)) sh.editableStart += head.length;
    sh.index = i + 1;
    sh.total = sheets.length;
  });

  return { doc, format, sheets, info };
}

function sceneBounds(scene, font) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  };
  for (const item of scene) {
    if (item.t === 'text') {
      const width = textWidth(item.s, item.size, font);
      const left = item.anchor === 'middle' ? item.x - width / 2 : item.anchor === 'end' ? item.x - width : item.x;
      add(left, item.y - item.size * 0.25); add(left + width, item.y + item.size * 0.25);
    } else if (item.t === 'rect' || item.t === 'img') {
      add(item.x, item.y); add(item.x + item.w, item.y + item.h);
    } else if (item.t === 'line') {
      add(item.x1, item.y1); add(item.x2, item.y2);
    } else if (item.t === 'circle') {
      add(item.cx - item.r, item.cy - item.r); add(item.cx + item.r, item.cy + item.r);
    } else if (item.pts) {
      for (const p of item.pts) add(p.x, p.y);
    } else if (item.p0 && item.c1 && item.c2 && item.p) {
      for (const p of [item.p0, item.c1, item.c2, item.p]) add(p.x, p.y);
    } else if (item.cx != null && item.cy != null && item.r != null) {
      add(item.cx - item.r, item.cy - item.r); add(item.cx + item.r, item.cy + item.r);
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export function resizeAnchoredBox(orig, nextSize, growX = 'center', growY = 'center') {
  const dimension = (start, size, next, mode) => ({
    start: mode === 'start' ? start : mode === 'end' ? start + size - next : start + (size - next) / 2,
    size: next
  });
  const x = dimension(orig.x, orig.w, Math.max(4, nextSize.w), growX);
  const y = dimension(orig.y, orig.h, Math.max(4, nextSize.h), growY);
  return { x: x.start, y: y.start, w: x.size, h: y.size };
}

/** Имя файла комплекта: «MEBCOM1221_чертежи». */
export function drawingFileName(doc, suffix = 'чертежи') {
  const base = (doc.article.order || doc.article.name || 'model').replace(/[^\wа-яА-ЯЁё\-]/g, '_');
  return `${base}_${suffix}`;
}

/** Комплект листов → один SVG (листы друг под другом) — для предпросмотра. */
export function renderSheetsSvg(sheets, opts = {}) {
  if (sheets.length === 1) return renderSvg(sheets[0], opts);
  const gap = opts.gap != null ? opts.gap : 10;
  let y = 0;
  const parts = [];
  for (const sh of sheets) {
    parts.push(`<g transform="translate(0 ${y})">`);
    parts.push(renderSvg(sh, { background: false }).replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''));
    parts.push('</g>');
    y += sh.height + gap;
  }
  const w = Math.max(...sheets.map(s => s.width));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${y - gap}mm" viewBox="0 0 ${w} ${y - gap}">
<rect width="${w}" height="${y - gap}" fill="#fff"/>
${parts.join('\n')}
</svg>`;
}
