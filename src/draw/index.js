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

export { DEFAULT_FORMAT, mergeFormat, sheetSize, PAPER, SCALES } from './format.js';
export { collectDrawing, collectBlocks } from './collect.js';
export { renderSvg, itemToSvg } from './svg.js';
export { buildDetailSheets, tableOpts } from './sheets.js';
export { OPS_COLS, EDGE_COLS, GROOVE_COLS } from './detail.js';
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
  const format = mergeFormat(DEFAULT_FORMAT, patch);
  const doc = collectDrawing(model);
  const sheets = [];

  // блоки (сборочные узлы) + их габариты в мировых координатах
  doc.blocks = collectBlocks(model, doc, { depth: format.title.blockDepth });
  for (const b of doc.blocks) b.box = subtreeBox(model, b.node);

  const blocksMode = format.title.mode !== 'single';

  if (format.title.enabled) {
    if (blocksMode) {
      for (const sh of buildOverviewSheet(doc, format, { ...opts, model })) sheets.push(sh);
    } else {
      for (const sh of buildTitleSheet(doc, format, { ...opts, model })) sheets.push(sh);
    }
  }

  // ОБЩАЯ спецификация — сразу после общей схемы сборки
  if (format.spec.enabled) {
    for (const sh of buildSpecSheet(doc, format, opts)) sheets.push(sh);
  }

  if (blocksMode && format.title.blocks) {
    // по блокам: схема сборки → спецификация блока → чертежи деталей этого блока
    const drawn = new Set();
    for (const b of doc.blocks) {
      for (const sh of buildBlockSheet(doc, format, { ...opts, model, block: b })) sheets.push(sh);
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
    date: opts.date || ''
  };
  sheets.forEach((sh, i) => {
    const head = [];
    drawHeader(head, format, info, i + 1, sheets.length, sh.title || sh.name);
    sh.scene = head.concat(sh.scene);
    sh.index = i + 1;
    sh.total = sheets.length;
  });

  return { doc, format, sheets, info };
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
