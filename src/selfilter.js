// selfilter.js — фильтр выделения: критерии отбора узлов модели (панели /
// фурнитура) для панели «Выделение». Чистый ESM без DOM: тестируется в node.
//
// Семантика: внутри группы значений — ИЛИ, между группами — И (AND).
// Пустая группа / выключенный признак = нет ограничения.

import { kindOfCut, ENTITY_KINDS } from './ops/kinds.js';

/** «10-15, 20 21» → Set номеров позиций. Пустая строка → пустой Set. */
export function parsePosSpec(str) {
  const out = new Set();
  for (const tok of String(str || '').split(/[\s,;]+/)) {
    if (!tok) continue;
    const m = tok.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (m) {
      let a = +m[1], b = +m[2];
      if (a > b) [a, b] = [b, a];
      for (let i = a; i <= b; i++) out.add(i);
    } else if (/^\d+$/.test(tok)) out.add(+tok);
  }
  return out;
}

export function walkNodes(root) {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.children || []) walk(c); };
  walk(root);
  return out;
}

export const isPanelN = (n) => !!(n && n.panel && n.type !== 'block');
export const isFastenerN = (n) => !!(n && (n.type === 'fastener' || n.fast));

/** Метка фурнитуры для фильтра «вид крепежа»: материал или имя. */
export function fastenerLabel(n) {
  if (!n) return '';
  return String((n.fast && n.fast.mat) || n.name || '').split(/[\r\n]/)[0].trim();
}

/** Прямоугольный ли это контур: 4 осевыравнивающих отрезка по углам bbox. */
function isRectContour(elems) {
  const outer = (elems || []).filter((e) => e && e.t !== 'list');
  if (outer.length !== 4 || outer.some((e) => e.t !== 'line' || !e.p1 || !e.p2)) return false;
  const pts = outer.map((e) => [e.p1, e.p2]);
  if (pts.some(([a, b]) => Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6)) return false;
  const xs = pts.flat().map((p) => p.x), ys = pts.flat().map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const corners = new Set([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => `${x};${y}`));
  return pts.flat().every((p) => corners.has(`${p.x};${p.y}`));
}

/** Признаки панели для фильтра (byUid — карта uid→узел всей модели). */
export function panelFlags(node, byUid) {
  const p = (node && node.panel) || {};
  const elems = (p.contour && p.contour.elems) || [];
  const fastKinds = new Set();
  for (const h of p.holes || []) {
    if (h && h.fast != null && byUid) {
      const lab = fastenerLabel(byUid.get(String(h.fast)));
      if (lab) fastKinds.add(lab);
    }
  }
  return {
    nonRect: !isRectContour(elems),
    cutouts: elems.some((e) => e && e.t === 'list') || (p.butts || []).some((b) => b && Number(b.cutIndex) >= 0),
    grooveKinds: new Set((p.cuts || []).filter(Boolean).map((c) => kindOfCut(c))),
    holes: (p.holes || []).filter(Boolean).length > 0,
    fastKinds,
    edgeMats: new Set((p.butts || []).filter(Boolean).map((b) => String(b.mat || '').trim()).filter(Boolean)),
    edgeClip: (p.butts || []).some((b) => b && (b.clip === true || b.clip === 1 || b.clip === '1' || b.clip === 'true')),
  };
}

/** Уникальные значения для списков-чекбоксов из текущей модели. */
export function collectFilterValues(root) {
  const nodes = walkNodes(root);
  const byUid = new Map(nodes.map((n) => [String(n.uid), n]));
  const materials = new Set(), edgeMats = new Set(), fastLabels = new Set(), thicknesses = new Set(), grooveKinds = new Set();
  for (const n of nodes) {
    if (isPanelN(n)) {
      const p = n.panel;
      if (p.mat) materials.add(String(p.mat).split(/[\r\n]/)[0].trim());
      if (p.thickness != null) thicknesses.add(Math.abs(Number(p.thickness)) || 0);
      const f = panelFlags(n, byUid);
      f.edgeMats.forEach((m) => edgeMats.add(m));
      f.grooveKinds.forEach((k) => grooveKinds.add(k));
      f.fastKinds.forEach((k) => fastLabels.add(k));
    } else if (isFastenerN(n)) {
      const lab = fastenerLabel(n);
      if (lab) fastLabels.add(lab);
    }
  }
  const numSort = (a, b) => a - b;
  return {
    materials: [...materials].sort((a, b) => a.localeCompare(b, 'ru')),
    edgeMats: [...edgeMats].sort((a, b) => a.localeCompare(b, 'ru')),
    fastLabels: [...fastLabels].sort((a, b) => a.localeCompare(b, 'ru')),
    thicknesses: [...thicknesses].filter(Boolean).sort(numSort),
    grooveKinds: [...grooveKinds].sort((a, b) => ((ENTITY_KINDS[a] || {}).order || 99) - ((ENTITY_KINDS[b] || {}).order || 99)),
  };
}

const has = (set) => !!(set && set.size);

/**
 * Отбор по фильтру. filter:
 * {target:'panel'|'fastener', pos:Set|null, materials:Set, thicknesses:Set,
 *  tex:Set, nonRect, cutouts, grooves:Set(kinds), holes, edges:Set(mats),
 *  edgeClip, withFast, fastKinds:Set}
 * ctx: {posByUid: Map(uid→pos)} — позиции из collectDrawing.
 * Возвращает uid[] (строки).
 */
export function applySelectionFilter(root, filter, ctx = {}) {
  const f = filter || {};
  const nodes = walkNodes(root);
  const byUid = new Map(nodes.map((n) => [String(n.uid), n]));
  const out = [];
  for (const n of nodes) {
    if (f.target === 'fastener') {
      if (!isFastenerN(n)) continue;
      if (has(f.materials) && !f.materials.has(fastenerLabel(n))) continue;
      if (has(f.fastKinds) && !f.fastKinds.has(fastenerLabel(n))) continue;
      out.push(String(n.uid));
      continue;
    }
    if (!isPanelN(n)) continue;
    const p = n.panel;
    if (has(f.pos)) {
      const pos = ctx.posByUid && ctx.posByUid.get(String(n.uid));
      if (pos == null || !f.pos.has(Number(pos))) continue;
    }
    if (has(f.materials) && !f.materials.has(String(p.mat || '').split(/[\r\n]/)[0].trim())) continue;
    if (has(f.thicknesses) && !f.thicknesses.has(Math.abs(Number(p.thickness)) || 0)) continue;
    if (has(f.tex) && !f.tex.has(Number(p.tex) || 0)) continue;
    if (f.nonRect || f.cutouts || has(f.grooves) || f.holes || has(f.edges) || f.edgeClip || f.withFast || has(f.fastKinds)) {
      const fl = panelFlags(n, byUid);
      if (f.nonRect && !fl.nonRect) continue;
      if (f.cutouts && !fl.cutouts) continue;
      if (has(f.grooves) && ![...f.grooves].some((k) => fl.grooveKinds.has(k))) continue;
      if (f.holes && !fl.holes) continue;
      if (has(f.edges) && ![...f.edges].some((m) => fl.edgeMats.has(m))) continue;
      if (f.edgeClip && !fl.edgeClip) continue;
      if (f.withFast && !fl.fastKinds.size) continue;
      if (has(f.fastKinds) && ![...f.fastKinds].some((k) => fl.fastKinds.has(k))) continue;
    }
    out.push(String(n.uid));
  }
  return out;
}
