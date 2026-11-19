// title.js — ТИТУЛЬНЫЙ (СБОРОЧНЫЙ) ЛИСТ: перспектива изделия, нумерация заказа,
// позиции деталей. В БАЗИС это «Сборочный чертёж»: 3D-вид с выносками номеров.

import { line, rect, text, circle, image } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawHeader, frameRect } from './sheets.js';
import { drawTable, tableExtent } from './spec.js';
import { applyLayoutTemplate, layoutFlexTree, layoutTreeFor, pruneLayoutTree, normalizeLayoutTree, DEFAULT_LAYOUT_TEMPLATES } from './layout.js';
import { wireView, layoutCallouts, layoutCalloutsLocal, drawWireSegments, drawWireOps, drawWireDims } from './wire.js';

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
    const viewArea = { x: f.x + 2, y, w: f.w - 4 - tableW - 4, h: f.h - headerH - (y - f.y) - tbH - 4 };
    const viewStart = scene.length;
    if (ci === 0 && format.title.perspective) {
      const wire = opts.model ? wireView(opts.model, viewArea, {
        azimuth: opts.azimuth ?? format.title.azimuth, elevation: opts.elevation ?? format.title.elevation,
        orientation: format.title.view, projection: format.title.projection, fov: format.title.fov,
        autoView: format.title.autoView, fitMode: format.title.fitMode, stretch: format.title.stretch,
        margin: 7, brepMeshes: opts.brepMeshes
      }) : null;
      if (wire && wire.segments.length) {
        // каркас: видимые рёбра — чёрные, скрытые — светло-серые сплошные
        drawWireSegments(scene, wire.segments, format, { hidden: format.title.hiddenLines !== false });
        drawWireOps(scene, wire.opPolys, format);
        drawWireDims(scene, wire.dimPolys, format);
        // выноски с номерами позиций: номер — у силуэта детали, короткая
        // выноска; раскладка проверяет, что выноски не пересекаются
        const byUid = new Map(doc.parts.map(p => [String(p.node.uid), p]));
        const items = [];
        for (const l of wire.labels) {
          const p = byUid.get(String(l.node.uid));
          if (p) items.push({ pos: p.pos, center: l.center, box: l.box });
        }
        const local = format.title.callouts !== 'ring';
        const co = local
          ? layoutCalloutsLocal(items, wire.rect, viewArea, { r: 1.9 })
          : layoutCallouts(items, wire.rect, viewArea, { pad: 4.2, step: 4.6 });
        for (const c of co) {
          scene.push(line(c.center.x, c.center.y, c.x, c.y, { w: format.line.thin * 0.9, s: '#111' }));
          scene.push(circle(c.x, c.y, c.r, { w: format.line.thin, s: '#111', fill: '#fff' }));
          scene.push(text(c.x, c.y + c.fs * 0.36, String(c.pos), {
            size: c.fs, anchor: 'middle', bold: true, color: '#111'
          }));
        }
        const hiddenNote = format.title.hiddenLines === false
          ? 'без невидимых рёбер'
          : 'невидимые рёбра — светло-серым';
        scene.push(text(viewArea.x, viewArea.y + viewArea.h + format.text.size * 1.2,
          `Каркасный вид изделия; ${hiddenNote}; номера — по спецификации`, {
            size: format.text.table, color: '#666', italic: true
          }));
      } else if (opts.preview && (!format.title.view || format.title.view === 'default')) {
        const iw = viewArea.w, ih = Math.min(viewArea.h, iw * 0.72);
        scene.push(image(viewArea.x, viewArea.y, iw, ih, opts.preview));
        scene.push(rect(viewArea.x, viewArea.y, iw, ih, { lw: format.line.thin, s: '#bbb' }));
        scene.push(text(viewArea.x, viewArea.y + ih + format.text.size * 1.4,
          'Вид модели изделия (нумерация позиций — в таблице)', {
            size: format.text.table, color: '#666', italic: true
          }));
      } else {
        scene.push(rect(viewArea.x, viewArea.y, viewArea.w, viewArea.h, { lw: format.line.thin, s: '#ddd', dash: '4 3' }));
        scene.push(text(viewArea.x + viewArea.w / 2, viewArea.y + viewArea.h / 2,
          'Каркасный вид (нужен 3D-снимок)', { size: format.text.size, anchor: 'middle', color: '#999' }));
      }
    }

    const viewEnd = scene.length;
    let positionsBox = null;
    let positionsRange = null;
    if (usePositions) {
      const xTable = tableX;
      const yTableTop = tableY;
      const wTable = positionsCfg.w != null ? Number(positionsCfg.w) : tableW;
      const tableStart = scene.length;
      scene.push(text(xTable, yTableTop - titleSize * 0.5, 'Позиции деталей', {
        size: titleSize * 0.8, bold: true, color: '#111'
      }));
      const cols = [
        { title: 'Поз', w: 12 },
        { title: 'Обозначение', w: 44, align: 'start' },
        { title: 'Кол-во', w: 16 },
        { title: 'Размер', w: 28 }
      ];
      const rows = chunk.map(p => [
        String(p.pos),
        p.desig || p.artPos || p.name || '',
        String(p.qty),
        `${fmtNum(p.size.w, format.locale)}×${fmtNum(p.size.h, format.locale)}`
      ]);
      const extent = tableExtent(cols, rows, wTable, format);
      const naturalH = drawTable(scene, xTable, yTableTop, wTable, cols, rows, format);
      positionsBox = positionsCfg.visible === false ? null : { x: xTable, y: yTableTop - titleSize * 0.5, w: wTable, h: positionsCfg.h != null ? Number(positionsCfg.h) : naturalH + titleSize * 0.5 };
      positionsRange = { content: 'positions', start: tableStart, end: scene.length,
        source: { x: xTable, y: yTableTop - titleSize * 0.5, w: extent.w, h: naturalH + titleSize * 0.5 } };
    }

    const boxes = { content: { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) } };
    const ranges = [{ content: 'view', start: viewStart, end: viewEnd, source: viewArea }];
    if (positionsRange) ranges.push(positionsRange);
    applyLayoutTemplate(scene, boxes, 'title', format, ranges, boxes.content);
    if (!positionsRange) {
      const tree = layoutTreeFor(format, 'title');
      const clearContent = node => {
        if (!Array.isArray(node.children)) return node.content === 'positions' ? { ...node, content: null } : node;
        return { ...node, children: node.children.map(clearContent) };
      };
      const visible = pruneLayoutTree(normalizeLayoutTree(clearContent(tree), DEFAULT_LAYOUT_TEMPLATES.title), { view: { w: 1, h: 1 } });
      const cells = visible ? layoutFlexTree(visible, boxes.content, { view: { w: 1, h: 1 } }) : {};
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

