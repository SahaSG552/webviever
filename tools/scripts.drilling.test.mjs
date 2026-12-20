// tools/scripts.drilling.test.mjs — ФАЗА Ф2: мост движка сверления (src/scripts/api/drilling.js).
//
// Приёмка по AGENTS §51.4: «мост движка сверления (NewHoleDrilling → DrillHoles →
// FindBodyInfo) в ЛСК панели | Ø+глубина+координаты +dz совпадают с Базисом».
//
// Проверки сняты с реальных потребителей (Скрипты/Sudden/DXF_to_CNC.js,
// Скрипты/export_model_xml.js, Скрипты/AF-Soft/_ИКОС/SelectedObjectInfo20.js,
// Скрипты/Скрипты от БазисЦентра/Примеры/Операции с фурнитурой) и с bazis-api.d.ts
// (:6103-6126 TDrilledHole, :7664-7685 THoleDrilling, :11301 fastenerOperations).
//
// Дерево — СИНТЕТИЧЕСКИЙ вьюверовский узел {uid, type, name, pos, quat, children}
// с поворотом 90° вокруг Z у блока: именно поэтому мировые координаты НЕ совпадают
// с локальными, и тест ловит и «забыли трансформ», и «двойной трансформ»
// (исторический баг — Скрипты/Sudden/AGENTS.md:73).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createScriptRuntime } from '../src/scripts/runtime.js';
import { createModelApi } from '../src/scripts/api/model.js';
import { createDrillingApi, DRILL_MODE_NUM, DRILL_MODE_NAME, holeDrillMode } from '../src/scripts/api/drilling.js';

const nearNum = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) < tol, msg + ` (${a} vs ${b})`);
/** Вектор {x,y,z} ≈ ожидаемого. Допуск, а не точное равенство: мировой трансформ —
 *  плавающая арифметика (Rz90 через √2/2 даёт 14.999999999999998 — это НЕ ошибка моста). */
const nearVec = (v, e, msg, tol = 1e-6) => {
  assert.ok(v && typeof v === 'object', msg + ' — объект {x,y,z}, как его ждёт ToObject/Position');
  for (const k of ['x', 'y', 'z']) nearNum(v[k], e[k], tol, `${msg} (${k})`);
};
const IDENT = { x: 0, y: 0, z: 0, w: 1 };
/** Кватернион поворота на 90° вокруг Z: (x;y) → (−y;x); обратный — (x;y) → (y;−x). */
const RZ90 = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };

/**
 * Блок: pos (100;0;0) + Rz90. Панель: pos (10;20;0) без поворота ⇒ мировая рамка
 * панели pos = (100;0;0) + Rz90·(10;20;0) = (80;10;0), quat = Rz90.
 *
 * Записи отверстий панели (`node.panel.holes` — ЛОКАЛЬНЫЕ, их так пишет
 * adapter.js → mkHole), индексы ДО фильтрации:
 *   0 (5;8;16)    dir (0;0;−1) Ø8 r4 depth30 mode 1  src engine fast 77 → H[0] мир (72;15;16)
 *   1 (5;108;16)  dir (0;0;−1) Ø5 (r нет)  depth12 mode 2  src engine fast 77 → H[1] мир (−28;15;16)
 *   2 (300;8;0)   dir (0;0;+1) Ø15 src "furn" — своё отверстие фурнитуры ⇒ НЕ выдаётся
 *   3 (50;20;16)  dir (1;0;0)  Ø8 r4 depth12, поля src НЕТ (так пишет 2D-редактор) → H[2] мир (60;60;16)
 *   4 (60;20;16)  dir (0;1;0)  Ø6 r3 depth9 mode="1" СТРОКОЙ, src=""           → H[3] мир (60;70;16)
 */
function makeFixture() {
  const holes = [
    { x: 5, y: 8, z: 16, dx: 0, dy: 0, dz: -1, d: 8, r: 4, depth: 30, mode: 1, src: 'engine', fast: 77 },
    { x: 5, y: 108, z: 16, dx: 0, dy: 0, dz: -1, d: 5, depth: 12, mode: 2, src: 'engine', fast: 77 },
    { x: 300, y: 8, z: 0, dx: 0, dy: 0, dz: 1, d: 15, depth: 15, src: 'furn', fast: 77 },
    { x: 50, y: 20, z: 16, dx: 1, dy: 0, dz: 0, d: 8, r: 4, depth: 12 },
    { x: 60, y: 20, z: 16, dx: 0, dy: 1, dz: 0, d: 6, r: 3, depth: 9, mode: '1', src: '' },
  ];
  const panel = {
    uid: 11, type: 'panel', name: 'Боковина Л', pos: { x: 10, y: 20, z: 0 }, quat: IDENT,
    panel: { thickness: 16, holes, cuts: [], butts: [] },
  };
  const nested = {
    uid: 12, type: 'panel', name: 'Полка', pos: { x: 0, y: 0, z: 100 }, quat: IDENT,
    panel: { thickness: 16, holes: [{ x: 1, y: 2, z: 16, dx: 0, dy: 0, dz: -1, d: 5, r: 2.5, depth: 10, src: 'engine' }] },
  };
  const fast = {
    uid: 77, type: 'fastener', name: 'Конфирмат 4x50', pos: { x: 5, y: 28, z: 16 }, quat: IDENT,
    fast: { mat: 'сталь', art: 'К4x50' },
  };
  const block = { uid: 5, type: 'block', name: 'Корпус', pos: { x: 100, y: 0, z: 0 }, quat: RZ90, children: [panel, nested, fast] };
  const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [block] };
  return { root, block, panel, nested, fast, holes };
}

/** Мост поверх Ф1-модели — ровно так же, как их связывает runtime.js (:57-62). */
function makeApi(fx) {
  const st = { root: fx.root, file: 'E:/Работа/model.b3d', article: null, selected: [] };
  const model = createModelApi({}, () => st);
  const drilling = createDrillingApi(model);
  return { model, drilling, st };
}

/** Массовый вызов — единственный, который делает export_model_xml.js:106-107. */
function drilled(api, node) {
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodiesAndFasteners(api.model.Model);
  hd.DrillHoles();
  return hd.Bodies.FindBodyInfo(node).Holes;
}

/* ---------------- координаты: мир у просверлённого отверстия ---------------- */

test('Position просверлённого отверстия — МИРОВАЯ (поворот родителя применён)', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  assert.equal(H.Count, 4, 'присадка: 4 отверстия из 5 записей панели (furn отсечён)');
  nearVec(H[0].Position, { x: 72, y: 15, z: 16 },
    'локальные (5;8;16) → мировые (72;15;16): поворот блока 90° вокруг Z и его перенос');
  nearVec(H[1].Position, { x: -28, y: 15, z: 16 }, 'вторая запись — тот же трансформ (80 − 108; 10 + 5)');
  nearVec(H[2].Position, { x: 60, y: 60, z: 16 }, 'запись БЕЗ поля src');
  nearVec(H[3].Position, { x: 60, y: 70, z: 16 }, 'запись с src="" — в той же мировой системе');
});

test('Direction — мировая (только поворот, без переноса): ось сверла и dz', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  nearVec(H[0].Direction, { x: 0, y: 0, z: -1 }, 'dz = −1 — сверло вниз по нормали панели: знак направления не потерян');
  nearVec(H[2].Direction, { x: 0, y: 1, z: 0 }, 'боковое отверстие: локальная X панели → мировая Y');
  nearVec(H[3].Direction, { x: -1, y: 0, z: 0 }, 'локальная Y панели → мировая −X');
  nearVec(H[3].Position, { x: 60, y: 70, z: 16 }, 'направление не сдвигается точкой (nToGlobal — без переноса)');
});

test('panel.Holes (Ф1) — СВОИ отверстия, ЛОКАЛЬНЫЕ; HoleDrilling (Ф2) — МИРОВЫЕ', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const local = api.model.objectOf(fx.panel).Holes;
  const world = drilled(api, fx.panel);
  // Ф1 = СВОИ отверстия панели (как в Базисе: в панели лежит запись
  // сверления, а отверстия фурнитуры из файла даёт движок сверления).
  // Отверстия движка (src="engine") в Ф1 не попадают — иначе выгрузка Базиса
  // писала каждое отверстие дважды.
  assert.equal(local.Count, 3, 'Ф1: свои отверстия (furn + без src + src="")');
  assert.deepEqual(local[1].Position, { x: 50, y: 20, z: 16 }, 'Ф1 отдаёт запись как есть (так её хранит панель)');
  nearVec(world[0].Position, { x: 72, y: 15, z: 16 }, 'Ф2 переводит в мир (так делает Базис)');
  assert.deepEqual(world[0].OldHole.Position, { x: 5, y: 8, z: 16 },
    'OldHole — та же запись панели ⇒ ЛОКАЛЬНАЯ (доказательство: appendFastenerWorldHoles зовёт owner.ToGlobal, то есть там локальные)');
});

test('set Position — мировое значение пишется в ЛСК панели (обратный трансформ)', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const h = drilled(api, fx.panel)[2];
  h.Position = { x: 70, y: 20, z: 5 };
  nearVec({ x: fx.holes[3].x, y: fx.holes[3].y, z: fx.holes[3].z }, { x: 10, y: 10, z: 5 },
    'мир (70;20;5) → локально (10;10;5): Rz(−90)·((70;20;5) − (80;10;0))');
  nearVec(h.Position, { x: 70, y: 20, z: 5 }, 'круг «мир → запись → мир» в пределах 1e-6');
  assert.deepEqual([fx.holes[3].dx, fx.holes[3].dz, fx.holes[3].d, fx.holes[3].depth], [1, 0, 8, 12],
    'сеттер позиции не трогает направление, диаметр и глубину');
});

test('set Direction — мировое направление в ЛСК; понимает и {x,y,z}, и {dx,dy,dz}', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  H[2].Direction = { x: 0, y: -1, z: 0 };
  nearVec({ x: fx.holes[3].dx, y: fx.holes[3].dy, z: fx.holes[3].dz }, { x: -1, y: 0, z: 0 },
    'мировая −Y → локальная −X панели');
  H[0].Direction = { dx: 0, dy: 0, dz: 1 };
  assert.deepEqual([fx.holes[0].dx, fx.holes[0].dy, fx.holes[0].dz], [0, 0, 1], 'форма {dx,dy,dz} тоже принимается');
  nearVec(H[0].Direction, { x: 0, y: 0, z: 1 }, 'и отдаётся снова в мире');
});

test('Вложенная панель: мировой трансформ цепочки block ∘ panel', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodies(fx.root);                  // корень модели ⇒ рекурсия по всем детям
  hd.DrillHoles();
  assert.equal(hd.Bodies.Count, 2, 'обе панели блока (вложенность не важна)');
  const info = hd.Bodies.FindBodyInfo(fx.nested);
  nearVec(info.Holes[0].Position, { x: 98, y: 1, z: 116 },
    'локальные (1;2;16) → (98;1;116): мировая рамка Полки = (100;0;100) + Rz90');
});

/* ---------------- DrillMode: число на поверхности Ф2 ---------------- */

test('DrillMode — ЧИСЛО: нет поля ⇒ 0, 1 сквозное, 2 глухое, строка «1» ⇒ 1', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  assert.equal(H.Count, 4, 'четыре присадочных');
  assert.equal(H[0].DrillMode, 1, 'mode:1 (сквозное)');
  assert.equal(H[1].DrillMode, 2, 'mode:2 (глухое)');
  assert.equal(H[2].DrillMode, 0, 'поля нет ⇒ auto = 0 (эталонный model.xml пишет mode="0"|1|2)');
  assert.equal(H[3].DrillMode, 1, 'mode="1" СТРОКОЙ (в model.xml атрибут всегда строка) ⇒ число');
  for (const h of [H[0], H[1], H[2], H[3]]) {
    assert.equal(typeof h.DrillMode, 'number',
      'число, не строка: DXF_to_CNC.js:1291-1293 и CleanModelForProduction20.js:200-201 защищают обе формы, а экспортёр пишет A("mode", "" + h.DrillMode)');
  }
  assert.deepEqual(DRILL_MODE_NUM, { auto: 0, through: 1, blind: 2 }, 'таблица конверсии');
  assert.equal(DRILL_MODE_NAME[2], 'blind', 'имя по числу');
});

test('set DrillMode — сеттер принимает строку API и число; в запись ложится число', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  H[2].DrillMode = holeDrillMode.blind;    // 'blind' — как в bazis-api.d.ts:11326
  assert.equal(fx.holes[3].mode, 2, 'fastenerOperations.holeDrillMode — СТРОКИ, а запись панели — ЧИСЛО');
  H[2].DrillMode = 1;
  assert.equal(fx.holes[3].mode, 1, 'число проходит как есть');
  H[2].DrillMode = 7;
  assert.equal(H[2].DrillMode, 7, 'неизвестное число не схлопывается в 0 (геттер отдаёт то, что записали)');
});

test('Ф1 и Ф2 РАЗНЫЕ соглашения о DrillMode — это не баг, а два разных THole', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const f1 = api.model.objectOf(fx.panel).Holes;
  const f2 = drilled(api, fx.panel);
  // Ф1 — свои отверстия панели (без src="engine"): [furn, без src, src=""].
  assert.equal(f1[0].DrillMode, '', 'Ф1 (holeObject) отдаёт СЫРОЕ значение: без поля — ""');
  assert.equal(f2[2].DrillMode, 0, 'Ф2 — число 0');
  assert.equal(f1[2].DrillMode, '1', 'Ф1 не трогает строку из model.xml');
  assert.equal(f2[3].DrillMode, 1, 'Ф2 приводит её к числу');
});

test('holeDrillMode — строки по API-описанию (:11326), замороженный объект', () => {
  assert.deepEqual(holeDrillMode, { auto: 'auto', blind: 'blind', through: 'through' }, 'значения — строки');
  assert.equal(Object.isFrozen(holeDrillMode), true, 'заглушка скрипта не может его испортить');
});

/* ---------------- отбор отверстий ---------------- */

test('Отбор: src="furn" — своё отверстие фурнитуры, его в выдаче НЕТ; без src и src="" — ЕСТЬ', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  assert.deepEqual(H.$list().map((h) => h.x), [5, 5, 50, 60], 'порядок записей панели сохранён, furn (x=300) отсечён');
  assert.equal(H.$list().includes(fx.holes[2]), false, 'сама запись в выдачу не попала');
  assert.equal(H[2].src, '', 'запись без src ⇒ src "" — иначе присадка, нарисованная в 2D-редакторе, пропала бы из DXF-выгрузки');
  assert.equal(H[3].src, '', 'src="" — то же');
  assert.equal(H[0].src, 'engine', 'src="engine" — посчитано движком вьювера');
});

test('Diameter/Radius — взаимные фолбэки; Depth, Contour, Body, Owner, src', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  assert.equal(H[1].Diameter, 5, 'Diameter — поле d');
  nearNum(H[1].Radius, 2.5, 1e-9, 'r нет ⇒ Radius из d/2 (adapter.js → mkHole пишет оба, model.xml — не всегда)');
  H[0].Diameter = 10;
  assert.equal(fx.holes[0].d, 10, 'set Diameter пишет d');
  assert.equal(H[0].Radius, 4, 'r — отдельное поле записи, оно не меняется');
  assert.equal(H[0].Depth, 30, 'Depth — глубина сверления');
  H[0].Depth = 34;
  assert.equal(fx.holes[0].depth, 34, 'set Depth пишет запись');
  assert.equal(H[0].Contour, null, 'профиля отверстия нет ⇒ null (потребитель сам идёт в con.AddCircle(pos.x, pos.y, h.Radius) — :1329)');
  assert.equal(H[0].Body, api.model.objectOf(fx.panel), 'Body — обёртка панели (идентичность Ф1)');
  assert.equal(H[0].Owner, api.model.objectOf(fx.panel), 'Owner — тот же объект (THole-наследник)');
});

test('Bodies[i] и FindBodyInfo — ОДНО info: список тел и индекс по узлу не расходятся', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodiesAndFasteners(api.model.Model);
  hd.DrillHoles();
  const viaList = hd.Bodies.Items[0];
  const viaFind = hd.Bodies.FindBodyInfo(fx.panel);
  assert.equal(viaList, viaFind, 'DXF_to_CNC.js ходит то одним, то другим путём ⇒ один и тот же TBodyDrillInfo');
  viaList.Holes[0].Depth = 41;
  assert.equal(viaFind.Holes[0].Depth, 41, 'правка видима с обеих сторон');
  assert.equal(fx.holes[0].depth, 41, '…и в самой записи панели');
  hd.DrillHoles();
  assert.equal(hd.Bodies.Count, 2, 'повторный DrillHoles не удваивает список тел');
  assert.equal(hd.Bodies.FindBodyInfo(fx.panel).Holes[0].Depth, 41, 'и не теряет правку (запись — живая, не снимок)');
});

test('Коллекции живые: список наполняется ПОСЛЕ NewHoleDrilling(), доступ по индексу без Count', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  assert.equal(hd.Bodies.Count, 0, 'сразу после создания — пусто');
  const held = hd.Bodies;
  hd.AddBodies(fx.block);
  assert.notEqual(hd.Bodies, held, 'после правки списка — актуальная коллекция (доступоры соответствуют содержимому)');
  assert.equal(hd.Bodies[0] !== undefined, true, 'Bodies[0] без чтения Count');
  assert.equal(hd.Bodies.Items[0], hd.Bodies.Items[0], 'в пределах одного списка обёртка стабильна');
  hd.AddBodies(fx.block);
  assert.equal(hd.Bodies.Count, 2, 'повтор AddBodies — без дублей');
});

/* ---------------- вызовы, индексы, идентичность ---------------- */

test('Массовый вызов: AddBodiesAndFasteners(Model) + DrillHoles() — DXF_to_CNC.js:1882-1884', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodiesAndFasteners(api.model.Model);
  assert.equal(hd.Bodies.Count, 2, 'обе панели модели');
  assert.equal(hd.Fasteners.Count, 1, 'один крепёж');
  hd.DrillHoles();
  assert.equal(hd.Bodies.FindBodyInfo(fx.panel).Holes.Count, 4, 'сверление посчитано адаптером — мост отдаёт');
  assert.equal(hd.Fasteners[0].Holes.Count, 2, 'у крепежа 2 отверстия присадки (furn не в индексе)');
  assert.equal(hd.Fasteners[0].Fastener, api.model.objectOf(fx.fast), 'Fastener — обёртка узла крепежа');
});

test('Точечный вызов: AddBody(панель) + AddFasteners(Model) + DrillHoles() — SelectedObjectInfo20.js:229-238', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBody(api.model.objectOf(fx.panel));       // аргумент — ОБЁРТКА
  hd.AddFasteners(api.model.Model);
  hd.DrillHoles();
  assert.equal(hd.Bodies.Count, 1, 'только добавленная панель');
  assert.deepEqual(hd.$bodies(), [fx.panel], 'AddBody принял обёртку и разрезал её в узел');
  assert.equal(hd.Fasteners[0].Holes.Count, 2, 'индекс «крепёж → отверстия» построился по добавленному телу');
});

test('FindBodyInfo: стабилен в одном выражении, находит и НЕдобавленную панель, null для не-панели', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBody(fx.panel);
  hd.DrillHoles();
  // DXF_to_CNC.js:1902 зовёт ДВАЖДЫ в одном выражении и ждёт тот же набор отверстий
  const twice = hd.Bodies.FindBodyInfo(fx.panel) && hd.Bodies.FindBodyInfo(fx.panel).Holes;
  assert.equal(hd.Bodies.FindBodyInfo(fx.panel), hd.Bodies.FindBodyInfo(fx.panel), 'тот же объект info (индекс по узлу, живёт на всё время hd)');
  assert.equal(twice.Count, 4, 'тот же набор отверстий');
  assert.notEqual(hd.Bodies.FindBodyInfo(fx.nested), null, 'панель, которой нет в Bodies, тоже находится: её отверстия посчитаны движком вьювера, а не этим вызовом');
  assert.equal(hd.Bodies.FindBodyInfo(fx.nested).Holes.Count, 1, 'и с полным списком своих отверстий');
  assert.equal(hd.Bodies.FindBodyInfo(fx.fast), null, 'не-панель ⇒ null, как в Базисе');
  assert.equal(hd.Bodies.FindBodyInfo(null), null, 'пустой аргумент ⇒ null, а не исключение');
  assert.notEqual(hd.Bodies.FindBodyInfo(String(fx.panel.uid)), null, 'аргументом может быть и uid (String)');
});

test('Fastener — обёртка ПОСТОЯННОЙ идентичности: два отверстия одного крепежа — один ключ Map', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  assert.equal(H[0].Fastener, H[1].Fastener, 'SelectedObjectInfo20.js:243-249 кладёт Fastener ключом в Map<TFastener, TDrilledHole[]>');
  const m = new Map();
  m.set(H[0].Fastener, []);
  m.get(H[1].Fastener).push(H[1]);
  assert.equal(m.size, 1, 'Map различил один и тот же крепёж');
  assert.equal(H[2].Fastener, null, 'отверстие без fast (присадка из 2D-редактора) ⇒ Fastener null');
});

test('Индекс «крепёж → отверстия» строится в DrillHoles(): до неё у Fasteners пустые Holes', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodiesAndFasteners(api.model.Model);
  assert.equal(hd.Fasteners[0].Holes.Count, 0, 'без DrillHoles связей нет (в Базисе индекс тоже строит DrillHoles)');
  hd.DrillHoles();
  assert.equal(hd.Fasteners[0].Holes.Count, 2, 'после — есть');
  const pair = hd.Fasteners[0].Holes[0];
  nearVec(pair.Position, { x: 72, y: 15, z: 16 }, 'отверстие из ветки Fasteners — в той же мировой системе, что и из Bodies');
  assert.equal(pair.Fastener, api.model.objectOf(fx.fast), 'и с той же обратной ссылкой на крепёж');
});

test('DrillHoles() НИЧЕГО не считает: это мост, а не второй солвер (§5.1.2, §5.3, §5.3.1, §5.3.2)', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodies(fx.block);
  hd.DrillHoles();
  const before = hd.Bodies.FindBodyInfo(fx.panel).Holes.$list();       // $list — САМИ записи (не обёртки)
  fx.holes.push({ x: 900, y: 5, z: 16, dx: 0, dy: 0, dz: -1, d: 8, r: 4, depth: 16, mode: 1, src: 'engine' });
  assert.equal(hd.DrillHoles(), undefined, 'возврат — void, как в bazis-api.d.ts (:7684)');
  const info = hd.Bodies.FindBodyInfo(fx.panel);
  const after = info.Holes.$list();
  assert.equal(after.length, 5, 'новая запись панели появилась ⇒ отдаём ТО, что посчитал adapter.js, заново не считаем');
  assert.equal(after[0], before[0], 'та же запись, а не копия');
  nearVec(info.Holes[4].Position, { x: 75, y: 910, z: 16 }, 'новый Ø8×16 на (900;5) — мировой трансформ тот же');
});

test('AddBodies/AddFasteners: рекурсия по дереву, массив как аргумент, дедуп по uid', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodies(fx.block);
  hd.AddBodies(fx.block);
  hd.AddBody(fx.panel);
  hd.AddFasteners(api.model.Model);
  hd.AddFastener(fx.fast);
  hd.AddFastener(fx.panel);                 // панель крепежом не является
  hd.DrillHoles();
  assert.deepEqual(hd.$bodies(), [fx.panel, fx.nested], '2 панели, порядок обхода, без повторов');
  const hd2 = api.drilling.NewHoleDrilling();
  hd2.AddBodies([fx.panel, fx.nested]);
  assert.equal(hd2.Bodies.Count, 2, 'массив узлов тоже разбирается');
  assert.equal(hd2.Bodies.FindBodyInfo(fx.nested).Holes.Count, 1, 'Bodies.Holes читаются и ДО DrillHoles (они живут в панели)');
});

test('Коллекции — обычные объекты с ленивыми доступорами, НЕ Proxy: Items / Objects / [i] / Count', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const hd = api.drilling.NewHoleDrilling();
  hd.AddBodiesAndFasteners(api.model.Model);
  hd.DrillHoles();
  const B = hd.Bodies;
  assert.equal(B.Items, B, 'Items — сама коллекция: DXF_to_CNC.js:1283 читает list.Items ? list.Items[i] : list[i]');
  assert.equal(B.Objects, B, 'Objects — тот же путь (itemAt :3136-3142 перебирает ветки .Objects[i]/.Holes[i])');
  assert.equal(B.Count, 2, 'Count');
  assert.equal(B[0], B.Items[0], 'индекс и Items отдают ОДНУ обёртку (кэш по raw-узлу)');
  assert.equal(Object.getPrototypeOf(B), Object.prototype, 'обычный объект, не Proxy');
  assert.deepEqual(Object.keys(B).filter((k) => /^\d+$/.test(k)), [],
    'числовые доступоры НЕ перечислимы — for…in и Object.keys не выдают обёртки (Proxy оживил бы каждую ветку itemAt)');
  assert.deepEqual(Object.keys(B).sort(), ['$list', 'Count', 'FindBodyInfo'], 'служебное: Count, $list, FindBodyInfo');
  const read = (list, i) => (list.Items ? list.Items[i] : list[i]);      // приём потребителя :3014
  assert.equal(read(B, 1), read(B, 1), 'стабильность по индексу');
});

test('h.fast числом (.b3d) и строкой (model.xml) резолвится в ОДИН крепёж — AGENTS §22', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  fx.holes[0].fast = '77';                  // model.xml: атрибут всегда строка
  const wStr = H[0].Fastener;
  fx.holes[0].fast = 77;                    // .b3d: число
  const wNum = H[0].Fastener;
  assert.equal(wStr, wNum, 'Map по uid различает типы ⇒ ключ индекса нормализован строкой');
  assert.equal(wStr.Name, 'Конфирмат 4x50', 'крепёж найден в обоих написаниях');
  fx.holes[0].fast = 999;
  assert.equal(H[0].Fastener, null, 'битая ссылка ⇒ null, а не исключение');
});

test('OldHole — отверстие панели через Ф1: правка меняет и запись, и отверстие в теле', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const H = drilled(api, fx.panel);
  const old = H[0].OldHole;
  assert.deepEqual(old.Position, { x: 5, y: 8, z: 16 }, 'OldHole (TDrilledHole :6119 «Параметры оригинального отверстия») — ЛОКАЛЬНЫЕ координаты');
  old.Diameter = 12;
  assert.equal(fx.holes[0].d, 12, 'правка через OldHole идёт в запись панели');
  assert.equal(H[0].Diameter, 12, '…и сразу видна в просверлённом отверстии (в Базисе так же)');
});

/* ---------------- уровень realm: то, что реально зовёт скрипт ---------------- */

/** realm на node:vm — тот же интерфейс, что у iframe-области вьювера (tools/scripts.test.mjs). */
function createVmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца теста */ }
  };
}

function runProbe(text, fx) {
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: () => ({ root: fx.root, file: 'E:/Работа/model.b3d', selected: [] })
  });
  rt.addScriptFile('probe.js', text, 'E:/scripts/Sudden');
  const res = rt.run('probe.js');
  return { rt, res, logs: res.logs.map((l) => l.text) };
}

test('Скрипт: NewHoleDrilling() как свободный глобал — Ø, глубина, координаты и dz мировые', () => {
  const fx = makeFixture();
  const { res, logs } = runProbe(`
var hd = NewHoleDrilling();
hd.AddBodiesAndFasteners(Model);
hd.DrillHoles();
var p = null;
function scan(list, n) {
  for (var i = 0; i < n; i++) {
    var o = list[i];
    if (!o) continue;
    if (o.UID == 11) return o;
    if (o.List) { var r = scan(o, o.Count); if (r) return r; }
  }
  return null;
}
p = scan(Model.Objects, Model.Objects.Count);
var info = hd.Bodies.FindBodyInfo(p);
var R = function (v) { return Math.round(v * 1e6) / 1e6; };   // плавающая арифметика трансформа: 6 знаков, как round6 в дереве вьювера
var s = [];
for (var j = 0; j < info.Holes.Count; j++) {
  var h = info.Holes[j];
  s.push([R(h.Position.x), R(h.Position.y), R(h.Position.z), R(h.Direction.x), R(h.Direction.y), R(h.Direction.z),
          h.Diameter, h.Depth, h.DrillMode].join(','));
}
system.log('HOLES|' + s.join(';'));
system.log('NTYPE|' + (typeof info.Holes[0].DrillMode));
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(logs.find((t) => t.startsWith('HOLES|')),
    'HOLES|72,15,16,0,0,-1,8,30,1;-28,15,16,0,0,-1,5,12,2;60,60,16,0,1,0,8,12,0;60,70,16,-1,0,0,6,9,1',
    'Ø + глубина + координаты + dz — мировые, как их ждёт DXF_to_CNC.js (:1851-1852 трансформирует через ToObject)');
  assert.equal(logs.find((t) => t.startsWith('NTYPE|')), 'NTYPE|number', 'DrillMode — число');
});

test('Скрипт: fastenerOperations.NewHoleDrilling — тот же мост, а holeDrillMode — строки', () => {
  const fx = makeFixture();
  const { res, logs } = runProbe(`
var a = NewHoleDrilling();
var b = fastenerOperations.NewHoleDrilling();
a.AddBodiesAndFasteners(Model); b.AddBodiesAndFasteners(Model);
a.DrillHoles(); b.DrillHoles();
var ia = null, ib = null;
function scan(list, n) {
  for (var i = 0; i < n; i++) {
    var o = list[i];
    if (!o) continue;
    if (o.UID == 11) return o;
    if (o.List) { var r = scan(o, o.Count); if (r) return r; }
  }
  return null;
}
var target = scan(Model.Objects, Model.Objects.Count);
if (target) {
  ia = a.Bodies.FindBodyInfo(target);
  ib = b.Bodies.FindBodyInfo(target);
}
system.log('EQ|' + (ia.Holes.Count === ib.Holes.Count && ia.Holes[0].Position.x === ib.Holes[0].Position.x));
system.log('MODE|' + fastenerOperations.holeDrillMode.through + '/' + fastenerOperations.holeDrillMode.blind);
system.log('FAST|' + fastenerOperations.FindConnectedFasteners(ia.Body).Count);
  `, fx);
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(logs.find((t) => t.startsWith('EQ|')), 'EQ|true',
    'namespace и свободный глобал — один и тот же мост (export_model.js:184-185 предпочитает namespace и падает на глобал)');
  assert.equal(logs.find((t) => t.startsWith('MODE|')), 'MODE|through/blind', 'holeDrillMode (:11326) — строки');
  assert.equal(logs.find((t) => t.startsWith('FAST|')), 'FAST|1', 'FindConnectedFasteners (:11301) по панели — её крепёж');
});

test('FindConnectedFasteners — коллекция (Count/Items), а не массив: приёмка через countOf/itemAt', () => {
  const fx = makeFixture();
  const api = makeApi(fx);
  const f = api.drilling.FindConnectedFasteners(api.model.objectOf(fx.panel));
  assert.equal(f.Count, 1, 'Count есть (DXF_to_CNC.js:3128-3133 читает сначала .Count, потом .length)');
  assert.equal(Array.isArray(f), false, 'не массив: перебор идёт через .Items[i] / itemAt (:3135-3143)');
  assert.equal(f.Items[0], api.model.objectOf(fx.fast), 'и тот же объект крепежа, что даёт мост');
  const pair = api.drilling.FindConnectedFasteners(api.model.objectOf(fx.panel), api.model.objectOf(fx.nested));
  assert.equal(pair.Count, 0, '«сверлятся во ВСЕ заданные объекты» (:11300) — пересечение: у Полки своего крепежа нет');
  assert.equal(api.drilling.FindConnectedFasteners(null), null, 'не-объект ⇒ null');
});

test('setModel со сменой ДЕРЕВА ⇒ кэш обёрток Ф1 сброшен, мост не отдаёт выдачи старой модели', () => {
  const fx = makeFixture();
  const rt = createScriptRuntime({ realm: createVmRealm(), scriptDir: 'E:/scripts/Sudden' });
  rt.setModel({ root: fx.root, file: 'E:/a.b3d' });
  const hd1 = rt.drilling.NewHoleDrilling();
  hd1.AddBodiesAndFasteners(rt.model.Model);
  hd1.DrillHoles();
  assert.equal(hd1.Bodies.FindBodyInfo(fx.panel).Holes.Count, 4, 'первая модель: 4 отверстия');
  const other = makeFixture();
  other.holes.length = 2;                   // только две записи, обе присадочные
  rt.setModel({ root: other.root, file: 'E:/b.b3d' });
  const hd2 = rt.drilling.NewHoleDrilling();
  hd2.AddBodiesAndFasteners(rt.model.Model);
  hd2.DrillHoles();
  assert.equal(hd2.Bodies.FindBodyInfo(other.panel).Holes.Count, 2, 'вторая модель: 2 отверстия — прежней выдачи нет');
  assert.notEqual(hd2.Bodies.FindBodyInfo(other.panel).Body, hd1.Bodies.FindBodyInfo(fx.panel).Body, 'обёртки — от нового дерева');
  assert.deepEqual(hd2.Bodies.FindBodyInfo(other.panel).Holes.$list().map((h) => h.x), [5, 5],
    'и набор отверстий другой (у второй модели бокового отверстия вообще нет)');
});
