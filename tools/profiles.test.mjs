// tools/profiles.test.mjs — ОБЩИЙ СЛОВАРЬ ПРОФИЛЕЙ ПАЗА (src/profiles.js).
// Контракт, на который опираются 3D-структура и 2D-редактор (библиотека
// профилей, редактор профиля, «паз с профилем»). Согласован с 2D-сессией
// (AGENTS.md §50.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILE_KINDS, PROFILE_KIND_BY_OPERATION, PROFILE_LIBRARY,
  profileById, profileDefaults, profileGeom, profileGeomOf,
  rectProfile, cornerProfile, chamferProfile, filletProfile,
  profileKindOf, profileParamsOf, profileMatches, profileNameOf, sameGeometry,
  profileBounds, cutProfileName, cutProfileText, cutProfileLabel,
  isStandardProfile, hasCustomProfileShape, profileNormalize, mirrorProfileY,
} from '../src/ops/profiles.js';
import { hasCustomProfile } from '../src/ops/kinds.js';

test('словарь видов профиля: у каждого вида — подпись и дескрипторы полей', () => {
  for (const [id, k] of Object.entries(PROFILE_KINDS)) {
    assert.ok(k.title, 'подпись: ' + id);
    assert.ok(Array.isArray(k.params), 'поля: ' + id);
    for (const f of k.params) {
      assert.ok(f.key && f.label, 'дескриптор поля: ' + id);
      assert.equal(typeof f.unit, 'string', 'единица: ' + f.key);
      assert.equal(typeof f.default, 'number', 'умолчание: ' + f.key);
      assert.ok(f.min < f.max, 'диапазон: ' + f.key);
    }
  }
  assert.equal(PROFILE_KINDS.rect.params.map(f => f.key).join(','), 'w,d');
  assert.equal(PROFILE_KINDS.fillet.params.map(f => f.key).join(','), 'r');
  assert.deepEqual(profileDefaults('fillet'), { r: 6 });
});

test('mirrorProfileY: зеркало сечения относительно середины толщины — как в Базисе', () => {
  // эталон public/samples/Test.model.xml (thk 19): front="0" → prof ccw="1" Y[0;4],
  // front="1" → prof ccw="0" Y[15;19] — те же точки в том же порядке, y → thk−y
  const p = rectProfile(10, 4);
  const m = mirrorProfileY(p, 19);
  assert.equal(m.ccw, false, 'знак обхода меняется');
  assert.equal(m.elems.length, 4);
  assert.deepEqual(m.elems[0].p1, { x: 0, y: 19 });
  assert.deepEqual(m.elems[0].p2, { x: 10, y: 19 });
  assert.deepEqual(m.elems[1].p2, { x: 10, y: 15 });
  assert.deepEqual(m.elems[3].p2, { x: 0, y: 19 });
  // обратное зеркало возвращает исходное сечение
  const back = mirrorProfileY(m, 19);
  assert.equal(back.ccw, true);
  assert.deepEqual(back.elems[0].p1, { x: 0, y: 0 });
  assert.deepEqual(back.elems[0].p2, { x: 10, y: 0 });
});

test('вид профиля не совпадает с видом операции, но они сопоставлены', () => {
  assert.equal(PROFILE_KIND_BY_OPERATION.slot, 'rect');
  assert.equal(PROFILE_KIND_BY_OPERATION.corner, 'corner');
  assert.equal(PROFILE_KIND_BY_OPERATION.chamfer, 'chamfer');
  assert.equal(PROFILE_KIND_BY_OPERATION.fillet, 'fillet');
  assert.equal(PROFILE_KIND_BY_OPERATION.profileGroove, 'custom');
  assert.notEqual(PROFILE_KINDS.rect.id, 'slot');
});

test('библиотека профилей: записи по id, у каждой вид и параметры', () => {
  assert.ok(PROFILE_LIBRARY.length);
  for (const lib of PROFILE_LIBRARY) {
    assert.ok(lib.id && lib.title && lib.kind, 'запись: ' + lib.id);
    assert.ok(PROFILE_KINDS[lib.kind], 'вид есть в словаре: ' + lib.id);
    assert.ok(lib.params && typeof lib.params === 'object', 'параметры: ' + lib.id);
  }
  assert.equal(profileById('fillet-6').title, 'R6');
  assert.equal(profileById('нет-такого'), null);
});

test('сечение rect: прямоугольник 0..w × 0..d', () => {
  const g = profileGeom('rect', { w: 12, d: 10 }, 16);
  assert.equal(g.elems.length, 4);
  assert.ok(g.elems.every(e => e.t === 'line'));
  assert.equal(g.ccw, true);
  const b = profileBounds(g);
  assert.equal(b.w, 12);
  assert.equal(b.h, 10);
  assert.equal(b.x0, 0);
  assert.equal(b.y0, 0);
});

test('сечение corner: треугольник под углом ang во всю толщину', () => {
  const g = profileGeom('corner', { ang: 45 }, 16);
  assert.equal(g.elems.length, 3);
  const b = profileBounds(g);
  assert.equal(b.h, 16, 'катет = толщина');
  assert.equal(b.w, 16, 'при 45° второй катет равен толщине');
});

test('сечение chamfer: треугольник глубины d под углом ang', () => {
  const g = profileGeom('chamfer', { d: 5, ang: 45 }, 16);
  assert.equal(g.elems.length, 3);
  const b = profileBounds(g);
  assert.equal(b.h, 5, 'глубина по Y');
  assert.equal(b.w, 5, 'при 45° ширина равна глубине');
});

test('сечение fillet: четверть-круг радиуса r у грани, дуга с a1/a2', () => {
  const g = profileGeom('fillet', { r: 6 }, 16);
  assert.equal(g.elems.length, 3);
  const arc = g.elems.find(e => e.t === 'arc');
  assert.ok(arc, 'есть дуга');
  assert.equal(arc.r, 6);
  assert.ok(arc.a1 !== undefined && arc.a2 !== undefined, 'углы дуги заданы (иначе XML ломается)');
  assert.equal(typeof arc.a1, 'number');
});

test('сечение custom: берётся из данных операции', () => {
  const prof = { ccw: false, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 5, y: 0 } }] };
  const g = profileGeom('custom', {}, 16, { prof });
  assert.equal(g.elems.length, 1);
  assert.equal(g.ccw, false);
  assert.equal(profileGeom('custom', {}, 16), null);
});

test('строители профилей совпадают с эталонными (opassign.js)', () => {
  // значения сняты с эталонных записей model.xml (2D-сторона переводит свои
  // строители на этот модуль — расхождение здесь означает расхождение в узле)
  const r = rectProfile(10, 5);
  assert.deepEqual(r.elems[0], { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } });
  const c = cornerProfile(45, 16);
  assert.deepEqual(c.elems[1], { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 16, y: 16 } });
  const ch = chamferProfile(5, 45);
  assert.deepEqual(ch.elems[2], { t: 'line', p1: { x: 5, y: 0 }, p2: { x: 0, y: 0 } });
  const f = filletProfile(6, 16);
  assert.deepEqual(f.elems[0], { t: 'line', p1: { x: 0, y: 16 }, p2: { x: 6, y: 16 } });
  assert.equal(f.elems[1].c.x, 6);
  assert.equal(f.elems[1].c.y, 10);
});

test('вид профиля распознаётся по геометрии', () => {
  assert.equal(profileKindOf(rectProfile(10, 5)), 'rect');
  assert.equal(profileKindOf(filletProfile(6, 16)), 'fillet');
  assert.equal(profileKindOf(chamferProfile(5, 45)), 'chamfer');
  assert.equal(profileKindOf(cornerProfile(45, 16), 16), 'corner');
  assert.equal(profileKindOf({ elems: [{ t: 'arc', c: { x: 0, y: 0 }, p1: { x: 1, y: 0 }, p2: { x: 0, y: 1 }, r: 1, dir: true }] }), 'custom');
  assert.equal(profileKindOf(null), null);
});

test('угловой паз отличается от скоса БЕЗ толщины — по положению горизонтального катета', () => {
  // §50.6, дефект 1: прежний признак «катет = толщина» через max(w,h) путал
  // угловой с косом при угле > 45° и требовал thk
  for (const ang of [30, 45, 60, 75]) {
    assert.equal(profileKindOf(cornerProfile(ang, 16)), 'corner', `угловой ${ang}° без thk`);
    assert.equal(profileKindOf(cornerProfile(ang, 16), 16), 'corner', `угловой ${ang}° с thk`);
  }
  // скос: горизонтальный катет на НИЖНЕЙ границе сечения (y = min)
  assert.equal(profileKindOf(chamferProfile(16, 45)), 'chamfer', 'скос d = толщине не угловой');
  assert.equal(profileKindOf(chamferProfile(16, 45), 16), 'chamfer');
  assert.equal(profileKindOf(chamferProfile(4, 30)), 'chamfer');
  // сечение повёрнуто (горизонтального ребра нет) — запасной признак по толщине
  const rotated = { elems: [
    { t: 'line', p1: { x: 0, y: 8 }, p2: { x: 8, y: 0 } },
    { t: 'line', p1: { x: 8, y: 0 }, p2: { x: 8, y: 16 } },
    { t: 'line', p1: { x: 8, y: 16 }, p2: { x: 0, y: 8 } },
  ] };
  assert.equal(profileKindOf(rotated, 16), 'corner', 'без горизонтального ребра — по толщине');
  assert.equal(profileKindOf(rotated), 'chamfer', 'без толщины не отличить — не угловой');
});

test('параметры восстанавливаются из геометрии', () => {
  assert.deepEqual(profileParamsOf(rectProfile(12, 10)), { w: 12, d: 10 });
  assert.deepEqual(profileParamsOf(filletProfile(6, 16)), { r: 6 });
  const ch = profileParamsOf(chamferProfile(5, 45));
  assert.equal(ch.d, 5);
  assert.equal(ch.ang, 45);
});

test('параметры углового паза: угол = atan2(катет по X, толщина), а не дополнение', () => {
  // §50.6: profileParamsOf(cornerProfile(30,16),16) давало {ang:59.999}
  // допуск 0.01° — координаты сечения округлены до 0.001 мм
  for (const ang of [30, 45, 60, 75]) {
    const p = profileParamsOf(cornerProfile(ang, 16), 16);
    assert.ok(Math.abs(p.ang - ang) <= 0.01, `угловой ${ang}° → ${p.ang}`);
    assert.equal(p.d, undefined, 'глубина углового — не параметр');
  }
  const c = profileParamsOf(chamferProfile(8, 30));
  assert.equal(c.d, 8);
  assert.ok(Math.abs(c.ang - 30) <= 0.01, `скос 30° → ${c.ang}`);
});

test('сечение любого вида отдаёт дуги с числами a1/a2 (§50.6, дефект 2)', () => {
  // без a1/a2 modelxml.serContour пишет a1="undefined", parse.parseContour теряет дугу
  const prof = { ccw: true, elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 6, y: 0 } },
    { t: 'arc', c: { x: 0, y: 6 }, p1: { x: 6, y: 0 }, p2: { x: 0, y: 12 }, r: 6, dir: true },
    { t: 'line', p1: { x: 0, y: 12 }, p2: { x: 0, y: 0 } },
  ] };
  const g = profileGeom('custom', {}, 16, { prof });
  const arc = g.elems.find(e => e.t === 'arc');
  assert.equal(typeof arc.a1, 'number', 'a1 число');
  assert.equal(typeof arc.a2, 'number', 'a2 число');
  assert.ok(Number.isFinite(arc.a1) && Number.isFinite(arc.a2));
  assert.ok(arc.a1 >= 0 && arc.a1 < 360 && arc.a2 >= 0 && arc.a2 < 360, 'углы в градусах 0..360');
  // эталонный fillet — тоже с a1/a2
  const f = profileGeom('fillet', { r: 6 }, 16);
  assert.equal(typeof f.elems.find(e => e.t === 'arc').a1, 'number');
});

test('profileNormalize: досчитывает a1/a2 и не трогает готовое', () => {
  const arc = { t: 'arc', c: { x: 0, y: 0 }, p1: { x: 5, y: 0 }, p2: { x: 0, y: 5 }, r: 5, dir: false };
  const g = profileNormalize({ ccw: true, elems: [arc] });
  assert.equal(typeof g.elems[0].a1, 'number');
  assert.equal(g.elems[0].a1, 90, 'dir=0 ⇒ a1 у конца p2');
  assert.equal(g.elems[0].a2, 0);
  // уже нормализованный контур — без изменений, входной объект не тронут
  const done = profileNormalize(g);
  assert.deepEqual(done, g);
  assert.deepEqual(g, profileNormalize(g), 'повторная нормализация идемпотентна');
  assert.equal(arc.a1, undefined, 'исходный объект не меняется');
  // дуга без центра остаётся как есть (падает не должен)
  const broken = profileNormalize({ ccw: true, elems: [{ t: 'arc', r: 1 }] });
  assert.equal(broken.elems[0].a1, undefined);
  assert.equal(profileNormalize(null), null);
  assert.equal(profileNormalize([]), null);
});

test('совпадение с библиотекой и имя профиля', () => {
  const m = profileMatches(rectProfile(10, 10), null, 16);
  assert.ok(m, 'прямоугольник 10×10 найден в библиотеке');
  assert.equal(m.id, 'rect-10x10');
  assert.equal(profileNameOf(rectProfile(10, 10), null, 16), 'Паз 10×10');
  assert.equal(profileNameOf(rectProfile(10, 10), 'fillet-6'), 'R6', 'по запросу id');
  assert.equal(profileMatches(rectProfile(11, 13), null, 16), null, 'чужая геометрия не подходит');
  assert.equal(profileNameOf(rectProfile(11, 13), null, 16), null);
  assert.ok(sameGeometry(rectProfile(10, 10), rectProfile(10, 10)));
  assert.ok(!sameGeometry(rectProfile(10, 10), rectProfile(10, 11)));
});

test('подпись профиля операции: pname → sign → параметры', () => {
  const c = { pname: 'Четверть 4х10', psign: 'Ч4х12', sign: 'Ч4х12', ptype: 1, w: 4, d: 12 };
  assert.equal(cutProfileName(c), 'Четверть 4х10');
  assert.equal(cutProfileText(c), '4×12');
  assert.equal(cutProfileLabel(c), 'Четверть 4х10 (4×12)');
  assert.equal(cutProfileLabel({ sign: 'R6', ptype: 7, r: 6 }), 'R6 (R6)');
  assert.equal(cutProfileLabel({ ptype: 7, r: 6 }), 'R6');
  assert.equal(cutProfileName({}), null);
});

test('подпись профиля по ВИДУ профиля (§50.6, пункт 3)', () => {
  // kind раньше не использовался (мёртвое выражение) — теперь задаёт формат
  assert.equal(cutProfileText({ w: 10, d: 5 }, 'rect'), '10×5');
  assert.equal(cutProfileText({ w: 10, d: 5 }, 'corner'), null, 'углового без угла не подписать');
  assert.equal(cutProfileText({ ang: 30 }, 'corner'), '30°');
  assert.equal(cutProfileText({ d: 4, ang: 30 }, 'chamfer'), '4×30°');
  assert.equal(cutProfileText({ d: 4 }, 'chamfer'), '4');
  assert.equal(cutProfileText({ r: 6 }, 'fillet'), 'R6');
  assert.equal(cutProfileText({ w: 8, d: 3, r: 6 }, 'rect'), '8×3', 'вид важнее случайного r');
  assert.equal(cutProfileText({ w: 8, d: 3 }), '8×3', 'без вида — прежняя эвристика');
});

test('признак стандартного сечения совпадает с entities.hasCustomProfile', () => {
  const rect = { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 } },
    { t: 'line', p1: { x: 1, y: 0 }, p2: { x: 1, y: 1 } },
    { t: 'line', p1: { x: 1, y: 1 }, p2: { x: 0, y: 1 } },
    { t: 'line', p1: { x: 0, y: 1 }, p2: { x: 0, y: 0 } },
  ] };
  const custom = { elems: [{ t: 'arc', c: { x: 0, y: 0 }, p1: { x: 1, y: 0 }, p2: { x: 0, y: 1 }, dir: true, r: 1 }] };
  assert.equal(isStandardProfile(rect), true);
  assert.equal(isStandardProfile(custom), false);
  assert.equal(hasCustomProfileShape(rect), false);
  assert.equal(hasCustomProfileShape(custom), true);
  assert.equal(hasCustomProfileShape(null), false);
  // правило одно с общим словарём сущностей
  assert.equal(hasCustomProfile({ prof: rect }), hasCustomProfileShape(rect));
  assert.equal(hasCustomProfile({ prof: custom }), hasCustomProfileShape(custom));
});

test('сечение библиотечной записи строится тем же кодом', () => {
  const g = profileGeomOf(profileById('rect-12x10'), 16);
  assert.ok(g);
  assert.equal(profileBounds(g).w, 12);
  assert.equal(profileBounds(g).h, 10);
});
