/**
 * Юнит-тесты итерации 46 — дуга по ТРЁМ точкам (начало, вершина, конец).
 *
 * Модуль `src/sketch/arc3.js` — чистая геометрия (без DOM и без node-API):
 *   circumcircle3(p1, p2, p3) — окружность через три точки;
 *   arcThrough3(p1, apex, p2)  — центр, радиус и направление обхода дуги;
 *   arcMidPoint(c, p1, p2, dir) — СЕРЕДИНА дуги (по направлению обхода).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { arcThrough3, circumcircle3, arcMidPoint } from '../src/geom/arc3.js';
import * as M from '../src/sketch/model.js';
import { solve } from '../src/sketch/solver.js';
import { opsToSketch } from '../src/sketch/ops.js';
import { gripsOf, gripTarget, removeGrip, splitEntityAt } from '../src/sketch/grips.js';
import { contourToSketchModel, sketchToContour, sketchToContourFlat } from '../src/sketch/bazis.js';
import { snapCandidates } from '../src/sketch/snap.js';
import { replacePointRef } from '../src/ops/world-rules.js';
import { applyFillet } from '../src/sketch/shapeops.js';

test('окружность через три точки', () => {
  const cc = circumcircle3({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 });
  assert.ok(cc);
  assert.ok(Math.abs(cc.x - 5) < 1e-9, 'центр по X');
  assert.ok(Math.abs(cc.y - 0) < 1e-9, 'центр по Y');
  assert.ok(Math.abs(cc.r - 5) < 1e-9, 'радиус');
});

test('коллинеарные точки — дуги нет', () => {
  assert.equal(circumcircle3({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }), null);
  assert.equal(arcThrough3({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }), null);
});

test('дуга по трём точкам: концы и вершина на дуге', () => {
  const p1 = { x: 0, y: 0 }, apex = { x: 5, y: 5 }, p2 = { x: 10, y: 0 };
  const g = arcThrough3(p1, apex, p2);
  assert.ok(g);
  assert.ok(Math.abs(Math.hypot(p1.x - g.c.x, p1.y - g.c.y) - g.r) < 1e-9, 'начало на окружности');
  assert.ok(Math.abs(Math.hypot(p2.x - g.c.x, p2.y - g.c.y) - g.r) < 1e-9, 'конец на окружности');
  assert.ok(Math.abs(Math.hypot(apex.x - g.c.x, apex.y - g.c.y) - g.r) < 1e-9, 'вершина на окружности');
});

test('инверсия четверти: вершина по другую сторону хорды — другой обход', () => {
  const p1 = { x: 0, y: 0 }, p2 = { x: 10, y: 0 };
  const up = arcThrough3(p1, { x: 5, y: 5 }, p2);
  const down = arcThrough3(p1, { x: 5, y: -5 }, p2);
  assert.notEqual(up.dir, down.dir, 'направление обхода инвертируется');
  assert.ok(Math.abs(up.r - down.r) < 1e-9, 'радиус тот же');
  assert.ok(Math.abs(up.c.x - down.c.x) < 1e-9 && Math.abs(up.c.y - down.c.y) < 1e-9,
    'центр той же окружности');
});

test('середина дуги лежит на дуге', () => {
  const p1 = { x: 0, y: 0 }, p2 = { x: 10, y: 0 };
  const g = arcThrough3(p1, { x: 5, y: 5 }, p2);
  const m = arcMidPoint(g.c, p1, p2, g.dir);
  assert.ok(Math.abs(Math.hypot(m.x - g.c.x, m.y - g.c.y) - g.r) < 1e-9, 'середина на окружности');
  assert.ok(Math.abs(m.x - 5) < 1e-9 && Math.abs(m.y - 5) < 1e-9,
    'середина полуокружности — над хордой (на самой дуге), а не под ней');
});

/* ===================== точка-вершина в модели ===================== */

test('дуга из Базиса получает точку-вершину', () => {
  const panel = {
    thickness: 16,
    cuts: [{
      ptype: 3, front: 1, w: 4, d: 6,
      traj: {
        ccw: 0,
        elems: [{ t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: true }],
      },
    }],
  };
  const sk = opsToSketch(panel, 16);
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  assert.ok(arc.meta && arc.meta.apex != null, 'вершина записана в meta');
  const apex = M.pointOf(sk, arc.meta.apex);
  assert.ok(apex, 'точка-вершина существует');
  const c = M.pointOf(sk, arc.c);
  assert.ok(Math.abs(Math.hypot(apex.x - c.x, apex.y - c.y) - arc.r) < 1e-6, 'вершина на дуге');
  assert.ok(M.entityPoints(arc).includes(arc.meta.apex), 'вершина — зависимая точка дуги');
});

test('дуга из Базиса: операция добавляет вершину, не теряя мета операции', () => {
  const panel = {
    thickness: 16,
    cuts: [{
      ptype: 3, front: 1, w: 4, d: 6,
      traj: {
        ccw: 0,
        elems: [{ t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: true }],
      },
    }],
  };
  const sk = opsToSketch(panel, 16);
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.equal(arc.meta.role, 'cut', 'роль операции на месте');
  assert.equal(arc.meta.idx, 0, 'индекс операции на месте');
  assert.equal(arc.meta.side, 'top', 'сторона грани на месте');
});

/* ===================== ручка вершины ===================== */

/** Дуга с вершиной: центр (0,0), начало (10,0), конец (0,10), вершина (10,10). */
function arcWithApex() {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 10, 0);
  const p2 = M.addPoint(sk, 0, 10);
  const apex = M.addPoint(sk, 10, 10);
  const id = M.addArc(sk, c, p1, p2, 10, true, { apex });
  return { sk, id, c, p1, p2, apex };
}

test('ручка дуги тянет вершину, а не центр', () => {
  const { sk, id, apex } = arcWithApex();
  const e = M.entityOf(sk, id);
  const g = gripsOf(sk, e).find(x => x.key === 'c');
  assert.ok(g, 'ручка «центр» есть');
  assert.equal(g.kind, 'apex', 'ручка стала вершиной');
  assert.equal(g.ptId, apex, 'ручка тянет точку-вершину');
  assert.ok(Math.abs(g.x - 10) < 1e-9 && Math.abs(g.y - 10) < 1e-9, 'ручка на месте вершины');
  const t = gripTarget(sk, { ...g, entityId: id });
  assert.equal(t.mode, 'arcApex', 'режим перетаскивания — вершина');
  assert.deepEqual(t.points, [apex], 'двигается только точка-вершина');
});

test('дуга без вершины сохраняет прежнюю ручку центра', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const a = M.addPoint(sk, 50, 0);
  const b = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, a, b, 50, true);
  const g = gripsOf(sk, M.entityOf(sk, id)).find(x => x.key === 'c');
  assert.equal(g.kind, 'center', 'старая дуга — ручка центра');
  assert.equal(gripTarget(sk, { ...g, entityId: id }).mode, 'point', 'перетаскивание точки');
});

test('вершину дуги удалить нельзя', () => {
  const { sk, id } = arcWithApex();
  const g = gripsOf(sk, M.entityOf(sk, id)).find(x => x.key === 'c');
  const r = removeGrip(sk, { ...g, entityId: id });
  assert.equal(r.ok, false);
  assert.ok(r.error, 'сообщение об ошибке');
});

test('ручка радиуса дуги не совпадает с вершиной — обе схватываются', () => {
  /* Вершина дуги из Базиса — это середина дуги; если ручка радиуса стоит там
     же, вершину не схватить (ручки перекрываются). */
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const a = M.addPoint(sk, 50, 0);
  const b = M.addPoint(sk, 0, 50);
  const mid = arcMidPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, true);
  const apex = M.addPoint(sk, mid.x, mid.y);
  const id = M.addArc(sk, c, a, b, 50, true, { apex });
  const gs = gripsOf(sk, M.entityOf(sk, id));
  const gApex = gs.find(x => x.kind === 'apex');
  const gMid = gs.find(x => x.kind === 'mid');
  assert.ok(gApex && gMid, 'есть и вершина, и ручка радиуса');
  assert.ok(Math.hypot(gApex.x - gMid.x, gApex.y - gMid.y) > 1e-6,
    'ручки не на одном месте');
  assert.ok(Math.abs(Math.hypot(gMid.x - 0, gMid.y - 0) - 50) < 1e-6,
    'ручка радиуса — на окружности (расстояние от центра = радиус)');
});

/* ===================== дуга КОНТУРА детали ===================== */

test('дуга контура детали получает точку-вершину', () => {
  const contour = {
    elems: [{ t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: true }],
  };
  const sk = contourToSketchModel(contour);
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  assert.ok(arc.meta && arc.meta.apex != null, 'вершина записана в meta');
  assert.equal(arc.meta.loop, 0, 'loop контура сохранён');
  const apex = M.pointOf(sk, arc.meta.apex);
  const c = M.pointOf(sk, arc.c);
  assert.ok(apex && c, 'точки есть');
  assert.ok(Math.abs(Math.hypot(apex.x - c.x, apex.y - c.y) - arc.r) < 1e-6, 'вершина на дуге');
  assert.ok(M.entityPoints(arc).includes(arc.meta.apex), 'вершина — зависимая точка дуги');
});

test('дуга контура детали: ручка «центр» стала ручкой вершины', () => {
  const contour = {
    elems: [{ t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: true }],
  };
  const sk = contourToSketchModel(contour);
  const arc = sk.entities.find(e => e.type === 'arc');
  const g = gripsOf(sk, arc).find(x => x.key === 'c');
  assert.equal(g.kind, 'apex', 'ручка стала вершиной');
  assert.equal(gripTarget(sk, { ...g, entityId: arc.id }).mode, 'arcApex', 'режим — вершина');
});

test('разбиение дуги с вершиной: у каждой половины своя вершина на своей дуге', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const mid = arcMidPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, true);
  const apex = M.addPoint(sk, mid.x, mid.y);
  const id = M.addArc(sk, c, p1, p2, 50, true, { apex });
  const e = M.entityOf(sk, id);
  const at = { x: 50 * Math.cos(Math.PI / 4), y: 50 * Math.sin(Math.PI / 4) };
  const res = splitEntityAt(sk, e, at);
  assert.ok(res, 'дуга разбита');
  const arcs = sk.entities.filter(x => x.type === 'arc');
  assert.equal(arcs.length, 2, 'две дуги');
  const apexIds = new Set();
  for (const a of arcs) {
    assert.ok(a.meta && a.meta.apex != null, 'у каждой дуги своя вершина');
    apexIds.add(a.meta.apex);
    const ap = M.pointOf(sk, a.meta.apex);
    const cc = M.pointOf(sk, a.c);
    assert.ok(Math.abs(Math.hypot(ap.x - cc.x, ap.y - cc.y) - a.r) < 1e-6,
      'вершина лежит на своей дуге');
  }
  assert.equal(apexIds.size, 2, 'вершины разные (у каждой дуги своя)');
});
/* ===================== F1: середина дуги на секторе > 180° ===================== */

test('середина дуги на секторе > 180°: на дуге, а не на дополняющем секторе', () => {
  /* Конфигурация из брифа фикс-раунда 2: сектор 314,76° (дуга проходит по
     верхней стороне хорды). «Середина по короткой дуге» дала бы (5,−1) —
     на другой половине окружности, то есть ВНЕ дуги. */
  const p1 = { x: 0, y: 0 }, apex = { x: -8, y: 12 }, p2 = { x: 10, y: 0 };
  const g = arcThrough3(p1, apex, p2);
  assert.ok(g, 'дуга построена');
  assert.ok(Math.abs(g.c.x - 5) < 1e-9 && Math.abs(g.c.y - 12) < 1e-9, 'центр (5,12)');
  assert.ok(Math.abs(g.r - 13) < 1e-9, 'радиус 13');
  const m = arcMidPoint(g.c, p1, p2, g.dir);
  assert.ok(m, 'середина есть');
  assert.ok(Math.abs(Math.hypot(m.x - g.c.x, m.y - g.c.y) - g.r) < 1e-9, 'середина на окружности');
  assert.ok(Math.abs(m.x - 5) < 1e-6 && Math.abs(m.y - 25) < 1e-6, 'середина (5,25) — на самой дуге');
  /* Главная проверка: дуга через найденную середину = та же самая дуга. */
  const g2 = arcThrough3(p1, m, p2);
  assert.ok(Math.abs(g2.c.x - g.c.x) < 1e-6 && Math.abs(g2.c.y - g.c.y) < 1e-6, 'центр тот же');
  assert.ok(Math.abs(g2.r - g.r) < 1e-6, 'радиус тот же');
  assert.equal(g2.dir, g.dir, 'направление обхода то же');
});

/* ===================== F4: setArcApex сохраняет мета ===================== */

test('setArcApex сохраняет мета операции', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, p1, p2, 50, true, { role: 'cut', idx: 0, side: 'top' });
  const e = M.entityOf(sk, id);
  M.setArcApex(sk, e, null);
  assert.equal(e.meta.role, 'cut', 'роль операции на месте');
  assert.equal(e.meta.idx, 0, 'индекс операции на месте');
  assert.equal(e.meta.side, 'top', 'сторона грани на месте');
  assert.ok(e.meta.apex != null, 'вершина заведена');
  const ap = M.pointOf(sk, e.meta.apex);
  const cc = M.pointOf(sk, e.c);
  assert.ok(Math.abs(Math.hypot(ap.x - cc.x, ap.y - cc.y) - e.r) < 1e-6, 'вершина на дуге');
});

/* ===================== F5: склейка переносит вершину ===================== */

test('склейка совпавших точек переносит вершину дуги на выжившую точку', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const mid = arcMidPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, true);
  const twin = M.addPoint(sk, mid.x, mid.y);   // представитель кластера (id меньше)
  const apex = M.addPoint(sk, mid.x, mid.y);   // вершина дуги (id больше) — её склеят
  const id = M.addArc(sk, c, p1, p2, 50, true, { apex });
  const e = M.entityOf(sk, id);
  const res = M.weldPoints(sk, 0.01, new Set([apex]));
  assert.ok(res.merged > 0, `точки склеены (${res.merged})`);
  assert.equal(e.meta.apex, twin, 'вершина перенесена на выжившую точку');
  assert.ok(!M.pointOf(sk, apex), 'удалённой точки больше нет');
  assert.ok(M.entityPoints(e).includes(twin), 'в entityPoints — выжившая точка');
  assert.ok(!M.entityPoints(e).includes(apex), 'удалённого id в entityPoints нет');
});

/* ===================== F6: вершина в привязке и ссылках ===================== */

test('вершина дуги — кандидат привязки', () => {
  const { sk, id, apex } = arcWithApex();
  const cands = snapCandidates(sk, [M.entityOf(sk, id)], {});
  assert.ok(cands.some(x => x.kind === 'point' && x.id === apex), 'вершина среди кандидатов');
});

test('replacePointRef перенаправляет вершину дуги', () => {
  const e = { type: 'arc', c: 1, p1: 2, p2: 3, meta: { apex: 4 } };
  replacePointRef(e, 4, 9);
  assert.equal(e.meta.apex, 9, 'ссылка на вершину перенаправлена');
});

/* ===================== F8: дуга инструмента получает вершину ===================== */

test('дуга скругления (инструмент) получает точку-вершину', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  const v = M.addPoint(sk, 100, 0);
  const d = M.addPoint(sk, 100, 100);
  const l1 = M.addLine(sk, a, v);
  const l2 = M.addLine(sk, v, d);
  const res = applyFillet(sk, l1, l2, 20);
  assert.ok(res.ok, 'скругление построено');
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга скругления есть');
  assert.ok(arc.meta && arc.meta.apex != null, 'у дуги скругления есть вершина');
  const ap = M.pointOf(sk, arc.meta.apex);
  const cc = M.pointOf(sk, arc.c);
  assert.ok(Math.abs(Math.hypot(ap.x - cc.x, ap.y - cc.y) - arc.r) < 1e-6, 'вершина на дуге');
});

/* ===================== F8-бис: вершина не меняет выгрузку контура ===================== */

test('вершина дуги контура не меняет выгрузку панели', () => {
  const contour = {
    elems: [{ t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: true }],
  };
  const sk = contourToSketchModel(contour);
  const out = sketchToContour(sk);
  assert.ok(out && out.elems.length === 1, 'в контуре столько же элементов');
  assert.equal(out.elems[0].t, 'arc', 'элемент контура — дуга');
  assert.ok(out.elems[0].c && out.elems[0].r, 'дуга выгружается по c/r (вершины в выгрузке нет)');
});

/* ===================== F7: мета дуги = тип линии + вершина ===================== */

test('мета дуги: тип линии и вершина вместе (arcMeta)', () => {
  const m1 = M.arcMeta({ aux: true }, 42);
  assert.equal(m1.aux, true, 'признак «вспомогательная линия» на месте');
  assert.equal(m1.apex, 42, 'вершина на месте');
  const m2 = M.arcMeta(null, 42);
  assert.equal(m2.aux, undefined, 'без типа линии — нет aux');
  assert.equal(m2.apex, 42, 'вершина на месте');
  const m3 = M.arcMeta({ aux: true }, null);
  assert.equal(m3.aux, true, 'тип линии остался');
  assert.equal(m3.apex, undefined, 'без вершины — нет apex');
});

/* ============ независимость вершины дуги контура (F8-бис) ============ */

test('вершина дуги контура — независимая точка, не узел контура', () => {
  /* Контур: сначала ПРЯМАЯ с узлом ровно в середине будущей дуги, потом сама
     дуга. Если вершина бралась бы из узлов контура (addPointDedup), она
     совпала бы с узлом прямой — и перетаскивание вершины тянуло бы за собой
     элемент контура. */
  const contour = {
    elems: [
      { t: 'line', p1: { x: 50, y: 50 }, p2: { x: 50, y: 100 } },
      { t: 'arc', c: { x: 50, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, r: 50, dir: false }
    ]
  };
  const sk = contourToSketchModel(contour);
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc && arc.meta && arc.meta.apex != null, 'у дуги есть вершина');
  /* Узлы контура — ГЕОМЕТРИЧЕСКИЕ точки элементов (c/p1/p2). Вершина дуги в
     этот список не входит по построению — иначе проверка была бы
     самообманывающейся (исключение по id исключало бы и общий узел). */
  const nodeIds = new Set();
  for (const e of sk.entities) {
    if (e.type === 'arc') { nodeIds.add(e.c); nodeIds.add(e.p1); nodeIds.add(e.p2); }
    else if (e.type === 'line') { nodeIds.add(e.p1); nodeIds.add(e.p2); }
  }
  assert.ok(!nodeIds.has(arc.meta.apex), 'вершина — не узел контура');
  const ap = M.pointOf(sk, arc.meta.apex);
  assert.ok(Math.abs(ap.x - 50) < 1e-6 && Math.abs(ap.y - 50) < 1e-6, 'вершина в середине дуги (50,50)');
  /* Выгрузка панели не меняется: элементов столько же, вершина не протекает. */
  const flat = sketchToContourFlat(sk);
  assert.ok(flat && flat.elems.length === 2, 'в выгрузке столько же элементов');
  assert.ok(!JSON.stringify(flat.elems).includes('apex'), 'вершина в выгрузку не попала');
});

/* ============ итерация 49 (G): производные величины дуги ============ */

/**
 * Дуга по трём точкам — реальные координаты из жалобы пользователя
 * (панель Test.model.xml, uid=3993, дуга операции cut:0).
 */
function arc3Real() {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 565.281, 1010.432);
  const p1 = M.addPoint(sk, 281.475, 1216.644);
  const p2 = M.addPoint(sk, 776.691, 730.4761);
  const apex = M.addPoint(sk, 319.5168, 760.0939);
  const id = M.addArc(sk, c, p1, p2, 350.812, true, { apex });
  return { sk, id, c, p1, p2, apex };
}

/** Снимок позиций точек — как snapPoints() в ui.js. */
function snapOf(sk) {
  const out = {};
  for (const p of sk.points) out[p.id] = { x: p.x, y: p.y };
  return out;
}

test('syncArcDerived: центр/радиус/направление выводятся из трёх точек', () => {
  const { sk, id, apex } = arc3Real();
  const e = M.entityOf(sk, id);
  const ap = M.pointOf(sk, apex);
  ap.x += 40; ap.y -= 25;                       // вершина поехала
  const ok = M.syncArcDerived(sk, e);
  assert.ok(ok, 'пересчитано');
  const g = arcThrough3(M.pointOf(sk, e.p1), { x: ap.x, y: ap.y }, M.pointOf(sk, e.p2));
  const c = M.pointOf(sk, e.c);
  assert.ok(Math.abs(c.x - g.c.x) < 1e-9 && Math.abs(c.y - g.c.y) < 1e-9,
    'центр — производная от трёх точек');
  assert.ok(Math.abs(e.r - g.r) < 1e-9, 'радиус — производная');
  assert.equal(e.dir, g.dir, 'направление обхода — производная');
  assert.ok(Math.abs(Math.hypot(ap.x - c.x, ap.y - c.y) - e.r) < 1e-6,
    'вершина лежит на дуге (инвариант)');
});

test('syncArcDerived: общий центр не двигается — дуга получает свой', () => {
  /* Пара дуг одной окружности (центр — общий узел, 32 из 257 дуг корпуса).
     Общий узел двигать нельзя: растянется чужая дуга. */
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const a1 = M.addPoint(sk, 50, 0);
  const b1 = M.addPoint(sk, 0, 50);
  const m1 = arcMidPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, true);
  const ap1 = M.addPoint(sk, m1.x, m1.y);
  const id1 = M.addArc(sk, c, a1, b1, 50, true, { apex: ap1 });
  const a2 = M.addPoint(sk, 0, 50);
  const b2 = M.addPoint(sk, -50, 0);
  const m2 = arcMidPoint({ x: 0, y: 0 }, { x: 0, y: 50 }, { x: -50, y: 0 }, true);
  const ap2 = M.addPoint(sk, m2.x, m2.y);
  M.addArc(sk, c, a2, b2, 50, true, { apex: ap2 });   // тот же центр — общий узел
  const e1 = M.entityOf(sk, id1);
  assert.ok(M.isSharedPoint(sk, e1, e1.c), 'центр общий (проверка постановки)');

  const ap = M.pointOf(sk, ap1);
  ap.x += 30; ap.y += 10;                        // вершина первой дуги поехала
  const ok = M.syncArcDerived(sk, e1);
  assert.ok(ok, 'пересчитано');
  const shared = M.pointOf(sk, c);
  assert.ok(Math.abs(shared.x) < 1e-12 && Math.abs(shared.y) < 1e-12,
    'общий центр не сдвинут — чужая дуга не пострадала');
  assert.notEqual(e1.c, c, 'первая дуга получила свой центр');
  const own = M.pointOf(sk, e1.c);
  const g = arcThrough3(M.pointOf(sk, e1.p1), { x: ap.x, y: ap.y }, M.pointOf(sk, e1.p2));
  assert.ok(Math.hypot(own.x - g.c.x, own.y - g.c.y) < 1e-9,
    'свой центр стоит на месте производной');
});

test('syncArcDeriveds: пересчитываются только дуги со сдвинутыми параметрами', () => {
  const sk = M.createSketch();
  const c1 = M.addPoint(sk, 0, 0);
  const a1 = M.addPoint(sk, 50, 0);
  const b1 = M.addPoint(sk, 0, 50);
  const m1 = arcMidPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, true);
  const ap1 = M.addPoint(sk, m1.x, m1.y);
  const e1 = M.addArc(sk, c1, a1, b1, 50, true, { apex: ap1 });
  const c2 = M.addPoint(sk, 200, 0);
  const a2 = M.addPoint(sk, 250, 0);
  const b2 = M.addPoint(sk, 200, 50);
  const m2 = arcMidPoint({ x: 200, y: 0 }, { x: 250, y: 0 }, { x: 200, y: 50 }, true);
  const ap2 = M.addPoint(sk, m2.x, m2.y);
  M.addArc(sk, c2, a2, b2, 50, true, { apex: ap2 });

  const before = snapOf(sk);
  const n0 = M.syncArcDeriveds(sk, before);
  assert.equal(n0, 0, 'нетронутые дуги не пересчитываются');

  M.pointOf(sk, ap1).x += 12;                   // поехала только вершина первой дуги
  const n1 = M.syncArcDeriveds(sk, before);
  assert.equal(n1, 1, 'пересчитана только сдвинутая дуга');
  const e = M.entityOf(sk, e1);
  const c = M.pointOf(sk, e.c);
  const ap = M.pointOf(sk, e.meta.apex);
  assert.ok(Math.abs(Math.hypot(ap.x - c.x, ap.y - c.y) - e.r) < 1e-6,
    'вершина первой дуги на дуге');
});

test('syncArcDeriveds: пересчитывает и дугу, у которой решатель сдвинул ЦЕНТР', () => {
  const { sk, id, c } = arc3Real();
  const e = M.entityOf(sk, id);
  const before = snapOf(sk);
  M.pointOf(sk, c).x += 25;                     // решатель сдвинул центр
  const n = M.syncArcDeriveds(sk, before);
  assert.equal(n, 1, 'дуга пересчитана');
  const cp = M.pointOf(sk, c);
  const g = arcThrough3(M.pointOf(sk, e.p1),
    { x: M.pointOf(sk, e.meta.apex).x, y: M.pointOf(sk, e.meta.apex).y },
    M.pointOf(sk, e.p2));
  assert.ok(Math.hypot(cp.x - g.c.x, cp.y - g.c.y) < 1e-9,
    'центр снова производная от трёх точек');
});

test('решатель: перенос конца не тянет второй конец и вершину', () => {
  /* Ключевой тест жалобы G: раньше жёсткая строка «|c−b| − |c−a| = 0»
     перераспределяла перенос на второй конец (16.62 мм на переносе 120 мм). */
  const { sk, c, p1, p2, apex } = arc3Real();
  const before = snapOf(sk);
  const stay = { ...before };
  const cur = M.pointOf(sk, p2);
  const tgt = { id: p2, x: cur.x + 120, y: cur.y };
  delete stay[p2];
  const r = solve(sk, {
    fixed: { [p2]: { x: tgt.x, y: tgt.y } },
    stay, drag: [tgt], reference: stay
  });
  assert.ok(r.ok, 'расчёт выполнен (остаток ' + r.residual + ')');
  const P = id => r.sketch.points.find(p => p.id === id);
  const d = id => Math.hypot(P(id).x - before[id].x, P(id).y - before[id].y);
  assert.ok(d(p1) < 1e-6, 'второй конец на месте (сдвиг ' + d(p1).toFixed(6) + ' мм)');
  assert.ok(d(apex) < 1e-6, 'вершина на месте (сдвиг ' + d(apex).toFixed(6) + ' мм)');
  assert.ok(Math.abs(P(p2).x - tgt.x) < 1e-6, 'перенесённый конец дошёл до цели');
  /* Центр — производная: после расчёта он пересчитывается по трём точкам
     (model.js → syncArcDerived; это делает ui.js после solveNow). */
  const e = r.sketch.entities.find(x => x.type === 'arc');
  assert.ok(M.syncArcDerived(r.sketch, e), 'производные пересчитаны');
  const g = arcThrough3(P(p1), { x: P(apex).x, y: P(apex).y }, P(p2));
  assert.ok(Math.hypot(P(c).x - g.c.x, P(c).y - g.c.y) < 1e-9,
    'центр стоит на месте производной (окружности через три точки)');
});

test('решатель: после переноса конца вершина остаётся на дуге', () => {
  const { sk, c, p1, p2, apex } = arc3Real();
  const before = snapOf(sk);
  const stay = { ...before };
  const cur = M.pointOf(sk, p2);
  const tgt = { id: p2, x: cur.x - 90, y: cur.y + 40 };
  delete stay[p2];
  const r = solve(sk, {
    fixed: { [p2]: { x: tgt.x, y: tgt.y } },
    stay, drag: [tgt], reference: stay
  });
  assert.ok(r.ok, 'расчёт выполнен');
  const e = r.sketch.entities.find(x => x.type === 'arc');
  assert.ok(M.syncArcDerived(r.sketch, e), 'производные пересчитаны');
  const P = id => r.sketch.points.find(p => p.id === id);
  const r3 = Math.hypot(P(c).x - P(p1).x, P(c).y - P(p1).y);
  assert.ok(Math.abs(r3 - Math.hypot(P(c).x - P(p2).x, P(c).y - P(p2).y)) < 1e-6,
    'оба конца на одной окружности');
  assert.ok(Math.abs(Math.hypot(P(apex).x - P(c).x, P(apex).y - P(c).y) - r3) < 1e-6,
    'вершина на дуге');
});

test('ограничение «касание» считает ПРОИЗВОДНЫЙ центр дуги, а не точку', () => {
  /* У дуги с вершиной центр — производная величина. Ограничение «касание»
     должно считать центр по трём точкам: иначе решатель двигает точку центра
     «под» касание, а пересчёт производных возвращает её на место — касание
     и геометрия дуги противоречат друг другу (замер: уход на 4.04 мм). */
  const sk = M.createSketch();
  const l1 = M.addPoint(sk, 0, 0), l2 = M.addPoint(sk, 100, 0);
  const lineId = M.addLine(sk, l1, l2);
  const a = { x: 20, y: 30 }, b = { x: 80, y: 30 }, ap = { x: 50, y: 60 };
  const g = arcThrough3(a, ap, b);
  const cId = M.addPoint(sk, g.c.x, g.c.y);
  const p1 = M.addPoint(sk, a.x, a.y), p2 = M.addPoint(sk, b.x, b.y);
  const apId = M.addPoint(sk, ap.x, ap.y);
  const arcId = M.addArc(sk, cId, p1, p2, g.r, g.dir, { apex: apId });
  sk.constraints.push({ type: 'tangentLineCircle', refs: ['e' + lineId, 'e' + arcId] });
  /* Центр-ТОЧКА устарел (разошёлся с тремя точками) — как после правки дуги. */
  M.pointOf(sk, cId).y += 10;
  const r = solve(sk, {});
  assert.ok(r.ok, 'расчёт выполнен (остаток ' + r.residual + ')');
  const cAfter = M.pointOf(r.sketch, cId);
  assert.ok(Math.abs(cAfter.y - 40) < 1e-6,
    'точка центра не двигалась решателем — касание считано по производному центру (y=' + cAfter.y.toFixed(3) + ')');
  const cen = arcThrough3(M.pointOf(r.sketch, p1),
    { x: M.pointOf(r.sketch, apId).x, y: M.pointOf(r.sketch, apId).y },
    M.pointOf(r.sketch, p2)).c;
  assert.ok(Math.abs(cen.y - 30) < 1e-6, 'производный центр на месте');
  const line = M.entityOf(r.sketch, lineId);
  assert.ok(Math.abs(M.pointOf(r.sketch, line.p1).y) < 1e-6, 'прямая не сдвинулась');
});

test('инверсия: вершина через хорду — обход переворачивается (производная)', () => {
  const { sk, id, apex } = arc3Real();
  const e = M.entityOf(sk, id);
  const dir0 = e.dir;
  const ap = M.pointOf(sk, apex);
  const p1 = M.pointOf(sk, e.p1), p2 = M.pointOf(sk, e.p2);
  /* Вершину переносим на другую сторону хорды (симметрично относительно
     середины хорды) — так обход переворачивается. */
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  ap.x = 2 * mx - ap.x; ap.y = 2 * my - ap.y;
  assert.ok(M.syncArcDerived(sk, e), 'пересчитано');
  assert.notEqual(e.dir, dir0, 'направление обхода перевернулось');
  const c = M.pointOf(sk, e.c);
  assert.ok(Math.abs(Math.hypot(ap.x - c.x, ap.y - c.y) - e.r) < 1e-6,
    'вершина на дуге после инверсии');
});

/* ============ replaceEntity: своя вершина новой дуги ============ */

test('replaceEntity: новая дуга получает свою вершину (без висячей ссылки)', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, p1, p2, 50, true, { role: 'cut', idx: 3, side: 'left', loop: 2 });
  const e = M.entityOf(sk, id);
  const oldApex = M.setArcApex(sk, e, null);      // у старой дуги есть вершина
  assert.ok(oldApex != null, 'у старой дуги есть вершина');
  const ids = M.replaceEntity(sk, id, [
    { type: 'arc', c: { x: 10, y: 10 }, p1: { x: 60, y: 10 }, p2: { x: 10, y: 60 }, r: 50, dir: true },
    { type: 'line', p1: { x: 0, y: 0 }, p2: { x: 20, y: 20 } },
    { type: 'circle', c: { x: 30, y: 30 }, r: 12 }
  ]);
  assert.equal(ids.length, 3, 'созданы дуга, прямая и окружность');
  const ne = M.entityOf(sk, ids[0]);
  assert.ok(ne.meta && ne.meta.apex != null, 'у новой дуги есть вершина');
  assert.ok(M.pointOf(sk, ne.meta.apex), 'вершина указывает на СУЩЕСТВУЮЩУЮ точку');
  /* Вершина — на новой дуге (унаследованная ссылка указывала бы на удалённую
     точку: её id мог бы даже совпасть — точки переиспользуют id). */
  const nc = M.pointOf(sk, ne.c), nap = M.pointOf(sk, ne.meta.apex);
  assert.ok(Math.abs(Math.hypot(nap.x - nc.x, nap.y - nc.y) - ne.r) < 1e-6,
    'вершина лежит на новой дуге');
  assert.equal(ne.meta.role, 'cut', 'мета операции сохранена');
  assert.equal(ne.meta.idx, 3, 'мета операции: idx сохранён');
  assert.equal(ne.meta.side, 'left', 'мета операции: сторона сохранена');
  assert.equal(ne.meta.loop, 2, 'мета операции: контур сохранён');
  /* Мета копируется БЕЗ вершины и для НЕ-дуговых prim'ов: у прямой и
     окружности ключа apex быть не должно (иначе — висячая ссылка на точку
     удалённой сущности), а остальные поля мета — сохраниться. */
  for (const [i, kind] of [[1, 'line'], [2, 'circle']]) {
    const ne2 = M.entityOf(sk, ids[i]);
    assert.ok(ne2 && ne2.type === kind, 'создан prim: ' + kind);
    assert.ok(ne2.meta, 'у ' + kind + ' есть мета');
    assert.ok(!('apex' in ne2.meta), 'у ' + kind + ' в мета НЕТ вершины');
    assert.equal(ne2.meta.role, 'cut', 'у ' + kind + ' сохранена роль операции');
    assert.equal(ne2.meta.idx, 3, 'у ' + kind + ' сохранён idx');
    assert.equal(ne2.meta.side, 'left', 'у ' + kind + ' сохранена сторона');
    assert.equal(ne2.meta.loop, 2, 'у ' + kind + ' сохранён контур');
  }
});

/* ============ общая вершина не пересчитывается ============ */

test('общая вершина (склейка с узлом контура) не пересчитывается — контур цел', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 50, 0);
  const p2 = M.addPoint(sk, 0, 50);
  const id = M.addArc(sk, c, p1, p2, 50, true, {});
  const e = M.entityOf(sk, id);
  const apexId = M.setArcApex(sk, e, null);
  const ap0 = M.pointOf(sk, apexId);
  /* Узел контура в той же точке — после склейки вершина станет этим узлом
     (F5), и пересчитывать её уже нельзя: это узел контура. */
  const nodeId = M.addPoint(sk, ap0.x, ap0.y);
  const lineId = M.addLine(sk, nodeId, M.addPoint(sk, 10, 10));
  M.weldPoints(sk, 0.01, new Set([apexId]));
  /* Склейка: вершина и узел — одна точка (выжил представитель кластера),
     и ею же пользуется прямая контура. */
  const line = M.entityOf(sk, lineId);
  assert.ok(line.p1 === e.meta.apex || line.p2 === e.meta.apex,
    'прямая контура пользуется той же точкой, что и вершина');
  assert.equal(M.isSharedPoint(sk, e, e.meta.apex), true, 'вершина — общий узел');
  const before = { x: M.pointOf(sk, e.meta.apex).x, y: M.pointOf(sk, e.meta.apex).y };
  /* «Решатель сдвинул дугу» — снимок ДО расчёта отличается от текущего. */
  const changed = M.syncArcApex(sk, e, { cx: 100, cy: 100, r: 999, dir: true });
  assert.equal(changed, false, 'пересчёт отказан (вершина общая)');
  const ap1 = M.pointOf(sk, e.meta.apex);
  assert.equal(ap1.x, before.x, 'вершина на месте — узел контура не сдвинут');
  assert.equal(ap1.y, before.y, 'вершина на месте — узел контура не сдвинут');
  /* Своя (необщая) вершина — пересчитывается как обычно. */
  const sk2 = M.createSketch();
  const c2 = M.addPoint(sk2, 0, 0);
  const q1 = M.addPoint(sk2, 50, 0);
  const q2 = M.addPoint(sk2, 0, 50);
  const id2 = M.addArc(sk2, c2, q1, q2, 50, true, {});
  const e2 = M.entityOf(sk2, id2);
  const apex2 = M.setArcApex(sk2, e2, null);
  M.pointOf(sk2, apex2).x = 999;                  // «пользователь куда-то повёл вершину»
  assert.equal(M.isSharedPoint(sk2, e2, apex2), false, 'вершина своя');
  const ok2 = M.syncArcApex(sk2, e2, { cx: 0, cy: 0, r: 999, dir: true });
  assert.equal(ok2, true, 'своя вершина пересчитана');
});
