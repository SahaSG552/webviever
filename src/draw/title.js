// title.js — ТИТУЛЬНЫЙ (СБОРОЧНЫЙ) ЛИСТ: перспектива изделия, нумерация заказа,
// позиции деталей. В БАЗИС это «Сборочный чертёж»: 3D-вид с выносками номеров.

import { line, rect, text, circle, image } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawHeader, frameRect } from './sheets.js';
import { drawTable, tableExtent } from './spec.js';
import { applyLayoutTemplate, layoutFlexTree, layoutTreeFor, pruneLayoutTree, normalizeLayoutTree, DEFAULT_LAYOUT_TEMPLATES } from './layout.js';
import { layoutCallouts, layoutCalloutsLocal } from './wire.js';
import { modelViewCells, drawModelView, modelViewNote } from './model-view.js';

/**
 * Титульный лист (может вернуться несколько листов, если позиций много).
 * @param {object} doc данные (collectDrawing)
 * @param {object} format формат листа
 * @param {object} opts {preview: dataURL снимка 3D-сцены}
 */
export function buildTitleSheet(doc, format, opts = {}) {
  const sheets = [];
  const s = sheetSize(format);
  const f0 = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const tbH = 0; // титульный/сборочный лист без штампа
  const titleSize = format.text.title;

  // Контейнер таблицы позиций редактируется независимо от контейнера перспективы.
  const positionsCfg = format.layout?.positions || {};
  const usePositions = !!format.title.positions && positionsCfg.visible !== false && format.layout?.templates?.title?.positionsVisible !== false;
  const positionsEnabled = !!format.title.positions;
  const rowH = format.text.table * 1.6;
  const defaultTableY = f0.y + headerH + 2 + titleSize * 2.8;
  const tableY = defaultTableY;
  const tableH = Math.max(rowH * 2, Number(positionsCfg.h) || (f0.y + f0.h - 4 - tableY));
  const maxRows = Math.max(1, Math.floor((tableH - titleSize * 0.5) / rowH) - 1);

  // без таблицы позиций титульный лист — один (номера ищутся в спецификации)
  const chunks = [];
  if (usePositions) {
    for (let i = 0; i < doc.parts.length; i += maxRows) chunks.push(doc.parts.slice(i, i + maxRows));
  }
  if (!chunks.length) chunks.push([]);

  chunks.forEach((chunk, ci) => {
    const scene = [];
    const f = drawFrame(scene, format);
    const editableStart = scene.length;
    let y = f.y + headerH + 2;
    scene.push(text(f.x + 2, y + titleSize, ci === 0 ? 'Сборочный чертёж' : 'Сборочный чертёж (продолжение)', {
      size: titleSize, bold: true, color: '#111'
    }));
    y += titleSize * 1.5;

    const tableW = usePositions ? Math.max(20, Math.min(Number(positionsCfg.w) || Math.min(f.w * 0.42, 120), f.w - 8)) : 0;
    const tableX = positionsCfg.x != null ? Number(positionsCfg.x) : f.x + f.w - tableW - 2;
    const wTable = positionsCfg.w != null ? Number(positionsCfg.w) : tableW;
    const tableCols = [
      { title: 'Поз', w: 12 },
      { title: 'Обозначение', w: 44, align: 'start' },
      { title: 'Кол-во', w: 16 },
      { title: 'Размер', w: 28 }
    ];
    const tableRows = chunk.map(p => [
      String(p.pos),
      p.desig || p.artPos || p.name || '',
      String(p.qty),
      `${fmtNum(p.size.w, format.locale)}×${fmtNum(p.size.h, format.locale)}`
    ]);
    const tableExtentValue = usePositions ? tableExtent(tableCols, tableRows, wTable, format) : { w: 0, h: 0 };
    const tableSource = usePositions ? {
      x: tableX, y: tableY - titleSize * 0.5,
      w: tableExtentValue.w, h: tableExtentValue.h + titleSize * 0.5
    } : null;
    const contentBox = { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) };

    const intrinsic = {
      header: { w: 0, h: headerH },
      footer: { w: 0, h: tbH }
    };
    if (tableSource) intrinsic.positions = { w: tableSource.w, h: tableSource.h };

    // Каждый вид — отдельная ячейка со своими настройками. Источник — сама
    // ячейка, поэтому фронтальный и объёмный виды не делят общий масштаб.
    const ranges = [];
    if (ci === 0 && format.title.perspective) {
      const views = modelViewCells(format, 'title', intrinsic, contentBox);
      for (const { node, cfg, cell } of views) {
        if (!cell) continue;
        const viewStart = scene.length;
        const { wire } = drawModelView(scene, opts.model, cell, format, node, {
          cfg, brepMeshes: opts.brepMeshes
        });
        if (wire && wire.segments.length) {
          const byUid = new Map(doc.parts.map(p => [String(p.node.uid), p]));
          const items = [];
          for (const l of wire.labels) {
            const p = byUid.get(String(l.node.uid));
            if (p) items.push({ pos: p.pos, center: l.center, box: l.box });
          }
          const local = format.title.callouts !== 'ring';
          const co = local
            ? layoutCalloutsLocal(items, wire.rect, cell, { r: 1.9 })
            : layoutCallouts(items, wire.rect, cell, { pad: 4.2, step: 4.6 });
          for (const c of co) {
            scene.push(line(c.center.x, c.center.y, c.x, c.y, { w: format.line.thin * 0.9, s: '#111' }));
            scene.push(circle(c.x, c.y, c.r, { w: format.line.thin, s: '#111', fill: '#fff' }));
            scene.push(text(c.x, c.y + c.fs * 0.36, String(c.pos), {
              size: c.fs, anchor: 'middle', bold: true, color: '#111'
            }));
          }
          if (views.length === 1) {
            scene.push(text(cell.x, cell.y + cell.h + format.text.size * 1.2,
              `${modelViewNote(cfg, 'изделия')}; номера — по спецификации`, {
                size: format.text.table, color: '#666', italic: true
              }));
          }
        } else if (opts.preview && cfg.view === 'default') {
          const iw = cell.w, ih = Math.min(cell.h, iw * 0.72);
          scene.push(image(cell.x, cell.y, iw, ih, opts.preview));
          scene.push(rect(cell.x, cell.y, iw, ih, { lw: format.line.thin, s: '#bbb' }));
          if (views.length === 1) {
            scene.push(text(cell.x, cell.y + ih + format.text.size * 1.4,
              'Вид модели изделия (нумерация позиций — в таблице)', {
                size: format.text.table, color: '#666', italic: true
              }));
          }
        } else {
          scene.push(rect(cell.x, cell.y, cell.w, cell.h, { lw: format.line.thin, s: '#ddd', dash: '4 3' }));
          scene.push(text(cell.x + cell.w / 2, cell.y + cell.h / 2,
            'Каркасный вид (нужен 3D-снимок)', { size: format.text.size, anchor: 'middle', color: '#999' }));
        }
        ranges.push({ content: node.content, start: viewStart, end: scene.length, source: cell });
      }
    }

    let positionsRange = null;
    if (usePositions) {
      const tableStart = scene.length;
      scene.push(text(tableX, tableY - titleSize * 0.5, 'Позиции деталей', {
        size: titleSize * 0.8, bold: true, color: '#111'
      }));
      const naturalH = drawTable(scene, tableX, tableY, wTable, tableCols, tableRows, format);
      positionsRange = { content: 'positions', start: tableStart, end: scene.length,
        source: { x: tableX, y: tableY - titleSize * 0.5, w: tableExtentValue.w, h: naturalH + titleSize * 0.5 } };
    }

    const boxes = { content: contentBox };
    if (positionsRange) ranges.push(positionsRange);
    applyLayoutTemplate(scene, boxes, 'title', format, ranges, boxes.content);
    if (!positionsRange) {
      const tree = layoutTreeFor(format, 'title');
      const clearContent = node => {
        if (!Array.isArray(node.children)) return node.content === 'positions' ? { ...node, content: null } : node;
        return { ...node, children: node.children.map(clearContent) };
      };
      const layoutIntrinsic = { header: intrinsic.header, footer: intrinsic.footer };
      for (const range of ranges) layoutIntrinsic[range.content] = range.source;
      const visible = pruneLayoutTree(normalizeLayoutTree(clearContent(tree), DEFAULT_LAYOUT_TEMPLATES.title), layoutIntrinsic);
      const cells = visible ? layoutFlexTree(visible, boxes.content, layoutIntrinsic) : {};
      for (const [key, cell] of Object.entries(cells)) if (key.startsWith('cell:')) boxes[key] = cell;
    }

    sheets.push({
      kind: 'title',
      name: 'Сборочный чертёж',
      width: s.w,
      height: s.h,
      scene,
      layoutKey: 'title',
      editableStart,
      boxes
    });
  });

  return sheets;
}

