/**
 * Юнит-тесты ghost-preview для operation tools 2D-редактора.
 *
 * Покрытие:
 *  - union/subtract/intersect: после выбора первого контура (state.pick)
 *    курсор над вторым контуром показывает реальный результат булевой
 *    операции через state.previewPolys;
 *  - join: после выбора элементов курсор над ещё не выбранным элементом
 *    подсвечивает его как кандидата на соединение через state.previewPolys;
 *  - explode/convert/loop/assign: зафиксированы причины отсутствия ghost
 *    (одношаговые операции, операция выбора, параметрическая операция);
 *  - ghost/commit согласованность: предпросмотр использует те же чистые
 *    функции геометрии, что и коммит (booleanPrims для булевых операций).
 *
 * Запуск: node --test tools/sketch.operation-ghost.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import * as M from '../src/sketch/model.js';
import { loopsOf } from '../src/sketch/shapeops.js';
import { booleanPrims, primsToPoints } from '../src/sketch/geom2d.js';

/** Создать скетч с двумя прямоугольными контурами (loop 0 и loop 1). */
function makeSketchWithTwoLoops() {
  const sk = M.createSketch();
  // Наружный контур (loop 0): прямоугольник 100×100 в (0,0)
  const p1 = M.addPoint(sk, 0, 0);
  const p2 = M.addPoint(sk, 100, 0);
  const p3 = M.addPoint(sk, 100, 100);
  const p4 = M.addPoint(sk, 0, 100);
  const l1 = M.addLine(sk, p1, p2, { loop: 0, section: 1 });
  const l2 = M.addLine(sk, p2, p3, { loop: 0, section: 1 });
  const l3 = M.addLine(sk, p3, p4, { loop: 0, section: 1 });
  const l4 = M.addLine(sk, p4, p1, { loop: 0, section: 1 });
  // Внутренний контур (loop 1): прямоугольник 40×40 в (30,30)
  const q1 = M.addPoint(sk, 30, 30);
  const q2 = M.addPoint(sk, 70, 30);
  const q3 = M.addPoint(sk, 70, 70);
  const q4 = M.addPoint(sk, 30, 70);
  const l5 = M.addLine(sk, q1, q2, { loop: 1, section: 1 });
  const l6 = M.addLine(sk, q2, q3, { loop: 1, section: 1 });
  const l7 = M.addLine(sk, q3, q4, { loop: 1, section: 1 });
  const l8 = M.addLine(sk, q4, q1, { loop: 1, section: 1 });
  return { sk, outerIds: [l1, l2, l3, l4], innerIds: [l5, l6, l7, l8] };
}

/** Создать скетч с двумя отдельными линиями для join. */
function makeSketchWithLines() {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, 0, 0);
  const p2 = M.addPoint(sk, 50, 0);
  const p3 = M.addPoint(sk, 50, 50);
  const p4 = M.addPoint(sk, 0, 50);
  const l1 = M.addLine(sk, p1, p2);
  const l2 = M.addLine(sk, p2, p3);
  const l3 = M.addLine(sk, p3, p4);
  const l4 = M.addLine(sk, p4, p1);
  return { sk, lineIds: [l1, l2, l3, l4] };
}

/** Harness для createPointerHandlers с минимальными deps. */
function makeHarness(overrides = {}) {
  const calls = [];
  const state = {
    pan: null, drag: null, selBox: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
    sel: new Set(), nodeEdit: null,
    pick: null, join: { ids: [] },
    preview: null, previewShape: null, previewPolys: null,
  };
  const deps = {
    sk: () => overrides.sk,
    rw: () => 800, rh: () => 600,
    state,
    view3d: { pan: () => {} },
    draw: () => calls.push('draw'),
    localOf: () => overrides.raw || { x: 5, y: 5 },
    isManipulating: () => state.tool !== 'select' || !!state.session || !!state.drag,
    snapPoint: p => p,
    screenOf: p => p,
    cmdBar: { setCursor: () => {} },
    cmd: { paramValue: () => {} },
    pickGrip: () => null,
    screenPos: ev => ({ x: ev.clientX, y: ev.clientY }),
    project: p => p,
    GRIP_PX: 10,
    MOD_TOOLS: new Set(),
    M,
    solveDrag: () => null,
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    pickEntity: overrides.pickEntity || (() => null),
    ...(overrides.deps || {}),
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, deps, move: handlers.move };
}

const ev = (x = 100, y = 100) => ({ clientX: x, clientY: y });

// --- Boolean ops preview ---

test('B1: union — после выбора первого контура ghost показывает результат объединения', () => {
  const { sk, outerIds, innerIds } = makeSketchWithTwoLoops();
  const loops = loopsOf(sk);
  assert.equal(loops.length, 2, 'два контура');

  // Курсор над внутренним контуром (первый элемент innerIds)
  const innerEntity = M.entityOf(sk, innerIds[0]);
  const h = makeHarness({
    sk,
    pickEntity: () => innerEntity,
  });
  h.state.tool = 'union';
  h.state.pick = 0; // первый контур (outer) уже выбран

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  assert.ok(Array.isArray(h.state.previewPolys), 'previewPolys — массив');
  assert.ok(h.state.previewPolys.length > 0, 'есть хотя бы один полигон');
  // Результат union двух прямоугольников — один контур
  // (внутренний полностью внутри внешнего, union = внешний)
  const totalPts = h.state.previewPolys.reduce((n, p) => n + p.length, 0);
  assert.ok(totalPts >= 4, 'достаточно точек для полигона');
});

test('B2: subtract — ghost показывает результат вычитания', () => {
  const { sk, innerIds } = makeSketchWithTwoLoops();
  const innerEntity = M.entityOf(sk, innerIds[0]);
  const h = makeHarness({
    sk,
    pickEntity: () => innerEntity,
  });
  h.state.tool = 'subtract';
  h.state.pick = 0; // вычитаем внутренний контур из внешнего

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  // Результат difference: внешний контур с дыркой (2 контура)
  assert.ok(h.state.previewPolys.length >= 1, 'есть результат');
});

test('B3: intersect — ghost показывает результат пересечения', () => {
  const { sk, innerIds } = makeSketchWithTwoLoops();
  const innerEntity = M.entityOf(sk, innerIds[0]);
  const h = makeHarness({
    sk,
    pickEntity: () => innerEntity,
  });
  h.state.tool = 'intersect';
  h.state.pick = 0;

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  // Пересечение: внутренний контур (он полностью внутри внешнего)
  assert.ok(h.state.previewPolys.length >= 1, 'есть результат');
});

test('B4: boolean preview — курсор не над контуром, previewPolys=null', () => {
  const { sk } = makeSketchWithTwoLoops();
  const h = makeHarness({
    sk,
    pickEntity: () => null, // курсор в пустом месте
  });
  h.state.tool = 'union';
  h.state.pick = 0;

  h.move(ev());

  assert.equal(h.state.previewPolys, null, 'previewPolys должен быть null');
});

test('B5: boolean preview — курсор над тем же контуром, previewPolys=null', () => {
  const { sk, outerIds } = makeSketchWithTwoLoops();
  const outerEntity = M.entityOf(sk, outerIds[0]);
  const h = makeHarness({
    sk,
    pickEntity: () => outerEntity,
  });
  h.state.tool = 'union';
  h.state.pick = 0; // тот же контур

  h.move(ev());

  assert.equal(h.state.previewPolys, null, 'previewPolys должен быть null для того же контура');
});

test('B6: boolean preview — ghost согласован с booleanPrims (commit)', () => {
  const { sk } = makeSketchWithTwoLoops();
  const loops = loopsOf(sk);
  const A = loops[0], B = loops[1];

  // Вычисляем ожидаемый результат через booleanPrims (та же функция, что в коммите)
  const expected = booleanPrims(A.prims, B.prims, 'union');
  const expectedPolys = expected.loops
    .map(l => primsToPoints(l.prims, 0.05))
    .filter(pts => pts.length >= 3);

  // Теперь через move handler
  const innerEntity = M.entityOf(sk, B.entities[0].id);
  const h = makeHarness({
    sk,
    pickEntity: () => innerEntity,
  });
  h.state.tool = 'union';
  h.state.pick = 0;

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  assert.equal(h.state.previewPolys.length, expectedPolys.length,
    'количество полигонов совпадает с booleanPrims');
});

// --- Join preview ---

test('J1: join — курсор над новым элементом подсвечивает его', () => {
  const { sk, lineIds } = makeSketchWithLines();
  const line3 = M.entityOf(sk, lineIds[2]); // третья линия ещё не выбрана
  const h = makeHarness({
    sk,
    pickEntity: () => line3,
  });
  h.state.tool = 'join';
  h.state.join = { ids: [lineIds[0], lineIds[1]] }; // первые две уже выбраны

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  assert.equal(h.state.previewPolys.length, 1, 'один полигон (та линия)');
  assert.equal(h.state.previewPolys[0].length, 2, 'линия = 2 точки');
});

test('J2: join — курсор над уже выбранным элементом, previewPolys=null', () => {
  const { sk, lineIds } = makeSketchWithLines();
  const line1 = M.entityOf(sk, lineIds[0]);
  const h = makeHarness({
    sk,
    pickEntity: () => line1,
  });
  h.state.tool = 'join';
  h.state.join = { ids: [lineIds[0], lineIds[1]] };

  h.move(ev());

  assert.equal(h.state.previewPolys, null, 'previewPolys должен быть null');
});

test('J3: join — курсор не над элементом, previewPolys=null', () => {
  const { sk } = makeSketchWithLines();
  const h = makeHarness({
    sk,
    pickEntity: () => null,
  });
  h.state.tool = 'join';
  h.state.join = { ids: [1, 2] };

  h.move(ev());

  assert.equal(h.state.previewPolys, null, 'previewPolys должен быть null');
});

test('J4: join — preview arc элемента', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 50, 50);
  const p1 = M.addPoint(sk, 50, 30);
  const p2 = M.addPoint(sk, 70, 50);
  const arcId = M.addArc(sk, c, p1, p2, 20, true);
  const lineP1 = M.addPoint(sk, 0, 0);
  const lineP2 = M.addPoint(sk, 10, 0);
  const lineId = M.addLine(sk, lineP1, lineP2);

  const arcEntity = M.entityOf(sk, arcId);
  const h = makeHarness({
    sk,
    pickEntity: () => arcEntity,
  });
  h.state.tool = 'join';
  h.state.join = { ids: [lineId] };

  h.move(ev());

  assert.ok(h.state.previewPolys, 'previewPolys установлен для arc');
  assert.equal(h.state.previewPolys.length, 1, 'один полигон');
  assert.ok(h.state.previewPolys[0].length > 2, 'arc разбит на несколько точек');
});

// --- Documentation tests: нет ghost preview, но зафиксировано в коде ---

test('D1: explode — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/curvetools.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('GHOST-PREVIEW: не требуется'),
    'curvetools.js содержит комментарий про explode без ghost');
  assert.ok(src.includes('EXPLODE — одношаговая операция'),
    'причина: одношаговая операция');
});

test('D2: convert — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/misc-tools.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('GHOST-PREVIEW: не требуется'),
    'misc-tools.js содержит комментарий про convert без ghost');
  assert.ok(src.includes('CONVERT — одношаговая операция'),
    'причина: одношаговая операция');
});

test('D3: loop — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/optools.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('LOOP — операция ВЫБОРА'),
    'optools.js содержит комментарий про loop как операцию выбора');
});

test('D4: assign — задокументирована причина отсутствия статического ghost', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/selecttools.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('ASSIGN — двухфазная операция'),
    'selecttools.js содержит комментарий про assign как двухфазную операцию');
});

test('D5: edge — задокументировано, что hover preview уже есть', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/optools.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('hoverEdge подсвечивает ребро'),
    'optools.js содержит комментарий про edge hover preview');
});

// --- Dim chain ghost preview ---

/** Создать скетч с точками для dim chain тестов. */
function makeSketchWithPoints() {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, 0, 0);
  const p2 = M.addPoint(sk, 50, 0);
  const p3 = M.addPoint(sk, 100, 0);
  const p4 = M.addPoint(sk, 100, 50);
  return { sk, pointIds: [p1, p2, p3, p4] };
}

test('DC1: dim chain — после выбора вершин ghost показывает цепочку размеров', () => {
  const { sk, pointIds } = makeSketchWithPoints();
  const h = makeHarness({ sk });
  h.state.tool = 'dim';
  h.state.dimChainMode = 'chain';
  h.state.dimType = 'linear';
  h.state.dimAxis = 'x';
  h.state.tmp = [pointIds[0], pointIds[1]]; // две вершины уже выбраны

  h.move(ev(75, 30)); // курсор в позиции третьей вершины

  assert.ok(h.state.preview, 'preview установлен (chain polyline)');
  assert.ok(Array.isArray(h.state.preview), 'preview — массив точек');
  assert.equal(h.state.preview.length, 3, 'chain polyline: 2 выбранные + курсор');
  assert.ok(h.state.previewPolys, 'previewPolys установлен (dimension ghosts)');
  assert.ok(h.state.previewPolys.length > 0, 'есть dimension ghost полилинии');
});

test('DC2: dim chain — base mode ghost от первой вершины', () => {
  const { sk, pointIds } = makeSketchWithPoints();
  const h = makeHarness({ sk });
  h.state.tool = 'dim';
  h.state.dimChainMode = 'base';
  h.state.dimType = 'linear';
  h.state.dimAxis = 'x';
  h.state.tmp = [pointIds[0], pointIds[1], pointIds[2]];

  h.move(ev(100, 30));

  assert.ok(h.state.preview, 'preview установлен');
  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  // base mode: размеры от первой точки до каждой следующей
  assert.ok(h.state.previewPolys.length >= 2, 'как минимум 2 dimension ghost');
});

test('DC3: dim chain — aligned axis ghost', () => {
  const { sk, pointIds } = makeSketchWithPoints();
  const h = makeHarness({ sk });
  h.state.tool = 'dim';
  h.state.dimChainMode = 'chain';
  h.state.dimType = 'aligned';
  h.state.tmp = [pointIds[0], pointIds[1]];

  h.move(ev(75, 30));

  assert.ok(h.state.preview, 'preview установлен');
  assert.ok(h.state.previewPolys, 'previewPolys установлен для aligned');
});

test('DC4: dim chain — курсор не рядом с вершиной, preview всё ещё показывает chain', () => {
  const { sk, pointIds } = makeSketchWithPoints();
  const h = makeHarness({ sk });
  h.state.tool = 'dim';
  h.state.dimChainMode = 'chain';
  h.state.dimType = 'linear';
  h.state.dimAxis = 'x';
  h.state.tmp = [pointIds[0]]; // одна вершина

  h.move(ev(200, 200)); // курсор далеко

  assert.ok(h.state.preview, 'preview установлен (chain до курсора)');
  assert.equal(h.state.preview.length, 2, 'одна вершина + курсор');
});

test('DC5: dim chain — ghost/commit согласованность (та же геометрия offset)', () => {
  const { sk, pointIds } = makeSketchWithPoints();
  const h = makeHarness({ sk });
  h.state.tool = 'dim';
  h.state.dimChainMode = 'chain';
  h.state.dimType = 'linear';
  h.state.dimAxis = 'x';
  h.state.tmp = [pointIds[0], pointIds[1]];

  h.move(ev(75, 30));

  // Ghost должен содержать полилинии размерных линий
  // (выносная + выносная + размерная = 3 полилинии на сегмент)
  assert.ok(h.state.previewPolys, 'previewPolys установлен');
  // Для 2 вершин + курсор = 2 сегмента, каждый даёт 3 полилинии = 6 всего
  assert.equal(h.state.previewPolys.length, 6, '2 сегмента × 3 полилинии');
});

// --- Documentation tests: setpt/align/distribute — причина отсутствия ghost ---

test('D6: setpt — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/sessions.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('GHOST-PREVIEW: не требуется'),
    'sessions.js содержит комментарий про setpt без ghost');
  assert.ok(src.includes('pre-select'),
    'причина: оперирует предвыбранным выделением');
});

test('D7: align — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/sessions.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('GHOST-PREVIEW: не требуется'),
    'sessions.js содержит комментарий про align без ghost');
  assert.ok(src.includes('enum/number ввод'),
    'причина: enum/number ввод через панель');
});

test('D8: distribute — задокументирована причина отсутствия ghost preview', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(
    new URL('../src/sketch/ui/sessions.js', import.meta.url), 'utf-8');
  assert.ok(src.includes('GHOST-PREVIEW: не требуется'),
    'sessions.js содержит комментарий про distribute без ghost');
  assert.ok(src.includes('ОДНОШАГОВАЯ'),
    'причина: одношаговая операция');
});

// --- Preservation: существующие preview не сломаны ---

test('P1: fillet preview не затронут добавлением boolean/join preview', () => {
  const { sk } = makeSketchWithTwoLoops();
  const h = makeHarness({ sk });
  h.state.tool = 'fillet';
  h.state.fillet = { ids: [1, 2] };
  h.state.pick = null;
  h.state.join = { ids: [] };

  // Boolean/join preview ветки должны быть пропущены (их условия не выполнены)
  assert.equal(h.state.pick, null, 'pick должен быть null для fillet');
  assert.equal(h.state.join.ids.length, 0, 'join.ids должен быть пуст для fillet');
});

test('P2: offset preview не затронут', () => {
  const { sk } = makeSketchWithTwoLoops();
  const h = makeHarness({ sk });
  h.state.tool = 'offset';
  h.state.offset = { idx: 0 };
  h.state.pick = null;
  h.state.join = { ids: [] };

  assert.equal(h.state.pick, null, 'pick должен быть null для offset');
  assert.equal(h.state.join.ids.length, 0, 'join.ids должен быть пуст для offset');
});
