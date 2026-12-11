// export.js — экспорт размещений солвера: DXF по листам и JSON (фаза N3).
//
// DXF листа собирается синтетической панелью: контуры деталей трансформируются
// (правильные повороты 0/90/180/270 вокруг (0,0) нормализованной детали,
// bbox повёрнутого контура — в левый нижний угол размещения, + trim offset
// листа) и отдаются существующему panelToDxf (src/draw/dxf.js, слои CUT/HOLES).
// Отверстия — центры кругов тем же преобразованием; только лицевые (axis
// 'face'): торцевые на плоском листе не нарисовать.

import { panelToDxf } from '../draw/dxf.js';
import { instancePartMap } from './group.js';

const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/** Поворот точки вокруг (0,0): 0/90/180/270 градусов против часовой. */
export function rotatePoint(x, y, rot) {
  const r = ((Number(rot) || 0) % 360 + 360) % 360;
  if (r === 90) return { x: -y, y: x };
  if (r === 180) return { x: -x, y: -y };
  if (r === 270) return { x: y, y: -x };
  return { x: Number(x) || 0, y: Number(y) || 0 };
}

function outerOf(part) {
  const outer = part?.contours?.[0]?.outer;
  if (Array.isArray(outer) && outer.length) return outer;
  const pts = [];
  for (const e of part?.contour?.elems || []) {
    for (const p of [e.p1, e.p2, e.c]) {
      if (p) pts.push([p.x, p.y]);
    }
  }
  return pts;
}

// Сдвиг повёрнутого контура: его bbox-min уходит в (placement + offset).
function shiftOf(part, placement, offset) {
  const rot = placement.rot || 0;
  let minX = Infinity;
  let minY = Infinity;
  for (const [x, y] of outerOf(part)) {
    const p = rotatePoint(x, y, rot);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
  }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; }
  return {
    rot,
    dx: (Number(placement.x) || 0) + (Number(offset?.x) || 0) - minX,
    dy: (Number(placement.y) || 0) + (Number(offset?.y) || 0) - minY,
  };
}

/** Точка детали (нормализованная СК) -> координаты листа. */
export function transformPoint(part, placement, offset, x, y) {
  const { rot, dx, dy } = shiftOf(part, placement, offset || { x: 0, y: 0 });
  const p = rotatePoint(x, y, rot);
  return { x: r3(p.x + dx), y: r3(p.y + dy) };
}

/** Плоский outer детали на листе (для превью). */
export function transformedOuter(part, placement, offset) {
  return outerOf(part).map(([x, y]) => {
    const p = transformPoint(part, placement, offset, x, y);
    return [p.x, p.y];
  });
}

function transformElem(e, rot, dx, dy) {
  const t = (p) => {
    const q = rotatePoint(p.x, p.y, rot);
    return { x: r3(q.x + dx), y: r3(q.y + dy) };
  };
  if (e.t === 'line' && e.p1 && e.p2) return { t: 'line', p1: t(e.p1), p2: t(e.p2) };
  // поворот — собственное преобразование (det +1): направление дуги не меняется
  if (e.t === 'arc' && e.c && e.p1 && e.p2) return { t: 'arc', c: t(e.c), p1: t(e.p1), p2: t(e.p2), r: e.r, dir: e.dir };
  if (e.t === 'circle' && e.c) return { t: 'circle', c: t(e.c), r: e.r };
  return null;
}

/**
 * Синтетическая панель детали на листе: контур+лицевые отверстия после
 * поворота/размещения/trim. offset по умолчанию — ноль листа.
 */
export function placementPanel(part, placement, offset) {
  const { rot, dx, dy } = shiftOf(part, placement, offset || { x: 0, y: 0 });
  const elems = ((part.contour && part.contour.elems) || [])
    .map((e) => transformElem(e, rot, dx, dy))
    .filter(Boolean);
  const holes = (part.holes || [])
    .filter((h) => !h.axis || h.axis === 'face')
    .map((h) => {
      const q = rotatePoint(h.x, h.y, rot);
      return { x: r3(q.x + dx), y: r3(q.y + dy), r: Number(h.r) > 0 ? Number(h.r) : (Number(h.d) || 0) / 2 };
    })
    .filter((h) => h.r > 0);
  return { contour: { elems }, holes };
}

/**
 * DXF одного листа: все детали листа одной синтетической панелью.
 * partByInstanceId — Map (instancePartMap) или объект instanceId -> деталь.
 */
export function sheetToDxf(sheet, partByInstanceId) {
  const offset = sheet.offset || { x: 0, y: 0 };
  const elems = [];
  const holes = [];
  for (const pl of sheet.placements || []) {
    const part = partByInstanceId instanceof Map
      ? partByInstanceId.get(pl.instanceId)
      : partByInstanceId?.[pl.instanceId];
    if (!part) continue;
    const panel = placementPanel(part, pl, offset);
    elems.push(...panel.contour.elems);
    holes.push(...panel.holes);
  }
  return panelToDxf({ contour: { elems }, holes });
}

/** DXF всех листов: [{name, sheet, dxf}]. */
export function sheetDxfFiles(result, groups) {
  const index = instancePartMap(groups);
  return (result?.sheets || []).map((sheet, i) => ({
    name: `nesting-sheet-${sheet.sheetNo || i + 1}.dxf`,
    sheet,
    dxf: sheetToDxf(sheet, index),
  }));
}

/** JSON размещений: солвер как есть + группы с параметрами материала. */
export function nestingResultJson(result, groups) {
  return {
    version: 1,
    units: 'mm',
    groups: (groups || []).map((g) => ({
      key: g.key,
      params: g.params,
      qty: g.qty,
      blankArea: g.blankArea,
      parts: (g.parts || []).map((p) => ({
        part_id: p.part_id, pos: p.pos ?? null, name: p.name || '', qty: p.qty,
      })),
    })),
    sheets: result?.sheets || [],
    unplaced: result?.unplaced || [],
  };
}
