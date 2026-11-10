// title.js — ТИТУЛЬНЫЙ (СБОРОЧНЫЙ) ЛИСТ: перспектива изделия, нумерация заказа,
// позиции деталей. В БАЗИС это «Сборочный чертёж»: 3D-вид с выносками номеров.

import { line, rect, text, circle, image } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawHeader, drawTitleBlock, frameRect } from './sheets.js';
import { drawTable } from './spec.js';
import { wireView, layoutCallouts, layoutCalloutsLocal, drawWireSegments } from './wire.js';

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
  const tbH = format.titleBlock.enabled ? format.titleBlock.height : 0;
  const titleSize = format.text.title;

  // сколько строк позиций влезает (заголовок листа + заголовок таблицы + штамп снизу)
  const usePositions = !!format.title.positions;
  const rowH = format.text.table * 1.6;
  const yTable = f0.y + headerH + 2 + titleSize * 1.5;   // где начинается блок позиций
  const availH = (f0.y + f0.h - tbH - 4) - yTable - titleSize * 1.3 - rowH;
  const maxRows = Math.max(5, Math.floor(availH / rowH));

  // без таблицы позиций титульный лист — один (номера ищутся в спецификации)
  const chunks = [];
  if (usePositions) {
    for (let i = 0; i < doc.parts.length; i += maxRows) chunks.push(doc.parts.slice(i, i + maxRows));
  }
  if (!chunks.length) chunks.push([]);

  chunks.forEach((chunk, ci) => {
    const scene = [];
    const f = drawFrame(scene, format);
    let y = f.y + headerH + 2;
    scene.push(text(f.x + 2, y + titleSize, ci === 0 ? 'Сборочный чертёж' : 'Сборочный чертёж (продолжение)', {
      size: titleSize, bold: true, color: '#111'
    }));
    y += titleSize * 1.5;

    const tableW = usePositions ? Math.min(f.w * 0.42, 120) : 0;
    const viewArea = { x: f.x + 2, y, w: f.w - 4 - tableW - 4, h: f.h - headerH - (y - f.y) - tbH - 4 };
    if (ci === 0 && format.title.perspective) {
      const wire = opts.model ? wireView(opts.model, viewArea, {
        azimuth: opts.azimuth, elevation: opts.elevation, margin: 7
      }) : null;
      if (wire && wire.segments.length) {
        // каркас: видимые рёбра — чёрные, скрытые — светло-серые тонким пунктиром
        drawWireSegments(scene, wire.segments, format);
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
        scene.push(text(viewArea.x, viewArea.y + viewArea.h + format.text.size * 1.2,
          'Каркасный вид изделия; невидимые рёбра — светло-серым пунктиром; номера — по спецификации', {
            size: format.text.table, color: '#666', italic: true
          }));
      } else if (opts.preview) {
        const iw = viewArea.w, ih = Math.min(viewArea.h, iw * 0.72);
        scene.push(image(viewArea.x, viewArea.y, iw, ih, opts.preview));
        scene.push(rect(viewArea.x, viewArea.y, iw, ih, { lw: format.line.thin, s: '#bbb' }));
        scene.push(text(viewArea.x, viewArea.y + ih + format.text.size * 1.4,
          'Перспективный вид изделия (нумерация позиций — в таблице)', {
            size: format.text.table, color: '#666', italic: true
          }));
      } else {
        scene.push(rect(viewArea.x, viewArea.y, viewArea.w, viewArea.h, { lw: format.line.thin, s: '#ddd', dash: '4 3' }));
        scene.push(text(viewArea.x + viewArea.w / 2, viewArea.y + viewArea.h / 2,
          'Каркасный вид (нужен 3D-снимок)', { size: format.text.size, anchor: 'middle', color: '#999' }));
      }
    }

    let ty = y;
    if (format.title.positions) {
      scene.push(text(f.x + f.w - tableW - 2, ty + titleSize * 0.8, 'Позиции деталей', {
        size: titleSize * 0.8, bold: true, color: '#111'
      }));
      ty += titleSize * 1.3;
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
      drawTable(scene, f.x + f.w - tableW - 2, ty, tableW, cols, rows, format);
    }

    drawTitleBlock(scene, format, {
      partNo: doc.article.order || doc.article.name,
      name: doc.article.name,
      size: `${doc.parts.length} поз.`,
      qty: doc.parts.reduce((a, p) => a + p.qty, 0),
      material: (doc.parts[0] && doc.parts[0].material) || ''
    }, 'corner');

    sheets.push({
      kind: 'title',
      name: 'Сборочный чертёж',
      width: s.w,
      height: s.h,
      scene
    });
  });

  return sheets;
}

