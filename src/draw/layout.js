// layout.js — Flex-дерево ячеек листа и вычисление их прямоугольников.
// Узел-контейнер: { id, direction: 'row'|'column', gap, children }.
// Лист-ячейка: { id, content, flex, priority, fit, alignX, alignY, grow }.

export const LAYOUT_CONTENTS = {
  detail: [
    ['header', 'Шапка листа'], ['view', 'Чертёж детали'], ['edges', 'Таблица кромок'],
    ['ops', 'Таблица отверстий'], ['grooves', 'Таблица пазов'], ['footer', 'Штамп детали'],
    ['scene', 'Свободная область']
  ],
  overview: [
    ['header', 'Шапка листа'], ['view', 'Общий вид'],
    ['view2', 'Вид модели 2'], ['view3', 'Вид модели 3'], ['view4', 'Вид модели 4'],
    ['blocks', 'Таблица блоков'], ['footer', 'Штамп'], ['scene', 'Свободная область']
  ],
  assembly: [
    ['header', 'Шапка листа'], ['view', 'Вид модели блока'],
    ['view2', 'Вид модели 2'], ['view3', 'Вид модели 3'], ['view4', 'Вид модели 4'],
    ['positions', 'Таблица позиций'], ['footer', 'Штамп'], ['scene', 'Свободная область']
  ],
  title: [
    ['header', 'Шапка листа'], ['view', 'Вид модели изделия'],
    ['view2', 'Вид модели 2'], ['view3', 'Вид модели 3'], ['view4', 'Вид модели 4'],
    ['positions', 'Таблица позиций'], ['footer', 'Штамп'], ['scene', 'Свободная область']
  ],
  spec: [
    ['header', 'Шапка листа'],
    ['spec', 'Спецификация на панели'],
    ['specProfiles', 'Спецификация на профили'],
    ['specHardware', 'Спецификация на фурнитуру и покупные изделия'],
    ['footer', 'Штамп'], ['scene', 'Свободная область']
  ]
};

export const DEFAULT_LAYOUT_TEMPLATES = {
  detail: {
    id: 'detail-root', direction: 'column', gap: 2, children: [
      { id: 'detail-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
      { id: 'detail-body', direction: 'row', gap: 2, flex: 1, children: [
        { id: 'detail-left', direction: 'column', gap: 2, flex: 1, children: [
          { id: 'detail-view', content: 'view', flex: 1, alignX: 'center', alignY: 'center', grow: 'center' },
          { id: 'detail-edges', content: 'edges', flex: 0, alignX: 'start', alignY: 'end', grow: 'start' }
        ] },
        { id: 'detail-right', direction: 'column', gap: 2, flex: 0, children: [
          { id: 'detail-ops', content: 'ops', flex: 0, alignX: 'start', alignY: 'start', grow: 'end' },
          { id: 'detail-grooves', content: 'grooves', flex: 0, alignX: 'start', alignY: 'start', grow: 'end' }
        ] }
      ] },
      { id: 'detail-footer', content: 'footer', flex: 0, alignX: 'start', alignY: 'center' }
    ]
  },
  overview: { id: 'overview-root', direction: 'column', gap: 2, children: [
    { id: 'overview-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'overview-body', direction: 'row', gap: 2, flex: 1, children: [
      { id: 'overview-view', content: 'view', flex: 1, priority: 3, fit: 'contain', alignX: 'center', alignY: 'center' },
      { id: 'overview-blocks', content: 'blocks', flex: 0, fit: 'intrinsic', alignX: 'end', alignY: 'start' }
    ] }
  ] },
  assembly: { id: 'assembly-root', direction: 'column', gap: 2, children: [
    { id: 'assembly-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'assembly-body', direction: 'row', gap: 2, flex: 1, children: [
      { id: 'assembly-view', content: 'view', flex: 1, priority: 3, fit: 'contain', alignX: 'center', alignY: 'center' },
      // Positions get a flex share (not a content-hugging cell) so their
      // alignment inside the cell is actually visible and adjustable.
      { id: 'assembly-positions', content: 'positions', flex: 1, priority: 2, fit: 'intrinsic', alignX: 'end', alignY: 'start' }
    ] }
  ] },
  title: { id: 'title-root', direction: 'column', gap: 2, children: [
    { id: 'title-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'title-body', direction: 'row', gap: 2, flex: 1, children: [
      { id: 'title-view', content: 'view', flex: 1, priority: 3, fit: 'contain', alignX: 'center', alignY: 'center' },
      { id: 'title-positions', content: 'positions', flex: 1, priority: 2, fit: 'intrinsic', alignX: 'end', alignY: 'start' }
    ] }
  ] },
  spec: { id: 'spec-root', direction: 'column', gap: 2, children: [
    { id: 'spec-header', content: 'header', flex: 0, alignX: 'start', alignY: 'center' },
    { id: 'spec', content: 'spec', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' },
    { id: 'spec-profiles', content: 'specProfiles', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' },
    { id: 'spec-hardware', content: 'specHardware', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' }
  ] }
};

/**
 * Старый сохранённый шаблон спецификации знал только одну ячейку `spec`.
 * Добавляем две самостоятельные ячейки (профили, фурнитура) один раз, сохраняя
 * размеры и положение уже настроенной пользователем таблицы панелей.
 */
/** Лист — это узел без children или с пустым массивом (так лист сериализуется). */
function layoutLeaf(node) {
  return !node || !Array.isArray(node.children) || node.children.length === 0;
}

function migrateSpecTemplate(tree) {
  if (!tree || !Array.isArray(tree.children)) return tree;
  const contents = new Set();
  // Лист сериализуется с пустым children — это ячейка, а не контейнер.
  const collect = node => {
    if (!layoutLeaf(node)) node.children.forEach(collect);
    else if (node.content) contents.add(node.content);
  };
  collect(tree);
  if (!contents.has('spec')) return tree;
  const missing = [];
  if (!contents.has('specProfiles')) {
    missing.push({ id: 'spec-profiles', content: 'specProfiles', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' });
  }
  if (!contents.has('specHardware')) {
    missing.push({ id: 'spec-hardware', content: 'specHardware', flex: 0, priority: 1, fit: 'intrinsic', alignX: 'start', alignY: 'start' });
  }
  if (!missing.length) return tree;
  let inserted = false;
  const addAfter = node => {
    if (!Array.isArray(node.children)) return node;
    const children = node.children.map(addAfter);
    if (inserted) return { ...node, children };
    const index = children.findIndex(child => layoutLeaf(child) && child.content === 'spec');
    if (index < 0) return { ...node, children };
    // Ставим недостающие ячейки после последней уже существующей spec-ячейки,
    // чтобы не переставлять профили и фурнитуру, если одна из них уже была.
    let at = index;
    while (at + 1 < children.length) {
      const next = children[at + 1];
      if (!layoutLeaf(next) || !['specProfiles', 'specHardware'].includes(next.content)) break;
      at++;
    }
    children.splice(at + 1, 0, ...missing.map(item => ({ ...item })));
    inserted = true;
    return { ...node, children };
  };
  return addAfter(tree);
}

const layoutHasLeaves = node => {
  if (!node) return false;
  // A leaf may carry an empty children array (serialized form) — that is still
  // a cell, not a damaged container.
  if (Array.isArray(node.children) && node.children.length) return node.children.every(layoutHasLeaves);
  // Пустой контейнер (есть direction, нет ячеек) — повреждённый шаблон;
  // лист-ячейка может иметь пустой children и остаётся валидной.
  return !node.direction;
};

/**
 * Saved template for a sheet kind. A damaged saved tree (container with no
 * cells) is replaced by the default template, otherwise it would silently
 * hide all sheet content and offer no editable cells.
 */
export function layoutTreeFor(format, kind) {
  const fallback = DEFAULT_LAYOUT_TEMPLATES[kind];
  let stored = format?.layout?.templates?.[kind];
  if (kind === 'spec' && format?.layout && !format.layout.specCellsMigrated) {
    if (layoutHasLeaves(stored)) {
      const migrated = migrateSpecTemplate(stored);
      if (migrated !== stored) {
        stored = migrated;
        // Пишем миграцию в формат: следующее сохранение запомнит её, и ручное
        // удаление ячеек пользователем уже не будет отменяться при загрузке.
        if (format.layout.templates) format.layout.templates[kind] = cloneLayout(migrated);
      }
    }
    // Маркер отделяет старую неполную компоновку от осознанно удалённой
    // пользователем ячейки: без него недостающая ячейка добавлялась бы снова.
    format.layout.specCellsMigrated = true;
  }
  if (!fallback) return stored ? normalizeLayoutTree(stored, { id: `${kind}-root`, content: null }) : null;
  return normalizeLayoutTree(layoutHasLeaves(stored) ? stored : fallback, fallback);
}

export function cloneLayout(value) {
  if (Array.isArray(value)) return value.map(cloneLayout);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cloneLayout(v)]));
  return value;
}

export function pruneLayoutTree(tree, intrinsic) {
  if (layoutLeaf(tree)) {
    const content = tree?.content;
    if (content == null || ['header', 'footer', 'view', 'scene'].includes(content)) return tree;
    // Дополнительные виды модели всегда остаются в раскладке, как и первый.
    if (/^view[2-9]\d*$/.test(String(content))) return tree;
    const size = intrinsic[content];
    return size && (size.w > 0 || size.h > 0) ? tree : null;
  }
  const children = tree.children.map(child => pruneLayoutTree(child, intrinsic)).filter(Boolean);
  if (!children.length && tree.children.length) return null;
  return { ...tree, children };
}

export function normalizeLayoutTree(tree, fallback) {
  if (!tree || typeof tree !== 'object') return cloneLayout(fallback);
  if (Array.isArray(tree.children) && tree.children.length) {
    const children = tree.children.map((child, i) => normalizeLayoutTree(child, { id: `${tree.id || 'cell'}-${i}`, content: 'scene' }));
    return { ...tree, direction: tree.direction === 'column' ? 'column' : 'row', gap: Math.max(0, Number(tree.gap) || 0), children };
  }
  // Пустой children — сериализованный лист, а не контейнер: убираем его,
  // иначе нижележащий код принимает ячейку за контейнер и теряет её.
  const { children: _emptyChildren, ...leaf } = tree;
  // 'cover' (non-uniform stretch) distorted drawings and let text escape its
  // cell; treat any saved value as proportional fitting.
  const fit = leaf.fit === 'intrinsic' ? 'intrinsic' : 'contain';
  return { ...leaf, content: leaf.content == null || leaf.content === '' ? null : String(leaf.content), flex: Math.max(0, Number(leaf.flex) || 0), priority: Math.max(0, Number(leaf.priority ?? 1) || 0), fit };
}

/**
 * Раскладывает дерево ячеек внутри area. intrinsic[content] = {w,h};
 * ячейки с flex получают свободное место, остальные — натуральный размер.
 */
export function layoutFlexTree(tree, area, intrinsic = {}) {
  const boxes = {};
  const natural = node => {
    if (layoutLeaf(node)) return intrinsic[node.content] || { w: 0, h: 0 };
    const children = node.children.map(natural);
    const gap = Math.max(0, Number(node.gap) || 0);
    if (node.direction === 'column') return {
      w: Math.max(0, ...children.map(v => v.w)),
      h: children.reduce((s, v, i) => s + ((Number(node.children[i].flex) || 0) > 0 ? 0 : v.h), 0) + gap * Math.max(0, children.length - 1)
    };
    return {
      w: children.reduce((s, v, i) => s + ((Number(node.children[i].flex) || 0) > 0 ? 0 : v.w), 0) + gap * Math.max(0, children.length - 1),
      h: Math.max(0, ...children.map(v => v.h))
    };
  };
  const place = (node, box) => {
    if (!Array.isArray(node.children) || !node.children.length) {
      const margin = normalizeCellMargin(node.margin);
      const cell = { ...box, cellId: node.id, content: node.content ?? null, alignX: node.alignX || 'start', alignY: node.alignY || 'start', grow: node.grow || 'center', fit: node.fit || 'contain', margin, flex: Math.max(0, Number(node.flex) || 0), priority: Math.max(0, Number(node.priority ?? 1)) };
      if (node.content) boxes[node.content] = cell;
      boxes[`cell:${node.id}`] = cell;
      return;
    }
    const horizontal = node.direction !== 'column';
    const axis = horizontal ? 'w' : 'h';
    const cross = horizontal ? 'h' : 'w';
    const gap = Math.max(0, Number(node.gap) || 0);
    const available = Math.max(0, box[axis] - gap * Math.max(0, node.children.length - 1));
    const fixed = node.children.map(child => {
      const size = natural(child)[axis] || 0;
      return Math.max(0, Number(child.basis) || size);
    });
    const flexTotal = node.children.reduce((sum, child) => sum + Math.max(0, Number(child.flex) || 0) * Math.max(0, Number(child.priority ?? 1)), 0);
    const fixedTotal = node.children.reduce((sum, child, i) => sum + ((Number(child.flex) || 0) > 0 ? 0 : fixed[i]), 0);
    const free = Math.max(0, available - fixedTotal);
    // Если в контейнере есть flex-ячейка, дефицит места забирает она, а
    // фиксированные ячейки сохраняют натуральный размер (шрифт таблиц не
    // сжимается). Уменьшать фиксированные имеет смысл только в чисто
    // фиксированном контейнере.
    const overflowScale = flexTotal === 0 && fixedTotal > available && fixedTotal > 0 ? available / fixedTotal : 1;
    let cursor = box[horizontal ? 'x' : 'y'];
    node.children.forEach((child, i) => {
      const isFlex = (Number(child.flex) || 0) > 0;
      const weight = Math.max(0, Number(child.flex) || 0) * Math.max(0, Number(child.priority ?? 1));
      const size = isFlex ? (flexTotal ? free * weight / flexTotal : 0) : fixed[i] * overflowScale;
      const childBox = horizontal
        ? { x: cursor, y: box.y, w: size, h: box.h }
        : { x: box.x, y: cursor, w: box.w, h: size };
      place(child, childBox);
      cursor += size + gap;
    });
  };
  place(tree, area);
  return boxes;
}

export function normalizeCellMargin(value) {
  if (Number.isFinite(Number(value))) {
    const n = Math.max(0, Number(value));
    return { top: n, right: n, bottom: n, left: n };
  }
  const margin = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(['top', 'right', 'bottom', 'left'].map(side => [side, Math.max(0, Number(margin[side]) || 0)]));
}

export function insetLayoutCell(cell) {
  if (!cell) return null;
  const m = normalizeCellMargin(cell.margin);
  return { ...cell, x: cell.x + m.left, y: cell.y + m.top,
    w: Math.max(0, cell.w - m.left - m.right), h: Math.max(0, cell.h - m.top - m.bottom) };
}

/** Fit and align an existing scene range into a flex cell without changing draw order. */
export function fitSceneRange(scene, start, end, source, rawCell) {
  const cell = insetLayoutCell(rawCell);
  if (!cell || !source || source.w <= 0 || source.h <= 0 || cell.w <= 0 || cell.h <= 0) return;
  const sx = cell.w / Math.max(1e-6, source.w), sy = cell.h / Math.max(1e-6, source.h);
  const scale = rawCell.fit === 'intrinsic' ? Math.min(1, sx, sy) : Math.min(sx, sy);
  const fx = scale, fy = scale;
  const w = source.w * fx, h = source.h * fy;
  const dx = cell.x + (rawCell.alignX === 'end' ? cell.w - w : rawCell.alignX === 'center' ? (cell.w - w) / 2 : 0) - source.x * fx;
  const dy = cell.y + (rawCell.alignY === 'end' ? cell.h - h : rawCell.alignY === 'center' ? (cell.h - h) / 2 : 0) - source.y * fy;
  const fs = Math.sqrt(Math.abs(fx * fy));
  for (let i = start; i < end; i++) {
    const item = scene[i];
    if (Number.isFinite(item.x)) item.x = item.x * fx + dx;
    if (Number.isFinite(item.x1)) item.x1 = item.x1 * fx + dx;
    if (Number.isFinite(item.x2)) item.x2 = item.x2 * fx + dx;
    if (Number.isFinite(item.cx)) item.cx = item.cx * fx + dx;
    if (Number.isFinite(item.y)) item.y = item.y * fy + dy;
    if (Number.isFinite(item.y1)) item.y1 = item.y1 * fy + dy;
    if (Number.isFinite(item.y2)) item.y2 = item.y2 * fy + dy;
    if (Number.isFinite(item.cy)) item.cy = item.cy * fy + dy;
    if (Number.isFinite(item.w)) item.w *= fx;
    if (Number.isFinite(item.h)) item.h *= fy;
    if (Number.isFinite(item.r)) item.r *= fs;
    if (Number.isFinite(item.size)) item.size *= fs;
    if (Number.isFinite(item.lw)) item.lw *= fs;
    if (Number.isFinite(item.strokeWidth)) item.strokeWidth *= fs;
    if (Array.isArray(item.pts)) item.pts = item.pts.map(p => ({ ...p, x: p.x * fx + dx, y: p.y * fy + dy }));
    for (const key of ['p0', 'c1', 'c2', 'p']) {
      if (item[key]) item[key] = { ...item[key], x: item[key].x * fx + dx, y: item[key].y * fy + dy };
    }
  }
}

/** Контент модели: первый вид и дополнительные view2…view4. */
export function isModelViewContent(kind, content) {
  if (!['overview', 'assembly', 'title'].includes(kind)) return false;
  const value = String(content || '');
  return value === 'view' || /^view[2-9]\d*$/.test(value);
}

/** Ячейки flex-дерева без изменения сцены — для раскладки нескольких видов. */
export function layoutCellsFor(kind, format, intrinsic, area) {
  const fallback = DEFAULT_LAYOUT_TEMPLATES[kind];
  if (!fallback) return {};
  const tree = layoutTreeFor(format, kind);
  const visible = pruneLayoutTree(tree, intrinsic) || normalizeLayoutTree(fallback, fallback);
  return layoutFlexTree(visible, area, intrinsic);
}

export function applyLayoutTemplate(scene, boxes, kind, format, ranges, area, opts = {}) {
  const fallback = DEFAULT_LAYOUT_TEMPLATES[kind];
  if (!fallback) return boxes;
  let tree = layoutTreeFor(format, kind);
  const intrinsic = Object.fromEntries(ranges.filter(range => range.visible !== false).map(range => [range.content, range.source]));
  intrinsic.header = { w: 0, h: format.header?.enabled ? Math.max(0, Number(format.header.height) || 0) : 0 };
  intrinsic.footer = { w: 0, h: format.titleBlock?.enabled ? Math.max(0, Number(format.titleBlock.height) || 0) : 0 };
  const spec = kind === 'spec';
  // Спецификация — документный поток: панели, профили и фурнитура идут
  // вплотную друг за другом, высота ячейки равна её содержимому. Flex здесь
  // растянул бы ячейку на свободное место листа и оставил пустоту посреди
  // таблиц. Пустые ячейки (например, оставшиеся после разделения) в потоке
  // не участвуют, иначе между таблицами появляется пустая полоса.
  if (spec) {
    const flow = node => {
      if (!node || typeof node !== 'object') return null;
      if (layoutLeaf(node)) {
        if (!node.content) return null;
        return ['spec', 'specProfiles', 'specHardware'].includes(node.content)
          ? { ...node, flex: 0, basis: 0, fit: 'intrinsic' }
          : node;
      }
      const children = node.children.map(flow).filter(Boolean);
      return children.length ? { ...node, children } : null;
    };
    tree = flow(tree) || normalizeLayoutTree(fallback, fallback);
  }
  // В редакторе пустые профили/фурнитура всё ещё должны открываться в
  // параметрах контента, но только на первом листе спецификации и только
  // если таких строк нет во всей модели. На листах-продолжениях и для
  // реально существующих секций никаких ячеек-заглушек быть не должно.
  const placeholders = new Set(opts.placeholderContents || []);
  if (opts.editor) {
    const naturalH = node => {
      if (layoutLeaf(node)) return intrinsic[node.content]?.h || 0;
      const gap = Math.max(0, Number(node.gap) || 0);
      return node.children.reduce((sum, child) =>
        sum + ((Number(child.flex) || 0) > 0 ? 0 : naturalH(child)), 0)
        + gap * Math.max(0, node.children.length - 1);
    };
    const ensure = node => {
      if (!layoutLeaf(node)) { node.children.forEach(ensure); return; }
      const content = node?.content;
      if (content && (!spec || placeholders.has(content)) && !intrinsic[content]) {
        intrinsic[content] = { w: 40, h: 8 };
        // Заглушка не должна выталкивать реальные таблицы за лист и вызывать
        // их принудительное уменьшение: если 8 мм уже не помещаются, ячейка
        // параметров останется доступной на другом листе/в следующий раз.
        if (spec && naturalH(tree) > area.h + 0.01) delete intrinsic[content];
      }
    };
    ensure(tree);
  }
  const visibleTree = pruneLayoutTree(tree, intrinsic) || normalizeLayoutTree(fallback, fallback);
  const cells = layoutFlexTree(visibleTree, area, intrinsic);
  const hidden = ranges.filter(range => range.visible === false || !cells[range.content]);
  // Content with no assigned flex cell must not remain at its old coordinates
  // underneath the editor overlay. Drop it from the scene so it is genuinely
  // unassigned and can be moved from the content library into another cell.
  for (const range of [...hidden].sort((a, b) => b.start - a.start)) {
    scene.splice(range.start, range.end - range.start);
  }
  for (const range of ranges) {
    const cell = cells[range.content];
    if (!cell || range.visible === false) continue;
    const removedBefore = hidden.reduce((sum, item) => sum + (item.end <= range.start ? item.end - item.start : 0), 0);
    fitSceneRange(scene, range.start - removedBefore, range.end - removedBefore, range.source, cell);
    boxes[range.content] = cell;
  }
  const collect = node => {
    if (!layoutLeaf(node)) node.children.forEach(collect);
    else if (cells[`cell:${node.id}`]) {
      boxes[`cell:${node.id}`] = cells[`cell:${node.id}`];
      if (node.content && cells[node.content]) boxes[node.content] = cells[node.content];
    }
  };
  collect(visibleTree);
  return boxes;
}

export function findLayoutNode(tree, id) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.id === id) return tree;
  for (const child of tree.children || []) {
    const found = findLayoutNode(child, id);
    if (found) return found;
  }
  return null;
}

export function setLayoutContent(tree, id, content) {
  const clear = node => {
    if (layoutLeaf(node)) return node.content === content ? { ...node, content: null } : node;
    return { ...node, children: node.children.map(clear) };
  };
  const place = node => {
    if (node.id === id && layoutLeaf(node)) return { ...node, content: content || null };
    if (layoutLeaf(node)) return node;
    return { ...node, children: node.children.map(place) };
  };
  return place(clear(tree));
}

export function updateLayoutNode(tree, id, update) {
  if (!tree || typeof tree !== 'object') return tree;
  if (tree.id === id) return { ...tree, ...update };
  if (layoutLeaf(tree)) return tree;
  return { ...tree, children: tree.children.map(child => updateLayoutNode(child, id, update)) };
}

export function splitLayoutNode(tree, id, direction, newId) {
  if (!tree || typeof tree !== 'object') return tree;
  if (tree.id === id && layoutLeaf(tree)) {
    const parent = { id, direction: direction === 'column' ? 'column' : 'row', gap: 2, flex: Math.max(0.01, Number(tree.flex) || 1), priority: Number(tree.priority ?? 1), basis: 0 };
    const original = { ...tree, id: `${id}-a`, flex: 1, basis: 0 };
    const sibling = { id: newId, content: null, flex: 1, basis: 0, priority: 1, fit: 'contain', alignX: 'center', alignY: 'center', grow: 'center' };
    return { ...parent, children: [original, sibling] };
  }
  if (layoutLeaf(tree)) return tree;
  return { ...tree, children: tree.children.map(child => splitLayoutNode(child, id, direction, newId)) };
}

export function removeLayoutNode(tree, id) {
  // Лист (в том числе сериализованный с пустым children) не контейнер:
  // иначе рекурсия заменила бы его пустой ячейкой и потеряла контент.
  if (!tree || layoutLeaf(tree)) return tree;
  const children = tree.children.filter(child => child.id !== id).map(child => removeLayoutNode(child, id));
  // Removing the last cell leaves an intentionally empty leaf (content null),
  // not a damaged container: content stays unassigned instead of reappearing.
  if (!children.length) return { id: tree.id, content: null, flex: Math.max(0.01, Number(tree.flex) || 1), priority: Number(tree.priority ?? 1), basis: 0, fit: 'contain', alignX: 'start', alignY: 'start' };
  return { ...tree, children };
}

export function appendLayoutNode(tree, parentId, child) {
  if (!tree || typeof tree !== 'object') return tree;
  if (tree.id === parentId) {
    const parent = layoutLeaf(tree) ? { ...tree, direction: 'row', gap: 2, children: [] } : tree;
    return { ...parent, children: [...parent.children, cloneLayout(child)] };
  }
  if (layoutLeaf(tree)) return tree;
  return { ...tree, children: tree.children.map(node => appendLayoutNode(node, parentId, child)) };
}
