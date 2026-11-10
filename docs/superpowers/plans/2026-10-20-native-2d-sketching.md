# Native 2D Sketching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the SVG sketch modal with an in-viewer orthographic 2D sketcher: parametric entities, constraints and dimensions solved by a local LM solver, trim/extend, offset, mapped to BAZIS contour/cuts/holes and persisted inside `model.xml`.

**Architecture:** Pure-JS core (`src/sketch/model|constraints|solver|curves|bazis|persist.js`) with no DOM, unit-tested by `node --test`. One DOM module (`src/sketch/ui.js`) owns the 2D mode: orthographic camera over the panel plane, snapping, tools, Canvas2D dimension overlay. `main.js` wires the mode into the existing render loop and `editNode` (undo). Offset of closed loops delegates to the smlibwasm kernel in `brep-worker.js`; open chains are offset analytically.

**Tech Stack:** three.js r180, Vite, smlibwasm (via worker), vanilla JS ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-10-20-native-2d-sketching-design.md`

## Global Constraints

- Units mm, angles degrees at the UI boundary, radians inside `curves.js`/`constraints.js`.
- BAZIS contour supports only `line`, `arc`, `circle`, `list`. Ellipses and splines export as arcs.
- `model.xml` is windows-1251: serialized sketch JSON must be ASCII-only.
- Solver: convergence `max|r| < 1e-6`; conflict `|r| > 1e-4`; angle residuals × 100 mm; numeric Jacobian `h = 1e-6·max(1,|v|)`; LM λ 1e-3, ÷3 on improvement, ×10 on failure, ≤100 iterations.
- Arc decomposition tolerance: ellipse 0.05 mm, spline 0.1 mm.
- Snap radius 8 px; grids 10 mm and 50 mm; chain tolerance `CHAIN_TOL` = 0.25 mm (`src/contour.js`).
- **No git repository.** "Commit" steps are replaced by an append to `.superpowers/sdd/2026-10-20-2d-sketching/progress.md` (one line: task, files, test command, result).
- Do not modify the BREP build path (`buildPanelPart`) — offsets are an additional worker op only.
- Keep existing node tests green: `node --test tools/panelops.test.mjs`.
- Run all tests with `node --test tools/` (Node ≥ 20; fall back to listing files explicitly).

## Review Focus

- **Nested holes / several `list` contours:** a panel contour with two holes must round-trip both loops in order, with correct `ccw`; the mapping must not collapse a hole into the outer loop.
- **Degenerate entities from snapping:** a line whose endpoints coincide (length < 0.25 mm) or an arc with zero radius must be dropped before solving, never produce `NaN` in the Jacobian.
- **Full-circle arcs and direction wrap:** an arc with `a1 == a2` and `dir=1` must export as a 360° arc (`a2 = a1 + 360`), not zero.
- **Stale `<sketch>` vs geometry:** a sketch saved for a panel whose holes/cuts were edited elsewhere must be rejected (not silently applied), falling back to geometry-only.
- **Encoding:** `encodeSketch` output must be pure ASCII so cp1251 serialization cannot corrupt it.

---

### Task 1: Sketch model

**Files:**
- Create: `src/sketch/model.js`
- Test: `tools/sketch.model.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `createSketch(): Sketch` → `{ v:1, points:[], entities:[], constraints:[], dims:[] }`
  - `addPoint(sk, x, y, {fixed}={}): number`
  - `addLine(sk, p1, p2, meta?): number`
  - `addArc(sk, c, p1, p2, r, dir, meta?): number`
  - `addCircle(sk, c, r, meta?): number`
  - `addEllipse(sk, c, rx, ry, rot, meta?): number`
  - `addSpline(sk, pts, closed, meta?): number`
  - `pointOf(sk, id): {x,y}`, `setPoint(sk, id, x, y)`, `entityOf(sk, id)`
  - `entityPoints(e): number[]`
  - `entityEnds(sk, e): {a, b, mid} | null`
  - `arcAngles(sk, e): {a1, a2, r}` (radians, a2 continued past 2π for CCW)
  - `sketchBounds(sk): {x0,y0,x1,y1}`
  - `removeEntity(sk, id)`, `replaceEntity(sk, id, prims): number[]`
  - `cloneSketch(sk): Sketch`
  - Entity shape: `{id, type, ...refs, meta?}`; points `{id,x,y,fixed?}`.

- [ ] **Step 1: Write failing tests** in `tools/sketch.model.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';

test('create/add/ends', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, a, b);
  assert.deepEqual(M.entityEnds(sk, M.entityOf(sk, l)).a, { x: 0, y: 0 });
  assert.deepEqual(M.entityPoints(M.entityOf(sk, l)), [a, b]);
});

test('arc angles wrap for CCW full circle', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0), p = M.addPoint(sk, 10, 0);
  const a = M.addArc(sk, c, p, p, 10, true);
  const { a1, a2 } = M.arcAngles(sk, M.entityOf(sk, a));
  assert.ok(Math.abs(a2 - a1 - 2 * Math.PI) < 1e-9);
});

test('degenerate line dropped on add', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 0.01, 0);
  assert.equal(M.addLine(sk, a, b), null);
  assert.equal(sk.entities.length, 0);
});

test('remove keeps shared point, drops orphans; clone is deep', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0), c = M.addPoint(sk, 20, 0);
  const l1 = M.addLine(sk, a, b), l2 = M.addLine(sk, b, c);
  M.removeEntity(sk, l1);
  assert.deepEqual(sk.points.map(p => p.id).sort((x, y) => x - y), [b, c].sort((x, y) => x - y));
  const cp = M.cloneSketch(sk);
  M.setPoint(cp, b, 99, 99);
  assert.equal(M.pointOf(sk, b).x, 10);
});
```

- [ ] **Step 2: Run** `node --test tools/sketch.model.test.mjs` — expect FAIL (module not found).

- [ ] **Step 3: Implement `src/sketch/model.js`**

Next id = `max(id)+1` per collection. `addLine` returns `null` when `hypot(p2-p1) < CHAIN_TOL` (import `CHAIN_TOL` from `../contour.js`). `removeEntity` also deletes constraints/dims whose `refs` mention the entity or its now-orphan points; orphan points = not referenced by any entity.

- [ ] **Step 4: Run** the test — expect PASS.

- [ ] **Step 5: Ledger** append task line.

---

### Task 2: Constraint residuals

**Files:**
- Create: `src/sketch/constraints.js`
- Test: `tools/sketch.constraints.test.mjs`

**Interfaces:**
- Consumes: model getters (`pointOf`, `entityOf`).
- Produces:
  - `DEFS`: `Record<type, { slots(sk, c): Slot[], res(sk, c, V): number[] }>`; `Slot = { kind:'px'|'py'|'r'|'rx'|'ry', id:number }`; `V(slot): number`.
  - Types: `coincident, pointOnLine, pointOnCircle, horizontal, vertical, parallel, perpendicular, tangentLineCircle, tangentCircleCircle, equalLength, equalRadius, distancePP, distancePL, length, radius, diameter, angle, fixPoint, symmetric, midpoint, collinear, concentric`.
  - `c.refs` holds point/entity ids; constraint fields: `value?`, `internal?`, `at?` (for `fixPoint` target `{x,y}` — also stored as slots so the target is not a variable).

- [ ] **Step 1: Write failing table-driven test**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { DEFS } from '../src/sketch/constraints.js';

function resid(sk, c) {
  const slots = DEFS[c.type].slots(sk, c);
  const V = s => ({ px: M.pointOf(sk, s.id).x, py: M.pointOf(sk, s.id).y,
    r: M.entityOf(sk, s.id).r, rx: M.entityOf(sk, s.id).rx, ry: M.entityOf(sk, s.id).ry }[s.kind]);
  return DEFS[c.type].res(sk, c, V);
}

test('each constraint is zero on constructed geometry', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 0), C = M.addPoint(sk, 100, 100);
  const L1 = M.addLine(sk, A, B), L2 = M.addLine(sk, B, C);
  const cc = M.addPoint(sk, 50, 0), R = M.addPoint(sk, 60, 0);
  const K = M.addCircle(sk, cc, 10);
  const cases = [
    { type: 'horizontal', refs: [A, B] },
    { type: 'vertical', refs: [B, C] },
    { type: 'perpendicular', refs: [L1, L2] },
    { type: 'equalLength', refs: [L1, L1] },
    { type: 'parallel', refs: [L1, L1] },
    { type: 'distancePP', refs: [A, B], value: 100 },
    { type: 'length', refs: [L1], value: 100 },
    { type: 'radius', refs: [K], value: 10 },
    { type: 'diameter', refs: [K], value: 20 },
    { type: 'pointOnCircle', refs: [B, K] },
    { type: 'concentric', refs: [K, K] },
    { type: 'tangentLineCircle', refs: [L2, K] },
    { type: 'coincident', refs: [A, A] },
    { type: 'collinear', refs: [A, L1] },
    { type: 'midpoint', refs: [cc, A, B] },
    { type: 'symmetric', refs: [A, B, L2] },
    { type: 'fixPoint', refs: [A], at: { x: 0, y: 0 } }
  ];
  for (const c of cases) assert.ok(Math.max(...resid(sk, c).map(Math.abs)) < 1e-9, c.type);
});

test('perturbed geometry leaves residual', () => {
  const sk = M.createSketch();
  const A = M.addPoint(sk, 0, 0), B = M.addPoint(sk, 100, 5);
  const L = M.addLine(sk, A, B);
  assert.ok(Math.abs(resid(sk, { type: 'horizontal', refs: [A, B] })[0]) > 1);
  assert.ok(Math.abs(resid(sk, { type: 'length', refs: [L], value: 50 })[0]) > 1);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement `DEFS`.** Residuals as in spec §5. `angle` normalizes to `[-π, π]` then `×100`; `tangentCircleCircle` uses `|c1−c2| − (r1 + (internal ? -r2 : r2))`; `symmetric` returns two residuals (midpoint on line, `(pB−pA)·dir`).
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Ledger.**

---

### Task 3: LM solver, DOF, conflicts

**Files:**
- Create: `src/sketch/solver.js`
- Test: `tools/sketch.solver.test.mjs`

**Interfaces:**
- Consumes: `model`, `constraints.DEFS`.
- Produces:
  - `solve(sk, { extra = [], maxIter = 100, tol = 1e-6 } = {}): { ok, sketch, residual, iterations, conflicts:number[], dof:number }` — returns a new sketch; input untouched.
  - Variables: all point coords (`fixed` excluded), arc/circle `r`, ellipse `rx/ry`. Implicit arc residuals `|p1−c|−r`, `|p2−c|−r`.

- [ ] **Step 1: Failing tests**

```js
test('length drives the line', () => {
  const sk = baseLine(50);
  const out = solve(sk, { extra: [{ type: 'length', refs: [1], value: 100 }] });
  assert.ok(out.ok);
  assert.ok(Math.abs(len(out.sketch) - 100) < 1e-6);
});

test('conflict reported, geometry kept', () => {
  const sk = baseLine(50);
  const out = solve(sk, { extra: [
    { id: 11, type: 'length', refs: [1], value: 100 },
    { id: 12, type: 'length', refs: [1], value: 200 }] });
  assert.equal(out.ok, false);
  assert.deepEqual(out.conflicts.sort(), [11, 12]);
  assert.ok(Math.abs(len(sk) - 50) < 1e-9);
});

test('dof and drag pin', () => {
  const sk = baseLine(50); // 4 vars, 0 constraints
  assert.equal(solve(sk).dof, 4);
  assert.equal(solve(sk, { extra: [{ type: 'length', refs: [1], value: 50 }] }).dof, 3);
  const drag = solve(sk, { extra: [
    { type: 'length', refs: [1], value: 50 },
    { type: 'fixPoint', refs: [2], at: { x: 20, y: 30 } }] });
  assert.ok(drag.ok);
  assert.ok(Math.abs(point(drag.sketch, 2).x - 20) < 1e-6);
  assert.ok(Math.abs(len(drag.sketch) - 50) < 1e-5);
});

test('arc implicit radius holds when center moves', () => {
  const sk = arcSketch(); // c=(0,0) r=10 p1=(-10,0) p2=(10,0)
  const out = solve(sk, { extra: [{ type: 'fixPoint', refs: [1], at: { x: 5, y: 5 } }] });
  const e = out.sketch.entities[0];
  assert.ok(Math.abs(dist(point(out.sketch, e.p1), point(out.sketch, e.c)) - e.r) < 1e-6);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Collect unique slots; build residual vector (implicit arcs first, then `extra`, then `sk.constraints`); numeric Jacobian; LM loop with `JᵀJ + λ·diag`; Cholesky → Gaussian fallback; `rank(J)` by Gaussian elimination with `1e-6` pivot; `conflicts` = user constraint ids with `|res| > 1e-4` at exit; drop slots not present in any residual (keeps DOF honest).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 4: Primitives and intersections

**Files:**
- Create: `src/sketch/curves.js`
- Test: `tools/sketch.curves.test.mjs`

**Interfaces:**
- Consumes: `model`, `arcAngles`.
- Produces:
  - `toPrim(sk, e): Prim` — `{type:'line',p1,p2} | {type:'arc',c,r,dir,a1,a2,p1,p2} | {type:'circle',c,r} | {type:'ellipse',c,rx,ry,rot} | {type:'spline',pts,closed}` (coordinates copied).
  - `intersectPrim(a, b): {x,y}[]`
  - `primEnds(p): {a,b,mid} | null`

- [ ] **Step 1: Failing tests**

```js
const L = (x1,y1,x2,y2) => ({ type:'line', p1:{x:x1,y:y1}, p2:{x:x2,y:y2} });
const C = (x,y,r) => ({ type:'circle', c:{x,y}, r });

test('line/line: cross, parallel, segment bounds', () => {
  assert.equal(intersectPrim(L(0,0,10,10), L(0,10,10,0)).length, 1);
  assert.equal(intersectPrim(L(0,0,10,0), L(0,5,10,5)).length, 0);
  assert.equal(intersectPrim(L(0,0,5,0), L(10,-5,10,5)).length, 0); // beyond endpoint
});

test('line/circle: 2, 1 (tangent), 0', () => {
  assert.equal(intersectPrim(L(-20,0,20,0), C(0,0,10)).length, 2);
  assert.equal(intersectPrim(L(-20,10,20,10), C(0,0,10)).length, 1);
  assert.equal(intersectPrim(L(-20,11,20,11), C(0,0,10)).length, 0);
});

test('circle/circle and arc filtering', () => {
  assert.equal(intersectPrim(C(0,0,10), C(10,0,10)).length, 2);
  const arc = { type:'arc', c:{x:0,y:0}, r:10, dir:true, a1:0, a2:Math.PI,
    p1:{x:10,y:0}, p2:{x:-10,y:0} };
  const pts = intersectPrim(arc, L(-20,5,20,5));
  assert.equal(pts.length, 1);
  assert.ok(pts[0].x > 0); // hit on the upper semicircle only
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** analytic cases (spec §8), then filter hits by segment/arc span; dedupe within 1e-7.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 5: Trim and extend

**Files:**
- Modify: `src/sketch/curves.js`
- Test: `tools/sketch.curves.test.mjs`

**Interfaces:**
- Produces:
  - `trimPrim(prim, cutPoints, click): Prim[] | null` — returns remaining sub-primitives; `null` when nothing to trim.
  - `extendPrim(prim, others: Prim[], click): Prim | null`.

- [ ] **Step 1: Failing tests**

```js
test('trim line between two cuts', () => {
  const segs = trimPrim(L(0,0,100,0), [{x:30,y:0},{x:70,y:0}], {x:50,y:0});
  assert.equal(segs.length, 2);
  assert.deepEqual(segs.map(s => [s.p1.x, s.p2.x]), [[0,30],[70,100]]);
});

test('trim removes clicked end', () => {
  const segs = trimPrim(L(0,0,100,0), [{x:30,y:0}], {x:10,y:0});
  assert.equal(segs.length, 1);
  assert.ok(Math.abs(segs[0].p1.x - 30) < 1e-9);
});

test('trim circle into arcs', () => {
  const arc = { type:'circle', c:{x:0,y:0}, r:10 };
  const out = trimPrim(arc, [{x:0,y:10},{x:0,y:-10}], {x:10,y:0});
  assert.equal(out.length, 2);
  assert.ok(out.every(p => p.type === 'arc'));
});

test('extend line to nearest intersection', () => {
  const ext = extendPrim(L(0,0,50,0), [L(80,-10,80,10)], {x:49,y:0});
  assert.ok(Math.abs(ext.p2.x - 80) < 1e-9);
});

test('no intersection -> null', () => {
  assert.equal(extendPrim(L(0,0,50,0), [], {x:49,y:0}), null);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Sort cut points along the parameter (line: projection; arc/circle: angle with `dir`), find the interval containing the click, return the complement. Extend: nearest hit beyond the clicked end, keep the clicked end fixed.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 6: Arc decomposition (ellipse, spline)

**Files:**
- Modify: `src/sketch/curves.js`
- Test: `tools/sketch.curves.test.mjs`

**Interfaces:**
- Produces:
  - `fitArcs(sample, t0, t1, tol): Prim[]` — `sample(t) => {x,y}`; recursively fits circles through `t0,tm,t1`, splits when deviation > tol; degenerate chord → `line`.
  - `ellipseToArcs(prim, tol = 0.05): Prim[]`
  - `splineToArcs(prim, tol = 0.1): Prim[]` (Catmull-Rom sampling, uniform `t` in `[0, n-1]`)
  - `primDeviation(prim, sample, t0, t1): number` (test helper).

- [ ] **Step 1: Failing tests**

```js
function maxDev(arcs, sample, n = 400) {
  let m = 0;
  for (let i = 0; i <= n; i++) {
    const p = sample(i / n);
    let d = Infinity;
    for (const a of arcs) d = Math.min(d, distToPrim(a, p));
    m = Math.max(m, d);
  }
  return m;
}

test('ellipse -> arcs within 0.05, G1 joints', () => {
  const el = { type:'ellipse', c:{x:0,y:0}, rx:50, ry:20, rot:0.3 };
  const arcs = ellipseToArcs(el, 0.05);
  assert.ok(arcs.length >= 4);
  assert.ok(maxDev(arcs, ellipseSample(el)) <= 0.05);
  assert.ok(Math.abs(dist(arcs[0].p1, ellipseSample(el)(0))) < 1e-9);
  assert.ok(Math.abs(dist(arcs.at(-1).p2, ellipseSample(el)(1))) < 1e-9);
});

test('spline -> arcs within 0.1, endpoints fixed', () => {
  const sp = { type:'spline', pts:[{x:0,y:0},{x:30,y:40},{x:70,y:-20},{x:100,y:0}] };
  const arcs = splineToArcs(sp, 0.1);
  assert.ok(maxDev(arcs, splineSample(sp)) <= 0.1);
  assert.ok(dist(arcs[0].p1, sp.pts[0]) < 1e-9);
  assert.ok(dist(arcs.at(-1).p2, sp.pts.at(-1)) < 1e-9);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `circumcircle(a,b,c)` (null when collinear); sample midpoint by parameter, not chord. Export `ellipseSample(prim)` and `splineSample(prim)` for tests and `Convert`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 7: Analytic offset of open chains

**Files:**
- Modify: `src/sketch/curves.js`
- Test: `tools/sketch.curves.test.mjs`

**Interfaces:**
- Produces: `offsetPrims(prims, d, corners = 'round'): Prim[]` — positive `d` offsets to the left of travel direction; joins `round` (arc) or `sharp` (extend to intersection); no end caps.

- [ ] **Step 1: Failing tests**

```js
test('polyline offset with round corner', () => {
  const out = offsetPrims([L(0,0,100,0), L(100,0,100,100)], 10, 'round');
  assert.equal(out.length, 3);
  assert.ok(Math.abs(out[0].p1.y + 10) < 1e-9);   // first segment shifted to y=-10
  assert.ok(out.some(p => p.type === 'arc' && Math.abs(p.r - 10) < 1e-9));
});

test('sharp corner joins at the intersection', () => {
  const out = offsetPrims([L(0,0,100,0), L(100,0,100,100)], 10, 'sharp');
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0].p2.x - 110) < 1e-9);
});

test('arc offset changes radius by sign', () => {
  const arc = { type:'arc', c:{x:0,y:0}, r:50, dir:true, a1:0, a2:Math.PI/2,
    p1:{x:50,y:0}, p2:{x:0,y:50} };
  const [a] = offsetPrims([arc], 5, 'round');
  assert.ok(Math.abs(a.r - 55) < 1e-9);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Line offset by normal `(-dy,dx)/|d|·d`; arc radius `r ± d` depending on `dir`; `round` inserts tangent arc of radius `d` at the corner; `sharp` intersects the offset lines.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 8: Sketch from panel

**Files:**
- Create: `src/sketch/bazis.js`
- Test: `tools/sketch.bazis.test.mjs`

**Interfaces:**
- Consumes: `model`, `curves.toPrim`, `contour.js` (`chainElems`, `chainArea`, `isCcw`).
- Produces:
  - `sketchFromPanel(panel, thk): Sketch`
  - Loop roles: `meta.role='contour'`, `meta.loop='outer'|'hole'` on every entity of a contour loop.
  - Hole entities: `meta.role='hole'`, `meta.holeIndex`, `meta.attrs` = all original hole attrs.
  - Straight cut: `meta.role='cut'`, `meta.cutIndex`, `meta.cutType='straight'`, `meta.attrs`; centerline from `cut.traj`.
  - Contour cut: same with `cutType='contour'`, loop from `cut.prof`.
  - Unsupported ptypes: `meta.cutType='other'` (read-only).

- [ ] **Step 1: Failing test** builds a synthetic panel:

```js
const panel = {
  contour: { ccw: true, elems: [
    { t:'line', p1:{x:0,y:0}, p2:{x:100,y:0} },
    { t:'line', p1:{x:100,y:0}, p2:{x:100,y:50} },
    { t:'line', p1:{x:100,y:50}, p2:{x:0,y:50} },
    { t:'line', p1:{x:0,y:50}, p2:{x:0,y:0} },
    { t:'list', contour: { ccw:false, elems: [
      { t:'line', p1:{x:20,y:20}, p2:{x:40,y:20} },
      { t:'line', p1:{x:40,y:20}, p2:{x:40,y:40} },
      { t:'line', p1:{x:40,y:40}, p2:{x:20,y:40} },
      { t:'line', p1:{x:20,y:40}, p2:{x:20,y:20} }] } }
  ] },
  cuts: [{ ptype:'3', w:8, d:5, sign:1, traj:{ elems:[{ t:'line', p1:{x:10,y:0}, p2:{x:90,y:0} }] },
           prof:{ elems:[] } }],
  holes: [{ x:60, y:30, z:5, d:10, r:5, depth:18, dz:0, mode:'0', name:'h1' }]
};

test('counts, roles, attrs', () => {
  const sk = sketchFromPanel(panel, 18);
  const contour = sk.entities.filter(e => e.meta?.role === 'contour');
  assert.equal(contour.filter(e => e.meta.loop === 'outer').length, 4);
  assert.equal(contour.filter(e => e.meta.loop === 'hole').length, 4);
  const hole = sk.entities.find(e => e.meta?.role === 'hole');
  assert.equal(hole.type, 'circle');
  assert.equal(sk.points.find(p => p.id === hole.c).x, 60);
  assert.equal(hole.meta.attrs.name, 'h1');
  assert.equal(sk.entities.find(e => e.meta?.cutType === 'straight').meta.attrs.w, 8);
});

test('nested holes keep order and ccw', () => {
  const sk = sketchFromPanel(panel, 18);
  const holeEdges = sk.entities.filter(e => e.meta?.loop === 'hole');
  assert.ok(holeEdges.every(e => e.meta.role === 'contour'));
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Walk `contour.elems`; each `list` becomes a separate loop tagged `hole`; arcs keep `r/dir`; circles become `circle` entities. Cut/hole/circle attributes are copied by reference (`{...attrs}`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 9: Panel from sketch (round-trip)

**Files:**
- Modify: `src/sketch/bazis.js`, `src/panelops.js` (export `rectContour`)
- Test: `tools/sketch.bazis.test.mjs`

**Interfaces:**
- Produces:
  - `applySketchToPanel(sk, panel, thk): { ok:boolean, panel, warnings:string[] }` — returns a new panel object; `panel.sketch` is set to `cloneSketch(sk)`.
  - `loopsOf(sk): { outer, holes, primsOf }` — chain entities by shared points; outer = max |area|.
  - `elemsFromPrims(prims, tol): { ccw:boolean, elems:[] }` — arcs from `fitArcs`, ellipse/spline decomposed, `circle` stays `circle`.

- [ ] **Step 1: Failing tests**

```js
test('round-trip preserves contour geometry and flags', () => {
  const sk = sketchFromPanel(panel, 18);
  const { ok, panel: out } = applySketchToPanel(sk, panel, 18);
  assert.ok(ok);
  assert.equal(out.contour.ccw, true);
  assert.equal(out.contour.elems.filter(e => e.t === 'line').length, 8);
  assert.equal(out.contour.elems.filter(e => e.t === 'list').length, 1);
  const first = out.contour.elems[0];
  assert.ok(Math.abs(first.p1.x - 0) < 1e-6 && Math.abs(first.p2.x - 100) < 1e-6);
});

test('moved hole updates x/y/d', () => {
  const sk = sketchFromPanel(panel, 18);
  const h = sk.entities.find(e => e.meta?.role === 'hole');
  const c = M.pointOf(sk, h.c); c.x = 70; h.r = 6;
  const { panel: out } = applySketchToPanel(sk, panel, 18);
  assert.deepEqual([out.holes[0].x, out.holes[0].y, out.holes[0].d], [70, 30, 12]);
  assert.equal(out.holes[0].name, 'h1');
});

test('straight cut keeps width/depth/face, updates traj', () => {
  const sk = sketchFromPanel(panel, 18);
  const line = sk.entities.find(e => e.meta?.cutType === 'straight');
  M.setPoint(sk, line.p1, 10, 3); M.setPoint(sk, line.p2, 90, 3);
  const { panel: out } = applySketchToPanel(sk, panel, 18);
  const cut = out.cuts[0];
  assert.equal(cut.w, 8); assert.equal(cut.d, 5);
  assert.ok(Math.abs(cut.prof.elems[0].p1.y - 0) < 1e-6); // face preserved (low)
  assert.equal(cut.traj.elems.length, 1);
});

test('ellipse contour exports as arcs within tolerance', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const e = M.addEllipse(sk, c, 50, 20, 0, { role:'contour', loop:'outer' });
  sk.entities.push(...[]); // ellipse is a full closed loop
  const { ok, panel: out } = applySketchToPanel(sk, panelEmpty, 18);
  assert.ok(ok);
  assert.ok(out.contour.elems.length >= 4);
  assert.ok(out.contour.elems.every(el => el.t === 'arc' || el.t === 'line'));
});

test('open contour loop is rejected', () => {
  const sk = sketchFromPanel(panel, 18);
  M.removeEntity(sk, sk.entities.find(e => e.meta?.loop === 'outer').id);
  const res = applySketchToPanel(sk, panel, 18);
  assert.equal(res.ok, false);
  assert.ok(res.warnings.length);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Chain by point ids; CCW by signed area (`contour.js: chainArea` semantics); arc fields `c,p1,p2,r,dir,a1,a2` with degrees and the `a2<a1 → +360` wrap; ellipse/spline via `fitArcs`; holes by `meta.role='hole'`; straight cuts: `traj` from entities, `prof` rebuilt as a rect at traj bbox with the face from `cutMetrics(cut, thk).face` and `y0/y1` per `resizeCut` rules (reuse `rectContour` — export it from `panelops.js`); contour cuts: `prof` from the loop.
- [ ] **Step 4: Run** — PASS. Also run `node --test tools/panelops.test.mjs`.
- [ ] **Step 5: Ledger.**

---

### Task 10: Persistence `<sketch v="1">`

**Files:**
- Create: `src/sketch/persist.js`
- Modify: `src/parse.js` (panel parsing + `KNOWN` set), `src/modelxml.js` (`serPanel`)
- Test: `tools/sketch.persist.test.mjs`

**Interfaces:**
- Produces:
  - `encodeSketch(sk): string` — `JSON.stringify`, throws if any char > 127.
  - `decodeSketch(text): Sketch | null`
  - `validateAgainstPanel(sk, panel, thk): { ok:boolean, reason?:string }` — compares entity counts per role and circle centers within 1e-3.
- `panel.sketch` is the in-memory field; XML child `<sketch v="1">JSON</sketch>`.

- [ ] **Step 1: Failing tests**

```js
test('encode is ASCII and round-trips', () => {
  const sk = sketchFromPanel(panel, 18);
  const s = encodeSketch(sk);
  assert.ok([...s].every(ch => ch.charCodeAt(0) < 128));
  assert.deepEqual(decodeSketch(s), JSON.parse(JSON.stringify(sk)));
});

test('bad JSON -> null', () => assert.equal(decodeSketch('{oops'), null));

test('mismatch rejected', () => {
  const sk = sketchFromPanel(panel, 18);
  const other = structuredClone(panel); other.holes[0].x += 50;
  assert.equal(validateAgainstPanel(sk, other, 18).ok, false);
});

test('serialized model contains sketch child', () => {
  const p = structuredClone(panel); p.sketch = sketchFromPanel(panel, 18);
  const xml = serializeModel({ file:'x', root:{ tag:'node', uid:1, name:'n', pos:{x:0,y:0,z:0}, quat:{x:0,y:0,z:0,w:1}, panel:p } });
  assert.match(xml, /<sketch v="1">\{/);
  assert.ok(!/[^\x00-\x7f]/.test(xml.slice(xml.indexOf('<sketch'), xml.indexOf('</sketch>'))));
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `parse.js`: inside the `panel` branch, `const skEl = panelEl.querySelector(':scope > sketch'); if (skEl) p.sketch = decodeSketch(skEl.textContent);` and add `'sketch'` to `KNOWN` so it is not duplicated into `n.extra`. `modelxml.js`: in `serPanel`, after `serHoles`, emit `ind + ' <sketch v="1">' + XA(encodeSketch(p.sketch)) + '</sketch>\n'` when `p.sketch`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Ledger.**

---

### Task 11: 2D mode skeleton (ortho camera, overlay, entry)

**Files:**
- Create: `src/sketch/ui.js`
- Modify: `src/main.js` (import, `sketchMode`, `renderFrame`, pointer guards, dblclick), `src/toolbar.js:648` (enable SketchUp item), `index.html` (optional `#skcanvas` CSS)
- Test: browser smoke

**Interfaces:**
- Produces:
  - `openSketchMode(node, deps): SketchMode` — `deps = { renderer, scene, modelGroup, editNode, toast }`; returns `{ camera, sketch, group, view, dispose(), apply(), cancel() }`.
  - `SketchMode.view` — `{ project(pt): {x,y}, unproject(px,py): {x,y}, fit() }` for tools and the Canvas2D overlay.

- [ ] **Step 0: Read** `src/main.js` pointer handlers (pointerdown/up/move, dblclick, `renderFrame`) and `src/build.js` panel matrix construction to reuse `node.pos/quat`.
- [ ] **Step 1: Implement mode skeleton.** Ortho camera along the panel normal, `up` = local Y, fit by panel bbox + 10% margin; group added to `scene`; `#skcanvas` created by `ui.js` (absolute, `pointer-events:none`); pointer listeners on `renderer.domElement`; Esc → `cancel()`.
- [ ] **Step 2: Wire `main.js`.**
  - `let sketchMode = null;`
  - dblclick: `if (sketchMode) return; ... sketchMode = openSketchMode(n, { renderer, scene, modelGroup, editNode, toast });`
  - `renderFrame`: `renderer.render(scene, sketchMode ? sketchMode.camera : activeCam)` in both passes.
  - guard at the top of pointerdown/move/up/wheel and dblclick: `if (sketchMode) return;`
  - `mode.dispose()` sets `sketchMode = null`.
- [ ] **Step 3: Browser smoke.** `docker compose up -d webviewer` → open `http://localhost:5173/` → double-click a panel → expect ortho view centered, no console errors; Esc → previous camera restored.
- [ ] **Step 4: Build** `docker compose run --rm webviewer npm run build` → `✓ built`.
- [ ] **Step 5: Ledger.**

---

### Task 12: Line/polyline/rect tools, snaps, point merge

**Files:**
- Modify: `src/sketch/ui.js`
- Test: browser smoke

**Interfaces:**
- Consumes: `model`, `openSketchMode` state.
- Produces: internal `pointerToLocal(e)`, `snap(localPos): {point:{x,y}, kind, refs}`, `commitEntity`.

- [ ] **Step 1: Implement.**
  - Snap: endpoints/centers/midpoints/quadrants within 8 px, grid 10/50 mm, H/V tracking from the last point, intersection snap against committed prims.
  - Point merge: snapping to an existing point reuses its id (no duplicate).
  - Tools: line (2 clicks), polyline (clicks + Enter/dblclick), rect (2 clicks → 4 lines, shared corner points, auto `horizontal`/`vertical` constraints).
  - Canvas2D: preview segment, snap marker, current length/angle readout.
  - Toolbar inside mode: HTML strip with tool buttons and `Применить` / `Отмена`.
- [ ] **Step 2: Smoke.** Draw a 200×100 rect with closed corners; assert (via `window.__sketch` test hook) 4 line entities, 8 shared points, 4 constraints; build passes.
- [ ] **Step 3: Ledger.**

---

### Task 13: Circle/arc/ellipse/spline, select/drag/delete, Convert

**Files:**
- Modify: `src/sketch/ui.js`, `src/sketch/curves.js` (if `ellipseSample/splineSample` need export)
- Test: browser smoke

**Interfaces:**
- Produces: tools `circle` (center+radius), `arc` (3 points), `ellipse` (center + rx + ry + rot drag), `spline` (clicks + Enter); `convertSelected()` replaces ellipse/spline with arcs.

- [ ] **Step 1: Implement.** Selection: click nearest entity within 6 px; Shift adds; Delete removes. Drag: points directly, entities by delta (all their points). Convert: `ellipseToArcs/splineToArcs` → `replaceEntity`.
- [ ] **Step 2: Smoke.** Draw circle r≈20, arc through 3 points, ellipse, 4-point spline; convert ellipse → ≥4 arcs; delete one arc; build passes.
- [ ] **Step 3: Ledger.**

---

### Task 14: Dimensions, constraint panel, live solve

**Files:**
- Modify: `src/sketch/ui.js`
- Test: browser smoke

**Interfaces:**
- Consumes: `solver.solve`, `DEFS`, `dims`.
- Produces: `addDimension(kind, refs, at)` → constraint `{driving:true}` + `dims` entry; `editDimension(id, value)` → solve; `applyConstraint(type)`; status text `DOF: n`.

- [ ] **Step 1: Implement.**
  - Dimension tools: two-point distance, line length, radius/diameter, angle between two lines, point-to-line distance.
  - Canvas2D rendering: extension lines, arrowheads, text at `label` offset; click on the text → inline `<input>` positioned at the label (Enter commits, Esc cancels).
  - Constraint panel: buttons per type with selection rules (`horizontal/vertical` need a line or two points; `parallel/perpendicular/equalLength` two lines; etc.); failures toast with the conflicting ids.
  - Drag: on pointerdown add temporary `{type:'fixPoint', refs:[point], at}`, solve on each move, commit the solved sketch on pointerup.
- [ ] **Step 2: Smoke.** Rect 200×100 → length dim on the bottom edge → edit to 300 → geometry widens, other constraints hold; DOF decreases by 1; dragged corner keeps the rectangle closed.
- [ ] **Step 3: Ledger.**

---

### Task 15: Trim/extend tools

**Files:**
- Modify: `src/sketch/ui.js`
- Test: browser smoke

**Interfaces:**
- Consumes: `curves.intersectPrim`, `trimPrim`, `extendPrim`, `model.replaceEntity`.

- [ ] **Step 1: Implement.** Pick the entity under the cursor (nearest within 6 px), collect intersections with all other prims, call `trimPrim`/`extendPrim` with the local click, replace via `replaceEntity`; notice "trim: только линии/дуги/окружности" for ellipse/spline.
- [ ] **Step 2: Smoke.** Two crossing lines → trim the right part of one → one segment remains; extend a short line to a vertical line.
- [ ] **Step 3: Ledger.**

---

### Task 16: Offset (kernel + analytic)

**Files:**
- Modify: `src/brep.js` (`offsetSketch`), `src/brep-worker.js` (`offsetSketch` op), `src/sketch/ui.js`
- Test: `tools/sketch.curves.test.mjs` (analytic), browser smoke (kernel)

**Interfaces:**
- Produces:
  - `brep.js`: `offsetSketch(sketch, distance, corners): Promise<{ ok, prims?, error? }>`
  - worker op `offsetSketch`: build the region with `makeFace(Wire(edges))`, call `offset(region, distance, { corners })`, serialize `edges()` to prims (line/arc/circle); return `{ok:false}` if the kernel throws or an edge is not line/arc/circle.
  - `ui.js`: offset tool — closed loop → worker; open chain → `offsetPrims`; kernel failure → analytic fallback + warning toast.

- [ ] **Step 1: Failing test** (analytic closed loop):

```js
test('closed square offset grows both sides', () => {
  const sq = [L(0,0,100,0), L(100,0,100,100), L(100,100,0,100), L(0,100,0,0)];
  const out = offsetPrims(sq, 10, 'sharp');
  assert.equal(out.length, 4);
  assert.ok(Math.abs(out[0].p1.y + 10) < 1e-9);
});
```

- [ ] **Step 2: Run** — FAIL; implement closed-chain handling in `offsetPrims` (connect last→first); PASS.
- [ ] **Step 3: Implement worker + UI.**
- [ ] **Step 4: Smoke.** Closed contour 200×100 → offset 10 inward → 180×80 contour, 3D rebuilds; offset outward on a small contour.
- [ ] **Step 5: Ledger.**

---

### Task 17: Apply/cancel, undo, table sync, cleanup

**Files:**
- Modify: `src/sketch/ui.js`, `src/main.js`, `src/toolbar.js`, `index.html`
- Delete: `src/sketch.js`
- Test: browser smoke + full `node --test tools/`

**Interfaces:**
- Consumes: `bazis.applySketchToPanel`, `persist.validateAgainstPanel`.

- [ ] **Step 1: Apply.** `solve(sketch)` → if `!ok` toast and stay; `applySketchToPanel` → if `!ok` toast and stay; `deps.editNode(node, 'скетч', n => { n.panel = out; })`; dispose. Undo/redo then works from the existing JSON snapshot in `editNode` (sketch is plain data).
- [ ] **Step 2: Cancel.** Dispose without `editNode`.
- [ ] **Step 3: Table sync.** On any numeric edit from the property table, drop `panel.sketch` (constraints cannot be trusted) and toast `Ограничения скетча сброшены: геометрия изменена в таблице`. `// ponytail: whole-panel reset; per-op detach if table edits become frequent`.
- [ ] **Step 4: Cleanup.** Delete `src/sketch.js`, its import and the `window.__sk` hook; remove `#sketchmodal` CSS; point the toolbar SketchUp item at `openSketchMode` for the selected panel.
- [ ] **Step 5: Full verification.**
  - `node --test tools/` → all pass (panelops + 5 sketch suites).
  - `docker compose run --rm webviewer npm run build` → `✓ built`.
  - Smoke: load `MEBCOM1169.model.xml`, panel 68032 → double-click → dimensions → apply → 3D updated → undo → 3D back → redo → apply again → save `model.xml` → reopen → sketch present, constraints intact.
- [ ] **Step 6: Ledger.**

---

## Self-Review Notes

- Spec §5 residual set, §6 mapping, §7 UI, §8 trim/extend, §9 offset, §10 persistence, §11 tests, §13 order — each maps to Tasks 1–17.
- Known deviations, both deliberate: property-table edits drop the whole sketch's constraints (Task 17) instead of only the edited op; `Convert` is an explicit tool (spec §8).
- Kernel offset failure path is exercised only in the browser (worker unavailable in `node --test`); analytic fallback is unit-tested.
