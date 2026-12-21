// tools/b3d.structure.test.mjs — проверка СТРУКТУРНЫХ правил распознавания панелей.
//
// Эти правила — то, что чинит открытие реальных .b3d (на Test.b3d старая
// реализация «случайно» работала, на боевых файлах давала 0 панелей):
//   1) ветка модели = ПЯТЫЙ ребёнок корня (инвариант контейнера XBS);
//   2) класс-панели = числовое поле со значением 4002 (имя поля per-file);
//   3) имя = первое строковое поле ПОСЛЕ метки класса (порядок сериализации стабилен);
//   4) позиция = под-объект с {Rx,Ry,Rz}; если Rz нет — первые три поля под-объекта
//      (в MEBCOM1221 группа позиции названа Rw,Rx,Ry — имена пляшут, порядок нет).
//
// Тесты — на синтетических записях (детерминированно) + на реальных файлах корпуса,
// если корпус доступен (иначе пропускаются).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPanel, classCodeKid, findPanels, isPanelRec, modelRootIndex,
  nameKid, posComponents, posKid, selectModelPanels, PANEL_CLASS_CODE, MODEL_ROOT_INDEX,
} from '../src/b3d/roles.js';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { listCorpusB3d, findCorpusByName, CORPUS_ROOT } from './corpus-files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.join(here, '..', 'public', 'samples');

// --- синтетические записи в формате дерева записей .b3d ---
const u8 = (name, v) => ({ name, type: 3, v });
const i32 = (name, v) => ({ name, type: 4, v });
const f64 = (name, v) => ({ name, type: 5, v });
const str = (name, v) => ({ name, type: 6, v });
const sub = (name, kids) => ({ name, type: 0, kids });
const blob = (name, raw) => ({ name, type: 7, raw, kids: [] });

/** Квадрат 100×100 мм как blob-геометрия (4 прямые, замкнутый контур). */
function squareBlob(name = 'Drawings') {
  const P = (x, y) => ({ x, y });
  const pts = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];
  const prims = [];
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    prims.push({ t: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  }
  const raw = new Uint8Array(4 + prims.length * 33);
  new DataView(raw.buffer).setUint32(0, prims.length, true);
  let o = 4;
  for (const p of prims) {
    const dv = new DataView(raw.buffer);
    dv.setUint8(o, 0x10); o += 1;              // тег примитива «прямая» (см. geom.js)
    dv.setFloat64(o, p.x1, true); o += 8;
    dv.setFloat64(o, p.y1, true); o += 8;
    dv.setFloat64(o, p.x2, true); o += 8;
    dv.setFloat64(o, p.y2, true); o += 8;
  }
  return blob(name, raw);
}

/** Запись-панель в стиле Test.b3d (имена полей как в файле). */
function testLikePanel(name = 'Фронтальная1', pos = { x: 10, y: 20, z: 0 }) {
  return {
    name: null,
    type: 0,
    kids: [
      i32('Fixed', PANEL_CLASS_CODE),
      str('name', name),
      str('Radius', '4'),
      str('Butt', '04'),
      i32('Mat', 3985),
      sub('Author', [f64('Rx', pos.x), f64('Ry', pos.y), f64('Rz', pos.z), f64('Val', 0), f64('Var', 0), u8('Vis', 1), i32('Obj', 0)]),
      str('Cuts', 'Фасад клиента 19мм'),
      f64('ArtPos', 19),
      u8('AnimType', 2),
      squareBlob('Drawings'),
      sub('MaxY', []),
    ],
  };
}

test('метка класса панели находится по ЗНАЧЕНИЮ 4002, а не по имени поля', () => {
  const rec = testLikePanel();
  assert.equal(classCodeKid(rec).kid.name, 'Fixed');
  assert.equal(classCodeKid(rec).index, 0);
  // то же поле под другим именем (Edges / Model / Holes) — распознаётся так же
  const rec2 = testLikePanel();
  rec2.kids[0].name = 'Edges';
  assert.equal(classCodeKid(rec2).kid.name, 'Edges');
});

test('имя панели = первое строковое поле ПОСЛЕ метки класса', () => {
  const rec = testLikePanel('Фронтальная1');
  assert.equal(nameKid(rec).name, 'name');
  assert.equal(nameKid(rec).v, 'Фронтальная1');

  // боевой файл NOR411: поле имени называется 'Depth', метка класса — 'Model'
  const rec2 = {
    name: null, type: 0,
    kids: [
      i32('Model', PANEL_CLASS_CODE),
      str('Depth', 'Боковина'),
      str('Radius', '3'),
      str('Axis', 'NOR411.01.03'),
      i32('Mat', 5588),
      sub('Height', [f64('Rx', 1), f64('Ry', 2), f64('Rz', 3), f64('Pos', 0), f64('Val', 0), f64('Var', 0), i32('Obj', 0)]),
      str('Clip', 'ЛДСП 16мм ultradec'),
      f64('FastID', 16),
      squareBlob('Elements'),
    ],
  };
  assert.equal(nameKid(rec2).v, 'Боковина');
  assert.equal(buildPanel(rec2).name, 'Боковина');
});

test('позиция: канонические Rx/Ry/Rz', () => {
  const rec = testLikePanel('Ф', { x: 1.5, y: -2.25, z: 3 });
  const pk = posKid(rec);
  assert.equal(pk.name, 'Author');
  assert.deepEqual(posComponents(pk), { x: 1.5, y: -2.25, z: 3 });
});

test('позиция: переставленные имена (Rw,Rx,Ry) — берутся первые три поля', () => {
  // MEBCOM1221: группа позиции названа Rw,Rx,Ry; в XML-эталоне это X,Y,Z
  const pk = sub('Height', [f64('Rw', -450), f64('Rx', 245.5), f64('Ry', 480), i32('Obj', 7), f64('Pos', 0), f64('Val', 0), f64('Mat', 0.7)]);
  assert.deepEqual(posComponents(pk), { x: -450, y: 245.5, z: 480 });
});

test('панель-кандидат: позиция + имя + blob-геометрия; код класса не обязателен', () => {
  const rec = testLikePanel();
  assert.ok(isPanelRec(rec));
  const noClass = testLikePanel();
  noClass.kids[0].v = 1234;                     // чужой класс
  assert.ok(isPanelRec(noClass));                // кандидат — да
  const noGeo = testLikePanel();
  noGeo.kids = noGeo.kids.filter((k) => k.type !== 7);
  assert.ok(!isPanelRec(noGeo));                // без геометрии — нет
});

test('buildPanel: имя, позиция, контур, материал, толщина, uid', () => {
  const p = buildPanel(testLikePanel('Фронтальная1', { x: 10, y: 20, z: 0 }));
  assert.equal(p.name, 'Фронтальная1');
  assert.deepEqual(p.pos, { x: 10, y: 20, z: 0 });
  assert.ok(p.contour && p.contour.length >= 4);
  assert.equal(p.mat, 'Фасад клиента 19мм');
  assert.equal(p.thickness, 19);
  assert.equal(p.uid, 3985);
  assert.equal(p.artPos, '4');
  assert.equal(p.desig, '04');
});

// --- ветка модели ---

/** Корень с N ветками; ветка 4 — модель. */
function rootWith(children) {
  return [{ name: null, type: 3, kids: children }];
}

test('ветка модели — пятый ребёнок корня (инвариант контейнера XBS)', () => {
  assert.equal(MODEL_ROOT_INDEX, 4);
  const kids = [
    { name: 'null', type: 3, kids: [] },
    { name: 'null', type: 3, kids: [] },
    { name: 'TexAngle', type: 7, kids: [] },
    { name: 'DrillMode', type: 0, kids: [] },     // каталог фурнитуры
    { name: 'Trans', type: 0, kids: [] },         // модель
    { name: 'RotHoleIndex', type: 0, kids: [] },
    { name: 'TexDir', type: 0, kids: [] },
    { name: 'Front', type: 0, kids: [] },         // журнал операций
  ];
  assert.equal(modelRootIndex(rootWith(kids)), 4);
  assert.equal(modelRootIndex(rootWith(kids), { modelRoot: 7 }), 7);
});

test('selectModelPanels берёт только ветку модели и отсекает копии журнала', () => {
  const panel = testLikePanel('Полка', { x: 100, y: 200, z: 0 });
  const journalCopy = testLikePanel('Полка', { x: 100, y: 200, z: 0 });   // копия в журнале
  const otherPanel = testLikePanel('Бок', { x: 0, y: 0, z: 0 });
  const roots = rootWith([
    { name: 'null', type: 3, kids: [] },
    { name: 'null', type: 3, kids: [] },
    { name: 'TexAngle', type: 7, kids: [] },
    { name: 'DrillMode', type: 0, kids: [otherPanel] },   // каталог — не модель
    { name: 'Trans', type: 0, kids: [panel] },            // модель
    { name: 'RotHoleIndex', type: 0, kids: [] },
    { name: 'TexDir', type: 0, kids: [] },
    { name: 'Front', type: 0, kids: [journalCopy] },      // журнал — копии
  ]);
  const picked = selectModelPanels(roots);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].panel.name, 'Полка');
  assert.deepEqual(picked[0].panel.pos, { x: 100, y: 200, z: 0 });
});

test('selectModelPanels отбрасывает записи без кода класса 4002', () => {
  const good = testLikePanel('Полка');
  const notPanel = testLikePanel('Профиль');
  notPanel.kids[0].v = 1002;                     // другой класс (слой/профиль)
  const roots = rootWith([
    { name: 'null', type: 3, kids: [] },
    { name: 'null', type: 3, kids: [] },
    { name: 'TexAngle', type: 7, kids: [] },
    { name: 'DrillMode', type: 0, kids: [] },
    { name: 'Trans', type: 0, kids: [good, notPanel] },
  ]);
  const picked = selectModelPanels(roots);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].panel.name, 'Полка');
});

test('findPanels (все кандидаты) не фильтрует ветку модели — только структурные признаки', () => {
  const a = testLikePanel('A', { x: 0, y: 0, z: 0 });
  const b = testLikePanel('B', { x: 1, y: 0, z: 0 });
  const roots = rootWith([{ name: 'Trans', type: 0, kids: [a, b] }]);
  assert.equal(findPanels(roots).length, 2);
});

// --- реальные файлы ---

const buf = new Uint8Array(fs.readFileSync(path.join(SAMPLES, 'Test.b3d')));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const { roots } = parseRecords(payload);

test('Test.b3d: ветка модели = Value (ребёнок корня #4), 4 панели', () => {
  const kids = roots[0].kids;
  assert.equal(kids.length > 4, true);
  assert.equal(kids[4].name, 'Value');
  const picked = selectModelPanels(roots);
  assert.equal(picked.length, 4);
  // имена панелей Test.b3d
  const names = picked.map((p) => p.panel.name).sort();
  assert.deepEqual(names, ['Фронтальная1', 'Фронтальная1', 'Фронтальная1', 'Фронтальная1']);
  // у каждой — свой артикул (Radius) и свой контур
  const art = picked.map((p) => p.panel.artPos).sort();
  assert.deepEqual(art, ['1', '2', '3', '4']);
});

test('Test.b3d: модель идёт раньше журнала — дедуп по (имя, позиция) оставляет модель', () => {
  const picked = selectModelPanels(roots);
  const seen = new Set(picked.map((p) => `${p.panel.name}@${p.panel.pos.x},${p.panel.pos.y}`));
  assert.equal(seen.size, 4);
});

// --- корпус: сверка с эталонами model.xml (пропускается, если корпуса нет) ---

// Корпус ищется РЕКУРСИВНО по всему дереву CNC/- Projects (файлы лежат во
// вложенных папках и перемещаются) — tools/corpus-files.mjs.
const corpusFiles = listCorpusB3d();

test('корпус: панели из .b3d совпадают с эталоном model.xml', { skip: corpusFiles.length ? false : 'корпус .b3d не найден в дереве ' + CORPUS_ROOT }, async (t) => {
  // ключ совпадения: округление до 3 знаков (как в эталонной XML-выгрузке)
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const key = (name, p) => `${name}@${r3(p.x)};${r3(p.y)};${r3(p.z)}`;
  // XML Базиса пишется в windows-1251 ⇒ символы вне кодировки заменены на '?'
  const lossy = new Set();
  {
    const dec = new TextDecoder('windows-1251');
    const one = new Uint8Array(1);
    for (let i = 0; i < 256; i++) { one[0] = i; const ch = dec.decode(one); if (ch !== '\uFFFD') lossy.add(ch); }
  }
  const norm = (s) => [...String(s)].map((ch) => (lossy.has(ch) ? ch : '?')).join('');

  const files = corpusFiles;
  let totalRef = 0;
  let totalHit = 0;
  let filesWithRef = 0;
  const skippedRefs = [];
  let exactFiles = 0;
  for (const file of files) {
    const refFile = file.replace(/\.b3d$/i, '.model.xml');
    if (!fs.existsSync(refFile)) continue;
    const b = new Uint8Array(fs.readFileSync(file));
    let tree;
    try {
      const cc = parseContainer(b);
      const pl = await inflatePayload(b, cc.payloadStart, cc.payloadEnd);
      tree = parseRecords(pl);
    } catch { continue; }
    const picked = selectModelPanels(tree.roots);
    const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
    const ref = new Set();
    for (const m of xml.matchAll(/<node type="panel"([^>]*)>/g)) {
      const nm = / name="([^"]*)"/.exec(m[1]);
      const ps = / pos="([^"]*)"/.exec(m[1]);
      if (!nm || !ps) continue;
      const [x, y, z] = ps[1].split(';').map(Number);
      ref.add(key(nm[1], { x, y, z }));
    }
    if (ref.size === 0) {
      // Эталон БЕЗ панелей с `pos` — это не выгрузка Базиса (например, файл,
      // перезаписанный выгрузкой из вьювера) ⇒ сверять с ним нечего.
      skippedRefs.push(path.basename(file));
      continue;
    }
    const got = new Set(picked.map((p) => key(norm(p.panel.name), p.panel.pos)));
    let hit = 0;
    for (const k of got) if (ref.has(k)) hit++;
    let miss = 0;
    for (const k of ref) if (!got.has(k)) miss++;
    const spur = got.size - hit;
    totalRef += ref.size;
    totalHit += hit;
    filesWithRef++;
    if (miss === 0 && spur === 0) exactFiles++;
    else assert.ok(false, `${path.basename(file)}: hit ${hit}, miss ${miss}, spur ${spur}`);
  }
  // Состав корпуса меняется извне: порог — не фиксированное число файлов,
  // а наличие хотя бы одной пары .b3d + .model.xml для сверки. Сверка
  // содержимого — строгая, выше (каждое расхождение падает с именем файла).
  if (filesWithRef === 0) return t.skip('в корпусе нет пар .b3d + .model.xml для сверки');
  assert.equal(totalRef, totalHit, `полнота ${totalHit}/${totalRef}`);
  assert.ok(exactFiles >= filesWithRef - 1, `точных файлов ${exactFiles} из ${filesWithRef}`);
  if (skippedRefs.length) console.log('эталон без pos (не выгрузка Базиса) — пропущен: ' + skippedRefs.join(', '));
});

// Файл ищется РЕКУРСИВНО по имени во всём дереве корпуса; если найдено
// несколько копий — тестируются КАЖДАЯ (пути отсортированы); копий нет → skip.
const bxf2Matches = findCorpusByName('LPUSHF1075.b3d');
test('корпус: 7004 bxf2 (REVEGO) — контейнер-блок с панелями-детьми (§L11)',
  { skip: bxf2Matches.length ? false : 'LPUSHF1075.b3d не найден в дереве корпуса' },
  async () => {
    for (const file of bxf2Matches) {
  const b = new Uint8Array(fs.readFileSync(file));
  const cc = parseContainer(b);
  const pl = await inflatePayload(b, cc.payloadStart, cc.payloadEnd);
  const tree = parseRecords(pl);
  const { toViewerModel } = await import('../src/b3d/adapter.js');
  const { root } = toViewerModel(tree.roots, {});
  let wrapper = null;
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'block' && String(n.name || '').includes('bxf2')) wrapper = n;
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  assert.ok(wrapper, 'обёртка bxf2 найдена как block: ' + file);
  let panels = 0;
  const count = (n) => { if (n.type === 'panel') panels++; for (const c of n.children || []) count(c); };
  count(wrapper);
  assert.ok(panels >= 7, `панелей REVEGO в обёртке: ${panels} (${file})`);
    }
  });
