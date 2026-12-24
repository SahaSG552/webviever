// Операции панели (отверстия, пазы) как сущности 2D-скетча.
import * as M from './model.js';
import { sketchWithoutOps } from './bazis.js';
import { contourSign } from '../ops/edit.js';
import { chainElems, arcXmlAngles } from '../contour.js';
import { holeAxis, holeType, HOLE } from '../ops/holetable.js';
import { kindOfCut } from '../ops/kinds.js';
import { arcMidPoint } from '../geom/arc3.js';
import { cutSide, holeSide, opSide, sideState } from '../ops/side.js';

/* ПРАВИЛО СТОРОНЫ живёт в side.js — здесь только реэкспорт (публичные имена
   прежние, код вызывающих не меняется). */
export { cutSide, holeSide, opSide, sideState };

const TAU = 2 * Math.PI;
/* ДОПУСК СКЛЕЙКИ точек операции. Координаты в XML округлены до 3 знаков
   (0.001 мм), а после подтягивания решателем (жёсткое «|c−a|=|c−b|»)
   расходятся ещё на ~1e-4 мм. 1e-3 мм переживает и то, и другое, и при этом
   на два порядка меньше любого реального узла. */
const OP_TOL = 1e-3;

/* ПРАВИЛО СТОРОНЫ (итерация A) — единственный источник истины side.js.
   Видимая на грани операция — своя: рисуется сплошной и правится.
   Невидимая (чужая сторона) — бледный пунктир, не выбирается и не правится.
   Торцевая операция ('side') — проекция торца, своя на обеих больших гранях. */
export function visibleOn(side, face) {
  return sideState(side, face).own;
}

export function opEditable(side, face) {
  return sideState(side, face).own;
}

// Контур панели (meta.loop/section) и обычные сущности (без meta.role) — всегда свои.
export function solidOn(e, face) {
  const m = e && e.meta;
  if (!m) return true;
  if (m.loop != null || m.section || m.role == null) return true;
  return sideState(m.side, face).own;
}

/**
 * Точка операции: совпадение ищется ТОЛЬКО среди scope (своя операция) —
 * операция не делит узлы с контуром детали и с другими операциями.
 *
 * Новая точка КЛАДЁТСЯ в scope: без этого поиск совпадения всегда идёт по
 * пустому списку, общие узлы траектории теряются, и элементы паза оказываются
 * несвязными (перенос одного элемента не тянет соседний).
 */
function addPointDedup(sk, x, y, scope) {
  for (const pid of scope || []) {
    const p = M.pointOf(sk, pid);
    if (p && Math.hypot(p.x - x, p.y - y) <= OP_TOL) return pid;
  }
  const id = M.addPoint(sk, x, y);
  if (scope) scope.push(id);
  return id;
}

function addElem(sk, e, meta, scope) {
  if (e.t === 'line') return M.addLine(sk, addPointDedup(sk, e.p1.x, e.p1.y, scope), addPointDedup(sk, e.p2.x, e.p2.y, scope), meta);
  if (e.t === 'arc') {
    // ponytail: p1/p2 в XML уже заданы точками — углы a1/a2 (в градусах) не нужны
    const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
    /* ВЕРШИНА дуги (итерация 46): дуга задана ТРЕМЯ точками — начало, вершина
       на дуге, конец; центр/радиус/направление — производные. Из Базиса вершины
       нет, поэтому берём СЕРЕДИНУ дуги — она точно лежит на самой дуге.
       Точка — своя, операция (не делит узлы с контуром детали). */
    const mid = arcMidPoint({ x: e.c.x, y: e.c.y }, e.p1, e.p2, ccw);
    /* Вершина дуги — СВОЯ точка, МИМО склейки: она не узел траектории, и общий
       узел тянул бы за собой соседний элемент паза (общее обещание «концы дуги
       на месте» перестало бы выполняться). Тот же приём, что в sketch/bazis.js. */
    const apexId = mid ? M.addPoint(sk, mid.x, mid.y) : null;
    /* Мета операции (role/idx/side/…) не теряется — вершина добавляется в неё. */
    const am = apexId != null ? { ...(meta || {}), apex: apexId } : meta;
    return M.addArc(sk,
      addPointDedup(sk, e.c.x, e.c.y, scope),
      addPointDedup(sk, e.p1.x, e.p1.y, scope),
      addPointDedup(sk, e.p2.x, e.p2.y, scope),
      e.r, ccw, am);
  }
  if (e.t === 'circle') return M.addCircle(sk, addPointDedup(sk, e.c.x, e.c.y, scope), e.r, meta);
  console.warn('[ops] неизвестный элемент операции, пропущен:', e && e.t, e);
  return null;
}

/* Сечение паза в данных Базиса — контур (prof), у которого elems могут лежать
   вложенно (list/группы). Разворачиваем в плоский список перед выдачей в скетч. */
function flattenProf(prof) {
  const elems = [];
  const push = c => { if (!c) return; if (c.t === 'list') c.elems.forEach(push); else if (c.elems) c.elems.forEach(e => elems.push(e)); };
  push(prof);
  return elems;
}

export function opsToSketch(panel, thk, sk = M.createSketch()) {
  /* panel.sketch может содержать операции из старого файла или от предыдущей
     сессии (в том числе роль profile). Они не являются чертежом панели: перед
     добавлением текущих operations удаляем старые, иначе при повторном открытии
     траектория и сечение размножаются. sketchWithoutOps также очищает точки,
     ограничения и размеры, ссылающиеся на удалённые сущности. */
  Object.assign(sk, sketchWithoutOps(sk));
  sk.ops = [];
  (panel.holes || []).forEach((h, i) => {
    const scope = [];                       // каждое отверстие — свой мир
    const c = addPointDedup(sk, h.x, h.y, scope);
    const axis = holeAxis(h);
    // торцевое отверстие (ось в плоскости пласти) рисуется проекцией — прямоугольником;
    // в скетче держим точку входа и диаметр, направление/глубину — в meta.
    // метаданные отверстия: сторона, вид (грань/торец), тип БАЗИС и «вид крепежа»
    // (⌀, глубина) — по ним авторазмеры группируют отверстия в размерные цепочки
    const meta = axis.end
      ? { role: 'hole', idx: i, side: 'both', kind: 'end', type: HOLE.END, dir: { x: axis.x, y: axis.y }, depth: Math.abs(h.depth || 0), d: h.d || 0 }
      : { role: 'hole', idx: i, side: holeSide(h, thk), kind: 'face', type: holeType(h, thk), depth: Math.abs(h.depth || 0), d: h.d || 0 };
    if (!M.addCircle(sk, c, (h.d || (h.r || 0) * 2) / 2, meta)) return;
    sk.ops.push({ k: 'hole', i });
  });
  (panel.cuts || []).forEach((cut, i) => {
    const side = cutSide(cut, thk);
    const kind = kindOfCut(cut);            // вид операции — по общему словарю
    const scope = [];                       // каждый паз — свой мир (сегменты связаны)
    if (cut.traj && cut.traj.elems && cut.traj.elems.length) {
      cut.traj.elems.forEach((e, s) => { if (addElem(sk, e, { role: 'cut', idx: i, side, kind, seg: s }, scope)) sk.ops.push({ k: 'cut', i }); });
      /* Сечение паза живёт только в cut.prof и в панели «Сечение паза».
         Не создаём из него сущности скетча: на канвасе детали остаётся
         только траектория операции. */
    } else if (cut.prof && cut.prof.elems) {
      // выборка: prof — замкнутая ОБЛАСТЬ в координатах панели, а не сечение
      flattenProf(cut.prof).forEach((e, s) => { if (addElem(sk, e, { role: 'cut', idx: i, side, kind, seg: s, loop: 0 }, scope)) sk.ops.push({ k: 'cut', i }); });
    }
  });
  return sk;
}

function opsOf(sk, kind) {
  const m = new Map();
  for (const e of sk.entities) {
    const meta = e.meta;
    if (!meta || meta.role !== kind) continue;
    const key = meta.idx;
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(e);
  }
  return m;
}

function entsToElems(sk, ents) {
  return ents.map(e => {
    if (e.type === 'line') {
      const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      return { t: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y }, _e: e };
    }
    if (e.type === 'arc') {
      const c = M.pointOf(sk, e.c), a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
      const { r } = M.arcAngles(sk, e);
      // a1/a2 считаются при выводе (arcXmlAngles) — цепочка может развернуть дугу
      return { t: 'arc', c: { x: c.x, y: c.y }, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y }, r, dir: !!e.dir, _e: e };
    }
    if (e.type === 'circle') {
      const c = M.pointOf(sk, e.c);
      return { t: 'circle', c: { x: c.x, y: c.y }, r: e.r, _e: e };
    }
    return null;
  }).filter(Boolean);
}

function ordered(sk, ents) {
  const elems = entsToElems(sk, ents);
  if (!elems.length) return [];
  const simple = elems.filter(e => e.t !== 'circle');
  if (!simple.length) return elems;
  const chains = chainElems(simple.map(e => { const { _e, ...rest } = e; return rest; }));
  const first = chains[0] ? chains[0].elems : simple;
  const byKey = new Map();
  for (const e of elems) byKey.set(e.t + '|' + e.p1?.x + ',' + e.p1?.y + '|' + (e.p2?.x ?? e.c.x) + ',' + (e.p2?.y ?? e.c.y), e._e);
  return first.map(e => {
    const key = e.t + '|' + e.p1?.x + ',' + e.p1?.y + '|' + (e.p2?.x ?? e.c.x) + ',' + (e.p2?.y ?? e.c.y);
    return byKey.get(key) ? { ...e, _e: byKey.get(key) } : { ...e };
  }).concat(elems.filter(e => e.t === 'circle'));
}

function elemsToContour(elems, ccw = true) {
  // ponytail: ccw пересчитываем только для замкнутого контура из прямых — иначе «знак» бессмыслен
  const s = contourSign({ elems });
  return {
    ccw: s ? s > 0 : ccw,
    elems: elems.map(e => {
      if (e.t === 'line') return { t: 'line', p1: e.p1, p2: e.p2 };
      // углы пересчитываем по точкам: развёрнутая цепочкой дуга теряет a1/a2
      const { a1, a2 } = arcXmlAngles(e);
      return { t: 'arc', c: e.c, p1: e.p1, p2: e.p2, r: e.r, dir: e.dir, a1: a1.toFixed(3), a2: a2.toFixed(3) };
    })
  };
}

// Перенос скетча в модель. Операции чужой стороны не трогаем (их нельзя было править) —
// правится только то, что видно и редактируемо на грани face.
export function sketchToOps(sk, panel, thk, face, warn) {
  const holeEnts = opsOf(sk, 'hole');
  panel.holes = (panel.holes || []).map((src, i) => {
    const ents = holeEnts.get(i);
    if (!ents) return src;
    const side = holeSide(src, thk);
    const circ = ents.find(e => e.type === 'circle');
    if (circ) {
      const c = M.pointOf(sk, circ.c);
      // диаметр правили в панели операций — его переносим всегда;
      // координаты — только если отверстие видно/редактируемо с этой грани
      src.d = circ.r * 2; src.r = circ.r;
      if (opEditable(side, face)) { src.x = c.x; src.y = c.y; }
      else if (Math.abs(c.x - src.x) > 1e-6 || Math.abs(c.y - src.y) > 1e-6) {
        /* отверстие ПЕРЕМЕСТИЛИ на чужой стороне: молча отбрасывать правку
           нельзя — пользователь думает, что применил её (дело «пропавшей
           связи» скриптовых отверстий). Сообщаем правку в вестник (toast). */
        if (Array.isArray(warn)) warn.push('Отверстие Ø' + (src.d || '?') + ' на другой стороне — позиция не применена');
        else if (typeof warn === 'function') warn('Отверстие Ø' + (src.d || '?') + ' на другой стороне — позиция не применена');
      }
    }
    return src;
  });

  const cutEnts = opsOf(sk, 'cut');
  panel.cuts = (panel.cuts || []).map((cut, i) => {
    const ents = cutEnts.get(i);
    if (!ents) return cut;
    if (!opEditable(cutSide(cut, thk), face)) return cut;
    const seq = ordered(sk, ents);
    const elems = seq.filter(e => e.t !== 'circle');
    if (!elems.length) return cut;
    /* ЦЕПЬ ОПЕРАЦИИ РАСПАЛАСЬ (сегмент отодвинут): ordered() берёт только
       ПЕРВУЮ цепочку — остальные сегменты молча выпали бы из траектории.
       Отцепляем их (свободная геометрия) и сообщаем пользователю. */
    const used = new Set(seq.map(e => e._e).filter(Boolean));
    const dropped = ents.filter(e => !used.has(e));
    if (dropped.length) {
      for (const e of dropped) {
        const m = { ...(e.meta || {}) };
        delete m.role; delete m.idx; delete m.seg; delete m.side; delete m.kind; delete m.loop;
        e.meta = m;
      }
      if (warn) warn.push('Сегмент операции отсоединён — не примыкает к траектории');
    }
    if (cut.traj && cut.traj.elems && cut.traj.elems.length) {
      cut.traj = elemsToContour(elems, cut.traj.ccw !== undefined ? cut.traj.ccw : true);
    } else {
      cut.prof = elemsToContour(elems, cut.prof && cut.prof.ccw !== undefined ? cut.prof.ccw : true);
    }
    return cut;
  });

  /* cut.prof не переписываем из скетча: профиль редактируется только в
     панели «Сечение паза» и переносится через cutEdits.applySectionEdit. */
  return panel;
}

/**
 * Проекция торцевого отверстия на плоскость лица.
 * Сверло идёт вглубь пластины вдоль (dx,dy) от точки входа (x,y) — его след на грани
 * прямоугольник: ширина Ø, длина = глубина сверления. В БАЗИС торцевое отверстие
 * на лицевой проекции — именно прямоугольник, а не круг.
 */
export function endHoleRect(entry, dir, depth, r) {
  const len = Math.hypot(dir.x || 0, dir.y || 0) || 1;
  const ux = (dir.x || 0) / len, uy = (dir.y || 0) / len;
  const px = -uy, py = ux;                     // перпендикуляр к оси в плоскости
  const d = Math.max(0, depth || 0);
  const c = { x: entry.x || 0, y: entry.y || 0 };
  const tip = { x: c.x + ux * d, y: c.y + uy * d };
  return {
    c, tip, dir: { x: ux, y: uy }, depth: d, r,
    corners: [
      { x: c.x + px * r, y: c.y + py * r },
      { x: tip.x + px * r, y: tip.y + py * r },
      { x: tip.x - px * r, y: tip.y - py * r },
      { x: c.x - px * r, y: c.y - py * r }
    ]
  };
}
