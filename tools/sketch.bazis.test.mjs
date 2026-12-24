import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { sketchToContour, contourToSketchModel, sketchWithoutOps } from '../src/sketch/bazis.js';
import { arcXmlAngles, contourArea } from '../src/contour.js';
import { opsToSketch } from '../src/sketch/ops.js';

const P = (sk, id) => M.pointOf(sk, id);

test('round trip keeps count, sharing and radius', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0), c = M.addPoint(sk, 100, 50);
  M.addLine(sk, a, b, { loop: 0 });
  M.addLine(sk, b, c, { loop: 0 });
  // дуга: центр b, оба конца на расстоянии 60 (solidcraft: у дуги радиус
  // выводится из точек — |c − p1| = |c − p2| = 60)
  const p1 = M.addPoint(sk, 160, 0), p2 = M.addPoint(sk, 100, 60);
  M.addArc(sk, b, p1, p2, 60, false, { loop: 0 });
  const d = M.addPoint(sk, 200, 200);
  M.addCircle(sk, d, 10, { loop: 1 });

  const contour = sketchToContour(sk);
  assert.equal(contour.elems.filter(e => e.t === 'list').length, 1);

  const back = contourToSketchModel(contour);
  assert.equal(back.entities.filter(e => e.type === 'line').length, 2);
  assert.equal(back.entities.filter(e => e.type === 'arc').length, 1);
  assert.equal(back.entities.filter(e => e.type === 'circle').length, 1);
  const [l1, l2] = back.entities.filter(e => e.type === 'line');
  const arc = back.entities.find(e => e.type === 'arc');
  assert.ok(l1.p2 === l2.p1, 'shared endpoint');
  assert.ok(Math.abs(arc.r - 60) < 1e-6);
  assert.ok(back.entities.every(e => e.meta && e.meta.loop != null));
  const pts = back.points.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  assert.ok(pts.some(p => p.x === 0 && p.y === 0));
});

test('вспомогательная геометрия (линия под размер) не попадает в контур панели', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 600, 0), c = M.addPoint(sk, 600, 400), d = M.addPoint(sk, 0, 400);
  M.addLine(sk, a, b, { loop: 0 }); M.addLine(sk, b, c, { loop: 0 });
  M.addLine(sk, c, d, { loop: 0 }); M.addLine(sk, d, a, { loop: 0 });
  // линия под размер — нарисована пользователем, без meta
  const p = M.addPoint(sk, 0, 200), q = M.addPoint(sk, 600, 200);
  M.addLine(sk, p, q);

  const contour = sketchToContour(sk);
  assert.equal(contour.elems.length, 4, 'в контур попали только стороны профиля');
  const ys = contour.elems.map(e => Math.round(e.p1.y)).sort();
  assert.deepEqual(ys, [0, 0, 400, 400]);
});

test('скетч без профиля: вся геометрия становится контуром', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b);
  const contour = sketchToContour(sk);
  assert.equal(contour.elems.length, 1);
});

test('операции (отверстия/пазы) в контур не попадают', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  M.addCircle(sk, M.addPoint(sk, 50, 50), 5, { role: 'hole', idx: 0 });
  const contour = sketchToContour(sk);
  assert.equal(contour.elems.length, 1);
  assert.equal(contour.elems[0].t, 'line');
});

test('ellipse and spline export as arcs only', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  M.addEllipse(sk, c, 40, 20, 0.3, { loop: 0 });
  const s1 = M.addPoint(sk, -50, -50), s2 = M.addPoint(sk, 0, -20), s3 = M.addPoint(sk, 50, -50);
  M.addSpline(sk, [s1, s2, s3], false, { loop: 1 });
  const contour = sketchToContour(sk);
  const all = [];
  const walk = c2 => { for (const e of c2.elems) e.t === 'list' ? walk(e.contour) : all.push(e); };
  walk(contour);
  assert.ok(all.length > 2);
  assert.ok(all.every(e => e.t === 'arc' || e.t === 'line'));
  const arcs = all.filter(e => e.t === 'arc');
  assert.ok(arcs.every(e => Math.abs(e.r) > 1));
  assert.ok(arcs.every(e => Math.abs(+e.a1 - +e.a2) > 1e-6 || Math.abs(Math.abs(+e.a2 - +e.a1) - Math.PI * 2) < 1e-6));
});

test('contour without sketch yields a sketch with loops', () => {
  const contour = {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
      { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 10, y: 10 } },
      { t: 'list', contour: { ccw: false, elems: [{ t: 'circle', c: { x: 5, y: 5 }, r: 1 }] } }
    ]
  };
  const sk = contourToSketchModel(contour);
  assert.equal(sk.entities.length, 3);
  assert.equal(sk.points.length, 4);
  assert.equal(sk.entities[2].meta.loop, 1);
});

// a1/a2 в XML — ГРАДУСЫ, пара всегда CCW-нормализована; при dir=0 точки меняются местами
test('arcXmlAngles: градусы, dir=0 — переставленная пара', () => {
  const e = { c: { x: 0, y: 0 }, p1: { x: 10, y: 0 }, p2: { x: 0, y: 10 }, r: 10, dir: true };
  const ccw = arcXmlAngles(e);
  assert.ok(Math.abs(ccw.a1 - 0) < 1e-6);
  assert.ok(Math.abs(ccw.a2 - 90) < 1e-6);
  // dir=0: p1/p2 меняются местами в угловой паре
  const cw = arcXmlAngles({ ...e, dir: false });
  assert.ok(Math.abs(cw.a1 - 90) < 1e-6);
  assert.ok(Math.abs(cw.a2 - 0) < 1e-6);
});

test('arc round-trip через контур сохраняет p1/p2 и градусы', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0), p1 = M.addPoint(sk, 10, 0), p2 = M.addPoint(sk, 0, 10);
  M.addArc(sk, c, p1, p2, 10, true, { loop: 0 });
  const contour = sketchToContour(sk);
  const arc = contour.elems.find(e => e.t === 'arc');
  assert.ok(arc, 'arc exported');
  assert.ok(Math.abs(+arc.a1 - 0) < 1e-3, 'a1 в градусах');
  assert.ok(Math.abs(+arc.a2 - 90) < 1e-3, 'a2 в градусах');
  // обратно в скетч — та же геометрия
  const back = contourToSketchModel(contour);
  const b = back.entities.find(e => e.type === 'arc');
  assert.ok(Math.abs(b.r - 10) < 1e-6);
  assert.ok(M.pointOf(back, b.p1) && M.pointOf(back, b.p2));
});

// R5: панель хранит скетч БЕЗ операций — иначе 2-я сессия 2D-режима добавляет
// операции повторно и они размножаются (траектория 2→4 элемента, профиль 4→8)
test('sketchWithoutOps: в панель пишем чертёж, операции живут в cuts/holes', () => {
  const p = {
    thickness: 16,
    contour: { ccw: true, elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 300, y: 0 } },
      { t: 'line', p1: { x: 300, y: 0 }, p2: { x: 300, y: 200 } },
      { t: 'line', p1: { x: 300, y: 200 }, p2: { x: 0, y: 200 } },
      { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } }
    ] },
    holes: [{ x: 50, y: 40, z: 0, d: 10, r: 5, depth: 16, mode: '0', dx: 0, dy: 0, dz: 1 }],
    cuts: [{ type: '0', front: 1, ptype: '3', w: 8, d: 6, traj: { ccw: true, elems: [{ t: 'line', p1: { x: 100, y: 50 }, p2: { x: 160, y: 50 } }] }, prof: null }]
  };
  const sk = contourToSketchModel(p.contour);
  opsToSketch(p, 16, sk);
  const isOp = e => e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut');
  const opsCount = sk.entities.filter(isOp).length;
  assert.ok(opsCount > 0, 'в скетче есть операции');

  const clean = sketchWithoutOps(sk);
  assert.equal(clean.entities.filter(isOp).length, 0, 'операций в сохранённом скетче нет');
  assert.ok(clean.points.length > 0, 'точки контура остались');
  assert.ok(clean.entities.length > 0, 'контур остался');

  // 2-я сессия: операции добавляются заново — без дублей
  const sk2 = opsToSketch(p, 16, clean);
  assert.equal(sk2.entities.filter(isOp).length, opsCount, 'операции не размножились');
});

test('sketchWithoutOps: ограничения на удалённые операции не остаются', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0);
  const op = M.addLine(sk, a, b, { role: 'cut', idx: 0, side: 'top' });
  sk.constraints.push({ type: 'horizontal', refs: [M.E(op)] });
  sk.dims.push({ constraint: 1, x: 5, y: 0, label: { x: 5, y: 0 }, text: '10' });
  const clean = sketchWithoutOps(sk);
  assert.equal(clean.entities.length, 0);
  assert.equal(clean.constraints.length, 0, 'ограничение на операцию убрано');
  assert.equal(clean.dims.length, 0, 'размер на операцию убран');
});

test('profile stays in cut.prof and never becomes sketch entities', () => {
  const p = {
    thickness: 16,
    contour: { ccw: true, elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 300, y: 0 } },
      { t: 'line', p1: { x: 300, y: 0 }, p2: { x: 300, y: 200 } },
      { t: 'line', p1: { x: 300, y: 200 }, p2: { x: 0, y: 200 } },
      { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } }
    ] },
    holes: [],
    cuts: [{
      type: '0', front: 1, ptype: '1', w: 8, d: 6,
      traj: { ccw: true, elems: [{ t: 'line', p1: { x: 100, y: 50 }, p2: { x: 160, y: 50 } }] },
      prof: { ccw: true, elems: [
        { t: 'line', p1: { x: 0, y: 10 }, p2: { x: 8, y: 10 } },
        { t: 'line', p1: { x: 8, y: 10 }, p2: { x: 8, y: 16 } },
        { t: 'line', p1: { x: 8, y: 16 }, p2: { x: 0, y: 16 } },
        { t: 'line', p1: { x: 0, y: 16 }, p2: { x: 0, y: 10 } }
      ] }
    }]
  };
  const sk = contourToSketchModel(p.contour);
  opsToSketch(p, 16, sk);
  const profileCount = () => sk.entities.filter(e => e.meta && e.meta.role === 'profile').length;
  assert.equal(profileCount(), 0, 'профиль не создаёт сущности скетча');

  // Сохранение панели хранит только чертёж; профиль остаётся в cut.prof.
  const saved = sketchWithoutOps(sk);
  assert.equal(saved.entities.some(e => e.meta && e.meta.role === 'profile'), false);
  assert.equal(saved.entities.some(e => e.meta && (e.meta.role === 'cut' || e.meta.role === 'hole')), false);

  // Повторное открытие не добавляет ни траекторию, ни профиль дважды.
  opsToSketch(p, 16, saved);
  assert.equal(saved.entities.filter(e => e.meta && e.meta.role === 'profile').length, 0);
  const total = sk.entities.length;
  opsToSketch(p, 16, sk);
  assert.equal(profileCount(), 0, 'profile entities must not be appended');
  assert.equal(sk.entities.length, total, 'reopening must be idempotent');
});

// contourArea: знак = положительный для counter-clockwise, дуги считаются по dir
test('contourArea: прямые и дуги в одном масштабе', () => {
  const rect = elems => contourArea(elems);
  const ccw = [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 10, y: 10 } },
    { t: 'line', p1: { x: 10, y: 10 }, p2: { x: 0, y: 10 } },
    { t: 'line', p1: { x: 0, y: 10 }, p2: { x: 0, y: 0 } }
  ];
  assert.ok(rect(ccw) > 0, 'ccw → положительный знак');
  assert.ok(rect([...ccw].reverse().map(e => ({ t: 'line', p1: e.p2, p2: e.p1 }))) < 0, 'обратный обход → отрицательный');
  assert.ok(Math.abs(rect(ccw) - 100) < 1e-6, 'площадь 10×10');
  // дуга по часовой стрелке даёт отрицательный вклад
  const arcCw = { t: 'arc', c: { x: 0, y: 0 }, p1: { x: 10, y: 0 }, p2: { x: 0, y: 10 }, r: 10, dir: false };
  assert.ok(rect([arcCw]) < 0, 'dir=0 → отрицательный');
  const arcCcw = { ...arcCw, dir: true };
  assert.ok(rect([arcCcw]) > 0, 'dir=1 → положительный');
});
