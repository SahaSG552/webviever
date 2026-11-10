/**
 * «Поворот» угла-скругления: что сделал расчёт с дугой, у которой на концах
 * касательные прямые.
 *
 * Перенос из solidcraft (`crates/sketch/src/solver.rs`): `tangent_sense`,
 * `arc_senses`, `turn`, `settle`, `swap_arc_ends`, `mirror_arc`.
 *
 * СМЫСЛ КАСАНИЯ (`tangent_sense`): +1 — прямая «ведёт» дугу (как у скругления:
 * в стыке она продолжает обход дуги), −1 — повёрнута назад на дугу
 * (сложение), null — по длине судить нельзя.
 *
 * ЧТО СДЕЛАЛ РАСЧЁТ (`Turn`):
 *   Kept  — угол остался своим;
 *   Swap  — обход дуги перескочил на другую сторону, прямые последовали за ним:
 *           концы дуги меняются местами (остаётся короткая дуга угла);
 *   Mirror— угол отразился, а дуга нет: дуга отражается относительно прямой,
 *           которая осталась на месте, и расчёт повторяется;
 *   Over  — обход пошёл в другую сторону или прямая сложилась на дугу:
 *           скругления больше нет — расчёт отклоняется, геометрия остаётся.
 */
import { entityOf, pointOf, refEntityId } from './model.js';

const TAU = Math.PI * 2;

/** Перпендикуляр против часовой стрелки: perp(v) = (−v.y, v.x). */
const perp = v => ({ x: -v.y, y: v.x });

/** Позиция точки: из pos (Map id→{x,y}) либо текущая в скетче. */
function posOf(sk, pos, id) {
  if (id == null) return null;
  if (pos) {
    const q = pos.get(id);
    if (q) return q;
  }
  const p = pointOf(sk, id);
  return p ? { x: p.x, y: p.y } : null;
}

/**
 * Нарисованный обход дуги (0..2π): `dir` — направление обхода
 * (true — против часовой стрелки).
 */
export function drawnSweep(sk, arc, pos) {
  const c = posOf(sk, pos, arc.c);
  const a = posOf(sk, pos, arc.p1);
  const b = posOf(sk, pos, arc.p2);
  if (!c || !a || !b) return 0;
  let ccw = Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
  while (ccw <= 1e-12) ccw += TAU;
  while (ccw > TAU) ccw -= TAU;
  return arc.dir ? ccw : TAU - ccw;
}

/**
 * Смысл касания прямой к дуге в общей точке `p` (solidcraft: `tangent_sense`).
 *
 * @param {object} sk скетч
 * @param {object} arc дуга {c,p1,p2,dir}
 * @param {number} line id прямой
 * @param {number} p id общей точки (стыка)
 * @param {Map<number,{x,y}>|null} pos позиции (null — текущие)
 * @returns {number|null} +1 / −1 / null
 */
export function tangentSense(sk, arc, line, p, pos) {
  const c = posOf(sk, pos, arc.c), q = posOf(sk, pos, p);
  if (!c || !q) return null;
  const le = entityOf(sk, line);
  if (!le || le.type !== 'line') return null;
  const farId = le.p1 === p ? le.p2 : (le.p2 === p ? le.p1 : null);
  if (farId == null) return null;
  const far = posOf(sk, pos, farId);
  if (!far) return null;
  // направление обхода дуги в точке стыка
  const rad = arc.dir ? { x: q.x - c.x, y: q.y - c.y } : { x: c.x - q.x, y: c.y - q.y };
  const t = perp(rad);
  const leaving = { x: far.x - q.x, y: far.y - q.y };
  const s = t.x * leaving.x + t.y * leaving.y;
  const scale = 1e-9 * Math.hypot(t.x, t.y) * Math.hypot(leaving.x, leaving.y);
  if (!(Math.abs(s) > scale)) return null;      // слишком коротко — не судим
  // в начале дуги прямая «входит» в дугу, в конце — «выходит»
  return p === arc.p1 ? (s < 0 ? 1 : -1) : (s > 0 ? 1 : -1);
}

/** Общая точка прямой и дуги (стык) либо null. */
function junctionOf(le, ae) {
  if (le.p1 === ae.p1 || le.p1 === ae.p2) return le.p1;
  if (le.p2 === ae.p1 || le.p2 === ae.p2) return le.p2;
  return null;
}

/**
 * Тангенциальность в стыке на заданных позициях: остаток стыковой формы
 * (радиус в стыке перпендикулярен линии) по модулю не больше tol.
 */
function tangentOkAt(sk, arc, line, p, pos) {
  const c = posOf(sk, pos, arc.c), q = posOf(sk, pos, p);
  const le = entityOf(sk, line);
  if (!c || !q || !le) return false;
  const a = posOf(sk, pos, le.p1), b = posOf(sk, pos, le.p2);
  if (!a || !b) return false;
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return false;
  return Math.abs((dx * (q.x - c.x) + dy * (q.y - c.y)) / L) <= 1e-4;
}

/**
 * Смыслы всех дуг-скруглений: для каждой дуги — обход и список касающихся
 * прямых с их смыслом (solidcraft: `arc_senses`).
 *
 * `tangentOk` — было ли скругление касательным НА ЭТИХ позициях: если дуга
 * касательной ещё не имела (касание только что назначили), переворота угла
 * нет и сравнивать нечего.
 */
export function arcSenses(sk, pos) {
  const out = [];
  for (const arc of sk.entities || []) {
    if (arc.type !== 'arc' || arc.fixed) continue;
    const lines = [];
    let tangentOk = true;
    for (const c of sk.constraints || []) {
      if (c.type !== 'tangentLineCircle') continue;
      const e1 = entityOf(sk, refEntityId(c.refs[0]));
      const e2 = entityOf(sk, refEntityId(c.refs[1]));
      const le = e1 && e1.type === 'line' ? e1 : (e2 && e2.type === 'line' ? e2 : null);
      const ae = e1 && e1.type === 'arc' ? e1 : (e2 && e2.type === 'arc' ? e2 : null);
      if (!le || !ae) continue;
      const p = junctionOf(le, ae);
      if (p == null) continue;                    // касание без общего конца
      const ok = tangentOkAt(sk, ae, le.id, p, pos);
      if (!ok) tangentOk = false;
      lines.push({
        line: le.id, p, constraintId: c.id, tangent: ok,
        sense: tangentSense(sk, ae, le.id, p, pos)
      });
    }
    if (!lines.length) continue;
    out.push({ arc: arc.id, sweep: drawnSweep(sk, arc, pos), lines, tangentOk });
  }
  return out;
}

/**
 * Что сделал расчёт с дугой-скруглением (solidcraft: `turn`).
 *
 * @returns {{kind:'Kept'|'Swap'|'Mirror'|'Over', arc:number, p?:number,
 *   across?:number, lines?:number[], all?:number[]}}
 */
export function turn(before, after) {
  const jump = Math.abs(after.sweep - before.sweep) > Math.PI;
  // прямая, у которой смысл был ясен и стал не тем, — повернулась
  const lines = [];
  for (const l of before.lines) {
    if (l.sense == null) continue;
    const m = after.lines.find(x => x.line === l.line && x.p === l.p);
    if (!m || m.sense == null) continue;
    lines.push({ ...l, flipped: m.sense !== l.sense });
  }
  const all = lines.length > 0 && lines.every(l => l.flipped);
  const any = lines.some(l => l.flipped);
  const allIds = before.lines.map(l => l.constraintId);
  if (!jump && !any) return { kind: 'Kept', arc: before.arc, lines: allIds };
  if (jump && all) return { kind: 'Swap', arc: before.arc, lines: allIds };
  if (!jump && any && !all && lines.length === 2) {
    const turned = lines.find(l => l.flipped);
    const stayed = lines.find(l => !l.flipped);
    return { kind: 'Mirror', arc: before.arc, p: turned.p, across: stayed.line, lines: allIds };
  }
  return { kind: 'Over', arc: before.arc, lines: lines.map(l => l.constraintId) };
}

/**
 * Концы дуги меняются местами: та же окружность, обход в другую сторону —
 * короткая дуга угла (solidcraft: `swap_arc_ends`).
 */
export function swapArcEnds(sk, arcId) {
  const arc = entityOf(sk, arcId);
  if (!arc || arc.type !== 'arc') return false;
  arc.dir = !arc.dir;
  return true;
}

/**
 * Центр дуги и точка стыка отражаются относительно прямой `across` (solidcraft:
 * `mirror_arc`) — так получается скругление с другой стороны.
 */
export function mirrorArc(sk, arcId, p, across) {
  const arc = entityOf(sk, arcId);
  const le = entityOf(sk, across);
  if (!arc || arc.type !== 'arc' || !le || le.type !== 'line') return false;
  const pa = pointOf(sk, le.p1), pb = pointOf(sk, le.p2), pc = pointOf(sk, arc.c), pp = pointOf(sk, p);
  if (!pa || !pb || !pc || !pp) return false;
  const dx = pb.x - pa.x, dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-12)) return false;
  const ux = dx / len, uy = dy / len;
  const reflect = q => {
    const vx = q.x - pa.x, vy = q.y - pa.y;
    const k = 2 * (vx * ux + vy * uy);
    return { x: pa.x + k * ux - vx, y: pa.y + k * uy - vy };
  };
  const c2 = reflect(pc);
  pc.x = c2.x; pc.y = c2.y;
  const p2 = reflect(pp);
  pp.x = p2.x; pp.y = p2.y;
  arc.dir = !arc.dir;
  return true;
}

/** Снимок положения точек и направлений обхода дуг (для отката). */
export function snapshot(sk) {
  const points = new Map();
  for (const p of sk.points || []) points.set(p.id, { x: p.x, y: p.y });
  const dirs = new Map();
  for (const e of sk.entities || []) if (e.type === 'arc') dirs.set(e.id, e.dir);
  return { points, dirs };
}

/**
 * Снимок по опорным позициям: точки берутся из ref (состояние ДО переноса),
 * направления обхода дуг — текущие. Так отказ возвращает геометрию к
 * началу жеста, а не к предыдущему кадру перетаскивания.
 */
export function snapshotFromRef(sk, ref) {
  const points = new Map();
  for (const p of sk.points || []) {
    const q = ref.get(p.id);
    points.set(p.id, q ? { x: q.x, y: q.y } : { x: p.x, y: p.y });
  }
  const dirs = new Map();
  for (const e of sk.entities || []) if (e.type === 'arc') dirs.set(e.id, e.dir);
  return { points, dirs };
}

/** Возврат к снимку положения. */
export function restore(sk, snap) {
  for (const p of sk.points || []) {
    const q = snap.points.get(p.id);
    if (q) { p.x = q.x; p.y = q.y; }
  }
  for (const e of sk.entities || []) {
    if (e.type !== 'arc') continue;
    const d = snap.dirs.get(e.id);
    if (d !== undefined) e.dir = d;
  }
}

/**
 * Проверка «поворота угла» после расчёта (solidcraft: `solve_sensed`).
 *
 * @param {object} sk скетч (уже посчитанный)
 * @param {Map<number,{x,y}>} reference позиции ДО расчёта
 * @param {Function} solveAgain повторный расчёт (после отражения)
 * @param {object} start снимок ДО расчёта (для отката)
 * @returns {{folded:number[], turns:Array}} folded — id ограничений, которые
 *   «сложились» (расчёт отклонён, геометрия возвращена)
 */
export function checkTurns(sk, reference, solveAgain, start) {
  /* Только те дуги, которые ДО расчёта были настоящим скруглением: если
     касание только что назначили, сравнивать нечего. */
  const before = arcSenses(sk, reference).filter(b => b.tangentOk);
  if (!before.length) return { folded: [], turns: [] };
  const after = arcSenses(sk, null);
  const turns = [];
  for (const b of before) {
    const a = after.find(x => x.arc === b.arc);
    if (!a) continue;
    const t = turn(b, a);
    if (t.kind === 'Kept') continue;
    turns.push(t);
    if (t.kind === 'Swap') swapArcEnds(sk, t.arc);   // короткая дуга угла
  }
  const mirrors = turns.filter(t => t.kind === 'Mirror');
  if (mirrors.length) {
    const solved = snapshot(sk);
    for (const m of mirrors) mirrorArc(sk, m.arc, m.p, m.across);
    const again = solveAgain();
    const againTurns = (again && again.ok)
      ? before.map(b => {
        const a = arcSenses(sk, null).find(x => x.arc === b.arc);
        return a ? turn(b, a) : null;
      }).filter(t => t && t.kind !== 'Kept')
      : [];
    if (again && again.ok && !againTurns.length) return { folded: [], turns: [] };
    restore(sk, solved);                            // откат к первому решению
  }
  const folded = [];
  for (const t of turns) {
    if (t.kind === 'Over') folded.push(...t.lines);
    else if (t.kind === 'Mirror') folded.push(...t.lines);
  }
  if (!folded.length) return { folded: [], turns };
  restore(sk, start);                                // расчёт отклонён
  return { folded: [...new Set(folded)], turns };
}
