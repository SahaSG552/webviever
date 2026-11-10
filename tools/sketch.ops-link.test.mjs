/**
 * Юнит-тесты: СВЯЗНОСТЬ элементов операции (паза) — итерация 49, задача 1.
 *
 * Жалоба пользователя: «сущности пазов разбиты на элементы… если я начну сдвигать
 * один из элементов — окажется, что он не соединен с другими элементами»
 * (проверялось на Test.model.xml, панель uid=3993).
 *
 * Проверяем:
 *   • общий узел соседних элементов паза — ОДНА и та же точка эскиза (по id);
 *   • цепочка из четырёх элементов связна (каждый, кроме первого, делит узел
 *     с предыдущим);
 *   • операция НЕ делит узлы с контуром детали («у пазов свои фигуры»);
 *   • вершина дуги — СВОЯ точка: элемент, начинающийся ровно в её координатах,
 *     НЕ склеивается с ней (иначе перенос вершины тянул бы за собой соседний
 *     элемент паза);
 *   • РЕГРЕССИЯ на реальном файле public/samples/Test.model.xml (панель uid=3993,
 *     операция cut:0 «Groove2»): после РАСЧЁТА РЕШАТЕЛЯ (как в приложении) линия
 *     и дуга по-прежнему делят один узел, и узел не «разъехался»;
 *   • ДОПУСК склейки: узлы, разошедшиеся на реальный дрейф решателя (~1e-4 мм),
 *     снова склеиваются в одну точку.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from 'linkedom';
import * as M from '../src/sketch/model.js';
import { opsToSketch } from '../src/sketch/ops.js';
import { contourToSketchModel } from '../src/sketch/bazis.js';
import { solve } from '../src/sketch/solver.js';
import { arcMidPoint } from '../src/sketch/arc3.js';

globalThis.DOMParser = DOMParser;
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const arc = (cx, cy, x1, y1, x2, y2, r, dir) => ({
  t: 'arc', c: { x: cx, y: cy }, p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, r, dir
});
const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    line(x0, y0, x1, y0), line(x1, y0, x1, y1),
    line(x1, y1, x0, y1), line(x0, y1, x0, y0)
  ]
});

/** Панель с одной операцией-пазом (траектория = список элементов). */
function groovePanel(elems, contour = rect(0, 0, 1100, 2000)) {
  return {
    thickness: 16,
    contour,
    holes: [],
    cuts: [{ name: 'Groove2', type: '0', front: 1, thick: 0, traj: { ccw: true, elems } }]
  };
}

/** Скетч панели — как в приложении: контур детали + операции (src/sketch/ui.js). */
function panelSketch(panel, thk) {
  const sk = contourToSketchModel(panel.contour);
  opsToSketch(panel, thk, sk);
  return sk;
}

/** Сущности операции с указанным индексом. */
function cutEnts(sk, idx) {
  return sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === idx);
}

/** Общие точки двух сущностей (по id). */
function sharedPoints(a, b) {
  const bIds = new Set(M.entityPoints(b));
  return M.entityPoints(a).filter(id => bIds.has(id));
}

/** Узлы траектории элементов операции: концы (p1/p2) и центр дуги. */
function chainNodes(ents) {
  const out = new Set();
  for (const e of ents) {
    out.add(e.p1); out.add(e.p2);
    if (e.type === 'arc') out.add(e.c);
  }
  return out;
}

/* 1. Линия и дуга одной операции: общий узел — одна и та же точка.
   Координаты общего узла расходятся на 1e-4 мм (округление XML + подтягивание
   решателем) — склейка обязана это пережить. */
test('связность линии и дуги в одной операции: общий узел — одна точка', () => {
  const p = groovePanel([
    line(1100, 2000, 281.475, 1216.644),
    arc(565.281, 1010.432, 281.4749, 1216.644, 776.691, 730.476, 350.812, true)
  ]);
  const sk = opsToSketch(p, 16);
  const ents = cutEnts(sk, 0);
  assert.equal(ents.length, 2);
  const [ln, ar] = ents;
  assert.equal(ln.type, 'line');
  assert.equal(ar.type, 'arc');
  // конец линии = начало дуги — ТОТ ЖЕ id точки
  assert.equal(ln.p2, ar.p1);
  // наборы точек сущностей пересекаются
  const shared = sharedPoints(ln, ar);
  assert.ok(shared.length >= 1, 'у линии и дуги есть общая точка');
  assert.ok(shared.includes(ln.p2));
  // а вот остальные концы — разные точки
  assert.notEqual(ln.p1, ar.p2);
  assert.notEqual(ln.p1, ar.p1);
});

/* 2. Паз из четырёх элементов (линия, линия, дуга, линия — как cut:2 в
   Test.model.xml): цепочка связана — каждый элемент, кроме первого, делит узел
   с предыдущим. */
test('паз из четырёх элементов: цепочка связана', () => {
  const p = groovePanel([
    line(693.038, 861.19, 472.096, 861.19),
    line(472.096, 861.19, 472.096, 1195.008),
    arc(583.65, 1423.616, 693.038, 1193.963, 472.096, 1195.008, 254.374, true),
    line(693.038, 1193.963, 693.038, 861.19)
  ]);
  const sk = opsToSketch(p, 16);
  const ents = cutEnts(sk, 0);
  assert.equal(ents.length, 4);
  for (let i = 1; i < ents.length; i++) {
    const shared = sharedPoints(ents[i - 1], ents[i]);
    assert.ok(shared.length >= 1,
      `элементы ${ents[i - 1].type}(id=${ents[i - 1].id}) и ${ents[i].type}(id=${ents[i].id}) не делят узел`);
  }
  // цепочка замкнута: первый и последний элементы тоже делят узел
  assert.ok(sharedPoints(ents[0], ents[ents.length - 1]).length >= 1);
});

/* 3. Операция не делит узлы с контуром детали: узел траектории совпадает с
   узлом контура по координатам, но точки — разные. */
test('операция не делит узлы с контуром детали', () => {
  const p = groovePanel([line(0, 0, 100, 0)], rect(0, 0, 300, 200));
  const sk = contourToSketchModel(p.contour);
  opsToSketch(p, 16, sk);
  const opLine = sk.entities.find(e => e.meta && e.meta.role === 'cut');
  const cLine = sk.entities.find(e => e.meta && e.meta.loop === 0 && e.type === 'line');
  assert.ok(opLine && cLine, 'есть и операция, и контур');
  assert.notEqual(opLine.p1, cLine.p1, 'узел операции не совпал с узлом контура');
  // при этом координаты совпадают
  const a = M.pointOf(sk, opLine.p1), b = M.pointOf(sk, cLine.p1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, 'узлы совпадают по координатам');
});

/* 4. ВЕРШИНА ДУГИ — СВОЯ точка. Проверка по-настоящему: следующий элемент
   траектории начинается РОВНО в координатах вершины — и он всё равно не должен
   склеиться с ней (общий узел тянул бы за собой соседний элемент паза).
   Геометрия: дуга с центром (0;0), радиусом 100 и концами ±45° — вершина дуги
   (середина дуги) = (100; 0). Вершину считаем arcMidPoint — так же, как src/sketch/ops.js. */
test('вершина дуги — своя точка: следующий элемент не склеивается с ней', () => {
  const c = { x: 0, y: 0 };
  const p1 = { x: 70.71067811865476, y: -70.71067811865476 };   // −45°, r = 100
  const p2 = { x: 70.71067811865476, y: 70.71067811865476 };    // +45°, r = 100
  const apex = arcMidPoint(c, p1, p2, true);
  assert.ok(Math.abs(apex.x - 100) < 1e-9 && Math.abs(apex.y) < 1e-9,
    `вершина дуги должна быть (100; 0), получено ${JSON.stringify(apex)}`);

  const p = groovePanel([
    arc(c.x, c.y, p1.x, p1.y, p2.x, p2.y, 100, true),
    line(apex.x, apex.y, p2.x, p2.y),        // начинается РОВНО в вершине дуги
    line(p2.x, p2.y, 200, 100)               // общий узел с предыдущим — p2
  ]);
  const sk = opsToSketch(p, 16);
  const ents = cutEnts(sk, 0);
  assert.equal(ents.length, 3);
  const [ar, l1, l2] = ents;
  assert.equal(ar.type, 'arc');
  const apexId = ar.meta && ar.meta.apex;
  assert.ok(apexId != null, 'у дуги есть вершина');
  // вершина — реальная точка скетча
  const ap = M.pointOf(sk, apexId);
  assert.ok(ap && Number.isFinite(ap.x) && Number.isFinite(ap.y));

  // 1) элемент, начинающийся в координатах вершины, — это ДРУГАЯ точка
  assert.notEqual(l1.p1, apexId, 'элемент склеился с вершиной дуги');
  // 2) вершина не входит в узлы траектории
  assert.ok(!chainNodes(ents).has(apexId), 'вершина попала в узлы траектории');
  // 3) общий узел СОСЕДНИХ элементов (не вершина) по-прежнему склеен
  assert.equal(l1.p2, ar.p2, 'линия и дуга не делят узел');
  assert.equal(l2.p1, l1.p2, 'две линии не делят узел');
});

/* 5. РЕГРЕССИЯ на реальном файле: Test.model.xml, панель uid=3993.
   Операция cut:0 «Groove2» — линия + дуга. Проверяем ЖИВОЙ сценарий: эскиз
   собран из XML, затем ПРОГНАН РЕШАТЕЛЬ (как ui.js → solveNow → solve) —
   решатель подтягивает концы дуги под жёсткое «|c−a| = |c−b|», и общий узел
   уезжает на ~1e-4 мм. Связь при этом обязана сохраниться. */
test('реальный Test.model.xml (uid=3993): cut:0 — после расчёта решателя узел общий', async () => {
  const { parseBazisXml } = await import('../src/parse.js');
  const text = readFileSync(join(ROOT, 'public/samples/Test.model.xml')).toString('latin1');
  const model = parseBazisXml(text);
  const find = (n, uid) => {
    if (!n) return null;
    if (String(n.uid) === String(uid)) return n;
    for (const c of (n.children || [])) { const r = find(c, uid); if (r) return r; }
    return null;
  };
  const node = find(model.root, 3993);
  assert.ok(node && node.panel, 'панель uid=3993 найдена');
  const panel = node.panel;
  const thk = Math.abs(panel.thickness || 16);
  const sk = panelSketch(panel, thk);

  // ДО расчёта: общий узел один
  const ents = cutEnts(sk, 0);
  assert.equal(ents.length, 2);
  const ln = ents.find(e => e.type === 'line');
  const ar = ents.find(e => e.type === 'arc');
  assert.ok(ln && ar, 'в cut:0 есть линия и дуга');
  const nodeId = ln.p2;
  assert.equal(nodeId, ar.p1, 'до расчёта: конец линии и начало дуги — одна точка');
  const before = { ...M.pointOf(sk, nodeId) };

  // расчёт решателем — как в приложении (ui.js → solveNow → solve)
  const r = solve(sk, {});
  assert.ok(r.ok, 'решатель сошёлся');
  assert.ok(Math.abs(r.residual) < 1e-4, `остаток решателя ${r.residual} — приложение его не примет`);

  // ПОСЛЕ расчёта: узел тот же самый (id не изменился) и связь не порвалась
  const after = cutEnts(r.sketch, 0);
  const ln2 = after.find(e => e.type === 'line');
  const ar2 = after.find(e => e.type === 'arc');
  assert.equal(ln2.p2, ar2.p1, 'после расчёта: конец линии и начало дуги — одна точка');
  assert.equal(ln2.p2, nodeId, 'id общего узла не изменился');
  const p1 = M.pointOf(r.sketch, nodeId);
  assert.ok(p1, 'общий узел остался в скетче');
  const drift = Math.hypot(p1.x - before.x, p1.y - before.y);
  assert.ok(drift <= 1e-3, `общий узел разъехался на ${drift} мм (> 1e-3)`);
  // узел не «разъехался» на две разные точки рядом
  assert.equal(M.pointOf(r.sketch, ar2.p1).id, M.pointOf(r.sketch, ln2.p2).id);

  // операция cut:2 («Оцинковка 3»): 4 элемента — цепочка связана и после расчёта
  const four = cutEnts(r.sketch, 2);
  assert.equal(four.length, 4);
  for (let i = 1; i < four.length; i++) {
    assert.ok(sharedPoints(four[i - 1], four[i]).length >= 1,
      `элементы ${i - 1} и ${i} операции cut:2 не делят узел`);
  }
});

/* 6. ДОПУСК склейки на РЕАЛЬНОМ расхождении узлов.
   Сценарий: файл, сохранённый в состоянии, когда узлы траектории ещё не были
   общими (живое приложение ДО фикса: решатель сдвинул конец дуги на ~1e-4 мм,
   а конец линии остался на месте — зонд tools/_probe_user2.mjs: дуга p1 =
   281.4749, линия p2 = 281.475). При открытии такого файла узлы должны снова
   стать ОДНОЙ точкой — иначе паз распадается на несвязные элементы.
   Расхождение берём не выдуманным, а настоящим: это дрейф, который решатель
   давал общему узлу на реальном Test.model.xml (тест 5). */
test('допуск склейки: узлы, разошедшиеся на дрейф решателя, — снова один', async () => {
  const { parseBazisXml } = await import('../src/parse.js');
  const text = readFileSync(join(ROOT, 'public/samples/Test.model.xml')).toString('latin1');
  const model = parseBazisXml(text);
  const find = (n, uid) => {
    if (!n) return null;
    if (String(n.uid) === String(uid)) return n;
    for (const c of (n.children || [])) { const r = find(c, uid); if (r) return r; }
    return null;
  };
  const panel = find(model.root, 3993).panel;
  const thk = Math.abs(panel.thickness || 16);

  // эскиз из реального файла + решатель (как в приложении)
  const sk = panelSketch(panel, thk);
  const [ln, ar] = cutEnts(sk, 0);
  const before = { ...M.pointOf(sk, ln.p2) };
  const r = solve(sk, {});
  assert.ok(r.ok, 'решатель сошёлся');
  const after = { ...M.pointOf(r.sketch, ln.p2) };
  const drift = Math.hypot(after.x - before.x, after.y - before.y);
  /* Итерация 49 (G): у дуги с вершиной строки решателя нет — общий узел
     траектории больше НЕ разъезжается (раньше решатель двигал его на
     7.6e-5 мм, и паз распадался на несвязные элементы). */
  assert.ok(drift <= 1e-9, `решатель всё ещё двигает общий узел на ${drift} мм`);
  /* Расхождение может прийти из файла (округление координат до 3 знаков при
     выгрузке) — узлы должны снова стать ОДНОЙ точкой. Величина — прежний
     реальный дрейф решателя (7.6e-5 мм), он и был поводом для допуска. */
  const off = 7.6e-5;
  const panel2 = JSON.parse(JSON.stringify(panel));
  const arcElem = panel2.cuts[0].traj.elems[1];
  arcElem.p1 = { x: after.x + off, y: after.y };
  const sk2 = panelSketch(panel2, thk);
  const [ln2, ar2] = cutEnts(sk2, 0);
  assert.equal(ln2.p2, ar2.p1,
    `узлы, разошедшиеся на ${off} мм, должны склеиться в одну точку`);
});
