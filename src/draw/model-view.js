// model-view.js — вид модели в ячейке листа: общие настройки + переопределения
// конкретной ячейки. Одна ячейка может быть аксонометрией, другая — фронтальным
// орто-видом; параметры хранятся в node.view и не меняют соседние виды.

import { layoutCellsFor, layoutTreeFor, isModelViewContent } from './layout.js';
import { wireView, drawWireSegments, drawWireOps, drawWireDims } from './wire.js';

const VIEW_KEYS = ['view', 'projection', 'hiddenLines', 'fitMode', 'stretch', 'autoView', 'azimuth', 'elevation', 'fov'];

/** Настройки вида для ячейки: значения ячейки важнее общих title.*. */
export function modelViewConfig(format, node = null) {
  const base = format?.title || {};
  const local = node?.view && typeof node.view === 'object' ? node.view : {};
  return {
    view: local.view ?? base.view ?? 'default',
    projection: local.projection ?? base.projection ?? 'perspective',
    hiddenLines: local.hiddenLines ?? base.hiddenLines ?? true,
    fitMode: local.fitMode ?? base.fitMode ?? 'contain',
    stretch: local.stretch ?? base.stretch ?? 1,
    autoView: local.autoView ?? base.autoView ?? false,
    azimuth: local.azimuth ?? base.azimuth ?? 26,
    elevation: local.elevation ?? base.elevation ?? 30,
    fov: local.fov ?? base.fov ?? 26,
    margin: local.margin ?? 7
  };
}

/** Листовые узлы-виды в порядке обхода дерева. */
export function modelViewNodes(format, kind) {
  const tree = layoutTreeFor(format, kind);
  const out = [];
  const walk = node => {
    if (!node) return;
    if (Array.isArray(node.children)) node.children.forEach(walk);
    else if (isModelViewContent(kind, node.content)) out.push(node);
  };
  walk(tree);
  return out;
}

/**
 * Ячейки для всех видов листа. Источник каждого вида — его собственная ячейка,
 * поэтому при разделении листа фронтальный и объёмный виды не сжимаются в
 * общую широкую область.
 */
export function modelViewCells(format, kind, intrinsic, area) {
  const nodes = modelViewNodes(format, kind);
  if (!nodes.length) return [];
  const seeded = { ...intrinsic };
  for (const node of nodes) seeded[node.content] ||= { w: area.w / 2, h: area.h / 2 };
  const cells = layoutCellsFor(kind, format, seeded, area);
  return nodes.map(node => ({
    node,
    cfg: modelViewConfig(format, node),
    cell: cells[`cell:${node.id}`] || cells[node.content] || null
  }));
}

/** Рисует каркас, операции и размеры в подготовленную область. */
export function drawModelView(scene, model, area, format, node, opts = {}) {
  const cfg = opts.cfg || modelViewConfig(format, node);
  const wire = model ? wireView(model, area, {
    azimuth: cfg.azimuth, elevation: cfg.elevation,
    orientation: cfg.view, projection: cfg.projection, fov: cfg.fov,
    autoView: cfg.autoView, fitMode: cfg.fitMode, stretch: cfg.stretch,
    margin: cfg.margin, brepMeshes: opts.brepMeshes, subtree: opts.subtree
  }) : null;
  if (wire?.segments?.length) {
    drawWireSegments(scene, wire.segments, format, { hidden: cfg.hiddenLines !== false });
    if (opts.ops !== false) drawWireOps(scene, wire.opPolys, format);
    if (opts.dims !== false) drawWireDims(scene, wire.dimPolys, format);
  }
  return { wire, cfg };
}

export function modelViewNote(cfg, subject = 'изделия') {
  const hidden = cfg.hiddenLines === false ? 'без невидимых рёбер' : 'невидимые рёбра — светло-серым';
  return `Каркасный вид ${subject}; ${hidden}`;
}

export { VIEW_KEYS };
