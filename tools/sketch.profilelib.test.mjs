// Юнит-тесты итерации 47: библиотека профилей 2D-редактора.
// Проверяем: привязку сечения, хранилище, сопоставление НАРИСОВАННОГО с
// библиотечным (главное — привязка до сравнения), экспорт/импорт.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILE_STORE_KEY, anchorProfile, normalizeEntry, loadUser, saveUser,
  addProfile, removeProfile, renameProfile, allProfiles, profileByIdAny,
  profileOptions, matchProfile, nameFor, geomOf, toJson, fromJson, importJson
} from '../src/sketch/profilelib.js';
import {
  rectProfile, filletProfile, cornerProfile, chamferProfile, profileMatches
} from '../src/ops/profiles.js';

/** Копия сечения, сдвинутая на (dx;dy) — рисует «то же сечение в другом месте». */
function shift(prof, dx, dy) {
  return {
    ccw: prof.ccw,
    elems: prof.elems.map(e => {
      const c = { ...e };
      for (const k of ['p1', 'p2', 'c']) if (c[k]) c[k] = { x: c[k].x - dx, y: c[k].y - dy };
      return c;
    }),
  };
}

test.beforeEach(() => { saveUser([]); });

test('привязка: min габарита → (0;0), исходное положение в anchor', () => {
  const a = anchorProfile(rectProfile(10, 10));
  assert.deepEqual([a.prof.elems[0].p1.x, a.prof.elems[0].p1.y], [0, 0], 'прямоугольник и так при нуле');
  const f = anchorProfile(filletProfile(6, 16));
  assert.equal(f.anchor.y, 10, 'скругление выражено при y=thk−r');
  assert.equal(Math.min(...f.prof.elems.flatMap(e => [e.p1.y, e.p2.y])), 0, 'после привязки низ у нуля');
  const c = anchorProfile(cornerProfile(45, 16));
  assert.equal(c.anchor.y, 0);
  assert.equal(Math.min(...c.prof.elems.flatMap(e => [e.p1.y, e.p2.y])), 0);
});

test('привязка не портит дуги: a1/a2 остаются числами', () => {
  const a = anchorProfile(filletProfile(6, 16));
  const arc = a.prof.elems.find(e => e.t === 'arc');
  assert.ok(arc, 'дуга на месте');
  assert.ok(Number.isFinite(Number(arc.a1)) && Number.isFinite(Number(arc.a2)), 'углы для XML проставлены');
});

test('normalizeEntry: принимает контур и объект, отбрасывает пустое', () => {
  const r = normalizeEntry({ name: 'Мой', prof: rectProfile(8, 5) });
  assert.equal(r.name, 'Мой');
  assert.equal(r.source, 'user');
  assert.equal(r.prof.elems.length, 4);
  const bare = normalizeEntry(rectProfile(8, 5));      // массив элементов вместо объекта
  assert.equal(bare.prof.elems.length, 4);
  assert.equal(bare.name, 'Профиль', 'имя по умолчанию');
  assert.equal(normalizeEntry(null), null);
  assert.equal(normalizeEntry({ name: 'пусто', prof: { elems: [] } }), null);
});

test('хранилище: добавление, переименование, удаление (node — без localStorage)', () => {
  assert.equal(loadUser().length, 0);
  const rec = addProfile({ name: 'Паз 8×5', prof: rectProfile(8, 5) });
  assert.ok(rec.id);
  assert.equal(loadUser().length, 1, 'запись пережила вызов (memStore-фолбэк)');
  assert.ok(renameProfile(rec.id, 'Паз 8×6'));
  assert.equal(loadUser()[0].name, 'Паз 8×6');
  assert.ok(removeProfile(rec.id));
  assert.equal(loadUser().length, 0);
  assert.equal(removeProfile(rec.id), false, 'второе удаление — нечего');
  assert.ok(PROFILE_STORE_KEY.startsWith('bazis-sketch-profiles'), 'ключ по соглашению §42.4');
});

test('обзор: свои сверху, встроенные с source=bazis; поиск по id', () => {
  const rec = addProfile({ name: 'Свой', prof: rectProfile(8, 5) });
  const all = allProfiles();
  assert.equal(all[0].id, rec.id, 'порядок: пользовательские первыми');
  assert.ok(all.some(r => r.source === 'bazis' && r.id === 'rect-10x10'), 'встроенные видны');
  assert.equal(profileByIdAny(rec.id).name, 'Свой', 'своя запись находится');
  const lib = profileByIdAny('rect-10x10');
  assert.equal(lib.id, 'rect-10x10', 'встроенная тоже резолвится — id из селектора доходит до геометрии');
  assert.equal(lib.kind, 'rect', 'встроенная отдаётся как запись PROFILE_LIBRARY (kind/params, без prof)');
  assert.equal(geomOf(lib, 16).elems.length, 4, 'сечение встроенной строит geomOf');
  assert.equal(profileByIdAny('нет-такого'), null, 'несуществующий id — ничего');
  const opts = profileOptions();
  assert.ok(opts.every(o => o.value && o.label));
  assert.ok(opts.some(o => o.label === 'Паз 10×10'));
});

test('сопоставление: привязка до сравнения — скругление опознаётся при любой толщине', () => {
  // нарисованное у y=0..r то же, что эталонное у y=thk−r..thk
  const m = matchProfile(filletProfile(6, 40));
  assert.equal(m.id, 'fillet-6', 'R6 при толщине 40 опознан');
  assert.equal(nameFor(filletProfile(10, 16)), 'R10');
  assert.equal(profileMatches(filletProfile(6, 40), null, 16), null,
    'без привязки (profileMatches) то же сечение НЕ опознаётся — потому и свой matchProfile');
});

test('сопоставление: прямоугольник, скос, угловой — по геометрии, не по сдвигу', () => {
  assert.equal(matchProfile(rectProfile(12, 10)).id, 'rect-12x10');
  assert.equal(matchProfile(shift(rectProfile(12, 10), 37, 5)).id, 'rect-12x10', 'сдвиг не мешает');
  assert.equal(matchProfile(chamferProfile(5, 45)).id, 'chamfer-5x45');
  assert.equal(matchProfile(cornerProfile(45, 16)).id, 'corner-45');
});

test('сопоставление: своего профиля хватает, чужое остаётся чужим', () => {
  const rec = addProfile({ name: 'Ласточкин хвост', prof: rectProfile(8, 5) });
  assert.equal(matchProfile(shift(rectProfile(8, 5), 100, 200)).id, rec.id);
  assert.equal(matchProfile(rec.prof).source, 'user');
  // трапеция — не похожа ни на одну запись
  const trap = { ccw: true, elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } },
    { t: 'line', p1: { x: 10, y: 0 }, p2: { x: 8, y: 6 } },
    { t: 'line', p1: { x: 8, y: 6 }, p2: { x: 2, y: 6 } },
    { t: 'line', p1: { x: 2, y: 6 }, p2: { x: 0, y: 0 } },
  ] };
  assert.equal(matchProfile(trap), null);
  assert.equal(nameFor(trap), null);
});

test('geomOf: своя запись — своё сечение, встроенная — по параметрам и толщине', () => {
  const own = normalizeEntry({ name: 'Свой', prof: rectProfile(8, 5) });
  assert.equal(geomOf(own).elems.length, 4);
  const lib = allProfiles().find(r => r.id === 'fillet-6');
  assert.equal(geomOf(lib, 16).elems.some(e => e.t === 'arc'), true, 'R6 построен из params');
});

test('экспорт/импорт: снимок читается обратно, мусор — пусто, дубли не плодятся', () => {
  const a = addProfile({ name: 'А', prof: rectProfile(8, 5) });
  addProfile({ name: 'Б', prof: rectProfile(9, 4) });
  const json = toJson();
  assert.match(json, /"v": 1/);
  assert.equal(fromJson(json).length, 2);
  assert.equal(fromJson('не json').length, 0);
  assert.equal(fromJson('{"a":1}').length, 0);
  saveUser([]);
  assert.equal(importJson(json).length, 2, 'импорт восстановил список');
  assert.equal(importJson(json).length, 2, 'повторный импорт — без дублей');
  assert.equal(loadUser().filter(r => r.id === a.id).length, 1);
});
