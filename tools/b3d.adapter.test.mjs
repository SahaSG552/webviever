// tools/b3d.adapter.test.mjs — слой 5: дерево записей → модель вьюера.
// Эталон — Test.model.xml (windows-1251): контуры панелей, пазы (имя/знак/w/d/
// prof/traj), дуги с a1/a2 в градусах (CCW-нормализованная пара).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel, faceHole, sideHole, voidBands, drillHoles, contourFromPrims, DEFAULT_DRILL_RULES } from '../src/b3d/adapter.js';
import { formPartsOf, fastenerCatalog } from '../src/b3d/roles.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const { roots } = parseRecords(payload);

const { root, extras } = toViewerModel(roots);
// Дерево модели повторяет структуру выгрузки БАЗИС: первым идёт «Габаритная рамка»
// (type=limits), затем служебные узлы — панели берём по типу.
const panels = root.children.filter(n => n.type === 'panel');

const EPS = 0.01;
const near = (a, b) => Math.abs(a - b) <= EPS;
const near2 = (p, q) => near(p.x, q.x) && near(p.y, q.y);

// --- эталон: Test.model.xml (windows-1251; DOMParser в node нет) ---
const xml = new TextDecoder('windows-1251')
  .decode(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.model.xml')));

const attr = (s) => { const o = {}; for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2]; return o; };
const v2 = (s) => { const [x, y] = s.split(';').map(Number); return { x, y }; };

/** Панели эталона: атрибуты узла, контур (elems), пазы (атрибуты + prof/traj elems). */
function xmlPanels() {
  const out = [];
  for (const m of xml.matchAll(/<node\b([^>]*)>([\s\S]*?)<\/node>/g)) {
    if (!/<panel\b/.test(m[2])) continue;
    const na = attr(m[1]);
    const body = m[2];
    const elems = (s) => [...s.matchAll(/<e\b([^>]*?)\/>/g)].map((e) => attr(e[1]));
    const sub = (tag, s) => {
      const mm = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>').exec(s);
      return mm ? elems(mm[1]) : null;
    };
    const cb = /<contour\b[^>]*>([\s\S]*?)<\/contour>/.exec(body);
    const cuts = [];
    for (const cc of body.matchAll(/<cut\b([^>]*)>([\s\S]*?)<\/cut>/g)) {
      const ca = attr(cc[1]);
      cuts.push({ ...ca, prof: sub('prof', cc[2]), traj: sub('traj', cc[2]) });
    }
    out.push({ ...na, contour: elems(cb[1]), cuts });
  }
  return out;
}
const refPanels = xmlPanels();

/** Сравнение цепочки элементов (b3d-модель) с эталонными <e> (только линии). */
function cmpElems(got, ref, label) {
  assert.equal(got.length, ref.length, label + ': число элементов');
  got.forEach((e, j) => {
    const re = ref[j];
    assert.equal(e.t, re.t, `${label}[${j}] t`);
    assert.ok(near2(e.p1, v2(re.p1)) && near2(e.p2, v2(re.p2)),
      `${label}[${j}]: ${JSON.stringify(e.p1)}→${JSON.stringify(e.p2)} vs ${re.p1}→${re.p2}`);
  });
}

test('адаптер даёт 4 панели, контуры совпадают с Test.model.xml', () => {
  assert.equal(root.type, 'model', 'root.type');
  assert.equal(extras.panels, 4, `extras.panels = ${extras.panels}`);
  assert.equal(panels.length, 4, `узлов-панелей: ${panels.length}`);
  assert.ok(extras.records > 1000 && extras.unknown > 0, 'extras.records/unknown заполнены');
  const ref = refPanels.sort((a, b) => Number(a.artPos) - Number(b.artPos));
  const got = [...panels].sort((a, b) => Number(a.artPos) - Number(b.artPos));
  got.forEach((n, i) => {
    assert.equal(n.type, 'panel', `type узла ${i}`);
    assert.equal(n.name, ref[i].name, `name ${i}`);
    assert.ok(near(n.pos.x, Number(ref[i].pos.split(';')[0])), `pos.x ${i}`);
    assert.equal(n.panel.contour.ccw, true, `ccw контура ${i}`);
    cmpElems(n.panel.contour.elems, ref[i].contour, `контур ${i}`);
  });
});

test('пазы: имена/знаки/профили/траектории совпадают с эталоном', () => {
  // панель uid=3985: pos ≈ 142.564;−32.289
  const n3985 = panels.find((n) => near(n.pos.x, 142.564) && near(n.pos.y, -32.289));
  assert.ok(n3985, 'панель 3985 в модели');
  const ref = refPanels.find((p) => p.uid === '3985');
  assert.ok(ref, 'панель 3985 в эталоне');
  assert.equal(n3985.panel.cuts.length, 4, '4 паза');
  n3985.panel.cuts.forEach((cut, i) => {
    const rc = ref.cuts[i];
    assert.equal(cut.name, rc.name, `имя паза ${i}: «${cut.name}»`);
    assert.equal(cut.sign, rc.sign, `знак паза ${i}: «${cut.sign}»≠«${rc.sign}»`);
    assert.equal(cut.prof.elems.length, 4, `prof эл. ${i}`);
    assert.equal(cut.traj.elems.length, 1, `traj эл. ${i}`);
    assert.ok(near(cut.w, Number(rc.w)) && near(cut.d, Number(rc.d)),
      `w/d паза ${i}: ${cut.w}×${cut.d} vs ${rc.w}×${rc.d}`);
    cmpElems(cut.prof.elems, rc.prof, `prof ${i}`);
    cmpElems(cut.traj.elems, rc.traj, `traj ${i}`);
  });
});

test('a1/a2 дуг в градусах и CCW-нормализованы', () => {
  const angDeg = (p, cc) => {
    const d = (Math.atan2(p.y - cc.y, p.x - cc.x) * 180) / Math.PI;
    return ((d % 360) + 360) % 360;
  };
  // R5: дуга r=5 в профиле (по эталону — панель uid=3991; ищем паз по имени)
  const r5 = panels.map((n) => n.panel.cuts.find((cc) => cc.name === 'R5')).find(Boolean);
  assert.ok(r5, 'паз R5 найден');
  const arc1 = r5.prof.elems.find((e) => e.t === 'arc');
  assert.ok(arc1, 'R5: дуга в профиле');
  assert.ok(near(arc1.r, 5), `r=${arc1.r}`);
  assert.equal(arc1.dir, true, 'dir=1');
  assert.equal(typeof arc1.a1, 'string', 'a1 — строка, как в model.xml');
  assert.equal(arc1.a1, '90', 'эталон a1');
  assert.equal(arc1.a2, '180', 'эталон a2');
  assert.ok(Math.abs(Number(arc1.a1) - angDeg(arc1.p1, arc1.c)) <= EPS, 'dir=1 ⇒ a1 = angle(p1)');
  assert.ok(Math.abs(Number(arc1.a2) - angDeg(arc1.p2, arc1.c)) <= EPS, 'dir=1 ⇒ a2 = angle(p2)');
  // dir=0: пара переставлена (дуга профиля Groove2, c=-15;19; эталон a1=180, a2=265.397)
  const g2 = panels.map((n) => n.panel.cuts.find((cc) => cc.name === 'Groove2')).find(Boolean);
  assert.ok(g2, 'паз Groove2 найден');
  const arc0 = g2.prof.elems.find((e) => e.t === 'arc' && e.dir === false);
  assert.ok(arc0, 'дуга dir=0 в профиле Groove2');
  assert.equal(arc0.a1, '180', 'эталон a1 (переставлен)');
  assert.ok(Math.abs(Number(arc0.a2) - 265.397) <= EPS, `a2=${arc0.a2} ≈ эталон 265.397`);
  assert.ok(Math.abs(Number(arc0.a1) - angDeg(arc0.p2, arc0.c)) <= EPS, 'dir=0 ⇒ a1 = angle(p2)');
  assert.ok(Math.abs(Number(arc0.a2) - angDeg(arc0.p1, arc0.c)) <= EPS, 'dir=0 ⇒ a2 = angle(p1)');
  // карман «Выборка 3» (панель 3993): prof = 3 линии + дуга, ccw=0, traj нет
  const n3993 = panels.find((n) => near(n.pos.x, 4187.821));
  assert.ok(n3993, 'панель 3993 (pos 4187.821)');
  const v3 = n3993.panel.cuts.find((cc) => cc.name === 'Выборка 3');
  assert.ok(v3, 'паз «Выборка 3» у панели 3993');
  assert.equal(v3.prof.elems.filter((e) => e.t === 'line').length, 3, '3 линии в кармане');
  assert.equal(v3.prof.elems.filter((e) => e.t === 'arc').length, 1, '1 дуга в кармане');
  assert.equal(v3.prof.ccw, false, 'ccw=0 у кармана');
  assert.equal(v3.traj, null, 'traj нет');
});

test('модель-объект: есть type/name/pos/quat/panel', () => {
  const first = panels[0];
  assert.ok(first, 'первая панель');
  assert.equal(first.type, 'panel', 'type');
  assert.equal(typeof first.name, 'string', 'name — строка');
  assert.ok(first.name.length > 0, 'name непустое');
  assert.ok(near(first.pos.x, 142.564) && near(first.pos.y, -32.289), `pos=${JSON.stringify(first.pos)}`);
  assert.deepEqual(first.quat, { x: 0, y: 0, z: 0, w: 1 }, 'quat');
  assert.equal(first.panel.thickness, 19, 'thickness=19');
  assert.equal(first.panel.contour.elems.length, 4, '4 элемента контура');
  assert.ok(Array.isArray(first.panel.holes), 'holes — массив');
  assert.ok(Array.isArray(first.children), 'children — массив');
  assert.ok(near(first.gsize.x, 1100) && near(first.gsize.y, 2000) && near(first.gsize.z, 19),
    `gsize=${JSON.stringify(first.gsize)}`);
});

// --- движок сверления: правило грани входа ---------------------------------
// Сверло — ОТРЕЗОК: от детали в направлении флага на длину owner. Плица
// занимает по толщине [0, th]; отверстие есть, если отрезок пересекает плиту
// хотя бы на minReach мм. Грань входа — та, с которой сверло входит в плиту.

const P = (depth, mode = 0) => ({ x: 0, y: 0, z: 0, flags: [0, 0, 1], r: 2, depth, mode });
const UP = [0, 0, 1];
const DOWN = [0, 0, -1];

test('faceHole: деталь на грани входа — отверстие с этой грани', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  // сверло вверх (dz=+1) → вход снизу (z=0), глубина = длина сверла
  assert.deepEqual(faceHole(P(13), [10, 20, 0], UP, th, R), { z: 0, dz: 1, depth: 13 });
  // сверло вниз (dz=−1) → вход сверху (z=th)
  assert.deepEqual(faceHole(P(13), [10, 20, th], DOWN, th, R), { z: th, dz: -1, depth: 13 });
});

test('faceHole: сверло идёт ОТ детали — в плиту уходит owner − расстояние до грани', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  // деталь на 5.5 мм ниже нижней грани, сверло 21.5 мм → в плиту 16 мм
  assert.deepEqual(faceHole(P(21.5), [0, 0, -5.5], UP, th, R), { z: 0, dz: 1, depth: 16 });
  // на 1 мм ниже, сверло 10 мм → глубина 9
  assert.deepEqual(faceHole(P(10), [0, 0, -1], UP, th, R), { z: 0, dz: 1, depth: 9 });
});

test('faceHole: сверло, не достающее до материала, не сверлится', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  // сверло 1 мм, деталь на 0.94 мм выше верхней грани, сверло вниз — до плиты 0.06 мм
  assert.equal(faceHole(P(1), [0, 0, th + 0.94], DOWN, th, R), null);
  // сверло мимо плиты (деталь под панелью, сверло вниз)
  assert.equal(faceHole(P(13), [0, 0, -5], DOWN, th, R), null);
});

test('faceHole: деталь ВНУТРИ материала не сверлится (кроме сквозного режима)', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  assert.equal(faceHole(P(13), [0, 0, 0.5], UP, th, R), null);
  assert.equal(faceHole(P(13), [0, 0, th - 0.5], DOWN, th, R), null);
  // сквозной режим (DrillMode=1) — отверстие насквозь, глубина = толщина,
  // но ТОЛЬКО если сверло реально проходит панель (кончик выходит за дальнюю грань):
  // кончик на 2.5 мм раньше верхней грани ⇒ панель не пройдена ⇒ отверстия нет
  assert.equal(faceHole(P(13, 1), [0, 0, 0.5], UP, th, R), null);
  // кончик выходит за верхнюю грань ⇒ отверстие насквозь
  assert.deepEqual(faceHole(P(16, 1), [0, 0, 0.5], UP, th, R), { z: 0, dz: 1, depth: 16 });
});

test('faceHole: сквозной режим — глубина = толщина панели', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  assert.deepEqual(faceHole(P(16, 1), [0, 0, 0], UP, th, R), { z: 0, dz: 1, depth: 16 });
  assert.deepEqual(faceHole(P(21.5, 1), [0, 0, -5.5], UP, th, R), { z: 0, dz: 1, depth: 16 });
});

test('faceHole: разворот сверла по «зеркальной» паре (навес LIBRA H2)', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  // деталь стоит на ВЕРХНЕЙ грани, а флаг смотрит вверх (от панели) →
  // с «зеркальной» парой Базис сверлит от верхней грани вниз на owner
  const mirror = { part: { flags: [-1, 0, 0] } };
  assert.deepEqual(faceHole(P(13), [10, 20, th], UP, th, R, mirror), { z: th, dz: -1, depth: 13 });
  // без «зеркальной» пары отверстия нет
  assert.equal(faceHole(P(13), [10, 20, th], UP, th, R, null), null);
  // разворот работает только при точном стоянии на грани (не «где-то рядом»)
  assert.equal(faceHole(P(13), [10, 20, th + 2], UP, th, R, mirror), null);
});

test('правила сверления по умолчанию: досягаемость и допуски', () => {
  assert.equal(DEFAULT_DRILL_RULES.minReach, 0.5);
  assert.equal(DEFAULT_DRILL_RULES.faceEpsIn, 0.25);
  assert.equal(DEFAULT_DRILL_RULES.clipDepth, true);
  assert.equal(DEFAULT_DRILL_RULES.modeMin, 0);       // DrillMode не признак «сверлить»
  assert.equal(DEFAULT_DRILL_RULES.flip, true);      // разворот по «зеркальной» паре
  assert.equal(DEFAULT_DRILL_RULES.mirrorMax, 60);   // радиус поиска пары, мм
  assert.equal(DEFAULT_DRILL_RULES.mirrorAcross, true);  // пара — по другую сторону панели
  assert.equal(DEFAULT_DRILL_RULES.sideNear, false);  // боковое «от детали» — выключено
  // боковое сверление (новое правило)
  assert.equal(DEFAULT_DRILL_RULES.sideRule, 'new');
  assert.equal(DEFAULT_DRILL_RULES.sideInside, 'detail');
  assert.equal(DEFAULT_DRILL_RULES.sideInsideNeedSingle, true);
  assert.equal(DEFAULT_DRILL_RULES.sideInsideMinOwner, 2);
  assert.equal(DEFAULT_DRILL_RULES.sideReach, true);
});

// --- боковое сверление (dz = 0) ---
const RECT = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
const sideR = (extra = {}) => ({ ...DEFAULT_DRILL_RULES, sideTh: 16, sideSibs: 0, ...extra });
const part = (depth) => ({ r: 2.5, depth, flags: [1, 0, 0] });

test('sideHole: деталь внутри материала, сверло короче расстояния до кромки → отверстие ОТ ДЕТАЛИ', () => {
  const R = sideR();
  // деталь в 20 мм от кромки, сверло вглубь на 13 мм (короче пути до кромки)
  const h = sideHole(part(13), [20, 50, 8], [1, 0, 0], RECT, R);
  assert.deepEqual(h, { x: 20, y: 50, depth: 13 });
});

test('sideHole: форма из нескольких деталей → отверстие от кромки (как прежде)', () => {
  const R = sideR({ sideSibs: 2 });
  // та же геометрия, но форма «многослойная» — отверстие сверлится ОТ КРОМКИ
  const h = sideHole(part(13), [20, 50, 8], [1, 0, 0], RECT, R);
  assert.equal(h, null);                      // сверло не дотягивает до кромки (13 < 20)
});

test('sideHole: деталь снаружи — вход по ходу сверла, глубина ОТ ТОЧКИ ВХОДА', () => {
  const R = sideR();
  // деталь в 1 мм снаружи, сверло 2 мм: досягаемость 1 мм > 0.5 → отверстие у кромки.
  // Базис отсчитывает глубину ОТ точки входа ⇒ 2 − 1 = 1 мм (замерено:
  // MEBCOM1217 owner=39, до входа 0.25 ⇒ 38.75; LPPF503 owner=10, до входа 3.5 ⇒ 6.5).
  const h = sideHole(part(2), [-1, 50, 8], [1, 0, 0], RECT, R);
  assert.deepEqual(h, { x: 0, y: 50, depth: 1 });
  // деталь в 12.5 мм снаружи, сверло 13 мм: досягаемость 0.5 мм — не больше ⇒ отверстия нет
  assert.equal(sideHole(part(13), [-12.5, 50, 8], [1, 0, 0], RECT, R), null);
});

// --- ВЫЕМКА ПАЗА (кромки) на пути сверла ------------------------------------
// Кромка «Zero+2мм» полки срезает 12 мм её края: шкант 8×45 (owner 45)
// Базис сверлит ОТ фрезерованной кромки на 33 мм (эталон DXF АР270-2:
// слой D8_33MM_TSV), а не 45 мм от исходного края.
//
// Выемка строится из РЕЗА модели (voidBands): профиль инструмента протянут
// вдоль траектории; на высоте отверстия инструмент снимает полосу по сечению
// профиля, а не по его габариту.
/** Рез «Zero»: траектория x 88..100 (12 мм), профиль — прямоугольник 100×12. */
const cutZero = (vTop = 12) => ({
  name: 'Zero', type: '0', front: 1,
  traj: { elems: [{ t: 'line', p1: { x: 88, y: 0 }, p2: { x: 100, y: 0 } }] },
  prof: { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
    { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: vTop } },
    { t: 'line', p1: { x: 100, y: vTop }, p2: { x: 0, y: vTop } },
    { t: 'line', p1: { x: 0, y: vTop }, p2: { x: 0, y: 0 } },
  ] },
});

test('sideHole: выемка паза на пути сверла — отверстие начинается в материале', () => {
  const R = sideR({ sideVoids: voidBands([cutZero()], 16) });
  // деталь на правом краю (x=100), сверло вглубь (−X) на 45 мм; первые 12 мм — воздух
  const h = sideHole(part(45), [100, 50, 8], [-1, 0, 0], RECT, R);
  assert.deepEqual(h, { x: 88, y: 50, depth: 33 }, 'вход в материал — за выемкой, глубина 45 − 12');
});

test('sideHole: выемка вне Z-полосы отверстия — глубина не меняется', () => {
  // ось сверла z=8, выемка по Z 0..6 ⇒ пересечения по толщине нет
  const R = sideR({ sideVoids: voidBands([cutZero(6)], 16) });
  const h = sideHole(part(45), [100, 50, 8], [-1, 0, 0], RECT, R);
  assert.deepEqual(h, { x: 100, y: 50, depth: 45 });
});

test('sideHole: ось сверла КАСАЕТСЯ края выемки — выемка не считается', () => {
  // ось идёт ровно по краю выемки (x=88 — начало траектории) ⇒ сверло лишь касается
  const R = sideR({ sideVoids: voidBands([cutZero()], 16) });
  const h = sideHole(part(21), [88, 50, 8], [0, 1, 0], RECT, R);
  assert.deepEqual(h, { x: 88, y: 50, depth: 21 }, 'касание выемки не уменьшает глубину');
});

test('sideHole: фаска «Скругление» R50 — выемка по ФОРМЕ профиля, отверстие живое', () => {
  // АР270-2, панель «Тумба_Пр_Ст» (500×544, 50 мм): кромка «Скругление» R50 —
  // профиль ЧЕТВЕРТЬ-КРУГ, а не прямоугольник. Габарит профиля (50×50) накрыл бы
  // полосу 50 мм и убил торцевое отверстие у края (эталон DXF: D8_35MM_TSV).
  const RECT500 = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 544 }, { x: 0, y: 544 }];
  const skrug = {
    name: 'Скругление', type: '0', front: 1,
    traj: { elems: [{ t: 'line', p1: { x: 500, y: 0 }, p2: { x: 500, y: 544 } }] },
    prof: { elems: [
      { t: 'line', p1: { x: 0, y: 50 }, p2: { x: 50, y: 50 } },
      { t: 'arc', c: { x: 50, y: 0 }, p1: { x: 50, y: 50 }, p2: { x: 0, y: 0 }, r: 50, dir: true },
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 50 } },
    ] },
  };
  const R = sideR({ sideTh: 50, sideVoids: voidBands([skrug], 50) });
  // деталь в 5 мм над верхней кромкой (x=495), сверло вниз на 35 мм
  const h = sideHole(part(35), [495, 549, 8], [0, -1, 0], RECT500, R);
  assert.deepEqual(h, { x: 495, y: 544, depth: 30 }, 'фаска не съедает отверстие у кромки');
});

// --- ВЫЕМКА ПАЗА: полосы из разрезов модели ------------------------------------
// Формат разрезов вьювера: элементы {t, p1, p2} (НЕ примитивы x1/y1 — см. geom.js).
test('voidBands: полоса выемки — по траектории (N) и Z-полоса по профилю', () => {
  // «фреза из файла»: профиль Y (2..14) ВНУТРИ толщины ⇒ призмовый паз: Z-полоса = Y профиля
  const zero = {
    name: 'Zero', type: '0', front: 1,
    traj: { elems: [{ t: 'line', p1: { x: 74, y: -336 }, p2: { x: 86, y: -336 } }] },
    prof: { elems: [
      { t: 'line', p1: { x: 6, y: 2 }, p2: { x: 338, y: 2 } },
      { t: 'line', p1: { x: 338, y: 2 }, p2: { x: 338, y: 14 } },
      { t: 'line', p1: { x: 338, y: 14 }, p2: { x: 6, y: 14 } },
      { t: 'line', p1: { x: 6, y: 14 }, p2: { x: 6, y: 2 } },
    ] },
  };
  const bands = voidBands([zero], 16);
  assert.equal(bands.length, 1, 'одна полоса выемки');
  const b = bands[0];
  assert.deepEqual([b.z0, b.z1], [2, 14], 'Z-полоса = Y профиля (призмовый паз)');
  assert.equal(b.zoff, 0, 'призмовый паз: Y профиля = Z панели напрямую');
  // D = (1,0) ⇒ N = (0,1): профиль смещается по нормали, траектория — вдоль D
  assert.deepEqual([b.a.x, b.a.y], [74, -336], 'начало траектории');
  assert.deepEqual(b.D.map(v => Math.round(v * 1e6) / 1e6 + 0), [1, 0]);
  assert.deepEqual(b.N.map(v => Math.round(v * 1e6) / 1e6 + 0), [0, 1]);
  assert.equal(b.len, 12, 'длина траектории');
  // профиль — в локальных координатах инструмента (X — смещение по N, Y — по Z)
  const xs = b.prof.map(p => p.x);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [6, 338], 'смещения профиля по нормали');
});

test('voidBands: «фреза из файла» с Y вне толщины — верх профиля на грани (front=1 → HighZ)', () => {
  const cut = {
    name: 'Tool', type: '0', front: 1,
    traj: { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }] },
    prof: { elems: [
      { t: 'line', p1: { x: 0, y: 18 }, p2: { x: 4, y: 18 } },
      { t: 'line', p1: { x: 4, y: 18 }, p2: { x: 4, y: 30 } },
      { t: 'line', p1: { x: 4, y: 30 }, p2: { x: 0, y: 30 } },
      { t: 'line', p1: { x: 0, y: 30 }, p2: { x: 0, y: 18 } },
    ] },
  };
  const b = voidBands([cut], 16)[0];
  // Z: faceZ = 16 (front=1), профиль 18..30 ⇒ zoff = 16 − 30 ⇒ полоса z 4..16
  assert.deepEqual([b.z0, b.z1], [4, 16]);
  assert.equal(b.zoff, -14, 'инструмент сдвинут по Z: zoff = faceZ − ymax');
});

test('voidBands: «выборка» (type=2) и криволинейная траектория — полос не дают', () => {
  const base = {
    name: 'X', type: '2', front: 1,
    traj: { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }] },
    prof: { elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 4, y: 0 } }, { t: 'line', p1: { x: 4, y: 0 }, p2: { x: 4, y: 8 } }, { t: 'line', p1: { x: 4, y: 8 }, p2: { x: 0, y: 8 } }, { t: 'line', p1: { x: 0, y: 8 }, p2: { x: 0, y: 0 } }] },
  };
  assert.deepEqual(voidBands([base], 16), [], 'выборка — область в ЛСК панели, не полоса');
  const arc = { ...base, type: '0', traj: { elems: [{ t: 'arc', c: { x: 0, y: 0 }, p1: { x: 5, y: 0 }, p2: { x: 0, y: 5 }, r: 5 }] } };
  assert.deepEqual(voidBands([arc], 16), [], 'криволинейная траектория не разобрана');
});

test('faceHole: сквозной режим при детали ВНУТРИ материала — только если сверло проходит панель', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  const through = { part: { flags: [0, 0, -1], mode: 1, depth: 3, r: 6 } };
  // деталь на 3 мм выше нижней грани, сверло вниз на 3 мм ⇒ кончик ровно на грани:
  // панель НЕ пройдена насквозь ⇒ отверстия нет (LERCOM1065)
  assert.equal(faceHole(through.part, [718.5, 666, 3], [0, 0, -1], th, R), null);
  // сверло на 18 мм при детали на 1 мм выше нижней грани ⇒ проходит панель ⇒ отверстие есть
  const ok = { part: { flags: [0, 0, 1], mode: 1, depth: 18, r: 4 } };
  assert.deepEqual(faceHole(ok.part, [626, 87, 1], [0, 0, 1], th, R), { z: 0, dz: 1, depth: 16 });
});

test('связь крепёж → форма: по ХЕШУ, а не по имени', () => {
  // каталог: две записи с ОДНИМ именем, но разными деталями
  const A = [{ x: 18, y: 0, z: 0, flags: [1, 0, 0], r: 4, depth: 20, mode: 2, hasMode: true }];
  const B = [{ x: 16, y: 0, z: 0, flags: [1, 0, 0], r: 4, depth: 34, mode: 2, hasMode: true }];
  const catalog = new Map([
    [111222, A], [333444, B],                   // хеш-ссылки
    ['!111222', A], ['!333444', B],             // однозначные значения
    ['Шкант', A],                               // имя — ведёт к ПЕРВОЙ записи
  ]);
  const rec = (kids) => ({ type: 0, name: 'x', v: null, kids });
  const f = (name, v) => ({ type: 5, name, v });
  // крепёж с хеш-ссылкой 333444 → берётся вторая запись (B), а не первая по имени
  const fast = rec([f('Front', 3001), f('offset', 333444), { type: 6, name: 'name', v: 'Шкант' }]);
  assert.equal(formPartsOf(catalog, fast), B);
  // без хеша (только имя) → первая запись (прежнее поведение)
  const fast2 = rec([f('Front', 3001), { type: 6, name: 'name', v: 'Шкант' }]);
  assert.equal(formPartsOf(catalog, fast2), A);
  // стратегия 'name' игнорирует хеш
  assert.equal(formPartsOf(catalog, fast, 'name'), A);
});

// --- точность координат отверстий -----------------------------------------
// Базис отдаёт скрипту ПОЛНУЮ точность координат отверстия: DXF_to_CNC.js
// округляет их сам (f2 = 2 знака). Если адаптер округляет до 3 знаков, то
// значение на границе «.xx5» подпрыгивает на 0,01 мм (АР270-2, панели 41/42:
// 1288.1249841647 → 1288.125 → f2 1288.13 вместо 1288.12).

test('сверление: координаты отверстия НЕ округляются до 3 знаков', () => {
  const X = 1288.1249841647004;
  const Y = 1511.8749890559450;
  const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
  const panel = {
    node: {
      panel: {
        thickness: 16,
        cuts: [],
        contour: {
          ccw: true,
          elems: [line(0, 0, 3000, 0), line(3000, 0, 3000, 2000), line(3000, 2000, 0, 2000), line(0, 2000, 0, 0)],
        },
      },
    },
    q: [0, 0, 0, 1],
    p: [0, 0, 0],
  };
  const part = {
    uid: 1,
    part: { x: 0, y: 0, z: 0, r: 1.5, depth: 10, mode: 0, flags: [0, 0, -1] },
    q: [0, 0, 0, 1],
    p: [X, Y, 16],
    p0: [X, Y, 16],
  };
  drillHoles([panel], [part], {});
  const holes = panel.node.panel.holes || [];
  assert.equal(holes.length, 1, 'отверстие найдено');
  assert.equal(holes[0].x, X, 'x — полная точность');
  assert.equal(holes[0].y, Y, 'y — полная точность');
});

// --- точность координат контура ---------------------------------------------
// Сырые примитивы blob'а несут точность самого Базиса (шум ~1e-13). Округление
// до 3 знаков превращало номинал в ровное «.685» — границу округления, где
// дальнейшая арифметика скрипта (вычитание границ) уводила значение за
// границу и DXF получал -319.69 вместо -319.68 (АР270-2, панель 1).

test('контур: координаты НЕ округляются до 3 знаков', () => {
  const c = contourFromPrims([
    { t: 'line', x1: -319.68450927734375, y1: -413, x2: -319.68450927734398, y2: -623 },
    { t: 'arc', cx: -314.68450927734369, cy: -413, x1: -314.68450927734369, y1: -408, x2: -319.68450927734375, y2: -413, dir: true, r: 5 },
  ]);
  assert.equal(c.elems[0].p1.x, -319.68450927734375, 'p1.x — полная точность');
  assert.equal(c.elems[0].p2.x, -319.68450927734398, 'p2.x — полная точность');
  assert.equal(c.elems[1].c.x, -314.68450927734369, 'c.x — полная точность');
  assert.equal(c.elems[1].r, 5, 'r');
});

// --- глубина отверстия: от ВХОДА до КОНЧИКА сверла ---------------------------
// Базис меряет глубину не по длине сверла в материале, а от точки входа
// (грань панели / пересечение оси с кромкой) до кончика сверла. Разница —
// смещение детали крепежа относительно грани (АР270-2, панель 12: деталь на
// 0.0169 мм внутри материала ⇒ Базис даёт 35.0169, а не 35).

test('лицевое отверстие: глубина = от грани входа до кончика сверла', () => {
  const th = 16;
  const R = DEFAULT_DRILL_RULES;
  // деталь на 0.002 мм ВНУТРИ материала (крепёж приподнят над гранью), сверло вверх
  const h = faceHole(P(13), [100, 200, 0.002], UP, th, R);
  assert.deepEqual(h, { z: 0, dz: 1, depth: 13.002 }, 'глубина до кончика, а не длина сверла');
  // деталь снаружи (ниже грани) — длина сверла в материале (без изменений)
  const h2 = faceHole(P(10), [100, 200, -5], UP, th, R);
  assert.deepEqual(h2, { z: 0, dz: 1, depth: 5 }, 'снаружи — как было');
});

test('боковое отверстие: глубина = от входа (кромки) до кончика сверла', () => {
  const R = DEFAULT_DRILL_RULES;
  // АР270-2, панель 12: деталь (2098.0024, −259.5), сверло вдоль −X, owner 35;
  // вход (кромка) = 2098.0193 — позади детали; кончик = 2098.0024 − 35.
  const owner = 35;
  const rel = [2098.0024, -259.5];
  const dir = [-1, 0];
  const entry = { x: 2098.0193356488917, y: -259.5 };
  const d = R.sideDepth(owner, entry, rel, dir, null);
  assert.ok(Math.abs(d - 35.0169356488917) < 1e-9, `depth=${d}`);
  // вход ВПЕРЕДИ детали (сверло начато снаружи) — без изменений: owner − до входа
  const d2 = R.sideDepth(39, { x: 100 + 0.25, y: 0 }, [100, 0], [1, 0], null);
  assert.ok(Math.abs(d2 - 38.75) < 1e-9, `depth2=${d2}`);
});


