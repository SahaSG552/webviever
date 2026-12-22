/**
 * Регрессионные тесты entity-ghost превью — закрытие gap 2D-аудита P0-3 #4
 * (docs/agents/2d-tool-audit.md): полноценный фантом результата ДО клика для
 * entity-инструментов, у которых state.tmp хранит НЕ точки, а сущности/стороны:
 *  • auxParallel/auxNormal/bisector — state.tmp = [entity] (ui/geomtools.js);
 *  • circle2tan — state.tmp = [{lineId,a,b}, …] (ui/drawtools.js).
 *
 * Слои:
 *  • construct.js — чистые auxThrough/bisectorLines — ОДИН источник геометрии
 *    для commit (parallelLines/normalLine/bisectors) и фантома (проверяем
 *    согласованность ghost ↔ committed xline);
 *  • ui/entitypreview.js — entityToolGhost (чистая функция, ничего в sk не пишет);
 *  • ui/pointer.js move() — интеграция: state.previewPolys/previewShape заполнены,
 *    без NaN; click/commit behavior не меняется.
 *
 * Сохранение: point-based preview (line / circle3pt) не меняется (control-тесты);
 * circle3tan не дублируется — у него свой оверлей (state.tan3 → overlays.js).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  lineOf, auxThrough, bisectorLines,
  parallelLines, normalLine, bisectors,
} from '../src/sketch/construct.js';
import { entityToolGhost } from '../src/sketch/ui/entitypreview.js';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import { circumcircle3 } from '../src/geom/arc3.js';

/* ===================== помощники ===================== */

/** Скетч с двумя перпендикулярными прямыми: ось X (l1) и ось Y (l2), пересекаются в (0,0). */
function skWithCross() {
  const sk = M.createSketch();
  const p = (x, y) => M.addPoint(sk, x, y);
  const l1 = M.addLine(sk, p(0, 0), p(100, 0), { loop: 0 });
  const l2 = M.addLine(sk, p(0, 0), p(0, 100), { loop: 0 });
  return { sk, l1: M.entityOf(sk, l1), l2: M.entityOf(sk, l2) };
}

/** Сторона для circle2tan/circle3tan (result lineOf из ui.js): {lineId,a,b}. */
const sideOf = (sk, e) => {
  const a = M.pointOf(sk, e.p1), b = M.pointOf(sk, e.p2);
  return { lineId: e.id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
};

const isPoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Рекурсивно: ни одна координата не NaN/undefined/бесконечность. */
function assertNoNaN(v, path, label) {
  if (v == null) return;
  if (Array.isArray(v)) { v.forEach((x, i) => assertNoNaN(x, `${path}[${i}]`, label)); return; }
  if (typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      if (k === 'x' || k === 'y' || k === 'r' || k === 'rx' || k === 'ry') {
        assert.ok(typeof val === 'number' && Number.isFinite(val),
          `${label}: ${path}.${k} = ${val}`);
      } else assertNoNaN(val, `${path}.${k}`, label);
    }
  }
}

function assertGhostValid(g, label) {
  assertNoNaN(g && g.polys, 'polys', label);
  assertNoNaN(g && g.shape, 'shape', label);
  for (const poly of (g && g.polys) || []) {
    for (const p of poly) assert.ok(isPoint(p), `${label}: polys entry не точка: ${JSON.stringify(p)}`);
  }
}

/** Harness pointer.js move() с живым скетчом (entity tmp доходит до entity-ghost ветки).
 *  pickEntityResult фиксируется при создании handlers (deps деструктурируются по ссылке).
 *  paramValueOf ключ-evный: 'L' — поле расстояния auxParallel (dist), иначе поле R circle2tan. */
function makeMoveHarness({ pickEntityResult = null, paramValue = '10', dist = null, cross = null } = {}) {
  const { sk, l1, l2 } = cross || skWithCross();
  const state = {
    pan: null, drag: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
    sel: new Set(), rubber: null, cutState: null, trim: null,
    moveState: null, mod: null, split2: null, fillet: null, offset: null,
  };
  const deps = {
    sk: () => sk,
    state,
    localOf: () => ({ x: 30, y: 30 }),   // курсор в sketch coords
    isManipulating: () => true,
    snapPoint: p => p,
    screenOf: p => ({ x: p.x, y: p.y }),
    cmdBar: { setCursor: () => {} },
    cmd: { paramValue: () => {}, paramValueOf: key => (key === 'L' ? (dist == null ? '' : String(dist)) : paramValue) },
    draw: () => {},
    MOD_TOOLS: new Set(),
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    pickEntity: () => pickEntityResult,
    circumcircle3,
    project: p => ({ x: p.x, y: p.y }),
  };
  const handlers = createPointerHandlers(deps);
  return { state, deps, sk, l1, l2, move: handlers.move };
}

const ev = () => ({ clientX: 100, clientY: 100 });

/* ===================== construct.js: чистые/helpers ===================== */

test('auxThrough: прямая через точку параллельна/перпендикулярна линии', () => {
  const { sk, l1 } = skWithCross();
  const l = lineOf(sk, l1);                       // d = (1,0)
  const par = auxThrough(l, { x: 50, y: 30 });
  assert.deepEqual(par.p, { x: 50, y: 30 });
  assert.ok(Math.abs(par.d.x - 1) < 1e-9 && Math.abs(par.d.y) < 1e-9, 'параллельна');
  const nor = auxThrough(l, { x: 50, y: 30 }, true);
  assert.ok(Math.abs(nor.d.x) < 1e-9 && Math.abs(Math.abs(nor.d.y) - 1) < 1e-9, 'перпендикулярна');
  assert.equal(auxThrough(null, { x: 0, y: 0 }), null);
  assert.equal(auxThrough(l, null), null);
});

test('bisectorLines: две перпендикулярные прямые через точку пересечения', () => {
  const { sk, l1, l2 } = skWithCross();
  const lines = bisectorLines(lineOf(sk, l1), lineOf(sk, l2));
  assert.equal(lines.length, 2);
  for (const g of lines) {
    assert.ok(Math.abs(g.p.x) < 1e-9 && Math.abs(g.p.y) < 1e-9, 'через вершину угла (0,0)');
    assert.ok(Math.abs(Math.hypot(g.d.x, g.d.y) - 1) < 1e-9, 'единичный вектор');
  }
  const dot = lines[0].d.x * lines[1].d.x + lines[0].d.y * lines[1].d.y;
  assert.ok(Math.abs(dot) < 1e-9, 'биссектрисы взаимно перпендикулярны');
  // параллельные линии — одна биссектриса (вектор суммы), не пусто и не NaN
  const { sk: sk2, l1: m1 } = skWithCross();
  const p2 = M.addPoint(sk2, 0, 50), p3 = M.addPoint(sk2, 100, 50);
  const m2 = M.entityOf(sk2, M.addLine(sk2, p2, p3, { loop: 0 }));
  const par = bisectorLines(lineOf(sk2, m1), lineOf(sk2, m2));
  assert.equal(par.length, 1, 'parallel lines → одна биссектриса');
  assertNoNaN(par, 'par', 'bisectorLines parallel');
});

test('ghost ↔ commit согласованы: auxThrough/bisectorLines — тот же результат, что parallelLines/normalLine/bisectors', () => {
  const { sk, l1, l2 } = skWithCross();
  const through = { x: 50, y: 30 };

  // параллельная: ghost-Прямая совпадает с построенной xline
  const ghostPar = auxThrough(lineOf(sk, l1), through);
  const [parId] = parallelLines(sk, l1, through);
  const pe = M.entityOf(sk, parId);
  const pp = M.pointOf(sk, pe.p1);
  assert.ok(Math.abs(pp.x - ghostPar.p.x) < 1e-9 && Math.abs(pp.y - ghostPar.p.y) < 1e-9,
    'xline проходит через ту же точку');
  assert.ok(Math.abs(pe.x * ghostPar.d.y - pe.y * ghostPar.d.x) < 1e-9, 'направления коллинеарны');

  // нормаль
  const ghostNor = auxThrough(lineOf(sk, l1), through, true);
  const [norId] = normalLine(sk, l1, through);
  const ne = M.entityOf(sk, norId);
  assert.ok(Math.abs(ne.x * ghostNor.d.y - ne.y * ghostNor.d.x) < 1e-9, 'нормаль коллинеарна ghost');

  // биссектрисы: направления committed xline совпадают с bisectorLines
  const ghostBis = bisectorLines(lineOf(sk, l1), lineOf(sk, l2));
  const bisIds = bisectors(sk, l1, l2);
  assert.equal(bisIds.length, ghostBis.length);
  for (const id of bisIds) {
    const e = M.entityOf(sk, id);
    const hit = ghostBis.some(g => Math.abs(e.x * g.d.y - e.y * g.d.x) < 1e-9);
    assert.ok(hit, 'каждая committed биссектриса есть среди ghost-направлений');
  }
});

/* ===================== ui/entitypreview.js: entityToolGhost ===================== */

test('entityToolGhost auxParallel: фантом — прямая через курсор параллельно элементу', () => {
  const { sk, l1 } = skWithCross();
  const cursor = { x: 50, y: 30 };
  const g = entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1], cursor });
  assert.ok(g && g.polys && g.polys.length === 1 && g.shape === null);
  assertGhostValid(g, 'auxParallel');
  const [a, b] = g.polys[0];
  assert.ok(Math.abs(a.y - 30) < 1e-9 && Math.abs(b.y - 30) < 1e-9, 'горизонтальна, через y курсора');
  assert.ok(a.x < 50 && b.x > 50, 'покрывает курсор по X');
});

test('entityToolGhost auxNormal: фантом — перпендикуляр через курсор', () => {
  const { sk, l1 } = skWithCross();
  const g = entityToolGhost({ sk, tool: 'auxNormal', variant: '', tmp: [l1], cursor: { x: 50, y: 30 } });
  assert.ok(g && g.polys && g.polys.length === 1);
  assertGhostValid(g, 'auxNormal');
  const [a, b] = g.polys[0];
  assert.ok(Math.abs(a.x - 50) < 1e-9 && Math.abs(b.x - 50) < 1e-9, 'вертикальна, через x курсора');
});

test('entityToolGhost aux*: null при недостатке данных', () => {
  const { sk, l1 } = skWithCross();
  assert.equal(entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1, l1], cursor: { x: 0, y: 0 } }), null, 'tmp.length≠1');
  assert.equal(entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [], cursor: { x: 0, y: 0 } }), null, 'пустой tmp');
  assert.equal(entityToolGhost({ sk, tool: 'auxParallel', variant: '', tmp: [l1], cursor: null }), null, 'нет курсора');
  assert.equal(entityToolGhost({ sk: null, tool: 'auxParallel', variant: '', tmp: [l1], cursor: { x: 0, y: 0 } }), null, 'нет sk');
  const bad = { id: 999, type: 'spline' };   // lineOf → null
  assert.equal(entityToolGhost({ sk, tool: 'auxNormal', variant: '', tmp: [bad], cursor: { x: 0, y: 0 } }), null, 'lineOf null');
});

test('entityToolGhost bisector: фантом — две биссектрисы, когда курсор над вторым элементом', () => {
  const { sk, l1, l2 } = skWithCross();
  const g = entityToolGhost({
    sk, tool: 'bisector', variant: '', tmp: [l1], cursor: { x: 10, y: 10 }, secondEntity: l2,
  });
  assert.ok(g && g.polys && g.polys.length === 2 && g.shape === null);
  assertGhostValid(g, 'bisector');
  // обе прямые проходят через (0,0) — середина отрезка ±d·span
  for (const [a, b] of g.polys) {
    assert.ok(Math.abs((a.x + b.x) / 2) < 1e-6 && Math.abs((a.y + b.y) / 2) < 1e-6,
      'середина отрезка = вершина угла');
  }
  // направления перпендикулярны
  const d0 = { x: g.polys[0][1].x - g.polys[0][0].x, y: g.polys[0][1].y - g.polys[0][0].y };
  const d1 = { x: g.polys[1][1].x - g.polys[1][0].x, y: g.polys[1][1].y - g.polys[1][0].y };
  const dot = (d0.x * d1.x + d0.y * d1.y) / (Math.hypot(d0.x, d0.y) * Math.hypot(d1.x, d1.y));
  assert.ok(Math.abs(dot) < 1e-9, 'биссектрисы перпендикулярны');
});

test('entityToolGhost bisector: null — второй элемент не наведён / тот же / параллельны дают 1 прямую', () => {
  const { sk, l1, l2 } = skWithCross();
  assert.equal(entityToolGhost({ sk, tool: 'bisector', variant: '', tmp: [l1], cursor: { x: 0, y: 0 } }), null, 'secondEntity null');
  assert.equal(entityToolGhost({ sk, tool: 'bisector', variant: '', tmp: [l1], cursor: { x: 0, y: 0 }, secondEntity: l1 }), null, 'тот же элемент');
  // параллельные элементы → одна биссектриса (как в commit bisectors)
  const p2 = M.addPoint(sk, 0, 50), p3 = M.addPoint(sk, 100, 50);
  const m2 = M.entityOf(sk, M.addLine(sk, p2, p3, { loop: 0 }));
  const g = entityToolGhost({ sk, tool: 'bisector', variant: '', tmp: [l1], cursor: { x: 0, y: 0 }, secondEntity: m2 });
  assert.ok(g && g.polys && g.polys.length === 1, 'parallel → одна прямая');
  assertGhostValid(g, 'bisector parallel');
});

test('entityToolGhost circle2tan: фантом — окружность, касательная к двум сторонам, курсор выбирает решение', () => {
  const { sk, l1, l2 } = skWithCross();
  const sides = [sideOf(sk, l1), sideOf(sk, l2)];
  const g = entityToolGhost({ sk, tool: 'circle', variant: 'circle2tan', tmp: sides, cursor: { x: 30, y: 30 }, radius: 20 });
  assert.ok(g && g.shape && g.shape.kind === 'circle' && g.polys === null);
  assertGhostValid(g, 'circle2tan');
  assert.ok(Math.abs(g.shape.r - 20) < 1e-9, 'радиус из поля R');
  assert.ok(Math.abs(g.shape.c.x - 20) < 1e-6 && Math.abs(g.shape.c.y - 20) < 1e-6,
    'ближайшее к курсу решение (20,20), не (-20,-20)');
  // касание: расстояние от центра до каждой стороны = r
  assert.ok(Math.abs(Math.abs(g.shape.c.y) - 20) < 1e-6, 'касается оси X');
  assert.ok(Math.abs(Math.abs(g.shape.c.x) - 20) < 1e-6, 'касается оси Y');
  // курсор по другую сторону угла — другое решение
  const g2 = entityToolGhost({ sk, tool: 'circle', variant: 'circle2tan', tmp: sides, cursor: { x: -30, y: -30 }, radius: 20 });
  assert.ok(Math.abs(g2.shape.c.x + 20) < 1e-6 && Math.abs(g2.shape.c.y + 20) < 1e-6, 'решение (-20,-20)');
});

test('entityToolGhost circle2tan: null при bad radius / одной стороне / параллельных сторонах', () => {
  const { sk, l1, l2 } = skWithCross();
  const sides = [sideOf(sk, l1), sideOf(sk, l2)];
  const base = { sk, tool: 'circle', variant: 'circle2tan', tmp: sides, cursor: { x: 30, y: 30 } };
  assert.equal(entityToolGhost({ ...base, radius: null }), null, 'radius null');
  assert.equal(entityToolGhost({ ...base, radius: 0 }), null, 'radius 0');
  assert.equal(entityToolGhost({ ...base, radius: NaN }), null, 'radius NaN');
  assert.equal(entityToolGhost({ ...base, tmp: [sides[0]] }), null, 'одна сторона');
  const p2 = M.addPoint(sk, 0, 50), p3 = M.addPoint(sk, 100, 50);
  const par = [sideOf(sk, l1), sideOf(sk, M.entityOf(sk, M.addLine(sk, p2, p3, { loop: 0 })))];
  assert.equal(entityToolGhost({ ...base, tmp: par, radius: 20 }), null, 'параллельные стороны — нет решения');
});

test('entityToolGhost: circle3tan/extend/dim не дублируются (свои оверлеи или не entity ghost)', () => {
  const { sk, l1, l2 } = skWithCross();
  const sides = [sideOf(sk, l1), sideOf(sk, l2), sideOf(sk, l1)];
  assert.equal(entityToolGhost({ sk, tool: 'circle', variant: 'circle3tan', tmp: sides, cursor: { x: 0, y: 0 }, radius: 20 }), null,
    'circle3tan — свой оверлей state.tan3');
  assert.equal(entityToolGhost({ sk, tool: 'extend', variant: '', tmp: [l1], cursor: { x: 0, y: 0 } }), null);
  assert.equal(entityToolGhost({ sk, tool: 'dim', variant: '', tmp: [l1], cursor: { x: 0, y: 0 } }), null);
});

/* ===================== ui/pointer.js move(): интеграция ===================== */

test('pointer move: auxParallel — state.previewPolys заполнен фантомом, без NaN', () => {
  const h = makeMoveHarness();
  h.state.tool = 'auxParallel';
  h.state.tmp = [h.l1];
  h.move(ev());
  assert.equal(h.state.preview, null, 'generic preview запрещён (tmp не точки)');
  assert.equal(h.state.previewShape, null);
  assert.ok(h.state.previewPolys && h.state.previewPolys.length === 1, 'entity ghost построен');
  assertGhostValid({ polys: h.state.previewPolys, shape: h.state.previewShape }, 'move auxParallel');
  const [a, b] = h.state.previewPolys[0];
  assert.ok(Math.abs(a.y - 30) < 1e-9 && Math.abs(b.y - 30) < 1e-9, 'через курсор (y=30)');
});

test('pointer move: auxNormal — фантом перпендикуляра', () => {
  const h = makeMoveHarness();
  h.state.tool = 'auxNormal';
  h.state.tmp = [h.l1];
  h.move(ev());
  assert.ok(h.state.previewPolys && h.state.previewPolys.length === 1);
  assertGhostValid({ polys: h.state.previewPolys, shape: null }, 'move auxNormal');
  const [a, b] = h.state.previewPolys[0];
  assert.ok(Math.abs(a.x - 30) < 1e-9 && Math.abs(b.x - 30) < 1e-9, 'через курсор (x=30)');
});

test('pointer move: bisector — фантом двух биссектрис по сущности под курсором', () => {
  const h = makeMoveHarness({ pickEntityResult: null });
  h.state.tool = 'bisector';
  h.state.tmp = [h.l1];
  // курсор НЕ над вторым элементом — фантома нет
  h.move(ev());
  assert.equal(h.state.previewPolys, null, 'secondEntity не наведён → фантома нет');
  // теперь курсор над вторым элементом
  const cross = skWithCross();
  const h2 = makeMoveHarness({ cross, pickEntityResult: cross.l2 });
  h2.state.tool = 'bisector';
  h2.state.tmp = [h2.l1];
  h2.move(ev());
  assert.ok(h2.state.previewPolys && h2.state.previewPolys.length === 2, 'две биссектрисы');
  assertGhostValid({ polys: h2.state.previewPolys, shape: null }, 'move bisector');
});

test('pointer move: circle2tan — фантом окружности из поля R, state.cursor обновляется (near для commit)', () => {
  const h = makeMoveHarness({ paramValue: '20' });
  h.state.tool = 'circle';
  h.state.variant = 'circle2tan';
  h.state.tmp = [sideOf(h.sk, h.l1), sideOf(h.sk, h.l2)];
  h.move(ev());
  assert.equal(h.state.previewPolys, null);
  assert.ok(h.state.previewShape && h.state.previewShape.kind === 'circle', 'ghost-окружность');
  assertGhostValid({ polys: null, shape: h.state.previewShape }, 'move circle2tan');
  assert.ok(Math.abs(h.state.previewShape.r - 20) < 1e-9, 'R=20 из панели');
  assert.deepEqual(h.state.cursor, { x: 30, y: 30 }, 'state.cursor = курсор (near для commitCircle2tan)');
});

test('pointer move: circle2tan — bad radius в поле R: фантома нет, без NaN', () => {
  for (const paramValue of ['abc', '0', '']) {
    const h = makeMoveHarness({ paramValue });
    h.state.tool = 'circle';
    h.state.variant = 'circle2tan';
    h.state.tmp = [sideOf(h.sk, h.l1), sideOf(h.sk, h.l2)];
    h.move(ev());
    assert.equal(h.state.previewShape, null, `paramValue «${paramValue}» → фантома нет`);
    assert.equal(h.state.previewPolys, null);
    assert.equal(h.state.preview, null);
  }
});

test('pointer move: circle3tan не дублируется — entity-ветка молчит (оверлей state.tan3)', () => {
  const h = makeMoveHarness();
  h.state.tool = 'circle';
  h.state.variant = 'circle3tan';
  h.state.tmp = [sideOf(h.sk, h.l1), sideOf(h.sk, h.l2), sideOf(h.sk, h.l1)];
  h.move(ev());
  assert.equal(h.state.preview, null);
  assert.equal(h.state.previewShape, null);
  assert.equal(h.state.previewPolys, null);
});

/* ===================== сохранение point-based preview (control) ===================== */

test('CONTROL: point-based tmp (line) — generic preview [a, курсор] сохраняется', () => {
  const h = makeMoveHarness();
  h.state.tool = 'line';
  h.state.tmp = [{ x: 1, y: 1 }];
  h.move(ev());
  assert.deepEqual(h.state.preview, [{ x: 1, y: 1 }, { x: 30, y: 30 }]);
  assert.equal(h.state.previewPolys, null);
});

test('CONTROL: point-based tmp (circle3pt) — ghost-окружность по трём точкам сохраняется', () => {
  const h = makeMoveHarness();
  h.state.tool = 'circle';
  h.state.variant = 'circle3pt';
  h.state.tmp = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  h.move(ev());   // курсор (30,30) → окружность с центром (50,-20)
  assert.equal(h.state.preview, null);
  assert.ok(h.state.previewShape && h.state.previewShape.kind === 'circle');
  assertGhostValid({ polys: null, shape: h.state.previewShape }, 'control circle3pt');
  assert.ok(Math.abs(h.state.previewShape.c.x - 50) < 1e-6 && Math.abs(h.state.previewShape.c.y + 20) < 1e-6,
    'центр (50,-20)');
});
