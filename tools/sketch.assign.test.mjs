// Юнит-тесты итерации 43: назначение сущности (виды по геометрии, профили,
// запись Базиса, параметры операции).
// Итерация 44, задача 4: правка параметра переживает «Применить».
// Итерация 47: «паз с профилем» — сечение из библиотеки профилей и правка
// сечения, нанесённого в скетче.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KINDS_BY_GEOM, KIND_ORDER, chainOf, chainFromEntity, geomKindOf, kindsFor, kindLabel,
  rectProfile, cornerProfile, chamferProfile, filletProfile, profileFor,
  buildNewCut, buildNewHole, paramFields, applyParamTo,
  applyParamEdit, applyEditsToPanel, applySectionEdit, profileIdOf
} from '../src/sketch/opassign.js';
import { kindOfCut } from '../src/ops/kinds.js';
import * as M from '../src/sketch/model.js';

// эталон из public/samples/Test.model.xml читаем через парсер проекта (linkedom — минимальный DOM)
globalThis.DOMParser = DOMParser;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { parseBazisXml } = await import('../src/parse.js');

/** Габарит сечения (профиля операции) — как считывает 3D-сторона. */
function profBox(prof) {
  const elems = (prof && prof.elems) || [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of elems) {
    for (const q of [e.p1, e.p2, e.c]) {
      if (!q) continue;
      if (q.x < x0) x0 = q.x;
      if (q.x > x1) x1 = q.x;
      if (q.y < y0) y0 = q.y;
      if (q.y > y1) y1 = q.y;
    }
  }
  if (!Number.isFinite(x0)) return { x0: 0, x1: 0, y0: 0, y1: 0 };
  return { x0, x1, y0, y1 };
}

/** Сечение со смещением — рисовать «в произвольном месте» панели, как в скетче. */
function shiftProf(prof, dx, dy) {
  const mv = q => ({ ...q, x: q.x + dx, y: q.y + dy });
  return {
    ccw: prof.ccw,
    elems: prof.elems.map(e => ({
      ...e,
      ...(e.p1 ? { p1: mv(e.p1) } : {}),
      ...(e.p2 ? { p2: mv(e.p2) } : {}),
      ...(e.c ? { c: mv(e.c) } : {}),
    })),
  };
}

/** Панель из эталона Test.model.xml (толщина 19) с операциями «Скос 22,5» и «R5». */
function refPanel() {
  const text = readFileSync(join(ROOT, 'public/samples/Test.model.xml')).toString('latin1');
  const model = parseBazisXml(text);
  const panels = [];
  const walk = n => {
    if (!n) return;
    if (n.panel) panels.push(n.panel);
    for (const c of (n.children || [])) walk(c);
  };
  walk(model.root);
  return panels.find(p => (p.cuts || []).some(c => String(c.ptype) === '7')) || null;
}

/* профили сравниваем с эталонными записями model.xml */
const near = (a, b, t = 1e-3) => Math.abs(a - b) <= t;

/** Сравнение списков элементов контура (по координатам). */
function sameElems(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.t !== y.t) return false;
    if (x.t === 'line') {
      if (!near(x.p1.x, y.p1.x) || !near(x.p1.y, y.p1.y)) return false;
      if (!near(x.p2.x, y.p2.x) || !near(x.p2.y, y.p2.y)) return false;
    } else if (x.t === 'arc') {
      if (!near(x.c.x, y.c.x) || !near(x.c.y, y.c.y)) return false;
      if (!near(x.p1.x, y.p1.x) || !near(x.p1.y, y.p1.y)) return false;
      if (!near(x.p2.x, y.p2.x) || !near(x.p2.y, y.p2.y)) return false;
      if (!near(x.r, y.r)) return false;
    }
  }
  return true;
}

test('виды операций по типу геометрии', () => {
  assert.deepEqual(KINDS_BY_GEOM.circle, ['drill']);
  /* «паз с профилем» — замкнутый ИЛИ открытый контур: сечение операции
     рисуют отдельно от траектории, поэтому годится и цепочка (угол/скос),
     и замкнутый профиль (прямоугольный паз). */
  assert.deepEqual(KINDS_BY_GEOM.closed, ['pocket', 'slot', 'corner', 'chamfer', 'fillet', 'profileGroove']);
  assert.deepEqual(KINDS_BY_GEOM.open, ['slot', 'corner', 'chamfer', 'fillet', 'profileGroove']);
  assert.deepEqual(kindsFor('circle'), ['drill']);
  assert.deepEqual(kindsFor('nope'), []);
  assert.equal(kindLabel('pocket'), 'Выборка');
  assert.equal(kindLabel('profileGroove'), 'Паз с профилем');
  assert.equal(KIND_ORDER.indexOf('drill') < KIND_ORDER.indexOf('fillet'), true);
});

test('тип геометрии: окружность / замкнутый контур / траектория / разрыв', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  M.addCircle(sk, c, 5);
  assert.equal(geomKindOf(sk, sk.entities.slice()), 'circle');

  const sk2 = M.createSketch();
  const a = M.addPoint(sk2, 0, 0), b = M.addPoint(sk2, 10, 0), d = M.addPoint(sk2, 10, 10), e = M.addPoint(sk2, 0, 10);
  M.addLine(sk2, a, b); M.addLine(sk2, b, d); M.addLine(sk2, d, e); M.addLine(sk2, e, a);
  assert.equal(geomKindOf(sk2, sk2.entities.slice()), 'closed');

  const sk3 = M.createSketch();
  const p = M.addPoint(sk3, 0, 0), q = M.addPoint(sk3, 10, 0);
  M.addLine(sk3, p, q);
  assert.equal(geomKindOf(sk3, sk3.entities.slice()), 'open');

  // разорванная цепочка — назначать нечего
  const sk4 = M.createSketch();
  const u = M.addPoint(sk4, 0, 0), v = M.addPoint(sk4, 10, 0), w = M.addPoint(sk4, 50, 50);
  M.addLine(sk4, u, v); M.addLine(sk4, w, M.addPoint(sk4, 60, 50));
  assert.equal(geomKindOf(sk4, sk4.entities.slice()), null);
});

test('цепочка выбранных элементов (порядок и направление)', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0), c = M.addPoint(sk, 10, 10);
  const e1 = M.addLine(sk, a, b);
  const l2 = M.addLine(sk, c, b);   // добавлен «наоборот» — цепочка должна развернуть
  const chain = chainOf(sk, sk.entities.slice());
  assert.ok(chain, 'цепочка найдена');
  assert.equal(chain.length, 2);
  assert.equal(chain[0].e.id, e1, 'первый элемент — начало цепочки');
  assert.equal(chain[1].e.id, l2, 'второй элемент — продолжение');
  assert.equal(chain[1].rev, true, 'второй элемент развёрнут');
});

test('профиль прямого паза — как в MEBCOM1245 «Четверть 4×10»', () => {
  const p = rectProfile(4, 12);
  assert.equal(p.ccw, true);
  assert.equal(p.elems.length, 4);
  assert.deepEqual(p.elems[0].p1, { x: 0, y: 0 });
  assert.deepEqual(p.elems[0].p2, { x: 4, y: 0 });
  assert.deepEqual(p.elems[2].p2, { x: 0, y: 12 });
});

test('профиль углового паза — как в Test.model.xml (угол 30°, thk 19)', () => {
  const p = cornerProfile(30, 19);
  assert.equal(p.ccw, true);
  assert.equal(p.elems.length, 3);
  assert.deepEqual(p.elems[0].p1, { x: 0, y: 19 });
  assert.deepEqual(p.elems[0].p2, { x: 0, y: 0 });
  assert.ok(near(p.elems[1].p2.x, 10.97, 0.01), 'ширина = thk·tan(30°)');
  assert.deepEqual(p.elems[1].p2, { x: p.elems[1].p2.x, y: 19 });
});

test('профиль скоса — как в Test.model.xml «Скос 45°» (глубина 14)', () => {
  const p = chamferProfile(14, 45);
  assert.equal(p.ccw, false);
  assert.equal(p.elems.length, 3);
  assert.deepEqual(p.elems[0].p1, { x: 0, y: 0 });
  assert.deepEqual(p.elems[0].p2, { x: 0, y: 14 });
  assert.deepEqual(p.elems[1].p2, { x: 14, y: 0 });
});

test('профиль скругления — как в Test.model.xml «R5» (thk 19)', () => {
  const p = filletProfile(5, 19);
  assert.equal(p.ccw, false);
  assert.equal(p.elems.length, 3);
  assert.deepEqual(p.elems[0].p1, { x: 0, y: 19 });
  assert.deepEqual(p.elems[0].p2, { x: 5, y: 19 });
  assert.equal(p.elems[1].t, 'arc');
  assert.deepEqual(p.elems[1].c, { x: 5, y: 14 });
  assert.deepEqual(p.elems[1].p1, { x: 5, y: 19 });
  assert.deepEqual(p.elems[1].p2, { x: 0, y: 14 });
  assert.equal(p.elems[1].r, 5);
});

test('профиль по виду операции', () => {
  assert.ok(profileFor('slot', { w: 4, d: 12 }, 16));
  assert.ok(profileFor('corner', { ang: 30 }, 19));
  assert.ok(profileFor('chamfer', { d: 10, ang: 45 }, 19));
  assert.ok(profileFor('fillet', { r: 5 }, 19));
  assert.equal(profileFor('pocket', {}, 16), null);
});

test('новое отверстие: вход на грани, направление сверла, сквозной режим', () => {
  const top = buildNewHole({ x: 100, y: 200, d: 8, depth: 10, side: 'top', thk: 16 });
  assert.equal(top.x, 100);
  assert.equal(top.y, 200);
  assert.equal(top.z, 16, 'вход с лицевой грани');
  assert.equal(top.dz, -1, 'сверло — в материал');
  assert.equal(top.d, 8);
  assert.equal(top.r, 4);
  assert.equal(top.depth, 10);
  assert.equal(top.mode, '2', 'глухое');

  const bot = buildNewHole({ x: 0, y: 0, d: 5, depth: 20, side: 'bottom', thk: 16 });
  assert.equal(bot.z, 0, 'вход с обратной грани');
  assert.equal(bot.dz, 1);
  assert.equal(bot.depth, 16, 'сквозное — глубина = толщине');
  assert.equal(bot.mode, '1');
});

test('новая выборка: профиль в СК панели, глубина в thick со знаком грани', () => {
  const traj = { ccw: true, elems: [
    { t: 'line', p1: { x: 10, y: 10 }, p2: { x: 20, y: 10 } },
    { t: 'line', p1: { x: 20, y: 10 }, p2: { x: 20, y: 20 } },
    { t: 'line', p1: { x: 20, y: 20 }, p2: { x: 10, y: 20 } },
    { t: 'line', p1: { x: 10, y: 20 }, p2: { x: 10, y: 10 } }
  ] };
  const rec = buildNewCut('pocket', { traj, thk: 16, side: 'bottom', params: { depth: 14 } });
  assert.equal(rec.type, '2');
  assert.equal(rec.front, 0);
  assert.equal(rec.thick, 14, 'с обратной грани — положительная глубина');
  assert.equal(rec.d, 14);
  assert.ok(rec.prof.elems.length === 4);
  assert.deepEqual(rec.prof.elems[0].p1, { x: 10, y: 10 }, 'профиль в абсолютных XY панели');

  const recTop = buildNewCut('pocket', { traj, thk: 16, side: 'top', params: { depth: 14 } });
  assert.equal(recTop.front, 1);
  assert.equal(recTop.thick, -14, 'с лицевой грани — отрицательная глубина');
});

test('новый паз/скос/скругление: ptype, профиль и траектория', () => {
  const traj = { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 100 } }] };
  const slot = buildNewCut('slot', { traj, thk: 16, side: 'top', params: { w: 4, d: 12 } });
  assert.equal(slot.ptype, '3');
  assert.equal(slot.w, 4);
  assert.equal(slot.d, 12);
  assert.ok(slot.prof.elems.length === 4);
  assert.ok(slot.traj.elems.length === 1);

  const corner = buildNewCut('corner', { traj, thk: 19, side: 'top', params: { ang: 30 } });
  assert.equal(corner.ptype, '4');
  assert.equal(corner.ang, 30);
  assert.equal(corner.prof.elems.length, 3);

  const chamfer = buildNewCut('chamfer', { traj, thk: 19, side: 'top', params: { d: 14, ang: 45 } });
  assert.equal(chamfer.ptype, '5');
  assert.equal(chamfer.off, 14, 'глубина скоса — в off');
  assert.equal(chamfer.prof.elems.length, 3);

  const fillet = buildNewCut('fillet', { traj, thk: 19, side: 'top', params: { r: 5 } });
  assert.equal(fillet.ptype, '7');
  assert.equal(fillet.r, 5);
  assert.equal(fillet.prof.elems.length, 3);
});

test('поля параметров по виду операции', () => {
  assert.deepEqual(paramFields('drill', { d: 8, depth: 12, side: 'top' }, 16).map(f => f.key), ['d', 'depth', 'side']);
  assert.deepEqual(paramFields('pocket', { depth: 14, side: 'top' }, 16).map(f => f.key), ['depth', 'side']);
  assert.deepEqual(paramFields('slot', { w: 4, d: 12, side: 'top' }, 16).map(f => f.key), ['w', 'd', 'side']);
  assert.deepEqual(paramFields('corner', { ang: 30, side: 'top' }, 19).map(f => f.key), ['ang', 'depth', 'side']);
  assert.deepEqual(paramFields('chamfer', { d: 14, ang: 45, side: 'top' }, 19).map(f => f.key), ['d', 'ang', 'side']);
  assert.deepEqual(paramFields('fillet', { r: 5, side: 'top' }, 19).map(f => f.key), ['r', 'depth', 'side']);
});

test('правка параметра пишет в запись и пересобирает профиль', () => {
  const slot = buildNewCut('slot', { traj: null, thk: 16, side: 'top', params: { w: 4, d: 12 } });
  assert.equal(applyParamTo(slot, 'slot', 'w', 6, 16), true);
  assert.equal(slot.w, 6);
  assert.deepEqual(slot.prof.elems[0].p2, { x: 6, y: 0 }, 'профиль пересобран под новую ширину');
  assert.equal(applyParamTo(slot, 'slot', 'd', 14, 16), true);
  assert.equal(slot.d, 14);
  assert.deepEqual(slot.prof.elems[2].p2, { x: 0, y: 14 });

  const hole = buildNewHole({ x: 0, y: 0, d: 8, depth: 10, side: 'top', thk: 16 });
  assert.equal(applyParamTo(hole, 'drill', 'd', 10, 16), true);
  assert.equal(hole.d, 10);
  assert.equal(hole.r, 5);
  assert.equal(applyParamTo(hole, 'drill', 'depth', 16, 16), true);
  assert.equal(hole.mode, '1', 'глубина = толщине ⇒ сквозное');
  assert.equal(applyParamTo(hole, 'drill', 'side', 'bottom', 16), true);
  assert.equal(hole.z, 0);
  assert.equal(hole.dz, 1);

  const chamfer = buildNewCut('chamfer', { traj: null, thk: 19, side: 'top', params: { d: 14, ang: 45 } });
  assert.equal(applyParamTo(chamfer, 'chamfer', 'd', 10, 19), true);
  assert.equal(chamfer.off, 10);
  assert.deepEqual(chamfer.prof.elems[0].p2, { x: 0, y: 10 }, 'профиль пересобран');
});
test('разворачивание клика в связанную цепочку: замкнутый контур', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0), c = M.addPoint(sk, 10, 10), d = M.addPoint(sk, 0, 10);
  const l1 = M.addLine(sk, a, b), l2 = M.addLine(sk, b, c), l3 = M.addLine(sk, c, d), l4 = M.addLine(sk, d, a);
  const byId = id => sk.entities.find(e => e.id === id);
  const chain = chainFromEntity(sk, byId(l2));
  assert.equal(chain.length, 4, 'клик по отрезку выбирает ВЕСЬ контур');
  assert.deepEqual(chain.map(e => e.id), [l2, l3, l4, l1], 'порядок обхода');
  assert.equal(geomKindOf(sk, chain), 'closed', 'контур замкнут — доступна выборка');
});

test('разворачивание клика: открытая траектория в обе стороны', () => {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, 0, 0), p2 = M.addPoint(sk, 10, 0), p3 = M.addPoint(sk, 10, 10), p4 = M.addPoint(sk, 20, 10);
  const e1 = M.addLine(sk, p1, p2), e2 = M.addLine(sk, p2, p3), e3 = M.addLine(sk, p3, p4);
  const byId = id => sk.entities.find(e => e.id === id);
  const chain = chainFromEntity(sk, byId(e2));
  assert.deepEqual(chain.map(e => e.id), [e1, e2, e3], 'клик по среднему звену — вся цепочка');
  assert.equal(geomKindOf(sk, chain), 'open');
});

test('развилка (>2 элементов в одной точке) прерывает цепочку', () => {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, 0, 0), p2 = M.addPoint(sk, 10, 0), p3 = M.addPoint(sk, 10, 10), p5 = M.addPoint(sk, 20, 0);
  const e1 = M.addLine(sk, p1, p2), e2 = M.addLine(sk, p2, p3), e3 = M.addLine(sk, p2, p5);
  const byId = id => sk.entities.find(e => e.id === id);
  const chain = chainFromEntity(sk, byId(e1));
  assert.equal(chain.length, 1, 'в развилке цепочка не продолжается');
  assert.ok(e2 && e3);
});

test('разворачивание клика: окружность остаётся окружностью', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const circ = M.addCircle(sk, c, 5);
  const chain = chainFromEntity(sk, sk.entities.find(e => e.id === circ));
  assert.equal(chain.length, 1);
  assert.equal(geomKindOf(sk, chain), 'circle');
});

test('правка параметра переносится в выходную панель при «Применить»', () => {
  const rec = buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } });
  const edits = {};
  const changed = applyParamEdit(rec, 'fillet', 'r', 10, 16, 0, edits);
  assert.equal(changed, true);
  assert.equal(rec.r, 10);
  assert.equal(edits[0].param, 'r', 'правка записана в карту правок');
  assert.equal(edits[0].value, 10);
  assert.equal(edits[0].kind, 'fillet');
  assert.equal(edits[0].params.r, 10, 'параметр лежит в карте параметров');
  // перенос в выходную панель — как в applyEdits()
  const out = { cuts: [buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } })] };
  applyEditsToPanel(out, edits, {}, 16);
  assert.equal(out.cuts[0].r, 10, 'R10 доехал до панели');
  assert.ok(out.cuts[0].prof.elems.length === 3, 'сечение пересобрано');
  assert.ok(Math.abs(out.cuts[0].prof.elems[1].r - 10) < 1e-6, 'радиус в сечении = 10');
  // чужие записи правок (profEdited/w/d) перенос не затирает
  const edits2 = { 0: { w: 5, d: 13, profEdited: true } };
  const out2 = { cuts: [buildNewCut('slot', { traj: null, thk: 16, side: 'top', params: { w: 4, d: 12 } })] };
  applyEditsToPanel(out2, edits2, {}, 16);
  assert.equal(edits2[0].profEdited, true, 'правка сечения не затёрта');
  assert.equal(edits2[0].w, 5);
  assert.equal(edits2[0].d, 13);
});

test('карта параметров и привязка сечения к грани (эталон Test.model.xml)', () => {
  /* --- две правки одной операции: вторая не затирает первую --- */
  const rec = buildNewCut('slot', { traj: null, thk: 16, side: 'top', params: { w: 4, d: 12 } });
  const edits = {};
  assert.equal(applyParamEdit(rec, 'slot', 'w', 9, 16, 0, edits), true);
  assert.equal(applyParamEdit(rec, 'slot', 'd', 14, 16, 0, edits), true);
  assert.equal(edits[0].params.w, 9, 'ширина в карте параметров');
  assert.equal(edits[0].params.d, 14, 'глубина в карте параметров');
  // выходная панель — как в applyEdits(): копия живой панели
  const out = { cuts: [buildNewCut('slot', { traj: null, thk: 16, side: 'top', params: { w: 4, d: 12 } })] };
  applyEditsToPanel(out, edits, {}, 16);
  assert.equal(out.cuts[0].w, 9, 'ширина не откатилась к старому значению');
  assert.equal(out.cuts[0].d, 14, 'глубина перенесена');
  const bb = profBox(out.cuts[0].prof);
  assert.equal(bb.x1 - bb.x0, 9, 'сечение пересобрано под новую ширину');
  assert.equal(bb.y1 - bb.y0, 14, 'сечение пересобрано под новую глубину');

  /* --- эталон: «Скос 22,5» (front=1, off=14, off2=6) — сечение Y 5..19 --- */
  const ref = refPanel();
  assert.ok(ref, 'эталон Test.model.xml разобран');
  const ch = (ref.cuts || []).find(c => String(c.ptype) === '6');
  assert.ok(ch, 'эталон: «Скос 22,5» найден');
  const chBox = profBox(ch.prof);
  assert.equal(chBox.y0, 5, 'эталон: сечение скоса начинается с Y=5');
  assert.equal(chBox.y1, 19, 'эталон: сечение скоса у верхней грани (толщина 19)');
  // живая правка: applyParamEdit пересобирает сечение канонически (у нижней грани)
  const liveCh = JSON.parse(JSON.stringify(ch));
  const editsCh = {};
  assert.equal(applyParamEdit(liveCh, 'chamfer', 'd', 10, 19, 0, editsCh), true);
  const outCh = { cuts: [JSON.parse(JSON.stringify(liveCh))] };
  applyEditsToPanel(outCh, editsCh, {}, 19);
  const chBox2 = profBox(outCh.cuts[0].prof);
  assert.equal(chBox2.y1, 19, 'скос остался у верхней грани (не переехал на нижнюю)');
  assert.equal(chBox2.y0, 9, 'низ сечения = 19-10');

  /* --- эталон: «R5» (front=1, r=5) — сечение Y 14..19; после R10 — Y 9..19 --- */
  const r5 = (ref.cuts || []).find(c => String(c.ptype) === '7');
  assert.ok(r5, 'эталон: «R5» найден');
  const r5Box = profBox(r5.prof);
  assert.equal(r5Box.y0, 14, 'эталон: сечение R5 — Y 14..19');
  assert.equal(r5Box.y1, 19, 'эталон: сечение R5 у верхней грани');
  const liveR5 = JSON.parse(JSON.stringify(r5));
  const editsR5 = {};
  assert.equal(applyParamEdit(liveR5, 'fillet', 'r', 10, 19, 0, editsR5), true);
  const outR5 = { cuts: [JSON.parse(JSON.stringify(liveR5))] };
  applyEditsToPanel(outR5, editsR5, {}, 19);
  assert.equal(outR5.cuts[0].r, 10, 'R10 доехал до панели');
  const r5Box2 = profBox(outR5.cuts[0].prof);
  assert.equal(r5Box2.y0, 9, 'после R10 низ сечения = 19-10');
  assert.equal(r5Box2.y1, 19, 'сечение R10 у верхней грани');
  const arc = (outR5.cuts[0].prof.elems || []).find(e => e.t === 'arc');
  assert.ok(arc, 'в сечении есть дуга');
  assert.equal(arc.r, 10, 'дуга сечения r=10');
});

test('паз с профилем: сечение из библиотеки профилей', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { profile: 'fillet-6' } });
  assert.ok(rec, 'запись построена');
  assert.equal(rec.ptype, '1', 'тип параметров — паз с профилем');
  assert.equal(rec.w, 6); assert.equal(rec.d, 6);
  const bb = profBox(rec.prof);
  assert.equal(bb.x0, 0); assert.equal(bb.x1, 6);
  assert.deepEqual(rec.prof.elems.map(e => e.t), ['line', 'arc', 'line']);
  const arc = rec.prof.elems[1];
  assert.ok(Number.isFinite(arc.a1) && Number.isFinite(arc.a2), 'у дуги есть a1/a2 — формат XML');
  assert.equal(rec.name, 'Паз с профилем');
  assert.equal(kindOfCut(rec), 'profileGroove');
  assert.equal(profileIdOf(rec.prof, 16), 'fillet-6', 'профиль опознаётся по геометрии');
  assert.equal(rec.pname, undefined, 'имя профиля НЕ пишется в запись (формат Базиса)');
  assert.equal(rec.profile, undefined);
});

test('паз с профилем: нарисованное сечение привязывается к (0;0)', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top',
    params: { prof: shiftProf(chamferProfile(4, 45), 120, -30) } });
  assert.ok(rec);
  assert.equal(rec.w, 4); assert.equal(rec.d, 4);
  const bb = profBox(rec.prof);
  assert.equal(bb.x0, 0); assert.equal(bb.y0, 0, 'сечение заякорено в начале СК профиля');
  assert.equal(kindOfCut(rec), 'profileGroove');
  assert.equal(profileIdOf(rec.prof, 16), '', 'нарисованное сечение не опознано');
});

test('паз с профилем: без сечения запись не строится', () => {
  assert.equal(buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: {} }), null);
  assert.equal(buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { profile: 'нет-такого' } }), null);
  assert.equal(buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { prof: { ccw: true, elems: [] } } }), null);
});

test('паз с профилем: поля панели (выбор профиля, w/d только читаемые)', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { profile: 'fillet-6' } });
  const fields = paramFields('profileGroove', { prof: rec.prof, w: 6, d: 6, side: 'top' }, 16);
  assert.equal(fields.length, 4);
  const pf = fields.find(f => f.key === 'profile');
  assert.equal(pf.type, 'select');
  assert.equal(pf.options.length, 7);
  assert.equal(pf.options[0].value, 'rect-10x10');
  assert.equal(pf.value, 'fillet-6', 'значение выбирается по геометрии');
  assert.equal(fields.find(f => f.key === 'w').readonly, true);
  assert.equal(fields.find(f => f.key === 'w').value, 6);
  assert.equal(fields.find(f => f.key === 'd').readonly, true);
  assert.equal(fields.find(f => f.key === 'side').value, 'top');
});

test('паз с профилем: выбор из библиотеки перестраивает сечение', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { profile: 'fillet-6' } });
  const edits = {};
  assert.equal(applyParamEdit(rec, 'profileGroove', 'profile', 'rect-10x10', 16, 0, edits), true);
  assert.equal(rec.w, 10); assert.equal(rec.d, 10);
  assert.equal(profileIdOf(rec.prof, 16), 'rect-10x10');
  assert.equal(edits[0].param, 'profile');
  assert.equal(edits[0].params.profile, 'rect-10x10');
});

test('правка сечения: грань операции сохраняется, запись становится пазом с профилем', () => {
  const rec = buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } });
  const before = profBox(rec.prof);
  assert.equal(before.y0, 11, 'исходное сечение R5 — Y 11..16');
  assert.equal(before.y1, 16);
  const edits = {};
  assert.equal(applySectionEdit(rec, 'fillet', shiftProf(chamferProfile(4, 45), 0, 0), 16, 0, edits), true);
  assert.equal(rec.ptype, '1', 'запись стала пазом с профилем');
  assert.equal(kindOfCut(rec), 'profileGroove');
  assert.equal(rec.w, 4); assert.equal(rec.d, 4);
  const bb = profBox(rec.prof);
  assert.equal(bb.y0, 12, 'верхняя грань сохранена: 16-4');
  assert.equal(bb.y1, 16); assert.equal(bb.x0, 0); assert.equal(bb.x1, 4);
  assert.equal(edits[0].profEdited, true);
  assert.equal(edits[0].profElems.length, 3);
  assert.notEqual(edits[0].profElems, rec.prof.elems, 'снимок — копия, а не ссылка');
  assert.notEqual(edits[0].profElems[0], rec.prof.elems[0]);
  assert.equal(edits[0].profCc, rec.prof.ccw);
  assert.equal(edits[0].w, rec.w); assert.equal(edits[0].d, rec.d);
  assert.equal(edits[0].metrics.w, 5, 'снимок метрик — ДО правки (R5)');
  assert.equal(edits[0].metrics.face, 'high');
});

test('нарисованное сечение встаёт на грань операции: верхняя — зеркалом (эталон Базиса)', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 19, side: 'top', params: { profile: 'rect-10x10' } });
  const edits = {};
  // сечение нарисовано в произвольном месте панели — координаты не значимы
  assert.equal(applySectionEdit(rec, 'profileGroove', shiftProf(rectProfile(10, 4), 120, 30), 19, 0, edits), true);
  const bb = profBox(rec.prof);
  assert.equal(bb.x0, 0, 'X локальный (поперёк паза) — как в эталоне');
  assert.equal(bb.x1, 10);
  assert.equal(bb.y0, 15, 'верхняя грань: thk−d');
  assert.equal(bb.y1, 19);
  assert.equal(rec.prof.ccw, false, 'обход зеркальный (эталон front="1" → ccw="0")');
  assert.equal(edits[0].profCc, false, 'снимок сечения — на той же грани');
});

test('нарисованное сечение на нижней грани остаётся каноном (Y 0…d)', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 19, side: 'bottom', params: { profile: 'rect-10x10' } });
  const edits = {};
  assert.equal(applySectionEdit(rec, 'profileGroove', shiftProf(rectProfile(10, 4), 120, 30), 19, 0, edits), true);
  const bb = profBox(rec.prof);
  assert.equal(bb.y0, 0, 'нижняя грань: сечение от Y=0');
  assert.equal(bb.y1, 4);
  assert.equal(rec.prof.ccw, true, 'обход как в эталоне front="0" → ccw="1"');
});

test('смена грани переносит нарисованное сечение на другую сторону толщины', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 19, side: 'top', params: { profile: 'rect-10x10' } });
  const edits = {};
  applySectionEdit(rec, 'profileGroove', rectProfile(10, 4), 19, 0, edits);
  assert.equal(profBox(rec.prof).y0, 15);
  assert.equal(applyParamEdit(rec, 'profileGroove', 'side', 'bottom', 19, 0, edits), true);
  let bb = profBox(rec.prof);
  assert.equal(bb.y0, 0, 'сечение перешло на нижнюю грань');
  assert.equal(bb.y1, 4);
  assert.equal(rec.front, 0);
  assert.equal(applyParamEdit(rec, 'profileGroove', 'side', 'top', 19, 0, edits), true);
  bb = profBox(rec.prof);
  assert.equal(bb.y0, 15, 'и обратно — на верхнюю');
  assert.equal(bb.y1, 19);
});

test('сечение и библиотека: последнее действие сильнее', () => {
  const rec = buildNewCut('profileGroove', { traj: null, thk: 16, side: 'top', params: { profile: 'fillet-6' } });
  const edits = {};
  applyParamEdit(rec, 'profileGroove', 'profile', 'rect-10x10', 16, 0, edits);
  assert.equal(edits[0].params.profile, 'rect-10x10');
  assert.equal(applySectionEdit(rec, 'profileGroove', shiftProf(chamferProfile(4, 45), 120, -30), 16, 0, edits), true);
  assert.equal(edits[0].params.profile, undefined, 'профиль из библиотеки больше не ведёт');
  assert.equal(edits[0].param, undefined);
  assert.equal(edits[0].profEdited, true);
  assert.equal(applyParamEdit(rec, 'profileGroove', 'profile', 'fillet-6', 16, 0, edits), true);
  assert.equal(edits[0].profEdited, undefined);
  assert.equal(edits[0].profElems, undefined);
  assert.equal(edits[0].profCc, undefined);
  assert.equal(edits[0].w, undefined);
  assert.equal(edits[0].d, undefined);
  assert.equal(rec.w, 6);
});

test('перенос нарисованного сечения в выходную панель (контур применения ui.js)', () => {
  const rec = buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } });
  const edits = {};
  applySectionEdit(rec, 'fillet', shiftProf(chamferProfile(4, 45), 0, 0), 16, 0, edits);
  // ровно тот же цикл, что в src/sketch/ui.js → applyEdits()
  const out = { cuts: [buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } })] };
  for (const [i, ed] of Object.entries(edits)) {
    const c = out.cuts[+i];
    if (!c) continue;
    if (ed.profEdited && ed.profElems) {
      c.prof = { ccw: ed.profCc != null ? ed.profCc : ((c.prof && c.prof.ccw) ?? true), elems: ed.profElems };
      c.w = ed.w != null ? ed.w : c.w;
      c.d = ed.d != null ? ed.d : c.d;
      continue;
    }
    if (ed.w != null) c.w = ed.w;
    if (ed.d != null) c.d = ed.d;
  }
  applyEditsToPanel(out, edits, {}, 16);
  const bb = profBox(out.cuts[0].prof);
  assert.equal(bb.y0, 12, 'нарисованное сечение не растянуто resizeCut');
  assert.equal(bb.y1, 16);
  assert.equal(out.cuts[0].w, 4); assert.equal(out.cuts[0].d, 4);
  assert.deepEqual(out.cuts[0].prof.elems.map(e => e.t), ['line', 'line', 'line']);
});
