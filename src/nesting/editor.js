// editor.js — редактор карт раскроя (этап 3 воркспейса, аналог static/editor.js
// оригинала: drag размещений, серверная валидация edit.py там; здесь
// валидация локальная validatePlacement — stateless-эндпоинт PUT не умеет).
//
// Внутренняя модель та же, что у solver/server/export: result.sheets[] с
// placements. Двиг = сдвиг (x,y) размещения (обе семантики anchor это
// соблюдают), поворот = +90° вокруг origin детали с компенсацией bbox-min
// (transformPoint из export.js — единственная геометрия).

import { transformedOuter } from './export.js';
import { instancePartMap } from './group.js';

const EPS = 1e-6;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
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

// --- полигональное пересечение (контуры, не bbox: серверный произвольный
// угол легально кладёт bbox'ы друг на друга) --------------------------------

function bboxOf(pts) {
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
function bboxOverlap(a, b) {
  return a.x0 < b.x1 - EPS && a.x1 > b.x0 + EPS && a.y0 < b.y1 - EPS && a.y1 > b.y0 + EPS;
}
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}
function segIntersect(p1, p2, p3, p4) {
  const d1 = orient(p3[0], p3[1], p4[0], p4[1], p1[0], p1[1]);
  const d2 = orient(p3[0], p3[1], p4[0], p4[1], p2[0], p2[1]);
  const d3 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  const d4 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS))
    && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}
export function polygonsOverlap(a, b) {
  if (!a?.length || !b?.length) return false;
  if (!bboxOverlap(bboxOf(a), bboxOf(b))) return false;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      if (segIntersect(p1, p2, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return pointInPoly(a[0][0], a[0][1], b) || pointInPoly(b[0][0], b[0][1], a);
}

/**
 * Валидация установки размещения на лист.
 * @param {object} a {part, placement, sheet, placements, rotationMode}
 *   placement — кандидат (x/y/rot|rotation); placements — текущие на листе;
 *   ignoreInstanceId — своё текущее размещение не считаем препятствием.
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
      // other.part может отсутствовать для браузерных размещений — деталь
      // подтянет вызывающий через partOf; здесь bbox из w/h как fallback.
      if (polygonsOverlap(bb.pts, ob.pts)) { reasons.push('overlap'); break; }
    }
  }
  return { ok: reasons.length === 0, reasons };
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
  // сетка в СИСТЕМЕ РАЗМЕЩЕНИЯ (bbox-min минус offset для браузерной семантики)
  for (let gy = trim; gy < (Number(sheet.format?.h) || 0); gy += 25) {
    for (let gx = trim; gx < (Number(sheet.format?.w) || 0); gx += 25) {
      const cand = test(gx - (Number(offset.x) || 0), gy - (Number(offset.y) || 0));
      if (cand) return { x: cand.x, y: cand.y };
    }
  }
  return null;
}

/** SVG-разметка листа (полилинии деталей; Y листа -> Y экрана инверсией). */
export function sheetSvgMarkup(sheet, { selectedInstanceId = null, invalidInstanceId = null, partOf = null } = {}) {
  const W = Number(sheet?.format?.w) || 0;
  const H = Number(sheet?.format?.h) || 0;
  if (!(W > 0) || !(H > 0)) return '';
  const trim = trimOf(sheet);
  const Y = (y) => H - y;
  const parts = (sheet.placements || []).map((pl) => {
    const part = pl.part || (partOf ? partOf(pl) : null);
    const bb = placementBBox(part, pl, sheet);
    const pts = bb.pts.map(([x, y]) => `${r3(x)},${r3(Y(y))}`).join(' ');
    const cls = pl.instanceId === invalidInstanceId ? 'part-invalid'
      : pl.instanceId === selectedInstanceId ? 'part-sel' : 'part';
    const cx = (bb.x0 + bb.x1) / 2;
    const cy = Y((bb.y0 + bb.y1) / 2);
    const labelSize = Math.max(14, Math.round(Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) / 8));
    return `<g class="${cls}" data-inst="${esc(pl.instanceId)}">`
      + `<polygon points="${pts}"/>`
      + `<text x="${r3(cx)}" y="${r3(cy)}" font-size="${labelSize}">${esc(pl.part_id)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Лист раскроя" data-sheet-svg>`
    + `<rect class="sheet-frame" x="0" y="0" width="${W}" height="${H}"/>`
    + (trim > 0 ? `<rect class="trim-frame" x="${trim}" y="${trim}" width="${W - 2 * trim}" height="${H - 2 * trim}"/>` : '')
    + parts + '</svg>';
}

const CSS = `
.bv-nest-ed{display:flex;flex-direction:column;gap:var(--bv-sp-2)}
.bv-nest-ed .layout{display:flex;gap:var(--bv-sp-3);align-items:flex-start}
.bv-nest-ed .sheet-list{display:flex;flex-direction:column;gap:var(--bv-sp-1);min-width:210px}
.bv-nest-ed .sheet-btn{text-align:left;height:auto;padding:var(--bv-sp-2) var(--bv-sp-3);white-space:normal}
.bv-nest-ed .sheet-btn.sel{background:var(--bv-selected-bg);color:var(--bv-ink);border-color:var(--bv-selected-line)}
.bv-nest-ed .sheet-btn.drop-ok{border-color:var(--bv-ok)}
.bv-nest-ed .canvas-wrap{flex:1;min-width:0;background:var(--bv-paper);border:1px solid var(--bv-paper-line);border-radius:var(--bv-r-sm);padding:var(--bv-sp-1)}
.bv-nest-ed .canvas-wrap svg{width:100%;height:auto;display:block;touch-action:none}
.bv-nest-ed svg .sheet-frame{fill:none;stroke:var(--bv-ink-2);stroke-width:6}
.bv-nest-ed svg .trim-frame{fill:none;stroke:var(--bv-ink-3);stroke-width:3;stroke-dasharray:18 10}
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
 * onChange(result) после каждой принятой правки.
 * opts: {result, materialGroups|groups, onChange}
 * materialGroups — группы groupParts (для partOf по instanceId и форматов).
 */
export function mountEditor(host, opts = {}) {
  const doc = host.ownerDocument || document;
  ensureStyle(doc);
  const result = opts.result;
  const matGroups = opts.materialGroups || opts.groups || [];
  const index = instancePartMap(matGroups);
  const partOf = (pl) => pl.part || index.get(pl.instanceId) || null;
  const modeOf = (sheet) => {
    const g = matGroups.find((x) => x.key === sheet.groupKey);
    return g?.params?.rotation || null;
  };
  const placementsChecked = (sheet) => (sheet.placements || []).map((pl) => ({ ...pl, part: pl.part || partOf(pl) }));

  let selectedSheet = Math.max(0, Math.min(Number(opts.initialSheetIndex) || 0, Math.max(0, result.sheets.length - 1)));
  let selectedInst = null;
  let invalidInst = null;
  let errorText = '';

  function selectedPlacement() {
    const sheet = result.sheets[selectedSheet];
    return sheet && selectedInst != null
      ? sheet.placements.find((p) => p.instanceId === selectedInst) || null
      : null;
  }

  function render() {
    host.innerHTML = '';
    const wrap = doc.createElement('div');
    wrap.className = 'bv-nest-ed';
    const sheet = result.sheets[selectedSheet];
    const sheetBtns = result.sheets.map((s, i) => {
      const g = matGroups.find((x) => x.key === s.groupKey);
      const label = g?.params?.name || s.materialName || s.groupKey;
      const used = Math.round((100 - (Number(s.wastePct) || 0)) * 10) / 10;
      return `<button type="button" class="sheet-btn${i === selectedSheet ? ' sel' : ''}" data-sheet-btn="${i}">`
        + `Лист ${s.sheetNo ?? i + 1} · ${esc(label)}<br>${s.format?.w}×${s.format?.h} · заполнение ${used}% · отход ${s.wastePct}%</button>`;
    }).join('');
    const partItems = sheet ? sheet.placements.map((pl) => {
      const part = partOf(pl);
      return `<div class="part-item${pl.instanceId === selectedInst ? ' sel' : ''}" draggable="true" data-part-item="${esc(pl.instanceId)}">`
        + `<span>${esc(pl.part_id)}</span><span>${esc(part?.name || '')}</span>`
        + `<span>${Math.round(Number(pl.w) || 0)}×${Math.round(Number(pl.h) || 0)}</span>`
        + `<span>угол ${Math.round(Number(pl.rot ?? pl.rotation) || 0)}°</span></div>`;
    }).join('') : '';
    const sel = selectedPlacement();
    const selPart = sel ? partOf(sel) : null;
    const canRot = sel ? canRotate90(selPart, sel.rot ?? sel.rotation, modeOf(sheet)) : false;
    const unplaced = (result.unplaced || []).map((u, i) => {
      const it = result.unplacedInstances?.[i];
      return `<div class="part-item"><span>${esc(u.part_id)}</span><span>${esc(u.reason)}</span>`
        + `<button type="button" data-place-back="${i}">На лист</button></div>`;
    }).join('');
    wrap.innerHTML = `
      <div class="layout">
        <div class="sheet-list">
          ${sheetBtns}
          <button type="button" data-add-sheet>＋ Лист формата материала</button>
          ${partItems ? `<div class="part-list">${partItems}</div>` : ''}
        </div>
        <div style="flex:1;min-width:0">
          <div class="canvas-wrap" data-canvas>${sheet ? sheetSvgMarkup(sheet, { selectedInstanceId: selectedInst, invalidInstanceId: invalidInst, partOf }) : '<span>Нет листов</span>'}</div>
          <div class="row" style="display:flex;gap:var(--bv-sp-1);flex-wrap:wrap;margin-top:var(--bv-sp-2)">
            <button type="button" data-rotate ${sel && canRot ? '' : 'disabled'} title="${canRot ? 'Повернуть на 90°' : 'Поворот на 90° запрещён: зерно или режим группы'}">Повернуть 90°</button>
            <button type="button" data-remove ${sel ? '' : 'disabled'}>Снять с листа</button>
            <span class="err" role="alert">${esc(errorText)}</span>
          </div>
          ${unplaced ? `<div><div class="hint">Не размещены:</div>${unplaced}</div>` : ''}
        </div>
      </div>`;
    host.appendChild(wrap);
    bind(wrap);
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

  function tryMove(pl, sheetIdx, newX, newY) {
    const sheet = result.sheets[sheetIdx];
    const part = partOf(pl);
    const cand = { ...pl, x: newX, y: newY, part };
    const check = validatePlacement({
      part, placement: cand, sheet,
      placements: sheetIdx === result.sheets.indexOf(sheet) ? placementsChecked(sheet) : placementsChecked(sheet),
      ignoreInstanceId: sheet.placements.includes(pl) ? pl.instanceId : null,
      rotationMode: modeOf(sheet),
    });
    return check;
  }

  function movePlacementTo(pl, fromSheet, toSheet, spot) {
    fromSheet.placements = fromSheet.placements.filter((p) => p !== pl);
    pl.x = spot.x;
    pl.y = spot.y;
    if (fromSheet !== toSheet) pl.part = pl.part || partOf(pl);
    toSheet.placements.push(pl);
    changed();
  }

  function rotateSelected() {
    const sheet = result.sheets[selectedSheet];
    const pl = selectedPlacement();
    if (!sheet || !pl) return;
    const part = partOf(pl);
    const rot0 = Number(pl.rot ?? pl.rotation) || 0;
    if (!rotationAllowed(part, rot0 + 90, modeOf(sheet))) {
      reject('Поворот запрещён: зерно детали не допускает 90°.', pl.instanceId);
      return;
    }
    const before = placementBBox(part, pl, sheet);
    const cand = { ...pl, rot: rot0 + 90, rotation: rot0 + 90 };
    if (pl.anchor !== 'origin' && pl.w != null) { cand.w = pl.h; cand.h = pl.w; }
    const after = placementBBox(part, cand, sheet);
    cand.x = r3(pl.x + (before.x0 - after.x0));
    cand.y = r3(pl.y + (before.y0 - after.y0));
    const check = validatePlacement({
      part, placement: cand, sheet, placements: placementsChecked(sheet),
      ignoreInstanceId: pl.instanceId, rotationMode: modeOf(sheet),
    });
    if (!check.ok) {
      reject(`Поворот отклонён: ${check.reasons.map((r) => REASON_LABEL[r] || r).join(', ')}.`, pl.instanceId);
      return;
    }
    pl.x = cand.x; pl.y = cand.y; pl.rot = cand.rot; pl.rotation = cand.rotation;
    if (cand.w != null) { pl.w = cand.w; pl.h = cand.h; }
    // bbox после поворота 90 — пересчитать честно
    const bb = placementBBox(part, pl, sheet);
    pl.w = r3(bb.x1 - bb.x0); pl.h = r3(bb.y1 - bb.y0);
    accept();
  }

  function removeSelected() {
    const sheet = result.sheets[selectedSheet];
    const pl = selectedPlacement();
    if (!sheet || !pl) return;
    sheet.placements = sheet.placements.filter((p) => p !== pl);
    result.unplaced = result.unplaced || [];
    result.unplaced.push({ instanceId: pl.instanceId, part_id: pl.part_id, reason: 'снято пользователем (не размещено)' });
    // держим instance-метаданные для возврата «На лист»
    result.unplacedInstances = result.unplacedInstances || [];
    result.unplacedInstances.push({ placement: pl, groupKey: sheet.groupKey, part: partOf(pl) });
    selectedInst = null;
    accept();
  }

  function placeBack(ui) {
    const meta = result.unplacedInstances?.[ui];
    const entry = result.unplaced?.[ui];
    if (!meta || !entry) return;
    const target = result.sheets.find((s) => s.groupKey === meta.groupKey) || result.sheets[selectedSheet];
    if (!target) { errorText = 'Нет листов этого материала.'; render(); return; }
    const spot = findSpot(meta.part, meta.placement, target, placementsChecked(target), modeOf(target));
    if (!spot) { errorText = 'Деталь не помещается никуда на листе этого материала.'; render(); return; }
    result.unplaced.splice(ui, 1);
    result.unplacedInstances.splice(ui, 1);
    movePlacementTo(meta.placement, { placements: [] }, target, spot);
    selectedSheet = result.sheets.indexOf(target);
    selectedInst = meta.placement.instanceId;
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
    if (result.source === 'server') fresh.offset = { x: 0, y: 0 };
    result.sheets.push(fresh);
    selectedSheet = result.sheets.length - 1;
    changed();
    render();
  }

  function bind(wrap) {
    wrap.querySelectorAll('[data-sheet-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedSheet = Number(btn.dataset.sheetBtn); selectedInst = null; errorText = '';
        if (typeof opts.onSheetSelect === 'function') opts.onSheetSelect(selectedSheet);
        render();
      });
      btn.addEventListener('dragover', (e) => { e.preventDefault(); btn.classList.add('drop-ok'); });
      btn.addEventListener('dragleave', () => btn.classList.remove('drop-ok'));
      btn.addEventListener('drop', (e) => {
        e.preventDefault();
        btn.classList.remove('drop-ok');
        const inst = e.dataTransfer?.getData('text/plain');
        const fromIdx = result.sheets.findIndex((s) => s.placements.some((p) => p.instanceId === inst));
        const toIdx = Number(btn.dataset.sheetBtn);
        if (fromIdx < 0 || fromIdx === toIdx) return;
        const fromSheet = result.sheets[fromIdx];
        const toSheet = result.sheets[toIdx];
        const pl = fromSheet.placements.find((p) => p.instanceId === inst);
        const part = partOf(pl);
        if (toSheet.groupKey !== fromSheet.groupKey) { errorText = 'Перенос только между листами того же материала.'; render(); return; }
        const spot = findSpot(part, pl, toSheet, placementsChecked(toSheet), modeOf(toSheet));
        if (!spot) { errorText = 'На этом листе нет места для детали.'; render(); return; }
        movePlacementTo(pl, fromSheet, toSheet, spot);
        selectedSheet = toIdx;
        selectedInst = pl.instanceId;
        accept();
      });
    });
    wrap.querySelectorAll('[data-part-item]').forEach((el) => {
      el.addEventListener('click', () => { selectedInst = el.dataset.partItem; errorText = ''; invalidInst = null; render(); });
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', el.dataset.partItem);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
    });
    const addBtn = wrap.querySelector('[data-add-sheet]');
    if (addBtn) addBtn.addEventListener('click', addSheet);
    const rotBtn = wrap.querySelector('[data-rotate]');
    if (rotBtn) rotBtn.addEventListener('click', rotateSelected);
    const remBtn = wrap.querySelector('[data-remove]');
    if (remBtn) remBtn.addEventListener('click', removeSelected);
    wrap.querySelectorAll('[data-place-back]').forEach((b) => b.addEventListener('click', () => placeBack(Number(b.dataset.placeBack))));
    bindCanvasDrag(wrap);
  }

  function bindCanvasDrag(wrap) {
    const svg = wrap.querySelector('[data-sheet-svg]');
    if (!svg) return;
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      const g = e.target.closest?.('[data-inst]');
      if (!g) return;
      const sheet = result.sheets[selectedSheet];
      const pl = sheet?.placements.find((p) => p.instanceId === g.dataset.inst);
      if (!pl) return;
      selectedInst = pl.instanceId;
      errorText = '';
      invalidInst = null;
      const rect = svg.getBoundingClientRect();
      const W = Number(sheet.format.w) || 1;
      drag = {
        pl, sheet, startX: pl.x, startY: pl.y,
        clientX: e.clientX, clientY: e.clientY,
        scale: rect.width > 0 ? W / rect.width : 1,
      };
      try { svg.setPointerCapture(e.pointerId); } catch { /* noop */ }
      e.preventDefault();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.clientX) * drag.scale;
      const dy = -(e.clientY - drag.clientY) * drag.scale; // экран вниз = лист вниз наоборот
      drag.pl.x = drag.startX + dx;
      drag.pl.y = drag.startY + dy;
      const part = partOf(drag.pl);
      const check = validatePlacement({
        part, placement: drag.pl, sheet: drag.sheet,
        placements: placementsChecked(drag.sheet),
        ignoreInstanceId: drag.pl.instanceId, rotationMode: modeOf(drag.sheet),
      });
      invalidInst = check.ok ? null : drag.pl.instanceId;
      // живо перерисовать только полигон выбранной детали + рамку ошибки
      const el = [...svg.querySelectorAll('[data-inst]')].find((n) => n.dataset.inst === drag.pl.instanceId);
      if (el) {
        el.setAttribute('class', check.ok ? 'part-sel' : 'part-invalid');
        const bb = placementBBox(part, drag.pl, drag.sheet);
        const H = Number(drag.sheet.format.h) || 0;
        const poly = el.querySelector('polygon');
        if (poly) poly.setAttribute('points', bb.pts.map(([x, y]) => `${r3(x)},${r3(H - y)}`).join(' '));
      }
    });
    const finish = () => {
      if (!drag) return;
      const { pl, sheet, startX, startY } = drag;
      drag = null;
      const part = partOf(pl);
      const check = validatePlacement({
        part, placement: pl, sheet, placements: placementsChecked(sheet),
        ignoreInstanceId: pl.instanceId, rotationMode: modeOf(sheet),
      });
      if (!check.ok) {
        pl.x = startX; pl.y = startY;
        reject(`Перемещение отклонено: ${check.reasons.map((r) => REASON_LABEL[r] || r).join(', ')}. Деталь возвращена.`, pl.instanceId);
        return;
      }
      accept();
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
  }

  render();
  return {
    render,
    get result() { return result; },
    /** Выбрать лист по индексу в result.sheets без пересоздания редактора. */
    selectSheet(i) {
      const idx = Number(i) || 0;
      if (idx < 0 || idx >= result.sheets.length) return;
      selectedSheet = idx; selectedInst = null; errorText = ''; invalidInst = null;
      render();
    },
  };
}
