// sheets.js — ЛИСТЫ: рамка, шапка, штамп, компоновка деталей.
//
// Лист деталей построен как в БАЗИС: в ячейке — «заготовка» (лицевая в модели),
// вид с размерами по БАЗИС, таблица сверления; внизу — штамп позиции.

import { line, rect, text, textWidth, circle } from './scene.js';
import { fmtNum, sheetSize, scaleLabel } from './format.js';
import { drawView, drawHoleTable, drawGrooveTable, drawEdgeTable, drawLsk, holeTableWidth, edgeTableWidth, viewScale } from './detail.js';
import { holeFaceSide } from '../sketch/holetable.js';
import { cutSide } from '../sketch/ops.js';
import { contourBBox } from '../panelops.js';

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
 * Шапка листа: «Заказ: <заказ>» + описание изображаемого на чертеже + «Лист N из M».
 *
 * В шапке НЕТ артикула/изделия/материала: материал печатается в штампе,
 * а что изображено — в названии чертежа (title листа).
 *
 * @param {string} title описание чертежа («Общая схема сборки», «Схема сборки
 *        блока „…“», «Чертёж детали Поз 3 — Перегородка»)
 */
export function drawHeader(scene, format, info, sheetNo, sheetCount, title) {
  if (!format.header.enabled) return 0;
  const f = frameRect(format);
  const h = format.header.height;
  const y = f.y + 1.5;
  const labels = { order: 'Заказ' };
  const size = format.text.size;
  let x = f.x + 3;
  for (const key of format.header.fields) {
    if (key === 'title') {
      if (!title) continue;
      const s = String(title);
      // длинное название подгоняем по ширине (шапка не должна наезжать на «Лист N из M»)
      let fs = size;
      const maxW = f.w * 0.62;
      while (fs > 1.6 && textWidth(s, fs) > maxW) fs -= 0.1;
      scene.push(text(x, y + size, s, { size: fs, color: '#111' }));
      x += textWidth(s, fs) + size * 1.6;
      continue;
    }
    const val = info[key];
    if (!val) continue;
    const s = `${labels[key] || key}: ${val}`;
    scene.push(text(x, y + size, s, { size, color: '#111' }));
    x += textWidth(s, size) + size * 2;
  }
  const sh = `Лист ${sheetNo} из ${sheetCount}`;
  scene.push(text(f.x + f.w - 3, y + size, sh, { size, anchor: 'end', color: '#111' }));
  scene.push(line(f.x + 1.5, y + size * 1.6, f.x + f.w - 1.5, y + size * 1.6, { w: format.line.thin, s: '#111' }));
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
    qty: 'Кол-во', material: 'Материал', name: 'Наименование', scale: 'Масштаб'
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
    // ячейки: ширина — по содержимому, материал — на остаток
    const matIdx = fields.indexOf('material');
    const others = fields.filter(k => k !== 'material');
    const avail = w;
    const matW = matIdx >= 0 ? Math.min(avail * 0.42, 96) : 0;
    const rest = avail - matW;
    const widths = others.map(k => Math.max(textWidth(labels[k] || k, small), textWidth(values[k] || '', small * 1.15)) + 2.2);
    const sumW = widths.reduce((a, b) => a + b, 0);
    const kk = sumW > rest ? rest / sumW : 1;
    let cx = x;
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
  const view = drawView(scene, part, side, area, format, opts.k ? { k: opts.k } : {});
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
export function detailTables(scene, part, sides, area, format, targets = {}) {
  const list = Array.isArray(sides) ? sides : [sides];
  const L = format.layout || {};
  const out = {};
  // знак ЛСК: центр кружка отстоит от выбранного угла НАРУЖУ равномерно по
  // обеим осям на layout.lsk.offset; снаружи угла остаётся кружок (радиус) —
  // это и есть резерв места под знак
  const lsk = L.lsk || {};
  const lskOff = lsk.offset != null ? lsk.offset : 13.3;
  const lskR = lsk.circle != null ? lsk.circle : 1.2;
  const LSK_SPACE = lskOff + lskR + 1.5;

  let ty = area ? area.y : 0;
  let remaining = area ? area.h : 0;
  const colW = area ? area.w : 0;

  // 1. таблица операций (ОДНА на весь лист — даже для двух сторон)
  const tOps = targets.ops || null;
  if (format.detail.holeTable && (area || tOps)) {
    // резервируем место под знаки ЛСК и под таблицу кромок
    const reserve = LSK_SPACE + (format.detail.edges ? 34 : 0) + (format.detail.grooves ? 20 : 0);
    const maxH = tOps ? tOps.h : Math.max(24, remaining - reserve);
    const ox = tOps ? tOps.x : area.x;
    const oy = tOps ? tOps.y : ty;
    const ow = tOps ? tOps.w : colW;
    const h = drawHoleTable(scene, part, list, ox, oy, ow, format, maxH, tableOpts(format, 'ops', !!tOps));
    out.ops = { x: ox, y: oy, w: holeTableWidth(part, list, format, ow, tableOpts(format, 'ops', !!tOps)), h };
    if (!tOps) { ty = oy + h; remaining -= h; }
  }

  // 2. знаки ЛСК — СНАРУЖИ выбранного угла таблицы операций (или вида, если
  //    layout.lsk.anchor = 'view'). Точка привязка = ЦЕНТР кружка знака; он
  //    отстоит от угла наружу одинаково по X и Y (layout.lsk.offset).
  //    Лучи осей смотрят на контейнер — знак показывает его базовый угол.
  if (format.detail.holeTable && out.ops) {
    const anchorBox = lsk.anchor === 'view' && targets.view ? targets.view : out.ops;
    const corner = lsk.corner || 'bl';
    const left = corner === 'bl' || corner === 'tl';
    const bottom = corner === 'bl' || corner === 'br';
    const ax = left ? anchorBox.x - lskOff : anchorBox.x + anchorBox.w + lskOff;
    const ay = bottom ? anchorBox.y + anchorBox.h + lskOff : anchorBox.y - lskOff;
    const o = { arm: lsk.arm, circle: lskR, labels: lsk.labels === true };
    // лицевая сторона — база слева, обратная — справа (деталь отражена по Y)
    const dirXTop = left ? 1 : -1;
    const dirY = bottom ? -1 : 1;
    // зеркальный угол — чтобы знаки не налезали друг на друга
    const bx = left ? anchorBox.x + anchorBox.w + lskOff : anchorBox.x - lskOff;
    const marks = [];
    if (list.includes('top')) {
      drawLsk(scene, 'top', ax, ay, format, { ...o, dirX: dirXTop, dirY });
      marks.push({ x: ax, y: ay, face: 'top' });
    }
    if (list.includes('bottom')) {
      drawLsk(scene, 'bottom', bx, ay, format, { ...o, dirX: -dirXTop, dirY });
      marks.push({ x: bx, y: ay, face: 'bottom' });
    }
    // бокс — фактически НАРИСОВАННЫЙ знак (первый по стороне): у листа только
    // с изнанкой он стоит в зеркальном углу, и сообщать незазеркаленный
    // угол значило бы «бокс есть, знака там нет»
    out.lsk = marks.length ? { x: marks[0].x, y: marks[0].y, face: marks[0].face } : null;
    out.lskAll = marks;
    if (!tOps) {
      ty = Math.max(ty, anchorBox.y + anchorBox.h + (bottom ? LSK_SPACE : 0));
      remaining = area.y + area.h - ty;
    }
  }

  // 3. пазы
  const tGro = targets.grooves || null;
  if (format.detail.grooves && (tGro || area)) {
    const gx = tGro ? tGro.x : area.x;
    const gy = tGro ? tGro.y : ty;
    const gw = tGro ? tGro.w : colW;
    const h = drawGrooveTable(scene, part, gx, gy, gw, format, tableOpts(format, 'grooves', !!tGro));
    out.grooves = { x: gx, y: gy, w: gw, h };
    if (!tGro) { ty = gy + h + 2; remaining -= h + 2; }
  }

  // 4. кромки
  const tEd = targets.edges || null;
  if (format.detail.edges && (tEd || area)) {
    const ex = tEd ? tEd.x : area.x;
    const ey = tEd ? tEd.y : ty;
    const ew = tEd ? tEd.w : colW;
    // сторона для таблицы кромок: одна сторона — её имя, обе — 'both'
    const edgeFace = list.length === 1 ? list[0] : 'both';
    const h = drawEdgeTable(scene, part, edgeFace, ex, ey, ew, format, tEd ? tEd.h : remaining, tableOpts(format, 'edges', !!tEd));
    out.edges = { x: ex, y: ey, w: ew, h };
    if (!tEd) { ty = ey + h + 2; remaining -= 8; }
  }
  return out;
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
    const contentTop = f.y + headerH;
    const contentBottom = f.y + f.h - gap - bandH;
    const content = { x: f.x + gap, y: contentTop, w: f.w - gap * 2, h: contentBottom - contentTop };

    // ОДНА колонка таблиц на весь лист (для двух сторон — общая)
    const maxTableW = Math.min(content.w * 0.42, 62);
    const opsOpt = tableOpts(format, 'ops');
    const edgeOpt = tableOpts(format, 'edges');
    const holeW = format.detail.holeTable ? holeTableWidth(part, sides, format, maxTableW, opsOpt) : 0;
    const edgeW = format.detail.edges ? edgeTableWidth(part, format, edgeOpt) : 0;
    const tableW = Math.min(maxTableW, Math.max(holeW, edgeW));
    const tablesW = tableW ? tableW + gutter : 0;

    // АВТО-компоновка + явные контейнеры поверх
    const autoView = {
      x: content.x + gutter, y: content.y + gutter,
      w: content.w - gutter * 2 - tablesW, h: content.h - gutter * 2
    };
    const autoColumn = tableW ? {
      x: content.x + content.w - gutter - tableW, y: content.y + gutter,
      w: tableW, h: content.h - gutter * 2
    } : null;

    const vBox = boxOf('view');
    const viewArea = {
      x: vBox && vBox.x != null ? vBox.x : autoView.x,
      y: vBox && vBox.y != null ? vBox.y : autoView.y,
      w: vBox && vBox.w != null ? vBox.w : autoView.w,
      h: vBox && vBox.h != null ? vBox.h : autoView.h
    };

    // контейнеры таблиц: явные — как заданы, иначе авто-стек в колонке
    const targets = {
      ops: boxOf('ops'),
      grooves: boxOf('grooves'),
      edges: boxOf('edges'),
      view: viewArea            // знак ЛСК может быть привязан к углу вида
    };
    // колонка для авто-стека — если хотя бы одна таблица без явного контейнера
    const needColumn = !targets.ops || !targets.grooves || !targets.edges;
    const tableArea = (needColumn && autoColumn) ? autoColumn : null;

    // ячейки двух сторон
    let cells = [];
    if (sides.length === 2) {
      // Раскладка двух сторон — по пропорциям детали: для высокой детали
      // (высокая в 1.5+ раза длиннее широкой) виды ставим РЯДОМ (иначе высота
      // ячейки вдвое урезает масштаб), для широкой — друг под другом.
      const pb = part.panel && part.panel.contour ? partBox(part.panel) : null;
      const pw = pb ? pb.x1 - pb.x0 : 1;
      const ph = pb ? pb.y1 - pb.y0 : 1;
      const wide = ph > pw * 1.5;
      if (wide) {
        const halfW = (viewArea.w - gap) / 2;
        cells = [
          { side: 'top', area: { x: viewArea.x, y: viewArea.y, w: halfW, h: viewArea.h } },
          { side: 'bottom', area: { x: viewArea.x + halfW + gap, y: viewArea.y, w: halfW, h: viewArea.h } }
        ];
      } else {
        const halfH = (viewArea.h - gap) / 2;
        cells = [
          { side: 'top', area: { x: viewArea.x, y: viewArea.y, w: viewArea.w, h: halfH } },
          { side: 'bottom', area: { x: viewArea.x, y: viewArea.y + halfH + gap, w: viewArea.w, h: halfH } }
        ];
      }
    } else {
      cells = [{ side: sides[0], area: viewArea }];
    }

    // ОДИН масштаб на все стороны (как в БАЗИС) — берём меньший из двух
    const k = Math.min(...cells.map(c => viewScale(part, c.side, c.area, format)));
    for (const c of cells) detailView(scene, part, c.side, c.area, format, { k });
    const tboxes = tableArea
      ? detailTables(scene, part, sides, tableArea, format, targets)
      : detailTables(scene, part, sides, null, format, targets);

    // штамп — в свой контейнер
    const tBox = boxOf('title');
    const titleBox = {
      x: tBox && tBox.x != null ? tBox.x : f.x + gap,
      y: tBox && tBox.y != null ? tBox.y : f.y + f.h - gap - bandH,
      w: tBox && tBox.w != null ? tBox.w : f.w - gap * 2,
      h: tBox && tBox.h != null ? tBox.h : bandH
    };
    if (titleVisible) {
      drawTitleBlock(scene, format, {
        pos: part.pos,
        partNo: part.desig || part.name,
        size: `${fmtNum(part.size.w, format.locale)}×${fmtNum(part.size.h, format.locale)}`,
        thickness: part.thickness,
        qty: part.qty,
        material: part.material
      }, 'band', titleBox);
    }

    sheets.push({
      kind: 'detail',
      name: `Поз ${part.pos}`,
      title: `Чертёж детали Поз ${part.pos} — ${part.name || part.desig || ''}`.trim(),
      width: sheetSize(format).w,
      height: sheetSize(format).h,
      scene,
      parts: [part],
      side: sides[0],
      sides,
      // контейнеры элементов листа (мм листа) — для редактора компоновки
      boxes: {
        view: viewArea,
        ops: tboxes.ops || null,
        grooves: tboxes.grooves || null,
        edges: tboxes.edges || null,
        title: titleBox,
        lsk: tboxes.lsk || null,
        lskAll: tboxes.lskAll || []
      }
    });
  }
  return sheets;
}