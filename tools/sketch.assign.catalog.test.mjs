// tools/sketch.assign.catalog.test.mjs — Ф5/П0: каталог профилей передаётся явно.
//
// L2 (движок операций) не должен знать про localStorage: каталог профилей
// приходит извне (`opts.catalog`). Ядро каталога — src/ops/profile-catalog.js,
// фасад с хранилищем — src/sketch/profilelib.js (L3).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  allProfiles, builtinProfiles, catalogById, catalogOptions,
  matchProfile, nameFor, geomOf, sectionBounds, anchorProfile,
} from '../src/ops/profile-catalog.js';
import { profileByIdAny, profileOptions, matchProfile as matchProfileLocal } from '../src/sketch/profilelib.js';
import { paramFields, resolveSection, profileIdOf } from '../src/sketch/opassign.js';

const userRecord = {
  id: 'u-rect-20x30',
  name: 'Свой 20×30',
  source: 'user',
  prof: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 20, y: 0 } }, { t: 'line', p1: { x: 20, y: 0 }, p2: { x: 20, y: 30 } }, { t: 'line', p1: { x: 20, y: 30 }, p2: { x: 0, y: 30 } }, { t: 'line', p1: { x: 0, y: 30 }, p2: { x: 0, y: 0 } }] },
  anchor: { x: 0, y: 0 },
};

test('каталог: свои записи и встроенные — в одном списке, встроенные из PROFILE_LIBRARY', () => {
  const list = allProfiles([userRecord]);
  assert.equal(list[0].id, userRecord.id, 'своя запись первой');
  assert.ok(list.length > builtinProfiles().length, 'встроенные добавлены');
  assert.ok(builtinProfiles().every((b) => b.source === 'bazis'));
});

test('каталог: поиск по id и опции поля «Профиль»', () => {
  const list = allProfiles([userRecord]);
  assert.equal(catalogById(list, userRecord.id).name, 'Свой 20×30');
  assert.equal(catalogById(list, 'нет-такого'), null);
  const opts = catalogOptions(list);
  assert.equal(opts[0].value, userRecord.id);
  assert.equal(opts[0].label, 'Свой 20×30');
  assert.equal(opts[0].source, 'user');
});

test('каталог: сопоставление сечения по каталогу извне', () => {
  const list = allProfiles([userRecord]);
  const bb = sectionBounds(userRecord.prof);
  assert.deepEqual(bb, { x0: 0, y0: 0, x1: 20, y1: 30, w: 20, h: 30 });
  const anchored = anchorProfile(userRecord.prof);
  assert.deepEqual(anchored.anchor, { x: 0, y: 0 });
  // каталог БЕЗ своей записи ⇒ сечение не опознаётся
  assert.equal(matchProfile(userRecord.prof, { thk: 16, catalog: builtinProfiles() }), null);
  // каталог СО своей записью ⇒ опознаётся
  const found = matchProfile(userRecord.prof, { thk: 16, catalog: list });
  assert.equal(found.id, userRecord.id);
  assert.equal(nameFor(userRecord.prof, { thk: 16, catalog: list }), 'Свой 20×30');
});

test('операции: paramFields берёт профиль из переданного каталога', () => {
  const list = allProfiles([userRecord]);
  const fields = paramFields('profileGroove', {}, 16, { catalog: list });
  const profField = fields.find((f) => f.key === 'profile');
  assert.ok(profField, 'поле «Профиль» есть');
  assert.ok(profField.options.some((o) => o.value === userRecord.id), 'своя запись в списке');
});

test('операции: resolveSection берёт сечение из переданного каталога', () => {
  const list = allProfiles([userRecord]);
  const sec = resolveSection({ profile: userRecord.id }, 16, { catalog: list });
  assert.ok(sec, 'сечение найдено по id из каталога');
  assert.equal(Math.round(sec.bb.w), 20);
  assert.equal(Math.round(sec.bb.h), 30);
  // каталога нет ⇒ запись не находится ⇒ null (а не тихий откат на localStorage)
  assert.equal(resolveSection({ profile: userRecord.id }, 16, { catalog: builtinProfiles() }), null);
});

test('операции: profileIdOf узнаёт id из переданного каталога', () => {
  const list = allProfiles([userRecord]);
  assert.equal(profileIdOf(userRecord.prof, 16, { catalog: list }), userRecord.id);
});

test('фасад: без каталога используется хранилище (свои + встроенные)', () => {
  const list = profileOptions();
  assert.ok(list.length >= builtinProfiles().length, 'встроенные доступны и через фасад');
  assert.equal(profileByIdAny(builtinProfiles()[0].id).id, builtinProfiles()[0].id);
  assert.equal(matchProfileLocal(userRecord.prof, { thk: 16 }), null, 'своей записи в хранилище нет');
});
