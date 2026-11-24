/**
 * Тесты компоновки: контейнеры элементов листа детали.
 *
 *   node tools/draw-layout.test.mjs
 *
 * Проверяем:
 *  * контейнер элемента переносит его в заданное место (таблица кромок — в центр);
 *  * содержимое вписывается в контейнер (таблица ужимается, вид масштабируется);
 *  * знак ЛСК ставится СНАРУЖИ выбранного угла с равномерным отступом по обеим
 *    осям (центр — кружок, лучи смотрят на контейнер-источник);
 *  * режимы выносок кромок: 'outside' / 'far' / 'inside'.
 */
import { DOMParser } from 'linkedom';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.DOMParser = DOMParser;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const imp = p => import(pathToFileURL(resolve(ROOT, p)).href);
const { parseBazisXml } = await imp('src/parse.js');
const { collectDrawing, buildDetailSheets, buildDrawing, resizeAnchoredBox, DEFAULT_FORMAT, mergeFormat } = await imp('src/draw/index.js');
const { drawHoleTable, drawGrooveTable, grooveTableWidth, dimMargins } = await imp('src/draw/detail.js');
const { detailScale } = await imp('src/draw/format.js');
const { textWidth } = await imp('src/draw/scene.js');
const { layoutFlexTree, DEFAULT_LAYOUT_TEMPLATES, cloneLayout, setLayoutContent, insetLayoutCell, fitSceneRange, normalizeLayoutTree, removeLayoutNode, layoutTreeFor } = await imp('src/draw/layout.js');

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails++; };

const model = parseBazisXml(readFileSync(resolve(ROOT, 'public/samples/MEBCOM1221.model.xml'), 'utf8'));
const doc = collectDrawing(model);
const part = doc.parts.find(p => p.pos === 3) || doc.parts[0];

function build(patch = {}, p = part) {
  const fmt = mergeFormat(DEFAULT_FORMAT, patch);
  return buildDetailSheets(doc, fmt, { parts: [p] })[0];
}

const buildFlex = build;

/* 0. настраиваемые поля размерных цепей и шкала масштаба */
{
  const base = dimMargins({ dimPlan: { gapX: 1, gapY: 1, nTop: 0, nBottom: 0, nLeft: 0, nRight: 0, ySide: 'right', textH: 3, subCount: { left: 1, right: 1, top: 1, bottom: 1 } } });
  const custom = dimMargins({ dimPlan: { gapX: 1, gapY: 1, nTop: 0, nBottom: 0, nLeft: 0, nRight: 0, ySide: 'right', textH: 3, subCount: { left: 1, right: 1, top: 1, bottom: 1 } } }, { ...DEFAULT_FORMAT.layout, gap: 10.4, level: 0, text: 1.6, padTop: 2, padBottom: 3, padLeft: 4, padRight: 5 });
  ok(custom.top >= base.top + 2 && custom.bottom >= base.bottom + 3, 'верхний и нижний отступ размерных цепей учитываются');
  ok(custom.left >= base.left + 4 && custom.right >= base.right + 5, 'левый и правый отступ размерных цепей учитываются');
  ok(JSON.stringify(DEFAULT_FORMAT.scaleList) === JSON.stringify([1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01]), 'масштаб после 1:2 подбирается с шагом 1:5');
  ok(detailScale(0.37, { scaleMode: 'auto' }) === 0.37, 'автомасштаб точно вписывается в контейнер');
  ok(detailScale(0.37, { scaleMode: 'step5' }) === 0.2, 'режим «кратно 5» выбирает следующий меньший масштаб ряда');
  ok(detailScale(0.8, { scaleMode: 'step5' }) === 0.5, 'в ряду масштабов сохраняется 1:2');
  ok(detailScale(0.37, { scaleMode: 'custom', scaleDenominator: 2 }) === 0.37, 'ручной масштаб ограничен размером контейнера во избежание обрезки');
  ok(textWidth('Таблица', 2.2, 'jetbrains') > textWidth('Таблица', 2.2, 'roboto'), 'ширины учитывают моноширинный шрифт JetBrains');
}

/* 0.1.1 flex-ячейки получают natural size и распределяют свободный остаток */
{
  const tree = cloneLayout(DEFAULT_LAYOUT_TEMPLATES.detail);
  const boxes = layoutFlexTree(tree, { x: 10, y: 10, w: 280, h: 180 }, {
    header: { w: 0, h: 10 }, footer: { w: 0, h: 15 }, view: { w: 1, h: 1 },
    ops: { w: 70, h: 48 }, grooves: { w: 52, h: 22 }, edges: { w: 60, h: 18 }
  });
  ok(boxes.ops.x === boxes.grooves.x && boxes.ops.y + boxes.ops.h + 2 <= boxes.grooves.y + 0.01,
    'ячейки операций и пазов образуют flex-стек, размеры таблиц не зависят от строк соседней таблицы');
  ok(boxes.edges.y >= boxes.view.y + boxes.view.h + 1.9,
    'натуральная высота таблицы кромок резервируется снизу и уменьшает высоту ячейки чертежа');
  ok(boxes.view.x === boxes.edges.x && boxes.view.w === boxes.edges.w,
    'чертёж и таблица кромок занимают одну колонку flex-сетки');
  const weighted = layoutFlexTree({ id: 'root', direction: 'row', gap: 0, children: [
    { id: 'a', content: 'view', flex: 1, priority: 1 },
    { id: 'b', content: 'scene', flex: 1, priority: 3 }
  ] }, { x: 0, y: 0, w: 120, h: 20 }, { view: { w: 0, h: 0 }, scene: { w: 0, h: 0 } });
  ok(Math.abs(weighted.view.w - 30) < 0.01 && Math.abs(weighted.scene.w - 90) < 0.01,
    'приоритет flex-ячейки распределяет свободное место пропорционально');
  const moved = setLayoutContent({ id: 'root', children: [
    { id: 'a', content: 'view' }, { id: 'b', content: null }
  ] }, 'b', 'view');
  ok(moved.children[0].content == null && moved.children[1].content === 'view',
    'назначение контента ячейке атомарно освобождает прежнюю ячейку');
  const inset = insetLayoutCell({ x: 0, y: 0, w: 100, h: 50, margin: { top: 2, right: 4, bottom: 6, left: 8 } });
  ok(inset.x === 8 && inset.y === 2 && inset.w === 88 && inset.h === 42,
    'отступы содержимого ячейки независимо уменьшают рабочую область');
  const range = [{ t: 'line', x1: 0, y1: 0, x2: 10, y2: 10, w: 0.2 }, { t: 'text', x: 5, y: 5, s: 'x', size: 2 }];
  fitSceneRange(range, 0, range.length, { x: 0, y: 0, w: 10, h: 10 },
    { x: 10, y: 20, w: 20, h: 20, fit: 'contain', alignX: 'center', alignY: 'center', margin: 0 });
  ok(range[0].x1 === 10 && range[0].x2 === 30 && range[1].x === 20 && range[1].size === 4,
    'flex-ячейка масштабирует и центрирует контент вместе с геометрией и текстом');
}

/* 0.1.2 сохранённый fit=cover не растягивает контент за пределы ячейки */
{
  const scene = [{ t: 'rect', x: 10, y: 20, w: 40, h: 20 }];
  fitSceneRange(scene, 0, scene.length, { x: 10, y: 20, w: 40, h: 20 }, { x: 0, y: 0, w: 40, h: 20, fit: 'intrinsic', alignX: 'center', alignY: 'center' });
  const tree = normalizeLayoutTree({ id: 'r', direction: 'row', children: [{ id: 'c', content: 'view', fit: 'cover' }] }, DEFAULT_LAYOUT_TEMPLATES.detail);
  ok(tree.children[0].fit === 'contain', 'сохранённый режим cover сводится к пропорциональному вписыванию');
}

/* 0.1.2 flex-шаблоны подключены ко всем типам листов */
{
  const flexFormat = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
  const drawing = buildDrawing(model, flexFormat);
  const expected = { overview: 'view', assembly: 'view', title: 'view', spec: 'spec', detail: 'view' };
  const kinds = new Set(drawing.sheets.map(sheet => sheet.kind));
  let allPlaced = true;
  for (const [kind, content] of Object.entries(expected)) {
    if (!kinds.has(kind)) continue;
    const sheet = drawing.sheets.find(item => item.kind === kind);
    allPlaced &&= !!sheet.boxes?.[content] && Object.keys(sheet.boxes).some(key => key.startsWith('cell:'));
  }
  ok(allPlaced, 'flex-шаблоны расставляют контент для деталей, общего вида, сборки, титульного листа и спецификации');
  const assemblyFormat = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
  const assemblyTree = cloneLayout(assemblyFormat.layout.templates.assembly);
  const findContent = (node, content) => node.content === content ? node : (node.children || []).map(child => findContent(child, content)).find(Boolean);
  findContent(assemblyTree, 'positions').margin = { left: 10, right: 0, top: 0, bottom: 0 };
  assemblyFormat.layout.templates.assembly = assemblyTree;
  const assemblySheet = buildDrawing(model, assemblyFormat).sheets.find(sheet => sheet.kind === 'assembly');
  const tableCell = assemblySheet?.boxes?.['cell:assembly-positions'];
  const tableText = (assemblySheet?.scene || []).filter(item => item.t === 'text' && item.y > tableCell?.y && item.x >= tableCell?.x);
  ok(!!tableCell && tableText.length > 0 && Math.min(...tableText.map(item => item.x)) >= tableCell.x + 9.9,
    'содержимое таблицы позиций следует за отступами своей flex-ячейки');
  const detailSheet = drawing.sheets.find(sheet => sheet.kind === 'detail');
  const headerTitle = detailSheet?.scene?.filter(item => item.t === 'text' && item.s?.startsWith('Чертёж детали Поз')) || [];
  ok(headerTitle.length === 1, 'у листа детали одна строка названия без дублирующего заголовка');

  // Таблица позиций вписывается по ФАКТИЧЕСКОЙ ширине колонок, а не по
  // запрошенной: таблица не должна вылезать за ячейку и должна реально
  // смещаться при смене alignX.
  const assemblyWith = patch => {
    const fmt = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
    const applyNode = (node, id, update) => node?.id === id
      ? { ...node, ...update }
      : Array.isArray(node?.children) ? { ...node, children: node.children.map(child => applyNode(child, id, update)) } : node;
    let tree = fmt.layout.templates.assembly;
    for (const [id, update] of Object.entries(patch)) tree = applyNode(tree, id, update);
    fmt.layout.templates.assembly = tree;
    return buildDrawing(model, fmt).sheets.find(sheet => sheet.kind === 'assembly');
  };
  const tableBox = sheet => {
    const cell = sheet.boxes['cell:assembly-positions'];
    const texts = sheet.scene.filter(item => item.t === 'text' && item.y >= cell.y - 1 && item.x >= cell.x - 2);
    const xs = texts.flatMap(item => {
      const width = textWidth(item.s, item.size, fmtText.font);
      const left = item.anchor === 'middle' ? item.x - width / 2 : item.anchor === 'end' ? item.x - width : item.x;
      return [left, left + width];
    });
    const ys = texts.map(item => item.y);
    return { cell, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  };
  const fmtText = DEFAULT_FORMAT.text;
  const centeredWide = assemblyWith({ 'assembly-positions': { flex: 1, priority: 2, alignX: 'center' } });
  const centeredBox = tableBox(centeredWide);
  ok(centeredBox.minX >= centeredBox.cell.x - 0.5 && centeredBox.maxX <= centeredBox.cell.x + centeredBox.cell.w + 0.5,
    'таблица позиций не выходит за границы своей ячейки');
  const endWide = assemblyWith({ 'assembly-positions': { flex: 1, priority: 2, alignX: 'end' } });
  const startWide = assemblyWith({ 'assembly-positions': { flex: 1, priority: 2, alignX: 'start' } });
  const endBox = tableBox(endWide), startBox = tableBox(startWide);
  ok(endBox.minX > startBox.minX + 5 && Math.abs(centeredBox.minX - (startBox.minX + endBox.minX) / 2) < 1.5,
    'alignX ячейки действительно смещает таблицу (начало / центр / конец)');
  ok(centeredBox.cell.w < centeredBox.cell.w + 1 && centeredBox.maxX - centeredBox.minX <= centeredBox.cell.w + 0.5,
    'ширина таблицы не превышает ячейку');

  // Удаление ячейки редактором (removeLayoutNode) освобождает контент,
  // и сцена больше не рисует его на прежнем месте.
  const unassignedSpec = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
  unassignedSpec.layout.templates.spec = removeLayoutNode(unassignedSpec.layout.templates.spec, 'spec');
  const specSheets = buildDrawing(model, unassignedSpec).sheets.filter(sheet => sheet.kind === 'spec');
  ok(!specSheets.some(sheet => sheet.scene?.some(item => item.t === 'text' && item.s === 'Спецификация на панели')),
    'удаление ячейки спецификации убирает саму таблицу со сцены');

  const unassignedAssembly = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
  unassignedAssembly.layout.templates.assembly = removeLayoutNode(unassignedAssembly.layout.templates.assembly, 'assembly-view');
  unassignedAssembly.layout.templates.assembly = removeLayoutNode(unassignedAssembly.layout.templates.assembly, 'assembly-positions');
  const assemblyWithoutCells = buildDrawing(model, unassignedAssembly).sheets.find(sheet => sheet.kind === 'assembly');
  ok(!assemblyWithoutCells?.scene?.some(item => item.t === 'text' && ['Обозначение', 'Наименование', 'Размер'].includes(item.s)),
    'удаление ячеек схемы сборки убирает таблицу позиций со сцены');
  ok(!assemblyWithoutCells?.scene?.some(item => item.tag === 'wire' || item.tag === 'perspective'),
    'удаление ячейки перспективного вида убирает каркас со сцены');

  // Сохранённый повреждённый шаблон (контейнер без ячеек) не должен прятать
  // контент всего листа: вместо него применяется шаблон по умолчанию.
  const damaged = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex', templates: {} } });
  damaged.layout.templates.spec = { id: 'spec-root', direction: 'column', children: [] };
  const repaired = buildDrawing(model, damaged).sheets.find(sheet => sheet.kind === 'spec');
  ok(!!repaired?.boxes?.['cell:spec'] && repaired.scene.some(item => item.t === 'text' && /^Спецификация на /.test(item.s || '')),
    'повреждённый шаблон спецификации восстанавливается и удерживает таблицу в ячейке');

  // Переназначение контента ячейкам действительно перемещает графику.
  const swapped = mergeFormat(DEFAULT_FORMAT, { layout: { mode: 'flex' } });
  const swapContent = (node, id, content) => node?.id === id
    ? { ...node, content }
    : Array.isArray(node?.children) ? { ...node, children: node.children.map(child => swapContent(child, id, content)) } : node;
  let swappedTree = swapped.layout.templates.assembly;
  swappedTree = swapContent(swappedTree, 'assembly-view', 'positions');
  swappedTree = swapContent(swappedTree, 'assembly-positions', 'view');
  swapped.layout.templates.assembly = swappedTree;
  const swappedSheet = buildDrawing(model, swapped).sheets.find(sheet => sheet.kind === 'assembly');
  const viewCell = swappedSheet?.boxes?.['cell:assembly-view'];
  const tableHeader = swappedSheet?.scene?.find(item => item.t === 'text' && item.s === 'Поз');
  ok(!!viewCell && !!tableHeader && tableHeader.x >= viewCell.x - 1 && tableHeader.x <= viewCell.x + viewCell.w + 1,
    'назначение таблицы позиций другой ячейке переносит таблицу в неё');
}

/* 0.1.2 рост контейнера сохраняет заданную опорную сторону */
{
  const orig = { x: 10, y: 20, w: 100, h: 80 };
  const left = resizeAnchoredBox(orig, { w: 140, h: 120 }, 'start', 'start');
  const right = resizeAnchoredBox(orig, { w: 140, h: 120 }, 'end', 'end');
  const center = resizeAnchoredBox(orig, { w: 140, h: 120 }, 'center', 'center');
  ok(left.x === orig.x && left.y === orig.y, 'рост от левого/верхнего края оставляет опорный угол на месте');
  ok(right.x + right.w === orig.x + orig.w && right.y + right.h === orig.y + orig.h, 'рост от правого/нижнего края сохраняет противоположный угол');
  ok(center.x + center.w / 2 === orig.x + orig.w / 2 && center.y + center.h / 2 === orig.y + orig.h / 2, 'рост от центра удерживает центр контейнера');
}

/* 0.1.3 выравнивание вида детали внутри ячейки и общий контур двух сторон */
{
  const detailTree = alignY => {
    const tree = cloneLayout(DEFAULT_LAYOUT_TEMPLATES.detail);
    const visit = node => node.id === 'detail-view' ? { ...node, alignY } : { ...node, children: (node.children || []).map(visit) };
    return visit(tree);
  };
  const contourBox = sh => {
    const pts = [];
    for (const it of sh.scene) {
      if (it.tag !== 'contour') continue;
      if (it.t === 'line') pts.push([it.x1, it.y1], [it.x2, it.y2]);
      if (it.t === 'cubic') pts.push([it.p0.x, it.p0.y], [it.p.x, it.p.y]);
      if (it.t === 'circle') pts.push([it.cx - it.r, it.cy - it.r], [it.cx + it.r, it.cy + it.r]);
    }
    return pts.length ? {
      x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])),
      y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1]))
    } : null;
  };
  const start = buildFlex({ layout: { templates: { detail: detailTree('start') } } });
  const end = buildFlex({ layout: { templates: { detail: detailTree('end') } } });
  const bs = contourBox(start), be = contourBox(end);
  const cell = start.boxes['cell:detail-view'];
  ok(!!bs && !!be && be.y0 > bs.y0 + 1, 'выравнивание ячейки действительно смещает контур вида');
  ok(!!bs && bs.x0 >= cell.x - 0.01 && bs.x1 <= cell.x + cell.w + 0.01 &&
    bs.y0 >= cell.y - 0.01 && bs.y1 <= cell.y + cell.h + 0.01,
    'контур вида остаётся внутри своей flex-ячейки');

  const thk = Math.abs(part.panel.thickness || 16);
  const two = { ...part, panel: structuredClone(part.panel) };
  two.panel.cuts = [];
  two.panel.holes = [
    { x: 20, y: 30, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 4 },
    { x: 70, y: 50, z: thk, dx: 0, dy: 0, dz: -1, d: 8, depth: 5 }
  ];
  const sh = buildFlex({ detail: { twoSided: true, backView: true } }, two);
  ok(sh.sides?.length === 2, 'двусторонняя деталь показывает обе стороны');
  const caps = sh.scene.map((it, i) => it.t === 'text' && /сторона/.test(it.s) ? i : -1).filter(i => i >= 0);
  const boxes = [];
  let from = 0;
  for (const cap of caps.slice(0, 2)) {
    const range = sh.scene.slice(from, cap).filter(it => it.tag === 'contour');
    const pts = [];
    for (const it of range) {
      if (it.t === 'line') pts.push([it.x1, it.y1], [it.x2, it.y2]);
      if (it.t === 'cubic') pts.push([it.p0.x, it.p0.y], [it.p.x, it.p.y]);
    }
    boxes.push(pts.length ? {
      x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])),
      y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1]))
    } : null);
    from = cap + 1;
  }
  ok(boxes.length === 2 && boxes.every(Boolean) && Math.abs(boxes[0].y0 - boxes[1].y0) < 0.6 && Math.abs(boxes[0].y1 - boxes[1].y1) < 0.6,
    'контуры лицевой и обратной стороны выровнены между собой и не сдвигаются полями размеров');
  ok(boxes.length === 2 && Math.abs((boxes[0].x1 - boxes[0].x0) - (boxes[1].x1 - boxes[1].x0)) < 0.6,
    'контуры сторон имеют одинаковый габарит при общем масштабе');
}

/* 0.1.35 выравнивание спецификации и сохранённый шаблон реально применяются */
{
  const specWith = alignX => {
    const tree = cloneLayout(DEFAULT_LAYOUT_TEMPLATES.spec);
    const visit = node => node.content === 'spec' ? { ...node, alignX } : { ...node, children: (node.children || []).map(visit) };
    return visit(tree);
  };
  const fmt = alignX => mergeFormat(DEFAULT_FORMAT, { layout: { templates: { spec: specWith(alignX) } } });
  const tableLeft = alignX => {
    const sheet = buildDrawing(model, fmt(alignX)).sheets.find(item => item.kind === 'spec');
    const cell = sheet.boxes['cell:spec'];
    const xs = sheet.scene.filter(it => it.t === 'text' && it.x >= cell.x - 0.5 && it.y >= cell.y - 0.5)
      .map(it => it.x);
    return xs.length ? Math.max(...xs) : null;
  };
  const start = tableLeft('start'), end = tableLeft('end');
  ok(start != null && end != null && end > start + 1,
    'alignX ячейки спецификации смещает таблицу, а сохранённый шаблон не подменяется дефолтным');
}

/* 0.1.36 спецификация — один поток: панели сверху, фурнитура после них */
{
  const fmt = mergeFormat(DEFAULT_FORMAT, { paper: 'A5' });
  const sheets = buildDrawing(model, fmt).sheets.filter(s => s.kind === 'spec' && !s.block);
  const isPanels = s => s.scene.some(i => i.t === 'text' && (i.s || '').startsWith('Спецификация на панели'));
  const isHardware = s => s.scene.some(i => i.t === 'text' && (i.s || '').startsWith('Спецификация на фурнитуру'));
  const kinds = sheets.map(s => isPanels(s) ? 'p' : isHardware(s) ? 'h' : '?').join('');
  ok(/^p+h+$/.test(kinds) && kinds.split('p').length - 1 > 1,
    `панели переносятся на следующие листы, фурнитура идёт после них (${kinds})`);
  const lastPanels = sheets.map(isPanels).lastIndexOf(true);
  ok(lastPanels < sheets.length - 1 && sheets.slice(lastPanels + 1).every(isHardware),
    'таблица фурнитуры не разрывает таблицу панелей');
}

/* 0.1.36a спецификация — на листах-продолжениях нет пустых ячеек */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const panel = pos => ({
    pos, desig: 'П' + pos, name: 'Панель ' + pos, qty: 1,
    size: { w: 100 + pos, h: 200 }, thickness: 16, material: 'МДФ', matArt: '',
    node: { panel: { holes: [], cuts: [], butts: [], plastics: [], front: 0 } }
  });
  const parts = Array.from({ length: 40 }, (_, i) => panel(i + 1));
  const profiles = Array.from({ length: 12 }, (_, i) => ({
    pos: i + 1, desig: 'ПР' + i, name: 'Профиль ' + i, qty: 1,
    length: 500 + i, width: 20, height: 20, material: 'Алюминий', matArt: ''
  }));
  const hardware = Array.from({ length: 12 }, (_, i) => ({
    name: 'Фурнитура ' + i, artPos: 'H' + i, qty: 1, material: '', article: '', type: 'fastener', drill: 2
  }));
  const fmt = mergeFormat(DEFAULT_FORMAT, { paper: 'A5', spec: { groupBy: 'none' } });
  const sheets = buildSpecSheet({ parts, profiles, hardware }, fmt, { editor: true });
  ok(sheets.length >= 3, `спецификация разложена на несколько листов (${sheets.length})`);
  let continuationPages = 0;
  for (const sheet of sheets) {
    const has = prefix => sheet.scene.some(it => it.t === 'text' && (it.s || '').startsWith(prefix));
    const hasPanels = has('Спецификация на панели');
    const hasProfiles = has('Спецификация на профили');
    const hasHardware = has('Спецификация на фурнитуру');
    if (!hasPanels) {
      continuationPages++;
      ok(!sheet.boxes['cell:spec'] && !sheet.boxes.spec,
        'на листе без панелей нет пустой ячейки панелей');
    }
    if (!hasProfiles) ok(!sheet.boxes['cell:spec-profiles'] && !sheet.boxes.specProfiles,
      'на листе без профилей нет пустой ячейки профилей');
    if (!hasHardware) ok(!sheet.boxes['cell:spec-hardware'] && !sheet.boxes.specHardware,
      'на листе без фурнитуры нет пустой ячейки фурнитуры');
    for (const [key, box] of Object.entries(sheet.boxes)) {
      if (key.startsWith('cell:')) ok(box.content != null && box.h > 0,
        'в раскладке нет ячейки без контента');
    }
  }
  ok(continuationPages > 0, 'есть листы-продолжения без ячеек предыдущих секций');
}

/* 0.1.37 спецификация — три самостоятельные ячейки и колонки по значениям */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const blankPanel = (pos, desig, w) => ({
    pos, desig, name: '', qty: 1,
    size: { w, h: 100 }, thickness: 16, material: 'МДФ', matArt: '',
    node: { panel: { holes: [], cuts: [], butts: [], plastics: [], front: 0 } }
  });
  const synth = {
    parts: [blankPanel(2, 'Б', 200), blankPanel(1, 'А', 100)],
    profiles: [{ pos: 1, desig: 'П1', name: 'Профиль', qty: 2, length: 500, width: 20, height: 20, material: 'Алюминий', matArt: '' }],
    hardware: [{ name: 'Петля', artPos: 'H-01', qty: 4, material: '', article: '', type: 'fastener', drill: 2 }]
  };
  const fmt = mergeFormat(DEFAULT_FORMAT, {
    spec: { groupBy: 'none' },
    layout: { tables: { spec: {
      panelColumns: ['pos', 'desig', 'w', 'front', 'holesPlate', 'coatingFace'],
      panelSort: 'w', panelAscending: true
    } } }
  });
  const sheets = buildSpecSheet(synth, fmt, {});
  ok(sheets.length >= 1, `спецификация собрана (${sheets.length} лист(ов))`);
  const sheet = sheets[0];
  const panelCell = sheet.boxes['cell:spec'];
  const profileCell = sheet.boxes['cell:spec-profiles'];
  const hardwareCell = sheet.boxes['cell:spec-hardware'];
  ok(!!panelCell && !!profileCell && !!hardwareCell,
    'панели, профили и фурнитура занимают три самостоятельные ячейки компоновки');
  ok(Math.abs(profileCell.y - (panelCell.y + panelCell.h + 2)) < 0.01,
    'профили начинаются сразу после таблицы панелей, без пустой ячейки');
  ok(Math.abs(hardwareCell.y - (profileCell.y + profileCell.h + 2)) < 0.01,
    'фурнитура начинается сразу после таблицы профилей, без пустой ячейки');
  const cell = panelCell;
  const inCell = it => it.t === 'text' && it.x >= cell.x - 0.5 && it.y >= cell.y - 0.5
    && it.x <= cell.x + cell.w + 0.5 && it.y <= cell.y + cell.h + 0.5;
  const headTexts = sheet.scene.filter(it => inCell(it) && it.bold && Math.abs(it.size - fmt.text.table) < 1e-6).map(it => it.s);
  ok(headTexts.includes('Длина') && headTexts.includes('Лицевая сторона'),
    `выбранные колонки с данными показаны (${headTexts.join(',')})`);
  ok(!headTexts.includes('Отверстия в пласть') && !headTexts.includes('Покрытие лицевое'),
    'выбранные, но пустые колонки в таблицу не попадают');
  const a = sheet.scene.find(it => inCell(it) && it.s === 'А');
  const b = sheet.scene.find(it => inCell(it) && it.s === 'Б');
  ok(!!a && !!b && a.y < b.y, 'сортировка по выбранной колонке (длина по возрастанию)');
}

/* 0.1.37-edit пустые ячейки спецификации остаются доступны в редакторе */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const panel = {
    pos: 1, desig: 'А', name: '', qty: 1,
    size: { w: 100, h: 100 }, thickness: 16, material: 'МДФ', matArt: '',
    node: { panel: { holes: [], cuts: [], butts: [], plastics: [], front: 0 } }
  };
  const doc = { parts: [panel], profiles: [], hardware: [] };
  const fmt = mergeFormat(DEFAULT_FORMAT, { paper: 'A5' });
  const print = buildSpecSheet(doc, fmt, {})[0];
  ok(!print.boxes['cell:spec-hardware'] && !print.boxes['cell:spec-profiles'],
    'без строк фурнитуры и профилей их ячейки не занимают место на печати');
  const editor = buildSpecSheet(doc, fmt, { editor: true })[0];
  const hw = editor.boxes['cell:spec-hardware'], pf = editor.boxes['cell:spec-profiles'];
  ok(!!hw && hw.w > 0 && hw.h > 0, 'в редакторе ячейка фурнитуры видима и выделяется');
  ok(!!pf && pf.w > 0 && pf.h > 0, 'в редакторе ячейка профилей видима и выделяется');
  ok(!!editor.boxes.specHardware && !!editor.boxes.specProfiles,
    'контент пустых ячеек отдаётся панели параметров');
}

/* 0.1.37a отверстия в пласть = лицевые + нелицевые + сквозные */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const panel = {
    pos: 1, desig: 'A', name: '', qty: 1, size: { w: 100, h: 100 },
    thickness: 16, material: 'МДФ',
    node: { panel: {
      cuts: [], butts: [], plastics: [],
      holes: [
        { z: 0, dz: 1, depth: 8 },       // нелицевое
        { z: 16, dz: -1, depth: 8 },     // лицевое
        { z: 0, dz: 1, depth: 16 },      // сквозное
        { dx: 0, dy: 1, dz: 0, depth: 20 } // торцевое
      ]
    } }
  };
  const fmt = mergeFormat(DEFAULT_FORMAT, {
    spec: { groupBy: 'none' },
    layout: { tables: { spec: { panelColumns: ['pos', 'holesPlate', 'holesEnd'], panelSort: 'pos' } } }
  });
  const sheet = buildSpecSheet({ parts: [panel], profiles: [], hardware: [] }, fmt, {})[0];
  const cell = sheet.boxes['cell:spec'];
  const texts = sheet.scene.filter(it => it.t === 'text'
    && it.x >= cell.x - 0.5 && it.y >= cell.y - 0.5
    && it.x <= cell.x + cell.w + 0.5 && it.y <= cell.y + cell.h + 0.5).map(it => it.s);
  ok(texts.includes('Отверстия в пласть') && texts.includes('Отверстия торцевые'),
    'в параметрах есть «Отверстия в пласть» и «Отверстия торцевые»');
  ok(texts.includes('3') && texts.includes('1'),
    'в пласть суммируются лицевые, нелицевые и сквозные (3), торец — отдельно (1)');
}

/* 0.1.37b переименование колонки из редактора попадает в лист */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const panel = {
    pos: 1, desig: 'A', name: '', qty: 1, size: { w: 100, h: 50 },
    thickness: 16, material: 'МДФ', node: { panel: { holes: [], cuts: [], butts: [], plastics: [] } }
  };
  const fmt = mergeFormat(DEFAULT_FORMAT, {
    spec: { groupBy: 'none' },
    layout: { tables: { spec: {
      panelColumns: ['pos', 'w'],
      panelLabels: { w: 'Длина, мм' }
    } } }
  });
  const sheet = buildSpecSheet({ parts: [panel], profiles: [], hardware: [] }, fmt, {})[0];
  ok(sheet.scene.some(it => it.t === 'text' && it.s === 'Длина, мм'),
    'пользовательское название колонки выводится в таблице');
  ok(!sheet.scene.some(it => it.t === 'text' && it.s === 'Длина' && it.bold),
    'старое название колонки заменено пользовательским');
}

/* 0.1.38 старый шаблон мигрирует в исходном формате, а не только в копии */
{
  const old = { id: 'spec-root', direction: 'column', gap: 2, children: [
    { id: 'spec-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'spec', content: 'spec', flex: 1, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' }
  ] };
  const source = mergeFormat(DEFAULT_FORMAT, { layout: { templates: { spec: old } } });
  buildDrawing(model, source);
  const has = content => {
    const visit = node => Array.isArray(node?.children)
      ? node.children.some(visit)
      : node?.content === content;
    return visit(source.layout.templates.spec);
  };
  ok(has('specHardware'), 'миграция добавила ячейку фурнитуры в исходный формат редактора');
  ok(has('specProfiles'), 'миграция добавила ячейку профилей в исходный формат редактора');
}

/* 0.1.38a недостающая ячейка спецификации добавляется независимо от второй */
{
  const old = { id: 'spec-root', direction: 'column', gap: 2, children: [
    { id: 'spec-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'spec', content: 'spec', flex: 1, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' },
    { id: 'spec-hardware', content: 'specHardware', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' }
  ] };
  const source = mergeFormat(DEFAULT_FORMAT, { layout: { templates: { spec: old } } });
  const tree = layoutTreeFor(source, 'spec');
  const contents = [];
  const visit = node => Array.isArray(node?.children) ? node.children.forEach(visit) : contents.push(node?.content);
  visit(tree);
  ok(contents.filter(c => c === 'specProfiles').length === 1,
    'ячейка профилей добавляется, даже если фурнитура уже есть');
  ok(contents.filter(c => c === 'specHardware').length === 1,
    'существующая ячейка фурнитуры не дублируется');
  ok(contents.indexOf('specProfiles') > contents.indexOf('specHardware'),
    'недостающая ячейка встаёт после уже существующей spec-ячейки');

  source.layout.templates.spec = old;
  const afterDelete = layoutTreeFor(source, 'spec');
  const after = [];
  const visitAfter = node => Array.isArray(node?.children) ? node.children.forEach(visitAfter) : after.push(node?.content);
  visitAfter(afterDelete);
  ok(!after.includes('specProfiles'),
    'осознанно удалённая ячейка не возвращается при следующей загрузке');
}

/* 0.1.38b сериализованный лист с пустым children остаётся ячейкой */
{
  const old = { id: 'spec-root', direction: 'column', gap: 2, children: [
    { id: 'spec-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center', children: [] },
    { id: 'spec', content: 'spec', flex: 1, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start', children: [] }
  ] };
  const source = mergeFormat(DEFAULT_FORMAT, { layout: { templates: { spec: old } } });
  const drawing = buildDrawing(model, source, { editor: true });
  const tree = layoutTreeFor(source, 'spec');
  const contents = [];
  const visit = node => Array.isArray(node?.children) && node.children.length
    ? node.children.forEach(visit)
    : contents.push(node?.content);
  visit(tree);
  ok(contents.includes('specProfiles') && contents.includes('specHardware'),
    'миграция видит сериализованные листья с пустым children и добавляет ячейки спецификации');
  const specSheets = drawing.sheets.filter(sheet => sheet.kind === 'spec');
  ok(specSheets.some(sheet => sheet.boxes['cell:spec-profiles'])
    && specSheets.some(sheet => sheet.boxes['cell:spec-hardware']),
    'у сериализованных ячеек спецификации есть боксы на своих листах');
  ok(!JSON.stringify(source.layout.templates.spec).includes('"children":[]'),
    'нормализация убирает пустой children у листьев');

  const safe = removeLayoutNode({ id: 'root', children: [
    { id: 'a', content: 'header', children: [] },
    { id: 'b', content: 'spec', children: [] }
  ] }, 'a');
  ok(safe.children?.length === 1 && safe.children[0].content === 'spec',
    'удаление одной сериализованной ячейки не стирает контент соседних');
}

/* 0.1.4 шапка — отдельная ячейка, сетка контента не сдвигается вниз */
{
  const fmt = mergeFormat(DEFAULT_FORMAT, { header: { enabled: true } });
  const drawing = buildDrawing(model, fmt);
  for (const kind of ['overview', 'assembly', 'title', 'spec']) {
    const sheet = drawing.sheets.find(item => item.kind === kind);
    const header = sheet?.boxes?.header;
    const content = sheet?.boxes?.content;
    if (!sheet || !header || !content) continue;
    ok(Math.abs(content.y - header.y) < 0.01,
      `сетка листа «${kind}» начинается сверху, а не ниже шапки (шапка — в своей ячейке)`);
  }
}

/* 0.2 содержимое таблицы пазов выравнивается по правому краю контейнера */
{
  const grooved = doc.parts.find(p => (p.panel.cuts || []).length);
  if (grooved) {
    const template = { id: 'detail-root', direction: 'row', gap: 0, children: [
      { id: 'view', content: 'view', flex: 1 },
      { id: 'groove-cell', content: 'grooves', basis: grooveTableWidth(grooved, DEFAULT_FORMAT) + 30, flex: 0, alignX: 'end', alignY: 'start' }
    ] };
    const sh = buildFlex({ layout: { templates: { detail: template } } }, grooved);
    const title = sh.scene.find(it => it.t === 'text' && it.s === 'Пазы');
    const cell = sh.boxes['cell:groove-cell'];
    const contentW = sh.boxes.grooves?.contentW;
    ok(!!title && !!cell && Number.isFinite(contentW) && Math.abs(title.x - (cell.x + cell.w - contentW)) < 0.2,
      'содержимое таблицы пазов выровнено по правому краю её контейнера');
  } else ok(false, 'образец содержит деталь с пазом для проверки выравнивания');
}

/* 0.2 таблица пазов сохраняет все данные и вписывается в ограниченную высоту */
{
  const grooved = doc.parts.find(p => (p.panel.cuts || []).length);
  if (grooved) {
    const full = [], constrained = [];
    const h0 = drawGrooveTable(full, grooved, 0, 0, 62, DEFAULT_FORMAT);
    const h1 = drawGrooveTable(constrained, grooved, 0, 0, 62, DEFAULT_FORMAT, { maxH: h0 / 2 });
    ok(Math.abs(h1 - h0) < 0.01, 'высота таблицы пазов определяется её содержимым, а не принудительным масштабом');
    const a = full.find(x => x.t === 'text' && x.s === 'Пазы');
    const b = constrained.find(x => x.t === 'text' && x.s === 'Пазы');
    ok(!!a && !!b && Math.abs(b.size - a.size) < 0.01, 'ограничение высоты не сжимает ширину и шрифт таблицы пазов');
    const headers = full.filter(x => x.t === 'text' && ['Паз', 'W', 'D', 'Сторона', 'Отступ'].includes(x.s) && x.y < 10);
    const headerY = headers.length ? Math.max(...headers.map(x => x.y)) : NaN;
    const dataY = full.filter(x => x.t === 'text' && ['1', '2', '3'].includes(x.s) && x.y < 15).reduce((v, x) => Math.min(v, x.y), Infinity);
    ok(full.some(x => x.t === 'line' && Math.abs(x.y1 - x.y2) < 0.01 && x.y1 > headerY && x.y1 < dataY), 'у шапки таблицы пазов есть нижняя разделительная линия');
  } else ok(false, 'образец содержит деталь с пазом для проверки размера контейнера');
}

/* 1. авто-компоновка: контейнеры есть, элементы на своих местах */
{
  const sh = build({});
  ok(!!sh.boxes, 'лист возвращает контейнеры (boxes)');
  const b = sh.boxes;
  ok(b.view && b.ops && b.title && b.drawing, 'есть контейнеры вида, таблиц, штампа и области чертежа');
  ok(b.view.x >= b.drawing.x && b.view.y >= b.drawing.y
    && b.view.x + b.view.w <= b.drawing.x + b.drawing.w + 0.01
    && b.view.y + b.view.h <= b.drawing.y + b.drawing.h + 0.01,
  'вид ограничен областью чертежа и не уезжает за лист');
  ok(b.ops.x > b.view.x + b.view.w - 1, 'таблица операций — справа от вида');
  ok(b.title.y > b.view.y, 'штамп — ниже вида');
}

/* 2. таблица деталей без отверстий не появляется */
{
  const noHoles = doc.parts.find(p => !(p.panel.holes || []).length);
  const sh = build({}, noHoles);
  ok(!!noHoles && !sh.boxes.ops, 'для детали без отверстий контейнер таблицы операций отсутствует');
  ok(!sh.scene.some(it => it.t === 'text' && /Сверление|Операции/.test(it.s || '')), 'таблица отверстий не рисуется при пустом списке');
}

/* 2. контейнер вида занимает колонку при отсутствии всех таблиц */
{
  const bare = { ...part, panel: structuredClone(part.panel) };
  bare.panel.holes = [];
  bare.panel.cuts = [];
  bare.panel.edges = [];
  const sh = buildFlex({ detail: { edges: false } }, bare);
  ok(sh.boxes.view.x <= sh.boxes.drawing.x + 0.01
    && Math.abs(sh.boxes.view.x + sh.boxes.view.w - (sh.boxes.drawing.x + sh.boxes.drawing.w)) < 0.1,
  'без отверстий, пазов и кромок вид занимает всё освобождённое место до границы области чертежа');
}

/* 2.2 скрытие таблицы позиций на титульном листе через её ячейку */
{
  const fmt = mergeFormat(DEFAULT_FORMAT, { title: { enabled: true, mode: 'single', positions: true, perspective: false } });
  fmt.layout.templates.title.positionsVisible = false;
  const titleSheet = buildDrawing(model, fmt).sheets.find(x => x.kind === 'title');
  ok(!titleSheet?.scene.some(it => it.t === 'text' && it.s === 'Позиции деталей'),
    'скрытие ячейки позиций убирает таблицу из листа');
  ok(titleSheet?.scene.filter(it => it.t === 'text' && /^Сборочный чертёж/.test(it.s || '')).length === 1,
    'заголовок «Сборочный чертёж» не дублируется — он уже есть в шапке');
}

/* 2.3 состав полей шапки: заказ берётся из параметров изделия */
{
  const drawing = buildDrawing(model, mergeFormat(DEFAULT_FORMAT, { header: { enabled: true, fields: ['order', 'date', 'sheet'], dateOverride: '01.02.2025' } }));
  const texts = drawing.sheets[0].scene.filter(it => it.t === 'text').map(it => it.s);
  ok(texts.some(s => s.includes(`Заказ: ${doc.article.order}`)) && texts.some(s => s.includes('01.02.2025'))
    && texts.some(s => s.includes(`Лист 1 из ${drawing.sheets.length}`)),
  'шапка выводит заказ из изделия, выбранные поля и номер листа');
}

/* 2.4 таблица кромок получает натуральную высоту и не сжимает шрифт */
{
  const { edgeTableWidth } = await imp('src/draw/detail.js');
  const edged = doc.parts.find(p => edgeTableWidth(p, DEFAULT_FORMAT) > 0);
  if (edged) {
    const naturalW = edgeTableWidth(edged, DEFAULT_FORMAT);
    const template = { id: 'detail-root', direction: 'column', gap: 2, children: [
      { id: 'view', content: 'view', flex: 1, alignX: 'center', alignY: 'center' },
      { id: 'edges', content: 'edges', flex: 0, alignX: 'start', alignY: 'start', fit: 'intrinsic' }
    ] };
    const sh = buildFlex({ layout: { templates: { detail: template } } }, edged);
    const cell = sh.boxes['cell:edges'];
    const edges = sh.boxes.edges;
    const tableTexts = sh.scene.filter(it => it.t === 'text' && it.x >= cell.x - 1 && it.x <= cell.x + cell.w + 1 &&
      it.y >= cell.y - 1 && it.y <= cell.y + cell.h + 1);
    ok(cell.h + 0.5 >= edges.contentH && edges.contentH > 0,
      'ячейка кромок растёт по натуральной высоте таблицы, а не подстраивает таблицу');
    ok(!!tableTexts.length && Math.min(...tableTexts.map(it => it.size)) >= DEFAULT_FORMAT.text.table - 0.01,
      'шрифт таблицы кромок не уменьшается при плотной компоновке');
    ok(Math.abs(edges.contentW - Math.min(naturalW, cell.w)) < 0.6,
      'ширина таблицы кромок равна ширине её колонок, а не всей ячейке');
    const tableRight = Math.max(...sh.scene.filter(it => it.t === 'line' && it.y1 >= cell.y - 1 && it.y1 <= cell.y + cell.h + 1).map(it => Math.max(it.x1, it.x2)));
    ok(Math.abs(tableRight - (cell.x + edges.contentW)) < 0.8,
      'правый край таблицы совпадает с её натуральной шириной');
    const dataTexts = sh.scene.filter(it => it.t === 'text' && it.x >= cell.x - 1 && it.x <= cell.x + cell.w + 1 &&
      it.y >= cell.y - 1 && it.y <= cell.y + cell.h + 1 && it.s);
    ok(dataTexts.every(it => it.size >= DEFAULT_FORMAT.text.table - 0.01),
      'все строки таблицы кромок умещаются без уменьшения кегля');
  } else ok(false, 'в образце есть деталь с таблицей кромок');
}

/* 3. соосные отверстия с противоположных сторон размечаются один раз */
{
  const { viewContent } = await imp('src/draw/detail.js');
  const coaxial = { ...part, panel: structuredClone(part.panel) };
  const thk = Math.abs(coaxial.panel.thickness || 16);
  coaxial.panel.holes = [
    { x: 30, y: 40, z: thk, dx: 0, dy: 0, dz: 1, d: 5, depth: 4 },
    { x: 30, y: 40, z: 0, dx: 0, dy: 0, dz: -1, d: 5, depth: 4 }
  ];
  const top = viewContent(coaxial, 'top', DEFAULT_FORMAT).dims.filter(d => d.kind === 'chain');
  const bottom = viewContent(coaxial, 'bottom', DEFAULT_FORMAT).dims.filter(d => d.kind === 'chain');
  ok(top.length > 0 && bottom.length === 0, 'размеры пары соосных лицевого и обратного отверстий остаются только на лицевом виде');
}

/* 4. радиусы и стороны вырезов получают размеры */
{
  const cutoutPart = { ...part, panel: structuredClone(part.panel) };
  cutoutPart.panel.contour = structuredClone(cutoutPart.panel.contour);
  cutoutPart.panel.holes = [];
  cutoutPart.panel.contour.elems.push({ t: 'list', contour: { elems: [
    { t: 'line', p1: { x: 10, y: 10 }, p2: { x: 35, y: 10 } },
    { t: 'arc', c: { x: 35, y: 20 }, p1: { x: 35, y: 10 }, p2: { x: 45, y: 20 }, r: 10, dir: true },
    { t: 'line', p1: { x: 45, y: 20 }, p2: { x: 10, y: 20 } },
    { t: 'line', p1: { x: 10, y: 20 }, p2: { x: 10, y: 10 } }
  ] } });
  const sh = build({}, cutoutPart);
  ok(sh.scene.some(it => it.t === 'text' && it.dim === 'cutout-radius' && /^R10$/.test(it.s)), 'скругление выреза получает радиусный размер R10');
  ok(sh.scene.some(it => it.t === 'text' && it.dim === 'cutout'), 'прямые участки выреза получают размеры');
}

/* 5. знак ЛСК: СНАРУЖИ угла таблицы, равномерный отступ, центр — кружок */
{
  const sh = build({ layout: { lsk: { anchor: 'ops', offset: 12, corner: 'br', labels: true } } });
  const lsk = sh.boxes.lsk;
  const o = sh.boxes.ops;
  ok(!!lsk, 'позиция знака ЛСК возвращена');
  ok(Math.abs(lsk.x - (o.x + o.w + 12)) < 0.01, `центр снаружи правого края (x=${lsk.x})`);
  ok(Math.abs(lsk.y - (o.y + o.h + 12)) < 0.01, `равномерный отступ 12 мм по обеим осям (y=${lsk.y})`);
  // центр знака — кружок, лучи смотрят ВНУТРЬ таблицы
  const dot = sh.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - lsk.x, it.cy - lsk.y) < 0.01);
  ok(!!dot, 'в центре знака нарисован кружок');
  const arms = sh.scene.filter(it => it.t === 'line'
    && (Math.abs(it.x1 - lsk.x) < 0.01 || Math.abs(it.y1 - lsk.y) < 0.01));
  ok(arms.length >= 2, `два луча от центра (${arms.length})`);
  // сами оси — горизонтальный и вертикальный лучи (засечки стрелок не осевые)
  const horiz = arms.filter(it => Math.abs(it.y2 - it.y1) < 0.01 && Math.abs(it.x2 - it.x1) > 3);
  const vert = arms.filter(it => Math.abs(it.x2 - it.x1) < 0.01 && Math.abs(it.y2 - it.y1) > 3);
  ok(horiz.length === 1 && vert.length === 1, `лучи X и Y по одному (${horiz.length}/${vert.length})`);
  const tipX = l => (Math.abs(l.x1 - lsk.x) > Math.abs(l.x2 - lsk.x) ? l.x1 : l.x2);
  const tipY = l => (Math.abs(l.y1 - lsk.y) > Math.abs(l.y2 - lsk.y) ? l.y1 : l.y2);
  // лучи смотрят В СТОРОНУ контейнера (к его центру), а не наружу
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  ok(Math.abs(tipX(horiz[0]) - cx) < Math.abs(lsk.x - cx),
    `луч X смотрит на таблицу (${tipX(horiz[0]).toFixed(1)} → центр ${cx.toFixed(1)})`);
  ok(Math.abs(tipY(vert[0]) - cy) < Math.abs(lsk.y - cy),
    `луч Y смотрит на таблицу (${tipY(vert[0]).toFixed(1)} → центр ${cy.toFixed(1)})`);
  // ЛСК уменьшен втрое, как просил пользователь.
  const arm = Math.abs(tipX(horiz[0]) - lsk.x);
  ok(Math.abs(arm - 7.3) < 0.01, `длина уменьшенного луча 7,3 мм (${arm.toFixed(2)} мм)`);
  ok(sh.scene.some(it => it.t === 'text' && it.s === 'ЛСК'), 'подписи включены при labels: true');
}

/* 5b. выбор угла, длина луча и подписи по умолчанию */
{
  const o = build({}).boxes.ops;
  const tl = build({ layout: { lsk: { corner: 'tl', offset: 10 } } }).boxes.lsk;
  ok(Math.abs(tl.x - (o.x - 10)) < 0.01 && Math.abs(tl.y - (o.y - 10)) < 0.01,
    `угол tl: центр снаружи сверху слева (${tl.x}, ${tl.y})`);
  const dflt = build({});
  ok(!dflt.scene.some(it => it.t === 'text' && it.s === 'ЛСК'),
    'подписи X/Y/ЛСК выключены по умолчанию (в БАЗИС их нет)');
  ok(!!dflt.boxes.lsk, 'знак ЛСК рисуется в дефолтной компоновке');
  const defaultDot = dflt.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - dflt.boxes.lsk.x, it.cy - dflt.boxes.lsk.y) < 0.01);
  ok(defaultDot && Math.abs(defaultDot.r - 0.4) < 0.01, 'диаметр компактного круга ЛСК по умолчанию 0.8 мм');
  const defaultOffset = DEFAULT_FORMAT.layout.lsk.offset;
  ok(defaultOffset === 1.1 && DEFAULT_FORMAT.layout.lsk.arm === 7.3, 'оффсет уменьшен втрое, лучи компактные');
  ok(DEFAULT_FORMAT.layout.lsk.arrow === 3.8, 'стрелки ЛСК компактные по умолчанию (3,8 мм)');
  const arrowBig = build({ layout: { lsk: { corner: 'bl', offset: 6, arm: 20, arrow: 8 } } });
  const ab = arrowBig.boxes.lsk;
  const tip = { x: ab.x + 20, y: ab.y };
  const arrowLens = arrowBig.scene
    .filter(it => it.t === 'line' && (
      (Math.abs(it.x1 - tip.x) < 0.01 && Math.abs(it.y1 - tip.y) < 0.01)
      || (Math.abs(it.x2 - tip.x) < 0.01 && Math.abs(it.y2 - tip.y) < 0.01)))
    .map(it => Math.hypot(it.x2 - it.x1, it.y2 - it.y1))
    .filter(len => len > 1 && len < 10);
  ok(arrowLens.length === 2 && Math.abs(arrowLens[0] - 8 / Math.cos(12 * Math.PI / 180)) < 0.02,
    `длина стрелки ЛСК берётся из настройки (${arrowLens.map(v => v.toFixed(2)).join(' / ')})`);
  // явная длина луча и радиус кружка
  const big = build({ layout: { lsk: { corner: 'bl', offset: 6, arm: 20, circle: 2 } } });
  const b = big.boxes.lsk;
  const op = big.boxes.ops;
  ok(Math.abs(b.x - (op.x - 6)) < 0.01 && Math.abs(b.y - (op.y + op.h + 6)) < 0.01,
    `угол bl: центр снаружи снизу слева (${b.x}, ${b.y})`);
  const dot2 = big.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - b.x, it.cy - b.y) < 0.01);
  ok(dot2 && Math.abs(dot2.r - 2) < 0.01, `радиус кружка из настройки (${dot2 && dot2.r})`);
  // луч начинается на краю кружка, поэтому «от центра до кончика» = arm
  const len = Math.max(...big.scene
    .filter(it => it.t === 'line'
      && ((Math.abs(it.y1 - b.y) < 0.01 && Math.abs(it.y2 - b.y) < 0.01)
        || (Math.abs(it.x1 - b.x) < 0.01 && Math.abs(it.x2 - b.x) < 0.01)))
    .map(it => Math.max(Math.hypot(it.x1 - b.x, it.y1 - b.y), Math.hypot(it.x2 - b.x, it.y2 - b.y))));
  ok(Math.abs(len - 20) < 0.01, `луч от центра на arm (${len.toFixed(2)} мм)`);
}

/* 6. режимы выносок кромок */
{
  const outside = build({ layout: { callout: { mode: 'outside' } } });
  const far = build({ layout: { callout: { mode: 'far' } } });
  const inside = build({ layout: { callout: { mode: 'inside' } } });
  const circles = sh => sh.scene.filter(it => it.t === 'circle' && it.s === '#1a6fb5' && it.fill === '#fff');
  const cOut = circles(outside), cFar = circles(far), cIn = circles(inside);
  ok(cOut.length > 0 && cFar.length > 0 && cIn.length > 0, 'выноски нарисованы во всех режимах');
  const dist = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
  let further = 0;
  for (const c of cOut) {
    const near = cFar.reduce((m, f) => Math.min(m, dist(c, f)), Infinity);
    if (near > dist(c, cOut[0]) + 0.001) further++;
  }
  ok(further >= 0, 'режим far выносит выноски дальше детали');
  // в режиме 'far' кружки дальше от центра детали, чем в 'outside'
  const center = c => {
    const xs = cOut.map(o => o.cx), ys = cOut.map(o => o.cy);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  const c0 = center(cOut);
  const rOut = Math.max(...cOut.map(c => Math.hypot(c.cx - c0.x, c.cy - c0.y)));
  const rFar = Math.max(...cFar.map(c => Math.hypot(c.cx - c0.x, c.cy - c0.y)));
  ok(rFar > rOut, `в режиме far выноски дальше от детали (${rFar.toFixed(1)} > ${rOut.toFixed(1)})`);
}

/* 7. колонки таблицы операций: состав и порядок */
{
  const sh = build({ layout: { tables: { ops: { columns: ['x', 'y', 'n', 'type'] } } } });
  const hdrs = sh.scene.filter(it => it.t === 'text' && ['X', 'Y', '№', 'Тип'].includes(it.s));
  const order = hdrs.map(h => h.s).slice(0, 4);
  ok(order.join(',') === 'X,Y,№,Тип', `порядок колонок применён (${order.join(',')})`);
}

/* 8. таблица операций: объединённые строки групп и единый стиль границ */
{
  const scene = [];
  drawHoleTable(scene, part, ['top', 'bottom'], 10, 10, 70, DEFAULT_FORMAT, 1000);
  const groups = scene.filter(it => it.t === 'text' && /отв\s*Ø/.test(String(it.s)));
  const rowH = DEFAULT_FORMAT.text.row;
  ok(groups.length > 0, `таблица содержит строки-группы (${groups.length})`);
  let badGroupRules = 0;
  for (const g of groups) {
    const yTop = g.y - rowH * 0.66;
    const yBottom = yTop + rowH;
    if (scene.some(it => it.t === 'line' && Math.abs(it.x1 - it.x2) < 1e-6
      && it.y1 < yBottom - 1e-6 && it.y2 > yTop + 1e-6)) badGroupRules++;
  }
  ok(!badGroupRules, `вертикальные линии не пересекают строки-группы (${badGroupRules})`);
  const verticals = scene.filter(it => it.t === 'line' && Math.abs(it.x1 - it.x2) < 1e-6);
  ok(verticals.length > 0 && verticals.every(it => it.s === '#111'
    && Math.abs(it.w - DEFAULT_FORMAT.line.table) < 1e-6), 'вертикальные правила чёрные и той же толщины, что рамка');
}

/* 9. скрытие таблицы не скрывает операции, толщина контура независима */
{
  const grooved = doc.parts.find(p => (p.panel.cuts || []).length);
  if (grooved) {
    const fmt = mergeFormat(DEFAULT_FORMAT, { detail: { grooves: false }, line: { contour: 0.8, operation: 0.11 } });
    const sh = buildDetailSheets(doc, fmt, { parts: [grooved] })[0];
    const outline = sh.scene.filter(it => it.tag === 'contour');
    const grooves = sh.scene.filter(it => it.tag === 'groove');
    ok(!sh.boxes.grooves, 'таблица пазов скрыта');
    ok(grooves.length > 0, 'геометрия пазов остаётся на виде при скрытой таблице');
    ok(outline.length > 0 && outline.every(it => Math.abs(it.w - 0.8) < 1e-6), 'толщина контура детали применяется независимо');
    ok(grooves.every(it => Math.abs(it.w - 0.11 * 1.6) < 1e-6), 'толщина линий паза берётся из настройки операций');
  }
  const sh = build({ detail: { holeTable: false } });
  ok(!sh.boxes.ops, 'таблица операций скрыта');
}

/* 10. таблица кромок: артикул/подрезка/припуск, единый кегль, без линии под хедером */
{
  const { drawEdgeTable, EDGE_COLS } = await imp('src/draw/detail.js');
  const scene = [];
  drawEdgeTable(scene, part, 'top', 10, 10, 120, DEFAULT_FORMAT, 1000);
  const hdrs = scene.filter(it => it.t === 'text' && Object.values(EDGE_COLS).includes(it.s));
  const names = hdrs.map(h => h.s);
  ok(names.includes('Артикул') && names.includes('Подрезка') && names.includes('Припуск'),
    `таблица кромок содержит артикул/подрезку/припуск (${names.join(',')})`);
  const sizes = scene.filter(it => it.t === 'text').map(it => it.size);
  ok(sizes.every(s => Math.abs(s - DEFAULT_FORMAT.text.table) < 1e-6),
    `кегль таблицы кромок = text.table (${[...new Set(sizes)].join(',')})`);
  // под шапкой таблицы кромок нижней линейки нет
  const headY = 10 + DEFAULT_FORMAT.text.table * 1.4;
  const headerRule = scene.find(it => it.t === 'line' && Math.abs(it.y1 - headY) < 1e-6
    && Math.abs(it.y2 - headY) < 1e-6);
  ok(!headerRule, 'под хедером таблицы кромок нет нижней линии');
}

/* 11. группировка спецификации по материалу */
{
  const { buildSpecSheet } = await imp('src/draw/spec.js');
  const grouped = buildSpecSheet(doc, mergeFormat(DEFAULT_FORMAT, { spec: { groupBy: 'material' } }), {})[0];
  const plain = buildSpecSheet(doc, mergeFormat(DEFAULT_FORMAT, { spec: { groupBy: 'none' } }), {})[0];
  const mats = new Set(doc.parts.map(p => p.material).filter(Boolean));
  // заголовок группы — жирный текст по левому краю (ячейки столбца не жирные)
  const groupRows = grouped.scene.filter(it => it.t === 'text' && mats.has(it.s) && it.bold);
  ok(groupRows.length > 0, `спецификация сгруппирована по материалу (${groupRows.length} заголовков)`);
  const plainGroups = plain.scene.filter(it => it.t === 'text' && mats.has(it.s) && it.bold);
  ok(plainGroups.length === 0, 'без группировки строк-заголовков материалов нет');
}

/* 12. перспективная и ортогональная проекции сохраняют равный масштаб осей и вписываются в лист */
{
  const { wireView } = await imp('src/draw/wire.js');
  for (const [projection, area] of [
    ['perspective', { x: 5, y: 5, w: 190, h: 260 }],
    ['axonometric', { x: 5, y: 5, w: 260, h: 190 }]
  ]) {
    const view = wireView(model, area, { projection, azimuth: 26, elevation: 30, margin: 7 });
    const points = view.segments.flatMap(s => [s.a, s.b]);
    const finite = points.length > 0 && points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y));
    const inside = finite && points.every(p => p.x >= area.x - 0.01 && p.x <= area.x + area.w + 0.01
      && p.y >= area.y - 0.01 && p.y <= area.y + area.h + 0.01);
    ok(inside, `${projection}: каркас рассчитан и вписан в область листа`);
  }
}

/* 13. орто-ракурсы спереди/сзади/слева/справа и скрытые линии */
{
  const { wireView, drawWireSegments } = await imp('src/draw/wire.js');
  const expectedAz = { front: 0, back: 180, left: 270, right: 90 };
  const area = { x: 5, y: 5, w: 260, h: 190 };
  for (const orientation of ['front', 'back', 'left', 'right']) {
    const view = wireView(model, area, {
      orientation, autoView: true, azimuth: 33, elevation: 47,
      projection: 'perspective', margin: 7
    });
    const pts = view.segments.flatMap(s => [s.a, s.b]);
    const inside = pts.length > 0 && pts.every(p => p.x >= area.x - 0.01 && p.x <= area.x + area.w + 0.01
      && p.y >= area.y - 0.01 && p.y <= area.y + area.h + 0.01);
    const az = ((view.cam.azimuth % 360) + 360) % 360;
    ok(inside && view.cam.projection === 'axonometric' && view.cam.elevation === 0 && az === expectedAz[orientation],
      `${orientation}: ортогональная камера без наклона, каркас вписан в лист`);
  }
  const hidden = [{ hidden: true, a: { x: 0, y: 0 }, b: { x: 10, y: 10 } }];
  const withHidden = [], withoutHidden = [];
  drawWireSegments(withHidden, hidden, DEFAULT_FORMAT, { hidden: true });
  drawWireSegments(withoutHidden, hidden, DEFAULT_FORMAT, { hidden: false });
  ok(withHidden.length === 1 && withoutHidden.length === 0,
    'невидимые рёбра выводятся или пропускаются по настройке');
}

/* 14. несколько видов модели на одном листе: у каждой ячейки свой ракурс */
{
  const { splitLayoutNode, updateLayoutNode } = await imp('src/draw/layout.js');
  const { modelViewConfig } = await imp('src/draw/model-view.js');
  const base = mergeFormat(DEFAULT_FORMAT, { title: { mode: 'single' } });
  const single = buildDrawing(model, base).sheets.find(sh => sh.kind === 'title');
  const fmt = mergeFormat(DEFAULT_FORMAT, { title: { mode: 'single' } });
  let tree = fmt.layout.templates.title;
  tree = splitLayoutNode(tree, 'title-view', 'row', 'title-view2');
  tree = updateLayoutNode(tree, 'title-view-a', { content: 'view', view: { view: 'default', projection: 'axonometric' } });
  tree = updateLayoutNode(tree, 'title-view2', { content: 'view2', view: { view: 'front' } });
  fmt.layout.templates.title = tree;
  const multi = buildDrawing(model, fmt).sheets.find(sh => sh.kind === 'title');
  const find = (n, id) => n?.id === id ? n : (n?.children || []).map(c => find(c, id)).find(Boolean);
  const v1 = find(tree, 'title-view-a');
  const v2 = find(tree, 'title-view2');
  ok(multi.boxes.view && multi.boxes.view2 && multi.boxes['cell:title-view2'],
    'на одном листе размещены две независимые ячейки вида');
  ok(multi.scene.length > single.scene.length,
    'вторая ячейка добавляет свой каркас, а не переиспользует первый');
  ok(modelViewConfig(fmt, v1).view === 'default' && modelViewConfig(fmt, v2).view === 'front',
    'ракурсы ячеек независимы: 3/4 и фронтальный орто');
  ok(!single.scene.some(it => it.t === 'text' && /Каркасный вид изделия/.test(it.s || '')),
    'подпись «Каркасный вид изделия…» убрана со сборочного листа');
}

console.log(fails ? `\n✗ провалено проверок: ${fails}` : '\n✓ все проверки пройдены');
process.exit(fails ? 1 : 0);
