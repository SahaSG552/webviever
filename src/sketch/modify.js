/**
 * Modify-операции над геометрией скетча — порт solidcraft.
 *
 * Эталон:
 *  • зеркало   — `sketch.mirror`            (crates/engine/src/cmd/sketch_modify.rs:2679)
 *  • копия     — `sketch.move` с copy=true   (там же: copy_through, :2882)
 *  • масштаб   — `sketch.scale`             (там же: transform_in_place, :2922)
 *  • массивы   — `sketch.pattern.rectangular` / `sketch.pattern.circular`
 *                (crates/engine/src/cmd/sketch_pattern.rs — разбор параметров,
 *                 crates/sketch/src/pattern.rs — РАСКЛАДКА копий и выравнивание)
 *
 * Отличия от solidcraft (наши, обоснованы в спецификации §46):
 *  1. Копии в solidcraft АССОЦИАТИВНЫ (паттерн хранится в модели, копии следуют
 *     за исходником). У нас модель скетча без паттернов, поэтому копии статичны.
 *  2. solidcraft не знает понятия «контур детали». У нас контур = сущности с
 *     `meta.loop`; копии по умолчанию идут ВНЕ контура (meta.loop не задан) —
 *     как любая нарисованная вспомогательная геометрия (см. bazis.js:71-88).
 *     Отдельная операция «зеркало всего контура» отражает контур НА МЕСТЕ.
 *  3. Размеры при копировании переносятся (solidcraft: copy_through переносит
 *     только точки и кривые, sketch_modify.rs:2617) — у нас копия детали не
 *     должна оставаться без размеров; ограничения копии — свои, а не ссылки
 *     на исходные точки.
 */

import * as M from './model.js';
import { cloneDims, mirrorDims } from './dims.js';

/** Предел копий (solidcraft: MAX_COPIES = 500, sketch_modify.rs:114). */
export const MAX_COPIES = 500;

/* ------------------------------------------------------------------ */
/* преобразования точек                                                */
/* ------------------------------------------------------------------ */

/** Сдвиг на вектор (dx, dy). */
export const translation = (dx, dy) => p => ({ x: p.x + dx, y: p.y + dy });

/** Поворот вокруг точки на угол deg (градусы, против часовой). */
export function rotation(center, deg) {
  const rad = deg * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return p => {
    const dx = p.x - center.x, dy = p.y - center.y;
    return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  };
}

/**
 * Rhino Rotate: дельта угла между опорным вектором base→reference и
 * вектором base→point. Возвращается в градусах в диапазоне (-180, 180].
 * Нулевой вектор даёт null: такое состояние нельзя интерпретировать как поворот.
 */
export function rotationDeltaDeg(base, reference, point) {
  if (!base || !reference || !point) return null;
  const r0x = reference.x - base.x, r0y = reference.y - base.y;
  const r1x = point.x - base.x, r1y = point.y - base.y;
  if (Math.hypot(r0x, r0y) < 1e-9 || Math.hypot(r1x, r1y) < 1e-9) return null;
  const a0 = Math.atan2(r0y, r0x);
  const a1 = Math.atan2(r1y, r1x);
  let deg = (a1 - a0) * 180 / Math.PI;
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}

/** Масштаб относительно точки с коэффициентом k. */
export const scaling = (center, k) => p => ({
  x: center.x + (p.x - center.x) * k,
  y: center.y + (p.y - center.y) * k
});

/**
 * Отражение относительно прямой a→b (solidcraft: `sketch.mirror`).
 * Формула: p' = a + 2(u·v)u − v, где u — единичный вектор оси, v = p − a.
 */
export function reflection(axis) {
  const a = axis.a, b = axis.b;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) throw new Error('ось отражения вырождена');
  const ux = dx / len, uy = dy / len;
  return p => {
    const vx = p.x - a.x, vy = p.y - a.y;
    const d = 2 * (vx * ux + vy * uy);
    return { x: a.x + d * ux - vx, y: a.y + d * uy - vy };
  };
}

/** Композиция преобразований (слева направо). */
export const composeXf = (...fns) => p => fns.reduce((acc, f) => f(acc), p);

/** Вектор направления после аффинного преобразования (перенос сокращается). */
export function xfVector(xf, v) {
  const a = xf({ x: 0, y: 0 });
  const b = xf({ x: v.x, y: v.y });
  return { x: b.x - a.x, y: b.y - a.y };
}

/* ------------------------------------------------------------------ */
/* выравнивание массива (solidcraft: crates/sketch/src/pattern.rs:20)  */
/* ------------------------------------------------------------------ */

/**
 * Множитель смещения копии по индексу.
 * Слот 0 — всегда исходник. «Центр» чередует стороны, чтобы id копий
 * оставались стабильными (solidcraft: multiplier, pattern.rs:20-28).
 */
export function alignMultiplier(index, align = 'right', reversed = false) {
  let v;
  if (align === 'left') v = -index;
  else if (align === 'center') v = index % 2 === 0 ? -(index / 2) : Math.ceil(index / 2);
  else v = index;
  const s = reversed ? -v : v;
  return s === 0 ? 0 : s;          // без -0 (иначе смещение −0 и сравнения −0 ≠ 0)
}

function normDir(d) {
  const l = Math.hypot(d.x, d.y);
  if (!(l > 1e-9)) return { x: 1, y: 0 };
  return { x: d.x / l, y: d.y / l };
}

/* ------------------------------------------------------------------ */
/* клонирование геометрии                                              */
/* ------------------------------------------------------------------ */

/**
 * Создать копии сущностей с преобразованием точек.
 * @param {object} sk скетч
 * @param {number[]} ids id исходных сущностей
 * @param {(p:{x,y}) => {x,y}} xf преобразование точки
 * @param {object} [opts]
 * @param {number} [opts.scale=1] множитель радиусов/полуосей
 * @param {boolean} [opts.flip=false] отражение: направление дуги меняется
 * @param {number} [opts.rotDelta=0] доворот эллипсов (градусы)
 * @param {object} [opts.meta] метаданные копий
 * @param {object} [opts.assoc] ассоциативная привязка: { patternId, slotIndex }
 * @returns {{ids:number[], points:number[], ents:Map}} id новых сущностей, точек и отображение исходник→копия
 */
export function cloneEntities(sk, ids, xf, opts = {}) {
  const scale = opts.scale == null ? 1 : opts.scale;
  const flip = !!opts.flip;
  const rotDelta = opts.rotDelta || 0;
  const meta = opts.meta || {};
  const assoc = opts.assoc || null;
  const newIds = [];
  const newPts = [];
  const map = new Map();          // исходная точка → копия точки (global, for dims)
  const entMap = new Map();       // исходная сущность → копия сущности
  const entityPointMaps = new Map(); // sourceEntityId → Map(srcPtId → copyPtId)
  let currentSourceId = null;

  // Сбор исходных dim-ограничений ДО cloneDims (чтобы не клонировать их дважды)
  const origDimConsSet = new Set();
  if (assoc) {
    for (const d of (sk.dims || [])) {
      const dc = M.dimConstraint(sk, d);
      if (dc) origDimConsSet.add(dc);
    }
  }

  const pt = oldId => {
    if (map.has(oldId)) return map.get(oldId);
    const p = M.pointOf(sk, oldId);
    if (!p) return null;
    const q = xf(p);
    const id = M.addPoint(sk, q.x, q.y);
    map.set(oldId, id);
    if (assoc && currentSourceId != null) {
      if (!entityPointMaps.has(currentSourceId)) entityPointMaps.set(currentSourceId, new Map());
      entityPointMaps.get(currentSourceId).set(oldId, id);
    }
    newPts.push(id);
    return id;
  };

  for (const id of ids || []) {
    currentSourceId = id;
    const e = M.entityOf(sk, id);
    if (!e) continue;
    let nid = null;
    if (e.type === 'line') {
      const a = pt(e.p1), b = pt(e.p2);
      nid = (a != null && b != null) ? M.addLine(sk, a, b, meta) : null;
    } else if (e.type === 'arc') {
      const c = pt(e.c), a = pt(e.p1), b = pt(e.p2);
      nid = (c != null && a != null && b != null)
        ? M.addArc(sk, c, a, b, (e.r || 0) * scale, flip ? !e.dir : !!e.dir, meta)
        : null;
      /* Клон дуги получает СВОЮ точку-вершину (итерация 46): переносить
         meta.apex исходной дуги нельзя — это была бы общая точка, и
         перетаскивание вершины клона тянуло бы за собой исходную дугу. */
      if (nid != null) {
        const ne = M.entityOf(sk, nid);
        if (ne) M.setArcApex(sk, ne, null);
      }
    } else if (e.type === 'circle') {
      const c = pt(e.c);
      nid = c != null ? M.addCircle(sk, c, (e.r || 0) * scale, meta) : null;
    } else if (e.type === 'ellipse') {
      const c = pt(e.c);
      nid = c != null
        ? M.addEllipse(sk, c, (e.rx || 0) * scale, (e.ry || 0) * scale, (e.rot || 0) + rotDelta, meta)
        : null;
    } else if (e.type === 'spline') {
      const ps = (e.pts || []).map(pt).filter(x => x != null);
      nid = ps.length >= 2 ? M.addSpline(sk, ps, !!e.closed, meta) : null;
    } else if (e.type === 'xline') {
      const p = pt(e.p1);
      if (p == null) continue;
      const d = xfVector(xf, { x: e.x, y: e.y });
      nid = M.addXLine(sk, p, d.x, d.y, meta);
    }
    if (nid) {
      newIds.push(nid);
      entMap.set(id, nid);
      /* Ассоциативная мета: связь копии с исходником.
         pointMap — ТОЛЬКО для точек этого исходника (не cumulative!). */
      if (assoc) {
        const ne = M.entityOf(sk, nid);
        if (ne) {
          const ptMap = entityPointMaps.get(id) || new Map();
          ne.meta = {
            ...(ne.meta || {}),
            _assoc: {
              patternId: assoc.patternId,
              sourceEntityId: id,
              slotIndex: assoc.slotIndex,
              pointMap: Object.fromEntries(ptMap),
            }
          };
        }
      }
    }
  }
  currentSourceId = null;
  /* Размеры копии — копия детали не должна остаться без размеров
     (solidcraft: копия несёт свои размеры). */
  const dims = opts.dims === false ? [] : cloneDims(sk, { srcEnts: ids || [], entMap, ptMap: map, xf });
  /* Ассоциативная мета для размеров копий: связь с исходным размером */
  if (assoc && dims.length) {
    const srcDimByKey = new Map();
    for (const d of (sk.dims || [])) {
      if (d.auto) continue;
      const kind = d.kind || (d.p1 != null && d.p2 != null ? 'linear' : d.ent != null ? 'radius' : d.e1 != null ? 'angle' : null);
      if (!kind) continue;
      let refKey;
      if (kind === 'linear' || kind === 'aligned') refKey = `L:${d.p1}:${d.p2}`;
      else if (kind === 'radius' || kind === 'diameter') refKey = `R:${d.ent}`;
      else if (kind === 'angle') refKey = `A:${d.e1}:${d.e2}`;
      else continue;
      srcDimByKey.set(refKey, d);
    }
    for (const nd of dims) {
      const kind = nd.kind || (nd.p1 != null && nd.p2 != null ? 'linear' : nd.ent != null ? 'radius' : nd.e1 != null ? 'angle' : null);
      if (!kind) continue;
      let srcKey, copyRef;
      if (kind === 'linear' || kind === 'aligned') {
        // Находим исходный размер по обратному отображению точек
        let srcP1 = null, srcP2 = null;
        for (const [srcPt, copyPt] of map.entries()) {
          if (copyPt === nd.p1) srcP1 = srcPt;
          if (copyPt === nd.p2) srcP2 = srcPt;
        }
        if (srcP1 == null || srcP2 == null) continue;
        srcKey = `L:${srcP1}:${srcP2}`;
        copyRef = { p1: nd.p1, p2: nd.p2 };
      } else if (kind === 'radius' || kind === 'diameter') {
        let srcEnt = null;
        for (const [srcE, copyE] of entMap.entries()) {
          if (copyE === nd.ent) srcEnt = srcE;
        }
        if (srcEnt == null) continue;
        srcKey = `R:${srcEnt}`;
        copyRef = { ent: nd.ent };
      } else if (kind === 'angle') {
        let srcE1 = null, srcE2 = null;
        for (const [srcE, copyE] of entMap.entries()) {
          if (copyE === nd.e1) srcE1 = srcE;
          if (copyE === nd.e2) srcE2 = srcE;
        }
        if (srcE1 == null || srcE2 == null) continue;
        srcKey = `A:${srcE1}:${srcE2}`;
        copyRef = { e1: nd.e1, e2: nd.e2 };
      } else continue;
      const srcDim = srcDimByKey.get(srcKey);
      if (!srcDim) continue;
      nd.meta = { ...(nd.meta || {}), _assoc: { patternId: assoc.patternId, sourceDimId: srcDim.id, slotIndex: assoc.slotIndex } };
    }
  }
  /* Клонирование геометрических ограничений (P2, blocker 2):
     ограничения, ссылающиеся ТОЛЬКО на исходные сущности/точки,
     клонируются с remapping ref'ов на копии.
     Dim-ограничения пропускаются (cloneDims уже создал их для копий). */
  if (assoc) {
    const srcEntSet = new Set(ids || []);
    const srcPtSet = new Set(map.keys());
    for (const c of (sk.constraints || [])) {
      // Пропускаем dim-ограничения исходников
      if (origDimConsSet.has(c)) continue;
      // Проверяем, что все ref'ы внутри исходного набора
      let allInSource = true;
      const newRefs = [];
      for (const r of (c.refs || [])) {
        const pid = M.refPointId(r);
        const eid = M.refEntityId(r);
        if (pid != null) {
          if (!srcPtSet.has(pid)) { allInSource = false; break; }
          const mapped = map.get(pid);
          if (mapped == null) { allInSource = false; break; }
          newRefs.push(M.P(mapped));
        } else if (eid != null) {
          if (!srcEntSet.has(eid)) { allInSource = false; break; }
          const mapped = entMap.get(eid);
          if (mapped == null) { allInSource = false; break; }
          newRefs.push(M.E(mapped));
        } else {
          newRefs.push(r);
        }
      }
      if (!allInSource || newRefs.length === 0) continue;
      // Клонируем ограничение с remapped ref'ами
      const nc = { ...c, refs: newRefs };
      delete nc.id;  // addConstraint назначит новый id
      M.addConstraint(sk, nc);
    }
  }
  return { ids: newIds, points: newPts, dims, ents: entMap };
}

/* ------------------------------------------------------------------ */
/* операции                                                             */
/* ------------------------------------------------------------------ */

/**
 * Зеркало (solidcraft `sketch.mirror`): копии выбранных сущностей
 * относительно прямой. Оригинал остаётся на месте.
 * @param {object} sk скетч
 * @param {number[]} ids id сущностей
 * @param {{a:{x,y}, b:{x,y}}} axis прямая отражения
 */
export function mirrorEntities(sk, ids, axis, opts = {}) {
  const xf = reflection(axis);
  return cloneEntities(sk, ids, xf, { flip: true, ...opts });
}

/**
 * Копия со смещением (solidcraft `sketch.move` с copy=true):
 * оригинал остаётся, рядом появляется копия.
 * @param {object} [opts.associative=false] создать ассоциативную привязку
 */
export function copyEntities(sk, ids, dx, dy, opts = {}) {
  const associative = !!opts.associative;
  let patternId = null;
  if (associative) {
    patternId = M.addPattern(sk, {
      type: 'copy',
      sourceIds: [...(ids || [])],
      copyIds: [],
      params: { dx, dy },
      slots: [{ index: 0, xf: null }, { index: 1, offset: { x: dx, y: dy } }],
      fingerprint: sourceFingerprint(sk, ids),
    });
  }
  const xf = translation(dx, dy);
  const r = cloneEntities(sk, ids, xf, {
    ...opts,
    assoc: associative ? { patternId, slotIndex: 1 } : null,
  });
  if (associative && patternId) {
    const pat = M.patternById(sk, patternId);
    if (pat) pat.copyIds = [...r.ids];
  }
  return { ...r, patternId };
}

/**
 * Масштаб НА МЕСТЕ (solidcraft `sketch.scale`): точки и радиусы выбранных
 * сущностей умножаются относительно базовой точки.
 * Точки, общие с другими сущностями, двигаются вместе с ними — как в solidcraft
 * (масштабируются точки кривых; «fixed or projected geometry cannot move»).
 * @returns {{ok:boolean, error?:string, points?:number[]}}
 */
export function scaleEntities(sk, ids, base, factor) {
  const k = Number(factor);
  if (!isFinite(k) || !(k > 0)) return { ok: false, error: 'коэффициент должен быть больше нуля' };
  if (Math.abs(k - 1) < 1e-12) return { ok: true, points: [] };
  return scaleEntitiesXY(sk, ids, base, k, k);
}

/**
 * Анизотропное масштабирование (Ф7: Ширина/Высота детали — свой коэффициент
 * на ось). Точки — по осям от базовой точки; радиус дуг/окружностей — средним
 * коэффициентом (окружность в эллипс не переводим); эллипс — по своим осям.
 */
export function scaleEntitiesXY(sk, ids, base, kx, ky) {
  const sx = Number(kx), sy = Number(ky);
  if (!isFinite(sx) || !isFinite(sy) || !(sx > 0) || !(sy > 0))
    return { ok: false, error: 'коэффициенты должны быть больше нуля' };
  if (Math.abs(sx - 1) < 1e-12 && Math.abs(sy - 1) < 1e-12) return { ok: true, points: [] };
  const done = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (done.has(pid)) continue;
      done.add(pid);
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      p.x = base.x + (p.x - base.x) * sx;
      p.y = base.y + (p.y - base.y) * sy;
    }
    if (e.type === 'arc' || e.type === 'circle') e.r = (e.r || 0) * ((sx + sy) / 2);
    else if (e.type === 'ellipse') { e.rx = (e.rx || 0) * sx; e.ry = (e.ry || 0) * sy; }
  }
  return { ok: true, points: [...done] };
}

/**
 * Раскладка прямоугольного массива (solidcraft: pattern.rs:471-494).
 * Направление 1 по умолчанию — ось X скетча, направление 2 — перпендикуляр
 * первому (если направление 2 не задано).
 * @returns {Array<{i:number, j:number, offset:{x,y}}>}
 */
export function patternRectSlots(opts = {}) {
  const count = Math.max(1, Math.round(opts.count == null ? 3 : opts.count));
  const count2 = Math.max(1, Math.round(opts.count2 == null ? 1 : opts.count2));
  const spacing = opts.spacing == null ? 20 : opts.spacing;
  const spacing2 = opts.spacing2 == null ? spacing : opts.spacing2;
  const dir = normDir(opts.dir || { x: 1, y: 0 });
  const dir2 = opts.dir2 ? normDir(opts.dir2) : { x: -dir.y, y: dir.x };
  const align = opts.align || 'right';
  const align2 = opts.align2 || align;
  const out = [];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count2; j++) {
      if (i === 0 && j === 0) continue;              // слот 0 — исходник
      const d1 = spacing * alignMultiplier(i, align, !!opts.reversed);
      const d2 = spacing2 * alignMultiplier(j, align2, !!opts.reversed2);
      out.push({ i, j, offset: { x: dir.x * d1 + dir2.x * d2, y: dir.y * d1 + dir2.y * d2 } });
    }
  }
  return out;
}

/**
 * Раскладка кругового массива (solidcraft: pattern.rs:156-163).
 * Полный оборот: шаг = угол / количество; частичная дуга: угол / (количество−1).
 * @returns {Array<{i:number, deg:number, xf:Function}>}
 */
export function patternCircularSlots(opts = {}) {
  const count = Math.max(2, Math.round(opts.count == null ? 6 : opts.count));
  const angle = opts.angle == null ? 360 : opts.angle;
  const center = opts.center || { x: 0, y: 0 };
  const full = Math.abs(Math.abs(angle) - 360) < 1e-9;
  const step = angle / (full ? count : Math.max(count, 2) - 1);
  const align = opts.align || 'right';
  const out = [];
  for (let i = 1; i < count; i++) {
    const deg = step * alignMultiplier(i, align, !!opts.reversed);
    out.push({ i, deg, xf: rotation(center, deg) });
  }
  return out;
}

/**
 * Зеркало НА МЕСТЕ: контур отражается относительно прямой (структура петель
 * сохраняется — те же точки, те же связи). Дуги меняют направление обхода.
 * Наше расширение: в solidcraft `sketch.mirror` всегда создаёт копии, но у нас
 * контур детали — замкнутая петля, и «зеркальная деталь» получается именно
 * отражением на месте (см. спецификацию §46).
 */
export function mirrorInPlace(sk, ids, axis) {
  const xf = reflection(axis);
  const done = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (done.has(pid)) continue;
      done.add(pid);
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      const q = xf(p);
      p.x = q.x; p.y = q.y;
    }
    if (e.type === 'arc') e.dir = !e.dir;
    else if (e.type === 'ellipse') e.rot = -(e.rot || 0);
  }
  // размеры отражаются вместе с деталью (подпись — на своей стороне)
  const dims = mirrorDims(sk, ids, xf);
  return { ok: true, points: [...done], dims };
}

/**
 * Фантом копий — геометрия, которая появится после операции (предпросмотр).
 * solidcraft рисует новые кривые сплошной линией 2.5 px и залитые кружки
 * r = 3 в новых точках (crates/ui-egui/src/preview.rs:875-899).
 * @returns {Array<object>} примитивы: {type:'line'|'arc'|'circle'|'poly', …}
 */
export function ghostEntities(sk, ids, xf) {
  const out = [];
  const seen = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      if (!a || !b) continue;
      const A = xf(a), B = xf(b);
      out.push({ type: 'line', a: A, b: B });
    } else if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c), p1 = M.pointOf(sk, e.p1), p2 = M.pointOf(sk, e.p2);
      if (!c || !p1 || !p2) continue;
      const C = xf(c), A = xf(p1), B = xf(p2);
      const r = e.r > 0 ? e.r : Math.hypot(A.x - C.x, A.y - C.y);
      out.push({
        type: 'arc', c: C, r,
        a1: Math.atan2(A.y - C.y, A.x - C.x),
        a2: Math.atan2(B.y - C.y, B.x - C.x),
        ccw: !!e.dir
      });
    } else if (e.type === 'circle') {
      const c = M.pointOf(sk, e.c);
      if (!c) continue;
      const C = xf(c);
      out.push({ type: 'circle', c: C, r: e.r || 0 });
    } else if (e.type === 'spline') {
      const ps = (e.pts || []).map(id2 => M.pointOf(sk, id2)).filter(Boolean).map(xf);
      if (ps.length >= 2) out.push({ type: 'poly', pts: ps });
    }
    void seen;
  }
  return out;
}

/**
 * Прямоугольный массив (solidcraft `sketch.pattern.rectangular`):
 * count × count2 копий с шагом spacing/spacing2.
 * @param {object} [opts.associative=false] создать ассоциативную привязку
 */
export function patternRect(sk, ids, opts = {}) {
  const slots = patternRectSlots(opts);
  if (slots.length + 1 > MAX_COPIES) {
    return { ok: false, error: 'слишком много копий (максимум ' + MAX_COPIES + ')' };
  }
  const associative = !!opts.associative;
  let patternId = null;
  if (associative) {
    patternId = M.addPattern(sk, {
      type: 'patternRect',
      sourceIds: [...(ids || [])],
      copyIds: [],
      params: { ...opts },
      slots: [{ index: 0, xf: null }, ...slots.map((s, i) => ({ index: i + 1, offset: s.offset }))],
      fingerprint: sourceFingerprint(sk, ids),
    });
  }
  const all = [];
  const allEnts = new Map();  // slotIndex → Map(sourceId → copyId)
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const r = cloneEntities(sk, ids, translation(s.offset.x, s.offset.y), {
      meta: opts.meta,
      assoc: associative ? { patternId, slotIndex: i + 1 } : null,
    });
    all.push(...r.ids);
    if (associative) allEnts.set(i + 1, r.ents);
  }
  if (associative && patternId) {
    const pat = M.patternById(sk, patternId);
    if (pat) pat.copyIds = [...all];
  }
  return { ok: true, ids: all, count: slots.length, patternId };
}

/**
 * Круговой массив (solidcraft `sketch.pattern.circular`):
 * count копий, повёрнутых вокруг центра на угол (по умолчанию 360°).
 * @param {object} [opts.associative=false] создать ассоциативную привязку
 */
export function patternCircular(sk, ids, opts = {}) {
  const slots = patternCircularSlots(opts);
  if (slots.length + 1 > MAX_COPIES) {
    return { ok: false, error: 'слишком много копий (максимум ' + MAX_COPIES + ')' };
  }
  const associative = !!opts.associative;
  let patternId = null;
  if (associative) {
    patternId = M.addPattern(sk, {
      type: 'patternCirc',
      sourceIds: [...(ids || [])],
      copyIds: [],
      params: { ...opts },
      slots: [{ index: 0, xf: null }, ...slots.map((s, i) => ({ index: i + 1, deg: s.deg, center: opts.center }))],
      fingerprint: sourceFingerprint(sk, ids),
    });
  }
  const all = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const r = cloneEntities(sk, ids, s.xf, {
      meta: opts.meta,
      rotDelta: s.deg || 0,  // для эллипсов: доворот на угол слота
      assoc: associative ? { patternId, slotIndex: i + 1 } : null,
    });
    all.push(...r.ids);
  }
  if (associative && patternId) {
    const pat = M.patternById(sk, patternId);
    if (pat) pat.copyIds = [...all];
  }
  return { ok: true, ids: all, count: slots.length, patternId };
}

/* ------------------------------------------------------------------ */
/* выравнивание/распределение/задание координаты (Rhino: Align,        */
/* Distribute, SetPt — панель Transform, Ф5в плана 2д-рефакторинга)    */
/* ------------------------------------------------------------------ */

/**
 * Перенести точки сущностей НА МЕСТЕ по преобразованию (общий случай
 * mirrorInPlace: те же точки и связи, без смены направления дуг).
 * @returns {{ok: true, points: number[]}} id перенесённых точек
 */
export function transformInPlace(sk, ids, xf) {
  const done = new Set();
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    for (const pid of M.entityPoints(e)) {
      if (done.has(pid)) continue;
      done.add(pid);
      const p = M.pointOf(sk, pid);
      if (!p) continue;
      const q = xf(p);
      p.x = q.x; p.y = q.y;
    }
  }
  return { ok: true, points: [...done] };
}

/**
 * Перенос точек на смещение (move): каждая точка — на исходное место + сдвиг.
 * Возвращает extra-ограничения fixPoint для solveNow. Живой предпросмотр
 * (previewMove) и пересборка после коммита (reapplyMove, P2 params after
 * commit) используют один и тот же код — поведение не расходится.
 * @param {object} sk скетч
 * @param {Array<{id:number,x:number,y:number}>} pts исходные координаты точек
 * @returns {Array<object>} extra-ограничения fixPoint
 */
export function translatePoints(sk, pts, dx, dy) {
  const at = [];
  for (const q of pts || []) {
    const p = M.pointOf(sk, q.id);
    if (p) { p.x = q.x + dx; p.y = q.y + dy; }
    at.push({ type: 'fixPoint', refs: [M.P(q.id)], at: { x: q.x + dx, y: q.y + dy } });
  }
  return at;
}

/**
 * Поворот точек вокруг базовой точки (rotate) на deg градусов.
 * Возвращает extra-ограничения fixPoint для solveNow (previewRotate /
 * reapplyMove — один код, см. translatePoints).
 * @param {object} sk скетч
 * @param {Array<{id:number,x:number,y:number}>} pts исходные координаты точек
 * @param {{x:number,y:number}} base центр поворота
 * @returns {Array<object>} extra-ограничения fixPoint
 */
export function rotatePoints(sk, pts, base, deg) {
  const c = base;
  const rad = deg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const at = [];
  for (const q of pts || []) {
    const dx = q.x - c.x, dy = q.y - c.y;
    const x = c.x + dx * cos - dy * sin, y = c.y + dx * sin + dy * cos;
    const p = M.pointOf(sk, q.id);
    if (p) { p.x = x; p.y = y; }
    at.push({ type: 'fixPoint', refs: [M.P(q.id)], at: { x, y } });
  }
  return at;
}

/**
 * Габарит набора сущностей (по точкам; окружность — с радиусом).
 * @returns {{x0:number,y0:number,x1:number,y1:number}|null}
 */
export function selectionBBox(sk, ids) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids || []) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    const pts = M.entityPoints(e).map(pid => M.pointOf(sk, pid)).filter(Boolean);
    if (e.type === 'circle') {
      const c = M.pointOf(sk, e.c);
      if (c && e.r > 0) {
        pts.push({ x: c.x - e.r, y: c.y - e.r }, { x: c.x + e.r, y: c.y + e.r });
      }
    }
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
  }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

/**
 * Кластеры выделения: сущности, связанные общими точками, объединяются —
 * они двигаются только вместе (иначе контур «разъезжается» по вершинам).
 * @returns {number[][]} массив групп id сущностей
 */
function clustersOf(sk, ids) {
  const parent = new Map();
  const find = a => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(a) !== r) { const next = parent.get(a); parent.set(a, r); a = next; }
    return r;
  };
  const union = (a, b) => { parent.set(find(a), find(b)); };
  const byId = new Map();
  for (const id of ids) {
    const e = M.entityOf(sk, id);
    if (!e) continue;
    byId.set(id, e);
    parent.set(id, id);
  }
  const owner = new Map();               // pid → id сущности (для объединения)
  for (const [id, e] of byId) {
    for (const pid of M.entityPoints(e)) {
      if (owner.has(pid)) union(id, owner.get(pid));
      else owner.set(pid, id);
    }
  }
  const clusters = new Map();            // root → ids
  for (const id of byId.keys()) {
    const r = find(id);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(id);
  }
  return [...clusters.values()];
}

/**
 * Выравнивание выделения (Rhino Align): каждый объект (кластер связанных
 * точек) переносится ЦЕЛИКОМ так, чтобы его край/центр по оси совпал
 * с краем/центром общего габарита выделения. Размеры объектов сохраняются.
 * axis 'x'|'y', mode 'min'|'center'|'max'.
 * @returns {{ok: boolean, error?: string, points?: number[]}}
 */
export function alignEntities(sk, ids, axis, mode) {
  if (!ids || ids.length === 0) return { ok: false, error: 'нет выбранных объектов' };
  const bb = selectionBBox(sk, ids);
  if (!bb) return { ok: false, error: 'нет геометрии' };
  const target = mode === 'min'
    ? (axis === 'x' ? bb.x0 : bb.y0)
    : mode === 'max'
      ? (axis === 'x' ? bb.x1 : bb.y1)
      : (axis === 'x' ? (bb.x0 + bb.x1) / 2 : (bb.y0 + bb.y1) / 2);
  const lo = axis === 'x' ? 'x0' : 'y0';
  const hi = axis === 'x' ? 'x1' : 'y1';
  const moved = new Set();
  for (const g of clustersOf(sk, ids)) {
    const gb = selectionBBox(sk, g);
    const cur = mode === 'min' ? gb[lo] : mode === 'max' ? gb[hi] : (gb[lo] + gb[hi]) / 2;
    const d = target - cur;
    if (Math.abs(d) < 1e-9) continue;
    const r = transformInPlace(sk, g, axis === 'x'
      ? p => ({ x: p.x + d, y: p.y })
      : p => ({ x: p.x, y: p.y + d }));
    for (const pid of r.points) moved.add(pid);
  }
  return { ok: true, points: [...moved] };
}

/**
 * Распределение выделения (Rhino Distribute): промежутки между габаритами
 * объектов (кластеров связанных точками) по оси делаются равными внутри
 * общего габарита. Нужны ≥ 3 кластера.
 * @returns {{ok: boolean, error?: string, points?: number[]}}
 */
export function distributeEntities(sk, ids, axis) {
  if (!ids || ids.length === 0) return { ok: false, error: 'нет выбранных объектов' };
  /* кластеры: сущности, связанные общими точками, двигаются вместе —
     иначе контур «разъезжается» по общим вершинам */
  const groups = clustersOf(sk, ids);
  if (groups.length < 3) return { ok: false, error: 'нужно не менее 3 отдельных объектов' };

  const boxes = groups.map(g => ({ g, bb: selectionBBox(sk, g) }));
  const lo = axis === 'x' ? 'x0' : 'y0';
  const hi = axis === 'x' ? 'x1' : 'y1';
  boxes.sort((a, b) => a.bb[lo] - b.bb[lo]);
  const total0 = boxes[0].bb[lo], total1 = boxes[boxes.length - 1].bb[hi];
  const sumW = boxes.reduce((s, b) => s + (b.bb[hi] - b.bb[lo]), 0);
  const gap = (total1 - total0 - sumW) / (boxes.length - 1);
  if (!(gap >= 0) && gap !== 0) return { ok: false, error: 'объекты перекрываются — некуда распределять' };
  let cursor = total0;
  const moved = new Set();
  for (const b of boxes) {
    const d = cursor - b.bb[lo];
    if (Math.abs(d) > 1e-9) {
      const r = transformInPlace(sk, b.g, axis === 'x'
        ? p => ({ x: p.x + d, y: p.y })
        : p => ({ x: p.x, y: p.y + d }));
      for (const pid of r.points) moved.add(pid);
    }
    cursor += (b.bb[hi] - b.bb[lo]) + gap;
  }
  return { ok: true, points: [...moved] };
}

/**
 * Задать координату (Rhino SetPt, 2D): все точки выделения на оси
 * приравниваются к value (уплощение по оси).
 * @returns {{ok: boolean, error?: string, points?: number[]}}
 */
export function setPointAxis(sk, ids, axis, value) {
  if (!ids || ids.length === 0) return { ok: false, error: 'нет выбранных объектов' };
  if (!isFinite(value)) return { ok: false, error: 'нужна координата' };
  return transformInPlace(sk, ids, p => (axis === 'x'
    ? { x: value, y: p.y }
    : { x: p.x, y: value }));
}

/* ------------------------------------------------------------------ */
/* ассоциативные копии (P2): пересчёт копий при правке исходника       */
/* ------------------------------------------------------------------ */

/**
 * Отпечаток топологии исходников паттерна (P2, blocker 1).
 * Включает id сущностей, их типы и id точек. При изменении топологии
 * (split/merge/удаление) отпечаток меняется → копии перестраиваются.
 * MISSING сущности ПРОПУСКАЮТ (не включаются в отпечаток), чтобы
 * избежать повторных rebuild-циклов при удалении источника.
 *
 * @param {object} sk скетч
 * @param {number[]} sourceIds id исходных сущностей
 * @returns {string} отпечаток (только существующие сущности)
 */
function sourceFingerprint(sk, sourceIds) {
  const parts = [];
  for (const id of [...(sourceIds || [])].sort((a, b) => a - b)) {
    const e = M.entityOf(sk, id);
    if (!e) continue;  // Пропускаем MISSING — не включаем в отпечаток
    const pts = M.entityPoints(e).slice().sort((a, b) => a - b);
    parts.push(`${id}:${e.type}:${pts.join(',')}`);
  }
  return parts.join('|');
}

/**
 * Пересчитать все ассоциативные копии по текущей геометрии исходников.
 *
 * Для каждой копии берём её `_assoc` мету (patternId, sourceEntityId, slotIndex,
 * pointMap) и применяем преобразование слота паттерна к ТЕКУЩИМ координатам
 * исходных точек. Так копия следует за исходником при любом сдвиге/повороте/
 * изменении формы.
 *
 * Также обновляет:
 *  • радиусы/полуоси: копируются из исходника (для окружностей/эллипсов);
 *    для дуг радиус ВЫВОДИТСЯ из точек (syncArcRadii после расчёта).
 *  • размеры копий: позиция подписи (at/label) пересчитывается по преобразованию
 *    слота от позиции исходного размера.
 *
 * TOPOLOGY CHANGE (P2, blocker 1): если отпечаток топологии исходников
 * изменился (split/merge/удаление), копии ПЕРЕСТРАИВАЮТСЯ с нуля
 * по текущей source geometry, а не обновляются инкрементально.
 *
 * CONTRACT (P2, blocker 3): recalcPatterns НЕ запускает решатель.
 * Должен вызываться ТОЛЬКО внутри solveNow (который итерирует
 * solve → recalcPatterns → solve до стабилизации). Прямые вызовы
 * вне solveNow оставляют ограничения копий несогласованными.
 *
 * @param {object} sk скетч
 * @returns {{updated: number, patterns: number, dims: number, rebuilt: number}} сколько сущностей/размеров обновлено, сколько паттернов перестроено
 */
export function recalcPatterns(sk) {
  if (!sk.patterns || !sk.patterns.length) return { updated: 0, patterns: 0, dims: 0, rebuilt: 0 };
  let updated = 0;
  let patternsTouched = 0;
  let dimsUpdated = 0;
  let rebuilt = 0;

  // Индекс размеров по id для быстрого доступа
  const dimsById = new Map();
  for (const d of (sk.dims || [])) if (d && d.id != null) dimsById.set(d.id, d);

  for (let pi = 0; pi < sk.patterns.length; pi++) {
    const pat = sk.patterns[pi];
    let patUpdated = 0;

    // P2 blocker 1: проверка топологии исходников
    const currentFp = sourceFingerprint(sk, pat.sourceIds);
    if (pat.fingerprint && pat.fingerprint !== currentFp) {
      // Топология изменилась — ПЕРЕСТРАИВАЕМ копии с нуля
      const rebuiltOk = rebuildPatternCopies(sk, pat);
      if (rebuiltOk) {
        rebuilt++;
        patUpdated++;
        patternsTouched++;
      } else {
        // Паттерн retired (все исходники missing) — pi уже указывает на следующий
        pi--;  // компенсируем сдвиг из-за splice
        continue;
      }
      continue;  // после rebuild больше ничего не делаем для этого паттерна
    }
    // Обновляем отпечаток (на случай, если он ещё не был сохранён)
    pat.fingerprint = currentFp;

    // Ищем все копии этого паттерна по _assoc мете
    for (const e of sk.entities) {
      if (!e.meta || !e.meta._assoc) continue;
      const a = e.meta._assoc;
      if (a.patternId !== pat.id) continue;

      const slot = (pat.slots || []).find(s => s.index === a.slotIndex);
      if (!slot) continue;

      // Строим преобразование для этого слота
      let xf;
      if (slot.offset) {
        xf = translation(slot.offset.x, slot.offset.y);
      } else if (slot.deg != null && slot.center) {
        xf = rotation(slot.center, slot.deg);
      } else {
        continue;
      }

      // Получаем исходную сущность
      const srcEntity = M.entityOf(sk, a.sourceEntityId);
      if (!srcEntity) continue;
      const pointMap = a.pointMap || {};

      // Обновляем точки копии по точкам исходника
      for (const [srcPtId, copyPtId] of Object.entries(pointMap)) {
        const srcPt = M.pointOf(sk, +srcPtId);
        const copyPt = M.pointOf(sk, copyPtId);
        if (!srcPt || !copyPt) continue;
        const q = xf(srcPt);
        if (Math.abs(q.x - copyPt.x) > 1e-9 || Math.abs(q.y - copyPt.y) > 1e-9) {
          copyPt.x = q.x;
          copyPt.y = q.y;
          updated++;
          patUpdated++;
        }
      }

      // Обновляем производные величины (радиусы, полуоси)
      if (e.type === 'circle' && srcEntity.type === 'circle') {
        if (srcEntity.r != null && e.r != null && Math.abs(e.r - srcEntity.r) > 1e-9) {
          e.r = srcEntity.r;
          updated++;
          patUpdated++;
        }
      } else if (e.type === 'ellipse' && srcEntity.type === 'ellipse') {
        if (srcEntity.rx != null && Math.abs(e.rx - srcEntity.rx) > 1e-9) { e.rx = srcEntity.rx; updated++; patUpdated++; }
        if (srcEntity.ry != null && Math.abs(e.ry - srcEntity.ry) > 1e-9) { e.ry = srcEntity.ry; updated++; patUpdated++; }
        // Поворот эллипса: для кругового массива добавляем угол слота
        let targetRot = srcEntity.rot || 0;
        if (slot.deg != null) targetRot += slot.deg;
        if (Math.abs((e.rot || 0) - targetRot) > 1e-9) { e.rot = targetRot; updated++; patUpdated++; }
      }
      // Для дуг радиус выводится из точек (c, p1) — syncArcRadii в solver.js
      // обновит e.r после расчёта. Здесь ничего не делаем.
    }

    // Обновляем размеры копий: позиция подписи следует за исходным размером
    for (const d of (sk.dims || [])) {
      if (!d || d.auto || !d.meta || !d.meta._assoc) continue;
      const da = d.meta._assoc;
      if (da.patternId !== pat.id) continue;
      const srcDim = dimsById.get(da.sourceDimId);
      if (!srcDim) continue;
      const slot = (pat.slots || []).find(s => s.index === da.slotIndex);
      if (!slot) continue;

      let xf;
      if (slot.offset) {
        xf = translation(slot.offset.x, slot.offset.y);
      } else if (slot.deg != null && slot.center) {
        xf = rotation(slot.center, slot.deg);
      } else {
        continue;
      }

      // Пересчитываем позицию подписи копии по позиции исходного размера
      let changed = false;
      if (srcDim.at && d.at) {
        const q = xf(srcDim.at);
        if (Math.abs(q.x - d.at.x) > 1e-9 || Math.abs(q.y - d.at.y) > 1e-9) {
          d.at = { x: q.x, y: q.y };
          changed = true;
        }
      }
      if (srcDim.label && d.label) {
        const q = xf(srcDim.label);
        if (Math.abs(q.x - d.label.x) > 1e-9 || Math.abs(q.y - d.label.y) > 1e-9) {
          d.label = { x: q.x, y: q.y };
          d.x = q.x; d.y = q.y;
          changed = true;
        }
      }
      if (changed) { dimsUpdated++; patUpdated++; }
    }

    if (patUpdated > 0) patternsTouched++;
  }

  return { updated, patterns: patternsTouched, dims: dimsUpdated, rebuilt };
}

/**
 * Перестроить копии паттерна с нуля по текущей source geometry (P2, blocker 1).
 * Вызывается при изменении топологии исходников (split/merge/удаление).
 * ФИЛЬТРУЕТ missing source ID — если все исходники удалены, паттерн retired.
 *
 * @param {object} sk скетч
 * @param {object} pat паттерн
 * @returns {boolean} true — паттерн перестроен, false — retired (все исходники missing)
 */
function rebuildPatternCopies(sk, pat) {
  // Фильтруем missing source ID
  const validSources = (pat.sourceIds || []).filter(id => M.entityOf(sk, id));
  if (validSources.length === 0) {
    // Все исходники удалены — RETIRE паттерн (удаляем и копии)
    const oldCopyIds = [...(pat.copyIds || [])];
    for (const cid of oldCopyIds) M.removeEntity(sk, cid);
    const idx = sk.patterns.indexOf(pat);
    if (idx >= 0) sk.patterns.splice(idx, 1);
    return false;
  }
  // Обновляем sourceIds, убирая missing
  pat.sourceIds = validSources;

  // 1. Временно удаляем паттерн из списка, чтобы избежать рекурсии
  const idx = sk.patterns.indexOf(pat);
  if (idx < 0) return true;
  sk.patterns.splice(idx, 1);

  // 2. Удаляем все старые копии
  const oldCopyIds = [...(pat.copyIds || [])];
  for (const cid of oldCopyIds) {
    M.removeEntity(sk, cid);
  }

  // 3. Пересоздаём копии для каждого слота
  const allCopyIds = [];
  for (const slot of (pat.slots || [])) {
    if (slot.index === 0) continue;  // слот 0 — исходник, не копия

    let xf;
    if (slot.offset) {
      xf = translation(slot.offset.x, slot.offset.y);
    } else if (slot.deg != null && slot.center) {
      xf = rotation(slot.center, slot.deg);
    } else {
      continue;
    }

    const r = cloneEntities(sk, validSources, xf, {
      assoc: { patternId: pat.id, slotIndex: slot.index },
      rotDelta: slot.deg || 0,
    });
    allCopyIds.push(...r.ids);
  }

  // 4. Обновляем паттерн
  pat.copyIds = allCopyIds;
  pat.fingerprint = sourceFingerprint(sk, validSources);

  // 5. Возвращаем паттерн в список
  sk.patterns.splice(idx, 0, pat);
  return true;
}

// remapPatternSources определён в model.js (shared) и реэкспортируется отсюда
export { remapPatternSources } from './model.js';
