// export.js — экспорт размещений солвера: DXF по листам и JSON (фаза N3).
//
// DXF листа собирается синтетической панелью: контуры деталей трансформируются
// (произвольный угол вокруг (0,0) нормализованной детали, mirror — отражение
// о вертикальную ось bbox детали; привязка размещения — см. placementTransform)
// и отдаются существующему panelToDxf (src/draw/dxf.js, слои CUT/HOLES).
// Отверстия — центры кругов тем же преобразованием; только лицевые (axis
// 'face'): торцевые на плоском листе не нарисовать.

import { panelToDxf } from '../draw/dxf.js';
import { instancePartMap } from './group.js';

const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/**
 * Поворот точки вокруг (0,0), градусы против часовой — произвольный угол
 * (серверный sparrow). Кратные 90° сохранены точными целочисленными ветками,
 * чтобы браузерный экспорт не получил float-шум (cos(90°) ≈ 6e-17).
 */
export function rotatePoint(x, y, rot) {
  const r = ((Number(rot) || 0) % 360 + 360) % 360;
  const px = Number(x) || 0;
  const py = Number(y) || 0;
  if (r === 0) return { x: px, y: py };
  if (r === 90) return { x: -py, y: px };
  if (r === 180) return { x: -px, y: -py };
  if (r === 270) return { x: py, y: -px };
  const rad = (r * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: px * c - py * s, y: px * s + py * c };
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

// Placement: браузерный солвер — {x,y,w,h,rot}, (x,y) = bbox-min повёрнутого
// контура в usable-СК (сдвиг на trim — offset листа). Серверный sparrow —
// {x,y,rotation,mirror,anchor:'origin'}: поворот/CCW вокруг origin детали
// ((0,0) нормализованной СК), затем сдвиг на (x,y) как есть, offset листа 0
// (trim уже внутри серверных координат). Семантику выбирает placement.anchor.
function placementTransform(part, placement, offset) {
  const rot = Number(placement?.rot ?? placement?.rotation ?? 0) || 0;
  const mirror = placement?.mirror === true || placement?.mirror === 1 || placement?.mirror === '1';
  const pts = outerOf(part);
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  if (!Number.isFinite(minX)) { minX = 0; maxX = 0; }
  // mirror — отражение о вертикальную ось bbox детали (как mirror_points
  // в wm-nesting): x' = minX+maxX-x, bbox детали не меняется.
  const mx = minX + maxX;
  const raw = (x, y) => rotatePoint(mirror ? mx - x : x, y, rot);
  let rMinX = Infinity;
  let rMinY = Infinity;
  for (const [x, y] of pts) {
    const p = raw(x, y);
    if (p.x < rMinX) rMinX = p.x;
    if (p.y < rMinY) rMinY = p.y;
  }
  if (!Number.isFinite(rMinX)) { rMinX = 0; rMinY = 0; }
  const anchorOrigin = placement?.anchor === 'origin';
  const dx = (Number(placement?.x) || 0) + (Number(offset?.x) || 0) - (anchorOrigin ? 0 : rMinX);
  const dy = (Number(placement?.y) || 0) + (Number(offset?.y) || 0) - (anchorOrigin ? 0 : rMinY);
  return {
    rot,
    mirror,
    dx,
    dy,
    apply: (x, y) => {
      const p = raw(x, y);
      return { x: p.x + dx, y: p.y + dy };
    },
  };
}

/** Точка детали (нормализованная СК) -> координаты листа. */
export function transformPoint(part, placement, offset, x, y) {
  const tr = placementTransform(part, placement, offset || { x: 0, y: 0 });
  const p = tr.apply(x, y);
  return { x: r3(p.x), y: r3(p.y) };
}

/** Плоский outer детали на листе (для превью). */
export function transformedOuter(part, placement, offset) {
  return outerOf(part).map(([x, y]) => {
    const p = transformPoint(part, placement, offset, x, y);
    return [p.x, p.y];
  });
}

function transformElem(e, tr) {
  const t = (p) => {
    const q = tr.apply(p.x, p.y);
    return { x: r3(q.x), y: r3(q.y) };
  };
  if (e.t === 'line' && e.p1 && e.p2) return { t: 'line', p1: t(e.p1), p2: t(e.p2) };
  // Собственный поворот (det +1, mirror=false) направление дуги не меняет.
  // При mirror (отражение, det -1) ниже elems не используются — см. placementPanel.
  if (e.t === 'arc' && e.c && e.p1 && e.p2) return { t: 'arc', c: t(e.c), p1: t(e.p1), p2: t(e.p2), r: e.r, dir: e.dir };
  if (e.t === 'circle' && e.c) return { t: 'circle', c: t(e.c), r: e.r };
  return null;
}

/**
 * Синтетическая панель детали на листе: контур+лицевые отверстия после
 * поворота/размещения/trim. offset по умолчанию — ноль листа.
 */
export function placementPanel(part, placement, offset) {
  const tr = placementTransform(part, placement, offset || { x: 0, y: 0 });
  let elems;
  if (tr.mirror) {
    // mirror=true — отражение (det -1): порядок обхода контура обратный,
    // направление дуг инвертируется. DXF по elems потребовал бы перестройки
    // порядка и dir каждой дуги; честно строим контур по flat outer
    // полилинии детали (дуги в outer уже расплющены, parts-json flatten
    // с допуском 0.1 мм) — замкнутая цепочка линий по точкам outer.
    const pts = outerOf(part).map(([x, y]) => {
      const q = tr.apply(x, y);
      return { x: r3(q.x), y: r3(q.y) };
    });
    elems = pts.length > 1
      ? pts.map((p, i) => ({ t: 'line', p1: p, p2: pts[(i + 1) % pts.length] }))
      : [];
  } else {
    elems = ((part.contour && part.contour.elems) || [])
      .map((e) => transformElem(e, tr))
      .filter(Boolean);
  }
  const holes = (part.holes || [])
    .filter((h) => !h.axis || h.axis === 'face')
    .map((h) => {
      const q = tr.apply(h.x, h.y);
      return { x: r3(q.x), y: r3(q.y), r: Number(h.r) > 0 ? Number(h.r) : (Number(h.d) || 0) / 2 };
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
    // pl.part — прямая ссылка на деталь (серверные размещения: instanceId из
    // чужой группы может коллидировать с браузерным); карта — фолбэк.
    const part = pl.part || (partByInstanceId instanceof Map
      ? partByInstanceId.get(pl.instanceId)
      : partByInstanceId?.[pl.instanceId]);
    if (!part) continue;
    const panel = placementPanel(part, pl, offset);
    elems.push(...panel.contour.elems);
    holes.push(...panel.holes);
  }
  return panelToDxf({ contour: { elems }, holes });
}

const sanitizeFilePart = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'nesting';

/** Шаблон имени файла поста (nzPostBody оригинала): {order}/{material}/{sheet},
 *  легаси %O/%M/%S тоже понимаем. Пустой шаблон — дефолтное имя листа. */
export function applyFileNameTemplate(template, { order = 'nesting', material = '', sheetNo = 1 } = {}) {
  const tpl = String(template || '').trim();
  if (!tpl) return `nesting-sheet-${sheetNo}.dxf`;
  const filled = tpl
    .replaceAll('%O', '{order}').replaceAll('%M', '{material}').replaceAll('%S', '{sheet}')
    .replaceAll('{order}', sanitizeFilePart(order))
    .replaceAll('{material}', sanitizeFilePart(material))
    .replaceAll('{sheet}', String(sheetNo));
  return filled.toLowerCase().endsWith('.dxf') ? filled : `${filled}.dxf`;
}

/** DXF всех листов: [{name, sheet, dxf, postId, materialName}]. */
export function sheetDxfFiles(result, groups) {
  const index = instancePartMap(groups);
  return (result?.sheets || []).map((sheet, i) => {
    const g = (groups || []).find((x) => x.key === sheet.groupKey);
    const ps = sheet.postId ? (g?.params?.postSettings || {})[sheet.postId] : null;
    const materialName = ps?.material || g?.params?.name || sheet.materialName || '';
    return {
      name: applyFileNameTemplate(ps?.fileNameTemplate, {
        order: result?.orderName || 'nesting',
        material: materialName,
        sheetNo: sheet.sheetNo || i + 1,
      }),
      sheet,
      dxf: sheetToDxf(sheet, index),
      postId: sheet.postId || null,
      materialName,
    };
  });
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
    // part в placement (серверные листы) — служебная ссылка, в JSON не идёт
    sheets: (result?.sheets || []).map((s) => ({
      ...s,
      placements: (s.placements || []).map(({ part, ...rest }) => rest),
    })),
    unplaced: result?.unplaced || [],
    ...(result?.source ? { source: result.source } : {}),
    ...(result?.server ? { server: result.server } : {}),
  };
}
