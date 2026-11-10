import test from 'node:test';
import assert from 'node:assert/strict';
import { holeType, holeAxis, buildHoleTable, holeDepthCell, HOLE } from '../src/sketch/holetable.js';
import { endHoleRect, opEditable, visibleOn } from '../src/sketch/ops.js';
import { edgeRows, edgeSummary, edgeGeometry, elemLength } from '../src/sketch/edges.js';
import { grooveInfo, profElems, trajElems, contourLength, elemsBBox } from '../src/sketch/grooves.js';

const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
    { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
    { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
    { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } }
  ]
});

/* ===================== типы отверстий (БАЗИС) ===================== */

test('ось сверла: по нормали / в торец', () => {
  assert.equal(holeAxis({ dx: 0, dy: 0, dz: 1 }).vertical, true);
  assert.equal(holeAxis({ dx: 0, dy: 0, dz: 1 }).end, false);
  assert.equal(holeAxis({ dx: 0, dy: 1, dz: 0 }).end, true);
  assert.equal(holeAxis({ dx: 1, dy: 0, dz: 0 }).end, true);
});

test('тип отверстия: сквозное / лицевая / обратная / торцевая', () => {
  // сквозное (mode=1)
  assert.equal(holeType({ dx: 0, dy: 0, dz: 1, z: 0, depth: 16, mode: '1' }, 16), HOLE.THROUGH);
  // глухое с лицевой стороны (вход на верхней грани Z+)
  assert.equal(holeType({ dx: 0, dy: 0, dz: -1, z: 16, depth: 12, mode: '2' }, 16), HOLE.FRONT);
  // глухое с обратной стороны (вход на нижней грани Z−)
  assert.equal(holeType({ dx: 0, dy: 0, dz: 1, z: 0, depth: 12, mode: '2' }, 16), HOLE.BACK);
  // торцевое (ось в плоскости пласти)
  assert.equal(holeType({ dx: 0, dy: 1, dz: 0, z: 9, depth: 10, mode: '2' }, 16), HOLE.END);
});

test('глубина сквозного отверстия в таблице не заполняется', () => {
  assert.equal(holeDepthCell({ dz: 1, z: 0, depth: 16, mode: '1' }, 16), null);
  assert.equal(holeDepthCell({ dz: 1, z: 0, depth: 12, mode: '2' }, 16), 12);
  // торцевое — глубина есть всегда
  assert.equal(holeDepthCell({ dy: 1, dz: 0, z: 9, depth: 10, mode: '2' }, 16), 10);
});

test('таблица отверстий: порядок БАЗИС (сквозные → лицевые → обратные → торцевые) и нумерация', () => {
  const holes = [
    { x: 1, y: 1, z: 0, dz: 1, dx: 0, dy: 0, d: 8, depth: 12, mode: '2' },        // обратная
    { x: 2, y: 2, z: 16, dz: -1, dx: 0, dy: 0, d: 5, depth: 10, mode: '2' },       // лицевая
    { x: 3, y: 3, z: 0, dz: 1, dx: 0, dy: 0, d: 8, depth: 16, mode: '1' },        // сквозное
    { x: 4, y: 4, z: 9, dz: 0, dx: 0, dy: 1, d: 5, depth: 10, mode: '2' }         // торцевое
  ];
  const rows = buildHoleTable(holes, 16);
  assert.deepEqual(rows.map(r => r.type), [HOLE.THROUGH, HOLE.FRONT, HOLE.BACK, HOLE.END]);
  assert.deepEqual(rows.map(r => r.n), [1, 2, 3, 4]);
  // исходные индексы сохранены — по ним ищем отверстие в модели
  assert.deepEqual(rows.map(r => r.i), [2, 1, 0, 3]);
});

test('таблица отверстий: X зеркалится для вида «спины»', () => {
  const holes = [{ x: 100, y: 50, z: 0, dz: 1, dx: 0, dy: 0, d: 8, depth: 12, mode: '2' }];
  const front = buildHoleTable(holes, 16);
  const back = buildHoleTable(holes, 16, x => 600 - x);
  assert.equal(front[0].x, 100);
  assert.equal(back[0].x, 500);
});

test('таблица отверстий: группы по виду крепежа — заголовок «Nотв ⌀D×H»', () => {
  const holes = [
    { x: 31, y: 87.5, z: 16, dz: -1, dx: 0, dy: 0, d: 3, depth: 1, mode: '2' },
    { x: 31, y: 132.5, z: 16, dz: -1, dx: 0, dy: 0, d: 3, depth: 1, mode: '2' },
    { x: 340, y: 463.5, z: 16, dz: -1, dx: 0, dy: 0, d: 3, depth: 1, mode: '2' },
    { x: 349.5, y: 110, z: 16, dz: -1, dx: 0, dy: 0, d: 35, depth: 12, mode: '2' },
    { x: 349.5, y: 486, z: 16, dz: -1, dx: 0, dy: 0, d: 35, depth: 12, mode: '2' }
  ];
  const rows = buildHoleTable(holes, 16);
  const labels = [];
  for (const r of rows) if (r.groupFirst) labels.push(r.group.label);
  assert.deepEqual(labels, ['3отв ⌀3×1', '2отв ⌀35×12']);
  // в группе строки идут подряд и отсортированы по координатам
  assert.deepEqual(rows.map(r => r.y), [87.5, 132.5, 463.5, 110, 486]);
  // номер сквозной — в порядке таблицы
  assert.deepEqual(rows.map(r => r.n), [1, 2, 3, 4, 5]);
});

test('таблица отверстий: сквозные группируются без глубины', () => {
  const holes = [
    { x: 10, y: 10, z: 0, dz: 1, dx: 0, dy: 0, d: 8, depth: 16, mode: '1' },
    { x: 20, y: 20, z: 0, dz: 1, dx: 0, dy: 0, d: 8, depth: 16, mode: '1' }
  ];
  const rows = buildHoleTable(holes, 16);
  assert.equal(rows[0].group.label, '2отв ⌀8');
  assert.equal(rows[0].depth, null);
});

/* ===================== торцевое отверстие: проекция прямоугольником ===================== */

test('проекция торцевого отверстия — прямоугольник Ø × глубина от точки входа', () => {
  const r = endHoleRect({ x: 55, y: 2 }, { x: 0, y: 1 }, 10, 2.5);
  assert.equal(r.depth, 10);
  assert.deepEqual(r.tip, { x: 55, y: 12 });
  // ширина прямоугольника = Ø (5), длина = глубина (10)
  const xs = r.corners.map(c => c.x);
  const ys = r.corners.map(c => c.y);
  assert.equal(Math.max(...xs) - Math.min(...xs), 5);
  assert.equal(Math.max(...ys) - Math.min(...ys), 10);
  // входная грань — по точке входа: её середина = (x, y)
  const entry = r.corners.filter(c => Math.abs(c.y - r.c.y) < 1e-9);
  assert.equal(entry.length, 2);
  assert.equal((entry[0].x + entry[1].x) / 2, r.c.x);
});

test('проекция торцевого отверстия: ось поперёк (dx=1) — прямоугольник идёт по X', () => {
  const r = endHoleRect({ x: 10, y: 40 }, { x: 1, y: 0 }, 8, 3);
  assert.deepEqual(r.tip, { x: 18, y: 40 });
  const xs = r.corners.map(c => c.x), ys = r.corners.map(c => c.y);
  assert.equal(Math.max(...xs) - Math.min(...xs), 8);
  assert.equal(Math.max(...ys) - Math.min(...ys), 6);
});

test('торцевое отверстие редактируемо с любой грани (видно проекцией)', () => {
  assert.equal(opEditable('side', 'top'), true);
  assert.equal(opEditable('side', 'bottom'), true);
  assert.equal(opEditable('bottom', 'top'), false);
  assert.equal(opEditable('top', 'top'), true);
  /* ИТЕРАЦИЯ A: торцевая операция — проекция торца, она СВОЯ на обеих больших
     гранях. Раньше visibleOn и opEditable противоречили друг другу (видимая
     как «чужая», но редактируемая) — теперь правило одно (sideState). */
  assert.equal(visibleOn('side', 'top'), true);
});

/* ===================== кромки ===================== */

test('кромки: строка таблицы берёт материал, толщину, ширину и длину', () => {
  const panel = {
    thickness: 16,
    contour: rect(0, 0, 582, 2606),
    butts: [
      { elem: '0', mat: 'Кромка Egger 1х19', thick: '1', width: '19', len: '582' },
      { elem: '1', mat: 'Кромка Egger 1х19', thick: '1', width: '19', len: '2606' }
    ]
  };
  const rows = edgeRows(panel);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].mat, 'Кромка Egger 1х19');
  assert.equal(rows[0].thick, 1);
  assert.equal(rows[0].width, 19);
  assert.equal(rows[0].len, 582);
  const sum = edgeSummary(rows);
  assert.equal(sum.len, 3188);
  assert.equal(sum.mats.length, 1);
});

test('кромки: геометрия для отрисовки — элементы контура по индексу elem', () => {
  const panel = { contour: rect(0, 0, 100, 50), butts: [{ elem: '1' }, { elem: '0' }] };
  const g = edgeGeometry(panel);
  assert.equal(g.length, 2);
  assert.equal(g[0].t, 'line');
  assert.deepEqual(g[0].p1, { x: 100, y: 0 });
  assert.deepEqual(g[1].p1, { x: 0, y: 0 });
  assert.equal(elemLength({ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }), 100);
});

/* ===================== пазы: профиль и траектория отдельно ===================== */

test('паз: профиль и траектория — независимые построения', () => {
  const cut = {
    name: 'Четверть 4х10', sign: 'Ч4х12', front: 0, w: 4, d: 12,
    prof: rect(0, 0, 4, 12),
    traj: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 2608 }, p2: { x: 0, y: 2 } }] }
  };
  const info = grooveInfo(cut, 16);
  assert.equal(info.hasProf, true);
  assert.equal(info.hasTraj, true);
  assert.equal(profElems(cut).length, 4);
  assert.equal(trajElems(cut).length, 1);
  // длина траектории — длина пути паза по пласти
  assert.equal(Math.round(info.trajLen), 2606);
  // габарит профиля: ширина 4, глубина 12
  assert.equal(info.profBox.w, 4);
  assert.equal(info.profBox.h, 12);
});

test('паз: длина контура с учётом дуг', () => {
  const elems = [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'arc', c: { x: 10, y: 0 }, p1: { x: 10, y: 0 }, p2: { x: 0, y: 10 }, r: 10, dir: true }
  ];
  // прямая 10 + дуга 135° радиуса 10
  assert.ok(Math.abs(contourLength(elems) - (10 + 10 * 3 * Math.PI / 4)) < 1e-6);
});

test('паз: без траектории профиль и есть путь (сечение не правится отдельно)', () => {
  const cut = { w: 4, d: 12, prof: rect(0, 0, 4, 12) };
  const info = grooveInfo(cut, 16);
  assert.equal(info.hasTraj, false);
  assert.equal(info.hasProf, true);
});

test('паз: габарит набора элементов', () => {
  const bb = elemsBBox([
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 4, y: 0 } },
    { t: 'line', p1: { x: 4, y: 0 }, p2: { x: 4, y: 12 } }
  ]);
  assert.equal(bb.w, 4);
  assert.equal(bb.h, 12);
});
