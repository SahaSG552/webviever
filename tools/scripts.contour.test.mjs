// tools/scripts.contour.test.mjs — ОБЁРТКА КОНТУРА БАЗИСА (src/scripts/api/contour.js).
// Ф1: T2DElemList/T2DElement поверх нашего {ccw, elems}. Контракт снят с реальных
// потребителей: Скрипты/Sudden/DXF_to_CNC.js (запись отверстия контуром, чтение
// контура панели), Скрипты/Кабанизм/Редактирование контура панели2.js (Clear+AddList,
// OrderContours, InvertDirection, AddEquidistant) и Кабанизм/AGENTS/выгрузка DXF*.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContourFactory, dupContour, ELTYPE } from '../src/scripts/api/contour.js';

const nearNum = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) < tol, msg + ` (${a} vs ${b})`);

function factory(host = {}) {
  return createContourFactory(host);
}

test('NewContour: пустой контур — список, ElType 4, всё нулевое', () => {
  const f = factory();
  const c = f.NewContour();
  assert.equal(c.Count, 0, 'Count пустого');
  assert.equal(c.ElType, ELTYPE.list, 'корневой контур — список');
  assert.equal(c.IsList(), true, 'IsList');
  assert.equal(c.IsArc(), false, 'IsArc');
  assert.equal(c.IsLine(), false, 'IsLine');
  assert.equal(c.IsCircle(), false, 'IsCircle');
  assert.deepEqual(c.Size(), { x: 0, y: 0 }, 'Size пустого');
  assert.equal(c.Gabarits({ x: 0, y: 0 }, { x: 0, y: 0 }), false, 'Gabarits пустого — false');
  assert.equal(c.ObjLength(), 0, 'ObjLength пустого');
  assert.equal(c.IsClosedContour(), false, 'пустой не замкнут');
  assert.equal(c.IsContourRectangle(), false, 'пустой не прямоугольник');
  assert.equal(c.FindNearestObject({ x: 0, y: 0 }, { Value: null }, { Value: null }), false, 'нет объектов');
});

test('AddLine: обе сигнатуры — четыре числа и пара точек', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  assert.deepEqual(c.$raw.elems[0], { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }, '4 числа');
  c.AddLine({ x: 10, y: 0 }, { x: 10, y: 5 });
  const e = c.$raw.elems[1];
  assert.deepEqual(e.p1, { x: 10, y: 0 }, 'объект: начало');
  assert.deepEqual(e.p2, { x: 10, y: 5 }, 'объект: конец — вторая точка НЕ теряется');
  assert.equal(c.Count, 2, 'Count');
});

test('AddArc: центр + Dir, a1/a2 — строки градусов; CCW и CW', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, true);
  const e = c.$raw.elems[0];
  assert.equal(e.t, 'arc', 'тип');
  assert.equal(e.r, 10, 'радиус из центра');
  assert.equal(e.dir, true, 'Dir=true');
  assert.equal(e.a1, '0.000', 'a1 — строка градусов');
  assert.equal(e.a2, '90.000', 'a2 — строка градусов');
  const el = c[0];
  assert.equal(el.Pos1Angle(), 0, 'Pos1Angle — радианы');
  nearNum(el.Pos2Angle(), Math.PI / 2, 1e-12, 'Pos2Angle — радианы');
  assert.equal(el.ArcDir, true, 'ArcDir — значение, не функция');
  assert.equal(el.ArcRadius(), 10, 'ArcRadius — метод');

  c.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, false);
  const w = c.$raw.elems[1];
  assert.equal(w.dir, false, 'Dir=false — по часовой');
  assert.equal(w.a1, '90.000', 'у CW углы переставлены');
  assert.equal(w.a2, '0.000', 'у CW углы переставлены');
});

test('AddArc3: дуга через три точки; вырожденная — null', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddArc3({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 8.660254037844386, y: 5 });
  const e = c.$raw.elems[0];
  assert.ok(e, 'дуга построена');
  nearNum(e.c.x, 0, 1e-9, 'центр x');
  nearNum(e.c.y, 0, 1e-9, 'центр y');
  nearNum(e.r, 10, 1e-9, 'радиус');
  assert.equal(e.dir, true, 'через-точка раньше конца против часовой');
  assert.equal(e.a1, '0.000', 'a1');
  assert.equal(e.a2, '90.000', 'a2');

  const d = f.NewContour();
  assert.equal(d.AddArc3({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }), null, 'коллинеарные — null');
  assert.equal(d.Count, 0, 'ничего не добавлено');
});

test('AddCircle: три числа и точка+радиус', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddCircle(20, 0, 5);
  const e = c.$raw.elems[0];
  assert.deepEqual(e.c, { x: 20, y: 0 }, 'центр');
  assert.equal(e.r, 5, 'радиус');
  const el = c[0];
  assert.equal(el.CirRadius, 5, 'CirRadius — значение');
  assert.equal(el.Radius, 5, 'Radius — значение (запасной путь читателя)');
  assert.deepEqual(el.Size(), { x: 10, y: 10 }, 'Size окружности — диаметр');
  nearNum(el.ObjLength(), 10 * Math.PI, 1e-9, 'ObjLength окружности');
});

test('AddRectangle: 4 отрезка против часовой, прямоугольник опознаётся', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddRectangle(0, 0, 40, 20);
  assert.equal(c.Count, 4, 'четыре ребра');
  assert.deepEqual(c.$raw.elems.map((e) => [e.p1.x, e.p1.y, e.p2.x, e.p2.y]), [
    [0, 0, 40, 0], [40, 0, 40, 20], [40, 20, 0, 20], [0, 20, 0, 0],
  ], 'обход lo → (hi.x,lo.y) → hi → (lo.x,hi.y)');
  assert.equal(c.IsContourRectangle(), true, 'IsContourRectangle');
  assert.equal(c.IsClosedContour(), true, 'IsClosedContour');
  assert.equal(c.IsCounterClockWise(), true, 'IsCounterClockWise');
  assert.deepEqual(c.Size(), { x: 40, y: 20 }, 'Size');
  assert.equal(c.OrderContours(), true, 'OrderContours — есть');
});

test('AddRoundRect: 8 элементов, длина 80 + 10π, радиус ограничен', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddRoundRect(0, 0, 40, 20, 5);
  assert.equal(c.Count, 8, '4 линии + 4 дуги');
  const kinds = c.$raw.elems.map((e) => e.t);
  assert.deepEqual(kinds, ['line', 'arc', 'line', 'arc', 'line', 'arc', 'line', 'arc'], 'чередование');
  assert.ok(c.$raw.elems.filter((e) => e.t === 'arc').every((e) => e.dir === true), 'дуги против часовой');
  nearNum(c.ObjLength(), 80 + 10 * Math.PI, 1e-9, 'ObjLength');
  assert.equal(c.IsClosedContour(), true, 'замкнут');
  assert.equal(c.IsContourRectangle(), false, 'со скруглением — уже не прямоугольник');
  const first = c.$raw.elems[1];
  assert.equal(first.a1, '270.000', 'первая четверть: a1');
  assert.equal(first.a2, '0.000', 'первая четверть: a2');

  const big = f.NewContour();
  big.AddRoundRect(0, 0, 40, 20, 100);
  nearNum(big.$raw.elems[1].r, 10, 1e-9, 'радиус ограничен половиной меньшей стороны');

  const zero = f.NewContour();
  zero.AddRoundRect(0, 0, 40, 20, 0);
  assert.equal(zero.Count, 4, 'r=0 — обычный прямоугольник (без вырожденных дуг)');
});

test('AddList: элементы вставляются плоско и копией — Move не сдвигает исходную деталь', () => {
  // bazis-api.d.ts:593 «AddList(List, Copy): void — Добавить ЭЛЕМЕНТЫ ИЗ СПИСКА»,
  // а не «вложить список». Потребители полагаются на склейку: «Редактирование
  // контура панели2.js:36» делает Contour.Clear() + AddList(OldObject.Contour.MakeCopy()),
  // и панель после этого должна оставаться ОДНИМ замкнутым контуром.
  const f = factory();
  const src = f.NewContour();
  src.AddRectangle(0, 0, 10, 10);
  const con = f.NewContour();
  con.AddList(src.MakeCopy());
  assert.equal(con.Count, 4, 'четыре ребра вставлены плоско');
  assert.deepEqual(con.$raw.elems.map((e) => e.t), ['line', 'line', 'line', 'line'], 'типы вставленных элементов');
  assert.notEqual(con.$raw.elems[0], src.$raw.elems[0], 'элемент — копия, не ссылка');
  assert.notEqual(con.$raw.elems[0].p1, src.$raw.elems[0].p1, 'точка — копия, не ссылка');
  assert.equal(con.IsClosedContour(), true, 'склейка даёт замкнутый контур');
  con.Move(5, 0);
  assert.deepEqual(src.$raw.elems[0].p1, { x: 0, y: 0 }, 'источник не сдвинулся');
  assert.equal(con.$raw.elems[0].p1.x, 5, 'копия сдвинулась');

  // вложенный список (ElType=4) тоже допускается — DXF_to_CNC.js:1381 на него натыкается
  const outer = f.NewContour();
  outer.AddList(con);
  assert.equal(outer.Count, 4, 'AddList живого контура — те же элементы плоско');
  outer.Move(1, 1);
  assert.equal(con.$raw.elems[0].p1.x, 5, 'копия, а не ссылка: оригинал не сдвинулся');
});

test('идиомы коллекций: Count, c[i], .Items[i], .Objects[i], .Items.Clear(), in', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  c.AddCircle(0, 0, 1);
  assert.equal(c.Count, 2, 'Count');
  assert.equal(c[0].ElType, ELTYPE.line, 'индекс');
  assert.equal(c.Items[0].ElType, ELTYPE.line, '.Items[i]');
  assert.equal(c.Objects[1].ElType, ELTYPE.circle, '.Objects[i]');
  assert.equal(c.Items.Count, 2, '.Items.Count');
  assert.ok('AddLine' in c, 'in для метода');
  assert.ok(!( 'NoSuchThing' in c), 'in для неизвестного');
  assert.equal(c.then, undefined, 'then — undefined, заглушку не принять за Promise');
  assert.equal(c.constructor, Object, 'constructor');
  c.Items.Clear();
  assert.equal(c.Count, 0, '.Items.Clear()');
});

test('Clear / Delete / Exchange / IndexOf / MakeCopy', () => {
  const f = factory();
  const c = f.NewContour();
  const l1 = c.AddLine(0, 0, 10, 0);
  const l2 = c.AddLine(10, 0, 10, 10);
  assert.equal(c.IndexOf(l1), 0, 'IndexOf первой');
  assert.equal(c.IndexOf(l2), 1, 'IndexOf второй');
  c.Exchange(0, 1);
  assert.equal(c.$raw.elems[0], l2.$raw, 'Exchange поменял местами');
  c.Delete(0);
  assert.equal(c.Count, 1, 'Delete убрал элемент');
  assert.equal(c.$raw.elems[0], l1.$raw, 'осталась первая');
  const copy = c.MakeCopy();
  copy.Move(3, 4);
  assert.equal(c.$raw.elems[0].p1.x, 0, 'копия независима');
  assert.equal(copy.$raw.elems[0].p1.x, 3, 'копия сдвинулась');
  c.Clear();
  assert.equal(c.Count, 0, 'Clear');
});

test('Move и Rotate (градусы) — геттеры элемента живые', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(10, 0, 20, 0);
  const el = c[0];
  c.Move(5, 0);
  assert.equal(el.Pos1.x, 15, 'Pos1 после Move');
  assert.equal(el.Pos2.x, 25, 'Pos2 после Move');
  c.Rotate(0, 0, 90);
  nearNum(el.Pos1.x, 0, 1e-9, 'Pos1.x после поворота 90°');
  nearNum(el.Pos1.y, 15, 1e-9, 'Pos1.y после поворота 90°');

  const a = f.NewContour();
  a.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, true);
  a.Rotate(0, 0, 90);
  assert.equal(a.$raw.elems[0].a1, '90.000', 'a1 пересчитан при повороте');
  assert.equal(a.$raw.elems[0].a2, '180.000', 'a2 пересчитан при повороте');
});

test('предикаты контура: окружность замкнута, разомкнутая цепь — нет', () => {
  const f = factory();
  const only = f.NewContour();
  only.AddCircle(0, 0, 5);
  assert.equal(only.IsClosedContour(), true, 'окружность — замкнутый контур');
  assert.equal(only.IsCounterClockWise(), true, 'окружность против часовой');

  const open2 = f.NewContour();
  open2.AddLine(0, 0, 10, 0);
  open2.AddLine(10, 0, 10, 10);
  assert.equal(open2.IsClosedContour(), false, 'две линии не контур');

  const open3 = f.NewContour();
  open3.AddLine(0, 0, 10, 0);
  open3.AddLine(10, 0, 10, 10);
  open3.AddLine(10, 10, 0, 10);
  assert.equal(open3.IsClosedContour(), false, 'цепь не сомкнута');
  assert.equal(open3.IsContourRectangle(), false, 'и не прямоугольник');

  // обход (0,0)→(0,20)→(40,20)→(40,0): площадь по Шнирю ‑800 ⇒ ПО ЧАСОВОЙ.
  // DXF_to_CNC.js полагается, что «прямоугольник» опознаётся с любым обходом,
  // а ориентацию отдаёт именно IsCounterClockWise.
  const rectCW = f.NewContour();
  rectCW.AddLine(0, 0, 0, 20);
  rectCW.AddLine(0, 20, 40, 20);
  rectCW.AddLine(40, 20, 40, 0);
  rectCW.AddLine(40, 0, 0, 0);
  assert.equal(rectCW.IsContourRectangle(), true, 'прямоугольник по другим точкам');
  assert.equal(rectCW.IsCounterClockWise(), false, 'обход по часовой');
  rectCW.InvertDirection();
  assert.equal(rectCW.IsCounterClockWise(), true, 'после InvertDirection — против часовой');
  assert.equal(rectCW.IsContourRectangle(), true, 'и по-прежнему прямоугольник');
});

test('IsPointInside: вложенный список — вырез', () => {
  const f = factory();
  const outer = f.NewContour();
  outer.AddRectangle(0, 0, 10, 10);
  const hole = f.NewContour();
  hole.AddRectangle(2, 2, 8, 8);
  outer.Add({ t: 'list', contour: hole.$raw });
  assert.equal(outer.IsClosedContour(), true, 'контур с вырезом замкнут');
  assert.equal(outer.IsContourRectangle(), false, 'две цепи — не прямоугольник');
  assert.equal(outer.IsPointInside(5, 5), false, 'в вырезе — не внутри');
  assert.equal(outer.IsPointInside(1, 1), true, 'в материале — внутри');
  assert.equal(outer.IsPointInside(20, 20), false, 'снаружи — не внутри');
});

test('InvertDirection: порядок, концы, знак дуги и ccw', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  c.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, true);
  c.InvertDirection();
  const [arc, line] = c.$raw.elems;
  assert.equal(line.p1.x, 10, 'отрезок: концы поменяны');
  assert.equal(line.p2.x, 0, 'отрезок: концы поменяны');
  assert.equal(arc.t, 'arc', 'дуга первая');
  assert.deepEqual(arc.p1, { x: 0, y: 10 }, 'дуга: p1 — бывший конец');
  assert.deepEqual(arc.p2, { x: 10, y: 0 }, 'дуга: p2 — бывший начало');
  assert.equal(arc.dir, false, 'дуга: направление перевёрнуто');
  assert.equal(arc.a1, '0.000', 'дуга: a1 после пересчёта');
  assert.equal(arc.a2, '90.000', 'дуга: a2 после пересчёта');
  assert.equal(c.$raw.ccw, false, 'ccw инвертирован');
});

test('элемент: ElType числа, Is*, габариты и длина по типам', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 3, 4);
  c.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, true);
  c.AddCircle(0, 0, 5);
  c.Add({ t: 'spline', p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } });
  assert.deepEqual([c[0].ElType, c[1].ElType, c[2].ElType, c[3].ElType], [1, 2, 3, 0], 'ElType — числа, неизвестный 0');
  assert.equal(c[0].IsLine(), true, 'IsLine');
  assert.equal(c[1].IsArc(), true, 'IsArc');
  assert.equal(c[2].IsCircle(), true, 'IsCircle');
  assert.equal(c[3].IsList(), false, 'неизвестный — не список');
  assert.equal(c[3].Pos1, null, 'у неизвестного нет Pos1');
  nearNum(c[0].ObjLength(), 5, 1e-9, 'длина отрезка 3-4-5');
  nearNum(c[1].ObjLength(), 5 * Math.PI, 1e-9, 'длина четверти r=10');
  const min = { x: 0, y: 0 }, max = { x: 0, y: 0 };
  assert.equal(c[0].Gabarits(min, max), true, 'Gabarits отрезка');
  assert.deepEqual([min, max], [{ x: 0, y: 0 }, { x: 3, y: 4 }], 'габарит через {x,y}');
  const vmin = { Value: null }, vmax = { Value: null };
  c[2].Gabarits(vmin, vmax);
  assert.deepEqual(vmin.Value, { x: -5, y: -5 }, 'габарит через {Value}');
  assert.deepEqual(vmax.Value, { x: 5, y: 5 }, 'габарит через {Value}');
  assert.deepEqual(c[0].Size(), { x: 3, y: 4 }, 'Size отрезка');
});

test('элемент: DistanceToPoint и ClosestPoint — отрезок, окружность, дуга', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  c.AddCircle(0, 0, 5);
  c.AddArc({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }, true);
  assert.equal(c[0].DistanceToPoint({ x: 5, y: 5 }), 5, 'отрезок: перпендикуляр');
  assert.equal(c[1].DistanceToPoint({ x: 10, y: 0 }), 5, 'окружность: до линии');
  nearNum(c[2].DistanceToPoint({ x: 5, y: 5 }), 10 - Math.SQRT2 * 5, 1e-6, 'дуга: точка внутри сектора');
  nearNum(c[2].DistanceToPoint({ x: 0, y: -20 }), 22.360679, 1e-5, 'дуга: снаружи — до ближайшего конца');
  assert.deepEqual(c[0].ClosestPoint({ x: 5, y: 7 }), { x: 5, y: 0 }, 'ClosestPoint отрезка');
  nearNum(c[2].ClosestPoint({ x: 5, y: 5 }).x, Math.SQRT1_2 * 10, 1e-6, 'ClosestPoint дуги — на окружности');
});

test('элемент: PointOn / NormalOn / TangentOn — параметры и ссылки', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  c.AddCircle(0, 0, 5);
  const p = { x: 0, y: 0 };
  assert.equal(c[0].PointOn(0.5, p), true, 'PointOn вернул true');
  assert.deepEqual(p, { x: 5, y: 0 }, 'точка на середине отрезка');
  const v = { Value: null };
  c[0].PointOn(0.5, v);
  assert.deepEqual(v.Value, { x: 5, y: 0 }, 'PointOn в {Value}');
  // Нормаль горизонтального отрезка и касательная окружности в (r,0) дают
  // −0 по X (dx = -sin(0)); assert/strict различает −0 и 0, а для скрипта
  // это одно и то же число — поэтому сравнение по координатам.
  const t = { x: 0, y: 0 };
  c[0].TangentOn(0, t);
  nearNum(t.x, 1, 1e-9, 'касательная отрезка X');
  nearNum(t.y, 0, 1e-9, 'касательная отрезка Y');
  const n = { x: 0, y: 0 };
  c[0].NormalOn(0, n);
  nearNum(n.x, 0, 1e-9, 'нормаль отрезка X');
  nearNum(n.y, 1, 1e-9, 'нормаль отрезка Y');
  const ct = { x: 0, y: 0 };
  c[1].TangentOn(0, ct);
  nearNum(ct.x, 0, 1e-9, 'касательная окружности X');
  nearNum(ct.y, 1, 1e-9, 'касательная окружности Y');
});

test('FindNearestObject: Distance и Obj — обе ссылки через Value', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddLine(0, 0, 10, 0);
  c.AddCircle(20, 0, 5);
  const d = { Value: null }, o = { Value: null };
  assert.equal(c.FindNearestObject({ x: 4, y: 3 }, d, o), true, 'нашёл');
  assert.equal(d.Value, 3, 'ближайшее — отрезок на 3 мм');
  assert.equal(o.Value.ElType, ELTYPE.line, 'Obj — обёртка элемента');
});

test('обёртка мутирует модель: AddLine растит исходный {ccw, elems}', () => {
  const f = factory();
  const modelContour = { ccw: true, elems: [] };
  const c = f.wrap(modelContour);
  c.AddLine(0, 0, 10, 0);
  assert.equal(modelContour.elems.length, 1, 'правка дошла до модели (основа Ф6)');
  assert.equal(f.wrap(null).Count, 0, 'wrap(null) — пустой контур');
  assert.equal(f.wrap(undefined).Count, 0, 'wrap(undefined) — пустой контур');
});

test('неизвестный член: чтение живёт, вызов — ошибка фазы Ф1 + warn', () => {
  const warns = [];
  const f = factory({ warn: (m) => warns.push(m) });
  const c = f.NewContour();
  assert.equal(typeof c.SomethingNew, 'function', 'чтение не бросает');
  assert.throws(() => c.SomethingNew(), /ещё не реализован \(фаза Ф1\)/, 'вызов — ошибка фазы');
  assert.ok(warns.some((w) => w.includes('API «Contour.SomethingNew»')), 'в журнал: ' + warns.join(' | '));
});

test('dupContour: глубокая копия с нормализацией ccw и dir', () => {
  const src = { ccw: false, elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'arc', c: { x: 0, y: 0 }, p1: { x: 10, y: 0 }, p2: { x: 0, y: 10 }, dir: '1', r: '10', a1: '0.000', a2: '90.000' },
    { t: 'circle', c: { x: 1, y: 2 }, r: 3 },
    { t: 'list', contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } }] } },
  ] };
  const copy = dupContour(src);
  assert.equal(copy.ccw, false, 'ccw сохранён');
  assert.notEqual(copy.elems[0], src.elems[0], 'копия элемента');
  assert.notEqual(copy.elems[0].p1, src.elems[0].p1, 'копия точки');
  assert.equal(copy.elems[1].dir, true, 'dir приведён к boolean');
  assert.equal(copy.elems[1].r, 10, 'r приведён к числу');
  assert.equal(copy.elems[1].a1, '0.000', 'a1 сохранён');
  assert.equal(copy.elems[3].contour.elems[0].p2.x, 1, 'вложенный список скопирован');
  assert.notEqual(copy.elems[3].contour.elems[0].p2, src.elems[3].contour.elems[0].p2, 'и глубоко');
});

test('Rounding: скругляет угол, контур остаётся замкнутым, возвращает дугу', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddRectangle(0, 0, 40, 20);
  const arc = c.Rounding(1, 1, 5);
  assert.ok(arc && arc.ElType === ELTYPE.arc, 'возвращена дуга для AddButt');
  assert.equal(c.Count, 5, '4 стороны + дуга');
  assert.equal(c.IsClosedContour(), true, 'контур замкнут');
  assert.equal(c.IsCounterClockWise(), true, 'обход сохранён');
  nearNum(c.ObjLength(), 120 - 2 * 5 + Math.PI * 5 / 2, 1e-6, 'длина с одним скруглением');
  const a = c.$raw.elems.find(e => e.t === 'arc');
  nearNum(a.r, 5, 1e-9, 'радиус');
  assert.equal(a.dir, true, 'CCW-дуга');
  assert.deepEqual(a.c, { x: 5, y: 5 }, 'центр внутри угла');
  assert.deepEqual(a.p1, { x: 0, y: 5 }, 'вход из левой стороны');
  assert.deepEqual(a.p2, { x: 5, y: 0 }, 'выход в нижнюю сторону');
  assert.equal(c.Rounding(20, 20, 0), null, 'r=0 — no-op');
});

test('Symmetry: достраивает замкнутый контур отражением относительно прямой', () => {
  const f = factory();
  const c = f.NewContour();
  c.AddRectangle(0, 0, 40, 20);
  const n = c.Symmetry(0, 0, 1, 0, false);
  assert.ok(n >= 4, 'есть элементы');
  assert.equal(c.IsClosedContour(), true, 'контур замкнут');
  assert.deepEqual(c.Size(), { x: 40, y: 40 }, 'исходник + отражение по X');
  nearNum(c.$raw.elems.reduce((s, e) => s + (e.t === 'line' ? Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y) : 0), 0),
    160, 1e-6, 'периметр 40×40');

  const d = f.NewContour();
  d.AddRectangle(0, 0, 40, 20);
  d.Symmetry(0, 0, 0, 1, false);
  assert.deepEqual(d.Size(), { x: 80, y: 20 }, 'отражение по Y');
});
