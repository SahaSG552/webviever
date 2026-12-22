// Узловые точки выделения («grips») — по правилам реальных CAD-систем.
//
// Правила (FluidCAD: `hit-test.ts → vertexSlots()`, `vertex-picking.ts`;
// AutoCAD: средняя точка и радиальные ручки):
//  * набор узлов = СЕМАНТИЧЕСКИЕ точки элемента: концы отрезка, концы и центр
//    дуги, центр окружности/эллипса, вершины сплайна; плюс средняя точка
//    отрезка/дуги (перенос элемента целиком) и четыре радиальные ручки
//    окружности (радиус);
//  * узлы на общей точке склеиваются в одну ручку (FluidCAD: `visibleGroups()`),
//    совпадающие по позиции — тоже (допуск 1e-6 мм);
//  * вершина побеждает тело элемента при захвате, радиус захвата — в экранных
//    пикселях (FluidCAD: «Vertices win outright»);
//  * перетаскивание узла = перемещение точки скетча: решатель тянет всю
//    связанную геометрию (аналог `dragSolve` во FluidCAD).
//
// Смысл узла — точка скетча (`sk.points`): характерные точки элемента ссылаются
// на id точек, поэтому перемещение узла = перемещение точки.

import * as M from './model.js';
import { arcMidPoint } from '../geom/arc3.js';

const TAU = Math.PI * 2;

/** Радиус захвата узла, экранных пикселей (FluidCAD: `pickRadiusPx`). */
export const GRIP_PX = 7;

/**
 * Узловые точки элемента.
 * @param {object} sk скетч
 * @param {object} e элемент
 * @returns {Array<{key:string, kind:string, ptId:number|null, x:number, y:number}>}
 *   kind: 'end' | 'mid' | 'center' | 'quad'
 */
export function gripsOf(sk, e) {
  const out = [];
  if (!e) return out;
  const P = id => (id == null ? null : M.pointOf(sk, id));
  if (e.type === 'line') {
    const a = P(e.p1), b = P(e.p2);
    if (a) out.push({ key: 'p1', kind: 'end', ptId: e.p1, x: a.x, y: a.y });
    if (b) out.push({ key: 'p2', kind: 'end', ptId: e.p2, x: b.x, y: b.y });
    if (a && b) {
      out.push({ key: 'mid', kind: 'mid', ptId: null, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    return out;
  }
  if (e.type === 'arc') {
    const a = P(e.p1), b = P(e.p2), c = P(e.c);
    if (a) out.push({ key: 'p1', kind: 'end', ptId: e.p1, x: a.x, y: a.y });
    if (b) out.push({ key: 'p2', kind: 'end', ptId: e.p2, x: b.x, y: b.y });
    /* ВЕРШИНА ДУГИ (итерация 46): ручка «центра» тянет ВЕРШИНУ — концы дуги
       остаются на месте, дуга пересчитывается по трём точкам; вершина перешла
       хорду — дуга стала противоположной четвертью (инверсия).
       Старые дуги (без вершины) сохраняют прежнюю ручку центра. */
    const apexId = e.meta && e.meta.apex != null ? e.meta.apex : null;
    const ap = apexId != null ? P(apexId) : null;
    if (!ap && c) out.push({ key: 'c', kind: 'center', ptId: e.c, x: c.x, y: c.y });
    // середина дуги — ручка РАДИУСА (solidcraft ArcRadius): концы едут по лучам
    if (c && a && b) {
      const m = arcMidPoint(c, a, b, e.dir);
      if (m) {
        /* Ручка радиуса и вершина не должны совпадать — иначе вершину не
           схватить (ручки перекрываются, а вершина — главная ручка дуги).
           Совпали — ручку радиуса уводим на диаметрально противоположную
           точку окружности: расстояние от центра там то же (= радиус), так
           что перетаскивание работает как обычно.
           Допуск — 1 % радиуса (минимум 0.05 мм): вершина, поставленная
           кликом по середине дуги, отличается от вычисленной середины на
           пиксель курсора. */
        const rr = Math.hypot(a.x - c.x, a.y - c.y);
        const same = ap && Math.hypot(ap.x - m.x, ap.y - m.y) < Math.max(0.05, rr * 0.01);
        out.push({
          key: 'mid', kind: 'mid', ptId: null,
          x: same ? 2 * c.x - m.x : m.x,
          y: same ? 2 * c.y - m.y : m.y
        });
      }
    }
    /* Вершина — ПОСЛЕДНЕЙ: если ручки всё же совпали (пользователь поставил
       вершину ровно в середину дуги), схватывается вершина — она главная. */
    if (ap) out.push({ key: 'c', kind: 'apex', ptId: apexId, x: ap.x, y: ap.y });
    return out;
  }
  if (e.type === 'circle') {
    const c = P(e.c);
    if (!c) return out;
    out.push({ key: 'c', kind: 'center', ptId: e.c, x: c.x, y: c.y });
    const r = e.r || 0;
    if (r > 0) {
      for (const q of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        out.push({
          key: 'q' + q[0] + '_' + q[1], kind: 'quad', ptId: null,
          x: c.x + q[0] * r, y: c.y + q[1] * r
        });
      }
    }
    return out;
  }
  if (e.type === 'ellipse') {
    const c = P(e.c);
    if (!c) return out;
    out.push({ key: 'c', kind: 'center', ptId: e.c, x: c.x, y: c.y });
    /* Осевые ручки эллипса (как радиальные у окружности): концы большой и
       малой полуосей. Перетаскивание меняет rx или ry, центр остаётся на
       месте. Поворот rot (рад, как в ellipsePts) учитываем при позиционировании. */
    const rx = e.rx || 0, ry = e.ry || 0;
    const rot = e.rot || 0;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    if (rx > 0) {
      out.push({ key: 'rx+', kind: 'quad', ptId: null, axis: 'rx', sign: 1,
        x: c.x + rx * cr, y: c.y + rx * sr });
      out.push({ key: 'rx-', kind: 'quad', ptId: null, axis: 'rx', sign: -1,
        x: c.x - rx * cr, y: c.y - rx * sr });
    }
    if (ry > 0) {
      out.push({ key: 'ry+', kind: 'quad', ptId: null, axis: 'ry', sign: 1,
        x: c.x - ry * sr, y: c.y + ry * cr });
      out.push({ key: 'ry-', kind: 'quad', ptId: null, axis: 'ry', sign: -1,
        x: c.x + ry * sr, y: c.y - ry * cr });
    }
    return out;
  }
  if (e.type === 'spline') {
    for (const id of (e.pts || [])) {
      const q = P(id);
      if (q) out.push({ key: 's' + id, kind: 'end', ptId: id, x: q.x, y: q.y });
    }
    return out;
  }
  return out;
}

/**
 * Узлы всех выделенных элементов. Совпадающие точки склеиваются в одну ручку.
 * @param {object} sk скетч
 * @param {Iterable<number>} ids выделенные элементы
 * @returns {Array<{entityId:number, key:string, kind:string, ptId:number|null, x:number, y:number}>}
 */
export function gripsForSelection(sk, ids) {
  const out = [];
  const seenPt = new Set();
  const seenPos = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const g of gripsOf(sk, e)) {
      // узел на общей точке показываем один раз (он общий для элементов)
      if (g.ptId != null) {
        if (seenPt.has(g.ptId)) continue;
        seenPt.add(g.ptId);
      } else {
        // ручки без своей точки (середина, радиальные) — склеиваем по позиции
        const k = g.x.toFixed(4) + ':' + g.y.toFixed(4);
        if (seenPos.has(k)) continue;
        seenPos.add(k);
      }
      out.push(Object.assign({ entityId: id }, g));
    }
  }
  return out;
}

/**
 * Ближайший узел к курсору (экранные пиксели). Узел имеет приоритет над телом
 * элемента — как в CAD: ручка небольшая, но «хватается» первой.
 *
 * @param {object} sk скетч
 * @param {Iterable<number>} ids выделенные элементы
 * @param {{x:number,y:number}} screen курсор в пикселях холста
 * @param {(p:object)=>{x:number,y:number}} project мировые → экранные
 * @param {number} tolPx радиус захвата, px
 */
export function pickGrip(sk, ids, screen, project, tolPx = GRIP_PX) {
  let best = null, bd = tolPx;
  for (const g of gripsForSelection(sk, ids)) {
    const s = project({ x: g.x, y: g.y });
    if (!s) continue;
    const d = Math.hypot(s.x - screen.x, s.y - screen.y);
    if (d <= bd) { bd = d; best = g; }
  }
  return best;
}

/**
 * Устойчивый идентификатор узла (для множественного выделения узлов).
 */
export function gripId(g) { return g.entityId + ':' + g.key; }

/**
 * Узлы, попавшие в рамку выделения (узлы — точки, поэтому «в окне» и «через»
 * для них совпадают: считаем все узлы внутри рамки).
 * @param {object} sk
 * @param {Iterable<number>} ids элементы, у которых берём узлы
 * @param {{x0:number,y0:number,x1:number,y1:number}} box рамка (мировые координаты)
 */
export function gripsInBox(sk, ids, box) {
  const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
  const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
  const out = [];
  for (const g of gripsForSelection(sk, ids)) {
    if (g.x >= x0 && g.x <= x1 && g.y >= y0 && g.y <= y1) out.push(g);
  }
  return out;
}

/**
 * Вставить вершину в элемент — FluidCAD «Split» (клик по ребру режет его на два).
 * Первая половина остаётся в исходном элементе, вторая — новый элемент.
 * @returns {{pointId:number, entityId:number|null}|null}
 */
export function splitEntityAt(sk, e, p) {
  if (!e || !p) return null;
  if (e.type === 'line') {
    const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-12) return null;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    if (t <= 1e-4 || t >= 1 - 1e-4) return null;   // слишком близко к концу
    const mid = M.addPoint(sk, a.x + dx * t, a.y + dy * t);
    const tail = e.p2;
    e.p2 = mid;
    const nid = M.addLine(sk, mid, tail, e.meta);
    // P2: ассоциативные паттерны — добавляем новую часть к sourceIds
    if (nid != null) M.remapPatternSources(sk, [e.id], [e.id, nid]);
    return { pointId: mid, entityId: nid };
  }
  if (e.type === 'arc') {
    const c = M.pointOf(sk, e.c);
    if (!c) return null;
    const ang = M.arcAngles(sk, e);
    const r = ang.r;
    if (!(r > 0)) return null;
    // угол точки внутри дуги (по направлению дуги)
    let th = Math.atan2(p.y - c.y, p.x - c.x);
    const span = ang.a2 - ang.a1;
    let rel = th - ang.a1;
    while (rel < 0) rel += TAU;
    if (rel > span - 1e-4 || rel < 1e-4) return null;
    const th2 = ang.a1 + rel;
    const mid = M.addPoint(sk, c.x + r * Math.cos(th2), c.y + r * Math.sin(th2));
    const tail = e.p2;
    e.p2 = mid;
    const nid = M.addArc(sk, e.c, mid, tail, r, e.dir, e.meta);
    /* Вершины (итерация 46): половины стали короче — у каждой своя вершина
       (старая могла остаться вне дуги). */
    if (nid != null && e.meta && e.meta.apex != null) {
      const ne = M.entityOf(sk, nid);
      if (ne) M.setArcApex(sk, ne, null);        // у второй половины — своя
      M.setArcApex(sk, e, e.meta.apex);          // у первой — перенос старой
    }
    // P2: ассоциативные паттерны — добавляем новую часть к sourceIds
    if (nid != null) M.remapPatternSources(sk, [e.id], [e.id, nid]);
    return { pointId: mid, entityId: nid };
  }
  if (e.type === 'spline') {
    // сплайн идёт по точкам — вставляем вершину по ближайшему отрезку
    // (сама сущность модифицируется, ID сохраняется — fingerprint изменится,
    // recalcPatterns перестроит копии автоматически)
    const pts = e.pts || [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = M.pointOf(sk, pts[i]), b = M.pointOf(sk, pts[i + 1]);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const L2 = dx * dx + dy * dy;
      if (L2 < 1e-12) continue;
      const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
      if (t <= 1e-4 || t >= 1 - 1e-4) continue;
      const mid = M.addPoint(sk, a.x + dx * t, a.y + dy * t);
      e.pts = [...pts.slice(0, i + 1), mid, ...pts.slice(i + 1)];
      return { pointId: mid, entityId: null };
    }
  }
  return null;
}

/**
 * Удалить узел (вершину) элемента.
 *
 * Правила — по FluidCAD «Trim» (удаление середины отрезка → две раздельные
 * линии) и AutoCAD «NODE» (удаление вершины ломаной — соседние звенья
 * соединяются):
 *  * середина отрезка/дуги → элемент делится на две части;
 *  * конец отрезка, общий с другим отрезком (вершина ломаной) → вершина
 *    удаляется, два соседних отрезка соединяются новым;
 *  * конец отрезка со своей точкой → отрезок удаляется;
 *  * конец дуги → дуга удаляется;
 *  * вершина сплайна → точка убирается из списка;
 *  * центр окружности/дуги и ручки радиуса не удаляются.
 *
 * @returns {{ok:boolean, error?:string, note?:string}}
 */
export function removeGrip(sk, grip) {
  const e = M.entityOf(sk, grip.entityId);
  if (!e) return { ok: false, error: 'Элемент не найден' };
  if (grip.kind === 'mid') {
    /* Точка деления — СЕРЕДИНА дуги (а не то место, где нарисована ручка:
       у дуги с вершиной ручка радиуса может стоять на противоположной точке
       окружности — делить надо по-настоящему, на дуге). */
    let at = { x: grip.x, y: grip.y };
    if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c), a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      const m = c && a && b ? arcMidPoint(c, a, b, e.dir) : null;
      if (m) at = m;
    }
    const r = splitEntityAt(sk, e, at);
    if (!r) return { ok: false, error: 'Элемент не делится в этой точке' };
    return { ok: true, note: 'Элемент разделён' };
  }
  if (grip.kind === 'quad') return { ok: false, error: 'Ручка радиуса не удаляется' };
  if (grip.kind === 'apex') return { ok: false, error: 'Вершина дуги не удаляется' };
  if (grip.kind === 'center') return { ok: false, error: 'Центр дуги/окружности не удаляется' };
  if (grip.kind !== 'end' || grip.ptId == null) return { ok: false, error: 'Этот узел не удаляется' };

  if (e.type === 'spline') {
    const pts = (e.pts || []).slice();
    const i = pts.indexOf(grip.ptId);
    if (i < 0) return { ok: false, error: 'Вершина не найдена' };
    if (pts.length <= 2) { M.removeEntity(sk, e.id); return { ok: true, note: 'Сплайн удалён' }; }
    pts.splice(i, 1);
    e.pts = pts;
    return { ok: true, note: 'Вершина удалена' };
  }

  // конец отрезка/дуги: ищем другие элементы, делящие эту точку
  const owners = sk.entities.filter(en => en.id !== e.id && M.entityPoints(en).includes(grip.ptId));
  const lines = owners.filter(en => en.type === 'line');
  if (e.type === 'line' && lines.length) {
    if (lines.length > 1) {
      /* В точке сходятся больше двух отрезков — это не вершина ломаной, а
         стык: удалять нечего, иначе разрушилась бы чужая геометрия. */
      return { ok: false, error: 'В точке сходятся ' + (lines.length + 1) + ' отрезка — вершина ломаной не удаляется' };
    }
    /* Вершина ломаной: два звена соединяются одним отрезком.
       ВАЖНО: новый отрезок создаётся ДО удаления старых — иначе сборщик
       мусора точек (removeEntity) съест общие точки и ломаная развалится.
       Метаданные (loop и прочие) переносятся: иначе новый отрезок выпал бы
       из контура детали. */
    const other = e.p1 === grip.ptId ? e.p2 : e.p1;
    const otherLine = lines[0];
    const other2 = otherLine.p1 === grip.ptId ? otherLine.p2 : otherLine.p1;
    const meta = e.meta || otherLine.meta;
    if (!M.addLine(sk, other, other2, meta)) {
      return { ok: false, error: 'Не удалось соединить звенья ломаной' };
    }
    M.removeEntity(sk, e.id);
    M.removeEntity(sk, otherLine.id);
    return { ok: true, note: 'Вершина ломаной удалена' };
  }
  if (e.type === 'line' || e.type === 'arc') {
    M.removeEntity(sk, e.id);
    return { ok: true, note: 'Элемент удалён' };
  }
  return { ok: false, error: 'Этот узел не удаляется' };
}

/**
 * Какие точки скетча двигает узел и как.
 *  - 'end'/'center' — одна точка (ptId) — вершина: тянется связанная геометрия;
 *  - 'apex' — вершина дуги (итерация 46): тянется ТОЛЬКО вершина, дуга
 *    пересчитывается по трём точкам (концы остаются на месте);
 *  - 'mid' — весь элемент едет целиком (mode 'body');
 *  - 'quad' окружности — меняется радиус (центр на месте);
 *  - 'quad' эллипса — меняется rx или ry (центр на месте).
 *
 * @returns {{mode:'point'|'body'|'radius'|'arcRadius'|'arcApex'|'ellipseAxis', points:number[], centerId?:number,
 *            entityId:number, key:string, apexId?:number, axis?:'rx'|'ry', sign?:1|-1}|null}
 */
export function gripTarget(sk, grip) {
  const e = M.entityOf(sk, grip.entityId);
  if (!e) return null;
  if (grip.kind === 'apex') {
    return {
      mode: 'arcApex', points: grip.ptId != null ? [grip.ptId] : [],
      entityId: grip.entityId, key: grip.key, apexId: grip.ptId
    };
  }
  if (grip.kind === 'end' || grip.kind === 'center') {
    return {
      mode: 'point', points: grip.ptId != null ? [grip.ptId] : [],
      entityId: grip.entityId, key: grip.key
    };
  }
  if (grip.kind === 'mid') {
    if (e.type === 'line') return { mode: 'body', points: [e.p1, e.p2], entityId: grip.entityId, key: grip.key };
    if (e.type === 'arc') {
      /* solidcraft: дуга, схваченная «за тело», меняет РАДИУС — концы скользят
         по своим лучам от центра, углы сохраняются (Path::ArcRadius,
         crates/engine/src/cmd/sketch_drag.rs:89-94). Перенос всей дуги делает
         ручка центра (solidcraft: ArcCenter). */
      return {
        mode: 'arcRadius', points: [e.p1, e.p2], centerId: e.c,
        entityId: grip.entityId, key: grip.key
      };
    }
    return null;
  }
  if (grip.kind === 'quad') {
    if (e.type === 'circle') {
      return { mode: 'radius', points: [], centerId: e.c, entityId: grip.entityId, key: grip.key };
    }
    if (e.type === 'ellipse') {
      /* Осевая ручка эллипса — меняет rx или ry, центр на месте.
         axis/sign берём из узла (они проставлены в gripsOf). */
      return {
        mode: 'ellipseAxis', points: [], centerId: e.c,
        entityId: grip.entityId, key: grip.key,
        axis: grip.axis === 'ry' ? 'ry' : 'rx',
        sign: grip.sign === -1 ? -1 : 1
      };
    }
    return null;
  }
  return null;
}
