// detail.js — ЛИСТ ДЕТАЛИ: вид панели с размерами по БАЗИС, таблица сверления,
// пазы, кромки, «лицевая в модели», штамп позиции.
//
// Геометрия строится в системе панели (мм, Y вверх) и переводится в лист
// аффинным преобразованием (масштаб + переворот Y + зеркало X для «спины»).
//
// ВАЖНО: уровни размерных линий и отступы считаются в МИЛЛИМЕТРАХ ЛИСТА,
// а не панели: иначе на масштабе 1:10 тексты размеров наезжают друг на друга.

import { contourToSketchModel } from '../sketch/bazis.js';
import { opsToSketch, endHoleRect, cutSide } from '../sketch/ops.js';
import { autoDims, visibleHoles } from '../sketch/autodim.js';
import { buildHoleTable, holeType, HOLE } from '../ops/holetable.js';
import { edgeRows, edgeGeometry } from '../sketch/edges.js';
import { isCcw, arcSweepRad } from '../contour.js';
import { contourBBox } from '../ops/edit.js';
import { line, poly, circle, rect, text, arcToCubics, textWidth } from './scene.js';
import { fmtNum, fitScale, detailScale } from './format.js';
import {
  grooveGeom, grooveOutline, grooveVisibleOn, grooveSideText, grooveEdgeOffset,
  drawGrooveSection, SECTION_VIEW, panelPolygon, clipLoopToPolygon
} from './groove.js';

/**
 * Раскладка размеров в листе (мм листа) — по замерам реальных чертежей
 * БАЗИС (docs/basis-drawing-reference.md):
 *   * первая размерная линия — 10.4 мм от детали, шаг уровней 9 мм;
 *   * текст ВСЕГДА строго на своей линии: горизонтальный — НАД линией
 *     (зазор 1.6 мм), вертикальный — СЛЕВА от линии (зазор 1.6 мм);
 *   * полоса между деталью и первой линией остаётся свободной — в ней
 *     живут выноски номеров кромок.
 */
export const DIM_LAYOUT = {
  gap: 10.4,    // от детали до ближней размерной линии — замер БАЗИС
  level: 0,     // шаг между уровнями — считается от текста (см. planDims)
  text: 1.6,    // зазор между линией и текстом (замер БАЗИС)
  pad: 2.6,     // «нижний» отступ между цепочками: up padding + текст + down padding
  ext: 1.5      // отступ выносной линии от размерной линии
};

function dimLayout(format) {
  const d = (format && format.detail) || {};
  return {
    ...DIM_LAYOUT,
    gap: d.dimFirstGap != null ? d.dimFirstGap : DIM_LAYOUT.gap,
    level: d.dimChainGap != null ? d.dimChainGap : DIM_LAYOUT.level,
    text: d.dimTextGap != null ? d.dimTextGap : DIM_LAYOUT.text,
    padTop: d.dimPadTop != null ? d.dimPadTop : 0,
    padBottom: d.dimPadBottom != null ? d.dimPadBottom : 0,
    padLeft: d.dimPadLeft != null ? d.dimPadLeft : 0,
    padRight: d.dimPadRight != null ? d.dimPadRight : 0
  };
}

/**
 * Колонки таблиц: ключ → заголовок. Ключи используются в format.layout.tables
 * (состав и порядок колонок настраиваются в редакторе компоновки).
 */
export const OPS_COLS = { n: '№', d: 'D', h: 'H', x: 'X', y: 'Y', type: 'Тип' };
export const EDGE_COLS = { n: '№', mat: 'Материал', art: 'Артикул', t: 'Т', w: 'Ш', len: 'Длина', clip: 'Подрезка', allow: 'Припуск' };
export const GROOVE_COLS = { n: 'Паз', w: 'W', d: 'D', side: 'Сторона', off: 'Отступ' };
export const OPS_COL_KEYS = ['n', 'd', 'h', 'x', 'y', 'type'];
export const EDGE_COL_KEYS = ['n', 'mat', 'art', 't', 'w', 'len', 'clip', 'allow'];
export const GROOVE_COL_KEYS = ['n', 'w', 'd', 'side', 'off'];

/** Заголовки таблицы: базовые + пользовательские переименования. */
function tableLabels(base, extra) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra || {})) {
    const title = String(value || '').trim();
    if (title) out[key] = title;
  }
  return out;
}

/** Прочерк вместо пустого значения в таблице кромок. */
export const EDGE_MAT_FALLBACK = '—';

/**
 * Сортировка строк ВНУТРИ групп: сами группы остаются в порядке БАЗИС
 * (иначе разорвётся шапка группы), внутри группы строки идут по ключу.
 */
function sortRows(rows, sort, ascending, valueOf) {
  if (!sort || sort === 'index') return rows;
  const dir = ascending ? 1 : -1;
  const groups = [];
  let cur = null;
  for (const r of rows) {
    if (!cur || cur.group !== r.group) { cur = { group: r.group, items: [] }; groups.push(cur); }
    cur.items.push(r);
  }
  const out = [];
  for (const g of groups) {
    g.items.sort((a, b) => {
      const va = valueOf(a), vb = valueOf(b);
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va).localeCompare(String(vb), 'ru') * dir;
      }
      return ((va || 0) - (vb || 0)) * dir;
    });
    out.push(...g.items);
  }
  return out;
}

/** Скетч панели: контур + операции (тот же, что в 2D-редакторе). */
export function panelSketch(panel) {
  const sk = contourToSketchModel(panel.contour);
  if (!sk) return null;
  opsToSketch(panel, Math.abs(panel.thickness || 16), sk);
  return sk;
}

/** Габарит панели в системе панели. */
function partBox(panel) {
  const b = contourBBox(panel.contour);
  return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, w: b.x1 - b.x0, h: b.y1 - b.y0 };
}

function coaxialOppositeHoleIndices(sk, face) {
  if (face !== 'bottom') return [];
  const top = visibleHoles(sk, 'top').filter(h => h.side === 'top');
  return visibleHoles(sk, 'bottom').filter(h => h.side === 'bottom' && top.some(t =>
    Math.abs(t.x - h.x) < 0.05 && Math.abs(t.y - h.y) < 0.05
  )).map(h => h.idx);
}

/** Содержимое вида для одной стороны панели. */
export function viewContent(part, face, format, k) {
  const panel = part.panel;
  const thk = Math.abs(panel.thickness || 16);
  const sk = panelSketch(panel);
  const box = partBox(panel);
  // все отверстия (в т.ч. с другой стороны) — на виде чужие рисуются пунктиром
  const holes = sk ? visibleHoles(sk, face, true) : [];
  const dims = (sk && format.detail.dims) ? autoDims(sk, { face, skipHoleIdx: coaxialOppositeHoleIndices(sk, face) }).dims : [];
  const cuts = (panel.cuts || []).map((c, i) => ({ cut: c, i, side: cutSide(c, thk) }))
    .filter(c => c.side === 'both' || c.side === (face === 'top' ? 'top' : 'bottom'));
  const edges = format.detail.edges ? edgeRows(panel) : [];
  const edgeGeom = format.detail.edges ? edgeGeometry(panel) : [];
  const content = { face, box, holes, dims, cuts, edges, edgeGeom, sk, thk };
  content.dimPlan = planDims(content, format, k);
  return content;
}

/** Уровни цепочек: сколько уровней занимают размеры по каждой оси. */
function dimLevels(content) {
  let xL = 0, yL = 0;
  for (const d of content.dims) {
    if (d.kind !== 'chain') continue;
    if (d.axis === 'x') xL = Math.max(xL, d.level || 1);
    else yL = Math.max(yL, d.level || 1);
  }
  return { xL, yL };
}

/** Поля, которые занимают размеры вокруг детали (мм листа на масштабе 1). */
export function dimMargins(content, lay = DIM_LAYOUT) {
  const plan = content.dimPlan || {
    gapX: lay.level, gapY: lay.level, nTop: 0, nBottom: 0, nLeft: 0, nRight: 0, ySide: 'right',
    textH: 3, subCount: { left: 1, right: 1, top: 1, bottom: 1 }
  };
  const tH = plan.textH || 3;
  const sc = plan.subCount || { left: 1, right: 1, top: 1, bottom: 1 };
  const subStep = tH + lay.text + 0.6;     // шаг подлиний (цепочки в одном уровне)
  const sub = side => Math.max(0, (sc[side] || 1) - 1) * subStep;
  // ВЕРХ: текст горизонтальной цепочки — НАД линией (в сторону поля).
  const top = lay.gap + Math.max(0, plan.nTop - 1) * plan.gapX + lay.text + tH + sub('top') + (lay.padTop || 0);
  // НИЗ: под цепочками — линия габаритного размера (X); она занимает тот же
  // шаг, что и цепочки, поэтому её текст помещается в поле без «провала».
  const bottom = lay.gap + plan.nBottom * plan.gapX + lay.text + tH * 0.85 + sub('bottom') + (lay.padBottom || 0);
  // ЛЕВО/ПРАВО: текст вертикальной цепочки — СЛЕВА от её линии. Для цепочек
  // слева это наружу (место нужно), для цепочек справа — внутрь.
  const chainSide = n => lay.gap + Math.max(0, n - 1) * plan.gapY;
  const leftChains = chainSide(plan.nLeft) + lay.text + tH + sub('left') + (lay.padLeft || 0);
  const rightChains = chainSide(plan.nRight) + sub('right') + (lay.padRight || 0);
  // линия габаритного размера Y — за цепочками своей стороны, тем же шагом
  const overallLeft = lay.gap + plan.nLeft * plan.gapY + lay.text + tH + (lay.padLeft || 0);
  const overallRight = lay.gap + plan.nRight * plan.gapY + lay.text + tH + (lay.padRight || 0);
  return {
    top,
    bottom,
    left: Math.max(leftChains, overallLeft),
    right: Math.max(rightChains, overallRight)
  };
}

/** Поля размеров конкретной стороны — для совместного выравнивания сторон. */
export function viewMargins(part, face, format) {
  return dimMargins(viewContent(part, face, format), dimLayout(format));
}

/** Контур панели → линия на листе. */
function drawContour(scene, panel, xf, o) {
  const lw = o.lw;
  const walk = (contour) => {
    for (const e of (contour && contour.elems) || []) {
      if (e.t === 'list') { walk(e.contour); continue; }
      if (e.t === 'line') {
        const p1 = xf(e.p1), p2 = xf(e.p2);
        scene.push(line(p1.x, p1.y, p2.x, p2.y, { w: lw, s: o.color, tag: 'contour' }));
      } else if (e.t === 'arc') {
        const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
        let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
        let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
        const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
        if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
        else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
        const cub = arcToCubics(e.c.x, e.c.y, r, a1, a2);
        if (!cub.length) continue;
        let cur = xf({ x: e.c.x + r * Math.cos(a1), y: e.c.y + r * Math.sin(a1) });
        for (const cb of cub) {
          const c1 = xf(cb.c1), c2 = xf(cb.c2), p = xf(cb.p);
          scene.push({ t: 'cubic', p0: cur, c1, c2, p, w: lw, s: o.color, tag: 'contour' });
          cur = { x: p.x, y: p.y };
        }
      } else if (e.t === 'circle') {
        const c = xf(e.c);
        scene.push(circle(c.x, c.y, e.r * o.k, { w: lw, s: o.color, tag: 'contour' }));
      }
    }
  };
  walk(panel.contour);
}

/** Отверстия на виде: круги (грань) и прямоугольники (торец) + кресты. */
function drawHoles(scene, content, xf, o) {
  for (const h of content.holes) {
    // Тип берём из метаданных скетча (visibleHoles отдаёт h.type): в нём уже
    // учтена структура отверстия. Пересчёт holeType() здесь не годится — он
    // смотрит на dx/dy/dz, которых в h нет, и ТОРЦЕВОЕ отверстие (ось сверла
    // в плоскости пласти) принималось за «обратное» → рисовалось кругом.
    // В БАЗИС проекция торцевого сверления на лицевой стороне — ПРЯМОУГОЛЬНИК
    // (ширина Ø, длина = глубина сверления), см. §21.2 спецификации 2D-редактора.
    const type = h.type != null ? h.type : holeType(h, content.thk);
    const c = xf({ x: h.x, y: h.y });
    // «своя» сторона — сплошная линия, чужая (обратная) — пунктир, как в БАЗИС
    const face = content.face;
    const other = (face === 'top' && h.side === 'bottom') || (face === 'bottom' && h.side === 'top');
    const r0 = (h.d || 0) / 2;
    const opLw = o.operationLw || o.lw;
    const dash = other ? dashFor(r0) : null;
    if (type === HOLE.END) {
      const ent = content.sk.entities.find(e => e.meta && e.meta.role === 'hole' && e.meta.idx === h.idx);
      const meta = (ent && ent.meta) || {};
      const d = meta.dir || { x: 1, y: 0 };
      const dep = meta.depth || h.depth || 0;
      const r = endHoleRect({ x: h.x, y: h.y }, d, dep, h.d / 2);
      scene.push(poly(r.corners.map(p => xf(p)), { close: true, w: opLw * 1.6, s: o.color, dash, tag: 'endhole' }));
      const a = xf(r.c), b = xf(r.tip);
      scene.push(line(a.x, a.y, b.x, b.y, { w: opLw * 0.8, s: o.color, dash: dash ? dashFor(r0) : '3 1.5' }));
    } else {
      const r = r0 * o.k;
      scene.push(circle(c.x, c.y, r, { w: opLw * 1.4, s: o.color, dash }));
      const t = r * 1.8;
      scene.push(line(c.x - t, c.y, c.x + t, c.y, { w: opLw * 0.8, s: o.color, dash }));
      scene.push(line(c.x, c.y - t, c.x, c.y + t, { w: opLw * 0.8, s: o.color, dash }));
    }
  }
}

/** Пунктир под размер элемента: чем мельче отверстие, тем короче штрих. */
function dashFor(r) {
  const d = Math.max(0.5, Math.min(2.2, (r || 1) * 0.7));
  return `${d.toFixed(2)} ${(d * 0.6).toFixed(2)}`;
}

/**
 * ПАЗЫ НА ПРОЕКЦИИ — РЕАЛЬНЫЙ КОНТУР ВЫЕМКИ.
 *
 * Раньше здесь рисовалась ТРАЕКТОРИЯ паза (красный пунктир) — это путь
 * инструмента, а не сама выемка. По требованию заказчика на проекции должен
 * быть КОНТУР ПАЗА: «след» сечения, развёрнутого вдоль траектории по правилам
 * 3D-модели (src/draw/groove.js): полоса шириной W = Xmax−Xmin профиля,
 * смещённая от траектории по нормали N = (−D.y, D.x).
 * Для прямолинейного паза это прямоугольник шириной W на заданном расстоянии
 * от края детали (напр. паз W=4 с отступом от края 16 мм → полоса 16..20 мм).
 *
 * Траектория остаётся тонкой пунктирной линией — только для ориентации.
 */
function drawGrooves(scene, content, xf, o) {
  const thk = content.thk || 16;
  // границы детали — чтобы отсечь след паза (путь инструмента бывает длиннее
  // материала: в 3D выемка обрезается краем детали)
  const panelPts = panelPolygon(content.sk);
  for (const gc of content.cuts) {
    const g = grooveGeom(gc.cut, thk);
    if (!g || g.kind === 'none') continue;
    if (!grooveVisibleOn(g, content.face)) continue;
    // 1. РЕАЛЬНЫЙ КОНТУР ПАЗА (выемка в материале)
    const drawn = [];
    for (const loop of grooveOutline(g)) {
      if (!loop || loop.length < 2) continue;
      for (const part of clipLoopToPolygon(loop, panelPts)) {
        if (part.length < 2) continue;
        scene.push(poly(part.map(p => xf(p)), { close: false, w: (o.operationLw || o.lw) * 1.6, s: o.color, tag: 'groove' }));
        drawn.push(part);
      }
    }
    // 2. траектория — тонкой пунктирной линией (ориентация)
    drawGrooveTrajectory(scene, g, xf, o);
    // 3. ВЫНОСКА с обозначением паза: номер + «(Паз W/D)» у контура выемки.
    //    Номер совпадает с номером строки в таблице пазов. Рисуется ПОСЛЕ
    //    размеров (см. drawGrooveCallouts), чтобы не наезжать на подписи.
    if (drawn.length) {
      if (!content.grooveCallouts) content.grooveCallouts = [];
      content.grooveCallouts.push({ g, index: gc.i, loops: drawn });
    }
  }
}

/**
 * Выноски пазов: от контура выемки — короткая линия и подпись
 * «N (Паз W/D)» (в БАЗИС — «1 (Паз 16/20/4)»).
 *
 * Подписи разводятся: сначала пробуются разные длины выноски и сдвиги
 * вдоль касательной; занятые места (подписи размеров и другие выноски)
 * обходятся.
 */
function drawGrooveCallouts(scene, content, xf, o, placed) {
  const list = content.grooveCallouts || [];
  if (!list.length) return;
  const size = o.dimSize || 2.4;
  const busy = [];
  // занятые места: подписи размеров + ВСЕ уже нарисованные тексты сцены
  // (номера кромок, подписи таблиц) — выноска паза их обходит
  const taken = (placed || []).slice();
  for (const it of scene) {
    if (it.t !== 'text' || !it.s) continue;
    taken.push(sceneTextBox(it));
  }
  const hit = (a, b) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.05 &&
    Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.05;
  const boxOf = (s, x, y) => {
    const w = textWidth(s, size);
    return { x0: x - w / 2, x1: x + w / 2, y0: y - size * 0.8, y1: y + size * 0.25 };
  };
  for (const item of list) {
    const g = item.g;
    // точка привязки — середина контура выемки, ближайшая к центру детали
    let best = null, bestLen = Infinity;
    for (const loop of item.loops) {
      let cx = 0, cy = 0;
      for (const p of loop) { cx += p.x; cy += p.y; }
      cx /= loop.length; cy /= loop.length;
      const q = xf({ x: cx, y: cy });
      const len = Math.hypot(q.x - o.center.x, q.y - o.center.y);
      if (len < bestLen) { bestLen = len; best = { x: q.x, y: q.y }; }
    }
    if (!best) continue;
    const dx = best.x - o.center.x, dy = best.y - o.center.y;
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l;
    const px = -uy, py = ux;                 // касательная
    const label = `${item.index + 1} (Паз ${fmtNum(g.w, o.locale)}/${fmtNum(g.depth, o.locale)})`;
    const anchor = ux < -0.2 ? 'end' : (ux > 0.2 ? 'start' : 'middle');
    const w = textWidth(label, size);
    // перебираем варианты: длина выноски × сдвиг вдоль касательной
    let chosen = null;
    const lengths = [3.2, 4.4, 5.6, 6.8, 8, 9.5, 11, 13];
    const shifts = [0, 1.4, -1.4, 2.8, -2.8, 4.2, -4.2, 5.6, -5.6, 7, -7];
    for (const len of lengths) {
      for (const shift of shifts) {
        const tx = best.x + ux * len + px * shift;
        const ty = best.y + uy * len + py * shift;
        const tx2 = tx + ux * 0.8, ty2 = ty + uy * 0.8;
        const b = anchor === 'end'
          ? { x0: tx2 - w, x1: tx2, y0: ty2 - size * 0.8, y1: ty2 + size * 0.25 }
          : anchor === 'start'
            ? { x0: tx2, x1: tx2 + w, y0: ty2 - size * 0.8, y1: ty2 + size * 0.25 }
            : boxOf(label, tx2, ty2);
        if (taken.some(t => hit(t, b))) continue;
        if (busy.some(t => hit(t, b))) continue;
        chosen = { tx, ty, tx2, ty2, b };
        break;
      }
      if (chosen) break;
    }
    // Свободного места не нашлось — рисуем только выносную линию, подпись
    // пропускаем: лучше нет подписи, чем подпись поверх другой.
    if (!chosen) continue;
    scene.push(line(best.x, best.y, chosen.tx, chosen.ty, { w: o.dimW * 0.8, s: '#333', tag: 'grooveext' }));
    scene.push(text(chosen.tx2, chosen.ty2, label, { size, anchor, color: '#111' }));
    busy.push(chosen.b);
  }
}

/** Траектория паза — тонким пунктиром (для ориентации, не контур паза). */
function drawGrooveTrajectory(scene, g, xf, o) {
  const st = g.stations;
  if (!st || st.length < 2) return;
  const pts = st.map(s => xf(s.p));
  scene.push(poly(pts, { close: false, w: (o.operationLw || o.lw) * 0.8, s: '#999', dash: '4 2' }));
}

/**
 * Строки кромок, у которых есть элемент контура.
 *
 * Кромка без элемента контура не рисуется и в таблицу не попадает.
 * Раньше выноска получала номер по порядку среди НАРИСОВАННЫХ кромок, а
 * строка таблицы — среди всех: номера разъезжались. Теперь выноски, синяя
 * полоса и таблица берут один и тот же список.
 */
function edgeRowsDrawn(panel) {
  const contour = (panel && panel.contour && panel.contour.elems) || [];
  return edgeRows(panel).filter(r => contour[r.elem]);
}

/** Облицованные грани (кромки) — толстой линией (как в БАЗИС). */
function drawEdgeHighlights(scene, panel, xf, o) {
  const rows = edgeRowsDrawn(panel);
  const contour = (panel.contour && panel.contour.elems) || [];
  rows.forEach(row => {
    const e = contour[row.elem];
    if (!e) return;
    if (e.t === 'line') {
      const p1 = xf(e.p1), p2 = xf(e.p2);
      scene.push(line(p1.x, p1.y, p2.x, p2.y, { w: (o.operationLw || o.lw) * 2.4, s: '#1a6fb5' }));
    } else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      const [a1, a2] = arcAngles(e);
      const cub = arcToCubics(e.c.x, e.c.y, r, a1, a2);
      if (!cub.length) return;
      let cur = xf({ x: e.c.x + r * Math.cos(a1), y: e.c.y + r * Math.sin(a1) });
      for (const cb of cub) {
        const c1 = xf(cb.c1), c2 = xf(cb.c2), p = xf(cb.p);
        scene.push({ t: 'cubic', p0: cur, c1, c2, p, w: (o.operationLw || o.lw) * 2.4, s: '#1a6fb5' });
        cur = { x: p.x, y: p.y };
      }
    } else if (e.t === 'circle') {
      // круглая кромка — окружность; радиус берём из точки на окружности
      // (масштаб вида общий, а не 1:1)
      const c = xf(e.c);
      const p = xf({ x: e.c.x + (e.r || 0), y: e.c.y });
      const rr = Math.hypot(p.x - c.x, p.y - c.y);
      if (rr > 1e-6) scene.push(circle(c.x, c.y, rr, { w: (o.operationLw || o.lw) * 2.4, s: '#1a6fb5' }));
    }
  });
}

/**
 * ВЫНОСКИ номеров кромок.
 *
 * Кружок с номером ставится ЗА ПРЕДЕЛАМИ детали (по требованию заказчика):
 * от середины облицованной грани идёт выноска наружу, кружок — сразу за
 * габаритом детали (в полосе между деталью и первой размерной линией).
 * Место выбирается свободное: перебираются варианты вдоль грани, и те, что
 * пересекаются с подписями размеров, отбрасываются.
 */
function drawEdgeCallouts(scene, panel, xf, o) {
  const rows = edgeRowsDrawn(panel);
  const contour = (panel.contour && panel.contour.elems) || [];
  const pb = partBox(panel);
  const pc = { x: (pb.x0 + pb.x1) / 2, y: (pb.y0 + pb.y1) / 2 };
  const box = o.part;                       // бумажный габарит детали {l,r,t,b}
  const center = box ? { x: (box.l + box.r) / 2, y: (box.t + box.b) / 2 } : null;
  // Режим размещения (format.layout.callout):
  //   'outside' — кружок сразу за габаритом детали (как раньше);
  //   'far'     — кружок ЗА полем размеров (размеры ближе к детали, выноски дальше);
  //   'inside'  — кружок внутри детали, у самой грани.
  const co = (o.format && o.format.layout && o.format.layout.callout) || {};
  const mode = co.mode || 'outside';
  const extra = co.distance || 0;
  const rLabel = co.radius != null ? co.radius : 1.2;
  const margins = o.margins || { top: 0, bottom: 0, left: 0, right: 0 };
  const free = b => !o.busy || !o.busy(b);
  const taken = [];
  const hits = (a, b) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.05 &&
    Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.05;

  // расстояние от центра детали до выхода луча за её габарит
  const exitT = (c, dx, dy) => {
    if (!box) return 0;
    let t = Infinity;
    if (dx > 1e-9) t = Math.min(t, (box.r - c.x) / dx);
    if (dx < -1e-9) t = Math.min(t, (box.l - c.x) / dx);
    if (dy > 1e-9) t = Math.min(t, (box.b - c.y) / dy);
    if (dy < -1e-9) t = Math.min(t, (box.t - c.y) / dy);
    return isFinite(t) ? t : 0;
  };

  // ширина полосы размеров в направлении (dx,dy) — для режима 'far'
  const bandFor = (dx, dy) => {
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? (margins.right || 0) : (margins.left || 0);
    return dy > 0 ? (margins.bottom || 0) : (margins.top || 0);
  };

  // расстояние от центра детали до центра кружка в выбранном режиме
  const offsetFor = (dx, dy) => {
    const t = exitT(center, dx, dy);
    if (mode === 'inside') return Math.max(0, t - rLabel - 0.5);
    if (mode === 'far') return t + bandFor(dx, dy) + extra + rLabel + 0.5;
    return t + rLabel + 0.5;
  };

  rows.forEach((row, i) => {
    const e = contour[row.elem];
    if (!e) return;
    const mid = elemMid(e, pc);
    if (!mid) return;
    const p = xf(mid);
    // касательная к грани — чтобы разводить выноски вдоль ребра
    let tan;
    if (e.t === 'line') {
      tan = { x: -(e.p2.y - e.p1.y), y: (e.p2.x - e.p1.x) };
    } else if (e.t === 'circle') {
      const dx = mid.x - e.c.x, dy = mid.y - e.c.y;
      tan = { x: -dy, y: dx };
    } else {
      const [a1, a2] = arcAngles(e);
      const am = (a1 + a2) / 2;
      tan = { x: -Math.sin(am), y: Math.cos(am) };
    }
    const tl = Math.hypot(tan.x, tan.y) || 1;
    tan.x /= tl; tan.y /= tl;

    let at = null;
    for (const off of [0, 2.8, -2.8, 5.6, -5.6, 8.4, -8.4]) {
      const pp = { x: p.x + tan.x * off, y: p.y + tan.y * off };
      let dx = center ? pp.x - center.x : 0;
      let dy = center ? pp.y - center.y : -1;
      const L = Math.hypot(dx, dy);
      if (L < 1e-6) { dx = 0; dy = -1; } else { dx /= L; dy /= L; }
      const dist = center ? offsetFor(dx, dy) : rLabel + 0.8;
      const c = center
        ? { x: center.x + dx * dist, y: center.y + dy * dist }
        : { x: pp.x + dx * (rLabel + 0.8), y: pp.y + dy * (rLabel + 0.8) };
      const b = {
        x0: c.x - rLabel - 0.2, x1: c.x + rLabel + 0.2,
        y0: c.y - rLabel - 0.2, y1: c.y + rLabel + 0.2
      };
      if (!free(b)) continue;
      if (taken.some(tb => hits(tb, b))) continue;
      at = { cx: c.x, cy: c.y, anchor: pp };
      taken.push(b);
      break;
    }
    if (!at) {
      // совсем нет места — ставим у края детали, но всё равно снаружи
      let dx = center ? p.x - center.x : 0;
      let dy = center ? p.y - center.y : -1;
      const L = Math.hypot(dx, dy) || 1;
      dx /= L; dy /= L;
      const dist = center ? offsetFor(dx, dy) : rLabel + 0.8;
      at = {
        cx: center ? center.x + dx * dist : p.x + dx * (rLabel + 0.8),
        cy: center ? center.y + dy * dist : p.y + dy * (rLabel + 0.8),
        anchor: p
      };
    }
    // линия-выноска от грани к кружку с номером
    scene.push(line(at.anchor.x, at.anchor.y, at.cx, at.cy, { w: (o.operationLw || o.lw) * 0.8, s: '#1a6fb5' }));
    scene.push(circle(at.cx, at.cy, rLabel, { w: (o.operationLw || o.lw) * 0.9, s: '#1a6fb5', fill: '#fff' }));
    scene.push(text(at.cx, at.cy + rLabel * 0.38, String(i + 1), {
      size: rLabel * 1.3, anchor: 'middle', bold: true, color: '#1a6fb5'
    }));
  });
}

/** Начальный и конечный углы дуги (в радианах). */
function arcAngles(e) {
  const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
  let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
  // направление — как в контуре (isCcw): true/'1'/1 — против часовой стрелки
  if (isCcw(e)) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
  else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
  return [a1, a2];
}

/** Середина элемента контура (для выноски номера кромки). */
function elemMid(el, center) {
  if (!el) return null;
  if (el.t === 'line') return { x: (el.p1.x + el.p2.x) / 2, y: (el.p1.y + el.p2.y) / 2 };
  if (el.t === 'arc') {
    const r = el.r > 0 ? el.r : Math.hypot(el.p1.x - el.c.x, el.p1.y - el.c.y);
    const [a1, a2] = arcAngles(el);
    const am = (a1 + a2) / 2;
    return { x: el.c.x + r * Math.cos(am), y: el.c.y + r * Math.sin(am) };
  }
  if (el.t === 'circle') {
    // точка на окружности — дальше от центра детали (выноска уходит наружу)
    const r = el.r || 0;
    let ux = 1, uy = 0;
    if (center) {
      const dx = el.c.x - center.x, dy = el.c.y - center.y;
      const L = Math.hypot(dx, dy);
      if (L > 1e-9) { ux = dx / L; uy = dy / L; }
    }
    return { x: el.c.x + r * ux, y: el.c.y + r * uy };
  }
  return null;
}

/** Стрелки направления текстуры (как «лицевая в модели» в БАЗИС). */
function drawGrain(scene, box, xf, o) {
  const y0 = box.y0 + (box.y1 - box.y0) * 0.32;
  const y1 = box.y0 + (box.y1 - box.y0) * 0.68;
  const xs = [box.x0 + (box.x1 - box.x0) * 0.38, box.x0 + (box.x1 - box.x0) * 0.62];
  const h = 1.6;
  for (const x of xs) {
    const a = xf({ x, y: y0 }), b = xf({ x, y: y1 });
    scene.push(line(a.x, a.y, b.x, b.y, { w: o.lw * 0.8, s: '#888' }));
    scene.push(line(b.x, b.y, b.x - h * 0.5, b.y + h, { w: o.lw * 0.8, s: '#888' }));
    scene.push(line(b.x, b.y, b.x + h * 0.5, b.y + h, { w: o.lw * 0.8, s: '#888' }));
  }
}
/**
 * Разбиение цепочек на несколько размерных линий.
 *
 * Подписи размеров не должны накладываться друг на друга. Если в цепочке
 * есть сгущение подписей (в плотных деталях цепочка несёт 10+ размеров,
 * и их подписи стоят рядом) — цепочка делится на части, каждая на своей
 * размерной линии (как в БАЗИС).
 *
 * @param {Map} chains цепочки (по chainKey)
 * @param {number} size кегль подписи (мм листа)
 * @param {number|null} k масштаб (мм панели → мм листа); без него делить нельзя
 * @returns {Array} части цепочек: {ch, dims, side, order, label}
 */
function splitChains(chains, size, k) {
  const subs = [];
  const SIDE_ORDER = { right: 0, left: 1, top: 2, bottom: 3 };
  const MAX_PARTS = 4;          // не больше 4 линий на одну цепочку
  for (const ch of chains.values()) {
    const dims = ch.dims;
    const along = ch.axis === 'x' ? 'x' : 'y';
    if (!k || dims.length < 2) {
      subs.push({ ch, dims, side: ch.side, order: ch.sideLevel, label: ch.label });
      continue;
    }
    // разбиваем там, где подписи встают слишком близко друг к другу
    const parts = [];
    let cur = [], curEnd = -Infinity;
    for (const d of dims) {
      const a = along === 'x' ? d.a.x : d.a.y;
      const b = along === 'x' ? d.b.x : d.b.y;
      const pos = (a + b) / 2 * k;
      const half = textWidth(d.text || '', size) / 2;
      if (cur.length && pos - half < curEnd + size * 0.4) {
        parts.push(cur); cur = []; curEnd = -Infinity;
      }
      cur.push(d);
      if (pos + half > curEnd) curEnd = pos + half;
    }
    if (cur.length) parts.push(cur);
    if (parts.length < 2) {
      subs.push({ ch, dims, side: ch.side, order: ch.sideLevel, label: ch.label });
      continue;
    }
    // при слишком мелком масштабе частей может быть много — ограничиваем,
    // иначе поля разрастутся и вид станет нечитаемым
    if (parts.length > MAX_PARTS) {
      const per = Math.ceil(parts.length / MAX_PARTS);
      const merged = [];
      for (let i = 0; i < parts.length; i += per) merged.push(parts.slice(i, i + per).flat());
      parts.length = 0;
      parts.push(...merged);
    }
    parts.forEach((grp, gi) => {
      subs.push({
        ch, dims: grp, side: ch.side,
        order: ch.sideLevel * 100 + gi,
        label: gi === parts.length - 1 ? ch.label : null
      });
    });
  }
  subs.sort((a, b) => (SIDE_ORDER[a.side] - SIDE_ORDER[b.side]) || (a.order - b.order));
  return subs;
}

/**
 * План размеров: распределение цепочек по сторонам детали и интервалы.
 *
 *  * сторона цепочки — по расположению её отверстий: если отверстия слева,
 *    цепочка встаёт слева от детали (иначе выносные линии пересекают деталь);
 *    цепочки по обеим сторонам распределяются поровну, чтобы поля не разрослись;
 *  * цепочки X могут встать как сверху, так и снизу (по расположению отверстий);
 *  * интервал между уровнями — не меньше, чем текст цепочки + поля: иначе
 *    текст наезжает на соседнюю размерную линию;
 *  * если подписи не помещаются по длине цепочки — цепочка делится на части,
 *    каждая на своей размерной линии (см. splitChains).
 *
 * @param {number|null} k масштаб вида (мм панели → мм листа); нужен для разбиения
 */
function planDims(content, format, k) {
  const lay = dimLayout(format);
  const size = format.text.dim;
  const chains = groupChains(content.dims);
  const b = content.box || { x0: 0, x1: 0, y0: 0, y1: 0 };
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;

  const yChains = [], xChains = [];
  for (const ch of chains.values()) (ch.axis === 'y' ? yChains : xChains).push(ch);

  // сторона цепочки — по среднему положению её отверстий
  const assign = (list, axis, mid) => {
    for (const ch of list) {
      let sum = 0, n = 0;
      for (const d of ch.dims) {
        sum += axis === 'y' ? (d.a.x + d.b.x) / 2 : (d.a.y + d.b.y) / 2;
        n++;
      }
      const m = n ? sum / n : mid;
      if (axis === 'y') ch.side = m < cx ? 'left' : 'right';
      else ch.side = m < cy ? 'bottom' : 'top';
    }
    // уравновешивание: цепочки, чьи отверстия близко к середине, уходят на
    // менее загруженную сторону
    const count = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const ch of list) count[ch.side]++;
    const other = axis === 'y' ? { left: 'right', right: 'left' } : { top: 'bottom', bottom: 'top' };
    const half = Math.ceil(list.length / 2);
    for (const ch of list) {
      if (count[ch.side] <= half) continue;
      // переносим цепочку, чьи отверстия ближе всего к середине детали
      let dist = Infinity;
      for (const d of ch.dims) {
        const m = axis === 'y' ? (d.a.x + d.b.x) / 2 : (d.a.y + d.b.y) / 2;
        dist = Math.min(dist, Math.abs(m - mid));
      }
      ch._dist = dist;
    }
    const movable = list.filter(ch => count[ch.side] > half).sort((a, c) => a._dist - c._dist);
    for (const ch of movable) {
      if (count[ch.side] <= half) break;
      count[ch.side]--;
      ch.side = other[ch.side];
      count[ch.side]++;
    }
  };
  assign(yChains, 'y', cx);
  assign(xChains, 'x', cy);

  // уровень цепочки ВНУТРИ своей стороны: больше отверстий — ближе к детали
  const levels = { left: 0, right: 0, top: 0, bottom: 0 };
  const byHoles = (a, c) => c.dims.length - a.dims.length;
  for (const side of ['right', 'left', 'top', 'bottom']) {
    const list = (side === 'left' || side === 'right' ? yChains : xChains)
      .filter(ch => ch.side === side).sort(byHoles);
    for (const ch of list) ch.sideLevel = ++levels[side];
  }

  // разбиение цепочек на части (если подписи стоят слишком близко)
  const subs = splitChains(chains, size, k);
  // Каждой части — СВОЯ размерная линия: иначе две цепочки на одной линии
  // кладут подписи друг на друга (это и было причиной наложений).
  // Линии нумеруются по порядку следования цепочек на стороне.
  const lvl = { left: 0, right: 0, top: 0, bottom: 0 };
  const subCount = { left: 1, right: 1, top: 1, bottom: 1 };
  for (const s of subs) {
    lvl[s.side] += 1;
    s.lvl = lvl[s.side];
    s.sub = 0;
    for (const d of s.dims) { d.lvl = s.lvl; d.sub = 0; }
  }

  // Интервал между размерными цепочками — «up padding + высота текста +
  // down padding»: текст стоит над своей линией (зазор lay.text), поэтому
  // между ЛИНИЯМИ нужно lay.text + высота текста + минимальный зазор.
  // Одинаковый шаг для всех сторон ⇒ отступы между цепочками равномерны.
  const margin = size * 0.45;
  const textH = size * 1.05;                       // высота подписи размера
  const pad = lay.pad != null ? lay.pad : margin;
  const gapX = Math.max(lay.level || 0, lay.text + textH + pad + (lay.padTop || 0) + (lay.padBottom || 0));
  const gapY = Math.max(lay.level || 0, lay.text + textH + pad + (lay.padLeft || 0) + (lay.padRight || 0));

  // габаритный размер Y — с той стороны, где цепочек меньше
  const ySide = lvl.left >= lvl.right ? 'right' : 'left';

  return {
    chains, yChains, xChains, levels: lvl, gapX, gapY, margin, ySide, textH, subCount,
    nTop: lvl.top, nBottom: lvl.bottom, nLeft: lvl.left, nRight: lvl.right
  };
}

/** Ключ цепочки: ось + уровень + группа отверстий. */
function chainKey(d) {
  return d.axis + '|' + (d.level || 1) + '|' + (d.group || '');
}

/** Цепочки размеров, сгруппированные по оси/уровню/группе. */
function groupChains(dims) {
  const map = new Map();
  for (const d of dims || []) {
    if (d.kind !== 'chain') continue;
    const key = chainKey(d);
    let ch = map.get(key);
    if (!ch) {
      ch = {
        axis: d.axis, level: d.level || 1, group: d.group,
        label: d.chainLabel || d.group, dims: []
      };
      map.set(key, ch);
    }
    ch.dims.push(d);
  }
  // ОДИНАКОВЫЕ ЦЕПОЧКИ — одна и та же размерная линия, нарисованная дважды:
  // разные группы отверстий с совпадающими позициями (зенковка и отверстие
  // в одном центре) дают одинаковые и отрезки, и числа. Оставляем первую —
  // вторая только повторяет те же подписи на соседнем уровне.
  const seen = new Set();
  for (const [key, ch] of map) {
    const sig = chainSignature(ch);
    if (seen.has(sig)) { map.delete(key); continue; }
    seen.add(sig);
  }
  return map;
}

/** Подпись цепочки для сравнения: ось + отрезки + числа (звёздочка не значит). */
function chainSignature(ch) {
  const r = v => Math.round(v * 10) / 10;
  const segs = ch.dims.map(d =>
    [r(d.a.x), r(d.a.y), r(d.b.x), r(d.b.y), String(d.text || '').replace(/\*/g, '')].join(','));
  return ch.axis + '#' + segs.join(';');
}

/**
 * Размеры по БАЗИС: уровни и отступы — в мм ЛИСТА.
 *
 * ГЛАВНОЕ ПРАВИЛО: ТЕКСТ РАЗМЕРА ЖИВЁТ НА СВОЕЙ РАЗМЕРНОЙ ЛИНИИ.
 * Размерная линия разрывается под подписью, а подпись прижата к линии
 * (горизонтальная — над ней, вертикальная — слева от неё). Отсюда:
 *  * подпись однозначно принадлежит своей линии — она не «прыгает» между
 *    соседними линиями и не уезжает в поле;
 *  * выносные линии (от измеряемых точек) подпись не пересекают: они стоят
 *    на границах сегментов, а текст — в середине сегмента;
 *  * тип отверстия («Ø5×34 торц.») ставится ТОЖЕ на этой линии — за последним
 *    размером цепочки.
 *
 * Остальные правила:
 *  * цепочки распределены по сторонам детали (по расположению отверстий);
 *  * габаритные размеры — снизу и с противоположной от основной массы
 *    цепочек стороны; их текст — на своей линии;
 *  * стрелки — внутри отрезка, а если текст не влезает — снаружи (ISO).
 */
function drawDims(scene, content, xf, o, seed) {
  const lay = o.lay || DIM_LAYOUT;
  const dimW = o.dimW;
  const size = o.dimSize;
  const part = o.part;   // бумажный габарит детали {l, r, t, b}
  const plan = content.dimPlan || {
    chains: groupChains(content.dims), ySide: 'right',
    gapX: lay.level, gapY: lay.level, margin: size * 0.45, textH: size * 1.05,
    nTop: 0, nBottom: 0, nLeft: 0, nRight: 0
  };
  // Для каждой стороны число уровней планируем совместно с габаритным
  // размером: его линия следует за последней цепочкой с тем же компактным
  // шагом, а не получает ещё один полный дополнительный уровень.
  const levelCounts = { top: 0, bottom: 0, left: 0, right: 0 };
  for (const ch of plan.chains.values()) {
    if (ch.side && levelCounts[ch.side] != null) levelCounts[ch.side] = Math.max(levelCounts[ch.side], ch.sideLevel || 1);
  }
  for (const d of content.dims) {
    if (d.kind === 'chain') {
      const chain = plan.chains.get(chainKey(d));
      const side = chain && chain.side;
      if (side && levelCounts[side] != null) levelCounts[side] = Math.max(levelCounts[side], d.lvl || chain.sideLevel || d.level || 1);
    }
  }

  const chainOf = d => plan.chains.get(chainKey(d));

  // линия уровня L на стороне side (L = 0 — ближняя к детали)
  const lineAt = (side, L) => {
    if (side === 'left') return part.l - lay.gap - L * plan.gapY;
    if (side === 'right') return part.r + lay.gap + L * plan.gapY;
    if (side === 'top') return part.t - lay.gap - L * plan.gapX;
    return part.b + lay.gap + L * plan.gapX;
  };
  // линия габаритного размера — за цепочками своей стороны
  const overallLine = side => {
    const levels = levelCounts[side] || 0;
    if (side === 'left') return part.l - lay.gap - levels * plan.gapY;
    if (side === 'right') return part.r + lay.gap + levels * plan.gapY;
    if (side === 'bottom') return part.b + lay.gap + levels * plan.gapX;
    if (side === 'top') return part.t - lay.gap - levels * plan.gapX;
    return null;
  };

  /** Сторона, на которой стоит размер. */
  const sideOf = d => {
    if (d.kind === 'overall') return d.axis === 'x' ? 'bottom' : (plan.ySide || 'right');
    const ch = chainOf(d);
    return (ch && ch.side) || (d.axis === 'x' ? 'top' : 'right');
  };

  /** Линия, на которой стоит размер. */
  const atFor = d => {
    if (d.kind === 'overall') {
      if (d.axis === 'x') return overallLine('bottom');
      return overallLine(plan.ySide);
    }
    const ch = chainOf(d);
    const L = (d.lvl || (ch && ch.sideLevel) || (d.level || 1)) - 1;
    return lineAt(sideOf(d), L);
  };

  // --- реестр занятых мест: подписи не должны наезжать друг на друга ---
  const placed = (seed || []).slice();
  const textBox = (s, sz, x, y, rot) => {
    const w = textWidth(s, sz);
    const asc = sz * 0.8, desc = sz * 0.25;
    if (!rot) return { x0: x - w / 2, x1: x + w / 2, y0: y - asc, y1: y + desc };
    return { x0: x - asc, x1: x + desc, y0: y - w / 2, y1: y + w / 2 };
  };
  const busy = b => placed.some(p =>
    Math.min(p.x1, b.x1) - Math.max(p.x0, b.x0) > 0.08 &&
    Math.min(p.y1, b.y1) - Math.max(p.y0, b.y0) > 0.08);

  // Габаритные размеры рисуются после цепочек, но их подписи нужно учитывать
  // заранее: иначе подпись типа отверстия в конце цепочки могла занять то же
  // место (особенно на коротких деталях и при малом масштабе).
  for (const d of content.dims) {
    if (d.kind !== 'overall') continue;
    const a = xf(d.a), b = xf(d.b);
    const horizontal = d.axis === 'x';
    const overallSide = horizontal ? 'bottom' : plan.ySide;
    const at = overallLine(overallSide);
    const mid = horizontal
      ? { x: (a.x + b.x) / 2, y: at }
      : { x: at, y: (a.y + b.y) / 2 };
    const label = d.text || fmtNum(d.value);
    placed.push(textBox(label, size, mid.x, mid.y, horizontal ? 0 : -90));
  }

  const desc = size * 0.25;

  /**
   * Позиция подписи размера: СТРОГО ПО СВОЕЙ РАЗМЕРНОЙ ЛИНИИ.
   * Горизонтальный размер — НАД линией (нижний край подписи в 1.6 мм от неё),
   * вертикальный — СЛЕВА от линии (правый край в 1.6 мм от неё) — как в БАЗИС.
   * Габаритный размер — по центру своей линии (линия разрывается под текстом).
   */
  const labelPos = (d, at, horizontal) => {
    const a = xf(d.a), b = xf(d.b);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (d.kind === 'overall') return { x: mid.x, y: mid.y, mid, onLine: true };
    if (horizontal) return { x: mid.x, y: at - lay.text - desc, mid };
    return { x: at - lay.text - desc, y: mid.y, mid };
  };

  /** Размерная линия с разрывами под подписи («окна» в линии). */
  const lineWithGaps = (from, to, gaps, at, horizontal) => {
    const sorted = gaps.slice().sort((a, b) => a.from - b.from);
    let cur = from;
    const piece = (a, b) => {
      // кусок короче 0,4 кегля не читается: он целиком лежит внутри острия
      // стрелки, которая рисуется на этом же конце, и лишь удваивает кончик
      if (b - a < size * 0.4) return;
      if (horizontal) scene.push(line(a, at, b, at, { w: dimW, s: '#333', tag: 'dimension' }));
      else scene.push(line(at, a, at, b, { w: dimW, s: '#333', tag: 'dimension' }));
    };
    for (const g of sorted) {
      const a = Math.max(from, Math.min(to, g.from));
      const b = Math.max(from, Math.min(to, g.to));
      if (b <= cur) continue;
      piece(cur, a);
      cur = Math.max(cur, b);
    }
    piece(cur, to);
  };

  /** Стрелка размера: остриё в точке, хвост сдвинут назад. */
  const arrow = (from, to) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const L = size * 0.85;
    scene.push(line(to.x, to.y, to.x - ux * L - uy * L * 0.28, to.y - uy * L + ux * L * 0.28, { w: dimW, s: '#333', tag: 'dimension' }));
    scene.push(line(to.x, to.y, to.x - ux * L + uy * L * 0.28, to.y - uy * L - ux * L * 0.28, { w: dimW, s: '#333', tag: 'dimension' }));
  };

  /** Выносная линия: от измеряемой точки до размерной линии (с зазором). */
  const extension = (pt, to) => {
    const dx = to.x - pt.x, dy = to.y - pt.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.05) return;
    const k = Math.max(0, L - lay.ext) / L;
    scene.push(line(pt.x, pt.y, pt.x + dx * k, pt.y + dy * k, { w: dimW, s: '#333', tag: 'dimension' }));
  };

  /** Стрелки по сегменту: внутрь, а если текст не влезает — наружу (ISO). */
  const segArrows = (p1, p2, txt) => {
    const seg = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const tw = textWidth(txt, size);
    const arrowLen = size * 0.85;
    // нужен зазор между стрелками и подписью (иначе остриё упирается в цифры)
    if (tw + arrowLen * 2 + size * 0.35 <= seg) {
      arrow(p1, p2); arrow(p2, p1);
      return;
    }
    const dx = (p2.x - p1.x) / (seg || 1), dy = (p2.y - p1.y) / (seg || 1);
    arrow({ x: p1.x - dx * arrowLen, y: p1.y - dy * arrowLen }, p1);
    arrow({ x: p2.x + dx * arrowLen, y: p2.y + dy * arrowLen }, p2);
  };

  // цепочки: группируем размеры по (цепочка, уровень, подлиния) — после
  // разбиения одна цепочка может стоять на нескольких размерных линиях
  const groups = new Map();
  for (const d of content.dims) {
    if (d.kind !== 'chain') continue;
    const ch = chainOf(d);
    if (!ch) continue;
    const lvl = d.lvl || ch.sideLevel || d.level || 1;
    const sub = d.sub || 0;
    const key = chainKey(d) + '#' + lvl + '#' + sub;
    let g = groups.get(key);
    if (!g) {
      g = { chain: ch, dims: [], lvl, sub, axis: ch.axis, side: ch.side };
      groups.set(key, g);
    }
    g.dims.push(d);
  }

  // подлиния: цепочки, упирающиеся в лимит уровней, отодвигаются наружу —
  // их подписи не наезжают друг на друга
  const subStep = size * 1.05 + lay.text + 0.6;
  const outSign = side => (side === 'top' || side === 'left' ? -1 : 1);

  // ---- цепочки ----
  for (const g of groups.values()) {
    const ch = g.chain;
    const side = g.side || (g.axis === 'x' ? 'top' : 'right');
    const horizontal = g.axis === 'x';
    const at = lineAt(side, g.lvl - 1) + (g.sub || 0) * subStep * outSign(side);
    let from = Infinity, to = -Infinity;

    // 1. подписи цепочки: считаем позиции и разводим вдоль линии, если
    //    соседние значения не помещаются (текст остаётся на СВОЕЙ линии)
    // ЗВЁЗДОЧКА — только у замыкающего размера цепочки (как в БАЗИС): если
    // помечено несколько, оставляем последнее, прочие — без звёздочки.
    let lastStar = null;
    for (const d of ch.dims) if (/\*/.test(String(d.text || ''))) lastStar = d;
    const items = g.dims.map(d => {
      const lp = labelPos(d, at, horizontal);
      const raw = d.text || fmtNum(d.value);
      const txt = (d === lastStar || !/\*/.test(raw)) ? raw : raw.replace(/\*/g, '');
      const rot = horizontal ? 0 : -90;
      const b = textBox(txt, size, lp.x, lp.y, rot);
      return { d, txt, lp, b, rot, axisPos: horizontal ? lp.x : lp.y };
    });
    items.sort((a, b) => a.axisPos - b.axisPos);
    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1], cur = items[i];
      const halfPrev = horizontal ? (prev.b.x1 - prev.b.x0) / 2 : (prev.b.y1 - prev.b.y0) / 2;
      const halfCur = horizontal ? (cur.b.x1 - cur.b.x0) / 2 : (cur.b.y1 - cur.b.y0) / 2;
      const need = halfPrev + halfCur + 0.3;
      // подпись ВСЕГДА сдвигается ТОЛЬКО ВПЕРЁД по линии (иначе она наезжает
      // на предыдущую: раньше сдвиг «назад» ронял две подписи друг на друга)
      const minPos = prev.axisPos + need;
      if (cur.axisPos >= minPos) continue;
      const shift = minPos - cur.axisPos;
      if (horizontal) {
        cur.lp.x += shift; cur.b.x0 += shift; cur.b.x1 += shift; cur.axisPos += shift;
      } else {
        cur.lp.y += shift; cur.b.y0 += shift; cur.b.y1 += shift; cur.axisPos += shift;
      }
    }
    // Разводим также с подписями уже построенных цепочек и габаритов.
    // Это необходимо, поскольку текст типа отверстия ставится в конце своей
    // цепочки и может встретить подпись цепочки, которая рисуется позже.
    const occupied = placed.slice();
    for (const it of items) {
      let guard = 0;
      while (occupied.some(b =>
        Math.min(b.x1, it.b.x1) - Math.max(b.x0, it.b.x0) > 0.08 &&
        Math.min(b.y1, it.b.y1) - Math.max(b.y0, it.b.y0) > 0.08) && guard++ < 100) {
        const shift = size * 0.35;
        if (horizontal) {
          it.lp.x += shift; it.b.x0 += shift; it.b.x1 += shift; it.axisPos += shift;
        } else {
          it.lp.y += shift; it.b.y0 += shift; it.b.y1 += shift; it.axisPos += shift;
        }
      }
      occupied.push(it.b);
    }

    // 2. рисуем: выносные линии, стрелки, подписи, разрывы линии
    let prevPt = null;
    for (const it of items) {
      const d = it.d;
      const a = xf(d.a), b = xf(d.b);
      const s0 = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const s1 = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
      from = Math.min(from, s0); to = Math.max(to, s1);
      const p1 = horizontal ? { x: a.x, y: at } : { x: at, y: a.y };
      const p2 = horizontal ? { x: b.x, y: at } : { x: at, y: b.y };
      // выносные линии — на границах сегментов (общую точку рисуем один раз)
      const keyPt = p => `${p.x.toFixed(3)}|${p.y.toFixed(3)}`;
      if (!prevPt || keyPt(prevPt) !== keyPt(a)) extension(a, p1);
      extension(b, p2);
      prevPt = b;
      segArrows(p1, p2, it.txt);
      // подпись — строго по своей линии (1.6 мм над линией / слева от неё);
      // линия при этом НЕ разрывается — как в БАЗИС
      const t = text(it.lp.x, it.lp.y, it.txt, horizontal
        ? { size, anchor: 'middle', color: '#111', dim: 'chain' }
        : { size, anchor: 'middle', color: '#111', rot: -90, dim: 'chain' });
      t.tag = 'dimension';
      t.dimTag = `цепочка ${side}/${g.lvl}/${ch.group}`;
      t.mov = true;           // разводка подписей — только вдоль размерной линии
      scene.push(t);
      placed.push(it.b);
    }

    // 3. Примечание операции сразу после конца размерной цепочки по её
    // направлению (не на противоположном конце и не в другой строке).
    const last = g.dims[g.dims.length - 1];
    const first = g.dims[0];
    const forward = horizontal
      ? (xf(last.b).x >= xf(first.a).x ? 1 : -1)
      : (xf(last.b).y >= xf(first.a).y ? 1 : -1);
    if (ch.dims[ch.dims.length - 1] === last && ch.label) {
      const fs = size * 0.92;
      const lw = textWidth(ch.label, fs);
      const end = forward > 0 ? to : from;
      const labelCenter = end + forward * (lw / 2 + lay.text);
      const c = horizontal
        ? { x: labelCenter, y: at - lay.text - fs * 0.25 }
        : { x: at - lay.text - fs * 0.25, y: labelCenter };
      const cands = [c];
      for (const c of cands) {
        const b = textBox(ch.label, fs, c.x, c.y, horizontal ? 0 : -90);
        if (busy(b)) continue;
        const ht = text(c.x, c.y, ch.label, horizontal
          ? { size: fs, anchor: 'middle', color: '#111', dim: 'holeType' }
          : { size: fs, anchor: 'middle', color: '#111', rot: -90, dim: 'holeType' });
        ht.mov = true;          // подпись можно сдвинуть вдоль своей линии
        ht.movDir = forward;    // но только ЗА цепочку, не назад на размер
        scene.push(ht);
        placed.push(b);
        break;
      }
    }

    // 4. Размерная линия заканчивается на цепочке: примечание стоит ПОСЛЕ
    // неё, а не поверх продлённой линии.
    lineWithGaps(from, to, [], at, horizontal);
  }

  // ---- габаритные размеры: своя линия, текст на ней ----
  for (const d of content.dims) {
    if (d.kind !== 'overall') continue;
    const a = xf(d.a), b = xf(d.b);
    const horizontal = d.axis === 'x';
    const at = atFor(d);
    if (at == null) continue;
    const p1 = horizontal ? { x: a.x, y: at } : { x: at, y: a.y };
    const p2 = horizontal ? { x: b.x, y: at } : { x: at, y: b.y };
    extension(a, p1);
    extension(b, p2);
    const txt = d.text || fmtNum(d.value);
    // Габаритный размер оформлен ТАК ЖЕ, как цепочка: горизонтальный —
    // текст над линией (зазор 1.6 мм), вертикальный — слева от линии.
    // Никакой подложки и разрыва линии под текстом.
    const mid = horizontal ? { x: (p1.x + p2.x) / 2, y: at } : { x: at, y: (p1.y + p2.y) / 2 };
    const lp = horizontal
      ? { x: mid.x, y: at - lay.text - size * 0.25 }
      : { x: at - lay.text - size * 0.25, y: mid.y };
    const labelBox = textBox(txt, size, lp.x, lp.y, horizontal ? 0 : -90);
    segArrows(p1, p2, txt);
    const dimText = text(lp.x, lp.y, txt, horizontal
      ? { size, anchor: 'middle', color: '#111', dim: 'overall' }
      : { size, anchor: 'middle', color: '#111', rot: -90, dim: 'overall' });
    dimText.tag = 'dimension';
    scene.push(dimText);
    placed.push(labelBox);
    const dimFrom = horizontal ? Math.min(p1.x, p2.x) : Math.min(p1.y, p2.y);
    const dimTo = horizontal ? Math.max(p1.x, p2.x) : Math.max(p1.y, p2.y);
    lineWithGaps(dimFrom, dimTo, [], at, horizontal);
  }

  return placed;
}

/** BBox текста сцены (мм листа), с учётом anchor и поворота. */
function sceneTextBox(it) {
  const w = textWidth(it.s, it.size);
  const h = it.size * 1.05;
  const asc = it.size * 0.8, desc = it.size * 0.25;
  if (!it.rot) {
    const x0 = it.anchor === 'middle' ? it.x - w / 2 : (it.anchor === 'end' ? it.x - w : it.x);
    return { x0, x1: x0 + w, y0: it.y - asc, y1: it.y + desc };
  }
  const x0 = it.rot > 0 ? it.x - desc : it.x - asc;
  return { x0, x1: x0 + h, y0: it.y - w / 2, y1: it.y + w / 2 };
}

/**
 * Финальная «расчистка» подписей: если две подписи всё же наложились,
 * одна из них сдвигается ВДОЛЬ своей размерной линии (перпендикулярное
 * положение не меняется — подпись остаётся на своей линии).
 *
 * Белая подложка НЕ ставится: заказчик прямо отказался от «фона» под текстом.
 */
function resolveTextCollisions(scene, area) {
  const all = scene.filter(it => it.t === 'text' && it.s);
  const movable = all.filter(it => it.mov);
  if (!movable.length || !all.length) return;
  const boxes = new Map();
  for (const it of all) boxes.set(it, sceneTextBox(it));
  const hit = (a, b) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.08 &&
    Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.08;
  for (const it of movable) {
    const b = boxes.get(it);
    const others = all.filter(o => o !== it && hit(b, boxes.get(o)));
    if (!others.length) continue;
    const vertical = !!it.rot;
    const step = 0.35;
    // сдвиг ТОЛЬКО вдоль оси подписи (её размерной линии)
    const lim = textWidth(it.s, it.size) + 2.5;
    // Для примечания операции направление задано явно: только ВПЕРЁД, за
    // цепочку. Иначе разводка возвращала его на размерную линию.
    const dir = it.movDir === 1 || it.movDir === -1 ? it.movDir : 0;
    const cands = [];
    for (let d = step; d <= lim; d += step) {
      if (dir) cands.push({ dx: vertical ? 0 : d * dir, dy: vertical ? d * dir : 0 });
      else {
        cands.push({ dx: vertical ? 0 : d, dy: vertical ? d : 0 });
        cands.push({ dx: vertical ? 0 : -d, dy: vertical ? -d : 0 });
      }
    }
    for (const c of cands) {
      const nx = it.x + c.dx, ny = it.y + c.dy;
      if (area && (nx < area.x || nx > area.x + area.w || ny < area.y || ny > area.y + area.h)) continue;
      const nb = { x0: b.x0 + c.dx, x1: b.x1 + c.dx, y0: b.y0 + c.dy, y1: b.y1 + c.dy };
      // новое место должно быть свободно от ВСЕХ подписей, а не только тех,
      // что накладывались раньше
      if (all.some(o => o !== it && hit(nb, boxes.get(o)))) continue;
      it.x = nx; it.y = ny; boxes.set(it, nb);
      break;
    }
  }
}

/**
 * Масштаб вида для одной стороны (по тем же правилам, что и в drawView).
 * Нужен, чтобы у двух сторон детали был ОДИН масштаб (как в БАЗИС).
 */
function viewFitCore(part, face, area, format, sharedMargins = null) {
  const content = viewContent(part, face, format);
  const b = content.box;
  const pw = b.x1 - b.x0, ph = b.y1 - b.y0;
  const lay = dimLayout(format);
  const fitFor = m => Math.min(
    (area.w - m.left - m.right) / (pw || 1),
    (area.h - m.top - m.bottom) / (ph || 1)
  );
  // разбиение — по масштабу без разбиения (как в drawView/viewScale)
  const plan0 = planDims(content, format, null);
  const k0 = fitScale(fitFor(sharedMargins || dimMargins({ dimPlan: plan0 }, lay)), format.scaleList);
  const plan = planDims(content, format, k0);
  const margins = dimMargins({ dimPlan: plan }, lay);
  const k = detailScale(fitFor(sharedMargins || margins), format.detail);
  return { content, plan, margins, k };
}

/** Полный расчёт вида (масштаб, план размеров, поля) — для выравнивания сторон. */
export function viewFit(part, face, area, format, sharedMargins = null) {
  return viewFitCore(part, face, area, format, sharedMargins);
}

export function viewScale(part, face, area, format, sharedMargins = null) {
  return viewFitCore(part, face, area, format, sharedMargins).k;
}

/**
 * Рисует вид детали в прямоугольной области листа.
 * @param {object} o {blank: заготовка без размеров, k: заданный масштаб}
 */
export function drawView(scene, part, face, area, format, o = {}) {
  const fit = o.fit || null;
  const content = fit ? fit.content : viewContent(part, face, format);
  const b = content.box;
  const pw = b.x1 - b.x0, ph = b.y1 - b.y0;
  const lay = dimLayout(format);
  // масштаб и план размеров связаны: разбиение цепочек меняет поля, поля —
  // масштаб. Считаем в несколько проходов; важно, что ИТОГОВЫЙ план и
  // масштаб согласованы (масштаб — строго по полям этого плана), иначе
  // размерные линии вылезают за лист.
  const fitFor = m => Math.min(
    (area.w - m.left - m.right) / (pw || 1),
    (area.h - m.top - m.bottom) / (ph || 1)
  );
  let k = null;
  let plan = content.dimPlan;
  if (o.blank) {
    k = o.k || fitFor({ top: 2, bottom: 2, left: 2, right: 2 });
  } else if (fit) {
    plan = fit.plan;
    k = fit.k;
    content.dimPlan = plan;
  } else {
    // Разбиение цепочек зависит от масштаба, а масштаб — от полей плана.
    // Чтобы план и масштаб были согласованы (и не «схлопывались» в ничто),
    // разбиение всегда считается по масштабу БЕЗ разбиения (k0), а итоговый
    // масштаб — по полям разбитого плана. Тогда план одинаков во всех
    // расчётах (viewScale и drawView) и обе стороны листа совпадают.
    const plan0 = planDims(content, format, null);
    const k0 = fitScale(fitFor(dimMargins({ dimPlan: plan0 }, lay)), format.scaleList);
    plan = planDims(content, format, k0);
    const kFit = fitFor(dimMargins({ dimPlan: plan }, lay));
    k = o.k != null ? o.k : detailScale(kFit, format.detail);
  }
  content.dimPlan = plan;
  const margins = o.blank
    ? { top: 2, bottom: 2, left: 2, right: 2 }
    : (o.sharedMargins || (fit ? fit.margins : dimMargins(content, lay)));
  const mirror = face === 'bottom';

  // бумажный габарит детали (без размеров)
  const partW = pw * k, partH = ph * k;
  const totalW = partW + margins.left + margins.right;
  const totalH = partH + margins.top + margins.bottom;
  const boxAlignX = o.alignX || format.layout?.view?.alignX || 'center';
  const boxAlignY = o.alignY || format.layout?.view?.alignY || 'center';
  const freeX = area.w - totalW;
  const freeY = area.h - totalH;
  const offset = (free, mode) => mode === 'start' ? 0 : mode === 'end' ? free : free / 2;
  const ox = area.x + offset(freeX, boxAlignX) + margins.left;
  // Shared margins of both sides give the two views the same paper origin, so
  // their contours coincide instead of drifting with per-side dimension fields.
  const oy = o.alignBottom && !o.sharedMargins
    ? area.y + area.h - margins.bottom - partH
    : area.y + offset(freeY, boxAlignY) + margins.top;
  const partPaper = { l: ox, r: ox + partW, t: oy, b: oy + partH };

  const xf = p => {
    const px = mirror ? (b.x1 - p.x) : (p.x - b.x0);
    return { x: ox + px * k, y: oy + (b.y1 - p.y) * k };
  };
  const lw = format.line.contour ?? format.line.thin;
  // центр детали на листе — для выносок (пазы, кромки)
  const center = { x: ox + partW / 2, y: oy + partH / 2 };
  const dop = { lw: format.line.thin, operationLw: format.line.operation ?? format.line.thin, k, color: '#111', dimW: format.line.dim, dimSize: format.text.dim, lay, part: partPaper, box: b, area, format, margins, center, locale: format.locale };

  drawContour(scene, part.panel, xf, { ...dop, lw });
  if (format.detail.grain) drawGrain(scene, b, xf, dop);
  if (o.blank) {
    const cx = xf({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
    scene.push(text(cx.x, cx.y, face === 'top' ? 'Лицевая в модели' : 'Обратная в модели', {
      size: format.text.size, anchor: 'middle', color: '#666', italic: true
    }));
    return { k, xf, content };
  }
  drawHoles(scene, content, xf, dop);
  // Видимость таблицы пазов не влияет на отображение самих операций.
  drawGrooves(scene, content, xf, dop);
  // обводка кромок — до размеров; выноски номеров — после (чтобы они
  // обходили подписи размеров, а не наоборот)
  if (format.detail.edges) drawEdgeHighlights(scene, part.panel, xf, dop);
  const placed = format.detail.dims ? drawDims(scene, content, xf, dop) : [];
  if (format.detail.dims) drawCutoutRadiusDims(scene, part.panel, xf, dop);
  if (format.detail.edges) {
    dop.busy = b => placed.some(p =>
      Math.min(p.x1, b.x1) - Math.max(p.x0, b.x0) > 0.08 &&
      Math.min(p.y1, b.y1) - Math.max(p.y0, b.y0) > 0.08);
    drawEdgeCallouts(scene, part.panel, xf, dop);
  }
  // выноски пазов — последними: их подписи обходят все уже нарисованные
  // подписи (размеры, номера кромок, таблицы) и не наезжают на них
  drawGrooveCallouts(scene, content, xf, dop, placed);
  // финальная расчистка подписей (последний шанс развести наложившиеся —
  // только вдоль своих размерных линий)
  resolveTextCollisions(scene, area);
  // Знак ЛСК ставится НЕ у детали, а у углов таблицы операций (см. sheets.js):
  // от него считаются координаты X/Y в таблице.
  return { k, xf, content };
}

function drawCutoutRadiusDims(scene, panel, xf, o) {
  const dim = (panel.contour && panel.contour.elems) || [];
  const visit = (elems, isCutout = false) => {
    for (const e of elems || []) {
      if (e.t === 'list') { visit(e.contour?.elems, true); continue; }
      if (!isCutout) continue;
      if (e.t === 'line') {
        const a = xf(e.p1), b = xf(e.p2), len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1) continue;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const nx = (b.y - a.y) / len, ny = (a.x - b.x) / len;
        const offset = 3.2;
        const p = { x: mx + nx * offset, y: my + ny * offset };
        scene.push(line(a.x, a.y, p.x, p.y, { w: o.dimW, s: '#555', tag: 'dimension' }));
        scene.push(line(b.x, b.y, p.x, p.y, { w: o.dimW, s: '#555', tag: 'dimension' }));
        scene.push(line(p.x - nx * len * .45, p.y - ny * len * .45, p.x + nx * len * .45, p.y + ny * len * .45, { w: o.dimW, s: '#333', tag: 'dimension' }));
        scene.push(text(p.x, p.y - 1, fmtNum(len / (o.k || 1), o.locale), { size: o.dimSize, anchor: 'middle', color: '#333', dim: 'cutout' }));
      } else if (e.t === 'arc') {
        const { a1, a2, r } = arcSweepRad(e);
        const am = (a1 + a2) / 2;
        const edge = xf({ x: e.c.x + r * Math.cos(am), y: e.c.y + r * Math.sin(am) });
        const center = xf(e.c);
        const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
        if (radius < 0.5) continue;
        scene.push(line(center.x, center.y, edge.x, edge.y, { w: o.dimW, s: '#333', tag: 'dimension' }));
        scene.push(text((center.x + edge.x) / 2, (center.y + edge.y) / 2 - 1, `R${fmtNum(r, o.locale)}`, { size: o.dimSize, anchor: 'middle', color: '#333', dim: 'cutout-radius' }));
      }
    }
  };
  visit(dim);
}

/**
 * Таблица сверления — колонки как в БАЗИС: № | D | H | X | Y | Тип.
 * X/Y — от базы ВИДА (для «спины» X зеркалится, как в БАЗИС).
 *
 * sides — массив показанных сторон (['top'] | ['bottom'] | ['top','bottom']).
 * Для двусторонней детали таблица ОДНА на весь лист: строки «обр.» считаются
 * от базы обратной стороны (X зеркалится), остальные — от базы лицевой; если
 * показана только одна сторона, все строки считаются от её базы.
 *
 * opts: {columns: ['n','d',…], sort: 'index'|'x'|'y'|'d', ascending: bool,
 *        fit: bool} — fit=true заставляет таблицу ужиматься (шрифт + колонки),
 *        чтобы вписаться в заданную ширину контейнера.
 */
/**
 * Раскладка таблицы операций: строки, ячейки, ширины колонок, кегль.
 * Общая для отрисовки и для измерения (движок раскладки листа и редактор
 * компоновки считают ширину таблицы одинаково).
 */
function opsTableLayout(part, sides, format, maxW, opts = {}, sizeIn) {
  const colLabels = tableLabels(OPS_COLS, opts.labels);
  const thk = Math.abs(part.panel.thickness || 16);
  const rows = buildHoleTable(part.panel.holes || [], thk);
  if (!rows.length) return { rows, keys: [], cells: [], widths: [], size: format.text.table, totalW: 0, totalH: 0 };
  const list = Array.isArray(sides) ? sides : [sides];
  const box = partBox(part.panel);
  const r1 = v => Math.round(v * 10) / 10;
  // база вида для строки: «обр.» — обратная сторона (X зеркалится)
  const baseSide = row => {
    const s = row.side === 'bottom' ? 'bottom' : 'top';
    return list.includes(s) ? s : (list[0] || 'top');
  };
  const coords = row => {
    const mirror = baseSide(row) === 'bottom';
    return { xx: mirror ? (box.x1 - row.x) : (row.x - box.x0), yy: row.y - box.y0 };
  };
  // состав и порядок колонок
  const colKeys = (opts.columns && opts.columns.length ? opts.columns : OPS_COL_KEYS)
    .filter(k => colLabels[k]);
  const keys = colKeys.length ? colKeys : OPS_COL_KEYS;
  // сортировка — ВНУТРИ групп (порядок групп остаётся как в БАЗИС)
  const sorted = sortRows(rows, opts.sort, opts.ascending !== false, row => {
    const c = coords(row);
    if (opts.sort === 'x') return c.xx;
    if (opts.sort === 'y') return c.yy;
    if (opts.sort === 'd') return row.dia;
    return row.n;
  });
  const cells = sorted.map(row => {
    const c = coords(row);
    return keys.map(k => {
      switch (k) {
        case 'n': return String(row.n);
        case 'd': return fmtNum(row.dia, format.locale);
        case 'h': return row.through ? '' : fmtNum(row.depth, format.locale);
        case 'x': return fmtNum(r1(c.xx), format.locale);
        case 'y': return fmtNum(r1(c.yy), format.locale);
        case 'type': return row.label;
        default: return '';
      }
    });
  });
  const pad = 1.2;
  // Общий кегль всех таблиц сохраняется; узкие контейнеры сжимают только
  // ширину ячеек. Переполнение по высоте решается пагинацией/контейнером.
  let size = sizeIn != null ? sizeIn : format.text.table;
  const minSize = opts.minSize != null ? opts.minSize : 1.4;
  const widthsAt = sz => keys.map((k, i) => {
    let mx = textWidth(colLabels[k], sz, format.text.font);
    for (const row of cells) mx = Math.max(mx, textWidth(row[i], sz, format.text.font));
    return mx + pad;
  });
  let widths = widthsAt(size);
  let naturalW = widths.reduce((a, b) => a + b, 0);
  // Контейнеру разрешено занимать выделенное ему flex-раскладчиком место.
  // Если рамка листа не даёт расширить его, уменьшаем кегль пропорционально,
  // сохраняя все колонки и полный текст ячеек.
  if (Number.isFinite(maxW) && maxW > 0 && naturalW > maxW) {
    size *= maxW / naturalW;
    widths = widthsAt(size);
    naturalW = widths.reduce((a, b) => a + b, 0);
  }
  const cw = widths;
  const totalW = cw.reduce((a, b) => a + b, 0);
  return {
    rows: sorted, keys, cells, size, cw, totalW,
    nGroups: new Set(rows.map(r => r.group)).size
  };
}

export function drawHoleTable(scene, part, sides, x, y, w, format, maxH, opts = {}) {
  const target = [];
  const naturalH = drawHoleTableNatural(target, part, sides, x, y, w, format, opts);
  if (maxH > 0 && naturalH > maxH) {
    const k = maxH / naturalH;
    scene.push(...target.map(item => scaleSceneItem(item, x, y, k)));
    return maxH;
  }
  scene.push(...target);
  return naturalH;
}

function drawHoleTableNatural(scene, part, sides, x, y, w, format, opts = {}) {
  const colLabels = tableLabels(OPS_COLS, opts.labels);
  const thk = Math.abs(part.panel.thickness || 16);
  const allRows = buildHoleTable(part.panel.holes || [], thk);
  if (!allRows.length) return 0;
  const nGroups = new Set(allRows.map(r => r.group)).size;
  let size = format.text.table;
  const rowH = format.text.row || size * 1.3;
  // Высота зависит от полного набора операций. Ряды не скрываются и не
  // ужимаются по maxH: это задача flex-компоновки соседних контейнеров.
  const headH = rowH;

  const lay = opsTableLayout(part, sides, format, w, opts, size);
  const keys = lay.keys, cells = lay.cells, cw = lay.cw, totalW = lay.totalW;
  let sorted = lay.rows;

  // полосы таблицы: шапка → (заголовок группы → строки)…
  // у полосы-заголовка группы НЕТ вертикальных разделителей (единая строка)
  const bands = [];
  let ry = y;
  bands.push({ y: ry, h: headH, type: 'head' });
  ry += headH;
  let lastGroup = null;
  sorted.forEach((row, ri) => {
    if (row.group !== lastGroup) {
      bands.push({ y: ry, h: rowH, type: 'group', label: row.group.label });
      ry += rowH;
      lastGroup = row.group;
    }
    bands.push({ y: ry, h: rowH, type: 'row', cells: cells[ri] });
    ry += rowH;
  });
  // Данные операций никогда не скрываются по высоте: контейнер получает
  // фактическую высоту, а соседние контейнеры располагаются после него.
  const h = ry - y;

  // содержимое полос
  bands.forEach(b => {
    if (b.type === 'head') {
      let cx = x;
      keys.forEach((k, i) => {
        scene.push(text(cx + cw[i] / 2, b.y + rowH * 0.66, colLabels[k], { size, anchor: 'middle', bold: true, color: '#111' }));
        cx += cw[i];
      });
    } else if (b.type === 'group') {
      scene.push(text(x + totalW / 2, b.y + rowH * 0.66, b.label, {
        size, anchor: 'middle', bold: true, color: '#111'
      }));
    } else if (b.type === 'more') {
      scene.push(text(x + 1, b.y + rowH * 0.66, b.label, {
        size, color: '#666', italic: true
      }));
    } else {
      let cx = x;
      b.cells.forEach((s, ci) => {
        scene.push(text(cx + cw[ci] / 2, b.y + rowH * 0.66, s, { size, anchor: 'middle', color: '#111' }));
        cx += cw[ci];
      });
    }
  });

  // Горизонтальные линейки — под каждой строкой (в БАЗИС так же), включая
  // строки-группы; линейка под шапкой — общая граница с первой строкой.
  for (const b of bands) scene.push(line(x, b.y, x + totalW, b.y, { w: format.line.table, s: '#111' }));
  scene.push(line(x, ry, x + totalW, ry, { w: format.line.table, s: '#111' }));
  // вертикальные разделители — только в шапке и строках (не в заголовках групп)
  for (const b of bands) {
    if (b.type === 'group') continue;
    let vx = x;
    for (let i = 0; i < cw.length - 1; i++) {
      vx += cw[i];
      scene.push(line(vx, b.y, vx, b.y + b.h, { w: format.line.table, s: '#111' }));
    }
  }
  // РАМКА таблицы (внешние границы) — по требованию заказчика
  scene.push(rect(x, y, totalW, h, { lw: format.line.table, s: '#111' }));
  return h;
}

/** Ширина таблицы сверления (для раскладки листа) — мм. */
export function holeTableWidth(part, sides, format, maxW = Infinity, opts = {}) {
  if (!(part.panel.holes || []).length) return 0;
  const lay = opsTableLayout(part, sides, format, maxW, opts);
  return lay.totalW;
}

/**
 * Таблица пазов: № | W | D | Сторона | Отступ.
 *
 *  * W/D — по ГЕОМЕТРИИ сечения (профиля), а не по декларативным атрибутам:
 *    в эталонных model.xml у многих пазов w/d не записаны (0), хотя профиль
 *    есть (напр. «Паз Фальц 16_4х8»: профиль 4×8, атрибуты пустые);
 *  * «Отступ» — расстояние от края панели до паза (по нормали к траектории);
 *  * под таблицей — схематичные СЕЧЕНИЯ пазов (мини-виды) с размерами W и D.
 */
export function drawGrooveTable(scene, part, x, y, w, format, opts = {}) {
  const target = [];
  const naturalH = drawGrooveTableNatural(target, part, x, y, w, format, opts);
  // Высота — содержимое, а ширина — контейнер. Изотропное ужатие по высоте
  // одновременно сужает столбцы и делает таблицу нечитаемой, поэтому maxH
  // намеренно не масштабирует таблицу.
  scene.push(...target);
  return naturalH;
}

function scaleSceneItem(item, ox, oy, k) {
  const out = { ...item };
  const xy = key => { if (Number.isFinite(out[key])) out[key] = oy + (out[key] - oy) * k; };
  for (const key of ['y', 'y1', 'y2', 'cy']) xy(key);
  for (const key of ['x', 'x1', 'x2', 'cx']) if (Number.isFinite(out[key])) out[key] = ox + (out[key] - ox) * k;
  if (item.t === 'rect' || item.t === 'img') {
    for (const key of ['w', 'h']) if (Number.isFinite(out[key])) out[key] *= k;
  }
  if (['line', 'poly', 'arc', 'circle', 'rect'].includes(item.t) && Number.isFinite(out.w)) out.w *= k;
  if (Number.isFinite(out.lw)) out.lw *= k;
  for (const key of ['r', 'size']) if (Number.isFinite(out[key])) out[key] *= k;
  if (Array.isArray(out.pts)) out.pts = out.pts.map(p => ({ x: ox + (p.x - ox) * k, y: oy + (p.y - oy) * k }));
  if (Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.w) && Number.isFinite(out.h) && item.t === 'rect') {
    out.x = ox + (item.x - ox) * k; out.y = oy + (item.y - oy) * k;
    out.w = item.w * k; out.h = item.h * k;
  }
  return out;
}

export function grooveTableWidth(part, format, opts = {}) {
  const colLabels = tableLabels(GROOVE_COLS, opts.labels);
  const cuts = part.panel.cuts || [];
  if (!cuts.length) return 0;
  const thk = Math.abs(part.panel.thickness || 16);
  const geoms = cuts.map(c => grooveGeom(c, thk));
  const offsets = geoms.map(g => grooveEdgeOffset(g, part.panel.contour));
  const keys = (opts.columns && opts.columns.length ? opts.columns : GROOVE_COL_KEYS).filter(k => colLabels[k]);
  const kk = keys.length ? keys : GROOVE_COL_KEYS;
  const cells = geoms.map((g, i) => kk.map(k => {
    switch (k) {
      case 'n': return String(i + 1);
      case 'w': return fmtNum(g.w, format.locale);
      case 'd': return fmtNum(g.depth, format.locale);
      case 'side': return grooveSideText(g);
      case 'off': return offsets[i] != null ? fmtNum(offsets[i], format.locale) : '—';
      default: return '';
    }
  }));
  return kk.reduce((sum, k, i) => {
    let width = textWidth(colLabels[k], format.text.table, format.text.font);
    for (const row of cells) width = Math.max(width, textWidth(row[i], format.text.table, format.text.font));
    return sum + width + 1.2;
  }, 0);
}

function drawGrooveTableNatural(scene, part, x, y, w, format, opts = {}) {
  const colLabels = tableLabels(GROOVE_COLS, opts.labels);
  const cuts = part.panel.cuts || [];
  if (!cuts.length) return 0;
  const thk = Math.abs(part.panel.thickness || 16);
  const size = format.text.table;
  let rowH = size * 1.55;
  const geoms = cuts.map(c => grooveGeom(c, thk));
  const offsets = geoms.map(g => grooveEdgeOffset(g, part.panel.contour));
  const keys = (opts.columns && opts.columns.length ? opts.columns : GROOVE_COL_KEYS)
    .filter(k => colLabels[k]);
  const kk = keys.length ? keys : GROOVE_COL_KEYS;
  const cells = geoms.map((g, i) => kk.map(k => {
    switch (k) {
      case 'n': return String(i + 1);
      case 'w': return fmtNum(g.w, format.locale);
      case 'd': return fmtNum(g.depth, format.locale);
      case 'side': return grooveSideText(g);
      case 'off': return offsets[i] != null ? fmtNum(offsets[i], format.locale) : '—';
      default: return '';
    }
  }));
  // ширины колонок — по содержимому (шапка + значения)
  let widths = kk.map((k, i) => {
    let mx = textWidth(colLabels[k], size, format.text.font);
    for (const row of cells) mx = Math.max(mx, textWidth(row[i], size, format.text.font));
    return mx + 1.2;
  });
  let total = widths.reduce((a, b) => a + b, 0);
  let actualSize = size;
  if (total > w && w > 0) {
    actualSize *= w / total;
    widths = widths.map(value => value * actualSize / size);
    total = widths.reduce((a, b) => a + b, 0);
  }
  rowH *= actualSize / size;
  const cw = widths;
  const totalW = cw.reduce((a, b) => a + b, 0);
  scene.push(text(x, y + actualSize, 'Пазы', { size: actualSize, bold: true, color: '#111' }));
  let cy = y + actualSize * 1.4;
  let cx = x;
  kk.forEach((c, i) => {
    const t = colLabels[c];
    scene.push(text(cx + cw[i] / 2, cy + rowH * 0.72, t, { size: actualSize, anchor: 'middle', bold: true, color: '#111' }));
    cx += cw[i];
  });
  scene.push(line(x, cy + rowH, x + totalW, cy + rowH, { w: format.line.table, s: '#111' }));
  cy += rowH;
  cells.forEach(vals => {
    let vx = x;
    vals.forEach((v, ci) => {
      scene.push(text(vx + cw[ci] / 2, cy + rowH * 0.72, v, { size: actualSize, anchor: 'middle', color: '#111' }));
      vx += cw[ci];
    });
    // горизонтальная линия строки + вертикальные разделители
    scene.push(line(x, cy + rowH, x + totalW, cy + rowH, { w: format.line.table, s: '#111' }));
    let gx = x;
    for (let i = 0; i < cw.length - 1; i++) {
      gx += cw[i];
      scene.push(line(gx, cy, gx, cy + rowH, { w: format.line.table, s: '#111' }));
    }
    cy += rowH;
  });
  scene.push(rect(x, y + actualSize * 1.4, totalW, cy - (y + actualSize * 1.4), { lw: format.line.table, s: '#111' }));
  const tableH = cy - y;
  // схематичные сечения пазов — рядом с таблицей (под ней, в той же колонке)
  const secH = drawGrooveSections(scene, geoms, x, cy + 1.5, w, format);
  return tableH + (secH ? 1.5 + secH : 0);
}

/**
 * Мини-виды сечений пазов: по одному на паз — контур профиля с размерами
 * W и D и стороной паза. Раскладываются в колонке таблиц операций.
 */
function drawGrooveSections(scene, geoms, x, y, w, format) {
  const S = SECTION_VIEW;
  if (w < S.w + 1) return 0;                 // колонка узка — сечения не помещаются
  const gap = 1.5;
  const perRow = Math.max(1, Math.floor((w + gap) / (S.w + gap)));
  const rows = Math.ceil(geoms.length / perRow);
  geoms.forEach((g, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    drawGrooveSection(scene, g, x + col * (S.w + gap), y + row * (S.h + gap), format, i + 1);
  });
  return rows ? rows * S.h + (rows - 1) * gap : 0;
}

/**
 * Обрезать текст по ширине (многоточие).
 * Результат ГАРАНТИРОВАННО укладывается в maxW: иначе обрезанные ячейки
 * наезжали бы друг на друга в узких колонках.
 */
function clipText(s, size, maxW, font = 'roboto') {
  const str = String(s == null ? '' : s);
  if (!(maxW > 0)) return '';
  if (textWidth(str, size, font) <= maxW) return str;
  const dot = '…';
  let out = str;
  while (out.length > 1 && textWidth(out + dot, size, font) > maxW) out = out.slice(0, -1);
  while (out.length > 0 && textWidth(out + dot, size, font) > maxW) out = out.slice(0, -1);
  return out + dot;
}

/** Естественная ширина таблицы кромок (мм) — по содержимому. */
export function edgeTableWidth(part, format, opts = {}) {
  const colLabels = tableLabels(EDGE_COLS, opts.labels);
  const rows = edgeRowsDrawn(part.panel);
  if (!rows.length) return 0;
  const size = format.text.table;
  const keys = (opts.columns && opts.columns.length ? opts.columns : EDGE_COL_KEYS)
    .filter(k => colLabels[k]);
  const kk = keys.length ? keys : EDGE_COL_KEYS;
  const cells = rows.map((r, i) => kk.map(k => {
    switch (k) {
      case 'n': return String(i + 1);
      case 'mat': return r.mat || r.sign || '—';
      case 'art': return r.matArt || r.sign || '';
      case 't': return fmtNum(r.thick, format.locale);
      case 'w': return fmtNum(r.width, format.locale);
      case 'len': return fmtNum(r.len, format.locale);
      case 'clip': return r.clip ? 'Да' : 'Нет';
      case 'allow': return fmtNum(r.allow, format.locale);
      default: return '';
    }
  }));
  const widths = kk.map((k, i) => {
    let mx = textWidth(colLabels[k], size, format.text.font);
    for (const row of cells) mx = Math.max(mx, textWidth(row[i], size, format.text.font));
    return mx + 1.2;
  });
  return widths.reduce((a, b) => a + b, 0);
}

/**
 * Таблица кромок: № | Материал | Т | Ш | Длина.
 * Номера соответствуют выноскам на чертеже детали.
 */
export function drawEdgeTable(scene, part, face, x, y, w, format, maxH, opts = {}) {
  const target = [];
  const naturalH = drawEdgeTableNatural(target, part, face, x, y, w, format, opts);
  if (naturalH <= 0) {
    scene.push(text(x, y + format.text.table, 'Кромки (нет облицованных граней)', { size: format.text.table, color: '#777', italic: true }));
    return format.text.table * 1.55;
  }
  if (maxH > 0 && naturalH > maxH) {
    const k = maxH / naturalH;
    scene.push(...target.map(item => scaleSceneItem(item, x, y, k)));
    return maxH;
  }
  scene.push(...target);
  return naturalH;
}

function drawEdgeTableNatural(scene, part, face, x, y, w, format, opts = {}) {
  const colLabels = tableLabels(EDGE_COLS, opts.labels);
  const rows = edgeRowsDrawn(part.panel);
  if (!rows.length) return 0;
  const keys = (opts.columns && opts.columns.length ? opts.columns : EDGE_COL_KEYS)
    .filter(k => colLabels[k]);
  const kk = keys.length ? keys : EDGE_COL_KEYS;
  const cells = rows.map((r, i) => kk.map(k => {
    switch (k) {
      case 'n': return String(i + 1);
      case 'mat': return r.mat || r.sign || EDGE_MAT_FALLBACK;
      case 'art': return r.matArt || r.sign || '';
      case 't': return fmtNum(r.thick, format.locale);
      case 'w': return fmtNum(r.width, format.locale);
      case 'len': return fmtNum(r.len, format.locale);
      case 'clip': return r.clip ? 'Да' : 'Нет';
      case 'allow': return fmtNum(r.allow, format.locale);
      default: return '';
    }
  }));
  // Кегль таблиц единый. Сначала ограничиваем ширину заголовками и значениями,
  // затем уменьшаем только горизонтальный масштаб колонок — высота символов
  // остаётся равна text.table, как в спецификациях.
  let size = format.text.table;
  // Ширина колонки = самая широкая строка этой колонки (заголовок или
  // значение), а не только заголовок: иначе данные обрезаются, хотя место
  // в ячейке есть. Это то же правило, что у остальных таблиц.
  let widths = kk.map((key, i) => {
    let mx = textWidth(colLabels[key], size, format.text.font);
    for (const row of cells) mx = Math.max(mx, textWidth(String(row[i] ?? ''), size, format.text.font));
    return mx + 1.2;
  });
  let naturalW = widths.reduce((a, b) => a + b, 0);
  // Сохраняем каждый столбец и каждую строку. Только если рамка листа
  // ограничила доступную ширину — уменьшается кегль, а не текст/колонки.
  if (w > 0 && naturalW > w) {
    size *= w / naturalW;
    widths = widths.map(v => v * size / format.text.table);
    naturalW = widths.reduce((a, b) => a + b, 0);
  }
  const cw = widths;
  const totalW = cw.reduce((a, b) => a + b, 0);
  const rowH = size * 1.55;
  const titleH = size * 1.4;
  const shown = cells;
  const hidden = 0;

  // face — сторона, которую показывает лист. Кромки в .model.xml стороны не
  // хранят, поэтому подпись только уточняет, к какому виду относится
  // таблица; если в строке заголовка места нет — подпись не ставим.
  const title = 'Кромки (облицовка)';
  const faceLabel = face === 'top' ? 'лицевая' : face === 'bottom' ? 'обратная' : '';
  scene.push(text(x, y + size, title, { size, bold: true, color: '#111' }));
  if (faceLabel) {
    const tw = textWidth(title, size, format.text.font);
    const lw = textWidth(faceLabel, size, format.text.font);
    if (tw + 1.2 + lw <= totalW) {
      scene.push(text(x + tw + 1.2, y + size, faceLabel, { size, color: '#777' }));
    }
  }
  let cy = y + size * 1.4;
  let cx = x;
  kk.forEach((k, i) => {
    scene.push(text(cx + cw[i] / 2, cy + rowH * 0.72,
      clipText(colLabels[k], size, cw[i] - 0.4, format.text.font), {
        size, anchor: 'middle', bold: true, color: '#111'
      }));
    cx += cw[i];
  });
  // Нижняя граница шапки отделяет заголовки от строк данных.
  scene.push(line(x, cy + rowH, x + totalW, cy + rowH, { w: format.line.table, s: '#111' }));
  cy += rowH;
  shown.forEach(row => {
    let vx = x;
    row.forEach((v, ci) => {
      const t = clipText(v, size, cw[ci] - 0.6, format.text.font);
      scene.push(text(vx + cw[ci] / 2, cy + rowH * 0.72, t, { size, anchor: 'middle', color: '#111' }));
      vx += cw[ci];
    });
    scene.push(line(x, cy + rowH, x + totalW, cy + rowH, { w: format.line.table, s: '#111' }));
    let gx = x;
    for (let i = 0; i < cw.length - 1; i++) {
      gx += cw[i];
      scene.push(line(gx, cy, gx, cy + rowH, { w: format.line.table, s: '#111' }));
    }
    cy += rowH;
  });
  if (hidden > 0) {
    scene.push(text(x + 1, cy + rowH * 0.72, `… ещё ${hidden}`, {
      size, color: '#666', italic: true
    }));
    cy += rowH;
  }
  scene.push(rect(x, y + size * 1.4, totalW, cy - (y + size * 1.4), { lw: format.line.table, s: '#111' }));
  return cy - y;
}

/**
 * Знак ЛСК (локальной системы координат) — как в БАЗИС: СНАРУЖИ угла таблицы
 * операций, от которого считаются координаты X/Y в таблице. Центр знака —
 * кружок, от него два луча со стрелками вдоль осей (лучи смотрят на таблицу).
 * Подписей X/Y/ЛСК в БАЗИС нет — включаются явно (opts.labels === true).
 * (x, y) — центр кружка; возвращает длину луча.
 */
export function drawLsk(scene, face, x, y, format, opts = {}) {
  const size = opts.textSize > 0 ? opts.textSize : format.text.table;
  const arm = opts.arm > 0 ? opts.arm : 22;
  const r = opts.circle != null ? opts.circle : 1.2;
  // Направления лучей: ось смотрит ВНУТРЬ контейнера, к которому привязан знак
  // (знак стоит снаружи угла). По умолчанию — лицевая сторона: X вправо,
  // обратная: X влево (деталь отражена по Y); Y вверх.
  const dirX = opts.dirX != null ? opts.dirX : (face === 'bottom' ? -1 : 1);
  const dirY = opts.dirY != null ? opts.dirY : -1;
  const dx = dirX * arm;
  const dy = dirY * arm;
  const w = format.line.dim;
  scene.push(circle(x, y, r, { w, s: '#333' }));
  scene.push(line(x + dirX * r, y, x + dx, y, { w, s: '#333' }));
  scene.push(line(x, y + dirY * r, x, y + dy, { w, s: '#333' }));
  // стрелки на концах осей
  const arrow = (ax, ay, ux, uy) => {
    const L = opts.arrow > 0 ? opts.arrow : 3.8;
    const a = Math.tan(12 * Math.PI / 180) * L;
    scene.push(line(ax, ay, ax - ux * L - uy * a, ay - uy * L + ux * a, { w, s: '#333' }));
    scene.push(line(ax, ay, ax - ux * L + uy * a, ay - uy * L - ux * a, { w, s: '#333' }));
  };
  arrow(x + dx, y, Math.sign(dx), 0);
  arrow(x, y + dy, 0, Math.sign(dy));
  if (opts.labels === true) {
    scene.push(text(x + dx + (dx > 0 ? 1.2 : -1.2), y + size * 0.35, 'X', {
      size, anchor: dx > 0 ? 'start' : 'end', color: '#333'
    }));
    scene.push(text(x, y + dy - 0.8, 'Y', { size, anchor: 'middle', color: '#333' }));
    scene.push(text(x + (dx > 0 ? -1.2 : 1.2), y + size * 0.35, 'ЛСК', {
      size, anchor: dx > 0 ? 'end' : 'start', color: '#777'
    }));
  }
  return arm;
}

/** Примечание по кромкам: «Облицовка: 1×19 мм <материал> · длина N мм». */
export function drawEdgeNote(scene, part, x, y, w, format) {
  const rows = edgeRowsDrawn(part.panel);
  if (!rows.length) return 0;
  const size = format.text.table;
  const mats = [...new Set(rows.map(r => r.mat).filter(Boolean))];
  const thick = rows[0].thick || 0;
  const width = rows[0].width || 0;
  const total = rows.reduce((s, r) => s + (r.len || 0), 0);
  const s = `Облицовка: ${fmtNum(thick, format.locale)}×${fmtNum(width, format.locale)} мм ${mats.join(', ')} · длина ${fmtNum(total, format.locale)} мм`;
  // примечание не должно вылезать за свою колонку — ужимаем шрифт, потом переносим
  let fs = size;
  while (fs > 1.4 && textWidth(s, fs) > w) fs -= 0.1;
  const lines = [];
  if (textWidth(s, fs) <= w) {
    lines.push(s);
  } else {
    // перенос по словам в пределах ширины колонки
    let cur = '';
    for (const word of s.split(' ')) {
      const cand = cur ? cur + ' ' + word : word;
      if (textWidth(cand, fs) > w && cur) { lines.push(cur); cur = word; }
      else cur = cand;
    }
    if (cur) lines.push(cur);
    // если даже слово не влезает — режем по символам
    const fixed = [];
    for (const ln of lines) {
      if (textWidth(ln, fs) <= w) { fixed.push(ln); continue; }
      let part2 = '';
      for (const ch of ln) {
        if (textWidth(part2 + ch, fs) > w && part2) { fixed.push(part2); part2 = ch; }
        else part2 += ch;
      }
      if (part2) fixed.push(part2);
    }
    lines.length = 0;
    lines.push(...fixed);
  }
  const lh = fs * 1.25;
  lines.forEach((ln, i) => {
    scene.push(text(x, y + fs + i * lh, ln, { size: fs, color: '#111' }));
  });
  return fs + (lines.length - 1) * lh;
}

