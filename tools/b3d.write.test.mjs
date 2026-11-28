// tools/b3d.write.test.mjs — фаза Ф6: запись модели.
//
// Сценарий боевого скрипта: скрипт строит фасад (панель + паз + кромка +
// крепёж с отверстием) и сохраняет модель в .b3d (`modelIOOperations.
// SaveModelToFile`). Файл читается НАШИМ ЖЕ ридером (container → records →
// adapter) — расхождений быть не должно.
//
// Приёмка Ф6 (ledger .superpowers/sdd/2026-11-04-script-engine/progress.md):
// «фасад из bxf построен и прочитан нашим же ридером без расхождений».

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { inflateSync } from '../src/b3d/inflate.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';
import { writeModelB3d } from '../src/b3d/model-writer.js';
import { nativeToViewerModel, isNativeContainer, writeNativeB3d } from '../src/b3d/native-doc.js';
import { readB3dSync } from '../src/b3d/readb3d.js';
import { writeTemplateB3d } from '../src/b3d/template-save.js';
import { makePreviewPng } from '../src/b3d/writer.js';
import { selectModelPanels } from '../src/b3d/roles.js';
import { seedCutTemplate } from '../src/b3d/template-save.js';
import { quatMul, quatRot, quatArr } from '../src/b3d/xform.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

const OUT = 'E:/out/facade.b3d';

/** realm на node:vm — тот же интерфейс, что у области скриптов во вьюерере. */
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
    dispose() { /* контекст живёт до конца теста */ },
  };
}

/**
 * Сценарий «Фасады_мастер.js»: панель → паз → кромка → крепёж с отверстием.
 * Форма вызовов — по боевым скриптам (Sudden/Фасады_мастер.js:355-395).
 */
const SCENE = `
var panel = objects3d.NewPanel(600, 700, objects3d.PanelOrientation.front);
panel.Name = 'Фасад';
panel.MaterialName = 'ЛДСП Белый';
panel.Thickness = 16;
panel.FrontFace = 0;                                  // front = HighZ
panel.TextureOrientation = TextureOrientation.Vertical;
panel.PositionX = 10;
panel.PositionY = 20;
panel.PositionZ = 0;

var cut = panelOperations.AddCut(panel, panelOperations.cutType.extrusion, 'Фасадный паз', 'A');
cut.Contour.AddRectangle(100, 100, 300, 200);
cut.Thickness = -10;
cut.Width = 200;
cut.Depth = 100;
cut.FrontSide = true;

var butt = panel.Butts.Add();
butt.ElemIndex = 0;
butt.Material = 'ABS 2мм';
butt.Sign = 'A';
butt.Thickness = 2;
butt.ClipPanel = true;
butt.CutIndex = 0;

var fast = objects3d.NewFastener('Полкодержатель 5x10', panel);
fast.PositionX = 310;
fast.PositionY = 360;
// на лицевой (HighZ) грани: донорская форма смотрит сверлом по −Z
fast.PositionZ = 16;
fast.UseInCNC = true;
fast.UseInCutting = true;
fast.UseInDocs = true;
historyOperations.RegisterObjectChanging(fast, true);
// у нового крепежа есть отверстие по умолчанию 3x1 — скрипт правит ЕГО
// (Sudden/Фасады_мастер.js:370-380), а не создаёт второе
var hole = null;
if (fast.Holes.Count > 0) hole = fast.Holes.Items[0];
if (!hole) hole = fast.Holes.NewHole();
hole.Diameter = 5;
hole.Radius = 2.5;
hole.Depth = 10;
hole.Position = {x: 0, y: 0, z: 0};
// направление — как у донорской записи библиотеки форм ([0,0,-1] r2.5 d10 m2):
// ключ формы = хеш содержимого, синтезировать нельзя — форма подбирается
// только точным совпадением деталей (§architecture)
hole.Direction = {x: 0, y: 0, z: -1};
hole.DrillMode = 'blind';
fast.Build();
fast.GenerateNewId();

// второй крепёж — ВНЕ панели: проверяем NewHole() (создаёт ДОПОЛНИТЕЛЬНОЕ
// отверстие) и вторую форму в каталоге сверления
var fast2 = objects3d.NewFastener('Полкодержатель 8x12', panel);
fast2.PositionX = 5000;
fast2.PositionY = 5000;
var hole2 = fast2.Holes.NewHole();
hole2.Diameter = 8;
hole2.Depth = 12;
hole2.Direction = {x: 0, y: 0, z: 1};
hole2.DrillMode = 'through';
fast2.Build();
panel.Build();

var mat = materialData.CreateMaterialData('Кромка ABS', 2);
var ok = modelIOOperations.SaveModelToFile('${OUT}');
system.log('SAVED|' + ok + '|' + mat.Name + '|' + mat.Thickness);
`;

/** Прогнать сценарий и прочитать результат нашим же ридером.
 *  template — байты открытого .b3d (в боевом флоу SaveModelToFile пишет
 *  поверх него); без шаблона — seed-схема. */
async function buildAndRead(text = SCENE, out = OUT, template = null) {
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: 'E:/scripts/Sudden',
    ...(template ? { modelTemplate: () => template } : {}),
    getModelState: () => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [],
      },
      file: 'E:/Работа/model.b3d',
      article: { name: 'Фасад-01', code: 'Ф-01' },
      selected: [],
    }),
  });
  rt.addScriptFile('scene.js', text.split(OUT).join(out), 'E:/scripts/Sudden');
  const res = rt.run('scene.js');
  const logs = res.logs.map((l) => l.text);
  const bytes = rt.vfs.bytes(out);
  let model = null;
  if (bytes) {
    // SaveModelToFile без шаблона пишет НАТИВНЫЙ документ (контракт
    // InsightBazis) — читаем нативным ридером; иначе (seed/шаблон) — старым.
    if (isNativeContainer(bytes)) {
      model = nativeToViewerModel(bytes).model;
    } else {
      const c = parseContainer(bytes);
      const payload = await inflatePayload(bytes, c.payloadStart, c.payloadEnd);
      const { roots } = parseRecords(payload);
      model = toViewerModel(roots);
    }
  }
  return { rt, res, logs, bytes, model };
}

/** Первая запись панели (метка класса 4002 среди прямых детей) в контейнере. */
function panelRecOf(bytes) {
  const c = parseContainer(bytes);
  const payload = inflateSync(bytes, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(payload.data || payload);
  const isPanel = (r) => (r.kids || []).some((k) => k.type === 4 && k.v === 4002);
  let hit = null;
  const walk = (r) => { if (hit) return; if (isPanel(r)) { hit = r; return; } for (const k of r.kids) walk(k); };
  for (const r of roots) { walk(r); if (hit) break; }
  return hit;
}

/** uid-слоты всех записей панелей: 'тип:значение'. */
function panelUidsOf(bytes) {
  const c = parseContainer(bytes);
  const payload = inflateSync(bytes, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(payload.data || payload);
  const out = [];
  const isPanel = (r) => (r.kids || []).some((k) => k.type === 4 && k.v === 4002);
  const walk = (r) => {
    if (isPanel(r)) {
      const nk = r.kids.find((k) => k.type === 6);
      const num = r.kids.slice(nk ? r.kids.indexOf(nk) + 1 : 0).find((k) => typeof k.v === 'number');
      if (num) out.push(num.type + ':' + num.v);
    }
    for (const k of r.kids) walk(k);
  };
  for (const r of roots) walk(r);
  return out;
}

const built = await buildAndRead();
const panelsOf = (model) => model.root.children.filter((n) => n.type === 'panel');
const fastsOf = (model) => model.root.children.filter((n) => n.type === 'fastener');

test('Ф6: скрипт строит фасад и сохраняет .b3d (SaveModelToFile ⇒ true)', () => {
  const { res, logs, bytes } = built;
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(logs.find((t) => t.startsWith('SAVED|')), 'SAVED|true|Кромка ABS|2',
    'SaveModelToFile вернул true, materialData отдал имя/толщину');
  assert.ok(bytes && bytes.length > 0, 'файл .b3d записан в виртуальную ФС');
});

test('Ф6: панель читается нашим ридером без расхождений', () => {
  const { model } = built;
  assert.ok(model, 'модель прочитана');
  const panels = panelsOf(model);
  assert.equal(panels.length, 1, 'одна панель');
  const p = panels[0];
  assert.equal(p.name, 'Фасад', 'имя панели');
  assert.equal(p.panel.mat, 'ЛДСП Белый', 'материал панели');
  assert.equal(p.panel.thickness, 16, 'толщина панели');
  assert.equal(p.panel.front, 0, 'front=0 (лицевая грань HighZ)');
  assert.equal(p.panel.tex, 2, 'tex=2 (вертикальная ориентация текстуры — как в Базисе)');
  assert.equal(p.pos.x, 10, 'позиция X панели');
  assert.equal(p.pos.y, 20, 'позиция Y панели');
  const elems = p.panel.contour.elems;
  assert.equal(elems.length, 4, 'контур — 4 прямые');
  assert.ok(elems.every((e) => e.t === 'line'), 'контур из прямых');
  const xs = elems.flatMap((e) => [e.p1.x, e.p2.x]);
  const ys = elems.flatMap((e) => [e.p1.y, e.p2.y]);
  assert.equal(Math.min(...xs), 0, 'контур: X от 0');
  assert.equal(Math.max(...xs), 600, 'контур: X до 600');
  assert.equal(Math.min(...ys), 0, 'контур: Y от 0');
  assert.equal(Math.max(...ys), 700, 'контур: Y до 700');
});

test('Ф6: паз и кромка читаются без расхождений', () => {
  const { model } = built;
  const p = panelsOf(model)[0];
  const cuts = p.panel.cuts || [];
  assert.equal(cuts.length, 1, 'один паз');
  const c = cuts[0];
  assert.equal(c.name, 'Фасадный паз', 'имя паза');
  assert.equal(c.sign, 'A', 'знак паза');
  assert.equal(c.thick, -10, 'толщина паза (со знаком)');
  assert.equal(c.front, 1, 'паз на лицевой грани');
  assert.equal(c.type, '2', 'тип паза: нативный writer пишет CutType экструзии (extrusion=2) в слот Type');
  assert.equal(c.w, 200, 'ширина паза (из параметров)');
  assert.equal(c.d, 100, 'глубина паза (из параметров)');
  assert.ok(c.prof && c.prof.elems.length === 4, 'профиль паза — 4 прямые');
  const px = c.prof.elems.flatMap((e) => [e.p1.x, e.p2.x]);
  assert.equal(Math.min(...px), 100, 'профиль: X от 100');
  assert.equal(Math.max(...px), 300, 'профиль: X до 300');

  const butts = p.panel.butts || [];
  assert.equal(butts.length, 1, 'одна кромка');
  const b = butts[0];
  assert.equal(b.mat, 'ABS 2мм', 'материал кромки');
  assert.equal(b.sign, 'A', 'знак кромки');
  assert.equal(b.thick, 2, 'толщина кромки');
  assert.equal(b.elem, 0, 'индекс элемента контура');
  assert.equal(b.clip, true, 'признак подрезки панели');
  // В нативном формате отдельного слота cutIndex нет: грань кромки = Elem
  // (замер MEBCOM1221: elem=0..3, cutIndex=-1 у всех). Шаблонный путь
  // (writeTemplateB3d) вставляет слот cutIndex в запись — см. тест выше.
  assert.equal(b.cutIndex, -1, 'в нативе слота cutIndex нет — ридер даёт -1');
});

/** Записи пазов панели: type-0 контейнер, у операции есть 128-байтовый blob. */
function cutRecsOf(rec) {
  const out = [];
  for (const k of rec.kids || []) {
    if (k.type !== 0) continue;
    for (const op of k.kids || []) {
      const blobs = (op.kids || []).filter((x) => x.type === 7 && x.raw);
      if (blobs.some((b) => b.raw.length === 128)) out.push(op);
    }
  }
  return out;
}

/** Запись — настоящий паз, а не панель/блок: нет метки класса 4002, есть
 *  служебная матрица размещения (единичная) и контурный blob. */
function assertCutRecord(op, label, opts = {}) {
  const kids = op.kids || [];
  assert.ok(!kids.some((k) => typeof k.v === 'number' && k.v === 4002),
    label + ': метки класса панели (4002) в записи паза быть не должно');
  assert.ok(!kids.some((k) => k.type === 4 && typeof k.v === 'number' && k.v === 900001),
    label + ': uid панели в записи паза быть не должно');
  const matrix = kids.find((k) => k.type === 7 && k.raw && k.raw.length === 128);
  assert.ok(matrix, label + ': есть служебная матрица паза (128 Б)');
  // Образец из seed-схемы ещё «сырой»: нулевую матрицу writer нормализует в
  // единичную на записи (patchCutGeometry), поэтому у образца проверяется
  // только наличие поля, у записанного файла — строго единичная.
  if (opts.raw !== true) {
    const dv = new DataView(matrix.raw.buffer, matrix.raw.byteOffset, 128);
    const want = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let i = 0; i < 16; i++) assert.equal(dv.getFloat64(i * 8, true), want[i], label + ': матрица единичная');
  }
  const contour = kids.find((k) => k.type === 7 && k.raw && k.raw.length > 8 && k.raw.length !== 128);
  assert.ok(contour, label + ': есть контурный blob паза');
  const u8 = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  if (u8) assert.equal(u8.v, 2, label + ': тип паза = 2 (extrusion, как пишет Базис)');
}

// Паз скрипта переживает сохранение: SaveModelToFile теперь пишет НАТИВНЫЙ
// документ (контракт InsightBazis) — паз строится по prof/traj блобам, клон
// записи чужого шаблона не нужен. Проверяем: сохранение при наличии шаблона
// отдаёт нативный контейнер, у панели паз с сечением и траекторией.
test('Ф6: паз скрипта переживает сохранение с шаблоном (нативный документ)', async () => {
  const tpl = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'AR276-3.b3d')));
  const w = await buildAndRead(SCENE, 'E:/out/facade-tpl.b3d', tpl);
  assert.equal(w.res.ok, true, `скрипт упал: ${w.res.error && w.res.error.message}`);
  const { model } = nativeToViewerModel(w.bytes);
  const flat = [];
  const walk = (n) => { flat.push(n); for (const c of n.children || []) walk(c); };
  walk(model.root);
  const own = flat.find((n) => n.type === 'panel' && n.name === 'Фасад');
  assert.ok(own, 'панель скрипта есть в файле');
  const cuts = own.panel.cuts || [];
  assert.equal(cuts.length, 1, 'у панели ровно один паз');
  assert.ok(cuts[0].prof && cuts[0].prof.elems.length, 'паз: сечение на месте');
  // у Type2 (extrusion) траектории нет по контракту нативного документа —
  // выемку Базис строит по контуру и знаку Thickness
  assert.equal(cuts[0].type, '2', 'паз: тип 2 (extrusion)');
});

// В шаблоне может не быть ни одного настоящего паза (Test.b3d: 15 пазов, но
// ни у одного нет служебной матрицы) — тогда образец обязан прийти из
// seed-схемы, иначе паз молча терялся.
test('Ф6: без паза-образца в шаблоне берётся паз seed-схемы', () => {
  const tpl = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const c = parseContainer(tpl);
  const payload = inflateSync(tpl, c.payloadStart, c.payloadEnd).data;
  const { roots } = parseRecords(payload);
  // В Test.b3d пазы есть, но ни у одного нет служебной матрицы ⇒ свой
  // образец не годится, функция обязана вернуть паз из seed-схемы.
  const t = seedCutTemplate(roots);
  assert.ok(t && t.op && typeof t.box === 'string' && t.box, 'образец найден, у него есть имя контейнера');
  assertCutRecord(t.op, 'образец из seed-схемы', { raw: true });
});

// Служебная матрица паза: в боевых .b3d 128-байтовый blob — единичная 4×4
// (668/668 пазов корпуса). У пазов из seed-шаблона она была нулевой.
test('Ф6: служебная матрица паза — единичная, не нулевая', async () => {
  const { bytes } = built;
  const c = parseContainer(bytes);
  const payload = await inflatePayload(bytes, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(payload);
  let blob = null;
  const walk = (r) => {
    if (blob || !r) return;
    if (r.type === 0) {
      const b = (r.kids || []).find((k) => k.type === 7 && k.raw && k.raw.length === 128);
      if (b) { blob = b; return; }
    }
    for (const k of r.kids || []) walk(k);
  };
  for (const r of roots) walk(r);
  assert.ok(blob, 'у паза есть 128-байтовый служебный blob');
  const dv = new DataView(blob.raw.buffer, blob.raw.byteOffset, 128);
  const want = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) {
    assert.equal(dv.getFloat64(i * 8, true), want[i], `матрица[${i}]`);
  }
});

test('Ф6: крепёж, форма сверления и отверстие в панели — без расхождений', () => {
  const { model } = built;
  const fasts = fastsOf(model);
  assert.equal(fasts.length, 2, 'два крепежа');
  const f = fasts.find((n) => n.name === 'Полкодержатель 5x10');
  assert.ok(f, 'крепёж 5x10 на месте');
  // Мировые координаты: крепёж — потомок панели, а `PositionX/Y` по d.ts:726-729
  // задаются «относительно ЛСК объекта-владельца» ⇒ мировая = локальная + панель
  // (панель в сцене: X=10, Y=20) ⇒ 310+10=320 и 360+20=380. Writer кладёт в .b3d
  // МИРОВЫЕ рамки (см. ledger Ф6, дефект 5: «крепёж уезжал из своей панели»).
  assert.equal(f.pos.x, 320, 'позиция X крепежа (мировая: 310 локально + 10 панели)');
  assert.equal(f.pos.y, 380, 'позиция Y крепежа (мировая: 360 локально + 20 панели)');
  const drill = (f.fast && f.fast.drill) || [];
  assert.equal(drill.length, 1, 'у формы одна деталь');
  const d = drill[0];
  assert.equal(d.r, 2.5, 'радиус детали формы');
  assert.equal(d.depth, 10, 'глубина детали формы');
  assert.equal(d.mode, 2, 'режим сверления blind');
  assert.equal(d.axis, 2, 'ось сверления — Z');
  assert.equal(d.sign, -1, 'знак сверления — −Z (как у донорской записи библиотеки)');

  const f2 = fasts.find((n) => n.name === 'Полкодержатель 8x12');
  assert.ok(f2, 'крепёж 8x12 на месте');
  const drill2 = (f2.fast && f2.fast.drill) || [];
  // Нативный def несёт отверстия ВЕРБАТИМ (Holes в FurnList) — формы/доноры
  // не нужны: штатная 3x1 + Ø8 сквозное от NewHole() доезжают обе.
  assert.equal(drill2.length, 2, 'нативный def: обе детали формы (3x1 + Ø8) без донора');

  const p = panelsOf(model)[0];
  const holes = p.panel.holes || [];
  assert.equal(holes.length, 1, 'сверление дало одно отверстие в панели');
  const h = holes[0];
  assert.equal(h.d, 5, 'диаметр отверстия');
  assert.equal(h.depth, 10, 'глубина отверстия');
  assert.equal(h.x, 310, 'X отверстия (локально панели: 320 мировых − 10 панели)');
  assert.equal(h.y, 360, 'Y отверстия (локально панели: 380 мировых − 20 панели)');
});

test('Ф6: прочитанная модель переписывается без расхождений (путь «из .b3d»)', async () => {
  const { model } = built;
  assert.ok(model, 'модель прочитана');
  // перезапись тем же нативным writer'ом (SaveModelToFile без шаблона)
  const again = writeNativeB3d({ root: model.root, file: 'E:/out/again.b3d', article: { name: 'Фасад-01' } });
  const model2 = nativeToViewerModel(again.bytes).model;
  const p1 = panelsOf(model)[0];
  const p2 = panelsOf(model2)[0];
  assert.ok(p2, 'после перезаписи панель на месте');
  assert.equal(p2.name, p1.name, 'имя панели');
  assert.equal(p2.panel.mat, p1.panel.mat, 'материал панели');
  assert.equal(p2.panel.thickness, p1.panel.thickness, 'толщина панели');
  assert.equal(p2.panel.front, p1.panel.front, 'front панели');
  assert.equal(p2.panel.tex, p1.panel.tex, 'tex панели');
  assert.equal(p2.panel.contour.elems.length, p1.panel.contour.elems.length, 'контур');
  assert.equal(p2.panel.cuts.length, 1, 'паз на месте');
  assert.equal(p2.panel.cuts[0].name, 'Фасадный паз', 'имя паза');
  assert.equal(p2.panel.cuts[0].thick, -10, 'толщина паза');
  assert.equal(p2.panel.butts.length, 1, 'кромка на месте');
  assert.equal(p2.panel.butts[0].mat, 'ABS 2мм', 'материал кромки');
  assert.equal(p2.panel.butts[0].elem, 0, 'элемент контура кромки пережил round-trip (cutIndex в нативе нет)');
  const f2 = fastsOf(model2).find((n) => n.name === 'Полкодержатель 5x10');
  assert.ok(f2, 'крепёж на месте');
  assert.equal((f2.fast.drill || []).length, 1, 'форма сверления — одна деталь');
  assert.equal(f2.fast.drill[0].r, 2.5, 'радиус детали формы');
  assert.equal(f2.fast.drill[0].depth, 10, 'глубина детали формы');
  assert.equal(f2.fast.drill[0].axis, 2, 'ось сверления');
  assert.equal(f2.fast.drill[0].sign, -1, 'знак сверления (донорская запись)');
  assert.equal((panelsOf(model2)[0].panel.holes || []).length, 1, 'отверстие в панели');
});

test('Ф6: история — RegisterObjectChanging + RevertCurrentChanges возвращает состояние', async () => {
  const { res, logs } = await buildAndRead(`
var panel = objects3d.NewPanel(100, 100, objects3d.PanelOrientation.front);
panel.Name = 'Панель';
historyOperations.RegisterObjectChanging(panel, true);
panel.MaterialName = 'Изменённый материал';
panel.Name = 'Переименовано';
historyOperations.RevertCurrentChanges();
system.log('MAT|' + panel.MaterialName + '|' + panel.Name);
`, 'E:/out/history.b3d');
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(logs.find((t) => t.startsWith('MAT|')), 'MAT||Панель',
    'откат вернул материал и имя панели');
});

test('Ф6: журнал истории пишется в Front/CuttingInfo .b3d', async () => {
  const model = {
    root: { type: 'model', uid: 1, name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [] },
    file: 'history.b3d',
    article: { name: 'История' },
  };
  // Журнал пишется только в существующую ветку Front/CuttingInfo. У эталонной
  // схемы её нет (поэтому seed-сохранение журнал не пишет) — берём шаблон.
  const template = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const res = writeModelB3d(model, {
    template,
    journal: [{
      name: 'Выполнение скрипта: test.js',
      rw: 8,
      prop: false,
      user: 'tester',
      author: 'unit',
      at: 1700000000000,
    }],
  });
  const c = parseContainer(res.bytes);
  const payload = await inflatePayload(res.bytes, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(payload);
  const root = roots[0];
  assert.ok(root.kids[4], 'ветка модели осталась ребёнком № 4');
  const front = root.kids.find((k) => k.name === 'Front');
  assert.ok(front, 'ветка Front добавлена');
  const ci = front.kids.find((k) => k.name === 'CuttingInfo');
  assert.ok(ci, 'CuttingInfo добавлен');
  const rec = ci.kids[0];
  assert.equal(rec.name, null, 'запись журнала анонимная, как в Базесе');
  assert.equal(rec.idx, 0xffffffff, 'индекс имени анонимной записи');
  const field = Object.fromEntries(rec.kids.map((k) => [k.name, k.type === 2 ? true : k.v]));
  assert.equal(field.Rw, 8, 'код операции Rw');
  assert.equal(field.name, 'Выполнение скрипта: test.js', 'человекочитаемое имя');
  assert.equal(field.Radius, 'tester', 'пользователь');
  assert.equal(field.Axis, 'unit', 'автор');
  assert.equal(field.F2649732, 1700000000000000000n, 'u64-метка времени');
});

test('Ф6: исходный журнал .b3d сохраняется, новая запись дописывается', async () => {
  const template = fs.readFileSync(path.join(SAMPLES, 'MEBCOM1221.b3d'));
  const journalOf = async (bytes) => {
    const c = parseContainer(bytes);
    const payload = await inflatePayload(bytes, c.payloadStart, c.payloadEnd);
    const root = parseRecords(payload).roots[0];
    const front = root.kids.find((k) => k.name === 'Front');
    const ci = front && front.kids.find((k) => k.name === 'CuttingInfo');
    return ci ? ci.kids : [];
  };
  const original = await journalOf(template);
  const model = {
    root: { type: 'model', uid: 1, name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [] },
    file: 'MEBCOM1221.b3d',
    article: { name: 'Журнал' },
  };
  const res = writeModelB3d(model, {
    template,
    journal: [{ name: 'Выполнение скрипта: new.js', rw: 8, user: 'u', author: 'a', at: 1700000000000 }],
  });
  const after = await journalOf(res.bytes);
  assert.equal(after.length, original.length + 1, 'записи исходного журнала не потеряны');
  const last = after[after.length - 1];
  assert.equal(last.kids.find((k) => k.name === 'name').v, 'Выполнение скрипта: new.js',
    'новая запись добавлена в конец');
});

/**
 * Плоский список панелей/крепежа с МИРОВЫМИ трансформами — так их считает
 * adapter.js при чтении (дерево блоков разворачивается в мировую рамку).
 */
function flatWorld(model) {
  const panels = [];
  const fasts = [];
  const walk = (n, parentQ, parentP) => {
    const q = quatMul(parentQ, quatArr(n.quat));
    const lp = n.pos || {};
    const p = quatRot(parentQ, [lp.x || 0, lp.y || 0, lp.z || 0]).map((v, i) => v + parentP[i]);
    const world = { pos: { x: p[0], y: p[1], z: p[2] }, quat: { x: q[0], y: q[1], z: q[2], w: q[3] } };
    if (n.type === 'panel') panels.push({ node: n, world });
    if (n.type === 'fastener') fasts.push({ node: n, world });
    for (const ch of n.children || []) walk(ch, q, p);
  };
  walk(model.root, [0, 0, 0, 1], [0, 0, 0]);
  return { panels, fasts };
}

const near = (a, b, eps) => Math.abs(a - b) <= eps;

/**
 * Приёмка Ф6 на РЕАЛЬНЫХ файлах: прочитанная модель переписывается и читается
 * снова без расхождений. Панели/крепёж в .b3d лежат плоско, поэтому после
 * перезаписи их локальные координаты — бывшие мировые (с учётом блоков), и
 * сравнивать надо МИРОВЫЕ рамки, а не локальные.
 */
for (const sample of ['Test.b3d', 'MEBCOM1221.b3d', 'MEBCOM1217.b3d']) {
  test(`Ф6: реальный ${sample} перезаписывается и читается без расхождений`, async () => {
    const file = path.join(SAMPLES, sample);
    if (!fs.existsSync(file)) return;          // образца нет — нечего проверять
    const bytes0 = fs.readFileSync(file);
    const c0 = parseContainer(bytes0);
    const payload0 = await inflatePayload(bytes0, c0.payloadStart, c0.payloadEnd);
    const m0 = toViewerModel(parseRecords(payload0).roots);
    const A = flatWorld(m0);
    assert.ok(A.panels.length > 0, 'в образце есть панели');

    const again = writeModelB3d({ root: m0.root, file: 'E:/out/roundtrip.b3d', article: { name: sample } });
    const c1 = parseContainer(again.bytes);
    const payload1 = await inflatePayload(again.bytes, c1.payloadStart, c1.payloadEnd);
    const m1 = toViewerModel(parseRecords(payload1).roots);
    const B = flatWorld(m1);

    assert.equal(B.panels.length, A.panels.length, 'число панелей');
    assert.equal(B.fasts.length, A.fasts.length, 'число крепежа');
    for (let i = 0; i < A.panels.length; i++) {
      const a = A.panels[i], b = B.panels[i];
      const tag = `панель ${i} (${a.node.name})`;
      assert.equal(b.node.name, a.node.name, `${tag}: имя`);
      assert.equal(b.node.panel.mat, a.node.panel.mat, `${tag}: материал`);
      assert.equal(b.node.panel.thickness, a.node.panel.thickness, `${tag}: толщина`);
      assert.equal(b.node.panel.front, a.node.panel.front, `${tag}: front`);
      assert.equal(b.node.panel.tex, a.node.panel.tex, `${tag}: tex`);
      assert.equal((b.node.panel.contour.elems || []).length, (a.node.panel.contour.elems || []).length,
        `${tag}: контур`);
      assert.equal((b.node.panel.cuts || []).length, (a.node.panel.cuts || []).length, `${tag}: пазы`);
      assert.equal((b.node.panel.butts || []).length, (a.node.panel.butts || []).length, `${tag}: кромки`);
      for (const k of ['x', 'y', 'z']) {
        assert.ok(near(a.world.pos[k], b.world.pos[k], 1e-4), `${tag}: мировая ${k}: ${a.world.pos[k]} → ${b.world.pos[k]}`);
      }
      for (const k of ['x', 'y', 'z', 'w']) {
        assert.ok(near(a.world.quat[k], b.world.quat[k], 1e-6), `${tag}: мировой quat.${k}`);
      }
      const ha = a.node.panel.holes || [], hb = b.node.panel.holes || [];
      assert.equal(hb.length, ha.length, `${tag}: отверстия (сверление должно попасть в панель)`);
      for (let j = 0; j < ha.length; j++) {
        assert.ok(near(ha[j].x, hb[j].x, 1e-3) && near(ha[j].y, hb[j].y, 1e-3) && near(ha[j].depth, hb[j].depth, 1e-3),
          `${tag}: отверстие ${j}: ${ha[j].x},${ha[j].y},${ha[j].depth} → ${hb[j].x},${hb[j].y},${hb[j].depth}`);
      }
    }
    for (let i = 0; i < A.fasts.length; i++) {
      const a = A.fasts[i], b = B.fasts[i];
      assert.equal(b.node.name, a.node.name, `крепёж ${i}: имя`);
      for (const k of ['x', 'y', 'z']) {
        assert.ok(near(a.world.pos[k], b.world.pos[k], 1e-4),
          `крепёж ${i} (${a.node.name}): мировая ${k}: ${a.world.pos[k]} → ${b.world.pos[k]}`);
      }
      assert.equal((b.node.fast.drill || []).length, (a.node.fast.drill || []).length,
        `крепёж ${i} (${a.node.name}): детали формы`);
    }
  });
}

test('writeModelB3d без шаблона: эталонный корень и никаких _pad_-имён', () => {
  const model = { root: { type: 'model', name: 'Model', children: [] }, file: 'empty.b3d', article: null };
  const res = writeModelB3d(model, { header: { name: 'Пустая' }, journal: [{ name: 'Панель', at: 1 }] });
  assert.notEqual(res.legacy, true, 'журнал не должен уводить seed-сохранение в legacy');
  const c = parseContainer(res.bytes);
  const payload = inflateSync(res.bytes, c.payloadStart, c.payloadEnd).data;
  const root = parseRecords(payload).roots[0];
  // Seed пересобран из боевого LERCOM1055 (2026.x): 12 веток корня, имена —
  // донорские (пофайловые). Проверяем структурно: без заглушек _pad_,
  // ветка модели — ребёнок № 4 (MODEL_ROOT_INDEX).
  assert.equal(root.kids.length, 12, '12 веток корня — как в боевом файле');
  assert.ok(root.kids.every((k) => !(k.name || '').includes('_pad_')), 'без заглушек _pad_');
  assert.equal(root.kids[4].type, 0, 'ветка модели — ребёнок № 4');
  assert.ok((root.kids[3].kids || []).length >= 2, 'каталог форм (ребёнок № 3) не пуст');
});

test('writeModelB3d без шаблона: панель, крепёж и новая форма сверления', () => {
  const model = {
    root: {
      type: 'model', name: 'Model', uid: 1,
      pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
      children: [
        {
          type: 'panel', name: 'Фасад', uid: 2,
          pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: {
            thickness: 18, mat: 'МДФ', tex: 1,
            contour: { elems: [
              { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 200, y: 0 } },
              { t: 'line', p1: { x: 200, y: 0 }, p2: { x: 200, y: 200 } },
              { t: 'line', p1: { x: 200, y: 200 }, p2: { x: 0, y: 200 } },
              { t: 'line', p1: { x: 0, y: 200 }, p2: { x: 0, y: 0 } },
            ] },
          },
          children: [],
        },
        {
          type: 'fastener', name: '4x12', uid: 3,
          pos: { x: 100, y: 100, z: 18 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          // детали — точная копия донорской записи библиотеки ([0,0,-1] r5 d12
          // m2): синтезировать форму нельзя (ключ = хеш содержимого записи)
          fast: { drill: [{ x: 0, y: 0, z: 0, r: 5, depth: 12, axis: 2, sign: -1, mode: 2 }] },
          children: [],
        },
      ],
    },
    file: 'seed-panel.b3d',
    article: null,
  };
  const res = writeModelB3d(model, { header: { name: 'Фасад' } });
  assert.notEqual(res.legacy, true, 'без пазов пишем через эталонную схему');
  const c = parseContainer(res.bytes);
  const payload = inflateSync(res.bytes, c.payloadStart, c.payloadEnd).data;
  const root = parseRecords(payload).roots[0];
  assert.equal(root.kids.length, 12, '12 веток корня — seed боевого файла');
  const back = toViewerModel([root]);
  const ps = [], fs2 = [];
  const walk = (n) => { if (n.type === 'panel') ps.push(n); if (n.type === 'fastener') fs2.push(n); for (const k of n.children || []) walk(k); };
  walk(back.root);
  assert.equal(ps.length, 1, 'панель прочиталась');
  assert.equal(fs2.length, 1, 'крепёж прочитался');
  assert.equal(ps[0].panel.thickness, 18, 'толщина');
  assert.equal(ps[0].panel.tex, 1, 'tex через TexDir');
  assert.equal((ps[0].panel.holes || []).length, 1, 'отверстие привязалось к панели');
  assert.equal((ps[0].panel.holes || [])[0].r, 5, 'радиус отверстия (из донорской формы)');
  assert.ok((res.forms || 0) >= 1, 'донорская форма вставлена в каталог');
});

// Превью в контейнере — кадр СОХРАНЯЕМОЙ модели. Раньше брался PNG шаблона,
// и открытый в БазИСе файл показывал чужую картинку (сцена шаблона).
test('Ф6: превью .b3d подменяется кадром модели (шаблон и seed)', async () => {
  const tpl = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const tplThumb = parseContainer(tpl).thumb;
  const cam = makePreviewPng();
  assert.ok(tplThumb && tplThumb.length > cam.length, 'у шаблона своё превью');

  const patched = writeModelB3d(built.model, { template: tpl, thumb: cam });
  const c1 = parseContainer(patched.bytes);
  assert.deepEqual(Buffer.from(c1.thumb), Buffer.from(cam), 'превью шаблона заменено');
  assert.equal(c1.thumbStart - 4 + 4 + cam.length, c1.thumbEnd, 'длина перед PNG = длине PNG');
  const p1 = await inflatePayload(patched.bytes, c1.payloadStart, c1.payloadEnd);
  assert.ok(parseRecords(p1).roots.length > 0, 'payload после подмены превью читается');

  const seeded = writeModelB3d(built.model, { thumb: cam });
  const c2 = parseContainer(seeded.bytes);
  assert.deepEqual(Buffer.from(c2.thumb), Buffer.from(cam), 'в seed-контейнере наш кадр');
  const p2 = await inflatePayload(seeded.bytes, c2.payloadStart, c2.payloadEnd);
  assert.ok(parseRecords(p2).roots.length > 0, 'seed-payload читается');

  const plain = writeModelB3d(built.model, { template: tpl });
  assert.deepEqual(Buffer.from(parseContainer(plain.bytes).thumb), Buffer.from(tplThumb),
    'без thumb превью шаблона остаётся как было');
});


// Большой uid (скриптовый объект 900001) не влезает в u8-слот, которым Базис
// пишет малые uid. Раньше в запись ДОПИСЫВАЛОСЬ поле Obj: у панели стало на
// поле больше, слот остался со старым малым uid — Базис читает поля по
// порядку, и присадка/пазы такой панели переставали находиться.
test('Ф6: большой uid панели — в слот записи, без лишнего поля', async () => {
  const tpl = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
  const before = panelRecOf(tpl);
  const { model } = readB3dSync(tpl, { native: false });
  const panel = model.root.children.find((n) => n.type === 'panel');
  assert.ok(panel, 'в шаблоне есть панель');
  panel.uid = 900001;
  const res = writeTemplateB3d(model, tpl, {});
  const after = panelRecOf(res.bytes);
  assert.equal(after.kids.length, before.kids.length, 'число полей записи не изменилось');
  assert.ok(!after.kids.some((k) => k.name === 'Obj'), 'лишнего поля Obj нет');
  const uids = panelUidsOf(res.bytes);
  assert.ok(uids.includes('4:900001'), 'uid узла лежит в слоте как int32: ' + uids.join(', '));
});
// Скриптовый путь сохранения: в realm движка рендерера нет, кадр отдаёт вьювер
// через window.__modelPreviewPng — проверяем, что он реально доезжает до файла.
test('Ф6: SaveModelToFile берёт превью из вьювера (window.__modelPreviewPng)', async () => {
  const cam = makePreviewPng();
  const had = 'window' in globalThis;
  const prev = globalThis.window;
  globalThis.window = { __modelPreviewPng: (tree) => (tree && tree.root ? cam : null) };
  try {
    const r = await buildAndRead(SCENE, 'E:/out/preview-script.b3d');
    assert.ok(r.bytes && r.bytes.length > 0, 'файл записан');
    const c = parseContainer(r.bytes);
    assert.deepEqual(Buffer.from(c.thumb), Buffer.from(cam), 'кадр вьювера в контейнере');
    const payload = await inflatePayload(r.bytes, c.payloadStart, c.payloadEnd);
    const { roots } = parseRecords(payload);
    assert.ok(roots.length > 0, 'payload читается');
  } finally {
    if (had) globalThis.window = prev; else delete globalThis.window;
  }
});
