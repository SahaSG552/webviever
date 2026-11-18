// spec.js — ЛИСТ СПЕЦИФИКАЦИИ: панели, профили, фурнитура.
// Как в БАЗИС: «Спецификация на панели» / «на профили» / «на фурнитуру».

import { line, rect, text, textWidth } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawHeader, drawTitleBlock, frameRect } from './sheets.js';
import { applyLayoutTemplate } from './layout.js';

/**
 * Ширины колонок — ПО СОДЕРЖИМОМУ (как в таблице сверления): пустые колонки
 * не занимают пол-таблицы, лишнее место отдаётся самой «содержательной».
 * Если содержимое не влезает — сначала ужимается шрифт, затем масштабируются
 * колонки.
 */
function fitColumns(cols, rows, w, format) {
  let size = format.text.table;
  const pad = 1.6;
  const needAt = sz => cols.map((c, i) => {
    let mx = textWidth(c.title, sz, format.text.font);
    for (const r of rows) {
      if (!Array.isArray(r)) continue;
      const v = r[i];
      if (v == null) continue;
      mx = Math.max(mx, textWidth(String(v), sz, format.text.font));
    }
    return mx + pad;
  });
  let need = needAt(size);
  while (size > 1.4 && need.reduce((a, b) => a + b, 0) > w) {
    size -= 0.1;
    need = needAt(size);
  }
  const sum = need.reduce((a, b) => a + b, 0);
  if (sum > w) {
    const k = w / sum;
    return { widths: need.map(v => v * k), size };
  }
  // Не растягиваем таблицу на весь доступный контейнер: ширины остаются
  // компактными и определяются содержимым ячеек, как в чертежах БАЗИС.
  return { widths: need, size };
}

/**
 * Простая таблица: шапка + строки + сетка.
 * @param {Array} cols [{title, w (доля ширины), align}]
 * @param {Array} rows массив массивов строк
 */
/**
 * Фактический габарит таблицы: ширина по колонкам (drawTable не растягивает
 * её на всю запрошенную w), высота — шапка + строки. Нужен для вписывания в
 * flex-ячейку: иначе центрируется пустая рамка, а таблица стоит у её края.
 */
export function tableExtent(cols, rows, w, format) {
  const fit = fitColumns(cols, rows, w, format);
  return {
    w: fit.widths.reduce((a, b) => a + b, 0),
    h: fit.size * 1.6 * (rows.length + 1)
  };
}

export function drawTable(scene, x, y, w, cols, rows, format, opts = {}) {
  const fit = fitColumns(cols, rows, w, format);
  const size = fit.size;
  const rowH = size * 1.6;
  const cw = fit.widths;
  const width = cw.reduce((a, b) => a + b, 0);

  // Компактная сетка: каждая строка имеет нижнее правило; объединённые
  // строки-группы проходят по всей ширине и не пересекаются вертикалями.
  let ry = y;
  scene.push(line(x, ry, x + width, ry, { w: format.line.table, s: '#111' }));
  const bands = [{ y: ry, type: 'head' }];
  ry += rowH;
  for (const row of rows) {
    bands.push({ y: ry, type: row && row.group ? 'group' : 'row', row });
    ry += rowH;
  }
  bands.forEach(b => {
    if (b.type === 'head') {
      let cx = x;
      cols.forEach((c, i) => {
        const al = c.align || 'middle';
        const tx = al === 'start' ? cx + 1.5 : (al === 'end' ? cx + cw[i] - 1.5 : cx + cw[i] / 2);
        scene.push(text(tx, b.y + rowH * 0.72, c.title, { size, anchor: al, bold: true, color: '#111' }));
        cx += cw[i];
      });
    } else if (b.type === 'group') {
      scene.push(text(x + 2, b.y + rowH * 0.72, b.row.group, { size, bold: true, color: '#111' }));
    } else {
      let vx = x;
      b.row.forEach((v, i) => {
        const al = (cols[i] && cols[i].align) || 'middle';
        const tx = al === 'start' ? vx + 1.5 : (al === 'end' ? vx + cw[i] - 1.5 : vx + cw[i] / 2);
        scene.push(text(tx, b.y + rowH * 0.72, v == null ? '' : String(v), { size, anchor: al, color: '#111' }));
        vx += cw[i];
      });
    }
    scene.push(line(x, b.y + rowH, x + width, b.y + rowH, { w: format.line.table, s: '#111' }));
    if (b.type !== 'group') {
      let lx = x;
      for (let i = 0; i < cw.length - 1; i++) {
        lx += cw[i];
        scene.push(line(lx, b.y, lx, b.y + rowH, { w: format.line.table, s: '#111' }));
      }
    }
  });
  scene.push(rect(x, y, width, ry - y, { lw: format.line.table, s: '#111' }));
  return ry - y;
}

/**
 * Лист спецификации (может вернуться несколько листов — по объёму таблиц).
 *
 * opts.block — блок (сборочный узел): тогда в спецификацию попадают только его
 * детали, профили и фурнитура (спецификация блока).
 */
export function buildSpecSheet(doc, format, opts = {}) {
  const sheets = [];
  const s = sheetSize(format);
  const f0 = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const tbH = 0;                 // штампа на листе спецификации нет
  const titleSize = format.text.title;
  const rowH = format.text.table * 1.6;

  // фильтр по блоку
  let parts = doc.parts;
  let profiles = doc.profiles;
  let hardware = doc.hardware;
  const block = opts.block || null;
  if (block) {
    const posSet = new Set(block.positions);
    parts = doc.parts.filter(p => posSet.has(p.pos));
    const pu = block.profUids || new Set();
    profiles = doc.profiles.filter(p => (p.uids || []).some(u => pu.has(u)));
    const fu = block.fastUids || new Set();
    hardware = doc.hardware.filter(h => h.node && fu.has(String(h.node.uid)));
  }

  // Группировка панелей по материалу: строка-заголовок материал�� идёт перед
  // первой панелью этой группы (как группы отверстий в таблице операций).
  const groupBy = format.spec.groupBy || 'none';
  const panelRows = [];
  const panelCells = p => [
    String(p.pos),
    p.desig || p.artPos || '',
    p.name || '',
    String(p.qty),
    fmtNum(p.size.w, format.locale),
    fmtNum(p.size.h, format.locale),
    fmtNum(p.thickness, format.locale),
    p.material || ''
  ];
  if (groupBy === 'material') {
    const byMat = new Map();
    for (const p of parts) {
      const key = p.material || '—';
      if (!byMat.has(key)) byMat.set(key, []);
      byMat.get(key).push(p);
    }
    for (const [mat, list] of byMat) {
      panelRows.push({ group: mat });
      for (const p of list) panelRows.push(panelCells(p));
    }
  } else {
    for (const p of parts) panelRows.push(panelCells(p));
  }
  const profileRows = profiles.map((p, i) => [
    String(i + 1), p.desig || '', p.name || '',
    String(p.qty || 1),
    fmtNum(p.length, format.locale),
    fmtNum(p.width, format.locale),
    fmtNum(p.height, format.locale),
    p.material || ''
  ]);
  const hardwareRows = hardware.map(h => [h.name || '', h.artPos || '', String(h.qty)]);

  // секции спецификации
  const sections = [];
  if (format.spec.panels) {
    sections.push({
      title: 'Спецификация на панели',
      cols: [
        { title: 'Поз', w: 8 },
        { title: 'Обозначение', w: 30, align: 'start' },
        { title: 'Наименование', w: 34, align: 'start' },
        { title: 'Кол-во', w: 10 },
        { title: 'Длина', w: 14 },
        { title: 'Ширина', w: 14 },
        { title: 'Толщина', w: 12 },
        { title: 'Материал', w: 40, align: 'start' }
      ],
      rows: panelRows
    });
  }
  if (format.spec.profiles && profileRows.length) {
    sections.push({
      title: 'Спецификация на профили',
      cols: [
        { title: 'Поз', w: 8 },
        { title: 'Обозначение', w: 26, align: 'start' },
        { title: 'Наименование', w: 30, align: 'start' },
        { title: 'Кол-во', w: 9 },
        { title: 'Длина', w: 13 },
        { title: 'Ширина', w: 13 },
        { title: 'Высота', w: 13 },
        { title: 'Материал', w: 32, align: 'start' }
      ],
      rows: profileRows
    });
  }
  if (format.spec.hardware && hardwareRows.length) {
    sections.push({
      title: 'Спецификация на фурнитуру и покупные изделия',
      cols: [
        { title: 'Наименование', w: 52, align: 'start' },
        { title: 'Артикул', w: 30, align: 'start' },
        { title: 'Кол-во', w: 18 }
      ],
      rows: hardwareRows
    });
  }

  // пагинация: секции (и их продолжения) раскладываются по листам
  const budget = f0.h - headerH - tbH - 6;
  const maxRowsPerBlock = Math.max(3, Math.floor((budget - titleSize * 1.6) / rowH) - 1);
  const pages = [];
  let cur = null, curH = 0;
  const push = (sec, rows, cont) => {
    const h = titleSize * 1.6 + (rows.length + 1) * rowH;
    if (!cur || curH + h > budget) { cur = { parts: [], h: 0 }; pages.push(cur); curH = 0; }
    cur.parts.push({ sec, rows, cont });
    curH += h;
  };
  for (const sec of sections) {
    if (!sec.rows.length) { push(sec, [], false); continue; }
    for (let i = 0; i < sec.rows.length; i += maxRowsPerBlock) {
      push(sec, sec.rows.slice(i, i + maxRowsPerBlock), i > 0);
    }
  }
  if (!pages.length) pages.push({ parts: [], h: 0 });

  pages.forEach((page, pi) => {
    const scene = [];
    const f = drawFrame(scene, format);
    const editableStart = scene.length;
    let y = f.y + headerH + 2;
    const contentStart = scene.length;
    const contentY = y;

    let contentRight = f.x + 2;
    for (const part of page.parts) {
      scene.push(text(f.x + 2, y + titleSize,
        part.cont ? part.sec.title + ' (продолжение)' : part.sec.title, {
          size: titleSize, bold: true, color: '#111'
        }));
      y += titleSize * 1.6;
      const extent = tableExtent(part.sec.cols, part.rows, f.w - 4, format);
      contentRight = Math.max(contentRight, f.x + 2 + extent.w);
      y += drawTable(scene, f.x + 2, y, f.w - 4, part.sec.cols, part.rows, format) + 4;
    }

    // штамп на листе спецификации не нужен
    const boxes = { content: { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) } };
    applyLayoutTemplate(scene, boxes, 'spec', format,
      [{ content: 'spec', start: contentStart, end: scene.length,
        source: { x: f.x + 2, y: contentY, w: Math.max(1, contentRight - (f.x + 2)), h: Math.max(1, y - contentY) } }], boxes.content);
    sheets.push({
      kind: 'spec',
      name: (block ? `Спецификация блока ${block.pos}` : 'Спецификация') + (pages.length > 1 ? ' ' + (pi + 1) : ''),
      title: opts.title || (block
        ? `Спецификация блока «${block.name}»`
        : 'Спецификация изделия'),
      width: s.w,
      height: s.h,
      scene,
      block: block || null,
      layoutKey: 'spec',
      editableStart,
      boxes
    });
  });

  return sheets;
}
