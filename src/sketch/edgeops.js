// edgeops.js — ОПЕРАЦИИ С КРОМКАМИ детали (назначение / замена / снятие).
//
// Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и РЕБРУ этой
// грани — в БАЗИС это пара: <butt elem="…" cutIndex="…"/>, где elem — индекс
// ребра в ПЛОСКОМ списке <contour>, а cutIndex — номер грани (-1 = наружный
// периметр, 0,1,… = вырезы).
//
// Здесь — чистые функции над панелью детали: их используют и 2D-режим
// (редактор скетча), и 3D-режим (пакетное редактирование у выделенных/всех
// деталей). Никаких DOM/three — модуль пригоден для юнит-тестов.

import { panelLoops, flattenLoops, facesOfPanel, loopTitle } from './contours.js';
import { edgeLen } from './edgeband.js';

const DEFAULT_MAT = 'Кромка 1×19';

/** Ключ кромки (ребро + грань) — для поиска и замены. */
export function buttKey(b) {
  return Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex);
}

/**
 * Плоский контур детали в формате БАЗИС + карта индексов.
 * @returns {{ccw:boolean, elems:Array, map:Array<{loop,local,global}>}}
 */
export function flatContour(panel) {
  const c = (panel && panel.contour) || null;
  if (!c || !c.elems || !c.elems.length) return { ccw: true, elems: [], map: [] };
  const flat = flattenLoops(panelLoops({ contour: c }));
  // порядок элементов — по глобальному индексу: для плоского контура БАЗИС это
  // ИСХОДНЫЙ порядок (индексы кромок остаются верными), для вложенного —
  // новые индексы по порядку петель (наружный периметр, затем вырезы)
  const order = flat.map.map((_, i) => i).sort((a, b) => flat.map[a].global - flat.map[b].global);
  return {
    ccw: c.ccw !== false,
    elems: order.map(i => flat.elems[i]),
    map: order.map(i => flat.map[i])
  };
}

/**
 * Привести контур детали к ПЛОСКОМУ виду БАЗИС (наружный периметр, затем вырезы).
 * В нашей выгрузке вырезы лежат вложенными списками (<e t="list">), а БАЗИС
 * ждёт плоский список <e> — с указанием грани в cutIndex кромки.
 * Кромки на рёбрах наружного периметра сохраняются (их индексы не меняются),
 * кромки на вложенных списках теряются (их индексы неоднозначны).
 * @returns {{changed:boolean, dropped:number}}
 */
export function normalizePanelContour(panel) {
  const c = panel && panel.contour;
  if (!c || !c.elems || !c.elems.length) return { changed: false, dropped: 0 };
  if (!c.elems.some(e => e && e.t === 'list')) return { changed: false, dropped: 0 };
  const topCount = c.elems.filter(e => e && e.t !== 'list').length;
  const flat = flatContour(panel);
  const old = panel.butts || [];
  const keep = old.filter(b => Number(b.elem) < topCount);
  const dropped = old.length - keep.length;
  panel.contour = { ccw: c.ccw !== false, elems: flat.elems };
  panel.butts = keep;
  return { changed: true, dropped };
}

/**
 * ГРАНИ детали с их рёбрами — для пакетного редактора кромок.
 * Источник правды — cutIndex самих кромок (БАЗИС); рёбра без кромок
 * распределяются по геометрии (facesOfPanel).
 * @returns {Array<{loop:number, cutIndex:number, title:string, idx:number[],
 *                  elems:Array, len:number, butts:number}>}
 */
export function edgeGroups(panel) {
  const faces = facesOfPanel(panel);
  const butts = (panel && panel.butts) || [];
  return faces.map(f => {
    const idx = (f.idx || []).slice();
    return {
      loop: f.loop,
      cutIndex: f.cutIndex,
      title: loopTitle(f.loop),
      idx,
      elems: f.elems || [],
      len: (f.elems || []).reduce((s, e) => s + edgeLen(e), 0),
      butts: butts.filter(b => idx.indexOf(Number(b.elem)) >= 0
        && Number(b.cutIndex == null ? -1 : b.cutIndex) === Number(f.cutIndex)).length
    };
  });
}

/**
 * Назначить кромку на указанные рёбра (граней).
 * @param {object} panel панель детали (мутируется)
 * @param {Array<{elem:number, cutIndex:number}>} targets рёбра-цели
 * @param {object} params {mat, thick, width}
 * @returns {{added:number}}
 */
export function assignButtsTo(panel, targets, params = {}) {
  const mat = params.mat || DEFAULT_MAT;
  const matArt = params.matArt != null ? String(params.matArt) : mat;
  const sign = params.sign != null ? String(params.sign) : (params.matArt != null ? String(params.matArt) : mat);
  const thick = params.thick != null ? Number(params.thick) : 1;
  const width = params.width != null ? Number(params.width) : 19;
  const elems = (panel.contour && panel.contour.elems) || [];
  const keys = new Set((targets || []).map(t => buttKey(t)));
  const out = (panel.butts || []).filter(b => !keys.has(buttKey(b)));
  let added = 0;
  // uid — постоянный идентификатор кромки для стабильной нумерации в UI
  let nextUid = (panel.butts || []).reduce((m, b) => Math.max(m, Number(b.uid) || 0), 0) + 1;
  for (const t of targets || []) {
    const e = elems[Number(t.elem)];
    if (!e) continue;
    out.push({
      uid: nextUid++,
      mat, matArt, sign,
      thick, width,
      allow: params.allow != null ? Number(params.allow) : 1,
      clip: params.clip != null ? !!params.clip : true,
      over: params.over != null ? Number(params.over) : 0,
      elem: Number(t.elem),
      cutIndex: Number(t.cutIndex == null ? -1 : t.cutIndex),
      len: +edgeLen(e).toFixed(2)
    });
    added++;
  }
  panel.butts = out;
  return { added };
}

/**
 * Заменить облицовку (БАЗИС §9.2 «Замена облицовки»): у кромок с материалом
 * `from` (пусто — у всех) ставим новый материал/толщину/ширину.
 * @returns {{changed:number}}
 */
export function replaceButts(panel, opts = {}) {
  const from = opts.from == null || opts.from === '' ? null : String(opts.from);
  const mat = opts.mat || '';
  const thick = opts.thick != null ? Number(opts.thick) : null;
  const width = opts.width != null ? Number(opts.width) : null;
  let changed = 0;
  panel.butts = (panel.butts || []).map(b => {
    if (from && String(b.mat || '') !== from) return b;
    const nb = { ...b };
    if (mat) {
      nb.mat = mat;
      nb.matArt = opts.matArt != null ? String(opts.matArt) : mat;
      nb.sign = opts.sign != null ? String(opts.sign) : (opts.matArt != null ? String(opts.matArt) : mat);
    }
    if (thick != null) nb.thick = thick;
    if (width != null) nb.width = width;
    if (opts.allow != null) nb.allow = Number(opts.allow);
    if (opts.clip != null) nb.clip = !!opts.clip;
    if (opts.over != null) nb.over = Number(opts.over);
    changed++;
    return nb;
  });
  return { changed };
}

/**
 * Снять кромки: все или только у выбранных граней (keepFaces — набор cutIndex).
 * @returns {{removed:number}}
 */
export function clearButts(panel, opts = {}) {
  const before = (panel.butts || []).length;
  const keep = opts.keepFaces ? new Set([...opts.keepFaces].map(Number)) : null;
  panel.butts = (panel.butts || []).filter(b => {
    if (!keep) return false;
    return keep.has(Number(b.cutIndex == null ? -1 : b.cutIndex));
  });
  return { removed: before - panel.butts.length };
}

/**
 * Материалы кромок детали (уникальные) — для списка «по типу материала»
 * (БАЗИС §9.2: замена облицовки по типу материала).
 */
export function buttMaterials(panel) {
  return [...new Set((panel && panel.butts || []).map(b => b.mat).filter(Boolean))].sort();
}
