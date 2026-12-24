// edgeband.js — ПЕРЕСЧЁТ КРОМОК при редактировании контура детали.
//
// Кромка принадлежит ГРАНИ детали (наружный периметр или вырез) и РЕБРУ этой
// грани (БАЗИС: <butt elem="…" cutIndex="…"/> — индекс ребра в плоском списке
// <contour> + номер грани; -1 = наружный периметр, 0,1,… = вырезы).
//
// Правила (источники — спека §33):
//
//  1. РЕБРО СОХРАНИЛОСЬ (те же концы, другая длина) → кромка остаётся на нём,
//     длина ленты пересчитывается.
//  2. РЕБРО УКОРОЧЕНО (конец обрезан) → кромка остаётся на укороченном ребре
//     (та же полоса материала), длина пересчитывается.
//  3. РЕБРО УДАЛЕНО → кромка удаляется (SolidWorks: осиротевшая ссылка
//     swPersistReferencedObject_Deleted — «Missing Edge», ремонт вручную).
//  4. РЕБРО РАСЩЕПЛЕНО (старый разбит на части) →
//        • БАЗИС (§22.5.5): «если при редактировании контура панели, на кромку
//          которой нанесена облицовка, будут добавлены новые элементы контура,
//          на них облицовочный материал автоматически нанесен не будет»;
//        • наше расширение (по требованию пользователя): кромка наследуется
//          ВСЕМ частям — выключается опцией inherit:false.
//  5. НОВОЕ РЕБРО ВЫРЕЗА (появилось при булевой разности) → кромки нет
//     (БАЗИС §22.5.5). Части стороны, сохранившие кромку, — их рёбра
//     «укорочены» относительно старой стороны → кромка на них остаётся.
//
// Никогда не переносим кромку «по сходству геометрии» на постороннее ребро:
// это противоречит и БАЗИС §22.5.5, и «ремонту вручную» в SolidWorks.

import { pointOnElem, bazisCutIndex, faceLoops } from './contours.js';

const TOL = 0.6;

/** Совпадают ли точки. */
const near = (a, b, tol = TOL) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= tol;

/** Длина ребра. */
export function edgeLen(e) {
  if (!e) return 0;
  if (e.t === 'line') return Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
  if (e.t === 'arc') {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let sw = norm(a2 - a1);
    if (e.dir === false) sw = sw - Math.PI * 2;
    return Math.abs(sw) * r;
  }
  if (e.t === 'circle') return 2 * Math.PI * (e.r || 0);
  return 0;
}

/** Одинаковые концы (в любом порядке). */
function sameEnds(a, b) {
  return (near(a.p1, b.p1) && near(a.p2, b.p2)) || (near(a.p1, b.p2) && near(a.p2, b.p1));
}

/**
 * Как новое ребро соотносится со старым:
 *   'same' — те же концы (ребро сохранено, может измениться длина);
 *   'part' — новое ребро целиком лежит на старом (укорочение ИЛИ часть
 *            расщеплённой стороны; различие — по числу таких рёбер);
 *   null   — не связано.
 */
export function relateEdge(oldE, newE) {
  if (!oldE || !newE) return null;
  if (sameEnds(oldE, newE)) return 'same';
  if (pointOnElem(newE.p1, oldE) && pointOnElem(newE.p2, oldE)) return 'part';
  return null;
}

/**
 * Пересчитать кромки панели после правки контура.
 *
 * @param {object} panel панель детали (копия; её butts перезаписываются)
 * @param {object} newContour новый контур (плоский список рёбер)
 * @param {object} oldContour контур до правки
 * @param {object} [opts] {inherit:boolean} — наследовать кромку на новые
 *        сегменты при расщеплении (наше расширение; по умолчанию включено,
 *        в БАЗИС §22.5.5 — выключено)
 * @returns {{changed:number, dropped:number, moved:number, added:number}}
 */
export function remapButts(panel, newContour, oldContour, opts = {}) {
  const inherit = opts.inherit !== false;
  const oldElems = ((oldContour && oldContour.elems) || (panel && panel.contour && panel.contour.elems) || []);
  const newElems = ((newContour && newContour.elems) || []);
  const butts = (panel && panel.butts) || [];

  const out = [];
  let changed = 0, dropped = 0, moved = 0, added = 0;

  for (const b of butts) {
    const oldE = oldElems[Number(b.elem)];
    if (!oldE) { dropped++; continue; }
    const rel = newElems.map(e => relateEdge(oldE, e));
    const same = [], part = [];
    rel.forEach((r, i) => { if (r === 'same') same.push(i); else if (r === 'part') part.push(i); });
    let idxs = [];
    if (same.length) idxs = same;
    else if (part.length === 1) idxs = part;            // укорочение
    else if (part.length > 1) idxs = inherit ? part : part.slice(0, 1);  // расщепление
    if (!idxs.length) { dropped++; continue; }
    for (const i of idxs) {
      const e = newElems[i];
      const L = edgeLen(e);
      const nb = { ...b, elem: i, len: +L.toFixed(2) };
      if (Math.abs((b.len || 0) - L) > 0.5) changed++;
      if (Number(b.elem) !== i) moved++;
      out.push(nb);
    }
    if (idxs.length > 1) added += idxs.length - 1;
  }
  if (panel) panel.butts = out;
  return { changed, dropped, moved, added };
}

/**
 * Пересчитать кромки панели после правки контура С УЧЁТОМ ИСТОЧНИКА ребра.
 *
 * Главное отличие от remapButts: ребро опознаётся не только по геометрии, но и
 * по УСТОЙЧИВОМУ идентификатору (id сущности скетча). Это то, что нужно при
 * растяжении стороны: концы сместились — по геометрии это уже «другое» ребро,
 * но кромка обязана остаться на своей стороне (SolidWorks: persistent
 * reference ID; в нашем случае — id сущности).
 *
 * Порядок:
 *   1) кромка нашла своё ребро по источнику (id) → едет вместе с ним;
 *   2) иначе — геометрия (как в remapButts): то же ребро → кромка едет;
 *      укорочение → кромка остаётся; расщепление → наследование частям
 *      (inherit, по умолчанию включено — наше расширение к БАЗИС §22.5.5);
 *   3) ребро не найдено → кромка снимается (SolidWorks «Missing Edge»).
 *
 * @param {object} panel панель детали (копия; её butts перезаписываются)
 * @param {object} newContour новый контур {elems}
 * @param {object} oldContour контур до правки {elems}
 * @param {object} [opts] {inherit, src, oldSrc, newSrc}
 *        src   — источник (id ребра) каждой кромки;
 *        oldSrc — источник каждого ребра старого контура;
 *        newSrc — источник каждого ребра нового контура.
 * @returns {{butts:Array, src:Array, changed:number, dropped:number, moved:number, added:number}}
 */
export function remapButtsBySource(panel, newContour, oldContour, opts = {}) {
  const inherit = opts.inherit !== false;
  const oldElems = ((oldContour && oldContour.elems) || []);
  const newElems = ((newContour && newContour.elems) || []);
  const src = opts.src || [];
  const oldSrc = opts.oldSrc || [];
  const newSrc = opts.newSrc || [];
  const butts = (panel && panel.butts) || [];

  const out = [], outSrc = [];
  let changed = 0, dropped = 0, moved = 0, added = 0;

  const take = (b, i, eid) => {
    const e = newElems[i];
    if (!e) return;
    const L = edgeLen(e);
    const ci = Number(b.cutIndex == null ? -1 : b.cutIndex);
    // защита от дублей: если кромка с таким (elem, cutIndex) уже есть — пропускаем
    if (out.some(x => Number(x.elem) === i && Number(x.cutIndex == null ? -1 : x.cutIndex) === ci)) return;
    if (Math.abs((b.len || 0) - L) > 0.5) changed++;
    if (Number(b.elem) !== i) moved++;
    out.push({ ...b, elem: i, len: +L.toFixed(2) });
    outSrc.push(eid == null ? null : eid);
  };

  butts.forEach((b, k) => {
    const eid = src[k] != null ? src[k]
      : (oldSrc[Number(b.elem)] != null ? oldSrc[Number(b.elem)] : null);
    const oldE = oldElems[Number(b.elem)];
    // 1) по источнику — находим сегмент с тем же ID
    let srcIdx = -1;
    if (eid != null) {
      for (let i = 0; i < newSrc.length; i++) if (newSrc[i] === eid) { srcIdx = i; break; }
    }
    // 2) геометрия — сегменты, относящиеся к исходному ребру
    let geoHits = [];
    if (oldE) {
      const rel = newElems.map(e => relateEdge(oldE, e));
      rel.forEach((r, i) => { if (r === 'same' || r === 'part') geoHits.push(i); });
    }
    // Точка входа: source-матч найден.
    if (srcIdx >= 0) {
      take(b, srcIdx, eid);
      // Если inherit и исходное ребро было РАЗБИТО (оригинал укоротился, а
      // новое ребро создано) — наследуем на НОВЫЕ сегменты. Новый = его id
      // отсутствует в oldSrc (был создан при разбиении, а не существовал ранее).
      // Это отсекает посторонние рёбра (пазы и т.п.), которые просто лежат
      // на исходной линии, но существовали до правки.
      if (inherit && oldE && oldSrc && oldSrc.length) {
        for (const i of geoHits) {
          if (i === srcIdx) continue;
          const nid = newSrc[i];
          const isNew = nid != null && !oldSrc.includes(nid);
          if (isNew) { take(b, i, nid); added++; }
        }
      }
      return;
    }
    // 3) источник не найден — геометрический fallback (как в оригинале)
    if (!oldE) { dropped++; return; }
    const same = geoHits.filter(i => {
      const e = newElems[i];
      return e && oldE && sameEnds(oldE, e);
    });
    const part = geoHits.filter(i => !same.includes(i));
    if (same.length === 1) { take(b, same[0], newSrc[same[0]] != null ? newSrc[same[0]] : null); return; }
    if (same.length > 1) { take(b, same[0], null); return; }
    if (part.length === 1) { take(b, part[0], newSrc[part[0]] != null ? newSrc[part[0]] : null); return; }
    if (part.length > 1) {
      const list = inherit ? part : part.slice(0, 1);
      list.forEach((i, n) => {
        take(b, i, null);
        if (n) added++;
      });
      return;
    }
    dropped++;
  });
  // Пересчитываем cutIndex по НОВЫМ граням контура: при изменении контура
  // нумерация граней может сдвинуться, и cutIndex кромки должен соответствовать
  // грани, к которой относится её ребро в новом контуре.
  if (newContour && newContour.elems && newContour.elems.length) {
    const newFaces = faceLoops(newContour);
    for (const b of out) {
      const elem = Number(b.elem);
      for (const f of newFaces) {
        if ((f.idx || []).includes(elem)) { b.cutIndex = f.cutIndex; break; }
      }
    }
  }
  if (panel) panel.butts = out;
  return { butts: out, src: outSrc, changed, dropped, moved, added };
}

/**
 * Назначить кромку на ребро контура.
 * @param {object} panel панель детали (копия)
 * @param {Array} elems плоский список рёбер контура
 * @param {number} elem индекс ребра
 * @param {object} butt параметры кромки {mat, matArt, sign, thick, width, …}
 * @param {number} [cutIndex] номер грани (-1 — наружный периметр)
 * @returns {object|null} созданная кромка
 */
export function assignButt(panel, elems, elem, butt, cutIndex = -1) {
  const e = (elems || [])[elem];
  if (!e) return null;
  // uid — постоянный идентификатор кромки для стабильной нумерации в UI
  // (не зависит от индекса в массиве butts, который сдвигается при удалении)
  const maxUid = (panel.butts || []).reduce((m, b) => Math.max(m, Number(b.uid) || 0), 0);
  const nb = {
    uid: maxUid + 1,
    mat: butt.mat || '', matArt: butt.matArt || '', sign: butt.sign || '',
    thick: butt.thick != null ? butt.thick : 1,
    width: butt.width != null ? butt.width : 19,
    allow: butt.allow != null ? butt.allow : 1,
    clip: butt.clip !== undefined ? butt.clip : true,
    over: butt.over != null ? butt.over : 0,
    elem,
    cutIndex,
    len: +edgeLen(e).toFixed(2)
  };
  panel.butts = (panel.butts || []).filter(b => !(Number(b.elem) === elem && Number(b.cutIndex) === cutIndex));
  panel.butts.push(nb);
  return nb;
}

/** Снять кромку с ребра. */
export function removeButt(panel, elem, cutIndex = -1) {
  const before = (panel.butts || []).length;
  panel.butts = (panel.butts || []).filter(b => !(Number(b.elem) === elem && Number(b.cutIndex) === cutIndex));
  return panel.butts.length < before;
}

/** Есть ли кромка на ребре. */
export function buttAt(panel, elem, cutIndex = -1) {
  return (panel.butts || []).find(b => Number(b.elem) === elem && Number(b.cutIndex) === cutIndex) || null;
}

/** cutIndex по умолчанию для нового ребра (грань определяется по геометрии). */
export { bazisCutIndex };

/** Расстояние от точки до ребра. */
export function distToEdge(p, e) {
  if (!p || !e || !e.p1 || !e.p2) return 1e9;
  if (e.t === 'line') {
    const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) return Math.hypot(p.x - e.p1.x, p.y - e.p1.y);
    let t = ((p.x - e.p1.x) * dx + (p.y - e.p1.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (e.p1.x + t * dx), p.y - (e.p1.y + t * dy));
  }
  if (e.t === 'arc' && e.c) {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    return Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - r);
  }
  if (e.t === 'circle' && e.c) return Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - (e.r || 0));
  return 1e9;
}

/** Ближайшее ребро контура под точкой (в пикселях мира — вызывающий пересчитывает). */
export function pickEdgeAt(elems, p, tol = 12) {
  let best = -1, bestD = tol;
  (elems || []).forEach((e, i) => {
    const d = distToEdge(p, e);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
