// tools/b3d.fronttex.test.mjs — носители front/tex панели (roles.frontTexCarriers).
//
// Что закреплено тестом (замер по корпусу — dev/scratch/_ft-rule.mjs, 46 файлов,
// 25 с эталоном, 2409 панелей, 0 расхождений):
//   • имена полей-носителей пляшут от файла к файлу ⇒ носитель ищется ПО ФАЙЛУ
//     по форме и позиции поля, а не по имени;
//   • только записи-панели модельной ветки (копии журнала дают ложные поля);
//   • только прямые u8-листья ПОСЛЕ строки материала (ложные кандидаты лежат
//     ДО материала);
//   • front — значения ⊆{0,1}, НЕ чисто {1}, САМОЕ ПОЗДНЕЕ по индексу;
//     tex — ⊆{1,2}, НЕ чисто {1}, САМОЕ РАННЕЕ;
//   • поля нет ⇒ default (XBS не сериализует default): front=2, tex=0.
//   • угловой маркер: прямой f64 ≈ π/2 ПОСЛЕ материала ⇒ tex=1 (точная
//     биекция с tex=1 на 46 файлах корпуса, 0 конфликтов с u8-носителем);
//     работает как fallback, когда u8-носителя в файле нет (АКАН021fas).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import {
  frontTexCarriers, frontTexOf, selectModelPanels, posKid, materialKid, uidOf,
  MODEL_ROOT_INDEX,
} from '../src/b3d/roles.js';
import { toViewerModel } from '../src/b3d/adapter.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.join(here, '..', 'public', 'samples');

const loadRoots = async (name) => {
  const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, `${name}.b3d`)));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  return parseRecords(payload).roots;
};
const rootsTest = await loadRoots('Test');
const roots1221 = await loadRoots('MEBCOM1221');

/** Панели эталонного model.xml: uid → {front, tex}. */
function refPanels(name) {
  const xml = new TextDecoder('windows-1251')
    .decode(fs.readFileSync(path.join(SAMPLES, `${name}.model.xml`)));
  const attrs = (s) => {
    const o = {};
    for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2];
    return o;
  };
  const nodeAt = (pos) => {
    let best = {};
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) {
      if (m[2] === '/') continue;
      best = attrs(m[1]);
    }
    return best;
  };
  const out = new Map();
  for (const pm of xml.matchAll(/<panel\b([^>]*)>/g)) {
    const par = nodeAt(pm.index);
    if (par.type !== 'panel' || par.uid === undefined) continue;
    out.set(String(par.uid), attrs(pm[1]));
  }
  return out;
}

/** Панели собранной модели вьюера: uid → {front, tex}. */
function ourPanels(roots) {
  const { root } = toViewerModel(roots);
  const out = new Map();
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (n.type === 'panel' && n.uid !== undefined) {
      out.set(String(n.uid), { front: n.panel.front, tex: n.panel.tex });
    }
    for (const k of n.children || []) stack.push(k);
  }
  return out;
}

const count = (map, key) => {
  const o = {};
  for (const v of map.values()) o[v[key]] = (o[v[key]] || 0) + 1;
  return o;
};

const modelRecs = (roots, opts) => selectModelPanels(roots, opts).map((x) => x.rec);

/** Копия дерева записей (носители правятся без влияния на остальные тесты). */
const clone = (roots) => structuredClone(roots);

/** Прямые u8-листья модели (для проверки, что тестовая правка попала в поле). */
const stripU8 = (recs) => {
  for (const rec of recs) rec.kids = (rec.kids || []).filter((k) => k.type !== 3);
};

/** Все u8-листья с этим именем в модельной ветке (без дедупа: каждая запись = узел). */
function branchU8(roots, name) {
  const out = [];
  const stack = [roots[0].kids[MODEL_ROOT_INDEX]];
  while (stack.length) {
    const rec = stack.pop();
    for (const k of rec.kids || []) {
      if (k.type === 3 && k.name === name) out.push(k);
      else if (k.kids) stack.push(k);
    }
  }
  return out;
}

/**
 * Индекс строки материала — то же правило, что materialKid в roles.js:
 * первое строковое поле ПОСЛЕ под-объекта позиции. Носители ищутся только
 * ПОСЛЕ материала, поэтому синтетическое поле вставляется относительно него.
 */
function materialIndex(rec) {
  const kids = (rec && rec.kids) || [];
  const pk = posKid(rec);
  const from = pk ? kids.indexOf(pk) + 1 : 0;
  for (let i = from; i < kids.length; i++) if (kids[i].type === 6) return i;
  return -1;
}

/** Добавить u8-поле: сразу ПОСЛЕ материала ('start') или в конец записи ('end'). */
const addU8 = (recs, name, value, where) => {
  for (const rec of recs) {
    const kids = rec.kids || (rec.kids = []);
    const v = typeof value === 'function' ? value(recs.indexOf(rec)) : value;
    const kid = { name, type: 3, v, raw: null, kids: null };
    const mi = materialIndex(rec);
    if (where === 'end' || mi < 0) kids.push(kid);
    else kids.splice(mi + 1, 0, kid);
  }
};

/** Добавить f64-поле: 'start' — сразу ПОСЛЕ материала, 'before' — ДО материала. */
const addF64 = (recs, name, value, where) => {
  for (const rec of recs) {
    const kids = rec.kids || (rec.kids = []);
    const kid = { name, type: 5, v: value, raw: null, kids: null };
    const mi = materialIndex(rec);
    if (where === 'before' && mi >= 0) kids.splice(mi, 0, kid);
    else if (where === 'end' || mi < 0) kids.push(kid);
    else kids.splice(mi + 1, 0, kid);
  }
};

/** float32(π/2) — так угол записан в .b3d (в double π/2 = 1.5707963267948966). */
const PI2_F32 = 1.5707963705062866;

// ───────────────────────────────── 1. реальные образцы против эталона

test('Test.b3d: tex по носителю AnimType (значения ⊆{1,2}), front — default 2', () => {
  const carriers = frontTexCarriers(rootsTest);
  assert.equal(carriers.front, null, 'в Test.b3d носителя front нет');
  assert.equal(carriers.tex, 'AnimType');

  const ours = ourPanels(rootsTest);
  assert.equal(ours.size, 4);
  // pure-{2} — законный носитель tex: эталон даёт tex="2" для всех панелей,
  // а default tex = 0 ⇒ значение ОБЯЗАНО прийти из поля, а не из default.
  assert.deepEqual(count(ours, 'front'), { 2: 4 });
  assert.deepEqual(count(ours, 'tex'), { 2: 4 });

  const ref = refPanels('Test');
  assert.equal(ref.size, 4);
  for (const [uid, r] of ref) {
    assert.equal(String(ours.get(uid).front), r.front, `front uid=${uid}`);
    assert.equal(String(ours.get(uid).tex), r.tex, `tex uid=${uid}`);
  }
});

test('MEBCOM1221.b3d: tex по носителю MapBump, front — default; эталон 41/41', () => {
  const carriers = frontTexCarriers(roots1221);
  assert.equal(carriers.front, null);
  assert.equal(carriers.tex, 'MapBump');

  const ours = ourPanels(roots1221);
  assert.equal(ours.size, 41);
  assert.deepEqual(count(ours, 'front'), { 2: 41 });
  assert.deepEqual(count(ours, 'tex'), { 0: 2, 1: 33, 2: 6 });

  const ref = refPanels('MEBCOM1221');
  assert.equal(ref.size, 41);
  let bad = 0;
  for (const [uid, r] of ref) {
    if (String(ours.get(uid).front) !== r.front || String(ours.get(uid).tex) !== r.tex) bad++;
  }
  assert.equal(bad, 0, 'сверка с эталоном: расхождений нет');
});

// ───────────────────────────────── 2. правила выбора носителя (правки дерева)

test('носитель — ЛЮБОЕ имя: переименование поля не меняет распознавание', () => {
  const roots = clone(rootsTest);
  for (const rec of modelRecs(roots)) {
    const k = (rec.kids || []).find((x) => x.type === 3 && x.name === 'AnimType');
    if (k) k.name = 'ZzzНоситель';
  }
  const car = frontTexCarriers(roots);
  assert.deepEqual({ front: car.front, tex: car.tex }, { front: null, tex: 'ZzzНоситель' });
  assert.equal(frontTexOf(modelRecs(roots)[0], { front: null, tex: 'ZzzНоситель' }).tex, 2);
});

test('полей-кандидатов нет ⇒ default front=2, tex=0', () => {
  const roots = clone(rootsTest);
  stripU8(modelRecs(roots));
  const carriers = frontTexCarriers(roots);
  assert.equal(carriers.front, null);
  assert.equal(carriers.tex, null);
  assert.deepEqual(frontTexOf(modelRecs(roots)[0], carriers), { front: 2, tex: 0 });
  // frontTexOf без носителей (файл их не дал) — те же default
  assert.deepEqual(frontTexOf(modelRecs(roots)[0], null), { front: 2, tex: 0 });
});

test('pure-{1} — не кандидат ни для front, ни для tex', () => {
  const roots = clone(rootsTest);
  addU8(modelRecs(roots), 'Pure1', 1, 'end');
  const carriers = frontTexCarriers(roots);
  assert.equal(carriers.front, null, 'поле со значением 1 у всех панелей — не front');
  assert.equal(carriers.tex, 'AnimType', '…и не tex (носитель остался AnimType)');
});

test('front — САМОЕ ПОЗДНЕЕ u8-поле ⊆{0,1}, tex — САМОЕ РАННЕЕ ⊆{1,2}', () => {
  const roots = clone(rootsTest);
  const recs = modelRecs(roots);
  stripU8(recs);
  // после материала: сначала «ранние», затем в конце «поздние»
  addU8(recs, 'TexEarly', (i) => 1 + (i % 2), 'start');
  addU8(recs, 'FrontEarly', (i) => i % 2, 'start');
  addU8(recs, 'TexLate', (i) => 1 + (i % 2), 'end');
  addU8(recs, 'FrontLate', (i) => i % 2, 'end');
  const carriers = frontTexCarriers(roots);
  assert.equal(carriers.front, 'FrontLate', 'среди ⊆{0,1} берётся самое позднее');
  assert.equal(carriers.tex, 'TexEarly', 'среди ⊆{1,2} — самое раннее');
  // значения читаются из выбранного носителя, а не из одноимённого раньше поля
  assert.deepEqual(frontTexOf(recs[0], carriers), { front: 0, tex: 1 });
  assert.deepEqual(frontTexOf(recs[1], carriers), { front: 1, tex: 2 });
});

test('значения вне ⊆{0,1} / ⊆{1,2} disqualified', () => {
  const roots = clone(rootsTest);
  const recs = modelRecs(roots);
  stripU8(recs);
  addU8(recs, 'Bad', (i) => (i % 3), 'end'); // {0,1,2} — не подходит ни под маску
  addU8(recs, 'Two', 2, 'start');            // {2} — не front (2 = default), не tex? → tex
  const carriers = frontTexCarriers(roots);
  assert.equal(carriers.front, null);
  assert.equal(carriers.tex, 'Two');
});

// ───────────────────────────────── 3. угловой маркер tex=1 (f64 ≈ π/2)

test('f64 ≈ π/2 ПОСЛЕ материала ⇒ tex=1, даже если u8-носителя нет', () => {
  const roots = clone(rootsTest);
  const recs = modelRecs(roots);
  stripU8(recs);
  const car1 = frontTexCarriers(roots);
  assert.equal(car1.front, null);
  assert.equal(car1.tex, null);
  assert.deepEqual(frontTexOf(recs[0], { front: null, tex: null }), { front: 2, tex: 0 });

  addF64(recs, 'ParamType', PI2_F32, 'start');
  assert.deepEqual(frontTexOf(recs[0], { front: null, tex: null }), { front: 2, tex: 1 },
    'float32(π/2) распознаётся как tex=1');
});

test('π/2 ДО материала не считается маркером', () => {
  const roots = clone(rootsTest);
  const recs = modelRecs(roots);
  stripU8(recs);
  addF64(recs, 'BeforeMat', Math.PI / 2, 'before');
  assert.deepEqual(frontTexOf(recs[0], { front: null, tex: null }), { front: 2, tex: 0 });
});

test('u8-носитель приоритетнее углового маркера', () => {
  // Test.b3d: носитель AnimType = 2 у всех панелей ⇒ tex=2, даже если рядом π/2.
  const roots = clone(rootsTest);
  const recs = modelRecs(roots);
  addF64(recs, 'ParamType', PI2_F32, 'start');
  const carriers = frontTexCarriers(roots);
  assert.equal(carriers.tex, 'AnimType');
  assert.deepEqual(frontTexOf(recs[0], carriers), { front: 2, tex: 2 });
});

test('угловой маркер на реальном образце: tex=1 ровно там, где π/2', () => {
  // MEBCOM1221: носитель tex — MapBump; угловой маркер — F34889513 = π/2.
  // На панелях с MapBump=1 угол есть, на прочих — нет.
  const carriers = frontTexCarriers(roots1221);
  assert.equal(carriers.tex, 'MapBump');
  const recs = modelRecs(roots1221);
  let withAngle = 0;
  for (const rec of recs) {
    const kids = rec.kids || [];
    const mk = materialKid(rec);
    const from = mk ? kids.indexOf(mk) + 1 : 0;
    const hasAngle = kids.slice(from).some(
      (k) => (k.type === 5 || k.type === 10) && Math.abs(Number(k.v) - Math.PI / 2) <= 1e-5,
    );
    if (hasAngle) withAngle++;
    const tex = frontTexOf(rec, carriers).tex;
    assert.equal(tex === 1, hasAngle, `tex и π/2 совпадают (uid=${uidOf(rec)})`);
  }
  assert.ok(withAngle > 0, 'в образце есть панели с угловым маркером');
});

// ───────────────────────────────── 4. модельная ветка против копий журнала

test('копии журнала (ветка ≠ модели) носителя не задают', () => {
  const roots = clone(rootsTest);
  const rootKids = roots[0].kids;
  assert.ok(rootKids.length > MODEL_ROOT_INDEX, 'корень должен иметь не только модельную ветку');
  const base = modelRecs(roots)[0];
  // тот же носитель, но с «фронтовыми» значениями — в ЖУРНАЛЕ (ветка Front)
  const journal = rootKids.findIndex((k) => k && k.name === 'Front');
  assert.ok(journal >= 0 && journal !== MODEL_ROOT_INDEX);
  rootKids[journal].kids = rootKids[journal].kids || [];
  [0, 1].forEach((v, i) => {
    const fake = structuredClone(base);
    fake.kids.push({ name: 'FakeFront', type: 3, v, raw: null, kids: null });
    rootKids[journal].kids.push(fake);
  });
  assert.equal(frontTexCarriers(roots).front, null, 'журнальные копии не участвуют');

  // контроль: те же записи ВНУТРИ модельной ветки носитель дают ⇒ отсечка
  // работает именно по ветке, а не потому, что кандидат сломан
  const roots2 = clone(rootsTest);
  const model = roots2[0].kids[MODEL_ROOT_INDEX];
  [0, 1].forEach((v) => {
    const fake = structuredClone(base);
    fake.kids.push({ name: 'FakeFront', type: 3, v, raw: null, kids: null });
    model.kids.push(fake);
  });
  assert.equal(frontTexCarriers(roots2).front, 'FakeFront');
});

// ───────────────────────────────── 5. кэш

test('носители кэшируются по дереву; opts.modelRoot кэш обходит', () => {
  const roots = clone(rootsTest);
  const first = frontTexCarriers(roots);
  assert.equal(frontTexCarriers(roots), first, 'тот же объект из кэша WeakMap');

  addU8(modelRecs(roots), 'FakeFront', (i) => i % 2, 'end');
  assert.equal(frontTexCarriers(roots), first, 'кэш не пересчитывается сам');
  const fresh = frontTexCarriers(roots, { modelRoot: MODEL_ROOT_INDEX });
  assert.equal(fresh.front, 'FakeFront', 'явный modelRoot ⇒ пересчёт');
  assert.notEqual(fresh, first);
  assert.equal(frontTexCarriers(roots), first, 'и кэш при этом не перезаписан');
});

test('фронтальный контракт: носители применяются при сборке модели', () => {
  // правки в дереве ДО сборки отражаются в node.panel — adapter передаёт carriers
  const roots = clone(roots1221);
  // НЕ modelRecs(): selectModelPanels дедупит по (имя, позиция) и даёт 31 запись,
  // а вьюер строит узел на КАЖДУЮ запись модели (41) — правим все u8-листья ветки.
  for (const k of branchU8(roots, 'MapBump')) {
    // 2, а не 1: чисто {1} носителя disqualified (pure-{1}) ⇒ tex ушёл бы в default
    k.v = 2;
  }
  const car2 = frontTexCarriers(roots);
  assert.equal(car2.front, null);
  assert.equal(car2.tex, 'MapBump');
  const ours = ourPanels(roots);
  assert.equal(ours.size, 41);
  // 39 панелей несут поле ⇒ tex=2; у 2 поля нет ⇒ default 0 (XBS default не пишет)
  assert.deepEqual(count(ours, 'tex'), { 0: 2, 2: 39 });
  assert.deepEqual(count(ours, 'front'), { 2: 41 });
});
