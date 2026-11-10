// tools/b3d.cuts.test.mjs — слой 4/5: распознавание пазов и их признаков.
//
// Проверяет правила, найденные замером по корпусу (30 файлов с эталоном):
//   • паз — ЛЮБОЙ ребёнок контейнера операций с blob-геометрией; имя операции
//     необязательно (30 пазов корпуса вовсе без имени);
//   • type (CutType)   — u8-поле записи;
//   • thick (Thickness)— float-поле записи (знак важен);
//   • front (FrontSide)— bool-поле записи;
//   • ptype            — u8 в под-объекте параметров;
//   • толщина панели   — поле-толщина по имени (FastID/AngleY/Height/Camera/
//     ArtPos/Author) важнее порядковой роли.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPanel } from '../src/b3d/roles.js';
import { thicknessOf } from '../src/b3d/adapter.js';

// --- синтетические записи ---------------------------------------------------

/** Blob геометрии: u32 count + примитивы 0x10 (line = 4×f64). */
function blobLines(lines) {
  const buf = new ArrayBuffer(4 + lines.length * 33);
  const dv = new DataView(buf);
  dv.setUint32(0, lines.length, true);
  let p = 4;
  for (const [x1, y1, x2, y2] of lines) {
    dv.setUint8(p, 0x10);
    dv.setFloat64(p + 1, x1, true);
    dv.setFloat64(p + 9, y1, true);
    dv.setFloat64(p + 17, x2, true);
    dv.setFloat64(p + 25, y2, true);
    p += 33;
  }
  return new Uint8Array(buf);
}

/** Пустой блоб (счётчик 0) — геометрией не считается. */
const EMPTY_BLOB = new Uint8Array(4);

const rec = (name, type, v, kids = []) => ({ name, type, v, kids, raw: null });

/** Поле-блоб: геометрия лежит в raw. */
const blob = (name, raw) => ({ name, type: 7, v: null, kids: [], raw });

/** Запись-панель: код класса, имя, позиция, материал, толщина, контур, операции. */
function panelRec(opKids, extra = []) {
  return rec('Panel', 0, null, [
    rec('Holes', 4, 4002),
    rec('Depth', 6, 'Панель'),
    rec('Obj', 4, 975),
    rec('Pos', 0, null, [rec('Rx', 5, 0), rec('Ry', 5, 0), rec('Rz', 5, 0)]),
    rec('Data', 6, 'ЛДСП 16мм'),
    rec('Thickness', 5, 16),
    blob('Contour', blobLines([[0, 0, 100, 0], [100, 0, 100, 50], [100, 50, 0, 50], [0, 50, 0, 0]])),
    ...extra,
    rec('Ops', 0, null, opKids),
  ]);
}

/** Прямоугольный профиль w×d в начале координат. */
const rectProf = (w, d) => blobLines([[0, 0, w, 0], [w, 0, w, d], [w, d, 0, d], [0, d, 0, 0]]);

// --- паз без имени ----------------------------------------------------------

test('паз без имени операции распознаётся (подпись не обязательна)', () => {
  const op = rec('Clip', 0, null, [
    rec('Name', 4, -1),
    rec('Operations', 5, 0),
    blob('Estimate', rectProf(4, 8)),
    blob('F1674852897', blobLines([[0, 0, 0, 100]])),
    rec('Width', 2, true),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].name, '', 'имени нет');
  assert.equal(p.cuts[0].sign, '', 'знака нет');
  assert.equal(p.cuts[0].front, 1, 'front из bool-поля (true → 1)');
  assert.equal(p.cuts[0].type, 0, 'type: u8-поля нет → 0');
  assert.equal(p.cuts[0].thick, 0, 'thick из float-поля');
  assert.equal(p.cuts[0].prof.length, 4, 'профиль: 4 примитива');
  assert.equal(p.cuts[0].traj.length, 1, 'траектория: 1 примитив');
});

// --- РОЛИ blob'ов паза: сечение (prof) и путь (traj) -------------------------
//
// Замер по корпусу (446 пазов в 25 файлах с эталонным model.xml):
//   • профиль паза — ЗАМКНУТЫЙ blob (446/446), траектория — открытая (429/429);
//   • при двух замкнутых (тело по траектории, класс 2001) профиль — меньший.
//
// Признак «меньший blob» — следствие, а не признак: в АР270-2 («Zero+2мм»)
// сечение 332×12 БОЛЬШЕ траектории-прямой 12 мм, и «меньший» менял их
// местами (профилем становилась прямая) ⇒ паз уезжал на чужую сторону листа.

test('роли blob\'ов паза: профиль — замкнутое сечение, траектория — открытый путь', () => {
  // АР270-2 «Zero+2мм»: Estimate — замкнутый контур 332×12 (4 примитива),
  // F1015991962 — одна прямая 12 мм.
  const op = rec('Clip', 0, null, [
    rec('Butts', 6, 'Zero'),
    rec('Edges', 6, 'Zero+2мм'),
    rec('Name', 4, -1),
    rec('F123787652', 5, 0),
    blob('Estimate', blobLines([[6, 2, 338, 2], [338, 2, 338, 14], [338, 14, 6, 14], [6, 14, 6, 2]])),
    blob('F1015991962', blobLines([[-202, -336, -190, -336]])),
    rec('Scale', 2, true),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].prof.length, 4, 'профиль — замкнутое сечение (4 примитива)');
  assert.equal(p.cuts[0].traj.length, 1, 'траектория — открытая прямая (1 примитив)');
});

test('роли blob\'ов паза: сечение и путь в одном blob\'е — траектория без профиля', () => {
  // Один незамкнутый крупный blob — это путь, профиля нет.
  const op = rec('Clip', 0, null, [
    rec('Name', 4, -1),
    blob('F1015991962', blobLines([[0, 0, 0, 500]])),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].prof.length, 0, 'профиля нет');
  assert.equal(p.cuts[0].traj.length, 1, 'траектория — 1 примитив');
});

// --- признаки записи паза ---------------------------------------------------

test('паз-выборка: type=2, thick со знаком, front=1', () => {
  const op = rec('typ', 0, null, [
    rec('Edges', 3, 2),
    rec('MinZ', 4, -1),
    rec('F125187929', 5, -14.5),
    blob('offset2', rectProf(8, 4)),
    blob('F1024737793', EMPTY_BLOB),
    rec('Plane', 2, true),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].type, 2, 'type из u8-поля');
  assert.equal(p.cuts[0].thick, -14.5, 'thick из float-поля (знак сохранён)');
  assert.equal(p.cuts[0].front, 1, 'front из bool-поля');
  assert.equal(p.cuts[0].traj, null, 'траектории нет — это выборка');
});

test('паз с именем и знаком: имя — первая строка, знак — вторая', () => {
  const op = rec('typ', 0, null, [
    rec('name', 6, 'ПП бродвей'),
    rec('Count', 6, 'ПП 46_4х8'),
    rec('MinZ', 4, -1),
    rec('F125187929', 5, 0),
    blob('offset2', rectProf(4, 8)),
    blob('F1024737793', blobLines([[0, 0, 100, 0]])),
    rec('Plane', 1, false),
    blob('F125839921', EMPTY_BLOB),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].name, 'ПП бродвей', 'имя');
  assert.equal(p.cuts[0].sign, 'ПП 46_4х8', 'знак');
  assert.equal(p.cuts[0].front, 0, 'front из bool-поля (false → 0)');
});

test('ptype паза — u8 в под-объекте параметров', () => {
  const op = rec('Clip', 0, null, [
    rec('sign', 6, 'паз для профиля'),
    rec('Depth', 6, 'паз'),
    rec('Name', 4, -1),
    rec('F217888367', 5, 0),
    blob('Drawings', rectProf(60, 7)),
    blob('F1076582746', blobLines([[0, 0, 596, 0]])),
    rec('Scale', 2, true),
    rec('MtWidth', 0, null, [
      rec('Elem', 3, 10),
      rec('Model', 6, 'паз для профиля'),
      rec('Index', 6, 'C:\\drawings\\паз.frw'),
    ]),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  assert.equal(p.cuts[0].name, 'паз для профиля', 'имя');
  assert.equal(p.cuts[0].sign, 'паз', 'знак');
  assert.equal(p.cuts[0].ptype, 10, 'ptype из под-объекта параметров');
  assert.equal(p.cuts[0].type, 0, 'type прямой записи: u8 нет → 0');
});

// --- ПАРАМЕТРЫ паза (под-объект параметров) --------------------------------
// Раскладка под-объекта снята с боевых файлов: Test.b3d (ParData) и
// LERCOM1055 (Contour) — u8 ptype, затем строки, затем 6 float-полей.

/** Под-объект параметров паза. */
const paramsSub = (kids) => rec('ParData', 0, null, kids);

/** Операция-паз с под-объектом параметров. */
const opWithParams = (sub) => rec('Clip', 0, null, [
  rec('Name', 4, -1),
  rec('F217888367', 5, 0),
  blob('Drawings', rectProf(60, 7)),
  blob('F1076582746', blobLines([[0, 0, 596, 0]])),
  sub,
]);

test('параметры паза: ptype, строки и float-поля по порядку', () => {
  // Test.b3d: ParData = Elem(2) + Model + MoveX + 6 float-полей
  const op = opWithParams(paramsSub([
    rec('Elem', 3, 2),
    rec('Model', 6, 'Goove in slot 4x6'),
    rec('MoveX', 6, 'GR4x6'),
    rec('Length', 5, 6),
    rec('NavPos', 5, 4),
    rec('CloudUID', 5, 10),
    rec('FixedPos', 5, 0),
    rec('Height', 5, 0),
    rec('DateTime', 5, 0),
  ]));
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts.length, 1, 'паз найден');
  const pr = p.cuts[0].params;
  assert.ok(pr, 'под-объект параметров найден');
  assert.equal(pr.ptype, 2, 'ptype — u8');
  assert.equal(pr.pname, 'Goove in slot 4x6', 'pname — первая строка');
  assert.equal(pr.psign, 'GR4x6', 'psign — вторая строка');
  assert.equal(pr.signformula, 'GR4x6', 'signformula = psign, когда строк две');
  assert.equal(pr.d, 6, 'd — первое float-поле');
  assert.equal(pr.w, 4, 'w — второе float-поле');
  assert.equal(pr.off, 10, 'off — третье float-поле');
  assert.equal(pr.off2, 0, 'off2 — четвёртое');
  assert.equal(pr.ang, 0, 'ang — пятое');
  assert.equal(pr.r, 0, 'r — шестое');
  assert.equal(pr.frag, '', 'пути к фрагменту нет');
});

test('параметры паза: третья строка — signformula', () => {
  // LERCOM1055: Contour = DirY(2) + Index + Model + LDistance.Min + 6 float-полей
  const op = opWithParams(paramsSub([
    rec('DirY', 3, 2),
    rec('Index', 6, 'ПП бродвей'),
    rec('Model', 6, 'ПП -2_4х8'),
    rec('LDistance.Min', 6, 'ПП %DX_%Hх%G'),
    rec('Length', 5, 8),
    rec('NavPos', 5, 4),
    rec('Recurse', 5, -2),
    rec('FixedPos', 5, 0),
    rec('Height', 5, 0),
    rec('TriData', 5, 0),
  ]));
  const p = buildPanel(panelRec([op]));
  const pr = p.cuts[0].params;
  assert.equal(pr.pname, 'ПП бродвей', 'pname — первая строка');
  assert.equal(pr.psign, 'ПП -2_4х8', 'psign — вторая строка');
  assert.equal(pr.signformula, 'ПП %DX_%Hх%G', 'третья строка — signformula');
  assert.equal(pr.d, 8, 'd');
  assert.equal(pr.w, 4, 'w');
  assert.equal(pr.off, -2, 'off со знаком');
});

test('параметры паза: путь к фрагменту — строка после float-полей', () => {
  const op = opWithParams(paramsSub([
    rec('Elem', 3, 8),
    rec('Length', 5, 0),
    rec('NavPos', 5, 0),
    rec('CloudUID', 5, -10),
    rec('FixedPos', 5, 0),
    rec('Height', 5, 0),
    rec('DateTime', 5, 0),
    rec('Frag', 6, 'C:\\Users\\User\\OneDrive\\Documents\\Bazis\\Fragments\\Mills\\Mill contour9.frw'),
  ]));
  const p = buildPanel(panelRec([op]));
  const pr = p.cuts[0].params;
  assert.equal(pr.ptype, 8, 'ptype');
  assert.equal(pr.off, -10, 'off с отрицательным знаком');
  assert.equal(pr.frag, 'C:\\Users\\User\\OneDrive\\Documents\\Bazis\\Fragments\\Mills\\Mill contour9.frw',
    'frag — строка после float-полей');
});

test('паз без под-объекта параметров: params нет, ptype не задан', () => {
  const op = rec('Clip', 0, null, [
    rec('Name', 4, -1),
    rec('F217888367', 5, 0),
    blob('Drawings', rectProf(60, 7)),
    blob('F1076582746', blobLines([[0, 0, 596, 0]])),
  ]);
  const p = buildPanel(panelRec([op]));
  assert.equal(p.cuts[0].params, null, 'под-объекта параметров нет');
  assert.equal(p.cuts[0].ptype, undefined, 'ptype не задан');
});

// --- толщина панели ---------------------------------------------------------

test('толщина: поле-толщина по имени важнее порядковой роли', () => {
  // МЕБКОМ1228: между материалом и толщиной стоит Estimate=150, а Camera=13.
  const r = {
    kids: [
      { name: 'Data', type: 6, v: 'ЛДСП' },
      { name: 'Estimate', type: 5, v: 150 },
      { name: 'Camera', type: 5, v: 13 },
    ],
  };
  assert.equal(thicknessOf(r, [], 150), 13, 'Camera=13, а не Estimate=150');
});

test('толщина: остальные поля-толщины корпуса', () => {
  for (const name of ['FastID', 'AngleY', 'Height', 'ArtPos', 'Author']) {
    const r = { kids: [{ name: 'Data', type: 6, v: 'ЛДСП' }, { name: name, type: 5, v: 16 }] };
    assert.equal(thicknessOf(r, [], 16), 16, name);
  }
});

test('толщина: без поля-толщины — прежний порядок (число после материала)', () => {
  const r = { kids: [{ name: 'Data', type: 6, v: 'ЛДСП' }, { name: 'Estimate', type: 5, v: 150 }] };
  assert.equal(thicknessOf(r, [], 150), 150, 'порядковая роль');
});

