import { entityOf, pointOf, entityPoints, refPointId, refEntityId } from './model.js';
import { arcThrough3 } from '../geom/arc3.js';

const pt = (V, id) => ({ x: V({ kind: 'px', id }), y: V({ kind: 'py', id }) });
const dir = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
const cross = (u, v) => u.x * v.y - u.y * v.x;
const dot = (u, v) => u.x * v.x + u.y * v.y;
const vlen = v => Math.hypot(v.x, v.y);

function slotsFor(sk, refs) {
  const out = [], seen = new Set();
  const add = s => {
    const k = s.kind + s.id;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(s);
  };
  for (const r of refs || []) {
    const pid = refPointId(r);
    if (pid != null) {
      add({ kind: 'px', id: pid }); add({ kind: 'py', id: pid });
      continue;
    }
    const eid = refEntityId(r), e = entityOf(sk, eid);
    if (!e) continue;
    for (const q of entityPoints(e)) { add({ kind: 'px', id: q }); add({ kind: 'py', id: q }); }
    // Радиус — переменная только у ОКРУЖНОСТИ. У дуги своего радиуса нет
    // (solidcraft: CurveKind::Arc { c, a, b } — r = |c − a|), поэтому у дуги
    // добавляются только её точки (c, p1, p2) — см. radiusOf.
    if (e.type === 'circle') add({ kind: 'r', id: eid });
    if (e.type === 'ellipse') { add({ kind: 'rx', id: eid }); add({ kind: 'ry', id: eid }); }
  }
  return out;
}

/**
 * Радиус сущности в текущем решении.
 *
 * У ОКРУЖНОСТИ радиус — собственная переменная. У ДУГИ своего радиуса нет:
 * solidcraft хранит дугу как CurveKind::Arc { c, a, b } и ВЫВОДИТ радиус из
 * ведущего конца (r = |c − a|); условие «оба конца на одной окружности»
 * (|c − b| = |c − a|) — жёсткое ограничение решателя.
 *
 * Именно из-за отдельной переменной радиуса редактирование дуги было
 * «кошмарным»: радиус конфликтовал с касанием и «уплывал» при переносе конца.
 * Теперь радиус дуги — функция от точек, и касание живёт с ним согласованно.
 */
/**
 * Центр окружности/дуги в текущем решении.
 *
 * У дуги с вершиной (meta.apex) центр — ПРОИЗВОДНАЯ величина: дуга задана
 * тремя точками (начало, вершина, конец), а окружность через них определяет
 * центр однозначно. Решатель не должен двигать такой центр «под» касание:
 * после пересчёта производных (model.js → syncArcDerived) центр всё равно
 * вернулся бы на место, и касание с геометрией дуги противоречили бы друг
 * другу (замер: уход касания на 4.04 мм в скруглённом прямоугольнике).
 * Поэтому ограничение считает центр по трём точкам — решатель восстанавливает
 * касание перемещением самих точек дуги.
 */
function centerOf(sk, e, V) {
  if (e.type === 'arc' && e.meta && e.meta.apex != null) {
    const g = arcThrough3(pt(V, e.p1), pt(V, e.meta.apex), pt(V, e.p2));
    if (g) return g.c;                       // вершина на хорде — дуга не определена
  }
  return pt(V, e.c);
}

function radiusOf(sk, e, V) {
  if (e.type === 'circle') return V({ kind: 'r', id: e.id });
  const c = centerOf(sk, e, V), a = pt(V, e.p1);
  return Math.hypot(a.x - c.x, a.y - c.y);
}

function lineArg(sk, ref, V) {
  const e = entityOf(sk, refEntityId(ref));
  if (!e || e.type !== 'line') throw new Error('line constraint needs a line entity: ' + ref);
  return [pt(V, e.p1), pt(V, e.p2)];
}

function pairArg(sk, c, V, i) {
  return [pt(V, refPointId(c.refs[i])), pt(V, refPointId(c.refs[i + 1]))];
}

function circleArg(sk, ref) {
  const e = entityOf(sk, refEntityId(ref));
  if (!e || (e.type !== 'circle' && e.type !== 'arc')) throw new Error('circle constraint needs a circle/arc: ' + ref);
  return e;
}

/**
 * «Стык» линии и дуги — общая точка (одна и та же point-id).
 * FluidCAD: в общей точке касание задаётся ЛИНЕЙНЫМ остатком (радиус в точке
 * стыка перпендикулярен линии). Форма расстояния там вырождается и даёт
 * позиционную ошибку ~√tol — тянуть линию вдоль дуги становится
 * непредсказуемым.
 */
function junctionOf(sk, lineRef, circRef) {
  const le = entityOf(sk, refEntityId(lineRef));
  const ce = entityOf(sk, refEntityId(circRef));
  if (!le || le.type !== 'line' || !ce || ce.type !== 'arc') return null;
  if (le.p1 === ce.p1 || le.p1 === ce.p2) return le.p1;
  if (le.p2 === ce.p1 || le.p2 === ce.p2) return le.p2;
  return null;
}

function normAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

const A100 = 100;

export const DEFS = {
  coincident: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const a = pt(V, refPointId(c.refs[0])), b = pt(V, refPointId(c.refs[1]));
      return [a.x - b.x, a.y - b.y];
    }
  },
  pointOnLine: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const p = pt(V, refPointId(c.refs[0])), [a, b] = lineArg(sk, c.refs[1], V), d = dir(a, b);
      return [cross(d, dir(a, p)) / vlen(d)];
    }
  },
  pointOnCircle: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const p = pt(V, refPointId(c.refs[0])), e = circleArg(sk, c.refs[1]), cen = centerOf(sk, e, V);
      return [Math.hypot(p.x - cen.x, p.y - cen.y) - radiusOf(sk, e, V)];
    }
  },
  horizontal: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = c.refs.length === 1 ? lineArg(sk, c.refs[0], V) : pairArg(sk, c, V, 0);
      return [b.y - a.y];
    }
  },
  vertical: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = c.refs.length === 1 ? lineArg(sk, c.refs[0], V) : pairArg(sk, c, V, 0);
      return [b.x - a.x];
    }
  },
  parallel: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V), [p, q] = lineArg(sk, c.refs[1], V);
      const d1 = dir(a, b), d2 = dir(p, q);
      return [cross(d1, d2) / (vlen(d1) * vlen(d2)) * A100];
    }
  },
  perpendicular: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V), [p, q] = lineArg(sk, c.refs[1], V);
      const d1 = dir(a, b), d2 = dir(p, q);
      return [dot(d1, d2) / (vlen(d1) * vlen(d2)) * A100];
    }
  },
  tangentLineCircle: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V), e = circleArg(sk, c.refs[1]);
      const cen = centerOf(sk, e, V), d = dir(a, b);
      const L = vlen(d);
      if (L < 1e-9) return [0];
      const jid = junctionOf(sk, c.refs[0], c.refs[1]);
      if (jid != null) {
        /* СЫТКОВАЯ ФОРМА (FluidCAD): в общей точке радиус перпендикулярен
           линии. Остаток линейный по сдвигу вдоль линии — тянуть линию вдоль
           дуги предсказуемо (форма расстояния здесь вырождается). */
        const j = pt(V, jid);
        return [(d.x * (j.x - cen.x) + d.y * (j.y - cen.y)) / L];
      }
      /* Касание без общей точки: расстояние от центра до прямой = радиусу,
         но сторона ЗАПЕРТА (solidcraft) — иначе повторное решение
         перескакивает на другую касательную. */
      const s = c.side != null ? c.side : (cross(d, dir(a, cen)) >= 0 ? 1 : -1);
      return [s * cross(d, dir(a, cen)) / L - radiusOf(sk, e, V)];
    }
  },
  tangentCircleCircle: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const e1 = circleArg(sk, c.refs[0]), e2 = circleArg(sk, c.refs[1]);
      const a = centerOf(sk, e1, V), b = centerOf(sk, e2, V);
      const r1 = radiusOf(sk, e1, V), r2 = radiusOf(sk, e2, V);
      return [Math.hypot(a.x - b.x, a.y - b.y) - (r1 + (c.internal ? -r2 : r2))];
    }
  },
  equalLength: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V), [p, q] = lineArg(sk, c.refs[1], V);
      return [vlen(dir(a, b)) - vlen(dir(p, q))];
    }
  },
  equalRadius: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const e1 = circleArg(sk, c.refs[0]), e2 = circleArg(sk, c.refs[1]);
      return [radiusOf(sk, e1, V) - radiusOf(sk, e2, V)];
    }
  },
  distancePP: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const a = pt(V, refPointId(c.refs[0])), b = pt(V, refPointId(c.refs[1]));
      return [Math.hypot(a.x - b.x, a.y - b.y) - c.value];
    }
  },
  distancePL: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const p = pt(V, refPointId(c.refs[0])), [a, b] = lineArg(sk, c.refs[1], V), d = dir(a, b);
      return [Math.abs(cross(d, dir(a, p))) / vlen(d) - c.value];
    }
  },
  length: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V);
      return [vlen(dir(a, b)) - c.value];
    }
  },
  radius: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const e = circleArg(sk, c.refs[0]);
      return [radiusOf(sk, e, V) - c.value];
    }
  },
  diameter: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const e = circleArg(sk, c.refs[0]);
      return [2 * radiusOf(sk, e, V) - c.value];
    }
  },
  angle: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const [a, b] = lineArg(sk, c.refs[0], V), [p, q] = lineArg(sk, c.refs[1], V);
      const d1 = dir(a, b), d2 = dir(p, q);
      const ang = Math.atan2(cross(d1, d2), dot(d1, d2));
      return [normAngle(ang - c.value) * A100];
    }
  },
  fixPoint: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const a = pt(V, refPointId(c.refs[0]));
      return [a.x - c.at.x, a.y - c.at.y];
    }
  },
  symmetric: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const a = pt(V, refPointId(c.refs[0])), b = pt(V, refPointId(c.refs[1]));
      const [p, q] = lineArg(sk, c.refs[2], V), d = dir(p, q);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return [cross(d, dir(p, mid)) / vlen(d), dot(d, dir(a, b)) / vlen(d)];
    }
  },
  midpoint: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const m = pt(V, refPointId(c.refs[0])), a = pt(V, refPointId(c.refs[1])), b = pt(V, refPointId(c.refs[2]));
      return [m.x - (a.x + b.x) / 2, m.y - (a.y + b.y) / 2];
    }
  },
  collinear: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const p = pt(V, refPointId(c.refs[0])), [a, b] = lineArg(sk, c.refs[1], V), d = dir(a, b);
      return [cross(d, dir(a, p)) / vlen(d)];
    }
  },
  concentric: {
    slots: (sk, c) => slotsFor(sk, c.refs),
    res: (sk, c, V) => {
      const e1 = circleArg(sk, c.refs[0]), e2 = circleArg(sk, c.refs[1]);
      const a = pt(V, e1.c), b = pt(V, e2.c);
      return [a.x - b.x, a.y - b.y];
    }
  }
};

export const CONSTRAINT_TYPES = Object.keys(DEFS);
