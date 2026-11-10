import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import {
  snapCandidates, pickSnap, orthoPoint, polarPoint, nearestOnEntity,
  DEFAULT_SNAPS, SNAP_MODES
} from '../src/sketch/snap.js';

/** Проекция «пиксель = миллиметр» — для проверки радиуса привязки. */
const proj = p => ({ x: p.x, y: -p.y });

function sketchWithLine() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const id = M.addLine(sk, a, b, { loop: 0 });
  return { sk, id };
}

test('привязки: набор режимов и значения по умолчанию', () => {
  assert.ok(SNAP_MODES.length >= 10);
  for (const m of SNAP_MODES) assert.ok(m.name && m.hint);
  assert.equal(DEFAULT_SNAPS.ortho, true, 'орто включён по умолчанию');
  assert.equal(DEFAULT_SNAPS.grid, false, 'сетка выключена по умолчанию');
});

test('привязки: концы и середина отрезка — кандидаты', () => {
  const { sk, id } = sketchWithLine();
  const e = M.entityOf(sk, id);
  const cands = snapCandidates(sk, [e], {});
  const kinds = cands.map(c => c.kind);
  assert.ok(kinds.includes('endpoint'), 'конец элемента');
  assert.ok(kinds.includes('midpoint'), 'середина элемента');
  assert.ok(kinds.includes('point'), 'вершина');
});

test('привязки: выбор ближайшего кандидата в радиусе', () => {
  const { sk, id } = sketchWithLine();
  const e = M.entityOf(sk, id);
  const cands = snapCandidates(sk, [e], {});
  const hit = pickSnap(cands, { x: 100, y: 1 }, proj, 8, DEFAULT_SNAPS);
  assert.ok(hit, 'кандидат найден');
  assert.equal(hit.kind, 'endpoint');
  assert.equal(Math.round(hit.x), 100);
  const miss = pickSnap(cands, { x: 50, y: 40 }, proj, 8, DEFAULT_SNAPS);
  assert.equal(miss, null, 'вне радиуса — пусто');
});

test('привязки: выключенный режим не срабатывает', () => {
  const { sk, id } = sketchWithLine();
  const e = M.entityOf(sk, id);
  const cands = snapCandidates(sk, [e], {});
  const on = { ...DEFAULT_SNAPS, endpoint: false, point: false };
  const hit = pickSnap(cands, { x: 100, y: 1 }, proj, 8, on);
  assert.ok(!hit || hit.kind !== 'endpoint', 'конец не выбран');
});

test('привязки: орто — горизонталь или вертикаль от базовой точки', () => {
  const base = { x: 10, y: 10 };
  const h = orthoPoint(base, { x: 37, y: 12.2 }, proj, 8);
  assert.ok(h, 'горизонталь найдена');
  assert.equal(Math.round(h.x), 37);
  assert.equal(Math.round(h.y), 10);
  const v = orthoPoint(base, { x: 12.1, y: 44 }, proj, 8);
  assert.ok(v, 'вертикаль найдена');
  assert.equal(Math.round(v.x), 10);
  assert.equal(Math.round(v.y), 44);
  assert.equal(orthoPoint(base, { x: 30, y: 30 }, proj, 8), null, 'вне допуска — нет');
});

test('привязки: полярная — угол кратен шагу', () => {
  const base = { x: 0, y: 0 };
  const p = polarPoint(base, { x: 100, y: 12 }, 15);
  assert.ok(p);
  const ang = Math.atan2(p.y - base.y, p.x - base.x) * 180 / Math.PI;
  assert.ok(Math.abs(ang / 15 - Math.round(ang / 15)) < 1e-6, 'угол кратен 15°');
  assert.ok(Math.abs(Math.hypot(p.x, p.y) - Math.hypot(100, 12)) < 1e-6, 'длина сохранена');
});

test('привязки: ближайшая точка на отрезке', () => {
  const { sk, id } = sketchWithLine();
  const e = M.entityOf(sk, id);
  const q = nearestOnEntity(sk, e, { x: 40, y: 25 });
  assert.ok(q);
  assert.equal(Math.round(q.x), 40);
  assert.equal(Math.round(q.y), 0);
});

test('привязки: ближайшая точка на окружности — на окружности', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  M.addCircle(sk, c, 50, { loop: 0 });
  const e = sk.entities[0];
  const q = nearestOnEntity(sk, e, { x: 30, y: 40 });
  assert.ok(q);
  assert.ok(Math.abs(Math.hypot(q.x, q.y) - 50) < 1e-6);
});
