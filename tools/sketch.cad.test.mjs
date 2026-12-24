/**
 * Юнит-тесты итерации 9: правила CAD-систем в 2D-редакторе —
 * узлы (разрез/удаление), горячие привязки, орто по угловой зоне,
 * сдвиг контура и выбор стороны смещения.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { gripsForSelection, gripsInBox, splitEntityAt, removeGrip } from '../src/sketch/grips.js';
import { snapHotkeyKinds, orthoPoint, ORTHO_ZONE_DEG, snapCandidates, nearestOnEntity } from '../src/sketch/snap.js';
import { intersectSnapEntities } from '../src/sketch/interactions.js';
import { addXLine } from '../src/sketch/construct.js';
import { translatePrims, pointInPrims } from '../src/sketch/geom2d.js';
import { primsOf } from '../src/sketch/shapeops.js';

function lineSk() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  const b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b);
  return { sk, id, a, b };
}
function rectSk() {
  const sk = M.createSketch();
  const p = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0),
    M.addPoint(sk, 100, 60), M.addPoint(sk, 0, 60)
  ];
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, p[i], p[(i + 1) % 4], { loop: 0, section: 1 }));
  return { sk, ids, p };
}

/* ===================== узлы: разрез и удаление ===================== */

test('узлы: split режет отрезок на две части (FluidCAD «Split»)', () => {
  const { sk, id } = lineSk();
  const e = M.entityOf(sk, id);
  const r = splitEntityAt(sk, e, { x: 50, y: 0 });
  assert.ok(r, 'разрез выполнен');
  const lines = sk.entities.filter(x => x.type === 'line');
  assert.equal(lines.length, 2, 'стало два отрезка');
  const p = M.pointOf(sk, r.pointId);
  assert.equal(p.x, 50); assert.equal(p.y, 0);
});

test('узлы: split у конца отрезка не выполняется', () => {
  const { sk, id } = lineSk();
  const e = M.entityOf(sk, id);
  assert.equal(splitEntityAt(sk, e, { x: 0.01, y: 0 }), null);
  assert.equal(sk.entities.filter(x => x.type === 'line').length, 1);
});

test('узлы: удаление середины отрезка делит его на две линии (FluidCAD «Trim»)', () => {
  const { sk, id } = lineSk();
  const e = M.entityOf(sk, id);
  const mid = gripsForSelection(sk, [id]).find(g => g.kind === 'mid');
  const r = removeGrip(sk, mid);
  assert.ok(r.ok, r.error);
  assert.equal(sk.entities.filter(x => x.type === 'line').length, 2);
});

test('узлы: удаление конца одиночного отрезка удаляет отрезок', () => {
  const { sk, id } = lineSk();
  const e = M.entityOf(sk, id);
  const end = gripsForSelection(sk, [id]).find(g => g.kind === 'end');
  const r = removeGrip(sk, end);
  assert.ok(r.ok, r.error);
  assert.equal(sk.entities.filter(x => x.type === 'line').length, 0);
});

test('узлы: удаление вершины ломаной соединяет соседей (AutoCAD «NODE»)', () => {
  const { sk, ids, p } = rectSk();
  const e = M.entityOf(sk, ids[0]);
  const g = gripsForSelection(sk, [ids[0]]).find(x => x.kind === 'end' && x.ptId === p[0]);
  const r = removeGrip(sk, g);
  assert.ok(r.ok, r.error);
  const lines = sk.entities.filter(x => x.type === 'line');
  assert.equal(lines.length, 3, 'было 4 — вершина убрана, два звена соединены');
});

test('узлы: центр окружности удалить нельзя', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const id = M.addCircle(sk, c, 20);
  const g = gripsForSelection(sk, [id]).find(x => x.kind === 'center');
  const r = removeGrip(sk, g);
  assert.equal(r.ok, false);
  assert.ok(r.error, 'сообщение об ошибке');
});

test('узлы: рамка выбирает узлы внутри (узлы — точки)', () => {
  const { sk, id } = lineSk();
  const gs = gripsInBox(sk, [id], { x0: 40, y0: -5, x1: 60, y1: 5 });
  assert.equal(gs.length, 1, 'только середина');
  assert.equal(gs[0].kind, 'mid');
  const all = gripsInBox(sk, [id], { x0: -5, y0: -5, x1: 105, y1: 5 });
  assert.equal(all.length, 3, 'все три узла');
});

/* ===================== горячие привязки (БАЗИС) ===================== */

test('привязки: Alt — ближайшая точка, Ctrl — концы/центр/пересечение, F8 — середина', () => {
  assert.deepEqual(snapHotkeyKinds(new Set(['Alt'])), { nearest: true });
  assert.deepEqual(snapHotkeyKinds(new Set(['Control'])), { endpoint: true, center: true, intersect: true });
  assert.deepEqual(snapHotkeyKinds(new Set(['F8'])), { midpoint: true });
  assert.equal(snapHotkeyKinds(new Set()), null);
  assert.equal(snapHotkeyKinds(null), null);
});

/* ===================== орто по угловой зоне ===================== */

test('орто: притяжение к оси в угловой зоне (БАЗИС «Зона ортогональности»)', () => {
  const project = p => ({ x: p.x * 2, y: -p.y * 2 });
  const base = { x: 0, y: 0 };
  // 3° к горизонтали — в зоне → притягивается
  const a = 3 * Math.PI / 180;
  const p1 = { x: 100 * Math.cos(a), y: 100 * Math.sin(a) };
  const o1 = orthoPoint(base, p1, project, 8, ORTHO_ZONE_DEG);
  assert.ok(o1, 'точка притянута');
  assert.ok(Math.abs(o1.y) < 1e-9, 'Y = 0 (горизонталь)');
  assert.ok(Math.abs(o1.x - 100) < 1, 'длина сохранена');
  // 20° — вне зоны
  const b = 20 * Math.PI / 180;
  const p2 = { x: 100 * Math.cos(b), y: 100 * Math.sin(b) };
  assert.equal(orthoPoint(base, p2, project, 8, ORTHO_ZONE_DEG), null);
});

/* ===================== смещение: сдвиг и сторона ===================== */

test('смещение: сдвиг примитивов по X и по Y', () => {
  const { sk, id } = lineSk();
  const prims = primsOf(sk, [M.entityOf(sk, id)]);
  const dx = translatePrims(prims, 150, 0);
  assert.equal(dx[0].a.x, 150); assert.equal(dx[0].a.y, 0);
  assert.equal(dx[0].b.x, 250);
  const dy = translatePrims(prims, 0, -30);
  assert.equal(dy[0].a.y, -30);
});

test('смещение: сторона выбирается курсором (точка внутри/снаружи контура)', () => {
  const { sk, ids } = rectSk();
  const prims = primsOf(sk, ids.map(id => M.entityOf(sk, id)));
  assert.equal(pointInPrims(prims, { x: 50, y: 30 }), true, 'внутри');
  assert.equal(pointInPrims(prims, { x: 150, y: 30 }), false, 'снаружи');
  assert.equal(pointInPrims(prims, { x: -10, y: 30 }), false, 'снаружи слева');
});

test('пересечение новой aux/xline после 60 сущностей не теряется', () => {
  const sk = M.createSketch();
  // Боевой контур может быть длиннее 60 entities: старые ограничение slice(0,60)
  // исключало только что созданную геометрию из object-snap.
  for (let i = 0; i < 65; i++) {
    const a = M.addPoint(sk, 1000 + i * 10, 1000);
    const b = M.addPoint(sk, 1005 + i * 10, 1000);
    M.addLine(sk, a, b);
  }
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const line = M.addLine(sk, a, b);
  const x = addXLine(sk, { x: 50, y: -50 }, 0, 1);
  const cands = snapCandidates(sk, sk.entities, {
    intersect: intersectSnapEntities, cursor: { x: 50, y: 0 }, tolerance: 1,
  });
  assert.ok(cands.some(c => c.kind === 'intersect'
    && Math.abs(c.x - 50) < 1e-9 && Math.abs(c.y) < 1e-9),
  'intersection line↔xline должна быть найдена даже после 65 фоновых entities');
  assert.ok(intersectSnapEntities(sk, line, x).length === 1);
});

test('aux/xline участвуют в пересечениях и ближайшей привязке', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const line = M.addLine(sk, a, b);
  const x = addXLine(sk, { x: 50, y: -50 }, 0, 1);
  const hits = intersectSnapEntities(sk, line, x);
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0].x - 50) < 1e-9 && Math.abs(hits[0].y) < 1e-9);
  const cands = snapCandidates(sk, sk.entities, { intersect: intersectSnapEntities });
  assert.ok(cands.some(c => c.kind === 'intersect' && Math.abs(c.x - 50) < 1e-9 && Math.abs(c.y) < 1e-9));
  const near = nearestOnEntity(sk, M.entityOf(sk, x), { x: 50, y: 20 });
  assert.ok(near && Math.abs(near.x - 50) < 1e-9 && Math.abs(near.y - 20) < 1e-9);
});
