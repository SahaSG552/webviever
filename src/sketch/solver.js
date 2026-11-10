import { cloneSketch, entityOf, pointOf, pointClusters, refEntityId, refPointId, WELD_TOL } from './model.js';
import * as T from './turns.js';
import { DEFS } from './constraints.js';

const slotKey = s => s.kind + ':' + s.id;

/**
 * Вес «остаться на месте». Мягкое ограничение: решатель сначала выполняет
 * жёсткие ограничения, а среди решений выбирает то, где остальные точки
 * сдвинулись меньше всего (правило CAD при перетаскивании узла).
 *
 * Вес намеренно мал: это ПРЕДПОЧТЕНИЕ, а не требование. Если жёсткое
 * ограничение требует сдвинуть точку (например, центр дуги при переносе её
 * конца) — выигрывает ограничение, а не «остаться на месте». Слишком большой
 * вес давал бы остаточный разброс жёстких ограничений в ~0.008 мм, и правка
 * отбраковывалась как конфликт.
 */
export const STAY_WEIGHT = 0.001;

/**
 * Вес мягкой «тяги» к курсору — FluidCAD (`lib/sketch-solver/solve.ts`,
 * `DEFAULT_DRAG_WEIGHT = 0.1`).
 */
export const DRAG_WEIGHT = 0.1;

function collectVars(sk, { fixedIds, holdRadius } = {}) {
  const vars = [], idx = new Map();
  const add = v => {
    const k = slotKey(v);
    if (idx.has(k)) return;
    idx.set(k, vars.length);
    vars.push(v);
  };
  for (const p of sk.points) {
    if (p.fixed) continue;
    if (fixedIds && fixedIds.has(p.id)) continue;      // жёстко зафиксированная точка
    add({ kind: 'px', id: p.id });
    add({ kind: 'py', id: p.id });
  }
  for (const e of sk.entities) {
    // Радиус — переменная только у ОКРУЖНОСТИ. У дуги радиус выводится из
    // точек (solidcraft: CurveKind::Arc { c, a, b }), поэтому он не входит в
    // систему неизвестных и не может «уплыть» вопреки касанию.
    if (e.type === 'circle') {
      if (holdRadius && holdRadius.has(e.id)) continue;  // радиус заморожен
      add({ kind: 'r', id: e.id });
    }
    if (e.type === 'ellipse') { add({ kind: 'rx', id: e.id }); add({ kind: 'ry', id: e.id }); }
  }
  return { vars, idx };
}

function readVar(sk, v) {
  if (v.kind === 'px' || v.kind === 'py') {
    // id может прийти строкой (ключ карты stay) — приводим к числу
    const p = pointOf(sk, +v.id);
    if (!p) return 0;
    return v.kind === 'px' ? p.x : p.y;
  }
  return entityOf(sk, v.id)[v.kind];
}

function writeVar(sk, v, val) {
  if (v.kind === 'px' || v.kind === 'py') {
    const p = pointOf(sk, +v.id);
    if (!p) return;
    if (v.kind === 'px') p.x = val; else p.y = val;
    return;
  }
  entityOf(sk, v.id)[v.kind] = val;
}

/**
 * Радиус дуги — ВЫВОДИТСЯ из точек (solidcraft: r = |c − a|, ведущий конец).
 * Поле e.r у дуги хранится только для совместимости с XML и с кодом, который
 * читает радиус напрямую; после расчёта оно приводится к фактическому.
 */
export function syncArcRadii(sk) {
  for (const e of sk.entities || []) {
    if (e.type !== 'arc') continue;
    const c = pointOf(sk, e.c), a = pointOf(sk, e.p1);
    if (!c || !a) continue;
    const r = Math.hypot(a.x - c.x, a.y - c.y);
    if (r > 1e-9) e.r = r;
  }
  return sk;
}

function makeModel(sk, cons, idx, stay, stayWeight, drag, dragWeight, gluePairs, skipStay, arcHold) {
  const rows = [];
  const param = (s, V) => ({ kind: s.kind, id: s.id, V });
  const VFrom = x => slot => {
    const k = idx.get(slotKey(slot));
    return k == null ? readVar(sk, slot) : x[k];
  };
  for (const e of sk.entities) {
    if (e.type !== 'arc') continue;
    /* ДУГА ПО ТРЁМ ТОЧКАМ (итерация 49): если у дуги есть вершина
       (meta.apex), её ПАРАМЕТРЫ — начало, вершина, конец, а центр/радиус/
       направление — ПРОИЗВОДНЫЕ (пересчитываются после расчёта:
       model.js → syncArcDerived). Жёсткая строка «|c − b| − |c − a| = 0» для
       такой дуги ВРЕДИТ: при переносе одного конца она перераспределяет
       движение на второй конец и центр — «другая точка движется зависимо от
       первой» (жалоба пользователя; замер: второй конец уезжал на 16.6 мм при
       переносе на 120 мм). Для дуги с вершиной строка не создаётся: на её
       точки действуют только мягкие «остаться на месте», поэтому второй конец
       и вершина стоят на месте, а геометрия выводится из трёх точек. */
    if (e.meta && e.meta.apex != null) continue;
    /* ДУГА (solidcraft: crates/sketch/src/model.rs — CurveKind::Arc { c, a, b }):
       своего радиуса у дуги нет, r = |c − a| (ведущий конец). Условие, что оба
       конца лежат на одной окружности: |c − b| − |c − a| = 0 (жёсткое). */
    rows.push({
      id: null,
      slots: [
        { kind: 'px', id: e.c }, { kind: 'py', id: e.c },
        { kind: 'px', id: e.p1 }, { kind: 'py', id: e.p1 },
        { kind: 'px', id: e.p2 }, { kind: 'py', id: e.p2 }
      ],
      f: (sk2, x) => {
        const V = VFrom(x);
        const c = { x: V({ kind: 'px', id: e.c }), y: V({ kind: 'py', id: e.c }) };
        const a = { x: V({ kind: 'px', id: e.p1 }), y: V({ kind: 'py', id: e.p1 }) };
        const b = { x: V({ kind: 'px', id: e.p2 }), y: V({ kind: 'py', id: e.p2 }) };
        return Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y);
      }
    });
    /* «Запертый» радиус дуги (solidcraft: Hold.radii — радиус не переписывается):
       |c − a| = r0. Ставится, когда радиус дуги зафиксирован (перенос конца при
       сохранённой окружности, касание). */
    const r0 = arcHold && arcHold.get(e.id);
    if (r0 != null) {
      rows.push({
        id: null,
        slots: [
          { kind: 'px', id: e.c }, { kind: 'py', id: e.c },
          { kind: 'px', id: e.p1 }, { kind: 'py', id: e.p1 }
        ],
        f: (sk2, x) => {
          const V = VFrom(x);
          const c = { x: V({ kind: 'px', id: e.c }), y: V({ kind: 'py', id: e.c }) };
          const a = { x: V({ kind: 'px', id: e.p1 }), y: V({ kind: 'py', id: e.p1 }) };
          return Math.hypot(a.x - c.x, a.y - c.y) - r0;
        }
      });
    }
  }
  /* Склейка совпавших по значению точек (FluidCAD §4.14): точки, совпавшие по
     обеим осям в пределах GLUE_TOL_MM, получают по строке «p[a] − p[b]» —
     «неконстрейнтная цепочка едет как один кластер». Это НЕ ограничение
     пользователя: остаток склейки не делает расчёт «конфликтным», но учитывается
     в числе степеней свободы. */
  for (const gp of gluePairs || []) {
    rows.push({
      id: null, glue: true,
      slots: [
        { kind: 'px', id: gp.a }, { kind: 'px', id: gp.b },
        { kind: 'py', id: gp.a }, { kind: 'py', id: gp.b }
      ],
      f: (sk2, x) => {
        const V = VFrom(x);
        return [
          V({ kind: 'px', id: gp.a }) - V({ kind: 'px', id: gp.b }),
          V({ kind: 'py', id: gp.a }) - V({ kind: 'py', id: gp.b })
        ];
      }
    });
  }
  for (const c of cons) {
    const def = DEFS[c.type];
    if (!def) throw new Error('unknown constraint: ' + c.type);
    rows.push({ id: c.id, slots: def.slots(sk, c), f: (sk2, x) => def.res(sk2, c, VFrom(x)) });
  }
  // мягкие ограничения «остаться на месте» — по перетаскиваемым точкам.
  // Они не влияют на выполнение жёстких ограничений, но выбирают из всех
  // допустимых решений то, где остальные точки сдвинулись меньше всего.
  if (stay) {
    for (const [id, at] of Object.entries(stay)) {
      if (!at) continue;
      // закреплённая точка не двигается — «остаться на месте» для неё бессмысленно
      const st = pointOf(sk, +id);
      if (!st || st.fixed) continue;
      // точка, склеенная с перетаскиваемой, — это фактически та же точка:
      // «остаться на месте» для неё не применяется (иначе кластер рвётся)
      if (skipStay && skipStay.has(+id)) continue;
      rows.push({
        id: null, soft: true,
        slots: [{ kind: 'px', id }, { kind: 'py', id }],
        f: (sk2, x) => {
          const V = VFrom(x);
          return [
            (V({ kind: 'px', id }) - at.x) * stayWeight,
            (V({ kind: 'py', id }) - at.y) * stayWeight
          ];
        }
      });
    }
  }
  // мягкая «тяга» к курсору (FluidCAD: soft weighted target rows, вес 0.1) —
  // первый проход перетаскивания; второй проход идёт без этих строк.
  if (drag) {
    for (const t of drag) {
      if (!t || t.id == null) continue;
      const id = t.id;
      rows.push({
        id: null, soft: true,
        slots: [{ kind: 'px', id }, { kind: 'py', id }],
        f: (sk2, x) => {
          const V = VFrom(x);
          return [
            (V({ kind: 'px', id }) - t.x) * dragWeight,
            (V({ kind: 'py', id }) - t.y) * dragWeight
          ];
        }
      });
    }
  }
  return rows;
}

function residuals(rows, sk, x) {
  const out = [];
  for (const r of rows) {
    const v = r.f(sk, x);
    if (Array.isArray(v)) out.push(...v);
    else out.push(v);
  }
  return out;
}

function cholesky(A, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (!(s > 1e-14)) return null;
        L[i * n + i] = Math.sqrt(s);
      } else L[i * n + j] = s / L[j * n + j];
    }
  }
  return L;
}

function cholSolve(L, b, n) {
  const y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
    y[i] = s / L[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

function gaussSolve(A, b, n) {
  const M = Float64Array.from(A), y = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    let p = i, best = Math.abs(M[i * n + i]);
    for (let k = i + 1; k < n; k++) {
      const v = Math.abs(M[k * n + i]);
      if (v > best) { best = v; p = k; }
    }
    if (best < 1e-14) return null;
    if (p !== i) {
      for (let j = 0; j < n; j++) { const t = M[i * n + j]; M[i * n + j] = M[p * n + j]; M[p * n + j] = t; }
      const t = y[i]; y[i] = y[p]; y[p] = t;
    }
    for (let k = i + 1; k < n; k++) {
      const f = M[k * n + i] / M[i * n + i];
      if (!f) continue;
      for (let j = i; j < n; j++) M[k * n + j] -= f * M[i * n + j];
      y[k] -= f * y[i];
    }
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let j = i + 1; j < n; j++) s -= M[i * n + j] * x[j];
    x[i] = s / M[i * n + i];
  }
  return x;
}

function rank(J, m, n) {
  const M = Float64Array.from(J);
  let r = 0;
  for (let col = 0; col < n && r < m; col++) {
    let p = r, best = Math.abs(M[r * n + col]);
    for (let k = r + 1; k < m; k++) {
      const v = Math.abs(M[k * n + col]);
      if (v > best) { best = v; p = k; }
    }
    if (best < 1e-6) continue;
    if (p !== r) for (let j = 0; j < n; j++) { const t = M[r * n + j]; M[r * n + j] = M[p * n + j]; M[p * n + j] = t; }
    const piv = M[r * n + col];
    for (let k = r + 1; k < m; k++) {
      const f = M[k * n + col] / piv;
      if (!f) continue;
      for (let j = col; j < n; j++) M[k * n + j] -= f * M[r * n + j];
    }
    r++;
  }
  return r;
}

/**
 * Разметка остатков: жёсткие (ограничения), склейка (совпадение по значению)
 * и мягкие («остаться на месте»). Мягкие не влияют на признак «решено» и на
 * число степеней свободы; склейка тоже не делает расчёт конфликтным, но
 * ограничивает систему (поэтому входит в ранг).
 */
function markRows(rows, work, x0) {
  const hardIdx = [];
  const glueIdx = [];
  let hasSoft = false;
  let acc = 0;
  for (let i = 0; i < rows.length; i++) {
    const v = rows[i].f(work, x0);
    const cnt = Array.isArray(v) ? v.length : 1;
    if (rows[i].soft) hasSoft = true;
    else if (rows[i].glue) for (let k = 0; k < cnt; k++) glueIdx.push(acc + k);
    else for (let k = 0; k < cnt; k++) hardIdx.push(acc + k);
    acc += cnt;
  }
  return { hardIdx, glueIdx, hasSoft, hardSet: new Set([...hardIdx, ...glueIdx]) };
}

/**
 * Один проход LM по подготовленной модели: считает, записывает значения в
 * work и возвращает состояние расчёта (остатки, конфликты, ст. свободы).
 */
function lmRun(work, ctx) {
  const { rows, vars, idx, n, maxIter, tol, damping, mark } = ctx;
  const { hardIdx, glueIdx, hasSoft, hardSet } = mark;
  const hardMax = r => {
    let mx = 0;
    for (const i of hardIdx) { const a = Math.abs(r[i]); if (a > mx) mx = a; }
    return mx;
  };
  const glueMax = r => {
    let mx = 0;
    for (const i of glueIdx) { const a = Math.abs(r[i]); if (a > mx) mx = a; }
    return mx;
  };
  const x0 = Float64Array.from(vars.map(v => readVar(work, v)));
  const m0 = residuals(rows, work, x0);
  const m = m0.length;
  const x = Float64Array.from(x0);

  const evalR = () => residuals(rows, work, x);
  const norm2 = r => {
    let s = 0;
    for (const v of r) s += v * v;
    return s;
  };

  let r = evalR();
  let f = norm2(r);
  let lambda = 1e-3;
  let iter = 0;

  for (; iter < maxIter && n > 0; iter++) {
    // ранний выход — только когда выполнены ЖЁСТКИЕ ограничения и склейка
    // совпавших точек, и нет мягких целей (при мягких целях цикл завершается
    // по отсутствию улучшения)
    if (!hasSoft && hardMax(r) < tol && glueMax(r) < tol) break;
    const J = new Float64Array(m * n);
    for (let j = 0; j < n; j++) {
      const h = 1e-6 * Math.max(1, Math.abs(x[j]));
      const old = x[j];
      x[j] = old + h;
      const rp = evalR();
      x[j] = old - h;
      const rm = evalR();
      x[j] = old;
      for (let i = 0; i < m; i++) J[i * n + j] = (rp[i] - rm[i]) / (2 * h);
    }
    const A = new Float64Array(n * n), g = new Float64Array(n);
    for (let i = 0; i < m; i++) {
      for (let a = 0; a < n; a++) {
        const ja = J[i * n + a];
        if (!ja) continue;
        g[a] += ja * r[i];
        for (let b = 0; b <= a; b++) A[a * n + b] += ja * J[i * n + b];
      }
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) A[b * n + a] = A[a * n + b];
    let improved = false;
    for (let tries = 0; tries < 8; tries++) {
      const M = Float64Array.from(A);
      /* Демпфирование LM.
         FluidCAD (`lib/solver-core/lm.ts`): `damping: 'identity'` — (JᵀJ + λI)Δx = −Jᵀr.
         Их аргумент: параметры эскиза — сплошные длины (мм), выравнивание
         столбцов ничего не даёт, а на вырожденных позах (столбец схлопнулся)
         раздувает направление до огромного отвергаемого шага. λI держит
         недопределённые направления в min-norm — «остальное едет минимально».
         'marquardt' (λ·diag(JᵀJ)) оставлен для сравнения и измерений. */
      if (damping === 'marquardt') {
        for (let a = 0; a < n; a++) M[a * n + a] += lambda * Math.max(A[a * n + a], 1e-9);
      } else {
        for (let a = 0; a < n; a++) M[a * n + a] += lambda;
      }
      const rhs = new Float64Array(n);
      for (let a = 0; a < n; a++) rhs[a] = -g[a];
      let L = cholesky(M, n);
      const d = L ? cholSolve(L, rhs, n) : gaussSolve(M, rhs, n);
      if (!d) { lambda *= 10; continue; }
      const cand = Float64Array.from(x);
      for (let a = 0; a < n; a++) cand[a] += d[a];
      const rc = residuals(rows, work, cand);
      const fc = norm2(rc);
      if (fc < f) {
        x.set(cand);
        r = rc;
        f = fc;
        lambda = Math.max(lambda / 3, 1e-9);
        improved = true;
        break;
      }
      lambda *= 10;
    }
    if (!improved) break;
  }

  const Jf = new Float64Array(m * n);
  for (let j = 0; j < n; j++) {
    const h = 1e-6 * Math.max(1, Math.abs(x[j]));
    const old = x[j];
    x[j] = old + h;
    const rp = evalR();
    x[j] = old - h;
    const rm = evalR();
    x[j] = old;
    for (let i = 0; i < m; i++) Jf[i * n + j] = (rp[i] - rm[i]) / (2 * h);
  }

  for (let j = 0; j < n; j++) writeVar(work, vars[j], x[j]);
  const rf = evalR();
  const maxAbs = hardMax(rf);          // «решено» — по жёстким ограничениям

  const conflicts = [];
  let row = 0;
  for (const cr of rows) {
    const cnt = Array.isArray(cr.f(work, Array.from(x))) ? cr.f(work, Array.from(x)).length : 1;
    if (cr.id != null) {
      let bad = false;
      for (let i = 0; i < cnt; i++) if (Math.abs(rf[row + i]) > 1e-4) bad = true;
      if (bad) conflicts.push(cr.id);
    }
    row += cnt;
  }

  // число степеней свободы — по жёстким ограничениям (мягкие не ограничивают)
  const Jm = new Float64Array(m * n);
  for (let i = 0; i < m; i++) {
    if (!hardSet.has(i)) continue;
    for (let j = 0; j < n; j++) Jm[i * n + j] = Jf[i * n + j];
  }

  return {
    ok: maxAbs <= 1e-4,
    residual: maxAbs,
    iterations: iter,
    conflicts,
    dof: n - rank(Jm, m, n)
  };
}

/** Опорные позиции: Map или обычный объект {id: {x,y}} → Map. */
function asPosMap(ref) {
  if (!ref) return null;
  if (typeof ref.get === 'function') return ref;
  const m = new Map();
  for (const k of Object.keys(ref)) m.set(+k, ref[k]);
  return m;
}

/**
 * Решатель ограничений (Гаусс—Ньютон с демпфированием Левенберга—Марквардта).
 *
 * Опции перетаскивания (правило CAD: тянущий узел ведёт геометрию, остальное
 * остаётся на месте, насколько позволяют ограничения):
 *  * `fixed` — жёстко зафиксированные точки (перетаскиваемый узел): их
 *    координаты не являются переменными, решатель не может их сдвинуть;
 *  * `holdRadius` — множество id дуг/окружностей, радиус которых не меняется
 *    (перенос конца дуги не переписывает её радиус — центр «доворачивается»);
 *  * `stay` — мягкие ограничения «остаться на месте» для остальных точек:
 *    среди решений выбирается то, где они сдвинулись меньше всего;
 *  * `glue` — склейка совпавших по значению точек (FluidCAD §4.14): точки,
 *    совпавшие по обеим осям в пределах `glueTol` (1e-6 мм), тянутся как один
 *    кластер. Фиксированные точки в склейку не входят.
 *  * `damping` — демпфирование LM: `'identity'` (FluidCAD, по умолчанию) или
 *    `'marquardt'` (λ·diag(JᵀJ), как было раньше).
 *  * `reference` — позиции точек ДО переноса: с ними сравнивается смысл
 *    касания (solidcraft §4.18/§4.19) — «угол не переворачивается».
 *  * `sensed` — проверять переворот угла (по умолчанию да).
 */
export function solve(sk, {
  extra = [], maxIter = 100, tol = 1e-6,
  fixed = null,
  holdRadius = null,
  stay = null,
  stayWeight = STAY_WEIGHT,
  drag = null,
  dragWeight = DRAG_WEIGHT,
  glue = false,
  glueTol = WELD_TOL,
  damping = 'identity',
  reference = null,
  sensed = true,
  exclude = null
} = {}) {
  const work = cloneSketch(sk);
  // жёсткая фиксация: точка ставится в целевое место и выпадает из переменных
  const fixedIds = new Set();
  if (fixed) {
    for (const key of Object.keys(fixed)) {
      const at = fixed[key];
      const p = pointOf(work, +key);
      if (!p || !at) continue;
      p.x = at.x; p.y = at.y;
      fixedIds.add(p.id);
    }
  }
  /* Склейка совпавших по значению точек (FluidCAD, `valueCoincidencePairs`):
     точки, совпавшие по обеим осям в пределах GLUE_TOL_MM, кластеризуются и
     получают по строке «p[a] − p[b]» — неконстрейнтная цепочка едет как одно.
     Фиксированные точки в склейку НЕ входят: совпадение с опорной геометрией
     склеивать нельзя (иначе точка, нарисованная без ограничения, «прыгает»). */
  const gluePairs = [];
  if (glue) {
    const free = work.points.filter(p => !p.fixed && !fixedIds.has(p.id));
    const alias = pointClusters(free, glueTol);
    for (const [member, rep] of alias) gluePairs.push({ a: rep, b: member });
  }
  /* Кластеры склейки: перетаскивание одного участника тащит весь кластер —
     «остаться на месте» для остальных участников не применяется. */
  const clusterOf = new Map();
  for (const gp of gluePairs) {
    clusterOf.set(gp.b, gp.a);
    if (!clusterOf.has(gp.a)) clusterOf.set(gp.a, gp.a);
  }
  const draggedReps = new Set();
  for (const t of drag || []) {
    if (!t || t.id == null) continue;
    draggedReps.add(clusterOf.has(t.id) ? clusterOf.get(t.id) : t.id);
  }
  const skipStay = new Set();
  for (const [id, rep] of clusterOf) if (draggedReps.has(rep)) skipStay.add(id);
  const cons = [
    /* `exclude` — ограничения, которые на время расчёта снимаются (ids).
       Так снимаются размеры при правке ГЕОМЕТРИИ: иначе ведущий размер
       «упирается» и перенос узла молча ничего не делает (AutoCAD DIMASSOC=2:
       ассоциативный размер следует за геометрией, а не спорит с ней). */
    ...(work.constraints || []).filter(c => !exclude || c.id == null || !exclude.has(String(c.id))),
    ...extra.map((c, i) => ({ ...c, id: c.id ?? 'extra' + (i + 1) }))
  ];
  /* Радиусы, «запертые» касанием: касание не должно переписывать окружность
     (AutoCAD: TAN двигает прямую, а не меняет радиус). Если радиус задан
     размером — размер главнее, и радиус остаётся переменной.
     Для ДУГИ правило не действует: у неё нет собственного радиуса
     (solidcraft: r = |c − a|), и касание само связывает радиус с прямой —
     «запирать» его значило бы ломать скругление (дуга не могла бы изменить
     радиус, оставаясь касательной). */
  const heldRadii = new Set();
  const dimensioned = new Set();
  for (const c of cons) {
    if (c.type === 'radius' || c.type === 'diameter') {
      const eid = refEntityId(c.refs[0]);
      if (eid != null) dimensioned.add(eid);
    }
  }
  for (const c of cons) {
    if (c.type !== 'tangentLineCircle' && c.type !== 'tangentCircleCircle') continue;
    for (const ref of c.refs || []) {
      const eid = refEntityId(ref);
      if (eid == null || dimensioned.has(eid)) continue;
      const e = entityOf(work, eid);
      if (e && e.type === 'circle') heldRadii.add(eid);
    }
  }
  /* holdRadius: множество id (радиус заморожен) ИЛИ Map id → r0 (для дуги —
     значение радиуса, которое надо удержать; у дуги радиус выводится из точек,
     поэтому «заморозить» его можно только явной строкой |c − a| = r0). */
  const holdMap = holdRadius instanceof Map ? holdRadius : null;
  const holdSet = holdRadius instanceof Map ? new Set(holdRadius.keys()) : (holdRadius || new Set());
  const holdAll = new Set([...holdSet, ...heldRadii]);
  /* «Замороженный» радиус дуги: значение из Map, иначе — текущий радиус. */
  const arcHold = new Map();
  for (const eid of holdAll) {
    const e = entityOf(work, eid);
    if (!e || e.type !== 'arc') continue;
    const c = pointOf(work, e.c), a = pointOf(work, e.p1);
    if (!c || !a) continue;
    const cur = Math.hypot(a.x - c.x, a.y - c.y);
    if (!(cur > 1e-9)) continue;
    arcHold.set(eid, holdMap && holdMap.has(eid) ? holdMap.get(eid) : cur);
  }
  const { vars, idx } = collectVars(work, { fixedIds, holdRadius: holdAll });
  const n = vars.length;
  const rows = makeModel(work, cons, idx, stay, stayWeight, drag, dragWeight, gluePairs, skipStay, arcHold);
  const x0 = Float64Array.from(vars.map(v => readVar(work, v)));
  const mark = markRows(rows, work, x0);
  const ctx = { rows, vars, idx, n, maxIter, tol, damping, mark };
  // остаток ДО расчёта — он и есть «состояние до», если расчёт отклонён
  const r0 = residuals(rows, work, x0);
  let preMax = 0;
  for (const i of mark.hardIdx) { const a = Math.abs(r0[i]); if (a > preMax) preMax = a; }

  // снимок ДО расчёта: к нему откатываемся, если угол сложился
  const start = T.snapshot(work);
  let res = lmRun(work, ctx);

  /* ПОВОРОТ УГЛА (solidcraft §4.18/§4.19): скругление не должно «сложиться».
     Если расчёт перевернул угол (смысл касания сменился), скругления больше
     нет — расчёт отклоняется, геометрия остаётся как была, а ограничения
     сообщаются как «сложенные» (folded). */
  let folded = [];
  if (sensed) {
    const ref = asPosMap(reference);
    /* Откат — к состоянию ДО переноса (reference), если оно задано: перенос
       отменяется целиком, а не «до предыдущего кадра». */
    const startSnap = ref ? T.snapshotFromRef(work, ref) : start;
    const t = T.checkTurns(work, ref || start.points, () => lmRun(work, ctx), startSnap);
    folded = t.folded;
    if (folded.length) {
      res = {
        ok: false,
        residual: preMax,
        iterations: res.iterations,
        conflicts: [...new Set([...res.conflicts, ...folded])],
        dof: res.dof
      };
    }
  }

  return {
    ok: res.ok,
    sketch: syncArcRadii(work),
    residual: res.residual,
    iterations: res.iterations,
    conflicts: res.conflicts,
    folded,
    dof: res.dof
  };
}
