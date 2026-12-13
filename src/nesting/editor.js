// editor.js — редактор карт раскроя (этап 3 воркспейса). Механика портирована
// с последней редакции оригинала wm-nesting static/editor.js (W29.3–W32):
//   edResolveSet -> resolveSetDrag (магнит группы по решётке кандидатов
//     соседей/стен, SNAP REFERENCE — направляющая на ребре СОСЕДА),
//   edPush       -> pushAside (W29.8: при дропе соседи ТОЛКАЮТСЯ по оси
//     компакции, а не отменяют дроп; фронтир = landed + pushed),
//   edPushClears -> pushClears (bbox-проверка всего листа после push),
//   edTurnAllowed-> turnAllowedByPart, поворот ПКМ/кнопкой вокруг центра
//     (группы — вокруг центра группы), отказ если деталь не встаёт в лист,
//   выделение группы Ctrl/Shift+клик + marquee Shift+drag по холсту,
//   undo-стек (Ctrl+Z / кнопка) вместо серверного PUT — в WV состояние
//   локально (result + onChange в воркспейс), валидация после push —
//   полигональная по всему листу, иначе откат к до-дроп состоянию
//   (серверного rescue, как в оригинале, у нас нет).
//
// Внутренняя модель та же, что у solver/strategies/export: result.sheets[]
// с placements {x,y,w,h,rot} — (x,y) bbox-min повёрнутого оригинала в
// usable-СК; placementBBox даёт координаты листа (с offset). Сдвиг по листу
// равен сдвигу размещения (offset листа константен).

import { transformedOuter } from './export.js';
import { instancePartMap } from './group.js';
import { polygonsOverlap } from './strategies.js';

export { polygonsOverlap };

const EPS = 1e-6;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}));
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/** Зерно детали запрещает поворот на 90° (tex 1|2 / rotation_allow=180). */
export function isGrainPart(part) {
  if (!part) return false;
  const tex = Number(part.tex) || 0;
  return tex === 1 || tex === 2 || Number(part.rotation_allow) === 180;
}

/** Допустим ли угол rot для детали при режиме группы rotationMode. */
export function rotationAllowed(part, rot, rotationMode) {
  const r = ((Number(rot) || 0) % 360 + 360) % 360;
  if (rotationMode === 'fixed' && Math.abs(r) > EPS) return false;
  if ((rotationMode === 'grain' || isGrainPart(part)) && Math.abs(r) > EPS && Math.abs(r - 180) > EPS) return false;
  return true;
}

/** Повернуть на +90° можно, только если новый угол разрешён. */
export function canRotate90(part, currentRot, rotationMode) {
  return rotationAllowed(part, (Number(currentRot) || 0) + 90, rotationMode);
}

/**
 * Поворот по настройке самой детали (edTurnAllowed оригинала):
 * 0 — никогда; 180 — только 0/180; -1 — свободно; иначе шаг allow.
 * Зерно (tex) в WV живёт в rotation_allow детали (parts-json: tex 1|2 -> 180),
 * режим материала добавляет rotationAllowed выше.
 */
export function turnAllowedByPart(part, nextRot) {
  let allow = part && part.rotation_allow != null ? Number(part.rotation_allow) : 90;
  if (!Number.isFinite(allow)) allow = 90;
  const next = ((Number(nextRot) || 0) % 360 + 360) % 360;
  if (allow === 0) return false;
  if (allow === 180) return next % 180 === 0;
  if (allow < 0) return true;
  return next % allow === 0;
}

/** bbox размещённой на листе детали в координатах листа (с offset листа). */
export function placementBBox(part, placement, sheet) {
  const offset = (sheet && sheet.offset) || { x: 0, y: 0 };
  const pts = part ? transformedOuter(part, placement, offset) : [];
  if (pts.length) {
    const xs = pts.map(([x]) => x);
    const ys = pts.map(([, y]) => y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), pts };
  }
  const x0 = (Number(placement?.x) || 0) + (Number(offset.x) || 0);
  const y0 = (Number(placement?.y) || 0) + (Number(offset.y) || 0);
  const w = Number(placement?.w) || 0;
  const h = Number(placement?.h) || 0;
  return { x0, y0, x1: x0 + w, y1: y0 + h, pts: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]] };
}

function trimOf(sheet) {
  if (!sheet) return 0;
  if (sheet.trimMm != null) return Number(sheet.trimMm) || 0;
  return Number(sheet.offset?.x) || 0;
}

/**
 * Валидация установки размещения на лист.
 * @param {object} a {part, placement, sheet, placements, rotationMode}
 * @returns {{ok:boolean, reasons:string[]}} reasons: 'outside'|'overlap'|
 *   'grain-rotation'|'rotation' (fixed-режим)
 */
export function validatePlacement({ part, placement, sheet, placements = [], ignoreInstanceId = null, rotationMode } = {}) {
  const reasons = [];
  if (!placement || !sheet) return { ok: false, reasons: ['no-placement'] };
  const rot = Number(placement.rot ?? placement.rotation ?? 0) || 0;
  if (!rotationAllowed(part, rot, rotationMode)) {
    reasons.push(rotationMode === 'fixed' ? 'rotation' : 'grain-rotation');
  }
  const bb = placementBBox(part, placement, sheet);
  const W = Number(sheet.format?.w) || 0;
  const H = Number(sheet.format?.h) || 0;
  const trim = trimOf(sheet);
  if (W > 0 && H > 0 && (bb.x0 < trim - 1e-4 || bb.y0 < trim - 1e-4 || bb.x1 > W - trim + 1e-4 || bb.y1 > H - trim + 1e-4)) {
    reasons.push('outside');
  }
  if (!reasons.includes('outside')) {
    for (const other of placements) {
      if (ignoreInstanceId != null && other.instanceId === ignoreInstanceId) continue;
      const ob = placementBBox(other.part || part, other, sheet);
      if (polygonsOverlap(bb.pts, ob.pts)) { reasons.push('overlap'); break; }
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * Валидация ВСЕГО листа после дропа/push/поворота: каждая деталь внутри
 * trim-рамки листа и никакие две не пересекаются полигонально. items —
 * [{part, placement}] в финальных позициях. Замена серверного rescue.
 */
export function sheetPolygonOk(sheet, items) {
  if (!sheet) return false;
  const W = Number(sheet.format?.w) || 0;
  const H = Number(sheet.format?.h) || 0;
  const trim = trimOf(sheet);
  const bbs = (items || []).map((it) => placementBBox(it.part, it.placement, sheet));
  for (const bb of bbs) {
    if (W > 0 && H > 0 && (bb.x0 < trim - 1e-4 || bb.y0 < trim - 1e-4 || bb.x1 > W - trim + 1e-4 || bb.y1 > H - trim + 1e-4)) return false;
  }
  for (let i = 0; i < bbs.length; i++) {
    for (let j = i + 1; j < bbs.length; j++) {
      if (polygonsOverlap(bbs[i].pts, bbs[j].pts)) return false;
    }
  }
  return true;
}

/** Площадь детали для учёта листа: blank, иначе area контура, иначе bbox. */
export function partAreaOf(part, placement) {
  const bw = Number(part?.blank?.blankW) || Number(part?.size?.w) || 0;
  const bh = Number(part?.blank?.blankH) || Number(part?.size?.h) || 0;
  if (bw > 0 && bh > 0) return bw * bh;
  if (part && Number(part.area) > 0) return Number(part.area);
  return (Number(placement?.w) || 0) * (Number(placement?.h) || 0);
}

/** Пересчёт usedArea/wastePct листа после правок редактора. */
export function recalcSheet(sheet) {
  if (!sheet) return sheet;
  const trim = trimOf(sheet);
  const usable = Math.max(0, (Number(sheet.format?.w) || 0) - 2 * trim)
    * Math.max(0, (Number(sheet.format?.h) || 0) - 2 * trim);
  sheet.usedArea = r3((sheet.placements || []).reduce((s, pl) => s + partAreaOf(pl.part, pl), 0));
  sheet.wastePct = usable > 0
    ? Math.min(100, Math.max(0, Math.round(100 * (1 - sheet.usedArea / usable) * 100) / 100))
    : 100;
  return sheet;
}

// --- магнит и push (порт edResolveSet/edPush/edPushClears оригинала) --------
// Боксы — в координатах листа (y вверх как в оригинале): {id, bx, by, bw, bh}.

/** Зазор между интервалами по одной оси (0 при перекрытии) — edGap. */
export function boxGap(a0, aw, b0, bw) {
  return Math.max(0, Math.max(a0, b0) - Math.min(a0 + aw, b0 + bw));
}

/** 2-D дистанция-гипотинуза меньше spacing — конфликт (edClash2d, EPS 0.005). */
export function clash2d(gx, gy, spacing) {
  return Math.hypot(gx, gy) < (Number(spacing) || 0) - 0.005;
}

const groupBoxOf = (members) => {
  const x0 = Math.min(...members.map((m) => m.bx));
  const y0 = Math.min(...members.map((m) => m.by));
  const x1 = Math.max(...members.map((m) => m.bx + m.bw));
  const y1 = Math.max(...members.map((m) => m.by + m.bh));
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
};

/**
 * Магнит ГРУППЫ (edResolveSet): группа как жёсткое тело тянется к соседям;
 * кандидаты — кросс-продукт интересных рёбер (контакт с зазором spacing и
 * выравнивания) + стены листа + сама точка дропа. Каждый кандидат помнит
 * SNAP REFERENCE — ребро соседа, откуда пришёл: направляющая рисуется на
 * ребре соседа, а не на самой детали. Ближайшая свободная точка решётки в
 * радиусе `radius` (оригинал: clamp(5/scale, sp, 150)) выигрывает;
 * застрявшая группа остаётся на месте (stuck, dx=dy=0).
 * wx,wy — желаемый bbox-min группы в координатах листа.
 */
export function resolveSetDrag({ members, neighbors = [], wx, wy, sheetW, sheetH, margin = 0, spacing = 0, radius = null }) {
  if (!members?.length) return null;
  const gb = groupBoxOf(members);
  const gw = gb.w; const gh = gb.h;
  const gx0 = gb.x0; const gy0 = gb.y0;
  const lo = Number(margin) || 0;
  const hiX = sheetW - lo - gw;
  const hiY = sheetH - lo - gh;
  const clampX = (v) => Math.min(Math.max(v, lo), Math.max(hiX, lo));
  const clampY = (v) => Math.min(Math.max(v, lo), Math.max(hiY, lo));
  const bx = clampX(wx); const by = clampY(wy);
  const clash = (nx, ny) => members.some((m) => {
    const mx = m.bx + (nx - gx0); const my = m.by + (ny - gy0);
    return neighbors.some((o) => clash2d(boxGap(mx, m.bw, o.bx, o.bw), boxGap(my, m.bh, o.by, o.bh), spacing));
  });
  const xs = []; const ys = [];
  for (const b of neighbors) {
    xs.push({ v: b.bx + b.bw + spacing, ref: b.bx + b.bw }); // справа, зазор в упор
    xs.push({ v: b.bx - gw - spacing, ref: b.bx }); // слева, зазор в упор
    xs.push({ v: b.bx, ref: b.bx }); // левые рёбра выровнены
    xs.push({ v: b.bx + b.bw - gw, ref: b.bx + b.bw }); // правые выровнены
    ys.push({ v: b.by + b.bh + spacing, ref: b.by + b.bh });
    ys.push({ v: b.by - gh - spacing, ref: b.by });
    ys.push({ v: b.by, ref: b.by });
    ys.push({ v: b.by + b.bh - gh, ref: b.by + b.bh });
  }
  xs.push({ v: lo, ref: null });
  xs.push({ v: hiX, ref: null });
  xs.push({ v: bx, ref: null });
  ys.push({ v: lo, ref: null });
  ys.push({ v: hiY, ref: null });
  ys.push({ v: by, ref: null });
  const stuck = clash(bx, by);
  const R = radius != null ? radius : Math.max(spacing, 50);
  let bd = stuck ? Infinity : R;
  let best = null;
  for (const cx of xs) {
    const nx = clampX(cx.v);
    for (const cy of ys) {
      const ny = clampY(cy.v);
      const dd = Math.hypot(nx - bx, ny - by);
      if (dd >= bd) continue;
      if (clash(nx, ny)) continue;
      bd = dd; best = { nx, ny, refX: cx.ref, refY: cy.ref };
    }
  }
  if (stuck && !best) {
    return { dx: 0, dy: 0, stuck: true, bx, by, snapX: false, snapY: false, refX: null, refY: null };
  }
  const nx = best ? best.nx : bx;
  const ny = best ? best.ny : by;
  return {
    dx: nx - gx0, dy: ny - gy0, stuck, bx, by,
    snapX: !!(best && best.nx !== bx), snapY: !!(best && best.ny !== by),
    refX: best ? best.refX : null, refY: best ? best.refY : null,
  };
}

/**
 * PUSH-проход (edPush, W29.8): соседи, стоящие на пути landed-группы по оси
 * компакции, сдвигаются на дальнюю сторону блокирующего (сторона — та, где
 * уже стоят), каскад до неподвижности. Фронтир = landed + pushed.
 * Возвращает Map(id -> {dx, dy}). У стены листа деталь клампится и может
 * не сдвинуться — тогда push не чистит лист (pushClears скажет false).
 */
export function pushAside(landed, others, { sheetW, sheetH, margin = 0, spacing = 0, horiz = true }) {
  const res = new Map();
  if (!landed?.length || !others?.length) return res;
  const lo = Number(margin) || 0;
  const hiX = sheetW - lo; const hiY = sheetH - lo;
  const boxNow = (b) => {
    const t = res.get(b.id);
    return t ? { ...b, bx: b.bx + t.dx, by: b.by + t.dy } : b;
  };
  const clampBox = (b) => ({
    ...b,
    bx: Math.min(Math.max(b.bx, lo), Math.max(hiX - b.bw, lo)),
    by: Math.min(Math.max(b.by, lo), Math.max(hiY - b.bh, lo)),
  });
  const place = (c, o) => ({
    bx: horiz ? (c.bx + c.bw / 2 >= o.bx + o.bw / 2 ? o.bx + o.bw + spacing : o.bx - spacing - c.bw) : c.bx,
    by: !horiz ? (c.by + c.bh / 2 >= o.by + o.bh / 2 ? o.by + o.bh + spacing : o.by - spacing - c.bh) : c.by,
  });
  const occ = landed.map((b) => ({ ...b }));
  let progress = true;
  let guard = 60;
  while (progress && guard-- > 0) {
    progress = false;
    for (const cand of others) {
      const c = boxNow(cand);
      for (const o of occ) {
        if (o.id === cand.id) continue;
        const crossGap = horiz ? boxGap(c.by, c.bh, o.by, o.bh) : boxGap(c.bx, c.bw, o.bx, o.bw);
        const axisGap = horiz ? boxGap(c.bx, c.bw, o.bx, o.bw) : boxGap(c.by, c.bh, o.by, o.bh);
        if (crossGap > 1e-9 || axisGap >= spacing) continue;
        const n = clampBox({ ...c, ...place(c, o) });
        if (Math.abs(n.bx - c.bx) > 1e-9 || Math.abs(n.by - c.by) > 1e-9) {
          res.set(cand.id, { dx: n.bx - cand.bx, dy: n.by - cand.by });
          occ.push({ ...c, bx: n.bx, by: n.by });
          progress = true;
        }
        break; // одно освобождение за проход — следующий проход видит новый бокс
      }
    }
  }
  return res;
}

/**
 * Чистит ли push лист целиком (edPushClears): попарная bbox-проверка всех
 * деталей в пост-push позициях. Bbox — суперсет полигонов: чисто здесь —
 * гарантированно чисто полигонально; ложный конфликт вогнутых деталей
 * просто отклоняет push (магнит уводит группу вместо push).
 */
export function pushClears(push, want, oboxes, spacing = 0) {
  const boxes = [];
  for (const b of want || []) {
    const t = push && push.get(b.id);
    boxes.push(t ? { bx: b.bx + t.dx, by: b.by + t.dy, bw: b.bw, bh: b.bh } : b);
  }
  for (const o of oboxes || []) {
    const t = push && push.get(o.id);
    boxes.push(t ? { bx: o.bx + t.dx, by: o.by + t.dy, bw: o.bw, bh: o.bh } : o);
  }
  for (let a = 0; a < boxes.length; a++) {
    for (let b = a + 1; b < boxes.length; b++) {
      const p = boxes[a]; const q = boxes[b];
      if (clash2d(boxGap(p.bx, p.bw, q.bx, q.bw), boxGap(p.by, p.bh, q.by, q.bh), spacing)) return false;
    }
  }
  return true;
}

/** Конфликтует ли группа боксов с соседями по bbox-гипотинузе (для drag-превью). */
function boxesClash(boxes, obs, spacing) {
  return boxes.some((b) => obs.some((o) => clash2d(boxGap(b.bx, b.bw, o.bx, o.bw), boxGap(b.by, b.bh, o.by, o.bh), spacing)));
}

/**
 * Скан-позиция для размещения на листе (перенос между листами / возврат из
 * «не размещены»): текущие (x,y) кандидатом, затем сетка 25 мм от trim.
 * Возвращает placement-патч {x,y} или null.
 */
export function findSpot(part, placement, sheet, placements, rotationMode) {
  const test = (x, y) => {
    const cand = { ...placement, x, y };
    return validatePlacement({ part, placement: cand, sheet, placements, rotationMode }).ok ? cand : null;
  };
  const hit = test(Number(placement.x) || 0, Number(placement.y) || 0);
  if (hit) return { x: hit.x, y: hit.y };
  const trim = trimOf(sheet);
  const offset = sheet.offset || { x: 0, y: 0 };
  for (let gy = trim; gy < (Number(sheet.format?.h) || 0); gy += 25) {
    for (let gx = trim; gx < (Number(sheet.format?.w) || 0); gx += 25) {
      const cand = test(gx - (Number(offset.x) || 0), gy - (Number(offset.y) || 0));
      if (cand) return { x: cand.x, y: cand.y };
    }
  }
  return null;
}

/** Раскладка общего холста (порт edSheetX/edPanelW оригинала): буфер слева,
 *  листы в ряд по X, все сверху (canvas y вниз; лист y вверх от своего низа). */
export const CANVAS_GAP = 120;
export const CANVAS_PAD = 15;
export function bufferItemDims(inst) {
  const pl = inst?.placement || inst || {};
  return {
    w: Number(pl.w) || Number(inst?.part?.blank?.blankW) || Number(inst?.part?.size?.w) || 0,
    h: Number(pl.h) || Number(inst?.part?.blank?.blankH) || Number(inst?.part?.size?.h) || 0,
  };
}
export function canvasLayout(result) {
  const sheets = result?.sheets || [];
  const unp = result?.unplacedInstances || [];
  let bw = 0; let bh = 0;
  for (const inst of unp) {
    const d = bufferItemDims(inst);
    bw = Math.max(bw, d.w);
    bh += d.h + (bh > 0 ? 20 : 0);
  }
  const panelW = unp.length ? bw + 2 * CANVAS_PAD : 90;
  const xs = [];
  let x = panelW + CANVAS_GAP;
  for (const s of sheets) { xs.push(x); x += (Number(s.format?.w) || 0) + CANVAS_GAP; }
  const canvasH = Math.max(0, ...sheets.map((s) => Number(s.format?.h) || 0), unp.length ? bh + 2 * CANVAS_PAD : 0);
  const totalW = sheets.length ? xs[xs.length - 1] + (Number(sheets[sheets.length - 1].format?.w) || 0) : panelW;
  return { xs, panelW, canvasH, totalW, gap: CANVAS_GAP, pad: CANVAS_PAD };
}
export function sheetAtCanvasX(layout, sheets, ax) {
  const n = sheets.length;
  if (!n) return -1;
  for (let k = 0; k < n; k++) {
    const ox = layout.xs[k];
    if (k === n - 1 || ax < ox + (Number(sheets[k].format?.w) || 0) + layout.gap / 2) return k;
  }
  return n - 1;
}

function sheetPartsMarkup(sheet, offsetX, sheetIdx, { selectedInstanceId = null, selectedIds = null, invalidInstanceId = null, partOf = null, selected = false } = {}) {
  const W = Number(sheet?.format?.w) || 0;
  const H = Number(sheet?.format?.h) || 0;
  if (!(W > 0) || !(H > 0) || offsetX == null) return '';
  const trim = trimOf(sheet);
  const X = (x) => offsetX + x;
  const Y = (y) => H - y;
  const selSet = selectedIds ? new Set(selectedIds) : null;
  const parts = (sheet.placements || []).map((pl) => {
    const part = pl.part || (partOf ? partOf(pl) : null);
    const bb = placementBBox(part, pl, sheet);
    const pts = bb.pts.map(([x, y]) => `${r3(X(x))},${r3(Y(y))}`).join(' ');
    const isSel = selSet ? selSet.has(pl.instanceId) : pl.instanceId === selectedInstanceId;
    const cls = pl.instanceId === invalidInstanceId ? 'part-invalid'
      : isSel ? 'part-sel' : 'part';
    const cx = X((bb.x0 + bb.x1) / 2);
    const cy = Y((bb.y0 + bb.y1) / 2);
    const labelSize = Math.max(14, Math.round(Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) / 8));
    return `<g class="${cls}" data-inst="${esc(pl.instanceId)}" data-sheet="${sheetIdx}">`
      + `<polygon points="${pts}"/>`
      + `<text x="${r3(cx)}" y="${r3(cy)}" font-size="${labelSize}">${esc(pl.part_id)}</text></g>`;
  }).join('');
  const label = `<text class="sheet-label" x="${r3(offsetX + 12)}" y="34" font-size="30">Лист ${sheet.sheetNo ?? sheetIdx + 1}</text>`;
  return `<rect class="sheet-frame${selected ? ' sheet-frame-sel' : ''}" x="${r3(offsetX)}" y="0" width="${W}" height="${H}"/>`
    + (trim > 0 ? `<rect class="trim-frame" x="${r3(offsetX + trim)}" y="${trim}" width="${W - 2 * trim}" height="${H - 2 * trim}"/>` : '')
    + label + parts;
}

/** SVG-разметка одного листа (совместимость; редактор рисует общий холст). */
export function sheetSvgMarkup(sheet, { selectedInstanceId = null, selectedIds = null, invalidInstanceId = null, partOf = null } = {}) {
  const W = Number(sheet?.format?.w) || 0;
  const H = Number(sheet?.format?.h) || 0;
  if (!(W > 0) || !(H > 0)) return '';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Лист раскроя" data-sheet-svg><g data-view>`
    + sheetPartsMarkup(sheet, 0, 0, { selectedInstanceId, selectedIds, invalidInstanceId, partOf, selected: true })
    + '</g></svg>';
}

/** Общий холст: буфер не размещённых слева + все листы в ряд (как оригинал). */
export function canvasSvgMarkup(result, { selectedInstanceId = null, selectedIds = null, invalidInstanceId = null, partOfForSheet = null, selectedSheetIndex = 0 } = {}) {
  const sheets = result?.sheets || [];
  const layout = canvasLayout(result);
  if (!(layout.totalW > 0) || !(layout.canvasH > 0)) return '';
  let items = '';
  let by = CANVAS_PAD;
  for (const inst of result.unplacedInstances || []) {
    const pl = inst.placement || inst;
    const d = bufferItemDims(inst);
    const bx = CANVAS_PAD; const bw2 = d.w; const bh2 = d.h;
    items += `<g class="part part-buffer" data-inst="${esc(pl.instanceId)}" data-buffer="1">`
      + `<polygon points="${r3(bx)},${r3(by)} ${r3(bx + bw2)},${r3(by)} ${r3(bx + bw2)},${r3(by + bh2)} ${r3(bx)},${r3(by + bh2)}"/>`
      + `<text x="${r3(bx + bw2 / 2)}" y="${r3(by + bh2 / 2)}" font-size="${Math.max(14, Math.min(bw2, bh2) / 6)}">${esc(pl.part_id)}</text></g>`;
    by += bh2 + 20;
  }
  const buffer = `<rect class="buffer-frame" x="0" y="0" width="${r3(layout.panelW)}" height="${r3(layout.canvasH)}"/>`
    + (items || `<text class="buffer-label" x="${r3(layout.panelW / 2)}" y="40" font-size="26">Буфер</text>`)
    + items;
  const body = sheets.map((sheet, i) => sheetPartsMarkup(sheet, layout.xs[i], i, {
    selectedInstanceId, selectedIds, invalidInstanceId,
    partOf: partOfForSheet ? (pl) => partOfForSheet(sheet, pl) : null,
    selected: i === selectedSheetIndex,
  })).join('');
  return `<svg viewBox="0 0 ${r3(layout.totalW)} ${r3(layout.canvasH)}" role="img" aria-label="Холст раскроя" data-sheet-svg><g data-view>${buffer}${body}</g></svg>`;
}

/** Правила пилы БАЗИСА для листа после правки (пост Filato/Selco): лимиты
 *  сава на деталь и лист + полосовая структура (деталь не пересекает границу
 *  полосы). placements — объекты размещений листа; partOf разрешает part. */
export function bazisSheetOk(sheet, placements, saw, partOf = null) {
  if (!sheet || !saw) return true;
  const axis = sheet.bazisAxis === 'y' ? 'y' : 'x';
  const rects = (placements || []).map((pl) => {
    const bb = placementBBox(pl.part || (partOf ? partOf(pl) : null), pl, sheet);
    return { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1, rot: Number(pl.rot ?? pl.rotation) || 0 };
  });
  if (saw.maxTurns != null && rects.filter((r) => r.rot % 180 !== 0).length > saw.maxTurns) return false;
  for (const r of rects) {
    const along = axis === 'x' ? r.x1 - r.x0 : r.y1 - r.y0;
    const across = axis === 'x' ? r.y1 - r.y0 : r.x1 - r.x0;
    if (saw.maxStripLen && along > saw.maxStripLen + 1e-6) return false;
    if (saw.maxCutLen && across > saw.maxCutLen + 1e-6) return false;
    if (saw.maxPanelSize && (along > saw.maxPanelSize + 1e-6 || across > saw.maxPanelSize + 1e-6)) return false;
  }
  const bands = new Map();
  for (const r of rects) {
    const start = axis === 'x' ? r.y0 : r.x0;
    const end = axis === 'x' ? r.y1 : r.x1;
    const key = Math.round(start * 1000) / 1000;
    const b = bands.get(key);
    if (b) b.end = Math.max(b.end, end); else bands.set(key, { start: key, end });
  }
  const sorted = [...bands.values()].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end - 1e-6) return false;
  }
  return true;
}

const CSS = `
.bv-nest-ed{display:flex;flex-direction:column;gap:var(--bv-sp-2);height:100%;min-height:0}
.bv-nest-ed .layout{display:flex;gap:var(--bv-sp-3);align-items:stretch;flex:1;min-height:0}
.bv-nest-ed .sheet-list{display:flex;flex-direction:column;gap:var(--bv-sp-1);min-width:210px}
.bv-nest-ed .sheet-btn{text-align:left;height:auto;padding:var(--bv-sp-2) var(--bv-sp-3);white-space:normal}
.bv-nest-ed .sheet-btn.sel{background:var(--bv-selected-bg);color:var(--bv-ink);border-color:var(--bv-selected-line)}
.bv-nest-ed .sheet-btn.drop-ok{border-color:var(--bv-ok)}
.bv-nest-ed .canvas-wrap{flex:1;min-height:0;min-width:0;background:var(--bv-paper);border:1px solid var(--bv-paper-line);border-radius:var(--bv-r-sm);padding:var(--bv-sp-1);position:relative;overflow:hidden}
.bv-nest-ed .canvas-wrap svg{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.bv-nest-ed .marquee{position:absolute;border:1px solid var(--bv-accent);background:var(--bv-accent-weak);pointer-events:none;z-index:2}
.bv-nest-ed svg .sheet-frame{fill:none;stroke:var(--bv-ink-2);stroke-width:6}
.bv-nest-ed svg .sheet-frame-sel{stroke:var(--bv-accent);stroke-width:12}
.bv-nest-ed svg .buffer-frame{fill:none;stroke:var(--bv-ink-3);stroke-width:4;stroke-dasharray:22 14}
.bv-nest-ed svg .sheet-label{fill:var(--bv-ink-2);font-family:var(--bv-font-mono);font-weight:600}
.bv-nest-ed svg .buffer-label{fill:var(--bv-ink-3);font-family:var(--bv-font-mono);font-weight:600;text-anchor:middle}
.bv-nest-ed svg .trim-frame{fill:none;stroke:var(--bv-ink-3);stroke-width:3;stroke-dasharray:18 10}
.bv-nest-ed svg .guide{stroke:var(--bv-accent);stroke-width:4;pointer-events:none}
.bv-nest-ed svg .part polygon{fill:var(--bv-accent-weak);stroke:var(--bv-accent-line);stroke-width:2;cursor:grab}
.bv-nest-ed svg .part-sel polygon{fill:var(--bv-accent-weak);stroke:var(--bv-accent);stroke-width:4;cursor:grab}
.bv-nest-ed svg .part-invalid polygon{fill:var(--bv-danger-weak);stroke:var(--bv-danger);stroke-width:5;cursor:grab}
.bv-nest-ed svg text{fill:var(--bv-paper-ink);font-family:var(--bv-font-mono);font-weight:600;text-anchor:middle;pointer-events:none}
.bv-nest-ed .err{color:var(--bv-danger);font-size:var(--bv-fs-sm)}
.bv-nest-ed .part-list{display:flex;flex-direction:column;gap:var(--bv-sp-1)}
.bv-nest-ed .part-item{display:flex;gap:var(--bv-sp-2);align-items:center;padding:var(--bv-sp-1) var(--bv-sp-2);border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-raised);cursor:grab;color:var(--bv-ink-2);font-size:var(--bv-fs-sm)}
.bv-nest-ed .part-item.sel{background:var(--bv-selected-bg);color:var(--bv-ink)}
`;

let styleAdded = false;
function ensureStyle(doc) {
  if (styleAdded) return;
  styleAdded = true;
  const st = doc.createElement('style');
  st.textContent = CSS;
  (doc.head || doc.body).appendChild(st);
}

const REASON_LABEL = {
  outside: 'выход за лист',
  overlap: 'пересечение с другой деталью',
  'grain-rotation': 'зерно: поворот на 90° запрещён',
  rotation: 'режим поворота группы запрещает этот угол',
};

/**
 * Редактор карт: монтируется в host; мутирует result.sheets/unplaced,
 * onChange(result) после каждой принятой правки. Undo — локальный стек
 * снимков (аналог edPut/edUndoFn оригинала без PUT: спасение — откат снимка).
 * opts: {result, materialGroups|groups, onChange, initialSheetIndex, onSheetSelect}
 */
export function mountEditor(host, opts = {}) {
  const doc = host.ownerDocument || document;
  ensureStyle(doc);
  const result = opts.result;
  const matGroups = opts.materialGroups || opts.groups || [];
  const index = instancePartMap(matGroups);
  // Деталь по instanceId ищем внутри группы листа (instanceId повторяются
  // между материалами — глобальная карта врала бы на мульти-материале).
  const partOfInSheet = (sheet, pl) => {
    const g = sheet ? matGroups.find((x) => x.key === sheet.groupKey) : null;
    const inst = g?.instances?.find((i) => i.instanceId === pl.instanceId);
    return pl.part || inst?.part || index.get(pl.instanceId) || null;
  };
  const partOf = (pl) => pl.part || index.get(pl.instanceId) || null;
  const modeOf = (sheet) => {
    const g = matGroups.find((x) => x.key === sheet.groupKey);
    return g?.params?.rotation || null;
  };
  const gapOfSheet = (sheet) => {
    const g = matGroups.find((x) => x.key === sheet.groupKey);
    return Math.max(0, (Number(g?.params?.kerf) || 0) + (Number(g?.params?.spacing) || 0));
  };
  const placementsChecked = (sheet) => (sheet.placements || []).map((pl) => ({ ...pl, part: partOfInSheet(sheet, pl) }));

  let selectedSheet = Math.max(0, Math.min(Number(opts.initialSheetIndex) || 0, Math.max(0, result.sheets.length - 1)));
  let selectedInst = opts.initialSelectedInstanceId || null;
  const selection = new Set(); // instanceId на текущем листе (группа drag/rotate)
  if (selectedInst) selection.add(selectedInst);
  // pan/zoom холста (svg-pan-zoom оригинала): transform на <g data-view>,
  // pointer→лист пересчитывается через обратное преобразование.
  const view = { k: 1, x: 0, y: 0, sheet: -1 };
  function applyView(scope) {
    const g = scope?.querySelector?.('[data-view]');
    if (g) g.setAttribute('transform', `translate(${r3(view.x)} ${r3(view.y)}) scale(${r3(view.k)})`);
    const lbl = scope?.querySelector?.('[data-zoom-label]');
    if (lbl) lbl.textContent = `${Math.round(view.k * 100)}%`;
  }
  // клиент → user-единицы svg (CTM оригинала; fallback — meet-математика)
  function userPoint(svg, clientX, clientY) {
    try {
      const m = svg.getScreenCTM?.();
      if (m && typeof DOMPoint !== 'undefined') {
        const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
        return { x: p.x, y: p.y };
      }
    } catch { /* fallback ниже */ }
    const lay = canvasLayout(result);
    const W = lay.totalW || 1; const H = lay.canvasH || 1;
    const rect = svg.getBoundingClientRect();
    const fit = Math.min(rect.width / W, rect.height / H) || 1;
    const offX = (rect.width - W * fit) / 2; const offY = (rect.height - H * fit) / 2;
    return { x: (clientX - rect.left - offX) / fit, y: (clientY - rect.top - offY) / fit };
  }
  function userPerPx(svg) {
    try { const m = svg.getScreenCTM?.(); if (m && m.a) return 1 / m.a; } catch { /* noop */ }
    const lay = canvasLayout(result);
    const W = lay.totalW || 1; const H = lay.canvasH || 1;
    const rect = svg.getBoundingClientRect();
    const fit = Math.min(rect.width / W, rect.height / H) || 1;
    return 1 / (fit * view.k);
  }
  function contentPoint(svg, clientX, clientY) {
    const u = userPoint(svg, clientX, clientY);
    return { x: (u.x - view.x) / view.k, y: (u.y - view.y) / view.k };
  }
  function zoomAt(svg, clientX, clientY, factor) {
    if (!result.sheets[selectedSheet] || !svg) return;
    const p = userPoint(svg, clientX, clientY);
    const nk = Math.min(50, Math.max(0.05, view.k * factor));
    const s = nk / view.k;
    view.x = p.x - (p.x - view.x) * s;
    view.y = p.y - (p.y - view.y) * s;
    view.k = nk;
    applyView(svg.closest?.('.bv-nest-ed') || svg.parentElement || svg);
  }
  let invalidInst = null;
  let errorText = '';
  const undoStack = [];

  const snapshotState = () => JSON.parse(JSON.stringify({
    sheets: result.sheets,
    unplaced: result.unplaced || [],
    unplacedInstances: result.unplacedInstances || [],
  }));
  function restoreState(snap) {
    result.sheets.splice(0, result.sheets.length, ...(snap.sheets || []));
    if (!Array.isArray(result.unplaced)) result.unplaced = [];
    result.unplaced.splice(0, result.unplaced.length, ...(snap.unplaced || []));
    if (!Array.isArray(result.unplacedInstances)) result.unplacedInstances = [];
    result.unplacedInstances.splice(0, result.unplacedInstances.length, ...(snap.unplacedInstances || []));
    if (selectedSheet >= result.sheets.length) selectedSheet = Math.max(0, result.sheets.length - 1);
  }
  function pushUndo(snap) {
    undoStack.push(snap);
    if (undoStack.length > 50) undoStack.shift();
  }
  function undo() {
    const snap = undoStack.pop();
    if (!snap) return;
    restoreState(snap);
    selection.clear();
    selectedInst = null;
    errorText = '';
    invalidInst = null;
    changed();
    render();
  }

  function boxOf(sheet, pl, dx = 0, dy = 0, rotOverride = null) {
    const cand = rotOverride ? { ...pl, ...rotOverride, x: (Number(pl.x) || 0) + dx, y: (Number(pl.y) || 0) + dy } : { ...pl, x: (Number(pl.x) || 0) + dx, y: (Number(pl.y) || 0) + dy };
    const bb = placementBBox(partOfInSheet(sheet, pl), cand, sheet);
    return { id: pl.instanceId, bx: bb.x0, by: bb.y0, bw: bb.x1 - bb.x0, bh: bb.y1 - bb.y0 };
  }
  const sheetDims = (sheet) => ({ w: Number(sheet.format?.w) || 0, h: Number(sheet.format?.h) || 0 });

  function selectedPlacement() {
    const sheet = result.sheets[selectedSheet];
    return sheet && selectedInst != null
      ? sheet.placements.find((p) => p.instanceId === selectedInst) || null
      : null;
  }
  /** Группа текущего листа: выделенные детали листа (или одна primary). */
  function groupPlacements(sheet, fallbackPl) {
    const inSel = (sheet.placements || []).filter((p) => selection.has(p.instanceId));
    if (inSel.length && (!fallbackPl || inSel.some((p) => p.instanceId === fallbackPl.instanceId))) return inSel;
    return fallbackPl ? [fallbackPl] : inSel;
  }

  function render() {
    if (view.sheet !== selectedSheet) { view.k = 1; view.x = 0; view.y = 0; view.sheet = selectedSheet; }
    host.innerHTML = '';
    const wrap = doc.createElement('div');
    wrap.className = 'bv-nest-ed';
    const sheet = result.sheets[selectedSheet];
    const sheetBtns = opts.hideSheetList ? '' : result.sheets.map((s, i) => {
      const g = matGroups.find((x) => x.key === s.groupKey);
      const label = g?.params?.name || s.materialName || s.groupKey;
      const used = Math.round((100 - (Number(s.wastePct) || 0)) * 10) / 10;
      return `<button type="button" class="sheet-btn${i === selectedSheet ? ' sel' : ''}" data-sheet-btn="${i}">`
        + `Лист ${s.sheetNo ?? i + 1} · ${esc(label)}<br>${s.format?.h}×${s.format?.w} · заполнение ${used}% · отход ${s.wastePct}%</button>`;
    }).join('');
    const partItems = sheet && !opts.hideSheetList ? sheet.placements.map((pl) => {
      const part = partOfInSheet(sheet, pl);
      return `<div class="part-item${selection.has(pl.instanceId) ? ' sel' : ''}" draggable="true" data-part-item="${esc(pl.instanceId)}" title="Ctrl/Shift+клик — добавить в группу">`
        + `<span>${esc(pl.part_id)}</span><span>${esc(part?.name || '')}</span>`
        + `<span>${Math.round(Number(pl.w) || 0)}×${Math.round(Number(pl.h) || 0)}</span>`
        + `<span>угол ${Math.round(Number(pl.rot ?? pl.rotation) || 0)}°</span></div>`;
    }).join('') : '';
    const sel = selectedPlacement();
    const selPart = sel ? partOf(sel) : null;
    const canRot = sel ? canRotate90(selPart, sel.rot ?? sel.rotation, modeOf(sheet)) : false;
    // не размещённые живут в буферной панели холста (оригинал) — отдельного списка нет
    wrap.innerHTML = `
      <div class="layout">
        ${opts.hideSheetList ? '' : `<div class="sheet-list">
          ${sheetBtns}
          ${partItems ? `<div class="part-list">${partItems}</div>` : ''}
        </div>`}
        <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column">
          <div class="canvas-wrap" data-canvas>${result.sheets?.length ? canvasSvgMarkup(result, { selectedInstanceId: selectedInst, selectedIds: selection, invalidInstanceId: invalidInst, partOfForSheet: (sh, pl) => partOfInSheet(sh, pl), selectedSheetIndex: selectedSheet }) : '<span>Нет листов</span>'}</div>
          <div class="row" style="display:flex;gap:var(--bv-sp-1);flex-wrap:wrap;margin-top:var(--bv-sp-2)">
            <button type="button" data-add-sheet>＋ Лист формата материала</button>
            <button type="button" data-zoom-out aria-label="Уменьшить">−</button>
            <span class="stat" data-zoom-label>100%</span>
            <button type="button" data-zoom-in aria-label="Увеличить">+</button>
            <button type="button" data-zoom-fit>Вписать</button>
            <button type="button" data-rotate ${sel && canRot ? '' : 'disabled'} title="${canRot ? 'Повернуть выделенные на 90° вокруг центра группы (или ПКМ по детали)' : 'Поворот на 90° запрещён: зерно или режим группы'}">Повернуть 90°</button>
            <button type="button" data-undo ${undoStack.length ? '' : 'disabled'} title="Отменить последнюю правку (Ctrl+Z)">Отменить</button>
            <button type="button" data-remove ${sel ? '' : 'disabled'}>Снять с листа</button>
            <span class="err" role="alert">${esc(errorText)}</span>
          </div>
          <div class="hint">Тяните деталь или группу между листами и буфером слева (Ctrl/Shift+клик — группа, Shift+drag по полю — рамка): магнит к рёбрам соседей, при дропе соседи отодвигаются. ПКМ по детали — поворот. Пустой холст — панорама, колесо — зум к курсору, двойной клик — приблизить. У постов Filato/Selco правки проверяют правила пилы.</div>
        </div>
      </div>`;
    host.appendChild(wrap);
    bind(wrap);
    applyView(wrap);
  }

  function renumber() {
    result.sheets.forEach((s, i) => { s.sheetNo = i + 1; recalcSheet(s); });
  }
  function changed() {
    renumber();
    if (typeof opts.onChange === 'function') opts.onChange(result);
  }
  function reject(msg, inst) {
    errorText = msg;
    invalidInst = inst;
    render();
  }
  function accept(msg = '') {
    errorText = msg;
    invalidInst = null;
    changed();
    render();
  }

  function movePlacementTo(pl, fromSheet, toSheet, spot) {
    fromSheet.placements = fromSheet.placements.filter((p) => p !== pl);
    pl.x = spot.x;
    pl.y = spot.y;
    if (fromSheet !== toSheet) pl.part = pl.part || partOfInSheet(fromSheet, pl);
    toSheet.placements.push(pl);
    changed();
  }

  /** Поворот выделенной группы на +90° вокруг центра группы (ПКМ и кнопка). */
  function rotateGroup90(clickedPl) {
    const sheet = result.sheets[selectedSheet];
    const anchorPl = clickedPl || selectedPlacement();
    if (!sheet || !anchorPl) return;
    const members = groupPlacements(sheet, anchorPl);
    const mode = modeOf(sheet);
    const trim = trimOf(sheet);
    const { w: W, h: H } = sheetDims(sheet);
    // правила поворота каждой детали: настройка детали + режим/зерно материала
    for (const pl of members) {
      const part = partOfInSheet(sheet, pl);
      const rot0 = Number(pl.rot ?? pl.rotation) || 0;
      const next = ((rot0 + 90) % 360 + 360) % 360;
      if (!turnAllowedByPart(part, next) || !rotationAllowed(part, next, mode)) {
        reject('Поворот запрещён: зерно или настройка детали не допускает этот угол.', pl.instanceId);
        return;
      }
    }
    // edFitsFrame оригинала: повёрнутая деталь обязана влезать в trim-рамку листа
    const usableW = W - 2 * trim; const usableH = H - 2 * trim;
    const startBoxes = members.map((pl) => boxOf(sheet, pl));
    const gb = groupBoxOf(startBoxes);
    const ccx = gb.x0 + gb.w / 2; const ccy = gb.y0 + gb.h / 2;
    const cands = [];
    for (const [idx, pl] of members.entries()) {
      const part = partOfInSheet(sheet, pl);
      const rot0 = Number(pl.rot ?? pl.rotation) || 0;
      const next = ((rot0 + 90) % 360 + 360) % 360;
      const cand = { ...pl, rot: next, rotation: next };
      if (pl.anchor !== 'origin' && pl.w != null) { cand.w = pl.h; cand.h = pl.w; }
      const bbT = placementBBox(part, cand, sheet);
      if ((bbT.x1 - bbT.x0) > usableW + EPS || (bbT.y1 - bbT.y0) > usableH + EPS) {
        reject(`Поворот отменён: деталь не встаёт на лист в этом положении (${Math.round(bbT.x1 - bbT.x0)}×${Math.round(bbT.y1 - bbT.y0)} при поле ${Math.round(usableW)}×${Math.round(usableH)}).`, pl.instanceId);
        return;
      }
      // центр детали орбитит центр группы (+90° CCW в СК листа, y вверх)
      const ob = startBoxes[idx];
      const ocx = ob.bx + ob.bw / 2; const ocy = ob.by + ob.bh / 2;
      const dcx = members.length > 1 ? ccx - (ocy - ccy) : ocx;
      const dcy = members.length > 1 ? ccy + (ocx - ccx) : ocy;
      cand.x = r3((Number(pl.x) || 0) + (dcx - ((bbT.x0 + bbT.x1) / 2)));
      cand.y = r3((Number(pl.y) || 0) + (dcy - ((bbT.y0 + bbT.y1) / 2)));
      cands.push(cand);
    }
    // посадка: resolveSet (магнит к соседям + кламп в лист), затем push, затем полигонная валидация
    const spacing = gapOfSheet(sheet);
    const candBoxes = cands.map((cand) => {
      const bb = placementBBox(partOfInSheet(sheet, cand), cand, sheet);
      return { id: cand.instanceId, bx: bb.x0, by: bb.y0, bw: bb.x1 - bb.x0, bh: bb.y1 - bb.y0 };
    });
    const cg = groupBoxOf(candBoxes);
    const others = sheet.placements.filter((p) => !members.some((m) => m.instanceId === p.instanceId));
    const oboxes = others.map((p) => boxOf(sheet, p));
    const res = resolveSetDrag({
      members: candBoxes, neighbors: oboxes, wx: cg.x0, wy: cg.y0,
      sheetW: W, sheetH: H, margin: trim, spacing, radius: Math.max(spacing, 50),
    });
    let landDx = res ? res.dx : 0;
    let landDy = res ? res.dy : 0;
    const landedBoxes = candBoxes.map((b) => ({ ...b, bx: b.bx + landDx, by: b.by + landDy }));
    let push = null;
    if (oboxes.length && boxesClash(landedBoxes, oboxes, spacing)) {
      const p = pushAside(landedBoxes, oboxes, { sheetW: W, sheetH: H, margin: trim, spacing, horiz: true });
      if (p.size && pushClears(p, landedBoxes, oboxes, spacing)) push = p;
    }
    const snap = snapshotState();
    cands.forEach((cand) => {
      const pl = sheet.placements.find((p) => p.instanceId === cand.instanceId);
      pl.x = r3(cand.x + landDx); pl.y = r3(cand.y + landDy);
      pl.rot = cand.rot; pl.rotation = cand.rotation;
      if (cand.w != null) { pl.w = cand.w; pl.h = cand.h; }
      const bb = placementBBox(partOfInSheet(sheet, pl), pl, sheet);
      pl.w = r3(bb.x1 - bb.x0); pl.h = r3(bb.y1 - bb.y0);
      if (push && push.has(pl.instanceId)) { /* группа не толкается сама */ }
    });
    if (push) {
      for (const [id, dv] of push) {
        const pl = sheet.placements.find((p) => p.instanceId === id);
        if (pl) { pl.x = r3((Number(pl.x) || 0) + dv.dx); pl.y = r3((Number(pl.y) || 0) + dv.dy); }
      }
    }
    const ok = sheetPolygonOk(sheet, placementsChecked(sheet).map((pl) => ({ part: pl.part, placement: pl })))
      && (!opts.bazis || bazisSheetOk(sheet, sheet.placements, opts.saw || {}, (pl) => partOfInSheet(sheet, pl)));
    if (!ok) {
      restoreState(snap);
      reject('Поворот отклонён: после поворота детали не встают без пересечений или нарушены правила пилы БАЗИСА. Деталь возвращена.', anchorPl.instanceId);
      return;
    }
    pushUndo(snap);
    accept();
  }

  function removeSelected() {
    const sheet = result.sheets[selectedSheet];
    const pl = selectedPlacement();
    if (!sheet || !pl) return;
    const members = groupPlacements(sheet, pl);
    const snap = snapshotState();
    for (const m of members) {
      sheet.placements = sheet.placements.filter((p) => p !== m);
      result.unplaced = result.unplaced || [];
      result.unplaced.push({ instanceId: m.instanceId, part_id: m.part_id, reason: 'снято пользователем (не размещено)' });
      result.unplacedInstances = result.unplacedInstances || [];
      result.unplacedInstances.push({ placement: m, groupKey: sheet.groupKey, part: partOfInSheet(sheet, m) });
      selection.delete(m.instanceId);
    }
    selectedInst = null;
    pushUndo(snap);
    accept();
  }

  function placeBack(ui) {
    const meta = result.unplacedInstances?.[ui];
    const entry = result.unplaced?.[ui];
    if (!meta?.placement || !entry) return;
    const target = result.sheets.find((s) => s.groupKey === meta.groupKey) || result.sheets[selectedSheet];
    if (!target) { errorText = 'Нет листов этого материала.'; render(); return; }
    const spot = findSpot(meta.part, meta.placement, target, placementsChecked(target), modeOf(target));
    if (!spot) { errorText = 'Деталь не помещается никуда на листе этого материала.'; render(); return; }
    const snap = snapshotState();
    result.unplaced.splice(ui, 1);
    result.unplacedInstances.splice(ui, 1);
    movePlacementTo(meta.placement, { placements: [] }, target, spot);
    selectedSheet = result.sheets.indexOf(target);
    selection.clear();
    selection.add(meta.placement.instanceId);
    selectedInst = meta.placement.instanceId;
    pushUndo(snap);
    accept();
  }

  function addSheet() {
    const sheet = result.sheets[selectedSheet];
    const g = matGroups.find((x) => x.key === sheet?.groupKey) || matGroups[0];
    const fmt = g?.params?.sheets?.[0] || sheet?.format || { w: 1220, h: 2440 };
    const fresh = {
      groupKey: g?.key || sheet?.groupKey,
      materialName: g?.params?.name || sheet?.materialName || '',
      format: { w: fmt.w, h: fmt.h },
      offset: { x: Number(g?.params?.trimMm) || 0, y: Number(g?.params?.trimMm) || 0 },
      trimMm: Number(g?.params?.trimMm) || 0,
      anchor: undefined,
      placements: [], usedArea: 0, wastePct: 100,
    };
    if (opts.bazis && sheet?.bazisAxis) fresh.bazisAxis = sheet.bazisAxis;
    if (result.source === 'server') fresh.offset = { x: 0, y: 0 };
    const snap = snapshotState();
    result.sheets.push(fresh);
    selectedSheet = result.sheets.length - 1;
    selection.clear();
    selectedInst = null;
    pushUndo(snap);
    changed();
    render();
  }

  function bind(wrap) {
    wrap.querySelectorAll('[data-sheet-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedSheet = Number(btn.dataset.sheetBtn); selectedInst = null; selection.clear(); errorText = '';
        if (typeof opts.onSheetSelect === 'function') opts.onSheetSelect(selectedSheet);
        render();
      });
      btn.addEventListener('dragover', (e) => { e.preventDefault(); btn.classList.add('drop-ok'); });
      btn.addEventListener('dragleave', () => btn.classList.remove('drop-ok'));
      btn.addEventListener('drop', (e) => {
        e.preventDefault();
        btn.classList.remove('drop-ok');
        const ids = String(e.dataTransfer?.getData('text/plain') || '').split(',').filter(Boolean);
        const toIdx = Number(btn.dataset.sheetBtn);
        const toSheet = result.sheets[toIdx];
        if (!ids.length || !toSheet) return;
        const fromIdx = result.sheets.findIndex((s) => ids.every((id) => s.placements.some((p) => p.instanceId === id)));
        if (fromIdx < 0 || fromIdx === toIdx) return;
        const fromSheet = result.sheets[fromIdx];
        if (toSheet.groupKey !== fromSheet.groupKey) { errorText = 'Перенос только между листами того же материала.'; render(); return; }
        const snap = snapshotState();
        for (const id of ids) {
          const pl = fromSheet.placements.find((p) => p.instanceId === id);
          const part = partOfInSheet(fromSheet, pl);
          const spot = findSpot(part, pl, toSheet, placementsChecked(toSheet), modeOf(toSheet));
          if (!spot) {
            restoreState(snap);
            errorText = 'На этом листе нет места для детали.'; render(); return;
          }
          movePlacementTo(pl, fromSheet, toSheet, spot);
        }
        pushUndo(snap);
        selectedSheet = toIdx;
        selection.clear();
        ids.forEach((id) => selection.add(id));
        selectedInst = ids[ids.length - 1];
        accept();
      });
    });
    wrap.querySelectorAll('[data-part-item]').forEach((el) => {
      el.addEventListener('click', (e) => {
        const id = el.dataset.partItem;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          if (selection.has(id)) selection.delete(id);
          else selection.add(id);
          selectedInst = id;
        } else {
          selection.clear();
          selection.add(id);
          selectedInst = id;
        }
        errorText = ''; invalidInst = null;
        render();
      });
      el.addEventListener('dragstart', (e) => {
        const sheet = result.sheets[selectedSheet];
        const ids = sheet && selection.has(el.dataset.partItem)
          ? sheet.placements.filter((p) => selection.has(p.instanceId)).map((p) => p.instanceId)
          : [el.dataset.partItem];
        e.dataTransfer?.setData('text/plain', ids.join(','));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
    });
    const addBtn = wrap.querySelector('[data-add-sheet]');
    if (addBtn) addBtn.addEventListener('click', addSheet);
    const rotBtn = wrap.querySelector('[data-rotate]');
    if (rotBtn) rotBtn.addEventListener('click', () => rotateGroup90(null));
    const undoBtn = wrap.querySelector('[data-undo]');
    if (undoBtn) undoBtn.addEventListener('click', undo);
    const zoomCenter = (factor) => {
      const svg = wrap.querySelector('[data-sheet-svg]');
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      zoomAt(svg, rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    };
    wrap.querySelector('[data-zoom-in]')?.addEventListener('click', () => zoomCenter(1.3));
    wrap.querySelector('[data-zoom-out]')?.addEventListener('click', () => zoomCenter(1 / 1.3));
    wrap.querySelector('[data-zoom-fit]')?.addEventListener('click', () => { view.k = 1; view.x = 0; view.y = 0; applyView(wrap); });
    wrap.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    });
    const remBtn = wrap.querySelector('[data-remove]');
    if (remBtn) remBtn.addEventListener('click', removeSelected);
    wrap.querySelectorAll('[data-place-back]').forEach((b) => b.addEventListener('click', () => placeBack(Number(b.dataset.placeBack))));
    bindCanvasDrag(wrap);
  }

  function drawGuides(svg, sheet, refX, refY) {
    if (!svg) return;
    const host = svg.querySelector('[data-view]') || svg; // направляющие — в контентных СК (pan/zoom)
    svg.querySelectorAll('[data-guide]').forEach((n) => n.remove());
    const { w: W, h: H } = sheetDims(sheet);
    const mk = (attrs) => {
      const ln = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('data-guide', '1');
      ln.setAttribute('class', 'guide');
      for (const [k, v] of Object.entries(attrs)) ln.setAttribute(k, String(r3(v)));
      host.appendChild(ln);
    };
    const ox = canvasLayout(result).xs[result.sheets.indexOf(sheet)] || 0;
    if (refX != null) mk({ x1: ox + refX, y1: 0, x2: ox + refX, y2: H });
    if (refY != null) mk({ x1: ox, y1: H - refY, x2: ox + W, y2: H - refY });
  }

  /** Превью-перерисовка одного <g>: полигон по placement (x,y — в СК листа; холст сдвигает по X). */
  function previewPlacement(svg, sheet, pl, x, y) {
    const el = [...svg.querySelectorAll('[data-inst]')].find((n) => n.dataset.inst === pl.instanceId);
    if (!el || el.dataset.buffer) return;
    const bb = placementBBox(partOfInSheet(sheet, pl), { ...pl, x, y }, sheet);
    const H = Number(sheet.format.h) || 0;
    const ox = canvasLayout(result).xs[result.sheets.indexOf(sheet)] || 0;
    const poly = el.querySelector('polygon');
    if (poly) poly.setAttribute('points', bb.pts.map(([px, py]) => `${r3(ox + px)},${r3(H - py)}`).join(' '));
  }

  function bindCanvasDrag(wrap) {
    const svg = wrap.querySelector('[data-sheet-svg]');
    if (!svg) return;
    let drag = null;
    let marquee = null;
    let pan = null;

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomAt(svg, e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    svg.addEventListener('dblclick', (e) => {
      if (!e.target.closest?.('[data-inst]')) zoomAt(svg, e.clientX, e.clientY, 1.6);
    });

    svg.addEventListener('pointerdown', (e) => {
      if (!result.sheets?.length) return;
      const scale = userPerPx(svg);
      const target = e.target.closest?.('[data-inst]');
      if (e.button === 1 || (!target && e.button === 0 && !e.shiftKey)) {
        // панорама: средний клик где угодно / левый клик по пустому холсту (svg-pan-zoom)
        e.preventDefault();
        pan = { cx: e.clientX, cy: e.clientY, vx: view.x, vy: view.y, upx: scale };
        try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
        return;
      }
      if (!target) {
        // marquee: Shift+drag по пустому холсту (edMarquee оригинала)
        if (!(e.shiftKey && e.button === 0)) return;
        e.preventDefault();
        const wrapEl = svg.closest('.canvas-wrap') || svg.parentElement;
        const box = doc.createElement('div');
        box.className = 'marquee';
        wrapEl.appendChild(box);
        marquee = { box, wrapEl, x0: e.clientX, y0: e.clientY, scale };
        try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
        return;
      }
      if (e.button !== 0) return;
      const additive = !!(e.ctrlKey || e.metaKey || e.shiftKey);
      const startContent = contentPoint(svg, e.clientX, e.clientY);
      const layout = canvasLayout(result);
      if (target.dataset.buffer != null) {
        const inst = (result.unplacedInstances || []).find((i) => (i.placement || i).instanceId === target.dataset.inst);
        if (!inst) return;
        const pl = inst.placement || inst;
        if (!additive) selection.clear();
        selection.add(pl.instanceId);
        selectedInst = pl.instanceId;
        errorText = ''; invalidInst = null;
        let bx = CANVAS_PAD; let by = CANVAS_PAD;
        for (const it of result.unplacedInstances || []) {
          const d = bufferItemDims(it);
          if (it === inst) break;
          by += d.h + 20;
        }
        const d0 = bufferItemDims(inst);
        drag = {
          source: -1, sheet: null,
          members: [{ pl, inst, part: inst.part || pl.part || null, startX: 0, startY: 0, bw: d0.w, bh: d0.h, grabOffX: startContent.x - bx, grabOffY: startContent.y - by }],
          primary: pl, startContent, scale, layout, targetIdx: -1, crossDesired: null,
          moved: false, dx: 0, dy: 0, push: null, refX: null, refY: null,
        };
        try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
        e.preventDefault();
        return;
      }
      const srcIdx = target.dataset.sheet != null ? Number(target.dataset.sheet) : selectedSheet;
      const sheet = result.sheets[srcIdx];
      if (!sheet) return;
      const pl = sheet.placements.find((p) => p.instanceId === target.dataset.inst);
      if (!pl) return;
      if (additive && selection.has(pl.instanceId)) {
        selection.delete(pl.instanceId);
        if (selectedInst === pl.instanceId) selectedInst = null;
        render();
        return; // снято из группы — drag не начинается (как в оригинале)
      }
      if (additive) selection.add(pl.instanceId);
      else if (!selection.has(pl.instanceId)) { selection.clear(); selection.add(pl.instanceId); }
      selectedInst = pl.instanceId;
      errorText = '';
      invalidInst = null;
      if (srcIdx !== selectedSheet) {
        selectedSheet = srcIdx;
        if (typeof opts.onSheetSelect === 'function') opts.onSheetSelect(srcIdx);
      }
      const members = groupPlacements(sheet, pl).map((m) => {
        const bb = boxOf(sheet, m);
        return {
          pl: m, startX: Number(m.x) || 0, startY: Number(m.y) || 0, bw: bb.bw, bh: bb.bh,
          grabOffX: startContent.x - (layout.xs[srcIdx] + bb.x0),
          grabOffY: startContent.y - ((Number(sheet.format?.h) || 0) - bb.y1),
        };
      });
      drag = {
        source: srcIdx, sheet, members, primary: pl,
        startContent, scale, layout, targetIdx: srcIdx, crossDesired: null,
        moved: false, dx: 0, dy: 0, push: null, refX: null, refY: null,
      };
      try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
    });

    svg.addEventListener('pointermove', (e) => {
      if (pan) {
        view.x = pan.vx + (e.clientX - pan.cx) * pan.upx;
        view.y = pan.vy + (e.clientY - pan.cy) * pan.upx;
        applyView(wrap);
        return;
      }
      if (marquee) {
        const wr = marquee.wrapEl.getBoundingClientRect();
        const x = Math.min(e.clientX, marquee.x0) - wr.left;
        const y = Math.min(e.clientY, marquee.y0) - wr.top;
        marquee.box.style.left = `${x}px`;
        marquee.box.style.top = `${y}px`;
        marquee.box.style.width = `${Math.abs(e.clientX - marquee.x0)}px`;
        marquee.box.style.height = `${Math.abs(e.clientY - marquee.y0)}px`;
        return;
      }
      if (!drag) return;
      const cur = contentPoint(svg, e.clientX, e.clientY);
      const ddx = cur.x - drag.startContent.x;
      const ddy = -(cur.y - drag.startContent.y); // экран вниз = лист вниз наоборот
      if (!drag.moved && Math.abs(ddx) + Math.abs(ddy) > 1) drag.moved = true;
      if (!drag.moved) return;
      const layout = drag.layout || canvasLayout(result);
      const targetIdx = cur.x < layout.panelW ? -1 : sheetAtCanvasX(layout, result.sheets, cur.x);
      drag.targetIdx = targetIdx;
      if (targetIdx !== drag.source) {
        // кросс-листовый drag: превью на целевом листе/буфере без resolve/push (валидация на дропе)
        if (targetIdx === -1) {
          if (drag.source >= 0) for (const m of drag.members) previewPlacement(svg, drag.sheet, m.pl, m.startX, m.startY);
          drag.crossDesired = null;
          return;
        }
        const tSheet = result.sheets[targetIdx];
        const tTrim = trimOf(tSheet);
        const tOff = tSheet.offset || { x: 0, y: 0 };
        const { w: TW, h: TH } = sheetDims(tSheet);
        drag.crossDesired = drag.members.map((m) => {
          let x; let y;
          if (drag.source >= 0) { x = m.startX + ddx; y = m.startY + ddy; }
          else { x = (cur.x - layout.xs[targetIdx] - (m.grabOffX || 0)) - (Number(tOff.x) || 0); y = (TH - ((cur.y - (m.grabOffY || 0)) + m.bh)) - (Number(tOff.y) || 0); }
          const loX = tTrim - (Number(tOff.x) || 0); const loY = tTrim - (Number(tOff.y) || 0);
          x = Math.min(Math.max(x, loX), Math.max(TW - tTrim - (Number(tOff.x) || 0) - m.bw, loX));
          y = Math.min(Math.max(y, loY), Math.max(TH - tTrim - (Number(tOff.y) || 0) - m.bh, loY));
          return { m, x: r3(x), y: r3(y) };
        });
        for (const d of drag.crossDesired) previewPlacement(svg, tSheet, d.m.pl, d.x, d.y);
        if (drag.source < 0) {
          for (const d of drag.crossDesired) {
            const el = [...svg.querySelectorAll('[data-inst]')].find((n) => n.dataset.inst === d.m.pl.instanceId && n.dataset.buffer != null);
            const poly = el?.querySelector('polygon');
            if (poly) {
              const x0 = cur.x - (d.m.grabOffX || 0); const y0 = cur.y - (d.m.grabOffY || 0);
              poly.setAttribute('points', `${r3(x0)},${r3(y0)} ${r3(x0 + d.m.bw)},${r3(y0)} ${r3(x0 + d.m.bw)},${r3(y0 + d.m.bh)} ${r3(x0)},${r3(y0 + d.m.bh)}`);
            }
          }
        }
        return;
      }
      if (drag.source < 0) return;
      const sheet = drag.sheet;
      const trim = trimOf(sheet);
      const spacing = gapOfSheet(sheet);
      const { w: W, h: H } = sheetDims(sheet);
      const startBoxes = drag.members.map((m) => boxOf(sheet, { ...m.pl, x: m.startX, y: m.startY }));
      const gb = groupBoxOf(startBoxes);
      const wx = gb.x0 + ddx;
      const wy = gb.y0 + ddy;
      const cx = Math.min(Math.max(wx, trim), Math.max(W - trim - gb.w, trim));
      const cy = Math.min(Math.max(wy, trim), Math.max(H - trim - gb.h, trim));
      const ddx0 = cx - gb.x0;
      const ddy0 = cy - gb.y0;
      const mboxesAt = (dx, dy) => startBoxes.map((b) => ({ ...b, bx: b.bx + dx, by: b.by + dy }));
      const memberIds = new Set(drag.members.map((m) => m.pl.instanceId));
      const oboxes = sheet.placements.filter((p) => !memberIds.has(p.instanceId)).map((p) => boxOf(sheet, p));
      const horiz = Math.abs(ddx0) >= Math.abs(ddy0);
      const want = mboxesAt(ddx0, ddy0);
      let landed = false;
      let push = null;
      let landDx = ddx0; let landDy = ddy0;
      // swap (W32 оригинала): центр одной детали строго внутри ровно одного соседа —
      // меняются местами; проверку «всё чисто» делает pushClears + валидация на дропе
      if (want.length === 1 && oboxes.length) {
        const cb = want[0];
        const ccx = cb.bx + cb.bw / 2; const ccy = cb.by + cb.bh / 2;
        const inside = oboxes.filter((o) => ccx > o.bx && ccx < o.bx + o.bw && ccy > o.by && ccy < o.by + o.bh);
        if (inside.length === 1) {
          const o = inside[0];
          const myOld = startBoxes[0];
          if (myOld.bx >= trim - EPS && myOld.by >= trim - EPS
            && myOld.bx + o.bw <= W - trim + EPS && myOld.by + o.bh <= H - trim + EPS) {
            const sdx = ddx0 + (o.bx - cb.bx); const sdy = ddy0 + (o.by - cb.by);
            const pushMap = new Map([[o.id, { dx: myOld.bx - o.bx, dy: myOld.by - o.by }]]);
            if (pushClears(pushMap, mboxesAt(sdx, sdy), oboxes, spacing)) {
              landed = true; landDx = sdx; landDy = sdy; push = pushMap;
            }
          }
        }
      }
      // PUSH first (W29.8): куда мышь положила — туда и садимся, соседи едут
      if (!landed && want.length && oboxes.length && boxesClash(want, oboxes, spacing)) {
        const p = pushAside(want, oboxes, { sheetW: W, sheetH: H, margin: trim, spacing, horiz });
        if (p.size && pushClears(p, want, oboxes, spacing)) { landed = true; push = p; }
      }
      let dx; let dy; let refX = null; let refY = null;
      if (landed) {
        dx = landDx; dy = landDy;
      } else {
        // магнит — фолбэк, куда push не дотянулся
        const radius = Math.max(spacing, Math.min(5 / (drag.scale || 0.05), 150));
        const res = resolveSetDrag({
          members: startBoxes, neighbors: oboxes, wx, wy,
          sheetW: W, sheetH: H, margin: trim, spacing, radius,
        });
        dx = res ? res.dx : ddx0;
        dy = res ? res.dy : ddy0;
        refX = res ? res.refX : null;
        refY = res ? res.refY : null;
        // opportunistic push на точке посадки — только если лист чистится целиком
        const w2 = mboxesAt(dx, dy);
        const p2 = pushAside(w2, oboxes, { sheetW: W, sheetH: H, margin: trim, spacing, horiz });
        if (p2.size && pushClears(p2, w2, oboxes, spacing)) push = p2;
      }
      drag.dx = dx; drag.dy = dy; drag.push = push; drag.refX = refX; drag.refY = refY;
      // превью: группа + pushed соседи (placement'ы не трогаем до дропа)
      for (const m of drag.members) previewPlacement(svg, sheet, m.pl, m.startX + dx, m.startY + dy);
      if (push) {
        for (const [id, dv] of push) {
          const pl = sheet.placements.find((p) => p.instanceId === id);
          if (pl) previewPlacement(svg, sheet, pl, (Number(pl.x) || 0) + dv.dx, (Number(pl.y) || 0) + dv.dy);
        }
      }
      drawGuides(svg, sheet, landed ? null : refX, landed ? null : refY);
    });

    const finishMarquee = (e) => {
      if (!marquee) return;
      const m = marquee;
      marquee = null;
      m.box.remove();
      // рамка в контентных координатах холста — выделение по всем листам
      const c1 = contentPoint(svg, e.clientX, e.clientY);
      const c0 = contentPoint(svg, m.x0, m.y0);
      const x1 = Math.min(c1.x, c0.x); const x2 = Math.max(c1.x, c0.x);
      const t1 = Math.min(c1.y, c0.y); const t2 = Math.max(c1.y, c0.y);
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey) selection.clear();
      const layout = canvasLayout(result);
      result.sheets.forEach((sh, si) => {
        const shH = Number(sh.format?.h) || 0;
        for (const pl of sh.placements || []) {
          const bb = placementBBox(partOfInSheet(sh, pl), pl, sh);
          const rx0 = layout.xs[si] + bb.x0; const rx1 = layout.xs[si] + bb.x1;
          const ry0 = shH - bb.y1; const ry1 = shH - bb.y0;
          if (rx1 >= x1 && rx0 <= x2 && ry1 >= t1 && ry0 <= t2) selection.add(pl.instanceId);
        }
      });
      render();
    };

    // Кросс-листовый дроп (или в буфер / из буфера): геометрия + правила пилы БАЗИСА.
    const finishCross = (d) => {
      const snap = snapshotState();
      const targetIdx = d.targetIdx;
      if (d.source >= 0) {
        const src = result.sheets[d.source];
        for (const m of d.members) src.placements = src.placements.filter((p) => p !== m.pl);
      } else {
        for (const m of d.members) {
          const arr = result.unplacedInstances || [];
          const i = arr.findIndex((x) => x === m.inst);
          if (i >= 0) arr.splice(i, 1);
          const ui = (result.unplaced || []).findIndex((u) => u.instanceId === m.pl.instanceId);
          if (ui >= 0) result.unplaced.splice(ui, 1);
        }
      }
      if (targetIdx === -1) {
        result.unplacedInstances = result.unplacedInstances || [];
        result.unplaced = result.unplaced || [];
        const srcSheet = d.source >= 0 ? result.sheets[d.source] : null;
        for (const m of d.members) {
          m.pl.x = 0; m.pl.y = 0;
          if (!m.pl.part) m.pl.part = m.part || (srcSheet ? partOfInSheet(srcSheet, m.pl) : null);
          result.unplacedInstances.push({ placement: m.pl, groupKey: srcSheet?.groupKey, part: m.pl.part });
          result.unplaced.push({ instanceId: m.pl.instanceId, part_id: m.pl.part_id, reason: 'снято пользователем (не размещено)' });
          selection.delete(m.pl.instanceId);
        }
        if (selectedInst && d.members.some((m) => m.pl.instanceId === selectedInst)) selectedInst = null;
        pushUndo(snap);
        accept();
        return;
      }
      const tSheet = result.sheets[targetIdx];
      const desired = d.crossDesired || d.members.map((m) => ({ m, x: m.startX, y: m.startY }));
      for (const { m, x, y } of desired) {
        m.pl.x = x; m.pl.y = y;
        if (!m.pl.part) m.pl.part = m.part || (d.source >= 0 ? partOfInSheet(result.sheets[d.source], m.pl) : null);
        tSheet.placements.push(m.pl);
      }
      const itemsOf = (sh) => sh.placements.map((pl) => ({ part: partOfInSheet(sh, pl), placement: pl }));
      let ok = sheetPolygonOk(tSheet, itemsOf(tSheet))
        && (!opts.bazis || bazisSheetOk(tSheet, tSheet.placements, opts.saw || {}, (pl) => partOfInSheet(tSheet, pl)));
      if (!ok) {
        for (const { m } of desired) tSheet.placements = tSheet.placements.filter((p) => p !== m.pl);
        const trial = [...tSheet.placements];
        let all = true;
        for (const { m } of desired) {
          const part = m.part || partOfInSheet(tSheet, m.pl);
          const spot = findSpot(part, m.pl, tSheet, trial.map((pl) => ({ ...pl, part: partOfInSheet(tSheet, pl) })), modeOf(tSheet));
          if (!spot) { all = false; break; }
          m.pl.x = spot.x; m.pl.y = spot.y;
          if (spot.rot != null) m.pl.rot = spot.rot;
          tSheet.placements.push(m.pl);
          trial.push(m.pl);
        }
        ok = all && sheetPolygonOk(tSheet, itemsOf(tSheet))
          && (!opts.bazis || bazisSheetOk(tSheet, tSheet.placements, opts.saw || {}, (pl) => partOfInSheet(tSheet, pl)));
      }
      if (!ok) {
        restoreState(snap);
        reject(opts.bazis
          ? 'Перемещение отклонено: нарушены правила пилы БАЗИСА (полосы, лимиты или повороты) — свободное перемещение доступно только в раскрое без поста.'
          : 'Деталь не помещается на выбранный лист. Позиция возвращена.', d.primary.instanceId);
        return;
      }
      selectedSheet = targetIdx;
      if (typeof opts.onSheetSelect === 'function') opts.onSheetSelect(targetIdx);
      pushUndo(snap);
      accept();
    };

    const finish = (e) => {
      if (pan) { pan = null; return; }
      if (marquee) { finishMarquee(e || { clientX: marquee.x0, clientY: marquee.y0 }); return; }
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.sheet) drawGuides(svg, d.sheet, null, null);
      if (!d.moved) { render(); return; }
      if (d.targetIdx !== undefined && d.targetIdx !== d.source) { finishCross(d); return; }
      const sheet = d.sheet;
      if (!d.dx && !d.dy && !d.push?.size) { render(); return; }
      const snap = snapshotState();
      for (const m of d.members) {
        m.pl.x = r3(m.startX + d.dx);
        m.pl.y = r3(m.startY + d.dy);
      }
      if (d.push) {
        for (const [id, dv] of d.push) {
          const pl = sheet.placements.find((p) => p.instanceId === id);
          if (pl) { pl.x = r3((Number(pl.x) || 0) + dv.dx); pl.y = r3((Number(pl.y) || 0) + dv.dy); }
        }
      }
      // финальный судья — полигоны всего листа (+ правила пилы БАЗИСА у постов)
      const ok = sheetPolygonOk(sheet, placementsChecked(sheet).map((pl) => ({ part: pl.part, placement: pl })))
        && (!opts.bazis || bazisSheetOk(sheet, sheet.placements, opts.saw || {}, (pl) => partOfInSheet(sheet, pl)));
      if (!ok) {
        restoreState(snap);
        reject(opts.bazis
          ? 'Деталь не встаёт здесь без пересечений или нарушает правила пилы БАЗИСА (полосы/лимиты/повороты). Позиция возвращена.'
          : 'Деталь не встаёт здесь без пересечений (push не очистил лист). Позиция возвращена.', d.primary.instanceId);
        return;
      }
      pushUndo(snap);
      accept();
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);

    svg.addEventListener('contextmenu', (e) => {
      const g = e.target.closest?.('[data-inst]');
      if (!g || g.dataset.buffer != null) return;
      e.preventDefault();
      const si = g.dataset.sheet != null ? Number(g.dataset.sheet) : selectedSheet;
      if (Number.isFinite(si)) selectedSheet = si;
      const sheet = result.sheets[selectedSheet];
      const pl = sheet?.placements.find((p) => p.instanceId === g.dataset.inst);
      if (!pl) return;
      selectedInst = pl.instanceId;
      if (!selection.has(pl.instanceId)) { selection.clear(); selection.add(pl.instanceId); }
      rotateGroup90(pl);
    });
  }

  render();
  return {
    render,
    get result() { return result; },
    /** Выбрать лист по индексу в result.sheets без пересоздания редактора. */
    selectSheet(i) {
      const idx = Number(i) || 0;
      if (idx < 0 || idx >= result.sheets.length) return;
      selectedSheet = idx; selectedInst = null; selection.clear(); errorText = ''; invalidInst = null;
      render();
    },
    /** Отменить последнюю правку (тот же стек, что у кнопки/Ctrl+Z). */
    undo,
    get canUndo() { return undoStack.length > 0; },
  };
}
